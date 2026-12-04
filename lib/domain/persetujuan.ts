/**
 * Persetujuan (Bagian 7.3–7.6) dan input absensi manual (7.4).
 * Semua keputusan: transaksi + SELECT ... FOR UPDATE, cek hak di server, tanggal terkunci ditolak,
 * lalu hitung ulang hari terkait dan catat ke log.
 */
import 'server-only';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { db, type Tx } from '@/lib/db/client';
import { absensi, appUser, karyawan, pengajuanKoreksi, perhitunganHarian, persetujuanLembur } from '@/lib/db/schema';
import { catatLog } from '@/lib/audit';
import { GalatAturan } from '@/lib/galat';
import { buatId } from '@/lib/id';
import { jadwalHari } from '@/lib/domain/jadwal';
import { hitungUlangHari } from '@/lib/domain/rekapHarian';
import { validasiPengajuan, type JenisKoreksiKaryawan } from '@/lib/domain/koreksi';
import { alasanTidakBoleh, penyetujuDariPemilik } from '@/lib/domain/hakPersetujuan';
import type { KonteksSesi, Role } from '@/lib/auth/layanan';
import { jamWib } from '@/lib/waktu';

// ---------------------------------------------------------------------------
// Pembantu
// ---------------------------------------------------------------------------

async function roleAkun(tx: Tx | typeof db, employeeId: string): Promise<Role | null> {
  const [u] = await tx.select({ role: appUser.role }).from(appUser).where(eq(appUser.employeeId, employeeId));
  return (u?.role as Role | undefined) ?? null;
}

async function pastikanTidakTerkunci(tx: Tx, employeeId: string, workDate: string) {
  const [r] = await tx.select({ s: perhitunganHarian.calcStatus }).from(perhitunganHarian)
    .where(and(eq(perhitunganHarian.employeeId, employeeId), eq(perhitunganHarian.workDate, workDate)));
  if (r?.s === 'TERKUNCI') {
    throw new GalatAturan('Tanggal ini sudah dibayar di payroll (terkunci). Perubahan hanya lewat penyesuaian di payroll berikutnya.');
  }
}

function wajibCatatan(catatan: string | undefined, pesan: string): string {
  const c = (catatan ?? '').trim();
  if (c.length < 3) throw new GalatAturan(pesan);
  return c;
}

/** Konflik unik (klik ganda / data berubah) → pesan jelas. */
export async function tanganiKonflik<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if ((e as { code?: string })?.code === '23505') {
      throw new GalatAturan('Data absensi baru saja berubah. Muat ulang halaman lalu coba lagi.');
    }
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Antrean persetujuan
// ---------------------------------------------------------------------------

export interface ItemKoreksi {
  correctionId: string; employeeId: string; nama: string; workDate: string; jenis: string; jam: string | null;
  alasan: string; pengaju: string; diajukan: Date; manual: boolean; bolehAksi: boolean; alasanTidak: string | null;
  jamLama: string | null;
}
export interface ItemDitandai {
  attendanceId: string; employeeId: string; nama: string; workDate: string; tipe: string; jam: string;
  flagReason: string | null; jarak: number | null; akurasi: number | null; geofence: string | null; catatan: string | null;
  adaFoto: boolean; bolehAksi: boolean; alasanTidak: string | null;
}
export interface ItemLembur {
  overtimeId: string; employeeId: string; nama: string; workDate: string; kandidat: number; alasan: string | null;
  bolehAksi: boolean; alasanTidak: string | null;
}

