import type { Request, Response, NextFunction } from 'express';
import { TooManyRequestsError } from '../../shared/errors';

interface Bucket {
  count: number;
  resetAt: number;
}

interface RateLimiterOptions {
  /** Window length in milliseconds. */
  windowMs: number;
  /** Maximum requests allowed inside the window. */
  max: number;
  /** Stable key for the bucket (IP, email, user id...). */
  key: (req: Request) => string;
  /** Optional message shown to the client. */
  message?: string;
}

/**
 * Small in-memory fixed-window rate limiter.
 *
 * Why not a dependency: the API runs as a single container today and the login
 * endpoint is the only thing being protected. If the API is ever scaled
 * horizontally this must move to Redis (or a shared store), because each
 * instance would otherwise count separately.
 *
 * The map is cleaned lazily (one sweep per window) so a long-running process
 * does not accumulate one entry per email forever.
 */
export function createRateLimiter(options: RateLimiterOptions) {
  const buckets = new Map<string, Bucket>();
  let lastSweep = Date.now();

  return function rateLimiter(req: Request, res: Response, next: NextFunction): void {
    const now = Date.now();

    if (now - lastSweep >= options.windowMs) {
      for (const [key, bucket] of buckets) {
        if (bucket.resetAt <= now) buckets.delete(key);
      }
      lastSweep = now;
    }

    const key = options.key(req);
    const bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    bucket.count += 1;

    if (bucket.count > options.max) {
      const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      throw new TooManyRequestsError(options.message, {
        code: 'RATE_LIMITED',
        retryAfter,
      });
    }

    next();
  };
}

/** Normalizes the key so `A@B.com ` and `a@b.com` share a bucket. */
function normalizeEmail(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function clientIp(req: Request): string {
  return req.ip ?? req.socket.remoteAddress ?? 'unknown';
}

/**
 * Login: 10 attempts per 15 min per IP+email. Enough for a typo-prone user,
 * too slow for credential stuffing.
 */
export const loginRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  key: (req) => `${clientIp(req)}|${normalizeEmail(req.body?.email)}`,
  message: 'Demasiados intentos de inicio de sesión. Esperá 15 minutos e intentá de nuevo.',
});

/**
 * Refresh: 60 rotations per 15 min per IP. A legit tab rotates every ~15 min;
 * 60 is generous and still caps a token-guessing loop.
 */
export const refreshRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 60,
  key: (req) => `${clientIp(req)}|refresh`,
  message: 'Demasiadas solicitudes de sesión. Esperá unos minutos.',
});
