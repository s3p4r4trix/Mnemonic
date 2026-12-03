import { GAME_MODE_IDS, GameMode } from './game-mode.model';
import { SpeedPreset } from './speed-preset.model';

export type PercentileRunKind = 'ranked' | 'daily' | 'span-test';

export interface ScoreBucketEntry {
  readonly scoreBucket: number;
  readonly count: number;
}

export interface PercentileSummary {
  readonly runKind: PercentileRunKind;
  readonly mode: GameMode;
  readonly dateKeyOrAll: string;
  readonly bucketWidth: number;
  readonly totalRuns: number;
  readonly minSampleSize: number;
  readonly scoreBucket: number | null;
  readonly percentile: number | null;
  readonly buckets: readonly ScoreBucketEntry[];
}

export interface SubmitPercentileRunInput {
  readonly runKind: PercentileRunKind;
  readonly mode: GameMode;
  readonly dateKeyOrAll: string;
  readonly score: number;
  readonly level: number;
  readonly convergedSpan?: number;
  readonly speedPreset: SpeedPreset;
  readonly usedDecoys: boolean;
  readonly elapsedMs: number;
}

export const PERCENTILE_ENABLED_STORAGE_KEY = 'mnemonic:percentiles-enabled';
export const PERCENTILE_E2E_URL_STORAGE_KEY = 'mnemonic:e2e:percentile-api-url';
export const PERCENTILE_MIN_SAMPLE_SIZE = 10;
export const PERCENTILE_TIMEOUT_MS = 2500;
export const PERCENTILE_BUCKET_WIDTH = 5;

const VALID_RUN_KINDS = new Set<string>(['ranked', 'daily', 'span-test']);
const VALID_MODES = new Set<string>(GAME_MODE_IDS);

/**
 * Maps a numeric score or Span Test converged span to its canonical server bucket.
 */
export function bucketScoreForRun(
  runKind: PercentileRunKind,
  scoreOrSpan: number
): number {
  if (runKind === 'span-test') {
    return Math.round(scoreOrSpan * 10);
  }
  return Math.floor(Math.max(0, scoreOrSpan) / PERCENTILE_BUCKET_WIDTH) * PERCENTILE_BUCKET_WIDTH;
}

/**
 * Formats an integer percentile (1..99) with its English ordinal suffix.
 */
export function formatPercentileOrdinal(percentile: number): string {
  const rounded = Math.round(percentile);
  const mod100 = rounded % 100;
  if (mod100 >= 11 && mod100 <= 13) {
    return `${rounded}th`;
  }
  switch (rounded % 10) {
    case 1:
      return `${rounded}st`;
    case 2:
      return `${rounded}nd`;
    case 3:
      return `${rounded}rd`;
    default:
      return `${rounded}th`;
  }
}

/**
 * Converts a percentile rank (1..99) into a clamped "Top X%" rank (1..99).
 */
export function formatTopPercent(percentile: number): number {
  return Math.max(1, Math.min(99, 100 - Math.round(percentile)));
}

/**
 * Formats a concise single-line global percentile summary for completion dialogs.
 */
export function formatGlobalPercentileText(summary: PercentileSummary | null): string | null {
  if (!summary || summary.totalRuns <= 0) return null;
  if (summary.totalRuns >= summary.minSampleSize && summary.percentile !== null) {
    const top = formatTopPercent(summary.percentile);
    const ordinal = formatPercentileOrdinal(summary.percentile);
    return `Global rank: Top ${top}% (${ordinal} percentile · ${summary.totalRuns} runs)`;
  }
  return `Global benchmark: collecting baseline (${summary.totalRuns}/${summary.minSampleSize} runs)`;
}

/**
 * Validates untrusted JSON returned from the percentile API at the client boundary.
 */
export function parsePercentileSummary(raw: unknown): PercentileSummary | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  const runKind = obj['runKind'];
  const mode = obj['mode'];
  const dateKeyOrAll = obj['dateKeyOrAll'];
  const bucketWidth = obj['bucketWidth'];
  const totalRuns = obj['totalRuns'];
  const minSampleSize = obj['minSampleSize'];
  const scoreBucket = obj['scoreBucket'];
  const percentile = obj['percentile'];
  const bucketsRaw = obj['buckets'];

  if (
    typeof runKind !== 'string' ||
    !VALID_RUN_KINDS.has(runKind) ||
    typeof mode !== 'string' ||
    !VALID_MODES.has(mode) ||
    typeof dateKeyOrAll !== 'string' ||
    dateKeyOrAll.length === 0 ||
    typeof bucketWidth !== 'number' ||
    !Number.isFinite(bucketWidth) ||
    bucketWidth <= 0 ||
    typeof totalRuns !== 'number' ||
    !Number.isInteger(totalRuns) ||
    totalRuns < 0 ||
    typeof minSampleSize !== 'number' ||
    !Number.isInteger(minSampleSize) ||
    minSampleSize < 1 ||
    (scoreBucket !== null &&
      (typeof scoreBucket !== 'number' || !Number.isFinite(scoreBucket))) ||
    (percentile !== null &&
      (typeof percentile !== 'number' ||
        !Number.isFinite(percentile) ||
        percentile < 0 ||
        percentile > 100)) ||
    !Array.isArray(bucketsRaw)
  ) {
    return null;
  }

  const buckets: ScoreBucketEntry[] = [];
  for (const item of bucketsRaw) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const sb = row['scoreBucket'];
    const cnt = row['count'];
    if (
      typeof sb === 'number' &&
      Number.isFinite(sb) &&
      typeof cnt === 'number' &&
      Number.isInteger(cnt) &&
      cnt > 0
    ) {
      buckets.push({ scoreBucket: sb, count: cnt });
    }
  }

  buckets.sort((a, b) => a.scoreBucket - b.scoreBucket);

  return {
    runKind: runKind as PercentileRunKind,
    mode: mode as GameMode,
    dateKeyOrAll,
    bucketWidth,
    totalRuns,
    minSampleSize,
    scoreBucket,
    percentile: percentile === null ? null : Math.round(percentile),
    buckets,
  };
}
