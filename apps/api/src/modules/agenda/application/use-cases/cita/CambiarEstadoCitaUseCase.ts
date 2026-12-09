import { injectable, inject } from 'tsyringe';
import type { ICitaRepository } from '../../../domain/ports/ICitaRepository';
import type { ICajaRepository } from '../../../../finanzas/domain/ports/ICajaRepository';
import { verificarCajaAbierta } from '../../../../finanzas/application/services/verificarCajaAbierta';
import { CitaDTO } from '../../dtos/CitaDTO';
import { validarTransicion } from '../../../domain/state-machine';
import { EstadoCita } from '../../../../../infrastructure/persistence/entities/CitaEntity';
import { assertSalonResource } from '../../../../../shared/tenant';
import { UnprocessableEntityError } from '../../../../../shared/errors';
import { getColombiaDateString } from '../../../../../shared/colombia-date';

export interface CambiarEstadoCitaInput {
  id: number;
  salonId: number;
  estado: EstadoCita;
  usuarioId?: number;
}

@injectable()
export class CambiarEstadoCitaUseCase {
  constructor(
    @inject('ICitaRepository') private readonly citaRepo: ICitaRepository,
    @inject('ICajaRepository') private readonly cajaRepo: ICajaRepository,
  ) {}

  async execute(input: CambiarEstadoCitaInput): Promise<CitaDTO> {
    const cita = assertSalonResource(
      await this.citaRepo.findById(input.id),
      input.salonId,
      'Cita no encontrada',
    );

    if (!validarTransicion(cita.estado, input.estado)) {
      throw new UnprocessableEntityError(
        `Transición inválida: de ${cita.estado} a ${input.estado}`,
      );
    }

    // Regla de oro: solo completar una cita (venta) exige caja abierta.
    // Los demás estados (CANCELADA, NO_LLEGO, CONFIRMADA) no se bloquean.
    // La caja se resuelve por la fecha de negocio de la cita (backfill).
    if (input.estado === EstadoCita.COMPLETADA) {
      await verificarCajaAbierta(
        this.cajaRepo,
        cita.salonId,
        getColombiaDateString(cita.fechaHora),
      );
    }

    // Set auditor field based on target estado
    const extraData: Partial<import('../../../../../infrastructure/persistence/entities/CitaEntity').CitaEntity> = {};
    if (input.estado === EstadoCita.CONFIRMADA) {
      extraData.confirmadoPorId = input.usuarioId;
    } else if (input.estado === EstadoCita.CANCELADA) {
      extraData.canceladoPorId = input.usuarioId;
    }

    const updated = await this.citaRepo.cambiarEstado(input.id, input.estado, extraData);
    return CitaDTO.fromEntity(updated!);
  }
}
