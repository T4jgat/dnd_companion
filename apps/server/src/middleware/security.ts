import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';

export function isAllowedOrigin(origin?: string): boolean {
  if (!origin) return true;
  const configured = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  if (configured.includes(origin)) return true;

  try {
    const url = new URL(origin);
    if (!['http:', 'https:'].includes(url.protocol)) return false;
    const host = url.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.local')) return true;
    const octets = host.split('.').map(Number);
    if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
    return octets[0] === 10 || octets[0] === 127 ||
      (octets[0] === 192 && octets[1] === 168) ||
      (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31);
  } catch {
    return false;
  }
}

export function createCsrfMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (req.headers.authorization?.startsWith('Bearer ')) return next();
    if (!req.cookies?.session_token) return next();

    const cookieToken = req.cookies?.csrf_token as string | undefined;
    const headerToken = req.headers['x-csrf-token'] as string | undefined;
    if (!cookieToken || !headerToken || cookieToken.length !== headerToken.length ||
      !crypto.timingSafeEqual(Buffer.from(cookieToken), Buffer.from(headerToken))) {
      res.status(403).json({ code: 'CSRF_VALIDATION_FAILED', message: 'CSRF-токен отсутствует или недействителен' });
      return;
    }
    next();
  };
}

export function createRateLimiter(limit: number, windowMs: number) {
  const entries = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const entry = entries.get(key);
    if (!entry || entry.resetAt <= now) {
      entries.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    entry.count += 1;
    if (entry.count > limit) {
      res.setHeader('Retry-After', Math.ceil((entry.resetAt - now) / 1000));
      res.status(429).json({ code: 'RATE_LIMITED', message: 'Слишком много попыток. Повторите позже.' });
      return;
    }
    next();
  };
}

export function issueSessionCookies(res: Response, sessionToken: string): string {
  const csrfToken = crypto.randomBytes(24).toString('base64url');
  const secure = process.env.COOKIE_SECURE === 'true';
  const common = { sameSite: 'strict' as const, secure, maxAge: 30 * 24 * 60 * 60 * 1000, path: '/' };
  res.cookie('session_token', sessionToken, { ...common, httpOnly: true });
  res.cookie('csrf_token', csrfToken, { ...common, httpOnly: false });
  return csrfToken;
}
