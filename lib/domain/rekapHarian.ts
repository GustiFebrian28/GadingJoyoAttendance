/**
 * Rekap harian (Bagian 6.4): menyusun baris `perhitungan_harian` untuk (karyawan, tanggal).
 * - Baris TERKUNCI tidak pernah dihitung ulang.
 * - Upsert hanya bila hasil berubah.
 * - Kandidat lembur > 0 → pengajuan lembur PENDING otomatis; kandidat 0 → PENDING dibatalkan.
 */
import 'server-only';
import { and, eq, gte, inArray, isNull, lte, ne, or } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { absensi, karyawan, ketidakhadiran, perhitunganHarian, persetujuanLembur, riwayatTarif } from '@/lib/db/schema';
import { buatId } from '@/lib/id';
import { angka, bacaSemuaPengaturan, teks, type PetaPengaturan } from '@/lib/pengaturan';
import { hitungHarian, tentukanStatusHari, type PengaturanHarian, type StatusHari } from '@/lib/domain/hitungHarian';
import { jadwalHari, type BarisShift, type DbAtauTx } from '@/lib/domain/jadwal';
import { tambahHari, tanggalWib, wibKeInstan } from '@/lib/waktu';

/** Penanda baris yang ditetapkan OFF oleh Supervisor (7.7) — dihormati hitung ulang selama hari itu belum lengkap. */
export const PENANDA_OFF = 'Ditetapkan OFF oleh Supervisor';

export type HasilRekap = 'DIBUAT' | 'DIPERBARUI' | 'SAMA' | 'TERKUNCI' | 'DIHAPUS' | 'TIDAK_ADA';

export function pengaturanHarian(peta: PetaPengaturan, s: BarisShift | null, overrideLembur: number | null): PengaturanHarian {
  return {
    toleransiMenit: s?.toleransiTelatMenit ?? angka(peta, 'LATE_GRACE_MINUTES'),
    modeToleransi: teks(peta, 'LATE_GRACE_MODE'),
    metodeTelat: teks(peta, 'LATE_DEDUCTION_METHOD'),
    pembulatanMenit: angka(peta, 'TIME_ROUNDING_MINUTES'),
    dendaPerMenit: angka(peta, 'LATE_DEDUCTION_PER_MINUTE'),
    dendaMaksPerHari: angka(peta, 'LATE_DEDUCTION_MAX_PER_DAY'),
    persenLembur: overrideLembur ?? angka(peta, 'OVERTIME_PERCENTAGE'),
    pembulatanLemburMenit: angka(peta, 'OVERTIME_ROUNDING_MINUTES'),
    lemburMinMenit: angka(peta, 'OVERTIME_MIN_MINUTES'),
    lemburMaksMenitPerHari: angka(peta, 'OVERTIME_MAX_MINUTES_PER_DAY'),
    modeUangMakan: teks(peta, 'MEAL_ALLOWANCE_MODE'),
    uangMakanPerHari: angka(peta, 'MEAL_ALLOWANCE_PER_DAY'),
    unitPembulatanRupiah: angka(peta, 'MONEY_ROUNDING_UNIT'),
    modePembulatanRupiah: teks(peta, 'MONEY_ROUNDING_MODE'),
    tahapPembulatanRupiah: teks(peta, 'MONEY_ROUNDING_STAGE'),
  };
}

const uangStr = (x: number | null | undefined) => (x == null ? null : String(x));

/** Tarif yang berlaku pada tanggal kerja. */
export async function tarifBerlaku(tx: DbAtauTx, employeeId: string, workDate: string) {
  const [t] = await tx.select().from(riwayatTarif).where(and(
    eq(riwayatTarif.employeeId, employeeId),
    lte(riwayatTarif.effectiveStartDate, workDate),
    or(isNull(riwayatTarif.effectiveEndDate), gte(riwayatTarif.effectiveEndDate, workDate)),
  ));
  return t ?? null;
}

