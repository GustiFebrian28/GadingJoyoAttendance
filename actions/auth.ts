'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { catatLog } from '@/lib/audit';
import { GalatAturan, jalankanAksi, type HasilAksi } from '@/lib/galat';
import { cabutSesiToken, gantiPin, prosesLogin } from '@/lib/auth/layanan';
import { ipPeminta, userAgentPeminta, wajibSesi } from '@/lib/auth/wajibSesi';
import { COOKIE_PERANGKAT, COOKIE_SESI, UMUR_COOKIE_DETIK } from '@/lib/auth/token';

const skemaLogin = z.object({
  loginId: z.string().trim().min(1, 'ID karyawan wajib diisi.').max(20),
  pin: z.string().regex(/^\d{6}$/, 'PIN harus 6 digit angka.'),
});

export type StatusForm = { pesan: string } | null;

export async function aksiLogin(_prev: StatusForm, form: FormData): Promise<StatusForm> {
  const parsed = skemaLogin.safeParse({ loginId: form.get('loginId'), pin: form.get('pin') });
  if (!parsed.success) return { pesan: parsed.error.issues[0].message };

  const hasil = await jalankanAksi(() =>
    prosesLogin({
      loginId: parsed.data.loginId,
      pin: parsed.data.pin,
      deviceId: cookies().get(COOKIE_PERANGKAT)?.value,
      ip: ipPeminta(),
      userAgent: userAgentPeminta(),
    }),
  );
  if (!hasil.ok) return { pesan: hasil.pesan };
  if (!hasil.data.ok) return { pesan: hasil.data.pesan };

  cookies().set(COOKIE_SESI, hasil.data.token, {
    path: '/', httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: UMUR_COOKIE_DETIK,
  });
  const wajibGanti = hasil.data.mustChangePin && hasil.data.role !== 'EMPLOYEE';
  redirect(wajibGanti ? '/ganti-pin' : '/');
}

export async function aksiLogout(): Promise<void> {
  const token = cookies().get(COOKIE_SESI)?.value;
  if (token) {
    const userId = await cabutSesiToken(token);
    if (userId) await catatLog({ actorUserId: userId, action: 'LOGOUT', entityType: 'app_user', entityId: userId, result: 'BERHASIL', ip: ipPeminta() });
  }
  cookies().delete(COOKIE_SESI);
  redirect('/login');
}

const skemaGantiPin = z.object({
  pinLama: z.string().regex(/^\d{6}$/, 'PIN lama harus 6 digit angka.'),
  pinBaru: z.string().regex(/^\d{6}$/, 'PIN baru harus 6 digit angka.'),
  konfirmasi: z.string(),
});

export async function aksiGantiPin(_prev: HasilAksi | null, form: FormData): Promise<HasilAksi | null> {
  const k = await wajibSesi(undefined, { bolehPinSementara: true });
  const hasil = await jalankanAksi(async () => {
    const p = skemaGantiPin.safeParse(Object.fromEntries(form));
    if (!p.success) throw new GalatAturan(p.error.issues[0].message);
    if (p.data.pinBaru !== p.data.konfirmasi) throw new GalatAturan('Konfirmasi PIN baru tidak sama.');
    await gantiPin(k, p.data.pinLama, p.data.pinBaru, ipPeminta());
  });
  if (hasil.ok) redirect('/?pin=diganti');
  return hasil;
}
