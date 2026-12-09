import { describe, it, expect, vi } from 'vitest';
import type { Request, Response, NextFunction } from 'express';
import { errorHandler } from '../errorHandler';
import {
  NotFoundError,
  ValidationError,
  UnauthorizedError,
  ForbiddenError,
  ConflictError,
} from '../../../shared/errors';

describe('errorHandler', () => {
  const makeRes = () => {
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() } as unknown as Response;
    return res;
  };

  function expectEnvelope(
    res: Response,
    status: number,
    message: string,
    code: string,
    details: unknown = null,
  ): void {
    expect(res.status).toHaveBeenCalledWith(status);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        message,
        data: null,
        pagination: null,
        error: { code, message, details },
      }),
    );
  }

  it('returns 404 envelope for NotFoundError', () => {
    const res = makeRes();
    errorHandler(new NotFoundError('Salón no encontrado'), {} as Request, res, {} as NextFunction);
    expectEnvelope(res, 404, 'Salón no encontrado', 'NOT_FOUND');
  });

  it('returns 400 envelope for ValidationError', () => {
    const details = { email: ['El email no es válido'] };
    const res = makeRes();
    errorHandler(new ValidationError('Datos inválidos', details), {} as Request, res, {} as NextFunction);
    expectEnvelope(res, 400, 'Datos inválidos', 'VALIDATION_ERROR', details);
  });

  it('returns 401 envelope for UnauthorizedError', () => {
    const res = makeRes();
    errorHandler(
      new UnauthorizedError('Token requerido', { code: 'MISSING_TOKEN' }),
      {} as Request,
      res,
      {} as NextFunction,
    );
    expectEnvelope(res, 401, 'Token requerido', 'UNAUTHORIZED', { code: 'MISSING_TOKEN' });
  });

  it('returns 403 envelope for ForbiddenError', () => {
    const res = makeRes();
    errorHandler(new ForbiddenError('Acceso denegado'), {} as Request, res, {} as NextFunction);
    expectEnvelope(res, 403, 'Acceso denegado', 'FORBIDDEN');
  });

  it('returns 409 envelope for ConflictError', () => {
    const res = makeRes();
    errorHandler(new ConflictError('El email ya existe'), {} as Request, res, {} as NextFunction);
    expectEnvelope(res, 409, 'El email ya existe', 'CONFLICT');
  });

  it('returns 500 envelope for unknown errors and hides the internal message', () => {
    const res = makeRes();
    errorHandler(new Error('Algo salió mal'), {} as Request, res, {} as NextFunction);
    expectEnvelope(res, 500, 'Error interno del servidor', 'INTERNAL_ERROR');
  });

  it('returns 500 for non-Error thrown values', () => {
    const res = makeRes();
    errorHandler('string error' as unknown as Error, {} as Request, res, {} as NextFunction);
    expectEnvelope(res, 500, 'Error interno del servidor', 'INTERNAL_ERROR');
  });
});
