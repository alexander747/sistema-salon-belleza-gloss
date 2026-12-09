import { describe, expect, it } from 'vitest';
import { assertSalonResource } from '../tenant';
import { NotFoundError } from '../errors';

describe('assertSalonResource', () => {
  it('returns the resource when it belongs to the salon', () => {
    const resource = { id: 7, salonId: 3 };
    expect(assertSalonResource(resource, 3, 'no encontrado')).toBe(resource);
  });

  it('throws NotFoundError when the resource belongs to another salon', () => {
    expect(() => assertSalonResource({ id: 7, salonId: 3 }, 4, 'no encontrado')).toThrow(
      NotFoundError,
    );
  });

  it('throws NotFoundError when the resource does not exist', () => {
    expect(() => assertSalonResource(null, 3, 'no encontrado')).toThrow(NotFoundError);
    expect(() => assertSalonResource(undefined, 3, 'no encontrado')).toThrow(NotFoundError);
  });

  it('never leaks the other salon id in the error', () => {
    try {
      assertSalonResource({ id: 7, salonId: 99 }, 3, 'Cita no encontrada');
    } catch (error) {
      expect((error as Error).message).toBe('Cita no encontrada');
      expect((error as Error).message).not.toContain('99');
    }
  });
});
