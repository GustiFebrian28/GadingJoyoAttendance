import { NextResponse, type NextRequest } from 'next/server';

// Catatan: middleware berjalan di Edge — hanya urusan cookie, tanpa DB.
// Validasi sesi + role tetap di setiap Server Action/Route Handler lewat wajibSesi().
const COOKIE_SESI = 'gj_sesi';
const COOKIE_PERANGKAT = 'gj_perangkat';
const UMUR_COOKIE_DETIK = 30 * 24 * 60 * 60;
const TAHUN_DETIK = 365 * 24 * 60 * 60;
const RUTE_PUBLIK = ['/login'];

function idAcak(): string {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const token = req.cookies.get(COOKIE_SESI)?.value;
  const publik = RUTE_PUBLIK.some((r) => pathname === r || pathname.startsWith(`${r}/`));

  const res = !token && !publik
    ? NextResponse.redirect(new URL('/login', req.url))
    : NextResponse.next();

  const aman = process.env.NODE_ENV === 'production';
  // Identitas perangkat: dibuat sekali, disalin ke localStorage oleh klien (lihat SinkronPerangkat).
  if (!req.cookies.get(COOKIE_PERANGKAT)?.value) {
    res.cookies.set(COOKIE_PERANGKAT, idAcak(), { path: '/', sameSite: 'lax', secure: aman, maxAge: TAHUN_DETIK });
  }
  // Perpanjang umur cookie sesi (masa berlaku resmi tetap di tabel `sesi`).
  if (token) {
    res.cookies.set(COOKIE_SESI, token, { path: '/', httpOnly: true, sameSite: 'lax', secure: aman, maxAge: UMUR_COOKIE_DETIK });
  }
  return res;
}

export const config = {
  matcher: ['/((?!api/cron|_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|svg|ico|webmanifest)$).*)'],
};
