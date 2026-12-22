import type { User } from '@agentry/shared';
import type { RequestHandler, Response } from 'express';
import { COOKIE, sessionUser } from '../modules/auth/sessions.js';
import { AppError } from './errors.js';

/** Session check for every /api route except sign-in (ARCHITECTURE.md §7.4). */
export const requireUser: RequestHandler = async (req, res, next) => {
  const token: unknown = req.cookies?.[COOKIE];
  const user = typeof token === 'string' && token ? await sessionUser(token) : undefined;
  if (!user) throw new AppError('UNAUTHENTICATED', 'Please sign in');
  res.locals.user = user;
  next();
};

/** The signed-in user. Only behind requireUser. */
export const userOf = (res: Response) => res.locals.user as User;

export const requireAdmin: RequestHandler = (_req, res, next) => {
  if (userOf(res).role !== 'admin') throw new AppError('FORBIDDEN', 'Only admins can change this.');
  next();
};
