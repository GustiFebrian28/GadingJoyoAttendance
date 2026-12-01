'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { jalankanAksi, type HasilAksi } from '@/lib/galat';
import { aksiAkun, buatAkun } from '@/lib/auth/akun';
import { ipPeminta, wajibSesi } from '@/lib/auth/wajibSesi';

const skemaBuat = z.object({
  employeeId: z.string().regex(/^GJ-\d{3,}$/),
  role: z.enum(['EMPLOYEE', 'ADMIN', 'SUPERVISOR']),
});

/** Mengembalikan PIN sementara (tampil sekali). */
export async function aksiBuatAkun(input: z.input<typeof skemaBuat>): Promise<HasilAksi<string>> {
  const hasil = await jalankanAksi(async () => {
    const k = await wajibSesi(['ADMIN', 'SUPERVISOR']);
    const p = skemaBuat.parse(input);
    return buatAkun(k, p.employeeId, p.role, ipPeminta());
  });
  revalidatePath('/akun');
  return hasil;
}

const skemaAksi = z.object({
  userId: z.string().min(1),
  aksi: z.enum(['RESET_PIN', 'BUKA_KUNCI', 'KUNCI_AKUN', 'RESET_HP', 'CABUT_SEMUA_SESI']),
});

/** RESET_PIN mengembalikan PIN sementara; aksi lain null. */
export async function aksiKelolaAkun(input: z.input<typeof skemaAksi>): Promise<HasilAksi<string | null>> {
  const hasil = await jalankanAksi(async () => {
    const k = await wajibSesi(['ADMIN', 'SUPERVISOR']);
    const p = skemaAksi.parse(input);
    return aksiAkun(k, p.userId, p.aksi, ipPeminta());
  });
  revalidatePath('/akun');
  return hasil;
}
