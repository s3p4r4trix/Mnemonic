import type {
  ApiMode,
  ApiRunKind,
  ApiSpeedPreset,
  PercentileResponse,
  ScoreBucketRow,
  SubmitRunRequest,
  ValidationResult,
} from './types.ts';

export const API_RUN_KINDS: readonly ApiRunKind[] = ['ranked', 'daily', 'span-test'];
export const API_MODES: readonly ApiMode[] = [
  'classic',
  'reverse',
  'strict',
  'spatial-flash',
  'dual-feature',
];
export const API_SPEED_PRESETS: readonly ApiSpeedPreset[] = ['relaxed', 'normal', 'speed'];

export const MIN_SAMPLE_SIZE = 10;
export const RANKED_BUCKET_WIDTH = 5;
export const SPAN_BUCKET_WIDTH = 1;
export const MAX_LEVEL = 100;
export const SPAN_TEST_ROUNDS = 10;
export const SPAN_TEST_MIN = 2.0;
export const SPAN_TEST_MAX = 12.0;
export const MAX_ELAPSED_MS = 86_400_000;
export const MAX_BODY_BYTES = 2048;

const ROUND_CLEARED_PAUSE_MS = 800;
const SPAN_DIALOG_PAUSE_MS = 450;
const MIN_TAP_DURATION_MS = 20;
const PLAYBACK_JITTER_FACTOR = 0.95;
const DAILY_WINDOW_MS = 86_400_000;
const DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const MODE_SCORING: Record<
  ApiMode,
  { readonly inSequencePoints: number; readonly maxStreakMultiplier: number }
> = {
  classic: { inSequencePoints: 2, maxStreakMultiplier: 2 },
  reverse: { inSequencePoints: 3, maxStreakMultiplier: 2 },
  strict: { inSequencePoints: 2, maxStreakMultiplier: 2.5 },
  'spatial-flash': { inSequencePoints: 1, maxStreakMultiplier: 2 },
  'dual-feature': { inSequencePoints: 3, maxStreakMultiplier: 2 },
};

/** Mirrors `SPEED_PRESET_CONFIGS[].scoreMultiplier` in the app. */
const SPEED_SCORE_MULTIPLIERS: Record<ApiSpeedPreset, number> = {
  relaxed: 0.8,
  normal: 1,
  speed: 1.25,
};

/**
 * Legacy score multiplier for the retired Decoys modifier, kept so submissions from
 * older cached clients that still played with Decoys validate correctly.
 */
const LEGACY_DECOYS_SCORE_MULTIPLIER = 1.5;

/** Mirrors `TILE_GROWTH_PLATEAU_LENGTH` in the app. */
const TILE_GROWTH_PLATEAU_LENGTH = 8;

/**
 * Mirrors the app's `sequenceLengthForLevel`: +1 tile per level up to 8 tiles, then +1 every 2 levels.
 */
export function sequenceLengthForLevel(level: number): number {
  const plateauLevel = TILE_GROWTH_PLATEAU_LENGTH - 2;
  if (level <= plateauLevel) return level + 2;
  return TILE_GROWTH_PLATEAU_LENGTH + Math.floor((level - plateauLevel) / 2);
}

const SPEED_TIMINGS: Record<
  ApiSpeedPreset,
  { readonly tileLitMs: number; readonly tileGapMs: number; readonly allLitMs: number }
> = {
  relaxed: { tileLitMs: 950, tileGapMs: 400, allLitMs: 1300 },
  normal: { tileLitMs: 700, tileGapMs: 300, allLitMs: 1000 },
  speed: { tileLitMs: 450, tileGapMs: 180, allLitMs: 650 },
};

export interface ValidatedSubmission {
  readonly runKind: ApiRunKind;
  readonly mode: ApiMode;
  readonly dateKeyOrAll: string;
  readonly scoreBucket: number;
  readonly bucketWidth: number;
}

export interface ValidatedQuery {
  readonly runKind: ApiRunKind;
  readonly mode: ApiMode;
  readonly dateKeyOrAll: string;
  readonly scoreBucket: number | null;
  readonly bucketWidth: number;
}

