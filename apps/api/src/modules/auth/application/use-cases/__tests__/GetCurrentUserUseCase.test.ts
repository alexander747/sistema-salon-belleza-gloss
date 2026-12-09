import 'reflect-metadata';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GetCurrentUserUseCase } from '../GetCurrentUserUseCase';

const usuarioRepo = { findById: vi.fn() };

describe('GetCurrentUserUseCase', () => {
  let useCase: GetCurrentUserUseCase;

  beforeEach(() => {
    vi.clearAllMocks();
    useCase = new GetCurrentUserUseCase(usuarioRepo as never);
  });

  it('returns the salon settings that the Ajustes page needs to persist/reload', async () => {
    usuarioRepo.findById.mockResolvedValue({
      id: 1,
      nombre: 'Dueña',
      email: 'duena@test.com',
      rol: 2,
      salonId: 7,
      activo: true,
      salon: {
        id: 7,
        nombre: 'Gloss',
        numeroWhatsApp: '573001234567',
        horasCancelacion: 48,
        logoUrl: null,
        colorPrimario: '#A87B1F',
        colorSecundario: '#D8C3A5',
        colorDominante: '#F7F1E6',
        tema: 'claro',
      },
    });

    const result = await useCase.execute(1);

    expect(result.salon).toMatchObject({
      numeroWhatsApp: '573001234567',
      horasCancelacion: 48,
      colorPrimario: '#A87B1F',
      colorSecundario: '#D8C3A5',
      colorDominante: '#F7F1E6',
    });
  });
});
