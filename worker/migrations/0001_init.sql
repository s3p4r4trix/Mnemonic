-- Aggregated anonymous score distribution buckets (global + optional edge country).
-- Zero PII: stores only (run_kind, mode, date_key_or_all, score_bucket, country) -> count.
CREATE TABLE IF NOT EXISTS score_buckets (
  run_kind TEXT NOT NULL,
  mode TEXT NOT NULL,
  date_key_or_all TEXT NOT NULL,
  score_bucket INTEGER NOT NULL,
  country TEXT NOT NULL DEFAULT 'XX',
  count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (run_kind, mode, date_key_or_all, score_bucket, country)
) WITHOUT ROWID;

-- Ephemeral fixed-window rate limits keyed by SHA-256 hashed IP (no raw IPs stored).
CREATE TABLE IF NOT EXISTS rate_limits (
  ip_hash TEXT NOT NULL,
  action TEXT NOT NULL,
  window_key TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (ip_hash, action, window_key)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS idx_rate_limits_window
  ON rate_limits (action, window_key);
