import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  MAX_RECENT_RUNS,
  STATS_STORAGE_KEY,
  STATS_STORAGE_KEY_V2,
  STATS_STORAGE_KEY_V3,
  STATS_STORAGE_KEY_V4,
  STATS_STORAGE_KEY_V5,
  STATS_STORAGE_KEY_V6,
  StatsService,
} from './stats.service';

describe("StatsService", () => {
  beforeEach(() => {
    localStorage.removeItem(STATS_STORAGE_KEY);
    localStorage.removeItem(STATS_STORAGE_KEY_V2);
    localStorage.removeItem(STATS_STORAGE_KEY_V3);
    localStorage.removeItem(STATS_STORAGE_KEY_V4);
    localStorage.removeItem(STATS_STORAGE_KEY_V5);
    localStorage.removeItem(STATS_STORAGE_KEY_V6);
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), StatsService],
    });
  });

  afterEach(() => {
    localStorage.removeItem(STATS_STORAGE_KEY);
    localStorage.removeItem(STATS_STORAGE_KEY_V2);
    localStorage.removeItem(STATS_STORAGE_KEY_V3);
    localStorage.removeItem(STATS_STORAGE_KEY_V4);
    localStorage.removeItem(STATS_STORAGE_KEY_V5);
    localStorage.removeItem(STATS_STORAGE_KEY_V6);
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

  it("should record runs, update personal bests, and persist usedReplay, usedDecoys, and recallMsPerTile to mnemonic:stats:v6", () => {
    const service = TestBed.inject(StatsService);

    const first = service.recordRun({
      score: 16,
      level: 3,
      maxSpan: 4,
      bestStreak: 2,
      inSequenceTiles: 7,
      outOfSequenceTiles: 0,
      usedReplay: false,
      usedDecoys: false,
      recallMsPerTile: 540.6,
    });
    expect(first.isNewBestScore).toBe(true);
    expect(service.bestScore()).toBe(16);
    expect(service.highestLevel()).toBe(3);
    expect(service.maxMemorySpan()).toBe(4);
    expect(service.bestStreak()).toBe(2);
    expect(service.orderAccuracyPercent()).toBe(100);
    expect(service.recentRuns().length).toBe(1);
    expect(service.recentRuns()[0].usedReplay).toBeFalse();
    expect(service.recentRuns()[0].usedDecoys).toBeFalse();
    expect(service.recentRuns()[0].recallMsPerTile).toBe(541);

    const second = service.recordRun({
      score: 10,
      level: 2,
      maxSpan: 3,
      bestStreak: 1,
      inSequenceTiles: 1,
      outOfSequenceTiles: 2,
      usedReplay: true,
      usedDecoys: true,
      recallMsPerTile: null,
    });
    expect(second.isNewBestScore).toBe(false);
    expect(service.bestScore()).toBe(16);
    expect(service.gamesPlayed()).toBe(2);
    // 8 in-sequence out of 10 total = 80%
    expect(service.orderAccuracyPercent()).toBe(80);
    expect(service.spatialOnlyPercent()).toBe(20);
    expect(service.recentRuns()[0].score).toBe(10);
    expect(service.recentRuns()[0].usedReplay).toBeTrue();
    expect(service.recentRuns()[0].usedDecoys).toBeTrue();
    expect(service.recentRuns()[0].recallMsPerTile).toBeNull();

    const rawV6 = localStorage.getItem(STATS_STORAGE_KEY_V6);
    expect(rawV6).not.toBeNull();
    expect(JSON.parse(rawV6!).version).toBe(6);
  });

  it("should cap recentRuns at 100 entries", () => {
    const service = TestBed.inject(StatsService);
    expect(MAX_RECENT_RUNS).toBe(100);
    for (let i = 1; i <= 105; i++) {
      service.recordRun({
        score: i * 5,
        level: i,
        maxSpan: (i % 6) + 3,
        bestStreak: 1,
        inSequenceTiles: 3,
        outOfSequenceTiles: 0,
        usedReplay: i % 2 === 0,
        usedDecoys: i % 3 === 0,
        recallMsPerTile: 400 + i * 5,
      });
    }
    expect(service.recentRuns().length).toBe(100);
    expect(service.recentRuns()[0].score).toBe(525);
    expect(service.recentRuns()[0].usedReplay).toBeFalse();
    expect(service.recentRuns()[0].usedDecoys).toBeTrue();
    expect(service.recentRuns()[0].recallMsPerTile).toBe(925);
    expect(service.recentRuns()[99].score).toBe(30);
    expect(service.recentRuns()[99].recallMsPerTile).toBe(430);
  });

  it("should fall back to empty stats when mnemonic:stats:v6 contains corrupt JSON or unsupported version", () => {
    localStorage.setItem(STATS_STORAGE_KEY_V6, "{not-valid-json");
    expect(TestBed.inject(StatsService).gamesPlayed()).toBe(0);

    TestBed.resetTestingModule();
    localStorage.setItem(
      STATS_STORAGE_KEY_V6,
      JSON.stringify({ version: 5, byMode: { classic: { version: 1, bestScore: 55 } } })
    );
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), StatsService],
    });
    expect(TestBed.inject(StatsService).bestScore()).toBe(0);

    TestBed.resetTestingModule();
    localStorage.setItem(
      STATS_STORAGE_KEY_V6,
      JSON.stringify({ version: 99, byMode: { classic: { version: 1, bestScore: 55 } } })
    );
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), StatsService],
    });
    expect(TestBed.inject(StatsService).bestScore()).toBe(0);
  });

  it("should auto-migrate valid v5 stats into v6 with recallMsPerTile: null and sanitize fields", () => {
    localStorage.setItem(
      STATS_STORAGE_KEY_V5,
      JSON.stringify({
        version: 5,
        byMode: {
          classic: {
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
                usedReplay: true,
                usedDecoys: true,
              },
              {
                id: "r2",
                timestamp: 1700000000001,
                score: 6,
                level: 1,
                maxSpan: 3,
                bestStreak: 1,
                inSequenceTiles: 3,
                outOfSequenceTiles: 0,
              },
              { id: "", timestamp: -1 },
            ],
          },
        },
      })
    );

    const service = TestBed.inject(StatsService);
    expect(service.gamesPlayed()).toBe(2);
    expect(service.bestScore()).toBe(16);
    expect(service.bestStreak()).toBe(0);
    expect(service.orderAccuracyPercent()).toBe(70);
    expect(service.recentRuns().length).toBe(2);
    expect(service.recentRuns()[0].usedReplay).toBeTrue();
    expect(service.recentRuns()[0].usedDecoys).toBeTrue();
    expect(service.recentRuns()[0].recallMsPerTile).toBeNull();
    expect(service.recentRuns()[1].usedReplay).toBeFalse();
    expect(service.recentRuns()[1].usedDecoys).toBeFalse();
    expect(service.recentRuns()[1].recallMsPerTile).toBeNull();

    const migratedRaw = JSON.parse(localStorage.getItem(STATS_STORAGE_KEY_V6) || "{}");
    expect(migratedRaw.version).toBe(6);
    expect(migratedRaw.byMode.classic.recentRuns.length).toBe(2);

    const fractional = service.recordRun({
      score: 16.8,
      level: 1,
      maxSpan: 0,
      bestStreak: 0,
      inSequenceTiles: 0,
      outOfSequenceTiles: 0,
      usedReplay: false,
      usedDecoys: false,
      recallMsPerTile: -50,
    });
    expect(fractional.isNewBestScore).toBe(false);
    expect(service.recentRuns()[0].recallMsPerTile).toBeNull();

    const nanRun = service.recordRun({
      score: Number.NaN,
      level: Number.NaN,
      maxSpan: -2,
      bestStreak: Number.POSITIVE_INFINITY,
      inSequenceTiles: 0,
      outOfSequenceTiles: 0,
      usedReplay: false,
      usedDecoys: false,
      recallMsPerTile: Number.NaN,
    });
    expect(nanRun.isNewBestScore).toBe(false);
    expect(service.bestScore()).toBe(16);
    expect(service.recentRuns()[0].recallMsPerTile).toBeNull();
  });

  it("should reset stats and remove v1, v2, v3, v4, v5, and v6 localStorage entries", () => {
    localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify({ version: 1, bestScore: 10 }));
    localStorage.setItem(STATS_STORAGE_KEY_V2, JSON.stringify({ version: 2, byMode: {} }));
    localStorage.setItem(STATS_STORAGE_KEY_V3, JSON.stringify({ version: 3, byMode: {} }));
    localStorage.setItem(STATS_STORAGE_KEY_V4, JSON.stringify({ version: 4, byMode: {} }));
    localStorage.setItem(STATS_STORAGE_KEY_V5, JSON.stringify({ version: 5, byMode: {} }));
    const service = TestBed.inject(StatsService);
    service.recordRun({
      score: 20,
      level: 4,
      maxSpan: 5,
      bestStreak: 3,
      inSequenceTiles: 10,
      outOfSequenceTiles: 0,
      usedReplay: false,
      usedDecoys: true,
      recallMsPerTile: 610,
    });

    service.resetStats();
    expect(service.gamesPlayed()).toBe(0);
    expect(service.bestScore()).toBe(0);
    expect(service.recentRuns()).toEqual([]);
    expect(localStorage.getItem(STATS_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(STATS_STORAGE_KEY_V2)).toBeNull();
    expect(localStorage.getItem(STATS_STORAGE_KEY_V3)).toBeNull();
    expect(localStorage.getItem(STATS_STORAGE_KEY_V4)).toBeNull();
    expect(localStorage.getItem(STATS_STORAGE_KEY_V5)).toBeNull();
    expect(localStorage.getItem(STATS_STORAGE_KEY_V6)).toBeNull();
  });

  it("should start all 4 modes clean without migrating v1, v2, v3, or v4 stats into v6", () => {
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
    localStorage.setItem(
      STATS_STORAGE_KEY_V2,
      JSON.stringify({
        version: 2,
        byMode: {
          classic: { version: 1, gamesPlayed: 3, bestScore: 31, highestLevel: 3, maxMemorySpan: 5, bestStreak: 3, totalInSequenceTiles: 12, totalOutOfSequenceTiles: 0, recentRuns: [] },
        },
      })
    );
    localStorage.setItem(
      STATS_STORAGE_KEY_V3,
      JSON.stringify({
        version: 3,
        byMode: {
          classic: { version: 1, gamesPlayed: 5, bestScore: 55, highestLevel: 5, maxMemorySpan: 7, bestStreak: 4, totalInSequenceTiles: 20, totalOutOfSequenceTiles: 0, recentRuns: [] },
          reverse: { version: 1, gamesPlayed: 2, bestScore: 27, highestLevel: 3, maxMemorySpan: 5, bestStreak: 2, totalInSequenceTiles: 9, totalOutOfSequenceTiles: 0, recentRuns: [] },
          strict: { version: 1, gamesPlayed: 2, bestScore: 28, highestLevel: 3, maxMemorySpan: 4, bestStreak: 2, totalInSequenceTiles: 7, totalOutOfSequenceTiles: 0, recentRuns: [] },
          "spatial-flash": { version: 1, gamesPlayed: 2, bestScore: 15, highestLevel: 3, maxMemorySpan: 5, bestStreak: 2, totalInSequenceTiles: 0, totalOutOfSequenceTiles: 9, recentRuns: [] },
        },
      })
    );
    localStorage.setItem(
      STATS_STORAGE_KEY_V4,
      JSON.stringify({
        version: 4,
        byMode: {
          classic: { version: 1, gamesPlayed: 5, bestScore: 55, highestLevel: 5, maxMemorySpan: 7, bestStreak: 4, totalInSequenceTiles: 20, totalOutOfSequenceTiles: 0, recentRuns: [] },
        },
      })
    );

    const service = TestBed.inject(StatsService);
    expect(service.statsForMode("classic")().gamesPlayed).toBe(0);
    expect(service.statsForMode("reverse")().gamesPlayed).toBe(0);
    expect(service.statsForMode("strict")().gamesPlayed).toBe(0);
    expect(service.statsForMode("spatial-flash")().gamesPlayed).toBe(0);
    expect(localStorage.getItem(STATS_STORAGE_KEY_V6)).toBeNull();
  });

  it("should prefer v6 stats over stale v5 stats when both exist", () => {
    localStorage.setItem(
      STATS_STORAGE_KEY_V5,
      JSON.stringify({
        version: 5,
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
      STATS_STORAGE_KEY_V6,
      JSON.stringify({
        version: 6,
        byMode: {
          classic: {
            version: 1,
            gamesPlayed: 1,
            bestScore: 8,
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
            bestScore: 11,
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
    expect(service.statsForMode("classic")().bestScore).toBe(8);
    expect(service.statsForMode("reverse")().bestScore).toBe(11);
  });

  it("should partition recorded runs and resets by mode", () => {
    const service = TestBed.inject(StatsService);
    service.recordRun(
      { score: 12, level: 2, maxSpan: 3, bestStreak: 1, inSequenceTiles: 6, outOfSequenceTiles: 0, usedReplay: false, usedDecoys: false },
      "classic"
    );
    service.recordRun(
      { score: 24, level: 3, maxSpan: 4, bestStreak: 2, inSequenceTiles: 8, outOfSequenceTiles: 0, usedReplay: true, usedDecoys: true },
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
