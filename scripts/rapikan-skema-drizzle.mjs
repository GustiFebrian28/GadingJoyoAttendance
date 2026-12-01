// Rapikan hasil `drizzle-kit pull`: buang argumen ke-3 pgTable (index/FK/check).
// Constraint tetap ditegakkan oleh SQL di supabase/migrations (sumber kebenaran);
// schema.ts hanya untuk query bertipe. Pakai: node scripts/rapikan-skema-drizzle.mjs lib/db/schema.ts
import { readFileSync, writeFileSync } from 'node:fs';

const file = process.argv[2];
let src = readFileSync(file, 'utf8');
let out = '';
let i = 0;
const penanda = '}, (table) => [';
while (true) {
  const j = src.indexOf(penanda, i);
  if (j < 0) { out += src.slice(i); break; }
  out += src.slice(i, j) + '}';
  // lompati sampai kurung siku penutup yang seimbang, lalu ')'
  let k = j + penanda.length, depth = 1;
  while (depth > 0) { const c = src[k++]; if (c === '[') depth++; else if (c === ']') depth--; }
  i = k; // posisi setelah ']' — sisa ');' tetap ikut
}
out = out.replace(/import \{[^}]*\} from "drizzle-orm\/pg-core"/, (m) => {
  const dipakai = ['pgTable', 'pgView', 'text', 'timestamp', 'boolean', 'integer', 'numeric', 'date', 'jsonb']
    .filter((n) => new RegExp(`\\b${n}\\(`).test(out.replace(m, '')));
  return `import { ${dipakai.join(', ')} } from "drizzle-orm/pg-core"`;
});
if (!/sql`/.test(out.replace(/import \{ sql \} from "drizzle-orm"\n/, ''))) out = out.replace('import { sql } from "drizzle-orm"\n', '');
writeFileSync(file, out);
console.log('Skema dirapikan:', file);
