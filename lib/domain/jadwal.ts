/**
 * Jadwal hari ini (Bagian 6.1): `jadwal` lalu default karyawan (hanya pada hari_kerja_default).
 * work_date = tanggal mulai shift.
 */
import 'server-only';
import { and, eq } from 'drizzle-orm';
import { db, type Tx } from '@/lib/db/client';
import { jadwal, karyawan, lokasi, shift } from '@/lib/db/schema';
import { jadwalShift, termasukHariKerja } from '@/lib/waktu';

export type DbAtauTx = Tx | typeof db;
export type BarisShift = typeof shift.$inferSelect;
export type BarisLokasi = typeof lokasi.$inferSelect;
export type BarisKaryawan = typeof karyawan.$inferSelect;

export interface JadwalHari {
  workDate: string;
  /** true = hari kerja terjadwal. */
  kerja: boolean;
  sumber: 'JADWAL' | 'DEFAULT' | 'LIBUR_JADWAL' | 'BUKAN_HARI_KERJA';
  shift: BarisShift | null;
  lokasi: BarisLokasi | null;
  mulai: Date | null;
  selesai: Date | null;
}

async function ambilShift(tx: DbAtauTx, id: string | null) {
  if (!id) return null;
  const [s] = await tx.select().from(shift).where(eq(shift.shiftId, id));
  return s ?? null;
}
async function ambilLokasi(tx: DbAtauTx, id: string | null) {
  if (!id) return null;
  const [l] = await tx.select().from(lokasi).where(eq(lokasi.locationId, id));
  return l ?? null;
}

export async function jadwalHari(tx: DbAtauTx, k: BarisKaryawan, workDate: string): Promise<JadwalHari> {
  const [j] = await tx.select().from(jadwal).where(and(eq(jadwal.employeeId, k.employeeId), eq(jadwal.workDate, workDate)));

  let kerja: boolean;
  let sumber: JadwalHari['sumber'];
  let shiftId: string | null;
  let lokasiId: string | null;

  if (j) {
    kerja = j.jenis === 'KERJA';
    sumber = kerja ? 'JADWAL' : 'LIBUR_JADWAL';
    shiftId = j.shiftId ?? k.defaultShiftId;
    lokasiId = j.locationId ?? k.defaultLocationId;
  } else {
    kerja = termasukHariKerja(workDate, k.hariKerjaDefault) && !!k.defaultShiftId;
    sumber = kerja ? 'DEFAULT' : 'BUKAN_HARI_KERJA';
    shiftId = k.defaultShiftId;
    lokasiId = k.defaultLocationId;
  }
  // Di luar masa kerja karyawan → bukan hari kerja
  if (k.tanggalMasuk && workDate < k.tanggalMasuk) kerja = false;
  if (k.tanggalKeluar && workDate > k.tanggalKeluar) kerja = false;

  const s = await ambilShift(tx, shiftId);
  const l = await ambilLokasi(tx, lokasiId);
  if (kerja && !s) kerja = false; // jadwal kerja tanpa shift tidak bisa dipakai
  const js = s ? jadwalShift(workDate, s.jamMulai, s.jamSelesai) : null;
  return { workDate, kerja, sumber, shift: s, lokasi: l, mulai: js?.mulai ?? null, selesai: js?.selesai ?? null };
}
