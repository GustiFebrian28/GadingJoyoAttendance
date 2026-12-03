import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { catatLog } from '@/lib/audit';
import { hitungUlangRentang, rentangJobHarian } from '@/lib/domain/rekapHarian';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

function sah(header: string | null): boolean {
  const rahasia = process.env.CRON_SECRET;
  if (!rahasia || !header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(`Bearer ${rahasia}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Vercel Cron 01:00 WIB (`0 18 * * *` UTC): hitung ulang rekap 3 hari terakhir. */
export async function GET(req: Request) {
  if (!sah(req.headers.get('authorization'))) {
    return NextResponse.json({ pesan: 'Tidak berhak' }, { status: 401 });
  }
  const { dari, sampai } = rentangJobHarian();
  const ringkasan = await hitungUlangRentang(dari, sampai);
  await catatLog({
    action: 'JOB_REKAP_HARIAN', entityType: 'perhitungan_harian', result: ringkasan.GAGAL ? 'GAGAL' : 'BERHASIL',
    afterValue: { dari, sampai, ...ringkasan },
  });
  return NextResponse.json({ dari, sampai, ringkasan });
}
