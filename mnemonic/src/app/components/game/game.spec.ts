import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MODE_BRIEFINGS_STORAGE_KEY } from '../../models/mode-briefing.model';
import { PRACTICE_LEVEL_STORAGE_KEY } from '../../models/practice.model';
import { SPAN_TEST_STORAGE_KEY } from '../../models/span-test.model';
import { GameComponent } from './game';
import {
  DAILY_STORAGE_KEY_V1,
  DailyChallengeService,
} from '../../services/daily-challenge.service';
import {
  DECOYS_STORAGE_KEY,
  GameService,
  SPEED_PRESET_STORAGE_KEY,
} from '../../services/game.service';
import { ModeBriefingService } from '../../services/mode-briefing.service';
import { SoundService } from '../../services/sound.service';
import { SpanTestService } from '../../services/span-test.service';
import {
  STATS_STORAGE_KEY,
  STATS_STORAGE_KEY_V2,
  STATS_STORAGE_KEY_V3,
  STATS_STORAGE_KEY_V4,
  STATS_STORAGE_KEY_V5,
  STATS_STORAGE_KEY_V6,
} from '../../services/stats.service';

describe("GameComponent", () => {
  let fixture: ComponentFixture<GameComponent>;
  let gameService: GameService;
  let soundService: SoundService;
  let dailyService: DailyChallengeService;
  let spanTestService: SpanTestService;
  let briefingService: ModeBriefingService;

  beforeEach(async () => {
    localStorage.removeItem(STATS_STORAGE_KEY);
    localStorage.removeItem(STATS_STORAGE_KEY_V2);
    localStorage.removeItem(STATS_STORAGE_KEY_V3);
    localStorage.removeItem(STATS_STORAGE_KEY_V4);
    localStorage.removeItem(STATS_STORAGE_KEY_V5);
    localStorage.removeItem(STATS_STORAGE_KEY_V6);
    localStorage.removeItem(DAILY_STORAGE_KEY_V1);
    localStorage.removeItem(SPAN_TEST_STORAGE_KEY);
    localStorage.removeItem(MODE_BRIEFINGS_STORAGE_KEY);
    localStorage.removeItem("mnemonic:muted");
    localStorage.removeItem(SPEED_PRESET_STORAGE_KEY);
    localStorage.removeItem(DECOYS_STORAGE_KEY);
    localStorage.removeItem(PRACTICE_LEVEL_STORAGE_KEY);
    jasmine.clock().install();
    await TestBed.configureTestingModule({
      imports: [GameComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();

    gameService = TestBed.inject(GameService);
    soundService = TestBed.inject(SoundService);
    dailyService = TestBed.inject(DailyChallengeService);
    spanTestService = TestBed.inject(SpanTestService);
    briefingService = TestBed.inject(ModeBriefingService);
    briefingService.dismissAll();
    fixture = TestBed.createComponent(GameComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    TestBed.inject(MatDialog).closeAll();
    fixture.destroy();
    jasmine.clock().uninstall();
    localStorage.removeItem(STATS_STORAGE_KEY);
    localStorage.removeItem(STATS_STORAGE_KEY_V2);
    localStorage.removeItem(STATS_STORAGE_KEY_V3);
    localStorage.removeItem(STATS_STORAGE_KEY_V4);
    localStorage.removeItem(STATS_STORAGE_KEY_V5);
    localStorage.removeItem(STATS_STORAGE_KEY_V6);
    localStorage.removeItem(DAILY_STORAGE_KEY_V1);
    localStorage.removeItem(SPAN_TEST_STORAGE_KEY);
    localStorage.removeItem(MODE_BRIEFINGS_STORAGE_KEY);
    localStorage.removeItem("mnemonic:muted");
    localStorage.removeItem(SPEED_PRESET_STORAGE_KEY);
    localStorage.removeItem(DECOYS_STORAGE_KEY);
    localStorage.removeItem(PRACTICE_LEVEL_STORAGE_KEY);
  });

  it("should render Level, Score, Best, and Tiles progress in the HUD", () => {
    const text = (fixture.nativeElement as HTMLElement).textContent ?? "";
    expect(text).toContain("Level");
    expect(text).toContain("Score");
    expect(text).toContain("Best");
    expect(text).toContain("0 / 3");
  });

  it("should play ascending sequence tones during displaySequence and cancel on destroy", async () => {
    const stepSpy = spyOn(soundService, "playStepTone");
    gameService.startGame();
    fixture.detectChanges();

    expect(stepSpy).toHaveBeenCalledWith(0, "sequence");

    // Advance partway through the first tile flash, then destroy
    jasmine.clock().tick(300);
    fixture.destroy();

    // Advance past the entire sequence duration; state must not transition to input
    jasmine.clock().tick(10000);
    await Promise.resolve();
    expect(gameService.gameState()).toBe("sequence");
  });

  it("should show Round Cleared banner, streak badge, and auto-advance after 800ms", async () => {
    gameService.startGame();
    const seq = gameService.getSequence();
    gameService.gameState.set("input");
    fixture.detectChanges();

    seq.forEach(id => gameService.handlePlayerTileClick(id));
    fixture.detectChanges();

    expect(gameService.gameState()).toBe("round-cleared");
    const text = (fixture.nativeElement as HTMLElement).textContent ?? "";
    expect(text).toContain("Round Cleared!");
    expect(text).toContain("Streak 1");

    jasmine.clock().tick(800);
    await Promise.resolve();
    fixture.detectChanges();

    expect(gameService.gameState()).toBe("sequence");
    expect(gameService.currentLevel()).toBe(2);

    // Clear Level 2 perfectly to trigger 1.25x streak multiplier badge
    gameService.gameState.set("input");
    gameService.getSequence().forEach(id => gameService.handlePlayerTileClick(id));
    fixture.detectChanges();

    const text2 = (fixture.nativeElement as HTMLElement).textContent ?? "";
    expect(text2).toContain("Streak 2");
    expect(text2).toContain("1.25x");
  });

  it("should show Retry Level button after game over (even when summary dialog is closed) and retry that level on click", () => {
    const initialButtons = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll("button")
    ).map(b => b.textContent?.trim());
    expect(initialButtons).toContain("Start Game");
    expect(initialButtons).not.toContain("Retry Level");

    const retrySpy = spyOn(gameService, "retryLastLevel").and.callThrough();
    gameService.gameState.set("over");
    fixture.detectChanges();

    const overButtons = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll("button")
    );
    const retryButton = overButtons.find(b => b.textContent?.trim() === "Retry Level");
    expect(retryButton).toBeDefined();

    retryButton?.click();
    fixture.detectChanges();

    expect(retrySpy).toHaveBeenCalledTimes(1);
    expect(gameService.gameState()).toBe("sequence");
  });

  it("should allow selecting a speed preset with ms hint and play sequence using preset timings", async () => {
    const host = fixture.nativeElement as HTMLElement;
    const speedBtn = host.querySelector('[aria-label="Speed preset"] button:nth-child(3)') as HTMLButtonElement | null;

    expect(speedBtn?.querySelector(".speed-pill-label")?.textContent?.trim()).toBe("Speed");
    expect(speedBtn?.querySelector(".speed-pill-hint")?.textContent?.trim()).toBe("450 ms · x1.25");

    speedBtn?.click();
    fixture.detectChanges();

    expect(gameService.speedPreset()).toBe("speed");
    expect(speedBtn?.getAttribute("aria-checked")).toBe("true");

    // Start game on level 1 in Speed preset: 3 * (450 + 180) + 650 = 2540 ms
    gameService.startGame();
    fixture.detectChanges();
    expect(gameService.gameState()).toBe("sequence");

    for (let i = 0; i < 3; i++) {
      jasmine.clock().tick(450);
      await Promise.resolve();
      jasmine.clock().tick(180);
      await Promise.resolve();
    }

    expect(gameService.gameState()).toBe("sequence");
    jasmine.clock().tick(650);
    await Promise.resolve();

    expect(gameService.gameState()).toBe("input");
  });

  it("should start Daily Challenge from button, show Daily badge, and hide Retry Level on Daily Game Over", () => {
    const host = fixture.nativeElement as HTMLElement;
    const dailyBtn = host.querySelector("#daily-challenge-button") as HTMLButtonElement | null;
    expect(dailyBtn?.textContent?.trim()).toBe("Daily Challenge");

    dailyBtn?.click();
    fixture.detectChanges();

    expect(gameService.isDailyChallenge()).toBeTrue();
    expect(gameService.gameState()).toBe("sequence");
    expect(host.querySelector(".daily-badge")?.textContent?.trim()).toContain("Daily");

    const seq = [...gameService.getSequence()];
    const wrong = gameService.tiles().find(t => !seq.includes(t.id))!;
    gameService.gameState.set("input");
    seq.slice(0, seq.length - 1).forEach(id => gameService.handlePlayerTileClick(id));
    gameService.handlePlayerTileClick(wrong.id);
    fixture.detectChanges();

    expect(gameService.gameState()).toBe("over");
    expect(dailyService.hasCompletedToday()).toBeTrue();
    const buttonTexts = Array.from(host.querySelectorAll("button")).map(b => b.textContent?.trim());
    expect(buttonTexts).not.toContain("Retry Level");
    expect(host.querySelector("#daily-challenge-button")?.textContent?.trim()).toContain("Daily Done (0)");
  });

  it("should render the review board above setup controls when gameState is over", () => {
    gameService.gameState.set("over");
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const boardStage = host.querySelector(".board-stage");
    const setupPanel = host.querySelector(".setup-panel");
    expect(boardStage).not.toBeNull();
    expect(setupPanel).not.toBeNull();
    expect(
      Boolean(
        boardStage &&
        setupPanel &&
        (boardStage.compareDocumentPosition(setupPanel) & Node.DOCUMENT_POSITION_FOLLOWING)
      )
    ).toBeTrue();
  });

  it("should render inline SVG icons on scoped controls and keep mode/speed pills and HUD icon-free", () => {
    const host = fixture.nativeElement as HTMLElement;

    expect(host.querySelector(".stats svg")).toBeNull();
    expect(host.querySelectorAll(".mode-pill svg").length).toBe(0);

    const startBtn = Array.from(host.querySelectorAll(".game-actions button")).find(
      b => b.textContent?.trim() === "Start Game"
    );
    expect(startBtn?.querySelector('app-icon[data-icon="play"] svg')).not.toBeNull();
    expect(host.querySelector('#daily-challenge-button app-icon[data-icon="calendar"] svg')).not.toBeNull();
    expect(host.querySelector('#practice-toggle-button app-icon[data-icon="flask"] svg')).not.toBeNull();

    gameService.startGame();
    const seq = gameService.getSequence();
    gameService.gameState.set("input");
    seq.forEach(id => gameService.handlePlayerTileClick(id));
    fixture.detectChanges();
    expect(host.querySelector('.streak-badge app-icon[data-icon="flame"] svg')).not.toBeNull();

    gameService.gameState.set("over");
    fixture.detectChanges();
    const retryBtn = Array.from(host.querySelectorAll(".game-actions button")).find(
      b => b.textContent?.trim() === "Retry Level"
    );
    expect(retryBtn?.querySelector('app-icon[data-icon="retry"] svg')).not.toBeNull();

    const dailyBtn = host.querySelector("#daily-challenge-button") as HTMLButtonElement;
    dailyBtn.click();
    fixture.detectChanges();
    const dailySeq = [...gameService.getSequence()];
    const wrong = gameService.tiles().find(t => !dailySeq.includes(t.id))!;
    gameService.gameState.set("input");
    dailySeq.slice(0, dailySeq.length - 1).forEach(id => gameService.handlePlayerTileClick(id));
    gameService.handlePlayerTileClick(wrong.id);
    fixture.detectChanges();
    expect(host.querySelector('#daily-challenge-button app-icon[data-icon="calendar-check"] svg')).not.toBeNull();
  });

  it("should update --active-index and --cols on segmented selectors when mode or speed changes", () => {
    const host = fixture.nativeElement as HTMLElement;
    const modeSelector = host.querySelector(".mode-selector") as HTMLElement;
    const speedSelector = host.querySelector(".speed-selector") as HTMLElement;

    expect(modeSelector.style.getPropertyValue("--cols")).toBe("5");
    expect(modeSelector.style.getPropertyValue("--active-index")).toBe("0");
    expect(speedSelector.style.getPropertyValue("--cols")).toBe("3");
    expect(speedSelector.style.getPropertyValue("--active-index")).toBe("1");

    const modePills = host.querySelectorAll<HTMLButtonElement>(".mode-selector .mode-pill");
    const speedPills = host.querySelectorAll<HTMLButtonElement>(".speed-selector .mode-pill");
    modePills[2].click();
    speedPills[2].click();
    fixture.detectChanges();

    expect(modeSelector.style.getPropertyValue("--active-index")).toBe("2");
    expect(speedSelector.style.getPropertyValue("--active-index")).toBe("2");

    modePills[4].click();
    fixture.detectChanges();
    expect(gameService.mode()).toBe("dual-feature");
    expect(modeSelector.style.getPropertyValue("--active-index")).toBe("4");
  });

  it("should show Practice HUD, stop on both win and miss without opening GameOverDialog, repeat same level, and cancel playback on End Practice", async () => {
    const host = fixture.nativeElement as HTMLElement;
    const dialogSpy = spyOn(fixture.componentInstance.dialog, "open").and.callThrough();

    (host.querySelector("#practice-toggle-button") as HTMLButtonElement).click();
    fixture.detectChanges();

    // Default Practice Level 3 -> 3x3, 5 tiles
    const idleStats = Array.from(host.querySelectorAll(".stat-item")).map(item => [
      item.querySelector(".stat-label")?.textContent?.trim(),
      item.querySelector(".stat-value")?.textContent?.trim(),
    ]);
    expect(idleStats).toEqual([
      ["Level", "3"],
      ["Grid", "3×3"],
      ["Score", "0"],
      ["Tiles", "0 / 5"],
    ]);

    // Step down to Level 1 (3x3, 3 tiles) and switch to Reverse mode
    (host.querySelector("#practice-level-down") as HTMLButtonElement).click();
    (host.querySelector("#practice-level-down") as HTMLButtonElement).click();
    host.querySelectorAll<HTMLButtonElement>(".mode-selector .mode-pill")[1].click();
    fixture.detectChanges();

    (host.querySelector("#start-primary-button") as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(gameService.isPractice()).toBeTrue();
    expect(host.querySelector(".practice-badge")?.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "Practice · Unranked"
    );
    expect(host.querySelector("#end-practice-button")).not.toBeNull();

    // Win in Reverse mode -> enters practice-review without opening GameOverDialog
    const seq1 = [...gameService.getSequence()];
    gameService.gameState.set("input");
    [...seq1].reverse().forEach(id => gameService.handlePlayerTileClick(id));
    fixture.detectChanges();

    expect(gameService.gameState()).toBe("practice-review");
    expect(dialogSpy).not.toHaveBeenCalled();
    expect(host.querySelector(".round-cleared-banner")?.textContent?.trim()).toBe("Level 1 Cleared!");
    expect(host.querySelectorAll("button.tile.correct-clicked").length).toBe(3);
    expect(host.querySelector("#practice-same-level-button")).not.toBeNull();
    expect(host.querySelector("#practice-change-setup-button")).not.toBeNull();

    // Practice Same Level -> starts new sequence on same Level 1, then miss
    (host.querySelector("#practice-same-level-button") as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(gameService.gameState()).toBe("sequence");
    expect(gameService.currentLevel()).toBe(1);

    const seq2 = [...gameService.getSequence()];
    const wrong = gameService.tiles().find(t => !seq2.includes(t.id))!;
    gameService.gameState.set("input");
    seq2.slice(0, seq2.length - 1).forEach(id => gameService.handlePlayerTileClick(id));
    gameService.handlePlayerTileClick(wrong.id);
    fixture.detectChanges();

    expect(gameService.gameState()).toBe("practice-review");
    expect(dialogSpy).not.toHaveBeenCalled();
    expect(host.querySelector(".message")?.textContent?.trim()).toContain("Level 1 missed");
    expect(host.querySelectorAll("button.tile.incorrect-clicked").length).toBe(1);
    expect(host.querySelectorAll("button.tile.correct-not-clicked").length).toBe(1);

    // Change Level / Mode returns to idle with Practice controls open
    (host.querySelector("#practice-change-setup-button") as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(gameService.gameState()).toBe("idle");
    expect(gameService.practiceEnabled()).toBeTrue();
    expect(host.querySelector(".practice-controls")).not.toBeNull();

    // End Practice mid-playback cancels timers cleanly
    (host.querySelector("#start-primary-button") as HTMLButtonElement).click();
    fixture.detectChanges();
    jasmine.clock().tick(200);
    (host.querySelector("#end-practice-button") as HTMLButtonElement).click();
    fixture.detectChanges();
    jasmine.clock().tick(10000);
    await Promise.resolve();
    expect(gameService.gameState()).toBe("idle");
    expect(gameService.isPractice()).toBeFalse();
  });

  it("should play strict sequential Span Test without final simultaneous flash, pause on SpanRoundDialog between rounds, and open SpanTestDialog after Round 10", async () => {
    const host = fixture.nativeElement as HTMLElement;
    const setLitSpy = spyOn(gameService, "setLitTiles").and.callThrough();
    const dialogSpy = spyOn(fixture.componentInstance.dialog, "open").and.callThrough();

    (host.querySelector("#span-test-button") as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(gameService.isSpanTest()).toBeTrue();
    expect(host.querySelector(".span-test-badge")?.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "Span Test · Diagnostic"
    );
    expect(host.querySelector("#end-span-test-button")).not.toBeNull();
    const stats = Array.from(host.querySelectorAll(".stat-item")).map(item => [
      item.querySelector(".stat-label")?.textContent?.trim(),
      item.querySelector(".stat-value")?.textContent?.trim(),
    ]);
    expect(stats).toEqual([
      ["Round", "1 / 10"],
      ["Span", "4"],
      ["Best", "—"],
      ["Tiles", "0 / 4"],
    ]);

    // Playback 4 tiles at Normal speed (700/300): goes straight to input with no simultaneous flash
    for (let i = 0; i < 4; i++) {
      jasmine.clock().tick(700);
      await Promise.resolve();
      jasmine.clock().tick(300);
      await Promise.resolve();
    }
    expect(gameService.gameState()).toBe("input");
    for (const call of setLitSpy.calls.allArgs()) {
      expect(call[0].length).toBeLessThanOrEqual(1);
    }

    // Miss Round 1 -> enters span-missed and opens SpanRoundDialog after 450ms (does NOT auto-advance)
    const seq1 = [...gameService.getSequence()];
    const wrong1 = gameService.tiles().find(t => !seq1.includes(t.id))!;
    gameService.handlePlayerTileClick(wrong1.id);
    fixture.detectChanges();

    expect(gameService.gameState()).toBe("span-missed");
    expect(host.querySelector(".span-missed-banner")?.textContent?.trim()).toBe("Span 4 Missed");
    jasmine.clock().tick(450);
    await Promise.resolve();
    fixture.detectChanges();

    expect(document.querySelector("app-span-round-dialog")).not.toBeNull();
    jasmine.clock().tick(5000);
    await Promise.resolve();
    expect(gameService.gameState()).toBe("span-missed");

    // Click Start Round 2 -> transitions cleanly to Round 2 (span 3)
    (document.querySelector("#span-next-round-button") as HTMLButtonElement).click();
    await Promise.resolve();
    jasmine.clock().tick(300);
    await Promise.resolve();
    fixture.detectChanges();

    expect(gameService.gameState()).toBe("sequence");
    expect(gameService.spanTestRound()).toBe(2);
    expect(gameService.spanTestCurrentSpan()).toBe(3);

    // End Test mid-playback discards incomplete test
    jasmine.clock().tick(200);
    (host.querySelector("#end-span-test-button") as HTMLButtonElement).click();
    fixture.detectChanges();
    jasmine.clock().tick(5000);
    await Promise.resolve();
    expect(gameService.gameState()).toBe("idle");
    expect(spanTestService.testsCompleted()).toBe(0);

    // Complete a full 10-round Span Test via SpanRoundDialog -> opens SpanTestDialog and hides Retry Level
    gameService.startSpanTest();
    fixture.detectChanges();
    for (let round = 1; round <= 10; round++) {
      const seq = [...gameService.getSequence()];
      gameService.gameState.set("input");
      fixture.detectChanges();
      if (round % 2 === 1) {
        seq.forEach(id => gameService.handlePlayerTileClick(id));
      } else {
        const wrong = gameService.tiles().find(t => !seq.includes(t.id))!;
        gameService.handlePlayerTileClick(wrong.id);
      }
      fixture.detectChanges();
      if (round < 10) {
        jasmine.clock().tick(450);
        await Promise.resolve();
        fixture.detectChanges();
        const nextBtn = document.querySelector("#span-next-round-button") as HTMLButtonElement | null;
        expect(nextBtn).not.toBeNull();
        nextBtn?.click();
        await Promise.resolve();
        jasmine.clock().tick(300);
        await Promise.resolve();
        fixture.detectChanges();
      }
    }

    expect(gameService.gameState()).toBe("over");
    expect(spanTestService.testsCompleted()).toBe(1);
    expect(dialogSpy).toHaveBeenCalled();
    expect(document.querySelector("app-span-test-dialog")).not.toBeNull();
    const buttonTexts = Array.from(host.querySelectorAll("button")).map(b => b.textContent?.trim());
    expect(buttonTexts).not.toContain("Retry Level");

    // Clicking Retest Span inside the open SpanTestDialog restarts Round 1 at Span 4
    const retestBtn = document.querySelector("#retest-span-button") as HTMLButtonElement | null;
    expect(retestBtn).not.toBeNull();
    retestBtn?.click();
    await Promise.resolve();
    jasmine.clock().tick(300);
    await Promise.resolve();
    fixture.detectChanges();

    expect(gameService.isSpanTest()).toBeTrue();
    expect(gameService.gameState()).toBe("sequence");
    expect(gameService.spanTestRound()).toBe(1);
    expect(gameService.spanTestCurrentSpan()).toBe(4);
  });

  it("renders Replay (1) in ranked runs, locks after first tap, re-enables on Level 2, handles R shortcut guards, and replays sequence", async () => {
    const host = fixture.nativeElement as HTMLElement;
    gameService.startGame();
    fixture.detectChanges();

    const replayBtn = () => host.querySelector("#replay-sequence-button") as HTMLButtonElement | null;
    expect(replayBtn()).not.toBeNull();
    expect(replayBtn()?.textContent?.replace(/\s+/g, " ").trim()).toBe("Replay (1)");
    expect(replayBtn()?.disabled).toBeTrue();
    expect(replayBtn()?.getAttribute("aria-keyshortcuts")).toBeNull();
    expect(replayBtn()?.getAttribute("aria-label")).toBe(
      "Replay (1), available during input before first tap"
    );
    expect(replayBtn()?.querySelector('app-icon[data-icon="retry"] svg')).not.toBeNull();

    const seq1 = [...gameService.getSequence()];
    gameService.completeSequencePlayback();
    fixture.detectChanges();

    expect(replayBtn()?.disabled).toBeFalse();
    expect(replayBtn()?.getAttribute("aria-keyshortcuts")).toBe("r");
    expect(replayBtn()?.getAttribute("aria-label")).toBe(
      "Replay (1), resets streak, shortcut R"
    );

    // Ignored modifier / repeat / editable target / open dialog shortcuts
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "r", ctrlKey: true, bubbles: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "r", metaKey: true, bubbles: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "r", altKey: true, bubbles: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "r", repeat: true, bubbles: true }));
    const tempInput = document.createElement("input");
    host.appendChild(tempInput);
    tempInput.dispatchEvent(new KeyboardEvent("keydown", { key: "r", bubbles: true }));
    tempInput.remove();
    expect(gameService.gameState()).toBe("input");
    expect(gameService.replaysRemaining()).toBe(1);

    // Open dialog blocks R shortcut
    const guideDialog = fixture.componentInstance.dialog.open(
      (await import("../mode-briefing-dialog/mode-briefing-dialog")).ModeBriefingDialogComponent,
      { data: { mode: "guide", activeTopic: "classic" } }
    );
    fixture.detectChanges();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "r", bubbles: true }));
    expect(gameService.replaysRemaining()).toBe(1);
    guideDialog.close();
    jasmine.clock().tick(300);
    await Promise.resolve();
    fixture.detectChanges();

    // First tap disables Replay button
    gameService.handlePlayerTileClick(seq1[0]);
    fixture.detectChanges();
    expect(replayBtn()?.disabled).toBeTrue();
    expect(replayBtn()?.getAttribute("aria-keyshortcuts")).toBeNull();

    // Finish Level 1 -> Streak 1, then advance to Level 2
    seq1.slice(1).forEach(id => gameService.handlePlayerTileClick(id));
    fixture.detectChanges();
    expect(host.querySelector(".streak-badge")?.textContent?.replace(/\s+/g, " ").trim()).toBe("Streak 1");

    jasmine.clock().tick(800);
    await Promise.resolve();
    fixture.detectChanges();
    expect(gameService.currentLevel()).toBe(2);

    const seq2 = [...gameService.getSequence()];
    gameService.completeSequencePlayback();
    fixture.detectChanges();
    expect(replayBtn()?.disabled).toBeFalse();

    // Trigger Replay via R shortcut
    const replaySpy = spyOn(gameService, "replaySequence").and.callThrough();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "R", bubbles: true }));
    fixture.detectChanges();

    expect(replaySpy).toHaveBeenCalledTimes(1);
    expect(gameService.gameState()).toBe("sequence");
    expect(host.querySelector(".message")?.textContent?.trim()).toBe("Replaying sequence...");
    expect(host.querySelector(".streak-badge")).toBeNull();
    expect(replayBtn()?.textContent?.replace(/\s+/g, " ").trim()).toBe("Replay Used");
    expect(replayBtn()?.disabled).toBeTrue();
    expect(gameService.getSequence()).toEqual(seq2);

    // Complete replayed sequence playback at Normal speed (4 * (700+300) + 1000 = 5000ms)
    for (let i = 0; i < 4; i++) {
      jasmine.clock().tick(700);
      await Promise.resolve();
      jasmine.clock().tick(300);
      await Promise.resolve();
    }
    jasmine.clock().tick(1000);
    await Promise.resolve();
    fixture.detectChanges();
    expect(gameService.gameState()).toBe("input");
    expect(replayBtn()?.disabled).toBeTrue();
    expect(replayBtn()?.textContent?.replace(/\s+/g, " ").trim()).toBe("Replay Used");
    expect(replayBtn()?.getAttribute("aria-label")).toBe("Replay Used");

    // Start a fresh run and trigger Replay directly via button click
    gameService.startGame();
    const freshSeq = [...gameService.getSequence()];
    gameService.completeSequencePlayback();
    fixture.detectChanges();
    expect(replayBtn()?.disabled).toBeFalse();

    replayBtn()?.click();
    fixture.detectChanges();
    expect(gameService.gameState()).toBe("sequence");
    expect(gameService.isReplayingSequence()).toBeTrue();
    expect(gameService.usedReplay()).toBeTrue();
    expect(gameService.getSequence()).toEqual(freshSeq);
    expect(replayBtn()?.textContent?.replace(/\s+/g, " ").trim()).toBe("Replay Used");
  });

  it("hides #replay-sequence-button in Daily Challenge, Practice, Span Test, and Retry Level", () => {
    const host = fixture.nativeElement as HTMLElement;

    gameService.startDailyChallenge(new Date(2026, 10, 26, 10, 0));
    fixture.detectChanges();
    expect(host.querySelector("#replay-sequence-button")).toBeNull();

    gameService.startPractice();
    fixture.detectChanges();
    expect(host.querySelector("#replay-sequence-button")).toBeNull();

    gameService.startSpanTest();
    fixture.detectChanges();
    expect(host.querySelector("#replay-sequence-button")).toBeNull();

    gameService.setMode("classic");
    gameService.startGame();
    const seq = [...gameService.getSequence()];
    const wrong = gameService.tiles().find(t => !seq.includes(t.id))!;
    gameService.completeSequencePlayback();
    seq.slice(0, seq.length - 1).forEach(id => gameService.handlePlayerTileClick(id));
    gameService.handlePlayerTileClick(wrong.id);
    fixture.detectChanges();
    expect(host.querySelector("#replay-sequence-button")).toBeNull();

    gameService.retryLastLevel();
    fixture.detectChanges();
    expect(host.querySelector("#replay-sequence-button")).toBeNull();
  });

  it("toggles stat-tick-a and stat-tick-b on HUD stat values without replacing DOM nodes", () => {
    const host = fixture.nativeElement as HTMLElement;
    const scoreValue = () => host.querySelectorAll(".stat-item")[1]?.querySelector(".stat-value") as HTMLElement;
    const initialEl = scoreValue();

    expect(initialEl.classList.contains("stat-tick-a")).toBeFalse();
    expect(initialEl.classList.contains("stat-tick-b")).toBeFalse();

    gameService.score.set(6);
    fixture.detectChanges();
    expect(scoreValue()).toBe(initialEl);
    expect(initialEl.classList.contains("stat-tick-a")).toBeTrue();
    expect(initialEl.classList.contains("stat-tick-b")).toBeFalse();

    gameService.score.set(14);
    fixture.detectChanges();
    expect(scoreValue()).toBe(initialEl);
    expect(initialEl.classList.contains("stat-tick-a")).toBeFalse();
    expect(initialEl.classList.contains("stat-tick-b")).toBeTrue();
  });

  it("interleaves decoy flashes during sequential playback, flashes decoys simultaneously in Spatial Flash, and cancels cleanly", async () => {
    const host = fixture.nativeElement as HTMLElement;
    const stepToneSpy = spyOn(soundService, "playStepTone");
    const decoyToneSpy = spyOn(soundService, "playDecoyTone");

    // Select Speed preset (450/180/650) and enable Decoys
    (host.querySelector('[aria-label="Speed preset"] button:nth-child(3)') as HTMLButtonElement).click();
    (host.querySelector("#decoys-toggle-button") as HTMLButtonElement).click();
    fixture.detectChanges();

    (host.querySelector("#start-primary-button") as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(gameService.gameState()).toBe("sequence");
    expect(host.querySelector(".decoys-badge")?.textContent?.trim()).toBe("Decoys · +50%");
    expect(host.querySelectorAll(".decoys-badge svg").length).toBe(0);
    expect(host.querySelector(".message")?.textContent?.trim()).toBe(
      "Memorize targets, ignore decoys..."
    );
    expect((host.querySelector("#replay-sequence-button") as HTMLButtonElement)?.disabled).toBeTrue();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "r", bubbles: true }));
    fixture.detectChanges();
    expect(gameService.gameState()).toBe("sequence");
    expect(gameService.replaysRemaining()).toBe(1);

    const steps = gameService.getPlaybackSteps();
    expect(steps.length).toBe(4);
    expect(steps[0].kind).toBe("target");
    expect(steps[steps.length - 1].kind).toBe("target");
    expect(steps.filter(s => s.kind === "decoy").length).toBe(1);

    let expectedTargets = 0;
    let expectedDecoys = 0;
    for (const step of steps) {
      if (step.kind === "target") {
        expectedTargets++;
        const litTiles = host.querySelectorAll("button.tile.lit");
        expect(litTiles.length).toBe(1);
        expect(litTiles[0].getAttribute("data-tile-id")).toBe(String(step.tileId));
        expect(host.querySelectorAll("button.tile.decoy").length).toBe(0);
        expect(stepToneSpy).toHaveBeenCalledWith(expectedTargets - 1, "sequence");
      } else {
        expectedDecoys++;
        const decoyTiles = host.querySelectorAll("button.tile.decoy");
        expect(decoyTiles.length).toBe(1);
        expect(decoyTiles[0].getAttribute("data-tile-id")).toBe(String(step.tileId));
        expect(
          decoyTiles[0].querySelector('.tile-badge-decoy app-icon[data-icon="zap"] svg')
        ).not.toBeNull();
        expect(host.querySelectorAll("button.tile.lit").length).toBe(0);
      }
      expect(stepToneSpy).toHaveBeenCalledTimes(expectedTargets);
      expect(decoyToneSpy).toHaveBeenCalledTimes(expectedDecoys);

      jasmine.clock().tick(450);
      await Promise.resolve();
      fixture.detectChanges();
      expect(host.querySelectorAll("button.tile.lit").length).toBe(0);
      expect(host.querySelectorAll("button.tile.decoy").length).toBe(0);

      jasmine.clock().tick(180);
      await Promise.resolve();
      fixture.detectChanges();
    }

    // Skips full-pattern flash and enters input right after last step gap
    expect(gameService.gameState()).toBe("input");
    expect((host.querySelector("#replay-sequence-button") as HTMLButtonElement)?.disabled).toBeFalse();

    // 1x Replay shows Replaying targets prompt and repeats identical interleaved schedule
    (host.querySelector("#replay-sequence-button") as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(gameService.gameState()).toBe("sequence");
    expect(host.querySelector(".message")?.textContent?.trim()).toBe(
      "Replaying targets, ignore decoys..."
    );
    for (let i = 0; i < steps.length; i++) {
      jasmine.clock().tick(450);
      await Promise.resolve();
      jasmine.clock().tick(180);
      await Promise.resolve();
    }
    fixture.detectChanges();
    expect(gameService.gameState()).toBe("input");
    expect(stepToneSpy).toHaveBeenCalledTimes(6);
    expect(decoyToneSpy).toHaveBeenCalledTimes(2);

    // Complete round on Speed -> round(6 * 1.5 decoys * 1.25 speed) = 11 pts
    const seq1 = [...gameService.getSequence()];
    seq1.forEach(id => gameService.handlePlayerTileClick(id));
    fixture.detectChanges();
    expect(gameService.gameState()).toBe("round-cleared");
    expect(host.querySelector(".round-bonus-detail")?.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "+11 pts (+50% decoys · x1.25 speed)"
    );

    // Spatial Flash + Decoys flashes targets (iris) and decoys (amber) simultaneously during allLitMs
    stepToneSpy.calls.reset();
    decoyToneSpy.calls.reset();
    gameService.setMode("spatial-flash");
    fixture.detectChanges();
    (host.querySelector("#start-primary-button") as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(gameService.gameState()).toBe("sequence");
    expect(host.querySelector(".message")?.textContent?.trim()).toBe(
      "Memorize targets, ignore decoys..."
    );
    expect(host.querySelectorAll("button.tile.lit").length).toBe(3);
    expect(host.querySelectorAll("button.tile.decoy").length).toBe(1);
    expect(stepToneSpy).toHaveBeenCalledWith(0, "sequence");
    expect(decoyToneSpy).toHaveBeenCalledTimes(1);

    jasmine.clock().tick(650);
    await Promise.resolve();
    fixture.detectChanges();
    expect(gameService.gameState()).toBe("input");
    expect(host.querySelectorAll("button.tile.lit").length).toBe(0);
    expect(host.querySelectorAll("button.tile.decoy").length).toBe(0);

    // Practice with Decoys shows icon-free 'Decoys' badge and cancels mid-sequence on End Practice
    gameService.setMode("classic");
    fixture.detectChanges();
    (host.querySelector("#practice-toggle-button") as HTMLButtonElement).click();
    fixture.detectChanges();
    (host.querySelector("#start-primary-button") as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(host.querySelector(".decoys-badge")?.textContent?.trim()).toBe("Decoys");
    expect(gameService.gameState()).toBe("sequence");

    jasmine.clock().tick(450);
    await Promise.resolve();
    (host.querySelector("#end-practice-button") as HTMLButtonElement).click();
    fixture.detectChanges();
    jasmine.clock().tick(5000);
    await Promise.resolve();
    expect(gameService.gameState()).toBe("idle");
  });

  it("renders feature picker, plays dual-feature symbols, and handles 1-4 shortcuts only during active input", async () => {
    const host = fixture.nativeElement as HTMLElement;
    const speedPills = host.querySelectorAll<HTMLButtonElement>(".speed-selector .mode-pill");
    speedPills[2].click(); // Speed: 450ms lit, 250ms gap, 650ms full
    const modePills = host.querySelectorAll<HTMLButtonElement>(".mode-selector .mode-pill");
    modePills[4].click(); // Dual-Feature
    fixture.detectChanges();

    // Idle hides feature picker
    expect(host.querySelector(".game-area.is-dual-feature")).not.toBeNull();
    expect(host.querySelector("app-feature-picker")).toBeNull();

    (host.querySelector("#start-primary-button") as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(gameService.gameState()).toBe("sequence");
    expect(host.querySelector("app-feature-picker")).not.toBeNull();
    const seq = [...gameService.getSequence()];
    const seqFeatures = [...gameService.getSequenceFeatures()];

    // First flashed tile carries its assigned feature
    const firstTileEl = host.querySelector(`button.tile[data-tile-id="${seq[0]}"]`) as HTMLElement;
    expect(firstTileEl.getAttribute("data-feature")).toBe(seqFeatures[0]);

    // Shortcuts 1-4 are ignored while in sequence state
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "3", bubbles: true }));
    expect(gameService.activeFeature()).toBe("circle");

    // Build-up board: the first tile keeps its symbol while the second tile appears
    jasmine.clock().tick(450);
    await Promise.resolve();
    jasmine.clock().tick(180);
    await Promise.resolve();
    fixture.detectChanges();
    const secondTileEl = host.querySelector(`button.tile[data-tile-id="${seq[1]}"]`) as HTMLElement;
    expect(firstTileEl.getAttribute("data-feature")).toBe(seqFeatures[0]);
    expect(secondTileEl.getAttribute("data-feature")).toBe(seqFeatures[1]);

    // Finish sequence playback (3 * (450 + 180) + a 650 ms hold on the full board, no extra flash)
    for (let i = 0; i < 8; i++) {
      jasmine.clock().tick(500);
      await Promise.resolve();
    }
    fixture.detectChanges();
    expect(gameService.gameState()).toBe("input");
    expect(host.querySelector("button.tile[data-feature]")).toBeNull();

    // Shortcuts 1-4 switch activeFeature during input, respecting modifiers and open dialogs
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "2", bubbles: true }));
    fixture.detectChanges();
    expect(gameService.activeFeature()).toBe("diamond");

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "3", ctrlKey: true, bubbles: true }));
    expect(gameService.activeFeature()).toBe("diamond");

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "4", bubbles: true }));
    fixture.detectChanges();
    expect(gameService.activeFeature()).toBe("star");

    // Input-target guard ignores shortcuts from <input>
    const inputEl = document.createElement("input");
    document.body.appendChild(inputEl);
    inputEl.dispatchEvent(new KeyboardEvent("keydown", { key: "1", bubbles: true }));
    expect(gameService.activeFeature()).toBe("star");
    inputEl.remove();

    // Open dialog guard ignores shortcuts
    const dialogSpy = spyOnProperty(fixture.componentInstance.dialog, "openDialogs", "get").and.returnValue([
      {} as never,
    ]);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "1", bubbles: true }));
    expect(gameService.activeFeature()).toBe("star");
    dialogSpy.and.callThrough();

    // Complete round with matching features
    for (let i = 0; i < seq.length; i++) {
      const shortcut = String(["circle", "diamond", "triangle", "star"].indexOf(seqFeatures[i]) + 1);
      window.dispatchEvent(new KeyboardEvent("keydown", { key: shortcut, bubbles: true }));
      gameService.handlePlayerTileClick(seq[i]);
    }
    fixture.detectChanges();
    expect(gameService.gameState()).toBe("round-cleared");
    // 3 tiles * 3 pts * x1.25 Speed = round(11.25) = 11
    expect(gameService.score()).toBe(11);
  });
});
