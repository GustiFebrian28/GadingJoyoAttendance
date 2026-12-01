/**
 * Modul waktu tunggal — semua konversi WIB lewat sini.
 * Asia/Jakarta = UTC+7 tetap (tanpa DST), sehingga cukup offset konstan.
 * Penyimpanan: timestamptz (instan UTC) dan `date` (yyyy-MM-dd) untuk tanggal kerja.
 */

export const OFFSET_WIB_MENIT = 7 * 60;
const MS_MENIT = 60_000;
const MS_HARI = 86_400_000;

export const KODE_HARI = ['MIN', 'SEN', 'SEL', 'RAB', 'KAM', 'JUM', 'SAB'] as const;
export type KodeHari = (typeof KODE_HARI)[number];

const NAMA_HARI_PENDEK = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const NAMA_BULAN_PENDEK = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

const RE_TANGGAL = /^(\d{4})-(\d{2})-(\d{2})$/;
const RE_JAM = /^([01]\d|2[0-3]):([0-5]\d)$/;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** Komponen kalender WIB dari sebuah instan. */
export function komponenWib(d: Date) {
  const w = new Date(d.getTime() + OFFSET_WIB_MENIT * MS_MENIT);
  return {
    tahun: w.getUTCFullYear(),
    bulan: w.getUTCMonth() + 1,
    tanggal: w.getUTCDate(),
    jam: w.getUTCHours(),
    menit: w.getUTCMinutes(),
    detik: w.getUTCSeconds(),
    hariKe: w.getUTCDay(), // 0 = Minggu
  };
}

/** Tanggal WIB `yyyy-MM-dd` dari sebuah instan. */
export function tanggalWib(d: Date): string {
  const k = komponenWib(d);
  return `${k.tahun}-${pad2(k.bulan)}-${pad2(k.tanggal)}`;
}

/** Jam WIB `HH:mm` dari sebuah instan. */
export function jamWib(d: Date): string {
  const k = komponenWib(d);
  return `${pad2(k.jam)}:${pad2(k.menit)}`;
}

export function validTanggal(t: string): boolean {
  const m = RE_TANGGAL.exec(t);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

export function validJam(j: string): boolean {
  return RE_JAM.test(j);
}

/** `HH:mm` → menit sejak 00:00. */
export function jamKeMenit(jam: string): number {
  const m = RE_JAM.exec(jam);
  if (!m) throw new Error(`Format jam tidak valid: "${jam}" (harus HH:mm)`);
  return +m[1] * 60 + +m[2];
}

/** Tambah n hari ke tanggal `yyyy-MM-dd`. */
export function tambahHari(tanggal: string, n: number): string {
  const m = RE_TANGGAL.exec(tanggal);
  if (!m || !validTanggal(tanggal)) throw new Error(`Format tanggal tidak valid: "${tanggal}"`);
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]) + n * MS_HARI);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

/** Selisih hari kalender (b − a). */
export function selisihHari(a: string, b: string): number {
  return Math.round((wibKeInstan(b, '00:00').getTime() - wibKeInstan(a, '00:00').getTime()) / MS_HARI);
}

/** Tanggal `yyyy-MM-dd` + jam `HH:mm` WIB → instan (Date UTC). */
export function wibKeInstan(tanggal: string, jam: string, detik = 0): Date {
  const m = RE_TANGGAL.exec(tanggal);
  if (!m || !validTanggal(tanggal)) throw new Error(`Format tanggal tidak valid: "${tanggal}"`);
  const menit = jamKeMenit(jam);
  const utc = Date.UTC(+m[1], +m[2] - 1, +m[3]) + (menit - OFFSET_WIB_MENIT) * MS_MENIT + detik * 1000;
  return new Date(utc);
}

/** Kode hari (SEN..MIN) untuk tanggal kerja. */
export function kodeHari(tanggal: string): KodeHari {
  return KODE_HARI[komponenWib(wibKeInstan(tanggal, '12:00')).hariKe];
}

/** Apakah tanggal termasuk daftar hari kerja default (`SEN,SEL,...`; kosong = setiap hari). */
export function termasukHariKerja(tanggal: string, hariKerjaDefault: string | null | undefined): boolean {
  const daftar = (hariKerjaDefault ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (daftar.length === 0) return true;
  return daftar.includes(kodeHari(tanggal));
}

/** Info shift dari jam mulai/selesai: lintas hari bila jam_selesai ≤ jam_mulai. */
export function infoShift(jamMulai: string, jamSelesai: string) {
  const a = jamKeMenit(jamMulai);
  const b = jamKeMenit(jamSelesai);
  const lintasHari = b <= a;
  const durasiNormalMenit = lintasHari ? b + 1440 - a : b - a;
  return { lintasHari, durasiNormalMenit };
}

/** Jadwal mulai & selesai (instan) untuk tanggal kerja = tanggal mulai shift. */
export function jadwalShift(workDate: string, jamMulai: string, jamSelesai: string) {
  const { lintasHari, durasiNormalMenit } = infoShift(jamMulai, jamSelesai);
  const mulai = wibKeInstan(workDate, jamMulai);
  const selesai = wibKeInstan(lintasHari ? tambahHari(workDate, 1) : workDate, jamSelesai);
  return { mulai, selesai, lintasHari, durasiNormalMenit };
}

/** Potong detik & milidetik: 07:00:59 → 07:00:00 (menit penuh). */
export function potongKeMenit(d: Date): Date {
  return new Date(Math.floor(d.getTime() / MS_MENIT) * MS_MENIT);
}

/** Selisih menit penuh (a − b) setelah keduanya dipotong ke menit. */
export function selisihMenit(a: Date, b: Date): number {
  return Math.round((potongKeMenit(a).getTime() - potongKeMenit(b).getTime()) / MS_MENIT);
}

export function tambahMenit(d: Date, menit: number): Date {
  return new Date(d.getTime() + menit * MS_MENIT);
}

/** Bulatkan menit ke atas ke kelipatan (kelipatan ≤ 1 = apa adanya). */
export function bulatkanMenitKeAtas(menit: number, kelipatan: number): number {
  if (menit <= 0) return 0;
  if (kelipatan <= 1) return menit;
  return Math.ceil(menit / kelipatan) * kelipatan;
}

/** Bulatkan menit ke bawah ke kelipatan. */
export function bulatkanMenitKeBawah(menit: number, kelipatan: number): number {
  if (menit <= 0) return 0;
  if (kelipatan <= 1) return menit;
  return Math.floor(menit / kelipatan) * kelipatan;
}

/** Waktu server = waktu resmi (Prinsip 6). Satu titik agar mudah di-mock di tes. */
export function sekarang(): Date {
  return new Date();
}

/** Tanggal tampil `dd/MM/yyyy`. */
export function formatTanggal(tanggal: string): string {
  const m = RE_TANGGAL.exec(tanggal);
  if (!m) return tanggal;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

/** Tanggal tampil panjang: "Sab, 28 Nov 2026". */
export function formatTanggalPanjang(tanggal: string): string {
  const m = RE_TANGGAL.exec(tanggal);
  if (!m) return tanggal;
  const hari = NAMA_HARI_PENDEK[komponenWib(wibKeInstan(tanggal, '12:00')).hariKe];
  return `${hari}, ${+m[3]} ${NAMA_BULAN_PENDEK[+m[2] - 1]} ${m[1]}`;
}
