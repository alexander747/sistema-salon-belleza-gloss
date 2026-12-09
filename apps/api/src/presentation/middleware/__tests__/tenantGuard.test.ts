import 'reflect-metadata';
import express, { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { describe, it, expect, beforeEach } from 'vitest';
import { Rol } from '@pos-final/types';
import { tenantGuard } from '../tenantGuard';
import { errorHandler } from '../errorHandler';

/**
 * Harness that mirrors the real mount shape of `app.ts`:
 *   1. an umbrella guard on '/api'  → NO path params (auth only)
 *   2. a tenant guard on '/api/salones/:salonId' → params ARE available
 *   3. param-less protected routes ('/api/superadmin')
 *   4. api-key routes (n8n) that resolve the salon before the guard
 *
 * The regression this covers: a tenant check mounted only on '/api' never sees
 * `:salonId`, so a salon-1 token can address /api/salones/2/... and every write
 * is silently persisted under salon 1.
 */

interface PersistedGasto {
  salonId: number | undefined;
  body: unknown;
}

let gastos: PersistedGasto[];

/** Stand-in for authGuard: builds req.user from an 'x-test-user: <rol>:<salonId>' header. */
function fakeAuthGuard(req: Request, _res: Response, next: NextFunction): void {
  const raw = req.headers['x-test-user'] as string | undefined;
  if (!raw) {
    next();
    return;
  }
  const [rol, salonId] = raw.split(':');
  req.user = {
    id: 1,
    email: 'tester@test.com',
    rol: Number(rol) as Rol,
    salonId: Number(salonId),
    nombre: 'Tester',
  };
  next();
}

/** Stand-in for apiKeyGuard: resolves the salon from the key, never sets req.user. */
function fakeApiKeyGuard(req: Request, _res: Response, next: NextFunction): void {
  const raw = req.headers['x-test-api-salon'] as string | undefined;
  if (raw) req.salonId = Number(raw);
  next();
}

function buildApp(): express.Express {
  const app = express();
  app.use(express.json());

  // Mirrors app.ts:46 — api-key routes (tenant already resolved, no req.user).
  // Registered BEFORE the umbrella JWT guard, exactly like the real app.
  // The router re-applies the guards per route, as n8n.routes.ts does.
  const n8nRouter = Router({ mergeParams: true });
  n8nRouter.get('/:salonId/salon', fakeApiKeyGuard, tenantGuard, (req, res) => {
    res.json({ ok: true, salonId: req.salonId });
  });
  app.use('/api/n8n', fakeApiKeyGuard, tenantGuard, n8nRouter);

  // Mirrors app.ts:52 — umbrella guard, no :salonId at this layer.
  app.use('/api', fakeAuthGuard, tenantGuard);

  // Mirrors app.ts:53 — protected route WITHOUT a salon param.
  const superadminRouter = Router();
  superadminRouter.get('/salones', (req, res) => {
    res.json({ ok: true, salonId: req.salonId });
  });
  app.use('/api/superadmin', superadminRouter);

  // Mirrors app.ts:55-59 — salon-scoped routers (all of them use mergeParams).
  const salonRouter = Router({ mergeParams: true });
  salonRouter.get('/clientes', (req, res) => {
    res.json({ ok: true, salonId: req.salonId });
  });
  salonRouter.post('/gastos', (req, res) => {
    gastos.push({ salonId: req.salonId, body: req.body });
    res.status(201).json({ id: gastos.length, salonId: req.salonId });
  });
  app.use('/api/salones/:salonId', tenantGuard, salonRouter);

  app.use(errorHandler);
  return app;
}

const asUser = (rol: Rol, salonId: number): string => `${rol}:${salonId}`;

describe('tenantGuard — the :salonId path param is authoritative', () => {
  beforeEach(() => {
    gastos = [];
  });

  describe('tenant-bound roles (DUEÑA / ADMINISTRADOR / …)', () => {
    it('rejects a read addressed to another salon with 403 TENANT_MISMATCH', async () => {
      const res = await request(buildApp())
        .get('/api/salones/2/clientes')
        .set('x-test-user', asUser(Rol.DUEÑA, 1));

      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({
        success: false,
        message: 'Acceso denegado a este salón',
        data: null,
        pagination: null,
        error: {
          code: 'FORBIDDEN',
          message: 'Acceso denegado a este salón',
          details: { code: 'TENANT_MISMATCH' },
        },
      });
    });

    it('rejects a write addressed to another salon and persists nothing', async () => {
      const res = await request(buildApp())
        .post('/api/salones/2/gastos')
        .set('x-test-user', asUser(Rol.DUEÑA, 1))
        .send({ monto: 50000 });

      expect(res.status).toBe(403);
      expect(res.body.error.details).toEqual({ code: 'TENANT_MISMATCH' });
      expect(gastos).toEqual([]);
    });

    it('does NOT let an X-Salon-Id header reach another salon', async () => {
      const res = await request(buildApp())
        .post('/api/salones/2/gastos')
        .set('x-test-user', asUser(Rol.DUEÑA, 1))
        .set('x-salon-id', '2')
        .send({ monto: 50000 });

      expect(res.status).toBe(403);
      expect(res.body.error.details).toEqual({ code: 'TENANT_MISMATCH' });
      expect(gastos).toEqual([]);
    });

    it('serves the salon of the path when it matches the token', async () => {
      const res = await request(buildApp())
        .get('/api/salones/1/clientes')
        .set('x-test-user', asUser(Rol.DUEÑA, 1));

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ok: true, salonId: 1 });
    });

    it('persists a write under the salon of the path when it matches the token', async () => {
      const res = await request(buildApp())
        .post('/api/salones/1/gastos')
        .set('x-test-user', asUser(Rol.DUEÑA, 1))
        .send({ monto: 50000 });

      expect(res.status).toBe(201);
      expect(res.body).toEqual({ id: 1, salonId: 1 });
      expect(gastos).toEqual([{ salonId: 1, body: { monto: 50000 } }]);
    });

    it('rejects a non-numeric salon id instead of falling back to the token salon', async () => {
      const res = await request(buildApp())
        .get('/api/salones/abc/clientes')
        .set('x-test-user', asUser(Rol.DUEÑA, 1));

      expect(res.status).toBe(403);
      expect(res.body.error.details).toEqual({ code: 'TENANT_MISMATCH' });
    });
  });

  describe('SUPERADMIN', () => {
    it('may address any salon through the path param', async () => {
      const res = await request(buildApp())
        .get('/api/salones/2/clientes')
        .set('x-test-user', asUser(Rol.SUPERADMIN, 1));

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ok: true, salonId: 2 });
    });

    it('writes into the salon of the path param', async () => {
      const res = await request(buildApp())
        .post('/api/salones/2/gastos')
        .set('x-test-user', asUser(Rol.SUPERADMIN, 1))
        .send({ monto: 1000 });

      expect(res.status).toBe(201);
      expect(gastos).toEqual([{ salonId: 2, body: { monto: 1000 } }]);
    });

    it('keeps X-Salon-Id working on routes without a salon param', async () => {
      const res = await request(buildApp())
        .get('/api/superadmin/salones')
        .set('x-test-user', asUser(Rol.SUPERADMIN, 1))
        .set('x-salon-id', '7');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ok: true, salonId: 7 });
    });
  });

  describe('routes without a salon param stay unchanged', () => {
    it('falls back to the salon of the token', async () => {
      const res = await request(buildApp())
        .get('/api/superadmin/salones')
        .set('x-test-user', asUser(Rol.DUEÑA, 3));

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ok: true, salonId: 3 });
    });

    it('rejects unauthenticated requests with 403 NOT_AUTHENTICATED', async () => {
      const res = await request(buildApp()).get('/api/superadmin/salones');

      expect(res.status).toBe(403);
      expect(res.body.error.details).toEqual({ code: 'NOT_AUTHENTICATED' });
    });
  });

  describe('api-key routes (n8n)', () => {
    it('accepts the salon resolved from the API key when it matches the path', async () => {
      const res = await request(buildApp())
        .get('/api/n8n/4/salon')
        .set('x-test-api-salon', '4');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ok: true, salonId: 4 });
    });

    it('rejects an API key used against another salon', async () => {
      const res = await request(buildApp())
        .get('/api/n8n/5/salon')
        .set('x-test-api-salon', '4');

      expect(res.status).toBe(403);
      expect(res.body.error.details).toEqual({ code: 'TENANT_MISMATCH' });
    });
  });
});