export async function antreanPersetujuan(k: KonteksSesi) {
  const penyetuju = { role: k.role, userId: k.userId, employeeId: k.employeeId };

  const kor = await db.select({ r: pengajuanKoreksi, nama: karyawan.namaLengkap, pemilik: appUser.role })
    .from(pengajuanKoreksi)
    .innerJoin(karyawan, eq(karyawan.employeeId, pengajuanKoreksi.employeeId))
    .leftJoin(appUser, eq(appUser.employeeId, pengajuanKoreksi.employeeId))
    .where(eq(pengajuanKoreksi.status, 'PENDING'))
    .orderBy(asc(pengajuanKoreksi.submittedAt));

  // jam lama untuk "ubah jam"
  const idLama = kor.map((x) => x.r.attendanceId).filter((x): x is string => !!x);
  const lama = idLama.length
    ? await db.select({ id: absensi.attendanceId, t: absensi.serverTimestamp }).from(absensi).where(inArray(absensi.attendanceId, idLama))
    : [];

  const pengajuIds = [...new Set(kor.map((x) => x.r.submittedBy))];
  const pengaju = pengajuIds.length
    ? await db.select({ userId: appUser.userId, employeeId: appUser.employeeId, nama: karyawan.namaLengkap })
      .from(appUser).innerJoin(karyawan, eq(karyawan.employeeId, appUser.employeeId)).where(inArray(appUser.userId, pengajuIds))
    : [];

  const koreksi: ItemKoreksi[] = kor.map(({ r, nama, pemilik }) => {
    const p = pengaju.find((x) => x.userId === r.submittedBy);
    const alasanTidak = alasanTidakBoleh(penyetuju, {
      employeeId: r.employeeId, pemilikRole: (pemilik as Role | null) ?? null,
      pengajuUserId: r.submittedBy, penyetujuWajib: r.requiredApproverRole as 'ADMIN' | 'SUPERVISOR' | null,
    });
    return {
      correctionId: r.correctionId, employeeId: r.employeeId, nama, workDate: r.workDate, jenis: r.correctionType,
      jam: r.requestedTimestamp ? jamWib(r.requestedTimestamp) : null, alasan: r.reason,
      pengaju: p ? `${p.nama} (${r.submittedByRole})` : r.submittedByRole, diajukan: r.submittedAt,
      manual: !!p && p.employeeId !== r.employeeId,
      jamLama: r.attendanceId ? (lama.find((l) => l.id === r.attendanceId)?.t ? jamWib(lama.find((l) => l.id === r.attendanceId)!.t) : null) : null,
      bolehAksi: alasanTidak == null, alasanTidak,
    };
  });

  const tnd = await db.select({ a: absensi, nama: karyawan.namaLengkap, pemilik: appUser.role })
    .from(absensi)
    .innerJoin(karyawan, eq(karyawan.employeeId, absensi.employeeId))
    .leftJoin(appUser, eq(appUser.employeeId, absensi.employeeId))
    .where(eq(absensi.validationStatus, 'DITANDAI'))
    .orderBy(asc(absensi.serverTimestamp));
  const ditandai: ItemDitandai[] = tnd.map(({ a, nama, pemilik }) => {
    const alasanTidak = alasanTidakBoleh(penyetuju, { employeeId: a.employeeId, pemilikRole: (pemilik as Role | null) ?? null });
    return {
      attendanceId: a.attendanceId, employeeId: a.employeeId, nama, workDate: a.workDate, tipe: a.attendanceType,
      jam: jamWib(a.serverTimestamp), flagReason: a.flagReason,
      jarak: a.distanceFromLocationMeter != null ? Number(a.distanceFromLocationMeter) : null,
      akurasi: a.gpsAccuracyMeter != null ? Number(a.gpsAccuracyMeter) : null,
      geofence: a.geofenceResult, catatan: a.catatanKaryawan, adaFoto: !!a.photoPath,
      bolehAksi: alasanTidak == null, alasanTidak,
    };
  });

  const lmb = await db.select({ l: persetujuanLembur, nama: karyawan.namaLengkap, pemilik: appUser.role })
    .from(persetujuanLembur)
    .innerJoin(karyawan, eq(karyawan.employeeId, persetujuanLembur.employeeId))
    .leftJoin(appUser, eq(appUser.employeeId, persetujuanLembur.employeeId))
    .where(eq(persetujuanLembur.status, 'PENDING'))
    .orderBy(asc(persetujuanLembur.workDate));
  const lembur: ItemLembur[] = lmb.map(({ l, nama, pemilik }) => {
    const alasanTidak = alasanTidakBoleh(penyetuju, { employeeId: l.employeeId, pemilikRole: (pemilik as Role | null) ?? null });
    return {
      overtimeId: l.overtimeId, employeeId: l.employeeId, nama, workDate: l.workDate, kandidat: l.candidateMinutes,
      alasan: l.reason, bolehAksi: alasanTidak == null, alasanTidak,
    };
  });

  return { koreksi, ditandai, lembur };
}

