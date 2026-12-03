'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { GalatAturan, jalankanAksi, type HasilAksi } from '@/lib/galat';
import { ajukanKoreksi, batalkanKoreksiSendiri, JENIS_KOREKSI_KARYAWAN } from '@/lib/domain/koreksi';
import { ipPeminta, wajibSesi } from '@/lib/auth/wajibSesi';

const skema = z.object({
  jenis: z.enum(JENIS_KOREKSI_KARYAWAN),
  workDate: z.string(),
  jam: z.string(),
  alasan: z.string().max(500),
});

/** employee_id selalu dari sesi — karyawan hanya bisa mengajukan untuk dirinya sendiri. */
export async function aksiAjukanKoreksi(_prev: HasilAksi | null, form: FormData): Promise<HasilAksi> {
  const hasil = await jalankanAksi(async () => {
    const k = await wajibSesi();
    const p = skema.safeParse(Object.fromEntries(form));
    if (!p.success) throw new GalatAturan('Lengkapi jenis, tanggal, jam, dan alasan.');
    await ajukanKoreksi(k, p.data, ipPeminta());
    return undefined;
  });
  if (hasil.ok) revalidatePath('/');
  return hasil;
}

export async function aksiBatalkanKoreksi(correctionId: string): Promise<HasilAksi> {
  const hasil = await jalankanAksi(async () => {
    const k = await wajibSesi();
    await batalkanKoreksiSendiri(k, z.string().min(1).parse(correctionId), ipPeminta());
    return undefined;
  });
  revalidatePath('/');
  return hasil;
}
