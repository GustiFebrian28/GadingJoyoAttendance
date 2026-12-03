'use client';

import { useState, useTransition } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import { aksiAjukanKoreksi, aksiBatalkanKoreksi } from '@/actions/koreksi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';

const JENIS = [
  { v: 'MANUAL_IN', l: 'Lupa absen masuk' },
  { v: 'MANUAL_OUT', l: 'Lupa absen pulang' },
  { v: 'UBAH_WAKTU_IN', l: 'Ubah jam masuk' },
  { v: 'UBAH_WAKTU_OUT', l: 'Ubah jam pulang' },
];

function TombolKirim() {
  const { pending } = useFormStatus();
  return <Button type="submit" disabled={pending} className="h-11 w-full">{pending ? 'Mengirim…' : 'Kirim pengajuan'}</Button>;
}

export function FormKoreksi({ hariIni, tanggalMin }: { hariIni: string; tanggalMin: string }) {
  const [buka, setBuka] = useState(false);
  const [hasil, aksi] = useFormState(aksiAjukanKoreksi, null);
  if (!buka) {
    return (
      <Button variant="outline" className="h-11 w-full" onClick={() => setBuka(true)}>
        Ajukan koreksi / lupa absen
      </Button>
    );
  }
  return (
    <form action={aksi} className="space-y-3 rounded-lg border p-3">
      <p className="font-medium">Ajukan koreksi / lupa absen</p>
      <div className="space-y-1">
        <Label htmlFor="jenis">Jenis</Label>
        <select id="jenis" name="jenis" required className="h-11 w-full rounded-md border bg-background px-3 text-sm">
          {JENIS.map((j) => <option key={j.v} value={j.v}>{j.l}</option>)}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label htmlFor="workDate">Tanggal kerja</Label>
          <Input id="workDate" name="workDate" type="date" min={tanggalMin} max={hariIni} defaultValue={hariIni} required className="h-11" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="jam">Jam sebenarnya</Label>
          <Input id="jam" name="jam" type="time" required className="h-11" />
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="alasan">Alasan (wajib)</Label>
        <textarea id="alasan" name="alasan" required minLength={5} maxLength={500} rows={2}
          className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
      </div>
      <p className="text-xs text-muted-foreground">Jam pulang yang lebih awal dari jam masuk (shift malam) dihitung hari berikutnya.</p>
      {hasil && !hasil.ok && <Alert variant="destructive"><AlertDescription>{hasil.pesan}</AlertDescription></Alert>}
      {hasil?.ok && <Alert><AlertDescription>Pengajuan terkirim, menunggu persetujuan.</AlertDescription></Alert>}
      <div className="flex gap-2">
        <Button type="button" variant="ghost" onClick={() => setBuka(false)} className="h-11">Tutup</Button>
        <div className="flex-1"><TombolKirim /></div>
      </div>
    </form>
  );
}

export function TombolBatalKoreksi({ id }: { id: string }) {
  const [pending, mulai] = useTransition();
  const [galat, setGalat] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" disabled={pending} className="text-xs underline disabled:opacity-50"
        onClick={() => mulai(async () => {
          const h = await aksiBatalkanKoreksi(id);
          if (!h.ok) setGalat(h.pesan);
        })}>
        {pending ? 'Membatalkan…' : 'Batalkan'}
      </button>
      {galat && <span className="text-xs text-destructive">{galat}</span>}
    </span>
  );
}
