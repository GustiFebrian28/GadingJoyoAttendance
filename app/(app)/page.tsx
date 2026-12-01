import { wajibSesi } from '@/lib/auth/wajibSesi';
import { formatTanggalPanjang, tanggalWib } from '@/lib/waktu';
import { SaranGantiPin } from '@/components/auth/SaranGantiPin';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent } from '@/components/ui/card';

export default async function AbsenSaya({ searchParams }: { searchParams: { pin?: string } }) {
  const k = await wajibSesi();
  return (
    <div className="space-y-4">
      {searchParams.pin === 'diganti' && (
        <Alert><AlertDescription>PIN berhasil diganti.</AlertDescription></Alert>
      )}
      {k.mustChangePin && k.role === 'EMPLOYEE' && <SaranGantiPin />}
      <div>
        <h1 className="text-xl font-bold">Absen Saya</h1>
        <p className="text-sm text-muted-foreground">{formatTanggalPanjang(tanggalWib(new Date()))}</p>
      </div>
      <Card>
        <CardContent className="p-4 text-sm text-muted-foreground">
          Absen masuk/pulang (kamera + GPS) dan riwayat 14 hari akan tersedia di tahap berikutnya (M4).
        </CardContent>
      </Card>
    </div>
  );
}
