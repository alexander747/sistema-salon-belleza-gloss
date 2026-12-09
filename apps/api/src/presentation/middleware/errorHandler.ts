import type { Request, Response, NextFunction } from 'express';
import { AppError } from '../../shared/errors';
import logger from '../../shared/logger';
import type { ErrorResponse } from '@pos-final/types';

/**
 * Single error response shape for the whole API:
 *   { success:false, message, data:null, pagination:null, error:{code,details} }
 *
 * `error` is kept for the existing frontend call sites; new code should use
 * `message` (the text the user sees).
 */
export function errorHandler(
  err: Error,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  // External n8n workflows keep their legacy machine-readable error shape.
  if (req.originalUrl?.startsWith('/api/n8n')) {
    const status = err instanceof AppError ? err.statusCode : 500;
    const code = err instanceof AppError ? err.code : 'INTERNAL_ERROR';
    const message = err instanceof AppError ? err.message : 'Error interno del servidor';
    res.status(status).json({
      ok: false,
      data: null,
      error: {
        code,
        message,
        details: err instanceof AppError ? err.details ?? null : null,
      },
    });
    return;
  }

  if (err instanceof AppError) {
    logger.warn({ err, statusCode: err.statusCode, code: err.code }, 'AppError handled');
    res.status(err.statusCode).json({
      success: false,
      message: err.message,
      data: null,
      pagination: null,
      ok: false,
      error: {
        code: err.code,
        message: err.message,
        details: err.details ?? null,
      },
    } satisfies ErrorResponse & { ok: false });
    return;
  }

  // Unknown error — log full stack, return generic 500
  logger.error({ err }, 'Unhandled error');
  res.status(500).json({
    success: false,
    message: 'Error interno del servidor',
    data: null,
    pagination: null,
    ok: false,
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Error interno del servidor',
      details: null,
    },
  } satisfies ErrorResponse & { ok: false });
}
