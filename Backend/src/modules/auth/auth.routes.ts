import { Router } from 'express';
import { notImplemented } from '../../http/errors.js';

// Public: mounted before requireUser.
export const publicAuthRoutes = Router().post('/auth/login', notImplemented);

export const authRoutes = Router().post('/auth/logout', notImplemented).get('/auth/me', notImplemented);
