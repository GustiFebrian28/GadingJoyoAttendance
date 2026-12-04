import { wajibSesi } from '@/lib/auth/wajibSesi';
import { antreanPersetujuan } from '@/lib/domain/persetujuan';
import { formatTanggalPanjang } from '@/lib/waktu';
import { KartuDitandai, KartuKoreksi, KartuLembur } from './Antrean';

export const dynamic = 'force-dynamic';

const LABEL_JENIS: Record<string, string> = {
  MANUAL_IN: 'Absen masuk manual', MANUAL_OUT: 'Absen pulang manual', UBAH_WAKTU_IN: 'Ubah jam masuk',
  UBAH_WAKTU_OUT: 'Ubah jam pulang', BATALKAN_TRANSAKSI: 'Batalkan transaksi',
};

function Bagian({ judul, jumlah, kosong, children }: { judul: string; jumlah: number; kosong: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="font-semibold">{judul} <span className="text-muted-foreground">({jumlah})</span></h2>
      {jumlah === 0 ? <p className="rounded-md border p-3 text-sm text-muted-foreground">{kosong}</p> : <div className="space-y-3">{children}</div>}
    </section>
  );
}

export default async function HalamanPersetujuan() {
  const k = await wajibSesi(['ADMIN', 'SUPERVISOR']);
  const a = await antreanPersetujuan(k);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold">Persetujuan</h1>
        <p className="text-sm text-muted-foreground">
          Milik Supervisor diputuskan Admin; selain itu oleh Supervisor. Tidak ada yang memutuskan miliknya sendiri.
        </p>
      </div>

      <Bagian judul="Absensi ditandai" jumlah={a.ditandai.length} kosong="Tidak ada absensi yang menunggu tinjauan.">
        {a.ditandai.map((d) => (
          <KartuDitandai key={d.attendanceId} d={{ ...d, tanggal: formatTanggalPanjang(d.workDate) }} />
        ))}
      </Bagian>

      <Bagian judul="Koreksi & absensi manual" jumlah={a.koreksi.length} kosong="Tidak ada pengajuan yang menunggu.">
        {a.koreksi.map((d) => (
          <KartuKoreksi key={d.correctionId} d={{
            correctionId: d.correctionId, nama: d.nama, employeeId: d.employeeId, tanggal: formatTanggalPanjang(d.workDate),
            jenisLabel: LABEL_JENIS[d.jenis] ?? d.jenis, jam: d.jam, jamLama: d.jamLama, alasan: d.alasan, pengaju: d.pengaju,
            manual: d.manual, bolehAksi: d.bolehAksi, alasanTidak: d.alasanTidak,
          }} />
        ))}
      </Bagian>

      <Bagian judul="Lembur" jumlah={a.lembur.length} kosong="Tidak ada lembur yang menunggu.">
        {a.lembur.map((d) => (
          <KartuLembur key={d.overtimeId} d={{ ...d, tanggal: formatTanggalPanjang(d.workDate) }} />
        ))}
      </Bagian>

      <p className="text-xs text-muted-foreground">Persetujuan komponen gaji tersedia setelah tahap Payroll (M7).</p>
    </div>
  );
}
