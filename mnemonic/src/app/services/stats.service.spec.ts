import { provideZonelessChangeDetection } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import {
  STATS_STORAGE_KEY,
  STATS_STORAGE_KEY_V2,
  STATS_STORAGE_KEY_V3,
  StatsService,
} from "./stats.service";

describe("StatsService", () => {
  beforeEach(() => {
    localStorage.removeItem(STATS_STORAGE_KEY);
    localStorage.removeItem(STATS_STORAGE_KEY_V2);
    localStorage.removeItem(STATS_STORAGE_KEY_V3);
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), StatsService],
    });
  });

  afterEach(() => {
    localStorage.removeItem(STATS_STORAGE_KEY);
    localStorage.removeItem(STATS_STORAGE_KEY_V2);
    localStorage.removeItem(STATS_STORAGE_KEY_V3);
  });

  it("should start with empty stats when localStorage has no saved data", () => {
    const service = TestBed.inject(StatsService);
    expect(service.gamesPlayed()).toBe(0);
    expect(service.bestScore()).toBe(0);
    expect(service.highestLevel()).toBe(0);
    expect(service.maxMemorySpan()).toBe(0);
    expect(service.bestStreak()).toBe(0);
    expect(service.orderAccuracyPercent()).toBeNull();
    expect(service.recentRuns()).toEqual([]);
  });

  it("should record runs, update personal bests, and persist to localStorage", () => {
    const service = TestBed.inject(StatsService);

    const first = service.recordRun({
      score: 16,
      level: 3,
      maxSpan: 4,
      bestStreak: 2,
      inSequenceTiles: 7,
      outOfSequenceTiles: 0,
    });
    expect(first.isNewBestScore).toBe(true);
    expect(service.bestScore()).toBe(16);
    expect(service.highestLevel()).toBe(3);
    expect(service.maxMemorySpan()).toBe(4);
    expect(service.bestStreak()).toBe(2);
    expect(service.orderAccuracyPercent()).toBe(100);
    expect(service.recentRuns().length).toBe(1);

    const second = service.recordRun({
      score: 10,
      level: 2,
      maxSpan: 3,
      bestStreak: 1,
      inSequenceTiles: 1,
      outOfSequenceTiles: 2,
    });
    expect(second.isNewBestScore).toBe(false);
    expect(service.bestScore()).toBe(16);
    expect(service.gamesPlayed()).toBe(2);
    // 8 in-sequence out of 10 total = 80%
    expect(service.orderAccuracyPercent()).toBe(80);
    expect(service.spatialOnlyPercent()).toBe(20);
    expect(service.recentRuns()[0].score).toBe(10);
  });

  it("should cap recentRuns at 10 entries", () => {
    const service = TestBed.inject(StatsService);
    for (let i = 1; i <= 12; i++) {
      service.recordRun({
        score: i * 5,
        level: i,
        maxSpan: i + 2,
        bestStreak: 1,
        inSequenceTiles: 3,
        outOfSequenceTiles: 0,
      });
    }
    expect(service.recentRuns().length).toBe(10);
    expect(service.recentRuns()[0].score).toBe(60);
    expect(service.recentRuns()[9].score).toBe(15);
  });

  it("should fall back to empty stats when localStorage contains corrupt JSON or unsupported version across v1, v2, and v3", () => {
    localStorage.setItem(STATS_STORAGE_KEY, "{not-valid-json");
    expect(TestBed.inject(StatsService).gamesPlayed()).toBe(0);

    TestBed.resetTestingModule();
    localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify({ version: 2, bestScore: 99 }));
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), StatsService],
    });
    expect(TestBed.inject(StatsService).bestScore()).toBe(0);

    TestBed.resetTestingModule();
    localStorage.removeItem(STATS_STORAGE_KEY);
    localStorage.setItem(STATS_STORAGE_KEY_V2, "{not-valid-json");
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), StatsService],
    });
    expect(TestBed.inject(StatsService).gamesPlayed()).toBe(0);

    TestBed.resetTestingModule();
    localStorage.removeItem(STATS_STORAGE_KEY_V2);
    localStorage.setItem(STATS_STORAGE_KEY_V3, "{not-valid-json");
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), StatsService],
    });
    expect(TestBed.inject(StatsService).gamesPlayed()).toBe(0);

    TestBed.resetTestingModule();
    localStorage.setItem(
      STATS_STORAGE_KEY_V3,
      JSON.stringify({ version: 99, byMode: { classic: { version: 1, bestScore: 55 } } })
    );
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), StatsService],
    });
    expect(TestBed.inject(StatsService).bestScore()).toBe(0);
  });

  it("should hydrate valid stored stats and sanitize invalid numeric fields on load and recordRun", () => {
    localStorage.setItem(
      STATS_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        gamesPlayed: 2.9,
        bestScore: 16,
        highestLevel: 3,
        maxMemorySpan: 4,
        bestStreak: -5,
        totalInSequenceTiles: 7,
        totalOutOfSequenceTiles: 3,
        recentRuns: [
          {
            id: "r1",
            timestamp: 1700000000000,
            score: 16,
            level: 3,
            maxSpan: 4,
            bestStreak: 2,
            inSequenceTiles: 7,
            outOfSequenceTiles: 3,
          },
          { id: "", timestamp: -1 },
        ],
      })
    );

    const service = TestBed.inject(StatsService);
    expect(service.gamesPlayed()).toBe(2);
    expect(service.bestScore()).toBe(16);
    expect(service.bestStreak()).toBe(0);
    expect(service.orderAccuracyPercent()).toBe(70);
    expect(service.recentRuns().length).toBe(1);

    const fractional = service.recordRun({
      score: 16.8,
      level: 1,
      maxSpan: 0,
      bestStreak: 0,
      inSequenceTiles: 0,
      outOfSequenceTiles: 0,
    });
    expect(fractional.isNewBestScore).toBe(false);

    const nanRun = service.recordRun({
      score: Number.NaN,
      level: Number.NaN,
      maxSpan: -2,
      bestStreak: Number.POSITIVE_INFINITY,
      inSequenceTiles: 0,
      outOfSequenceTiles: 0,
    });
    expect(nanRun.isNewBestScore).toBe(false);
    expect(service.bestScore()).toBe(16);
  });

  it("should reset stats and remove v1, v2, and v3 localStorage entries", () => {
    localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify({ version: 1, bestScore: 10 }));
    localStorage.setItem(STATS_STORAGE_KEY_V2, JSON.stringify({ version: 2, byMode: {} }));
    const service = TestBed.inject(StatsService);
    service.recordRun({
      score: 20,
      level: 4,
      maxSpan: 5,
      bestStreak: 3,
      inSequenceTiles: 10,
      outOfSequenceTiles: 0,
    });

    service.resetStats();
    expect(service.gamesPlayed()).toBe(0);
    expect(service.bestScore()).toBe(0);
    expect(service.recentRuns()).toEqual([]);
    expect(localStorage.getItem(STATS_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(STATS_STORAGE_KEY_V2)).toBeNull();
    expect(localStorage.getItem(STATS_STORAGE_KEY_V3)).toBeNull();
  });

  it("should migrate v1 stats into classic mode and keep other modes empty", () => {
    localStorage.setItem(
      STATS_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        gamesPlayed: 4,
        bestScore: 42,
        highestLevel: 5,
        maxMemorySpan: 6,
        bestStreak: 3,
        totalInSequenceTiles: 10,
        totalOutOfSequenceTiles: 2,
        recentRuns: [],
      })
    );

    const service = TestBed.inject(StatsService);
    expect(service.statsForMode("classic")().bestScore).toBe(42);
    expect(service.statsForMode("classic")().gamesPlayed).toBe(4);
    expect(service.statsForMode("reverse")().gamesPlayed).toBe(0);
    expect(localStorage.getItem(STATS_STORAGE_KEY_V3)).not.toBeNull();
  });

  it("should migrate v2 stats to v3 preserving classic and spatial-flash while resetting reverse and strict", () => {
    localStorage.setItem(
      STATS_STORAGE_KEY_V2,
      JSON.stringify({
        version: 2,
        byMode: {
          classic: {
            version: 1,
            gamesPlayed: 3,
            bestScore: 31,
            highestLevel: 3,
            maxMemorySpan: 5,
            bestStreak: 3,
            totalInSequenceTiles: 12,
            totalOutOfSequenceTiles: 0,
            recentRuns: [],
          },
          reverse: {
            version: 1,
            gamesPlayed: 5,
            bestScore: 52,
            highestLevel: 4,
            maxMemorySpan: 6,
            bestStreak: 4,
            totalInSequenceTiles: 18,
            totalOutOfSequenceTiles: 2,
            recentRuns: [
              {
                id: "rev-old",
                timestamp: 1700000000000,
                score: 52,
                level: 4,
                maxSpan: 6,
                bestStreak: 4,
                inSequenceTiles: 18,
                outOfSequenceTiles: 0,
              },
            ],
          },
          strict: {
            version: 1,
            gamesPlayed: 2,
            bestScore: 28,
            highestLevel: 3,
            maxMemorySpan: 4,
            bestStreak: 2,
            totalInSequenceTiles: 7,
            totalOutOfSequenceTiles: 0,
            recentRuns: [],
          },
          "spatial-flash": {
            version: 1,
            gamesPlayed: 2,
            bestScore: 15,
            highestLevel: 3,
            maxMemorySpan: 5,
            bestStreak: 2,
            totalInSequenceTiles: 0,
            totalOutOfSequenceTiles: 9,
            recentRuns: [],
          },
        },
      })
    );

    const service = TestBed.inject(StatsService);
    const classicStats = service.statsForMode("classic")();
    expect(classicStats.gamesPlayed).toBe(3);
    expect(classicStats.bestScore).toBe(31);
    expect(classicStats.highestLevel).toBe(3);
    expect(classicStats.maxMemorySpan).toBe(5);
    expect(classicStats.bestStreak).toBe(3);
    expect(classicStats.totalInSequenceTiles).toBe(12);
    expect(classicStats.totalOutOfSequenceTiles).toBe(0);

    const flashStats = service.statsForMode("spatial-flash")();
    expect(flashStats.gamesPlayed).toBe(2);
    expect(flashStats.bestScore).toBe(15);
    expect(flashStats.totalOutOfSequenceTiles).toBe(9);

    expect(service.statsForMode("reverse")().gamesPlayed).toBe(0);
    expect(service.statsForMode("reverse")().bestScore).toBe(0);
    expect(service.statsForMode("reverse")().recentRuns).toEqual([]);
    expect(service.statsForMode("strict")().gamesPlayed).toBe(0);
    expect(service.statsForMode("strict")().bestScore).toBe(0);

    const rawV3 = localStorage.getItem(STATS_STORAGE_KEY_V3);
    expect(rawV3).not.toBeNull();
    expect(JSON.parse(rawV3!).version).toBe(3);

    // Record a post-migration Reverse run and reload with stale v2 still in storage
    service.recordRun(
      { score: 9, level: 1, maxSpan: 3, bestStreak: 1, inSequenceTiles: 3, outOfSequenceTiles: 0 },
      "reverse"
    );
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), StatsService],
    });
    const reloaded = TestBed.inject(StatsService);
    expect(reloaded.statsForMode("reverse")().bestScore).toBe(9);
    expect(reloaded.statsForMode("classic")().bestScore).toBe(31);
  });

  it("should persist empty v3 store when v2 only contained reverse and strict runs", () => {
    localStorage.setItem(
      STATS_STORAGE_KEY_V2,
      JSON.stringify({
        version: 2,
        byMode: {
          reverse: {
            version: 1,
            gamesPlayed: 1,
            bestScore: 6,
            highestLevel: 1,
            maxMemorySpan: 3,
            bestStreak: 1,
            totalInSequenceTiles: 3,
            totalOutOfSequenceTiles: 0,
            recentRuns: [],
          },
          strict: {
            version: 1,
            gamesPlayed: 1,
            bestScore: 6,
            highestLevel: 1,
            maxMemorySpan: 3,
            bestStreak: 1,
            totalInSequenceTiles: 3,
            totalOutOfSequenceTiles: 0,
            recentRuns: [],
          },
        },
      })
    );

    const service = TestBed.inject(StatsService);
    expect(service.statsForMode("reverse")().gamesPlayed).toBe(0);
    expect(service.statsForMode("strict")().gamesPlayed).toBe(0);
    expect(localStorage.getItem(STATS_STORAGE_KEY_V3)).not.toBeNull();
  });

  it("should prefer v3 stats over stale v2 stats when both exist", () => {
    localStorage.setItem(
      STATS_STORAGE_KEY_V2,
      JSON.stringify({
        version: 2,
        byMode: {
          classic: {
            version: 1,
            gamesPlayed: 9,
            bestScore: 99,
            highestLevel: 7,
            maxMemorySpan: 9,
            bestStreak: 5,
            totalInSequenceTiles: 20,
            totalOutOfSequenceTiles: 0,
            recentRuns: [],
          },
        },
      })
    );
    localStorage.setItem(
      STATS_STORAGE_KEY_V3,
      JSON.stringify({
        version: 3,
        byMode: {
          classic: {
            version: 1,
            gamesPlayed: 1,
            bestScore: 6,
            highestLevel: 1,
            maxMemorySpan: 3,
            bestStreak: 1,
            totalInSequenceTiles: 3,
            totalOutOfSequenceTiles: 0,
            recentRuns: [],
          },
          reverse: {
            version: 1,
            gamesPlayed: 1,
            bestScore: 9,
            highestLevel: 1,
            maxMemorySpan: 3,
            bestStreak: 1,
            totalInSequenceTiles: 3,
            totalOutOfSequenceTiles: 0,
            recentRuns: [],
          },
        },
      })
    );

    const service = TestBed.inject(StatsService);
    expect(service.statsForMode("classic")().bestScore).toBe(6);
    expect(service.statsForMode("reverse")().bestScore).toBe(9);
  });

  it("should partition recorded runs and resets by mode", () => {
    const service = TestBed.inject(StatsService);
    service.recordRun(
      { score: 12, level: 2, maxSpan: 3, bestStreak: 1, inSequenceTiles: 6, outOfSequenceTiles: 0 },
      "classic"
    );
    service.recordRun(
      { score: 24, level: 3, maxSpan: 4, bestStreak: 2, inSequenceTiles: 8, outOfSequenceTiles: 0 },
      "reverse"
    );

    expect(service.statsForMode("classic")().bestScore).toBe(12);
    expect(service.statsForMode("reverse")().bestScore).toBe(24);
    expect(service.statsForMode("strict")().gamesPlayed).toBe(0);

    service.resetStats("classic");
    expect(service.statsForMode("classic")().gamesPlayed).toBe(0);
    expect(service.statsForMode("reverse")().bestScore).toBe(24);
  });
});
