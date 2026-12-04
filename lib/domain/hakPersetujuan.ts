/**
 * Aturan siapa boleh memutuskan (Bagian 4 & 7). Fungsi murni — dipakai di server dan di tampilan
 * (tampilan hanya menyembunyikan tombol; penolakan sebenarnya selalu di server).
 *
 *  - Milik Supervisor → hanya Admin. Milik selain Supervisor → hanya Supervisor.
 *  - Tidak ada yang memutuskan miliknya sendiri maupun pengajuan yang ia buat sendiri.
 */
import type { Role } from '@/lib/auth/layanan';

export interface Penyetuju {
  role: Role;
  userId: string;
  employeeId: string;
}

export interface ObjekPersetujuan {
  /** Pemilik data (karyawan yang absensi/lembur/koreksinya diputuskan). */
  employeeId: string;
  /** Role akun pemilik; null bila tidak punya akun (dianggap bukan Supervisor). */
  pemilikRole: Role | null;
  /** User yang mengajukan/menginput (bila ada). */
  pengajuUserId?: string | null;
  /** Bila pengajuan menyimpan penyetuju wajib sendiri (koreksi). */
  penyetujuWajib?: 'ADMIN' | 'SUPERVISOR' | null;
}

export function penyetujuDariPemilik(pemilikRole: Role | null): 'ADMIN' | 'SUPERVISOR' {
  return pemilikRole === 'SUPERVISOR' ? 'ADMIN' : 'SUPERVISOR';
}

/** null = boleh; selain itu alasan penolakan (ditampilkan apa adanya). */
export function alasanTidakBoleh(k: Penyetuju, o: ObjekPersetujuan): string | null {
  if (k.role === 'EMPLOYEE') return 'Anda tidak berhak menyetujui.';
  if (o.employeeId === k.employeeId) return 'Tidak bisa memutuskan milik sendiri.';
  if (o.pengajuUserId && o.pengajuUserId === k.userId) return 'Tidak bisa memutuskan pengajuan yang Anda buat sendiri.';
  const wajib = o.penyetujuWajib ?? penyetujuDariPemilik(o.pemilikRole);
  if (k.role !== wajib) {
    return wajib === 'ADMIN'
      ? 'Milik Supervisor hanya dapat diputuskan oleh Admin.'
      : 'Hanya Supervisor yang dapat memutuskan ini.';
  }
  return null;
}
