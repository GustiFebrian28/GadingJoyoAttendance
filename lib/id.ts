import { randomBytes } from 'node:crypto';
import { tanggalWib } from '@/lib/waktu';

/** Prefix ID transaksi (spesifikasi Bagian 5). */
export type PrefixId =
  | 'TRF' | 'JDW' | 'ABS' | 'KTH' | 'HRN' | 'KOR' | 'LMB' | 'KMP' | 'KSB' | 'MKS'
  | 'RUN' | 'PAY' | 'STL' | 'BYR' | 'SLP' | 'USR' | 'LOG' | 'SES';

/** `PREFIX-yyyyMMdd-XXXXXX` (tanggal WIB, 6 heksadesimal kapital acak). */
export function buatId(prefix: PrefixId, waktu: Date = new Date()): string {
  const tgl = tanggalWib(waktu).replaceAll('-', '');
  const acak = randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${tgl}-${acak}`;
}

/** ID karyawan berikutnya: GJ-001, GJ-002, … (minimal 3 digit). */
export function idKaryawanBerikutnya(idTerakhir: string | null): string {
  const n = idTerakhir ? Number(idTerakhir.replace(/^GJ-/, '')) : 0;
  return `GJ-${String(n + 1).padStart(3, '0')}`;
}
