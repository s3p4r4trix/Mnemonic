import { checkAndIncrementRateLimit } from './rate-limit.ts';
import type { D1Database, ScoreBucketRow, WorkerEnv } from './types.ts';
import { checkAndRecordDailySubmission, recordUsageMetrics } from './usage.ts';
import {
  buildPercentileResponse,
  MAX_BODY_BYTES,
  validatePercentileQuery,
  validateRunSubmission,
} from './validation.ts';

interface BucketDbRow {
  readonly score_bucket: number;
  readonly count: number;
}

function parseAllowedOrigins(raw: string | undefined): readonly string[] {
  const defaults = ['https://s3p4r4trix.github.io'];
  if (!raw || raw.trim().length === 0) return defaults;
  return raw
    .split(',')
    .map(origin => origin.trim())
    .filter(origin => origin.length > 0);
}

function isLocalhostOrigin(origin: string): boolean {
  return /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origin);
}

function resolveCorsOrigin(request: Request, env: WorkerEnv): string | null {
  const origin = request.headers.get('Origin');
  if (!origin) return null;
  const allowed = parseAllowedOrigins(env.ALLOWED_ORIGINS);
  const allowLocalhost = env.ALLOW_LOCALHOST_ORIGINS === 'true';
  if (allowed.includes(origin) || (allowLocalhost && isLocalhostOrigin(origin))) {
    return origin;
  }
  return null;
}

function corsHeaders(corsOrigin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (corsOrigin) {
    headers['Access-Control-Allow-Origin'] = corsOrigin;
  }
  return headers;
}

function jsonResponse(
  status: number,
  body: unknown,
  corsOrigin: string | null,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders(corsOrigin),
      ...extraHeaders,
    },
  });
}

async function fetchBuckets(
  db: D1Database,
  runKind: string,
  mode: string,
  dateKeyOrAll: string
): Promise<ScoreBucketRow[]> {
  const result = await db
    .prepare(
      `SELECT score_bucket, SUM(count) AS count
       FROM score_buckets
       WHERE run_kind = ? AND mode = ? AND date_key_or_all = ?
       GROUP BY score_bucket
       ORDER BY score_bucket ASC`
    )
    .bind(runKind, mode, dateKeyOrAll)
    .all<BucketDbRow>();

  return (result.results ?? []).map(row => ({
    scoreBucket: Number(row.score_bucket),
    count: Number(row.count),
  }));
}

function extractCountryCode(request: Request): string {
  const cfCountry = (request as Request & { cf?: { country?: unknown } }).cf?.country;
  const raw =
    typeof cfCountry === 'string'
      ? cfCountry
      : request.headers.get('CF-IPCountry') ?? '';
  const code = raw.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code) || code === 'XX' || code === 'T1') {
    return 'XX';
  }
  return code;
}

async function readJsonBodyLimited(request: Request): Promise<
  | { readonly ok: true; readonly body: unknown }
  | { readonly ok: false; readonly status: number; readonly code: string; readonly error: string }
> {
  const contentLength = Number(request.headers.get('Content-Length') || '0');
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return { ok: false, status: 413, code: 'PAYLOAD_TOO_LARGE', error: 'Request body exceeds 2048 bytes.' };
  }

  if (!request.body) {
    return { ok: false, status: 400, code: 'INVALID_JSON', error: 'Request body must be valid JSON.' };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_BODY_BYTES) {
        await reader.cancel();
        return { ok: false, status: 413, code: 'PAYLOAD_TOO_LARGE', error: 'Request body exceeds 2048 bytes.' };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400, code: 'INVALID_BODY', error: 'Unable to read request body.' };
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(combined);
    return { ok: true, body: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400, code: 'INVALID_JSON', error: 'Request body must be valid JSON.' };
  }
}

export async function handleRequest(
  request: Request,
  env: WorkerEnv,
  now: Date = new Date()
): Promise<Response> {
  const url = new URL(request.url);
  const corsOrigin = resolveCorsOrigin(request, env);
  const requestOrigin = request.headers.get('Origin');

  if (requestOrigin && !corsOrigin) {
    return jsonResponse(403, { code: 'FORBIDDEN_ORIGIN', error: 'Origin is not allowed.' }, null);
  }

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(corsOrigin) });
  }

  if (request.method === 'GET' && url.pathname === '/v1/health') {
    return jsonResponse(200, { ok: true }, corsOrigin);
  }

  const salt = env.RATE_LIMIT_SALT || 'mnemonic-default-salt';

  if (request.method === 'POST' && url.pathname === '/v1/runs') {
    const rate = await checkAndIncrementRateLimit(env.DB, request, 'submit', salt, now);
    if (!rate.allowed) {
      return jsonResponse(
        429,
        { code: 'RATE_LIMITED', error: 'Too many run submissions. Please try again later.' },
        corsOrigin,
        { 'Retry-After': String(rate.retryAfterSeconds) }
      );
    }

    const parsed = await readJsonBodyLimited(request);
    if (!parsed.ok) {
      return jsonResponse(parsed.status, { code: parsed.code, error: parsed.error }, corsOrigin);
    }

    const validation = validateRunSubmission(parsed.body, now);
    if (!validation.ok) {
      return jsonResponse(
        validation.status,
        { code: validation.code, error: validation.error },
        corsOrigin
      );
    }

    const { runKind, mode, dateKeyOrAll, scoreBucket, bucketWidth } = validation.value;
    let shouldPersistRun = true;
    if (runKind === 'daily') {
      const dailyGate = await checkAndRecordDailySubmission(env.DB, request, dateKeyOrAll, salt, now);
      shouldPersistRun = dailyGate.accepted;
    }

    if (shouldPersistRun) {
      const country = extractCountryCode(request);
      await env.DB
        .prepare(
          `INSERT INTO score_buckets (run_kind, mode, date_key_or_all, score_bucket, country, count)
           VALUES (?, ?, ?, ?, ?, 1)
           ON CONFLICT(run_kind, mode, date_key_or_all, score_bucket, country) DO UPDATE SET
             count = count + 1,
             updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')`
        )
        .bind(runKind, mode, dateKeyOrAll, scoreBucket, country)
        .run();

      await recordUsageMetrics(env.DB, request, salt, now);
    }

    const buckets = await fetchBuckets(env.DB, runKind, mode, dateKeyOrAll);
    const payload = buildPercentileResponse(
      { runKind, mode, dateKeyOrAll, scoreBucket, bucketWidth },
      buckets
    );
    return jsonResponse(200, payload, corsOrigin);
  }

  if (request.method === 'GET' && url.pathname === '/v1/percentiles') {
    const rate = await checkAndIncrementRateLimit(env.DB, request, 'read', salt, now);
    if (!rate.allowed) {
      return jsonResponse(
        429,
        { code: 'RATE_LIMITED', error: 'Too many percentile lookups. Please try again shortly.' },
        corsOrigin,
        { 'Retry-After': String(rate.retryAfterSeconds) }
      );
    }

    const validation = validatePercentileQuery(url);
    if (!validation.ok) {
      return jsonResponse(
        validation.status,
        { code: validation.code, error: validation.error },
        corsOrigin
      );
    }

    const q = validation.value;
    const buckets = await fetchBuckets(env.DB, q.runKind, q.mode, q.dateKeyOrAll);
    const payload = buildPercentileResponse(q, buckets);
    return jsonResponse(200, payload, corsOrigin);
  }

  return jsonResponse(404, { code: 'NOT_FOUND', error: 'Endpoint not found.' }, corsOrigin);
}

export default {
  fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return handleRequest(request, env);
  },
};
