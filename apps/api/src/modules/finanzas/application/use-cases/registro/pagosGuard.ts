/**
 * Payment-vs-sale-total guard shared by the registro use cases.
 *
 * INVARIANT: the payments collected for a sale (at creation AND through later
 * abonos) may never exceed the sale's `valorFinal`. An excess is real money
 * persisted in `pagos_transaccion`: it inflates the caja arqueo and the
 * "Cobros del período" / P&L figures, while `calcularMontoPendiente` clamps the
 * debt at 0 and hides the overcharge. Anti-forgery: single point so both entry
 * points cannot drift apart.
 */

/** Rounding tolerance, in currency units (cents): float noise, not a discount. */
export const TOLERANCIA_REDONDEO_PAGOS = 0.01;

/** Sums payment amounts at cent precision (guards against 0.1 + 0.2 float drift). */
export function sumarPagos(pagos: Array<{ monto: number | string }> | undefined | null): number {
  const total = (pagos ?? []).reduce((sum, pago) => sum + Number(pago.monto), 0);
  return Number(total.toFixed(2));
}

/** True when `totalPagado` exceeds `valorFinal` beyond the rounding tolerance. */
export function pagosExcedenVenta(totalPagado: number, valorFinal: number): boolean {
  if (!Number.isFinite(totalPagado) || !Number.isFinite(valorFinal)) return false;
  const exceso = Number((totalPagado - valorFinal).toFixed(2));
  return exceso > TOLERANCIA_REDONDEO_PAGOS;
}

/** Spanish message returned to the client when the guard rejects the request. */
export function mensajePagosExcedenVenta(totalPagado: number, valorFinal: number): string {
  return `El total de los pagos (${totalPagado}) no puede superar el total de la venta (${valorFinal})`;
}
