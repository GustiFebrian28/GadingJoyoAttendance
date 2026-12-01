/**
 * Tes integrasi auth ke DB lokal (`supabase start`). Dilewati bila DB tidak bisa dihubungi.
 * Memakai karyawan uji GJ-9xx dan membersihkannya sesudahnya.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, inArray, like, or } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { appUser, karyawan, logAktivitas, pengaturan, sesi } from '@/lib/db/schema';
import { hashPin, hashPinLama } from '@/lib/auth/pin';
import { cabutSemuaSesi, gantiPin, prosesLogin, validasiSesi, type KonteksSesi } from '@/lib/auth/layanan';
import { aksiAkun, buatAkun } from '@/lib/auth/akun';

const HP_A = 'perangkat-uji-AAAAAAAAAAAA';
const HP_B = 'perangkat-uji-BBBBBBBBBBBB';
const PIN = '482915';
const ID = { emp: 'GJ-901', adm: 'GJ-902', spv: 'GJ-903', spv2: 'GJ-904', lama: 'GJ-905' };

let dbSiap = false;
try {
  await db.execute('select 1');
  dbSiap = true;
} catch {
  dbSiap = false;
}

async function bersihkan() {
  const ids = Object.values(ID);
  const users = await db.select({ id: appUser.userId }).from(appUser).where(inArray(appUser.employeeId, ids));
  await db.delete(logAktivitas).where(
    or(like(logAktivitas.entityId, 'USR-UJI-%'), inArray(logAktivitas.entityId, [...ids, 'GJ-999', ...users.map((u) => u.id)])),
  );
  if (users.length) {
    await db.delete(sesi).where(inArray(sesi.userId, users.map((u) => u.id)));
    await db.delete(appUser).where(inArray(appUser.employeeId, ids));
  }
  await db.delete(karyawan).where(inArray(karyawan.employeeId, ids));
  await db.delete(logAktivitas).where(like(logAktivitas.ip, '10.99.%'));
}

async function setPengaturan(key: string, v: string | null) {
  await db.update(pengaturan).set({ settingValue: v }).where(eq(pengaturan.settingKey, key));
}

async function buatUser(employeeId: string, role: KonteksSesi['role'], pinHash?: string, pinSalt?: string) {
  await db.insert(karyawan).values({ employeeId, namaLengkap: `Uji ${employeeId}`, statusKaryawan: 'AKTIF' });
  await db.insert(appUser).values({
    userId: `USR-UJI-${employeeId}`, employeeId, loginId: employeeId, role,
    pinHash: pinHash ?? (await hashPin(PIN)), pinSalt: pinSalt ?? null, mustChangePin: false,
  });
}

async function konteks(employeeId: string): Promise<KonteksSesi> {
  const r = await prosesLogin({ loginId: employeeId, pin: PIN, deviceId: HP_A, ip: null, userAgent: 'vitest' });
  if (!r.ok) throw new Error(r.pesan);
  return (await validasiSesi(r.token, HP_A))!;
}

describe.skipIf(!dbSiap)('auth — integrasi DB', () => {
  let simpanPengaturan: Record<string, string | null> = {};

  beforeAll(async () => {
    const rows = await db.select().from(pengaturan);
    simpanPengaturan = Object.fromEntries(rows.map((r) => [r.settingKey, r.settingValue]));
    await bersihkan();
    await setPengaturan('LOGIN_MAX_ATTEMPTS', '3');
    await setPengaturan('LOGIN_LOCK_MINUTES', '15');
    await setPengaturan('DEVICE_BINDING_MODE', 'TANDAI');
    await setPengaturan('SESSION_EXPIRY_DAYS', '7');
  });

  afterAll(async () => {
    await bersihkan();
    for (const [k, v] of Object.entries(simpanPengaturan)) await setPengaturan(k, v);
  });

  beforeEach(async () => {
    await bersihkan();
    await buatUser(ID.emp, 'EMPLOYEE');
    await buatUser(ID.adm, 'ADMIN');
    await buatUser(ID.spv, 'SUPERVISOR');
    await buatUser(ID.spv2, 'SUPERVISOR');
  });

  it('login benar → sesi valid di HP yang sama, ditolak di HP lain', async () => {
    const r = await prosesLogin({ loginId: 'gj-901', pin: PIN, deviceId: HP_A, ip: null, userAgent: null });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(await validasiSesi(r.token, HP_A)).toMatchObject({ employeeId: ID.emp, role: 'EMPLOYEE' });
    expect(await validasiSesi(r.token, HP_B)).toBeNull();
    const [s] = await db.select().from(sesi).where(eq(sesi.userId, `USR-UJI-${ID.emp}`));
    expect(s.tokenHash).not.toContain(r.token); // DB hanya menyimpan hash
    const umurHari = (s.expiresAt.getTime() - s.createdAt.getTime()) / 86_400_000;
    expect(umurHari).toBeCloseTo(7, 5);
  });

  it('salah PIN 3× → terkunci; PIN benar ditolak selama terkunci; bisa lagi setelah lewat', async () => {
    const coba = (pin: string, sekarang?: Date) =>
      prosesLogin({ loginId: ID.emp, pin, deviceId: HP_A, ip: null, userAgent: null, sekarang });
    expect(await coba('000001')).toMatchObject({ ok: false, pesan: expect.stringContaining('Sisa percobaan: 2') });
    expect(await coba('000001')).toMatchObject({ ok: false, pesan: expect.stringContaining('Sisa percobaan: 1') });
    expect(await coba('000001')).toMatchObject({ ok: false, pesan: expect.stringContaining('terkunci 15 menit') });
    expect(await coba(PIN)).toMatchObject({ ok: false, pesan: expect.stringContaining('terkunci sementara') });
    const nanti = new Date(Date.now() + 16 * 60_000);
    expect((await coba(PIN, nanti)).ok).toBe(true);
    const [u] = await db.select().from(appUser).where(eq(appUser.employeeId, ID.emp));
    expect(u.failedAttempts).toBe(0);
  });

  it('akun nonaktif & karyawan KELUAR ditolak', async () => {
    await db.update(appUser).set({ accountStatus: 'NONAKTIF' }).where(eq(appUser.employeeId, ID.emp));
    expect(await prosesLogin({ loginId: ID.emp, pin: PIN, deviceId: HP_A, ip: null, userAgent: null })).toMatchObject({ ok: false });
    await db.update(appUser).set({ accountStatus: 'AKTIF' }).where(eq(appUser.employeeId, ID.emp));
    await db.update(karyawan).set({ statusKaryawan: 'KELUAR' }).where(eq(karyawan.employeeId, ID.emp));
    expect(await prosesLogin({ loginId: ID.emp, pin: PIN, deviceId: HP_A, ip: null, userAgent: null })).toMatchObject({ ok: false });
  });

  it('pengikatan HP: BLOKIR menolak HP lain, TANDAI mengizinkan', async () => {
    expect((await prosesLogin({ loginId: ID.emp, pin: PIN, deviceId: HP_A, ip: null, userAgent: null })).ok).toBe(true);
    await setPengaturan('DEVICE_BINDING_MODE', 'BLOKIR');
    expect(await prosesLogin({ loginId: ID.emp, pin: PIN, deviceId: HP_B, ip: null, userAgent: null }))
      .toMatchObject({ ok: false, pesan: expect.stringContaining('HP yang terdaftar') });
    await setPengaturan('DEVICE_BINDING_MODE', 'TANDAI');
    expect((await prosesLogin({ loginId: ID.emp, pin: PIN, deviceId: HP_B, ip: null, userAgent: null })).ok).toBe(true);
  });

  it('hash lama v2$ diverifikasi lalu di-upgrade ke argon2id', async () => {
    process.env.LEGACY_PIN_PEPPER = 'pepper-lama-uji';
    await buatUser(ID.lama, 'EMPLOYEE', 'v2$' + hashPinLama(PIN, 'garam', 'pepper-lama-uji', 100), 'garam');
    expect((await prosesLogin({ loginId: ID.lama, pin: PIN, deviceId: HP_A, ip: null, userAgent: null })).ok).toBe(true);
    const [u] = await db.select().from(appUser).where(eq(appUser.employeeId, ID.lama));
    expect(u.pinHash.startsWith('$argon2id$')).toBe(true);
    expect(u.pinSalt).toBeNull();
    expect((await prosesLogin({ loginId: ID.lama, pin: PIN, deviceId: HP_A, ip: null, userAgent: null })).ok).toBe(true);
  });

  it('sesi diperpanjang setelah ≥ 12 jam dipakai', async () => {
    const r = await prosesLogin({ loginId: ID.emp, pin: PIN, deviceId: HP_A, ip: null, userAgent: null });
    if (!r.ok) throw new Error(r.pesan);
    const nanti = new Date(Date.now() + 13 * 3_600_000);
    expect(await validasiSesi(r.token, HP_A, nanti)).not.toBeNull();
    const [s] = await db.select().from(sesi).where(eq(sesi.userId, `USR-UJI-${ID.emp}`));
    expect(Math.abs(s.expiresAt.getTime() - (nanti.getTime() + 7 * 86_400_000))).toBeLessThan(1000);
    // Lewat masa berlaku → tidak valid
    expect(await validasiSesi(r.token, HP_A, new Date(nanti.getTime() + 8 * 86_400_000))).toBeNull();
  });

  it('rate limit per IP: 20 gagal / 10 menit', async () => {
    const ip = '10.99.0.1';
    for (let i = 0; i < 20; i++) {
      await prosesLogin({ loginId: 'GJ-999', pin: '000001', deviceId: HP_A, ip, userAgent: null });
    }
    expect(await prosesLogin({ loginId: ID.emp, pin: PIN, deviceId: HP_A, ip, userAgent: null }))
      .toMatchObject({ ok: false, pesan: expect.stringContaining('Terlalu banyak percobaan') });
  });

  it('Reset PIN oleh Admin: PIN sementara, buka kunci, cabut semua sesi', async () => {
    const adm = await konteks(ID.adm);
    const r = await prosesLogin({ loginId: ID.emp, pin: PIN, deviceId: HP_A, ip: null, userAgent: null });
    if (!r.ok) throw new Error(r.pesan);
    await db.update(appUser).set({ accountStatus: 'TERKUNCI' }).where(eq(appUser.employeeId, ID.emp));
    const pinBaru = await aksiAkun(adm, `USR-UJI-${ID.emp}`, 'RESET_PIN', null);
    expect(pinBaru).toMatch(/^\d{6}$/);
    expect(await validasiSesi(r.token, HP_A)).toBeNull();
    const login = await prosesLogin({ loginId: ID.emp, pin: pinBaru!, deviceId: HP_A, ip: null, userAgent: null });
    expect(login).toMatchObject({ ok: true, mustChangePin: true });
  });

  it('PIN Supervisor hanya direset Admin; tidak ada yang mengelola akun sendiri', async () => {
    const spv = await konteks(ID.spv);
    const adm = await konteks(ID.adm);
    await expect(aksiAkun(spv, `USR-UJI-${ID.spv2}`, 'RESET_PIN', null)).rejects.toThrow('hanya dapat direset oleh Admin');
    expect(await aksiAkun(adm, `USR-UJI-${ID.spv2}`, 'RESET_PIN', null)).toMatch(/^\d{6}$/);
    await expect(aksiAkun(adm, adm.userId, 'RESET_HP', null)).rejects.toThrow('akun sendiri');
    await expect(aksiAkun(spv, `USR-UJI-${ID.emp}`, 'RESET_HP', null)).resolves.toBeNull();
  });

  it('Karyawan tidak bisa mengelola akun (dicek di server)', async () => {
    const emp = await konteks(ID.emp);
    await expect(aksiAkun(emp, `USR-UJI-${ID.adm}`, 'CABUT_SEMUA_SESI', null)).rejects.toThrow('tidak berhak');
    await expect(buatAkun(emp, ID.lama, 'ADMIN', null)).rejects.toThrow('tidak berhak');
  });

  it('Buat akun: PIN sementara, wajib ganti; akun ganda ditolak', async () => {
    const adm = await konteks(ID.adm);
    await db.insert(karyawan).values({ employeeId: ID.lama, namaLengkap: 'Baru', statusKaryawan: 'AKTIF' });
    const pin = await buatAkun(adm, ID.lama, 'EMPLOYEE', null);
    expect(await prosesLogin({ loginId: ID.lama, pin, deviceId: HP_A, ip: null, userAgent: null })).toMatchObject({ ok: true, mustChangePin: true });
    await expect(buatAkun(adm, ID.lama, 'EMPLOYEE', null)).rejects.toThrow('sudah punya akun');
  });

  it('Ganti PIN: aturan PIN baru, PIN lama wajib benar, sesi lain dicabut', async () => {
    const a = await prosesLogin({ loginId: ID.emp, pin: PIN, deviceId: HP_A, ip: null, userAgent: null });
    const b = await prosesLogin({ loginId: ID.emp, pin: PIN, deviceId: HP_A, ip: null, userAgent: null });
    if (!a.ok || !b.ok) throw new Error('login gagal');
    const k = (await validasiSesi(a.token, HP_A))!;
    await expect(gantiPin(k, PIN, '123456', null)).rejects.toThrow('berurutan');
    await expect(gantiPin(k, '000001', '775301', null)).rejects.toThrow('PIN lama salah');
    await gantiPin(k, PIN, '775301', null);
    expect(await validasiSesi(a.token, HP_A)).not.toBeNull();
    expect(await validasiSesi(b.token, HP_A)).toBeNull();
    expect((await prosesLogin({ loginId: ID.emp, pin: '775301', deviceId: HP_A, ip: null, userAgent: null })).ok).toBe(true);
  });

  it('cabut semua sesi', async () => {
    const r = await prosesLogin({ loginId: ID.emp, pin: PIN, deviceId: HP_A, ip: null, userAgent: null });
    if (!r.ok) throw new Error(r.pesan);
    expect(await cabutSemuaSesi(`USR-UJI-${ID.emp}`)).toBe(1);
    expect(await validasiSesi(r.token, HP_A)).toBeNull();
  });
});
