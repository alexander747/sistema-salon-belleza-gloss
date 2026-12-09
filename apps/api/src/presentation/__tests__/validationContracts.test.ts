import { describe, it, expect } from 'vitest';
import {
  createDevolucionSchema,
  createSalonSchema,
  updateSalonSchema,
  updateSalonSettingsSchema,
} from '@pos-final/validation';

/**
 * Regression tests for schemas that are consumed after `validate()` replaces
 * `req.body` with the Zod output. Any key not declared in the schema is
 * silently stripped, which is how the owner credentials and the plan/status
 * updates used to disappear.
 */

const salonBase = {
  nombre: 'Gloss Studio',
  numeroWhatsApp: '573001234567',
  dueñaNombre: 'María García',
  dueñaEmail: 'Maria@Salon.com',
  dueñaPassword: 'unaClaveSegura1',
};

describe('createSalonSchema', () => {
  it('keeps the owner credentials and normalizes the email', () => {
    const parsed = createSalonSchema.parse(salonBase);

    expect(parsed.dueñaNombre).toBe('María García');
    expect(parsed.dueñaEmail).toBe('maria@salon.com');
    expect(parsed.dueñaPassword).toBe('unaClaveSegura1');
  });

  it('rejects the old insecure default password', () => {
    expect(() =>
      createSalonSchema.parse({ ...salonBase, dueñaPassword: 'duena123' }),
    ).toThrow();
  });

  it('requires a real owner email', () => {
    expect(() =>
      createSalonSchema.parse({ ...salonBase, dueñaEmail: '' }),
    ).toThrow();
  });
});

describe('updateSalonSchema', () => {
  it('keeps plan, status and owner fields (previously stripped)', () => {
    const parsed = updateSalonSchema.parse({
      plan: 'PREMIUM',
      estado: 'SUSPENDIDO',
      activo: false,
      ownerEmail: 'Nueva@Salon.com',
      ownerPassword: 'otraClaveSegura1',
    });

    expect(parsed.plan).toBe('PREMIUM');
    expect(parsed.estado).toBe('SUSPENDIDO');
    expect(parsed.activo).toBe(false);
    expect(parsed.ownerEmail).toBe('nueva@salon.com');
  });

  it('rejects the legacy FAMILIAR plan that the entity enum cannot store', () => {
    expect(() => updateSalonSchema.parse({ plan: 'FAMILIAR' })).toThrow();
  });
});

describe('createDevolucionSchema', () => {
  const base = {
    registroServicioId: 10,
    motivo: 'Producto vencido',
    montoDevolucion: 30000,
  };

  it('accepts a valid refund and defaults cantidad/stock', () => {
    const parsed = createDevolucionSchema.parse(base);
    expect(parsed.cantidad).toBe(1);
    expect(parsed.regresaAlStock).toBe(true);
  });

  it('rejects a negative refund (would create money in the caja)', () => {
    expect(() =>
      createDevolucionSchema.parse({ ...base, montoDevolucion: -1000 }),
    ).toThrow();
  });

  it('rejects a fractional quantity', () => {
    expect(() =>
      createDevolucionSchema.parse({ ...base, cantidad: 1.5 }),
    ).toThrow();
  });
});


describe('updateSalonSettingsSchema', () => {
  it('accepts branding fields', () => {
    const parsed = updateSalonSettingsSchema.parse({
      nombre: 'Gloss Studio',
      colorPrimario: '#A945C4',
      tema: 'claro',
    });
    expect(parsed.nombre).toBe('Gloss Studio');
    expect(parsed.colorPrimario).toBe('#A945C4');
  });

  it('strips superadmin-only fields (plan, estado, activo, owner*)', () => {
    const parsed = updateSalonSettingsSchema.parse({
      plan: 'PREMIUM',
      estado: 'SUSPENDIDO',
      activo: false,
      ownerEmail: 'x@y.com',
      nombre: 'Gloss',
    }) as Record<string, unknown>;

    expect(parsed.nombre).toBe('Gloss');
    expect(parsed.plan).toBeUndefined();
    expect(parsed.estado).toBeUndefined();
    expect(parsed.activo).toBeUndefined();
    expect(parsed.ownerEmail).toBeUndefined();
  });

  it('rejects an invalid brand color', () => {
    expect(() => updateSalonSettingsSchema.parse({ colorPrimario: 'gold' })).toThrow();
  });
});
