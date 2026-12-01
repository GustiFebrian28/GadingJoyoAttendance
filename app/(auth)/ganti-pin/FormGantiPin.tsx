'use client';

import { useFormState, useFormStatus } from 'react-dom';
import { aksiGantiPin } from '@/actions/auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';

function Tombol() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" className="h-12 w-full text-base" disabled={pending}>
      {pending ? 'Menyimpan…' : 'Simpan PIN baru'}
    </Button>
  );
}

function KolomPin({ name, label, auto }: { name: string; label: string; auto: string }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      <Input
        id={name} name={name} type="password" inputMode="numeric" pattern="\d{6}" maxLength={6}
        autoComplete={auto} required className="h-12 text-base tracking-[0.5em]"
      />
    </div>
  );
}

export function FormGantiPin() {
  const [hasil, aksi] = useFormState(aksiGantiPin, null);
  return (
    <form action={aksi} className="space-y-4">
      <KolomPin name="pinLama" label="PIN saat ini" auto="current-password" />
      <KolomPin name="pinBaru" label="PIN baru" auto="new-password" />
      <KolomPin name="konfirmasi" label="Ulangi PIN baru" auto="new-password" />
      {hasil && !hasil.ok && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{hasil.pesan}</AlertDescription>
        </Alert>
      )}
      <Tombol />
    </form>
  );
}
