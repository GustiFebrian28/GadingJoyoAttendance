'use client';

import { useEffect } from 'react';

const KUNCI = 'gj_perangkat';

function bacaCookie(nama: string): string | null {
  const m = document.cookie.match(new RegExp(`(?:^|; )${nama}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}

/**
 * device_id disimpan di localStorage + cookie (Bagian 7.1). Bila cookie terhapus tetapi
 * localStorage masih ada, cookie dipulihkan agar HP tetap dikenali.
 */
export function SinkronPerangkat() {
  useEffect(() => {
    try {
      const simpanan = localStorage.getItem(KUNCI);
      const cookie = bacaCookie(KUNCI);
      if (simpanan && simpanan !== cookie) {
        const aman = location.protocol === 'https:' ? '; Secure' : '';
        document.cookie = `${KUNCI}=${encodeURIComponent(simpanan)}; Path=/; Max-Age=31536000; SameSite=Lax${aman}`;
      } else if (!simpanan && cookie) {
        localStorage.setItem(KUNCI, cookie);
      }
    } catch {
      // localStorage tidak tersedia (mode privat) — cookie saja
    }
  }, []);
  return null;
}
