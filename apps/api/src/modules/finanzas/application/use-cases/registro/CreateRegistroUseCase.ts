import { injectable, inject } from 'tsyringe';
import type { QueryRunner } from 'typeorm';
import type { CreateRegistroInput, DescuentoAlcance } from '@pos-final/validation';
import { MetodoPago } from '../../../../../infrastructure/persistence/entities/PagoTransaccionEntity';
import { AppDataSource } from '../../../../../shared/database';
import { ClienteEntity } from '../../../../../infrastructure/persistence/entities/ClienteEntity';
import { RegistroProductoEntity } from '../../../../../infrastructure/persistence/entities/RegistroProductoEntity';
import { RegistroServicioItemEntity } from '../../../../../infrastructure/persistence/entities/RegistroServicioItemEntity';
import type { IRegistroServicioRepository } from '../../../domain/ports/IRegistroServicioRepository';
import type { IPagoTransaccionRepository } from '../../../domain/ports/IPagoTransaccionRepository';
import type { IDivisionRegistroRepository } from '../../../domain/ports/IDivisionRegistroRepository';
import type { IClienteRepository } from '../../../../personas/domain/ports/IClienteRepository';
import type { IUsuarioRepository } from '../../../../personas/domain/ports/IUsuarioRepository';
import type { IProductoRepository } from '../../../../catalogo/domain/ports/IProductoRepository';
import type { ProductoEntity } from '../../../../../infrastructure/persistence/entities/ProductoEntity';
import type { IServicioRepository } from '../../../../catalogo/domain/ports/IServicioRepository';
import { ComisionService } from '../../services/ComisionService';
import { CostoInsumoService } from '../../services/CostoInsumoService';
import { verificarCajaAbierta } from '../../services/verificarCajaAbierta';
import type { ICajaRepository } from '../../../domain/ports/ICajaRepository';
import type { RegistroServicioDTO } from '../../dtos/RegistroServicioDTO';
import { registroServicioToDTO } from '../../dtos/RegistroServicioDTO';
import { getColombiaDateString } from '../../../../../shared/colombia-date';
import {
  mensajePagosExcedenVenta,
  pagosExcedenVenta,
  sumarPagos,
} from './pagosGuard';
import {
  NotFoundError,
  UnprocessableEntityError,
  ValidationError,
} from '../../../../../shared/errors';

/**
 * Input extendido: además del payload validado por HTTP, permite fijar
 * `citaId` cuando el registro se crea dentro del flujo atómico de completar
 * cita (nunca llega por HTTP — lo inyecta el use case dueño de la transacción).
 */
export type CreateRegistroInputConCita = CreateRegistroInput & { citaId?: number | null };

/** A service line resolved against the catalog with its server-derived per-unit cost. */
interface LineaServicioResuelta {
  servicioId: number;
  nombreServicio: string;
  precioServicio: number;
  cantidad: number;
  costoUnitario: number;
  gramosUsados: number | null;
  precioPorGramo: number | null;
}

/**
 * A product line resolved against the catalog. Resolved once per line so the
 * server-derived product total and the persisted `registro_productos` rows can
 * never disagree (the same resolution feeds both).
 */
interface LineaProductoResuelta {
  productoId: number;
  producto: ProductoEntity;
  cantidad: number;
  precioVentaUnitario: number;
  subtotal: number;
}

@injectable()
export class CreateRegistroUseCase {
  constructor(
    @inject('IRegistroServicioRepository') private readonly registroRepo: IRegistroServicioRepository,
    @inject('IPagoTransaccionRepository') private readonly pagoRepo: IPagoTransaccionRepository,
    @inject('IDivisionRegistroRepository') private readonly divisionRepo: IDivisionRegistroRepository,
    @inject('IClienteRepository') private readonly clienteRepo: IClienteRepository,
    @inject('IPersonasUsuarioRepository') private readonly usuarioRepo: IUsuarioRepository,
    @inject(ComisionService) private readonly comisionService: ComisionService,
    @inject('IProductoRepository') private readonly productoRepo: IProductoRepository,
    @inject('ICajaRepository') private readonly cajaRepo: ICajaRepository,
    @inject('IServicioRepository') private readonly servicioRepo: IServicioRepository,
    @inject(CostoInsumoService) private readonly costoInsumoService: CostoInsumoService,
  ) {}

