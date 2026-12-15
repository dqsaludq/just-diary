interface RateBucket {
  timestamps: number[];
}

const buckets = new Map<string, RateBucket>();
let lastPrune = Date.now();

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAfterSeconds: number;
}

/**
 * Sliding-window in-memory rate limiter for single-instance/serverless protection.
 * Keys are typically `${route}:${userIdOrIp}`.
 */
export function checkRateLimit(
  key: string,
  limit: number = 30,
  windowMs: number = 60_000
): RateLimitResult {
  const now = Date.now();

  if (now - lastPrune > 5 * 60_000) {
    for (const [k, b] of buckets.entries()) {
      const fresh = b.timestamps.filter((t) => now - t < windowMs);
      if (fresh.length === 0) buckets.delete(k);
      else b.timestamps = fresh;
    }
    lastPrune = now;
  }

  const bucket = buckets.get(key) ?? { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((t) => now - t < windowMs);

  if (bucket.timestamps.length >= limit) {
    const oldest = bucket.timestamps[0] ?? now;
    const resetAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    buckets.set(key, bucket);
    return {
      allowed: false,
      remaining: 0,
      resetAfterSeconds,
    };
  }

  bucket.timestamps.push(now);
  buckets.set(key, bucket);
  return {
    allowed: true,
    remaining: Math.max(0, limit - bucket.timestamps.length),
    resetAfterSeconds: Math.ceil(windowMs / 1000),
  };
}
