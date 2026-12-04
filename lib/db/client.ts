import 'server-only';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import * as schema from './schema';
import * as relations from './relations';

/**
 * Koneksi DB — HANYA di server. Supabase connection pooler (transaction mode) → prepare: false.
 * Gunakan `db.transaction(async (tx) => ...)` untuk operasi kritis (Bagian 10.4).
 *
 * Koneksi dibuat MALAS (saat query pertama), bukan saat modul di-import, supaya
 * `next build` tidak gagal hanya karena env DB belum tersedia saat build.
 */
const skemaLengkap = { ...schema, ...relations };
function buatDb(sql: ReturnType<typeof postgres>) {
  return drizzle(sql, { schema: skemaLengkap });
}
type DbAsli = ReturnType<typeof buatDb>;

const globalUntukDb = globalThis as unknown as { _sql?: ReturnType<typeof postgres> };
let dbAsli: DbAsli | undefined;

function dapatkanDb(): DbAsli {
  if (dbAsli) return dbAsli;
  let sql = globalUntukDb._sql;
  if (!sql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL belum diatur');
    sql = postgres(url, { prepare: false, max: 5 });
    if (process.env.NODE_ENV !== 'production') globalUntukDb._sql = sql;
  }
  dbAsli = buatDb(sql);
  return dbAsli;
}

export const db: DbAsli = new Proxy({} as DbAsli, {
  get(_t, prop) {
    const asli = dapatkanDb();
    const v = Reflect.get(asli, prop, asli);
    return typeof v === 'function' ? v.bind(asli) : v;
  },
});
export type Db = DbAsli;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
