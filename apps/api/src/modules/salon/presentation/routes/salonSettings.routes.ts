import { Router } from 'express';
import { container } from 'tsyringe';
import { SalonSettingsController } from '../controllers/SalonSettingsController';
import { tenantGuard } from '../../../../presentation/middleware/tenantGuard';
import { requireRole } from '../../../../presentation/middleware/requireRole';
import { validate } from '../../../../presentation/middleware/validate';
import { updateSalonSettingsSchema } from '@pos-final/validation';
import { Rol } from '@pos-final/types';

const router = Router({ mergeParams: true });
const controller = container.resolve(SalonSettingsController);

// Salon owner/admin edits branding + business data. The URL salon is
// authoritative and tenantGuard already rejects a mismatch (403).
router.put(
  '/configuracion',
  tenantGuard,
  requireRole(Rol.SUPERADMIN, Rol.DUEÑA, Rol.ADMINISTRADOR),
  validate(updateSalonSettingsSchema),
  controller.update,
);

export { router as salonSettingsRouter };