// ---------------------------------------------------------------------------
// Menerapkan koreksi / manual → baris absensi
// ---------------------------------------------------------------------------

type BarisKoreksi = typeof pengajuanKoreksi.$inferSelect;

async function terapkanKoreksi(tx: Tx, r: BarisKoreksi, sekarang: Date): Promise<string> {
  const aktif = await tx.select().from(absensi).where(and(
    eq(absensi.employeeId, r.employeeId), eq(absensi.workDate, r.workDate), inArray(absensi.validationStatus, ['VALID', 'DITANDAI']),
  )).for('update');
  const masuk = aktif.find((a) => a.attendanceType === 'IN');
  const pulang = aktif.find((a) => a.attendanceType === 'OUT');

  if (r.correctionType === 'BATALKAN_TRANSAKSI') {
    const target = aktif.find((a) => a.attendanceId === r.attendanceId);
    if (!target) throw new GalatAturan('Data absensi sudah berubah — pengajuan ini tidak bisa diterapkan.');
    await tx.update(absensi).set({ validationStatus: 'DIBATALKAN' }).where(eq(absensi.attendanceId, target.attendanceId));
    return target.attendanceId;
  }

  const tipe = r.correctionType.endsWith('_IN') ? 'IN' : 'OUT';
  const waktu = r.requestedTimestamp;
  if (!waktu) throw new GalatAturan('Pengajuan tidak memiliki jam.');
  if (tipe === 'OUT' && masuk && waktu <= masuk.serverTimestamp && r.correctionType !== 'UBAH_WAKTU_IN') {
    throw new GalatAturan('Jam pulang harus setelah jam masuk.');
  }
  if (tipe === 'IN' && pulang && waktu >= pulang.serverTimestamp) throw new GalatAturan('Jam masuk harus sebelum jam pulang.');

  const [kar] = await tx.select().from(karyawan).where(eq(karyawan.employeeId, r.employeeId));
  const j = kar ? await jadwalHari(tx, kar, r.workDate) : null;
  const barisBaru = buatId('ABS', sekarang);
  const [pengaju] = await tx.select({ employeeId: appUser.employeeId }).from(appUser).where(eq(appUser.userId, r.submittedBy));
  const sumber = r.correctionType.startsWith('MANUAL') && pengaju && pengaju.employeeId !== r.employeeId ? 'MANUAL' : 'KOREKSI';

  if (r.correctionType === 'UBAH_WAKTU_IN' || r.correctionType === 'UBAH_WAKTU_OUT') {
    const lama = aktif.find((a) => a.attendanceId === r.attendanceId);
    if (!lama) throw new GalatAturan('Data absensi sudah berubah — pengajuan ini tidak bisa diterapkan.');
    // Lama dinonaktifkan dulu (indeks unik parsial hanya mengizinkan satu yang aktif); FK superseded_by ditunda.
    await tx.update(absensi).set({ validationStatus: 'DIGANTIKAN', supersededBy: barisBaru }).where(eq(absensi.attendanceId, lama.attendanceId));
  } else {
    if (r.correctionType === 'MANUAL_IN' && masuk) throw new GalatAturan('Sudah ada absen masuk di tanggal ini.');
    if (r.correctionType === 'MANUAL_OUT' && pulang) throw new GalatAturan('Sudah ada absen pulang di tanggal ini.');
  }

  await tx.insert(absensi).values({
    attendanceId: barisBaru, employeeId: r.employeeId, workDate: r.workDate, attendanceType: tipe,
    serverTimestamp: waktu, shiftId: j?.shift?.shiftId ?? masuk?.shiftId ?? null,
    locationId: r.requestedLocationId ?? null, geofenceResult: 'TIDAK_BERLAKU', validationStatus: 'VALID',
    source: sumber, correctionId: r.correctionId, createdBy: r.submittedBy, createdAt: sekarang, photoCheck: 'TIDAK_BERLAKU',
  });
  return barisBaru;
}

