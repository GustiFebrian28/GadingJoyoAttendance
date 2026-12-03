/**
 * 15 tes wajib kalkulasi harian (spesifikasi Bagian 6.5).
 * Basis: 2026-11-23, shift 07:00–16:00 (540 mnt), upah 90.000, toleransi 10 AMBANG, Metode 1,
 * pembulatan menit 1, denda 200/mnt, lembur 150% pembulatan 1, rupiah 1 TERDEKAT PER_HARI.
 */
import { describe, expect, it } from 'vitest';
import { hitungHarian, tentukanStatusHari, type InputHarian, type PengaturanHarian } from '@/lib/domain/hitungHarian';
import { tambahHari, wibKeInstan } from '@/lib/waktu';

const TGL = '2026-11-23';

const basisPengaturan: PengaturanHarian = {
  toleransiMenit: 10,
  modeToleransi: 'AMBANG',
  metodeTelat: 'METODE_1_PRORATA',
  pembulatanMenit: 1,
  dendaPerMenit: 200,
  dendaMaksPerHari: null,
  persenLembur: 150,
  pembulatanLemburMenit: 1,
  lemburMinMenit: null,
  lemburMaksMenitPerHari: null,
  modeUangMakan: 'NATURA',
  uangMakanPerHari: null,
  unitPembulatanRupiah: 1,
  modePembulatanRupiah: 'TERDEKAT',
  tahapPembulatanRupiah: 'PER_HARI',
};

function kasus(o: {
  masuk?: string;
  pulang?: string;
  pulangHariBerikut?: boolean;
  jamMulai?: string;
  jamSelesai?: string;
  disetujui?: number;
  p?: Partial<PengaturanHarian>;
}) {
  const input: InputHarian = {
    workDate: TGL,
    jamMulai: o.jamMulai ?? '07:00',
    jamSelesai: o.jamSelesai ?? '16:00',
    actualIn: wibKeInstan(TGL, o.masuk ?? '07:00'),
    actualOut: wibKeInstan(o.pulangHariBerikut ? tambahHari(TGL, 1) : TGL, o.pulang ?? '16:00'),
    upahHarian: 90_000,
    lemburDisetujuiMenit: o.disetujui ?? 0,
    pengaturan: { ...basisPengaturan, ...o.p },
  };
  return hitungHarian(input);
}

describe('hitungHarian — 15 tes wajib (Bagian 6.5)', () => {
  it('1. M1 telat', () => {
    const h = kasus({ masuk: '07:20' });
    expect(h.lateMinutes).toBe(20);
    expect(h.recognizedMinutes).toBe(520);
    expect(h.wageAmount).toBe(86_667);
    expect(h.lateDeductionAmount).toBe(0);
  });

  it('2. M2 telat', () => {
    const h = kasus({ masuk: '07:20', p: { metodeTelat: 'METODE_2_DENDA' } });
    expect(h.lateMinutes).toBe(20);
    expect(h.recognizedMinutes).toBe(540);
    expect(h.wageAmount).toBe(90_000);
    expect(h.lateDeductionAmount).toBe(4_000);
  });

  it('3. M1 telat + pulang cepat', () => {
    const h = kasus({ masuk: '07:20', pulang: '15:00' });
    expect(h.lateMinutes).toBe(20);
    expect(h.earlyLeaveMinutes).toBe(60);
    expect(h.recognizedMinutes).toBe(460);
    expect(h.wageAmount).toBe(76_667);
  });

  it('4. M2 telat + pulang cepat', () => {
    const h = kasus({ masuk: '07:20', pulang: '15:00', p: { metodeTelat: 'METODE_2_DENDA' } });
    expect(h.earlyLeaveMinutes).toBe(60);
    expect(h.recognizedMinutes).toBe(480);
    expect(h.wageAmount).toBe(80_000);
    expect(h.lateDeductionAmount).toBe(4_000);
  });

  it('5. Dalam toleransi', () => {
    const h = kasus({ masuk: '07:08' });
    expect(h.lateMinutes).toBe(0);
    expect(h.recognizedMinutes).toBe(540);
    expect(h.wageAmount).toBe(90_000);
  });

  it('6. DIKURANGKAN', () => {
    const h = kasus({ masuk: '07:20', p: { modeToleransi: 'DIKURANGKAN' } });
    expect(h.lateMinutes).toBe(10);
    expect(h.recognizedMinutes).toBe(530);
    expect(h.wageAmount).toBe(88_333);
  });

  it('7. Datang awal', () => {
    const h = kasus({ masuk: '06:30' });
    expect(h.lateMinutes).toBe(0);
    expect(h.recognizedMinutes).toBe(540);
    expect(h.wageAmount).toBe(90_000);
    expect(h.overtimeCandidateMinutes).toBe(0);
  });

  it('8. Lembur sebagian', () => {
    const h = kasus({ masuk: '07:00', pulang: '16:45', disetujui: 30 });
    expect(h.overtimeCandidateMinutes).toBe(45);
    expect(h.approvedOvertimeMinutes).toBe(30);
    expect(h.overtimeAmount).toBe(7_500);
  });

  it('9. Disetujui > kandidat', () => {
    const h = kasus({ pulang: '16:20', disetujui: 60 });
    expect(h.overtimeCandidateMinutes).toBe(20);
    expect(h.approvedOvertimeMinutes).toBe(20);
  });

  it('10. Pembulatan lembur 15', () => {
    const h = kasus({ pulang: '16:44', p: { pembulatanLemburMenit: 15 } });
    expect(h.overtimeCandidateMinutes).toBe(30);
  });

  it('11. Denda maks/hari', () => {
    const h = kasus({ masuk: '08:00', p: { metodeTelat: 'METODE_2_DENDA', dendaMaksPerHari: 5_000 } });
    expect(h.lateMinutes).toBe(60);
    expect(h.lateDeductionAmount).toBe(5_000);
  });

  it('12. Denda ≤ upah', () => {
    const h = kasus({ masuk: '15:00', p: { metodeTelat: 'METODE_2_DENDA', dendaPerMenit: 1_000 } });
    expect(h.wageAmount).toBe(90_000);
    expect(h.lateDeductionAmount).toBe(90_000);
  });

  it('13. Shift malam lintas hari', () => {
    const h = kasus({
      jamMulai: '22:00',
      jamSelesai: '06:00',
      masuk: '21:50',
      pulang: '06:30',
      pulangHariBerikut: true,
    });
    expect(h.normalMinutes).toBe(480);
    expect(h.lateMinutes).toBe(0);
    expect(h.recognizedMinutes).toBe(480);
    expect(h.overtimeCandidateMinutes).toBe(30);
  });

  it('14. Rupiah 500 ke bawah', () => {
    const h = kasus({ masuk: '07:20', p: { unitPembulatanRupiah: 500, modePembulatanRupiah: 'KE_BAWAH' } });
    expect(h.wageAmount).toBe(86_500);
  });

  it('15. Menit telat per 5 ke atas', () => {
    const h = kasus({ masuk: '07:12', p: { pembulatanMenit: 5 } });
    expect(h.lateMinutes).toBe(15);
    expect(h.recognizedMinutes).toBe(525);
  });
});

