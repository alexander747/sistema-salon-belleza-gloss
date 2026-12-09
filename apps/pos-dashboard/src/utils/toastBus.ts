export type ToastSeverity = 'success' | 'error' | 'info' | 'warning';

export interface ToastItem {
  id: number;
  message: string;
  severity: ToastSeverity;
}

type ToastListener = (toast: ToastItem) => void;

const listeners = new Set<ToastListener>();
let nextId = 1;

/** Publishes a toast from anywhere (API interceptors, pages, etc.). */
export function showToast(message: string, severity: ToastSeverity = 'success'): void {
  const text = message?.trim();
  if (!text) return;
  const toast: ToastItem = { id: nextId++, message: text, severity };
  listeners.forEach((listener) => listener(toast));
}

export function subscribeToasts(listener: ToastListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
