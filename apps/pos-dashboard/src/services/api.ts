import axios from 'axios';
import type { ApiResponse } from '@pos-final/types';
import { extractApiErrorMessage } from '../utils/apiErrors.js';
import { beginLoading, endLoading } from '../utils/loadingBus.js';
import { showToast } from '../utils/toastBus.js';

declare module 'axios' {
  export interface AxiosRequestConfig {
    /** Set on requests whose errors are shown inline (login) to avoid a toast. */
    skipToast?: boolean;
    /** Internal marker: this request started the global loading bar. */
    __loadingStarted?: boolean;
    /** Internal marker: 401 retry already attempted. */
    _retry?: boolean;
  }
}

const api = axios.create({
  baseURL: '/api',
  headers: { 'Content-Type': 'application/json' },
});

// Request interceptor: attach JWT, impersonation header and global loading.
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('accessToken');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  const xSalonId = localStorage.getItem('xSalonId');
  if (xSalonId) {
    config.headers['X-Salon-Id'] = xSalonId;
  }

  const method = (config.method ?? 'get').toLowerCase();
  if (method !== 'get' && !config.__loadingStarted) {
    config.__loadingStarted = true;
    beginLoading();
  }

  return config;
});

// Response interceptor: unwrap the standard envelope, notify the user and
// refresh the access token on 401.
let isRefreshing = false;
let pendingQueue: Array<{
  resolve: (token: string) => void;
  reject: (err: unknown) => void;
}> = [];

function isEnvelope(value: unknown): value is ApiResponse {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.success === 'boolean' &&
    typeof record.message === 'string' &&
    'data' in record
  );
}

/** Auth endpoints must never trigger the refresh-token flow on a 401. */
function isAuthRequest(url: string | undefined): boolean {
  if (!url) return false;
  return ['/auth/login', '/auth/refresh'].some((path) =>
    url.includes(path),
  );
}

api.interceptors.response.use(
  (response) => {
    if (response.config.__loadingStarted) endLoading();

    const envelope = response.data;
    if (isEnvelope(envelope)) {
      // Preserve every existing call site: list endpoints used to receive
      // `{ data, meta }`, so reconstruct that shape from the normalized
      // envelope (`data` array + `pagination`).
      response.data = envelope.pagination
        ? { data: envelope.data, meta: envelope.pagination }
        : envelope.data;
      // Expose the metadata for pages that want to show the server message.
      Object.assign(response, {
        apiMessage: envelope.message,
        apiPagination: envelope.pagination,
      });

      const method = (response.config.method ?? 'get').toLowerCase();
      if (method !== 'get' && !response.config.skipToast) {
        showToast(envelope.message, 'success');
      }
    }

    return response;
  },
  async (error) => {
    if (error.config?.__loadingStarted) endLoading();

    const originalRequest = error.config;
    const status = error.response?.status;

    if (status === 401 && originalRequest && !originalRequest._retry && !isAuthRequest(originalRequest.url)) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          pendingQueue.push({ resolve, reject });
        }).then((token) => {
          originalRequest.headers.Authorization = `Bearer ${token}`;
          // The retry is a new request: let the request interceptor start a
          // fresh loading entry instead of reusing the failed one.
          originalRequest.__loadingStarted = false;
          return api(originalRequest);
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const refreshToken = localStorage.getItem('refreshToken');
        if (!refreshToken) throw new Error('No refresh token');

        const { data: refreshEnvelope } = await axios.post('/api/auth/refresh', { refreshToken });
        const data = isEnvelope(refreshEnvelope) ? refreshEnvelope.data : refreshEnvelope;
        const newToken = (data as { accessToken?: string })?.accessToken;
        if (!newToken) throw new Error('Refresh inválido');

        localStorage.setItem('accessToken', newToken);
        const newRefreshToken = (data as { refreshToken?: string })?.refreshToken;
        if (newRefreshToken) localStorage.setItem('refreshToken', newRefreshToken);

        pendingQueue.forEach((p) => p.resolve(newToken));
        pendingQueue = [];

        originalRequest.headers.Authorization = `Bearer ${newToken}`;
        originalRequest.__loadingStarted = false;
        return api(originalRequest);
      } catch (refreshError) {
        pendingQueue.forEach((p) => p.reject(refreshError));
        pendingQueue = [];

        localStorage.removeItem('accessToken');
        localStorage.removeItem('refreshToken');
        localStorage.removeItem('xSalonId');
        showToast('Tu sesión expiró. Iniciá sesión de nuevo.', 'error');
        window.location.href = '/login';
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    if (!originalRequest?.skipToast) {
      showToast(extractApiErrorMessage(error, 'No se pudo completar la operación.'), 'error');
    }

    return Promise.reject(error);
  },
);

export default api;
