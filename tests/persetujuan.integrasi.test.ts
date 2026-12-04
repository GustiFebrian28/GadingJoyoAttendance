/**
 * Integrasi M5: persetujuan koreksi / ditandai / lembur, absensi manual (empat kombinasi penginput), Tetapkan OFF.
 * Basis: Senin 2026-11-23, shift SH-01 07:00–16:00, upah 90.000. "Sekarang" = 2026-11-24 10:00 WIB.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq, inArray, like, or } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import {
  absensi, appUser, karyawan, logAktivitas, payrollDetail, payrollRun, pengajuanKoreksi, pengaturan,
  perhitunganHarian, persetujuanLembur, riwayatTarif,
} from '@/lib/db/schema';
import type { KonteksSesi } from '@/lib/auth/layanan';
import { ajukanKoreksi } from '@/lib/domain/koreksi';
import { hitungUlangHari } from '@/lib/domain/rekapHarian';
import { inputManual, putuskanDitandai, putuskanKoreksi, putuskanLembur } from '@/lib/domain/persetujuan';
import { tetapkanOff } from '@/lib/domain/pantau';
import { wibKeInstan } from '@/lib/waktu';

const EMP = 'GJ-921';
const ADM = 'GJ-922';
const SPV = 'GJ-923';
const SEMUA = [EMP, ADM, SPV];
const HARI = '2026-11-23';
const NOW = wibKeInstan('2026-11-24', '10:00');

let dbSiap = false;
try {
  await db.execute('select 1');
  const [s] = await db.select().from(pengaturan).where(eq(pengaturan.settingKey, 'GPS_DEFAULT_RADIUS_METER'));
  dbSiap = !!s?.settingValue;
} catch {
  dbSiap = false;
}

const ctx = (employeeId: string, role: KonteksSesi['role']): KonteksSesi => ({
  sessionId: `SES-UJI-${employeeId}`, userId: `USR-UJI-${employeeId}`, employeeId, role, mustChangePin: false,
  namaLengkap: `Uji ${employeeId}`, namaPanggilan: null,
});
const kEmp = ctx(EMP, 'EMPLOYEE');
const kAdm = ctx(ADM, 'ADMIN');
const kSpv = ctx(SPV, 'SUPERVISOR');

const W = (tgl: string, jam: string) => wibKeInstan(tgl, jam);
let urut = 0;

async function sisip(tipe: 'IN' | 'OUT', tgl: string, jam: string, o: Partial<typeof absensi.$inferInsert> = {}) {
  const id = `ABS-UJI-${++urut}-${tipe}`;
  await db.insert(absensi).values({
    attendanceId: id, employeeId: EMP, workDate: tgl, attendanceType: tipe, serverTimestamp: W(tgl, jam), shiftId: 'SH-01', locationId: 'LOK-01',
    geofenceResult: 'DALAM_RADIUS', validationStatus: 'VALID', source: 'GPS', photoCheck: 'OK', ...o,
  });
  return id;
}
const rekap = (tgl = HARI, emp = EMP) => db.transaction((tx) => hitungUlangHari(tx, emp, tgl, NOW));
async function hari(tgl = HARI, emp = EMP) {
  const [r] = await db.select().from(perhitunganHarian).where(and(eq(perhitunganHarian.employeeId, emp), eq(perhitunganHarian.workDate, tgl)));
  return r ?? null;
}
async function aktif(tipe: 'IN' | 'OUT', emp = EMP, tgl = HARI) {
  const [r] = await db.select().from(absensi).where(and(
    eq(absensi.employeeId, emp), eq(absensi.workDate, tgl), eq(absensi.attendanceType, tipe), inArray(absensi.validationStatus, ['VALID', 'DITANDAI']),
  ));
  return r ?? null;
}

async function bersihkanTransaksi() {
  await db.delete(persetujuanLembur).where(inArray(persetujuanLembur.employeeId, SEMUA));
  await db.delete(perhitunganHarian).where(inArray(perhitunganHarian.employeeId, SEMUA));
  await db.delete(payrollDetail).where(inArray(payrollDetail.employeeId, SEMUA));
  await db.delete(payrollRun).where(like(payrollRun.payrollRunId, 'RUN-UJI-M5%'));
  // absensi ↔ pengajuan_koreksi saling merujuk: putus dulu rujukannya
  await db.update(absensi).set({ supersededBy: null, correctionId: null }).where(inArray(absensi.employeeId, SEMUA));
  await db.update(pengajuanKoreksi).set({ attendanceId: null, resultAttendanceId: null }).where(inArray(pengajuanKoreksi.employeeId, SEMUA));
  await db.delete(absensi).where(inArray(absensi.employeeId, SEMUA));
  await db.delete(pengajuanKoreksi).where(inArray(pengajuanKoreksi.employeeId, SEMUA));
}

async function bersihkanSemua() {
  await bersihkanTransaksi();
  const u = SEMUA.map((e) => `USR-UJI-${e}`);
  await db.delete(logAktivitas).where(or(inArray(logAktivitas.actorUserId, u), inArray(logAktivitas.entityId, u)));
  await db.delete(logAktivitas).where(or(like(logAktivitas.entityId, 'KOR-%'), like(logAktivitas.entityId, 'ABS-UJI-%'), like(logAktivitas.entityId, 'LMB-%'), like(logAktivitas.entityId, 'HRN-%')));
  await db.delete(appUser).where(inArray(appUser.employeeId, SEMUA));
  await db.delete(riwayatTarif).where(inArray(riwayatTarif.employeeId, SEMUA));
  await db.delete(karyawan).where(inArray(karyawan.employeeId, SEMUA));
}

describe.skipIf(!dbSiap)('persetujuan & input manual — integrasi DB', () => {
  const simpan: Record<string, string | null> = {};

  beforeAll(async () => {
    for (const r of await db.select().from(pengaturan)) simpan[r.settingKey] = r.settingValue;
    await bersihkanSemua();
    for (const [id, nama, role] of [[EMP, 'Uji Karyawan', 'EMPLOYEE'], [ADM, 'Uji Admin', 'ADMIN'], [SPV, 'Uji Supervisor', 'SUPERVISOR']] as const) {
      await db.insert(karyawan).values({
        employeeId: id, namaLengkap: nama, statusKaryawan: 'AKTIF', tanggalMasuk: '2026-01-01',
        defaultShiftId: 'SH-01', defaultLocationId: 'LOK-01', hariKerjaDefault: 'SEN,SEL,RAB,KAM,JUM,SAB',
      });
      await db.insert(riwayatTarif).values({ wageHistoryId: `TRF-UJI-${id}`, employeeId: id, effectiveStartDate: '2026-01-01', dailyWage: '90000' });
      await db.insert(appUser).values({ userId: `USR-UJI-${id}`, employeeId: id, loginId: id, role, pinHash: 'x', mustChangePin: false });
    }
  });

  afterAll(async () => {
    await bersihkanSemua();
  });

  beforeEach(bersihkanTransaksi);

  it('koreksi karyawan: hanya Supervisor memutuskan; tolak wajib alasan; setuju membuat absen KOREKSI & hitung ulang', async () => {
    await sisip('IN', HARI, '07:00');
    await rekap();
    expect(await hari()).toMatchObject({ statusHari: 'BELUM_LENGKAP' });
    const id = await ajukanKoreksi(kEmp, { jenis: 'MANUAL_OUT', workDate: HARI, jam: '16:00', alasan: 'Lupa absen pulang' }, null, NOW);

    await expect(putuskanKoreksi(kAdm, id, 'SETUJU', undefined, null, NOW)).rejects.toThrow(/Supervisor/);
    await expect(putuskanKoreksi(kEmp, id, 'SETUJU', undefined, null, NOW)).rejects.toThrow(/tidak berhak/);
    await expect(putuskanKoreksi(kSpv, id, 'TOLAK', '  ', null, NOW)).rejects.toThrow(/Alasan penolakan/);

    await putuskanKoreksi(kSpv, id, 'SETUJU', undefined, null, NOW);
    const out = await aktif('OUT');
    expect(out).toMatchObject({ source: 'KOREKSI', validationStatus: 'VALID', geofenceResult: 'TIDAK_BERLAKU', photoCheck: 'TIDAK_BERLAKU', correctionId: id });
    expect(out!.serverTimestamp.getTime()).toBe(W(HARI, '16:00').getTime());
    expect(await hari()).toMatchObject({ statusHari: 'HADIR', calcStatus: 'DIHITUNG', recognizedMinutes: 540 });
    const [p] = await db.select().from(pengajuanKoreksi).where(eq(pengajuanKoreksi.correctionId, id));
    expect(p).toMatchObject({ status: 'DISETUJUI', reviewedBy: kSpv.userId, resultAttendanceId: out!.attendanceId });
    await expect(putuskanKoreksi(kSpv, id, 'SETUJU', undefined, null, NOW)).rejects.toThrow(/sudah diputuskan/);
  });

  it('koreksi ubah jam masuk: baris lama DIGANTIKAN + superseded_by, telat dihitung ulang', async () => {
    const lama = await sisip('IN', HARI, '07:00');
    await sisip('OUT', HARI, '16:00');
    await rekap();
    const id = await ajukanKoreksi(kEmp, { jenis: 'UBAH_WAKTU_IN', workDate: HARI, jam: '07:30', alasan: 'Jam masuk salah tercatat' }, null, NOW);
    await putuskanKoreksi(kSpv, id, 'SETUJU', undefined, null, NOW);
    const [baris] = await db.select().from(absensi).where(eq(absensi.attendanceId, lama));
    const baru = await aktif('IN');
    expect(baris).toMatchObject({ validationStatus: 'DIGANTIKAN', supersededBy: baru!.attendanceId });
    expect(baru).toMatchObject({ source: 'KOREKSI' });
    expect(await hari()).toMatchObject({ lateMinutes: 30 });
  });

  it('koreksi ditolak lalu tidak mengubah absensi; tanggal terkunci tidak bisa disetujui', async () => {
    await sisip('IN', HARI, '07:00');
    await rekap();
    const id = await ajukanKoreksi(kEmp, { jenis: 'MANUAL_OUT', workDate: HARI, jam: '16:00', alasan: 'Lupa absen pulang' }, null, NOW);
    await putuskanKoreksi(kSpv, id, 'TOLAK', 'Bukti tidak cukup', null, NOW);
    expect(await aktif('OUT')).toBeNull();
    const [p] = await db.select().from(pengajuanKoreksi).where(eq(pengajuanKoreksi.correctionId, id));
    expect(p).toMatchObject({ status: 'DITOLAK', reviewNote: 'Bukti tidak cukup' });

    const id2 = await ajukanKoreksi(kEmp, { jenis: 'MANUAL_OUT', workDate: HARI, jam: '16:00', alasan: 'Ajukan lagi dengan bukti' }, null, NOW);
    await db.insert(payrollRun).values({ payrollRunId: 'RUN-UJI-M5-1', runType: 'REGULER', periodStart: '2026-11-17', periodEnd: '2026-11-23', status: 'DISETUJUI' });
    await db.insert(payrollDetail).values({ payrollId: 'PAY-UJI-M5-1', payrollRunId: 'RUN-UJI-M5-1', runType: 'REGULER', employeeId: EMP, periodStart: '2026-11-17', periodEnd: '2026-11-23' });
    await db.update(perhitunganHarian).set({ calcStatus: 'TERKUNCI', payrollId: 'PAY-UJI-M5-1' }).where(and(eq(perhitunganHarian.employeeId, EMP), eq(perhitunganHarian.workDate, HARI)));
    await expect(putuskanKoreksi(kSpv, id2, 'SETUJU', undefined, null, NOW)).rejects.toThrow(/terkunci/);
    expect(await aktif('OUT')).toBeNull();
  });

  it('absensi ditandai: Terima → VALID; Tolak (alasan wajib) → DIBATALKAN; tidak ada hak untuk Admin atas milik karyawan', async () => {
    const masuk = await sisip('IN', HARI, '07:00', { validationStatus: 'DITANDAI', flagReason: 'Di luar radius (200 m)' });
    await sisip('OUT', HARI, '16:00');
    await rekap();
    expect(await hari()).toMatchObject({ statusHari: 'PERLU_REVIEW' });

    await expect(putuskanDitandai(kAdm, masuk, 'TERIMA', undefined, null, NOW)).rejects.toThrow(/Supervisor/);
    await putuskanDitandai(kSpv, masuk, 'TERIMA', undefined, null, NOW);
    expect((await aktif('IN'))!.validationStatus).toBe('VALID');
    expect(await hari()).toMatchObject({ statusHari: 'HADIR' });

    const tgl2 = '2026-11-24';
    const m2 = await sisip('IN', tgl2, '07:00', { validationStatus: 'DITANDAI', flagReason: 'GPS buruk' });
    await rekap(tgl2);
    await expect(putuskanDitandai(kSpv, m2, 'TOLAK', '', null, NOW)).rejects.toThrow(/Alasan penolakan/);
    await putuskanDitandai(kSpv, m2, 'TOLAK', 'Foto tidak sesuai', null, NOW);
    const [b] = await db.select().from(absensi).where(eq(absensi.attendanceId, m2));
    expect(b.validationStatus).toBe('DIBATALKAN');
    expect(b.flagReason).toContain('Ditolak: Foto tidak sesuai');
  });

  it('lembur: setuju sebagian, melebihi kandidat ditolak, tolak wajib alasan', async () => {
    await sisip('IN', HARI, '07:00');
    await sisip('OUT', HARI, '17:00'); // 60 menit kandidat
    await rekap();
    const [l] = await db.select().from(persetujuanLembur).where(eq(persetujuanLembur.employeeId, EMP));
    expect(l).toMatchObject({ status: 'PENDING', candidateMinutes: 60 });

    await expect(putuskanLembur(kAdm, l.overtimeId, 'SETUJU', 30, undefined, null, NOW)).rejects.toThrow(/Supervisor/);
    await expect(putuskanLembur(kSpv, l.overtimeId, 'SETUJU', 61, undefined, null, NOW)).rejects.toThrow(/melebihi/);
    await expect(putuskanLembur(kSpv, l.overtimeId, 'SETUJU', 0, undefined, null, NOW)).rejects.toThrow(/lebih dari 0/);
    await putuskanLembur(kSpv, l.overtimeId, 'SETUJU', 30, undefined, null, NOW);
    expect(await hari()).toMatchObject({ approvedOvertimeMinutes: 30 });
    expect(Number((await hari())!.overtimeAmount)).toBeGreaterThan(0);

    // Hari lain: ditolak → 0
    await sisip('IN', '2026-11-24', '07:00');
    await sisip('OUT', '2026-11-24', '17:00');
    await rekap('2026-11-24');
    const [l2] = await db.select().from(persetujuanLembur).where(and(eq(persetujuanLembur.employeeId, EMP), eq(persetujuanLembur.workDate, '2026-11-24')));
    await expect(putuskanLembur(kSpv, l2.overtimeId, 'TOLAK', undefined, '', null, NOW)).rejects.toThrow(/Alasan penolakan/);
    await putuskanLembur(kSpv, l2.overtimeId, 'TOLAK', undefined, 'Tidak ada perintah lembur', null, NOW);
    expect(await hari('2026-11-24')).toMatchObject({ approvedOvertimeMinutes: 0 });
    expect(Number((await hari('2026-11-24'))!.overtimeAmount)).toBe(0);
    await rekap('2026-11-24'); // hitung ulang tidak membuat pengajuan lembur baru
    const semua = await db.select().from(persetujuanLembur).where(and(eq(persetujuanLembur.employeeId, EMP), eq(persetujuanLembur.workDate, '2026-11-24')));
    expect(semua).toHaveLength(1);
  });

  it('absensi manual — empat kombinasi penginput', async () => {
    await sisip('IN', HARI, '07:00');

    // 1) Admin → karyawan: PENDING, disetujui Supervisor, source MANUAL
    const r1 = await inputManual(kAdm, { employeeId: EMP, jenis: 'MANUAL_OUT', workDate: HARI, jam: '16:00', alasan: 'HP karyawan rusak' }, null, NOW);
    expect(r1.langsung).toBe(false);
    expect(await aktif('OUT')).toBeNull();
    await expect(putuskanKoreksi(kAdm, r1.correctionId, 'SETUJU', undefined, null, NOW)).rejects.toThrow(/Anda buat sendiri|Supervisor/);
    await putuskanKoreksi(kSpv, r1.correctionId, 'SETUJU', undefined, null, NOW);
    expect(await aktif('OUT')).toMatchObject({ source: 'MANUAL', geofenceResult: 'TIDAK_BERLAKU', photoCheck: 'TIDAK_BERLAKU' });

    // 2) Supervisor → karyawan lain: langsung berlaku
    const r2 = await inputManual(kSpv, { employeeId: EMP, jenis: 'MANUAL_IN', workDate: '2026-11-24', jam: '07:00', alasan: 'GPS error, karyawan di lokasi' }, null, NOW);
    expect(r2.langsung).toBe(true);
    expect(await aktif('IN', EMP, '2026-11-24')).toMatchObject({ source: 'MANUAL' });
    const [p2] = await db.select().from(pengajuanKoreksi).where(eq(pengajuanKoreksi.correctionId, r2.correctionId));
    expect(p2).toMatchObject({ status: 'DISETUJUI', reviewNote: 'Input langsung oleh Supervisor' });

    // 3) Admin untuk diri sendiri → PENDING, disetujui Supervisor
    const r3 = await inputManual(kAdm, { employeeId: ADM, jenis: 'MANUAL_IN', workDate: HARI, jam: '07:00', alasan: 'Lupa absen masuk' }, null, NOW);
    expect(r3.langsung).toBe(false);
    await expect(putuskanKoreksi(kAdm, r3.correctionId, 'SETUJU', undefined, null, NOW)).rejects.toThrow(/sendiri/);
    await putuskanKoreksi(kSpv, r3.correctionId, 'SETUJU', undefined, null, NOW);
    expect(await aktif('IN', ADM)).toBeTruthy();

    // 4) Supervisor untuk diri sendiri → PENDING, hanya Admin yang menyetujui
    const r4 = await inputManual(kSpv, { employeeId: SPV, jenis: 'MANUAL_IN', workDate: HARI, jam: '07:00', alasan: 'Lupa absen masuk' }, null, NOW);
    expect(r4.langsung).toBe(false);
    await expect(putuskanKoreksi(kSpv, r4.correctionId, 'SETUJU', undefined, null, NOW)).rejects.toThrow(/sendiri/);
    await putuskanKoreksi(kAdm, r4.correctionId, 'SETUJU', undefined, null, NOW);
    expect(await aktif('IN', SPV)).toBeTruthy();

    // Admin tidak boleh menginput untuk Supervisor (tidak ada yang berhak menyetujuinya)
    await expect(inputManual(kAdm, { employeeId: SPV, jenis: 'MANUAL_OUT', workDate: HARI, jam: '16:00', alasan: 'Lupa absen pulang' }, null, NOW))
      .rejects.toThrow(/Supervisor sendiri/);
    // Karyawan biasa tidak boleh
    await expect(inputManual(kEmp, { employeeId: EMP, jenis: 'MANUAL_OUT', workDate: HARI, jam: '16:00', alasan: 'Lupa absen pulang' }, null, NOW))
      .rejects.toThrow(/tidak berhak/);
  });

  it('manual shift malam: jam pulang lebih awal dari jam masuk jatuh di hari berikutnya', async () => {
    // GJ-921 dipindah ke shift malam SH-02 (22:00–06:00) khusus tes ini
    await db.update(karyawan).set({ defaultShiftId: 'SH-02' }).where(eq(karyawan.employeeId, EMP));
    try {
      await sisip('IN', HARI, '22:00', { shiftId: 'SH-02' });
      const r = await inputManual(kSpv, { employeeId: EMP, jenis: 'MANUAL_OUT', workDate: HARI, jam: '06:00', alasan: 'Lupa absen pulang' }, null, NOW);
      expect(r.langsung).toBe(true);
      const out = await aktif('OUT');
      expect(out!.serverTimestamp.getTime()).toBe(W('2026-11-24', '06:00').getTime());
      expect(await hari()).toMatchObject({ statusHari: 'HADIR' });
    } finally {
      await db.update(karyawan).set({ defaultShiftId: 'SH-01' }).where(eq(karyawan.employeeId, EMP));
    }
  });

  it('Tetapkan OFF: hanya Supervisor, hanya BELUM_LENGKAP/PERLU_REVIEW, alasan wajib, tahan hitung ulang, lepas bila jadi lengkap', async () => {
    await sisip('IN', HARI, '07:00');
    await rekap();
    expect(await hari()).toMatchObject({ statusHari: 'BELUM_LENGKAP' });

    await expect(tetapkanOff(kAdm, EMP, HARI, 'Tidak masuk kerja', null, NOW)).rejects.toThrow(/Hanya Supervisor/);
    await expect(tetapkanOff(kSpv, EMP, HARI, 'x', null, NOW)).rejects.toThrow(/Alasan wajib/);
    await tetapkanOff(kSpv, EMP, HARI, 'Karyawan tidak masuk, tidak dibayar', null, NOW);
    expect(await hari()).toMatchObject({ statusHari: 'OFF', calcStatus: 'DIHITUNG', reviewFlag: false });
    expect(Number((await hari())!.wageAmount)).toBe(0);
    await expect(tetapkanOff(kSpv, EMP, HARI, 'Sekali lagi OFF', null, NOW)).rejects.toThrow(/hanya untuk hari/i);

    expect(await rekap()).toBe('SAMA'); // hitung ulang tidak membatalkan OFF
    expect(await hari()).toMatchObject({ statusHari: 'OFF' });

    // Setelah dikoreksi menjadi lengkap, OFF lepas dan hari dihitung normal
    const id = await ajukanKoreksi(kEmp, { jenis: 'MANUAL_OUT', workDate: HARI, jam: '16:00', alasan: 'Ternyata masuk kerja' }, null, NOW);
    await putuskanKoreksi(kSpv, id, 'SETUJU', undefined, null, NOW);
    expect(await hari()).toMatchObject({ statusHari: 'HADIR' });
  });

  it('log mencatat setiap keputusan', async () => {
    await sisip('IN', HARI, '07:00');
    await rekap();
    const id = await ajukanKoreksi(kEmp, { jenis: 'MANUAL_OUT', workDate: HARI, jam: '16:00', alasan: 'Lupa absen pulang' }, null, NOW);
    await putuskanKoreksi(kSpv, id, 'SETUJU', undefined, null, NOW);
    const log = await db.select().from(logAktivitas).where(and(eq(logAktivitas.entityId, id), eq(logAktivitas.action, 'SETUJUI_KOREKSI')));
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ actorUserId: kSpv.userId, result: 'BERHASIL' });
  });
});
