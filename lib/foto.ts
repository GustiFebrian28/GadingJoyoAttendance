/**
 * Foto absensi di Supabase Storage, bucket PRIVAT `foto-absensi` (Bagian 7.2).
 * Hanya server yang memegang service role key. Tampil lewat signed URL ≤ 5 menit.
 */
import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { komponenWib } from '@/lib/waktu';

export const BUCKET_FOTO = 'foto-absensi';
export const MAKS_UKURAN_FOTO = 3 * 1024 * 1024;
const UMUR_SIGNED_URL_DETIK = 300;

let klien: SupabaseClient | null = null;
function storage() {
  if (!klien) {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY belum diatur');
    klien = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  return klien.storage.from(BUCKET_FOTO);
}

const p2 = (n: number) => String(n).padStart(2, '0');

/** `yyyy-MM/<employee_id>_<IN|OUT>_<yyyyMMdd-HHmmss>.jpg` (waktu server WIB). */
export function pathFoto(employeeId: string, tipe: 'IN' | 'OUT', waktu: Date): string {
  const k = komponenWib(waktu);
  const tgl = `${k.tahun}${p2(k.bulan)}${p2(k.tanggal)}-${p2(k.jam)}${p2(k.menit)}${p2(k.detik)}`;
  return `${k.tahun}-${p2(k.bulan)}/${employeeId}_${tipe}_${tgl}.jpg`;
}

/** Cek tanda tangan JPEG (FF D8 FF). */
export function apakahJpeg(buf: Uint8Array): boolean {
  return buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

export type HasilUnggah = { ok: true } | { ok: false; sudahAda: boolean; pesan: string };

export async function unggahFoto(path: string, isi: Uint8Array): Promise<HasilUnggah> {
  const { error } = await storage().upload(path, isi, { contentType: 'image/jpeg', upsert: false });
  if (!error) return { ok: true };
  const sudahAda = /exists|duplicate/i.test(error.message);
  return { ok: false, sudahAda, pesan: error.message };
}

export async function hapusFoto(path: string): Promise<void> {
  const { error } = await storage().remove([path]);
  if (error) console.error('[foto] gagal menghapus', path, error.message);
}

/** Signed URL berumur pendek. Panggil HANYA setelah cek sesi & role. */
export async function urlFoto(path: string): Promise<string | null> {
  const { data, error } = await storage().createSignedUrl(path, UMUR_SIGNED_URL_DETIK);
  return error ? null : data.signedUrl;
}
