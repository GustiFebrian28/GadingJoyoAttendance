-- =====================================================================
-- Definisi pengaturan (Bagian 6.0) + bucket Storage privat foto absensi.
-- Nilai NULL = BELUM DIKONFIGURASI; diisi dari data migrasi sistem lama.
-- Sistem TIDAK boleh mengarang nilai (Prinsip 5). Hanya nilai yang sudah
-- ditetapkan pemilik di spesifikasi yang diisi di sini.
-- =====================================================================

insert into pengaturan (setting_key, setting_value, setting_type, allowed_values, wajib, kategori, editable_by, deskripsi) values
('TIMEZONE',                       'Asia/Jakarta', 'TEXT',    null,                                'WAJIB',       'Umum',        'TERKUNCI',         'Zona waktu resmi sistem (terkunci).'),
('SESSION_EXPIRY_DAYS',            '7',            'INTEGER', '1-30',                              'WAJIB',       'Keamanan',    'ADMIN',            'Lama login tersimpan di HP (hari), diperpanjang otomatis saat dipakai.'),
('LOGIN_MAX_ATTEMPTS',             null,           'INTEGER', '1-20',                              'WAJIB',       'Keamanan',    'ADMIN',            'Jumlah salah PIN sebelum akun terkunci sementara.'),
('LOGIN_LOCK_MINUTES',             null,           'INTEGER', '1-1440',                            'WAJIB',       'Keamanan',    'ADMIN',            'Lama penguncian akun setelah salah PIN berulang (menit).'),
('PHOTO_MAX_AGE_MINUTES',          null,           'INTEGER', '1-60',                              'WAJIB',       'Foto',        'SUPERVISOR',       'Umur maksimal foto saat dikirim (menit).'),
('PHOTO_OLD_POLICY',               null,           'ENUM',    'TOLAK,TANDAI_REVIEW',               'WAJIB',       'Foto',        'SUPERVISOR',       'Tindakan bila foto lebih tua dari batas.'),
('DEVICE_BINDING_MODE',            null,           'ENUM',    'OFF,TANDAI,BLOKIR',                 'WAJIB',       'Keamanan',    'ADMIN_SUPERVISOR', 'Perlakuan login dari HP selain HP terdaftar.'),
('GPS_DEFAULT_RADIUS_METER',       null,           'INTEGER', '1-5000',                            'WAJIB',       'GPS',         'ADMIN_SUPERVISOR', 'Radius absensi default bila lokasi tidak mengatur sendiri (meter).'),
('GPS_DEFAULT_MAX_ACCURACY_METER', null,           'INTEGER', '1-5000',                            'WAJIB',       'GPS',         'ADMIN_SUPERVISOR', 'Batas akurasi GPS default (meter).'),
('GPS_OUTSIDE_RADIUS_POLICY',      null,           'ENUM',    'TOLAK,TANDAI_REVIEW',               'WAJIB',       'GPS',         'SUPERVISOR',       'Tindakan bila absen di luar radius.'),
('GPS_LOW_ACCURACY_POLICY',        null,           'ENUM',    'TOLAK,TANDAI_REVIEW',               'WAJIB',       'GPS',         'SUPERVISOR',       'Tindakan bila akurasi GPS buruk.'),
('CLOCK_IN_WINDOW_BEFORE_MINUTES', null,           'INTEGER', '0-720',                             'WAJIB',       'Absensi',     'SUPERVISOR',       'Absen masuk paling cepat sekian menit sebelum jadwal.'),
('MAX_SHIFT_DURATION_HOURS',       null,           'INTEGER', '1-24',                              'WAJIB',       'Absensi',     'SUPERVISOR',       'Batas waktu absen pulang sejak absen masuk (jam).'),
('TIME_ROUNDING_MINUTES',          null,           'INTEGER', '1-60',                              'WAJIB',       'Absensi',     'SUPERVISOR',       'Pembulatan ke atas menit telat & pulang cepat (1 = menit aktual).'),
('LATE_GRACE_MINUTES',             null,           'INTEGER', '0-120',                             'WAJIB',       'Keterlambatan','SUPERVISOR',      'Toleransi telat global (menit); bisa di-override per shift.'),
('LATE_GRACE_MODE',                null,           'ENUM',    'AMBANG,DIKURANGKAN',                'WAJIB',       'Keterlambatan','SUPERVISOR',      'AMBANG: lewat toleransi dihitung penuh. DIKURANGKAN: dikurangi toleransi.'),
('LATE_DEDUCTION_METHOD',          null,           'ENUM',    'METODE_1_PRORATA,METODE_2_DENDA',   'WAJIB',       'Keterlambatan','SUPERVISOR',      'Metode 1 prorata; Metode 2 denda per menit.'),
('LATE_DEDUCTION_PER_MINUTE',      null,           'NUMBER',  null,                                'KONDISIONAL', 'Keterlambatan','SUPERVISOR',      'Denda per menit telat (wajib bila Metode 2).'),
('LATE_DEDUCTION_MAX_PER_DAY',     null,           'NUMBER',  null,                                'OPSIONAL',    'Keterlambatan','SUPERVISOR',      'Batas denda telat per hari (kosong = tanpa batas selain upah hari itu).'),
('OVERTIME_PERCENTAGE',            null,           'NUMBER',  null,                                'WAJIB',       'Lembur',      'SUPERVISOR',       'Persentase upah per menit untuk lembur.'),
('OVERTIME_ROUNDING_MINUTES',      null,           'INTEGER', '1-60',                              'WAJIB',       'Lembur',      'SUPERVISOR',       'Pembulatan ke bawah menit kandidat lembur.'),
('OVERTIME_MIN_MINUTES',           null,           'INTEGER', '0-600',                             'OPSIONAL',    'Lembur',      'SUPERVISOR',       'Kandidat lembur di bawah ini dianggap 0.'),
('OVERTIME_MAX_MINUTES_PER_DAY',   null,           'INTEGER', '0-1440',                            'OPSIONAL',    'Lembur',      'SUPERVISOR',       'Batas kandidat lembur per hari.'),
('OVERTIME_REQUEST_POLICY',        null,           'ENUM',    'SEBELUM,SESUDAH,KEDUANYA',          'WAJIB',       'Lembur',      'SUPERVISOR',       'Kapan lembur diajukan (saat ini hanya SESUDAH yang diimplementasikan).'),
('MEAL_ALLOWANCE_MODE',            'NATURA',       'ENUM',    'TIDAK_ADA,NATURA,UANG_DI_PAYROLL',  'WAJIB',       'Payroll',     'SUPERVISOR',       'NATURA = makanan disediakan, di luar payroll.'),
('MEAL_ALLOWANCE_PER_DAY',         null,           'NUMBER',  null,                                'KONDISIONAL', 'Payroll',     'SUPERVISOR',       'Uang makan per hari HADIR (wajib bila UANG_DI_PAYROLL).'),
('MONEY_ROUNDING_UNIT',            null,           'INTEGER',   '1,100,500,1000',                    'WAJIB',       'Payroll',     'SUPERVISOR',       'Kelipatan pembulatan rupiah.'),
('MONEY_ROUNDING_MODE',            null,           'ENUM',    'TERDEKAT,KE_BAWAH,KE_ATAS',         'WAJIB',       'Payroll',     'SUPERVISOR',       'Arah pembulatan rupiah.'),
('MONEY_ROUNDING_STAGE',           null,           'ENUM',    'PER_HARI,TOTAL_PAYROLL',            'WAJIB',       'Payroll',     'SUPERVISOR',       'PER_HARI: semua nilai harian dibulatkan; TOTAL_PAYROLL: hanya gaji bersih.'),
('LEAVE_PAID_POLICY',              'TIDAK_DIBAYAR','ENUM',    'TIDAK_DIBAYAR,DIBAYAR',             'WAJIB',       'Payroll',     'SUPERVISOR',       'Izin/sakit/cuti dibayar atau tidak.'),
('KASBON_DEFAULT_MODE',            'LUNAS',        'ENUM',    'LUNAS,CICILAN',                     'WAJIB',       'Kasbon',      'ADMIN_SUPERVISOR', 'Cara potong kasbon default.'),
('PAYROLL_APPROVAL_LEVELS',        '1',            'INTEGER', '1-1',                               'WAJIB',       'Payroll',     'SUPERVISOR',       'Tingkat persetujuan payroll (lebih dari 1 belum didukung).');

-- Bucket privat untuk foto absensi (tidak pernah publik)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('foto-absensi', 'foto-absensi', false, 3145728, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 3145728, allowed_mime_types = array['image/jpeg'];
