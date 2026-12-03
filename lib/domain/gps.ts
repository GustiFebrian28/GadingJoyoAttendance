/**
 * Penilaian GPS absensi (Bagian 7.1) — fungsi murni.
 * Sistem tidak mengklaim anti-spoofing; review Supervisor tetap kontrol utama.
 */

export type HasilGeofence = 'DALAM_RADIUS' | 'LUAR_RADIUS' | 'AKURASI_BURUK' | 'TIDAK_BERLAKU';
export type KebijakanGps = 'TOLAK' | 'TANDAI_REVIEW';

/** Jarak haversine (meter). */
export function jarakMeter(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

export interface InputGps {
  posisi: { lat: number; lng: number; akurasi: number };
  /** Lokasi kerja hari itu (null = belum ditentukan). */
  lokasi: { lat: number; lng: number; radius: number | null; batasAkurasi: number | null } | null;
  radiusGlobal: number;
  akurasiGlobal: number;
  kebijakanLuarRadius: KebijakanGps;
  kebijakanAkurasiBuruk: KebijakanGps;
}

export interface HasilGps {
  geofence: HasilGeofence;
  jarakMeter: number | null;
  radiusDipakai: number | null;
  /** Pesan penolakan bila kebijakan TOLAK. */
  tolak: string | null;
  /** Alasan DITANDAI (bila ada). */
  tanda: string | null;
}

export function nilaiGps(i: InputGps): HasilGps {
  if (!i.lokasi) {
    return { geofence: 'TIDAK_BERLAKU', jarakMeter: null, radiusDipakai: null, tolak: null, tanda: 'Lokasi kerja hari ini belum ditentukan' };
  }
  const radius = i.lokasi.radius ?? i.radiusGlobal;
  const batasAkurasi = i.lokasi.batasAkurasi ?? i.akurasiGlobal;
  const jarak = Math.round(jarakMeter(i.posisi.lat, i.posisi.lng, i.lokasi.lat, i.lokasi.lng) * 100) / 100;
  const dasar = { jarakMeter: jarak, radiusDipakai: radius };

  if (i.posisi.akurasi > batasAkurasi) {
    const pesan = `Akurasi GPS ±${Math.round(i.posisi.akurasi)} m, lebih buruk dari batas ${batasAkurasi} m.`;
    return i.kebijakanAkurasiBuruk === 'TOLAK'
      ? { ...dasar, geofence: 'AKURASI_BURUK', tolak: `${pesan} Pindah ke tempat terbuka lalu coba lagi.`, tanda: null }
      : { ...dasar, geofence: 'AKURASI_BURUK', tolak: null, tanda: pesan };
  }
  if (jarak > radius) {
    const pesan = `Posisi ${Math.round(jarak)} m dari lokasi kerja (radius ${radius} m).`;
    return i.kebijakanLuarRadius === 'TOLAK'
      ? { ...dasar, geofence: 'LUAR_RADIUS', tolak: `${pesan} Absen hanya bisa di lokasi kerja.`, tanda: null }
      : { ...dasar, geofence: 'LUAR_RADIUS', tolak: null, tanda: pesan };
  }
  return { ...dasar, geofence: 'DALAM_RADIUS', tolak: null, tanda: null };
}
