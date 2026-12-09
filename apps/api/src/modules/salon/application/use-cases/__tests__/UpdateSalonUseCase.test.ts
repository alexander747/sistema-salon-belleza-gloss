import 'reflect-metadata';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UpdateSalonUseCase } from '../UpdateSalonUseCase';

const salonRepo = {
  findById: vi.fn(),
  update: vi.fn(),
};
const usuarioRepo = {
  findOneBy: vi.fn(),
  save: vi.fn(),
};

vi.mock('../../../../../shared/database.js', () => ({
  AppDataSource: {
    getRepository: vi.fn(() => usuarioRepo),
  },
}));

const existingSalon = {
  id: 1,
  nombre: 'Gloss',
  numeroWhatsApp: '573001234567',
  nombreBot: 'Bot',
  tonoVoz: 'amigable',
  plan: 'BASIC',
  estado: 'ACTIVO',
  activo: true,
  apiKeyN8n: 'key',
  logoUrl: null,
  colorPrimario: null,
  colorSecundario: null,
  tema: null,
  horasCancelacion: 24,
  creadoEn: new Date(),
  usuarios: [],
};

describe('UpdateSalonUseCase', () => {
  let useCase: UpdateSalonUseCase;

  beforeEach(() => {
    vi.clearAllMocks();
    useCase = new UpdateSalonUseCase(salonRepo as never);
    salonRepo.findById.mockResolvedValue(existingSalon);
    salonRepo.update.mockResolvedValue(existingSalon);
    usuarioRepo.findOneBy.mockResolvedValue(null);
    usuarioRepo.save.mockResolvedValue(undefined);
  });

  it('drops undefined fields and only updates the provided ones', async () => {
    await useCase.execute(1, { nombre: 'Gloss Nuevo', numeroWhatsApp: undefined });

    expect(salonRepo.update).toHaveBeenCalledWith(1, { nombre: 'Gloss Nuevo' });
  });

  it('does not call update when the payload is empty', async () => {
    await useCase.execute(1, {});

    expect(salonRepo.update).not.toHaveBeenCalled();
  });

  it('reloads the salon after an owner-only update', async () => {
    usuarioRepo.findOneBy.mockImplementation(async ({ email }: { email?: string }) => {
      if (email) return null;
      return { id: 2, salonId: 1, rol: 2, email: 'old@test.com', nombre: 'Dueña' };
    });

    await useCase.execute(1, { ownerPassword: 'nuevaSegura123' });

    expect(usuarioRepo.save).toHaveBeenCalled();
    expect(salonRepo.update).not.toHaveBeenCalled();
    // findById once at the beginning, once after the owner save.
    expect(salonRepo.findById).toHaveBeenCalledTimes(2);
  });
});