/** Legacy decoy count per round for the retired Decoys modifier. */
function legacyDecoyCountForLevel(level: number): number {
  if (level <= 2) return 1;
  if (level <= 5) return 2;
  return 3;
}

/**
 * Parses a YYYY-MM-DD string into UTC midnight milliseconds, or null if invalid.
 */
export function parseCalendarDateUtcMs(dateKey: string): number | null {
  const match = DATE_KEY_RE.exec(dateKey);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcMs = Date.UTC(year, month - 1, day);
  const check = new Date(utcMs);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return utcMs;
}

/**
 * Computes a guaranteed mathematical minimum score lower bound to reach `level` in
 * (mode, usedDecoys, speedPreset), allowing out-of-order clears and 1x Replay streak resets.
 */
export function computeMinScoreForLevel(
  mode: ApiMode,
  level: number,
  usedDecoys: boolean,
  speedPreset: ApiSpeedPreset = 'normal'
): number {
  const minPerTile = mode === 'strict' ? MODE_SCORING.strict.inSequencePoints : 1;
  const decoyMultiplier = usedDecoys ? LEGACY_DECOYS_SCORE_MULTIPLIER : 1;
  const speedMultiplier = SPEED_SCORE_MULTIPLIERS[speedPreset];
  let total = 0;

  for (let r = 1; r < level; r++) {
    const seqLen = sequenceLengthForLevel(r);
    total += Math.round(seqLen * minPerTile * decoyMultiplier * speedMultiplier);
  }

  return total;
}

/**
 * Computes the exact mathematical maximum score for a finished run at (mode, level, usedDecoys, speedPreset).
 */
export function computeMaxScoreForLevel(
  mode: ApiMode,
  level: number,
  usedDecoys: boolean,
  speedPreset: ApiSpeedPreset = 'normal'
): number {
  const cfg = MODE_SCORING[mode];
  const decoyMultiplier = usedDecoys ? LEGACY_DECOYS_SCORE_MULTIPLIER : 1;
  const speedMultiplier = SPEED_SCORE_MULTIPLIERS[speedPreset];
  let total = 0;

  for (let r = 1; r < level; r++) {
    const seqLen = sequenceLengthForLevel(r);
    const streak = r;
    const multiplier = streak <= 1 ? 1 : Math.min(cfg.maxStreakMultiplier, 1 + 0.25 * (streak - 1));
    const basePoints = seqLen * cfg.inSequencePoints;
    total += Math.round(basePoints * multiplier * decoyMultiplier * speedMultiplier);
  }

  return total;
}

/**
 * Computes the minimum physically possible playback + tap duration in milliseconds.
 */
export function computeMinElapsedMs(
  runKind: ApiRunKind,
  mode: ApiMode,
  level: number,
  speedPreset: ApiSpeedPreset,
  usedDecoys: boolean
): number {
  if (runKind === 'span-test') {
    const timings = SPEED_TIMINGS.normal;
    // Minimum sequence lengths across 10 rounds starting at span 4: 4, 3, 2, ..., 2 = 23 tiles; strict mode ends on 1st wrong tap per round (10 taps).
    const minTiles = 23;
    const playbackMs = minTiles * (timings.tileLitMs + timings.tileGapMs);
    const pauseMs = (SPAN_TEST_ROUNDS - 1) * SPAN_DIALOG_PAUSE_MS;
    return Math.floor((playbackMs + pauseMs) * PLAYBACK_JITTER_FACTOR) + SPAN_TEST_ROUNDS * MIN_TAP_DURATION_MS;
  }

  const timings = SPEED_TIMINGS[speedPreset];
  let totalPlaybackMs = 0;
  let totalMinTaps = 0;

  for (let r = 1; r <= level; r++) {
    const seqLen = sequenceLengthForLevel(r);
    if (mode === 'spatial-flash') {
      totalPlaybackMs += timings.allLitMs;
    } else {
      const decoys = usedDecoys ? Math.min(legacyDecoyCountForLevel(r), seqLen - 1) : 0;
      const steps = seqLen + decoys;
      // Dual-Feature holds the built-up board (allLitMs minus the last gap) even with Decoys
      const finalMs =
        mode === 'dual-feature'
          ? timings.allLitMs - timings.tileGapMs
          : usedDecoys
            ? 0
            : timings.allLitMs;
      totalPlaybackMs += steps * (timings.tileLitMs + timings.tileGapMs) + finalMs;
    }

    if (r < level) {
      totalPlaybackMs += ROUND_CLEARED_PAUSE_MS;
      totalMinTaps += seqLen;
    } else {
      totalMinTaps += mode === 'strict' ? 1 : seqLen;
    }
  }

  return Math.floor(totalPlaybackMs * PLAYBACK_JITTER_FACTOR) + totalMinTaps * MIN_TAP_DURATION_MS;
}

