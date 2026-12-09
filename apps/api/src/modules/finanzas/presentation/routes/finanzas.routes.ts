import { Router } from 'express';
import { container } from 'tsyringe';
import { RegistroController } from '../controllers/RegistroController';
import { GastoController } from '../controllers/GastoController';
import { DevolucionController } from '../controllers/DevolucionController';
import { LiquidacionController } from '../controllers/LiquidacionController';
import { ReporteController } from '../controllers/ReporteController';
import { CajaController } from '../controllers/CajaController';
import { CuentasController } from '../controllers/CuentasController';
import { validate } from '../../../../presentation/middleware/validate';
import { requireRole } from '../../../../presentation/middleware/requireRole';
import { PRIVILEGED_ROLES_LIST } from '../../../../presentation/middleware/privilegedRoles';
import { Rol } from '@pos-final/types';
import {
  createRegistroSchema,
  createGastoSchema,
  createDevolucionSchema,
  abrirCajaSchema,
  cerrarCajaSchema,
  abonarDeudaSchema,
  updateSaldoInicialCajaSchema,
} from '@pos-final/validation';

const router = Router({ mergeParams: true });

const registroController = container.resolve(RegistroController);
const gastoController = container.resolve(GastoController);
const devolucionController = container.resolve(DevolucionController);
const liquidacionController = container.resolve(LiquidacionController);
const reporteController = container.resolve(ReporteController);
const cajaController = container.resolve(CajaController);
const cuentasController = container.resolve(CuentasController);

// ── Registros ─────────────────────────────────────────────────

router.get('/registros', registroController.list);
router.post(
  '/registros',
  requireRole(Rol.SUPERADMIN, Rol.DUEÑA, Rol.ADMINISTRADOR, Rol.RECEPCIONISTA),
  validate(createRegistroSchema),
  registroController.create,
);
router.get('/registros/:id', registroController.get);
router.delete(
  '/registros/:id',
  requireRole(Rol.SUPERADMIN, Rol.DUEÑA, Rol.ADMINISTRADOR),
  registroController.anular,
);
// Abono a deuda (fiado): roles iguales a POST /registros
router.post(
  '/registros/:id/pagos',
  requireRole(Rol.SUPERADMIN, Rol.DUEÑA, Rol.ADMINISTRADOR, Rol.RECEPCIONISTA),
  validate(abonarDeudaSchema),
  registroController.abonar,
);

// ── Gastos ────────────────────────────────────────────────────

router.get('/gastos', requireRole(...PRIVILEGED_ROLES_LIST), gastoController.list);
router.post(
  '/gastos',
  requireRole(Rol.SUPERADMIN, Rol.DUEÑA, Rol.ADMINISTRADOR),
  validate(createGastoSchema),
  gastoController.create,
);
router.delete(
  '/gastos/:id',
  requireRole(Rol.SUPERADMIN, Rol.DUEÑA, Rol.ADMINISTRADOR),
  gastoController.delete,
);

// ── Devoluciones ──────────────────────────────────────────────

router.get('/devoluciones', requireRole(...PRIVILEGED_ROLES_LIST), devolucionController.list);
router.post(
  '/devoluciones',
  requireRole(Rol.SUPERADMIN, Rol.DUEÑA, Rol.ADMINISTRADOR, Rol.RECEPCIONISTA),
  validate(createDevolucionSchema),
  devolucionController.create,
);

// ── Liquidación / Nómina ──────────────────────────────────────

router.get(
  '/finanzas/nomina',
  requireRole(Rol.SUPERADMIN, Rol.DUEÑA, Rol.ADMINISTRADOR, Rol.CONTADOR),
  liquidacionController.nominaPendiente,
);
router.post(
  '/finanzas/nomina/liquidar',
  requireRole(Rol.SUPERADMIN, Rol.DUEÑA, Rol.ADMINISTRADOR),
  liquidacionController.liquidarEmpleada,
);
router.get(
  '/finanzas/nomina/historial',
  requireRole(Rol.SUPERADMIN, Rol.DUEÑA, Rol.ADMINISTRADOR, Rol.CONTADOR),
  liquidacionController.historial,
);

