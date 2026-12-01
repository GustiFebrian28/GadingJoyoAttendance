import Link from 'next/link';
import { wajibSesi } from '@/lib/auth/wajibSesi';
import { FormGantiPin } from './FormGantiPin';
import { aksiLogout } from '@/actions/auth';
import { Button } from '@/components/ui/button';

export const dynamic = 'force-dynamic';

export default async function HalamanGantiPin() {
  const k = await wajibSesi(undefined, { bolehPinSementara: true });
  const wajib = k.mustChangePin && k.role !== 'EMPLOYEE';
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4 py-10">
      <h1 className="text-xl font-bold">Ganti PIN</h1>
      <p className="mb-6 mt-1 text-sm text-muted-foreground">
        {wajib
          ? 'Anda masih memakai PIN sementara. Ganti PIN dulu sebelum memakai menu lain.'
          : 'PIN baru 6 digit, tidak boleh angka sama semua, berurutan, atau berpola berulang.'}
      </p>
      <FormGantiPin />
      <div className="mt-6 flex justify-between text-sm">
        {!wajib ? <Link href="/" className="underline">Kembali</Link> : <span />}
        <form action={aksiLogout}>
          <Button variant="link" type="submit" className="h-auto p-0">Keluar</Button>
        </form>
      </div>
    </main>
  );
}