export function bucketWidthForRunKind(runKind: ApiRunKind): number {
  return runKind === 'span-test' ? SPAN_BUCKET_WIDTH : RANKED_BUCKET_WIDTH;
}

export function scoreBucketForRun(
  runKind: ApiRunKind,
  score: number,
  convergedSpan?: number
): number {
  if (runKind === 'span-test') {
    return Math.round((convergedSpan ?? SPAN_TEST_MIN) * 10);
  }
  return Math.floor(score / RANKED_BUCKET_WIDTH) * RANKED_BUCKET_WIDTH;
}

function isRunKind(value: unknown): value is ApiRunKind {
  return typeof value === 'string' && (API_RUN_KINDS as readonly string[]).includes(value);
}

function isMode(value: unknown): value is ApiMode {
  return typeof value === 'string' && (API_MODES as readonly string[]).includes(value);
}

function isSpeedPreset(value: unknown): value is ApiSpeedPreset {
  return typeof value === 'string' && (API_SPEED_PRESETS as readonly string[]).includes(value);
}

function fail(status: number, code: string, error: string): ValidationResult<never> {
  return { ok: false, status, code, error };
}

/**
 * Validates and normalizes a POST /v1/runs submission at the Worker boundary.
 */
export function validateRunSubmission(
  rawBody: unknown,
  now: Date = new Date()
): ValidationResult<ValidatedSubmission> {
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return fail(400, 'INVALID_BODY', 'Request body must be a JSON object.');
  }

  const body = rawBody as Partial<SubmitRunRequest>;
  if (!isRunKind(body.runKind)) {
    return fail(400, 'INVALID_RUN_KIND', 'runKind must be ranked, daily, or span-test.');
  }
  if (!isMode(body.mode)) {
    return fail(400, 'INVALID_MODE', 'Unsupported game mode.');
  }
  if (!isSpeedPreset(body.speedPreset)) {
    return fail(400, 'INVALID_SPEED_PRESET', 'speedPreset must be relaxed, normal, or speed.');
  }
  // usedDecoys is a legacy flag (Decoys were removed from the app): optional, but must be boolean when sent.
  if (body.usedDecoys !== undefined && typeof body.usedDecoys !== 'boolean') {
    return fail(400, 'INVALID_DECOYS_FLAG', 'usedDecoys must be a boolean when provided.');
  }
  const usedDecoys = body.usedDecoys === true;
  if (
    typeof body.score !== 'number' ||
    !Number.isInteger(body.score) ||
    body.score < 0
  ) {
    return fail(400, 'INVALID_SCORE', 'score must be a non-negative integer.');
  }
  if (
    typeof body.level !== 'number' ||
    !Number.isInteger(body.level) ||
    body.level < 1 ||
    body.level > MAX_LEVEL
  ) {
    return fail(400, 'INVALID_LEVEL', `level must be an integer between 1 and ${MAX_LEVEL}.`);
  }
  if (
    typeof body.elapsedMs !== 'number' ||
    !Number.isFinite(body.elapsedMs) ||
    body.elapsedMs <= 0 ||
    body.elapsedMs > MAX_ELAPSED_MS
  ) {
    return fail(400, 'INVALID_ELAPSED_MS', 'elapsedMs must be a positive finite duration.');
  }
  if (typeof body.dateKeyOrAll !== 'string') {
    return fail(400, 'INVALID_DATE_KEY', 'dateKeyOrAll must be a string.');
  }

  if (body.runKind === 'ranked') {
    if (body.dateKeyOrAll !== 'all') {
      return fail(400, 'INVALID_DATE_KEY', 'Ranked submissions must use dateKeyOrAll="all".');
    }
  } else if (body.runKind === 'daily') {
    if (body.mode !== 'classic') {
      return fail(400, 'INVALID_DAILY_MODE', 'Daily Challenge runs must use mode="classic".');
    }
    if (body.speedPreset !== 'normal' || usedDecoys) {
      return fail(400, 'INVALID_DAILY_MODIFIERS', 'Daily Challenge requires Normal speed.');
    }
    const dateMs = parseCalendarDateUtcMs(body.dateKeyOrAll);
    if (dateMs === null) {
      return fail(400, 'INVALID_DATE_KEY', 'Daily dateKeyOrAll must be a valid YYYY-MM-DD date.');
    }
    const todayUtcMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    if (Math.abs(dateMs - todayUtcMs) > DAILY_WINDOW_MS) {
      return fail(400, 'STALE_DAILY_DATE', 'Daily submission date is outside the allowed ±1 day window.');
    }
  } else {
    if (body.mode !== 'strict') {
      return fail(400, 'INVALID_SPAN_MODE', 'Span Test runs must use mode="strict".');
    }
    if (body.dateKeyOrAll !== 'all') {
      return fail(400, 'INVALID_DATE_KEY', 'Span Test submissions must use dateKeyOrAll="all".');
    }
    if (body.speedPreset !== 'normal' || usedDecoys) {
      return fail(400, 'INVALID_SPAN_MODIFIERS', 'Span Test requires Normal speed.');
    }
    if (body.level !== SPAN_TEST_ROUNDS || body.score !== 0) {
      return fail(400, 'INVALID_SPAN_ROUND_STATE', 'Span Test requires level=10 and score=0.');
    }
    if (
      typeof body.convergedSpan !== 'number' ||
      !Number.isFinite(body.convergedSpan) ||
      body.convergedSpan < SPAN_TEST_MIN ||
      body.convergedSpan > SPAN_TEST_MAX ||
      Math.abs(body.convergedSpan * 10 - Math.round(body.convergedSpan * 10)) > 1e-6
    ) {
      return fail(400, 'INVALID_CONVERGED_SPAN', 'convergedSpan must be between 2.0 and 12.0 in 0.1 steps.');
    }
  }

  if (body.runKind !== 'span-test') {
    const minScore = computeMinScoreForLevel(
      body.mode,
      body.level,
      usedDecoys,
      body.speedPreset
    );
    if (body.score < minScore) {
      return fail(
        400,
        'SCORE_BELOW_MIN',
        `score ${body.score} is below mathematical minimum ${minScore} for level ${body.level}.`
      );
    }
    const maxScore = computeMaxScoreForLevel(
      body.mode,
      body.level,
      usedDecoys,
      body.speedPreset
    );
    if (body.score > maxScore) {
      return fail(
        400,
        'SCORE_EXCEEDS_MAX',
        `score ${body.score} exceeds mathematical maximum ${maxScore} for level ${body.level}.`
      );
    }
  }

  const minElapsed = computeMinElapsedMs(
    body.runKind,
    body.mode,
    body.level,
    body.speedPreset,
    usedDecoys
  );
  if (body.elapsedMs < minElapsed) {
    return fail(
      400,
      'ELAPSED_TOO_SHORT',
      `elapsedMs ${Math.round(body.elapsedMs)} is below minimum playback + tap duration (${minElapsed} ms).`
    );
  }

  return {
    ok: true,
    value: {
      runKind: body.runKind,
      mode: body.mode,
      dateKeyOrAll: body.dateKeyOrAll,
      scoreBucket: scoreBucketForRun(body.runKind, body.score, body.convergedSpan),
      bucketWidth: bucketWidthForRunKind(body.runKind),
    },
  };
}

