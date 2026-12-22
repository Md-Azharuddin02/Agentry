import type { ApiError, ErrorCode } from '@agentry/shared';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { z } from 'zod';

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  AI_DRAFT_FAILED: 422,
  CHANNEL_ERROR: 502,
  NOT_IMPLEMENTED: 501,
  AI_UNAVAILABLE: 503,
  INTERNAL: 500,
};

/** Throw this from any handler; the error middleware turns it into the ApiError shape. */
export class AppError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

/** Parse a request body at the boundary; throws a 400 listing every problem. */
export function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const r = schema.safeParse(body);
  if (!r.success)
    throw new AppError('VALIDATION_ERROR', r.error.issues.map((i) => i.message).join('\n'), z.flattenError(r.error));
  return r.data;
}

export const notFound: RequestHandler = () => {
  throw new AppError('NOT_FOUND', 'Not found');
};

export const notImplemented: RequestHandler = () => {
  throw new AppError('NOT_IMPLEMENTED', 'Not built yet');
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof AppError) {
    const body: ApiError = {
      error: { code: err.code, message: err.message, ...(err.details !== undefined && { details: err.details }) },
    };
    return res.status(STATUS[err.code]).json(body);
  }
  // Malformed JSON from express.json()
  if (err?.type === 'entity.parse.failed') {
    return res
      .status(400)
      .json({ error: { code: 'VALIDATION_ERROR', message: 'Request body is not valid JSON' } } satisfies ApiError);
  }
  console.error(err);
  res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong on our side' } } satisfies ApiError);
};
