import { injectable, inject } from 'tsyringe';
import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { CreateRegistroUseCase } from '../../application/use-cases/registro/CreateRegistroUseCase';
import { ListRegistrosUseCase } from '../../application/use-cases/registro/ListRegistrosUseCase';
import { GetRegistroUseCase } from '../../application/use-cases/registro/GetRegistroUseCase';
import { AnularRegistroUseCase } from '../../application/use-cases/registro/AnularRegistroUseCase';
import { AbonarDeudaUseCase } from '../../application/use-cases/registro/AbonarDeudaUseCase';
import { paginationSchema } from '@pos-final/validation';
import { isPrivilegedRole } from '../../../../presentation/middleware/privilegedRoles';

// Validación inline (mismo criterio que ReporteController: evita rebuild de dist de
// @pos-final/validation). Valores inválidos o ausentes caen a TODOS, preservando la
// semántica previa del listado (sin filtro server-side).
const REGISTRO_FILTERS_SCHEMA = z.object({
  estado: z.enum(['ACTIVOS', 'ANULADOS', 'TODOS']).catch('TODOS'),
  tipo: z.enum(['TODOS', 'SERVICIOS', 'PRODUCTOS']).catch('TODOS'),
});

@injectable()
export class RegistroController {
  constructor(
    @inject(CreateRegistroUseCase) private readonly createUseCase: CreateRegistroUseCase,
    @inject(ListRegistrosUseCase) private readonly listUseCase: ListRegistrosUseCase,
    @inject(GetRegistroUseCase) private readonly getUseCase: GetRegistroUseCase,
    @inject(AnularRegistroUseCase) private readonly anularUseCase: AnularRegistroUseCase,
    @inject(AbonarDeudaUseCase) private readonly abonarUseCase: AbonarDeudaUseCase,
  ) {}

  list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const pag = paginationSchema.safeParse(req.query);
      const page = pag.success ? pag.data.page : 1;
      const limit = pag.success ? pag.data.limit : 0;

      const isPrivileged = isPrivilegedRole(req.user?.rol);

      const usuarioId = isPrivileged
        ? req.query.usuarioId ? Number(req.query.usuarioId) : undefined
        : req.user!.id;
      const clienteId = isPrivileged
        ? req.query.clienteId ? Number(req.query.clienteId) : undefined
        : undefined;

      const { estado, tipo } = REGISTRO_FILTERS_SCHEMA.parse(req.query);

      const result = await this.listUseCase.execute({
        salonId: req.salonId!,
        page,
        limit,
        desde: req.query.desde ? new Date((req.query.desde as string) + 'T00:00:00-05:00') : undefined,
        hasta: req.query.hasta ? new Date((req.query.hasta as string) + 'T23:59:59-05:00') : undefined,
        usuarioId,
        clienteId,
        estado,
        tipo,
      });
      res.json(result);
    } catch (error) {
      next(error);
    }
  };

  get = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.getUseCase.execute({
        id: Number(req.params.id),
        salonId: req.salonId!,
      });
      res.json(result);
    } catch (error) {
      next(error);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = { ...req.body };

      // `costoInsumosOverride` changes the commission base. The UI does not
      // expose it (the cost is read-only), so only privileged roles may send
      // it; a receptionist/manicurista request that includes it is sanitized.
      if (Array.isArray(body.serviciosItems) && !isPrivilegedRole(req.user?.rol)) {
        body.serviciosItems = body.serviciosItems.map((line: Record<string, unknown>) => {
          const sanitized = { ...line };
          delete sanitized.costoInsumosOverride;
          return sanitized;
        });
      }

      const result = await this.createUseCase.execute({
        ...body,
        salonId: req.salonId!,
      });
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  };

  anular = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.anularUseCase.execute({
        id: Number(req.params.id),
        salonId: req.salonId!,
      });
      res.status(200).json(null);
    } catch (error) {
      next(error);
    }
  };

  abonar = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.abonarUseCase.execute({
        salonId: req.salonId!,
        registroId: Number(req.params.id),
        monto: req.body.monto,
        metodoPago: req.body.metodoPago,
        referencia: req.body.referencia,
      });
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  };
}
