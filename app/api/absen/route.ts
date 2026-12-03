import { NextResponse } from 'next/server';
import { cookies, headers } from 'next/headers';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { validasiSesi } from '@/lib/auth/layanan';
import { COOKIE_PERANGKAT, COOKIE_SESI } from '@/lib/auth/token';
import { prosesAbsen } from '@/lib/domain/absensi';

export const dynamic = 'force-dynamic';

const skema = z.object({
  tipe: z.enum(['IN', 'OUT']),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  akurasi: z.coerce.number().min(0).max(100_000).optional(),
  fotoDiambil: z.coerce.number().int().positive().optional(),
  waktuKlien: z.coerce.number().int().positive().optional(),
  catatan: z.string().max(500).optional(),
});

/** Absen masuk/pulang. Multipart: foto (JPEG) + field. employee_id selalu dari sesi. */
export async function POST(req: Request) {
  const c = cookies();
  const k = await validasiSesi(c.get(COOKIE_SESI)?.value ?? '', c.get(COOKIE_PERANGKAT)?.value);
  if (!k) return NextResponse.json({ ok: false, pesan: 'Sesi berakhir. Silakan login ulang.' }, { status: 401 });
  if (k.mustChangePin && k.role !== 'EMPLOYEE') {
    return NextResponse.json({ ok: false, pesan: 'Ganti PIN sementara terlebih dahulu.' }, { status: 403 });
  }

  try {
    const form = await req.formData();
    const p = skema.safeParse({
      tipe: form.get('tipe'), lat: form.get('lat') || undefined, lng: form.get('lng') || undefined,
      akurasi: form.get('akurasi') || undefined, fotoDiambil: form.get('fotoDiambil') || undefined,
      waktuKlien: form.get('waktuKlien') || undefined, catatan: form.get('catatan') || undefined,
    });
    if (!p.success) return NextResponse.json({ ok: false, pesan: 'Data absen tidak lengkap.' }, { status: 400 });
    const file = form.get('foto');
    const foto = file instanceof Blob ? new Uint8Array(await file.arrayBuffer()) : null;
    const d = p.data;
    const h = headers();
    const hasil = await prosesAbsen({
      konteks: k, tipe: d.tipe, foto,
      fotoDiambil: d.fotoDiambil ? new Date(d.fotoDiambil) : null,
      posisi: d.lat != null && d.lng != null && d.akurasi != null ? { lat: d.lat, lng: d.lng, akurasi: d.akurasi } : null,
      clientTimestamp: d.waktuKlien ? new Date(d.waktuKlien) : null,
      catatan: d.catatan ?? null,
      userAgent: h.get('user-agent'),
      ip: h.get('x-real-ip') ?? h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
    });
    return NextResponse.json(hasil, { status: hasil.ok ? 200 : 422 });
  } catch (e) {
    const kode = randomBytes(4).toString('hex').toUpperCase();
    console.error(`[ERR-${kode}] absen`, e);
    return NextResponse.json({ ok: false, pesan: `Terjadi kesalahan sistem. Kode referensi: ERR-${kode}` }, { status: 500 });
  }
}
