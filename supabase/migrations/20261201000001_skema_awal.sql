-- =====================================================================
-- UD Gading Joyo — Skema awal (spesifikasi v2.0, Bagian 5)
-- Nama kolom dipertahankan sama dengan sistem lama (Apps Script v1.7).
-- Enum = text + CHECK. Uang = numeric(14,2). Waktu = timestamptz, tanggal kerja = date.
-- =====================================================================

create extension if not exists btree_gist;

-- Fungsi umum: perbarui updated_at
create or replace function set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- =====================================================================
-- 5.1 MASTER
-- =====================================================================

create table shift (
  shift_id               text primary key,
  nama_shift             text not null,
  jam_mulai              text not null check (jam_mulai ~ '^([01][0-9]|2[0-3]):[0-5][05]$'),
  jam_selesai            text not null check (jam_selesai ~ '^([01][0-9]|2[0-3]):[0-5][05]$'),
  lintas_hari            boolean not null,
  durasi_normal_menit    integer not null check (durasi_normal_menit > 0),
  toleransi_telat_menit  integer check (toleransi_telat_menit is null or toleransi_telat_menit >= 0),
  status_aktif           boolean not null default true,
  catatan                text
);

create table lokasi (
  location_id              text primary key,
  nama_lokasi              text not null,
  alamat                   text,
  latitude                 numeric(9,6) not null check (latitude between -90 and 90),
  longitude                numeric(9,6) not null check (longitude between -180 and 180),
  radius_meter             integer check (radius_meter is null or radius_meter > 0),
  batas_akurasi_gps_meter  integer check (batas_akurasi_gps_meter is null or batas_akurasi_gps_meter > 0),
  status_aktif             boolean not null default true,
  catatan                  text
);

create table karyawan (
  employee_id          text primary key check (employee_id ~ '^GJ-[0-9]{3,}$'),
  nama_lengkap         text not null check (length(trim(nama_lengkap)) > 0),
  nama_panggilan       text,
  nomor_telepon        text,
  jabatan              text,
  departemen           text,
  tipe_karyawan        text not null default 'HARIAN'
                       check (tipe_karyawan in ('TETAP','HARIAN','MUSIMAN','LAINNYA')),
  status_karyawan      text not null default 'AKTIF'
                       check (status_karyawan in ('AKTIF','NONAKTIF','KELUAR')),
  tanggal_masuk        date,
  tanggal_keluar       date,
  default_shift_id     text references shift(shift_id),
  default_location_id  text references lokasi(location_id),
  hari_kerja_default   text check (hari_kerja_default is null or hari_kerja_default = ''
                       or hari_kerja_default ~ '^(SEN|SEL|RAB|KAM|JUM|SAB|MIN)(,(SEN|SEL|RAB|KAM|JUM|SAB|MIN))*$'),
  catatan              text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  check (tanggal_keluar is null or tanggal_masuk is null or tanggal_keluar >= tanggal_masuk)
);
create trigger trg_karyawan_updated before update on karyawan
  for each row execute function set_updated_at();

create table pengaturan (
  setting_key     text primary key,
  setting_value   text,
  setting_type    text not null check (setting_type in ('INTEGER','NUMBER','TEXT','ENUM')),
  allowed_values  text,
  wajib           text not null check (wajib in ('WAJIB','KONDISIONAL','OPSIONAL')),
  kategori        text not null,
  editable_by     text not null check (editable_by in ('ADMIN','SUPERVISOR','ADMIN_SUPERVISOR','TERKUNCI')),
  deskripsi       text,
  updated_at      timestamptz not null default now(),
  updated_by      text
);

create table riwayat_tarif (
  wage_history_id               text primary key,
  employee_id                   text not null references karyawan(employee_id),
  effective_start_date          date not null,
  effective_end_date            date,
  daily_wage                    numeric(14,2) not null check (daily_wage >= 0),
  overtime_percentage_override  numeric(7,2) check (overtime_percentage_override is null or overtime_percentage_override >= 0),
  notes                         text,
  created_at                    timestamptz not null default now(),
  created_by                    text,
  check (effective_end_date is null or effective_end_date >= effective_start_date),
  constraint riwayat_tarif_tidak_tumpang_tindih exclude using gist (
    employee_id with =,
    daterange(effective_start_date, coalesce(effective_end_date, 'infinity'::date), '[]') with &&
  )
);

