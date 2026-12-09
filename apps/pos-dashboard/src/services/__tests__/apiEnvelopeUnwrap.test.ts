import { afterEach, describe, expect, it } from 'vitest';
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios';
import api from '../api';

const originalAdapter = api.defaults.adapter;

function mockAdapter(body: unknown, status = 200): AxiosAdapter {
  return async (config: InternalAxiosRequestConfig) => ({
    data: body,
    status,
    statusText: status === 200 ? 'OK' : 'ERROR',
    headers: {},
    config,
  });
}

afterEach(() => {
  api.defaults.adapter = originalAdapter;
});

describe('api client — sobre estándar', () => {
  it('desenvuelve {success,message,data,pagination} en response.data', async () => {
    api.defaults.adapter = mockAdapter({
      success: true,
      message: 'Datos obtenidos correctamente.',
      data: { id: 7, nombre: 'Gloss' },
      pagination: null,
    });

    const response = await api.get('/salones/1/clientes/7');

    expect(response.data).toEqual({ id: 7, nombre: 'Gloss' });
    expect((response as unknown as { apiMessage: string }).apiMessage).toBe(
      'Datos obtenidos correctamente.',
    );
  });

  it('mantiene la paginación disponible para las pantallas', async () => {
    api.defaults.adapter = mockAdapter({
      success: true,
      message: 'Datos obtenidos correctamente.',
      data: [{ id: 1 }],
      pagination: { page: 1, limit: 12, total: 1, totalPages: 1 },
    });

    const response = await api.get('/salones/1/clientes');
    expect(response.data).toEqual({
      data: [{ id: 1 }],
      meta: { page: 1, limit: 12, total: 1, totalPages: 1 },
    });
    expect((response as unknown as { apiPagination: unknown }).apiPagination).toEqual({
      page: 1,
      limit: 12,
      total: 1,
      totalPages: 1,
    });
  });

  it('mantiene el payload de una mutación y su mensaje', async () => {
    api.defaults.adapter = mockAdapter(
      {
        success: true,
        message: 'Cliente creado correctamente.',
        data: { id: 9, nombre: 'Ana' },
        pagination: null,
      },
      201,
    );

    const response = await api.post('/salones/1/clientes', { nombre: 'Ana' });
    expect(response.data).toEqual({ id: 9, nombre: 'Ana' });
  });
});
