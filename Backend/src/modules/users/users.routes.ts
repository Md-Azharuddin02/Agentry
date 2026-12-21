import { Router } from 'express';
import { notImplemented } from '../../http/errors.js';

export const usersRoutes = Router().get('/users', notImplemented).post('/users', notImplemented);
