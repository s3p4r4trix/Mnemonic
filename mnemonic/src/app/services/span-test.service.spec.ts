import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  EMPTY_SPAN_TEST_STATS,
  MAX_RECENT_SPAN_TESTS,
  SPAN_TEST_STORAGE_KEY,
  SpanTestRound,
} from '../models/span-test.model';
import { SpanTestService } from './span-test.service';

function makeRounds(spans: readonly { span: number; passed: boolean; isReversal: boolean }[]): SpanTestRound[] {
  return spans.map((s, idx) => ({
    round: idx + 1,
    span: s.span,
    passed: s.passed,
    isReversal: s.isReversal,
  }));
}

describe('SpanTestService', () => {
  let service: SpanTestService;

  beforeEach(() => {
    localStorage.removeItem(SPAN_TEST_STORAGE_KEY);
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), SpanTestService],
    });
    service = TestBed.inject(SpanTestService);
  });

  afterEach(() => {
    localStorage.removeItem(SPAN_TEST_STORAGE_KEY);
  });

  it('initializes with empty stats when storage is empty', () => {
    expect(service.stats()).toEqual(EMPTY_SPAN_TEST_STATS);
    expect(service.bestSpan()).toBeNull();
    expect(service.latestSpan()).toBeNull();
    expect(service.hasRecordedTests()).toBeFalse();
  });

  it('persists recorded span tests, tracks isNewBestSpan, caps recentTests at 10, and hydrates on reload', () => {
    const first = service.recordTest(
      makeRounds([
        { span: 4, passed: true, isReversal: false },
        { span: 5, passed: false, isReversal: true },
        { span: 4, passed: true, isReversal: false },
        { span: 4, passed: true, isReversal: true },
      ])
    );
    expect(first.isNewBestSpan).toBeTrue();
    expect(first.record.convergedSpan).toBe(4.5);
    expect(first.record.maxPassedSpan).toBe(4);
    expect(first.record.passedRounds).toBe(3);
    expect(first.record.reversalCount).toBe(2);
    expect(service.bestSpan()).toBe(4.5);
    expect(service.latestSpan()).toBe(4.5);
    expect(service.testsCompleted()).toBe(1);

    const higher = service.recordTest(
      makeRounds([
        { span: 6, passed: false, isReversal: true },
        { span: 5, passed: true, isReversal: false },
        { span: 5, passed: true, isReversal: true },
      ])
    );
    expect(higher.isNewBestSpan).toBeTrue();
    expect(higher.record.convergedSpan).toBe(5.5);
    expect(service.bestSpan()).toBe(5.5);

    const lower = service.recordTest(
      makeRounds([
        { span: 4, passed: false, isReversal: true },
        { span: 3, passed: true, isReversal: true },
      ])
    );
    expect(lower.isNewBestSpan).toBeFalse();
    expect(service.bestSpan()).toBe(5.5);
    expect(service.latestSpan()).toBe(3.5);

    for (let i = 0; i < 10; i++) {
      service.recordTest(makeRounds([{ span: 4, passed: true, isReversal: false }]));
    }
    expect(service.testsCompleted()).toBe(13);
    expect(service.recentTests().length).toBe(MAX_RECENT_SPAN_TESTS);

    service.setAgeBracket('30-39');
    expect(service.ageBracket()).toBe('30-39');

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), SpanTestService],
    });
    const reloaded = TestBed.inject(SpanTestService);
    expect(reloaded.testsCompleted()).toBe(13);
    expect(reloaded.bestSpan()).toBe(5.5);
    expect(reloaded.ageBracket()).toBe('30-39');
    expect(reloaded.recentTests().length).toBe(MAX_RECENT_SPAN_TESTS);
  });

  it('resets stats cleanly and falls back safely on malformed localStorage', () => {
    service.recordTest(makeRounds([{ span: 5, passed: true, isReversal: true }]));
    service.setAgeBracket('40-49');
    expect(service.hasRecordedTests()).toBeTrue();

    service.resetSpanStats();
    expect(service.stats()).toEqual(EMPTY_SPAN_TEST_STATS);
    expect(localStorage.getItem(SPAN_TEST_STORAGE_KEY)).toBeNull();

    localStorage.setItem(SPAN_TEST_STORAGE_KEY, '{bad-json');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), SpanTestService],
    });
    const malformed = TestBed.inject(SpanTestService);
    expect(malformed.stats()).toEqual(EMPTY_SPAN_TEST_STATS);

    localStorage.setItem(
      SPAN_TEST_STORAGE_KEY,
      JSON.stringify({ version: 99, testsCompleted: 5, bestSpan: 99 })
    );
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), SpanTestService],
    });
    const wrongVersion = TestBed.inject(SpanTestService);
    expect(wrongVersion.stats()).toEqual(EMPTY_SPAN_TEST_STATS);

    localStorage.setItem(
      SPAN_TEST_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        testsCompleted: 0,
        bestSpan: 99,
        latestSpan: 0.5,
        maxPassedSpan: 99,
        ageBracket: 'bad-bracket',
        recentTests: [
          { id: '', timestamp: 1, convergedSpan: 4 },
          {
            id: 'ok-1',
            timestamp: 100,
            convergedSpan: 5.5,
            maxPassedSpan: 40,
            passedRounds: 99,
            totalRounds: 99,
            reversalCount: 99,
            rounds: [
              { round: 0, span: 4, passed: true, isReversal: false },
              { round: 1, span: 4, passed: true, isReversal: false },
            ],
          },
        ],
      })
    );
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), SpanTestService],
    });
    const sanitized = TestBed.inject(SpanTestService);
    expect(sanitized.bestSpan()).toBeNull();
    expect(sanitized.latestSpan()).toBeNull();
    expect(sanitized.maxPassedSpan()).toBe(12);
    expect(sanitized.ageBracket()).toBeNull();
    expect(sanitized.hasRecordedTests()).toBeTrue();
    expect(sanitized.recentTests().length).toBe(1);
    expect(sanitized.recentTests()[0]).toEqual({
      id: 'ok-1',
      timestamp: 100,
      convergedSpan: 5.5,
      maxPassedSpan: 12,
      passedRounds: 10,
      totalRounds: 10,
      reversalCount: 10,
      rounds: [{ round: 1, span: 4, passed: true, isReversal: false }],
    });
  });
});
