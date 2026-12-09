import React, { useEffect, useState } from 'react';
import { subscribeLoading } from '../utils/loadingBus';
import styles from './GlobalLoadingBar.module.css';

/**
 * Thin indeterminate bar shown while a mutation is in flight. It is driven by
 * the API client, so a page cannot forget to show loading feedback.
 */
const GlobalLoadingBar: React.FC = () => {
  const [pending, setPending] = useState(0);

  useEffect(() => subscribeLoading(setPending), []);

  if (pending === 0) return null;

  return (
    <div
      className={styles.track}
      role="progressbar"
      aria-label="Procesando solicitud"
      aria-valuetext="Procesando"
    >
      <div className={styles.bar} />
    </div>
  );
};

export default GlobalLoadingBar;