create table jadwal (
  schedule_id  text primary key,
  employee_id  text not null references karyawan(employee_id),
  work_date    date not null,
  shift_id     text references shift(shift_id),
  location_id  text references lokasi(location_id),
  jenis        text not null check (jenis in ('KERJA','LIBUR')),
  catatan      text,
  created_by   text,
  created_at   timestamptz not null default now(),
  unique (employee_id, work_date)
);

create table ketidakhadiran (
  absence_id    text primary key,
  employee_id   text not null references karyawan(employee_id),
  start_date    date not null,
  end_date      date not null,
  jenis         text not null check (jenis in ('IZIN','SAKIT','CUTI','LAINNYA')),
  alasan        text,
  evidence_url  text,
  dibayar       boolean not null default false,
  status        text not null default 'AKTIF' check (status in ('AKTIF','DIBATALKAN')),
  recorded_by   text,
  recorded_at   timestamptz not null default now(),
  check (end_date >= start_date),
  check (end_date - start_date <= 30),  -- maks. 31 hari sekali input
  constraint ketidakhadiran_tidak_bertumpuk exclude using gist (
    employee_id with =,
    daterange(start_date, end_date, '[]') with &&
  ) where (status = 'AKTIF')
);

-- =====================================================================
-- 5.4 AKUN, SESI, LOG (dibuat lebih awal karena dirujuk)
-- =====================================================================

create table app_user (
  user_id          text primary key,
  employee_id      text not null unique references karyawan(employee_id),
  login_id         text not null unique,
  pin_hash         text not null,
  pin_salt         text,             -- hanya untuk hash lama (v2$ / format lama)
  role             text not null check (role in ('EMPLOYEE','ADMIN','SUPERVISOR')),
  account_status   text not null default 'AKTIF' check (account_status in ('AKTIF','TERKUNCI','NONAKTIF')),
  failed_attempts  integer not null default 0 check (failed_attempts >= 0),
  locked_until     timestamptz,
  must_change_pin  boolean not null default true,
  pin_changed_at   timestamptz,
  device_id_hash   text,
  device_bound_at  timestamptz,
  last_login_at    timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (login_id = employee_id)
);
create trigger trg_app_user_updated before update on app_user
  for each row execute function set_updated_at();

create table sesi (
  session_id      text primary key,
  token_hash      text not null unique,
  user_id         text not null references app_user(user_id),
  device_id_hash  text,
  created_at      timestamptz not null default now(),
  last_seen_at    timestamptz not null default now(),
  expires_at      timestamptz not null,
  revoked_at      timestamptz,
  user_agent      text
);
create index sesi_user_idx on sesi(user_id) where revoked_at is null;

create table log_aktivitas (
  log_id         text primary key,
  "timestamp"    timestamptz not null default now(),
  actor_user_id  text,
  actor_role     text,
  action         text not null,
  entity_type    text,
  entity_id      text,
  before_value   jsonb,
  after_value    jsonb,
  result         text not null check (result in ('BERHASIL','DITOLAK','GAGAL')),
  device_info    text,
  ip             text,
  notes          text
);
create index log_aktivitas_ts_idx on log_aktivitas("timestamp" desc);
create index log_aktivitas_entity_idx on log_aktivitas(entity_type, entity_id);

-- =====================================================================
-- 5.3 PAYROLL (run & detail dibuat sebelum transaksi harian karena dirujuk)
-- =====================================================================

