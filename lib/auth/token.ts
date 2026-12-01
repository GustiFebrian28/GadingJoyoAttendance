import { createHmac, randomBytes } from 'node:crypto';

export const COOKIE_SESI = 'gj_sesi';
export const COOKIE_PERANGKAT = 'gj_perangkat';
/** Umur cookie di browser (batas atas SESSION_EXPIRY_DAYS). Masa berlaku resmi tetap di tabel `sesi`. */
export const UMUR_COOKIE_DETIK = 30 * 24 * 60 * 60;
/** Perpanjangan sesi paling sering tiap 12 jam. */
export const INTERVAL_PERPANJANG_MS = 12 * 60 * 60 * 1000;

function rahasia(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 16) throw new Error('SESSION_SECRET belum diatur (minimal 16 karakter)');
  return s;
}

/** Token acak 32 byte untuk cookie. */
export function buatToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Yang disimpan di DB hanya hash token. */
export function hashToken(token: string): string {
  return createHmac('sha256', rahasia()).update(`sesi:${token}`).digest('hex');
}

export function hashPerangkat(deviceId: string): string {
  return createHmac('sha256', rahasia()).update(`perangkat:${deviceId}`).digest('hex');
}

/** device_id yang wajar: 16–100 karakter aman-URL. */
export function deviceIdValid(id: string | null | undefined): id is string {
  return !!id && /^[A-Za-z0-9_-]{16,100}$/.test(id);
}