/**
 * Validates query parameters for GET /v1/percentiles.
 */
export function validatePercentileQuery(url: URL): ValidationResult<ValidatedQuery> {
  const runKind = url.searchParams.get('runKind');
  const mode = url.searchParams.get('mode');
  const dateKeyOrAll = url.searchParams.get('dateKeyOrAll');
  const scoreParam = url.searchParams.get('score');

  if (!isRunKind(runKind)) {
    return fail(400, 'INVALID_RUN_KIND', 'runKind query param must be ranked, daily, or span-test.');
  }
  if (!isMode(mode)) {
    return fail(400, 'INVALID_MODE', 'mode query param is invalid.');
  }
  if (!dateKeyOrAll) {
    return fail(400, 'INVALID_DATE_KEY', 'dateKeyOrAll query param is required.');
  }

  if (runKind === 'ranked') {
    if (dateKeyOrAll !== 'all') {
      return fail(400, 'INVALID_DATE_KEY', 'Ranked lookups must use dateKeyOrAll="all".');
    }
  } else if (runKind === 'daily') {
    if (mode !== 'classic') {
      return fail(400, 'INVALID_DAILY_MODE', 'Daily lookups must use mode="classic".');
    }
    if (parseCalendarDateUtcMs(dateKeyOrAll) === null) {
      return fail(400, 'INVALID_DATE_KEY', 'Daily dateKeyOrAll must be a valid YYYY-MM-DD date.');
    }
  } else {
    if (mode !== 'strict' || dateKeyOrAll !== 'all') {
      return fail(400, 'INVALID_SPAN_QUERY', 'Span Test lookups must use mode="strict" and dateKeyOrAll="all".');
    }
  }

  let scoreBucket: number | null = null;
  if (scoreParam !== null && scoreParam !== '') {
    const num = Number(scoreParam);
    if (!Number.isFinite(num) || num < 0) {
      return fail(400, 'INVALID_SCORE', 'score query param must be a non-negative number.');
    }
    if (runKind === 'span-test') {
      if (num < SPAN_TEST_MIN || num > SPAN_TEST_MAX) {
        return fail(400, 'INVALID_CONVERGED_SPAN', 'Span Test score query must be between 2.0 and 12.0.');
      }
      scoreBucket = scoreBucketForRun('span-test', 0, num);
    } else {
      scoreBucket = scoreBucketForRun(runKind, Math.floor(num));
    }
  }

  return {
    ok: true,
    value: {
      runKind,
      mode,
      dateKeyOrAll,
      scoreBucket,
      bucketWidth: bucketWidthForRunKind(runKind),
    },
  };
}

