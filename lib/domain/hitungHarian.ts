/**
 * Kalkulasi harian — FUNGSI MURNI (spesifikasi Bagian 6.4).
 * Tidak membaca DB, tidak membaca jam sistem. Semua nilai masuk lewat argumen.
 *
 * Prinsip 5: pengaturan wajib yang kosong TIDAK diisi default.
 *  - Pengaturan menit kosong  → menit tidak bisa dihitung, calcStatus PERLU_REVIEW.
 *  - Pengaturan/tarif rupiah kosong → menit tetap dihitung, kolom rupiah null, PERLU_REVIEW.
 */
import {
  bulatkanMenitKeAtas,
  bulatkanMenitKeBawah,
  jadwalShift,
  selisihMenit,
} from '@/lib/waktu';
import { bulatkanRupiah, keSen, type ModePembulatan } from '@/lib/uang';

export type ModeToleransi = 'AMBANG' | 'DIKURANGKAN';
export type MetodeTelat = 'METODE_1_PRORATA' | 'METODE_2_DENDA';
export type ModeUangMakan = 'TIDAK_ADA' | 'NATURA' | 'UANG_DI_PAYROLL';
export type TahapPembulatan = 'PER_HARI' | 'TOTAL_PAYROLL';

/** Pengaturan yang sudah di-resolve (prioritas shift/lokasi/tarif → global) oleh pemanggil. */
export interface PengaturanHarian {
  /** Toleransi berlaku: `shift.toleransi_telat_menit` bila terisi, selain itu `LATE_GRACE_MINUTES`. */
  toleransiMenit: number | null;
  modeToleransi: ModeToleransi | null;
  metodeTelat: MetodeTelat | null;
  pembulatanMenit: number | null; // TIME_ROUNDING_MINUTES
  dendaPerMenit: number | null; // LATE_DEDUCTION_PER_MINUTE (wajib bila Metode 2)
  dendaMaksPerHari: number | null; // opsional
  persenLembur: number | null; // override tarif bila ada, selain itu OVERTIME_PERCENTAGE
  pembulatanLemburMenit: number | null; // OVERTIME_ROUNDING_MINUTES
  lemburMinMenit: number | null; // opsional
  lemburMaksMenitPerHari: number | null; // opsional
  modeUangMakan: ModeUangMakan | null;
  uangMakanPerHari: number | null; // wajib bila UANG_DI_PAYROLL
  unitPembulatanRupiah: number | null;
  modePembulatanRupiah: ModePembulatan | null;
  tahapPembulatanRupiah: TahapPembulatan | null;
}

export interface InputHarian {
  workDate: string; // yyyy-MM-dd (tanggal mulai shift)
  jamMulai: string; // HH:mm
  jamSelesai: string; // HH:mm (≤ jamMulai → lintas hari)
  actualIn: Date;
  actualOut: Date;
  upahHarian: number | null; // dari riwayat_tarif yang berlaku
  lemburDisetujuiMenit: number; // dari persetujuan_lembur DISETUJUI (0 bila tidak ada)
  pengaturan: PengaturanHarian;
}

