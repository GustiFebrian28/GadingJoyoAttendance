'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { GalatAturan, jalankanAksi, type HasilAksi } from '@/lib/galat';
import { ipPeminta, wajibSesi } from '@/lib/auth/wajibSesi';
import { inputManual, putuskanDitandai, putuskanKoreksi, putuskanLembur } from '@/lib/domain/persetujuan';
import { tetapkanOff } from '@/lib/domain/pantau';

const id = z.string().min(1).max(60);
const catatan = z.string().max(500).optional();

/** Semua aksi: sesi + role diperiksa DI DALAM jalankanAksi; hak per-objek diperiksa di domain. */
export async function aksiPutuskanKoreksi(correctionId: string, keputusan: 'SETUJU' | 'TOLAK', note?: string): Promise<HasilAksi> {
  const hasil = await jalankanAksi(async () => {
    const k = await wajibSesi(['ADMIN', 'SUPERVISOR']);
    await putuskanKoreksi(k, id.parse(correctionId), z.enum(['SETUJU', 'TOLAK']).parse(keputusan), catatan.parse(note), ipPeminta());
    return undefined;
  });
  revalidatePath('/persetujuan');
  return hasil;
}

export async function aksiPutuskanDitandai(attendanceId: string, keputusan: 'TERIMA' | 'TOLAK', note?: string): Promise<HasilAksi> {
  const hasil = await jalankanAksi(async () => {
    const k = await wajibSesi(['ADMIN', 'SUPERVISOR']);
    await putuskanDitandai(k, id.parse(attendanceId), z.enum(['TERIMA', 'TOLAK']).parse(keputusan), catatan.parse(note), ipPeminta());
    return undefined;
  });
  revalidatePath('/persetujuan');
  return hasil;
}

export async function aksiPutuskanLembur(overtimeId: string, keputusan: 'SETUJU' | 'TOLAK', menit: number | null, note?: string): Promise<HasilAksi> {
  const hasil = await jalankanAksi(async () => {
    const k = await wajibSesi(['ADMIN', 'SUPERVISOR']);
    await putuskanLembur(
      k, id.parse(overtimeId), z.enum(['SETUJU', 'TOLAK']).parse(keputusan),
      menit == null ? undefined : z.number().int().parse(menit), catatan.parse(note), ipPeminta(),
    );
    return undefined;
  });
  revalidatePath('/persetujuan');
  return hasil;
}

const skemaManual = z.object({
  employeeId: id,
  jenis: z.enum(['MANUAL_IN', 'MANUAL_OUT']),
  workDate: z.string(),
  jam: z.string(),
  alasan: z.string().max(500),
});

export async function aksiInputManual(_prev: HasilAksi<{ langsung: boolean }> | null, form: FormData): Promise<HasilAksi<{ langsung: boolean }>> {
  const hasil = await jalankanAksi(async () => {
    const k = await wajibSesi(['ADMIN', 'SUPERVISOR']);
    const p = skemaManual.safeParse(Object.fromEntries(form));
    if (!p.success) throw new GalatAturan('Lengkapi karyawan, jenis, tanggal, jam, dan alasan.');
    const r = await inputManual(k, p.data, ipPeminta());
    return { langsung: r.langsung };
  });
  if (hasil.ok) {
    revalidatePath('/persetujuan');
    revalidatePath('/pantau');
  }
  return hasil;
}

export async function aksiTetapkanOff(employeeId: string, workDate: string, alasan: string): Promise<HasilAksi> {
  const hasil = await jalankanAksi(async () => {
    const k = await wajibSesi(['SUPERVISOR']);
    await tetapkanOff(k, id.parse(employeeId), z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(workDate), z.string().max(500).parse(alasan), ipPeminta());
    return undefined;
  });
  revalidatePath('/pantau');
  return hasil;
}
