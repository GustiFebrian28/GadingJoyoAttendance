'use client';

import { useFormState, useFormStatus } from 'react-dom';
import { aksiInputManual } from '@/actions/persetujuan';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';

function Kirim() {
  const { pending } = useFormStatus();
  return <Button type="submit" disabled={pending} className="h-11 w-full">{pending ? 'Menyimpan…' : 'Simpan absensi manual'}</Button>;
}

export function FormManual({ karyawan, hariIni, tanggalMin, peran }: {
  karyawan: { employeeId: string; nama: string }[]; hariIni: string; tanggalMin: string; peran: 'ADMIN' | 'SUPERVISOR';
}) {
  const [hasil, aksi] = useFormState(aksiInputManual, null);
  return (
    <form action={aksi} className="space-y-3 rounded-lg border p-3">
      <div className="space-y-1">
        <Label htmlFor="employeeId">Karyawan</Label>
        <select id="employeeId" name="employeeId" required className="h-11 w-full rounded-md border bg-background px-3 text-sm">
          {karyawan.map((k) => <option key={k.employeeId} value={k.employeeId}>{k.employeeId} — {k.nama}</option>)}
        </select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="jenis">Jenis</Label>
        <select id="jenis" name="jenis" required className="h-11 w-full rounded-md border bg-background px-3 text-sm">
          <option value="MANUAL_IN">Absen masuk</option>
          <option value="MANUAL_OUT">Absen pulang</option>
        </select>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label htmlFor="workDate">Tanggal kerja</Label>
          <Input id="workDate" name="workDate" type="date" min={tanggalMin} max={hariIni} defaultValue={hariIni} required className="h-11" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="jam">Jam</Label>
          <Input id="jam" name="jam" type="time" required className="h-11" />
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="alasan">Alasan / kendala teknis (wajib)</Label>
        <textarea id="alasan" name="alasan" required minLength={5} maxLength={500} rows={2} className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
      </div>
      <p className="text-xs text-muted-foreground">
        {peran === 'SUPERVISOR'
          ? 'Untuk karyawan lain: langsung berlaku dan tercatat di log. Untuk diri sendiri: menunggu persetujuan Admin.'
          : 'Menunggu persetujuan Supervisor. Absensi manual untuk akun Supervisor diinput oleh Supervisor sendiri.'}
        {' '}Jam pulang yang lebih awal dari jam masuk (shift malam) dihitung hari berikutnya.
      </p>
      {hasil && !hasil.ok && <Alert variant="destructive"><AlertDescription>{hasil.pesan}</AlertDescription></Alert>}
      {hasil?.ok && (
        <Alert><AlertDescription>{hasil.data.langsung ? 'Absensi manual tersimpan dan langsung berlaku.' : 'Pengajuan tersimpan, menunggu persetujuan.'}</AlertDescription></Alert>
      )}
      <Kirim />
    </form>
  );
}
