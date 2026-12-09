---
name: salon-money-audit
description: "Trigger: ventas, registros, precios, descuentos, ajuste de valor, fiado, abonos, caja, arqueo, comisiones, Excel, P&L, reportes, finanzas. Audita que el dinero cuadre en TODO el sistema (API -> DB -> reportes) con entradas hostiles del cliente, no solo el camino feliz."
license: Apache-2.0
metadata:
  author: sistema-salon-belleza-gloss
  version: "1.0"
---

## Activation Contract

Aplicá este skill **antes de dar por terminado** cualquier cambio que toque:

- creación de ventas / registros (`CreateRegistroUseCase`, submit de Ventas o Registrar servicio)
- precios, descuentos, ajuste de valor total, propinas
- fiado, abonos, deudas, pagos, métodos de pago
- caja (abrir/cerrar/reabrir, arqueo, esperado)
- comisiones, insumos, COGS
- Excel, P&L, Resumen del día, ROI, cualquier reporte

Si el cambio no toca dinero, el skill no aplica.

## Regla central

**Los tests unitarios con fixtures correctos NO alcanzan.** Todo bug de dinero que llegó a producción pasó porque el fixture traía el dato bien. La auditoría prueba el flujo **real**: payload hostil -> API -> DB -> reporte.

## Invariantes (se verifican SIEMPRE)

1. **Total de venta = Σ líneas resueltas** (servicios + productos), calculado **server-side**. Un payload sin `totalProductos`/`totalServicios` debe persistir el total correcto.
2. **`valorFinal` = lo realmente cobrado**; `valorOriginal` = lista. `0 <= valorFinal <= valorOriginal`. Descuento/ajuste respetado.
3. **Comisión** se calcula sobre el **real** (`servNeto`), nunca sobre la lista.
4. **Reportes = real, no lista**: la suma de líneas del Excel/Movimientos debe igualar `valorFinal` (menos propina). El P&L usa neto.
5. **Caja = pagos** (no totales de venta). `montoRecaudado` = Σ pagos. Arqueo coherente con movimientos.
6. **Anti-falsificación**: todo monto que entra al total se recalcula o se rechaza. El cliente no puede inflar comisión ni inflar/achicar el total.
7. **Fiado**: `montoFiado` = `valorFinal` - pagos al momento (nunca > `valorFinal`, nunca negativo).
8. **Caja del día**: una venta exige caja ABIERTA del día comercial. Una caja huérfana de un día anterior bloquea apertura: reportar la fecha, no dejar al usuario trabado sin saber qué hacer.

## Procedimiento de auditoría

### 1. Preparar entorno local (nunca producción)

```bash
docker compose up -d                     # MySQL 3307, API, dashboard
cd apps/api && npx tsx src/server.ts     # o el contenedor, con código actual
```

- Caja: abrir la del día (`POST /api/salones/1/caja/abrir`). Si hay una huérfana, cerrarla con `cajaId`.
- Datos de prueba: activar/stockear productos, pero **anotar los valores originales** y revertirlos al final.

### 2. Ejecutar escenarios hostiles vía API (no solo UI)

Para cada escenario, guardar el **status HTTP + el body**.

| Escenario | Qué debe pasar |
|---|---|
| Venta sin `totalProductos` con productos | total incluye productos |
| Cliente manda `totalProductos` menor al real | server lo ignora |
| Cliente manda `totalProductos` mayor | no se infla el total |
| `montoTotal` (ajuste) menor a lista | `valorFinal` = ajuste, `precioAjustado` true |
| `montoTotal` mayor a lista | 400 |
| `montoTotal` negativo | 400 |
| Precio de línea `0` (cortesía) | se respeta el 0, no se reemplaza por catálogo |
| Cantidad N > 1 | total = precio × N, `duracionTotal` coherente |
| Muchas líneas (10+ productos) | total correcto, sin truncar |
| Venta fiada (sin pagos) | `montoFiado` = total, `montoPendiente` = total |
| Producto sin stock | 422 claro (nombre del producto) |
| Caja cerrada | 422 `CAJA_CERRADA` |
| Caja huérfana de otro día | 409/422 con la fecha visible |

### 3. Verificar en DB (no confiar en la respuesta del API)

```bash
docker exec posfinal-mysql mysql -uroot -pposfinal123 salon_saas -e "
SELECT id, totalServicios, totalProductos, valorOriginal, valorFinal, montoFiado, montoPendiente
FROM registros_servicio WHERE id = <nuevo>;"
```

Comparar: `totalServicios + totalProductos + propina` = `valorOriginal`; `valorFinal` coherente; `montoFiado + pagos` = `valorFinal`.

### 4. Verificar en el reporte (Excel / P&L)

```bash
curl -s "http://localhost:3001/api/salones/1/finanzas/exportar?desde=...&hasta=..." -H "Authorization: Bearer $T" -o /tmp/audit.xlsx
```

Descomprimir y parsear: la **Σ de `Subtotal (cobrado)`** en Movimientos debe igualar `valorFinal - propina`. Si no cuadra, es bug.

### 5. Cierre

- Borrar los registros de prueba y revertir stock/activos/fecha.
- Reportar: escenarios ejecutados, status, discrepancia encontrada, y qué invariante falló.
- Si un escenario falla, **no** se arregla "en el reporte" solamente: se corrige en el origen (server) y se agrega test que cubra ese payload hostil.

## Errores ya encontrados (regresión)

| Bug | Síntoma | Causa raíz |
|---|---|---|
| Productos gratis | `totalProductos = 0` con productos vendidos | el server confiaba en `input.totalProductos` |
| Precio de lista en reportes | Excel mostraba 80.000 cuando se cobró 60.000 | usaba `precioServicio` (lista) en vez de prorratear `valorFinal` |
| Ajuste ignorado | "Ajustar valor total" no cambiaba nada | el server descartaba `montoTotal` del cliente |
| Caja trabada | no deja vender ni abrir caja | caja huérfana ABIERTA de un día anterior |

Cada uno debe tener al menos un test que falle si se reintroduce.

## Anti-patrones a rechazar en revisión

- Test que gira `assert(totalProductos === 45000)` con el fixture pasando 45000: prueba el fixture, no el server.
- Test del Excel que solo verifica el header y no la identidad `Σ líneas === valorFinal`.
- "Funciona en la UI": la UI puede mandar un total que el server ignora silenciosamente.
- Verificar con la respuesta del POST: puede devolver 201 con datos mal persistidos; siempre confirmar en DB.
