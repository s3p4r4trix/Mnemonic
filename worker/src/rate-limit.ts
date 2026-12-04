import type { D1Database } from './types.ts';

export type RateLimitAction = 'submit' | 'read';

export const RATE_LIMITS: Record<
  RateLimitAction,
  { readonly maxRequests: number; readonly retryAfterSeconds: number }
> = {
  submit: { maxRequests: 30, retryAfterSeconds: 3600 },
  read: { maxRequests: 60, retryAfterSeconds: 60 },
};

export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly remaining: number;
  readonly retryAfterSeconds: number;
}

export function windowKeyForAction(action: RateLimitAction, now: Date): string {
  const iso = now.toISOString();
  return action === 'submit' ? iso.slice(0, 13) : iso.slice(0, 16);
}

/**
 * Extracts the client IP from Cloudflare or proxy headers without storing raw IP addresses.
 */
export function extractClientIp(request: Request): string {
  const cfIp = request.headers.get('CF-Connecting-IP')?.trim();
  if (cfIp) return cfIp;
  const forwarded = request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim();
  if (forwarded) return forwarded;
  return 'unknown';
}

/**
 * Hashes the client IP with a salt and current window so no raw IP PII is persisted.
 */
export async function hashClientIp(
  ip: string,
  salt: string,
  windowKey: string
): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${windowKey}:${ip}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Enforces an atomic fixed-window per-IP rate limit in D1.
 */
export async function checkAndIncrementRateLimit(
  db: D1Database,
  request: Request,
  action: RateLimitAction,
  salt: string,
  now: Date = new Date()
): Promise<RateLimitDecision> {
  const { maxRequests, retryAfterSeconds } = RATE_LIMITS[action];
  const windowKey = windowKeyForAction(action, now);
  const ipHash = await hashClientIp(extractClientIp(request), salt, windowKey);

  const row = await db
    .prepare(
      `INSERT INTO rate_limits (ip_hash, action, window_key, count)
       VALUES (?, ?, ?, 1)
       ON CONFLICT(ip_hash, action, window_key) DO UPDATE SET
         count = count + 1
       RETURNING count`
    )
    .bind(ipHash, action, windowKey)
    .first<{ count: number }>();

  const count = Number(row?.count ?? 1);
  if (count === 1) {
    // Best-effort cleanup of stale windows on first hit in a new bucket.
    await db
      .prepare('DELETE FROM rate_limits WHERE action = ? AND window_key < ?')
      .bind(action, windowKey)
      .run();
  }

  return {
    allowed: count <= maxRequests,
    remaining: Math.max(0, maxRequests - count),
    retryAfterSeconds,
  };
}
