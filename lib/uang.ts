/** Utilitas rupiah: pembulatan sesuai pengaturan & format tampilan. */

export type ModePembulatan = 'TERDEKAT' | 'KE_BAWAH' | 'KE_ATAS';

/** Buang galat floating-point kecil (mis. 7499.9999999 → 7500). */
function rapikan(x: number): number {
  return Math.round(x * 1e6) / 1e6;
}

/** Bulatkan ke kelipatan `unit` dengan mode tertentu. */
export function bulatkanRupiah(nilai: number, unit: number, mode: ModePembulatan): number {
  if (!(unit > 0)) throw new Error('Unit pembulatan rupiah harus > 0');
  const q = rapikan(nilai / unit);
  let r: number;
  switch (mode) {
    case 'TERDEKAT':
      r = Math.sign(q) * Math.round(Math.abs(q));
      break;
    case 'KE_BAWAH':
      r = Math.floor(q);
      break;
    case 'KE_ATAS':
      r = Math.ceil(q);
      break;
  }
  return rapikan(r * unit);
}

/** Bulatkan ke sen (2 desimal) — dipakai bila pembulatan hanya di total payroll. */
export function keSen(nilai: number): number {
  return Math.round(rapikan(nilai) * 100) / 100;
}

/** Format `Rp1.234.567` (desimal ditampilkan hanya bila ada). */
export function formatRupiah(nilai: number | null | undefined): string {
  if (nilai == null || Number.isNaN(nilai)) return '—';
  const neg = nilai < 0;
  const abs = Math.abs(nilai);
  const [bulat, des] = abs.toFixed(2).split('.');
  const ribuan = bulat.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const teks = des === '00' ? ribuan : `${ribuan},${des}`;
  return `${neg ? '−' : ''}Rp${teks}`;
}