// ---------------------------------------------------------------------------
// Keputusan
// ---------------------------------------------------------------------------

export type Keputusan = 'SETUJU' | 'TOLAK';

export async function putuskanKoreksi(k: KonteksSesi, correctionId: string, keputusan: Keputusan, catatan: string | undefined, ip: string | null, sekarang = new Date()) {
  await tanganiKonflik(() => db.transaction(async (tx) => {
    const [r] = await tx.select().from(pengajuanKoreksi).where(eq(pengajuanKoreksi.correctionId, correctionId)).for('update');
    if (!r) throw new GalatAturan('Pengajuan tidak ditemukan.');
    if (r.status !== 'PENDING') throw new GalatAturan('Pengajuan ini sudah diputuskan.');
    const tolak = alasanTidakBoleh({ role: k.role, userId: k.userId, employeeId: k.employeeId }, {
      employeeId: r.employeeId, pemilikRole: await roleAkun(tx, r.employeeId), pengajuUserId: r.submittedBy,
      penyetujuWajib: r.requiredApproverRole as 'ADMIN' | 'SUPERVISOR' | null,
    });
    if (tolak) throw new GalatAturan(tolak);

    let hasilId: string | null = null;
    let note = (catatan ?? '').trim() || null;
    if (keputusan === 'TOLAK') {
      note = wajibCatatan(catatan, 'Alasan penolakan wajib diisi.');
    } else {
      await pastikanTidakTerkunci(tx, r.employeeId, r.workDate);
      hasilId = await terapkanKoreksi(tx, r, sekarang);
    }
    await tx.update(pengajuanKoreksi).set({
      status: keputusan === 'SETUJU' ? 'DISETUJUI' : 'DITOLAK', reviewedBy: k.userId, reviewedAt: sekarang, reviewNote: note, resultAttendanceId: hasilId,
    }).where(eq(pengajuanKoreksi.correctionId, correctionId));
    if (keputusan === 'SETUJU') await hitungUlangHari(tx, r.employeeId, r.workDate, sekarang);
    await catatLog({
      actorUserId: k.userId, actorRole: k.role, action: keputusan === 'SETUJU' ? 'SETUJUI_KOREKSI' : 'TOLAK_KOREKSI',
      entityType: 'pengajuan_koreksi', entityId: correctionId, afterValue: { jenis: r.correctionType, workDate: r.workDate, hasil: hasilId },
      result: 'BERHASIL', ip, notes: note,
    }, tx);
  }));
}

