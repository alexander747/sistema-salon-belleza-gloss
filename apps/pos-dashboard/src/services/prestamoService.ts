import api from './api.js';

export interface Prestamo {
  id: number;
  salonId: number;
  usuarioId: number | null;
  nombreEmpleado: string | null;
  nombreTercero: string | null;
  monto: number;
  saldoPendiente: number;
  motivo: string | null;
  estado: 'ACTIVO' | 'PAGADO' | 'CANCELADO';
  fechaCreacion: string;
  creadoEn: string;
  actualizadoEn: string;
}

export interface PagoPrestamo {
  id: number;
  prestamoId: number;
  monto: number;
  fechaPago: string;
  tipoPago: 'MANUAL' | 'LIQUIDACION';
  liquidacionId: number | null;
  observacion: string | null;
  creadoEn: string;
}

export interface PrestamoDetalle extends Prestamo {
  pagos: PagoPrestamo[];
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export const prestamoService = {
  async getPrestamos(salonId: number, params?: { estado?: string; page?: number; limit?: number }): Promise<PaginatedResponse<Prestamo>> {
    const queryParams = new URLSearchParams();
    if (params?.estado) queryParams.set('estado', params.estado);
    if (params?.page) queryParams.set('page', String(params.page));
    if (params?.limit) queryParams.set('limit', String(params.limit));

    const { data } = await api.get(`/salones/${salonId}/prestamos?${queryParams.toString()}`);
    return data;
  },

  async createPrestamo(salonId: number, input: {
    usuarioId?: number | null;
    nombreTercero?: string | null;
    monto: number;
    motivo?: string;
  }): Promise<Prestamo> {
    const { data } = await api.post(`/salones/${salonId}/prestamos`, input);
    return data;
  },

  async getPrestamo(salonId: number, id: number): Promise<PrestamoDetalle> {
    const { data } = await api.get(`/salones/${salonId}/prestamos/${id}`);
    return data;
  },

  async updatePrestamo(salonId: number, id: number, input: { motivo?: string; monto?: number }): Promise<void> {
    await api.put(`/salones/${salonId}/prestamos/${id}`, input);
  },

  async registrarPago(salonId: number, prestamoId: number, input: { monto: number; observacion?: string }): Promise<void> {
    await api.post(`/salones/${salonId}/prestamos/${prestamoId}/pagos`, input);
  },

  async cancelarPrestamo(salonId: number, id: number): Promise<void> {
    await api.delete(`/salones/${salonId}/prestamos/${id}`);
  },

  async getPrestamosPorEmpleado(salonId: number, usuarioId: number): Promise<PaginatedResponse<Prestamo>> {
    const { data } = await api.get(`/salones/${salonId}/prestamos/empleado/${usuarioId}`);
    return data;
  },
};
