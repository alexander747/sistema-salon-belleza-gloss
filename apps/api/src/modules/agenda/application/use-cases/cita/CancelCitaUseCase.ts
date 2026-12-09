import { injectable, inject } from 'tsyringe';
import type { ICitaRepository } from '../../../domain/ports/ICitaRepository';
import { CitaDTO } from '../../dtos/CitaDTO';
import { cambiarEstado } from '../../../domain/state-machine';
import { EstadoCita } from '../../../../../infrastructure/persistence/entities/CitaEntity';
import { assertSalonResource } from '../../../../../shared/tenant';

export interface CancelCitaInput {
  id: number;
  salonId: number;
  usuarioId?: number;
}

@injectable()
export class CancelCitaUseCase {
  constructor(
    @inject('ICitaRepository') private readonly citaRepo: ICitaRepository,
  ) {}

  async execute(input: CancelCitaInput): Promise<CitaDTO> {
    const cita = assertSalonResource(
      await this.citaRepo.findById(input.id),
      input.salonId,
      'Cita no encontrada',
    );

    // Validate & mutate in-memory (throws if invalid transition)
    cambiarEstado(cita, EstadoCita.CANCELADA);

    // Persist
    const updated = await this.citaRepo.cambiarEstado(input.id, EstadoCita.CANCELADA, {
      canceladoPorId: input.usuarioId,
    });
    return CitaDTO.fromEntity(updated!);
  }
}
