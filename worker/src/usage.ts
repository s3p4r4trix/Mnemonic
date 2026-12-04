import { extractClientIp, hashClientIp } from './rate-limit.ts';
import type { D1Database } from './types.ts';

export const DAILY_SUBMISSION_CAP_PER_IP = 5;
const DAILY_DEDUP_RETENTION_DAYS = 7;
const USAGE_DAILY_RETENTION_DAYS = 45;
const USAGE_MONTHLY_RETENTION_MONTHS = 14;

export interface DailySubmissionDecision {
  readonly accepted: boolean;
  readonly count: number;
}

function utcDateKeyOffset(now: Date, deltaDays: number): string {
  const shifted = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + deltaDays)
  );
  return shifted.toISOString().slice(0, 10);
}

function utcMonthKeyOffset(now: Date, deltaMonths: number): string {
  const shifted = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + deltaMonths, 1));
  return shifted.toISOString().slice(0, 7);
}

/**
 * Enforces a household-safe per-IP daily submission cap for Daily Challenge runs.
 */
export async function checkAndRecordDailySubmission(
  db: D1Database,
  request: Request,
  dateKey: string,
  salt: string,
  now: Date = new Date()
): Promise<DailySubmissionDecision> {
  const ipHash = await hashClientIp(extractClientIp(request), salt, `daily-dedup:${dateKey}`);
  const row = await db
    .prepare(
      `INSERT INTO daily_submissions (date_key, ip_hash, count)
       VALUES (?, ?, 1)
       ON CONFLICT(date_key, ip_hash) DO UPDATE SET
         count = count + 1
       RETURNING count`
    )
    .bind(dateKey, ipHash)
    .first<{ count: number }>();

  const count = Number(row?.count ?? 1);
  if (count === 1) {
    await db
      .prepare('DELETE FROM daily_submissions WHERE date_key < ?')
      .bind(utcDateKeyOffset(now, -DAILY_DEDUP_RETENTION_DAYS))
      .run();
  }

  return {
    accepted: count <= DAILY_SUBMISSION_CAP_PER_IP,
    count,
  };
}

/**
 * Records rotating period-scoped unique visitors and aggregate daily/monthly run counts in D1.
 */
export async function recordUsageMetrics(
  db: D1Database,
  request: Request,
  salt: string,
  now: Date = new Date()
): Promise<void> {
  const ip = extractClientIp(request);
  const dayKey = now.toISOString().slice(0, 10);
  const monthKey = dayKey.slice(0, 7);

  const [dailyHash, monthlyHash] = await Promise.all([
    hashClientIp(ip, salt, `usage:daily:${dayKey}`),
    hashClientIp(ip, salt, `usage:monthly:${monthKey}`),
  ]);

  const visitorSql = `INSERT INTO usage_visitors (period_kind, period_key, visitor_hash)
     VALUES (?, ?, ?)
     ON CONFLICT DO NOTHING
     RETURNING 1 AS inserted`;

  const [dailyVisitor, monthlyVisitor] = await Promise.all([
    db.prepare(visitorSql).bind('daily', dayKey, dailyHash).first<{ inserted: number }>(),
    db.prepare(visitorSql).bind('monthly', monthKey, monthlyHash).first<{ inserted: number }>(),
  ]);

  const dailyNew = dailyVisitor ? 1 : 0;
  const monthlyNew = monthlyVisitor ? 1 : 0;

  const summarySql = `INSERT INTO usage_summary (period_kind, period_key, unique_visitors, total_runs)
     VALUES (?, ?, ?, 1)
     ON CONFLICT(period_kind, period_key) DO UPDATE SET
       unique_visitors = unique_visitors + excluded.unique_visitors,
       total_runs = total_runs + 1,
       updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')`;

  await db.batch([
    db.prepare(summarySql).bind('daily', dayKey, dailyNew),
    db.prepare(summarySql).bind('monthly', monthKey, monthlyNew),
  ]);

  if (dailyNew === 1) {
    await db.batch([
      db
        .prepare("DELETE FROM usage_visitors WHERE period_kind = 'daily' AND period_key < ?")
        .bind(utcDateKeyOffset(now, -USAGE_DAILY_RETENTION_DAYS)),
      db
        .prepare("DELETE FROM usage_visitors WHERE period_kind = 'monthly' AND period_key < ?")
        .bind(utcMonthKeyOffset(now, -USAGE_MONTHLY_RETENTION_MONTHS)),
    ]);
  }
}
