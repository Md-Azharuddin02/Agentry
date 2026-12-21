import { Router } from 'express';
import { notImplemented } from '../../http/errors.js';

export const enrollmentsRoutes = Router()
  .get('/enrollments/:id', notImplemented)
  .post('/enrollments/:id/complete', notImplemented)
  .post('/enrollments/:id/stop', notImplemented)
  .post('/enrollments/:id/resume', notImplemented)
  .post('/enrollments/:id/reply', notImplemented);
