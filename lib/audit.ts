import { db, type Tx } from '@/lib/db/client';
import { logAktivitas } from '@/lib/db/schema';
import { buatId } from '@/lib/id';

export interface EntriLog {
  actorUserId?: string | null;
  actorRole?: string | null;
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  beforeValue?: unknown;
  afterValue?: unknown;
  result: 'BERHASIL' | 'DITOLAK' | 'GAGAL';
  deviceInfo?: string | null;
  ip?: string | null;
  notes?: string | null;
}

/** Catat ke `log_aktivitas`. Panggil dengan `tx` agar ikut transaksi operasi utamanya. */
export async function catatLog(e: EntriLog, tx: Tx | typeof db = db): Promise<void> {
  await tx.insert(logAktivitas).values({
    logId: buatId('LOG'),
    actorUserId: e.actorUserId ?? null,
    actorRole: e.actorRole ?? null,
    action: e.action,
    entityType: e.entityType ?? null,
    entityId: e.entityId ?? null,
    beforeValue: e.beforeValue === undefined ? null : (e.beforeValue as object),
    afterValue: e.afterValue === undefined ? null : (e.afterValue as object),
    result: e.result,
    deviceInfo: e.deviceInfo?.slice(0, 500) ?? null,
    ip: e.ip ?? null,
    notes: e.notes ?? null,
  });
}
