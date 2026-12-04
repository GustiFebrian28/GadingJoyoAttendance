'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { aksiPutuskanDitandai, aksiPutuskanKoreksi, aksiPutuskanLembur } from '@/actions/persetujuan';
import type { HasilAksi } from '@/lib/galat';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';

export interface DataKoreksi {
  correctionId: string; nama: string; employeeId: string; tanggal: string; jenisLabel: string; jam: string | null; jamLama: string | null;
  alasan: string; pengaju: string; manual: boolean; bolehAksi: boolean; alasanTidak: string | null;
}
export interface DataDitandai {
  attendanceId: string; nama: string; employeeId: string; tanggal: string; tipe: string; jam: string; flagReason: string | null;
  jarak: number | null; akurasi: number | null; catatan: string | null; adaFoto: boolean; bolehAksi: boolean; alasanTidak: string | null;
}
export interface DataLembur {
  overtimeId: string; nama: string; employeeId: string; tanggal: string; kandidat: number; alasan: string | null;
  bolehAksi: boolean; alasanTidak: string | null;
}

/** Tombol Setujui/Tolak dengan alasan wajib saat menolak. `aksi` mengembalikan HasilAksi; hasilnya selalu dari server. */
function Keputusan({ bolehAksi, alasanTidak, labelSetuju, onSetuju, onTolak, ekstra }: {
  bolehAksi: boolean; alasanTidak: string | null; labelSetuju: string;
  onSetuju: () => Promise<HasilAksi>; onTolak: (catatan: string) => Promise<HasilAksi>; ekstra?: React.ReactNode;
}) {
  const router = useRouter();
  const [pending, mulai] = useTransition();
  const [tolak, setTolak] = useState(false);
  const [catatan, setCatatan] = useState('');
  const [galat, setGalat] = useState<string | null>(null);

  if (!bolehAksi) return <p className="text-xs text-muted-foreground">{alasanTidak}</p>;

  function jalan(fn: () => Promise<HasilAksi>) {
    setGalat(null);
    mulai(async () => {
      const h = await fn();
      if (!h.ok) setGalat(h.pesan);
      else router.refresh();
    });
  }
  return (
    <div className="space-y-2">
      {ekstra}
      {tolak ? (
        <div className="space-y-2">
          <Input value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder="Alasan penolakan (wajib)" maxLength={500} className="h-11" />
          <div className="flex gap-2">
            <Button variant="destructive" className="h-11 flex-1" disabled={pending || catatan.trim().length < 3} onClick={() => jalan(() => onTolak(catatan))}>
              {pending ? 'Memproses…' : 'Kirim penolakan'}
            </Button>
            <Button variant="outline" className="h-11" disabled={pending} onClick={() => setTolak(false)}>Batal</Button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          <Button className="h-11 flex-1" disabled={pending} onClick={() => jalan(onSetuju)}>{pending ? 'Memproses…' : labelSetuju}</Button>
          <Button variant="outline" className="h-11 flex-1" disabled={pending} onClick={() => setTolak(true)}>Tolak</Button>
        </div>
      )}
      {galat && <Alert variant="destructive"><AlertDescription>{galat}</AlertDescription></Alert>}
    </div>
  );
}

function Foto({ id, label }: { id: string; label: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`/api/foto/${id}`} alt={label} loading="lazy" className="h-48 w-full rounded-md border bg-muted object-cover" />
  );
}

export function KartuKoreksi({ d }: { d: DataKoreksi }) {
  return (
    <div className="space-y-2 rounded-lg border p-3 text-sm">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-medium">{d.nama} <span className="text-muted-foreground">({d.employeeId})</span></p>
          <p className="text-muted-foreground">{d.tanggal}</p>
        </div>
        <Badge variant={d.manual ? 'outline' : 'secondary'}>{d.manual ? 'Input manual' : 'Koreksi karyawan'}</Badge>
      </div>
      <p><b>{d.jenisLabel}</b>{d.jam && <> → <b>{d.jam}</b> WIB</>}{d.jamLama && <span className="text-muted-foreground"> (sebelumnya {d.jamLama})</span>}</p>
      <p>Alasan: {d.alasan}</p>
      <p className="text-xs text-muted-foreground">Diajukan oleh {d.pengaju}</p>
      <Keputusan bolehAksi={d.bolehAksi} alasanTidak={d.alasanTidak} labelSetuju="Setujui"
        onSetuju={() => aksiPutuskanKoreksi(d.correctionId, 'SETUJU')} onTolak={(c) => aksiPutuskanKoreksi(d.correctionId, 'TOLAK', c)} />
    </div>
  );
}

export function KartuDitandai({ d }: { d: DataDitandai }) {
  return (
    <div className="space-y-2 rounded-lg border p-3 text-sm">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-medium">{d.nama} <span className="text-muted-foreground">({d.employeeId})</span></p>
          <p className="text-muted-foreground">{d.tanggal} · {d.tipe === 'IN' ? 'Masuk' : 'Pulang'} {d.jam} WIB</p>
        </div>
        <Badge variant="destructive">Ditandai</Badge>
      </div>
      <p>Alasan ditandai: {d.flagReason ?? '-'}</p>
      <p className="text-muted-foreground">
        Jarak {d.jarak != null ? `${Math.round(d.jarak)} m` : '-'} · Akurasi GPS {d.akurasi != null ? `${Math.round(d.akurasi)} m` : '-'}
        {d.catatan && <> · Catatan karyawan: {d.catatan}</>}
      </p>
      {d.adaFoto && <Foto id={d.attendanceId} label={`Foto absen ${d.nama}`} />}
      <Keputusan bolehAksi={d.bolehAksi} alasanTidak={d.alasanTidak} labelSetuju="Terima (valid)"
        onSetuju={() => aksiPutuskanDitandai(d.attendanceId, 'TERIMA')} onTolak={(c) => aksiPutuskanDitandai(d.attendanceId, 'TOLAK', c)} />
    </div>
  );
}

export function KartuLembur({ d }: { d: DataLembur }) {
  const [menit, setMenit] = useState(String(d.kandidat));
  return (
    <div className="space-y-2 rounded-lg border p-3 text-sm">
      <div>
        <p className="font-medium">{d.nama} <span className="text-muted-foreground">({d.employeeId})</span></p>
        <p className="text-muted-foreground">{d.tanggal}</p>
      </div>
      <p>Kandidat lembur: <b>{d.kandidat} menit</b>{d.alasan && <span className="text-muted-foreground"> · {d.alasan}</span>}</p>
      <Keputusan bolehAksi={d.bolehAksi} alasanTidak={d.alasanTidak} labelSetuju="Setujui"
        ekstra={
          <div className="flex items-center gap-2">
            <label htmlFor={`m-${d.overtimeId}`} className="shrink-0 text-xs text-muted-foreground">Menit disetujui</label>
            <Input id={`m-${d.overtimeId}`} type="number" inputMode="numeric" min={1} max={d.kandidat} value={menit}
              onChange={(e) => setMenit(e.target.value)} className="h-11 w-28" />
          </div>
        }
        onSetuju={() => aksiPutuskanLembur(d.overtimeId, 'SETUJU', menit === '' ? null : Number(menit))}
        onTolak={(c) => aksiPutuskanLembur(d.overtimeId, 'TOLAK', null, c)} />
    </div>
  );
}
