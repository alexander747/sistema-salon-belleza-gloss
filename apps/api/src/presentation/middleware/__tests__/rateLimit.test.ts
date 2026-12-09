import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Request, Response } from 'express';
import { createRateLimiter } from '../rateLimit';
import { TooManyRequestsError } from '../../../shared/errors';

function makeReq(email: string, ip = '10.0.0.1'): Request {
  return { body: { email }, ip, socket: { remoteAddress: ip } } as unknown as Request;
}

function makeRes() {
  return { setHeader: vi.fn() } as unknown as Response;
}

describe('createRateLimiter', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-06T12:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const limiter = () =>
    createRateLimiter({
      windowMs: 60_000,
      max: 2,
      key: (req) => `${req.ip}|${String((req.body as { email?: string })?.email ?? '')}`,
    });

  it('allows requests up to the limit', () => {
    const middleware = limiter();
    const req = makeReq('a@test.com');
    const res = makeRes();
    const next = vi.fn();

    middleware(req, res, next);
    middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(2);
  });

  it('throws 429 and sets Retry-After over the limit', () => {
    const middleware = limiter();
    const req = makeReq('a@test.com');
    const res = makeRes();
    const next = vi.fn();

    middleware(req, res, next);
    middleware(req, res, next);

    expect(() => middleware(req, res, next)).toThrow(TooManyRequestsError);
    expect(res.setHeader).toHaveBeenCalledWith('Retry-After', '60');
    expect(next).toHaveBeenCalledTimes(2);
  });

  it('resets after the window', () => {
    const middleware = limiter();
    const req = makeReq('a@test.com');
    const res = makeRes();
    const next = vi.fn();

    middleware(req, res, next);
    middleware(req, res, next);
    expect(() => middleware(req, res, next)).toThrow(TooManyRequestsError);

    vi.advanceTimersByTime(60_001);

    middleware(req, res, next);
    expect(next).toHaveBeenCalledTimes(3);
  });

  it('keeps independent buckets per key', () => {
    const middleware = limiter();
    const res = makeRes();
    const next = vi.fn();

    middleware(makeReq('a@test.com'), res, next);
    middleware(makeReq('a@test.com'), res, next);
    middleware(makeReq('b@test.com'), res, next);

    expect(next).toHaveBeenCalledTimes(3);
    expect(() => middleware(makeReq('a@test.com'), res, next)).toThrow(TooManyRequestsError);
  });
});
