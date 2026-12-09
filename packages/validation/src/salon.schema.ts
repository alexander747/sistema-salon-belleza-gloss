import { z } from 'zod';

const whatsappSchema = z
  .string()
  .regex(/^\d{10,20}$/, 'Número de WhatsApp inválido (debe contener solo dígitos, 10-20)');

/**
 * Password policy for salon owners. 10 chars minimum: the old create flow fell
 * back to the literal `duena123`, which is the first thing an attacker tries.
 */
const ownerPasswordSchema = z
  .string()
  .min(10, 'La contraseña debe tener al menos 10 caracteres')
  .max(128, 'La contraseña es demasiado larga');

export const createSalonSchema = z.object({
  nombre: z.string().trim().min(1, 'El nombre es requerido').max(150),
  numeroWhatsApp: whatsappSchema,
  nombreBot: z.string().max(100).default('Asistente Virtual'),
  tonoVoz: z.string().max(20).default('amigable'),
  logoUrl: z.string().url().optional().nullable(),
  colorPrimario: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Color primario debe ser hex válido (ej: #FF5733)')
    .optional()
    .nullable(),
  colorSecundario: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Color secundario debe ser hex válido')
    .optional()
    .nullable(),
  colorDominante: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Color dominante debe ser hex válido')
    .optional()
    .nullable(),
  tema: z.enum(['claro', 'oscuro']).optional().nullable(),
  horasCancelacion: z.number().int().min(0).default(24),

  // ── Owner (dueña) ──────────────────────────────────────────
  // These used to be stripped by `validate()` because they were not part of
  // the schema; the controller then created every salon with
  // `duena@<slug>.com` / `duena123`. Keep them required so the operator
  // always sets real credentials.
  dueñaNombre: z.string().trim().min(2, 'El nombre de la dueña es requerido').max(150),
  dueñaEmail: z
    .string()
    .trim()
    .toLowerCase()
    .email('El email de la dueña no es válido')
    .max(255),
  dueñaPassword: ownerPasswordSchema,
  dueñaWhatsApp: whatsappSchema.optional(),
});

export type CreateSalonInput = z.infer<typeof createSalonSchema>;

/**
 * Update schema. `plan` and `activo` used to be silently dropped because they
 * were not declared here (Zod strips unknown keys), so the superadmin UI
 * "saved" a plan/status change that never reached the database.
 *
 * `Plan` (entity enum) only has BASIC | PREMIUM; the `planes` table also has a
 * legacy FAMILIAR row that cannot be assigned to `salones.plan`. Keep the enum
 * aligned with the entity and let the UI filter the legacy row.
 */
export const updateSalonSchema = z.object({
  nombre: z.string().trim().min(1).max(150).optional(),
  numeroWhatsApp: whatsappSchema.optional(),
  nombreBot: z.string().max(100).optional(),
  tonoVoz: z.string().max(20).optional(),
  logoUrl: z.string().url().optional().nullable(),
  colorPrimario: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Color primario debe ser hex válido')
    .optional()
    .nullable(),
  colorSecundario: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Color secundario debe ser hex válido')
    .optional()
    .nullable(),
  colorDominante: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Color dominante debe ser hex válido')
    .optional()
    .nullable(),
  tema: z.enum(['claro', 'oscuro']).optional().nullable(),
  horasCancelacion: z.number().int().min(0).optional(),
  plan: z.enum(['BASIC', 'PREMIUM'], {
    errorMap: () => ({ message: 'El plan debe ser BASIC o PREMIUM' }),
  }).optional(),
  estado: z.enum(['ACTIVO', 'SUSPENDIDO'], {
    errorMap: () => ({ message: 'El estado debe ser ACTIVO o SUSPENDIDO' }),
  }).optional(),
  activo: z.boolean().optional(),

  // Owner fields. `dueña*` is accepted only on create; updates use these keys.
  ownerNombre: z.string().trim().min(2).max(150).optional(),
  ownerEmail: z.string().trim().toLowerCase().email('El email de la dueña no es válido').max(255).optional(),
  ownerWhatsApp: whatsappSchema.optional(),
  ownerPassword: ownerPasswordSchema.optional(),
});

export type UpdateSalonInput = z.infer<typeof updateSalonSchema>;

/**
 * Fields a salon owner/admin can change from the dashboard. Deliberately
 * excludes plan, estado, activo and owner credentials: those are superadmin
 * (billing/support) concerns.
 */
export const updateSalonSettingsSchema = z.object({
  nombre: z.string().trim().min(1, 'El nombre es requerido').max(150).optional(),
  numeroWhatsApp: whatsappSchema.optional(),
  logoUrl: z
    .string()
    .url('El logo debe ser una URL válida')
    .max(200_000, 'El logo es demasiado grande')
    .optional()
    .nullable(),
  colorPrimario: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Color primario debe ser hex válido')
    .optional()
    .nullable(),
  colorSecundario: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Color secundario debe ser hex válido')
    .optional()
    .nullable(),
  colorDominante: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Color dominante debe ser hex válido')
    .optional()
    .nullable(),
  tema: z.enum(['claro', 'oscuro']).optional().nullable(),
  horasCancelacion: z.number().int().min(0).max(720).optional(),
  nombreBot: z.string().max(100).optional(),
  tonoVoz: z.string().max(20).optional(),
});

export type UpdateSalonSettingsInput = z.infer<typeof updateSalonSettingsSchema>;

/**
 * Saldo inicial de caja: la plata que el negocio ya tenía antes del sistema.
 * Es el punto de partida de la caja (NO una ganancia) → debe ser ≥ 0.
 */
export const updateSaldoInicialCajaSchema = z.object({
  saldoInicialCaja: z
    .number({ invalid_type_error: 'El saldo inicial de caja debe ser un número' })
    .min(0, 'El saldo inicial de caja debe ser mayor o igual a 0')
    .max(9999999999.99, 'El saldo inicial de caja es demasiado grande'),
});

export type UpdateSaldoInicialCajaInput = z.infer<typeof updateSaldoInicialCajaSchema>;
