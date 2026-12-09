import { injectable, inject } from 'tsyringe';
import type { IRegistroServicioRepository } from '../../../domain/ports/IRegistroServicioRepository';
import type { RegistroServicioDTO } from '../../dtos/RegistroServicioDTO';
import { registroServicioToDTO } from '../../dtos/RegistroServicioDTO';
import { assertSalonResource } from '../../../../../shared/tenant';

export interface GetRegistroInput {
  id: number;
  salonId: number;
}

@injectable()
export class GetRegistroUseCase {
  constructor(
    @inject('IRegistroServicioRepository')
    private readonly registroRepo: IRegistroServicioRepository,
  ) {}

  async execute(input: GetRegistroInput): Promise<RegistroServicioDTO> {
    const registro = assertSalonResource(
      await this.registroRepo.findById(input.id),
      input.salonId,
      'Registro no encontrado',
    );

    return registroServicioToDTO(registro);
  }
}
