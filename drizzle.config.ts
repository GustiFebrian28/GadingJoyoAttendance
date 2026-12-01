import { defineConfig } from 'drizzle-kit';

// Skema sumber kebenaran = SQL di supabase/migrations. Drizzle hanya untuk query bertipe.
// Regenerasi: DATABASE_URL=... npx drizzle-kit pull
export default defineConfig({
  dialect: 'postgresql',
  out: './lib/db/introspeksi',
  schemaFilter: ['public'],
  dbCredentials: { url: process.env.DATABASE_URL! },
});
