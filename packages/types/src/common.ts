/** Pagination metadata shared by the API envelope and the clients. */
export interface ApiPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

/**
 * Standard API envelope: every JSON response from the backend uses this shape.
 *
 * `data` is the payload the controller returned (kept as-is for backward
 * compatibility), and `pagination` is present for list endpoints.
 *
 * `ok` and `error` are legacy fields kept while the old frontend code is
 * migrated; new code should read `success`, `message` and `error` (the latter
 * is still populated for errors so old call sites keep working).
 */
export interface ApiResponse<T = unknown> {
  success: boolean;
  message: string;
  data: T | null;
  pagination: ApiPagination | null;
  /** @deprecated use `success`. */
  ok?: boolean;
  /** Present only on errors, for backward compatibility. */
  error?: ErrorDetail;
}

/** Paginated response with metadata (legacy shape still returned in `data`). */
export interface PaginatedResponse<T> extends Omit<ApiResponse<T[]>, 'data' | 'pagination'> {
  data: T[];
  pagination: ApiPagination;
  /** @deprecated use `pagination`. */
  meta?: ApiPagination;
}

/** Error-only response. */
export interface ErrorResponse {
  success: false;
  message: string;
  data: null;
  pagination: null;
  error: ErrorDetail;
}

/** Structured error detail. */
export interface ErrorDetail {
  code: string;
  message: string;
  details?: unknown;
}

/** Audit log entry shape. */
export interface BitacoraEntry {
  id: number;
  usuarioId: number;
  salonId: number;
  accion: string;
  entidad: string;
  entidadId?: number;
  detalles?: unknown;
  ip?: string;
  creadoEn: Date;
}
