'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Camera, Loader2, MapPin, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';

type Tipe = 'IN' | 'OUT';
interface Posisi { lat: number; lng: number; akurasi: number }
type StatusGps = { tahap: 'menunggu' } | { tahap: 'mencari'; terbaik: Posisi | null } | { tahap: 'selesai'; terbaik: Posisi | null; galat?: string };

const BATAS_TUNGGU_GPS_MS = 20_000;
const SISI_MAKS = 1280;

/** Kompres di browser: sisi terpanjang ≤ 1280 px, JPEG kualitas ±0,7. */
async function kompres(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, gagal) => {
      const el = new Image();
      el.onload = () => ok(el);
      el.onerror = () => gagal(new Error('Foto tidak bisa dibaca'));
      el.src = url;
    });
    const skala = Math.min(1, SISI_MAKS / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * skala);
    c.height = Math.round(img.naturalHeight * skala);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise<Blob>((ok, gagal) => c.toBlob((b) => (b ? ok(b) : gagal(new Error('Kompres gagal'))), 'image/jpeg', 0.7));
  } finally {
    URL.revokeObjectURL(url);
  }
}

function pesanGalatGps(e: GeolocationPositionError): string {
  if (e.code === e.PERMISSION_DENIED) return 'Izin lokasi ditolak. Izinkan lokasi untuk situs ini di pengaturan browser.';
  if (e.code === e.POSITION_UNAVAILABLE) return 'GPS tidak tersedia. Nyalakan GPS/Lokasi di HP.';
  return 'GPS terlalu lama merespons. Pindah ke tempat terbuka lalu coba lagi.';
}

