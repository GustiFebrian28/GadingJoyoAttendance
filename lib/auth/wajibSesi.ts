/**
 * Satu pintu otorisasi untuk setiap Server Component / Server Action / Route Handler (Bagian 10.2).
 * Middleware hanya mengecek keberadaan cookie; validasi sesungguhnya di sini.
 */
import 'server-only';
import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { GalatAturan } from '@/lib/galat';
import { validasiSesi, type KonteksSesi, type Role } from '@/lib/auth/layanan';
import { COOKIE_PERANGKAT, COOKIE_SESI } from '@/lib/auth/token';

const sesiSaatIni = cache(async (): Promise<KonteksSesi | null> => {
  const c = cookies();
  const token = c.get(COOKIE_SESI)?.value;
  if (!token) return null;
  return validasiSesi(token, c.get(COOKIE_PERANGKAT)?.value);
});

interface Opsi {
  /** Izinkan Admin/Supervisor yang masih memakai PIN sementara (hanya untuk halaman/aksi ganti PIN & logout). */
  bolehPinSementara?: boolean;
}

/**
 * Wajib sesi valid. `roles` kosong = semua role.
 * Tidak ada sesi → redirect /login. Admin/Supervisor dengan PIN sementara → redirect /ganti-pin.
 * Role tidak berhak → GalatAturan.
 */
export async function wajibSesi(roles?: Role[], opsi: Opsi = {}): Promise<KonteksSesi> {
  const k = await sesiSaatIni();
  if (!k) redirect('/login');
  if (!opsi.bolehPinSementara && k.mustChangePin && (k.role === 'ADMIN' || k.role === 'SUPERVISOR')) {
    redirect('/ganti-pin');
  }
  if (roles && roles.length > 0 && !roles.includes(k.role)) {
    throw new GalatAturan('Anda tidak berhak melakukan aksi ini.');
  }
  return k;
}

/** Sesi bila ada, tanpa redirect (untuk halaman login). */
export async function sesiOpsional(): Promise<KonteksSesi | null> {
  return sesiSaatIni();
}

export function ipPeminta(): string | null {
  const h = headers();
  return h.get('x-real-ip') ?? h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
}

export function userAgentPeminta(): string | null {
  return headers().get('user-agent');
}
