/**
 * Absen masuk & pulang (Bagian 6.2, 6.3, 7.1, 7.2).
 * Urutan: validasi awal → unggah foto → transaksi DB (unique index menangkap duplikasi)
 * → bila ditolak/gagal: hapus foto + catat log. Waktu server = waktu resmi.
 */
import 'server-only';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { absensi, appUser, karyawan, lokasi, sesi } from '@/lib/db/schema';
import { catatLog } from '@/lib/audit';
import { buatId } from '@/lib/id';
import { angka, bacaSemuaPengaturan, teks } from '@/lib/pengaturan';
import { apakahJpeg, hapusFoto, MAKS_UKURAN_FOTO, pathFoto, unggahFoto } from '@/lib/foto';
import { nilaiGps, type KebijakanGps } from '@/lib/domain/gps';
import { jadwalHari, type JadwalHari } from '@/lib/domain/jadwal';
import { hitungUlangHari } from '@/lib/domain/rekapHarian';
import type { KonteksSesi } from '@/lib/auth/layanan';
import { jamWib, tambahHari, tanggalWib, tambahMenit } from '@/lib/waktu';

export type TipeAbsen = 'IN' | 'OUT';

export interface InputAbsen {
  konteks: KonteksSesi;
  tipe: TipeAbsen;
  foto: Uint8Array | null;
  fotoDiambil: Date | null;
  posisi: { lat: number; lng: number; akurasi: number } | null;
  clientTimestamp: Date | null;
  catatan: string | null;
  userAgent: string | null;
  ip: string | null;
  sekarang?: Date;
}

export type HasilAbsen =
  | { ok: true; attendanceId: string; workDate: string; status: 'VALID' | 'DITANDAI'; tanda: string[]; jam: string }
  | { ok: false; pesan: string };

const LABEL: Record<TipeAbsen, string> = { IN: 'ABSEN_MASUK', OUT: 'ABSEN_PULANG' };

/** Tentukan work_date & jadwal untuk absen masuk (shift lintas tengah malam ikut tanggal mulai shift). */
async function pilihHariMasuk(k: typeof karyawan.$inferSelect, now: Date, jendelaMenit: number) {
  const T = tanggalWib(now);
  const Y = tambahHari(T, -1);
  const [jT, jY] = await Promise.all([jadwalHari(db, k, T), jadwalHari(db, k, Y)]);
  const jendelaHariIniBuka = jT.kerja && jT.mulai && now >= tambahMenit(jT.mulai, -jendelaMenit);
  if (jY.kerja && jY.shift?.lintasHari && jY.selesai && now < jY.selesai && !jendelaHariIniBuka) {
    const [sudah] = await db.select({ id: absensi.attendanceId }).from(absensi).where(and(
      eq(absensi.employeeId, k.employeeId), eq(absensi.workDate, Y), eq(absensi.attendanceType, 'IN'),
      inArray(absensi.validationStatus, ['VALID', 'DITANDAI']),
    ));
    if (!sudah) return jY;
  }
  return jT;
}

/** IN aktif yang belum punya OUT aktif (hari ini atau kemarin untuk shift malam). */
export async function absenMasukTerbuka(employeeId: string, now: Date) {
  const T = tanggalWib(now);
  const rows = await db.select().from(absensi).where(and(
    eq(absensi.employeeId, employeeId), inArray(absensi.workDate, [T, tambahHari(T, -1)]),
    inArray(absensi.validationStatus, ['VALID', 'DITANDAI']),
  )).orderBy(desc(absensi.serverTimestamp));
  for (const r of rows.filter((x) => x.attendanceType === 'IN')) {
    if (!rows.some((x) => x.attendanceType === 'OUT' && x.workDate === r.workDate)) return r;
  }
  return null;
}

