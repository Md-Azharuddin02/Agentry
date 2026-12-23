import { createApp } from './app.js';
import { startCalendly } from './calendly/client.js';
import { startChannels, stopChannels } from './channels/index.js';
import { env } from './config/env.js';
import { migrate } from './db/migrate.js';
import { pool } from './db/pool.js';
import { handleInbound } from './engine/inbound.js';
import { startEngine } from './engine/index.js';
import { seedAdmin } from './modules/auth/auth.routes.js';

await migrate();
await seedAdmin();
await startChannels(handleInbound);
startCalendly();

const server = createApp().listen(env.PORT, () => console.log(`agentry api listening on :${env.PORT}`));
const engine = env.ENGINE === 'on' ? startEngine() : undefined;

// Render's free plan stops a server nobody has called for 15 minutes, and outreach would stop with it.
if (engine && env.KEEP_AWAKE && env.RENDER_EXTERNAL_URL) {
  const health = new URL('/health', env.RENDER_EXTERNAL_URL);
  setInterval(() => fetch(health).catch((e) => console.error('keeping awake failed', e)), 10 * 60_000).unref();
}

// Render sends SIGTERM on deploy: stop taking work, let in-flight requests finish, close the pool.
async function shutdown(signal: string) {
  console.log(`${signal} received, shutting down`);
  setTimeout(() => process.exit(1), 25_000).unref(); // Render waits 30 s
  server.close();
  await engine?.stop();
  await stopChannels();
  await pool.end();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
