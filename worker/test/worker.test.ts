import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';
import type { D1Database, D1PreparedStatement, D1Result } from '../src/types.ts';
import { DAILY_SUBMISSION_CAP_PER_IP } from '../src/usage.ts';
import {
  computeMaxScoreForLevel,
  computeMinElapsedMs,
  computeMinScoreForLevel,
  sequenceLengthForLevel,
  validateRunSubmission,
} from '../src/validation.ts';
import { handleRequest } from '../src/worker.ts';
import { MemoryD1Database } from './memory-d1.ts';

const NOW = new Date('2026-12-03T12:00:00.000Z');

function makeEnv(db: MemoryD1Database, allowLocalhost = false) {
  return {
    DB: db,
    ALLOWED_ORIGINS: 'https://s3p4r4trix.github.io',
    ...(allowLocalhost ? { ALLOW_LOCALHOST_ORIGINS: 'true' } : {}),
    RATE_LIMIT_SALT: 'test-salt',
  };
}

function makePost(body: unknown, headers: Record<string, string> = {}) {
  return new Request('https://api.example.com/v1/runs', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://s3p4r4trix.github.io',
      'CF-Connecting-IP': '203.0.113.10',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function makeGet(path: string, headers: Record<string, string> = {}) {
  return new Request(`https://api.example.com${path}`, {
    method: 'GET',
    headers: {
      Origin: 'https://s3p4r4trix.github.io',
      'CF-Connecting-IP': '203.0.113.10',
      ...headers,
    },
  });
}

describe('validation physics', () => {
  it('mirrors the app level curve: +1 tile per level to 8, then +1 every 2 levels', () => {
    const lengths = Array.from({ length: 12 }, (_, i) => sequenceLengthForLevel(i + 1));
    assert.deepEqual(lengths, [3, 4, 5, 6, 7, 8, 8, 9, 9, 10, 10, 11]);
    assert.equal(sequenceLengthForLevel(30), 20);
  });


  it('computes exact max score for Classic and Strict Order', () => {
    assert.equal(computeMaxScoreForLevel('classic', 1, false), 0);
    // Level 1 cleared (3 tiles * 2 * 1 = 6), failed Level 2
    assert.equal(computeMaxScoreForLevel('classic', 2, false), 6);
    // Level 1 (6) + Level 2 (4 * 2 * 1.25 = 10) = 16
    assert.equal(computeMaxScoreForLevel('classic', 3, false), 16);
    // Legacy Decoys +50%: Level 1 = round(6 * 1.5) = 9, Level 2 = round(10 * 1.5) = 15 -> 24
    assert.equal(computeMaxScoreForLevel('classic', 3, true), 24);
    // Speed x1.25: Level 1 = round(6 * 1.25) = 8, Level 2 = round(10 * 1.25) = 13 -> 21
    assert.equal(computeMaxScoreForLevel('classic', 3, false, 'speed'), 21);
    // Relaxed x0.8: Level 1 = round(6 * 0.8) = 5, Level 2 = round(10 * 0.8) = 8 -> 13
    assert.equal(computeMaxScoreForLevel('classic', 3, false, 'relaxed'), 13);
    // Strict reaches 2.5x max streak
    assert.ok(computeMaxScoreForLevel('strict', 10, false) > computeMaxScoreForLevel('classic', 10, false));
  });

  it('rejects impossible score, too-short elapsedMs, and stale daily dates', () => {
    const forgedScore = validateRunSubmission(
      {
        runKind: 'ranked',
        mode: 'classic',
        dateKeyOrAll: 'all',
        score: 9, // max at level 2 on Speed is round(6 * 1.25) = 8
        level: 2,
        speedPreset: 'speed',
        usedDecoys: false,
        elapsedMs: 10000,
      },
      NOW
    );
    assert.equal(forgedScore.ok, false);
    if (!forgedScore.ok) assert.equal(forgedScore.code, 'SCORE_EXCEEDS_MAX');

    const minMs = computeMinElapsedMs('ranked', 'classic', 3, 'normal', false);
    const tooFast = validateRunSubmission(
      {
        runKind: 'ranked',
        mode: 'classic',
        dateKeyOrAll: 'all',
        score: 16,
        level: 3,
        speedPreset: 'normal',
        usedDecoys: false,
        elapsedMs: minMs - 1,
      },
      NOW
    );
    assert.equal(tooFast.ok, false);
    if (!tooFast.ok) assert.equal(tooFast.code, 'ELAPSED_TOO_SHORT');

    const staleDaily = validateRunSubmission(
      {
        runKind: 'daily',
        mode: 'classic',
        dateKeyOrAll: '2026-11-30',
        score: 6,
        level: 2,
        speedPreset: 'normal',
        usedDecoys: false,
        elapsedMs: 12000,
      },
      NOW
    );
    assert.equal(staleDaily.ok, false);
    if (!staleDaily.ok) assert.equal(staleDaily.code, 'STALE_DAILY_DATE');
  });

  it('treats usedDecoys as an optional legacy flag', () => {
    const base = {
      runKind: 'ranked',
      mode: 'classic',
      dateKeyOrAll: 'all',
      level: 3,
      speedPreset: 'normal',
      elapsedMs: 60000,
    } as const;

    // Current clients omit the flag (or send false) and are scored without the legacy multiplier
    const omitted = validateRunSubmission({ ...base, score: 16 }, NOW);
    assert.equal(omitted.ok, true);
    const omittedOverMax = validateRunSubmission({ ...base, score: 17 }, NOW);
    assert.equal(omittedOverMax.ok, false);
    if (!omittedOverMax.ok) assert.equal(omittedOverMax.code, 'SCORE_EXCEEDS_MAX');

    // Older cached clients that still played with Decoys keep validating against legacy +50% scoring
    const legacy = validateRunSubmission({ ...base, score: 24, usedDecoys: true }, NOW);
    assert.equal(legacy.ok, true);

    const badFlag = validateRunSubmission({ ...base, score: 16, usedDecoys: 'yes' }, NOW);
    assert.equal(badFlag.ok, false);
    if (!badFlag.ok) assert.equal(badFlag.code, 'INVALID_DECOYS_FLAG');

    const legacyDaily = validateRunSubmission(
      { ...base, runKind: 'daily', dateKeyOrAll: '2026-12-03', score: 16, usedDecoys: true },
      NOW
    );
    assert.equal(legacyDaily.ok, false);
    if (!legacyDaily.ok) assert.equal(legacyDaily.code, 'INVALID_DAILY_MODIFIERS');
  });

  it('accepts valid Span Test submissions and validates 0.1 steps', () => {
    const minSpanMs = computeMinElapsedMs('span-test', 'strict', 10, 'normal', false);
    const okSpan = validateRunSubmission(
      {
        runKind: 'span-test',
        mode: 'strict',
        dateKeyOrAll: 'all',
        score: 0,
        level: 10,
        convergedSpan: 5.4,
        speedPreset: 'normal',
        usedDecoys: false,
        elapsedMs: minSpanMs,
      },
      NOW
    );
    assert.equal(okSpan.ok, true);
    if (okSpan.ok) {
      assert.equal(okSpan.value.scoreBucket, 54);
      assert.equal(okSpan.value.bucketWidth, 1);
    }

    const badStep = validateRunSubmission(
      {
        runKind: 'span-test',
        mode: 'strict',
        dateKeyOrAll: 'all',
        score: 0,
        level: 10,
        convergedSpan: 5.45,
        speedPreset: 'normal',
        usedDecoys: false,
        elapsedMs: minSpanMs,
      },
      NOW
    );
    assert.equal(badStep.ok, false);
  });
});

describe('Worker HTTP routes, CORS, and rate limiting', () => {
  it('gates percentiles below 10 runs and computes midpoint percentiles once >= 10 runs exist', async () => {
    const db = new MemoryD1Database();
    const env = makeEnv(db);

    // Seed 8 runs below 10 threshold
    db.seedBucket('ranked', 'classic', 'all', 5, 4);
    db.seedBucket('ranked', 'classic', 'all', 10, 4);

    const r1 = await handleRequest(
      makePost({
        runKind: 'ranked',
        mode: 'classic',
        dateKeyOrAll: 'all',
        score: 16,
        level: 3,
        speedPreset: 'normal',
        usedDecoys: false,
        elapsedMs: 25000,
      }),
      env,
      NOW
    );
    assert.equal(r1.status, 200);
    const body1 = await r1.json();
    assert.equal(body1.totalRuns, 9);
    assert.equal(body1.percentile, null);
    assert.equal(body1.scoreBucket, 15);

    // 10th run crosses minSampleSize
    const r2 = await handleRequest(
      makePost({
        runKind: 'ranked',
        mode: 'classic',
        dateKeyOrAll: 'all',
        score: 16,
        level: 3,
        speedPreset: 'normal',
        usedDecoys: false,
        elapsedMs: 25000,
      }),
      env,
      NOW
    );
    assert.equal(r2.status, 200);
    const body2 = await r2.json();
    assert.equal(body2.totalRuns, 10);
    // 8 strictly below 15, 2 in bucket 15 -> (8 + 0.5*2)/10 = 90th percentile
    assert.equal(body2.percentile, 90);
    assert.deepEqual(body2.buckets, [
      { scoreBucket: 5, count: 4 },
      { scoreBucket: 10, count: 4 },
      { scoreBucket: 15, count: 2 },
    ]);

    // GET /v1/percentiles with score query returns same calculation
    const getRes = await handleRequest(
      makeGet('/v1/percentiles?runKind=ranked&mode=classic&dateKeyOrAll=all&score=12'),
      env,
      NOW
    );
    assert.equal(getRes.status, 200);
    const getBody = await getRes.json();
    assert.equal(getBody.scoreBucket, 10);
    // 4 below 10, 4 equal 10 -> (4 + 2)/10 = 60
    assert.equal(getBody.percentile, 60);
  });

  it('handles Daily Challenge and Span Test submissions and lookups', async () => {
    const db = new MemoryD1Database();
    const env = makeEnv(db);
    db.seedBucket('daily', 'classic', '2026-12-03', 15, 10);
    db.seedBucket('span-test', 'strict', 'all', 45, 5);
    db.seedBucket('span-test', 'strict', 'all', 55, 5);

    const dailyRes = await handleRequest(
      makePost({
        runKind: 'daily',
        mode: 'classic',
        dateKeyOrAll: '2026-12-03',
        score: 16,
        level: 3,
        speedPreset: 'normal',
        usedDecoys: false,
        elapsedMs: 25000,
      }),
      env,
      NOW
    );
    assert.equal(dailyRes.status, 200);
    const dailyBody = await dailyRes.json();
    assert.equal(dailyBody.totalRuns, 11);
    assert.equal(dailyBody.scoreBucket, 15);
    assert.equal(dailyBody.percentile, 50);

    const minSpanMs = computeMinElapsedMs('span-test', 'strict', 10, 'normal', false);
    const spanRes = await handleRequest(
      makePost({
        runKind: 'span-test',
        mode: 'strict',
        dateKeyOrAll: 'all',
        score: 0,
        level: 10,
        convergedSpan: 6.2,
        speedPreset: 'normal',
        usedDecoys: false,
        elapsedMs: minSpanMs + 1000,
      }),
      env,
      NOW
    );
    assert.equal(spanRes.status, 200);
    const spanBody = await spanRes.json();
    assert.equal(spanBody.totalRuns, 11);
    assert.equal(spanBody.scoreBucket, 62);
    // 10 below 62, 1 at 62 -> (10 + 0.5)/11 = 95
    assert.equal(spanBody.percentile, 95);
  });

  it('rejects disallowed CORS origins and enforces per-IP rate limits', async () => {
    const db = new MemoryD1Database();
    const env = makeEnv(db);

    const badOrigin = await handleRequest(
      makeGet('/v1/percentiles?runKind=ranked&mode=classic&dateKeyOrAll=all', {
        Origin: 'https://evil.example',
      }),
      env,
      NOW
    );
    assert.equal(badOrigin.status, 403);

    const localhostBlockedInProd = await handleRequest(
      new Request('https://api.example.com/v1/runs', {
        method: 'OPTIONS',
        headers: { Origin: 'http://127.0.0.1:4200' },
      }),
      env,
      NOW
    );
    assert.equal(localhostBlockedInProd.status, 403);

    const localhostPreflight = await handleRequest(
      new Request('https://api.example.com/v1/runs', {
        method: 'OPTIONS',
        headers: { Origin: 'http://127.0.0.1:4200' },
      }),
      makeEnv(db, true),
      NOW
    );
    assert.equal(localhostPreflight.status, 204);
    assert.equal(localhostPreflight.headers.get('Access-Control-Allow-Origin'), 'http://127.0.0.1:4200');

    // Oversized multi-chunk streamed body without Content-Length must be rejected with 413
    const oversizedStream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('x'.repeat(1500)));
        controller.enqueue(new TextEncoder().encode('y'.repeat(600)));
        controller.close();
      },
    });
    const oversizedRes = await handleRequest(
      new Request('https://api.example.com/v1/runs', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://s3p4r4trix.github.io',
          'CF-Connecting-IP': '203.0.113.11',
        },
        body: oversizedStream,
        duplex: 'half',
      } as RequestInit),
      env,
      NOW
    );
    assert.equal(oversizedRes.status, 413);

    // Invalid UTF-8 stream must return 400 INVALID_JSON
    const invalidUtf8Stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([0xff, 0xfe]));
        controller.close();
      },
    });
    const invalidUtf8Res = await handleRequest(
      new Request('https://api.example.com/v1/runs', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://s3p4r4trix.github.io',
          'CF-Connecting-IP': '203.0.113.12',
        },
        body: invalidUtf8Stream,
        duplex: 'half',
      } as RequestInit),
      env,
      NOW
    );
    assert.equal(invalidUtf8Res.status, 400);

    // Hit POST rate limit (30/hr)
    for (let i = 0; i < 30; i++) {
      const ok = await handleRequest(
        makePost({
          runKind: 'ranked',
          mode: 'classic',
          dateKeyOrAll: 'all',
          score: 0,
          level: 1,
          speedPreset: 'speed',
          usedDecoys: false,
          elapsedMs: 3000,
        }),
        env,
        NOW
      );
      assert.equal(ok.status, 200);
    }

    const throttled = await handleRequest(
      makePost({
        runKind: 'ranked',
        mode: 'classic',
        dateKeyOrAll: 'all',
        score: 0,
        level: 1,
        speedPreset: 'speed',
        usedDecoys: false,
        elapsedMs: 3000,
      }),
      env,
      NOW
    );
    assert.equal(throttled.status, 429);
    assert.equal(throttled.headers.get('Retry-After'), '3600');
  });

  it('logs valid ISO-2 country buckets without PII and aggregates global totals across countries', async () => {
    const db = new MemoryD1Database();
    const env = makeEnv(db);

    const reqWithCf = makePost({
      runKind: 'ranked',
      mode: 'classic',
      dateKeyOrAll: 'all',
      score: 6,
      level: 2,
      speedPreset: 'speed',
      usedDecoys: false,
      elapsedMs: 10000,
    });
    Object.defineProperty(reqWithCf, 'cf', { value: { country: 'de' } });
    assert.equal((await handleRequest(reqWithCf, env, NOW)).status, 200);

    const reqWithUnknown = makePost(
      {
        runKind: 'ranked',
        mode: 'classic',
        dateKeyOrAll: 'all',
        score: 6,
        level: 2,
        speedPreset: 'speed',
        usedDecoys: false,
        elapsedMs: 10000,
      },
      { 'CF-IPCountry': 'XX' }
    );
    const unknownRes = await handleRequest(reqWithUnknown, env, NOW);
    assert.equal(unknownRes.status, 200);
    const body = await unknownRes.json();

    assert.equal(db.buckets.get('ranked|classic|all|5|DE')?.count, 1);
    assert.equal(db.buckets.get('ranked|classic|all|5|XX')?.count, 1);
    assert.equal(body.totalRuns, 2);
    assert.deepEqual(body.buckets, [{ scoreBucket: 5, count: 2 }]);
  });

  it('enforces minimum mathematical score on ranked and daily runs', () => {
    assert.equal(computeMinScoreForLevel('classic', 1, false), 0);
    assert.equal(computeMinScoreForLevel('classic', 2, false), 3);
    assert.equal(computeMinScoreForLevel('classic', 2, true), 5);
    assert.equal(computeMinScoreForLevel('classic', 2, false, 'relaxed'), 2);
    assert.equal(computeMinScoreForLevel('strict', 2, false), 6);
    // Levels 1-9 clear 3, 4, 5, 6, 7, 8, 8, 9, 9 tiles (growth slows after 8 tiles)
    assert.equal(computeMinScoreForLevel('classic', 10, false), 59);
    // Speed x1.25 per round: 4 + 5 + 6 + 8 + 9 + 10 + 10 + 11 + 11 = 74
    assert.equal(computeMinScoreForLevel('classic', 10, false, 'speed'), 74);

    const lowClassic = validateRunSubmission(
      {
        runKind: 'ranked',
        mode: 'classic',
        dateKeyOrAll: 'all',
        score: 0,
        level: 10,
        speedPreset: 'speed',
        usedDecoys: false,
        elapsedMs: computeMinElapsedMs('ranked', 'classic', 10, 'speed', false),
      },
      NOW
    );
    assert.equal(lowClassic.ok, false);
    if (!lowClassic.ok) assert.equal(lowClassic.code, 'SCORE_BELOW_MIN');

    const lowStrict = validateRunSubmission(
      {
        runKind: 'ranked',
        mode: 'strict',
        dateKeyOrAll: 'all',
        score: 5,
        level: 2,
        speedPreset: 'speed',
        usedDecoys: false,
        elapsedMs: computeMinElapsedMs('ranked', 'strict', 2, 'speed', false),
      },
      NOW
    );
    assert.equal(lowStrict.ok, false);
    if (!lowStrict.ok) assert.equal(lowStrict.code, 'SCORE_BELOW_MIN');

    const validBoundary = validateRunSubmission(
      {
        runKind: 'ranked',
        mode: 'classic',
        dateKeyOrAll: 'all',
        score: 74,
        level: 10,
        speedPreset: 'speed',
        usedDecoys: false,
        elapsedMs: computeMinElapsedMs('ranked', 'classic', 10, 'speed', false),
      },
      NOW
    );
    assert.equal(validBoundary.ok, true);
  });

  it('caps daily submissions per IP at 5 per date while still returning 200 percentile readouts', async () => {
    const db = new MemoryD1Database();
    const env = makeEnv(db);

    for (let i = 0; i < DAILY_SUBMISSION_CAP_PER_IP + 2; i++) {
      const res = await handleRequest(
        makePost(
          {
            runKind: 'daily',
            mode: 'classic',
            dateKeyOrAll: '2026-12-03',
            score: 6,
            level: 2,
            speedPreset: 'normal',
            usedDecoys: false,
            elapsedMs: 12000,
          },
          { 'CF-Connecting-IP': '198.51.100.10' }
        ),
        env,
        NOW
      );
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.totalRuns, Math.min(i + 1, DAILY_SUBMISSION_CAP_PER_IP));
    }

    // A second household/network IP on the same day is still accepted.
    const otherIpRes = await handleRequest(
      makePost(
        {
          runKind: 'daily',
          mode: 'classic',
          dateKeyOrAll: '2026-12-03',
          score: 6,
          level: 2,
          speedPreset: 'normal',
          usedDecoys: false,
          elapsedMs: 12000,
        },
        { 'CF-Connecting-IP': '198.51.100.11' }
      ),
      env,
      NOW
    );
    assert.equal(otherIpRes.status, 200);
    const otherBody = await otherIpRes.json();
    assert.equal(otherBody.totalRuns, DAILY_SUBMISSION_CAP_PER_IP + 1);
    assert.equal(db.usageSummary.get('daily|2026-12-03')?.total_runs, DAILY_SUBMISSION_CAP_PER_IP + 1);
    assert.equal(db.usageSummary.get('daily|2026-12-03')?.unique_visitors, 2);
  });

  it('executes migrations 0001 and 0002 on real SQLite to track daily/monthly uniques and prune stale rows', async () => {
    const sqlite = new DatabaseSync(':memory:');
    sqlite.exec(readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8'));
    sqlite.exec(
      readFileSync(new URL('../migrations/0002_usage_and_daily_dedup.sql', import.meta.url), 'utf8')
    );

    const realDb: D1Database = {
      prepare(query: string): D1PreparedStatement {
        const stmt = sqlite.prepare(query);
        let params: unknown[] = [];
        return {
          bind(...values: unknown[]) {
            params = values;
            return this;
          },
          async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
            const row = (stmt.get(...params) as Record<string, unknown> | undefined) ?? null;
            if (!row) return null;
            return (colName ? (row[colName] ?? null) : row) as T | null;
          },
          async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
            return { success: true, results: stmt.all(...params) as T[] };
          },
          async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
            stmt.run(...params);
            return { success: true, results: [] };
          },
        };
      },
      async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
        const out: D1Result<T>[] = [];
        for (const statement of statements) {
          out.push(await statement.run<T>());
        }
        return out;
      },
    };

    const env = {
      DB: realDb,
      ALLOWED_ORIGINS: 'https://s3p4r4trix.github.io',
      RATE_LIMIT_SALT: 'sqlite-test-salt',
    };

    const day1 = new Date('2026-12-03T10:00:00.000Z');
    const day2 = new Date('2026-12-04T10:00:00.000Z');
    const dayFuture = new Date('2027-02-01T10:00:00.000Z');

    const rankedPayload = {
      runKind: 'ranked',
      mode: 'classic',
      dateKeyOrAll: 'all',
      score: 6,
      level: 2,
      speedPreset: 'speed',
      usedDecoys: false,
      elapsedMs: 10000,
    };

    // Day 1: 2 runs from IP A, 1 daily run from IP B -> 2 unique visitors, 3 total runs.
    assert.equal((await handleRequest(makePost(rankedPayload, { 'CF-Connecting-IP': '192.0.2.1' }), env, day1)).status, 200);
    assert.equal((await handleRequest(makePost(rankedPayload, { 'CF-Connecting-IP': '192.0.2.1' }), env, day1)).status, 200);
    assert.equal(
      (
        await handleRequest(
          makePost(
            {
              runKind: 'daily',
              mode: 'classic',
              dateKeyOrAll: '2026-12-03',
              score: 6,
              level: 2,
              speedPreset: 'normal',
              usedDecoys: false,
              elapsedMs: 12000,
            },
            { 'CF-Connecting-IP': '192.0.2.2' }
          ),
          env,
          day1
        )
      ).status,
      200
    );

    // Day 2 (same month): IP A returns -> day2 has 1 unique / 1 run, 2026-12 still has 2 unique / 4 runs.
    assert.equal((await handleRequest(makePost(rankedPayload, { 'CF-Connecting-IP': '192.0.2.1' }), env, day2)).status, 200);

    const summaries = (
      sqlite
        .prepare('SELECT period_kind, period_key, unique_visitors, total_runs FROM usage_summary ORDER BY period_kind, period_key')
        .all() as Array<{ period_kind: string; period_key: string; unique_visitors: number; total_runs: number }>
    ).map(row => ({ ...row }));
    assert.deepEqual(summaries, [
      { period_kind: 'daily', period_key: '2026-12-03', unique_visitors: 2, total_runs: 3 },
      { period_kind: 'daily', period_key: '2026-12-04', unique_visitors: 1, total_runs: 1 },
      { period_kind: 'monthly', period_key: '2026-12', unique_visitors: 2, total_runs: 4 },
    ]);

    // >45 days later: stale daily usage_visitors and >7d daily_submissions are pruned while usage_summary stays intact.
    assert.equal((await handleRequest(makePost({ ...rankedPayload }, { 'CF-Connecting-IP': '192.0.2.3' }), env, dayFuture)).status, 200);
    assert.equal(
      (
        await handleRequest(
          makePost(
            {
              runKind: 'daily',
              mode: 'classic',
              dateKeyOrAll: '2027-02-01',
              score: 6,
              level: 2,
              speedPreset: 'normal',
              usedDecoys: false,
              elapsedMs: 12000,
            },
            { 'CF-Connecting-IP': '192.0.2.3' }
          ),
          env,
          dayFuture
        )
      ).status,
      200
    );

    const staleDailyVisitors = sqlite
      .prepare("SELECT COUNT(*) AS c FROM usage_visitors WHERE period_kind = 'daily' AND period_key < '2026-12-18'")
      .get() as { c: number };
    assert.equal(staleDailyVisitors.c, 0);

    const staleDailyDedup = sqlite
      .prepare("SELECT COUNT(*) AS c FROM daily_submissions WHERE date_key < '2027-01-25'")
      .get() as { c: number };
    assert.equal(staleDailyDedup.c, 0);

    const preservedSummaries = sqlite
      .prepare('SELECT COUNT(*) AS c FROM usage_summary')
      .get() as { c: number };
    assert.equal(preservedSummaries.c, 5);
  });
});