export interface HasilHarian {
  scheduledStart: Date;
  scheduledEnd: Date;
  normalMinutes: number;
  graceMinutesApplied: number | null;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  recognizedMinutes: number;
  overtimeCandidateMinutes: number;
  approvedOvertimeMinutes: number;
  lateMethodApplied: MetodeTelat | null;
  dailyWageApplied: number | null;
  overtimePctApplied: number | null;
  wageAmount: number | null;
  lateDeductionAmount: number | null;
  overtimeAmount: number | null;
  mealAllowanceAmount: number | null;
  /** DIHITUNG bila lengkap; PERLU_REVIEW bila ada pengaturan/tarif yang belum ada. */
  calcStatus: 'DIHITUNG' | 'PERLU_REVIEW';
  /** Alasan PERLU_REVIEW (untuk `review_note`). */
  kendala: string[];
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

export function hitungHarian(input: InputHarian): HasilHarian {
  const p = input.pengaturan;
  const kendala: string[] = [];
  const { mulai, selesai, durasiNormalMenit: normal } = jadwalShift(input.workDate, input.jamMulai, input.jamSelesai);

  // ---------- Bagian menit ----------
  const kurangMenit: string[] = [];
  if (p.toleransiMenit == null) kurangMenit.push('LATE_GRACE_MINUTES');
  if (p.modeToleransi == null) kurangMenit.push('LATE_GRACE_MODE');
  if (p.metodeTelat == null) kurangMenit.push('LATE_DEDUCTION_METHOD');
  if (p.pembulatanMenit == null) kurangMenit.push('TIME_ROUNDING_MINUTES');
  if (p.pembulatanLemburMenit == null) kurangMenit.push('OVERTIME_ROUNDING_MINUTES');

  const hasil: HasilHarian = {
    scheduledStart: mulai,
    scheduledEnd: selesai,
    normalMinutes: normal,
    graceMinutesApplied: p.toleransiMenit,
    lateMinutes: 0,
    earlyLeaveMinutes: 0,
    recognizedMinutes: 0,
    overtimeCandidateMinutes: 0,
    approvedOvertimeMinutes: 0,
    lateMethodApplied: p.metodeTelat,
    dailyWageApplied: input.upahHarian,
    overtimePctApplied: p.persenLembur,
    wageAmount: null,
    lateDeductionAmount: null,
    overtimeAmount: null,
    mealAllowanceAmount: null,
    calcStatus: 'DIHITUNG',
    kendala,
  };

  if (kurangMenit.length > 0) {
    kendala.push(`Pengaturan BELUM DIKONFIGURASI: ${kurangMenit.join(', ')}`);
    hasil.calcStatus = 'PERLU_REVIEW';
    return hasil;
  }

  const G = p.toleransiMenit!;
  const selisihMasuk = selisihMenit(input.actualIn, mulai); // menit penuh; 07:00:59 = 0

  // Telat
  let telatMentah = 0;
  if (selisihMasuk > G) telatMentah = p.modeToleransi === 'AMBANG' ? selisihMasuk : selisihMasuk - G;
  const late = bulatkanMenitKeAtas(telatMentah, p.pembulatanMenit!);

  // Pulang cepat
  const early = bulatkanMenitKeAtas(Math.max(0, selisihMenit(selesai, input.actualOut)), p.pembulatanMenit!);

  // Menit diakui. awal_diakui = scheduled_start + late (setara actual_in − G untuk DIKURANGKAN,
  // actual_in untuk AMBANG; memakai menit telat yang sudah dibulatkan). akhir_diakui = scheduled_end − early.
  let recognized: number;
  if (p.metodeTelat === 'METODE_1_PRORATA') {
    recognized = clamp(normal - early - late, 0, normal);
  } else {
    // Metode 2: telat tidak memotong menit
    recognized = clamp(normal - early, 0, normal);
  }

  // Lembur
  let kandidat = Math.max(0, selisihMenit(input.actualOut, selesai));
  kandidat = bulatkanMenitKeBawah(kandidat, p.pembulatanLemburMenit!);
  if (p.lemburMinMenit != null && kandidat < p.lemburMinMenit) kandidat = 0;
  if (p.lemburMaksMenitPerHari != null) kandidat = Math.min(kandidat, p.lemburMaksMenitPerHari);
  const disetujui = Math.max(0, Math.min(input.lemburDisetujuiMenit, kandidat));

  hasil.lateMinutes = late;
  hasil.earlyLeaveMinutes = early;
  hasil.recognizedMinutes = recognized;
  hasil.overtimeCandidateMinutes = kandidat;
  hasil.approvedOvertimeMinutes = disetujui;

  // ---------- Bagian rupiah ----------
  const kurangRupiah: string[] = [];
  if (input.upahHarian == null) kurangRupiah.push('tarif upah harian');
  if (p.metodeTelat === 'METODE_2_DENDA' && p.dendaPerMenit == null) kurangRupiah.push('LATE_DEDUCTION_PER_MINUTE');
  if (disetujui > 0 && p.persenLembur == null) kurangRupiah.push('OVERTIME_PERCENTAGE');
  if (p.modeUangMakan == null) kurangRupiah.push('MEAL_ALLOWANCE_MODE');
  if (p.modeUangMakan === 'UANG_DI_PAYROLL' && p.uangMakanPerHari == null) kurangRupiah.push('MEAL_ALLOWANCE_PER_DAY');
  if (p.unitPembulatanRupiah == null) kurangRupiah.push('MONEY_ROUNDING_UNIT');
  if (p.modePembulatanRupiah == null) kurangRupiah.push('MONEY_ROUNDING_MODE');
  if (p.tahapPembulatanRupiah == null) kurangRupiah.push('MONEY_ROUNDING_STAGE');

  if (kurangRupiah.length > 0) {
    kendala.push(`Belum ada / BELUM DIKONFIGURASI: ${kurangRupiah.join(', ')}`);
    hasil.calcStatus = 'PERLU_REVIEW';
    return hasil;
  }

  const bulat = (x: number) =>
    p.tahapPembulatanRupiah === 'PER_HARI'
      ? bulatkanRupiah(x, p.unitPembulatanRupiah!, p.modePembulatanRupiah!)
      : keSen(x);

  const upah = input.upahHarian!;
  const wage = bulat((upah * recognized) / normal);

  let denda = 0;
  if (p.metodeTelat === 'METODE_2_DENDA' && late > 0) {
    denda = late * p.dendaPerMenit!;
    if (p.dendaMaksPerHari != null) denda = Math.min(denda, p.dendaMaksPerHari);
    denda = Math.min(bulat(denda), wage); // denda tidak pernah membuat upah hari itu negatif
  }

  const pct = p.persenLembur ?? 0;
  const lembur = disetujui > 0 ? bulat((disetujui * upah * pct) / 100 / normal) : 0;
  const makan = p.modeUangMakan === 'UANG_DI_PAYROLL' ? bulat(p.uangMakanPerHari!) : 0;

  hasil.wageAmount = wage;
  hasil.lateDeductionAmount = denda;
  hasil.overtimeAmount = lembur;
  hasil.mealAllowanceAmount = makan;
  return hasil;
}

// ---------------------------------------------------------------------
// Status harian (Bagian 6.4 — tabel status). Juga fungsi murni.
// ---------------------------------------------------------------------

export type StatusHari = 'HADIR' | 'BELUM_LENGKAP' | 'IZIN' | 'SAKIT' | 'CUTI' | 'OFF' | 'PERLU_REVIEW';
export type StatusValidasi = 'VALID' | 'DITANDAI';

export interface InputStatusHari {
  /** Jenis ketidakhadiran AKTIF yang mencakup tanggal ini (LAINNYA dipetakan ke IZIN). */
  ketidakhadiran: 'IZIN' | 'SAKIT' | 'CUTI' | 'LAINNYA' | null;
  adaJadwalKerja: boolean;
  masuk: StatusValidasi | null; // IN aktif
  pulang: StatusValidasi | null; // OUT aktif
  /** Hari sudah lewat, atau batas MAX_SHIFT_DURATION_HOURS sejak IN sudah terlampaui. */
  sudahLewatBatas: boolean;
}

/** null = hari berjalan, belum dibuatkan baris. */
export function tentukanStatusHari(i: InputStatusHari): StatusHari | null {
  const adaAbsensi = i.masuk != null || i.pulang != null;
  if (!adaAbsensi) {
    if (i.ketidakhadiran) return i.ketidakhadiran === 'LAINNYA' ? 'IZIN' : i.ketidakhadiran;
    // Hari tanpa absensi & tanpa catatan = OFF (tidak dibayar) setelah hari lewat.
    return i.sudahLewatBatas ? 'OFF' : null;
  }
  // Hari berjalan (IN tanpa OUT, masih dalam batas durasi) belum dibuatkan baris.
  if (i.masuk && !i.pulang && !i.sudahLewatBatas) return null;
  // Ada absensi. Ditandai, di luar jadwal, atau bentrok dengan izin → perlu ditinjau.
  if (i.masuk === 'DITANDAI' || i.pulang === 'DITANDAI' || !i.adaJadwalKerja || i.ketidakhadiran) {
    return 'PERLU_REVIEW';
  }
  if (i.masuk && i.pulang) return 'HADIR';
  if (i.sudahLewatBatas) return 'BELUM_LENGKAP';
  return null; // masih berjalan
}
