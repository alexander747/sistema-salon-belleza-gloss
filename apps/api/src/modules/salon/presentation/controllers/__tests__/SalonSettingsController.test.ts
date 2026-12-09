import 'reflect-metadata';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';
import { SalonSettingsController } from '../SalonSettingsController';

describe('SalonSettingsController', () => {
  const updateSalonUseCase = { execute: vi.fn() };
  let controller: SalonSettingsController;
  let next: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    controller = new SalonSettingsController(updateSalonUseCase as never);
    next = vi.fn();
  });

  it('updates only the whitelisted salon fields (never plan/owner)', async () => {
    updateSalonUseCase.execute.mockResolvedValue({ id: 7, nombre: 'Gloss' });
    const req = {
      params: { salonId: '7' },
      body: {
        nombre: 'Gloss Studio',
        colorPrimario: '#d4a853',
        logoUrl: 'https://cdn.test/logo.png',
        // Malicious/accidental fields that must never reach the use case:
        plan: 'PREMIUM',
        activo: false,
        ownerEmail: 'attacker@test.com',
      },
    } as unknown as Request;
    const res = { json: vi.fn() } as unknown as Response;

    await controller.update(req, res, next);

    expect(updateSalonUseCase.execute).toHaveBeenCalledWith(7, {
      nombre: 'Gloss Studio',
      numeroWhatsApp: undefined,
      logoUrl: 'https://cdn.test/logo.png',
      colorPrimario: '#d4a853',
      colorSecundario: undefined,
      colorDominante: undefined,
      tema: undefined,
      horasCancelacion: undefined,
      nombreBot: undefined,
      tonoVoz: undefined,
    });
    expect(res.json).toHaveBeenCalledWith({ id: 7, nombre: 'Gloss' });
    expect(next).not.toHaveBeenCalled();
  });

  it('forwards errors to the error handler', async () => {
    const error = new Error('boom');
    updateSalonUseCase.execute.mockRejectedValue(error);
    const req = { params: { salonId: '7' }, body: {} } as unknown as Request;
    const res = { json: vi.fn() } as unknown as Response;

    await controller.update(req, res, next);

    expect(next).toHaveBeenCalledWith(error);
    expect(res.json).not.toHaveBeenCalled();
  });
});
