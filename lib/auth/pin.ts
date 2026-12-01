/**
 * PIN 6 digit: aturan PIN baru, hash argon2id (+ pepper), verifikasi hash lama Apps Script (Bagian 10.3).
 * Tidak mengimpor DB agar bisa dites sebagai unit.
 */
import { createHash, randomInt } from 'node:crypto';
import { hash as argonHash, verify as argonVerify } from '@node-rs/argon2';

const RE_PIN = /^\d{6}$/;

/** Mengembalikan pesan galat bila PIN baru tidak boleh dipakai, atau null bila boleh. */
export function cekPinBaru(pin: string): string | null {
  if (!RE_PIN.test(pin)) return 'PIN harus 6 digit angka.';
  const d = pin.split('').map(Number);
  if (d.every((x) => x === d[0])) return 'PIN tidak boleh angka yang sama semua (mis. 111111).';
  const naik = d.every((x, i) => i === 0 || x === (d[i - 1] + 1) % 10);
  const turun = d.every((x, i) => i === 0 || x === (d[i - 1] + 9) % 10);
  if (naik || turun) return 'PIN tidak boleh angka berurutan (mis. 123456 atau 654321).';
  for (const p of [2, 3]) {
    if (pin === pin.slice(0, p).repeat(6 / p)) return 'PIN tidak boleh berpola berulang (mis. 121212 atau 123123).';
  }
  return null;
}

/** PIN sementara acak yang lolos aturan PIN baru. */
export function buatPinSementara(): string {
  for (;;) {
    const pin = String(randomInt(0, 1_000_000)).padStart(6, '0');
    if (cekPinBaru(pin) == null) return pin;
  }
}

function pepper(): Buffer {
  const p = process.env.PIN_PEPPER;
  if (!p || p.length < 16) throw new Error('PIN_PEPPER belum diatur (minimal 16 karakter)');
  return Buffer.from(p, 'utf8');
}

export async function hashPin(pin: string): Promise<string> {
  return argonHash(pin, { secret: pepper() });
}

export type JenisHash = 'ARGON2' | 'LAMA_V2' | 'LAMA_V1';

export function jenisHash(pinHash: string): JenisHash {
  if (pinHash.startsWith('$argon2')) return 'ARGON2';
  if (pinHash.startsWith('v2$')) return 'LAMA_V2';
  return 'LAMA_V1';
}

function sha256Hex(s: string): string {
  return createHash('sha256').update(s, 'utf8').digest('hex');
}

/** Algoritma lama `authHashPin_` (Apps Script). N=100 untuk `v2$`, N=1000 untuk format tanpa awalan. */
export function hashPinLama(pin: string, salt: string, pepperLama: string, iterasi: number): string {
  let h = `${pepperLama}|${salt}|${pin}`;
  for (let i = 0; i < iterasi; i++) h = sha256Hex(`${h}|${salt}`);
  return h;
}

function samaWaktuKonstan(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export type HasilVerifikasi =
  | { cocok: true; perluUpgrade: boolean }
  | { cocok: false; alasan: 'SALAH' | 'PEPPER_LAMA_TIDAK_ADA' };

export async function verifikasiPin(pin: string, pinHash: string, pinSalt: string | null): Promise<HasilVerifikasi> {
  const jenis = jenisHash(pinHash);
  if (jenis === 'ARGON2') {
    const ok = await argonVerify(pinHash, pin, { secret: pepper() });
    return ok ? { cocok: true, perluUpgrade: false } : { cocok: false, alasan: 'SALAH' };
  }
  const pepperLama = process.env.LEGACY_PIN_PEPPER;
  if (!pepperLama) return { cocok: false, alasan: 'PEPPER_LAMA_TIDAK_ADA' };
  const salt = pinSalt ?? '';
  const target = jenis === 'LAMA_V2' ? pinHash.slice(3) : pinHash;
  const hitung = hashPinLama(pin, salt, pepperLama, jenis === 'LAMA_V2' ? 100 : 1000);
  return samaWaktuKonstan(hitung, target.toLowerCase())
    ? { cocok: true, perluUpgrade: true }
    : { cocok: false, alasan: 'SALAH' };
}
