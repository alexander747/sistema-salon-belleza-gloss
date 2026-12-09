import { injectable, inject } from 'tsyringe';
import type { ITokenService } from '../../domain/ports/ITokenService';

/**
 * Revokes the user's refresh-token family.
 *
 * Note: the current access token stays valid until it expires (15 min) because
 * JWTs are stateless. That is an accepted trade-off; the important part is that
 * the session cannot be renewed after logout.
 */
@injectable()
export class LogoutUseCase {
  constructor(
    @inject('ITokenService') private readonly tokenService: ITokenService,
  ) {}

  async execute(userId: number): Promise<void> {
    await this.tokenService.invalidateTokenFamily(userId);
  }
}
