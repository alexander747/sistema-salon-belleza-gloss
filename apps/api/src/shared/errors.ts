/**
 * Base application error class with HTTP status code and error code.
 * All custom errors extend this class for consistent error handling
 * in the global error handler middleware.
 */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(message: string, statusCode: number, code: string, details?: unknown) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * 404 — Resource not found.
 */
export class NotFoundError extends AppError {
  constructor(message = 'Recurso no encontrado', details?: unknown) {
    super(message, 404, 'NOT_FOUND', details);
  }
}

/**
 * 401 — Authentication failed or missing.
 */
export class UnauthorizedError extends AppError {
  constructor(message = 'No autorizado', details?: unknown) {
    super(message, 401, 'UNAUTHORIZED', details);
  }
}

/**
 * 403 — Authenticated but insufficient permissions.
 */
export class ForbiddenError extends AppError {
  constructor(message = 'Acceso denegado', details?: unknown) {
    super(message, 403, 'FORBIDDEN', details);
  }
}

/**
 * 400 — Request validation failed.
 */
export class ValidationError extends AppError {
  constructor(message = 'Datos inválidos', details?: unknown) {
    super(message, 400, 'VALIDATION_ERROR', details);
  }
}

/**
 * 409 — Resource conflict (e.g. duplicate email).
 */
export class ConflictError extends AppError {
  constructor(message = 'Conflicto de recursos', details?: unknown) {
    super(message, 409, 'CONFLICT', details);
  }
}

/**
 * 422 — Unprocessable entity (e.g. insufficient stock, business rule violation).
 */
export class UnprocessableEntityError extends AppError {
  constructor(message = 'Solicitud no procesable', details?: unknown) {
    super(message, 422, 'UNPROCESSABLE_ENTITY', details);
  }
}

/**
 * 422 — Regla de oro: no hay caja abierta para el salón (no se vende ni
 * se completan citas sin caja abierta).
 */
export class CajaCerradaError extends AppError {
  constructor(message = 'No hay caja abierta para el salón', details?: unknown) {
    super(message, 422, 'CAJA_CERRADA', details);
  }
}

/**
 * 409 — Backfill: no hay caja ABIERTA para la FECHA del payload (≠ hoy).
 * El registro se liga a la caja de la fecha de negocio; sin esa caja la venta
 * quedaría sin caja para el arqueo → se rechaza antes de persistir.
 */
export class CajaNoAbiertaEnFechaError extends AppError {
  constructor(message = 'No hay caja abierta para la fecha indicada', details?: unknown) {
    super(message, 409, 'CAJA_NO_ABIERTA_EN_FECHA', details);
  }
}

/**
 * 409 — Ya existe una caja ABIERTA para el salón.
 * Abrir: cualquier ABIERTA (cualquier fecha, incluidas huérfanas) bloquea.
 * Reabrir: la caja de hoy ya está abierta.
 */
export class CajaYaAbiertaError extends AppError {
  constructor(message = 'Ya existe una caja abierta para hoy', details?: unknown) {
    super(message, 409, 'CAJA_YA_ABIERTA', details);
  }
}

/**
 * 409 — La caja ya está CERRADA (no se reabre ni se cierra dos veces).
 */
export class CajaYaCerradaError extends AppError {
  constructor(message = 'La caja ya está cerrada', details?: unknown) {
    super(message, 409, 'CAJA_YA_CERRADA', details);
  }
}

/**
 * 404 — No existe caja con ese id para el salón (cerrar/detalle por id).
 */
export class CajaNoEncontradaError extends AppError {
  constructor(message = 'Caja no encontrada', details?: unknown) {
    super(message, 404, 'CAJA_NO_ENCONTRADA', details);
  }
}

/**
 * 404 — No hay caja ABIERTA para el salón (GET caja actual).
 */
export class CajaNoAbiertaError extends AppError {
  constructor(message = 'No hay caja abierta para el salón', details?: unknown) {
    super(message, 404, 'CAJA_NO_ABIERTA', details);
  }
}

/**
 * 404 — El registro no existe o no pertenece al salón (abono de deuda).
 */
export class RegistroNoEncontradoError extends AppError {
  constructor(message = 'Registro no encontrado', details?: unknown) {
    super(message, 404, 'REGISTRO_NO_ENCONTRADO', details);
  }
}

/**
 * 422 — El registro está ANULADO y no puede recibir abonos.
 */
export class RegistroAnuladoError extends AppError {
  constructor(message = 'El registro está anulado y no puede recibir abonos', details?: unknown) {
    super(message, 422, 'REGISTRO_ANULADO', details);
  }
}

/**
 * 409 — El abono supera la deuda pendiente del registro.
 */
export class MontoExcedePendienteError extends AppError {
  constructor(message = 'El abono supera la deuda pendiente del registro', details?: unknown) {
    super(message, 409, 'MONTO_EXCEDE_PENDIENTE', details);
  }
}

/**
 * 429 — Too many requests (login brute-force / abuse).
 */
export class TooManyRequestsError extends AppError {
  constructor(message = 'Demasiados intentos. Probá de nuevo más tarde.', details?: unknown) {
    super(message, 429, 'RATE_LIMITED', details);
  }
}
