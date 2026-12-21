import { Router } from 'express';
import { notImplemented } from '../../http/errors.js';

// No session: the per-campaign token in the URL is the credential (ARCHITECTURE.md §6.3).
export const webhooksRoutes = Router().post('/goal/:token', notImplemented);
