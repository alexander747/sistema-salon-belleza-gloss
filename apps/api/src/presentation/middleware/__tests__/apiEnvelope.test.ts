import 'reflect-metadata';
import express from 'express';
import request from 'supertest';
import { describe, it, expect } from 'vitest';
import { apiEnvelope } from '../apiEnvelope';
import { errorHandler } from '../errorHandler';
import { NotFoundError } from '../../../shared/errors';

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use(apiEnvelope);

  app.get('/api/salones/1/clientes', (_req, res) => {
    res.json({
      data: [{ id: 1, nombre: 'Ana' }],
      meta: { page: 1, limit: 12, total: 1, totalPages: 1 },
    });
  });

  app.post('/api/salones/1/clientes', (_req, res) => {
    res.status(201).json({ id: 1, nombre: 'Ana' });
  });

  app.post('/api/salones/1/categorias', (_req, res) => {
    res.status(201).json({ id: 3, nombre: 'Uñas' });
  });

  app.post('/api/salones/1/agenda/citas/5/cancelar', (_req, res) => {
    res.json({ id: 5, estado: 'CANCELADA' });
  });

  app.patch('/api/salones/1/empleadas/2/desactivar', (_req, res) => {
    res.json({ id: 2, activo: false });
  });

  app.delete('/api/salones/1/registros/9', (_req, res) => {
    res.status(200).json(null);
  });

  app.get('/api/salones/1/finanzas/cuentas/cobrar', (_req, res) => {
    res.json({
      ok: true,
      data: {
        data: [{ id: 1 }],
        meta: { page: 1, limit: 10, total: 1, totalPages: 1 },
      },
    });
  });

  app.get('/api/custom', (_req, res) => {
    res.locals.apiMessage = 'Mensaje propio del controller.';
    res.json({ ok: true });
  });

  app.get('/api/boom', (_req, _res, next) => {
    next(new NotFoundError('Cliente no encontrado'));
  });

  app.use(errorHandler);
  return app;
}

describe('apiEnvelope', () => {
  it('wraps a successful response and extracts pagination', async () => {
    const res = await request(buildApp()).get('/api/salones/1/clientes');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      success: true,
      message: 'Datos obtenidos correctamente.',
      data: [{ id: 1, nombre: 'Ana' }],
      pagination: { page: 1, limit: 12, total: 1, totalPages: 1 },
    });
  });

  it('uses a resource-specific message on create', async () => {
    const res = await request(buildApp()).post('/api/salones/1/clientes').send({ nombre: 'Ana' });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.message).toBe('Cliente creado correctamente.');
    expect(res.body.data).toEqual({ id: 1, nombre: 'Ana' });
  });

  it('uses feminine agreement for Categoría', async () => {
    const res = await request(buildApp()).post('/api/salones/1/categorias').send({ nombre: 'Uñas' });
    expect(res.body.message).toBe('Categoría creada correctamente.');
  });

  it('uses feminine agreement for Cita cancelada', async () => {
    const res = await request(buildApp()).post('/api/salones/1/agenda/citas/5/cancelar');
    expect(res.body.message).toBe('Cita cancelada correctamente.');
  });

  it('uses an action-specific message (desactivar)', async () => {
    const res = await request(buildApp()).patch('/api/salones/1/empleadas/2/desactivar');

    expect(res.body.message).toBe('Empleado desactivado correctamente.');
  });

  it('extracts pagination from a nested legacy wrapper', async () => {
    const res = await request(buildApp()).get('/api/salones/1/finanzas/cuentas/cobrar');
    expect(res.body.pagination).toEqual({ page: 1, limit: 10, total: 1, totalPages: 1 });
    expect(res.body.data).toEqual([{ id: 1 }]);
  });

  it('supports a custom message from res.locals', async () => {
    const res = await request(buildApp()).get('/api/custom');
    expect(res.body.message).toBe('Mensaje propio del controller.');
    expect(res.body.data).toEqual({ ok: true });
  });

  it('preserves the controller payload in data (backward compatibility)', async () => {
    const res = await request(buildApp()).delete('/api/salones/1/registros/9');
    expect(res.body).toMatchObject({
      success: true,
      message: 'Venta anulada correctamente.',
      data: null,
      pagination: null,
    });
  });

  it('leaves the error envelope intact (no double wrapping)', async () => {
    const res = await request(buildApp()).get('/api/boom');

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toBe('Cliente no encontrado');
    expect(res.body.data).toBeNull();
    expect(res.body.pagination).toBeNull();
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
