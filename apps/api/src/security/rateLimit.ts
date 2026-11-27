import type { NextFunction, Request, Response } from 'express';

export function createRateLimiter(windowMs: number, maxRequests: number) {
  const hits = new Map<string, number[]>();

  // Periodic cleanup to avoid unbounded growth
  const interval = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, timestamps] of hits.entries()) {
      const filtered = timestamps.filter((t) => t > cutoff);
      if (filtered.length === 0) {
        hits.delete(key);
      } else {
        hits.set(key, filtered);
      }
    }
  }, Math.max(30000, windowMs));
  interval.unref();

  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${ip}:${req.baseUrl}`;
    const now = Date.now();
    const cutoff = now - windowMs;

    const list = (hits.get(key) ?? []).filter((t) => t > cutoff);
    if (list.length >= maxRequests) {
      res.status(429).json({
        error: 'Muitas requisições em sequência. Aguarde alguns segundos e tente novamente.',
      });
      return;
    }

    list.push(now);
    hits.set(key, list);
    next();
  };
}
