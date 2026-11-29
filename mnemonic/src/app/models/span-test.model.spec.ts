import {
  compareSpanToBracket,
  computeConvergedSpan,
  CORSI_AGE_BRACKETS,
  createInitialSpanTestProgress,
  isCorsiAgeBracketId,
  SPAN_TEST_MAX_SPAN,
  SPAN_TEST_MIN_SPAN,
  SPAN_TEST_START_SPAN,
  SPAN_TEST_TOTAL_ROUNDS,
  SpanTestProgress,
  SpanTestRound,
  stepSpanTest,
} from './span-test.model';

function runOutcomes(outcomes: readonly boolean[]): SpanTestProgress {
  let progress = createInitialSpanTestProgress();
  for (const passed of outcomes) {
    progress = stepSpanTest(progress, passed).nextProgress;
  }
  return progress;
}

describe('span-test.model', () => {
  describe('stepSpanTest', () => {
    it('uses 1-up fast-start until the first miss, then switches to 2-up/1-down', () => {
      let progress = createInitialSpanTestProgress();
      expect(progress.round).toBe(1);
      expect(progress.currentSpan).toBe(SPAN_TEST_START_SPAN);

      // R1 pass (fast-start): 4 -> 5
      const r1 = stepSpanTest(progress, true);
      expect(r1.recordedRound).toEqual({ round: 1, span: 4, passed: true, isReversal: false });
      expect(r1.nextSpan).toBe(5);
      expect(r1.stepHint).toBe('Next: Span 5');
      expect(r1.isComplete).toBeFalse();
      progress = r1.nextProgress;

      // R2 pass (fast-start): 5 -> 6
      const r2 = stepSpanTest(progress, true);
      expect(r2.nextSpan).toBe(6);
      progress = r2.nextProgress;

      // R3 miss: triggers reversal at span 6 and switches to 2-up/1-down (6 -> 5)
      const r3 = stepSpanTest(progress, false);
      expect(r3.recordedRound).toEqual({ round: 3, span: 6, passed: false, isReversal: true });
      expect(r3.nextSpan).toBe(5);
      expect(r3.nextProgress.hasMissed).toBeTrue();
      progress = r3.nextProgress;

      // R4 pass (first pass after miss): holds at span 5
      const r4 = stepSpanTest(progress, true);
      expect(r4.recordedRound).toEqual({ round: 4, span: 5, passed: true, isReversal: false });
      expect(r4.nextSpan).toBe(5);
      expect(r4.stepHint).toBe('1 more pass to step up');
      progress = r4.nextProgress;

      // R5 pass (second consecutive pass at span 5): steps up to 6 and triggers reversal
      const r5 = stepSpanTest(progress, true);
      expect(r5.recordedRound).toEqual({ round: 5, span: 5, passed: true, isReversal: true });
      expect(r5.nextSpan).toBe(6);
      expect(r5.stepHint).toBe('Next: Span 6');
    });

    it('clamps spans between SPAN_TEST_MIN_SPAN (2) and SPAN_TEST_MAX_SPAN (12)', () => {
      // Miss repeatedly from span 4 -> drops to 3, 2, then holds at 2
      const missedDown = runOutcomes([false, false, false, false]);
      expect(missedDown.currentSpan).toBe(SPAN_TEST_MIN_SPAN);
      const holdLow = stepSpanTest(missedDown, false);
      expect(holdLow.nextSpan).toBe(SPAN_TEST_MIN_SPAN);
      expect(holdLow.stepHint).toBe('Holding at Span 2');

      // Pass all 9 rounds during fast-start: 4 -> 5..12, then holds at 12 on round 9
      let p = createInitialSpanTestProgress();
      let ninthResult = stepSpanTest(p, true);
      p = ninthResult.nextProgress;
      for (let i = 2; i <= 9; i++) {
        ninthResult = stepSpanTest(p, true);
        p = ninthResult.nextProgress;
      }
      expect(ninthResult.recordedRound.span).toBe(SPAN_TEST_MAX_SPAN);
      expect(ninthResult.nextSpan).toBe(SPAN_TEST_MAX_SPAN);
      expect(ninthResult.stepHint).toBe('Holding at Span 12');

      const tenthResult = stepSpanTest(p, true);
      expect(tenthResult.isComplete).toBeTrue();
      expect(tenthResult.recordedRound.round).toBe(SPAN_TEST_TOTAL_ROUNDS);
      expect(tenthResult.stepHint).toBe('');
      expect(tenthResult.nextProgress.round).toBe(SPAN_TEST_TOTAL_ROUNDS);
    });
  });

  describe('computeConvergedSpan', () => {
    it('averages reversal spans rounded to 1 decimal place', () => {
      const rounds: SpanTestRound[] = [
        { round: 1, span: 4, passed: true, isReversal: false },
        { round: 2, span: 5, passed: false, isReversal: true },
        { round: 3, span: 4, passed: true, isReversal: false },
        { round: 4, span: 4, passed: true, isReversal: true },
        { round: 5, span: 5, passed: true, isReversal: false },
        { round: 6, span: 5, passed: false, isReversal: true },
      ];
      // Reversals at 5, 4, 5 -> 14 / 3 = 4.666... -> 4.7
      expect(computeConvergedSpan(rounds)).toBe(4.7);
    });

    it('falls back to maxPassedSpan when no reversals occur and SPAN_TEST_MIN_SPAN when all rounds miss', () => {
      const allPass = runOutcomes(Array(10).fill(true)).rounds;
      expect(allPass.some(r => r.isReversal)).toBeFalse();
      expect(computeConvergedSpan(allPass)).toBe(SPAN_TEST_MAX_SPAN);

      const allMiss = runOutcomes(Array(10).fill(false)).rounds;
      expect(allMiss.some(r => r.isReversal)).toBeFalse();
      expect(computeConvergedSpan(allMiss)).toBe(SPAN_TEST_MIN_SPAN);
    });
  });

  describe('Corsi age brackets', () => {
    it('validates age bracket ids and compares converged span against mean ± 1 SD', () => {
      expect(isCorsiAgeBracketId('30-39')).toBeTrue();
      expect(isCorsiAgeBracketId('invalid')).toBeFalse();
      expect(isCorsiAgeBracketId(null)).toBeFalse();

      const bracket = CORSI_AGE_BRACKETS.find(b => b.id === '30-39')!;
      // 30-39: mean 5.8, sd 1.0 -> band 4.8–6.8
      expect(compareSpanToBracket(7.2, bracket).band).toBe('above');
      expect(compareSpanToBracket(5.8, bracket).band).toBe('within');
      expect(compareSpanToBracket(4.5, bracket).band).toBe('below');
      expect(compareSpanToBracket(4.8, bracket).summary).toContain('4.8–6.8');
    });
  });
});
