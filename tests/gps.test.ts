import { describe, expect, it } from 'vitest';
import { jarakMeter, nilaiGps, type InputGps } from '@/lib/domain/gps';

const LOK = { lat: -8.1724, lng: 113.7003, radius: null, batasAkurasi: null };
const dasar: InputGps = {
  posisi: { lat: -8.1724, lng: 113.7003, akurasi: 10 },
  lokasi: LOK,
  radiusGlobal: 150,
  akurasiGlobal: 50,
  kebijakanLuarRadius: 'TANDAI_REVIEW',
  kebijakanAkurasiBuruk: 'TANDAI_REVIEW',
};

describe('GPS', () => {
  it('haversine ±1 m untuk 0,001° lintang ≈ 111 m', () => {
    expect(jarakMeter(-8.1724, 113.7003, -8.1734, 113.7003)).toBeGreaterThan(110);
    expect(jarakMeter(-8.1724, 113.7003, -8.1734, 113.7003)).toBeLessThan(112);
  });
  it('dalam radius → DALAM_RADIUS', () => {
    expect(nilaiGps(dasar)).toMatchObject({ geofence: 'DALAM_RADIUS', tolak: null, tanda: null, radiusDipakai: 150 });
  });
  it('luar radius: TANDAI vs TOLAK', () => {
    const jauh = { ...dasar, posisi: { lat: -8.1754, lng: 113.7003, akurasi: 10 } };
    expect(nilaiGps(jauh)).toMatchObject({ geofence: 'LUAR_RADIUS', tolak: null });
    expect(nilaiGps(jauh).tanda).toMatch(/radius 150/);
    expect(nilaiGps({ ...jauh, kebijakanLuarRadius: 'TOLAK' }).tolak).toMatch(/lokasi kerja/);
  });
  it('akurasi buruk diutamakan', () => {
    const buruk = { ...dasar, posisi: { lat: -8.1754, lng: 113.7003, akurasi: 120 } };
    expect(nilaiGps(buruk).geofence).toBe('AKURASI_BURUK');
    expect(nilaiGps({ ...buruk, kebijakanAkurasiBuruk: 'TOLAK' }).tolak).toMatch(/Akurasi/);
  });
  it('radius & akurasi lokasi mengalahkan global', () => {
    const r = nilaiGps({ ...dasar, lokasi: { ...LOK, radius: 20, batasAkurasi: 5 } });
    expect(r).toMatchObject({ geofence: 'AKURASI_BURUK', radiusDipakai: 20 });
  });
  it('lokasi belum ditentukan → TIDAK_BERLAKU + ditandai', () => {
    expect(nilaiGps({ ...dasar, lokasi: null })).toMatchObject({ geofence: 'TIDAK_BERLAKU', tolak: null });
  });
});
