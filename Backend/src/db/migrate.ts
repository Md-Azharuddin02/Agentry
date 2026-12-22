import { readdir, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { pool, transaction } from './pool.js';

const dir = new URL('./migrations/', import.meta.url);

/** Apply each migrations/NNN_*.sql once, in order. All of them or none, in one transaction. */
export const migrate = (): Promise<void> =>
  transaction(async (db) => {
    // Serialise concurrent boots (e.g. two instances during a deploy). Held by the transaction, not the connection:
    // Neon's pooled address can move a connection's later queries to another one, which would leave the lock stuck.
    await db.query('SELECT pg_advisory_xact_lock(727001)');
    await db.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    const done = new Set(
      (await db.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map((r) => r.name),
    );
    const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      if (done.has(file)) continue;
      await db.query(await readFile(new URL(file, dir), 'utf8'));
      await db.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
      console.log(`migrating ${file}`);
    }
  });

// `pnpm migrate` runs this file directly.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await migrate();
  await pool.end();
}
