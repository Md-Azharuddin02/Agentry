import { Router } from 'express';
import { notImplemented } from '../../http/errors.js';

export const campaignsRoutes = Router()
  .get('/campaigns', notImplemented)
  .post('/campaigns', notImplemented)
  .get('/campaigns/:id', notImplemented)
  .patch('/campaigns/:id', notImplemented)
  .delete('/campaigns/:id', notImplemented)
  .post('/campaigns/:id/launch', notImplemented)
  .post('/campaigns/:id/pause', notImplemented)
  .post('/campaigns/:id/draft', notImplemented)
  .post('/campaigns/:id/streamers', notImplemented)
  .get('/campaigns/:id/enrollments', notImplemented);