// ── Cuentas por cobrar / pagar (read-only, deuda sensible) ────

router.get(
  '/finanzas/cuentas/cobrar',
  requireRole(Rol.SUPERADMIN, Rol.DUEÑA, Rol.ADMINISTRADOR, Rol.CONTADOR),
  cuentasController.cobrar,
);
router.get(
  '/finanzas/cuentas/pagar',
  requireRole(Rol.SUPERADMIN, Rol.DUEÑA, Rol.ADMINISTRADOR, Rol.CONTADOR),
  cuentasController.pagar,
);

// ── Reportes ───────────────────────────────────────────────────

router.get('/finanzas/resumen', reporteController.resumenDia);
router.get('/finanzas/roi', reporteController.roiMensual);
// Reportes/P&L y exportación son solo para roles privilegiados (decisión owner).
router.get(
  '/finanzas/pyl',
  requireRole(...PRIVILEGED_ROLES_LIST),
  reporteController.pyl,
);
router.get(
  '/finanzas/mensual',
  requireRole(Rol.SUPERADMIN, Rol.DUEÑA, Rol.ADMINISTRADOR, Rol.CONTADOR),
  reporteController.resumenMensual,
);
router.get(
  '/finanzas/exportar',
  requireRole(...PRIVILEGED_ROLES_LIST),
  reporteController.exportar,
);
router.get('/finanzas/turno/:id', reporteController.cierreTurno);

// ── Caja (apertura / cierre / arqueo) ─────────────────────────

router.post(
  '/caja/abrir',
  requireRole(Rol.SUPERADMIN, Rol.DUEÑA, Rol.ADMINISTRADOR),
  validate(abrirCajaSchema),
  cajaController.abrir,
);
router.post(
  '/caja/cerrar',
  requireRole(Rol.SUPERADMIN, Rol.DUEÑA, Rol.ADMINISTRADOR),
  validate(cerrarCajaSchema),
  cajaController.cerrar,
);
router.post(
  '/caja/reabrir',
  requireRole(Rol.SUPERADMIN, Rol.DUEÑA, Rol.ADMINISTRADOR),
  cajaController.reabrir,
);
router.get(
  '/caja/actual',
  requireRole(Rol.SUPERADMIN, Rol.DUEÑA, Rol.ADMINISTRADOR),
  cajaController.actual,
);
router.get(
  '/caja/actual/esperado',
  requireRole(Rol.SUPERADMIN, Rol.DUEÑA, Rol.ADMINISTRADOR),
  cajaController.actualEsperado,
);
router.get(
  '/caja/cierres',
  requireRole(Rol.SUPERADMIN, Rol.DUEÑA, Rol.ADMINISTRADOR),
  cajaController.cierres,
);
// Saldo inicial de caja (capital de apertura pre-sistema) + posición informativa.
// Lectura: roles que ya ven caja. Escritura: SOLO DUEÑA/SUPERADMIN (decisión owner).
router.get(
  '/caja/saldo-inicial',
  requireRole(Rol.SUPERADMIN, Rol.DUEÑA, Rol.ADMINISTRADOR),
  cajaController.saldoInicial,
);
router.put(
  '/caja/saldo-inicial',
  requireRole(Rol.SUPERADMIN, Rol.DUEÑA),
  validate(updateSaldoInicialCajaSchema),
  cajaController.actualizarSaldoInicial,
);
// Detalle read-only de un cierre (historial): incluye CONTADOR — no modifica nada
router.get(
  '/caja/:id/cierre',
  requireRole(Rol.SUPERADMIN, Rol.DUEÑA, Rol.ADMINISTRADOR, Rol.CONTADOR),
  cajaController.detalleCierre,
);

export { router as finanzasRouter };
