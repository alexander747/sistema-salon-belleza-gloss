import React, { useEffect, useState } from 'react';
import Snackbar from '@mui/material/Snackbar';
import Alert from '@mui/material/Alert';
import { subscribeToasts, type ToastItem } from '../utils/toastBus';

/**
 * Global toast for backend messages. The API client emits one success toast
 * per mutation and one error toast per failed request, so every action tells
 * the user what happened even if the page has no inline feedback.
 */
const Toaster: React.FC = () => {
  const [queue, setQueue] = useState<ToastItem[]>([]);

  useEffect(() => subscribeToasts((toast) => setQueue((prev) => [...prev, toast])), []);

  const current = queue[0];
  const close = () => setQueue((prev) => prev.slice(1));

  if (!current) return null;

  return (
    <Snackbar
      key={current.id}
      open
      autoHideDuration={5000}
      onClose={close}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
    >
      <Alert
        severity={current.severity}
        variant="filled"
        onClose={close}
        sx={{ width: '100%', fontSize: '0.875rem', boxShadow: 6 }}
      >
        {current.message}
      </Alert>
    </Snackbar>
  );
};

export default Toaster;
