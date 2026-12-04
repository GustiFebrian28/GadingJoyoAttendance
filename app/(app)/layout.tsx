import { wajibSesi } from '@/lib/auth/wajibSesi';
import { aksiLogout } from '@/actions/auth';
import { Navigasi, type ItemNav } from '@/components/Navigasi';
import { SinkronPerangkat } from '@/components/auth/SinkronPerangkat';
import type { Role } from '@/lib/auth/layanan';

export const dynamic = 'force-dynamic';

/** Menu sesuai role. Disembunyikan bukan pengamanan — tiap halaman/aksi tetap memanggil wajibSesi(roles). */
const MENU: (ItemNav & { roles: Role[] })[] = [
  { href: '/', label: 'Absen', ikon: 'absen', roles: ['EMPLOYEE', 'ADMIN', 'SUPERVISOR'] },
  { href: '/pantau', label: 'Pantau', ikon: 'pantau', roles: ['ADMIN', 'SUPERVISOR'] },
  { href: '/persetujuan', label: 'Persetujuan', ikon: 'persetujuan', roles: ['ADMIN', 'SUPERVISOR'] },
  { href: '/input-manual', label: 'Manual', ikon: 'manual', roles: ['ADMIN', 'SUPERVISOR'] },
  { href: '/akun', label: 'Akun', ikon: 'akun', roles: ['ADMIN', 'SUPERVISOR'] },
];

const LABEL_ROLE: Record<Role, string> = { EMPLOYEE: 'Karyawan', ADMIN: 'Admin', SUPERVISOR: 'Supervisor' };

export default async function LayoutAplikasi({ children }: { children: React.ReactNode }) {
  const k = await wajibSesi();
  const menu = MENU.filter((m) => m.roles.includes(k.role)).map((m): ItemNav => ({ href: m.href, label: m.label, ikon: m.ikon }));
  return (
    <div className="flex min-h-dvh flex-col">
      <SinkronPerangkat />
      <header className="sticky top-0 z-10 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate font-semibold">{k.namaPanggilan || k.namaLengkap}</p>
            <p className="text-xs text-muted-foreground">{k.employeeId} · {LABEL_ROLE[k.role]}</p>
          </div>
          <Navigasi item={menu} varian="atas" />
          <form action={aksiLogout}>
            <button type="submit" className="rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-muted">Keluar</button>
          </form>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-24 pt-4 md:pb-8">{children}</main>
      <Navigasi item={menu} varian="bawah" />
    </div>
  );
}
