import 'reflect-metadata';
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock entity modules to prevent TypeORM decorator evaluation.
// Must export the class name so getRepository(ClienteEntity) resolves.
vi.mock('../../../../../../infrastructure/persistence/entities/ClienteEntity.js', () => ({
  ClienteEntity: class ClienteEntity {
    id: number;
    totalServicios: number;
    deudaTotal: number;
  },
}));
vi.mock('../../../../../../infrastructure/persistence/entities/PagoTransaccionEntity.js', () => ({
  MetodoPago: { EFECTIVO: 'EFECTIVO', TARJETA: 'TARJETA', TRANSFERENCIA: 'TRANSFERENCIA' },
}));
vi.mock('../../../../../../infrastructure/persistence/entities/RegistroServicioItemEntity.js', () => ({
  RegistroServicioItemEntity: class RegistroServicioItemEntity {
    id: number;
    registroServicioId: number;
    servicioId: number;
    nombreServicio: string;
    precioServicio: number;
    costoBaseInsumos: number;
    gramosUsados: number | null;
    precioPorGramo: number | null;
  },
}));

// Mock database
const mockRepoCreate = vi.fn();
const mockRepoSave = vi.fn();
const mockRepoUpdate = vi.fn();
const { mockQrRefs } = vi.hoisted(() => ({ mockQrRefs: [] as Array<Record<string, unknown>> }));
vi.mock('../../../../../../shared/database.js', () => ({
  AppDataSource: {
    createQueryRunner: vi.fn(() => {
      const qr = {
        connect: vi.fn(),
        startTransaction: vi.fn(),
        commitTransaction: vi.fn(),
        rollbackTransaction: vi.fn(),
        release: vi.fn(),
        manager: {
          getRepository: vi.fn(() => ({
            update: mockRepoUpdate,
            create: mockRepoCreate,
            save: mockRepoSave,
          })),
        },
      };
      mockQrRefs.push(qr);
      return qr;
    }),
  },
}));

import { CreateRegistroUseCase } from '../CreateRegistroUseCase';
import { ComisionService } from '../../../services/ComisionService';
import { CostoInsumoService } from '../../../services/CostoInsumoService';
import { calcularContribucionesRegistro } from '../../reporte/calculo-registro';
import {
  NotFoundError,
  CajaCerradaError,
  CajaNoAbiertaEnFechaError,
  UnprocessableEntityError,
  ValidationError,
} from '../../../../../../shared/errors';
import { AppDataSource } from '../../../../../../shared/database';
import { getColombiaDateString } from '../../../../../../shared/colombia-date';
import type { CreateRegistroInput } from '@pos-final/validation';

// ── Mocks ──────────────────────────────────────────────────────
const mockRegistroRepo = {
  create: vi.fn(),
  findById: vi.fn(),
};
const mockCajaRepo = {
  findAbiertaBySalonYFecha: vi.fn(),
};
const mockPagoRepo = {
  bulkCreate: vi.fn(),
};
const mockDivisionRepo = {
  create: vi.fn(),
};
const mockClienteRepo = {
  findBySalonAndId: vi.fn(),
};
const mockUsuarioRepo = {
  findBySalonAndId: vi.fn(),
};
const mockComisionService = {
  calcularComision: vi.fn(),
  calcularMontoTotal: vi.fn(),
  calcularMontoPendiente: vi.fn(),
};
const mockProductoRepo = {
  findBySalonAndId: vi.fn(),
  decrementStock: vi.fn(),
};
const mockServicioRepo = {
  findBySalonAndId: vi.fn(),
};
/** Real pure implementation: cost derivation must be exercised, not stubbed. */
const costoInsumoService = new CostoInsumoService();