  async execute(
    input: CreateRegistroInputConCita,
    queryRunner?: QueryRunner,
  ): Promise<RegistroServicioDTO> {
    // ── 0. Regla de oro: no se vende sin caja abierta ──────────
    // La caja se resuelve por la FECHA DE NEGOCIO del payload: fechaHora
    // explícito (backfill) → caja de esa fecha; ausente → hoy (default ahora).
    const fechaHora = input.fechaHora ? new Date(input.fechaHora) : new Date();
    const fecha = getColombiaDateString(fechaHora);
    const caja = await verificarCajaAbierta(this.cajaRepo, input.salonId, fecha);

    // ── 1. Validate cliente exists ────────────────────────────
    const cliente = await this.clienteRepo.findBySalonAndId(input.salonId, input.clienteId);
    if (!cliente) {
      throw new NotFoundError('Cliente no encontrado');
    }

    // ── 2. Validate usuario (employee) exists ─────────────────
    const usuario = await this.usuarioRepo.findBySalonAndId(input.salonId, input.usuarioId);
    if (!usuario) {
      throw new NotFoundError('Usuario no encontrado');
    }

    // ── 3. Get employee's commission percentage ───────────────
    const porcentaje = Number(usuario.porcentajeComisionServicio);

    // ── 4. Resolve service lines (server-authoritative cost) ──
    // The catalog is the single source of truth: `POR_GRAMO` → grams × price
    // (client cost ignored); `FIJO` → catalog fixed cost. Quantity expands each
    // line into N per-unit rows further below.
    const lineasResueltas: LineaServicioResuelta[] = [];
    for (const si of input.serviciosItems ?? []) {
      const servicio = await this.servicioRepo.findBySalonAndId(input.salonId, si.servicioId);
      const cantidad = si.cantidad ?? 1;

      if (servicio?.tipoCostoInsumo === 'POR_GRAMO') {
        const gramosUsados = Number(si.gramosUsados ?? 0);
        if (gramosUsados <= 0) {
          // Semantic validation (spec): a POR_GRAMO line without grams is a 422.
          // Runs before any write → nothing is persisted.
          throw new UnprocessableEntityError(
            `Los gramos usados son obligatorios para el servicio ${si.nombreServicio}`,
          );
        }
        const precioPorGramo = Number(servicio.precioPorGramo ?? 0);
        lineasResueltas.push({
          servicioId: si.servicioId,
          nombreServicio: si.nombreServicio,
          precioServicio: si.precioServicio,
          cantidad,
          costoUnitario: this.costoInsumoService.calcularCostoLinea({
            tipoCostoInsumo: 'POR_GRAMO',
            gramosUsados,
            precioPorGramo,
            costoInsumosOverride: si.costoInsumosOverride,
          }),
          gramosUsados,
          precioPorGramo,
        });
        continue;
      }

      // FIJO — or an unknown catalog service (legacy: keep the client cost).
      const costoUnitario = this.costoInsumoService.calcularCostoLinea({
        tipoCostoInsumo: 'FIJO',
        costoBaseInsumos:
          servicio != null ? Number(servicio.costoBaseInsumos ?? 0) : si.costoBaseInsumos ?? 0,
        costoInsumosOverride: si.costoInsumosOverride,
      });
      lineasResueltas.push({
        servicioId: si.servicioId,
        nombreServicio: si.nombreServicio,
        precioServicio: si.precioServicio,
        cantidad,
        costoUnitario,
        gramosUsados: null,
        precioPorGramo: null,
      });
    }

    // Insumo de la venta (respeta el editado del usuario) → base de la comisión y del reparto.
    const totalCostoBaseInsumos = lineasResueltas.reduce(
      (sum, l) => sum + l.costoUnitario * l.cantidad,
      0,
    );

    // Server-authoritative income: Σ(precio × cantidad) when lines exist;
    // otherwise keep the payload value (legacy registros without items).
    const totalServiciosEfectivo =
      lineasResueltas.length > 0
        ? lineasResueltas.reduce((sum, l) => sum + l.precioServicio * l.cantidad, 0)
        : Number(input.totalServicios);

    // ── Resolve product lines (server-authoritative resale price) ──
    // Each product line is resolved ONCE, before the transaction: the same
    // resolution feeds the product total and the persisted rows, so the money
    // and the stored lines can never disagree. A line whose product is not in
    // the catalog is skipped exactly like the persistence loop does.
    const lineasProductoResueltas: LineaProductoResuelta[] = [];
    for (const pv of input.productosVendidos ?? []) {
      const producto = await this.productoRepo.findBySalonAndId(input.salonId, pv.productoId);
      if (!producto) continue;

      // Precio editado por el usuario si viene; si no, el del catálogo.
      // `??` (no `||`) para respetar un 0 legítimo (cortesía/regalo).
      const precioVentaUnitario = Number(pv.precioVenta ?? producto.precioVenta);
      const cantidad = pv.cantidad ?? 1;
      lineasProductoResueltas.push({
        productoId: pv.productoId,
        producto,
        cantidad,
        precioVentaUnitario,
        subtotal: precioVentaUnitario * cantidad,
      });
    }

    // Server-authoritative product income: Σ(precio × cantidad) from the resolved
    // lines whenever the payload carries product lines (a client-supplied total is
    // ignored, same anti-forgery rule as services). Only a legacy registro without
    // product lines keeps the payload value.
    const totalProductosBruto =
      (input.productosVendidos?.length ?? 0) > 0
        ? lineasProductoResueltas.reduce((sum, l) => sum + l.subtotal, 0)
        : Number(input.totalProductos ?? 0);
    const propina = Number(input.propina ?? 0);

    const montoTotal = this.comisionService.calcularMontoTotal(
      totalServiciosEfectivo,
      totalProductosBruto,
      propina,
    );

    // ── 4a. Descuento % con ALCANCE (fuente de verdad) ────────
    // Un único % aplicado a SERVICIOS / PRODUCTOS / AMBOS. El precio se ajusta
    // por línea (E1) + este %; el valor final se deriva server-side. El override
    // opcional de "Ajustar valor total" se resuelve en 4a-bis.
    const porcentajeDescuento = Number(input.porcentajeDescuento ?? 0);
    const descuentoAlcance: DescuentoAlcance = input.descuentoAlcance ?? 'AMBOS';
    const pctServ =
      descuentoAlcance === 'SERVICIOS' || descuentoAlcance === 'AMBOS'
        ? porcentajeDescuento
        : 0;
    const pctProd =
      descuentoAlcance === 'PRODUCTOS' || descuentoAlcance === 'AMBOS'
        ? porcentajeDescuento
        : 0;

    let servNeto = Math.round(totalServiciosEfectivo * (1 - pctServ / 100));
    const prodNeto = Math.round(totalProductosBruto * (1 - pctProd / 100));
    const valorOriginal = montoTotal; // total bruto pre-descuento (incluye propina)
    let valorFinal = Number((servNeto + prodNeto + propina).toFixed(2));
    let precioAjustado = pctServ > 0 || pctProd > 0;
    let porcentajeDescuentoPersistido = porcentajeDescuento;
    let descuentoAlcancePersistido: DescuentoAlcance = descuentoAlcance;

    // ── 4a-bis. Total ajustado por el cliente ("Ajustar valor total") ──
    // The POS always posts its computed `montoTotal`; only a value that differs
    // from the %-derived total is an actual override (an equal amount must not
    // reallocate a scoped discount). When supplied:
    //   - never above the list total, never below 0 nor below the tip;
    //   - `valorFinal` is the client amount, `valorOriginal` stays the list;
    //   - the discount is allocated proportionally to services/products and a
    //     matching %/scope is persisted so caja/P&L (`calculo-registro`) reconcile;
    //   - the commission base is the ACTUAL net services amount, not the list.
    const totalSolicitadoCrudo =
      input.montoTotal != null ? Number(input.montoTotal) : null;
    if (
      totalSolicitadoCrudo != null &&
      (!Number.isFinite(totalSolicitadoCrudo) || totalSolicitadoCrudo < 0)
    ) {
      throw new ValidationError('El total ajustado debe ser un número mayor o igual a 0');
    }
    const totalSolicitado =
      totalSolicitadoCrudo != null ? Number(totalSolicitadoCrudo.toFixed(2)) : null;

    if (totalSolicitado != null && totalSolicitado > montoTotal) {
      throw new ValidationError('El total ajustado no puede superar el valor de la venta');
    }
    if (totalSolicitado != null && totalSolicitado < propina) {
      throw new ValidationError('El total ajustado no puede ser menor que la propina');
    }

    const esOverride =
      totalSolicitado != null && Math.abs(totalSolicitado - valorFinal) > 0.005;
    if (esOverride) {
      const netoReal = Number((totalSolicitado - propina).toFixed(2));
      const baseBrutaServProd = totalServiciosEfectivo + totalProductosBruto;
      const proporcion =
        baseBrutaServProd > 0 ? netoReal / baseBrutaServProd : 1;

      servNeto = Math.round(totalServiciosEfectivo * proporcion);
      valorFinal = totalSolicitado;
      precioAjustado = true;
      descuentoAlcancePersistido = 'AMBOS';
      porcentajeDescuentoPersistido =
        baseBrutaServProd > 0
          ? Number(
              Math.min(
                100,
                Math.max(0, (1 - netoReal / baseBrutaServProd) * 100),
              ).toFixed(2),
            )
          : 0;
    }

    // ── 4b. Comisión sobre servicios NETOS ───────────────────
    // La comisión se calcula sobre lo que el cliente pagó por SERVICIOS (post
    // descuento de alcance). Los productos NUNCA entran en la base de comisión.
    const comisionCalculada = this.comisionService.calcularComision(
      servNeto,
      porcentaje,
      totalCostoBaseInsumos,
    );

    // ── 4c. Payment guard (anti-forgery) ─────────────────────
    // A sale can never collect MORE than its own `valorFinal`: the excess is
    // persisted as real money (`pagos_transaccion`) and inflates the caja arqueo
    // and "Cobros del período" / P&L ("Cobrado"), while `calcularMontoPendiente`
    // clamps the debt to 0 and hides the overcharge. Runs after `valorFinal` is
    // final (client override included) and before any write, so a rejection
    // persists nothing.
    // NOTE: a `monto` of 0 is how the POS encodes "nothing charged" (full fiado),
    // so only negative/non-finite amounts are rejected here (the HTTP schema
    // already bounds them at >= 0).
    const pagos = input.pagos ?? [];
    for (const pago of pagos) {
      const montoPago = Number(pago.monto);
      if (!Number.isFinite(montoPago) || montoPago < 0) {
        throw new ValidationError('El monto de cada pago debe ser mayor o igual a 0');
      }
    }
    const totalPagado = sumarPagos(pagos);
    if (pagosExcedenVenta(totalPagado, valorFinal)) {
      throw new ValidationError(mensajePagosExcedenVenta(totalPagado, valorFinal));
    }

    // montoPendiente se computa sobre el valor REAL cobrado (valorFinal, ya
    // ajustado por descuento), excluyendo la propina — misma semántica que la
    // comisión. Con el bruto pre-descuento el cliente que paga el total
    // descontado quedaría debiendo el descuento (deuda falsa).
    const montoPendiente = this.comisionService.calcularMontoPendiente(
      valorFinal,
      propina,
      totalPagado,
    );

    // ── 5. Transaction ────────────────────────────────────────
    // Si el caller ya abrió una transacción (qr), la usamos y NO tocamos el
    // ciclo de vida (commit/rollback/release) — el dueño es el caller.
    // Sin qr → comportamiento legacy: transacción propia.
    const ownTx = !queryRunner;
    const qr = queryRunner ?? AppDataSource.createQueryRunner();
    if (ownTx) {
      await qr.connect();
      await qr.startTransaction();
    }

    try {
      // ── 6. Create RegistroServicio ──────────────────────────
      // Calculate total product quantity sold
      const cantidadProductosVendidos = input.productosVendidos?.reduce(
        (sum, pv) => sum + (pv.cantidad ?? 1), 0
      ) ?? 0;

      const registro = await this.registroRepo.create(
        {
          salonId: input.salonId,
          clienteId: input.clienteId,
          usuarioId: input.usuarioId,
          cajaId: caja.id,
          citaId: input.citaId ?? null,
          totalServicios: totalServiciosEfectivo,
          totalProductos: totalProductosBruto,
          cantidadProductosVendidos,
          montoTotal,
          propina,
          comisionCalculada,
          esRetoque: input.esRetoque ?? false,
          descripcionServicio: input.descripcionServicio,
          montoPendiente,
          // Immutable snapshot of the fiado generated by this sale. `montoPendiente`
          // mutates when the debt is collected; this keeps the original amount so
          // the daily summary can reconcile "fiado vs cobrado" for past days.
          montoFiado: montoPendiente,
          notas: input.notas,
          registradoPorId: input.registradoPorId,
          // Fecha de negocio (backfill): se persiste SIEMPRE (default = ahora)
          fechaHora,
          // Price adjustment fields (server-derived, including client total override)
          precioAjustado,
          porcentajeDescuento: porcentajeDescuentoPersistido,
          descuentoAlcance: descuentoAlcancePersistido,
          valorOriginal,
          valorFinal,
        },
        qr,
      );

      // ── 7. Create PagoTransaccion rows ──────────────────────
      // Cada pago persiste la caja del registro (fecha de negocio): el arqueo
      // cuenta el dinero por pago.cajaId. Los abonos posteriores usarán la caja
      // del día en que se reciben (AbonarDeudaUseCase).
      if (input.pagos && input.pagos.length > 0) {
        const pagosData = input.pagos.map((p) => ({
          registroServicioId: registro.id,
          monto: p.monto,
          metodoPago: p.metodoPago as MetodoPago,
          referencia: p.referencia,
          cajaId: caja.id,
        }));
        await this.pagoRepo.bulkCreate(pagosData, qr);
      }

      // ── 8. Create DivisionRegistro rows ─────────────────────
      if (input.divisiones && input.divisiones.length > 0) {
        for (const div of input.divisiones) {
          await this.divisionRepo.create(
            {
              registroServicioId: registro.id,
              usuarioId: div.usuarioId,
              porcentajeParticipacion: div.porcentaje,
              comisionCorrespondiente: div.monto,
            },
            qr,
          );
        }
      }

      // ── 9. Update Cliente stats within the same transaction ─
      await qr.manager.getRepository(ClienteEntity).update(cliente.id, {
        ultimaVisita: new Date(),
        totalServicios: Number(cliente.totalServicios ?? 0) + 1,
        deudaTotal: Number(Number(cliente.deudaTotal ?? 0) + montoPendiente),
      });

      // ── 10. Save product lines & decrement stock ─────────────
      // Uses the lines already resolved before the transaction: the persisted
      // rows are exactly the ones that fed `totalProductosBruto`.
      if (lineasProductoResueltas.length > 0) {
        for (const linea of lineasProductoResueltas) {
          const registroProducto = qr.manager
            .getRepository(RegistroProductoEntity)
            .create({
              registroServicioId: registro.id,
              productoId: linea.productoId,
              cantidad: linea.cantidad,
              precioVentaUnitario: linea.precioVentaUnitario,
              // COGS snapshot: freeze the catalog purchase cost at sale time so a
              // later price change cannot rewrite historical profit.
              costoUnitario: Number(linea.producto.precioCompra ?? 0),
              subtotal: linea.subtotal,
            });
          await qr.manager
            .getRepository(RegistroProductoEntity)
            .save(registroProducto);

          // Decrement stock within the same transaction.
          // decrementStock devuelve null si el stock es insuficiente → la
          // venta se rechaza con 422 y el error dentro de la transacción
          // hace rollback (no queda nada persistido a medias).
          const stockActualizado = await this.productoRepo.decrementStock(
            linea.productoId,
            linea.cantidad,
            qr,
          );
          if (!stockActualizado) {
            throw new UnprocessableEntityError(
              `Stock insuficiente para el producto ${linea.producto.nombre}`,
            );
          }
        }
      }

      // ── 11. Persist servicio items (one row per unit) ───────
      // Each line with `cantidad=N` expands into N identical per-unit rows; the
      // gram/cost snapshot is per unit (spec decision #1).
      if (lineasResueltas.length > 0) {
        const servicioItemRepo = qr.manager.getRepository(RegistroServicioItemEntity);
        for (const linea of lineasResueltas) {
          for (let unidad = 0; unidad < linea.cantidad; unidad++) {
            const item = servicioItemRepo.create({
              registroServicioId: registro.id,
              servicioId: linea.servicioId,
              nombreServicio: linea.nombreServicio,
              precioServicio: linea.precioServicio,
              costoBaseInsumos: linea.costoUnitario,
              gramosUsados: linea.gramosUsados,
              precioPorGramo: linea.precioPorGramo,
            });
            await servicioItemRepo.save(item);
          }
        }
      }

      if (ownTx) {
        await qr.commitTransaction();

        // Re-fetch with relations for the DTO (post-commit, repo default)
        const saved = await this.registroRepo.findById(registro.id);
        return registroServicioToDTO(saved!);
      }

      // Modo compartido: el caller es dueño del commit y del re-fetch.
      // Devolvemos el DTO desde la entidad recién persistida (id + escalares).
      return registroServicioToDTO(registro);
    } catch (error) {
      if (ownTx) {
        await qr.rollbackTransaction();
      }
      throw error;
    } finally {
      if (ownTx) {
        await qr.release();
      }
    }
  }
}