export async function hitungUlangHari(
  tx: DbAtauTx, employeeId: string, workDate: string, sekarang = new Date(), petaSiap?: PetaPengaturan,
): Promise<HasilRekap> {
  const [lama] = await tx.select().from(perhitunganHarian)
    .where(and(eq(perhitunganHarian.employeeId, employeeId), eq(perhitunganHarian.workDate, workDate)));
  if (lama?.calcStatus === 'TERKUNCI') return 'TERKUNCI';

  const [k] = await tx.select().from(karyawan).where(eq(karyawan.employeeId, employeeId));
  if (!k) return 'TIDAK_ADA';
  const peta = petaSiap ?? (await bacaSemuaPengaturan(tx));
  const j = await jadwalHari(tx, k, workDate);

  const aktif = await tx.select().from(absensi).where(and(
    eq(absensi.employeeId, employeeId), eq(absensi.workDate, workDate),
    inArray(absensi.validationStatus, ['VALID', 'DITANDAI']),
  ));
  const masuk = aktif.find((a) => a.attendanceType === 'IN') ?? null;
  const pulang = aktif.find((a) => a.attendanceType === 'OUT') ?? null;

  const [izin] = await tx.select().from(ketidakhadiran).where(and(
    eq(ketidakhadiran.employeeId, employeeId), eq(ketidakhadiran.status, 'AKTIF'),
    lte(ketidakhadiran.startDate, workDate), gte(ketidakhadiran.endDate, workDate),
  ));

  // Sudah lewat batas?
  const maksJam = angka(peta, 'MAX_SHIFT_DURATION_HOURS');
  const akhirHari = j.selesai ?? wibKeInstan(tambahHari(workDate, 1), '00:00');
  let lewat: boolean;
  if (masuk && !pulang) {
    const batas = maksJam != null
      ? new Date(masuk.serverTimestamp.getTime() + maksJam * 3_600_000)
      : wibKeInstan(tambahHari(workDate, 2), '00:00');
    lewat = sekarang > batas;
  } else {
    lewat = sekarang >= akhirHari;
  }

  const adaAbsensi = !!(masuk || pulang);
  let status: StatusHari | null = tentukanStatusHari({
    ketidakhadiran: (izin?.jenis as 'IZIN' | 'SAKIT' | 'CUTI' | 'LAINNYA' | undefined) ?? null,
    adaJadwalKerja: j.kerja,
    masuk: (masuk?.validationStatus as 'VALID' | 'DITANDAI' | undefined) ?? null,
    pulang: (pulang?.validationStatus as 'VALID' | 'DITANDAI' | undefined) ?? null,
    sudahLewatBatas: lewat,
  });
  // Hari bukan hari kerja tanpa absensi & tanpa catatan → tidak perlu baris.
  if (!adaAbsensi && !izin && !j.kerja) status = null;

  // Hari yang ditetapkan OFF tetap OFF selama belum menjadi lengkap/berubah jenis (mis. dikoreksi jadi HADIR).
  if (lama?.statusHari === 'OFF' && lama.reviewNote?.startsWith(PENANDA_OFF)
    && (status == null || status === 'BELUM_LENGKAP' || status === 'PERLU_REVIEW' || status === 'OFF')) {
    return 'SAMA';
  }

  if (status == null) {
    if (lama) {
      await batalkanLemburPending(tx, employeeId, workDate, sekarang);
      await tx.delete(perhitunganHarian).where(eq(perhitunganHarian.dailyCalcId, lama.dailyCalcId));
      return 'DIHAPUS';
    }
    return 'TIDAK_ADA';
  }

  // ----- Susun baris -----
  const catatan: string[] = [];
  for (const a of aktif) if (a.validationStatus === 'DITANDAI') catatan.push(`${a.attendanceType} ditandai: ${a.flagReason ?? '-'}`);
  if (adaAbsensi && !j.kerja) catatan.push('Absen di luar jadwal');
  if (adaAbsensi && izin) catatan.push(`Bentrok dengan ${izin.jenis.toLowerCase()} yang tercatat`);
  if (status === 'BELUM_LENGKAP') catatan.push(masuk ? 'Belum absen pulang' : 'Belum absen masuk');

  const s = j.shift;
  const tarif = await tarifBerlaku(tx, employeeId, workDate);
  const upahHarian = tarif ? Number(tarif.dailyWage) : null;
  const override = tarif?.overtimePercentageOverride != null ? Number(tarif.overtimePercentageOverride) : null;

  const [lemburSetuju] = await tx.select().from(persetujuanLembur).where(and(
    eq(persetujuanLembur.employeeId, employeeId), eq(persetujuanLembur.workDate, workDate), eq(persetujuanLembur.status, 'DISETUJUI'),
  ));

  const baris: Omit<typeof perhitunganHarian.$inferInsert, 'dailyCalcId' | 'employeeId' | 'workDate'> = {
    statusHari: status,
    shiftId: s?.shiftId ?? masuk?.shiftId ?? null,
    locationId: j.lokasi?.locationId ?? masuk?.locationId ?? null,
    clockInAttendanceId: masuk?.attendanceId ?? null,
    clockOutAttendanceId: pulang?.attendanceId ?? null,
    scheduledStart: j.mulai,
    scheduledEnd: j.selesai,
    actualIn: masuk?.serverTimestamp ?? null,
    actualOut: pulang?.serverTimestamp ?? null,
    normalMinutes: s?.durasiNormalMenit ?? null,
    graceMinutesApplied: null,
    lateMinutes: 0,
    earlyLeaveMinutes: 0,
    recognizedMinutes: 0,
    overtimeCandidateMinutes: 0,
    approvedOvertimeMinutes: 0,
    lateMethodApplied: teks(peta, 'LATE_DEDUCTION_METHOD'),
    dailyWageApplied: uangStr(upahHarian),
    overtimePctApplied: uangStr(override ?? angka(peta, 'OVERTIME_PERCENTAGE')),
    wageAmount: '0',
    lateDeductionAmount: '0',
    overtimeAmount: '0',
    mealAllowanceAmount: '0',
    calcStatus: 'DIHITUNG',
    reviewFlag: false,
    reviewNote: null,
  };

  let perluReview = status === 'PERLU_REVIEW' || status === 'BELUM_LENGKAP';
  if (masuk && pulang && s) {
    const h = hitungHarian({
      workDate, jamMulai: s.jamMulai, jamSelesai: s.jamSelesai,
      actualIn: masuk.serverTimestamp, actualOut: pulang.serverTimestamp,
      upahHarian, lemburDisetujuiMenit: lemburSetuju?.approvedMinutes ?? 0,
      pengaturan: pengaturanHarian(peta, s, override),
    });
    Object.assign(baris, {
      normalMinutes: h.normalMinutes,
      graceMinutesApplied: h.graceMinutesApplied,
      lateMinutes: h.lateMinutes,
      earlyLeaveMinutes: h.earlyLeaveMinutes,
      recognizedMinutes: h.recognizedMinutes,
      overtimeCandidateMinutes: h.overtimeCandidateMinutes,
      approvedOvertimeMinutes: h.approvedOvertimeMinutes,
      lateMethodApplied: h.lateMethodApplied,
      overtimePctApplied: uangStr(h.overtimePctApplied),
      wageAmount: uangStr(h.wageAmount),
      lateDeductionAmount: uangStr(h.lateDeductionAmount),
      overtimeAmount: uangStr(h.overtimeAmount),
      mealAllowanceAmount: uangStr(h.mealAllowanceAmount),
    });
    if (h.calcStatus === 'PERLU_REVIEW') {
      perluReview = true;
      catatan.push(...h.kendala);
    }
  } else if (masuk && pulang && !s) {
    perluReview = true;
    catatan.push('Shift tidak diketahui — tidak bisa dihitung');
  } else if (status === 'BELUM_LENGKAP') {
    Object.assign(baris, { wageAmount: null, lateDeductionAmount: null, overtimeAmount: null, mealAllowanceAmount: null });
  }

  if (izin?.dibayar && !adaAbsensi) {
    perluReview = true;
    catatan.push('Ketidakhadiran tercatat DIBAYAR — aturan nominalnya belum ditetapkan pemilik');
  }

  baris.calcStatus = perluReview ? 'PERLU_REVIEW' : 'DIHITUNG';
  baris.reviewFlag = perluReview;
  baris.reviewNote = catatan.length ? catatan.join('; ') : null;

  // ----- Simpan bila berubah -----
  let hasil: HasilRekap;
  let dailyCalcId: string;
  if (!lama) {
    dailyCalcId = buatId('HRN', sekarang);
    await tx.insert(perhitunganHarian).values({ ...baris, dailyCalcId, employeeId, workDate, calculatedAt: sekarang });
    hasil = 'DIBUAT';
  } else {
    dailyCalcId = lama.dailyCalcId;
    if (sama(lama, baris)) hasil = 'SAMA';
    else {
      await tx.update(perhitunganHarian).set({ ...baris, calculatedAt: sekarang }).where(eq(perhitunganHarian.dailyCalcId, dailyCalcId));
      hasil = 'DIPERBARUI';
    }
  }

  // ----- Pengajuan lembur otomatis -----
  const kandidat = baris.overtimeCandidateMinutes ?? 0;
  if (kandidat > 0) {
    const ada = await tx.select().from(persetujuanLembur).where(and(
      eq(persetujuanLembur.employeeId, employeeId), eq(persetujuanLembur.workDate, workDate), ne(persetujuanLembur.status, 'DIBATALKAN'),
    ));
    const pending = ada.find((x) => x.status === 'PENDING');
    if (ada.length === 0) {
      await tx.insert(persetujuanLembur).values({
        overtimeId: buatId('LMB', sekarang), employeeId, workDate, dailyCalcId,
        candidateMinutes: kandidat, requestedMinutes: kandidat, requestTiming: 'SESUDAH',
        status: 'PENDING', submittedBy: 'SISTEM', submittedAt: sekarang,
        reason: 'Otomatis dari kelebihan jam kerja',
      });
    } else if (pending && (pending.candidateMinutes !== kandidat || pending.dailyCalcId !== dailyCalcId)) {
      await tx.update(persetujuanLembur).set({ candidateMinutes: kandidat, requestedMinutes: kandidat, dailyCalcId })
        .where(eq(persetujuanLembur.overtimeId, pending.overtimeId));
    }
  } else {
    await batalkanLemburPending(tx, employeeId, workDate, sekarang);
  }
  return hasil;
}

