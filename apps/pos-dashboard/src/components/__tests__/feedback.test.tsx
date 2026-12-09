import { describe, it, expect } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import Toaster from '../Toaster';
import GlobalLoadingBar from '../GlobalLoadingBar';
import { showToast } from '../../utils/toastBus';
import { beginLoading, endLoading } from '../../utils/loadingBus';

describe('feedback global', () => {
  it('muestra el mensaje del backend en un toast', async () => {
    render(<Toaster />);
    act(() => showToast('Cliente creado correctamente.', 'success'));

    expect(await screen.findByText('Cliente creado correctamente.')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('muestra la barra de carga mientras hay una petición de mutación', async () => {
    const { queryByRole } = render(<GlobalLoadingBar />);
    expect(queryByRole('progressbar')).not.toBeInTheDocument();

    act(() => beginLoading());
    expect(await screen.findByRole('progressbar')).toBeInTheDocument();

    act(() => endLoading());
    await waitFor(() => expect(queryByRole('progressbar')).not.toBeInTheDocument());
  });
});