create table payroll_run (
  payroll_run_id  text primary key,
  run_type        text not null check (run_type in ('REGULER','SETTLEMENT')),
  period_start    date not null,
  period_end      date not null,
  employee_scope  text not null default 'SEMUA',
  status          text not null default 'DRAFT' check (status in ('DRAFT','DIAJUKAN','DISETUJUI','BATAL')),
  total_net       numeric(14,2),
  employee_count  integer,
  created_by      text,
  created_at      timestamptz not null default now(),
  calculated_at   timestamptz,
  submitted_by    text,
  submitted_at    timestamptz,
  approved_by     text,
  approved_at     timestamptz,
  locked_at       timestamptz,
  notes           text,
  check (period_end >= period_start),
  check (run_type <> 'REGULER' or period_end - period_start <= 61),  -- REGULER maks. 62 hari
  constraint payroll_run_reguler_tidak_tumpang_tindih exclude using gist (
    daterange(period_start, period_end, '[]') with &&
  ) where (run_type = 'REGULER' and status <> 'BATAL')
);

create table payroll_detail (
  payroll_id                  text primary key,
  payroll_run_id              text not null references payroll_run(payroll_run_id),
  run_type                    text not null check (run_type in ('REGULER','SETTLEMENT')),
  employee_id                 text not null references karyawan(employee_id),
  period_start                date not null,
  period_end                  date not null,
  employee_name_snapshot      text,
  position_snapshot           text,
  late_method_snapshot        text,
  days_hadir                  integer not null default 0,
  days_belum_lengkap          integer not null default 0,
  days_izin_sakit_cuti        integer not null default 0,
  days_off                    integer not null default 0,
  recognized_minutes_total    integer not null default 0,
  late_minutes_total          integer not null default 0,
  early_leave_minutes_total   integer not null default 0,
  approved_overtime_minutes   integer not null default 0,
  wage_total                  numeric(14,2) not null default 0,
  overtime_total              numeric(14,2) not null default 0,
  meal_allowance_total        numeric(14,2) not null default 0,
  bonus_total                 numeric(14,2) not null default 0,
  incentive_total             numeric(14,2) not null default 0,
  allowance_total             numeric(14,2) not null default 0,
  adjustment_plus_total       numeric(14,2) not null default 0,
  late_deduction_total        numeric(14,2) not null default 0,
  other_deduction_total       numeric(14,2) not null default 0,
  adjustment_minus_total      numeric(14,2) not null default 0,
  net_before_kasbon           numeric(14,2) not null default 0,
  kasbon_deduction            numeric(14,2) not null default 0,
  net_pay                     numeric(14,2) not null default 0,
  paid_amount                 numeric(14,2) not null default 0,
  payment_status              text not null default 'BELUM_DIBAYAR'
                              check (payment_status in ('BELUM_DIBAYAR','SEBAGIAN','LUNAS')),
  review_flag                 boolean not null default false,
  review_note                 text,
  calculated_at               timestamptz,
  unique (payroll_run_id, employee_id),
  check (paid_amount >= 0 and paid_amount <= greatest(net_pay, 0))
);
create index payroll_detail_employee_idx on payroll_detail(employee_id);

-- =====================================================================
-- 5.2 TRANSAKSI ABSENSI & PERHITUNGAN
-- =====================================================================

create table absensi (
  attendance_id                 text primary key,
  employee_id                   text not null references karyawan(employee_id),
  work_date                     date not null,
  attendance_type               text not null check (attendance_type in ('IN','OUT')),
  server_timestamp              timestamptz not null default now(),
  client_timestamp              timestamptz,
  shift_id                      text references shift(shift_id),
  location_id                   text references lokasi(location_id),
  latitude                      numeric(9,6),
  longitude                     numeric(9,6),
  gps_accuracy_meter            numeric(10,2),
  distance_from_location_meter  numeric(12,2),
  radius_applied_meter          integer,
  geofence_result               text check (geofence_result in ('DALAM_RADIUS','LUAR_RADIUS','AKURASI_BURUK','TIDAK_BERLAKU')),
  validation_status             text not null check (validation_status in ('VALID','DITANDAI','DIGANTIKAN','DIBATALKAN')),
  source                        text not null check (source in ('GPS','MANUAL','KOREKSI')),
  correction_id                 text,
  superseded_by                 text references absensi(attendance_id) deferrable initially deferred,
  device_id                     text,
  user_agent                    text,
  session_id                    text,
  created_by                    text,
  created_at                    timestamptz not null default now(),
  photo_path                    text,
  photo_file_id                 text,   -- data lama (Google Drive)
  photo_url                     text,   -- data lama (Google Drive)
  photo_taken_at                timestamptz,
  photo_check                   text check (photo_check in ('OK','FOTO_LAMA','TIDAK_BERLAKU')),
  catatan_karyawan              text,
  flag_reason                   text
);
-- Mencegah IN/OUT ganda, termasuk klik bersamaan
create unique index absensi_satu_aktif_per_tipe on absensi(employee_id, work_date, attendance_type)
  where validation_status in ('VALID','DITANDAI');
