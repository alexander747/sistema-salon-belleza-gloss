import { injectable, inject } from 'tsyringe';
import type { IBloqueoAgendaRepository } from '../../../domain/ports/IBloqueoAgendaRepository';
import { assertSalonResource } from '../../../../../shared/tenant';
import { NotFoundError } from '../../../../../shared/errors';

export interface DeleteBloqueoInput {
  id: number;
  salonId: number;
}

@injectable()
export class DeleteBloqueoUseCase {
  constructor(
    @inject('IBloqueoAgendaRepository') private readonly bloqueoRepo: IBloqueoAgendaRepository,
  ) {}

  async execute(input: DeleteBloqueoInput): Promise<boolean> {
    assertSalonResource(
      await this.bloqueoRepo.findById(input.id),
      input.salonId,
      'Bloqueo no encontrado',
    );

    const deleted = await this.bloqueoRepo.delete(input.id);
    if (!deleted) {
      throw new NotFoundError('Bloqueo no encontrado');
    }

    return true;
  }
}