export async function prosesAbsen(i: InputAbsen): Promise<HasilAbsen> {
  const now = i.sekarang ?? new Date();
  const k = i.konteks;
  const aksi = LABEL[i.tipe];
  const log = (result: 'DITOLAK' | 'GAGAL' | 'BERHASIL', notes: string, entityId?: string, after?: unknown) =>
    catatLog({ actorUserId: k.userId, actorRole: k.role, action: aksi, entityType: 'absensi', entityId: entityId ?? k.employeeId, result, notes, ip: i.ip, deviceInfo: i.userAgent, afterValue: after });
  const tolak = async (pesan: string): Promise<HasilAbsen> => {
    await log('DITOLAK', pesan);
    return { ok: false, pesan };
  };

  // 1. Akun & karyawan
  const [kar] = await db.select().from(karyawan).where(eq(karyawan.employeeId, k.employeeId));
  if (!kar || kar.statusKaryawan !== 'AKTIF') return tolak('Status karyawan tidak aktif.');
  const today = tanggalWib(now);
  if (kar.tanggalMasuk && today < kar.tanggalMasuk) return tolak('Belum memasuki tanggal mulai kerja.');

  // 2. Pengaturan wajib
  const peta = await bacaSemuaPengaturan();
  const wajib = ['PHOTO_MAX_AGE_MINUTES', 'PHOTO_OLD_POLICY', 'GPS_DEFAULT_RADIUS_METER', 'GPS_DEFAULT_MAX_ACCURACY_METER',
    'GPS_OUTSIDE_RADIUS_POLICY', 'GPS_LOW_ACCURACY_POLICY', 'MAX_SHIFT_DURATION_HOURS',
    ...(i.tipe === 'IN' ? ['CLOCK_IN_WINDOW_BEFORE_MINUTES'] : [])];
  const kosong = wajib.filter((key) => teks(peta, key) == null);
  if (kosong.length) return tolak(`Absen belum bisa dipakai: pengaturan BELUM DIKONFIGURASI (${kosong.join(', ')}). Hubungi Admin.`);

  // 3. Foto & GPS wajib
  if (!i.foto || i.foto.length === 0) return tolak('Foto wajib diambil langsung dari kamera.');
  if (i.foto.length > MAKS_UKURAN_FOTO) return tolak('Ukuran foto melebihi 3 MB.');
  if (!apakahJpeg(i.foto)) return tolak('Format foto harus JPEG.');
  if (!i.posisi) return tolak('Lokasi GPS tidak terbaca. Aktifkan GPS/izin lokasi lalu coba lagi, atau minta absensi manual.');

  // 4. Hari kerja & aturan waktu
  const tanda: string[] = [];
  let j: JadwalHari;
  let lokasiId: string | null;
  let shiftId: string | null;
  if (i.tipe === 'IN') {
    const jendela = angka(peta, 'CLOCK_IN_WINDOW_BEFORE_MINUTES')!;
    j = await pilihHariMasuk(kar, now, jendela);
    const [sudah] = await db.select().from(absensi).where(and(
      eq(absensi.employeeId, k.employeeId), eq(absensi.workDate, j.workDate),
      inArray(absensi.validationStatus, ['VALID', 'DITANDAI']),
    ));
    if (sudah) return tolak('Anda sudah absen masuk untuk hari kerja ini.');
    if (j.kerja && j.mulai) {
      const buka = tambahMenit(j.mulai, -jendela);
      if (now < buka) return tolak(`Absen masuk paling cepat pukul ${jamWib(buka)} WIB.`);
      if (j.selesai && now > j.selesai) tanda.push('Absen masuk setelah jam shift berakhir');
    } else {
      tanda.push('Absen di luar jadwal');
    }
    lokasiId = j.lokasi?.locationId ?? null;
    shiftId = j.shift?.shiftId ?? null;
  } else {
    const masuk = await absenMasukTerbuka(k.employeeId, now);
    if (!masuk) {
      const [pulang] = await db.select({ id: absensi.attendanceId }).from(absensi).where(and(
        eq(absensi.employeeId, k.employeeId), eq(absensi.workDate, today), eq(absensi.attendanceType, 'OUT'),
        inArray(absensi.validationStatus, ['VALID', 'DITANDAI']),
      ));
      return tolak(pulang ? 'Anda sudah absen pulang hari ini.' : 'Belum ada absen masuk. Absen masuk dulu, atau ajukan koreksi bila lupa.');
    }
    const maksJam = angka(peta, 'MAX_SHIFT_DURATION_HOURS')!;
    const batas = new Date(masuk.serverTimestamp.getTime() + maksJam * 3_600_000);
    if (now > batas) {
      await db.transaction((tx) => hitungUlangHari(tx, k.employeeId, masuk.workDate, now));
      return tolak(`Batas absen pulang (${maksJam} jam sejak masuk) sudah lewat. Hari ini menjadi BELUM LENGKAP — ajukan koreksi absen pulang.`);
    }
    j = await jadwalHari(db, kar, masuk.workDate);
    lokasiId = masuk.locationId ?? j.lokasi?.locationId ?? null;
    shiftId = masuk.shiftId ?? j.shift?.shiftId ?? null;
  }

  // 5. GPS
  const [lok] = lokasiId ? await db.select().from(lokasi).where(eq(lokasi.locationId, lokasiId)) : [];
  const gps = nilaiGps({
    posisi: i.posisi,
    lokasi: lok ? { lat: Number(lok.latitude), lng: Number(lok.longitude), radius: lok.radiusMeter, batasAkurasi: lok.batasAkurasiGpsMeter } : null,
    radiusGlobal: angka(peta, 'GPS_DEFAULT_RADIUS_METER')!,
    akurasiGlobal: angka(peta, 'GPS_DEFAULT_MAX_ACCURACY_METER')!,
    kebijakanLuarRadius: teks<KebijakanGps>(peta, 'GPS_OUTSIDE_RADIUS_POLICY')!,
    kebijakanAkurasiBuruk: teks<KebijakanGps>(peta, 'GPS_LOW_ACCURACY_POLICY')!,
  });
  if (gps.tolak) return tolak(gps.tolak);
  if (gps.tanda) tanda.push(gps.tanda);

  // 6. Umur foto
  let photoCheck: 'OK' | 'FOTO_LAMA' = 'OK';
  const maksUmur = angka(peta, 'PHOTO_MAX_AGE_MINUTES')!;
  const umurMenit = i.fotoDiambil ? (now.getTime() - i.fotoDiambil.getTime()) / 60_000 : Infinity;
  if (umurMenit > maksUmur) {
    photoCheck = 'FOTO_LAMA';
    const pesan = i.fotoDiambil ? `Foto diambil ${Math.floor(umurMenit)} menit lalu (batas ${maksUmur} menit).` : 'Waktu pengambilan foto tidak diketahui.';
    if (teks(peta, 'PHOTO_OLD_POLICY') === 'TOLAK') return tolak(`${pesan} Ambil foto baru langsung dari kamera.`);
    tanda.push(pesan);
  }

  // 7. HP terdaftar
  const [u] = await db.select({ hp: appUser.deviceIdHash }).from(appUser).where(eq(appUser.userId, k.userId));
  const [s] = await db.select({ hp: sesi.deviceIdHash }).from(sesi).where(eq(sesi.sessionId, k.sessionId));
  if (u?.hp && s?.hp && u.hp !== s.hp) {
    const mode = teks(peta, 'DEVICE_BINDING_MODE');
    if (mode === 'BLOKIR') return tolak('Absen hanya bisa dari HP yang terdaftar. Minta Admin melakukan Reset HP.');
    if (mode === 'TANDAI') tanda.push('Absen dari HP selain HP terdaftar');
  }

  // 8. Unggah foto
  const path = pathFoto(k.employeeId, i.tipe, now);
  const unggah = await unggahFoto(path, i.foto);
  if (!unggah.ok) {
    if (unggah.sudahAda) return tolak('Absen sedang diproses. Tunggu sebentar lalu muat ulang halaman.');
    await log('GAGAL', `Unggah foto gagal: ${unggah.pesan}`);
    return { ok: false, pesan: 'Foto gagal diunggah. Periksa koneksi lalu coba lagi.' };
  }

  // 9. Transaksi DB
  const attendanceId = buatId('ABS', now);
  const status = tanda.length ? 'DITANDAI' : 'VALID';
  try {
    await db.transaction(async (tx) => {
      await tx.insert(absensi).values({
        attendanceId, employeeId: k.employeeId, workDate: j.workDate, attendanceType: i.tipe,
        serverTimestamp: now, clientTimestamp: i.clientTimestamp,
        shiftId, locationId: lokasiId,
        latitude: String(i.posisi!.lat.toFixed(6)), longitude: String(i.posisi!.lng.toFixed(6)),
        gpsAccuracyMeter: String(Math.round(i.posisi!.akurasi * 100) / 100),
        distanceFromLocationMeter: gps.jarakMeter == null ? null : String(gps.jarakMeter),
        radiusAppliedMeter: gps.radiusDipakai,
        geofenceResult: gps.geofence, validationStatus: status, source: 'GPS',
        deviceId: s?.hp ?? null, userAgent: i.userAgent?.slice(0, 500) ?? null, sessionId: k.sessionId,
        createdBy: k.userId, createdAt: now,
        photoPath: path, photoTakenAt: i.fotoDiambil, photoCheck,
        catatanKaryawan: i.catatan?.trim().slice(0, 500) || null,
        flagReason: tanda.length ? tanda.join('; ') : null,
      });
      await hitungUlangHari(tx, k.employeeId, j.workDate, now);
    });
  } catch (e) {
    await hapusFoto(path);
    if ((e as { code?: string })?.code === '23505' || (e as { cause?: { code?: string } })?.cause?.code === '23505') {
      return tolak(i.tipe === 'IN' ? 'Anda sudah absen masuk untuk hari kerja ini.' : 'Anda sudah absen pulang untuk hari kerja ini.');
    }
    await log('GAGAL', `Simpan absensi gagal: ${(e as Error).message}`);
    throw e;
  }

  await log('BERHASIL', tanda.length ? `DITANDAI: ${tanda.join('; ')}` : 'VALID', attendanceId, { workDate: j.workDate, geofence: gps.geofence, photoCheck });
  return { ok: true, attendanceId, workDate: j.workDate, status, tanda, jam: jamWib(now) };
}
