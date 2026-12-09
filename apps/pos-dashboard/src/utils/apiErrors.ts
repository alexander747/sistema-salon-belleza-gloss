/* ── Extracción de mensajes de error de la API ── */

interface ApiErrorShape {
  response?: {
    data?: {
      message?: string;
      error?: { message?: string; details?: Record<string, string[]> };
    };
  };
  message?: string;
}

/**
 * Extrae el mensaje de error del backend a partir de un error de axios/API.
 * Orden de preferencia (sobre estándar `{success,message,...}`):
 *   1. err.response.data.message (mensaje visible del backend)
 *   2. err.response.data.error.message (compatibilidad con el sobre viejo)
 *   3. err.message (Error genérico)
 *   4. fallback
 */
export function extractApiErrorMessage(err: unknown, fallback: string): string {
  if (typeof err === 'object' && err !== null) {
    const apiErr = err as ApiErrorShape;
    const serverMsg =
      apiErr.response?.data?.message ?? apiErr.response?.data?.error?.message;
    if (typeof serverMsg === 'string' && serverMsg.trim().length > 0) {
      // Zod validation errors carry the actionable text in details; the
      // top-level message is usually the generic "Datos inválidos".
      const details = apiErr.response?.data?.error?.details;
      const firstDetail = details ? Object.values(details).flat()[0] : undefined;
      if (
        firstDetail &&
        (serverMsg === 'Datos inválidos' || serverMsg === 'Error de validación')
      ) {
        return firstDetail;
      }
      return serverMsg;
    }
    if (typeof apiErr.message === 'string' && apiErr.message.trim().length > 0) {
      return apiErr.message;
    }
  }
  return fallback;
}