export function PanelAbsen({ tipe, targetAkurasi, label }: { tipe: Tipe; targetAkurasi: number | null; label: string }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const watchRef = useRef<number | null>(null);
  const [foto, setFoto] = useState<{ blob: Blob; url: string; diambil: number } | null>(null);
  const [gps, setGps] = useState<StatusGps>({ tahap: 'menunggu' });
  const [catatan, setCatatan] = useState('');
  const [mengirim, setMengirim] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const [sukses, setSukses] = useState<string | null>(null);

  useEffect(() => () => {
    if (watchRef.current != null) navigator.geolocation.clearWatch(watchRef.current);
  }, []);

  function mulaiGps() {
    if (!('geolocation' in navigator)) {
      setGps({ tahap: 'selesai', terbaik: null, galat: 'Browser tidak mendukung GPS.' });
      return;
    }
    if (watchRef.current != null) navigator.geolocation.clearWatch(watchRef.current);
    let terbaik: Posisi | null = null;
    setGps({ tahap: 'mencari', terbaik: null });
    const selesai = (galatTeks?: string) => {
      if (watchRef.current != null) navigator.geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
      setGps({ tahap: 'selesai', terbaik, galat: terbaik ? undefined : galatTeks });
    };
    const timer = window.setTimeout(() => selesai('GPS belum mendapat lokasi dalam 20 detik.'), BATAS_TUNGGU_GPS_MS);
    watchRef.current = navigator.geolocation.watchPosition(
      (p) => {
        const baru = { lat: p.coords.latitude, lng: p.coords.longitude, akurasi: p.coords.accuracy };
        if (!terbaik || baru.akurasi < terbaik.akurasi) terbaik = baru;
        setGps({ tahap: 'mencari', terbaik });
        if (targetAkurasi != null && terbaik.akurasi <= targetAkurasi) {
          window.clearTimeout(timer);
          selesai();
        }
      },
      (e) => {
        window.clearTimeout(timer);
        selesai(pesanGalatGps(e));
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: BATAS_TUNGGU_GPS_MS },
    );
  }

  function bukaKamera() {
    setGalat(null);
    setSukses(null);
    if (gps.tahap === 'menunggu' || (gps.tahap === 'selesai' && !gps.terbaik)) mulaiGps();
    inputRef.current?.click();
  }

  async function saatFoto(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const blob = await kompres(f);
      if (foto) URL.revokeObjectURL(foto.url);
      setFoto({ blob, url: URL.createObjectURL(blob), diambil: f.lastModified || Date.now() });
    } catch (err) {
      setGalat((err as Error).message);
    }
  }

  async function kirim() {
    if (!foto) return;
    const posisi = gps.tahap !== 'menunggu' ? gps.terbaik : null;
    setMengirim(true);
    setGalat(null);
    try {
      const fd = new FormData();
      fd.set('tipe', tipe);
      fd.set('foto', foto.blob, 'foto.jpg');
      fd.set('fotoDiambil', String(foto.diambil));
      fd.set('waktuKlien', String(Date.now()));
      if (posisi) {
        fd.set('lat', String(posisi.lat));
        fd.set('lng', String(posisi.lng));
        fd.set('akurasi', String(posisi.akurasi));
      }
      if (catatan.trim()) fd.set('catatan', catatan.trim());
      const res = await fetch('/api/absen', { method: 'POST', body: fd });
      const data = await res.json().catch(() => ({ ok: false, pesan: 'Respons server tidak terbaca.' }));
      if (res.status === 401) {
        router.push('/login');
        return;
      }
      if (!data.ok) {
        setGalat(data.pesan);
        return;
      }
      // "Berhasil" hanya setelah konfirmasi server
      const kata = tipe === 'IN' ? 'masuk' : 'pulang';
      setSukses(data.status === 'DITANDAI'
        ? `Absen ${kata} tercatat pukul ${data.jam} WIB, DITANDAI untuk ditinjau: ${data.tanda.join('; ')}.`
        : `Absen ${kata} berhasil pukul ${data.jam} WIB.`);
      URL.revokeObjectURL(foto.url);
      setFoto(null);
      setCatatan('');
      setGps({ tahap: 'menunggu' });
      router.refresh();
    } catch {
      setGalat('Tidak bisa terhubung ke server. Periksa sinyal lalu kirim lagi.');
    } finally {
      setMengirim(false);
    }
  }

  const posisi = gps.tahap !== 'menunggu' ? gps.terbaik : null;
  const gpsSiap = gps.tahap === 'selesai' || (posisi && targetAkurasi != null && posisi.akurasi <= targetAkurasi);

  return (
    <div className="space-y-3">
      <input ref={inputRef} type="file" accept="image/*" capture="user" className="hidden" onChange={saatFoto} />

      {sukses && <Alert><AlertDescription>{sukses}</AlertDescription></Alert>}

      {!foto ? (
        <Button onClick={bukaKamera} className="h-16 w-full text-lg" disabled={mengirim}>
          <Camera className="mr-2 h-6 w-6" /> {label}
        </Button>
      ) : (
        <div className="space-y-3 rounded-lg border p-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={foto.url} alt="Pratinjau foto absen" className="mx-auto max-h-72 rounded-md" />
          <div className="flex items-center gap-2 text-sm">
            <MapPin className="h-4 w-4 shrink-0" />
            {gps.tahap === 'mencari' && (
              <span className="flex items-center gap-1">
                <Loader2 className="h-4 w-4 animate-spin" />
                Mencari lokasi{posisi ? ` — akurasi ±${Math.round(posisi.akurasi)} m` : '…'}
              </span>
            )}
            {gps.tahap === 'selesai' && posisi && <span>Lokasi terbaca, akurasi ±{Math.round(posisi.akurasi)} m</span>}
            {gps.tahap === 'selesai' && !posisi && <span className="text-destructive">{gps.galat}</span>}
            {gps.tahap === 'selesai' && (
              <button type="button" onClick={mulaiGps} className="ml-auto flex items-center gap-1 text-xs underline">
                <RefreshCw className="h-3 w-3" /> GPS ulang
              </button>
            )}
          </div>
          <textarea
            value={catatan} onChange={(e) => setCatatan(e.target.value)} maxLength={500}
            placeholder="Catatan (opsional)" rows={2}
            className="w-full rounded-md border bg-background px-3 py-2 text-sm"
          />
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => inputRef.current?.click()} disabled={mengirim} className="h-12 flex-1">
              Foto ulang
            </Button>
            <Button onClick={kirim} disabled={mengirim || !gpsSiap} className="h-12 flex-[2] text-base">
              {gpsSiap ? 'Kirim' : 'Menunggu GPS…'}
            </Button>
          </div>
        </div>
      )}

      {galat && <Alert variant="destructive" role="alert"><AlertDescription>{galat}</AlertDescription></Alert>}

      {mengirim && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-black/60 text-white" role="status" aria-live="polite">
          <Loader2 className="h-10 w-10 animate-spin" />
          <p>Mengirim absen… jangan tutup halaman</p>
        </div>
      )}
    </div>
  );
}
