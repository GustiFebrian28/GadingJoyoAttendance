/**
 * Buat akun awal: GJ-001 = Supervisor, GJ-002 = Admin (Bagian 3).
 * Untuk instalasi baru TANPA migrasi data lama. Karyawan dibuat bila belum ada.
 * PIN sementara dicetak SEKALI ke terminal — wajib diganti saat login pertama.
 *
 *   npx tsx --env-file=.env.local scripts/buat-akun-awal.ts "Nama Supervisor" "Nama Admin"
 */
import { randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { buatPinSementara, hashPin } from '../lib/auth/pin';
import { tanggalWib } from '../lib/waktu';

const [namaSpv = 'Supervisor', namaAdmin = 'Admin'] = process.argv.slice(2);
const AKUN = [
  { employeeId: 'GJ-001', nama: namaSpv, role: 'SUPERVISOR' },
  { employeeId: 'GJ-002', nama: namaAdmin, role: 'ADMIN' },
] as const;

const id = (p: string) => `${p}-${tanggalWib(new Date()).replaceAll('-', '')}-${randomBytes(3).toString('hex').toUpperCase()}`;

async function main() {
  const sql = postgres(process.env.DATABASE_URL!, { prepare: false, max: 1 });
  try {
    for (const a of AKUN) {
      await sql`insert into karyawan (employee_id, nama_lengkap, jabatan, status_karyawan, tanggal_masuk)
                values (${a.employeeId}, ${a.nama}, ${a.role === 'ADMIN' ? 'Admin' : 'Supervisor'}, 'AKTIF', ${tanggalWib(new Date())})
                on conflict (employee_id) do nothing`;
      const [ada] = await sql`select user_id from app_user where employee_id = ${a.employeeId}`;
      if (ada) {
        console.log(`${a.employeeId}: akun sudah ada — dilewati.`);
        continue;
      }
      const pin = buatPinSementara();
      const userId = id('USR');
      await sql`insert into app_user (user_id, employee_id, login_id, pin_hash, role, account_status, must_change_pin)
                values (${userId}, ${a.employeeId}, ${a.employeeId}, ${await hashPin(pin)}, ${a.role}, 'AKTIF', true)`;
      await sql`insert into log_aktivitas (log_id, action, entity_type, entity_id, result, notes)
                values (${id('LOG')}, 'BUAT_AKUN', 'app_user', ${userId}, 'BERHASIL', 'Akun awal dari skrip')`;
      console.log(`${a.employeeId} (${a.role}): PIN sementara ${pin}`);
    }
  } finally {
    await sql.end();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
