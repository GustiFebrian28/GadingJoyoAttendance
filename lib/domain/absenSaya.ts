/** Data halaman "Absen Saya": jadwal hari ini, status tombol, riwayat 14 hari. */
import 'server-only';
import { and, desc, eq, gte, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { absensi, karyawan, perhitunganHarian } from '@/lib/db/schema';
import { angka, bacaSemuaPengaturan } from '@/lib/pengaturan';
import { jadwalHari } from '@/lib/domain/jadwal';
import { absenMasukTerbuka } from '@/lib/domain/absensi';
import { jamWib, tambahHari, tanggalWib } from '@/lib/waktu';

export interface BarisRiwayat {
  tanggal: string;
  masuk: string | null;
  pulang: string | null;
  ditandai: boolean;
  sumber: string[];
  status: string | null;
  telat: number;
  pulangCepat: number;
  terkunci: boolean;
}

export async function dataAbsenSaya(employeeId: string, now = new Date()) {
  const hariIni = tanggalWib(now);
  const [kar] = await db.select().from(karyawan).where(eq(karyawan.employeeId, employeeId));
  const peta = await bacaSemuaPengaturan();
  const j = await jadwalHari(db, kar, hariIni);
  const terbuka = await absenMasukTerbuka(employeeId, now);

  const dari = tambahHari(hariIni, -13);
  const [rows, calc] = await Promise.all([
    db.select().from(absensi).where(and(
      eq(absensi.employeeId, employeeId), gte(absensi.workDate, dari), inArray(absensi.validationStatus, ['VALID', 'DITANDAI']),
    )).orderBy(desc(absensi.serverTimestamp)),
    db.select().from(perhitunganHarian).where(and(eq(perhitunganHarian.employeeId, employeeId), gte(perhitunganHarian.workDate, dari))),
  ]);

  const riwayat: BarisRiwayat[] = [];
  for (let t = hariIni; t >= dari; t = tambahHari(t, -1)) {
    const a = rows.filter((r) => r.workDate === t);
    const c = calc.find((r) => r.workDate === t);
    if (!a.length && !c) continue;
    const masuk = a.find((r) => r.attendanceType === 'IN');
    const pulang = a.find((r) => r.attendanceType === 'OUT');
    riwayat.push({
      tanggal: t,
      masuk: masuk ? jamWib(masuk.serverTimestamp) : null,
      pulang: pulang ? jamWib(pulang.serverTimestamp) + (pulang.workDate !== tanggalWib(pulang.serverTimestamp) ? ' (+1)' : '') : null,
      ditandai: a.some((r) => r.validationStatus === 'DITANDAI'),
      sumber: [...new Set(a.map((r) => r.source))],
      status: c?.statusHari ?? (masuk && !pulang ? 'BERJALAN' : null),
      telat: c?.lateMinutes ?? 0,
      pulangCepat: c?.earlyLeaveMinutes ?? 0,
      terkunci: c?.calcStatus === 'TERKUNCI',
    });
  }

  const hariIniSelesai = !terbuka && rows.some((r) => r.workDate === hariIni && r.attendanceType === 'OUT');
  const masukHariIni = rows.find((r) => r.workDate === hariIni && r.attendanceType === 'IN') ?? null;
  const lokasiAkurasi = j.lokasi?.batasAkurasiGpsMeter ?? angka(peta, 'GPS_DEFAULT_MAX_ACCURACY_METER');

  return {
    hariIni,
    jadwal: {
      kerja: j.kerja,
      sumber: j.sumber,
      shift: j.shift ? `${j.shift.namaShift} ${j.shift.jamMulai}–${j.shift.jamSelesai}` : null,
      lokasi: j.lokasi?.namaLokasi ?? null,
    },
    terbuka: terbuka ? { workDate: terbuka.workDate, jam: jamWib(terbuka.serverTimestamp), ditandai: terbuka.validationStatus === 'DITANDAI' } : null,
    masukHariIni: masukHariIni ? jamWib(masukHariIni.serverTimestamp) : null,
    hariIniSelesai,
    targetAkurasi: lokasiAkurasi,
    riwayat,
  };
}