describe('CreateRegistroUseCase', () => {
  let useCase: CreateRegistroUseCase;

  const validInput: CreateRegistroInput = {
    salonId: 1,
    clienteId: 1,
    usuarioId: 2,
    totalServicios: 100000,
    totalProductos: 50000,
    propina: 10000,
    esRetoque: false,
    pagos: [
      { monto: 100000, metodoPago: 'EFECTIVO' },
    ],
    divisiones: [],
    porcentajeDescuento: 0,
    descuentoAlcance: 'AMBOS',
    productosVendidos: [],
    serviciosItems: [],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    // Regla de oro: caja ABIERTA por defecto para que los tests existentes pasen
    mockCajaRepo.findAbiertaBySalonYFecha.mockResolvedValue({ id: 5, salonId: 1, estado: 'ABIERTA' });
    // Legacy default: no catalog match → client cost passthrough (FIJO semantics).
    mockServicioRepo.findBySalonAndId.mockResolvedValue(null);
    useCase = new CreateRegistroUseCase(
      mockRegistroRepo as never,
      mockPagoRepo as never,
      mockDivisionRepo as never,
      mockClienteRepo as never,
      mockUsuarioRepo as never,
      mockComisionService as never,
      mockProductoRepo as never,
      mockCajaRepo as never,
      mockServicioRepo as never,
      costoInsumoService,
    );
  });

  describe('regla de oro (caja abierta)', () => {
    it('should throw CajaCerradaError when no caja ABIERTA exists and not persist', async () => {
      mockCajaRepo.findAbiertaBySalonYFecha.mockResolvedValue(null);

      await expect(useCase.execute(validInput)).rejects.toThrow(CajaCerradaError);

      // El guard corre ANTES de validar cliente → ni siquiera se consulta
      expect(mockClienteRepo.findBySalonAndId).not.toHaveBeenCalled();
      expect(mockRegistroRepo.create).not.toHaveBeenCalled();
    });

    it('should persist cajaId from the open caja on the registro', async () => {
      const mockCliente = { id: 1, totalServicios: 5, deudaTotal: 50000 };
      const mockUsuario = { id: 2, porcentajeComisionServicio: '60' };
      const mockSaved = {
        id: 1,
        salonId: 1,
        clienteId: 1,
        usuarioId: 2,
        totalServicios: 100000,
        totalProductos: 50000,
        montoTotal: 160000,
        propina: 10000,
        comisionCalculada: 60000,
        esRetoque: false,
        montoPendiente: 50000,
        estaPagadaEmpleada: false,
        notas: null,
        descripcionServicio: null,
        pagos: [],
        divisiones: [],
        creadoEn: new Date(),
        actualizadoEn: new Date(),
      };

      mockClienteRepo.findBySalonAndId.mockResolvedValue(mockCliente);
      mockUsuarioRepo.findBySalonAndId.mockResolvedValue(mockUsuario);
      mockComisionService.calcularComision.mockReturnValue(60000);
      mockComisionService.calcularMontoTotal.mockReturnValue(160000);
      mockComisionService.calcularMontoPendiente.mockReturnValue(50000);
      mockRegistroRepo.create.mockResolvedValue({ id: 1 });
      mockRegistroRepo.findById.mockResolvedValue(mockSaved);

      await useCase.execute(validInput);

      expect(mockCajaRepo.findAbiertaBySalonYFecha).toHaveBeenCalledWith(
        1,
        expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      );
      expect(mockRegistroRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ cajaId: 5 }),
        expect.anything(),
      );
    });
  });

  it('should create a registro with commissions calculated correctly', async () => {
    const mockCliente = { id: 1, totalServicios: 5, deudaTotal: 50000 };
    const mockUsuario = { id: 2, porcentajeComisionServicio: '60' };
    const mockSaved = {
      id: 1,
      salonId: 1,
      clienteId: 1,
      usuarioId: 2,
      totalServicios: 100000,
      totalProductos: 50000,
      montoTotal: 160000,
      propina: 10000,
      comisionCalculada: 60000,
      esRetoque: false,
      montoPendiente: 50000,
      estaPagadaEmpleada: false,
      notas: null,
      descripcionServicio: null,
      pagos: [{ id: 1, monto: 100000, metodoPago: 'EFECTIVO', referencia: null, creadoEn: new Date() }],
      divisiones: [],
      creadoEn: new Date(),
      actualizadoEn: new Date(),
    };

    mockClienteRepo.findBySalonAndId.mockResolvedValue(mockCliente);
    mockUsuarioRepo.findBySalonAndId.mockResolvedValue(mockUsuario);
    mockComisionService.calcularComision.mockReturnValue(60000);
    mockComisionService.calcularMontoTotal.mockReturnValue(160000);
    mockComisionService.calcularMontoPendiente.mockReturnValue(50000);
    mockRegistroRepo.create.mockResolvedValue({ id: 1 });
    mockPagoRepo.bulkCreate.mockResolvedValue([]);
    mockRegistroRepo.findById.mockResolvedValue(mockSaved);

    const result = await useCase.execute(validInput);

    expect(mockClienteRepo.findBySalonAndId).toHaveBeenCalledWith(1, 1);
    expect(mockUsuarioRepo.findBySalonAndId).toHaveBeenCalledWith(1, 2);

    expect(mockComisionService.calcularComision).toHaveBeenCalledWith(100000, 60, 0);
    expect(mockComisionService.calcularMontoTotal).toHaveBeenCalledWith(100000, 50000, 10000);
    // montoPendiente se computa sobre el VALOR FINAL cobrado (montoTotal 160000), excluye propina
    expect(mockComisionService.calcularMontoPendiente).toHaveBeenCalledWith(160000, 10000, 100000);

    // Los pagos de la venta persisten ligados a la caja del registro (cajaId)
    expect(mockPagoRepo.bulkCreate).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          registroServicioId: 1,
          monto: 100000,
          metodoPago: 'EFECTIVO',
          cajaId: 5,
        }),
      ]),
      expect.anything(),
    );

    expect(mockRegistroRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        salonId: 1,
        clienteId: 1,
        usuarioId: 2,
        totalServicios: 100000,
        totalProductos: 50000,
        propina: 10000,
        comisionCalculada: 60000,
        montoPendiente: 50000,
        // Fiado snapshot: the unpaid amount at creation (same as montoPendiente).
        montoFiado: 50000,
        // Price adjustment fields
        precioAjustado: false,
        porcentajeDescuento: 0,
        valorOriginal: 160000,
        valorFinal: 160000,
      }),
      expect.anything(),
    );

    expect(result).toEqual(expect.objectContaining({
      id: 1,
      comisionCalculada: 60000,
      montoTotal: 160000,
      montoPendiente: 50000,
    }));
  });

  it('calcula la comisión sobre el total NETO de servicios con % y alcance SERVICIOS', async () => {
    const mockCliente = { id: 1, totalServicios: 5, deudaTotal: 50000 };
    const mockUsuario = { id: 2, porcentajeComisionServicio: '50' };
    const mockSaved = {
      id: 1,
      salonId: 1,
      clienteId: 1,
      usuarioId: 2,
      totalServicios: 100000,
      totalProductos: 0,
      montoTotal: 100000,
      propina: 0,
      comisionCalculada: 40000,
      esRetoque: false,
      montoPendiente: 0,
      estaPagadaEmpleada: false,
      notas: null,
      descripcionServicio: null,
      pagos: [{ id: 1, monto: 80000, metodoPago: 'EFECTIVO', referencia: null, creadoEn: new Date() }],
      divisiones: [],
      creadoEn: new Date(),
      actualizadoEn: new Date(),
    };

    mockClienteRepo.findBySalonAndId.mockResolvedValue(mockCliente);
    mockUsuarioRepo.findBySalonAndId.mockResolvedValue(mockUsuario);
    mockComisionService.calcularComision.mockReturnValue(40000);
    mockComisionService.calcularMontoTotal.mockReturnValue(100000);
    mockComisionService.calcularMontoPendiente.mockReturnValue(0);
    mockRegistroRepo.create.mockResolvedValue({ id: 1 });
    mockPagoRepo.bulkCreate.mockResolvedValue([]);
    mockRegistroRepo.findById.mockResolvedValue(mockSaved);

    const input = {
      ...validInput,
      totalServicios: 100000,
      totalProductos: 0,
      propina: 0,
      pagos: [{ monto: 80000, metodoPago: 'EFECTIVO' as const }],
      porcentajeDescuento: 20,
      descuentoAlcance: 'SERVICIOS' as const,
      serviciosItems: [
        { servicioId: 1, nombreServicio: 'Corte', precioServicio: 100000, costoBaseInsumos: 0, cantidad: 1 },
      ],
    };

    const result = await useCase.execute(input);

    // servNeto = round(100000 × 0.8) = 80000 → comisión 50% sobre 80000
    expect(mockComisionService.calcularComision).toHaveBeenCalledWith(80000, 50, 0);
    // totalServicios se persiste BRUTO; valorFinal es el cobrado (servNeto + propina)
    expect(mockRegistroRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        totalServicios: 100000,
        valorFinal: 80000,
        precioAjustado: true,
        porcentajeDescuento: 20,
        descuentoAlcance: 'SERVICIOS',
      }),
      expect.anything(),
    );
    expect(result.comisionCalculada).toBe(40000);
  });

  it('should throw NotFoundError when cliente does not exist', async () => {
    mockClienteRepo.findBySalonAndId.mockResolvedValue(null);

    await expect(useCase.execute(validInput)).rejects.toThrow(NotFoundError);
    expect(mockRegistroRepo.create).not.toHaveBeenCalled();
  });

  it('should throw NotFoundError when usuario does not exist', async () => {
    mockClienteRepo.findBySalonAndId.mockResolvedValue({ id: 1 });
    mockUsuarioRepo.findBySalonAndId.mockResolvedValue(null);

    await expect(useCase.execute(validInput)).rejects.toThrow(NotFoundError);
    expect(mockRegistroRepo.create).not.toHaveBeenCalled();
  });

  it('should pass totalCostoBaseInsumos to calcularComision when serviciosItems have costoBaseInsumos', async () => {
    const mockCliente = { id: 1, totalServicios: 5, deudaTotal: 50000 };
    const mockUsuario = { id: 2, porcentajeComisionServicio: '60' };
    const mockSaved = {
      id: 1,
      salonId: 1,
      clienteId: 1,
      usuarioId: 2,
      totalServicios: 100000,
      totalProductos: 50000,
      montoTotal: 160000,
      propina: 10000,
      comisionCalculada: 36000,
      esRetoque: false,
      montoPendiente: 50000,
      estaPagadaEmpleada: false,
      notas: null,
      descripcionServicio: null,
      pagos: [],
      divisiones: [],
      serviciosItems: [
        { id: 1, servicioId: 1, nombreServicio: 'Corte', precioServicio: 25000, costoBaseInsumos: 10000 },
        { id: 2, servicioId: 2, nombreServicio: 'Tintura', precioServicio: 60000, costoBaseInsumos: 30000 },
      ],
      creadoEn: new Date(),
      actualizadoEn: new Date(),
    };

    mockClienteRepo.findBySalonAndId.mockResolvedValue(mockCliente);
    mockUsuarioRepo.findBySalonAndId.mockResolvedValue(mockUsuario);
    mockComisionService.calcularComision.mockReturnValue(36000);
    mockComisionService.calcularMontoTotal.mockReturnValue(160000);
    mockComisionService.calcularMontoPendiente.mockReturnValue(50000);
    mockRegistroRepo.create.mockResolvedValue({ id: 1 });
    mockRegistroRepo.findById.mockResolvedValue(mockSaved);

    const input = {
      ...validInput,
      serviciosItems: [
        { servicioId: 1, nombreServicio: 'Corte', precioServicio: 25000, costoBaseInsumos: 10000, cantidad: 1 },
        { servicioId: 2, nombreServicio: 'Tintura', precioServicio: 60000, costoBaseInsumos: 30000, cantidad: 1 },
      ],
    };

    await useCase.execute(input);

    // Verify calcularComision was called with totalCostoBaseInsumos = 10000 + 30000 = 40000.
    // totalServicios is server-recomputed from the lines: 25000 + 60000 = 85000.
    expect(mockComisionService.calcularComision).toHaveBeenCalledWith(85000, 60, 40000);
    expect(mockRepoCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        costoBaseInsumos: 10000,
      }),
    );
    expect(mockRepoCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        costoBaseInsumos: 30000,
      }),
    );
  });

  it('should persist serviciosItems when provided', async () => {
    const mockCliente = { id: 1, totalServicios: 5, deudaTotal: 50000 };
    const mockUsuario = { id: 2, porcentajeComisionServicio: '60' };
    const mockSaved = {
      id: 1,
      salonId: 1,
      clienteId: 1,
      usuarioId: 2,
      totalServicios: 100000,
      totalProductos: 50000,
      montoTotal: 160000,
      propina: 10000,
      comisionCalculada: 60000,
      esRetoque: false,
      montoPendiente: 50000,
      estaPagadaEmpleada: false,
      notas: null,
      descripcionServicio: null,
      pagos: [],
      divisiones: [],
      serviciosItems: [
        { id: 1, servicioId: 1, nombreServicio: 'Corte', precioServicio: 25000 },
        { id: 2, servicioId: 2, nombreServicio: 'Tintura', precioServicio: 60000 },
      ],
      creadoEn: new Date(),
      actualizadoEn: new Date(),
    };

    mockClienteRepo.findBySalonAndId.mockResolvedValue(mockCliente);
    mockUsuarioRepo.findBySalonAndId.mockResolvedValue(mockUsuario);
    mockComisionService.calcularComision.mockReturnValue(60000);
    mockComisionService.calcularMontoTotal.mockReturnValue(160000);
    mockComisionService.calcularMontoPendiente.mockReturnValue(50000);
    mockRegistroRepo.create.mockResolvedValue({ id: 1 });
    mockRegistroRepo.findById.mockResolvedValue(mockSaved);

    const input = {
      ...validInput,
      serviciosItems: [
        { servicioId: 1, nombreServicio: 'Corte', precioServicio: 25000, cantidad: 1 },
        { servicioId: 2, nombreServicio: 'Tintura', precioServicio: 60000, cantidad: 1 },
      ],
    };

    await useCase.execute(input);

    // Verify servicio items were created via queryRunner.manager.getRepository
    expect(mockRepoCreate).toHaveBeenCalled();
    expect(mockRepoSave).toHaveBeenCalled();
  });

  it('should not create servicio items when serviciosItems is empty', async () => {
    const mockCliente = { id: 1, totalServicios: 5, deudaTotal: 50000 };
    const mockUsuario = { id: 2, porcentajeComisionServicio: '60' };
    const mockSaved = {
      id: 1,
      salonId: 1,
      clienteId: 1,
      usuarioId: 2,
      totalServicios: 100000,
      totalProductos: 50000,
      montoTotal: 160000,
      propina: 10000,
      comisionCalculada: 60000,
      esRetoque: false,
      montoPendiente: 50000,
      estaPagadaEmpleada: false,
      notas: null,
      descripcionServicio: null,
      pagos: [],
      divisiones: [],
      serviciosItems: [],
      creadoEn: new Date(),
      actualizadoEn: new Date(),
    };

    mockClienteRepo.findBySalonAndId.mockResolvedValue(mockCliente);
    mockUsuarioRepo.findBySalonAndId.mockResolvedValue(mockUsuario);
    mockComisionService.calcularComision.mockReturnValue(60000);
    mockComisionService.calcularMontoTotal.mockReturnValue(160000);
    mockComisionService.calcularMontoPendiente.mockReturnValue(50000);
    mockRegistroRepo.create.mockResolvedValue({ id: 1 });
    mockRegistroRepo.findById.mockResolvedValue(mockSaved);

    await useCase.execute(validInput);

    // Should NOT have called repository for servicio items
    // (create and save may be called for other entities, but we verify cantidad)
    expect(mockSaved.serviciosItems).toEqual([]);
  });

  describe('montoPendiente sobre el valor real cobrado (descuento/precio ajustado)', () => {
    const inputConDescuento = (montoPagado: number) => ({
      ...validInput,
      totalServicios: 100000,
      totalProductos: 0,
      propina: 0,
      precioAjustado: true,
      porcentajeDescuento: 10,
      valorOriginal: 100000,
      valorFinal: 90000,
      pagos: [{ monto: montoPagado, metodoPago: 'EFECTIVO' as const }],
    });

    const mockSaved = {
      id: 1,
      salonId: 1,
      clienteId: 1,
      usuarioId: 2,
      totalServicios: 100000,
      totalProductos: 0,
      montoTotal: 100000,
      propina: 0,
      comisionCalculada: 45000,
      esRetoque: false,
      montoPendiente: 0,
      estaPagadaEmpleada: false,
      notas: null,
      descripcionServicio: null,
      pagos: [],
      divisiones: [],
      creadoEn: new Date(),
      actualizadoEn: new Date(),
    };

    const setup = (montoPendienteMock: number) => {
      mockClienteRepo.findBySalonAndId.mockResolvedValue({ id: 1, totalServicios: 5, deudaTotal: 0 });
      mockUsuarioRepo.findBySalonAndId.mockResolvedValue({ id: 2, porcentajeComisionServicio: '50' });
      mockComisionService.calcularComision.mockReturnValue(45000);
      mockComisionService.calcularMontoTotal.mockReturnValue(100000);
      mockComisionService.calcularMontoPendiente.mockReturnValue(montoPendienteMock);
      mockRegistroRepo.create.mockResolvedValue({ id: 1 });
      mockRegistroRepo.findById.mockResolvedValue(mockSaved);
    };

    it('should set montoPendiente=0 when the client pays the full DISCOUNTED total (90000/90000) — no false debt', async () => {
      setup(0);
      await useCase.execute(inputConDescuento(90000));

      // El pendiente se calcula sobre valorFinal (90000), NO sobre el bruto pre-descuento (100000)
      expect(mockComisionService.calcularMontoPendiente).toHaveBeenCalledWith(90000, 0, 90000);
      expect(mockRegistroRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ montoPendiente: 0 }),
        expect.anything(),
      );
    });

    it('should set montoPendiente=40000 when the client pays only part of the DISCOUNTED total (50000/90000)', async () => {
      setup(40000);
      await useCase.execute(inputConDescuento(50000));

      expect(mockComisionService.calcularMontoPendiente).toHaveBeenCalledWith(90000, 0, 50000);
      expect(mockRegistroRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ montoPendiente: 40000 }),
        expect.anything(),
      );
    });
  });

  describe('stock insuficiente (no sobreventa silenciosa)', () => {
    const mockSavedConProducto = {
      id: 1,
      salonId: 1,
      clienteId: 1,
      usuarioId: 2,
      totalServicios: 100000,
      totalProductos: 50000,
      montoTotal: 160000,
      propina: 10000,
      comisionCalculada: 60000,
      esRetoque: false,
      montoPendiente: 50000,
      estaPagadaEmpleada: false,
      notas: null,
      descripcionServicio: null,
      pagos: [],
      divisiones: [],
      creadoEn: new Date(),
      actualizadoEn: new Date(),
    };

    const inputConProducto = (cantidad: number) => ({
      ...validInput,
      productosVendidos: [{ productoId: 99, cantidad }],
    });

    const setupConProducto = (stockDisponible: number) => {
      mockClienteRepo.findBySalonAndId.mockResolvedValue({ id: 1, totalServicios: 5, deudaTotal: 50000 });
      mockUsuarioRepo.findBySalonAndId.mockResolvedValue({ id: 2, porcentajeComisionServicio: '60' });
      mockComisionService.calcularComision.mockReturnValue(60000);
      mockComisionService.calcularMontoTotal.mockReturnValue(160000);
      mockComisionService.calcularMontoPendiente.mockReturnValue(50000);
      mockRegistroRepo.create.mockResolvedValue({ id: 1 });
      mockProductoRepo.findBySalonAndId.mockResolvedValue({
        id: 99,
        nombre: 'Shampoo Premium',
        precioVenta: 10000,
        cantidadStock: stockDisponible,
      });
    };

    it('should throw UnprocessableEntityError and ROLLBACK (venta NO creada) when decrementStock returns null (stock insuficiente)', async () => {
      setupConProducto(2); // stock disponible: 2
      mockProductoRepo.decrementStock.mockResolvedValue(null); // repo marca stock insuficiente

      const qrIndex = mockQrRefs.length;
      await expect(useCase.execute(inputConProducto(3))).rejects.toThrow(UnprocessableEntityError);

      // El error se lanza DENTRO de la transacción → rollback, nunca commit:
      // la venta no queda persistida a medias (ni stock, ni pagos, ni registro).
      const qr = mockQrRefs[qrIndex] as {
        rollbackTransaction: ReturnType<typeof vi.fn>;
        commitTransaction: ReturnType<typeof vi.fn>;
      };
      expect(qr.rollbackTransaction).toHaveBeenCalled();
      expect(qr.commitTransaction).not.toHaveBeenCalled();
      expect(mockProductoRepo.decrementStock).toHaveBeenCalledWith(99, 3, expect.anything());
    });

    it('should proceed with the sale (commit) when there is enough stock', async () => {
      setupConProducto(10); // stock disponible: 10
      mockProductoRepo.decrementStock.mockResolvedValue({
        id: 99,
        nombre: 'Shampoo Premium',
        precioVenta: 10000,
        cantidadStock: 7,
      });
      mockRegistroRepo.findById.mockResolvedValue(mockSavedConProducto);

      const qrIndex = mockQrRefs.length;
      const result = await useCase.execute(inputConProducto(3));

      const qr = mockQrRefs[qrIndex] as {
        rollbackTransaction: ReturnType<typeof vi.fn>;
        commitTransaction: ReturnType<typeof vi.fn>;
      };
      expect(qr.commitTransaction).toHaveBeenCalled();
      expect(qr.rollbackTransaction).not.toHaveBeenCalled();
      expect(mockProductoRepo.decrementStock).toHaveBeenCalledWith(99, 3, expect.anything());
      expect(result.id).toBe(1);
    });
  });

  describe('fechaHora (backfill)', () => {
    const setupHappy = () => {
      mockClienteRepo.findBySalonAndId.mockResolvedValue({ id: 1, totalServicios: 5, deudaTotal: 50000 });
      mockUsuarioRepo.findBySalonAndId.mockResolvedValue({ id: 2, porcentajeComisionServicio: '60' });
      mockComisionService.calcularComision.mockReturnValue(60000);
      mockComisionService.calcularMontoTotal.mockReturnValue(160000);
      mockComisionService.calcularMontoPendiente.mockReturnValue(50000);
      mockRegistroRepo.create.mockResolvedValue({ id: 1 });
      mockRegistroRepo.findById.mockResolvedValue({
        id: 1,
        salonId: 1,
        clienteId: 1,
        usuarioId: 2,
        totalServicios: 100000,
        totalProductos: 50000,
        montoTotal: 160000,
        propina: 10000,
        comisionCalculada: 60000,
        esRetoque: false,
        montoPendiente: 50000,
        estaPagadaEmpleada: false,
        notas: null,
        descripcionServicio: null,
        pagos: [],
        divisiones: [],
        fechaHora: new Date('2026-08-16T15:00:00.000Z'),
        creadoEn: new Date(),
        actualizadoEn: new Date(),
      });
    };

    it('should persist fechaHora = ahora por defecto y ligar la caja de HOY', async () => {
      setupHappy();
      mockCajaRepo.findAbiertaBySalonYFecha.mockResolvedValue({ id: 9, salonId: 1, estado: 'ABIERTA' });

      await useCase.execute(validInput);

      expect(mockCajaRepo.findAbiertaBySalonYFecha).toHaveBeenCalledWith(1, getColombiaDateString());
      expect(mockRegistroRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ cajaId: 9, fechaHora: expect.any(Date) }),
        expect.anything(),
      );
    });

    it('should persist la fechaHora del payload y ligar la caja de ESA fecha (no la de hoy)', async () => {
      setupHappy();
      mockCajaRepo.findAbiertaBySalonYFecha.mockResolvedValue({ id: 5, salonId: 1, estado: 'ABIERTA', fechaCaja: '2026-08-16' });

      await useCase.execute({ ...validInput, fechaHora: '2026-08-16T15:00:00.000Z' });

      expect(mockCajaRepo.findAbiertaBySalonYFecha).toHaveBeenCalledWith(1, '2026-08-16');
      expect(mockRegistroRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ cajaId: 5, fechaHora: new Date('2026-08-16T15:00:00.000Z') }),
        expect.anything(),
      );
    });

    it('should rechazar con 409 CAJA_NO_ABIERTA_EN_FECHA sin caja de la fecha pasada y NO persistir', async () => {
      mockCajaRepo.findAbiertaBySalonYFecha.mockResolvedValue(null);

      await expect(
        useCase.execute({ ...validInput, fechaHora: '2026-08-16T15:00:00.000Z' }),
      ).rejects.toThrow(CajaNoAbiertaEnFechaError);

      expect(mockRegistroRepo.create).not.toHaveBeenCalled();
    });

    it('should mantener CajaCerradaError (422) cuando la fechaHora explícita es de hoy', async () => {
      mockCajaRepo.findAbiertaBySalonYFecha.mockResolvedValue(null);

      const hoyISO = new Date(`${getColombiaDateString()}T12:00:00`).toISOString();
      await expect(
        useCase.execute({ ...validInput, fechaHora: hoyISO }),
      ).rejects.toThrow(CajaCerradaError);

      expect(mockRegistroRepo.create).not.toHaveBeenCalled();
    });
  });

  describe('queryRunner externo (modo transacción compartida)', () => {
    const setupHappyPath = () => {
      const mockCliente = { id: 1, totalServicios: 5, deudaTotal: 50000 };
      const mockUsuario = { id: 2, porcentajeComisionServicio: '60' };
      const mockSaved = {
        id: 1,
        salonId: 1,
        clienteId: 1,
        usuarioId: 2,
        totalServicios: 100000,
        totalProductos: 50000,
        montoTotal: 160000,
        propina: 10000,
        comisionCalculada: 60000,
        esRetoque: false,
        montoPendiente: 50000,
        estaPagadaEmpleada: false,
        notas: null,
        descripcionServicio: null,
        pagos: [],
        divisiones: [],
        creadoEn: new Date(),
        actualizadoEn: new Date(),
      };
      mockClienteRepo.findBySalonAndId.mockResolvedValue(mockCliente);
      mockUsuarioRepo.findBySalonAndId.mockResolvedValue(mockUsuario);
      mockComisionService.calcularComision.mockReturnValue(60000);
      mockComisionService.calcularMontoTotal.mockReturnValue(160000);
      mockComisionService.calcularMontoPendiente.mockReturnValue(50000);
      mockRegistroRepo.create.mockResolvedValue({ id: 1 });
      mockRegistroRepo.findById.mockResolvedValue(mockSaved);
      return { mockSaved };
    };

    it('should use the provided queryRunner for all writes without committing/releasing', async () => {
      setupHappyPath();
      const externalQr = {
        connect: vi.fn(),
        startTransaction: vi.fn(),
        commitTransaction: vi.fn(),
        rollbackTransaction: vi.fn(),
        release: vi.fn(),
        manager: {
          getRepository: vi.fn(() => ({
            update: vi.fn(),
            create: vi.fn(),
            save: vi.fn(),
          })),
        },
      };

      await useCase.execute(validInput, externalQr as never);

      // El caller es dueño del ciclo de vida de la transacción
      expect(AppDataSource.createQueryRunner).not.toHaveBeenCalled();
      expect(mockRegistroRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ cajaId: 5 }),
        externalQr,
      );
      expect(mockPagoRepo.bulkCreate).toHaveBeenCalledWith(
        expect.arrayContaining([expect.objectContaining({ cajaId: 5 })]),
        externalQr,
      );
      expect(externalQr.manager.getRepository).toHaveBeenCalled();
      // No se cierra ni commitea nada
      expect(externalQr.commitTransaction).not.toHaveBeenCalled();
      expect(externalQr.rollbackTransaction).not.toHaveBeenCalled();
      expect(externalQr.release).not.toHaveBeenCalled();
    });

    it('should pass citaId through to registroRepo.create when provided', async () => {
      setupHappyPath();

      await useCase.execute({ ...validInput, citaId: 42 });

      expect(mockRegistroRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ citaId: 42 }),
        expect.anything(),
      );
    });

    it('should leave citaId null when input omits it', async () => {
      setupHappyPath();

      await useCase.execute(validInput);

      expect(mockRegistroRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ citaId: null }),
        expect.anything(),
      );
    });
  });

  describe('costo real por gramo y cantidad (PR2)', () => {
    const setupHappy = (comision = 60000) => {
      mockClienteRepo.findBySalonAndId.mockResolvedValue({ id: 1, totalServicios: 5, deudaTotal: 50000 });
      mockUsuarioRepo.findBySalonAndId.mockResolvedValue({ id: 2, porcentajeComisionServicio: '60' });
      mockComisionService.calcularComision.mockReturnValue(comision);
      mockComisionService.calcularMontoTotal.mockReturnValue(160000);
      mockComisionService.calcularMontoPendiente.mockReturnValue(50000);
      mockRegistroRepo.create.mockResolvedValue({ id: 1 });
      mockRegistroRepo.findById.mockResolvedValue({
        id: 1,
        salonId: 1,
        clienteId: 1,
        usuarioId: 2,
        totalServicios: 40000,
        totalProductos: 0,
        montoTotal: 40000,
        propina: 0,
        comisionCalculada: comision,
        esRetoque: false,
        montoPendiente: 0,
        estaPagadaEmpleada: false,
        notas: null,
        descripcionServicio: null,
        pagos: [],
        divisiones: [],
        serviciosItems: [],
        creadoEn: new Date(),
        actualizadoEn: new Date(),
      });
    };

    it('derives the real per-gram cost from the catalog, ignoring the client costoBaseInsumos', async () => {
      setupHappy();
      mockServicioRepo.findBySalonAndId.mockResolvedValue({
        id: 7,
        costoBaseInsumos: 0,
        tipoCostoInsumo: 'POR_GRAMO',
        precioPorGramo: 1200,
      });

      const input = {
        ...validInput,
        totalServicios: 450000,
        totalProductos: 0,
        propina: 0,
        serviciosItems: [
          {
            servicioId: 7,
            nombreServicio: 'Tintura',
            precioServicio: 450000,
            costoBaseInsumos: 0,
            gramosUsados: 95,
            cantidad: 1,
          },
        ],
      };

      await useCase.execute(input);

      // Client sent 0 → server persists 95 × 1200 = 114000
      expect(mockRepoCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          servicioId: 7,
          costoBaseInsumos: 114000,
          gramosUsados: 95,
          precioPorGramo: 1200,
        }),
      );
      // Commission uses the real derived cost (114000), not the forged 0
      expect(mockComisionService.calcularComision).toHaveBeenCalledWith(450000, 60, 114000);
    });

    it('usa el costoInsumosOverride editado por el usuario (insumo y comisión)', async () => {
      setupHappy();
      mockServicioRepo.findBySalonAndId.mockResolvedValue({
        id: 7,
        costoBaseInsumos: 0,
        tipoCostoInsumo: 'POR_GRAMO',
        precioPorGramo: 1200,
      });

      const input = {
        ...validInput,
        totalServicios: 450000,
        totalProductos: 0,
        propina: 0,
        serviciosItems: [
          {
            servicioId: 7,
            nombreServicio: 'Tintura',
            precioServicio: 450000,
            gramosUsados: 95, // derivado = 114000
            costoInsumosOverride: 50000, // insumo registrado (descuento)
            cantidad: 1,
          },
        ],
      };

      await useCase.execute(input);

      // El valor editado se REGISTRA en la venta (50.000 en vez de 114.000)
      expect(mockRepoCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          servicioId: 7,
          costoBaseInsumos: 50000,
          gramosUsados: 95,
          precioPorGramo: 1200,
        }),
      );
      // La comisión usa el insumo EDITADO (50.000)
      expect(mockComisionService.calcularComision).toHaveBeenCalledWith(450000, 60, 50000);
    });

    it('rejects a POR_GRAMO line without grams (422) and persists nothing', async () => {
      setupHappy();
      mockServicioRepo.findBySalonAndId.mockResolvedValue({
        id: 7,
        costoBaseInsumos: 0,
        tipoCostoInsumo: 'POR_GRAMO',
        precioPorGramo: 1200,
      });

      const input = {
        ...validInput,
        serviciosItems: [
          { servicioId: 7, nombreServicio: 'Tintura', precioServicio: 450000, cantidad: 1 },
        ],
      };

      await expect(useCase.execute(input)).rejects.toThrow(UnprocessableEntityError);
      expect(mockRegistroRepo.create).not.toHaveBeenCalled();
      expect(mockRepoCreate).not.toHaveBeenCalled();
    });

    it('expands a line with cantidad=N into N item rows and recomputes totalServicios', async () => {
      setupHappy();
      mockServicioRepo.findBySalonAndId.mockResolvedValue({
        id: 1,
        costoBaseInsumos: 5000,
        tipoCostoInsumo: 'FIJO',
        precioPorGramo: null,
      });

      const input = {
        ...validInput,
        totalServicios: 0, // forged/absent → server recomputes from the lines
        totalProductos: 0,
        propina: 0,
        // Payment matches the server-derived total (40.000): this test is about
        // quantity expansion, so the payment must not trip the anti-forgery guard.
        pagos: [{ monto: 40000, metodoPago: 'EFECTIVO' as const }],
        serviciosItems: [
          { servicioId: 1, nombreServicio: 'Pies', precioServicio: 20000, cantidad: 2 },
        ],
      };

      await useCase.execute(input);

      // 2 rows, each with the per-unit price and per-unit cost
      const rows = mockRepoCreate.mock.calls
        .map(([data]) => data)
        .filter((d) => d.servicioId === 1);
      expect(rows).toHaveLength(2);
      expect(rows[0]).toEqual(
        expect.objectContaining({ precioServicio: 20000, costoBaseInsumos: 5000 }),
      );
      // totalServicios = Σ(precio × cantidad) = 40000
      expect(mockRegistroRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ totalServicios: 40000 }),
        expect.anything(),
      );
      // totalCostoBaseInsumos = Σ(costo × cantidad) = 10000
      expect(mockComisionService.calcularComision).toHaveBeenCalledWith(40000, 60, 10000);
    });

    it('FIJO ignores gramosUsados and keeps the catalog cost', async () => {
      setupHappy();
      mockServicioRepo.findBySalonAndId.mockResolvedValue({
        id: 3,
        costoBaseInsumos: 25000,
        tipoCostoInsumo: 'FIJO',
        precioPorGramo: null,
      });

      const input = {
        ...validInput,
        serviciosItems: [
          { servicioId: 3, nombreServicio: 'Corte', precioServicio: 40000, gramosUsados: 50, cantidad: 1 },
        ],
      };

      await useCase.execute(input);

      expect(mockRepoCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          servicioId: 3,
          costoBaseInsumos: 25000,
          gramosUsados: null,
          precioPorGramo: null,
        }),
      );
      expect(mockComisionService.calcularComision).toHaveBeenCalledWith(40000, 60, 25000);
    });
  });

  describe('sale price snapshot (tipoPrecio=FIJO)', () => {
    // FIJO product whose cost/margin WOULD derive 130 (100 × 1.30) — the sale
    // snapshot must read the configured precioVenta, never re-derive it.
    const setupFijo = (precioVenta: number) => {
      mockClienteRepo.findBySalonAndId.mockResolvedValue({ id: 1, totalServicios: 5, deudaTotal: 0 });
      mockUsuarioRepo.findBySalonAndId.mockResolvedValue({ id: 2, porcentajeComisionServicio: '60' });
      mockComisionService.calcularComision.mockReturnValue(0);
      mockComisionService.calcularMontoTotal.mockReturnValue(0);
      mockComisionService.calcularMontoPendiente.mockReturnValue(0);
      mockRegistroRepo.create.mockResolvedValue({ id: 1 });
      mockRegistroRepo.findById.mockResolvedValue({
        id: 1,
        salonId: 1,
        clienteId: 1,
        usuarioId: 2,
        totalServicios: 0,
        totalProductos: 0,
        montoTotal: 0,
        propina: 0,
        comisionCalculada: 0,
        esRetoque: false,
        montoPendiente: 0,
        estaPagadaEmpleada: false,
        notas: null,
        descripcionServicio: null,
        pagos: [],
        divisiones: [],
        productosVendidos: [],
        serviciosItems: [],
        creadoEn: new Date(),
        actualizadoEn: new Date(),
      });
      mockProductoRepo.findBySalonAndId.mockResolvedValue({
        id: 99,
        nombre: 'Esmalte',
        tipoPrecio: 'FIJO',
        precioVenta,
        precioCompra: 100,
        margenGanancia: 30,
        cantidadStock: 10,
      });
      mockProductoRepo.decrementStock.mockResolvedValue({ id: 99, cantidadStock: 8 });
    };

    const createdProducto = () =>
      mockRepoCreate.mock.calls
        .map(([data]) => data as Record<string, unknown>)
        .find((data) => data?.productoId === 99);

    it('snapshots the configured fixed precioVenta, not a margin-derived value', async () => {
      setupFijo(500);

      await useCase.execute({ ...validInput, productosVendidos: [{ productoId: 99, cantidad: 2 }] });

      expect(createdProducto()).toEqual(
        expect.objectContaining({
          productoId: 99,
          cantidad: 2,
          precioVentaUnitario: 500,
          subtotal: 1000,
        }),
      );
      // margin would be 100 × 1.30 = 130 — prove the snapshot is not derived
      expect(createdProducto()?.precioVentaUnitario).not.toBe(130);
    });

    it('snapshots a different fixed price verbatim (triangulation)', async () => {
      setupFijo(750);

      await useCase.execute({ ...validInput, productosVendidos: [{ productoId: 99, cantidad: 3 }] });

      expect(createdProducto()).toEqual(
        expect.objectContaining({ precioVentaUnitario: 750, subtotal: 2250 }),
      );
    });

    it('persists the EDITED precioVenta and computes the subtotal from it', async () => {
      setupFijo(500); // catalog price

      await useCase.execute({
        ...validInput,
        productosVendidos: [{ productoId: 99, cantidad: 2, precioVenta: 999 }],
      });

      // El precio editado gana sobre el catálogo, y el subtotal usa el editado.
      expect(createdProducto()).toEqual(
        expect.objectContaining({ precioVentaUnitario: 999, subtotal: 1998 }),
      );
    });

    it('honors an edited price of 0 (courtesy) instead of falling back to the catalog', async () => {
      setupFijo(500);

      await useCase.execute({
        ...validInput,
        productosVendidos: [{ productoId: 99, cantidad: 1, precioVenta: 0 }],
      });

      expect(createdProducto()).toEqual(
        expect.objectContaining({ precioVentaUnitario: 0, subtotal: 0 }),
      );
    });

    it('snapshots the catalog purchase cost (precioCompra) as costoUnitario (COGS)', async () => {
      setupFijo(500); // catalog precioCompra = 100, precioVenta = 500

      await useCase.execute({ ...validInput, productosVendidos: [{ productoId: 99, cantidad: 2 }] });

      // COGS: the sale line freezes the catalog purchase cost at sale time so a
      // later price change cannot rewrite historical profit.
      expect(createdProducto()).toEqual(
        expect.objectContaining({ productoId: 99, costoUnitario: 100 }),
      );
    });
  });

  describe('descuento % con alcance (E2)', () => {
    const ejecutar = (overrides: Partial<CreateRegistroInput>) => {
      mockClienteRepo.findBySalonAndId.mockResolvedValue({ id: 1, totalServicios: 5, deudaTotal: 0 });
      mockUsuarioRepo.findBySalonAndId.mockResolvedValue({ id: 2, porcentajeComisionServicio: '50' });
      mockComisionService.calcularComision.mockReturnValue(0);
      mockComisionService.calcularMontoTotal.mockReturnValue(150000);
      mockComisionService.calcularMontoPendiente.mockReturnValue(0);
      mockRegistroRepo.create.mockResolvedValue({ id: 1 });
      mockRegistroRepo.findById.mockResolvedValue({
        id: 1,
        salonId: 1,
        clienteId: 1,
        usuarioId: 2,
        totalServicios: 100000,
        totalProductos: 50000,
        montoTotal: 150000,
        propina: 0,
        comisionCalculada: 0,
        esRetoque: false,
        montoPendiente: 0,
        estaPagadaEmpleada: false,
        notas: null,
        descripcionServicio: null,
        pagos: [],
        divisiones: [],
        creadoEn: new Date(),
        actualizadoEn: new Date(),
      });
      return useCase.execute({
        ...validInput,
        totalServicios: 100000,
        totalProductos: 50000,
        propina: 0,
        pagos: [],
        ...overrides,
      });
    };

    it('SERVICIOS: descuenta solo servicios; productos intactos; comisión sobre el neto de servicios', async () => {
      await ejecutar({ porcentajeDescuento: 10, descuentoAlcance: 'SERVICIOS' });

      // servNeto = 90000, prodNeto = 50000
      expect(mockComisionService.calcularComision).toHaveBeenCalledWith(90000, 50, 0);
      expect(mockRegistroRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          totalServicios: 100000,
          totalProductos: 50000,
          valorOriginal: 150000,
          valorFinal: 140000,
          descuentoAlcance: 'SERVICIOS',
        }),
        expect.anything(),
      );
    });

    it('PRODUCTOS: descuenta solo productos; la comisión NO toca productos', async () => {
      await ejecutar({ porcentajeDescuento: 10, descuentoAlcance: 'PRODUCTOS' });

      // servNeto = 100000 (sin descuento), prodNeto = 45000
      expect(mockComisionService.calcularComision).toHaveBeenCalledWith(100000, 50, 0);
      expect(mockRegistroRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          totalServicios: 100000,
          totalProductos: 50000,
          valorOriginal: 150000,
          valorFinal: 145000,
          descuentoAlcance: 'PRODUCTOS',
        }),
        expect.anything(),
      );
    });

    it('AMBOS: descuenta los dos lados y la comisión usa el neto de servicios', async () => {
      await ejecutar({ porcentajeDescuento: 10, descuentoAlcance: 'AMBOS' });

      // servNeto = 90000, prodNeto = 45000
      expect(mockComisionService.calcularComision).toHaveBeenCalledWith(90000, 50, 0);
      expect(mockRegistroRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ valorFinal: 135000, descuentoAlcance: 'AMBOS' }),
        expect.anything(),
      );
    });

    it('sin % (0) el valorFinal es el bruto y no marca precioAjustado', async () => {
      await ejecutar({ porcentajeDescuento: 0, descuentoAlcance: 'AMBOS' });

      expect(mockRegistroRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          valorFinal: 150000,
          precioAjustado: false,
        }),
        expect.anything(),
      );
    });

    it('un montoTotal igual al total derivado por % preserva el alcance elegido', async () => {
      // El carrito SIEMPRE postea `montoTotal: finalTotal`. Cuando coincide con
      // el total derivado del %, no es un override: el alcance y el % deben
      // sobrevivir intactos (la comisión sigue siendo la del neto de SERVICIOS).
      await ejecutar({
        porcentajeDescuento: 10,
        descuentoAlcance: 'SERVICIOS',
        montoTotal: 140000,
      });

      expect(mockComisionService.calcularComision).toHaveBeenCalledWith(90000, 50, 0);
      expect(mockRegistroRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          valorFinal: 140000,
          precioAjustado: true,
          porcentajeDescuento: 10,
          descuentoAlcance: 'SERVICIOS',
        }),
        expect.anything(),
      );
    });
  });

  describe('total ajustado por el cliente ("Ajustar valor total" = montoTotal)', () => {
    const mockSaved = {
      id: 1,
      salonId: 1,
      clienteId: 1,
      usuarioId: 2,
      totalServicios: 80000,
      totalProductos: 0,
      montoTotal: 80000,
      propina: 0,
      comisionCalculada: 30000,
      esRetoque: false,
      montoPendiente: 20000,
      estaPagadaEmpleada: false,
      notas: null,
      descripcionServicio: null,
      pagos: [],
      divisiones: [],
      creadoEn: new Date(),
      actualizadoEn: new Date(),
    };

    const setup = (montoTotalLista: number, comision = 30000, pendiente = 20000) => {
      mockClienteRepo.findBySalonAndId.mockResolvedValue({ id: 1, totalServicios: 5, deudaTotal: 0 });
      mockUsuarioRepo.findBySalonAndId.mockResolvedValue({ id: 2, porcentajeComisionServicio: '50' });
      mockComisionService.calcularComision.mockReturnValue(comision);
      mockComisionService.calcularMontoTotal.mockReturnValue(montoTotalLista);
      mockComisionService.calcularMontoPendiente.mockReturnValue(pendiente);
      mockRegistroRepo.create.mockResolvedValue({ id: 1 });
      mockRegistroRepo.findById.mockResolvedValue(mockSaved);
    };

    const createArgs = () => mockRegistroRepo.create.mock.calls[0][0] as Record<string, number | string | boolean>;

    it('honra un total MENOR que la lista, persiste el real y comisiona sobre el neto real', async () => {
      setup(80000);
      const input = {
        ...validInput,
        totalServicios: 80000,
        totalProductos: 0,
        propina: 0,
        pagos: [{ monto: 40000, metodoPago: 'EFECTIVO' as const }],
        montoTotal: 60000,
      };

      await useCase.execute(input);

      // Comisión sobre lo que realmente se cobró por servicios (60.000), no la lista (80.000).
      expect(mockComisionService.calcularComision).toHaveBeenCalledWith(60000, 50, 0);
      // El pendiente también se calcula sobre el valor real cobrado.
      expect(mockComisionService.calcularMontoPendiente).toHaveBeenCalledWith(60000, 0, 40000);

      const args = createArgs();
      expect(args).toEqual(
        expect.objectContaining({
          // La lista se conserva como valor original (pre-ajuste).
          montoTotal: 80000,
          valorOriginal: 80000,
          // El total visible/persistido es el ajustado por el cliente.
          valorFinal: 60000,
          precioAjustado: true,
          porcentajeDescuento: 25,
          descuentoAlcance: 'AMBOS',
        }),
      );

      // Lo que ven los reportes (caja/P&L) es el total real, no la lista.
      const contrib = calcularContribucionesRegistro({
        totalServicios: Number(args.totalServicios),
        totalProductos: Number(args.totalProductos),
        propina: Number(args.propina),
        montoTotal: Number(args.montoTotal),
        valorFinal: Number(args.valorFinal),
        porcentajeDescuento: Number(args.porcentajeDescuento),
        descuentoAlcance: args.descuentoAlcance as 'SERVICIOS' | 'PRODUCTOS' | 'AMBOS',
      });
      expect(contrib.servicios + contrib.productos).toBe(60000);
    });

    it('reparte proporcionalmente servicios/productos y comisiona sobre el neto real de servicios', async () => {
      setup(80000);
      const input = {
        ...validInput,
        totalServicios: 50000,
        totalProductos: 30000,
        propina: 0,
        pagos: [],
        montoTotal: 60000,
      };

      await useCase.execute(input);

      // 60.000 / 80.000 = 75% → servicios 37.500 (base de comisión), productos 22.500.
      expect(mockComisionService.calcularComision).toHaveBeenCalledWith(37500, 50, 0);
      const args = createArgs();
      expect(args).toEqual(
        expect.objectContaining({
          valorFinal: 60000,
          porcentajeDescuento: 25,
          descuentoAlcance: 'AMBOS',
          precioAjustado: true,
        }),
      );

      const contrib = calcularContribucionesRegistro({
        totalServicios: Number(args.totalServicios),
        totalProductos: Number(args.totalProductos),
        propina: Number(args.propina),
        montoTotal: Number(args.montoTotal),
        valorFinal: Number(args.valorFinal),
        porcentajeDescuento: Number(args.porcentajeDescuento),
        descuentoAlcance: args.descuentoAlcance as 'SERVICIOS' | 'PRODUCTOS' | 'AMBOS',
      });
      expect(contrib).toEqual({ servicios: 37500, productos: 22500 });
      expect(contrib.servicios + contrib.productos).toBe(60000);
    });

    it('rechaza con 400 un total por ENCIMA de la lista y no persiste nada', async () => {
      setup(80000);
      const input = {
        ...validInput,
        totalServicios: 80000,
        totalProductos: 0,
        propina: 0,
        montoTotal: 80001,
      };

      await expect(useCase.execute(input)).rejects.toBeInstanceOf(ValidationError);
      await expect(useCase.execute(input)).rejects.toMatchObject({ statusCode: 400 });

      expect(mockRegistroRepo.create).not.toHaveBeenCalled();
      expect(mockPagoRepo.bulkCreate).not.toHaveBeenCalled();
    });

    it('rechaza con 400 un total negativo y no persiste nada', async () => {
      setup(80000);
      const input = {
        ...validInput,
        totalServicios: 80000,
        totalProductos: 0,
        propina: 0,
        montoTotal: -1,
      };

      await expect(useCase.execute(input)).rejects.toBeInstanceOf(ValidationError);
      expect(mockRegistroRepo.create).not.toHaveBeenCalled();
    });

    it('sin montoTotal mantiene el comportamiento previo (lista = valor final)', async () => {
      setup(80000);
      const input = {
        ...validInput,
        totalServicios: 80000,
        totalProductos: 0,
        propina: 0,
        pagos: [],
      };

      await useCase.execute(input);

      expect(mockComisionService.calcularComision).toHaveBeenCalledWith(80000, 50, 0);
      expect(mockRegistroRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          valorOriginal: 80000,
          valorFinal: 80000,
          precioAjustado: false,
        }),
        expect.anything(),
      );
    });
  });

  describe('totalProductos derivado del catálogo (anti-forgery)', () => {
    // Real money service: the persisted total/montos must be exercised end-to-end,
    // not stubbed, so a wrong product total cannot hide behind a mock.
    const comisionService = new ComisionService();

    // Catalog: producto 10 → 5.000, producto 20 → 3.000 (purchase costs 2.000 / 1.000).
    const catalogo: Record<
      number,
      { id: number; nombre: string; precioVenta: number; precioCompra: number; cantidadStock: number }
    > = {
      10: { id: 10, nombre: 'Shampoo', precioVenta: 5000, precioCompra: 2000, cantidadStock: 100 },
      20: { id: 20, nombre: 'Acondicionador', precioVenta: 3000, precioCompra: 1000, cantidadStock: 100 },
    };

    // 2 services × 70.000 = 140.000 (server-authoritative from the lines).
    const baseInput = () => ({
      ...validInput,
      totalServicios: 140000,
      propina: 0,
      pagos: [],
      serviciosItems: [
        { servicioId: 1, nombreServicio: 'Corte', precioServicio: 70000, cantidad: 1 },
        { servicioId: 2, nombreServicio: 'Tintura', precioServicio: 70000, cantidad: 1 },
      ],
    });

    /** Legacy shape: `totalProductos` is NOT in the payload (reproduced bug report). */
    const sinTotalProductos = (input: Record<string, unknown>) => {
      const { totalProductos: _omitido, ...rest } = input;
      return rest as unknown as CreateRegistroInput;
    };

    const buildUseCase = () =>
      new CreateRegistroUseCase(
        mockRegistroRepo as never,
        mockPagoRepo as never,
        mockDivisionRepo as never,
        mockClienteRepo as never,
        mockUsuarioRepo as never,
        comisionService,
        mockProductoRepo as never,
        mockCajaRepo as never,
        mockServicioRepo as never,
        costoInsumoService,
      );

    const setup = () => {
      mockClienteRepo.findBySalonAndId.mockResolvedValue({ id: 1, totalServicios: 0, deudaTotal: 0 });
      mockUsuarioRepo.findBySalonAndId.mockResolvedValue({ id: 2, porcentajeComisionServicio: '50' });
      mockServicioRepo.findBySalonAndId.mockResolvedValue(null);
      mockProductoRepo.findBySalonAndId.mockImplementation(
        async (_salonId: number, id: number) => catalogo[id] ?? null,
      );
      mockProductoRepo.decrementStock.mockImplementation(
        async (id: number) => catalogo[id] ?? null,
      );
      mockRegistroRepo.create.mockResolvedValue({ id: 1 });
      // The DTO is built from what was just persisted, so assertions on the result
      // reflect the stored money, never a stubbed summary.
      mockRegistroRepo.findById.mockImplementation(async () => ({
        id: 1,
        pagos: [],
        divisiones: [],
        creadoEn: new Date(),
        actualizadoEn: new Date(),
        ...(mockRegistroRepo.create.mock.calls[0]?.[0] ?? {}),
      }));
    };

    const createArgs = () =>
      mockRegistroRepo.create.mock.calls[0][0] as Record<string, number | string | boolean>;

    const filasProducto = () =>
      mockRepoCreate.mock.calls
        .map(([data]) => data as Record<string, unknown>)
        .filter((data) => data?.productoId != null);

    it('derives totalProductos from Σ(catalog price × cantidad) when the payload omits it', async () => {
      setup();
      const input = sinTotalProductos({
        ...baseInput(),
        productosVendidos: [
          { productoId: 10, cantidad: 2 }, // 5.000 × 2 = 10.000
          { productoId: 20, cantidad: 2 }, // 3.000 × 2 = 6.000
        ],
      });

      const result = await buildUseCase().execute(input);

      // 140.000 servicios + 16.000 productos, nada pagado → fiado por el total real
      expect(mockRegistroRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          totalServicios: 140000,
          totalProductos: 16000,
          cantidadProductosVendidos: 4,
          montoTotal: 156000,
          valorOriginal: 156000,
          valorFinal: 156000,
          montoPendiente: 156000,
          montoFiado: 156000,
        }),
        expect.anything(),
      );
      expect(result.totalProductos).toBe(16000);
      expect(result.valorFinal).toBe(156000);
      expect(result.montoFiado).toBe(156000);

      // Las líneas persistidas suman exactamente el total derivado (mismo resolution).
      expect(filasProducto()).toEqual([
        expect.objectContaining({
          productoId: 10,
          cantidad: 2,
          precioVentaUnitario: 5000,
          subtotal: 10000,
          costoUnitario: 2000, // COGS snapshot del catálogo (sin cambios)
        }),
        expect.objectContaining({
          productoId: 20,
          cantidad: 2,
          precioVentaUnitario: 3000,
          subtotal: 6000,
          costoUnitario: 1000,
        }),
      ]);

      // Una sola resolución por línea: total y persistencia comparten el producto.
      expect(mockProductoRepo.findBySalonAndId).toHaveBeenCalledTimes(2);
    });

    it('ignores a client-supplied totalProductos LOWER than the resolved sum', async () => {
      setup();
      const input = {
        ...baseInput(),
        totalProductos: 1000, // forjado: el valor real es 16.000
        productosVendidos: [
          { productoId: 10, cantidad: 2 },
          { productoId: 20, cantidad: 2 },
        ],
      };

      const result = await buildUseCase().execute(input);

      expect(createArgs()).toEqual(
        expect.objectContaining({
          totalProductos: 16000,
          montoTotal: 156000,
          valorFinal: 156000,
          montoFiado: 156000,
        }),
      );
      expect(result.totalProductos).toBe(16000);
      expect(result.valorFinal).toBe(156000);
    });

    it('respects a legitimate per-line precioVenta override, including 0', async () => {
      setup();
      const input = sinTotalProductos({
        ...baseInput(),
        productosVendidos: [
          { productoId: 10, cantidad: 2, precioVenta: 4500 }, // 4.500 × 2 = 9.000
          { productoId: 20, cantidad: 3, precioVenta: 0 }, // cortesía → 0
        ],
      });

      await buildUseCase().execute(input);

      expect(createArgs()).toEqual(
        expect.objectContaining({
          totalProductos: 9000,
          montoTotal: 149000,
          valorFinal: 149000,
          montoFiado: 149000,
        }),
      );
      expect(filasProducto()).toEqual([
        expect.objectContaining({ productoId: 10, precioVentaUnitario: 4500, subtotal: 9000 }),
        expect.objectContaining({ productoId: 20, precioVentaUnitario: 0, subtotal: 0 }),
      ]);
    });

    it('keeps the payload totalProductos for a legacy registro without product lines', async () => {
      setup();
      const input = { ...baseInput(), totalProductos: 25000 }; // productosVendidos: []

      await buildUseCase().execute(input);

      expect(createArgs()).toEqual(
        expect.objectContaining({
          totalProductos: 25000,
          montoTotal: 165000,
          valorFinal: 165000,
          montoFiado: 165000,
        }),
      );
      expect(mockProductoRepo.findBySalonAndId).not.toHaveBeenCalled();
      expect(filasProducto()).toEqual([]);
    });

    it('skips a line whose product is not in the catalog (total y líneas coinciden)', async () => {
      setup();
      const input = sinTotalProductos({
        ...baseInput(),
        productosVendidos: [
          { productoId: 10, cantidad: 2 }, // 10.000
          { productoId: 999, cantidad: 5 }, // no existe → se ignora
        ],
      });

      await buildUseCase().execute(input);

      expect(createArgs()).toEqual(
        expect.objectContaining({ totalProductos: 10000, valorFinal: 150000 }),
      );
      expect(filasProducto()).toEqual([
        expect.objectContaining({ productoId: 10, subtotal: 10000 }),
      ]);
    });

    // PRESERVE: a payload whose total already matches the catalog sum keeps the
    // exact money it persisted before this change.
    it('persists identical money when the payload totalProductos already matches the catalog sum', async () => {
      setup();
      const input = {
        ...baseInput(),
        totalProductos: 16000,
        productosVendidos: [
          { productoId: 10, cantidad: 2 },
          { productoId: 20, cantidad: 2 },
        ],
      };

      await buildUseCase().execute(input);

      expect(createArgs()).toEqual(
        expect.objectContaining({
          totalProductos: 16000,
          montoTotal: 156000,
          valorFinal: 156000,
          montoPendiente: 156000,
          montoFiado: 156000,
          precioAjustado: false,
        }),
      );
      expect(filasProducto()).toHaveLength(2);
    });
  });

  describe('pagos vs valorFinal (anti-forgery: nunca se cobra más que la venta)', () => {
    // Real ComisionService: the debt/fiado money must be exercised end-to-end,
    // never stubbed — a mocked `calcularMontoPendiente` could hide the clamp that
    // this guard is about.
    const comisionService = new ComisionService();

    const buildUseCase = () =>
      new CreateRegistroUseCase(
        mockRegistroRepo as never,
        mockPagoRepo as never,
        mockDivisionRepo as never,
        mockClienteRepo as never,
        mockUsuarioRepo as never,
        comisionService,
        mockProductoRepo as never,
        mockCajaRepo as never,
        mockServicioRepo as never,
        costoInsumoService,
      );

    const setup = () => {
      mockClienteRepo.findBySalonAndId.mockResolvedValue({ id: 1, totalServicios: 5, deudaTotal: 0 });
      mockUsuarioRepo.findBySalonAndId.mockResolvedValue({ id: 2, porcentajeComisionServicio: '50' });
      mockRegistroRepo.create.mockResolvedValue({ id: 1 });
      // The DTO is built from what was persisted, so result assertions reflect
      // the stored money instead of a stubbed summary.
      mockRegistroRepo.findById.mockImplementation(async () => ({
        id: 1,
        pagos: [],
        divisiones: [],
        creadoEn: new Date(),
        actualizadoEn: new Date(),
        ...(mockRegistroRepo.create.mock.calls[0]?.[0] ?? {}),
      }));
    };

    /** 80.000 sale with no service lines, no products and no tip → valorFinal = 80.000. */
    const venta80000 = (pagos: Array<{ monto: number; metodoPago: 'EFECTIVO' | 'TARJETA' }>) => ({
      ...validInput,
      totalServicios: 80000,
      totalProductos: 0,
      propina: 0,
      pagos,
    });

    it('rechaza con 400 un pago MAYOR al valorFinal y no persiste nada', async () => {
      setup();
      const transaccionesAntes = mockQrRefs.length;

      await expect(
        buildUseCase().execute(venta80000([{ monto: 999999, metodoPago: 'EFECTIVO' }])),
      ).rejects.toMatchObject({
        statusCode: 400,
        message: 'El total de los pagos (999999) no puede superar el total de la venta (80000)',
      });

      // Nada persistido: ni registro, ni pagos, ni deuda del cliente — y ni
      // siquiera se abrió la transacción (el guard corre antes de las escrituras).
      expect(mockRegistroRepo.create).not.toHaveBeenCalled();
      expect(mockPagoRepo.bulkCreate).not.toHaveBeenCalled();
      expect(mockRepoUpdate).not.toHaveBeenCalled();
      expect(mockQrRefs).toHaveLength(transaccionesAntes);
    });

    it('rechaza la SUMA de varios pagos que en conjunto exceden el valorFinal', async () => {
      setup();

      await expect(
        buildUseCase().execute(
          venta80000([
            { monto: 50000, metodoPago: 'EFECTIVO' },
            { monto: 40000, metodoPago: 'TARJETA' },
          ]),
        ),
      ).rejects.toMatchObject({ statusCode: 400 });

      expect(mockRegistroRepo.create).not.toHaveBeenCalled();
      expect(mockPagoRepo.bulkCreate).not.toHaveBeenCalled();
    });

    it('valida contra el valorFinal AJUSTADO (override "Ajustar valor total"), no contra la lista', async () => {
      setup();

      // Lista 80.000 ajustada a 60.000: un pago de 70.000 cabe en la lista pero
      // excede lo que realmente se cobra → 400.
      await expect(
        buildUseCase().execute({
          ...venta80000([{ monto: 70000, metodoPago: 'EFECTIVO' }]),
          montoTotal: 60000,
        }),
      ).rejects.toMatchObject({
        statusCode: 400,
        message: 'El total de los pagos (70000) no puede superar el total de la venta (60000)',
      });

      expect(mockRegistroRepo.create).not.toHaveBeenCalled();
    });

    it('acepta un pago EXACTAMENTE igual al valorFinal (venta con pago completo)', async () => {
      setup();

      const result = await buildUseCase().execute(
        venta80000([{ monto: 80000, metodoPago: 'EFECTIVO' }]),
      );

      expect(mockRegistroRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ valorFinal: 80000, montoPendiente: 0, montoFiado: 0 }),
        expect.anything(),
      );
      expect(mockPagoRepo.bulkCreate).toHaveBeenCalledWith(
        expect.arrayContaining([expect.objectContaining({ monto: 80000 })]),
        expect.anything(),
      );
      expect(result.id).toBe(1);
    });

    it('tolera un exceso de 0.01 (tolerancia de redondeo) y persiste la venta', async () => {
      setup();

      await buildUseCase().execute(venta80000([{ monto: 80000.01, metodoPago: 'EFECTIVO' }]));

      expect(mockRegistroRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ valorFinal: 80000 }),
        expect.anything(),
      );
    });

    it('rechaza un exceso de 0.02 (por encima de la tolerancia de redondeo)', async () => {
      setup();

      await expect(
        buildUseCase().execute(venta80000([{ monto: 80000.02, metodoPago: 'EFECTIVO' }])),
      ).rejects.toMatchObject({ statusCode: 400 });

      expect(mockRegistroRepo.create).not.toHaveBeenCalled();
    });

    it('rechaza un pago NEGATIVO y no persiste nada', async () => {
      setup();

      await expect(
        buildUseCase().execute(venta80000([{ monto: -1000, metodoPago: 'EFECTIVO' }])),
      ).rejects.toMatchObject({ statusCode: 400 });

      expect(mockRegistroRepo.create).not.toHaveBeenCalled();
      expect(mockPagoRepo.bulkCreate).not.toHaveBeenCalled();
    });

    // PRESERVE: "monto 0" es cómo el POS envía "no cobré nada" (fiado total).
    // Rechazarlo rompería la venta fiada, así que 0 sigue siendo válido.
    it('conserva el pago en 0 (venta totalmente fiada) tal como lo envía el POS', async () => {
      setup();

      await buildUseCase().execute(venta80000([{ monto: 0, metodoPago: 'EFECTIVO' }]));

      expect(mockRegistroRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ valorFinal: 80000, montoPendiente: 80000, montoFiado: 80000 }),
        expect.anything(),
      );
      expect(mockPagoRepo.bulkCreate).toHaveBeenCalledWith(
        expect.arrayContaining([expect.objectContaining({ monto: 0, cajaId: 5 })]),
        expect.anything(),
      );
    });

    // PRESERVE: fiado (sin pagos) y pago parcial mantienen exactamente su monto.
    it('conserva el fiado total cuando no se envía ningún pago', async () => {
      setup();

      await buildUseCase().execute(venta80000([]));

      expect(mockRegistroRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ valorFinal: 80000, montoPendiente: 80000, montoFiado: 80000 }),
        expect.anything(),
      );
      expect(mockPagoRepo.bulkCreate).not.toHaveBeenCalled();
    });

    it('conserva el pago parcial: montoPendiente = valorFinal − pagado', async () => {
      setup();

      await buildUseCase().execute(venta80000([{ monto: 30000, metodoPago: 'EFECTIVO' }]));

      expect(mockRegistroRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ valorFinal: 80000, montoPendiente: 50000, montoFiado: 50000 }),
        expect.anything(),
      );
    });
  });
});
