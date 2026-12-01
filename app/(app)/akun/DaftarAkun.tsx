'use client';

import { useMemo, useState, useTransition } from 'react';
import { aksiBuatAkun, aksiKelolaAkun } from '@/actions/akun';
import type { AksiAkun } from '@/lib/auth/akun';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export interface BarisAkun {
  employeeId: string;
  namaLengkap: string;
  jabatan: string | null;
  statusKaryawan: string;
  userId: string | null;
  role: string | null;
  accountStatus: string | null;
  terkunciSampai: string | null;
  failedAttempts: number;
  pinSementara: boolean;
  hpTerikat: string | null;
  loginTerakhir: string | null;
  jumlahSesi: number;
}

type Role = 'EMPLOYEE' | 'ADMIN' | 'SUPERVISOR';
const LABEL_ROLE: Record<string, string> = { EMPLOYEE: 'Karyawan', ADMIN: 'Admin', SUPERVISOR: 'Supervisor' };

const INFO_AKSI: Record<AksiAkun, { label: string; konfirmasi: string }> = {
  RESET_PIN: { label: 'Reset PIN', konfirmasi: 'PIN sementara baru akan dibuat dan tampil sekali. Akun juga dibuka kuncinya dan dikeluarkan dari semua HP.' },
  BUKA_KUNCI: { label: 'Buka kunci', konfirmasi: 'Akun bisa dipakai login lagi dan hitungan salah PIN direset.' },
  KUNCI_AKUN: { label: 'Kunci akun', konfirmasi: 'Akun tidak bisa login sampai dibuka kembali, dan dikeluarkan dari semua HP.' },
  RESET_HP: { label: 'Reset HP', konfirmasi: 'Ikatan HP dihapus; HP yang dipakai login berikutnya menjadi HP terdaftar. Semua sesi dicabut.' },
  CABUT_SEMUA_SESI: { label: 'Keluarkan dari semua HP', konfirmasi: 'Semua login aktif akun ini dicabut. Pengguna harus login ulang.' },
};

type Dialognya =
  | { jenis: 'konfirmasi'; baris: BarisAkun; aksi: AksiAkun }
  | { jenis: 'buat'; baris: BarisAkun }
  | { jenis: 'pin'; baris: BarisAkun; pin: string }
  | null;

