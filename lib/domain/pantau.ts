/**
 * Pantau harian (Bagian 11 /pantau) dan Tetapkan OFF (7.7).
 */
import 'server-only';
import { and, eq, gte, inArray, lte, or } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { absensi, karyawan, ketidakhadiran, perhitunganHarian } from '@/lib/db/schema';
import { catatLog } from '@/lib/audit';
import { GalatAturan } from '@/lib/galat';
import { jadwalHari } from '@/lib/domain/jadwal';
import { PENANDA_OFF } from '@/lib/domain/rekapHarian';
import type { KonteksSesi } from '@/lib/auth/layanan';
import { jamWib, tanggalWib } from '@/lib/waktu';

export interface TitikAbsen {
  attendanceId: string;
  jam: string;
  lintasHari: boolean;
  ditandai: boolean;
  alasanTanda: string | null;
  sumber: string;
  adaFoto: boolean;
  jarak: number | null;
}

export interface HitungPantau {
  telat: number; pulangCepat: number; diakui: number; lemburKandidat: number; lemburSetuju: number;
  upah: number | null; denda: number | null; lembur: number | null; makan: number | null;
}

export interface KartuPantau {
  employeeId: string;
  nama: string;
  shift: string | null;
  lokasi: string | null;
  kerja: boolean;
  masuk: TitikAbsen | null;
  pulang: TitikAbsen | null;
  izin: string | null;
  status: string | null;
  catatan: string | null;
  terkunci: boolean;
  hitung: HitungPantau | null;
  bolehTetapkanOff: boolean;
}

export interface RingkasanPantau {
  dijadwalkan: number; masuk: number; pulang: number; belumMasuk: number; izin: number; ditandai: number;
}

const num = (x: string | null) => (x == null ? null : Number(x));

export async function dataPantau(k: KonteksSesi, tanggal: string) {
  const dosen = await db.select().from(karyawan).where(or(eq(karyawan.statusKaryawan, 'AKTIF'), gte(karyawan.tanggalKeluar, tanggal)));
  const ids = dosen.map((d) => d.employeeId);
  const [abs, calc, izinRows] = ids.length
    ? await Promise.all([
      db.select().from(absensi).where(and(eq(absensi.workDate, tanggal), inArray(absensi.validationStatus, ['VALID', 'DITANDAI']))),
      db.select().from(perhitunganHarian).where(eq(perhitunganHarian.workDate, tanggal)),
      db.select().from(ketidakhadiran).where(and(eq(ketidakhadiran.status, 'AKTIF'), lte(ketidakhadiran.startDate, tanggal), gte(ketidakhadiran.endDate, tanggal))),
    ])
    : [[], [], []];

  const titik = (a: (typeof abs)[number]): TitikAbsen => ({
    attendanceId: a.attendanceId, jam: jamWib(a.serverTimestamp), lintasHari: tanggalWib(a.serverTimestamp) !== tanggal,
    ditandai: a.validationStatus === 'DITANDAI', alasanTanda: a.flagReason, sumber: a.source, adaFoto: !!a.photoPath,
    jarak: a.distanceFromLocationMeter != null ? Number(a.distanceFromLocationMeter) : null,
  });

  const kartu: KartuPantau[] = [];
  for (const kar of dosen) {
    const j = await jadwalHari(db, kar, tanggal);
    const a = abs.filter((x) => x.employeeId === kar.employeeId);
    const masuk = a.find((x) => x.attendanceType === 'IN');
    const pulang = a.find((x) => x.attendanceType === 'OUT');
    const izin = izinRows.find((x) => x.employeeId === kar.employeeId);
    const c = calc.find((x) => x.employeeId === kar.employeeId);
    if (!j.kerja && !masuk && !pulang && !izin && !c) continue;
    const terkunci = c?.calcStatus === 'TERKUNCI';
    kartu.push({
      employeeId: kar.employeeId, nama: kar.namaLengkap,
      shift: j.shift ? `${j.shift.namaShift} ${j.shift.jamMulai}–${j.shift.jamSelesai}` : null,
      lokasi: j.lokasi?.namaLokasi ?? null, kerja: j.kerja,
      masuk: masuk ? titik(masuk) : null, pulang: pulang ? titik(pulang) : null,
      izin: izin?.jenis ?? null, status: c?.statusHari ?? null, catatan: c?.reviewNote ?? null, terkunci,
      hitung: c ? {
        telat: c.lateMinutes, pulangCepat: c.earlyLeaveMinutes, diakui: c.recognizedMinutes,
        lemburKandidat: c.overtimeCandidateMinutes, lemburSetuju: c.approvedOvertimeMinutes,
        upah: num(c.wageAmount), denda: num(c.lateDeductionAmount), lembur: num(c.overtimeAmount), makan: num(c.mealAllowanceAmount),
      } : null,
      bolehTetapkanOff: k.role === 'SUPERVISOR' && !terkunci && (c?.statusHari === 'BELUM_LENGKAP' || c?.statusHari === 'PERLU_REVIEW'),
    });
  }
  kartu.sort((x, y) => x.employeeId.localeCompare(y.employeeId));

  const ringkasan: RingkasanPantau = {
    dijadwalkan: kartu.filter((x) => x.kerja).length,
    masuk: kartu.filter((x) => x.masuk).length,
    pulang: kartu.filter((x) => x.pulang).length,
    belumMasuk: kartu.filter((x) => x.kerja && !x.masuk && !x.izin).length,
    izin: kartu.filter((x) => x.izin || x.status === 'IZIN' || x.status === 'SAKIT' || x.status === 'CUTI').length,
    ditandai: kartu.filter((x) => x.masuk?.ditandai || x.pulang?.ditandai).length,
  };
  return { kartu, ringkasan };
}

