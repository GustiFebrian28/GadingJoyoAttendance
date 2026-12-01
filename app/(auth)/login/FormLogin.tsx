'use client';

import { useFormState, useFormStatus } from 'react-dom';
import { aksiLogin } from '@/actions/auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';

function TombolMasuk() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" className="h-12 w-full text-base" disabled={pending}>
      {pending ? 'Memeriksa…' : 'Masuk'}
    </Button>
  );
}

export function FormLogin() {
  const [status, aksi] = useFormState(aksiLogin, null);
  return (
    <form action={aksi} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="loginId">ID karyawan</Label>
        <Input
          id="loginId" name="loginId" placeholder="GJ-001" autoComplete="username"
          autoCapitalize="characters" required className="h-12 text-base uppercase"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="pin">PIN (6 digit)</Label>
        <Input
          id="pin" name="pin" type="password" inputMode="numeric" pattern="\d{6}" maxLength={6}
          autoComplete="current-password" required className="h-12 text-base tracking-[0.5em]"
        />
      </div>
      {status?.pesan && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{status.pesan}</AlertDescription>
        </Alert>
      )}
      <TombolMasuk />
    </form>
  );
}
