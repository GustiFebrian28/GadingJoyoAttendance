'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CheckSquare, Clock, Eye, PenLine, Users } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface ItemNav {
  href: string;
  label: string;
  ikon: 'absen' | 'akun' | 'pantau' | 'persetujuan' | 'manual';
}

const IKON = { absen: Clock, akun: Users, pantau: Eye, persetujuan: CheckSquare, manual: PenLine };

/** Tab atas (desktop) atau navigasi bawah (HP). */
export function Navigasi({ item, varian }: { item: ItemNav[]; varian: 'atas' | 'bawah' }) {
  const path = usePathname();
  const aktif = (href: string) => (href === '/' ? path === '/' : path.startsWith(href));

  if (varian === 'atas') {
    return (
      <nav className="hidden flex-1 justify-center gap-1 md:flex">
        {item.map((m) => (
          <Link key={m.href} href={m.href}
            className={cn('rounded-md px-3 py-2 text-sm', aktif(m.href) ? 'bg-muted font-medium' : 'text-muted-foreground hover:bg-muted')}>
            {m.label}
          </Link>
        ))}
      </nav>
    );
  }
  if (item.length < 2) return null;
  return (
    <nav className="fixed inset-x-0 bottom-0 z-10 border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden">
      <div className="mx-auto flex max-w-md">
        {item.map((m) => {
          const Ikon = IKON[m.ikon];
          return (
            <Link key={m.href} href={m.href}
              className={cn('flex flex-1 flex-col items-center gap-1 py-2 text-xs', aktif(m.href) ? 'font-semibold text-foreground' : 'text-muted-foreground')}>
              <Ikon className="h-5 w-5" aria-hidden />
              {m.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
