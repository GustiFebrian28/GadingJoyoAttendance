-- =====================================================================
-- SEED KHUSUS PENGEMBANGAN LOKAL (`supabase db reset`). TIDAK dipakai di produksi.
-- Nilai di bawah hanya NILAI UJI agar alur bisa dicoba; nilai produksi diambil
-- dari data migrasi sistem lama (Bagian 6.0 & 13).
-- =====================================================================
update pengaturan set setting_value = v.nilai, updated_by = 'SEED_LOKAL'
from (values
  ('LOGIN_MAX_ATTEMPTS', '5'),
  ('LOGIN_LOCK_MINUTES', '15'),
  ('DEVICE_BINDING_MODE', 'TANDAI')
) as v(kunci, nilai)
where setting_key = v.kunci;

insert into karyawan (employee_id, nama_lengkap, nama_panggilan, jabatan, status_karyawan, tanggal_masuk) values
  ('GJ-003', 'Karyawan Uji Satu', 'Uji', 'Produksi', 'AKTIF', '2026-01-01'),
  ('GJ-004', 'Karyawan Uji Dua', null, 'Produksi', 'AKTIF', '2026-01-01');

-- Nilai uji pengaturan absensi & perhitungan (LOKAL saja)
update pengaturan set setting_value = v.nilai, updated_by = 'SEED_LOKAL'
from (values
  ('PHOTO_MAX_AGE_MINUTES', '10'),
  ('PHOTO_OLD_POLICY', 'TANDAI_REVIEW'),
  ('GPS_DEFAULT_RADIUS_METER', '150'),
  ('GPS_DEFAULT_MAX_ACCURACY_METER', '50'),
  ('GPS_OUTSIDE_RADIUS_POLICY', 'TANDAI_REVIEW'),
  ('GPS_LOW_ACCURACY_POLICY', 'TANDAI_REVIEW'),
  ('CLOCK_IN_WINDOW_BEFORE_MINUTES', '120'),
  ('MAX_SHIFT_DURATION_HOURS', '16'),
  ('TIME_ROUNDING_MINUTES', '1'),
  ('LATE_GRACE_MINUTES', '10'),
  ('LATE_GRACE_MODE', 'AMBANG'),
  ('LATE_DEDUCTION_METHOD', 'METODE_1_PRORATA'),
  ('OVERTIME_PERCENTAGE', '150'),
  ('OVERTIME_ROUNDING_MINUTES', '1'),
  ('OVERTIME_REQUEST_POLICY', 'SESUDAH'),
  ('MONEY_ROUNDING_UNIT', '1'),
  ('MONEY_ROUNDING_MODE', 'TERDEKAT'),
  ('MONEY_ROUNDING_STAGE', 'PER_HARI')
) as v(kunci, nilai)
where setting_key = v.kunci;

-- Master uji
insert into shift (shift_id, nama_shift, jam_mulai, jam_selesai, lintas_hari, durasi_normal_menit) values
  ('SH-01', 'Pagi', '07:00', '16:00', false, 540),
  ('SH-02', 'Malam', '22:00', '06:00', true, 480);
insert into lokasi (location_id, nama_lokasi, alamat, latitude, longitude, radius_meter) values
  ('LOK-01', 'Dapur Produksi (UJI)', 'Jember', -8.172400, 113.700300, null);
update karyawan set default_shift_id = 'SH-01', default_location_id = 'LOK-01', hari_kerja_default = 'SEN,SEL,RAB,KAM,JUM,SAB'
where employee_id in ('GJ-003', 'GJ-004');
insert into riwayat_tarif (wage_history_id, employee_id, effective_start_date, daily_wage, notes, created_by) values
  ('TRF-20260101-UJI003', 'GJ-003', '2026-01-01', 90000, 'Tarif uji', 'SEED_LOKAL'),
  ('TRF-20260101-UJI004', 'GJ-004', '2026-01-01', 85000, 'Tarif uji', 'SEED_LOKAL');
