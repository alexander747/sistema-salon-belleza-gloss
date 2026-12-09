import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Rol } from '@pos-final/types';

const { mockGet, mockPut, mockNavigate } = vi.hoisted(() => ({
  mockGet: vi.fn(),
  mockPut: vi.fn(),
  mockNavigate: vi.fn(),
}));

vi.mock('../../services/api.js', () => ({
  default: { get: mockGet, put: mockPut },
}));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useNavigate: () => mockNavigate };
});

import SettingsPage from '../SettingsPage';

const duena = {
  id: 2,
  nombre: 'Dueña Test',
  email: 'duena@test.com',
  rol: Rol.DUEÑA,
  salonId: 1,
  salon: {
    id: 1,
    nombre: 'Gloss Test',
    numeroWhatsApp: '573001234567',
    logoUrl: null,
    colorPrimario: '#D4A853',
    colorSecundario: '#E8C879',
    colorDominante: '#F7F1E6',
    tema: 'oscuro',
    horasCancelacion: 24,
  },
};

function renderPage() {
  return render(
    <MemoryRouter>
      <SettingsPage />
    </MemoryRouter>,
  );
}

describe('SettingsPage', () => {
  beforeEach(() => {
    mockGet.mockReset();
    mockPut.mockReset();
    mockNavigate.mockReset();
    mockGet.mockResolvedValue({ data: duena });
  });

  it('carga la marca del salón y guarda solo los campos editables', async () => {
    mockPut.mockResolvedValue({
      data: { ...duena.salon, nombre: 'Gloss Nuevo', colorPrimario: '#123456' },
    });
    renderPage();

    expect(await screen.findByText('Marca del salón')).toBeInTheDocument();
    const nameInput = screen.getByLabelText(/nombre del salón/i);
    fireEvent.change(nameInput, { target: { value: 'Gloss Nuevo' } });
    fireEvent.change(screen.getByLabelText(/^Acento · 10%/i), { target: { value: '#123456' } });
    fireEvent.click(screen.getByRole('button', { name: /guardar cambios/i }));

    await waitFor(() => {
      expect(mockPut).toHaveBeenCalledWith(
        '/salones/1/configuracion',
        expect.objectContaining({
          nombre: 'Gloss Nuevo',
          colorPrimario: '#123456',
          colorDominante: '#F7F1E6',
        }),
      );
    });
    expect(await screen.findByText('Cambios guardados.')).toBeInTheDocument();
  });

  it('recarga el WhatsApp guardado al volver a entrar', async () => {
    renderPage();

    const whatsapp = await screen.findByLabelText(/whatsapp del salón/i);
    expect(whatsapp).toHaveValue('573001234567');
  });

  it('aplica una paleta 60/30/10 completa y la envía al backend', async () => {
    mockPut.mockResolvedValue({
      data: { ...duena.salon, colorDominante: '#F8EEEC', colorSecundario: '#E7C9C4', colorPrimario: '#B76E79' },
    });
    renderPage();
    await screen.findByText('Marca del salón');

    fireEvent.click(screen.getByRole('button', { name: 'Usar paleta Rosa nude' }));
    expect(screen.getByLabelText(/^Fondo · 60%/i)).toHaveValue('#F8EEEC');
    expect(screen.getByLabelText(/^Secundario · 30%/i)).toHaveValue('#E7C9C4');
    expect(screen.getByLabelText(/^Acento · 10%/i)).toHaveValue('#B76E79');

    fireEvent.click(screen.getByRole('button', { name: /guardar cambios/i }));
    await waitFor(() => {
      expect(mockPut).toHaveBeenCalledWith(
        '/salones/1/configuracion',
        expect.objectContaining({
          colorDominante: '#F8EEEC',
          colorSecundario: '#E7C9C4',
          colorPrimario: '#B76E79',
        }),
      );
    });
  });

  it('muestra el error de validación si los colores no son hex', async () => {
    renderPage();
    await screen.findByText('Marca del salón');

    fireEvent.change(screen.getByLabelText(/^Acento · 10%/i), { target: { value: 'dorado' } });
    fireEvent.click(screen.getByRole('button', { name: /guardar cambios/i }));

    expect(await screen.findByText(/colores deben ser hex válidos/i)).toBeInTheDocument();
    expect(mockPut).not.toHaveBeenCalled();
  });

  it('valida que la nueva contraseña y la confirmación coincidan', async () => {
    renderPage();
    await screen.findByText('Mi cuenta');

    fireEvent.change(screen.getByLabelText(/contraseña actual/i), {
      target: { value: 'actualSegura1' },
    });
    fireEvent.change(screen.getByLabelText(/^nueva contraseña/i), {
      target: { value: 'nuevaSegura123' },
    });
    fireEvent.change(screen.getByLabelText(/confirmar nueva contraseña/i), {
      target: { value: 'otraDistinta123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /cambiar contraseña/i }));

    expect(await screen.findByText(/no coinciden/i)).toBeInTheDocument();
    expect(mockPut).not.toHaveBeenCalled();
  });

  it('oculta la marca para roles operativos', async () => {
    mockGet.mockResolvedValue({
      data: { ...duena, rol: Rol.RECEPCIONISTA },
    });
    renderPage();

    await screen.findByText('Mi cuenta');
    expect(screen.queryByText('Marca del salón')).not.toBeInTheDocument();
    expect(screen.getByText(/solo la dueña o un administrador/i)).toBeInTheDocument();
  });
});
