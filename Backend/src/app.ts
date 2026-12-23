import cookieParser from 'cookie-parser';
import express, { Router } from 'express';
import { errorHandler, notFound } from './http/errors.js';
import { requireUser } from './http/requireUser.js';
import { authRoutes, publicAuthRoutes } from './modules/auth/auth.routes.js';
import { campaignsRoutes } from './modules/campaigns/campaigns.routes.js';
import { enrollmentsRoutes } from './modules/enrollments/enrollments.routes.js';
import { executionsRoutes } from './modules/executions/executions.routes.js';
import { inboxRoutes } from './modules/inbox/inbox.routes.js';
import { onboardingRoutes } from './modules/onboarding/onboarding.routes.js';
import { portalRoutes } from './modules/onboarding/portal.routes.js';
import { streamersRoutes } from './modules/streamers/streamers.routes.js';
import { healthRoutes, systemRoutes } from './modules/system/system.routes.js';
import { usersRoutes } from './modules/users/users.routes.js';
import { calendlyWebhook, webhooksRoutes } from './modules/webhooks/webhooks.routes.js';
import { workflowsRoutes } from './modules/workflows/workflows.routes.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1); // behind Render + Cloudflare
  app.disable('x-powered-by');
  app.use(calendlyWebhook);
  app.use(
    express.json({
      limit: '1mb',
      // Postgres can't store the NUL character or half an emoji.
      reviver: (_key, value) => (typeof value === 'string' ? value.replaceAll('\0', '').toWellFormed() : value),
    }),
  );
  app.use(cookieParser());

  app.use(healthRoutes);
  app.use('/hooks', webhooksRoutes);
  app.use('/api', publicAuthRoutes, portalRoutes);
  app.use(
    '/api',
    requireUser,
    Router().use(
      authRoutes,
      usersRoutes,
      systemRoutes,
      campaignsRoutes,
      workflowsRoutes,
      streamersRoutes,
      enrollmentsRoutes,
      executionsRoutes,
      inboxRoutes,
      onboardingRoutes,
    ),
  );

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
