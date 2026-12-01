/**
 * Pengaturan dari tabel `pengaturan`. Sistem tidak mengarang nilai (Prinsip 5):
 * nilai kosong → BELUM DIKONFIGURASI (null).
 */
import { db, type Tx } from '@/lib/db/client';
import { pengaturan } from '@/lib/db/schema';

export type BarisPengaturan = typeof pengaturan.$inferSelect;
export type PetaPengaturan = Map<string, BarisPengaturan>;

export const BELUM_DIKONFIGURASI = 'BELUM DIKONFIGURASI';

export async function bacaSemuaPengaturan(tx: Tx | typeof db = db): Promise<PetaPengaturan> {
  const rows = await tx.select().from(pengaturan);
  return new Map(rows.map((r) => [r.settingKey, r]));
}

function nilaiMentah(peta: PetaPengaturan, key: string): string | null {
  const v = peta.get(key)?.settingValue;
  return v == null || v.trim() === '' ? null : v.trim();
}

/** Angka (INTEGER/NUMBER) atau null bila belum dikonfigurasi. */
export function angka(peta: PetaPengaturan, key: string): number | null {
  const v = nilaiMentah(peta, key);
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Teks/ENUM atau null bila belum dikonfigurasi. */
export function teks<T extends string = string>(peta: PetaPengaturan, key: string): T | null {
  return nilaiMentah(peta, key) as T | null;
}

/** Validasi nilai baru terhadap tipe & allowed_values. Mengembalikan pesan galat atau null. */
export function validasiNilai(baris: BarisPengaturan, nilai: string | null): string | null {
  if (nilai == null || nilai.trim() === '') {
    return baris.wajib === 'WAJIB' ? 'Pengaturan wajib tidak boleh dikosongkan.' : null;
  }
  const v = nilai.trim();
  const allowed = baris.allowedValues?.trim() || null;
  switch (baris.settingType) {
    case 'INTEGER':
    case 'NUMBER': {
      const n = Number(v);
      if (!Number.isFinite(n)) return 'Harus berupa angka.';
      if (baris.settingType === 'INTEGER' && !Number.isInteger(n)) return 'Harus bilangan bulat.';
      if (n < 0) return 'Tidak boleh negatif.';
      if (allowed) {
        const rentang = /^(\d+)-(\d+)$/.exec(allowed);
        if (rentang) {
          if (n < +rentang[1] || n > +rentang[2]) return `Harus di antara ${rentang[1]} dan ${rentang[2]}.`;
        } else if (!allowed.split(',').map((s) => s.trim()).includes(v)) {
          return `Pilihan yang diperbolehkan: ${allowed}.`;
        }
      }
      return null;
    }
    case 'ENUM':
      if (allowed && !allowed.split(',').map((s) => s.trim()).includes(v)) return `Pilihan yang diperbolehkan: ${allowed}.`;
      return null;
    default:
      return null;
  }
}
