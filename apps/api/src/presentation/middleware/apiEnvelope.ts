import type { Request, Response, NextFunction } from 'express';
import type { ApiPagination, ApiResponse } from '@pos-final/types';

interface ResourceInfo {
  label: string;
  feminine: boolean;
}

const RESOURCES: Record<string, ResourceInfo> = {
  clientes: { label: 'Cliente', feminine: false },
  servicios: { label: 'Servicio', feminine: false },
  productos: { label: 'Producto', feminine: false },
  categorias: { label: 'Categoría', feminine: true },
  empleadas: { label: 'Empleado', feminine: false },
  prestamos: { label: 'Préstamo', feminine: false },
  gastos: { label: 'Gasto', feminine: false },
  devoluciones: { label: 'Devolución', feminine: true },
  planes: { label: 'Plan', feminine: false },
  salones: { label: 'Salón', feminine: false },
  bloqueos: { label: 'Bloqueo', feminine: false },
  usuarios: { label: 'Usuario', feminine: false },
  registros: { label: 'Registro', feminine: false },
  citas: { label: 'Cita', feminine: true },
  horarios: { label: 'Horario', feminine: false },
  configuracion: { label: 'Configuración', feminine: true },
  caja: { label: 'Caja', feminine: true },
};

const FALLBACK_RESOURCE: ResourceInfo = { label: 'Registro', feminine: false };

function pathSegments(req: Request): string[] {
  return (req.path ?? req.originalUrl ?? '').split('?')[0].split('/').filter(Boolean);
}

function resourceFor(segments: string[]): ResourceInfo {
  // Walk backwards so `/agenda/citas/:id` resolves to Cita, not Salón.
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    const resource = RESOURCES[segments[i]];
    if (resource) return resource;
  }
  return FALLBACK_RESOURCE;
}

function adjective(resource: ResourceInfo, masculine: string, feminine: string): string {
  return resource.feminine ? feminine : masculine;
}

function actionMessage(segments: string[]): string | null {
  const last = segments[segments.length - 1] ?? '';
  const resource = resourceFor(segments);

  switch (last) {
    case 'activar':
      return `${resource.label} ${adjective(resource, 'activado', 'activada')} correctamente.`;
    case 'desactivar':
      return `${resource.label} ${adjective(resource, 'desactivado', 'desactivada')} correctamente.`;
    case 'cancelar':
      return `${resource.label} ${adjective(resource, 'cancelado', 'cancelada')} correctamente.`;
    case 'completar':
      return 'Cita completada correctamente.';
    case 'anular':
      return 'Registro anulado correctamente.';
    case 'abrir':
      return 'Caja abierta correctamente.';
    case 'cerrar':
      return 'Caja cerrada correctamente.';
    case 'reabrir':
      return 'Caja reabierta correctamente.';
    case 'pagos':
      return segments.includes('prestamos')
        ? 'Pago de préstamo registrado correctamente.'
        : 'Abono registrado correctamente.';
    case 'toggle':
      return 'Estado actualizado correctamente.';
    case 'configuracion':
      return 'Configuración del salón actualizada correctamente.';
    case 'saldo-inicial':
      return 'Saldo inicial de caja actualizado correctamente.';
    case 'liquidar':
      return 'Liquidación registrada correctamente.';
    case 'login':
      return 'Inicio de sesión correcto.';
    case 'logout':
      return 'Sesión cerrada correctamente.';
    case 'password':
      return 'Contraseña actualizada correctamente.';
    case 'refresh':
      return 'Sesión renovada correctamente.';
    default:
      return null;
  }
}

