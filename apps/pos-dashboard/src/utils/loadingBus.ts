type LoadingListener = (pending: number) => void;

let pending = 0;
const listeners = new Set<LoadingListener>();

function emit(): void {
  listeners.forEach((listener) => listener(pending));
}

/** Marks the start of a backend request that should show the global bar. */
export function beginLoading(): void {
  pending += 1;
  emit();
}

/** Marks the end of a request (never goes below zero). */
export function endLoading(): void {
  pending = Math.max(0, pending - 1);
  emit();
}

export function subscribeLoading(listener: LoadingListener): () => void {
  listeners.add(listener);
  listener(pending);
  return () => listeners.delete(listener);
}
