export type RunKind = 'ranked' | 'daily' | 'practice' | 'span-test';

export type PracticeOutcome = 'cleared' | 'missed' | null;

export interface LevelConfig {
  readonly level: number;
  readonly gridSize: number;
  readonly sequenceLength: number;
}

export const MIN_PRACTICE_LEVEL = 1;
export const MAX_PRACTICE_LEVEL = 30;
export const DEFAULT_PRACTICE_LEVEL = 3;
export const PRACTICE_LEVEL_STORAGE_KEY = 'mnemonic:practice-level';

/**
 * Clamps a numeric level into the valid Practice sandbox bounds.
 */
export function clampPracticeLevel(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return DEFAULT_PRACTICE_LEVEL;
  }
  const floored = Math.floor(raw);
  return Math.min(MAX_PRACTICE_LEVEL, Math.max(MIN_PRACTICE_LEVEL, floored));
}

/**
 * Parses a persisted Practice level string into a valid level number.
 */
export function parsePracticeLevel(raw: string | null): number {
  if (raw === null || raw.trim().length === 0) {
    return DEFAULT_PRACTICE_LEVEL;
  }
  return clampPracticeLevel(Number(raw));
}

/**
 * Computes the deterministic grid size and sequence length for any level.
 */
export function levelConfigFor(level: number): LevelConfig {
  const safeLevel = Number.isFinite(level) ? Math.max(1, Math.floor(level)) : 1;
  let gridSize = 3;
  let sequenceLength = 3;

  for (let l = 2; l <= safeLevel; l++) {
    sequenceLength += 1;
    if (sequenceLength > (gridSize * gridSize) / 2) {
      gridSize += 1;
    }
  }

  return {
    level: safeLevel,
    gridSize,
    sequenceLength,
  };
}
