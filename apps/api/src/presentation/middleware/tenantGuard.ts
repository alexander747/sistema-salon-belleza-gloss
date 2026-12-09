import type { Request, Response, NextFunction } from 'express';
import { ForbiddenError } from '../../shared/errors';
import { Rol } from '@pos-final/types';

/**
 * Tenant resolution order for every request:
 *   1. `:salonId` from the matched route — authoritative when present.
 *   2. `X-Salon-Id` header — SUPERADMIN impersonation on routes without the param.
 *   3. `req.user.salonId` from the JWT.
 *
 * IMPORTANT: this middleware only sees `req.params.salonId` when it runs on the
 * router layer that owns the `:salonId` segment (`/api/salones/:salonId`).
 * Mounted on the umbrella `/api` layer it resolves no param and therefore only
 * resolves the tenant from the token/header — see app.ts.
 */
export function tenantGuard(req: Request, _res: Response, next: NextFunction): void {
  const paramSalonId = readSalonIdParam(req);

  // A malformed salon id must fail closed: falling back to the token salon here
  // would silently serve (or persist) another tenant's data under a bogus URL.
  if (paramSalonId === null) {
    throw new ForbiddenError('El identificador del salón en la URL no es válido', {
      code: 'TENANT_MISMATCH',
    });
  }

  // API-key routes (n8n): apiKeyGuard already resolved the tenant from the key.
  if (!req.user) {
    if (req.salonId === undefined) {
      throw new ForbiddenError('No autenticado', { code: 'NOT_AUTHENTICATED' });
    }
    assertSameSalon(req.salonId, paramSalonId);
    next();
    return;
  }

  // SUPERADMIN may address any salon through the path.
  if (req.user.rol === Rol.SUPERADMIN) {
    req.salonId = paramSalonId ?? impersonatedSalonId(req) ?? req.user.salonId;
    next();
    return;
  }

  // Tenant-bound roles: the path salon wins when the route carries one, and a
  // mismatch is a hard 403 — never a silent write into the caller's own salon.
  if (paramSalonId !== undefined) {
    if (req.user.salonId !== paramSalonId) {
      throw new ForbiddenError('Acceso denegado a este salón', { code: 'TENANT_MISMATCH' });
    }
    req.salonId = paramSalonId;
    next();
    return;
  }

  req.salonId = req.user.salonId;
  next();
}

/**
 * Reads the `:salonId` route param.
 * - `undefined` → the matched route has no `:salonId` segment.
 * - `null`      → the segment exists but is not a positive integer.
 */
function readSalonIdParam(req: Request): number | null | undefined {
  const raw = req.params?.salonId;
  if (raw === undefined) return undefined;
  return isSalonId(raw) ? Number(raw) : null;
}

/** `X-Salon-Id` impersonation value, only meaningful for SUPERADMIN. */
function impersonatedSalonId(req: Request): number | undefined {
  const raw = req.headers['x-salon-id'];
  if (typeof raw !== 'string' || !isSalonId(raw)) return undefined;
  return Number(raw);
}

function isSalonId(raw: string): boolean {
  return /^[1-9]\d*$/.test(raw);
}

/** Throws unless the resolved salon matches the route param (or there is no param). */
function assertSameSalon(salonId: number, paramSalonId: number | undefined): void {
  if (paramSalonId !== undefined && salonId !== paramSalonId) {
    throw new ForbiddenError('Acceso denegado a este salón', { code: 'TENANT_MISMATCH' });
  }
}
