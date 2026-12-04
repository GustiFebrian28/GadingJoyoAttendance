'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { aksiTetapkanOff } from '@/actions/persetujuan';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Alert, AlertDescription } from '@/components/ui/alert';

/** Tetapkan OFF (7.7): alasan wajib; hasil selalu dari server. */
export function TombolOff({ employeeId, tanggal }: { employeeId: string; tanggal: string }) {
  const router = useRouter();
  const [buka, setBuka] = useState(false);
  const [alasan, setAlasan] = useState('');
  const [pending, mulai] = useTransition();
  const [galat, setGalat] = useState<string | null>(null);

  if (!buka) return <Button variant="outline" size="sm" onClick={() => setBuka(true)}>Tetapkan OFF</Button>;
  return (
    <div className="w-full space-y-2">
      <p className="text-xs text-muted-foreground">Hari ini tidak dibayar. Alasan wajib dan dicatat di log.</p>
      <Input value={alasan} onChange={(e) => setAlasan(e.target.value)} placeholder="Alasan (min. 5 karakter)" maxLength={500} className="h-11" />
      <div className="flex gap-2">
        <Button className="h-11 flex-1" disabled={pending || alasan.trim().length < 5} onClick={() => {
          setGalat(null);
          mulai(async () => {
            const h = await aksiTetapkanOff(employeeId, tanggal, alasan);
            if (!h.ok) setGalat(h.pesan); else router.refresh();
          });
        }}>{pending ? 'Memproses…' : 'Tetapkan OFF'}</Button>
        <Button variant="outline" className="h-11" disabled={pending} onClick={() => setBuka(false)}>Batal</Button>
      </div>
      {galat && <Alert variant="destructive"><AlertDescription>{galat}</AlertDescription></Alert>}
    </div>
  );
}
