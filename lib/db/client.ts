import 'server-only';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import * as schema from './schema';
import * as relations from './relations';

/**
 * Koneksi DB — HANYA di server. Supabase connection pooler (transaction mode) → prepare: false.
 * Gunakan `db.transaction(async (tx) => ...)` untuk operasi kritis (Bagian 10.4).
 */
const globalUntukDb = globalThis as unknown as { _sql?: ReturnType<typeof postgres> };

function buatKoneksi() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL belum diatur');
  return postgres(url, { prepare: false, max: 5 });
}

const sql = globalUntukDb._sql ?? buatKoneksi();
if (process.env.NODE_ENV !== 'production') globalUntukDb._sql = sql;

export const db = drizzle(sql, { schema: { ...schema, ...relations } });
export type Db = typeof db;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
