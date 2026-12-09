import React, { useEffect, useState } from 'react';
import styles from './DataTable.module.css';

export interface DataTableColumn<T> {
  /** Stable key for the column (not the row field: render decides). */
  key: string;
  header: React.ReactNode;
  render: (row: T) => React.ReactNode;
  align?: 'left' | 'center' | 'right';
  width?: string;
  /** Label shown in the mobile card (defaults to `header` when it is a string). */
  mobileLabel?: string;
  /** Hide this column in the mobile card (it still shows on desktop). */
  mobileHidden?: boolean;
  /** The column used as the card title on mobile (defaults to the first one). */
  isTitle?: boolean;
}

export interface DataTableActions<T> {
  header?: string;
  render: (row: T) => React.ReactNode;
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  rows: T[];
  getRowId: (row: T) => string | number;
  /** Accessible name for the table / list. */
  ariaLabel: string;
  loading?: boolean;
  skeletonRows?: number;
  /** Error node shown instead of the rows. */
  error?: React.ReactNode;
  /** Empty node shown when there are no rows. */
  empty?: React.ReactNode;
  actions?: DataTableActions<T>;
  /** Pagination or summary below the table. */
  footer?: React.ReactNode;
  onRowClick?: (row: T) => void;
  rowClassName?: (row: T) => string;
  /** Accessible label for a clickable row. */
  rowAriaLabel?: (row: T) => string;
  dense?: boolean;
  /** Viewport width at which the table becomes a card list. */
  mobileBreakpoint?: number;
  className?: string;
}

function useIsNarrow(breakpoint: number): boolean {
  const query = `(max-width: ${breakpoint}px)`;
  const [narrow, setNarrow] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia(query);
    setNarrow(mql.matches);
    const handler = (event: MediaQueryListEvent) => setNarrow(event.matches);
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', handler);
      return () => mql.removeEventListener('change', handler);
    }
    // Safari < 14 fallback.
    mql.addListener(handler);
    return () => mql.removeListener(handler);
  }, [query]);

  return narrow;
}

function SkeletonRows({
  columns,
  rows,
  actions,
}: {
  columns: DataTableColumn<unknown>[];
  rows: number;
  actions?: DataTableActions<unknown>;
}) {
  return (
    <>
      {Array.from({ length: rows }, (_, rowIndex) => (
        <tr key={`skeleton-${rowIndex}`} className={styles.bodyRow} aria-hidden="true">
          {columns.map((column, columnIndex) => (
            <td key={column.key} className={styles.bodyCell}>
              <span
                className={styles.skeleton}
                style={{ width: `${Math.max(35, 80 - columnIndex * 8)}%` }}
              />
            </td>
          ))}
          {actions && (
            <td className={`${styles.bodyCell} ${styles.actionsCell}`}>
              <span className={styles.skeleton} style={{ width: '60%', marginLeft: 'auto' }} />
            </td>
          )}
        </tr>
      ))}
    </>
  );
}

/**
 * Single table system for every CRUD.
 *
 * - Desktop/tablet: semantic `<table>` with a sticky header, hover rows and an
 *   optional actions column.
 * - Phone: the same data as a card list (no horizontal scavenger hunt).
 * - Shared loading/empty/error states so a CRUD never looks "half-built".
 *
 * Deliberately dependency-free (no MUI) so it works in both React apps.
 */