create index absensi_emp_date_idx on absensi(employee_id, work_date);
create index absensi_date_idx on absensi(work_date);

create table perhitungan_harian (
  daily_calc_id               text primary key,
  employee_id                 text not null references karyawan(employee_id),
  work_date                   date not null,
  status_hari                 text not null check (status_hari in ('HADIR','BELUM_LENGKAP','IZIN','SAKIT','CUTI','OFF','PERLU_REVIEW')),
  shift_id                    text references shift(shift_id),
  location_id                 text references lokasi(location_id),
  clock_in_attendance_id      text references absensi(attendance_id),
  clock_out_attendance_id     text references absensi(attendance_id),
  scheduled_start             timestamptz,
  scheduled_end               timestamptz,
  actual_in                   timestamptz,
  actual_out                  timestamptz,
  normal_minutes              integer,
  grace_minutes_applied       integer,
  late_minutes                integer not null default 0,
  early_leave_minutes         integer not null default 0,
  recognized_minutes          integer not null default 0,
  overtime_candidate_minutes  integer not null default 0,
  approved_overtime_minutes   integer not null default 0,
  late_method_applied         text,
  daily_wage_applied          numeric(14,2),
  overtime_pct_applied        numeric(7,2),
  wage_amount                 numeric(14,2),
  late_deduction_amount       numeric(14,2),
  overtime_amount             numeric(14,2),
  meal_allowance_amount       numeric(14,2),
  review_flag                 boolean not null default false,
  review_note                 text,
  calc_status                 text not null check (calc_status in ('DIHITUNG','PERLU_REVIEW','TERKUNCI')),
  payroll_id                  text references payroll_detail(payroll_id) deferrable initially deferred,
  calculated_at               timestamptz not null default now(),
  unique (employee_id, work_date),
  check (calc_status <> 'TERKUNCI' or payroll_id is not null)
);
create index perhitungan_harian_date_idx on perhitungan_harian(work_date);
create index perhitungan_harian_payroll_idx on perhitungan_harian(payroll_id);

create table pengajuan_koreksi (
  correction_id           text primary key,
  employee_id             text not null references karyawan(employee_id),
  work_date               date not null,
  correction_type         text not null check (correction_type in ('MANUAL_IN','MANUAL_OUT','UBAH_WAKTU_IN','UBAH_WAKTU_OUT','BATALKAN_TRANSAKSI')),
  attendance_id           text references absensi(attendance_id) deferrable initially deferred,
  requested_timestamp     timestamptz,
  requested_location_id   text references lokasi(location_id),
  reason                  text not null check (length(trim(reason)) > 0),
  evidence_url            text,
  submitted_by            text not null,
  submitted_by_role       text not null check (submitted_by_role in ('EMPLOYEE','ADMIN','SUPERVISOR')),
  submitted_at            timestamptz not null default now(),
  required_approver_role  text check (required_approver_role in ('ADMIN','SUPERVISOR')),
  status                  text not null default 'PENDING' check (status in ('PENDING','DISETUJUI','DITOLAK','DIBATALKAN')),
  reviewed_by             text,
  reviewed_at             timestamptz,
  review_note             text,
  result_attendance_id    text references absensi(attendance_id) deferrable initially deferred,
  check (status <> 'DITOLAK' or length(trim(coalesce(review_note,''))) > 0)
);
create index pengajuan_koreksi_pending_idx on pengajuan_koreksi(work_date) where status = 'PENDING';

alter table absensi add constraint absensi_correction_fk
  foreign key (correction_id) references pengajuan_koreksi(correction_id) deferrable initially deferred;