describe('hitungHarian — perilaku tambahan', () => {
  it('07:00:59 dihitung 0 menit telat (menit penuh)', () => {
    const h = hitungHarian({
      workDate: TGL,
      jamMulai: '07:00',
      jamSelesai: '16:00',
      actualIn: wibKeInstan(TGL, '07:00', 59),
      actualOut: wibKeInstan(TGL, '16:00'),
      upahHarian: 90_000,
      lemburDisetujuiMenit: 0,
      pengaturan: { ...basisPengaturan, toleransiMenit: 0 },
    });
    expect(h.lateMinutes).toBe(0);
  });

  it('tarif belum ada → menit tetap dihitung, rupiah null, PERLU_REVIEW', () => {
    const h = hitungHarian({
      workDate: TGL,
      jamMulai: '07:00',
      jamSelesai: '16:00',
      actualIn: wibKeInstan(TGL, '07:20'),
      actualOut: wibKeInstan(TGL, '16:00'),
      upahHarian: null,
      lemburDisetujuiMenit: 0,
      pengaturan: basisPengaturan,
    });
    expect(h.lateMinutes).toBe(20);
    expect(h.recognizedMinutes).toBe(520);
    expect(h.wageAmount).toBeNull();
    expect(h.calcStatus).toBe('PERLU_REVIEW');
    expect(h.kendala.join()).toMatch(/tarif/);
  });

  it('Metode 2 tanpa denda per menit → PERLU_REVIEW (tidak mengarang nilai)', () => {
    const h = kasus({ masuk: '07:20', p: { metodeTelat: 'METODE_2_DENDA', dendaPerMenit: null } });
    expect(h.calcStatus).toBe('PERLU_REVIEW');
    expect(h.wageAmount).toBeNull();
  });

  it('UANG_DI_PAYROLL menambah uang makan per hari', () => {
    const h = kasus({ masuk: '07:20', p: { modeUangMakan: 'UANG_DI_PAYROLL', uangMakanPerHari: 15_000 } });
    expect(h.mealAllowanceAmount).toBe(15_000);
  });

  it('TOTAL_PAYROLL → nilai harian hanya dibulatkan ke sen', () => {
    const h = kasus({ masuk: '07:20', p: { tahapPembulatanRupiah: 'TOTAL_PAYROLL' } });
    expect(h.wageAmount).toBe(86_666.67);
  });
});

describe('tentukanStatusHari', () => {
  const dasar = { ketidakhadiran: null, adaJadwalKerja: true, masuk: null, pulang: null, sudahLewatBatas: true } as const;
  it('IN & OUT VALID → HADIR', () => {
    expect(tentukanStatusHari({ ...dasar, masuk: 'VALID', pulang: 'VALID' })).toBe('HADIR');
  });
  it('hanya IN, lewat batas → BELUM_LENGKAP', () => {
    expect(tentukanStatusHari({ ...dasar, masuk: 'VALID' })).toBe('BELUM_LENGKAP');
  });
  it('hanya IN, masih berjalan → belum ada baris', () => {
    expect(tentukanStatusHari({ ...dasar, masuk: 'VALID', sudahLewatBatas: false })).toBeNull();
  });
  it('IN DITANDAI masih berjalan → belum ada baris', () => {
    expect(tentukanStatusHari({ ...dasar, masuk: 'DITANDAI', sudahLewatBatas: false })).toBeNull();
  });
  it('ada DITANDAI → PERLU_REVIEW', () => {
    expect(tentukanStatusHari({ ...dasar, masuk: 'DITANDAI', pulang: 'VALID' })).toBe('PERLU_REVIEW');
  });
  it('absen di luar jadwal → PERLU_REVIEW', () => {
    expect(tentukanStatusHari({ ...dasar, adaJadwalKerja: false, masuk: 'VALID', pulang: 'VALID' })).toBe('PERLU_REVIEW');
  });
  it('izin tanpa absensi → IZIN; tanpa apa pun → OFF', () => {
    expect(tentukanStatusHari({ ...dasar, ketidakhadiran: 'SAKIT' })).toBe('SAKIT');
    expect(tentukanStatusHari(dasar)).toBe('OFF');
  });
});
