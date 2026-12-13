import fs from 'fs';
import path from 'path';
import { pool } from './db';

// Idempotent schema; an advisory lock stops parallel ECS tasks racing on startup.
export async function migrate() {
  const sql = fs.readFileSync(path.join(__dirname, '../sql/schema.sql'), 'utf8');
  const c = await pool.connect();
  try {
    await c.query('SELECT pg_advisory_lock(727274)');
    await c.query(sql);
    await c.query('SELECT pg_advisory_unlock(727274)');
  } finally {
    c.release();
  }
}

if (require.main === module) {
  migrate()
    .then(() => {
      console.log('migrated');
      return pool.end();
    })
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
