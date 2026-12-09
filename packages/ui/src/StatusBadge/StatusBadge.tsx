import React from 'react';
import styles from './StatusBadge.module.css';

export type StatusBadgeTone = 'success' | 'danger' | 'warning' | 'info' | 'neutral';

export interface StatusBadgeProps {
  tone?: StatusBadgeTone;
  children: React.ReactNode;
  /** Optional dot before the label. */
  dot?: boolean;
  title?: string;
}

/** Small status pill shared by every CRUD (Activo, Pendiente, Cancelada…). */
export const StatusBadge: React.FC<StatusBadgeProps> = ({
  tone = 'neutral',
  children,
  dot = true,
  title,
}) => (
  <span
    className={`${styles.badge} ${styles[tone]}`}
    title={title}
  >
    {dot && <span className={styles.dot} aria-hidden="true" />}
    {children}
  </span>
);
