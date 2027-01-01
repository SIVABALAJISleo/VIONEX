import fs from 'node:fs';
import path from 'node:path';
import { pool } from './index.js';

async function migrate() {
  const migrationsDir = path.resolve(__dirname, '../migrations');
  const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf-8');
    console.log(`[DB] Running ${file}...`);
    await pool.query(sql);
  }
  console.log('[DB] All migrations completed successfully.');
  await pool.end();
}

migrate().catch((err) => {
  console.error('[DB] Migration failed:', err);
  process.exit(1);
});
