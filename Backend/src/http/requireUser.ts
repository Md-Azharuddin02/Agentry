import type { RequestHandler } from 'express';
import { AppError } from './errors.js';

/**
 * Session check for /api/* (ARCHITECTURE.md §7.4). Fails closed until sessions are implemented,
 * so no stub route is ever reachable without auth.
 */
export const requireUser: RequestHandler = () => {
  throw new AppError('UNAUTHENTICATED', 'Please sign in');
};
