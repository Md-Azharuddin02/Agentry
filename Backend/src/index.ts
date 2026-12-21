import { createApp } from './app.js';
import { env } from './config/env.js';
import { migrate } from './db/migrate.js';
import { pool } from './db/pool.js';
import { startEngine } from './engine/index.js';

await migrate();

const server = createApp().listen(env.PORT, () => console.log(`agentry api listening on :${env.PORT}`));
const engine = env.ENGINE === 'on' ? startEngine() : undefined;

// Render sends SIGTERM on deploy: stop taking work, let in-flight requests finish, close the pool.
async function shutdown(signal: string) {
  console.log(`${signal} received, shutting down`);
  engine?.stop();
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
