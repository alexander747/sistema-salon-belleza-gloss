# AGENTS.md — POS Final

Monorepo for a salon SaaS management system. Hexagonal architecture (Clean Architecture) on the backend, React+Vite on the frontend.

> **Retomando el proyecto (otra PC / otra sesión):** leé [`docs/TRASPASO.md`](docs/TRASPASO.md) — estado actual, dónde quedamos, deploy, cómo restaurar la memoria de Engram desde `docs/engram/`, y checklist de puesta en marcha. Última actualización: 2026-10-02.

## Quick start

```bash
nvm use 22                    # .nvmrc says 20, but v22 is the installed LTS
docker compose up -d           # MySQL on 3307, n8n on 5678
cd apps/api && npx tsx src/infrastructure/persistence/seed.ts  # must run first
bash start.sh                  # or start each service manually
```

**Services:**
| Service | Port | Command |
|---------|------|---------|
| API | 3001 | `cd apps/api && npx tsx src/server.ts` |
| Dashboard | 5174 | `cd apps/pos-dashboard && npx vite --port 5174 --host` |
| Superadmin | 5173 | `cd apps/superadmin && npx vite --port 5173 --host` |

**Test credentials:** `duena@test.com` / `duena123` (dashboard), `eder@gmail.com` / `Eder123` (superadmin).

## Architecture

```
apps/
  api/               Express + TypeORM + tsyringe (hexagonal: modules/{domain,application,infrastructure,presentation})
  pos-dashboard/     React + Vite + framer-motion (salon owner dashboard)
  superadmin/        React + Vite (cross-tenant admin)
packages/
  types/             Shared TypeScript interfaces
  validation/        Zod schemas for API payloads
  ui/                Shared React components (Layout, Button, Card, Skeleton, etc.)
  config/            Shared config
```

The API uses **tsyringe** for DI (`container.ts`). Modules follow: `domain/ports/` → interfaces, `infrastructure/persistence/` → TypeORM repos, `application/use-cases/` → business logic, `presentation/controllers/` + `routes/` → HTTP layer.

## Critical gotchas

### ESM import hoisting breaks dotenv
`import` declarations are hoisted above code. If a module reads `process.env` at the top level (like `new DataSource({ port: process.env.DB_PORT })`), `dotenv.config()` runs **after** that import resolves. **Always use dynamic imports** after `dotenv.config()` in entrypoints (`server.ts`, `seed.ts`).

```ts
// ❌ dotenv runs too late
import 'dotenv/config';
import { AppDataSource } from './shared/database';

// ✅ dynamic import after dotenv
import dotenv from 'dotenv';
dotenv.config({ path: '...' });
const { AppDataSource } = await import('./shared/database');
```

### Validation package needs rebuild
`packages/validation/` has a `dist/` directory. The API imports from `dist/`, NOT the `.ts` source. After any schema change:
```bash
cd packages/validation && npx tsc
```
Then restart the API.

### API field naming mismatches
The API DTOs use flat IDs and specific field names. Frontend interfaces often expect different shapes. **Always read the backend DTO** before assuming frontend fields:

| Frontend expects | API returns |
|-----------------|-------------|
| `precio` | `precioBase` (services) |
| `fecha` + `horaInicio` | `fechaHora` (single ISO string) |
| `cliente: { nombre }` | `clienteId: number` |
| `empleada: { nombre }` | `usuarioId: number` |
| `total` | `montoTotal` |
| `metodoPago` | `pagos[0].metodoPago` |
| `duracionTotal` | `duracionTotalMinutos` |

**Fix:** Add a transformation layer in `fetchCitas`/`fetchData` that maps API fields to frontend interfaces.

### Timezone trap
Never construct ISO dates with string concatenation + `Z`:
```ts
// ❌ "08:00.000Z" = 08:00 UTC ≠ 08:00 local
fechaHora: `${fecha}T${horaInicio}:00.000Z`

// ✅ Browser converts local time to correct UTC
fechaHora: new Date(`${fecha}T${horaInicio}:00`).toISOString()
```

### Horarios comerciales (business hours)
The salon has **no working hours by default** — all days are closed. Configure them via `PUT /salones/:id/agenda/horarios` or slots will always be empty.

### Slots API
- Endpoint: `GET /salones/:id/agenda/disponibilidad/slots?fecha=&usuarioId=&duracionMinutos=`
- Returns `[{hora: "08:00", disponible: true}]`, **not** `string[]`
- The `duracionMinutos` param is mandatory; `serviciosIds` is NOT a valid param

### Agenda status flow
Valid estados: `PENDIENTE` → `CONFIRMADA` → `COMPLETADA`. There is **no** `EN_PROGRESO` state. The API validation schema only accepts: `CONFIRMADA, CANCELADA, COMPLETADA, NO_LLEGO`.

### Pagination
Use `apps/api/src/shared/pagination.ts` — `PaginatedResult<T>` with `paginate()`. Query params: `page` (default 1), `limit` (default 0 = all). Frontend uses 12 per page. Already implemented for: registros, gastos, devoluciones.

### DB_PORT is 3307
MySQL is exposed on port **3307** (not the default 3306). The `.env` in `apps/api/` must match.

