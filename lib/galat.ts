import { randomBytes } from 'node:crypto';

/** Pelanggaran aturan bisnis — pesannya ditampilkan apa adanya ke pengguna. */
export class GalatAturan extends Error {
  constructor(pesan: string) {
    super(pesan);
    this.name = 'GalatAturan';
  }
}

export type HasilAksi<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; pesan: string };

/** Error Next.js (redirect/notFound) harus diteruskan, bukan ditangkap. */
function errorNext(e: unknown): boolean {
  const digest = (e as { digest?: unknown })?.digest;
  return typeof digest === 'string' && (digest.startsWith('NEXT_REDIRECT') || digest === 'NEXT_NOT_FOUND');
}

/**
 * Bungkus isi Server Action: aturan bisnis → pesan apa adanya;
 * error lain → pesan umum + kode referensi (detail hanya di log server).
 */
export async function jalankanAksi<T>(fn: () => Promise<T>): Promise<HasilAksi<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (errorNext(e)) throw e;
    if (e instanceof GalatAturan) return { ok: false, pesan: e.message };
    const kode = randomBytes(4).toString('hex').toUpperCase();
    console.error(`[ERR-${kode}]`, e);
    return { ok: false, pesan: `Terjadi kesalahan sistem. Kode referensi: ERR-${kode}` };
  }
}
