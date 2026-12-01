import { wajibSesi } from '@/lib/auth/wajibSesi';
import { daftarAkun } from '@/lib/auth/akun';
import { bacaSemuaPengaturan, teks, BELUM_DIKONFIGURASI } from '@/lib/pengaturan';
import { DaftarAkun, type BarisAkun } from './DaftarAkun';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { formatTanggal, jamWib, tanggalWib } from '@/lib/waktu';

const PENGATURAN_AUTH = ['LOGIN_MAX_ATTEMPTS', 'LOGIN_LOCK_MINUTES', 'DEVICE_BINDING_MODE', 'SESSION_EXPIRY_DAYS'];

function waktu(d: Date | null): string | null {
  return d ? `${formatTanggal(tanggalWib(d))} ${jamWib(d)}` : null;
}

export default async function HalamanAkun() {
  const k = await wajibSesi(['ADMIN', 'SUPERVISOR']);
  const [rows, peta] = await Promise.all([daftarAkun(), bacaSemuaPengaturan()]);
  const kosong = PENGATURAN_AUTH.filter((key) => teks(peta, key) == null);
  const sekarang = new Date();

  const data: BarisAkun[] = rows.map((r) => ({
    employeeId: r.employeeId,
    namaLengkap: r.namaLengkap,
    jabatan: r.jabatan,
    statusKaryawan: r.statusKaryawan,
    userId: r.userId,
    role: r.role,
    accountStatus: r.accountStatus,
    terkunciSampai: r.lockedUntil && r.lockedUntil > sekarang ? jamWib(r.lockedUntil) : null,
    failedAttempts: r.failedAttempts ?? 0,
    pinSementara: !!r.mustChangePin,
    hpTerikat: waktu(r.deviceBoundAt),
    loginTerakhir: waktu(r.lastLoginAt),
    jumlahSesi: Number(r.jumlahSesi),
  }));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">Akun</h1>
        <p className="text-sm text-muted-foreground">
          Buat akun, reset PIN, buka kunci, reset HP, keluarkan dari semua HP. Akun sendiri tidak bisa dikelola di sini.
        </p>
      </div>
      {kosong.length > 0 && (
        <Alert variant="destructive">
          <AlertDescription>
            {BELUM_DIKONFIGURASI}: {kosong.join(', ')}. Sampai diisi, penguncian otomatis setelah salah PIN dan/atau
            aturan HP terdaftar tidak berjalan.
          </AlertDescription>
        </Alert>
      )}
      <DaftarAkun data={data} saya={{ userId: k.userId, employeeId: k.employeeId, role: k.role }} />
    </div>
  );
}