/**
 * Computes totalRuns and midpoint percentile rank from sorted bucket rows.
 */
export function buildPercentileResponse(
  query: Pick<ValidatedQuery, 'runKind' | 'mode' | 'dateKeyOrAll' | 'scoreBucket' | 'bucketWidth'>,
  buckets: readonly ScoreBucketRow[]
): PercentileResponse {
  const sorted = [...buckets]
    .filter(b => b.count > 0)
    .sort((a, b) => a.scoreBucket - b.scoreBucket);

  const totalRuns = sorted.reduce((sum, b) => sum + b.count, 0);
  let percentile: number | null = null;

  if (query.scoreBucket !== null && totalRuns >= MIN_SAMPLE_SIZE) {
    let below = 0;
    let equal = 0;
    for (const b of sorted) {
      if (b.scoreBucket < query.scoreBucket) {
        below += b.count;
      } else if (b.scoreBucket === query.scoreBucket) {
        equal += b.count;
      }
    }
    const raw = Math.round(((below + 0.5 * equal) / totalRuns) * 100);
    percentile = Math.max(1, Math.min(99, raw));
  }

  return {
    runKind: query.runKind,
    mode: query.mode,
    dateKeyOrAll: query.dateKeyOrAll,
    bucketWidth: query.bucketWidth,
    totalRuns,
    minSampleSize: MIN_SAMPLE_SIZE,
    scoreBucket: query.scoreBucket,
    percentile,
    buckets: sorted,
  };
}