create table persetujuan_lembur (
  overtime_id        text primary key,
  employee_id        text not null references karyawan(employee_id),
  work_date          date not null,
  daily_calc_id      text references perhitungan_harian(daily_calc_id) deferrable initially deferred,
  candidate_minutes  integer not null default 0 check (candidate_minutes >= 0),
  requested_minutes  integer check (requested_minutes is null or requested_minutes >= 0),
  approved_minutes   integer check (approved_minutes is null or approved_minutes >= 0),
  reason             text,
  request_timing     text not null default 'SESUDAH' check (request_timing in ('SEBELUM','SESUDAH')),
  status             text not null default 'PENDING' check (status in ('PENDING','DISETUJUI','DITOLAK','DIBATALKAN')),
  submitted_by       text,
  submitted_at       timestamptz not null default now(),
  reviewed_by        text,
  reviewed_at        timestamptz,
  review_note        text,
  check (status <> 'DITOLAK' or length(trim(coalesce(review_note,''))) > 0)
);
create index persetujuan_lembur_emp_date_idx on persetujuan_lembur(employee_id, work_date);

-- =====================================================================
-- 5.3 PAYROLL & KEUANGAN (lanjutan)
-- =====================================================================

create table komponen_gaji (
  pay_component_id  text primary key,
  employee_id       text not null references karyawan(employee_id),
  effective_date    date not null,
  component_type    text not null check (component_type in ('BONUS','INSENTIF','TUNJANGAN','POTONGAN_LAIN','PENYESUAIAN_PLUS','PENYESUAIAN_MINUS')),
  description       text,
  amount            numeric(14,2) not null check (amount > 0),
  status            text not null default 'PENDING' check (status in ('PENDING','DISETUJUI','DITOLAK','DIBATALKAN')),
  created_by        text,
  created_at        timestamptz not null default now(),
  approved_by       text,
  approved_at       timestamptz,
  payroll_id        text references payroll_detail(payroll_id) deferrable initially deferred
);
create index komponen_gaji_belum_payroll_idx on komponen_gaji(employee_id, effective_date) where payroll_id is null;

create table kasbon (
  kasbon_id               text primary key,
  employee_id             text not null references karyawan(employee_id),
  tanggal_kasbon          date not null,
  jumlah                  numeric(14,2) not null check (jumlah > 0),
  keperluan               text,
  mode_potong             text not null check (mode_potong in ('LUNAS','CICILAN')),
  cicilan_per_payroll     numeric(14,2) check (cicilan_per_payroll is null or cicilan_per_payroll > 0),
  disepakati_supervisor   text,
  catatan_kesepakatan     text,
  status                  text not null default 'AKTIF' check (status in ('AKTIF','LUNAS','BATAL')),
  created_by              text,
  created_at              timestamptz not null default now(),
  updated_by              text,
  updated_at              timestamptz not null default now(),
  check (mode_potong <> 'CICILAN' or (cicilan_per_payroll is not null and disepakati_supervisor is not null))
);
create trigger trg_kasbon_updated before update on kasbon
  for each row execute function set_updated_at();

create table mutasi_kasbon (
  mutation_id   text primary key,
  kasbon_id     text not null references kasbon(kasbon_id),
  employee_id   text not null references karyawan(employee_id),
  tanggal       date not null,
  tipe          text not null check (tipe in ('PENCAIRAN','POTONG_PAYROLL','POTONG_SETTLEMENT','PELUNASAN_TUNAI','PENYESUAIAN')),
  jumlah        numeric(14,2) not null check (jumlah > 0),
  payroll_id    text references payroll_detail(payroll_id) deferrable initially deferred,
  recorded_by   text,
  recorded_at   timestamptz not null default now(),
  catatan       text
);
create index mutasi_kasbon_kasbon_idx on mutasi_kasbon(kasbon_id);
create index mutasi_kasbon_emp_idx on mutasi_kasbon(employee_id, tanggal);

