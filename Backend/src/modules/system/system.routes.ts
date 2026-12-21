import type { SystemStatus } from '@agentry/shared';
import { Router } from 'express';
import { env, features } from '../../config/env.js';
import { pool } from '../../db/pool.js';

function status(): SystemStatus {
  return {
    channels: {
      discord: { enabled: features.discord, connected: false, error: null },
      email: { enabled: features.emailOut, receiving: features.emailIn, connected: false, error: null },
    },
    ai: features.ai,
  };
}

/**
 * Public liveness check for Render, the keep-alive cron and deploy verification.
 * Deliberately minimal: channel details live behind auth at /api/status.
 */
export const healthRoutes = Router().get('/health', async (_req, res) => {
  const db = await pool.query('SELECT 1').then(
    () => true,
    () => false,
  );
  res.status(db ? 200 : 503).json({ status: db ? 'ok' : 'degraded', db, version: env.RENDER_GIT_COMMIT });
});

export const systemRoutes = Router().get('/status', (_req, res) => {
  res.json(status());
});