export async function putuskanDitandai(k: KonteksSesi, attendanceId: string, keputusan: 'TERIMA' | 'TOLAK', catatan: string | undefined, ip: string | null, sekarang = new Date()) {
  await db.transaction(async (tx) => {
    const [a] = await tx.select().from(absensi).where(eq(absensi.attendanceId, attendanceId)).for('update');
    if (!a) throw new GalatAturan('Absensi tidak ditemukan.');
    if (a.validationStatus !== 'DITANDAI') throw new GalatAturan('Absensi ini sudah tidak berstatus ditandai.');
    const tolak = alasanTidakBoleh({ role: k.role, userId: k.userId, employeeId: k.employeeId }, {
      employeeId: a.employeeId, pemilikRole: await roleAkun(tx, a.employeeId),
    });
    if (tolak) throw new GalatAturan(tolak);
    await pastikanTidakTerkunci(tx, a.employeeId, a.workDate);

    let note: string | null = null;
    if (keputusan === 'TERIMA') {
      await tx.update(absensi).set({ validationStatus: 'VALID' }).where(eq(absensi.attendanceId, attendanceId));
    } else {
      note = wajibCatatan(catatan, 'Alasan penolakan wajib diisi.');
      await tx.update(absensi).set({
        validationStatus: 'DIBATALKAN', flagReason: `${a.flagReason ?? ''}${a.flagReason ? ' | ' : ''}Ditolak: ${note}`,
      }).where(eq(absensi.attendanceId, attendanceId));
    }
    await hitungUlangHari(tx, a.employeeId, a.workDate, sekarang);
    await catatLog({
      actorUserId: k.userId, actorRole: k.role, action: keputusan === 'TERIMA' ? 'TERIMA_DITANDAI' : 'TOLAK_DITANDAI',
      entityType: 'absensi', entityId: attendanceId, beforeValue: { status: 'DITANDAI', alasan: a.flagReason },
      afterValue: { status: keputusan === 'TERIMA' ? 'VALID' : 'DIBATALKAN' }, result: 'BERHASIL', ip, notes: note,
    }, tx);
  });
}

export async function putuskanLembur(
  k: KonteksSesi, overtimeId: string, keputusan: Keputusan, menit: number | undefined, catatan: string | undefined, ip: string | null, sekarang = new Date(),
) {
  await db.transaction(async (tx) => {
    const [l] = await tx.select().from(persetujuanLembur).where(eq(persetujuanLembur.overtimeId, overtimeId)).for('update');
    if (!l) throw new GalatAturan('Pengajuan lembur tidak ditemukan.');
    if (l.status !== 'PENDING') throw new GalatAturan('Pengajuan lembur ini sudah diputuskan.');
    const tolak = alasanTidakBoleh({ role: k.role, userId: k.userId, employeeId: k.employeeId }, {
      employeeId: l.employeeId, pemilikRole: await roleAkun(tx, l.employeeId),
    });
    if (tolak) throw new GalatAturan(tolak);
    await pastikanTidakTerkunci(tx, l.employeeId, l.workDate);

    let note = (catatan ?? '').trim() || null;
    let setuju: number | null = null;
    if (keputusan === 'TOLAK') {
      note = wajibCatatan(catatan, 'Alasan penolakan wajib diisi.');
    } else {
      if (menit == null || !Number.isInteger(menit) || menit <= 0) throw new GalatAturan('Isi menit lembur yang disetujui (lebih dari 0).');
      if (menit > l.candidateMinutes) throw new GalatAturan(`Menit disetujui tidak boleh melebihi kandidat (${l.candidateMinutes} menit).`);
      setuju = menit;
    }
    await tx.update(persetujuanLembur).set({
      status: keputusan === 'SETUJU' ? 'DISETUJUI' : 'DITOLAK', approvedMinutes: setuju ?? 0,
      reviewedBy: k.userId, reviewedAt: sekarang, reviewNote: note,
    }).where(eq(persetujuanLembur.overtimeId, overtimeId));
    await hitungUlangHari(tx, l.employeeId, l.workDate, sekarang);
    await catatLog({
      actorUserId: k.userId, actorRole: k.role, action: keputusan === 'SETUJU' ? 'SETUJUI_LEMBUR' : 'TOLAK_LEMBUR',
      entityType: 'persetujuan_lembur', entityId: overtimeId,
      afterValue: { kandidat: l.candidateMinutes, disetujui: setuju ?? 0, workDate: l.workDate }, result: 'BERHASIL', ip, notes: note,
    }, tx);
  });
}

// ---------------------------------------------------------------------------
// Input absensi manual (7.4)
// ---------------------------------------------------------------------------

export interface InputManual {
  employeeId: string;
  jenis: Extract<JenisKoreksiKaryawan, 'MANUAL_IN' | 'MANUAL_OUT'>;
  workDate: string;
  jam: string;
  alasan: string;
}

