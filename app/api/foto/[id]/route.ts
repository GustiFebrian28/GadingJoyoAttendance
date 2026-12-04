import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { absensi } from '@/lib/db/schema';
import { validasiSesi } from '@/lib/auth/layanan';
import { COOKIE_PERANGKAT, COOKIE_SESI } from '@/lib/auth/token';
import { urlFoto } from '@/lib/foto';

export const dynamic = 'force-dynamic';

/**
 * Foto absensi (bucket privat). Hanya Admin/Supervisor; membuat signed URL berumur pendek lalu mengalihkan.
 * Dipanggil sebagai <img src="/api/foto/ABS-...">, sehingga URL yang kedaluwarsa tidak pernah tersimpan di halaman.
 */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const c = cookies();
  const k = await validasiSesi(c.get(COOKIE_SESI)?.value ?? '', c.get(COOKIE_PERANGKAT)?.value);
  if (!k) return new NextResponse('Sesi berakhir', { status: 401 });
  if (k.role !== 'ADMIN' && k.role !== 'SUPERVISOR') return new NextResponse('Tidak berhak', { status: 403 });
  if (k.mustChangePin) return new NextResponse('Ganti PIN sementara terlebih dahulu', { status: 403 });

  const [a] = await db.select({ p: absensi.photoPath }).from(absensi).where(eq(absensi.attendanceId, params.id));
  if (!a?.p) return new NextResponse('Foto tidak ada', { status: 404 });
  const url = await urlFoto(a.p);
  if (!url) return new NextResponse('Foto tidak dapat dibuka', { status: 502 });
  const res = NextResponse.redirect(url, 302);
  res.headers.set('Cache-Control', 'private, no-store');
  return res;
}
