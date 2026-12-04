/**
 * Pengajuan koreksi / lupa absen oleh pemilik absensi (Bagian 7.3).
 * Penyetujuan ada di M5 (Persetujuan). Di sini: ajukan & batalkan milik sendiri.
 */
import 'server-only';
import { and, desc, eq, gte, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { absensi, karyawan, pengajuanKoreksi, perhitunganHarian } from '@/lib/db/schema';
import { catatLog } from '@/lib/audit';
import { GalatAturan } from '@/lib/galat';
import { buatId } from '@/lib/id';
import { jadwalHari } from '@/lib/domain/jadwal';
import type { KonteksSesi } from '@/lib/auth/layanan';
import { jamKeMenit, jamWib, tambahHari, tanggalWib, validJam, validTanggal, wibKeInstan } from '@/lib/waktu';

export const JENIS_KOREKSI_KARYAWAN = ['MANUAL_IN', 'MANUAL_OUT', 'UBAH_WAKTU_IN', 'UBAH_WAKTU_OUT'] as const;
export type JenisKoreksiKaryawan = (typeof JENIS_KOREKSI_KARYAWAN)[number];
export const JENIS_KOREKSI = [...JENIS_KOREKSI_KARYAWAN, 'BATALKAN_TRANSAKSI'] as const;
export type JenisKoreksi = (typeof JENIS_KOREKSI)[number];
export const BATAS_HARI_KOREKSI = 62;

export interface InputKoreksi {
  jenis: JenisKoreksiKaryawan;
  workDate: string;
  jam: string;
  alasan: string;
}

/** Tanggal kerja terkunci payroll? */
export async function tanggalTerkunci(employeeId: string, workDate: string): Promise<boolean> {
  const [r] = await db.select({ s: perhitunganHarian.calcStatus }).from(perhitunganHarian)
    .where(and(eq(perhitunganHarian.employeeId, employeeId), eq(perhitunganHarian.workDate, workDate)));
  return r?.s === 'TERKUNCI';
}

export interface RencanaPengajuan {
  jenis: JenisKoreksiKaryawan;
  employeeId: string;
  workDate: string;
  attendanceId: string | null;
  waktu: Date;
  tanggalJam: string;
  lokasiId: string | null;
  alasan: string;
}

/**
 * Validasi bersama untuk koreksi karyawan (7.3) dan absensi manual (7.4):
 * rentang tanggal, terkunci, keberadaan absen, jam pulang lintas hari, jam belum terjadi, duplikat PENDING.
 */
export async function validasiPengajuan(
  employeeId: string, input: InputKoreksi, sekarang = new Date(),
): Promise<RencanaPengajuan> {
  const { jenis, workDate, jam } = input;
  const alasan = input.alasan.trim();
  if (!JENIS_KOREKSI_KARYAWAN.includes(jenis)) throw new GalatAturan('Jenis koreksi tidak dikenal.');
  if (!validTanggal(workDate)) throw new GalatAturan('Tanggal tidak valid.');
  if (!validJam(jam)) throw new GalatAturan('Jam tidak valid (HH:mm).');
  if (alasan.length < 5) throw new GalatAturan('Alasan wajib diisi (minimal 5 karakter).');
  const hariIni = tanggalWib(sekarang);
  if (workDate > hariIni) throw new GalatAturan('Tidak bisa mengajukan untuk tanggal yang akan datang.');
  if (workDate < tambahHari(hariIni, -BATAS_HARI_KOREKSI)) throw new GalatAturan(`Maksimal ${BATAS_HARI_KOREKSI} hari ke belakang.`);
  if (await tanggalTerkunci(employeeId, workDate)) {
    throw new GalatAturan('Tanggal ini sudah dibayar di payroll (terkunci). Perubahan hanya lewat penyesuaian di payroll berikutnya.');
  }

  const [kar] = await db.select().from(karyawan).where(eq(karyawan.employeeId, employeeId));
  if (!kar) throw new GalatAturan('Karyawan tidak ditemukan.');
  const aktif = await db.select().from(absensi).where(and(
    eq(absensi.employeeId, employeeId), eq(absensi.workDate, workDate), inArray(absensi.validationStatus, ['VALID', 'DITANDAI']),
  ));
  const masuk = aktif.find((a) => a.attendanceType === 'IN');
  const pulang = aktif.find((a) => a.attendanceType === 'OUT');
  const tipe = jenis.endsWith('_IN') ? 'IN' : 'OUT';

  let attendanceId: string | null = null;
  if (jenis === 'MANUAL_IN' && masuk) throw new GalatAturan('Sudah ada absen masuk di tanggal ini — gunakan "Ubah jam masuk".');
  if (jenis === 'MANUAL_OUT' && pulang) throw new GalatAturan('Sudah ada absen pulang di tanggal ini — gunakan "Ubah jam pulang".');
  if (jenis === 'UBAH_WAKTU_IN') {
    if (!masuk) throw new GalatAturan('Belum ada absen masuk di tanggal ini — gunakan "Absen masuk manual".');
    attendanceId = masuk.attendanceId;
  }
  if (jenis === 'UBAH_WAKTU_OUT') {
    if (!pulang) throw new GalatAturan('Belum ada absen pulang di tanggal ini — gunakan "Absen pulang manual".');
    attendanceId = pulang.attendanceId;
  }

  // Jam pulang pada shift malam / lebih awal dari jam masuk = hari berikutnya
  let tanggalJam = workDate;
  if (tipe === 'OUT') {
    const j = await jadwalHari(db, kar, workDate);
    const jamMasuk = masuk ? jamWib(masuk.serverTimestamp) : j.shift?.jamMulai ?? null;
    if ((j.shift?.lintasHari && jamKeMenit(jam) <= jamKeMenit(j.shift.jamMulai)) || (jamMasuk && jamKeMenit(jam) <= jamKeMenit(jamMasuk))) {
      tanggalJam = tambahHari(workDate, 1);
    }
  }
  const waktu = wibKeInstan(tanggalJam, jam);
  if (waktu > sekarang) throw new GalatAturan('Jam yang diajukan belum terjadi.');
  if (tipe === 'OUT' && masuk && waktu <= masuk.serverTimestamp) throw new GalatAturan('Jam pulang harus setelah jam masuk.');
  if (tipe === 'IN' && pulang && waktu >= pulang.serverTimestamp) throw new GalatAturan('Jam masuk harus sebelum jam pulang.');

  const [dobel] = await db.select({ id: pengajuanKoreksi.correctionId }).from(pengajuanKoreksi).where(and(
    eq(pengajuanKoreksi.employeeId, employeeId), eq(pengajuanKoreksi.workDate, workDate),
    eq(pengajuanKoreksi.correctionType, jenis), eq(pengajuanKoreksi.status, 'PENDING'),
  ));
  if (dobel) throw new GalatAturan('Pengajuan yang sama untuk tanggal ini masih menunggu persetujuan.');

  return {
    jenis, employeeId, workDate, attendanceId, waktu, tanggalJam, alasan,
    lokasiId: masuk?.locationId ?? kar.defaultLocationId ?? null,
  };
}

export async function ajukanKoreksi(k: KonteksSesi, input: InputKoreksi, ip: string | null, sekarang = new Date()): Promise<string> {
  if (!JENIS_KOREKSI_KARYAWAN.includes(input.jenis)) throw new GalatAturan('Jenis koreksi tidak dikenal.');
  const r = await validasiPengajuan(k.employeeId, input, sekarang);
  const correctionId = buatId('KOR', sekarang);
  await db.transaction(async (tx) => {
    await tx.insert(pengajuanKoreksi).values({
      correctionId, employeeId: r.employeeId, workDate: r.workDate, correctionType: r.jenis, attendanceId: r.attendanceId,
      requestedTimestamp: r.waktu, requestedLocationId: r.lokasiId,
      reason: r.alasan, submittedBy: k.userId, submittedByRole: k.role, submittedAt: sekarang,
      // Milik Supervisor disetujui Admin; selain itu oleh Supervisor
      requiredApproverRole: k.role === 'SUPERVISOR' ? 'ADMIN' : 'SUPERVISOR',
      status: 'PENDING',
    });
    await catatLog({
      actorUserId: k.userId, actorRole: k.role, action: 'AJUKAN_KOREKSI', entityType: 'pengajuan_koreksi', entityId: correctionId,
      afterValue: { jenis: r.jenis, workDate: r.workDate, jam: jamWib(r.waktu), tanggalJam: r.tanggalJam }, result: 'BERHASIL', ip,
    }, tx);
  });
  return correctionId;
}

export async function batalkanKoreksiSendiri(k: KonteksSesi, correctionId: string, ip: string | null) {
  await db.transaction(async (tx) => {
    const [r] = await tx.select().from(pengajuanKoreksi).where(eq(pengajuanKoreksi.correctionId, correctionId)).for('update');
    if (!r || r.employeeId !== k.employeeId) throw new GalatAturan('Pengajuan tidak ditemukan.');
    if (r.status !== 'PENDING') throw new GalatAturan('Hanya pengajuan yang masih menunggu yang bisa dibatalkan.');
    await tx.update(pengajuanKoreksi).set({ status: 'DIBATALKAN', reviewedBy: k.userId, reviewedAt: new Date(), reviewNote: 'Dibatalkan oleh pengaju' })
      .where(eq(pengajuanKoreksi.correctionId, correctionId));
    await catatLog({ actorUserId: k.userId, actorRole: k.role, action: 'BATALKAN_KOREKSI', entityType: 'pengajuan_koreksi', entityId: correctionId, result: 'BERHASIL', ip }, tx);
  });
}

export async function koreksiSaya(employeeId: string, sejak: string) {
  return db.select().from(pengajuanKoreksi)
    .where(and(eq(pengajuanKoreksi.employeeId, employeeId), gte(pengajuanKoreksi.workDate, sejak)))
    .orderBy(desc(pengajuanKoreksi.submittedAt)).limit(20);
}
