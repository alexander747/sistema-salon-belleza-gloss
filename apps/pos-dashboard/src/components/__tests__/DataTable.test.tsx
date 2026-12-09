import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DataTable, type DataTableColumn } from '@pos-final/ui';
import { setMobileMedia } from '../../test/setMobileMedia';

interface Row {
  id: number;
  nombre: string;
  precio: number;
  activo: boolean;
}

const rows: Row[] = [
  { id: 1, nombre: 'Corte', precio: 30000, activo: true },
  { id: 2, nombre: 'Color', precio: 80000, activo: false },
];

const columns: DataTableColumn<Row>[] = [
  { key: 'nombre', header: 'Nombre', isTitle: true, render: (row) => row.nombre },
  { key: 'precio', header: 'Precio', align: 'right', render: (row) => `$${row.precio}` },
  {
    key: 'activo',
    header: 'Estado',
    mobileHidden: true,
    render: (row) => (row.activo ? 'Activo' : 'Inactivo'),
  },
];

function renderTable(overrides: Partial<React.ComponentProps<typeof DataTable<Row>>> = {}) {
  return render(
    <DataTable<Row>
      columns={columns}
      rows={rows}
      getRowId={(row) => row.id}
      ariaLabel="Servicios"
      {...overrides}
    />,
  );
}

afterEach(() => {
  setMobileMedia(false);
});

describe('DataTable (sistema único de tablas)', () => {
  it('renderiza una tabla semántica con headers y filas', () => {
    renderTable();

    const table = screen.getByRole('table', { name: 'Servicios' });
    expect(table).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Nombre' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Precio' })).toBeInTheDocument();
    expect(screen.getByText('Corte')).toBeInTheDocument();
    expect(screen.getByText('Color')).toBeInTheDocument();
  });

  it('muestra el estado vacío compartido', () => {
    renderTable({ rows: [], empty: <span>No hay servicios cargados</span> });
    expect(screen.getByText('No hay servicios cargados')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('muestra el error compartido', () => {
    renderTable({ error: <span>No se pudo cargar</span> });
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo cargar');
  });

  it('muestra filas skeleton mientras carga', () => {
    const { container } = renderTable({ loading: true, skeletonRows: 3 });
    expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'true');
    expect(container.querySelectorAll('tbody tr')).toHaveLength(3);
  });

  it('renderiza acciones por fila', () => {
    renderTable({
      actions: {
        header: 'Acciones',
        render: (row) => <button type="button">Editar {row.nombre}</button>,
      },
    });
    expect(screen.getByRole('button', { name: 'Editar Corte' })).toBeInTheDocument();
  });

  it('permite click y teclado en la fila cuando es clickeable', () => {
    const onRowClick = vi.fn();
    renderTable({ onRowClick });

    fireEvent.click(screen.getByText('Corte'));
    expect(onRowClick).toHaveBeenCalledWith(rows[0]);

    const row = screen.getByText('Color').closest('tr')!;
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(onRowClick).toHaveBeenCalledWith(rows[1]);
  });

  it('en móvil reemplaza la tabla por cards y respeta mobileHidden', () => {
    setMobileMedia(true);
    renderTable();

    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Servicios' })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('Corte')).toBeInTheDocument();
    // La columna Estado está oculta en la card.
    expect(screen.queryByText('Activo')).not.toBeInTheDocument();
  });

  it('mantiene el footer (paginación) debajo de la tabla', () => {
    renderTable({ footer: <span>Página 1 de 3</span> });
    expect(screen.getByText('Página 1 de 3')).toBeInTheDocument();
  });
});
