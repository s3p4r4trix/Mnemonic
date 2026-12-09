export type ApiRunKind = 'ranked' | 'daily' | 'span-test';
export type ApiMode = 'classic' | 'reverse' | 'strict' | 'spatial-flash' | 'dual-feature';
export type ApiSpeedPreset = 'relaxed' | 'normal' | 'speed';

export interface SubmitRunRequest {
  readonly runKind: ApiRunKind;
  readonly mode: ApiMode;
  readonly dateKeyOrAll: string;
  readonly score: number;
  readonly level: number;
  readonly convergedSpan?: number;
  readonly speedPreset: ApiSpeedPreset;
  /**
   * Legacy flag from the retired Decoys modifier. Current clients send `false` or omit it;
   * `true` is still accepted from older cached clients and validated against legacy Decoys scoring.
   */
  readonly usedDecoys?: boolean;
  readonly elapsedMs: number;
}

export interface ScoreBucketRow {
  readonly scoreBucket: number;
  readonly count: number;
}

export interface PercentileResponse {
  readonly runKind: ApiRunKind;
  readonly mode: ApiMode;
  readonly dateKeyOrAll: string;
  readonly bucketWidth: number;
  readonly totalRuns: number;
  readonly minSampleSize: number;
  readonly scoreBucket: number | null;
  readonly percentile: number | null;
  readonly buckets: readonly ScoreBucketRow[];
}

export interface D1Result<T = Record<string, unknown>> {
  readonly results?: T[];
  readonly success: boolean;
  readonly meta?: Record<string, unknown>;
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
}

export interface WorkerEnv {
  readonly DB: D1Database;
  readonly ALLOWED_ORIGINS?: string;
  readonly ALLOW_LOCALHOST_ORIGINS?: string;
  readonly RATE_LIMIT_SALT?: string;
}

export interface ValidationSuccess<T> {
  readonly ok: true;
  readonly value: T;
}

export interface ValidationFailure {
  readonly ok: false;
  readonly status: number;
  readonly code: string;
  readonly error: string;
}

export type ValidationResult<T> = ValidationSuccess<T> | ValidationFailure;
