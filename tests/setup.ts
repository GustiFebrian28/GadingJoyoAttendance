import { existsSync } from 'node:fs';

// Muat .env.local untuk tes integrasi (DB lokal). Tes unit tidak membutuhkannya.
if (existsSync('.env.local')) process.loadEnvFile('.env.local');