### Costo de insumos: modo FIJO vs POR_GRAMO
A service has `tipoCostoInsumo` (`FIJO` | `POR_GRAMO`) plus `precioPorGramo`. For `POR_GRAMO`, the real supply cost is `gramosUsados × precioPorGramo` (or `precioPorGramo` from the catalog at sale time) and is derived **server-side from the catalog** — any client-supplied `costoBaseInsumos` on a `POR_GRAMO` line is **ignored** (anti-forgery: prevents shrinking the commission base). Commission stays `max(0, totalServicios − Σ costo real) × porcentaje`. The cost logic lives in `CostoInsumoService` (single point) and feeds `ComisionService`, `PyLMensualUseCase`, `ResumenDiaUseCase` and `FinanzasPage`.

### Service quantity in a sale/cita
`serviciosItems` accepts `cantidad` (int ≥ 1, default 1). A line with `cantidad = N` expands to N per-unit item rows server-side, and `totalServicios = Σ(precio × cantidad)`. In citas, `duracionTotalMinutos = Σ(duracionMinutos × cantidad)` (affects overlap/availability math).

### `citas_servicios` column names (naming trap)
The live table is `citas_servicios(citasId, serviciosId, cantidad)` — TypeORM `synchronize` naming. The names `citaId`/`servicioId` in `InitialSchema` are **STALE and were never applied**: production runs with `DB_SYNCHRONIZE=true` and does not run migrations. Any new entity or `ALTER` must use `citasId`/`serviciosId`, and migrations must be additive (`ADD COLUMN ... DEFAULT`), never a rename/recreate.

### API response envelope (standard)
Every JSON response from the app routes goes through `apps/api/src/presentation/middleware/apiEnvelope.ts`:

```json
{ "success": true, "message": "Cliente creado correctamente.", "data": { ... }, "pagination": null }
```

- Errors always include `success:false`, `message`, `data:null`, `pagination:null` and a legacy `error:{code,message,details}` for old call sites.
- `data` is the clean payload: an object for a single resource, an **array** for a list. `pagination` carries the list metadata separately (including for the legacy `{ ok, data:{ data, meta } }` shape).
- The frontend unwraps the envelope and reconstructs the legacy `{ data, meta }` shape for list call sites, so pages did not need to change.
- Use `res.locals.apiMessage = '...'` in a controller to override the inferred message.
- `/api/n8n` and `/api/salud` are intentionally **not** enveloped (external/machine clients). n8n errors keep the legacy `{ ok:false, error }` shape.
- The frontend unwraps the envelope in `apps/pos-dashboard/src/services/api.ts` and `apps/superadmin/src/services/api.ts`, so `response.data` keeps the old shape.

### Frontend feedback (loading + toast)
- Every non-GET request starts the global top loading bar (`utils/loadingBus.ts` + `GlobalLoadingBar`).
- Every mutation success shows the backend `message` in a global toast; every failed request shows the backend error `message`.
- To skip the toast for a request handled inline, pass `{ skipToast: true }` (e.g. login).
- Success messages are generated by method + path in `apiEnvelope.ts`; add a case there if a new action needs a better message.

### CRUD tables (single system)
Use `DataTable` from `@pos-final/ui` for every list/CRUD page. It renders a semantic table on desktop and cards on mobile, with shared loading/empty/error states, pagination footer and row actions.

```tsx
<DataTable<T>
  ariaLabel="Clientes"
  columns={columns} // { key, header, render, align?, mobileLabel?, mobileHidden?, isTitle? }
  rows={rows}
  getRowId={(row) => row.id}
  loading={loading}
  error={...}
  empty={...}
  actions={{ header: 'Acciones', render: (row) => <DataTableActionButton ... /> }}
  footer={<PaginationBar ... />}
/>
```

Use `StatusBadge` for states and `DataTableActionButton` for row actions; do not hand-roll another table/grid.

### Brand palette (60/30/10) and light theme
- `colorDominante` = **60%** page backdrop tint, `colorSecundario` = **30%** surfaces/secondary details, `colorPrimario` = **10%** accent (buttons, active nav, prices).
- `ThemeContext` auto-darkens the accent until it reaches WCAG AA against the light background. A white brand color becomes a readable gray; the saved hex is not changed.
- The MUI `AppBar` must set `color: 'text.primary'`; otherwise it inherits the primary contrast color (white) over the light background and the page titles disappear.
- `/auth/me` must return `numeroWhatsApp`, `horasCancelacion` and `colorDominante`; otherwise Ajustes reloads empty/default values even though the save worked.
- Palette presets live in `apps/pos-dashboard/src/pages/SettingsPage.tsx` (`PALETTES`). Applying one sets the three colors and switches light/dark to match the dominant tone.

## Common workflows

### Debugging a cita creation flow
1. Check horarios are configured (otherwise slots return `[]`)
2. Check `fechaHora` uses `new Date().toISOString()`, not string concat
3. Check `duracionMinutos` is sent, not `serviciosIds`
4. Check frontend fetches `precioBase` from API, not `precio`

### Adding a new endpoint with pagination
1. Add `skip?`/`take?` to repository `search()` interface and implementation
2. Add `count()` method with same filters
3. Update use case to accept `page`/`limit`, compute skip, call `paginate()`
4. Update controller to validate `paginationSchema` from `@pos-final/validation`
5. Return `PaginatedResult<DTO>` — the response shape is `{ data: [...], meta: { page, limit, total, totalPages } }`
