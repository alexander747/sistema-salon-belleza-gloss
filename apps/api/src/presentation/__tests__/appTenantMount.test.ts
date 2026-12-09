import 'reflect-metadata';
import { describe, it, expect, vi, beforeAll } from 'vitest';
import request from 'supertest';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { Rol } from '@pos-final/types';

/**
 * Mount-level regression test for app.ts.
 *
 * `tenantGuard` must run on the '/api/salones/:salonId' layer — where Express
 * has already filled `req.params.salonId` — and not only on the umbrella '/api'
 * layer, where params are empty and the tenant check can never fire.
 *
 * Routers are mocked empty: a request that passes the guard falls through to a
 * 404, while a tenant violation is rejected with 403 before reaching them.
 */

vi.mock('../../modules/auth/presentation/routes/auth.routes.js', () => ({
  authRouter: express.Router(),
}));
vi.mock('../../modules/salon/presentation/routes/n8n.routes.js', () => ({
  n8nRouter: express.Router(),
}));
vi.mock('../../modules/salon/presentation/routes/superadmin.routes.js', () => ({
  superadminRouter: express.Router(),
}));

vi.mock('../../modules/salon/presentation/routes/salonSettings.routes.js', () => ({
  salonSettingsRouter: express.Router(),
}));
vi.mock('../../modules/catalogo/presentation/routes/catalogo.routes.js', () => ({
  catalogoRouter: express.Router(),
}));
vi.mock('../../modules/personas/presentation/routes/personas.routes.js', () => ({
  personasRouter: express.Router(),
}));
vi.mock('../../modules/agenda/presentation/routes/agenda.routes.js', () => ({
  agendaRouter: express.Router(),
}));
vi.mock('../../modules/finanzas/presentation/routes/finanzas.routes.js', () => ({
  finanzasRouter: express.Router(),
}));
vi.mock('../../modules/prestamos/presentation/routes/prestamoRoutes.js', () => ({
  prestamoRouter: express.Router(),
}));
vi.mock('../../modules/planes/presentation/routes/planRoutes.js', () => ({
  default: express.Router(),
}));

vi.mock('../../shared/container.js', () => ({}));
vi.mock('../../shared/database.js', () => ({
  AppDataSource: {},
  initializeDatabase: vi.fn(),
}));
vi.mock('../../shared/logger.js', () => ({
  default: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));
vi.mock('../middleware/requestLogger.js', () => ({
  requestLogger: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock('../middleware/apiKeyGuard.js', () => ({
  apiKeyGuard: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

/** authGuard stand-in: builds req.user from 'x-test-user: <rol>:<salonId>'. */
vi.mock('../middleware/authGuard.js', () => ({
  authGuard: (req: Request, _res: Response, next: NextFunction) => {
    const raw = req.headers['x-test-user'] as string | undefined;
    if (raw) {
      const [rol, salonId] = raw.split(':');
      req.user = {
        id: 1,
        email: 'tester@test.com',
        rol: Number(rol) as Rol,
        salonId: Number(salonId),
        nombre: 'Tester',
      };
    }
    next();
  },
}));

let createApp: () => express.Application;

const asUser = (rol: Rol, salonId: number): string => `${rol}:${salonId}`;

describe('app.ts — tenantGuard is mounted where :salonId is available', () => {
  beforeAll(async () => {
    createApp = (await import('../../app.js')).createApp;
  });

  it('rejects a read to another salon with 403 before reaching the router', async () => {
    const res = await request(createApp())
      .get('/api/salones/2/clientes')
      .set('x-test-user', asUser(Rol.DUEÑA, 1));

    expect(res.status).toBe(403);
    expect(res.body.error.details).toEqual({ code: 'TENANT_MISMATCH' });
  });

  it('rejects a write to another salon with 403 before reaching the router', async () => {
    const res = await request(createApp())
      .post('/api/salones/2/gastos')
      .set('x-test-user', asUser(Rol.DUEÑA, 1))
      .send({ monto: 1000 });

    expect(res.status).toBe(403);
    expect(res.body.error.details).toEqual({ code: 'TENANT_MISMATCH' });
  });

  it('lets a matching salon through to the router (404 from the empty stub)', async () => {
    const res = await request(createApp())
      .get('/api/salones/1/clientes')
      .set('x-test-user', asUser(Rol.DUEÑA, 1));

    expect(res.status).toBe(404);
  });

  it('lets SUPERADMIN address any salon (404 from the empty stub)', async () => {
    const res = await request(createApp())
      .get('/api/salones/2/clientes')
      .set('x-test-user', asUser(Rol.SUPERADMIN, 1));

    expect(res.status).toBe(404);
  });

  it('keeps param-less protected routes untouched (404 from the empty stub)', async () => {
    const res = await request(createApp())
      .get('/api/superadmin/salones')
      .set('x-test-user', asUser(Rol.DUEÑA, 1));

    expect(res.status).toBe(404);
  });
});
