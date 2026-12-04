# CLAUDE.md — Absensi & Payroll UD Gading Joyo

Spesifikasi lengkap: `../GadingJoyo_Spesifikasi_Migrasi_Vercel_Supabase.md` (v2.0). Dokumen itu menang bila ada perbedaan.

## Stack
Next.js 14 App Router + TS strict · Tailwind + shadcn/ui · Supabase Postgres via **Drizzle + postgres-js** (pooler, `prepare: false`) · auth kustom (ID + PIN 6 digit, argon2id) · Storage bucket privat `foto-absensi` · Vercel `sin1` + cron 01:00 WIB.

## Perintah
- `npm test` — Vitest (15 tes wajib kalkulasi harian di `tests/hitungHarian.test.ts` harus lulus)
- `npm run typecheck`
- `supabase db reset` — terapkan `supabase/migrations/*.sql` (butuh Docker)
- Regenerasi skema Drizzle setelah mengubah SQL:
  `DATABASE_URL=... npx drizzle-kit pull && mv lib/db/introspeksi/schema.ts lib/db/introspeksi/relations.ts lib/db/ && rm -rf lib/db/introspeksi && node scripts/rapikan-skema-drizzle.mjs lib/db/schema.ts`
  (lalu ubah semua `mode: 'string'` pada kolom timestamp → `'date'`)

## Struktur
- `lib/auth/` — `pin.ts` (aturan & hash PIN), `token.ts`, `layanan.ts` (login/sesi inti, bebas Next), `akun.ts` (kelola akun), `wajibSesi.ts` (satu pintu otorisasi).
- `lib/domain/` — `jadwal.ts` (jadwal hari), `gps.ts` (murni), `absensi.ts` (masuk/pulang), `rekapHarian.ts`, `koreksi.ts` (validasi & pengajuan), `hakPersetujuan.ts` (siapa boleh memutuskan, murni), `persetujuan.ts` (antrean, keputusan, input manual), `pantau.ts` (pantau harian, Tetapkan OFF); `lib/foto.ts` (Storage privat); `/api/foto/[id]` = foto untuk Admin/Supervisor lewat signed URL berumur pendek.
- `actions/` — Server Actions (Zod + `wajibSesi` di dalam `jalankanAksi`).
- `supabase/seed.sql` — NILAI UJI khusus lokal; `npm run akun-awal` membuat GJ-001 Supervisor & GJ-002 Admin (PIN sementara dicetak sekali).
- `supabase/migrations/` — **sumber kebenaran** skema, constraint, RLS deny-all, view `v_saldo_kasbon`, seed pengaturan.
- `lib/db/schema.ts` — hasil introspeksi, hanya kolom (untuk query bertipe). Jangan tambah constraint di sini.
- `lib/waktu.ts` — SEMUA konversi WIB (UTC+7 tetap). Jangan pakai `toLocaleString`/zona lokal di tempat lain.
- `lib/uang.ts` — pembulatan & format `Rp1.234.567`.
- `lib/domain/hitungHarian.ts` — fungsi murni kalkulasi harian (Bagian 6.4) + `tentukanStatusHari`.

## Aturan yang tidak boleh dilanggar (ringkas)
1. Upah hanya di `riwayat_tarif`; saldo kasbon hanya dari `mutasi_kasbon`.
2. `absensi` tidak pernah dihapus/diubah isinya; koreksi = baris baru + `DIGANTIKAN`/`superseded_by`.
3. Payroll DISETUJUI terkunci; perubahan lewat komponen penyesuaian periode berikutnya.
4. Satu hari dibayar sekali (`perhitungan_harian.payroll_id`).
5. **Jangan menanam nilai pengaturan di kode.** Pengaturan kosong → BELUM DIKONFIGURASI, rupiah diblokir (menit tetap dihitung).
6. Waktu server = waktu resmi (`sekarang()` di `lib/waktu.ts`).
7. Tidak ada yang menyetujui pengajuannya sendiri.
8. Otorisasi di server di setiap Server Action/Route Handler lewat `wajibSesi(roles)`; `employee_id` pengguna selalu dari sesi.
9. Snapshot tarif/menit normal/metode/% lembur per hari.
- Jangan ubah aturan bisnis Bagian 3, 6, 7, 8 tanpa konfirmasi pemilik. Ragu → cek `legacy/` (Apps Script v1.7), lalu tanyakan.
- Operasi tulis multi-baris = transaksi DB; operasi rawan balapan pakai `SELECT ... FOR UPDATE` / constraint unik.
- Validasi input dengan Zod. Error aturan bisnis tampil apa adanya; error lain = pesan umum + kode referensi.

## UI
Bahasa Indonesia penuh. Rupiah `Rp1.234.567`; tanggal `dd/MM/yyyy` atau "Sab, 28 Nov 2026". Mobile-first (HP Android murah, jaringan seluler) — minimalkan JS di halaman Absen Saya. Jangan tampilkan "berhasil" tanpa konfirmasi server.

## Status tahapan (Bagian 15)
- [x] M1 — skema SQL, constraint, RLS deny-all, seed pengaturan, bucket Storage (`supabase db reset` sukses; anon ditolak lewat REST)
- [x] M2 — `waktu.ts`, `hitungHarian.ts`, 15/15 tes lulus
- [x] M3 — Auth (login ID+PIN, argon2id + migrasi hash lama, sesi 7 hari + perpanjangan, penguncian, pengikatan HP, rate limit IP, ganti PIN) & tab Akun. Diuji di browser (viewport HP); **uji di HP sungguhan belum**
- [x] M4 — Absen Saya (kamera + GPS + foto ke Storage via `/api/absen`), rekap harian (`lib/domain/rekapHarian.ts`) + lembur PENDING otomatis, cron `/api/cron/rekap-harian`, pengajuan koreksi karyawan. **Uji di HP Android & iPhone sungguhan belum** (butuh HTTPS)
- [x] M5 — Pantau (`/pantau`), Persetujuan (`/persetujuan`: ditandai, koreksi & manual, lembur), Input Manual (`/input-manual`), Tetapkan OFF. 91 tes lulus. Catatan: komponen gaji di Persetujuan menyusul di M7. OFF ditandai lewat awalan `PENANDA_OFF` di `review_note` (tanpa kolom baru). `source = MANUAL` bila penginput ≠ pemilik absensi, selain itu `KOREKSI`.
- [ ] M6 … M10
