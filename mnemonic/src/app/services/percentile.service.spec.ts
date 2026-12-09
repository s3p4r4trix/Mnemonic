import { TestBed } from '@angular/core/testing';
import {
  bucketScoreForRun,
  formatPercentileOrdinal,
  formatTopPercent,
  parsePercentileSummary,
  PERCENTILE_E2E_URL_STORAGE_KEY,
  PERCENTILE_ENABLED_STORAGE_KEY,
  PercentileSummary,
} from '../models/percentile.model';
import {
  PERCENTILE_API_BASE_URL,
  PERCENTILE_API_BASE_URL_TOKEN,
  PercentileService,
  resolveDefaultPercentileApiBaseUrl,
} from './percentile.service';

function makeSummary(overrides: Partial<PercentileSummary> = {}): PercentileSummary {
  return {
    runKind: 'ranked',
    mode: 'classic',
    dateKeyOrAll: 'all',
    bucketWidth: 5,
    totalRuns: 20,
    minSampleSize: 10,
    scoreBucket: 15,
    percentile: 82,
    buckets: [
      { scoreBucket: 5, count: 6 },
      { scoreBucket: 10, count: 8 },
      { scoreBucket: 15, count: 4 },
      { scoreBucket: 20, count: 2 },
    ],
    ...overrides,
  };
}

describe('PercentileModel helpers', () => {
  it('buckets ranked/daily by 5 points and span-test by tenths', () => {
    expect(bucketScoreForRun('ranked', 16)).toBe(15);
    expect(bucketScoreForRun('daily', 0)).toBe(0);
    expect(bucketScoreForRun('span-test', 5.4)).toBe(54);
  });

  it('formats ordinals and top percentages cleanly', () => {
    expect(formatPercentileOrdinal(1)).toBe('1st');
    expect(formatPercentileOrdinal(2)).toBe('2nd');
    expect(formatPercentileOrdinal(3)).toBe('3rd');
    expect(formatPercentileOrdinal(11)).toBe('11th');
    expect(formatPercentileOrdinal(12)).toBe('12th');
    expect(formatPercentileOrdinal(13)).toBe('13th');
    expect(formatPercentileOrdinal(82)).toBe('82nd');
    expect(formatTopPercent(82)).toBe(18);
    expect(formatTopPercent(100)).toBe(1);
  });

  it('rejects malformed API responses at boundary', () => {
    expect(parsePercentileSummary(null)).toBeNull();
    expect(parsePercentileSummary({ runKind: 'practice' })).toBeNull();
    expect(parsePercentileSummary(makeSummary())).toEqual(makeSummary());
  });
});

describe('PercentileService', () => {
  beforeEach(() => {
    localStorage.removeItem(PERCENTILE_ENABLED_STORAGE_KEY);
    localStorage.removeItem(PERCENTILE_E2E_URL_STORAGE_KEY);
  });

  afterEach(() => {
    localStorage.removeItem(PERCENTILE_ENABLED_STORAGE_KEY);
    localStorage.removeItem(PERCENTILE_E2E_URL_STORAGE_KEY);
  });

  it('points production constant at Cloudflare Worker while isolating localhost without override', () => {
    expect(PERCENTILE_API_BASE_URL).toBe('https://mnemonic-api.s3p4r4trix.workers.dev');
    expect(resolveDefaultPercentileApiBaseUrl()).toBe('');

    localStorage.setItem(PERCENTILE_E2E_URL_STORAGE_KEY, 'http://127.0.0.1:8787');
    expect(resolveDefaultPercentileApiBaseUrl()).toBe('http://127.0.0.1:8787');

    localStorage.setItem(PERCENTILE_E2E_URL_STORAGE_KEY, 'https://evil.example');
    expect(resolveDefaultPercentileApiBaseUrl()).toBe('');
  });

  it('no-ops cleanly when API base URL is unconfigured', async () => {
    const fetchSpy = spyOn(globalThis, 'fetch');
    TestBed.configureTestingModule({
      providers: [{ provide: PERCENTILE_API_BASE_URL_TOKEN, useValue: '' }],
    });
    const service = TestBed.inject(PercentileService);

    expect(service.isConfigured()).toBeFalse();
    service.submitCompletedRun({
      runKind: 'ranked',
      mode: 'classic',
      dateKeyOrAll: 'all',
      score: 16,
      level: 3,
      speedPreset: 'normal',
      elapsedMs: 25000,
    });
    const loaded = await service.loadDistribution({
      runKind: 'ranked',
      mode: 'classic',
      dateKeyOrAll: 'all',
      score: 16,
    });

    expect(loaded).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('posts completed run via native fetch and stores validated result', async () => {
    const expected = makeSummary();
    const fetchSpy = spyOn(globalThis, 'fetch').and.resolveTo(
      new Response(JSON.stringify(expected), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    TestBed.configureTestingModule({
      providers: [{ provide: PERCENTILE_API_BASE_URL_TOKEN, useValue: 'https://api.example.com' }],
    });
    const service = TestBed.inject(PercentileService);

    await service.submitCompletedRun({
      runKind: 'ranked',
      mode: 'classic',
      dateKeyOrAll: 'all',
      score: 16,
      level: 3,
      speedPreset: 'normal',
      elapsedMs: 25000,
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.calls.mostRecent().args[0]).toBe('https://api.example.com/v1/runs');
    // Workers deployed before Decoys were removed still require the legacy usedDecoys flag
    const postedBody = JSON.parse(String(fetchSpy.calls.mostRecent().args[1]?.body));
    expect(postedBody.usedDecoys).toBeFalse();
    expect(service.lastRunResult()).toEqual(expected);
  });

  it('degrades silently on network errors and ignores stale responses after clearLastRunResult', async () => {
    let resolveFetch!: (value: Response) => void;
    const pendingFetch = new Promise<Response>(res => {
      resolveFetch = res;
    });
    const fetchSpy = spyOn(globalThis, 'fetch').and.returnValue(pendingFetch);

    TestBed.configureTestingModule({
      providers: [{ provide: PERCENTILE_API_BASE_URL_TOKEN, useValue: 'https://api.example.com' }],
    });
    const service = TestBed.inject(PercentileService);

    const pendingPost = service.submitCompletedRun({
      runKind: 'ranked',
      mode: 'classic',
      dateKeyOrAll: 'all',
      score: 16,
      level: 3,
      speedPreset: 'normal',
      elapsedMs: 25000,
    });

    service.clearLastRunResult();
    resolveFetch(
      new Response(JSON.stringify(makeSummary()), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    await pendingPost;
    expect(service.lastRunResult()).toBeNull();

    fetchSpy.and.rejectWith(new Error('offline'));
    const dist = await service.loadDistribution({
      runKind: 'ranked',
      mode: 'classic',
      dateKeyOrAll: 'all',
      score: 16,
    });
    expect(dist).toBeNull();
  });

  it('stops sending requests and clears state when disabled', async () => {
    const fetchSpy = spyOn(globalThis, 'fetch');
    TestBed.configureTestingModule({
      providers: [{ provide: PERCENTILE_API_BASE_URL_TOKEN, useValue: 'https://api.example.com' }],
    });
    const service = TestBed.inject(PercentileService);

    service.setEnabled(false);
    expect(localStorage.getItem(PERCENTILE_ENABLED_STORAGE_KEY)).toBe('false');
    expect(service.isActive()).toBeFalse();

    service.submitCompletedRun({
      runKind: 'ranked',
      mode: 'classic',
      dateKeyOrAll: 'all',
      score: 16,
      level: 3,
      speedPreset: 'normal',
      elapsedMs: 25000,
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
