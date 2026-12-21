import { Router } from 'express';
import { notImplemented } from '../../http/errors.js';

export const inboxRoutes = Router().get('/inbox', notImplemented).post('/messages/:id/handled', notImplemented);
