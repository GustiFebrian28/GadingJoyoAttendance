/**
 * Pengelolaan akun (tab Akun, Bagian 4 & 10.1). Otorisasi role dilakukan lagi di sini
 * (bukan hanya di UI). Tidak ada yang boleh mengelola akunnya sendiri.
 */
import 'server-only';
import { and, asc, eq, gt, isNull, sql } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { appUser, karyawan, sesi } from '@/lib/db/schema';
import { catatLog } from '@/lib/audit';
import { GalatAturan } from '@/lib/galat';
import { buatId } from '@/lib/id';
import { buatPinSementara, hashPin } from '@/lib/auth/pin';
import { cabutSemuaSesi, type KonteksSesi, type Role } from '@/lib/auth/layanan';

export type AksiAkun = 'RESET_PIN' | 'BUKA_KUNCI' | 'KUNCI_AKUN' | 'RESET_HP' | 'CABUT_SEMUA_SESI';

function wajibPengelola(aktor: KonteksSesi) {
  if (aktor.role !== 'ADMIN' && aktor.role !== 'SUPERVISOR') throw new GalatAturan('Anda tidak berhak mengelola akun.');
}

export async function daftarAkun() {
  const sekarang = new Date();
  const sesiAktif = db
    .select({ userId: sesi.userId, jumlah: sql<number>`count(*)::int`.as('jumlah') })
    .from(sesi)
    .where(and(isNull(sesi.revokedAt), gt(sesi.expiresAt, sekarang)))
    .groupBy(sesi.userId)
    .as('sesi_aktif');

  return db
    .select({
      employeeId: karyawan.employeeId,
      namaLengkap: karyawan.namaLengkap,
      jabatan: karyawan.jabatan,
      statusKaryawan: karyawan.statusKaryawan,
      userId: appUser.userId,
      role: appUser.role,
      accountStatus: appUser.accountStatus,
      failedAttempts: appUser.failedAttempts,
      lockedUntil: appUser.lockedUntil,
      mustChangePin: appUser.mustChangePin,
      deviceBoundAt: appUser.deviceBoundAt,
      lastLoginAt: appUser.lastLoginAt,
      jumlahSesi: sql<number>`coalesce(${sesiAktif.jumlah}, 0)`,
    })
    .from(karyawan)
    .leftJoin(appUser, eq(appUser.employeeId, karyawan.employeeId))
    .leftJoin(sesiAktif, eq(sesiAktif.userId, appUser.userId))
    .orderBy(asc(karyawan.employeeId));
}

/** Buat akun untuk karyawan yang belum punya. Mengembalikan PIN sementara (tampil sekali). */
export async function buatAkun(aktor: KonteksSesi, employeeId: string, role: Role, ip: string | null): Promise<string> {
  wajibPengelola(aktor);
  if (employeeId === aktor.employeeId) throw new GalatAturan('Anda tidak dapat mengelola akun sendiri.');
  const pin = buatPinSementara();
  await db.transaction(async (tx) => {
    const [k] = await tx.select().from(karyawan).where(eq(karyawan.employeeId, employeeId));
    if (!k) throw new GalatAturan('Karyawan tidak ditemukan.');
    if (k.statusKaryawan !== 'AKTIF') throw new GalatAturan('Karyawan tidak aktif.');
    const [ada] = await tx.select({ id: appUser.userId }).from(appUser).where(eq(appUser.employeeId, employeeId));
    if (ada) throw new GalatAturan('Karyawan ini sudah punya akun.');
    const userId = buatId('USR');
    await tx.insert(appUser).values({
      userId, employeeId, loginId: employeeId, pinHash: await hashPin(pin), role,
      accountStatus: 'AKTIF', mustChangePin: true,
    });
    await catatLog({ actorUserId: aktor.userId, actorRole: aktor.role, action: 'BUAT_AKUN', entityType: 'app_user', entityId: userId, afterValue: { employeeId, role }, result: 'BERHASIL', ip }, tx);
  });
  return pin;
}

/**
 * Aksi pada akun orang lain. RESET_PIN mengembalikan PIN sementara.
 * Reset PIN juga membuka kunci & mencabut semua sesi. PIN Supervisor hanya bisa direset Admin.
 */
export async function aksiAkun(aktor: KonteksSesi, userId: string, aksi: AksiAkun, ip: string | null): Promise<string | null> {
  wajibPengelola(aktor);
  if (userId === aktor.userId) throw new GalatAturan('Anda tidak dapat mengelola akun sendiri.');

  return db.transaction(async (tx) => {
    const [u] = await tx.select().from(appUser).where(eq(appUser.userId, userId)).for('update');
    if (!u) throw new GalatAturan('Akun tidak ditemukan.');
    const sebelum = { accountStatus: u.accountStatus, lockedUntil: u.lockedUntil, failedAttempts: u.failedAttempts, perangkatTerikat: !!u.deviceIdHash };
    let pinBaru: string | null = null;
    let catatan: string | null = null;

    switch (aksi) {
      case 'RESET_PIN': {
        if (u.role === 'SUPERVISOR' && aktor.role !== 'ADMIN') throw new GalatAturan('PIN Supervisor hanya dapat direset oleh Admin.');
        if (u.accountStatus === 'NONAKTIF') throw new GalatAturan('Akun nonaktif. Aktifkan kembali karyawan terlebih dahulu.');
        pinBaru = buatPinSementara();
        await tx.update(appUser).set({
          pinHash: await hashPin(pinBaru), pinSalt: null, mustChangePin: true,
          failedAttempts: 0, lockedUntil: null, accountStatus: 'AKTIF',
        }).where(eq(appUser.userId, userId));
        catatan = `${await cabutSemuaSesi(userId, tx)} sesi dicabut`;
        break;
      }
      case 'BUKA_KUNCI':
        if (u.accountStatus === 'NONAKTIF') throw new GalatAturan('Akun nonaktif tidak bisa dibuka kuncinya di sini.');
        await tx.update(appUser).set({ accountStatus: 'AKTIF', failedAttempts: 0, lockedUntil: null }).where(eq(appUser.userId, userId));
        break;
      case 'KUNCI_AKUN':
        if (u.accountStatus !== 'AKTIF') throw new GalatAturan('Hanya akun AKTIF yang bisa dikunci.');
        await tx.update(appUser).set({ accountStatus: 'TERKUNCI' }).where(eq(appUser.userId, userId));
        catatan = `${await cabutSemuaSesi(userId, tx)} sesi dicabut`;
        break;
      case 'RESET_HP':
        await tx.update(appUser).set({ deviceIdHash: null, deviceBoundAt: null }).where(eq(appUser.userId, userId));
        catatan = `${await cabutSemuaSesi(userId, tx)} sesi dicabut`;
        break;
      case 'CABUT_SEMUA_SESI':
        catatan = `${await cabutSemuaSesi(userId, tx)} sesi dicabut`;
        break;
    }
    const [sesudah] = await tx.select().from(appUser).where(eq(appUser.userId, userId));
    await catatLog({
      actorUserId: aktor.userId, actorRole: aktor.role, action: aksi, entityType: 'app_user', entityId: userId,
      beforeValue: sebelum,
      afterValue: { accountStatus: sesudah.accountStatus, lockedUntil: sesudah.lockedUntil, failedAttempts: sesudah.failedAttempts, perangkatTerikat: !!sesudah.deviceIdHash },
      result: 'BERHASIL', ip, notes: catatan,
    }, tx);
    return pinBaru;
  });
}
