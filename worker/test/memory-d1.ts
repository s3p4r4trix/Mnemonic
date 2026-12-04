import type { D1Database, D1PreparedStatement, D1Result } from '../src/types.ts';

/**
 * In-memory D1Database test double matching migrations/0001_init.sql and 0002_usage_and_daily_dedup.sql queries.
 */
export class MemoryD1Database implements D1Database {
  readonly buckets = new Map<
    string,
    {
      run_kind: string;
      mode: string;
      date_key_or_all: string;
      score_bucket: number;
      country: string;
      count: number;
    }
  >();
  readonly rateLimits = new Map<
    string,
    { ip_hash: string; action: string; window_key: string; count: number }
  >();
  readonly dailySubmissions = new Map<
    string,
    { date_key: string; ip_hash: string; count: number }
  >();
  readonly usageVisitors = new Set<string>();
  readonly usageSummary = new Map<
    string,
    { period_kind: string; period_key: string; unique_visitors: number; total_runs: number }
  >();

  prepare(query: string): D1PreparedStatement {
    return new MemoryD1Statement(this, query.replace(/\s+/g, ' ').trim());
  }

  async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
    const out: D1Result<T>[] = [];
    for (const stmt of statements) {
      out.push(await stmt.run<T>());
    }
    return out;
  }

  seedBucket(
    runKind: string,
    mode: string,
    dateKeyOrAll: string,
    scoreBucket: number,
    count: number,
    country = 'XX'
  ): void {
    const key = `${runKind}|${mode}|${dateKeyOrAll}|${scoreBucket}|${country}`;
    this.buckets.set(key, {
      run_kind: runKind,
      mode,
      date_key_or_all: dateKeyOrAll,
      score_bucket: scoreBucket,
      country,
      count,
    });
  }
}

class MemoryD1Statement implements D1PreparedStatement {
  readonly #db: MemoryD1Database;
  readonly #sql: string;
  #params: unknown[] = [];

  constructor(db: MemoryD1Database, sql: string) {
    this.#db = db;
    this.#sql = sql;
  }

  bind(...values: unknown[]): D1PreparedStatement {
    this.#params = values;
    return this;
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const res = await this.all<T>();
    const row = res.results?.[0] ?? null;
    if (!row) return null;
    if (colName) {
      return ((row as Record<string, unknown>)[colName] ?? null) as T | null;
    }
    return row;
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    if (this.#sql.startsWith('INSERT INTO rate_limits')) {
      const [ipHash, action, windowKey] = this.#params as [string, string, string];
      const key = `${ipHash}|${action}|${windowKey}`;
      const existing = this.#db.rateLimits.get(key);
      const nextCount = (existing?.count ?? 0) + 1;
      this.#db.rateLimits.set(key, {
        ip_hash: ipHash,
        action,
        window_key: windowKey,
        count: nextCount,
      });
      return { success: true, results: [{ count: nextCount } as T] };
    }

    if (this.#sql.startsWith('INSERT INTO daily_submissions')) {
      const [dateKey, ipHash] = this.#params as [string, string];
      const key = `${dateKey}|${ipHash}`;
      const existing = this.#db.dailySubmissions.get(key);
      const nextCount = (existing?.count ?? 0) + 1;
      this.#db.dailySubmissions.set(key, {
        date_key: dateKey,
        ip_hash: ipHash,
        count: nextCount,
      });
      return { success: true, results: [{ count: nextCount } as T] };
    }

    if (this.#sql.startsWith('INSERT INTO usage_visitors')) {
      const [periodKind, periodKey, visitorHash] = this.#params as [string, string, string];
      const key = `${periodKind}|${periodKey}|${visitorHash}`;
      if (this.#db.usageVisitors.has(key)) {
        return { success: true, results: [] };
      }
      this.#db.usageVisitors.add(key);
      return { success: true, results: [{ inserted: 1 } as T] };
    }

    if (this.#sql.startsWith('SELECT score_bucket, SUM(count) AS count FROM score_buckets')) {
      const [runKind, mode, dateKeyOrAll] = this.#params as [string, string, string];
      const totals = new Map<number, number>();
      for (const b of this.#db.buckets.values()) {
        if (b.run_kind === runKind && b.mode === mode && b.date_key_or_all === dateKeyOrAll) {
          totals.set(b.score_bucket, (totals.get(b.score_bucket) ?? 0) + b.count);
        }
      }
      const rows = [...totals.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([score_bucket, count]) => ({ score_bucket, count }) as T);
      return { success: true, results: rows };
    }

    throw new Error(`Unsupported SQL in MemoryD1Database.all: ${this.#sql}`);
  }

  async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    if (this.#sql.startsWith('DELETE FROM rate_limits')) {
      const [action, cutoff] = this.#params as [string, string];
      for (const [key, row] of this.#db.rateLimits.entries()) {
        if (row.action === action && row.window_key < cutoff) {
          this.#db.rateLimits.delete(key);
        }
      }
      return { success: true, results: [] };
    }

    if (this.#sql.startsWith('DELETE FROM daily_submissions')) {
      const [cutoff] = this.#params as [string];
      for (const [key, row] of this.#db.dailySubmissions.entries()) {
        if (row.date_key < cutoff) {
          this.#db.dailySubmissions.delete(key);
        }
      }
      return { success: true, results: [] };
    }

    if (this.#sql.startsWith("DELETE FROM usage_visitors WHERE period_kind = 'daily'")) {
      const [cutoff] = this.#params as [string];
      for (const key of this.#db.usageVisitors) {
        const [kind, periodKey] = key.split('|');
        if (kind === 'daily' && periodKey < cutoff) {
          this.#db.usageVisitors.delete(key);
        }
      }
      return { success: true, results: [] };
    }

    if (this.#sql.startsWith("DELETE FROM usage_visitors WHERE period_kind = 'monthly'")) {
      const [cutoff] = this.#params as [string];
      for (const key of this.#db.usageVisitors) {
        const [kind, periodKey] = key.split('|');
        if (kind === 'monthly' && periodKey < cutoff) {
          this.#db.usageVisitors.delete(key);
        }
      }
      return { success: true, results: [] };
    }

    if (this.#sql.startsWith('INSERT INTO usage_summary')) {
      const [periodKind, periodKey, uniqueDelta] = this.#params as [string, string, number];
      const key = `${periodKind}|${periodKey}`;
      const existing = this.#db.usageSummary.get(key);
      this.#db.usageSummary.set(key, {
        period_kind: periodKind,
        period_key: periodKey,
        unique_visitors: (existing?.unique_visitors ?? 0) + Number(uniqueDelta),
        total_runs: (existing?.total_runs ?? 0) + 1,
      });
      return { success: true, results: [] };
    }

    if (this.#sql.startsWith('INSERT INTO score_buckets')) {
      const [runKind, mode, dateKeyOrAll, scoreBucket, country] = this.#params as [
        string,
        string,
        string,
        number,
        string,
      ];
      const key = `${runKind}|${mode}|${dateKeyOrAll}|${scoreBucket}|${country}`;
      const existing = this.#db.buckets.get(key);
      this.#db.buckets.set(key, {
        run_kind: runKind,
        mode,
        date_key_or_all: dateKeyOrAll,
        score_bucket: scoreBucket,
        country,
        count: (existing?.count ?? 0) + 1,
      });
      return { success: true, results: [] };
    }

    throw new Error(`Unsupported SQL in MemoryD1Database.run: ${this.#sql}`);
  }
}
