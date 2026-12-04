import { wajibSesi } from '@/lib/auth/wajibSesi';
import { daftarKaryawanUntukManual } from '@/lib/domain/persetujuan';
import { BATAS_HARI_KOREKSI } from '@/lib/domain/koreksi';
import { tambahHari, tanggalWib } from '@/lib/waktu';
import { FormManual } from './FormManual';

export const dynamic = 'force-dynamic';

export default async function HalamanInputManual() {
  const k = await wajibSesi(['ADMIN', 'SUPERVISOR']);
  const daftar = await daftarKaryawanUntukManual();
  const hariIni = tanggalWib(new Date());
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">Input absensi manual</h1>
        <p className="text-sm text-muted-foreground">Untuk kendala teknis (HP rusak, GPS gagal, dll.). Alasan wajib dan semuanya tercatat di log.</p>
      </div>
      <FormManual karyawan={daftar.map((d) => ({ employeeId: d.employeeId, nama: d.nama }))} hariIni={hariIni}
        tanggalMin={tambahHari(hariIni, -BATAS_HARI_KOREKSI)} peran={k.role === 'SUPERVISOR' ? 'SUPERVISOR' : 'ADMIN'} />
    </div>
  );
}
