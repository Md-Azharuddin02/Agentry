import type { SystemStatus } from '@agentry/shared';
import { Router } from 'express';
import { channels } from '../../channels/index.js';
import type { ChannelStatus } from '../../channels/types.js';
import { env, features } from '../../config/env.js';
import { pool } from '../../db/pool.js';

const off: ChannelStatus = { enabled: false, connected: false, error: null };

function status(): SystemStatus {
  return {
    channels: {
      discord: channels.discord?.status ?? off,
      email: { ...(channels.email?.status ?? off), receiving: features.emailIn },
    },
    // Drafting and reading replies with Claude isn't built yet; keyword rules read replies.
    ai: false,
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
