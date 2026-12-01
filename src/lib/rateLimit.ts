// In-memory fixed-window rate limiter.
// Best-effort only: on serverless hosts each instance has its own Map, so the
// limit is not global (Req 7.11). A provider-side spending limit is the real backstop.

export interface RateLimitResult {
  allowed: boolean;
  /** Seconds until the window resets (always >= 1 when not allowed). */
  retryAfterSeconds: number;
}

interface Entry {
  count: number;
  resetAt: number;
}

export interface RateLimiter {
  check(key: string, now?: number): RateLimitResult;
  reset(): void;
  size(): number;
}

export function createRateLimiter(options: {
  limit: number;
  windowMs: number;
  /** Prune expired entries whenever the map grows past this size. */
  pruneThreshold?: number;
}): RateLimiter {
  const { limit, windowMs, pruneThreshold = 1000 } = options;
  const entries = new Map<string, Entry>();

  function prune(now: number): void {
    for (const [key, entry] of entries) {
      if (entry.resetAt <= now) entries.delete(key);
    }
  }

  return {
    check(key, now = Date.now()) {
      if (entries.size > pruneThreshold) prune(now);

      let entry = entries.get(key);
      if (!entry || entry.resetAt <= now) {
        entry = { count: 0, resetAt: now + windowMs };
        entries.set(key, entry);
      }
      entry.count += 1;

      if (entry.count > limit) {
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
        };
      }
      return { allowed: true, retryAfterSeconds: 0 };
    },
    reset() {
      entries.clear();
    },
    size() {
      return entries.size;
    },
  };
}

/** Shared limiter for POST /api/analyze: 10 requests per 60 s per IP. */
export const analyzeRateLimiter = createRateLimiter({ limit: 10, windowMs: 60_000 });

/** Test helper: clears the shared analyze limiter. */
export function resetAnalyzeRateLimiterForTests(): void {
  analyzeRateLimiter.reset();
}

/**
 * Shared limiter for POST /api/madame-clause: 10 requests per 60 s per IP.
 * Separate from the analyze limiter, so chatting never uses up analysis
 * requests and vice versa (Requirement 22.2).
 */
export const madameRateLimiter = createRateLimiter({ limit: 10, windowMs: 60_000 });

/** Test helper: clears the shared Madame Clause limiter. */
export function resetMadameRateLimiterForTests(): void {
  madameRateLimiter.reset();
}
