import { injectable, inject } from 'tsyringe';
import { UnauthorizedError, ValidationError } from '../../../../shared/errors';
import type { IUsuarioRepository } from '../../domain/ports/IUsuarioRepository';
import type { ITokenService } from '../../domain/ports/ITokenService';
import type { IBcryptService } from '../../infrastructure/services/BcryptService';

/**
 * Changes the password of the authenticated user and revokes the refresh-token
 * family, so a stolen session cannot be renewed after the password change.
 * The current access token stays valid until it expires (15 min), as with any
 * stateless JWT.
 */
@injectable()
export class ChangePasswordUseCase {
  constructor(
    @inject('IUsuarioRepository') private readonly usuarioRepo: IUsuarioRepository,
    @inject('IBcryptService') private readonly bcryptService: IBcryptService,
    @inject('ITokenService') private readonly tokenService: ITokenService,
  ) {}

  async execute(userId: number, currentPassword: string, newPassword: string): Promise<void> {
    if (currentPassword === newPassword) {
      throw new ValidationError('La nueva contraseña debe ser distinta de la actual');
    }

    const user = await this.usuarioRepo.findById(userId);
    if (!user?.passwordHash) {
      throw new UnauthorizedError('Usuario no encontrado o sin contraseña');
    }

    const isValid = await this.bcryptService.comparePassword(currentPassword, user.passwordHash);
    if (!isValid) {
      throw new UnauthorizedError('La contraseña actual no es correcta', {
        code: 'INVALID_CURRENT_PASSWORD',
      });
    }

    const passwordHash = await this.bcryptService.hashPassword(newPassword);
    await this.usuarioRepo.update(userId, { passwordHash });
    await this.tokenService.invalidateTokenFamily(userId);
  }
}