function methodMessage(req: Request): string {
  const segments = pathSegments(req);
  const special = actionMessage(segments);
  if (special) return special;

  const resource = resourceFor(segments);
  const method = req.method.toUpperCase();
  const path = segments.join('/');

  if (method === 'GET') {
    if (path.includes('auth/me')) return 'Perfil obtenido correctamente.';
    if (path.includes('configuracion')) return 'Configuración obtenida correctamente.';
    return 'Datos obtenidos correctamente.';
  }

  if (method === 'POST') {
    if (path.includes('agenda/citas')) return 'Cita agendada correctamente.';
    if (path.includes('registros')) return 'Venta registrada correctamente.';
    if (path.includes('prestamos')) return 'Préstamo registrado correctamente.';
    if (path.includes('gastos')) return 'Gasto registrado correctamente.';
    if (path.includes('devoluciones')) return 'Devolución registrada correctamente.';
    if (path.includes('caja')) {
      return `${resource.label} ${adjective(resource, 'registrado', 'registrada')} correctamente.`;
    }
    if (path.includes('auth/login')) return 'Inicio de sesión correcto.';
    return `${resource.label} ${adjective(resource, 'creado', 'creada')} correctamente.`;
  }

  if (method === 'PUT' || method === 'PATCH') {
    if (path.includes('agenda/citas') && path.includes('estado')) {
      return 'Estado de la cita actualizado correctamente.';
    }
    if (path.includes('agenda/horarios')) return 'Horarios actualizados correctamente.';
    return `${resource.label} ${adjective(resource, 'actualizado', 'actualizada')} correctamente.`;
  }

  if (method === 'DELETE') {
    if (path.includes('registros')) return 'Venta anulada correctamente.';
    if (path.includes('prestamos')) return 'Préstamo cancelado correctamente.';
    if (path.includes('bloqueos')) return 'Bloqueo de agenda eliminado correctamente.';
    return `${resource.label} ${adjective(resource, 'eliminado', 'eliminada')} correctamente.`;
  }

  return 'Operación realizada correctamente.';
}

function normalizePayload(body: unknown): { data: unknown; pagination: ApiPagination | null } {
  if (body && typeof body === 'object') {
    const record = body as Record<string, unknown>;

    // Standard list: { data: [...], meta: {...} }
    if (Array.isArray(record.data) && record.meta && typeof record.meta === 'object') {
      return { data: record.data, pagination: record.meta as ApiPagination };
    }

    // Legacy `{ ok:true, data:{ data:[...], meta:{...} } }` (CuentasController).
    if (record.ok === true && record.data && typeof record.data === 'object') {
      const inner = record.data as Record<string, unknown>;
      if (Array.isArray(inner.data) && inner.meta && typeof inner.meta === 'object') {
        return { data: inner.data, pagination: inner.meta as ApiPagination };
      }
    }
  }

  return { data: body === undefined ? null : body, pagination: null };
}

function isEnvelope(body: unknown): body is ApiResponse {
  if (!body || typeof body !== 'object') return false;
  const record = body as Record<string, unknown>;
  return (
    typeof record.success === 'boolean' &&
    typeof record.message === 'string' &&
    'data' in record
  );
}

/**
 * Wraps every JSON success in the standard envelope:
 *   { success, message, data, pagination }
 *
 * The controller body is preserved verbatim in `data` so the existing frontend
 * keeps working while the client unwraps the envelope. Mounted after the n8n
 * routes (external workflows keep their own shape) and before auth/app routes.
 */
export function apiEnvelope(req: Request, res: Response, next: NextFunction): void {
  const originalJson = res.json.bind(res);

  res.json = ((body: unknown) => {
    if (isEnvelope(body)) return originalJson(body);

    const success = res.statusCode < 400;
    const customMessage = typeof res.locals.apiMessage === 'string'
      ? res.locals.apiMessage
      : null;
    const message = success
      ? customMessage ?? methodMessage(req)
      : customMessage ?? 'No se pudo completar la operación.';
    const { data, pagination } = normalizePayload(body);

    return originalJson({
      success,
      message,
      data,
      pagination,
    } satisfies ApiResponse);
  }) as Response['json'];

  next();
}
