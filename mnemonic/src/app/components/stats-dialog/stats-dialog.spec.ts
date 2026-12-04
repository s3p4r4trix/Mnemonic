import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogRef } from '@angular/material/dialog';
import { SPAN_TEST_STORAGE_KEY } from '../../models/span-test.model';
import { PERCENTILE_ENABLED_STORAGE_KEY } from '../../models/percentile.model';
import { DAILY_STORAGE_KEY_V1, DailyChallengeService } from '../../services/daily-challenge.service';
import { GameService } from '../../services/game.service';
import {
  PERCENTILE_API_BASE_URL_TOKEN,
  PercentileService,
} from '../../services/percentile.service';
import { SpanTestService } from '../../services/span-test.service';
import {
  STATS_STORAGE_KEY,
  STATS_STORAGE_KEY_V2,
  STATS_STORAGE_KEY_V3,
  STATS_STORAGE_KEY_V4,
  STATS_STORAGE_KEY_V5,
  STATS_STORAGE_KEY_V6,
  StatsService,
} from '../../services/stats.service';
import { StatsDialogComponent } from './stats-dialog';

describe("StatsDialogComponent", () => {
  let fixture: ComponentFixture<StatsDialogComponent>;
  let component: StatsDialogComponent;
  let statsService: StatsService;
  let dailyService: DailyChallengeService;
  let spanTestService: SpanTestService;
  let gameService: GameService;
  let dialogRefSpy: jasmine.SpyObj<MatDialogRef<StatsDialogComponent>>;
  let originalClipboardDescriptor: PropertyDescriptor | undefined;

  beforeEach(async () => {
    originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    localStorage.removeItem(STATS_STORAGE_KEY);
    localStorage.removeItem(STATS_STORAGE_KEY_V2);
    localStorage.removeItem(STATS_STORAGE_KEY_V3);
    localStorage.removeItem(STATS_STORAGE_KEY_V4);
    localStorage.removeItem(STATS_STORAGE_KEY_V5);
    localStorage.removeItem(STATS_STORAGE_KEY_V6);
    localStorage.removeItem(DAILY_STORAGE_KEY_V1);
    localStorage.removeItem(SPAN_TEST_STORAGE_KEY);
    dialogRefSpy = jasmine.createSpyObj("MatDialogRef", ["close"]);

    await TestBed.configureTestingModule({
      imports: [StatsDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        StatsService,
        DailyChallengeService,
        SpanTestService,
        GameService,
        { provide: MatDialogRef, useValue: dialogRefSpy },
      ],
    }).compileComponents();

    statsService = TestBed.inject(StatsService);
    dailyService = TestBed.inject(DailyChallengeService);
    spanTestService = TestBed.inject(SpanTestService);
    gameService = TestBed.inject(GameService);
    fixture = TestBed.createComponent(StatsDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    if (originalClipboardDescriptor) {
      Object.defineProperty(navigator, "clipboard", originalClipboardDescriptor);
    } else {
      delete (navigator as unknown as Record<string, unknown>)["clipboard"];
    }
    localStorage.removeItem(STATS_STORAGE_KEY);
    localStorage.removeItem(STATS_STORAGE_KEY_V2);
    localStorage.removeItem(STATS_STORAGE_KEY_V3);
    localStorage.removeItem(STATS_STORAGE_KEY_V4);
    localStorage.removeItem(STATS_STORAGE_KEY_V5);
    localStorage.removeItem(STATS_STORAGE_KEY_V6);
    localStorage.removeItem(DAILY_STORAGE_KEY_V1);
    localStorage.removeItem(SPAN_TEST_STORAGE_KEY);
  });

  it("should render empty state when no runs have been recorded", () => {
    const text = (fixture.nativeElement as HTMLElement).textContent ?? "";
    expect(text).toContain("No ranked runs recorded yet");
  });

  it("should render recorded stats and allow two-step reset confirmation", () => {
    statsService.recordRun({
      score: 16,
      level: 3,
      maxSpan: 4,
      bestStreak: 2,
      inSequenceTiles: 7,
      outOfSequenceTiles: 0,
      usedReplay: false,
      usedDecoys: false,
    });
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? "";
    expect(text).toContain("16");
    expect(text).toContain("100%");

    component.requestReset();
    fixture.detectChanges();
    expect(component.confirmingReset()).toBe(true);

    component.confirmReset();
    fixture.detectChanges();
    expect(statsService.gamesPlayed()).toBe(0);
    expect(component.confirmingReset()).toBe(false);
  });

  it("should switch mode tabs and display mode-specific stats", () => {
    statsService.recordRun(
      { score: 12, level: 2, maxSpan: 3, bestStreak: 1, inSequenceTiles: 6, outOfSequenceTiles: 0, usedReplay: false, usedDecoys: false },
      "classic"
    );
    statsService.recordRun(
      { score: 33, level: 4, maxSpan: 5, bestStreak: 3, inSequenceTiles: 10, outOfSequenceTiles: 0, usedReplay: false, usedDecoys: false },
      "reverse"
    );
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain("12");

    component.selectTab("reverse");
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain("33");
  });

  it("should render Daily tab with 84 heatmap cells, streak stats, and isolated Daily reset", () => {
    statsService.recordRun(
      { score: 12, level: 2, maxSpan: 3, bestStreak: 1, inSequenceTiles: 6, outOfSequenceTiles: 0, usedReplay: false, usedDecoys: false },
      "classic"
    );
    const today = dailyService.todayKey();
    dailyService.recordRun({
      date: today,
      score: 48,
      level: 4,
      maxSpan: 5,
      bestStreak: 3,
      inSequenceTiles: 14,
      outOfSequenceTiles: 0,
      roundOutcomes: ["perfect", "perfect", "perfect", "fail"],
    });

    component.selectTab("daily");
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const text = host.textContent ?? "";
    expect(text).toContain("1d");
    expect(text).toContain("48");
    expect(host.querySelector('.heatmap-grid[role="list"]')).not.toBeNull();
    expect(host.querySelectorAll('.heatmap-item[role="listitem"]').length).toBe(84);
    expect(host.querySelectorAll("button.heatmap-cell").length).toBe(84);
    const todayCell = host.querySelector("button.heatmap-cell.is-today") as HTMLButtonElement | null;
    expect(todayCell).not.toBeNull();
    expect(todayCell?.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector(".heatmap-detail")?.textContent?.trim()).toContain(`${today} · Lvl 4 · 48 pts`);

    const otherCell = host.querySelector("button.heatmap-cell:not(.is-today)") as HTMLButtonElement | null;
    expect(otherCell).not.toBeNull();
    otherCell?.click();
    fixture.detectChanges();
    expect(otherCell?.getAttribute("aria-pressed")).toBe("true");
    expect(todayCell?.getAttribute("aria-pressed")).toBe("false");
    expect(host.querySelector(".heatmap-detail")?.textContent?.trim()).toContain("Not played");

    todayCell?.click();
    fixture.detectChanges();
    expect(host.querySelector(".heatmap-detail")?.textContent?.trim()).toContain("48 pts");

    component.requestReset();
    fixture.detectChanges();
    component.confirmReset();
    fixture.detectChanges();

    expect(dailyService.hasRecordedRuns()).toBeFalse();
    expect(statsService.statsForMode("classic")().gamesPlayed).toBe(1);
    expect(host.querySelector(".heatmap-detail")?.textContent?.trim()).toBe(`${today} · Not played`);
  });

  it("should label failed Level 1 heatmap cell and show selectable fallback on copyTodayResult error", async () => {
    const today = dailyService.todayKey();
    dailyService.recordRun({
      date: today,
      score: 0,
      level: 1,
      maxSpan: 0,
      bestStreak: 0,
      inSequenceTiles: 0,
      outOfSequenceTiles: 0,
      roundOutcomes: ["fail"],
    });

    component.selectTab("daily");
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const failedCell = host.querySelector(".heatmap-cell.is-failed") as HTMLElement | null;
    expect(failedCell).not.toBeNull();
    expect(failedCell?.getAttribute("aria-label")).toContain("(Not cleared)");

    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    });
    await component.copyTodayResult();
    fixture.detectChanges();

    expect(component.copyState()).toBe("error");
    const fallback = host.querySelector("textarea.share-fallback") as HTMLTextAreaElement | null;
    expect(fallback).not.toBeNull();
    expect(fallback?.value).toContain(`Mnemonic Daily ${today}`);
  });

  it("should support roving tabindex and arrow-key navigation across heatmap cells", () => {
    component.selectTab("daily");
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const cells = Array.from(host.querySelectorAll<HTMLButtonElement>("button.heatmap-cell"));
    expect(cells.length).toBe(84);
    expect(host.querySelectorAll('button.heatmap-cell[tabindex="0"]').length).toBe(1);
    expect(host.querySelectorAll('button.heatmap-cell[tabindex="-1"]').length).toBe(83);

    const todayIdx = cells.findIndex((el) => el.classList.contains("is-today"));
    expect(todayIdx).toBeGreaterThan(7);

    cells[todayIdx].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    fixture.detectChanges();
    expect(cells[todayIdx - 7].getAttribute("tabindex")).toBe("0");
    expect(cells[todayIdx].getAttribute("tabindex")).toBe("-1");
    expect(cells[todayIdx - 7].getAttribute("aria-pressed")).toBe("true");

    cells[todayIdx - 7].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    fixture.detectChanges();
    expect(cells[todayIdx - 8].getAttribute("tabindex")).toBe("0");
  });

  it("should track today across midnight rollover when no custom cell was selected", () => {
    expect(component.selectedHeatmapDate()).toBeNull();
    expect(component.selectedHeatmapCell()?.isToday).toBeTrue();

    const futureDate = new Date(2099, 0, 15);
    dailyService.refreshToday(futureDate);
    fixture.detectChanges();

    expect(component.selectedHeatmapCell()?.date).toBe("2099-01-15");
    expect(component.selectedHeatmapCell()?.isToday).toBeTrue();
  });

  it("should render inline SVG icons on Reset Stats and Copy Today's Result while keeping tabs and metrics icon-free", async () => {
    statsService.recordRun(
      { score: 12, level: 2, maxSpan: 3, bestStreak: 1, inSequenceTiles: 6, outOfSequenceTiles: 0, usedReplay: false, usedDecoys: false },
      "classic"
    );
    const today = dailyService.todayKey();
    dailyService.recordRun({
      date: today,
      score: 20,
      level: 3,
      maxSpan: 4,
      bestStreak: 2,
      inSequenceTiles: 9,
      outOfSequenceTiles: 0,
      roundOutcomes: ["perfect", "perfect", "fail"],
    });
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelectorAll(".stats-mode-tab svg").length).toBe(0);
    expect(host.querySelectorAll(".metric-card svg").length).toBe(0);
    expect(host.querySelector('#reset-stats-button app-icon[data-icon="trash"] svg')).not.toBeNull();

    component.selectTab("daily");
    fixture.detectChanges();
    expect(host.querySelectorAll(".metric-card svg").length).toBe(0);
    expect(host.querySelector('#stats-copy-daily-button app-icon[data-icon="copy"] svg')).not.toBeNull();

    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: jasmine.createSpy("writeText").and.returnValue(Promise.resolve()) },
      configurable: true,
    });
    await component.copyTodayResult();
    fixture.detectChanges();
    expect(host.querySelector('#stats-copy-daily-button app-icon[data-icon="check"] svg')).not.toBeNull();
  });

  it("should position the sliding tab indicator on .stats-mode-tabs when switching tabs", async () => {
    await Promise.resolve();
    const host = fixture.nativeElement as HTMLElement;
    const tabsEl = host.querySelector(".stats-mode-tabs") as HTMLElement;
    expect(tabsEl.classList.contains("has-indicator")).toBeTrue();
    const initialW = parseFloat(tabsEl.style.getPropertyValue("--tab-indicator-w"));
    expect(initialW).toBeGreaterThan(0);

    component.selectTab("daily");
    fixture.detectChanges();
    await Promise.resolve();

    const dailyX = parseFloat(tabsEl.style.getPropertyValue("--tab-indicator-x"));
    const dailyW = parseFloat(tabsEl.style.getPropertyValue("--tab-indicator-w"));
    expect(dailyX).toBeGreaterThan(0);
    expect(dailyW).toBeGreaterThan(0);
  });

  it("should render Span tab with persisted span metrics, isolated reset, and default selection when runKind is span-test", () => {
    statsService.recordRun(
      { score: 12, level: 2, maxSpan: 3, bestStreak: 1, inSequenceTiles: 6, outOfSequenceTiles: 0, usedReplay: false, usedDecoys: false },
      "classic"
    );
    spanTestService.recordTest([
      { round: 1, span: 4, passed: true, isReversal: false },
      { round: 2, span: 5, passed: false, isReversal: true },
      { round: 3, span: 4, passed: true, isReversal: false },
      { round: 4, span: 4, passed: true, isReversal: true },
    ]);
    spanTestService.setAgeBracket("30-39");

    gameService.runKind.set("span-test");
    const freshFixture = TestBed.createComponent(StatsDialogComponent);
    freshFixture.detectChanges();
    expect(freshFixture.componentInstance.selectedTab()).toBe("span");

    const host = freshFixture.nativeElement as HTMLElement;
    const text = host.textContent ?? "";
    expect(text).toContain("4.5");
    expect(text).toContain("30–39 yrs");
    expect(text).toContain("3/4");
    expect(host.querySelectorAll(".metric-card svg").length).toBe(0);

    freshFixture.componentInstance.requestReset();
    freshFixture.detectChanges();
    expect(host.textContent).toContain("Clear Span Test stats?");
    freshFixture.componentInstance.confirmReset();
    freshFixture.detectChanges();

    expect(spanTestService.hasRecordedTests()).toBeFalse();
    expect(localStorage.getItem(SPAN_TEST_STORAGE_KEY)).toBeNull();
    expect(statsService.statsForMode("classic")().gamesPlayed).toBe(1);
    expect(host.textContent).toContain("No span tests completed yet");
    freshFixture.destroy();
  });

  it("renders icon-free R replay and D decoys tags with sr-only labels only for runs that used them", () => {
    statsService.recordRun(
      { score: 12, level: 2, maxSpan: 3, bestStreak: 1, inSequenceTiles: 6, outOfSequenceTiles: 0, usedReplay: false, usedDecoys: false },
      "classic"
    );
    statsService.recordRun(
      { score: 18, level: 3, maxSpan: 4, bestStreak: 1, inSequenceTiles: 9, outOfSequenceTiles: 0, usedReplay: true, usedDecoys: true },
      "classic"
    );
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const rows = Array.from(host.querySelectorAll(".runs-table tbody tr"));
    expect(rows.length).toBe(2);
    expect(host.querySelectorAll(".runs-table svg").length).toBe(0);

    const taggedRow = rows[0];
    const cleanRow = rows[1];
    const replayTag = taggedRow.querySelector(".replay-tag");
    const decoysTag = taggedRow.querySelector(".decoys-tag");
    expect(replayTag?.textContent?.trim()).toBe("R");
    expect(replayTag?.getAttribute("aria-hidden")).toBe("true");
    expect(decoysTag?.textContent?.trim()).toBe("D");
    expect(decoysTag?.getAttribute("aria-hidden")).toBe("true");
    const srLabels = taggedRow.querySelectorAll(".run-score .sr-only");
    expect(srLabels[0]?.textContent).toContain("(replay used)");
    expect(srLabels[1]?.textContent).toContain("(decoys active)");

    expect(cleanRow.querySelector(".replay-tag")).toBeNull();
    expect(cleanRow.querySelector(".decoys-tag")).toBeNull();
    expect(cleanRow.querySelector(".run-score .sr-only")).toBeNull();
  });

  it("renders ProgressChartComponent warm-up at 1 run and dual-axis SVG at 2+ timed runs", () => {
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector("app-progress-chart .chart-figure")).toBeNull();

    statsService.recordRun(
      { score: 12, level: 2, maxSpan: 3, bestStreak: 1, inSequenceTiles: 6, outOfSequenceTiles: 0, usedReplay: false, usedDecoys: false, recallMsPerTile: 650 },
      "classic"
    );
    fixture.detectChanges();
    expect(host.querySelector("app-progress-chart .chart-warmup")).not.toBeNull();
    expect(host.querySelector("app-progress-chart svg")).toBeNull();

    statsService.recordRun(
      { score: 20, level: 3, maxSpan: 5, bestStreak: 2, inSequenceTiles: 9, outOfSequenceTiles: 0, usedReplay: false, usedDecoys: false, recallMsPerTile: 510 },
      "classic"
    );
    fixture.detectChanges();
    const chartSvg = host.querySelector("app-progress-chart svg.chart-svg");
    expect(chartSvg).not.toBeNull();
    expect(chartSvg?.getAttribute("aria-hidden")).toBe("true");
    expect(chartSvg?.querySelector(".chart-span-line")).not.toBeNull();
    expect(chartSvg?.querySelector(".chart-pace-line")).not.toBeNull();
    const caption = host.querySelector("app-progress-chart .chart-caption")?.textContent?.replace(/\s+/g, " ").trim() ?? "";
    expect(caption).toContain("Latest: span 5 · 510 ms/tile");
    expect(caption).toContain("2-run median: span 4 · 580 ms/tile");
  });

  it("renders global distribution histogram and opt-out switch when percentile API is configured", async () => {
    localStorage.removeItem(PERCENTILE_ENABLED_STORAGE_KEY);
    spyOn(globalThis, "fetch").and.resolveTo(
      new Response(
        JSON.stringify({
          runKind: "ranked",
          mode: "classic",
          dateKeyOrAll: "all",
          bucketWidth: 5,
          totalRuns: 25,
          minSampleSize: 10,
          scoreBucket: 10,
          percentile: 70,
          buckets: [
            { scoreBucket: 5, count: 10 },
            { scoreBucket: 10, count: 15 },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [StatsDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        StatsService,
        DailyChallengeService,
        SpanTestService,
        GameService,
        { provide: MatDialogRef, useValue: dialogRefSpy },
        { provide: PERCENTILE_API_BASE_URL_TOKEN, useValue: "https://api.example.com" },
      ],
    }).compileComponents();

    const localStats = TestBed.inject(StatsService);
    localStats.recordRun(
      { score: 12, level: 2, maxSpan: 3, bestStreak: 1, inSequenceTiles: 6, outOfSequenceTiles: 0, usedReplay: false, usedDecoys: false },
      "classic"
    );

    const localFixture = TestBed.createComponent(StatsDialogComponent);
    localFixture.detectChanges();
    await TestBed.inject(PercentileService).loadDistribution({
      runKind: "ranked",
      mode: "classic",
      dateKeyOrAll: "all",
      score: 12,
    });
    localFixture.detectChanges();

    const host = localFixture.nativeElement as HTMLElement;
    expect(host.querySelector("app-percentile-distribution svg.chart-svg")).not.toBeNull();
    const toggle = host.querySelector("#percentile-opt-in-toggle") as HTMLButtonElement | null;
    expect(toggle?.getAttribute("aria-checked")).toBe("true");

    toggle?.click();
    localFixture.detectChanges();
    expect(toggle?.getAttribute("aria-checked")).toBe("false");
    expect(host.querySelector("app-percentile-distribution")).toBeNull();
    localStorage.removeItem(PERCENTILE_ENABLED_STORAGE_KEY);
    localFixture.destroy();
  });
});
