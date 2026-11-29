export const SPAN_TEST_GRID_SIZE = 4;
export const SPAN_TEST_TOTAL_ROUNDS = 10;
export const SPAN_TEST_START_SPAN = 4;
export const SPAN_TEST_MIN_SPAN = 2;
export const SPAN_TEST_MAX_SPAN = 12;
export const SPAN_TEST_STORAGE_KEY = 'mnemonic:span-test';
export const MAX_RECENT_SPAN_TESTS = 10;

export type CorsiAgeBracketId =
  | '18-29'
  | '30-39'
  | '40-49'
  | '50-59'
  | '60-69'
  | '70+';

export interface CorsiAgeBracket {
  readonly id: CorsiAgeBracketId;
  readonly label: string;
  readonly mean: number;
  readonly sd: number;
}

export type SpanStepDirection = 'up' | 'down';

export interface SpanTestRound {
  readonly round: number;
  readonly span: number;
  readonly passed: boolean;
  readonly isReversal: boolean;
}

export interface SpanTestProgress {
  readonly round: number;
  readonly totalRounds: number;
  readonly currentSpan: number;
  readonly consecutivePassesAtSpan: number;
  readonly hasMissed: boolean;
  readonly lastDirection: SpanStepDirection | null;
  readonly rounds: readonly SpanTestRound[];
}

export interface SpanTestStepResult {
  readonly nextProgress: SpanTestProgress;
  readonly recordedRound: SpanTestRound;
  readonly nextSpan: number;
  readonly isComplete: boolean;
  readonly stepHint: string;
}

export interface SpanTestRecord {
  readonly id: string;
  readonly timestamp: number;
  readonly convergedSpan: number;
  readonly maxPassedSpan: number;
  readonly passedRounds: number;
  readonly totalRounds: number;
  readonly reversalCount: number;
  readonly rounds: readonly SpanTestRound[];
}

export interface SpanTestStats {
  readonly version: 1;
  readonly testsCompleted: number;
  readonly bestSpan: number | null;
  readonly latestSpan: number | null;
  readonly maxPassedSpan: number;
  readonly ageBracket: CorsiAgeBracketId | null;
  readonly recentTests: readonly SpanTestRecord[];
}

/**
 * Educational reference curve based on published adult forward Corsi block-tapping norms.
 */
export const CORSI_AGE_BRACKETS: readonly CorsiAgeBracket[] = [
  { id: '18-29', label: '18–29 yrs', mean: 6.0, sd: 1.0 },
  { id: '30-39', label: '30–39 yrs', mean: 5.8, sd: 1.0 },
  { id: '40-49', label: '40–49 yrs', mean: 5.6, sd: 1.0 },
  { id: '50-59', label: '50–59 yrs', mean: 5.3, sd: 1.0 },
  { id: '60-69', label: '60–69 yrs', mean: 5.0, sd: 1.0 },
  { id: '70+', label: '70+ yrs', mean: 4.6, sd: 1.0 },
];

export const EMPTY_SPAN_TEST_STATS: SpanTestStats = {
  version: 1,
  testsCompleted: 0,
  bestSpan: null,
  latestSpan: null,
  maxPassedSpan: 0,
  ageBracket: null,
  recentTests: [],
};

/**
 * Type guard verifying a value matches a supported Corsi age bracket id.
 */
export function isCorsiAgeBracketId(value: unknown): value is CorsiAgeBracketId {
  return (
    typeof value === 'string' &&
    CORSI_AGE_BRACKETS.some(bracket => bracket.id === value)
  );
}

/**
 * Returns the initial 10-round Span Test state starting at span 4.
 */
export function createInitialSpanTestProgress(): SpanTestProgress {
  return {
    round: 1,
    totalRounds: SPAN_TEST_TOTAL_ROUNDS,
    currentSpan: SPAN_TEST_START_SPAN,
    consecutivePassesAtSpan: 0,
    hasMissed: false,
    lastDirection: null,
    rounds: [],
  };
}

/**
 * Advances the staircase using 1-up fast-start until the first miss, then 2-up/1-down.
 */