export function DataTable<T>({
  columns,
  rows,
  getRowId,
  ariaLabel,
  loading = false,
  skeletonRows = 5,
  error,
  empty,
  actions,
  footer,
  onRowClick,
  rowClassName,
  rowAriaLabel,
  dense = false,
  mobileBreakpoint = 900,
  className,
}: DataTableProps<T>): React.ReactElement {
  const isNarrow = useIsNarrow(mobileBreakpoint);

  const wrapperClass = [styles.wrapper, className ?? ''].filter(Boolean).join(' ');
  const titleColumn = columns.find((column) => column.isTitle) ?? columns[0];
  const mobileColumns = columns.filter(
    (column) => column !== titleColumn && !column.mobileHidden,
  );

  const handleRowKeyDown = (event: React.KeyboardEvent<HTMLTableRowElement>, row: T) => {
    if (!onRowClick) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onRowClick(row);
    }
  };

  if (error) {
    return (
      <div className={wrapperClass}>
        <div className={styles.state} role="alert">
          {error}
        </div>
      </div>
    );
  }

  if (!loading && rows.length === 0) {
    return (
      <div className={wrapperClass}>
        <div className={styles.state}>{empty ?? 'No hay registros para mostrar.'}</div>
      </div>
    );
  }

  if (isNarrow) {
    return (
      <div className={wrapperClass}>
        {loading ? (
          <div className={styles.mobileList} aria-busy="true">
            {Array.from({ length: skeletonRows }, (_, index) => (
              <div key={`mobile-skeleton-${index}`} className={styles.mobileCard}>
                <span className={styles.skeleton} style={{ width: '45%', height: 18 }} />
                <span className={styles.skeleton} style={{ width: '80%' }} />
                <span className={styles.skeleton} style={{ width: '65%' }} />
              </div>
            ))}
          </div>
        ) : (
          <div className={styles.mobileList} role="list" aria-label={ariaLabel}>
            {rows.map((row) => {
              const clickable = Boolean(onRowClick);
              return (
                <div
                  key={getRowId(row)}
                  className={`${styles.mobileCard} ${
                    clickable ? styles.mobileCardClickable : ''
                  } ${rowClassName?.(row) ?? ''}`}
                  role="listitem"
                  onClick={clickable ? () => onRowClick?.(row) : undefined}
                  onKeyDown={
                    clickable
                      ? (event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            onRowClick?.(row);
                          }
                        }
                      : undefined
                  }
                  tabIndex={clickable ? 0 : undefined}
                  aria-label={rowAriaLabel?.(row)}
                >
                  {titleColumn && (
                    <div className={styles.mobileTitle}>{titleColumn.render(row)}</div>
                  )}
                  {mobileColumns.length > 0 && (
                    <dl className={styles.mobileGrid}>
                      {mobileColumns.map((column) => (
                        <div key={column.key} className={styles.mobileField}>
                          <dt className={styles.mobileLabel}>
                            {column.mobileLabel ??
                              (typeof column.header === 'string' ? column.header : column.key)}
                          </dt>
                          <dd className={styles.mobileValue}>{column.render(row)}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  {actions && (
                    <div
                      className={styles.mobileActions}
                      onClick={(event) => event.stopPropagation()}
                    >
                      {actions.render(row)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {footer && <div className={styles.footer}>{footer}</div>}
      </div>
    );
  }

  return (
    <div className={wrapperClass}>
      <div className={styles.tableScroll}>
        <table
          className={`${styles.table} ${dense ? styles.dense : ''}`}
          aria-label={ariaLabel}
          aria-busy={loading}
        >
          <thead>
            <tr className={styles.headRow}>
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className={styles.headCell}
                  style={{
                    width: column.width,
                    textAlign: column.align ?? 'left',
                  }}
                >
                  {column.header}
                </th>
              ))}
              {actions && (
                <th scope="col" className={`${styles.headCell} ${styles.actionsHead}`}>
                  {actions.header ?? 'Acciones'}
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <SkeletonRows
                columns={columns as DataTableColumn<unknown>[]}
                rows={skeletonRows}
                actions={actions as DataTableActions<unknown> | undefined}
              />
            ) : (
              rows.map((row) => {
                const clickable = Boolean(onRowClick);
                return (
                  <tr
                    key={getRowId(row)}
                    className={`${styles.bodyRow} ${
                      clickable ? styles.bodyRowClickable : ''
                    } ${rowClassName?.(row) ?? ''}`}
                    onClick={clickable ? () => onRowClick?.(row) : undefined}
                    onKeyDown={(event) => handleRowKeyDown(event, row)}
                    tabIndex={clickable ? 0 : undefined}
                    aria-label={rowAriaLabel?.(row)}
                  >
                    {columns.map((column) => (
                      <td
                        key={column.key}
                        className={styles.bodyCell}
                        style={{ textAlign: column.align ?? 'left' }}
                      >
                        {column.render(row)}
                      </td>
                    ))}
                    {actions && (
                      <td
                        className={`${styles.bodyCell} ${styles.actionsCell}`}
                        onClick={(event) => event.stopPropagation()}
                      >
                        {actions.render(row)}
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {footer && <div className={styles.footer}>{footer}</div>}
    </div>
  );
}


export interface DataTableActionButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'primary' | 'danger';
}

/** Shared row action button so every CRUD uses the same affordance. */
export function DataTableActionButton({
  variant = 'default',
  className,
  type = 'button',
  ...rest
}: DataTableActionButtonProps): React.ReactElement {
  const variantClass =
    variant === 'danger'
      ? styles.actionDanger
      : variant === 'primary'
        ? styles.actionPrimary
        : '';
  return (
    <button
      type={type}
      className={[styles.actionButton, variantClass, className ?? ''].filter(Boolean).join(' ')}
      {...rest}
    />
  );
}
