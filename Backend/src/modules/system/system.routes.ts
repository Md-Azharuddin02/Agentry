import type { SystemStatus } from '@agentry/shared';
import { Router } from 'express';
import { calendlyStatus } from '../../calendly/client.js';
import { channels } from '../../channels/index.js';
import type { ChannelStatus } from '../../channels/types.js';
import { env, features } from '../../config/env.js';
import { pool } from '../../db/pool.js';
import { fileStorage } from '../onboarding/documents.js';

const off: ChannelStatus = { enabled: false, connected: false, error: null };

async function status(): Promise<SystemStatus> {
  return {
    channels: {
      discord: channels.discord?.status ?? off,
      email: { ...(channels.email?.status ?? off), receiving: features.emailIn },
    },
    ai: { enabled: features.ai, reads_replies: features.aiReplies },
    calendly: calendlyStatus,
    files: await fileStorage(),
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

export const systemRoutes = Router().get('/status', async (_req, res) => {
  res.json(await status());
});
