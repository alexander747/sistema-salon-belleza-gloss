import 'reflect-metadata';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ChangePasswordUseCase } from '../ChangePasswordUseCase';
import { UnauthorizedError, ValidationError } from '../../../../../shared/errors';

const usuarioRepo = { findById: vi.fn(), update: vi.fn() };
const bcryptService = { hashPassword: vi.fn(), comparePassword: vi.fn() };
const tokenService = { invalidateTokenFamily: vi.fn() };

describe('ChangePasswordUseCase', () => {
  let useCase: ChangePasswordUseCase;

  beforeEach(() => {
    vi.clearAllMocks();
    useCase = new ChangePasswordUseCase(
      usuarioRepo as never,
      bcryptService as never,
      tokenService as never,
    );
    usuarioRepo.findById.mockResolvedValue({ id: 1, passwordHash: 'old-hash' });
    bcryptService.comparePassword.mockResolvedValue(true);
    bcryptService.hashPassword.mockResolvedValue('new-hash');
  });

  it('updates the hash and revokes the refresh family', async () => {
    await useCase.execute(1, 'actualSegura1', 'nuevaSegura123');

    expect(bcryptService.comparePassword).toHaveBeenCalledWith('actualSegura1', 'old-hash');
    expect(usuarioRepo.update).toHaveBeenCalledWith(1, { passwordHash: 'new-hash' });
    expect(tokenService.invalidateTokenFamily).toHaveBeenCalledWith(1);
  });

  it('rejects a wrong current password without writing', async () => {
    bcryptService.comparePassword.mockResolvedValue(false);

    await expect(useCase.execute(1, 'incorrecta', 'nuevaSegura123')).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
    expect(usuarioRepo.update).not.toHaveBeenCalled();
    expect(tokenService.invalidateTokenFamily).not.toHaveBeenCalled();
  });

  it('rejects a new password equal to the current one', async () => {
    await expect(useCase.execute(1, 'igualSegura1', 'igualSegura1')).rejects.toBeInstanceOf(
      ValidationError,
    );
    expect(usuarioRepo.update).not.toHaveBeenCalled();
  });

  it('rejects a user without password hash', async () => {
    usuarioRepo.findById.mockResolvedValue({ id: 1, passwordHash: null });
    await expect(useCase.execute(1, 'actual', 'nuevaSegura123')).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });
});
