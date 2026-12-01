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