create table settlement (
  settlement_id               text primary key,
  employee_id                 text not null references karyawan(employee_id),
  employment_end_date         date not null,
  settlement_mode             text not null check (settlement_mode in ('LANGSUNG','IKUT_PAYROLL')),
  payroll_run_id              text references payroll_run(payroll_run_id),
  payroll_id                  text references payroll_detail(payroll_id) deferrable initially deferred,
  kasbon_outstanding_before   numeric(14,2),
  kasbon_deducted             numeric(14,2),
  kasbon_outstanding_after    numeric(14,2),
  status                      text not null default 'DRAFT' check (status in ('DRAFT','DIAJUKAN','DISETUJUI','DIBAYAR','BATAL')),
  approved_by                 text,
  approved_at                 timestamptz,
  notes                       text,
  created_by                  text,
  created_at                  timestamptz not null default now()
);
-- Satu settlement aktif per karyawan
create unique index settlement_satu_aktif on settlement(employee_id)
  where status in ('DRAFT','DIAJUKAN');

create table pembayaran (
  payment_id        text primary key,
  payroll_id        text not null references payroll_detail(payroll_id),
  employee_id       text not null references karyawan(employee_id),
  payment_date      date not null,
  amount            numeric(14,2) not null check (amount > 0),
  payment_method    text not null check (payment_method in ('TUNAI','TRANSFER','LAINNYA')),
  reference_number  text,
  status            text not null default 'TERCATAT' check (status in ('TERCATAT','DIBATALKAN')),
  recorded_by       text,
  recorded_at       timestamptz not null default now(),
  notes             text
);
create index pembayaran_payroll_idx on pembayaran(payroll_id);

create table slip_gaji (
  payslip_id        text primary key,
  payroll_id        text not null unique references payroll_detail(payroll_id),
  employee_id       text not null references karyawan(employee_id),
  generated_at      timestamptz not null default now(),
  file_url          text,
  published_status  text not null default 'DRAFT' check (published_status in ('DRAFT','TERBIT','DITARIK')),
  published_by      text,
  published_at      timestamptz
);

-- =====================================================================
-- VIEW saldo kasbon
-- saldo = Σ PENCAIRAN − Σ (POTONG_PAYROLL + POTONG_SETTLEMENT + PELUNASAN_TUNAI + PENYESUAIAN)
-- =====================================================================
create view v_saldo_kasbon with (security_invoker = true) as
select
  k.kasbon_id,
  k.employee_id,
  k.tanggal_kasbon,
  k.mode_potong,
  k.cicilan_per_payroll,
  k.status,
  coalesce(sum(m.jumlah) filter (where m.tipe = 'PENCAIRAN'), 0)                       as total_cair,
  coalesce(sum(m.jumlah) filter (where m.tipe = 'POTONG_PAYROLL'), 0)                  as total_potong_payroll,
  coalesce(sum(m.jumlah) filter (where m.tipe = 'POTONG_SETTLEMENT'), 0)               as total_potong_settlement,
  coalesce(sum(m.jumlah) filter (where m.tipe = 'PELUNASAN_TUNAI'), 0)                 as total_pelunasan_tunai,
  coalesce(sum(m.jumlah) filter (where m.tipe = 'PENYESUAIAN'), 0)                     as total_penyesuaian,
  coalesce(sum(case when m.tipe = 'PENCAIRAN' then m.jumlah else -m.jumlah end), 0)    as saldo
from kasbon k
left join mutasi_kasbon m on m.kasbon_id = k.kasbon_id
group by k.kasbon_id;

-- =====================================================================
-- RLS: deny-all untuk anon/authenticated. Akses hanya dari server.
-- =====================================================================
do $$
declare t text;
begin
  foreach t in array array[
    'shift','lokasi','karyawan','pengaturan','riwayat_tarif','jadwal','ketidakhadiran',
    'app_user','sesi','log_aktivitas','payroll_run','payroll_detail','absensi',
    'perhitungan_harian','pengajuan_koreksi','persetujuan_lembur','komponen_gaji',
    'kasbon','mutasi_kasbon','settlement','pembayaran','slip_gaji'
  ] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on table %I from anon, authenticated', t);
  end loop;
end $$;
revoke all on v_saldo_kasbon from anon, authenticated;
