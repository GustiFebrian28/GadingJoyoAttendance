/**
 * Integrasi absen masuk/pulang + rekap harian + koreksi ke Supabase lokal (DB + Storage).
 * Skenario mengikuti Bagian 16 (Absensi) sejauh bisa tanpa HP sungguhan.
 * Waktu dikendalikan lewat parameter `sekarang`. Basis: Senin 2026-11-23, shift SH-01 07:00–16:00, upah 90.000.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq, inArray, like, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import {
  absensi, appUser, jadwal, karyawan, logAktivitas, payrollDetail, payrollRun, pengajuanKoreksi, pengaturan,
  perhitunganHarian, persetujuanLembur, riwayatTarif, sesi,
} from '@/lib/db/schema';
import { hashPin } from '@/lib/auth/pin';
import { prosesLogin, validasiSesi, type KonteksSesi } from '@/lib/auth/layanan';
import { prosesAbsen, type InputAbsen } from '@/lib/domain/absensi';
import { hitungUlangHari } from '@/lib/domain/rekapHarian';
import { ajukanKoreksi } from '@/lib/domain/koreksi';
import { hapusFoto } from '@/lib/foto';
import { wibKeInstan } from '@/lib/waktu';

const EMP = 'GJ-911';
const HP = 'perangkat-uji-absen-AAAAAAAA';
const LOK = { lat: -8.1724, lng: 113.7003 };
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 0xff, 0xd9]);

let dbSiap = false;
try {
  await db.execute('select 1');
  const [s] = await db.select().from(pengaturan).where(eq(pengaturan.settingKey, 'GPS_DEFAULT_RADIUS_METER'));
  dbSiap = !!s?.settingValue; // butuh seed lokal
} catch {
  dbSiap = false;
}

let k: KonteksSesi;

const W = (tgl: string, jam: string) => wibKeInstan(tgl, jam);

function absen(tipe: 'IN' | 'OUT', sekarang: Date, o: Partial<InputAbsen> = {}) {
  return prosesAbsen({
    konteks: k, tipe, foto: JPEG, fotoDiambil: new Date(sekarang.getTime() - 60_000),
    posisi: { ...LOK, akurasi: 8 }, clientTimestamp: sekarang, catatan: null, userAgent: 'vitest', ip: null, sekarang, ...o,
  });
}

async function hari(tgl: string) {
  const [r] = await db.select().from(perhitunganHarian).where(and(eq(perhitunganHarian.employeeId, EMP), eq(perhitunganHarian.workDate, tgl)));
  return r ?? null;
}

async function setPengaturan(key: string, v: string | null) {
  await db.update(pengaturan).set({ settingValue: v }).where(eq(pengaturan.settingKey, key));
}

async function bersihkanTransaksi() {
  const foto = await db.select({ p: absensi.photoPath }).from(absensi).where(eq(absensi.employeeId, EMP));
  for (const f of foto) if (f.p) await hapusFoto(f.p);
  await db.delete(persetujuanLembur).where(eq(persetujuanLembur.employeeId, EMP));
  await db.delete(perhitunganHarian).where(eq(perhitunganHarian.employeeId, EMP));
  await db.delete(payrollDetail).where(eq(payrollDetail.employeeId, EMP));
  await db.delete(payrollRun).where(like(payrollRun.payrollRunId, 'RUN-UJI-%'));
  await db.delete(pengajuanKoreksi).where(eq(pengajuanKoreksi.employeeId, EMP));
  await db.update(absensi).set({ supersededBy: null }).where(eq(absensi.employeeId, EMP));
  await db.delete(absensi).where(eq(absensi.employeeId, EMP));
  await db.delete(jadwal).where(eq(jadwal.employeeId, EMP));
}

async function bersihkanSemua() {
  await bersihkanTransaksi();
  const u = await db.select({ id: appUser.userId }).from(appUser).where(eq(appUser.employeeId, EMP));
  if (u.length) {
    await db.delete(logAktivitas).where(or(inArray(logAktivitas.actorUserId, u.map((x) => x.id)), inArray(logAktivitas.entityId, u.map((x) => x.id))));
    await db.delete(sesi).where(inArray(sesi.userId, u.map((x) => x.id)));
  }
  await db.delete(logAktivitas).where(eq(logAktivitas.entityId, EMP));
  await db.delete(appUser).where(eq(appUser.employeeId, EMP));
  await db.delete(riwayatTarif).where(eq(riwayatTarif.employeeId, EMP));
  await db.delete(karyawan).where(eq(karyawan.employeeId, EMP));
}

describe.skipIf(!dbSiap)('absensi — integrasi DB + Storage', () => {
  const simpan: Record<string, string | null> = {};

  beforeAll(async () => {
    for (const r of await db.select().from(pengaturan)) simpan[r.settingKey] = r.settingValue;
    await bersihkanSemua();
    await db.insert(karyawan).values({
      employeeId: EMP, namaLengkap: 'Uji Absen', statusKaryawan: 'AKTIF', tanggalMasuk: '2026-01-01',
      defaultShiftId: 'SH-01', defaultLocationId: 'LOK-01', hariKerjaDefault: 'SEN,SEL,RAB,KAM,JUM,SAB',
    });
    await db.insert(riwayatTarif).values({ wageHistoryId: 'TRF-UJI-911', employeeId: EMP, effectiveStartDate: '2026-01-01', dailyWage: '90000' });
    await db.insert(appUser).values({ userId: 'USR-UJI-911', employeeId: EMP, loginId: EMP, role: 'EMPLOYEE', pinHash: await hashPin('482915'), mustChangePin: false });
    const r = await prosesLogin({ loginId: EMP, pin: '482915', deviceId: HP, ip: null, userAgent: 'vitest' });
    if (!r.ok) throw new Error(r.pesan);
    k = (await validasiSesi(r.token, HP))!;
  });

  afterAll(async () => {
    await bersihkanSemua();
    for (const [key, v] of Object.entries(simpan)) await setPengaturan(key, v);
  });

  beforeEach(async () => {
    await bersihkanTransaksi();
    for (const [key, v] of Object.entries(simpan)) await setPengaturan(key, v);
  });

  it('tanpa foto / tanpa GPS / bukan JPEG → ditolak', async () => {
    const t = W('2026-11-23', '07:00');
    expect(await absen('IN', t, { foto: null })).toMatchObject({ ok: false, pesan: expect.stringContaining('Foto wajib') });
    expect(await absen('IN', t, { posisi: null })).toMatchObject({ ok: false, pesan: expect.stringContaining('GPS') });
    expect(await absen('IN', t, { foto: new Uint8Array([1, 2, 3, 4]) })).toMatchObject({ ok: false, pesan: expect.stringContaining('JPEG') });
  });

  it('clock-in sebelum jendela dibuka → ditolak', async () => {
    expect(await absen('IN', W('2026-11-23', '04:30'))).toMatchObject({ ok: false, pesan: expect.stringContaining('05:00') });
  });

  it('pulang tanpa masuk → ditolak', async () => {
    expect(await absen('OUT', W('2026-11-23', '16:00'))).toMatchObject({ ok: false, pesan: expect.stringContaining('Belum ada absen masuk') });
  });

  it('alur normal: masuk telat 20, pulang 16:45 → HADIR, upah 86.667, lembur PENDING 45', async () => {
    const m = await absen('IN', W('2026-11-23', '07:20'));
    expect(m).toMatchObject({ ok: true, status: 'VALID', workDate: '2026-11-23' });
    const [rowIn] = await db.select().from(absensi).where(eq(absensi.employeeId, EMP));
    expect(rowIn.photoPath).toBe('2026-11/GJ-911_IN_20261123-072000.jpg');
    const obj = await db.execute(sql`select name from storage.objects where bucket_id = 'foto-absensi' and name = ${rowIn.photoPath}`);
    expect(obj.length).toBe(1);
    expect(await hari('2026-11-23')).toBeNull(); // hari berjalan belum dibuatkan baris
    expect(await absen('IN', W('2026-11-23', '07:25'))).toMatchObject({ ok: false, pesan: expect.stringContaining('sudah absen masuk') });

    const p = await absen('OUT', W('2026-11-23', '16:45'));
    expect(p).toMatchObject({ ok: true, status: 'VALID' });
    const h = await hari('2026-11-23');
    expect(h).toMatchObject({ statusHari: 'HADIR', calcStatus: 'DIHITUNG', lateMinutes: 20, recognizedMinutes: 520, overtimeCandidateMinutes: 45 });
    expect(Number(h!.wageAmount)).toBe(86667);
    const [l] = await db.select().from(persetujuanLembur).where(eq(persetujuanLembur.employeeId, EMP));
    expect(l).toMatchObject({ status: 'PENDING', candidateMinutes: 45, dailyCalcId: h!.dailyCalcId });

    // Rekap ulang tanpa perubahan → SAMA
    expect(await db.transaction((tx) => hitungUlangHari(tx, EMP, '2026-11-23', W('2026-11-24', '01:00')))).toBe('SAMA');

    // Kandidat lembur menjadi 0 (OUT dibatalkan) → PENDING otomatis dibatalkan, hari BELUM_LENGKAP
    await db.update(absensi).set({ validationStatus: 'DIBATALKAN' }).where(and(eq(absensi.employeeId, EMP), eq(absensi.attendanceType, 'OUT')));
    await db.transaction((tx) => hitungUlangHari(tx, EMP, '2026-11-23', W('2026-11-24', '01:00')));
    expect(await hari('2026-11-23')).toMatchObject({ statusHari: 'BELUM_LENGKAP', calcStatus: 'PERLU_REVIEW' });
    const [l2] = await db.select().from(persetujuanLembur).where(eq(persetujuanLembur.employeeId, EMP));
    expect(l2.status).toBe('DIBATALKAN');
  });

  it('klik ganda / dua tab bersamaan → hanya satu tersimpan', async () => {
    const t = W('2026-11-23', '07:00');
    const hasil = await Promise.all([absen('IN', t), absen('IN', new Date(t.getTime() + 1000))]);
    expect(hasil.filter((h) => h.ok)).toHaveLength(1);
    const rows = await db.select().from(absensi).where(eq(absensi.employeeId, EMP));
    expect(rows).toHaveLength(1);
  });

  it('luar radius: TANDAI_REVIEW → DITANDAI; TOLAK → ditolak & tidak tersimpan', async () => {
    const jauh = { posisi: { lat: -8.18, lng: 113.7003, akurasi: 8 } };
    const m = await absen('IN', W('2026-11-23', '07:00'), jauh);
    expect(m).toMatchObject({ ok: true, status: 'DITANDAI' });
    await bersihkanTransaksi();
    await setPengaturan('GPS_OUTSIDE_RADIUS_POLICY', 'TOLAK');
    expect(await absen('IN', W('2026-11-23', '07:00'), jauh)).toMatchObject({ ok: false });
    expect(await db.select().from(absensi).where(eq(absensi.employeeId, EMP))).toHaveLength(0);
  });

  it('akurasi buruk & foto lama → DITANDAI dengan alasan', async () => {
    const t = W('2026-11-23', '07:00');
    const m = await absen('IN', t, { posisi: { ...LOK, akurasi: 200 }, fotoDiambil: new Date(t.getTime() - 30 * 60_000) });
    expect(m.ok).toBe(true);
    if (!m.ok) return;
    expect(m.status).toBe('DITANDAI');
    expect(m.tanda.join(' ')).toMatch(/Akurasi/);
    expect(m.tanda.join(' ')).toMatch(/30 menit/);
    const [r] = await db.select().from(absensi).where(eq(absensi.attendanceId, m.attendanceId));
    expect(r).toMatchObject({ geofenceResult: 'AKURASI_BURUK', photoCheck: 'FOTO_LAMA' });
  });

  it('lupa pulang: lewat MAX_SHIFT_DURATION_HOURS → pulang ditolak, hari BELUM_LENGKAP', async () => {
    await absen('IN', W('2026-11-23', '07:00'));
    const p = await absen('OUT', W('2026-11-24', '00:30')); // 17,5 jam > 16
    expect(p).toMatchObject({ ok: false, pesan: expect.stringContaining('BELUM LENGKAP') });
    expect(await hari('2026-11-23')).toMatchObject({ statusHari: 'BELUM_LENGKAP' });
  });

  it('absen di hari tanpa jadwal (Minggu) → DITANDAI, hari PERLU_REVIEW', async () => {
    const m = await absen('IN', W('2026-11-22', '08:00'));
    expect(m).toMatchObject({ ok: true, status: 'DITANDAI', tanda: ['Absen di luar jadwal'] });
    await absen('OUT', W('2026-11-22', '12:00'));
    expect(await hari('2026-11-22')).toMatchObject({ statusHari: 'PERLU_REVIEW', calcStatus: 'PERLU_REVIEW' });
  });

  it('shift lintas tengah malam: masuk 21:50, pulang 06:30 (+1) → work_date tanggal mulai, kandidat 30', async () => {
    await db.insert(jadwal).values({ scheduleId: 'JDW-UJI-911', employeeId: EMP, workDate: '2026-11-23', shiftId: 'SH-02', jenis: 'KERJA' });
    const m = await absen('IN', W('2026-11-23', '21:50'));
    expect(m).toMatchObject({ ok: true, workDate: '2026-11-23' });
    const p = await absen('OUT', W('2026-11-24', '06:30'));
    expect(p).toMatchObject({ ok: true, workDate: '2026-11-23' });
    expect(await hari('2026-11-23')).toMatchObject({ statusHari: 'HADIR', normalMinutes: 480, lateMinutes: 0, recognizedMinutes: 480, overtimeCandidateMinutes: 30 });
  });

  it('hari kerja terjadwal yang lewat tanpa absensi → OFF; Minggu tanpa absensi → tidak ada baris', async () => {
    const t = W('2026-11-25', '01:00');
    expect(await db.transaction((tx) => hitungUlangHari(tx, EMP, '2026-11-23', t))).toBe('DIBUAT');
    expect(await hari('2026-11-23')).toMatchObject({ statusHari: 'OFF', calcStatus: 'DIHITUNG' });
    expect(await db.transaction((tx) => hitungUlangHari(tx, EMP, '2026-11-22', t))).toBe('TIDAK_ADA');
  });

  it('koreksi: lupa pulang → PENDING ke Supervisor; dobel, > 62 hari, dan tanggal terkunci ditolak', async () => {
    await absen('IN', W('2026-11-23', '07:00'));
    const now = W('2026-11-24', '09:00');
    const id = await ajukanKoreksi(k, { jenis: 'MANUAL_OUT', workDate: '2026-11-23', jam: '16:00', alasan: 'Lupa absen pulang, HP mati' }, null, now);
    const [r] = await db.select().from(pengajuanKoreksi).where(eq(pengajuanKoreksi.correctionId, id));
    expect(r).toMatchObject({ status: 'PENDING', requiredApproverRole: 'SUPERVISOR', correctionType: 'MANUAL_OUT' });
    expect(r.requestedTimestamp!.getTime()).toBe(W('2026-11-23', '16:00').getTime());
    await expect(ajukanKoreksi(k, { jenis: 'MANUAL_OUT', workDate: '2026-11-23', jam: '16:00', alasan: 'Lupa absen lagi' }, null, now)).rejects.toThrow('masih menunggu');
    await expect(ajukanKoreksi(k, { jenis: 'MANUAL_IN', workDate: '2026-09-01', jam: '07:00', alasan: 'Lupa absen masuk' }, null, now)).rejects.toThrow('62 hari');
    await expect(ajukanKoreksi(k, { jenis: 'MANUAL_IN', workDate: '2026-11-23', jam: '07:00', alasan: 'Lupa absen masuk' }, null, now)).rejects.toThrow('Ubah jam masuk');

    // Kunci tanggal 2026-11-21 lewat payroll uji
    await db.insert(payrollRun).values({ payrollRunId: 'RUN-UJI-1', runType: 'REGULER', periodStart: '2026-11-16', periodEnd: '2026-11-21', status: 'DISETUJUI' });
    await db.insert(payrollDetail).values({ payrollId: 'PAY-UJI-1', payrollRunId: 'RUN-UJI-1', runType: 'REGULER', employeeId: EMP, periodStart: '2026-11-16', periodEnd: '2026-11-21' });
    await db.insert(perhitunganHarian).values({ dailyCalcId: 'HRN-UJI-1', employeeId: EMP, workDate: '2026-11-21', statusHari: 'OFF', calcStatus: 'TERKUNCI', payrollId: 'PAY-UJI-1' });
    await expect(ajukanKoreksi(k, { jenis: 'MANUAL_IN', workDate: '2026-11-21', jam: '07:00', alasan: 'Lupa absen masuk' }, null, now)).rejects.toThrow('terkunci');
    expect(await db.transaction((tx) => hitungUlangHari(tx, EMP, '2026-11-21', now))).toBe('TERKUNCI');
  });
});
