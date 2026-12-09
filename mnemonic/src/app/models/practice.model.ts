export type RunKind = 'ranked' | 'daily' | 'practice' | 'span-test';

export type PracticeOutcome = 'cleared' | 'missed' | null;

export interface LevelConfig {
  readonly level: number;
  readonly gridSize: number;
  readonly sequenceLength: number;
}

export const MIN_PRACTICE_LEVEL = 1;
export const MAX_PRACTICE_LEVEL = 50;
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

/** Sequence length where tile growth slows from +1 per level to +1 every 2 levels. */
export const TILE_GROWTH_PLATEAU_LENGTH = 8;
/** The grid grows once the sequence would cover more than this share of its cells. */
export const MAX_GRID_FILL_RATIO = 0.6;

/**
 * Returns the sequence length for a level: +1 tile per level up to 8 tiles, then +1 every 2 levels.
 */
export function sequenceLengthForLevel(level: number): number {
  const safeLevel = Number.isFinite(level) ? Math.max(1, Math.floor(level)) : 1;
  const plateauLevel = TILE_GROWTH_PLATEAU_LENGTH - 2;
  if (safeLevel <= plateauLevel) return safeLevel + 2;
  return TILE_GROWTH_PLATEAU_LENGTH + Math.floor((safeLevel - plateauLevel) / 2);
}

/**
 * Returns the smallest grid (min 3x3) whose cells stay at most 60% filled by the sequence.
 */
export function gridSizeForSequenceLength(sequenceLength: number): number {
  let gridSize = 3;
  while (sequenceLength > Math.floor(gridSize * gridSize * MAX_GRID_FILL_RATIO)) {
    gridSize += 1;
  }
  return gridSize;
}

/**
 * Computes the deterministic grid size and sequence length for any level.
 */
export function levelConfigFor(level: number): LevelConfig {
  const safeLevel = Number.isFinite(level) ? Math.max(1, Math.floor(level)) : 1;
  const sequenceLength = sequenceLengthForLevel(safeLevel);
  return {
    level: safeLevel,
    gridSize: gridSizeForSequenceLength(sequenceLength),
    sequenceLength,
  };
}
