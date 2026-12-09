import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// Limpieza explícita por test: sin `globals: true` RTL no auto-registra su afterEach
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// jsdom no implementa matchMedia — framer-motion lo necesita y useMediaQuery (MUI) también.
// Nota: debe ser una función plana (NO vi.fn()): vi.restoreAllMocks() resetea los mocks de
// vitest tras cada test y dejaría matchMedia devolviendo undefined (MUI crashea leyendo .matches).
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }),
});

// ResizeObserver también lo usa framer-motion en algunos casos
class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}
if (!('ResizeObserver' in globalThis)) {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverMock;
}

// Node 26 exposes a built-in `localStorage` that is `undefined` unless the
// process is started with --localstorage-file, and it shadows jsdom's one.
// The app reads localStorage on every page (tokens, xSalonId, theme), so
// without this shim the whole suite crashes on Node 26 (the project targets
// Node 20/22, but developers run newer versions).
if (!(globalThis as { localStorage?: Storage }).localStorage) {
  const store = new Map<string, string>();
  const localStorageMock: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: localStorageMock,
    configurable: true,
  });
}
