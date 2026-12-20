import rateLimit from 'express-rate-limit';
import { config } from '../config.js';

export const apiLimiter = rateLimit({
  windowMs: config.rateLimitWindowMs,
  max: config.rateLimitMaxRequests,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down and try again shortly.' },
});

export const roomCreateLimiter = rateLimit({
  windowMs: 60_000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Room creation limit reached. Please wait a minute.' },
});

export const uploadLimiter = rateLimit({
  windowMs: 60_000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many uploads. Please wait before uploading again.' },
});

// Simple per-socket sliding window limiter for chat/reactions/sync spam protection
export class SocketRateLimiter {
  private buckets = new Map<string, number[]>();

  allow(key: string, maxEvents: number, windowMs: number): boolean {
    const now = Date.now();
    const history = (this.buckets.get(key) ?? []).filter((t) => now - t < windowMs);
    if (history.length >= maxEvents) {
      this.buckets.set(key, history);
      return false;
    }
    history.push(now);
    this.buckets.set(key, history);
    return true;
  }

  clearPrefix(prefix: string): void {
    for (const key of this.buckets.keys()) {
      if (key.startsWith(prefix)) {
        this.buckets.delete(key);
      }
    }
  }
}