export function stepSpanTest(
  progress: SpanTestProgress,
  passed: boolean
): SpanTestStepResult {
  let direction: SpanStepDirection | null = null;
  let nextSpan = progress.currentSpan;
  let nextConsecutivePasses = 0;
  let nextHasMissed = progress.hasMissed;
  let stepHint = '';

  if (passed && !progress.hasMissed) {
    direction = 'up';
    nextSpan = Math.min(SPAN_TEST_MAX_SPAN, progress.currentSpan + 1);
    stepHint =
      nextSpan === progress.currentSpan
        ? `Holding at Span ${nextSpan}`
        : `Next: Span ${nextSpan}`;
  } else if (passed) {
    const streakAtSpan = progress.consecutivePassesAtSpan + 1;
    if (streakAtSpan >= 2) {
      direction = 'up';
      nextSpan = Math.min(SPAN_TEST_MAX_SPAN, progress.currentSpan + 1);
      stepHint =
        nextSpan === progress.currentSpan
          ? `Holding at Span ${nextSpan}`
          : `Next: Span ${nextSpan}`;
    } else {
      nextConsecutivePasses = streakAtSpan;
      stepHint = '1 more pass to step up';
    }
  } else {
    direction = 'down';
    nextHasMissed = true;
    nextSpan = Math.max(SPAN_TEST_MIN_SPAN, progress.currentSpan - 1);
    stepHint =
      nextSpan === progress.currentSpan
        ? `Holding at Span ${nextSpan}`
        : `Next: Span ${nextSpan}`;
  }

  const isReversal =
    direction !== null &&
    progress.lastDirection !== null &&
    direction !== progress.lastDirection;

  const nextLastDirection = direction ?? progress.lastDirection;

  const recordedRound: SpanTestRound = {
    round: progress.round,
    span: progress.currentSpan,
    passed,
    isReversal,
  };

  const isComplete = progress.round >= progress.totalRounds;

  const nextProgress: SpanTestProgress = {
    round: isComplete ? progress.round : progress.round + 1,
    totalRounds: progress.totalRounds,
    currentSpan: isComplete ? progress.currentSpan : nextSpan,
    consecutivePassesAtSpan: nextConsecutivePasses,
    hasMissed: nextHasMissed,
    lastDirection: nextLastDirection,
    rounds: [...progress.rounds, recordedRound],
  };

  return {
    nextProgress,
    recordedRound,
    nextSpan,
    isComplete,
    stepHint: isComplete ? '' : stepHint,
  };
}

/**
 * Computes converged span as the 1-decimal mean of reversal spans, with zero-reversal fallbacks.
 */
export function computeConvergedSpan(rounds: readonly SpanTestRound[]): number {
  const reversalSpans = rounds.filter(r => r.isReversal).map(r => r.span);
  if (reversalSpans.length > 0) {
    const sum = reversalSpans.reduce((acc, val) => acc + val, 0);
    return Math.round((sum / reversalSpans.length) * 10) / 10;
  }

  const passedSpans = rounds.filter(r => r.passed).map(r => r.span);
  if (passedSpans.length > 0) {
    return Math.max(...passedSpans);
  }

  return SPAN_TEST_MIN_SPAN;
}

/**
 * Compares a converged span against a Corsi reference bracket's mean ± 1 SD range.
 */
export function compareSpanToBracket(
  convergedSpan: number,
  bracket: CorsiAgeBracket
): { readonly band: 'above' | 'within' | 'below'; readonly summary: string } {
  const low = Math.round((bracket.mean - bracket.sd) * 10) / 10;
  const high = Math.round((bracket.mean + bracket.sd) * 10) / 10;
  const rangeText = `${low.toFixed(1)}–${high.toFixed(1)}`;
  const meanText = bracket.mean.toFixed(1);

  if (convergedSpan > high) {
    return {
      band: 'above',
      summary: `Above the ${bracket.label} reference band (${rangeText}, mean ${meanText}).`,
    };
  }
  if (convergedSpan < low) {
    return {
      band: 'below',
      summary: `Below the ${bracket.label} reference band (${rangeText}, mean ${meanText}).`,
    };
  }
  return {
    band: 'within',
    summary: `Within the ${bracket.label} reference band (${rangeText}, mean ${meanText}).`,
  };
}