export function DaftarAkun({ data, saya }: { data: BarisAkun[]; saya: { userId: string; employeeId: string; role: string } }) {
  const [cari, setCari] = useState('');
  const [dialog, setDialog] = useState<Dialognya>(null);
  const [role, setRole] = useState<Role>('EMPLOYEE');
  const [galat, setGalat] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [pending, mulai] = useTransition();

  const tersaring = useMemo(() => {
    const q = cari.trim().toLowerCase();
    return q ? data.filter((r) => r.employeeId.toLowerCase().includes(q) || r.namaLengkap.toLowerCase().includes(q)) : data;
  }, [cari, data]);

  function aksiBoleh(r: BarisAkun): AksiAkun[] {
    if (!r.userId || r.userId === saya.userId) return [];
    const daftar: AksiAkun[] = [];
    if (r.accountStatus !== 'NONAKTIF' && !(r.role === 'SUPERVISOR' && saya.role !== 'ADMIN')) daftar.push('RESET_PIN');
    if (r.accountStatus === 'TERKUNCI' || r.terkunciSampai) daftar.push('BUKA_KUNCI');
    if (r.accountStatus === 'AKTIF') daftar.push('KUNCI_AKUN');
    if (r.hpTerikat) daftar.push('RESET_HP');
    if (r.jumlahSesi > 0) daftar.push('CABUT_SEMUA_SESI');
    return daftar;
  }

  function jalankan() {
    if (!dialog || dialog.jenis === 'pin') return;
    setGalat(null);
    mulai(async () => {
      if (dialog.jenis === 'buat') {
        const h = await aksiBuatAkun({ employeeId: dialog.baris.employeeId, role });
        if (!h.ok) return setGalat(h.pesan);
        setDialog({ jenis: 'pin', baris: dialog.baris, pin: h.data });
        return;
      }
      const h = await aksiKelolaAkun({ userId: dialog.baris.userId!, aksi: dialog.aksi });
      if (!h.ok) return setGalat(h.pesan);
      if (h.data) setDialog({ jenis: 'pin', baris: dialog.baris, pin: h.data });
      else {
        setInfo(`${INFO_AKSI[dialog.aksi].label} untuk ${dialog.baris.namaLengkap} berhasil.`);
        setDialog(null);
      }
    });
  }

  return (
    <div className="space-y-3">
      <Input placeholder="Cari nama atau ID…" value={cari} onChange={(e) => setCari(e.target.value)} className="h-11" />
      {info && <p className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-900" role="status">{info}</p>}

      <div className="grid gap-3 md:grid-cols-2">
        {tersaring.map((r) => {
          const aksi = aksiBoleh(r);
          const milikSendiri = r.employeeId === saya.employeeId;
          return (
            <Card key={r.employeeId}>
              <CardContent className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{r.namaLengkap}</p>
                    <p className="text-xs text-muted-foreground">{r.employeeId}{r.jabatan ? ` · ${r.jabatan}` : ''}</p>
                  </div>
                  {r.role && <Badge variant="secondary">{LABEL_ROLE[r.role]}</Badge>}
                </div>

                <div className="flex flex-wrap gap-1.5 text-xs">
                  {r.statusKaryawan !== 'AKTIF' && <Badge variant="outline">Karyawan {r.statusKaryawan}</Badge>}
                  {!r.userId && <Badge variant="outline">Belum punya akun</Badge>}
                  {r.accountStatus === 'TERKUNCI' && <Badge variant="destructive">Dikunci Admin</Badge>}
                  {r.accountStatus === 'NONAKTIF' && <Badge variant="outline">Akun nonaktif</Badge>}
                  {r.terkunciSampai && <Badge variant="destructive">Terkunci s.d. {r.terkunciSampai}</Badge>}
                  {r.userId && r.failedAttempts > 0 && <Badge variant="outline">Salah PIN {r.failedAttempts}×</Badge>}
                  {r.userId && r.pinSementara && <Badge variant="outline">PIN sementara</Badge>}
                  {r.userId && <Badge variant="outline">{r.hpTerikat ? 'HP terdaftar' : 'HP belum terdaftar'}</Badge>}
                  {r.userId && <Badge variant="outline">{r.jumlahSesi} login aktif</Badge>}
                </div>
                {r.loginTerakhir && <p className="text-xs text-muted-foreground">Login terakhir: {r.loginTerakhir}</p>}

                {milikSendiri ? (
                  <p className="text-xs text-muted-foreground">Akun Anda sendiri — dikelola oleh Admin/Supervisor lain.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {!r.userId && r.statusKaryawan === 'AKTIF' && (
                      <Button size="sm" onClick={() => { setGalat(null); setRole('EMPLOYEE'); setDialog({ jenis: 'buat', baris: r }); }}>
                        Buat akun
                      </Button>
                    )}
                    {aksi.map((a) => (
                      <Button key={a} size="sm" variant={a === 'RESET_PIN' ? 'default' : 'outline'}
                        onClick={() => { setGalat(null); setDialog({ jenis: 'konfirmasi', baris: r, aksi: a }); }}>
                        {INFO_AKSI[a].label}
                      </Button>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Dialog open={dialog != null} onOpenChange={(o) => { if (!o && !pending) setDialog(null); }}>
        <DialogContent className="max-w-sm">
          {dialog?.jenis === 'pin' ? (
            <>
              <DialogHeader>
                <DialogTitle>PIN sementara</DialogTitle>
                <DialogDescription>
                  Untuk {dialog.baris.namaLengkap} ({dialog.baris.employeeId}). PIN ini hanya tampil <b>sekali</b> — sampaikan langsung ke orangnya.
                </DialogDescription>
              </DialogHeader>
              <p className="select-all py-4 text-center font-mono text-4xl font-bold tracking-[0.3em]">{dialog.pin}</p>
              <DialogFooter>
                <Button className="w-full" onClick={() => setDialog(null)}>Sudah dicatat, tutup</Button>
              </DialogFooter>
            </>
          ) : dialog ? (
            <>
              <DialogHeader>
                <DialogTitle>{dialog.jenis === 'buat' ? 'Buat akun' : INFO_AKSI[dialog.aksi].label}</DialogTitle>
                <DialogDescription>
                  {dialog.baris.namaLengkap} ({dialog.baris.employeeId}).{' '}
                  {dialog.jenis === 'buat' ? 'Login memakai ID karyawan dan PIN sementara yang tampil sekali.' : INFO_AKSI[dialog.aksi].konfirmasi}
                </DialogDescription>
              </DialogHeader>
              {dialog.jenis === 'buat' && (
                <Select value={role} onValueChange={(v) => setRole(v as Role)}>
                  <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="EMPLOYEE">Karyawan</SelectItem>
                    <SelectItem value="ADMIN">Admin</SelectItem>
                    <SelectItem value="SUPERVISOR">Supervisor</SelectItem>
                  </SelectContent>
                </Select>
              )}
              {galat && <p className="text-sm text-destructive" role="alert">{galat}</p>}
              <DialogFooter className="gap-2">
                <Button variant="outline" onClick={() => setDialog(null)} disabled={pending}>Batal</Button>
                <Button onClick={jalankan} disabled={pending}>{pending ? 'Memproses…' : 'Lanjutkan'}</Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
