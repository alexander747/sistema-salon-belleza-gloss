import { injectable, inject } from 'tsyringe';
import type { Request, Response, NextFunction } from 'express';
import { UpdateSalonUseCase } from '../../application/use-cases/UpdateSalonUseCase';

/**
 * Salon-scoped configuration editable by the owner/admin from the dashboard.
 * Plan, status and owner credentials are intentionally NOT accepted here:
 * those remain superadmin-only (see SalonSuperadminController).
 */
@injectable()
export class SalonSettingsController {
  constructor(
    @inject(UpdateSalonUseCase) private readonly updateSalonUseCase: UpdateSalonUseCase,
  ) {}

  update = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const salonId = Number(req.params.salonId);
      const {
        nombre,
        numeroWhatsApp,
        logoUrl,
        colorPrimario,
        colorSecundario,
        colorDominante,
        tema,
        horasCancelacion,
        nombreBot,
        tonoVoz,
      } = req.body;

      const result = await this.updateSalonUseCase.execute(salonId, {
        nombre,
        numeroWhatsApp,
        logoUrl,
        colorPrimario,
        colorSecundario,
        colorDominante,
        tema,
        horasCancelacion,
        nombreBot,
        tonoVoz,
      });

      res.json(result);
    } catch (error) {
      next(error);
    }
  };
}
