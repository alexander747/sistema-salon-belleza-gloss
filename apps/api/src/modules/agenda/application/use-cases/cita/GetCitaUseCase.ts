import { injectable, inject } from 'tsyringe';
import type { ICitaRepository } from '../../../domain/ports/ICitaRepository';
import { CitaDTO } from '../../dtos/CitaDTO';
import { assertSalonResource } from '../../../../../shared/tenant';

export interface GetCitaInput {
  id: number;
  salonId: number;
}

@injectable()
export class GetCitaUseCase {
  constructor(
    @inject('ICitaRepository') private readonly citaRepo: ICitaRepository,
  ) {}

  async execute(input: GetCitaInput): Promise<CitaDTO> {
    const cita = assertSalonResource(
      await this.citaRepo.findById(input.id),
      input.salonId,
      'Cita no encontrada',
    );

    return CitaDTO.fromEntity(cita);
  }
}
