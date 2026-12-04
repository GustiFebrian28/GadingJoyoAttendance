import { wajibSesi } from '@/lib/auth/wajibSesi';
import { dataPantau, type KartuPantau, type TitikAbsen } from '@/lib/domain/pantau';
import { formatRupiah } from '@/lib/uang';
import { formatTanggalPanjang, tambahHari, tanggalWib, validTanggal } from '@/lib/waktu';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { TombolOff } from './TombolOff';

export const dynamic = 'force-dynamic';

const LABEL_STATUS: Record<string, string> = {
  HADIR: 'Hadir', BELUM_LENGKAP: 'Belum lengkap', IZIN: 'Izin', SAKIT: 'Sakit', CUTI: 'Cuti', OFF: 'Off', PERLU_REVIEW: 'Perlu ditinjau',
};

function Titik({ label, t }: { label: string; t: TitikAbsen | null }) {
  if (!t) return <div className="rounded-md border p-2 text-sm text-muted-foreground">{label}: —</div>;
  return (
    <div className="space-y-1 rounded-md border p-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span>{label}: <b>{t.jam}</b>{t.lintasHari && ' (+1)'}</span>
        {t.sumber !== 'GPS' && <Badge variant="outline">{t.sumber === 'MANUAL' ? 'Manual' : 'Koreksi'}</Badge>}
        {t.ditandai && <Badge variant="destructive">Ditandai</Badge>}
      </div>
      {t.jarak != null && <p className="text-xs text-muted-foreground">Jarak {Math.round(t.jarak)} m</p>}
      {t.ditandai && t.alasanTanda && <p className="text-xs text-destructive">{t.alasanTanda}</p>}
      {t.adaFoto && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/foto/${t.attendanceId}`} alt={`Foto ${label}`} loading="lazy" className="h-32 w-full rounded border bg-muted object-cover" />
      )}
    </div>
  );
}

function Kartu({ c, tanggal }: { c: KartuPantau; tanggal: string }) {
  const h = c.hitung;
  const status = c.status ? LABEL_STATUS[c.status] ?? c.status : c.masuk && !c.pulang ? 'Berjalan' : c.kerja ? 'Belum masuk' : '—';
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">{c.nama} <span className="text-sm text-muted-foreground">({c.employeeId})</span></p>
          <p className="text-xs text-muted-foreground">{c.shift ?? 'Tanpa shift'}{c.lokasi && ` · ${c.lokasi}`}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <Badge variant={c.status === 'HADIR' ? 'secondary' : 'outline'}>{status}</Badge>
          {c.terkunci && <Badge variant="outline">Terkunci</Badge>}
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Titik label="Masuk" t={c.masuk} />
        <Titik label="Pulang" t={c.pulang} />
      </div>
      {h && (
        <p className="text-xs text-muted-foreground">
          Telat {h.telat} mnt · Pulang cepat {h.pulangCepat} mnt · Diakui {h.diakui} mnt · Lembur {h.lemburSetuju}/{h.lemburKandidat} mnt
          {h.upah != null && <> · Upah {formatRupiah(h.upah)} · Denda {formatRupiah(h.denda)} · Lembur {formatRupiah(h.lembur)}</>}
        </p>
      )}
      {c.catatan && <p className="text-xs text-amber-700">{c.catatan}</p>}
      {c.bolehTetapkanOff && <TombolOff employeeId={c.employeeId} tanggal={tanggal} />}
    </div>
  );
}

export default async function HalamanPantau({ searchParams }: { searchParams: { tanggal?: string } }) {
  const k = await wajibSesi(['ADMIN', 'SUPERVISOR']);
  const hariIni = tanggalWib(new Date());
  const tanggal = searchParams.tanggal && validTanggal(searchParams.tanggal) ? searchParams.tanggal : hariIni;
  const { kartu, ringkasan: r } = await dataPantau(k, tanggal);
  const ringkas: [string, number][] = [
    ['Dijadwalkan', r.dijadwalkan], ['Masuk', r.masuk], ['Pulang', r.pulang], ['Belum masuk', r.belumMasuk], ['Izin/Sakit/Cuti', r.izin], ['Ditandai', r.ditandai],
  ];
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">Pantau</h1>
        <p className="text-sm text-muted-foreground">{formatTanggalPanjang(tanggal)}</p>
      </div>
      <form className="flex flex-wrap items-center gap-2" method="get">
        <a href={`/pantau?tanggal=${tambahHari(tanggal, -1)}`} className="rounded-md border px-3 py-2 text-sm">← Kemarin</a>
        <Input type="date" name="tanggal" defaultValue={tanggal} max={hariIni} className="h-10 w-44" />
        <Button type="submit" variant="outline" className="h-10">Tampilkan</Button>
        {tanggal < hariIni && <a href={`/pantau?tanggal=${tambahHari(tanggal, 1)}`} className="rounded-md border px-3 py-2 text-sm">Besok →</a>}
      </form>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {ringkas.map(([l, n]) => (
          <div key={l} className="rounded-md border p-2 text-center">
            <p className="text-lg font-bold">{n}</p>
            <p className="text-[11px] text-muted-foreground">{l}</p>
          </div>
        ))}
      </div>
      {kartu.length === 0 && <p className="rounded-md border p-3 text-sm text-muted-foreground">Tidak ada karyawan terjadwal atau yang absen pada tanggal ini.</p>}
      <div className="space-y-3">{kartu.map((c) => <Kartu key={c.employeeId} c={c} tanggal={tanggal} />)}</div>
    </div>
  );
}
