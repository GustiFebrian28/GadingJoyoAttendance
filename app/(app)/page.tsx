import { Lock } from 'lucide-react';
import { wajibSesi } from '@/lib/auth/wajibSesi';
import { dataAbsenSaya } from '@/lib/domain/absenSaya';
import { koreksiSaya, BATAS_HARI_KOREKSI } from '@/lib/domain/koreksi';
import { formatTanggalPanjang, jamWib, tambahHari } from '@/lib/waktu';
import { SaranGantiPin } from '@/components/auth/SaranGantiPin';
import { PanelAbsen } from '@/components/absen/PanelAbsen';
import { FormKoreksi, TombolBatalKoreksi } from '@/components/absen/Koreksi';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';

const LABEL_STATUS: Record<string, string> = {
  HADIR: 'Hadir', BELUM_LENGKAP: 'Belum lengkap', IZIN: 'Izin', SAKIT: 'Sakit', CUTI: 'Cuti', OFF: 'Off',
  PERLU_REVIEW: 'Perlu ditinjau', BERJALAN: 'Berjalan',
};
const LABEL_KOREKSI: Record<string, string> = {
  MANUAL_IN: 'Lupa absen masuk', MANUAL_OUT: 'Lupa absen pulang', UBAH_WAKTU_IN: 'Ubah jam masuk',
  UBAH_WAKTU_OUT: 'Ubah jam pulang', BATALKAN_TRANSAKSI: 'Batalkan transaksi',
};
const LABEL_STATUS_KOREKSI: Record<string, string> = { PENDING: 'Menunggu', DISETUJUI: 'Disetujui', DITOLAK: 'Ditolak', DIBATALKAN: 'Dibatalkan' };

export default async function AbsenSaya({ searchParams }: { searchParams: { pin?: string } }) {
  const k = await wajibSesi();
  const d = await dataAbsenSaya(k.employeeId);
  const koreksi = await koreksiSaya(k.employeeId, tambahHari(d.hariIni, -BATAS_HARI_KOREKSI));

  return (
    <div className="space-y-4">
      {searchParams.pin === 'diganti' && <Alert><AlertDescription>PIN berhasil diganti.</AlertDescription></Alert>}
      {k.mustChangePin && k.role === 'EMPLOYEE' && <SaranGantiPin />}

      <div>
        <h1 className="text-xl font-bold">Absen Saya</h1>
        <p className="text-sm text-muted-foreground">{formatTanggalPanjang(d.hariIni)}</p>
      </div>

      <Card>
        <CardContent className="space-y-1 p-4 text-sm">
          {d.jadwal.kerja ? (
            <>
              <p><span className="text-muted-foreground">Shift:</span> <b>{d.jadwal.shift}</b></p>
              <p><span className="text-muted-foreground">Lokasi:</span> {d.jadwal.lokasi ?? 'Belum ditentukan'}</p>
            </>
          ) : (
            <p>Hari ini <b>tidak ada jadwal kerja</b>{d.jadwal.sumber === 'LIBUR_JADWAL' ? ' (libur)' : ''}. Absen tetap bisa, tetapi akan ditandai untuk ditinjau.</p>
          )}
          {d.masukHariIni && <p><span className="text-muted-foreground">Masuk:</span> {d.masukHariIni} WIB</p>}
          {d.terbuka && d.terbuka.workDate !== d.hariIni && (
            <p className="text-amber-700">Masuk shift {formatTanggalPanjang(d.terbuka.workDate)} pukul {d.terbuka.jam} — belum absen pulang.</p>
          )}
        </CardContent>
      </Card>

      {d.hariIniSelesai ? (
        <Alert><AlertDescription>Absen masuk dan pulang hari ini sudah tercatat. Terima kasih.</AlertDescription></Alert>
      ) : (
        <PanelAbsen
          key={d.terbuka ? 'OUT' : 'IN'}
          tipe={d.terbuka ? 'OUT' : 'IN'}
          label={d.terbuka ? 'Absen Pulang' : 'Absen Masuk'}
          targetAkurasi={d.targetAkurasi}
        />
      )}

      <FormKoreksi hariIni={d.hariIni} tanggalMin={tambahHari(d.hariIni, -BATAS_HARI_KOREKSI)} />

      {koreksi.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-semibold">Pengajuan koreksi</h2>
          {koreksi.map((r) => (
            <div key={r.correctionId} className="rounded-md border p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{LABEL_KOREKSI[r.correctionType]}</span>
                <Badge variant={r.status === 'DITOLAK' ? 'destructive' : 'secondary'}>{LABEL_STATUS_KOREKSI[r.status]}</Badge>
              </div>
              <p className="text-muted-foreground">
                {formatTanggalPanjang(r.workDate)}{r.requestedTimestamp ? ` · ${jamWib(r.requestedTimestamp)}` : ''} — {r.reason}
              </p>
              {r.reviewNote && r.status !== 'PENDING' && <p className="text-xs">Catatan: {r.reviewNote}</p>}
              {r.status === 'PENDING' && <TombolBatalKoreksi id={r.correctionId} />}
            </div>
          ))}
        </section>
      )}

      <section className="space-y-2">
        <h2 className="font-semibold">Riwayat 14 hari</h2>
        {d.riwayat.length === 0 && <p className="text-sm text-muted-foreground">Belum ada absensi.</p>}
        <ul className="divide-y rounded-md border">
          {d.riwayat.map((r) => (
            <li key={r.tanggal} className="flex items-center justify-between gap-2 p-3 text-sm">
              <div className="min-w-0">
                <p className="font-medium">
                  {formatTanggalPanjang(r.tanggal)} {r.terkunci && <Lock className="inline h-3 w-3" aria-label="Terkunci payroll" />}
                </p>
                <p className="text-muted-foreground">
                  {r.masuk ?? '--:--'} – {r.pulang ?? '--:--'}
                  {r.telat > 0 && ` · telat ${r.telat} mnt`}
                  {r.pulangCepat > 0 && ` · pulang cepat ${r.pulangCepat} mnt`}
                  {r.sumber.some((s) => s !== 'GPS') && ' · manual/koreksi'}
                </p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                {r.status && <Badge variant={r.status === 'HADIR' ? 'secondary' : 'outline'}>{LABEL_STATUS[r.status] ?? r.status}</Badge>}
                {r.ditandai && <Badge variant="destructive">Ditandai</Badge>}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
