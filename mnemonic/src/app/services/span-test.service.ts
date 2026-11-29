import { computed, Injectable, signal } from '@angular/core';
import {
  computeConvergedSpan,
  CorsiAgeBracketId,
  EMPTY_SPAN_TEST_STATS,
  isCorsiAgeBracketId,
  MAX_RECENT_SPAN_TESTS,
  SPAN_TEST_MAX_SPAN,
  SPAN_TEST_MIN_SPAN,
  SPAN_TEST_STORAGE_KEY,
  SPAN_TEST_TOTAL_ROUNDS,
  SpanTestRecord,
  SpanTestRound,
  SpanTestStats,
} from '../models/span-test.model';

@Injectable({
  providedIn: 'root',
})
export class SpanTestService {
  readonly #stats = signal<SpanTestStats>(this.#loadStats());

  readonly stats = this.#stats.asReadonly();
  readonly bestSpan = computed(() => this.#stats().bestSpan);
  readonly latestSpan = computed(() => this.#stats().latestSpan);
  readonly maxPassedSpan = computed(() => this.#stats().maxPassedSpan);
  readonly testsCompleted = computed(() => this.#stats().testsCompleted);
  readonly ageBracket = computed(() => this.#stats().ageBracket);
  readonly recentTests = computed(() => this.#stats().recentTests);
  readonly hasRecordedTests = computed(
    () => this.#stats().testsCompleted > 0 || this.#stats().recentTests.length > 0
  );

  /**
   * Records a completed 10-round Span Test and persists it under SPAN_TEST_STORAGE_KEY.
   */
  recordTest(
    rounds: readonly SpanTestRound[]
  ): { record: SpanTestRecord; isNewBestSpan: boolean } {
    const prev = this.#stats();
    const convergedSpan = computeConvergedSpan(rounds);
    const maxPassedSpan = rounds
      .filter(r => r.passed)
      .reduce((max, r) => Math.max(max, r.span), 0);
    const passedRounds = rounds.filter(r => r.passed).length;
    const reversalCount = rounds.filter(r => r.isReversal).length;
    const timestamp = Date.now();

    const record: SpanTestRecord = {
      id: `${timestamp}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp,
      convergedSpan,
      maxPassedSpan,
      passedRounds,
      totalRounds: rounds.length || SPAN_TEST_TOTAL_ROUNDS,
      reversalCount,
      rounds: rounds.map(r => ({ ...r })),
    };

    const isNewBestSpan = prev.bestSpan === null || convergedSpan > prev.bestSpan;
    const nextStats: SpanTestStats = {
      version: 1,
      testsCompleted: prev.testsCompleted + 1,
      bestSpan: prev.bestSpan === null ? convergedSpan : Math.max(prev.bestSpan, convergedSpan),
      latestSpan: convergedSpan,
      maxPassedSpan: Math.max(prev.maxPassedSpan, maxPassedSpan),
      ageBracket: prev.ageBracket,
      recentTests: [record, ...prev.recentTests].slice(0, MAX_RECENT_SPAN_TESTS),
    };

    this.#stats.set(nextStats);
    this.#saveStats(nextStats);
    return { record, isNewBestSpan };
  }

  /**
   * Saves the optional Corsi comparison age bracket across sessions.
   */
  setAgeBracket(bracket: CorsiAgeBracketId | null): void {
    const prev = this.#stats();
    if (prev.ageBracket === bracket) return;
    const nextStats: SpanTestStats = {
      ...prev,
      ageBracket: bracket,
    };
    this.#stats.set(nextStats);
    this.#saveStats(nextStats);
  }

  /**
   * Clears all persisted Span Test history and resets signals.
   */
  resetSpanStats(): void {
    this.#stats.set(EMPTY_SPAN_TEST_STATS);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(SPAN_TEST_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota or privacy mode errors
    }
  }

  #loadStats(): SpanTestStats {
    try {
      if (typeof localStorage === 'undefined') return EMPTY_SPAN_TEST_STATS;
      const raw = localStorage.getItem(SPAN_TEST_STORAGE_KEY);
      if (!raw) return EMPTY_SPAN_TEST_STATS;
      return this.#parseStats(JSON.parse(raw));
    } catch {
      return EMPTY_SPAN_TEST_STATS;
    }
  }

  #parseStats(value: unknown): SpanTestStats {
    if (!value || typeof value !== 'object') return EMPTY_SPAN_TEST_STATS;
    const obj = value as Record<string, unknown>;
    if (obj['version'] !== 1) return EMPTY_SPAN_TEST_STATS;

    const rawRecent = Array.isArray(obj['recentTests']) ? obj['recentTests'] : [];
    const recentTests = rawRecent
      .map(entry => this.#parseRecord(entry))
      .filter((entry): entry is SpanTestRecord => entry !== null)
      .slice(0, MAX_RECENT_SPAN_TESTS);

    return {
      version: 1,
      testsCompleted: this.#nonNegInt(obj['testsCompleted']),
      bestSpan: this.#parseSpanValue(obj['bestSpan']),
      latestSpan: this.#parseSpanValue(obj['latestSpan']),
      maxPassedSpan: Math.min(SPAN_TEST_MAX_SPAN, this.#nonNegInt(obj['maxPassedSpan'])),
      ageBracket: isCorsiAgeBracketId(obj['ageBracket']) ? obj['ageBracket'] : null,
      recentTests,
    };
  }

  #parseRecord(value: unknown): SpanTestRecord | null {
    if (!value || typeof value !== 'object') return null;
    const obj = value as Record<string, unknown>;
    const id = obj['id'];
    const timestamp = obj['timestamp'];
    const convergedSpan = this.#parseSpanValue(obj['convergedSpan']);

    if (
      typeof id !== 'string' ||
      id.length === 0 ||
      typeof timestamp !== 'number' ||
      !Number.isFinite(timestamp) ||
      timestamp < 0 ||
      convergedSpan === null
    ) {
      return null;
    }

    const roundsRaw = Array.isArray(obj['rounds']) ? obj['rounds'] : [];
    const rounds = roundsRaw
      .map(item => this.#parseRound(item))
      .filter((item): item is SpanTestRound => item !== null)
      .slice(0, SPAN_TEST_TOTAL_ROUNDS);
    const totalRounds = Math.max(
      1,
      Math.min(SPAN_TEST_TOTAL_ROUNDS, this.#nonNegInt(obj['totalRounds']) || SPAN_TEST_TOTAL_ROUNDS)
    );

    return {
      id,
      timestamp,
      convergedSpan,
      maxPassedSpan: Math.min(SPAN_TEST_MAX_SPAN, this.#nonNegInt(obj['maxPassedSpan'])),
      passedRounds: Math.min(totalRounds, this.#nonNegInt(obj['passedRounds'])),
      totalRounds,
      reversalCount: Math.min(totalRounds, this.#nonNegInt(obj['reversalCount'])),
      rounds,
    };
  }

  #parseRound(value: unknown): SpanTestRound | null {
    if (!value || typeof value !== 'object') return null;
    const obj = value as Record<string, unknown>;
    const round = obj['round'];
    const span = obj['span'];
    const passed = obj['passed'];
    const isReversal = obj['isReversal'];
    if (
      typeof round !== 'number' ||
      !Number.isFinite(round) ||
      round < 1 ||
      typeof span !== 'number' ||
      !Number.isFinite(span) ||
      span < SPAN_TEST_MIN_SPAN ||
      span > SPAN_TEST_MAX_SPAN ||
      typeof passed !== 'boolean' ||
      typeof isReversal !== 'boolean'
    ) {
      return null;
    }
    return {
      round: Math.floor(round),
      span: Math.floor(span),
      passed,
      isReversal,
    };
  }

  #parseSpanValue(value: unknown): number | null {
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    if (value < SPAN_TEST_MIN_SPAN || value > SPAN_TEST_MAX_SPAN) return null;
    return Math.round(value * 10) / 10;
  }

  #nonNegInt(value: unknown): number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 0;
    return Math.floor(value);
  }

  #saveStats(stats: SpanTestStats): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(SPAN_TEST_STORAGE_KEY, JSON.stringify(stats));
      }
    } catch {
      // Ignore storage quota or privacy mode errors
    }
  }
}
