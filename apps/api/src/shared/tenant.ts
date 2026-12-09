import { NotFoundError, UnauthorizedError } from './errors';

/**
 * Fails closed when a resource fetched by id does not belong to the salon that
 * owns the request.
 *
 * Why 404 and not 403: a 403 confirms the id exists in another tenant and lets
 * an attacker enumerate. A 404 is indistinguishable from "does not exist".
 *
 * Why this is needed even with `tenantGuard`: the guard validates the salon in
 * the URL, not the `salonId` of the resource loaded by `:id`. Every use case
 * that loads a resource from a client-supplied id MUST pass it through here.
 *
 * Returns the narrowed resource so callers can chain, e.g.:
 *   const cita = assertSalonResource(await repo.findById(id), salonId, 'Cita no encontrada');
 */
export function assertSalonResource<T extends { salonId: number }>(
  resource: T | null | undefined,
  salonId: number,
  notFoundMessage: string,
): T {
  if (!resource || resource.salonId !== salonId) {
    throw new NotFoundError(notFoundMessage);
  }
  return resource;
}

/**
 * Rejects login/refresh when the salon is suspended or inactive.
 *
 * A suspended salon must not be able to keep operating (that is the whole
 * point of suspending it). Existing access tokens expire in 15 minutes; the
 * login and refresh paths are the two places where a new token can be minted.
 */
export function assertSalonOperational(
  salon: { estado: string; activo: boolean } | null | undefined,
): void {
  if (!salon || salon.estado === 'SUSPENDIDO' || !salon.activo) {
    throw new UnauthorizedError('El salón está suspendido. Contactá al administrador.', {
      code: 'SALON_SUSPENDED',
    });
  }
}
