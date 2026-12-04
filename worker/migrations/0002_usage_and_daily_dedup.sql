-- Zero-PII rotating period-scoped unique submitter hashes (daily YYYY-MM-DD, monthly YYYY-MM).
-- Hashes bind period_kind and period_key so values cannot correlate across days or months.
CREATE TABLE IF NOT EXISTS usage_visitors (
  period_kind TEXT NOT NULL,
  period_key TEXT NOT NULL,
  visitor_hash TEXT NOT NULL,
  PRIMARY KEY (period_kind, period_key, visitor_hash)
) WITHOUT ROWID;

-- Aggregate daily and monthly traffic counters for D1 Console / Wrangler inspection.
CREATE TABLE IF NOT EXISTS usage_summary (
  period_kind TEXT NOT NULL,
  period_key TEXT NOT NULL,
  unique_visitors INTEGER NOT NULL DEFAULT 0,
  total_runs INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (period_kind, period_key)
) WITHOUT ROWID;

-- Per-date Daily Challenge submission counter per hashed IP (allows shared Wi-Fi/CGNAT households while capping replay inflation).
CREATE TABLE IF NOT EXISTS daily_submissions (
  date_key TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (date_key, ip_hash)
) WITHOUT ROWID;
