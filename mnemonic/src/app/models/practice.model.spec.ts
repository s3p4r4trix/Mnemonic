import {
  clampPracticeLevel,
  DEFAULT_PRACTICE_LEVEL,
  levelConfigFor,
  MAX_PRACTICE_LEVEL,
  MIN_PRACTICE_LEVEL,
  parsePracticeLevel,
} from './practice.model';

describe('practice.model', () => {
  describe('levelConfigFor', () => {
    it('computes gridSize and sequenceLength matching ranked progression', () => {
      expect(levelConfigFor(1)).toEqual({ level: 1, gridSize: 3, sequenceLength: 3 });
      expect(levelConfigFor(2)).toEqual({ level: 2, gridSize: 3, sequenceLength: 4 });
      expect(levelConfigFor(3)).toEqual({ level: 3, gridSize: 3, sequenceLength: 5 });
      expect(levelConfigFor(4)).toEqual({ level: 4, gridSize: 4, sequenceLength: 6 });
      expect(levelConfigFor(6)).toEqual({ level: 6, gridSize: 4, sequenceLength: 8 });
      // Tile growth slows to +1 every 2 levels after 8 tiles
      expect(levelConfigFor(7)).toEqual({ level: 7, gridSize: 4, sequenceLength: 8 });
      expect(levelConfigFor(9)).toEqual({ level: 9, gridSize: 4, sequenceLength: 9 });
      // Grid grows only once tiles exceed 60% of its cells
      expect(levelConfigFor(10)).toEqual({ level: 10, gridSize: 5, sequenceLength: 10 });
      expect(levelConfigFor(21)).toEqual({ level: 21, gridSize: 5, sequenceLength: 15 });
      expect(levelConfigFor(22)).toEqual({ level: 22, gridSize: 6, sequenceLength: 16 });
      expect(levelConfigFor(30)).toEqual({ level: 30, gridSize: 6, sequenceLength: 20 });
      expect(levelConfigFor(34)).toEqual({ level: 34, gridSize: 7, sequenceLength: 22 });
      expect(levelConfigFor(50)).toEqual({ level: 50, gridSize: 8, sequenceLength: 30 });
    });

    it('falls back to level 1 for non-positive or non-finite values', () => {
      expect(levelConfigFor(0)).toEqual({ level: 1, gridSize: 3, sequenceLength: 3 });
      expect(levelConfigFor(-4)).toEqual({ level: 1, gridSize: 3, sequenceLength: 3 });
      expect(levelConfigFor(Number.NaN)).toEqual({ level: 1, gridSize: 3, sequenceLength: 3 });
      expect(levelConfigFor(3.9)).toEqual({ level: 3, gridSize: 3, sequenceLength: 5 });
    });
  });

  describe('clampPracticeLevel', () => {
    it('clamps out-of-range numbers and floors decimals', () => {
      expect(clampPracticeLevel(0)).toBe(MIN_PRACTICE_LEVEL);
      expect(clampPracticeLevel(-10)).toBe(MIN_PRACTICE_LEVEL);
      expect(clampPracticeLevel(99)).toBe(MAX_PRACTICE_LEVEL);
      expect(clampPracticeLevel(7.8)).toBe(7);
      expect(clampPracticeLevel(1)).toBe(1);
      expect(clampPracticeLevel(30)).toBe(30);
    });

    it('returns default level for non-number or non-finite inputs', () => {
      expect(clampPracticeLevel(undefined)).toBe(DEFAULT_PRACTICE_LEVEL);
      expect(clampPracticeLevel(null)).toBe(DEFAULT_PRACTICE_LEVEL);
      expect(clampPracticeLevel('5')).toBe(DEFAULT_PRACTICE_LEVEL);
      expect(clampPracticeLevel(Number.NaN)).toBe(DEFAULT_PRACTICE_LEVEL);
      expect(clampPracticeLevel(Infinity)).toBe(DEFAULT_PRACTICE_LEVEL);
    });
  });

  describe('parsePracticeLevel', () => {
    it('parses valid integer strings and clamps range', () => {
      expect(parsePracticeLevel('1')).toBe(1);
      expect(parsePracticeLevel('12')).toBe(12);
      expect(parsePracticeLevel('75')).toBe(MAX_PRACTICE_LEVEL);
      expect(parsePracticeLevel('-2')).toBe(MIN_PRACTICE_LEVEL);
    });

    it('returns default level for null, empty, or invalid strings', () => {
      expect(parsePracticeLevel(null)).toBe(DEFAULT_PRACTICE_LEVEL);
      expect(parsePracticeLevel('')).toBe(DEFAULT_PRACTICE_LEVEL);
      expect(parsePracticeLevel('  ')).toBe(DEFAULT_PRACTICE_LEVEL);
      expect(parsePracticeLevel('abc')).toBe(DEFAULT_PRACTICE_LEVEL);
    });
  });
});