async function batalkanLemburPending(tx: DbAtauTx, employeeId: string, workDate: string, sekarang: Date) {
  await tx.update(persetujuanLembur).set({
    status: 'DIBATALKAN', reviewedBy: 'SISTEM', reviewedAt: sekarang, reviewNote: 'Otomatis: kandidat lembur menjadi 0',
  }).where(and(eq(persetujuanLembur.employeeId, employeeId), eq(persetujuanLembur.workDate, workDate), eq(persetujuanLembur.status, 'PENDING')));
}

const KOLOM_BANDING = [
  'statusHari', 'shiftId', 'locationId', 'clockInAttendanceId', 'clockOutAttendanceId', 'scheduledStart', 'scheduledEnd',
  'actualIn', 'actualOut', 'normalMinutes', 'graceMinutesApplied', 'lateMinutes', 'earlyLeaveMinutes', 'recognizedMinutes',
  'overtimeCandidateMinutes', 'approvedOvertimeMinutes', 'lateMethodApplied', 'dailyWageApplied', 'overtimePctApplied',
  'wageAmount', 'lateDeductionAmount', 'overtimeAmount', 'mealAllowanceAmount', 'calcStatus', 'reviewFlag', 'reviewNote',
] as const;

function normal(v: unknown): string {
  if (v == null) return '∅';
  if (v instanceof Date) return String(v.getTime());
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v)) return String(Number(v));
  return String(v);
}

