import { provideZonelessChangeDetection } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { MatDialog } from "@angular/material/dialog";
import { PRACTICE_LEVEL_STORAGE_KEY } from "../../models/practice.model";
import { GameComponent } from "./game";
import {
  DAILY_STORAGE_KEY_V1,
  DailyChallengeService,
} from "../../services/daily-challenge.service";
import {
  GameService,
  SPEED_PRESET_STORAGE_KEY,
} from "../../services/game.service";
import { SoundService } from "../../services/sound.service";
import { STATS_STORAGE_KEY, STATS_STORAGE_KEY_V2 } from "../../services/stats.service";

describe("GameComponent", () => {
  let fixture: ComponentFixture<GameComponent>;
  let gameService: GameService;
  let soundService: SoundService;
  let dailyService: DailyChallengeService;

  beforeEach(async () => {
    localStorage.removeItem(STATS_STORAGE_KEY);
    localStorage.removeItem(STATS_STORAGE_KEY_V2);
    localStorage.removeItem(DAILY_STORAGE_KEY_V1);
    localStorage.removeItem("mnemonic:muted");
    localStorage.removeItem(SPEED_PRESET_STORAGE_KEY);
    localStorage.removeItem(PRACTICE_LEVEL_STORAGE_KEY);
    jasmine.clock().install();
    await TestBed.configureTestingModule({
      imports: [GameComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();

    gameService = TestBed.inject(GameService);
    soundService = TestBed.inject(SoundService);
    dailyService = TestBed.inject(DailyChallengeService);
    fixture = TestBed.createComponent(GameComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    TestBed.inject(MatDialog).closeAll();
    fixture.destroy();
    jasmine.clock().uninstall();
    localStorage.removeItem(STATS_STORAGE_KEY);
    localStorage.removeItem(STATS_STORAGE_KEY_V2);
    localStorage.removeItem(DAILY_STORAGE_KEY_V1);
    localStorage.removeItem("mnemonic:muted");
    localStorage.removeItem(SPEED_PRESET_STORAGE_KEY);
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
    expect(speedBtn?.querySelector(".speed-pill-hint")?.textContent?.trim()).toBe("450 ms");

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

    expect(modeSelector.style.getPropertyValue("--cols")).toBe("4");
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
  });

  it("should show Practice HUD, stop on both win and miss without opening GameOverDialog, repeat same level, and cancel playback on End Practice", async () => {
    const host = fixture.nativeElement as HTMLElement;
    const dialogSpy = spyOn(fixture.componentInstance.dialog, "open").and.callThrough();

    (host.querySelector("#practice-toggle-button") as HTMLButtonElement).click();
    fixture.detectChanges();

    // Default Practice Level 3 -> 4x4, 5 tiles
    const idleStats = Array.from(host.querySelectorAll(".stat-item")).map(item => [
      item.querySelector(".stat-label")?.textContent?.trim(),
      item.querySelector(".stat-value")?.textContent?.trim(),
    ]);
    expect(idleStats).toEqual([
      ["Level", "3"],
      ["Grid", "4×4"],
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
});