/**
 * Tetapkan OFF (7.7): hanya Supervisor, hanya hari BELUM_LENGKAP/PERLU_REVIEW yang belum terkunci.
 * Hari menjadi OFF (tidak dibayar). Penanda disimpan di catatan baris sehingga hitung ulang menghormatinya
 * selama hari itu belum menjadi lengkap.
 */
export async function tetapkanOff(k: KonteksSesi, employeeId: string, workDate: string, alasan: string, ip: string | null, sekarang = new Date()) {
  if (k.role !== 'SUPERVISOR') throw new GalatAturan('Hanya Supervisor yang dapat menetapkan OFF.');
  const a = alasan.trim();
  if (a.length < 5) throw new GalatAturan('Alasan wajib diisi (minimal 5 karakter).');
  await db.transaction(async (tx) => {
    const [r] = await tx.select().from(perhitunganHarian)
      .where(and(eq(perhitunganHarian.employeeId, employeeId), eq(perhitunganHarian.workDate, workDate))).for('update');
    if (!r) throw new GalatAturan('Belum ada rekap untuk hari ini.');
    if (r.calcStatus === 'TERKUNCI') throw new GalatAturan('Hari ini sudah dibayar di payroll (terkunci).');
    if (r.statusHari !== 'BELUM_LENGKAP' && r.statusHari !== 'PERLU_REVIEW') {
      throw new GalatAturan('OFF hanya untuk hari berstatus Belum lengkap atau Perlu ditinjau.');
    }
    await tx.update(perhitunganHarian).set({
      statusHari: 'OFF', calcStatus: 'DIHITUNG', reviewFlag: false, reviewNote: `${PENANDA_OFF}: ${a}`,
      lateMinutes: 0, earlyLeaveMinutes: 0, recognizedMinutes: 0, overtimeCandidateMinutes: 0, approvedOvertimeMinutes: 0,
      wageAmount: '0', lateDeductionAmount: '0', overtimeAmount: '0', mealAllowanceAmount: '0', calculatedAt: sekarang,
    }).where(eq(perhitunganHarian.dailyCalcId, r.dailyCalcId));
    await catatLog({
      actorUserId: k.userId, actorRole: k.role, action: 'TETAPKAN_OFF', entityType: 'perhitungan_harian', entityId: r.dailyCalcId,
      beforeValue: { status: r.statusHari }, afterValue: { status: 'OFF', employeeId, workDate }, result: 'BERHASIL', ip, notes: a,
    }, tx);
  });
}
