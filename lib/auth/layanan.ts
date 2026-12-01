/**
 * Logika auth inti (Bagian 10.1–10.3) — bebas dari Next.js (tanpa cookies()/headers()),
 * sehingga bisa dites langsung ke DB. Lapisan Next ada di `wajibSesi.ts` & `actions/auth.ts`.
 */
import 'server-only';
import { and, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import { db, type Tx } from '@/lib/db/client';
import { appUser, karyawan, logAktivitas, sesi } from '@/lib/db/schema';
import { catatLog } from '@/lib/audit';
import { GalatAturan } from '@/lib/galat';
import { buatId } from '@/lib/id';
import { angka, bacaSemuaPengaturan, teks } from '@/lib/pengaturan';
import { cekPinBaru, hashPin, verifikasiPin } from '@/lib/auth/pin';
import { buatToken, deviceIdValid, hashPerangkat, hashToken, INTERVAL_PERPANJANG_MS } from '@/lib/auth/token';
import { jamWib } from '@/lib/waktu';

export type Role = 'EMPLOYEE' | 'ADMIN' | 'SUPERVISOR';

export interface KonteksSesi {
  sessionId: string;
  userId: string;
  employeeId: string;
  role: Role;
  mustChangePin: boolean;
  namaLengkap: string;
  namaPanggilan: string | null;
}

/** Rate limit per IP: maks. 20 percobaan gagal / 10 menit. */
const RATE_LIMIT_PERCOBAAN = 20;
const RATE_LIMIT_MENIT = 10;

const MS_HARI = 86_400_000;

export interface InputLogin {
  loginId: string;
  pin: string;
  deviceId: string | null | undefined;
  ip: string | null;
  userAgent: string | null;
  sekarang?: Date;
}

export type HasilLogin =
  | { ok: true; token: string; role: Role; mustChangePin: boolean }
  | { ok: false; pesan: string };

async function masaBerlakuHari(tx: Tx | typeof db): Promise<number> {
  const hari = angka(await bacaSemuaPengaturan(tx), 'SESSION_EXPIRY_DAYS');
  if (hari == null) throw new GalatAturan('Pengaturan SESSION_EXPIRY_DAYS BELUM DIKONFIGURASI. Hubungi Admin.');
  return hari;
}

export async function prosesLogin(input: InputLogin): Promise<HasilLogin> {
  const now = input.sekarang ?? new Date();
  const loginId = input.loginId.trim().toUpperCase();
  const dasarLog = { action: 'LOGIN', entityType: 'app_user', ip: input.ip, deviceInfo: input.userAgent };

  if (!deviceIdValid(input.deviceId)) {
    return { ok: false, pesan: 'Perangkat tidak dikenali. Muat ulang halaman lalu coba lagi.' };
  }

  // Rate limit per IP
  if (input.ip) {
    const batas = new Date(now.getTime() - RATE_LIMIT_MENIT * 60_000);
    const [{ jumlah }] = await db
      .select({ jumlah: sql<number>`count(*)::int` })
      .from(logAktivitas)
      .where(and(eq(logAktivitas.action, 'LOGIN'), ne(logAktivitas.result, 'BERHASIL'),
        eq(logAktivitas.ip, input.ip), gt(logAktivitas.timestamp, batas)));
    if (jumlah >= RATE_LIMIT_PERCOBAAN) {
      return { ok: false, pesan: `Terlalu banyak percobaan dari jaringan ini. Coba lagi ${RATE_LIMIT_MENIT} menit lagi.` };
    }
  }

  return db.transaction(async (tx): Promise<HasilLogin> => {
    const peta = await bacaSemuaPengaturan(tx);
    const [u] = await tx.select().from(appUser).where(eq(appUser.loginId, loginId)).for('update');
    if (!u) {
      await catatLog({ ...dasarLog, entityId: loginId, result: 'DITOLAK', notes: 'ID tidak terdaftar' }, tx);
      return { ok: false, pesan: 'ID atau PIN salah.' };
    }
    const tolak = async (pesan: string, catatan: string): Promise<HasilLogin> => {
      await catatLog({ ...dasarLog, actorUserId: u.userId, actorRole: u.role, entityId: u.userId, result: 'DITOLAK', notes: catatan }, tx);
      return { ok: false, pesan };
    };

    const [k] = await tx.select({ status: karyawan.statusKaryawan }).from(karyawan).where(eq(karyawan.employeeId, u.employeeId));
    if (u.accountStatus === 'NONAKTIF' || k?.status !== 'AKTIF') return tolak('Akun nonaktif. Hubungi Admin.', 'Akun/karyawan nonaktif');
    if (u.accountStatus === 'TERKUNCI') return tolak('Akun dikunci Admin. Hubungi Admin.', 'Akun dikunci manual');
    if (u.lockedUntil && u.lockedUntil > now) {
      return tolak(`Akun terkunci sementara sampai pukul ${jamWib(u.lockedUntil)} WIB.`, 'Masih terkunci');
    }

    const cek = await verifikasiPin(input.pin, u.pinHash, u.pinSalt);
    if (!cek.cocok) {
      if (cek.alasan === 'PEPPER_LAMA_TIDAK_ADA') {
        return tolak('PIN lama belum bisa diverifikasi. Minta Admin melakukan Reset PIN.', 'LEGACY_PIN_PEPPER tidak ada');
      }
      const maks = angka(peta, 'LOGIN_MAX_ATTEMPTS');
      const kunciMenit = angka(peta, 'LOGIN_LOCK_MINUTES');
      const gagal = u.failedAttempts + 1;
      if (maks != null && kunciMenit != null && gagal >= maks) {
        const sampai = new Date(now.getTime() + kunciMenit * 60_000);
        await tx.update(appUser).set({ failedAttempts: 0, lockedUntil: sampai }).where(eq(appUser.userId, u.userId));
        return tolak(`PIN salah. Akun terkunci ${kunciMenit} menit (sampai pukul ${jamWib(sampai)} WIB).`, `PIN salah ke-${gagal}, dikunci`);
      }
      await tx.update(appUser).set({ failedAttempts: gagal }).where(eq(appUser.userId, u.userId));
      const sisa = maks != null ? ` Sisa percobaan: ${maks - gagal}.` : '';
      return tolak(`ID atau PIN salah.${sisa}`, `PIN salah ke-${gagal}`);
    }

    // Pengikatan HP
    const hashHp = hashPerangkat(input.deviceId!);
    const mode = teks<'OFF' | 'TANDAI' | 'BLOKIR'>(peta, 'DEVICE_BINDING_MODE');
    let catatanHp: string | null = null;
    const perubahan: Partial<typeof appUser.$inferInsert> = { failedAttempts: 0, lockedUntil: null, lastLoginAt: now };
    if (!u.deviceIdHash) {
      perubahan.deviceIdHash = hashHp;
      perubahan.deviceBoundAt = now;
      catatanHp = 'HP terdaftar pertama kali';
    } else if (u.deviceIdHash !== hashHp) {
      if (mode === 'BLOKIR') {
        return tolak('Login hanya bisa dari HP yang terdaftar. Minta Admin melakukan Reset HP.', 'HP berbeda (BLOKIR)');
      }
      catatanHp = mode === 'TANDAI' ? 'DITANDAI: login dari HP berbeda' : 'Login dari HP berbeda';
    }

    if (cek.perluUpgrade) {
      perubahan.pinHash = await hashPin(input.pin);
      perubahan.pinSalt = null;
    }
    await tx.update(appUser).set(perubahan).where(eq(appUser.userId, u.userId));

    const hari = await masaBerlakuHari(tx);
    const token = buatToken();
    const sessionId = buatId('SES', now);
    await tx.insert(sesi).values({
      sessionId,
      tokenHash: hashToken(token),
      userId: u.userId,
      deviceIdHash: hashHp,
      createdAt: now,
      lastSeenAt: now,
      expiresAt: new Date(now.getTime() + hari * MS_HARI),
      userAgent: input.userAgent?.slice(0, 500) ?? null,
    });
    await catatLog({
      ...dasarLog, actorUserId: u.userId, actorRole: u.role, entityId: u.userId, result: 'BERHASIL',
      notes: [catatanHp, cek.perluUpgrade ? 'Hash PIN di-upgrade ke argon2id' : null].filter(Boolean).join('; ') || null,
    }, tx);

    return { ok: true, token, role: u.role as Role, mustChangePin: u.mustChangePin };
  });
}

/** Validasi token sesi + perangkat; perpanjang otomatis (paling sering tiap 12 jam). */
export async function validasiSesi(token: string, deviceId: string | null | undefined, sekarang = new Date()): Promise<KonteksSesi | null> {
  if (!token || !deviceIdValid(deviceId)) return null;
  const [r] = await db
    .select({
      sessionId: sesi.sessionId,
      deviceIdHash: sesi.deviceIdHash,
      lastSeenAt: sesi.lastSeenAt,
      userId: appUser.userId,
      employeeId: appUser.employeeId,
      role: appUser.role,
      accountStatus: appUser.accountStatus,
      mustChangePin: appUser.mustChangePin,
      statusKaryawan: karyawan.statusKaryawan,
      namaLengkap: karyawan.namaLengkap,
      namaPanggilan: karyawan.namaPanggilan,
    })
    .from(sesi)
    .innerJoin(appUser, eq(appUser.userId, sesi.userId))
    .innerJoin(karyawan, eq(karyawan.employeeId, appUser.employeeId))
    .where(and(eq(sesi.tokenHash, hashToken(token)), isNull(sesi.revokedAt), gt(sesi.expiresAt, sekarang)));

  if (!r) return null;
  // Token dipakai dari HP lain → ditolak
  if (r.deviceIdHash !== hashPerangkat(deviceId)) return null;
  if (r.accountStatus !== 'AKTIF' || r.statusKaryawan !== 'AKTIF') return null;

  if (sekarang.getTime() - r.lastSeenAt.getTime() >= INTERVAL_PERPANJANG_MS) {
    const hari = angka(await bacaSemuaPengaturan(), 'SESSION_EXPIRY_DAYS');
    if (hari != null) {
      await db.update(sesi)
        .set({ lastSeenAt: sekarang, expiresAt: new Date(sekarang.getTime() + hari * MS_HARI) })
        .where(eq(sesi.sessionId, r.sessionId));
    }
  }
  return {
    sessionId: r.sessionId,
    userId: r.userId,
    employeeId: r.employeeId,
    role: r.role as Role,
    mustChangePin: r.mustChangePin,
    namaLengkap: r.namaLengkap,
    namaPanggilan: r.namaPanggilan,
  };
}

export async function cabutSesiToken(token: string, sekarang = new Date()): Promise<string | null> {
  const [r] = await db.update(sesi).set({ revokedAt: sekarang })
    .where(and(eq(sesi.tokenHash, hashToken(token)), isNull(sesi.revokedAt)))
    .returning({ userId: sesi.userId });
  return r?.userId ?? null;
}

/** Cabut semua sesi aktif user (opsional kecuali satu sesi). */
export async function cabutSemuaSesi(userId: string, tx: Tx | typeof db = db, kecualiSessionId?: string, sekarang = new Date()) {
  const syarat = [eq(sesi.userId, userId), isNull(sesi.revokedAt)];
  if (kecualiSessionId) syarat.push(ne(sesi.sessionId, kecualiSessionId));
  const r = await tx.update(sesi).set({ revokedAt: sekarang }).where(and(...syarat)).returning({ id: sesi.sessionId });
  return r.length;
}

export async function gantiPin(k: KonteksSesi, pinLama: string, pinBaru: string, ip: string | null): Promise<void> {
  const alasan = cekPinBaru(pinBaru);
  if (alasan) throw new GalatAturan(alasan);
  if (pinLama === pinBaru) throw new GalatAturan('PIN baru harus berbeda dari PIN lama.');

  await db.transaction(async (tx) => {
    const [u] = await tx.select().from(appUser).where(eq(appUser.userId, k.userId)).for('update');
    const cek = await verifikasiPin(pinLama, u.pinHash, u.pinSalt);
    if (!cek.cocok) {
      await catatLog({ actorUserId: k.userId, actorRole: k.role, action: 'GANTI_PIN', entityType: 'app_user', entityId: k.userId, result: 'DITOLAK', ip, notes: 'PIN lama salah' });
      throw new GalatAturan('PIN lama salah.');
    }
    await tx.update(appUser).set({
      pinHash: await hashPin(pinBaru), pinSalt: null, mustChangePin: false, pinChangedAt: new Date(),
    }).where(eq(appUser.userId, k.userId));
    const dicabut = await cabutSemuaSesi(k.userId, tx, k.sessionId);
    await catatLog({ actorUserId: k.userId, actorRole: k.role, action: 'GANTI_PIN', entityType: 'app_user', entityId: k.userId, result: 'BERHASIL', ip, notes: dicabut ? `${dicabut} sesi lain dicabut` : null }, tx);
  });
}
