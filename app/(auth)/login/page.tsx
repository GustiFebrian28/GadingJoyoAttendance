import { redirect } from 'next/navigation';
import { sesiOpsional } from '@/lib/auth/wajibSesi';
import { FormLogin } from './FormLogin';
import { SinkronPerangkat } from '@/components/auth/SinkronPerangkat';

export const dynamic = 'force-dynamic';

export default async function HalamanLogin() {
  if (await sesiOpsional()) redirect('/');
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4 py-10">
      <SinkronPerangkat />
      <div className="mb-8 text-center">
        <h1 className="text-2xl font-bold">UD Gading Joyo</h1>
        <p className="text-sm text-muted-foreground">Absensi &amp; Payroll</p>
      </div>
      <FormLogin />
      <p className="mt-6 text-center text-xs text-muted-foreground">
        Lupa PIN? Minta Admin atau Supervisor melakukan Reset PIN.
      </p>
    </main>
  );
}
