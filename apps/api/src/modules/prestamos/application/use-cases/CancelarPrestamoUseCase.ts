import { injectable, inject } from 'tsyringe';
import type { IPrestamoRepository } from '../../domain/ports/IPrestamoRepository';
import type { IGastoRepository } from '../../../finanzas/domain/ports/IGastoRepository';
import { UnprocessableEntityError } from '../../../../shared/errors';
import { assertSalonResource } from '../../../../shared/tenant';

@injectable()
export class CancelarPrestamoUseCase {
  constructor(
    @inject('IPrestamoRepository')
    private readonly prestamoRepo: IPrestamoRepository,
    @inject('IGastoRepository')
    private readonly gastoRepo: IGastoRepository,
  ) {}

  async execute(salonId: number, prestamoId: number): Promise<{ id: number; estado: string }> {
    const prestamo = assertSalonResource(
      await this.prestamoRepo.findById(prestamoId),
      salonId,
      'Préstamo no encontrado',
    );
    if (prestamo.estado !== 'ACTIVO') {
      throw new UnprocessableEntityError('Solo se pueden cancelar préstamos activos');
    }

    await this.prestamoRepo.update(prestamoId, {
      estado: 'CANCELADO',
    });

    // Revertir el egreso creado junto al préstamo, para que caja/reportes
    // no queden con un gasto de un préstamo ya cancelado.
    const gastoVinculado = await this.gastoRepo.findByPrestamoId(prestamoId);
    if (gastoVinculado) {
      await this.gastoRepo.delete(gastoVinculado.id);
    }

    return { id: prestamoId, estado: 'CANCELADO' };
  }
}
