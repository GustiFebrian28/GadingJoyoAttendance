'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';

const KUNCI = 'gj_saran_pin_ditutup';

/** Saran ganti PIN sementara untuk karyawan — opsional, bisa ditutup (Bagian 3). */
export function SaranGantiPin() {
  const [tampil, setTampil] = useState(false);
  useEffect(() => {
    try {
      setTampil(localStorage.getItem(KUNCI) !== '1');
    } catch {
      setTampil(true);
    }
  }, []);
  if (!tampil) return null;
  return (
    <div className="flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
      <p className="flex-1">
        Anda masih memakai PIN sementara. Sebaiknya{' '}
        <Link href="/ganti-pin" className="font-medium underline">ganti PIN</Link> agar hanya Anda yang tahu.
      </p>
      <button
        type="button" aria-label="Tutup saran"
        onClick={() => {
          try { localStorage.setItem(KUNCI, '1'); } catch { /* abaikan */ }
          setTampil(false);
        }}
        className="rounded p-1 hover:bg-amber-100"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