/**
 * Admin → siapa pun (termasuk diri sendiri), perlu persetujuan Supervisor.
 * Supervisor → karyawan lain: langsung berlaku (tercatat di log); dirinya sendiri: perlu persetujuan Admin.
 * Admin untuk akun Supervisor ditolak: Supervisor tidak boleh menyetujui miliknya sendiri, jadi Supervisor menginputnya sendiri (disetujui Admin).
 */
export async function inputManual(k: KonteksSesi, input: InputManual, ip: string | null, sekarang = new Date()): Promise<{ correctionId: string; langsung: boolean }> {
  if (k.role !== 'ADMIN' && k.role !== 'SUPERVISOR') throw new GalatAturan('Anda tidak berhak menginput absensi manual.');
  if (input.jenis !== 'MANUAL_IN' && input.jenis !== 'MANUAL_OUT') throw new GalatAturan('Jenis tidak dikenal.');
  const [kar] = await db.select().from(karyawan).where(eq(karyawan.employeeId, input.employeeId));
  if (!kar) throw new GalatAturan('Karyawan tidak ditemukan.');
  const pemilikRole = await roleAkun(db, input.employeeId);
  const diriSendiri = input.employeeId === k.employeeId;

  if (k.role === 'ADMIN' && pemilikRole === 'SUPERVISOR') {
    throw new GalatAturan('Absensi manual untuk Supervisor diinput oleh Supervisor sendiri (lalu disetujui Admin).');
  }

  const r = await validasiPengajuan(input.employeeId, input, sekarang);
  const langsung = k.role === 'SUPERVISOR' && !diriSendiri;
  const correctionId = buatId('KOR', sekarang);
  const penyetujuWajib = k.role === 'SUPERVISOR' ? 'ADMIN' : penyetujuDariPemilik(pemilikRole);

  await tanganiKonflik(() => db.transaction(async (tx) => {
    await tx.insert(pengajuanKoreksi).values({
      correctionId, employeeId: r.employeeId, workDate: r.workDate, correctionType: r.jenis, attendanceId: null,
      requestedTimestamp: r.waktu, requestedLocationId: r.lokasiId, reason: r.alasan,
      submittedBy: k.userId, submittedByRole: k.role, submittedAt: sekarang, requiredApproverRole: penyetujuWajib,
      status: langsung ? 'DISETUJUI' : 'PENDING',
      ...(langsung ? { reviewedBy: k.userId, reviewedAt: sekarang, reviewNote: 'Input langsung oleh Supervisor' } : {}),
    });
    if (langsung) {
      const [baris] = await tx.select().from(pengajuanKoreksi).where(eq(pengajuanKoreksi.correctionId, correctionId));
      const hasil = await terapkanKoreksi(tx, baris, sekarang);
      await tx.update(pengajuanKoreksi).set({ resultAttendanceId: hasil }).where(eq(pengajuanKoreksi.correctionId, correctionId));
      await hitungUlangHari(tx, r.employeeId, r.workDate, sekarang);
    }
    await catatLog({
      actorUserId: k.userId, actorRole: k.role, action: langsung ? 'INPUT_MANUAL_LANGSUNG' : 'INPUT_MANUAL_AJUKAN',
      entityType: 'pengajuan_koreksi', entityId: correctionId,
      afterValue: { employeeId: r.employeeId, jenis: r.jenis, workDate: r.workDate, jam: jamWib(r.waktu) }, result: 'BERHASIL', ip, notes: r.alasan,
    }, tx);
  }));
  return { correctionId, langsung };
}

export async function daftarKaryawanUntukManual() {
  return db.select({ employeeId: karyawan.employeeId, nama: karyawan.namaLengkap, jabatan: karyawan.jabatan })
    .from(karyawan).where(eq(karyawan.statusKaryawan, 'AKTIF')).orderBy(asc(karyawan.employeeId));
}