function sama(lama: Record<string, unknown>, baru: Record<string, unknown>): boolean {
  return KOLOM_BANDING.every((c) => normal(lama[c]) === normal(baru[c]));
}

/**
 * Hitung ulang rentang tanggal (maks. 62 hari) untuk karyawan tertentu atau semua yang relevan.
 * Setiap hari dalam transaksi sendiri agar satu kegagalan tidak membatalkan semuanya.
 */
export async function hitungUlangRentang(dari: string, sampai: string, employeeIds?: string[], sekarang = new Date()) {
  const ringkasan: Record<HasilRekap | 'GAGAL', number> = { DIBUAT: 0, DIPERBARUI: 0, SAMA: 0, TERKUNCI: 0, DIHAPUS: 0, TIDAK_ADA: 0, GAGAL: 0 };
  const ids = employeeIds ?? (await db.select({ id: karyawan.employeeId }).from(karyawan).where(or(
    eq(karyawan.statusKaryawan, 'AKTIF'), gte(karyawan.tanggalKeluar, dari),
  ))).map((r) => r.id);
  const peta = await bacaSemuaPengaturan();
  for (let t = dari; t <= sampai; t = tambahHari(t, 1)) {
    for (const id of ids) {
      try {
        const h = await db.transaction((tx) => hitungUlangHari(tx, id, t, sekarang, peta));
        ringkasan[h]++;
      } catch (e) {
        ringkasan.GAGAL++;
        console.error(`[rekap] ${id} ${t} gagal`, e);
      }
    }
  }
  return ringkasan;
}

/** Tanggal kemarin s.d. 3 hari terakhir (WIB) untuk job harian. */
export function rentangJobHarian(sekarang = new Date()) {
  const hariIni = tanggalWib(sekarang);
  return { dari: tambahHari(hariIni, -3), sampai: tambahHari(hariIni, -1) };
}
