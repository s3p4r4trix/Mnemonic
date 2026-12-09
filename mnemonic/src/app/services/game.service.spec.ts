import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  DEFAULT_PRACTICE_LEVEL,
  MAX_PRACTICE_LEVEL,
  MIN_PRACTICE_LEVEL,
  PRACTICE_LEVEL_STORAGE_KEY,
} from '../models/practice.model';
import {
  DECOYS_SCORE_MULTIPLIER,
  DECOYS_STORAGE_KEY,
  decoyCountForLevel,
  GameService,
  interleaveDecoys,
  MAX_RECALL_MS_PER_TILE,
  SPEED_PRESET_STORAGE_KEY,
  streakMultiplier,
} from './game.service';
import { GAME_MODE_CONFIGS } from '../models/game-mode.model';
import { computePlaybackTimings } from '../models/speed-preset.model';
import { SPAN_TEST_STORAGE_KEY } from '../models/span-test.model';
import { TILE_FEATURE_IDS } from '../models/tile-feature.model';
import { DAILY_STORAGE_KEY_V1, DailyChallengeService } from './daily-challenge.service';
import { HAPTICS_STORAGE_KEY, HapticsService } from './haptics.service';
import { PercentileService } from './percentile.service';
import { SoundService } from './sound.service';
import { SpanTestService } from './span-test.service';
import {
  STATS_STORAGE_KEY,
  STATS_STORAGE_KEY_V2,
  STATS_STORAGE_KEY_V3,
  STATS_STORAGE_KEY_V4,
  STATS_STORAGE_KEY_V5,
  STATS_STORAGE_KEY_V6,
  StatsService,
} from './stats.service';

describe("GameService", () => {
  let service: GameService;
  let statsService: StatsService;
  let hapticsService: HapticsService;
  let soundService: SoundService;
  let dailyService: DailyChallengeService;
  let spanTestService: SpanTestService;

  beforeEach(() => {
    localStorage.removeItem(STATS_STORAGE_KEY);
    localStorage.removeItem(STATS_STORAGE_KEY_V2);
    localStorage.removeItem(STATS_STORAGE_KEY_V3);
    localStorage.removeItem(STATS_STORAGE_KEY_V4);
    localStorage.removeItem(STATS_STORAGE_KEY_V5);
    localStorage.removeItem(STATS_STORAGE_KEY_V6);
    localStorage.removeItem(DAILY_STORAGE_KEY_V1);
    localStorage.removeItem(SPAN_TEST_STORAGE_KEY);
    localStorage.removeItem("mnemonic:muted");
    localStorage.removeItem(HAPTICS_STORAGE_KEY);
    localStorage.removeItem(SPEED_PRESET_STORAGE_KEY);
    localStorage.removeItem(DECOYS_STORAGE_KEY);
    localStorage.removeItem(PRACTICE_LEVEL_STORAGE_KEY);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        GameService,
        StatsService,
        HapticsService,
        SoundService,
        DailyChallengeService,
        SpanTestService,
      ],
    });
    service = TestBed.inject(GameService);
    statsService = TestBed.inject(StatsService);
    hapticsService = TestBed.inject(HapticsService);
    soundService = TestBed.inject(SoundService);
    dailyService = TestBed.inject(DailyChallengeService);
    spanTestService = TestBed.inject(SpanTestService);
  });

  afterEach(() => {
    localStorage.removeItem(STATS_STORAGE_KEY);
    localStorage.removeItem(STATS_STORAGE_KEY_V2);
    localStorage.removeItem(STATS_STORAGE_KEY_V3);
    localStorage.removeItem(STATS_STORAGE_KEY_V4);
    localStorage.removeItem(STATS_STORAGE_KEY_V5);
    localStorage.removeItem(STATS_STORAGE_KEY_V6);
    localStorage.removeItem(DAILY_STORAGE_KEY_V1);
    localStorage.removeItem(SPAN_TEST_STORAGE_KEY);
    localStorage.removeItem("mnemonic:muted");
    localStorage.removeItem(HAPTICS_STORAGE_KEY);
    localStorage.removeItem(SPEED_PRESET_STORAGE_KEY);
    localStorage.removeItem(DECOYS_STORAGE_KEY);
    localStorage.removeItem(PRACTICE_LEVEL_STORAGE_KEY);
  });

  it("should be created", () => {
    expect(service).toBeTruthy();
  });

  describe("Initial State", () => {
    it("should have initial grid size of 3", () => {
      expect(service.gridSize()).toBe(3);
    });

    it("should have initial numTilesToLight of 3", () => {
      expect(service.numTilesToLight()).toBe(3);
    });

    it("should have 9 tiles for a 3x3 grid", () => {
      expect(service.tiles().length).toBe(9);
    });

    it("should be in idle state initially", () => {
      expect(service.gameState()).toBe("idle");
    });

    it("should have selectedCount of 0 initially", () => {
      expect(service.selectedCount()).toBe(0);
    });
  });

  describe("startGame", () => {
    it("should set gameState to sequence", () => {
      service.startGame();
      expect(service.gameState()).toBe("sequence");
    });

    it("should reset score, level, streak, and selectedCount", () => {
      service.score.set(100);
      service.currentLevel.set(5);
      service.selectedCount.set(2);
      service.streak.set(3);
      service.isUnrankedRetry.set(true);
      service.startGame();
      expect(service.score()).toBe(0);
      expect(service.currentLevel()).toBe(1);
      expect(service.selectedCount()).toBe(0);
      expect(service.streak()).toBe(0);
      expect(service.isUnrankedRetry()).toBe(false);
    });

    it("should generate a sequence of 3 tiles for the start of the game", () => {
      service.startGame();
      expect(service.getSequence().length).toBe(3);
    });
  });

  describe("Playback Helpers", () => {
    it("should light and clear tiles via helper methods and transition to input", () => {
      service.startGame();
      const [first] = service.getSequence();

      service.setLitTiles([first]);
      expect(service.tiles().find(t => t.id === first)!.lit).toBe(true);

      service.clearLitTiles();
      expect(service.tiles().every(t => !t.lit)).toBe(true);

      service.completeSequencePlayback();
      expect(service.gameState()).toBe("input");
    });
  });

  describe("Player Interaction and Round Win", () => {
    it("should register player clicks, play step tone, and update selectedCount when in input state", () => {
      const stepSpy = spyOn(soundService, "playStepTone");
      service.startGame();
      const firstTileId = service.getSequence()[0];
      service.gameState.set("input");

      service.handlePlayerTileClick(firstTileId);
      expect(service.tiles().find(t => t.id === firstTileId)!.selectedByPlayer).toBe(true);
      expect(service.selectedCount()).toBe(1);
      expect(stepSpy).toHaveBeenCalledWith(0, "input");
    });

    it("should enter round-cleared state on win and advance on advanceToNextRound()", () => {
      const clearSpy = spyOn(soundService, "playRoundCleared");
      service.startGame(); // lvl 1, 3 tiles, score 0
      const currentSequence = service.getSequence();
      service.gameState.set("input");

      currentSequence.forEach((tileId) => {
        service.handlePlayerTileClick(tileId);
      });

      // Immediately after win: score awarded, waiting in round-cleared beat
      expect(service.gameState()).toBe("round-cleared");
      expect(service.score()).toBe(6); // 6 points for 3 in-order tiles (2 pts each, 1x on streak 1)
      expect(service.streak()).toBe(1);
      expect(service.lastRoundMultiplier()).toBe(1);
      expect(service.correctlyClickedTilesInSequence()).toBe(3);
      expect(service.correctlyClickedTilesNotInSequence()).toBe(0);
      expect(clearSpy).toHaveBeenCalledWith(1);

      // Advance after round-cleared transition
      service.advanceToNextRound();
      expect(service.gameState()).toBe("sequence");
      expect(service.currentLevel()).toBe(2);
      expect(service.numTilesToLight()).toBe(4);
      expect(service.selectedCount()).toBe(0);
    });

    it("should award 1 point per out-of-order tile and reset streak on non-perfect win", () => {
      service.startGame(); // lvl 1, 3 tiles: [a, b, c]
      const [a, b, c] = service.getSequence();
      service.gameState.set("input");

      // Click in rotated order [b, c, a] so 0 tiles are in-order and all 3 are out-of-order
      [b, c, a].forEach((tileId) => {
        service.handlePlayerTileClick(tileId);
      });

      expect(service.gameState()).toBe("round-cleared");
      expect(service.correctlyClickedTilesInSequence()).toBe(0);
      expect(service.correctlyClickedTilesNotInSequence()).toBe(3);
      expect(service.score()).toBe(3);
      expect(service.streak()).toBe(0);

      service.advanceToNextRound();
      expect(service.gameState()).toBe("sequence");
      expect(service.currentLevel()).toBe(2);
    });
  });

  describe("Streak and Multiplier", () => {
    it("should compute escalating streak multiplier capped by maxMultiplier", () => {
      expect(streakMultiplier(0)).toBe(1);
      expect(streakMultiplier(1)).toBe(1);
      expect(streakMultiplier(2)).toBe(1.25);
      expect(streakMultiplier(3)).toBe(1.5);
      expect(streakMultiplier(4)).toBe(1.75);
      expect(streakMultiplier(5)).toBe(2);
      expect(streakMultiplier(8)).toBe(2);

      expect(streakMultiplier(5, 2.5)).toBe(2);
      expect(streakMultiplier(6, 2.5)).toBe(2.25);
      expect(streakMultiplier(7, 2.5)).toBe(2.5);
      expect(streakMultiplier(9, 2.5)).toBe(2.5);
    });

    it("should apply escalating multiplier on consecutive 100% in-sequence rounds", () => {
      service.startGame();

      // Level 1: 3 tiles perfect -> streak 1 -> 1x -> 6 pts (total 6)
      service.gameState.set("input");
      service.getSequence().forEach(id => service.handlePlayerTileClick(id));
      expect(service.streak()).toBe(1);
      expect(service.lastRoundPoints()).toBe(6);
      expect(service.score()).toBe(6);
      service.advanceToNextRound();

      // Level 2: 4 tiles perfect -> streak 2 -> 1.25x -> round(8 * 1.25) = 10 pts (total 16)
      service.gameState.set("input");
      service.getSequence().forEach(id => service.handlePlayerTileClick(id));
      expect(service.streak()).toBe(2);
      expect(service.lastRoundMultiplier()).toBe(1.25);
      expect(service.lastRoundPoints()).toBe(10);
      expect(service.score()).toBe(16);
      service.advanceToNextRound();

      // Level 3: 5 tiles perfect -> streak 3 -> 1.5x -> round(10 * 1.5) = 15 pts (total 31)
      service.gameState.set("input");
      service.getSequence().forEach(id => service.handlePlayerTileClick(id));
      expect(service.streak()).toBe(3);
      expect(service.lastRoundMultiplier()).toBe(1.5);
      expect(service.lastRoundPoints()).toBe(15);
      expect(service.score()).toBe(31);
    });
  });

  describe("Grid Growth", () => {
    it("should keep 5 tiles on 3x3 and grow to 4x4 once tiles exceed 60% of the grid", () => {
      // Levels 1-2: 3 and 4 tiles on 3x3. Clear both.
      service.startGame();
      for (let i = 0; i < 2; i++) {
        service.gameState.set("input");
        service.getSequence().forEach(id => service.handlePlayerTileClick(id));
        service.advanceToNextRound();
      }

      // Level 3: 5 tiles still fit within 60% of 3x3 (floor(9 * 0.6) = 5)
      expect(service.gridSize()).toBe(3);
      expect(service.numTilesToLight()).toBe(5);

      service.gameState.set("input");
      service.getSequence().forEach(id => service.handlePlayerTileClick(id));
      service.advanceToNextRound();

      // Level 4: 6 tiles -> grid grows to 4x4
      expect(service.gridSize()).toBe(4);
      expect(service.tiles().length).toBe(16);
      expect(service.numTilesToLight()).toBe(6);
    });
  });

  describe("Speed score multiplier", () => {
    it("scales ranked round points by speed preset and keeps Daily Challenge at Normal", () => {
      // Relaxed x0.8: Level 1 perfect Classic -> round(6 * 0.8) = 5 pts
      service.setSpeedPreset("relaxed");
      service.startGame();
      expect(service.speedMultiplier()).toBe(0.8);
      service.gameState.set("input");
      service.getSequence().forEach(id => service.handlePlayerTileClick(id));
      expect(service.lastRoundPoints()).toBe(5);
      expect(service.lastRoundSpeedMultiplier()).toBe(0.8);
      expect(service.lastRoundBonusDetail()).toBe("(x0.8 speed)");

      // Speed x1.25: Level 1 perfect Classic -> round(6 * 1.25) = 8 pts
      service.setSpeedPreset("speed");
      service.startGame();
      service.gameState.set("input");
      service.getSequence().forEach(id => service.handlePlayerTileClick(id));
      expect(service.lastRoundPoints()).toBe(8);

      // Level 2 adds the streak: round(8 * 1.25 * 1.25) = 13 pts
      service.advanceToNextRound();
      service.gameState.set("input");
      service.getSequence().forEach(id => service.handlePlayerTileClick(id));
      expect(service.lastRoundPoints()).toBe(13);
      expect(service.lastRoundBonusDetail()).toBe("(1.25x streak \u00b7 x1.25 speed)");

      // Daily Challenge always plays and scores at Normal
      service.startDailyChallenge(new Date(2026, 10, 26, 9, 0));
      expect(service.speedMultiplier()).toBe(1);
      service.gameState.set("input");
      service.getSequence().forEach(id => service.handlePlayerTileClick(id));
      expect(service.lastRoundPoints()).toBe(6);
      expect(service.lastRoundBonusDetail()).toBe("");
    });
  });

  describe("Game Over and Stats Persistence", () => {
    it("should set gameState to over, play game-over chime, and populate sequenceOrder on target tiles", () => {
      const overSpy = spyOn(soundService, "playGameOver");
      service.startGame();
      const currentSequence = service.getSequence(); // [a, b, c]
      service.gameState.set("input");

      const wrongTile = service.tiles().find(t => !currentSequence.includes(t.id))!;

      service.handlePlayerTileClick(currentSequence[0]); // Hit (order 1)
      service.handlePlayerTileClick(currentSequence[1]); // Hit (order 2)
      service.handlePlayerTileClick(wrongTile.id); // Wrong click; currentSequence[2] missed (order 3)

      expect(service.gameState()).toBe("over");
      expect(overSpy).toHaveBeenCalled();

      const tile0 = service.tiles().find(t => t.id === currentSequence[0])!;
      const tile2 = service.tiles().find(t => t.id === currentSequence[2])!;
      const wrong = service.tiles().find(t => t.id === wrongTile.id)!;

      expect(tile0.isCorrectAndClicked).toBe(true);
      expect(tile0.sequenceOrder).toBe(1);
      expect(tile2.isCorrectAndNotClicked).toBe(true);
      expect(tile2.sequenceOrder).toBe(3);
      expect(wrong.isIncorrectAndClicked).toBe(true);
      expect(wrong.sequenceOrder).toBeUndefined();
    });

    it("should record ranked run on Game Over and keep Retry Level continuations unranked", () => {
      service.startGame();
      // Clear Level 1 perfectly -> score 6, span 3, streak 1
      service.gameState.set("input");
      service.getSequence().forEach(id => service.handlePlayerTileClick(id));
      service.advanceToNextRound();

      // Fail Level 2
      service.gameState.set("input");
      const seq2 = service.getSequence();
      const wrong2 = service.tiles().find(t => !seq2.includes(t.id))!;
      service.handlePlayerTileClick(seq2[0]);
      service.handlePlayerTileClick(seq2[1]);
      service.handlePlayerTileClick(seq2[2]);
      service.handlePlayerTileClick(wrong2.id);

      expect(service.gameState()).toBe("over");
      expect(service.lastRunWasNewBest()).toBe(true);
      expect(statsService.gamesPlayed()).toBe(1);
      expect(statsService.bestScore()).toBe(6);
      expect(statsService.maxMemorySpan()).toBe(3);
      expect(statsService.bestStreak()).toBe(1);

      // Retry Level 2, win it, then fail Level 3 -> must NOT update StatsService
      service.retryLastLevel();
      expect(service.isUnrankedRetry()).toBe(true);
      service.gameState.set("input");
      service.getSequence().forEach(id => service.handlePlayerTileClick(id));
      service.advanceToNextRound();

      service.gameState.set("input");
      const seq3 = service.getSequence();
      const wrong3 = service.tiles().find(t => !seq3.includes(t.id))!;
      seq3.slice(0, seq3.length - 1).forEach(id => service.handlePlayerTileClick(id));
      service.handlePlayerTileClick(wrong3.id);

      expect(service.gameState()).toBe("over");
      expect(service.lastRunWasNewBest()).toBe(false);
      expect(statsService.gamesPlayed()).toBe(1);
      expect(statsService.bestScore()).toBe(6);
      expect(statsService.maxMemorySpan()).toBe(3);
    });

    it("should not award points or inflate tile counters on a failed round or across retryLastLevel()", () => {
      service.startGame();
      const currentSequence = service.getSequence();
      service.gameState.set("input");

      const wrongTile = service.tiles().find(t => !currentSequence.includes(t.id))!;

      // Click 2 correct tiles (1 in-order, 1 out-of-order) and 1 wrong tile
      service.handlePlayerTileClick(currentSequence[0]);
      service.handlePlayerTileClick(currentSequence[2]);
      service.handlePlayerTileClick(wrongTile.id);

      expect(service.gameState()).toBe("over");
      expect(service.score()).toBe(0);
      expect(service.correctlyClickedTilesInSequence()).toBe(0);
      expect(service.correctlyClickedTilesNotInSequence()).toBe(0);

      // Retry level and fail again; score and counters must still remain 0
      service.retryLastLevel();
      const retrySequence = service.getSequence();
      service.gameState.set("input");
      const retryWrongTile = service.tiles().find(t => !retrySequence.includes(t.id))!;

      service.handlePlayerTileClick(retrySequence[0]);
      service.handlePlayerTileClick(retrySequence[1]);
      service.handlePlayerTileClick(retryWrongTile.id);

      expect(service.gameState()).toBe("over");
      expect(service.score()).toBe(0);
      expect(service.correctlyClickedTilesInSequence()).toBe(0);
      expect(service.correctlyClickedTilesNotInSequence()).toBe(0);
    });
  });

  describe("Game Modes", () => {
    it("should switch mode, sync StatsService activeMode, and reset an active run to idle", () => {
      service.startGame();
      expect(service.gameState()).toBe("sequence");

      service.setMode("reverse");
      expect(service.mode()).toBe("reverse");
      expect(statsService.activeMode()).toBe("reverse");
      expect(service.gameState()).toBe("idle");
      expect(service.score()).toBe(0);
      expect(service.currentLevel()).toBe(1);
    });

    it("should evaluate Reverse Recall in backward order at 3 pts/tile and number Game Over review in expected tap order", () => {
      service.setMode("reverse");
      service.startGame();
      const seq = [...service.getSequence()];
      service.gameState.set("input");

      [...seq].reverse().forEach(id => service.handlePlayerTileClick(id));
      expect(service.gameState()).toBe("round-cleared");
      expect(service.score()).toBe(9);
      expect(service.lastRoundPoints()).toBe(9);
      expect(service.streak()).toBe(1);

      service.advanceToNextRound();
      service.gameState.set("input");
      const seq2 = [...service.getSequence()];
      const wrong = service.tiles().find(t => !seq2.includes(t.id))!;
      seq2.slice(0, seq2.length - 1).forEach(id => service.handlePlayerTileClick(id));
      service.handlePlayerTileClick(wrong.id);

      expect(service.gameState()).toBe("over");
      const expected = [...seq2].reverse();
      const firstTapTile = service.tiles().find(t => t.id === expected[0])!;
      expect(firstTapTile.sequenceOrder).toBe(1);
    });

    it("should score Reverse Recall 3 pts per exact-reverse tile, 1 pt out of order, and cap streaks at 2x", () => {
      service.setMode("reverse");
      service.startGame();

      // L1..L6 perfect reverse clears -> 9 + 15 + 23 + 32 + 42 + (8 * 3 * 2 = 48) = 169 (capped at 2x past streak 5)
      const expectedRoundPoints = [9, 15, 23, 32, 42, 48];
      expectedRoundPoints.forEach((pts, index) => {
        service.gameState.set("input");
        [...service.getSequence()].reverse().forEach(id => service.handlePlayerTileClick(id));
        expect(service.lastRoundPoints()).toBe(pts);
        expect(service.lastRoundMultiplier()).toBe(streakMultiplier(index + 1, 2));
        service.advanceToNextRound();
      });
      expect(service.score()).toBe(169);
      expect(service.streak()).toBe(6);
      expect(service.currentMultiplier()).toBe(2);

      // L7 (8 tiles, growth slows after 8): click out of order (rotate by 1) -> 8 * 1 = 8 pts, streak resets
      service.gameState.set("input");
      const rev7 = [...service.getSequence()].reverse();
      [...rev7.slice(1), rev7[0]].forEach(id => service.handlePlayerTileClick(id));
      expect(service.gameState()).toBe("round-cleared");
      expect(service.lastRoundPoints()).toBe(8);
      expect(service.score()).toBe(177);
      expect(service.streak()).toBe(0);
    });

    it("should end Strict Order immediately on first wrong tap and escalate streak multiplier to 2.5x", () => {
      service.setMode("strict");
      service.startGame();
      const seq = [...service.getSequence()];
      service.gameState.set("input");

      // Wrong order on first tap (clicking seq[1] instead of seq[0])
      service.handlePlayerTileClick(seq[1]);
      expect(service.gameState()).toBe("over");
      expect(service.selectedCount()).toBe(1);

      // Fresh run clearing streaks 1..8 -> 1x..2.5x cap at 2 pts/tile
      service.startGame();
      const expectedMultipliers = [1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.5];
      expectedMultipliers.forEach((expectedMult, index) => {
        const roundSeq = [...service.getSequence()];
        service.gameState.set("input");
        roundSeq.forEach(id => service.handlePlayerTileClick(id));
        expect(service.gameState()).toBe("round-cleared");
        expect(service.lastRoundMultiplier()).toBe(expectedMult);
        expect(service.currentMultiplier()).toBe(expectedMult);
        if (index === 0) {
          expect(service.score()).toBe(6);
        }
        service.advanceToNextRound();
      });
      expect(service.streak()).toBe(8);
      expect(service.lastRoundPoints()).toBe(45); // Level 8 has 9 tiles: 9 * 2 * 2.5 = 45
    });

    it("should clear Spatial Flash in any order and increment streak", () => {
      service.setMode("spatial-flash");
      service.startGame();
      const seq = [...service.getSequence()];
      service.gameState.set("input");

      [...seq].reverse().forEach(id => service.handlePlayerTileClick(id));
      expect(service.gameState()).toBe("round-cleared");
      expect(service.score()).toBe(3);
      expect(service.streak()).toBe(1);
    });
  });

  describe("speed presets", () => {
    it("should default to normal preset", () => {
      expect(service.speedPreset()).toBe("normal");
      expect(service.playbackTimings()).toEqual(computePlaybackTimings("normal"));
    });

    it("should persist speed preset in localStorage", () => {
      service.setSpeedPreset("speed");

      expect(localStorage.getItem(SPEED_PRESET_STORAGE_KEY)).toBe("speed");

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideZonelessChangeDetection(), GameService, StatsService, SoundService],
      });
      const reloaded = TestBed.inject(GameService);
      expect(reloaded.speedPreset()).toBe("speed");
    });

    it("should fall back to normal preset when localStorage contains an invalid value", () => {
      localStorage.setItem(SPEED_PRESET_STORAGE_KEY, "turbo-invalid");

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideZonelessChangeDetection(), GameService, StatsService, SoundService],
      });
      const reloaded = TestBed.inject(GameService);
      expect(reloaded.speedPreset()).toBe("normal");
    });

    it("should return preset timings from computePlaybackTimings", () => {
      expect(computePlaybackTimings("relaxed")).toEqual({
        tileLitMs: 950,
        tileGapMs: 400,
        allLitMs: 1300,
      });
      expect(computePlaybackTimings("normal")).toEqual({
        tileLitMs: 700,
        tileGapMs: 300,
        allLitMs: 1000,
      });
      expect(computePlaybackTimings("speed")).toEqual({
        tileLitMs: 450,
        tileGapMs: 180,
        allLitMs: 650,
      });
    });
  });

  describe("Daily Challenge", () => {
    it("produces deterministic sequences for the same date and diverges for other dates", () => {
      const dateA = new Date(2026, 10, 26, 9, 0);
      const dateB = new Date(2026, 10, 27, 9, 0);

      service.startDailyChallenge(dateA);
      const run1Lvl1 = [...service.getSequence()];
      service.gameState.set("input");
      run1Lvl1.forEach(id => service.handlePlayerTileClick(id));
      service.advanceToNextRound();
      const run1Lvl2 = [...service.getSequence()];

      service.startDailyChallenge(dateA);
      const run2Lvl1 = [...service.getSequence()];
      service.gameState.set("input");
      run2Lvl1.forEach(id => service.handlePlayerTileClick(id));
      service.advanceToNextRound();
      const run2Lvl2 = [...service.getSequence()];

      expect(run2Lvl1).toEqual(run1Lvl1);
      expect(run2Lvl2).toEqual(run1Lvl2);

      service.startDailyChallenge(dateB);
      const nextDayLvl1 = [...service.getSequence()];
      expect(nextDayLvl1).not.toEqual(run1Lvl1);
    });

    it("forces Classic rules and Normal timings without overwriting saved preferences", () => {
      service.setMode("reverse");
      service.setSpeedPreset("speed");

      service.startDailyChallenge(new Date(2026, 10, 26, 9, 0));
      expect(service.isDailyChallenge()).toBeTrue();
      expect(service.effectiveMode()).toBe("classic");
      expect(service.modeConfig().id).toBe("classic");
      expect(service.playbackTimings()).toEqual(computePlaybackTimings("normal"));

      // Clearing in forward Classic order works at 2 pts/tile even though saved mode is reverse
      const seq = [...service.getSequence()];
      service.gameState.set("input");
      seq.forEach(id => service.handlePlayerTileClick(id));
      expect(service.gameState()).toBe("round-cleared");
      expect(service.score()).toBe(6);
      expect(service.roundOutcomes()).toEqual(["perfect"]);

      // Advance to Level 2: timings must stay Normal (700/300/1000)
      service.advanceToNextRound();
      expect(service.currentLevel()).toBe(2);
      expect(service.playbackTimings()).toEqual(computePlaybackTimings("normal"));

      // Returning to standard game restores user's saved mode and speed preferences
      service.startGame();
      expect(service.isDailyChallenge()).toBeFalse();
      expect(service.mode()).toBe("reverse");
      expect(service.effectiveMode()).toBe("reverse");
      expect(service.speedPreset()).toBe("speed");
    });

    it("records scored Daily runs into DailyChallengeService only, locks on Level 1 fail, and keeps replays unranked", () => {
      const date = new Date(2026, 10, 26, 12, 0);
      service.startDailyChallenge(date);
      expect(service.isUnrankedRetry()).toBeFalse();

      // Fail Level 1 immediately
      const seq1 = [...service.getSequence()];
      const wrong1 = service.tiles().find(t => !seq1.includes(t.id))!;
      service.gameState.set("input");
      seq1.slice(0, seq1.length - 1).forEach(id => service.handlePlayerTileClick(id));
      service.handlePlayerTileClick(wrong1.id);

      expect(service.gameState()).toBe("over");
      expect(statsService.gamesPlayed()).toBe(0);
      expect(dailyService.hasCompletedToday()).toBeTrue();
      expect(dailyService.todayResult()?.score).toBe(0);
      expect(dailyService.todayResult()?.maxSpan).toBe(0);
      expect(dailyService.todayResult()?.roundOutcomes).toEqual(["fail"]);
      expect(dailyService.currentStreak()).toBe(0);

      // Second attempt on the same day is unranked and does not overwrite locked result
      service.startDailyChallenge(date);
      expect(service.isUnrankedRetry()).toBeTrue();
      const replaySeq1 = [...service.getSequence()];
      expect(replaySeq1).toEqual(seq1);

      service.gameState.set("input");
      replaySeq1.forEach(id => service.handlePlayerTileClick(id));
      expect(service.gameState()).toBe("round-cleared");
      service.advanceToNextRound();

      service.gameState.set("input");
      const replaySeq2 = [...service.getSequence()];
      const wrong2 = service.tiles().find(t => !replaySeq2.includes(t.id))!;
      replaySeq2.slice(0, replaySeq2.length - 1).forEach(id => service.handlePlayerTileClick(id));
      service.handlePlayerTileClick(wrong2.id);

      expect(service.gameState()).toBe("over");
      expect(statsService.gamesPlayed()).toBe(0);
      expect(dailyService.todayResult()?.score).toBe(0);
      expect(dailyService.todayResult()?.roundOutcomes).toEqual(["fail"]);
    });

    it("records multi-round Daily runs with roundOutcomes and increments streak", () => {
      const date = new Date(2026, 10, 26, 12, 0);
      service.startDailyChallenge(date);

      // Round 1: perfect
      const seq1 = [...service.getSequence()];
      service.gameState.set("input");
      seq1.forEach(id => service.handlePlayerTileClick(id));
      service.advanceToNextRound();

      // Round 2: partial (rotated order)
      const seq2 = [...service.getSequence()];
      service.gameState.set("input");
      [seq2[1], seq2[2], seq2[3], seq2[0]].forEach(id => service.handlePlayerTileClick(id));
      service.advanceToNextRound();

      // Round 3: fail
      const seq3 = [...service.getSequence()];
      const wrong3 = service.tiles().find(t => !seq3.includes(t.id))!;
      service.gameState.set("input");
      seq3.slice(0, seq3.length - 1).forEach(id => service.handlePlayerTileClick(id));
      service.handlePlayerTileClick(wrong3.id);

      expect(dailyService.currentStreak()).toBe(1);
      expect(dailyService.todayResult()?.roundOutcomes).toEqual(["perfect", "partial", "fail"]);
      expect(dailyService.todayResult()?.score).toBe(10);
      expect(dailyService.todayResult()?.maxSpan).toBe(4);
      expect(statsService.statsForMode("classic")().gamesPlayed).toBe(0);
    });

    it("ignores retryLastLevel in Daily Challenge and pins replayActiveDailyChallenge across midnight", () => {
      const day1 = new Date(2026, 10, 26, 23, 58);
      const day2 = new Date(2026, 10, 27, 0, 2);

      service.startDailyChallenge(day1);
      const day1Seq = [...service.getSequence()];
      const wrong1 = service.tiles().find(t => !day1Seq.includes(t.id))!;
      service.gameState.set("input");
      day1Seq.slice(0, day1Seq.length - 1).forEach(id => service.handlePlayerTileClick(id));
      service.handlePlayerTileClick(wrong1.id);
      expect(service.gameState()).toBe("over");

      // retryLastLevel must be a no-op during Daily Challenge
      service.retryLastLevel();
      expect(service.gameState()).toBe("over");

      // Clock advances past midnight; replayActiveDailyChallenge stays pinned to day1 and unranked
      dailyService.refreshToday(day2);
      service.replayActiveDailyChallenge();
      expect(service.activeDailyDateKey()).toBe("2026-11-26");
      expect(service.isUnrankedRetry()).toBeTrue();
      expect([...service.getSequence()]).toEqual(day1Seq);
      expect(dailyService.history()["2026-11-27"]).toBeUndefined();
    });
  });

  describe("Practice sandbox", () => {
    it("defaults practiceEnabled to false and persists clamped practiceLevel in localStorage", () => {
      expect(service.practiceEnabled()).toBeFalse();
      expect(service.practiceLevel()).toBe(DEFAULT_PRACTICE_LEVEL);
      expect(service.practiceLevelConfig()).toEqual({ level: 3, gridSize: 3, sequenceLength: 5 });

      service.stepPracticeLevel(4);
      expect(service.practiceLevel()).toBe(7);
      expect(service.practiceLevelConfig()).toEqual({ level: 7, gridSize: 4, sequenceLength: 8 });
      expect(localStorage.getItem(PRACTICE_LEVEL_STORAGE_KEY)).toBe("7");

      service.setPracticeLevel(999);
      expect(service.practiceLevel()).toBe(MAX_PRACTICE_LEVEL);
      service.setPracticeLevel(-3);
      expect(service.practiceLevel()).toBe(MIN_PRACTICE_LEVEL);

      service.setPracticeLevel(6);
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideZonelessChangeDetection(), GameService, StatsService, SoundService, DailyChallengeService],
      });
      const reloaded = TestBed.inject(GameService);
      expect(reloaded.practiceEnabled()).toBeFalse();
      expect(reloaded.practiceLevel()).toBe(6);

      localStorage.setItem(PRACTICE_LEVEL_STORAGE_KEY, "invalid");
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideZonelessChangeDetection(), GameService, StatsService, SoundService, DailyChallengeService],
      });
      const fallback = TestBed.inject(GameService);
      expect(fallback.practiceLevel()).toBe(DEFAULT_PRACTICE_LEVEL);
    });

    it("starts at the chosen level and mode, uses preset timing, and ignores retryLastLevel", () => {
      service.setMode("reverse");
      service.setSpeedPreset("speed");
      service.setPracticeLevel(5);
      service.setPracticeEnabled(true);

      service.startPractice();
      expect(service.isPractice()).toBeTrue();
      expect(service.runKind()).toBe("practice");
      expect(service.gameState()).toBe("sequence");
      expect(service.currentLevel()).toBe(5);
      expect(service.gridSize()).toBe(4);
      expect(service.numTilesToLight()).toBe(7);
      expect(service.tiles().length).toBe(16);
      expect(service.practiceRoundCount()).toBe(1);
      expect(service.playbackTimings()).toEqual(computePlaybackTimings("speed"));

      service.retryLastLevel();
      expect(service.gameState()).toBe("sequence");
    });

    it("stops in practice-review after winning, highlights sequenceOrder, and repeats same level on practiceSameLevel", () => {
      service.setMode("reverse");
      service.setPracticeLevel(3);
      service.startPractice();

      const seq1 = [...service.getSequence()];
      service.gameState.set("input");
      [...seq1].reverse().forEach(id => service.handlePlayerTileClick(id));

      expect(service.gameState()).toBe("practice-review");
      expect(service.isReviewState()).toBeTrue();
      expect(service.practiceOutcome()).toBe("cleared");
      expect(service.score()).toBe(15);
      expect(service.streak()).toBe(1);
      expect(statsService.gamesPlayed()).toBe(0);

      const expectedOrder = [...seq1].reverse();
      expect(service.tiles().find(t => t.id === expectedOrder[0])?.sequenceOrder).toBe(1);
      expect(service.tiles().find(t => t.id === expectedOrder[0])?.isCorrectAndClicked).toBeTrue();

      service.practiceSameLevel();
      expect(service.gameState()).toBe("sequence");
      expect(service.currentLevel()).toBe(3);
      expect(service.gridSize()).toBe(3);
      expect(service.numTilesToLight()).toBe(5);
      expect(service.score()).toBe(15);
      expect(service.streak()).toBe(1);
      expect(service.practiceRoundCount()).toBe(2);
      expect(service.practiceOutcome()).toBeNull();
    });

    it("stops in practice-review after missing without touching stats or daily history, then preserves score and resets streak on practiceSameLevel", () => {
      service.setPracticeLevel(3);
      service.startPractice();

      // Win round 1
      service.gameState.set("input");
      service.getSequence().forEach(id => service.handlePlayerTileClick(id));
      expect(service.score()).toBe(10);
      expect(service.streak()).toBe(1);

      // Repeat and miss round 2
      service.practiceSameLevel();
      const seq2 = [...service.getSequence()];
      const wrong = service.tiles().find(t => !seq2.includes(t.id))!;
      service.gameState.set("input");
      seq2.slice(0, seq2.length - 1).forEach(id => service.handlePlayerTileClick(id));
      service.handlePlayerTileClick(wrong.id);

      expect(service.gameState()).toBe("practice-review");
      expect(service.practiceOutcome()).toBe("missed");
      expect(service.score()).toBe(10);
      expect(service.streak()).toBe(0);
      expect(service.tiles().find(t => t.id === wrong.id)?.isIncorrectAndClicked).toBeTrue();
      expect(service.tiles().find(t => t.id === seq2[seq2.length - 1])?.isCorrectAndNotClicked).toBeTrue();
      expect(statsService.statsForMode("classic")().gamesPlayed).toBe(0);
      expect(dailyService.hasCompletedToday()).toBeFalse();

      service.practiceSameLevel();
      expect(service.gameState()).toBe("sequence");
      expect(service.currentLevel()).toBe(3);
      expect(service.score()).toBe(10);
      expect(service.streak()).toBe(0);
      expect(service.practiceRoundCount()).toBe(3);
    });

    it("preserves practiceEnabled and practiceLevel across setMode, endPractice, and startDailyChallenge", () => {
      service.setPracticeLevel(8);
      service.setPracticeEnabled(true);

      service.setMode("strict");
      expect(service.practiceEnabled()).toBeTrue();
      expect(service.practiceLevel()).toBe(8);
      expect(service.showPracticeHud()).toBeTrue();
      expect(service.displayLevel()).toBe(8);
      expect(service.displayGridSize()).toBe(4);
      expect(service.displayTargetTiles()).toBe(9);

      service.startDailyChallenge(new Date(2026, 10, 26, 9, 0));
      expect(service.isDailyChallenge()).toBeTrue();
      expect(service.isPractice()).toBeFalse();
      expect(service.showPracticeHud()).toBeFalse();
      expect(service.practiceLevel()).toBe(8);

      service.startPractice();
      expect(service.isPractice()).toBeTrue();
      service.endPractice();
      expect(service.isPractice()).toBeFalse();
      expect(service.gameState()).toBe("idle");
      expect(service.practiceEnabled()).toBeTrue();
      expect(service.practiceLevel()).toBe(8);
      expect(service.practiceOutcome()).toBeNull();
      expect(service.practiceRoundCount()).toBe(0);
    });
  });

  describe("Span Test", () => {
    it("locks 4x4 grid, strict mode, and Normal timings while leaving ranked preferences intact", () => {
      service.setMode("spatial-flash");
      service.setSpeedPreset("speed");

      service.startSpanTest();

      expect(service.isSpanTest()).toBeTrue();
      expect(service.runKind()).toBe("span-test");
      expect(service.effectiveMode()).toBe("strict");
      expect(service.playbackTimings()).toEqual(computePlaybackTimings("normal"));
      expect(service.gridSize()).toBe(4);
      expect(service.tiles().length).toBe(16);
      expect(service.numTilesToLight()).toBe(4);
      expect(service.spanTestRound()).toBe(1);
      expect(service.spanTestTotalRounds()).toBe(10);
      expect(service.spanTestCurrentSpan()).toBe(4);
      expect(service.gameState()).toBe("sequence");

      service.endSpanTest();
      expect(service.isSpanTest()).toBeFalse();
      expect(service.gameState()).toBe("idle");
      expect(service.mode()).toBe("spatial-flash");
      expect(service.speedPreset()).toBe("speed");
      expect(spanTestService.testsCompleted()).toBe(0);
    });

    it("runs 10 staircase rounds, shows span-missed review tiles, records SpanTestService only, and ignores retryLastLevel", () => {
      service.startSpanTest();
      // Pass R1 (4 -> 5), Miss R2 (5 -> 4), Pass R3 (4 hold), Pass R4 (4 -> 5), Miss R5 (5 -> 4),
      // Pass R6 (4 hold), Pass R7 (4 -> 5), Miss R8 (5 -> 4), Pass R9 (4 hold), Pass R10 (4).
      const plan = [true, false, true, true, false, true, true, false, true, true];

      plan.forEach((shouldPass, index) => {
        expect(service.spanTestRound()).toBe(index + 1);
        const seq = [...service.getSequence()];
        expect(seq.length).toBe(service.spanTestCurrentSpan());
        service.gameState.set("input");

        if (shouldPass) {
          seq.forEach(id => service.handlePlayerTileClick(id));
          if (index < 9) {
            expect(service.gameState()).toBe("round-cleared");
            expect(service.nextSpanTestRound()).toBe(index + 2);
            expect(service.nextSpanTestSpan()).toBeGreaterThanOrEqual(2);
            expect(service.tiles().some(t => t.isCorrectAndClicked)).toBeTrue();
            expect(service.score()).toBe(0);
            expect(service.streak()).toBe(0);
            service.advanceToNextRound();
          }
        } else {
          const wrong = service.tiles().find(t => !seq.includes(t.id))!;
          service.handlePlayerTileClick(wrong.id);
          if (index < 9) {
            expect(service.gameState()).toBe("span-missed");
            expect(service.nextSpanTestRound()).toBe(index + 2);
            expect(service.isReviewState()).toBeTrue();
            expect(service.tiles().find(t => t.id === wrong.id)?.isIncorrectAndClicked).toBeTrue();
            expect(service.spanTestStepHint()).toBe("Next: Span 4");
            service.advanceToNextRound();
          }
        }
      });

      expect(service.gameState()).toBe("over");
      expect(service.nextSpanTestRound()).toBeNull();
      expect(service.nextSpanTestSpan()).toBeNull();
      expect(service.spanTestRound()).toBe(10);
      expect(service.lastSpanTestWasNewBest()).toBeTrue();
      // Reversals at R2 (5), R4 (4), R5 (5), R7 (4), R8 (5), R10 (4) -> (5+4+5+4+5+4)/6 = 4.5
      expect(service.lastSpanTestRecord()?.convergedSpan).toBe(4.5);
      expect(spanTestService.testsCompleted()).toBe(1);
      expect(spanTestService.bestSpan()).toBe(4.5);
      expect(statsService.gamesPlayed()).toBe(0);
      expect(dailyService.hasCompletedToday()).toBeFalse();

      // retryLastLevel is a no-op in span-test
      service.retryLastLevel();
      expect(service.gameState()).toBe("over");
    });
  });

  describe("1x Replay lifeline", () => {
    it("initializes 1 replay on startGame, disables after first tap, and re-enables on next round if unused", () => {
      service.startGame();
      expect(service.replaysRemaining()).toBe(1);
      expect(service.usedReplay()).toBeFalse();
      expect(service.showReplayAction()).toBeTrue();
      expect(service.canUseReplay()).toBeFalse();

      service.completeSequencePlayback();
      expect(service.gameState()).toBe("input");
      expect(service.canUseReplay()).toBeTrue();

      const seq1 = [...service.getSequence()];
      service.handlePlayerTileClick(seq1[0]);
      expect(service.selectedCount()).toBe(1);
      expect(service.canUseReplay()).toBeFalse();
      expect(service.replaySequence()).toBeFalse();

      seq1.slice(1).forEach(id => service.handlePlayerTileClick(id));
      expect(service.gameState()).toBe("round-cleared");
      expect(service.canUseReplay()).toBeFalse();

      service.advanceToNextRound();
      expect(service.gameState()).toBe("sequence");
      expect(service.replaysRemaining()).toBe(1);
      service.completeSequencePlayback();
      expect(service.canUseReplay()).toBeTrue();
    });

    it("replays exact sequence once across all ranked modes, resets streak to 0, awards 1x, and persists usedReplay in v5 stats", () => {
      for (const mode of ["classic", "reverse", "strict", "spatial-flash"] as const) {
        service.setMode(mode);
        service.startGame();
        const seq1 = [...service.getSequence()];
        service.completeSequencePlayback();
        const inputSeq1 = mode === "reverse" ? [...seq1].reverse() : seq1;
        inputSeq1.forEach(id => service.handlePlayerTileClick(id));
        expect(service.streak()).toBe(1);

        service.advanceToNextRound();
        const seq2 = [...service.getSequence()];
        service.completeSequencePlayback();
        expect(service.canUseReplay()).toBeTrue();

        expect(service.replaySequence()).toBeTrue();
        expect(service.gameState()).toBe("sequence");
        expect(service.replaysRemaining()).toBe(0);
        expect(service.usedReplay()).toBeTrue();
        expect(service.isReplayingSequence()).toBeTrue();
        expect(service.streak()).toBe(0);
        expect(service.getSequence()).toEqual(seq2);
        expect(service.canUseReplay()).toBeFalse();

        service.completeSequencePlayback();
        expect(service.isReplayingSequence()).toBeFalse();
        expect(service.gameState()).toBe("input");
        expect(service.canUseReplay()).toBeFalse();
        expect(service.replaySequence()).toBeFalse();

        const scoreBeforeClear = service.score();
        const inputSeq2 = mode === "reverse" ? [...seq2].reverse() : seq2;
        inputSeq2.forEach(id => service.handlePlayerTileClick(id));
        expect(service.gameState()).toBe("round-cleared");
        expect(service.lastRoundMultiplier()).toBe(1);
        expect(service.streak()).toBe(1);
        expect(service.score()).toBeGreaterThan(scoreBeforeClear);
      }

      // Finish the spatial-flash run and verify usedReplay persists in StatsService (v6)
      service.advanceToNextRound();
      const seq3 = [...service.getSequence()];
      const wrong = service.tiles().find(t => !seq3.includes(t.id))!;
      service.completeSequencePlayback();
      seq3.slice(0, seq3.length - 1).forEach(id => service.handlePlayerTileClick(id));
      service.handlePlayerTileClick(wrong.id);

      expect(service.gameState()).toBe("over");
      const flashRuns = statsService.statsForMode("spatial-flash")().recentRuns;
      expect(flashRuns.length).toBe(1);
      expect(flashRuns[0].usedReplay).toBeTrue();
      expect(flashRuns[0].usedDecoys).toBeFalse();
      const rawV6 = JSON.parse(localStorage.getItem(STATS_STORAGE_KEY_V6) || "{}");
      expect(rawV6.version).toBe(6);
      expect(rawV6.byMode["spatial-flash"].recentRuns[0].usedReplay).toBeTrue();
      expect(rawV6.byMode["spatial-flash"].recentRuns[0].usedDecoys).toBeFalse();
    });

    it("excludes replay from Daily Challenge, Practice, Span Test, and unranked Retry Level", () => {
      service.startDailyChallenge(new Date(2026, 10, 26, 10, 0));
      service.completeSequencePlayback();
      expect(service.replaysRemaining()).toBe(0);
      expect(service.showReplayAction()).toBeFalse();
      expect(service.canUseReplay()).toBeFalse();
      expect(service.replaySequence()).toBeFalse();

      service.startPractice();
      service.completeSequencePlayback();
      expect(service.replaysRemaining()).toBe(0);
      expect(service.showReplayAction()).toBeFalse();
      expect(service.canUseReplay()).toBeFalse();
      expect(service.replaySequence()).toBeFalse();

      service.startSpanTest();
      service.completeSequencePlayback();
      expect(service.replaysRemaining()).toBe(0);
      expect(service.showReplayAction()).toBeFalse();
      expect(service.canUseReplay()).toBeFalse();
      expect(service.replaySequence()).toBeFalse();

      service.setMode("classic");
      service.startGame();
      const seq1 = [...service.getSequence()];
      const wrong = service.tiles().find(t => !seq1.includes(t.id))!;
      service.completeSequencePlayback();
      seq1.slice(0, seq1.length - 1).forEach(id => service.handlePlayerTileClick(id));
      service.handlePlayerTileClick(wrong.id);
      expect(service.gameState()).toBe("over");

      service.retryLastLevel();
      service.completeSequencePlayback();
      expect(service.isUnrankedRetry()).toBeTrue();
      expect(service.replaysRemaining()).toBe(0);
      expect(service.showReplayAction()).toBeFalse();
      expect(service.canUseReplay()).toBeFalse();
      expect(service.replaySequence()).toBeFalse();
    });
  });

  describe("Interleaved and simultaneous Decoys", () => {
    function expectValidInterleaving(
      steps: ReturnType<GameService["getPlaybackSteps"]>,
      sequence: readonly number[],
      decoys: readonly number[]
    ): void {
      expect(steps.length).toBe(sequence.length + decoys.length);
      expect(steps[0].kind).toBe("target");
      expect(steps[steps.length - 1].kind).toBe("target");
      expect(steps.filter(s => s.kind === "target").map(s => s.tileId)).toEqual([...sequence]);
      expect(steps.filter(s => s.kind === "decoy").map(s => s.tileId)).toEqual([...decoys]);
      for (let i = 1; i < steps.length; i++) {
        expect(steps[i - 1].kind === "decoy" && steps[i].kind === "decoy").toBeFalse();
      }
    }

    it("persists decoysEnabled in localStorage and computes decoy counts by level", () => {
      expect(service.decoysEnabled()).toBeFalse();
      expect(decoyCountForLevel(1)).toBe(1);
      expect(decoyCountForLevel(2)).toBe(1);
      expect(decoyCountForLevel(3)).toBe(2);
      expect(decoyCountForLevel(5)).toBe(2);
      expect(decoyCountForLevel(6)).toBe(3);
      expect(decoyCountForLevel(30)).toBe(3);

      service.setDecoysEnabled(true);
      expect(localStorage.getItem(DECOYS_STORAGE_KEY)).toBe("true");

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideZonelessChangeDetection(), GameService, StatsService, SoundService, DailyChallengeService, SpanTestService],
      });
      const reloaded = TestBed.inject(GameService);
      expect(reloaded.decoysEnabled()).toBeTrue();
    });

    it("interleaveDecoys places decoys strictly in distinct interior target gaps", () => {
      expect(interleaveDecoys([0, 1, 2], [])).toEqual([
        { kind: "target", tileId: 0 },
        { kind: "target", tileId: 1 },
        { kind: "target", tileId: 2 },
      ]);

      const cases: Array<[number[], number[]]> = [
        [[0, 1, 2], [4]],
        [[1, 3, 5, 7, 9], [2, 6]],
        [[0, 2, 4, 6, 8, 10, 12, 14], [1, 3, 5]],
      ];
      for (const [sequence, decoys] of cases) {
        for (let sample = 0; sample < 25; sample++) {
          const steps = interleaveDecoys(sequence, decoys, () => ((sample * 37) % 100) / 100);
          expectValidInterleaving(steps, sequence, decoys);
        }
      }
    });

    it("generates interleaved steps, clears lit/decoy tiles on sequence -> input, repeats steps on Replay, and scales +50% bonus", () => {
      expect(DECOYS_SCORE_MULTIPLIER).toBe(1.5);
      service.setDecoysEnabled(true);
      service.startGame();

      expect(service.runUsedDecoys()).toBeTrue();
      expect(service.decoysActive()).toBeTrue();
      const seq1 = [...service.getSequence()];
      const decoys1 = [...service.getDecoys()];
      const steps1 = [...service.getPlaybackSteps()];
      expect(decoys1.length).toBe(1);
      expect(seq1.includes(decoys1[0])).toBeFalse();
      expectValidInterleaving(steps1, seq1, decoys1);

      // Tile clicks and Replay are ignored during sequence
      expect(service.canUseReplay()).toBeFalse();
      service.handlePlayerTileClick(seq1[0]);
      expect(service.selectedCount()).toBe(0);
      expect(service.replaySequence()).toBeFalse();

      // completeSequencePlayback clears BOTH lit and decoy tiles and transitions directly to input
      service.setLitTiles([seq1[0]]);
      service.setDecoyTiles(decoys1);
      expect(service.tiles().find(t => t.id === decoys1[0])?.decoy).toBeTrue();
      service.completeSequencePlayback();
      expect(service.tiles().every(t => !t.lit && !t.decoy)).toBeTrue();
      expect(service.gameState()).toBe("input");
      expect(service.canUseReplay()).toBeTrue();

      // 1x Replay repeats exact same sequence, decoys, and interleaved schedule
      expect(service.replaySequence()).toBeTrue();
      expect(service.getSequence()).toEqual(seq1);
      expect(service.getDecoys()).toEqual(decoys1);
      expect(service.getPlaybackSteps()).toEqual(steps1);
      service.completeSequencePlayback();
      expect(service.gameState()).toBe("input");

      // Level 1 perfect Classic clear: round(6 * 1 * 1.5) = 9 pts
      seq1.forEach(id => service.handlePlayerTileClick(id));
      expect(service.gameState()).toBe("round-cleared");
      expect(service.lastRoundUsedDecoys()).toBeTrue();
      expect(service.lastRoundPoints()).toBe(9);
      expect(service.score()).toBe(9);

      // Level 2 perfect Classic clear: streak 2 (1.25x), base 8 -> round(8 * 1.25 * 1.5) = 15 pts (total 24)
      service.advanceToNextRound();
      const seq2 = [...service.getSequence()];
      service.completeSequencePlayback();
      seq2.forEach(id => service.handlePlayerTileClick(id));
      expect(service.lastRoundMultiplier()).toBe(1.25);
      expect(service.lastRoundPoints()).toBe(15);
      expect(service.score()).toBe(24);

      // Level 3 out-of-order Classic clear: 5 out-of-order * 1x * 1.5 = round(7.5) = 8 pts
      service.advanceToNextRound();
      expect(service.getDecoys().length).toBe(2);
      expectValidInterleaving(service.getPlaybackSteps(), service.getSequence(), service.getDecoys());
      const seq3 = [...service.getSequence()];
      const rotatedSeq3 = [...seq3.slice(1), seq3[0]];
      service.completeSequencePlayback();
      rotatedSeq3.forEach(id => service.handlePlayerTileClick(id));
      expect(service.lastRoundMultiplier()).toBe(1);
      expect(service.lastRoundPoints()).toBe(8);

      // Level 4 failure records usedDecoys: true even if user toggles Decoys off after Game Over
      service.advanceToNextRound();
      const seq4 = [...service.getSequence()];
      const wrong4 = service.tiles().find(t => !seq4.includes(t.id))!;
      service.completeSequencePlayback();
      seq4.slice(0, seq4.length - 1).forEach(id => service.handlePlayerTileClick(id));
      service.handlePlayerTileClick(wrong4.id);

      expect(service.gameState()).toBe("over");
      expect(service.runUsedDecoys()).toBeTrue();
      service.setDecoysEnabled(false);
      expect(service.runUsedDecoys()).toBeTrue();
      const classicRuns = statsService.statsForMode("classic")().recentRuns;
      expect(classicRuns[0].usedDecoys).toBeTrue();

      // Retry Level snapshots the current decoysEnabled (now false -> 0 decoys)
      service.retryLastLevel();
      expect(service.runUsedDecoys()).toBeFalse();
      expect(service.getDecoys()).toEqual([]);
      expect(service.getPlaybackSteps().every(step => step.kind === "target")).toBeTrue();
      service.completeSequencePlayback();
      expect(service.gameState()).toBe("input");
    });

    it("supports Practice with Decoys and excludes Decoys from Daily Challenge and Span Test", () => {
      service.setDecoysEnabled(true);

      // Daily Challenge ignores decoysEnabled
      service.startDailyChallenge(new Date(2026, 10, 26, 10, 0));
      expect(service.decoysActive()).toBeFalse();
      expect(service.getDecoys()).toEqual([]);
      expect(service.getPlaybackSteps().every(step => step.kind === "target")).toBeTrue();
      service.completeSequencePlayback();
      expect(service.gameState()).toBe("input");

      // Span Test ignores decoysEnabled
      service.startSpanTest();
      expect(service.decoysActive()).toBeFalse();
      expect(service.getDecoys()).toEqual([]);
      expect(service.getPlaybackSteps().every(step => step.kind === "target")).toBeTrue();
      service.completeSequencePlayback();
      expect(service.gameState()).toBe("input");

      // Practice at Level 6 generates 3 non-target decoys interleaved across 11 steps
      service.setPracticeLevel(6);
      service.startPractice();
      expect(service.decoysActive()).toBeTrue();
      const seq = [...service.getSequence()];
      const decoys = [...service.getDecoys()];
      expect(decoys.length).toBe(3);
      expect(decoys.every(id => !seq.includes(id))).toBeTrue();
      expectValidInterleaving(service.getPlaybackSteps(), seq, decoys);
      service.completeSequencePlayback();
      expect(service.gameState()).toBe("input");
    });
  });

  describe("Recall timing and haptics integration", () => {
    beforeEach(() => {
      jasmine.clock().install();
      jasmine.clock().mockDate(new Date(1_700_000_000_000));
    });

    afterEach(() => {
      jasmine.clock().uninstall();
    });

    it("measures cleared-round recall pace, resets timer on 1x Replay, caps outliers, and leaves Level 1 misses null", () => {
      service.startGame();
      const seq1 = [...service.getSequence()];
      // Replay waits for playback and resets start time on completeSequencePlayback()
      jasmine.clock().tick(1500);
      service.completeSequencePlayback();
      jasmine.clock().tick(500);
      expect(service.replaySequence()).toBeTrue();
      jasmine.clock().tick(2000);
      service.completeSequencePlayback();

      // Clear 3 tiles in 1200 ms -> 400 ms/tile
      jasmine.clock().tick(1200);
      seq1.forEach(id => service.handlePlayerTileClick(id));
      expect(service.lastRunRecallMsPerTile()).toBe(400);

      // Advance to Level 2 (4 tiles); simulate 60 s idle pause -> capped at 4 * 10,000 = 40,000 ms
      service.advanceToNextRound();
      const seq2 = [...service.getSequence()];
      service.completeSequencePlayback();
      jasmine.clock().tick(60_000);
      seq2.forEach(id => service.handlePlayerTileClick(id));
      // Total capped ms = 1200 + 40000 = 41200 over 7 tiles = 5886 ms/tile
      const expectedTwoRoundPace = Math.round((1200 + 4 * MAX_RECALL_MS_PER_TILE) / 7);
      expect(service.lastRunRecallMsPerTile()).toBe(expectedTwoRoundPace);

      // Fail Level 3 slowly (5000 ms) -> failed round must NOT alter pace
      service.advanceToNextRound();
      const seq3 = [...service.getSequence()];
      const wrong3 = service.tiles().find(t => !seq3.includes(t.id))!;
      service.completeSequencePlayback();
      jasmine.clock().tick(5000);
      seq3.slice(0, seq3.length - 1).forEach(id => service.handlePlayerTileClick(id));
      service.handlePlayerTileClick(wrong3.id);

      expect(service.gameState()).toBe("over");
      expect(service.lastRunRecallMsPerTile()).toBe(expectedTwoRoundPace);
      expect(statsService.recentRuns()[0].recallMsPerTile).toBe(expectedTwoRoundPace);

      // Unranked Retry resets recall pace and keeps Level 1 failure null
      service.retryLastLevel();
      expect(service.lastRunRecallMsPerTile()).toBeNull();
      const retrySeq = [...service.getSequence()];
      const wrongRetry = service.tiles().find(t => !retrySeq.includes(t.id))!;
      service.completeSequencePlayback();
      jasmine.clock().tick(900);
      retrySeq.slice(0, retrySeq.length - 1).forEach(id => service.handlePlayerTileClick(id));
      service.handlePlayerTileClick(wrongRetry.id);
      expect(service.lastRunRecallMsPerTile()).toBeNull();
    });

    it("triggers haptics on accepted non-terminal taps and round outcomes, never during playback", () => {
      const tapSpy = spyOn(hapticsService, "playTap");
      const clearedSpy = spyOn(hapticsService, "playRoundCleared");
      const errorSpy = spyOn(hapticsService, "playError");

      service.startGame();
      const seq1 = [...service.getSequence()];
      // Flashes / taps during sequence playback must not fire haptics
      service.setLitTiles([seq1[0]]);
      service.handlePlayerTileClick(seq1[0]);
      expect(tapSpy).not.toHaveBeenCalled();

      service.completeSequencePlayback();
      service.handlePlayerTileClick(seq1[0]);
      service.handlePlayerTileClick(seq1[1]);
      expect(tapSpy).toHaveBeenCalledTimes(2);
      expect(clearedSpy).not.toHaveBeenCalled();

      // Terminal tap invokes playRoundCleared once without firing playTap
      service.handlePlayerTileClick(seq1[2]);
      expect(tapSpy).toHaveBeenCalledTimes(2);
      expect(clearedSpy).toHaveBeenCalledTimes(1);

      // Strict mode terminal wrong tap invokes playError without playTap
      service.setMode("strict");
      service.startGame();
      const seqStrict = [...service.getSequence()];
      const wrongStrict = service.tiles().find(t => t.id !== seqStrict[0])!;
      service.completeSequencePlayback();
      service.handlePlayerTileClick(wrongStrict.id);
      expect(tapSpy).toHaveBeenCalledTimes(2);
      expect(errorSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe("Dual-Feature Recall", () => {
    it("exposes dual-feature config and generates non-uniform features for sequence length >= 2", () => {
      const cfg = GAME_MODE_CONFIGS["dual-feature"];
      expect(cfg.shortLabel).toBe("Dual");
      expect(cfg.playback).toBe("sequential");
      expect(cfg.orderMatters).toBeTrue();
      expect(cfg.inSequencePoints).toBe(3);
      expect(cfg.maxStreakMultiplier).toBe(2);

      // Even with a fixed RNG returning 0 (all picks would be 'circle'), at least one feature differs
      const originalRandom = Math.random;
      spyOn(Math, "random").and.returnValue(0);
      try {
        service.setMode("dual-feature");
        service.startGame();
        const features = service.getSequenceFeatures();
        expect(features.length).toBe(3);
        expect(features.every(f => TILE_FEATURE_IDS.includes(f))).toBeTrue();
        expect(new Set(features).size).toBeGreaterThan(1);
      } finally {
        Math.random = originalRandom;
      }
    });

    it("populates and clears tile features during playback, scores 3 pts in-order up to 2x streak, and 1 pt out-of-order", () => {
      service.setMode("dual-feature");
      service.startGame();

      const seq1 = [...service.getSequence()];
      const features1 = [...service.getSequenceFeatures()];
      service.setLitTiles([seq1[0]]);
      expect(service.tiles().find(t => t.id === seq1[0])?.feature).toBe(features1[0]);
      service.clearLitTiles();
      expect(service.tiles().find(t => t.id === seq1[0])?.feature).toBeUndefined();

      service.completeSequencePlayback();
      expect(service.activeFeature()).toBe("circle");

      // Clear Round 1 in exact order -> 3 * 3 = 9 pts, streak 1
      seq1.forEach((tileId, idx) => {
        service.selectFeature(features1[idx]);
        service.handlePlayerTileClick(tileId);
      });
      expect(service.gameState()).toBe("round-cleared");
      expect(service.lastRoundPoints()).toBe(9);
      expect(service.streak()).toBe(1);
      expect(service.correctlyClickedTilesInSequence()).toBe(3);

      // Advance to Round 2 -> activeFeature resets to 'circle'; clear in exact order -> 4 * 3 * 1.25 = 15 pts
      service.selectFeature("star");
      service.advanceToNextRound();
      expect(service.activeFeature()).toBe("circle");
      const seq2 = [...service.getSequence()];
      const features2 = [...service.getSequenceFeatures()];
      service.completeSequencePlayback();
      seq2.forEach((tileId, idx) => {
        service.selectFeature(features2[idx]);
        service.handlePlayerTileClick(tileId);
      });
      expect(service.gameState()).toBe("round-cleared");
      expect(service.lastRoundPoints()).toBe(15);
      expect(service.streak()).toBe(2);

      // Advance to Round 3 (5 tiles) -> tap out-of-order with matching features -> 5 * 1 = 5 pts, streak resets to 0
      service.advanceToNextRound();
      const seq3 = [...service.getSequence()];
      const features3 = [...service.getSequenceFeatures()];
      service.completeSequencePlayback();
      const rotatedIndices = [1, 2, 3, 4, 0];
      rotatedIndices.forEach(idx => {
        service.selectFeature(features3[idx]);
        service.handlePlayerTileClick(seq3[idx]);
      });
      expect(service.gameState()).toBe("round-cleared");
      expect(service.lastRoundPoints()).toBe(5);
      expect(service.streak()).toBe(0);
      expect(service.correctlyClickedTilesNotInSequence()).toBe(5);
      expect(service.correctlyClickedTilesInSequence()).toBe(7);
    });

    it("ends the run on wrong feature for a target tile, marks mismatch review metadata, and records stats under dual-feature", () => {
      service.setMode("dual-feature");
      service.startGame();
      const seq1 = [...service.getSequence()];
      const features1 = [...service.getSequenceFeatures()];
      service.completeSequencePlayback();

      // Tap tile 0 correctly, tile 1 with wrong feature, leave tile 2 unclicked by tapping a non-target tile
      service.selectFeature(features1[0]);
      service.handlePlayerTileClick(seq1[0]);

      const wrongFeature = TILE_FEATURE_IDS.find(f => f !== features1[1])!;
      service.selectFeature(wrongFeature);
      service.handlePlayerTileClick(seq1[1]);

      const nonTarget = service.tiles().find(t => !seq1.includes(t.id))!;
      service.selectFeature("star");
      service.handlePlayerTileClick(nonTarget.id);

      expect(service.gameState()).toBe("over");
      const tiles = service.tiles();
      const tile0 = tiles.find(t => t.id === seq1[0])!;
      const tile1 = tiles.find(t => t.id === seq1[1])!;
      const tile2 = tiles.find(t => t.id === seq1[2])!;
      const wrongTile = tiles.find(t => t.id === nonTarget.id)!;

      expect(tile0.isCorrectAndClicked).toBeTrue();
      expect(tile0.isFeatureMismatch).toBeFalse();
      expect(tile0.feature).toBe(features1[0]);

      expect(tile1.isCorrectAndClicked).toBeFalse();
      expect(tile1.isIncorrectAndClicked).toBeTrue();
      expect(tile1.isFeatureMismatch).toBeTrue();
      expect(tile1.feature).toBe(features1[1]);
      expect(tile1.selectedFeature).toBe(wrongFeature);
      expect(tile1.sequenceOrder).toBe(2);

      expect(tile2.isCorrectAndNotClicked).toBeTrue();
      expect(tile2.feature).toBe(features1[2]);
      expect(tile2.sequenceOrder).toBe(3);

      expect(wrongTile.isIncorrectAndClicked).toBeTrue();
      expect(wrongTile.isFeatureMismatch).toBeFalse();

      const dualStats = statsService.statsForMode("dual-feature")();
      expect(dualStats.gamesPlayed).toBe(1);
      expect(dualStats.recentRuns.length).toBe(1);
    });

    it("supports 1x Replay, Decoys +50% bonus, Practice review, and retryLastLevel in dual-feature", () => {
      service.setMode("dual-feature");
      service.setDecoysEnabled(true);
      service.startGame();

      const seq1 = [...service.getSequence()];
      const features1 = [...service.getSequenceFeatures()];
      service.completeSequencePlayback();

      expect(service.replaySequence()).toBeTrue();
      expect(service.getSequence()).toEqual(seq1);
      expect(service.getSequenceFeatures()).toEqual(features1);
      expect(service.usedReplay()).toBeTrue();
      service.completeSequencePlayback();

      seq1.forEach((tileId, idx) => {
        service.selectFeature(features1[idx]);
        service.handlePlayerTileClick(tileId);
      });
      // Base 9 * 1x streak * 1.5 decoys = 13.5 -> 14 pts
      expect(service.gameState()).toBe("round-cleared");
      expect(service.lastRoundPoints()).toBe(14);
      expect(service.lastRoundUsedDecoys()).toBeTrue();

      // Advance and fail to verify retryLastLevel resets activeFeature
      service.advanceToNextRound();
      const seq2 = [...service.getSequence()];
      const wrong2 = service.tiles().find(t => !seq2.includes(t.id))!;
      service.completeSequencePlayback();
      service.selectFeature("triangle");
      seq2.slice(0, seq2.length - 1).forEach(id => service.handlePlayerTileClick(id));
      service.handlePlayerTileClick(wrong2.id);
      expect(service.gameState()).toBe("over");

      service.retryLastLevel();
      expect(service.activeFeature()).toBe("circle");
      expect(service.gameState()).toBe("sequence");

      // Practice mode feature mismatch enters practice-review without altering StatsService
      const gamesBeforePractice = statsService.statsForMode("dual-feature")().gamesPlayed;
      service.setPracticeLevel(1);
      service.startPractice();
      const pSeq = [...service.getSequence()];
      const pFeatures = [...service.getSequenceFeatures()];
      service.completeSequencePlayback();
      const wrongFeat = TILE_FEATURE_IDS.find(f => f !== pFeatures[0])!;
      service.selectFeature(wrongFeat);
      service.handlePlayerTileClick(pSeq[0]);
      pSeq.slice(1).forEach((id, i) => {
        service.selectFeature(pFeatures[i + 1]);
        service.handlePlayerTileClick(id);
      });
      expect(service.gameState()).toBe("practice-review");
      expect(service.practiceOutcome()).toBe("missed");
      expect(service.tiles().find(t => t.id === pSeq[0])?.isFeatureMismatch).toBeTrue();
      expect(statsService.statsForMode("dual-feature")().gamesPlayed).toBe(gamesBeforePractice);
    });
  });

  describe("Challenge links", () => {
    it("applies ranked challenge parameters, evaluates win/miss outcomes, and clears on config change or unranked retry", () => {
      service.setPracticeEnabled(true);
      const parsed = service.applyChallengeFromSearch("?c=r.reverse.speed.1.10.2.3");
      expect(parsed).toEqual({
        kind: "ranked",
        mode: "reverse",
        speed: "speed",
        decoys: true,
        score: 10,
        level: 2,
        maxSpan: 3,
      });
      expect(service.mode()).toBe("reverse");
      expect(service.speedPreset()).toBe("speed");
      expect(service.decoysEnabled()).toBeTrue();
      expect(service.practiceEnabled()).toBeFalse();
      expect(service.activeChallenge()).toEqual(parsed);

      // Start challenged run and beat target score (3 tiles * 3 pts * 1.5 decoys * 1.25 speed = 17 pts > 10)
      service.startGame();
      expect(service.showChallengeBadge()).toBeTrue();
      const seq1 = [...service.getSequence()];
      service.completeSequencePlayback();
      [...seq1].reverse().forEach(id => service.handlePlayerTileClick(id));
      expect(service.gameState()).toBe("round-cleared");
      service.advanceToNextRound();

      const seq2 = [...service.getSequence()];
      const wrong2 = service.tiles().find(t => !seq2.includes(t.id))!;
      service.completeSequencePlayback();
      seq2.slice(0, seq2.length - 1).forEach(id => service.handlePlayerTileClick(id));
      service.handlePlayerTileClick(wrong2.id);

      expect(service.gameState()).toBe("over");
      expect(service.lastRunChallengeOutcome()).toEqual({
        status: "beat",
        delta: 7,
        targetScore: 10,
      });

      // Unranked retry does not emit a challenge win/loss comparison
      service.retryLastLevel();
      const retrySeq = [...service.getSequence()];
      const retryWrong = service.tiles().find(t => !retrySeq.includes(t.id))!;
      service.completeSequencePlayback();
      retrySeq.slice(0, retrySeq.length - 1).forEach(id => service.handlePlayerTileClick(id));
      service.handlePlayerTileClick(retryWrong.id);
      expect(service.lastRunChallengeOutcome()).toBeNull();

      // Changing mode, speed, decoys, or enabling Practice clears activeChallenge
      service.applyChallengeFromSearch("?c=r.classic.normal.0.20.3.4");
      expect(service.activeChallenge()).not.toBeNull();
      service.setSpeedPreset("relaxed");
      expect(service.activeChallenge()).toBeNull();

      service.applyChallengeFromSearch("?c=r.classic.normal.0.20.3.4");
      service.setDecoysEnabled(true);
      expect(service.activeChallenge()).toBeNull();

      service.applyChallengeFromSearch("?c=r.classic.normal.0.20.3.4");
      service.setPracticeEnabled(true);
      expect(service.activeChallenge()).toBeNull();
    });

    it("evaluates daily challenge targets only on matching-date official runs", () => {
      const date = new Date(2026, 11, 4, 10, 0);
      const todayKey = dailyService.refreshToday(date);
      const parsed = service.applyChallengeFromSearch(`?c=d.${todayKey}.20.3.4`);
      expect(parsed?.kind).toBe("daily");

      // Starting a ranked run clears an active daily challenge
      service.startGame();
      expect(service.activeChallenge()).toBeNull();

      // Official daily run evaluates target comparison
      service.applyChallengeFromSearch(`?c=d.${todayKey}.20.3.4`);
      service.startDailyChallenge(date);
      expect(service.showChallengeBadge()).toBeTrue();
      const seq1 = [...service.getSequence()];
      const wrong1 = service.tiles().find(t => !seq1.includes(t.id))!;
      service.completeSequencePlayback();
      seq1.slice(0, seq1.length - 1).forEach(id => service.handlePlayerTileClick(id));
      service.handlePlayerTileClick(wrong1.id);
      expect(service.lastRunChallengeOutcome()).toEqual({
        status: "short",
        delta: 20,
        targetScore: 20,
      });

      // Unranked replay does not evaluate challenge comparison
      service.replayActiveDailyChallenge();
      const replaySeq = [...service.getSequence()];
      const replayWrong = service.tiles().find(t => !replaySeq.includes(t.id))!;
      service.completeSequencePlayback();
      replaySeq.slice(0, replaySeq.length - 1).forEach(id => service.handlePlayerTileClick(id));
      service.handlePlayerTileClick(replayWrong.id);
      expect(service.lastRunChallengeOutcome()).toBeNull();
    });
  });

  describe("PercentileService boundary integration", () => {
    it("submits ranked, official daily, and completed span-test runs while skipping unranked retries and practice", () => {
      const percentileService = TestBed.inject(PercentileService);
      const submitSpy = spyOn(percentileService, "submitCompletedRun");

      // 1. Ranked run submits
      service.setMode("classic");
      service.setSpeedPreset("speed");
      service.startGame();
      const seq1 = [...service.getSequence()];
      service.completeSequencePlayback();
      seq1.forEach(id => service.handlePlayerTileClick(id));
      service.advanceToNextRound();
      const seq2 = [...service.getSequence()];
      const wrong2 = service.tiles().find(t => !seq2.includes(t.id))!;
      service.completeSequencePlayback();
      seq2.slice(0, seq2.length - 1).forEach(id => service.handlePlayerTileClick(id));
      service.handlePlayerTileClick(wrong2.id);

      expect(submitSpy).toHaveBeenCalledTimes(1);
      expect(submitSpy.calls.mostRecent().args[0]).toEqual(
        jasmine.objectContaining({
          runKind: "ranked",
          mode: "classic",
          dateKeyOrAll: "all",
          score: 8, // round(6 * 1.25 Speed)
          level: 2,
          speedPreset: "speed",
          usedDecoys: false,
        })
      );
      expect(submitSpy.calls.mostRecent().args[0].elapsedMs).toBeGreaterThan(0);

      // 2. Unranked retryLevel does not submit
      service.retryLastLevel();
      const seqRetry = [...service.getSequence()];
      const wrongRetry = service.tiles().find(t => !seqRetry.includes(t.id))!;
      service.completeSequencePlayback();
      seqRetry.slice(0, seqRetry.length - 1).forEach(id => service.handlePlayerTileClick(id));
      service.handlePlayerTileClick(wrongRetry.id);
      expect(submitSpy).toHaveBeenCalledTimes(1);

      // 3. Practice does not submit
      service.setPracticeLevel(1);
      service.startPractice();
      const pSeq = [...service.getSequence()];
      const pWrong = service.tiles().find(t => !pSeq.includes(t.id))!;
      service.completeSequencePlayback();
      pSeq.slice(0, pSeq.length - 1).forEach(id => service.handlePlayerTileClick(id));
      service.handlePlayerTileClick(pWrong.id);
      expect(submitSpy).toHaveBeenCalledTimes(1);

      // 4. Official Daily Challenge submits; Daily Replay does not
      service.startDailyChallenge(new Date(2026, 11, 3, 12, 0));
      const dSeq = [...service.getSequence()];
      const dWrong = service.tiles().find(t => !dSeq.includes(t.id))!;
      service.completeSequencePlayback();
      dSeq.slice(0, dSeq.length - 1).forEach(id => service.handlePlayerTileClick(id));
      service.handlePlayerTileClick(dWrong.id);
      expect(submitSpy).toHaveBeenCalledTimes(2);
      expect(submitSpy.calls.mostRecent().args[0]).toEqual(
        jasmine.objectContaining({
          runKind: "daily",
          mode: "classic",
          dateKeyOrAll: "2026-12-03",
          score: 0,
          level: 1,
          speedPreset: "normal",
          usedDecoys: false,
        })
      );

      service.replayActiveDailyChallenge();
      const rSeq = [...service.getSequence()];
      const rWrong = service.tiles().find(t => !rSeq.includes(t.id))!;
      service.completeSequencePlayback();
      rSeq.slice(0, rSeq.length - 1).forEach(id => service.handlePlayerTileClick(id));
      service.handlePlayerTileClick(rWrong.id);
      expect(submitSpy).toHaveBeenCalledTimes(2);

      // 5. Completed 10-round Span Test submits
      service.startSpanTest();
      for (let i = 0; i < 10; i++) {
        const sSeq = [...service.getSequence()];
        service.completeSequencePlayback();
        sSeq.forEach(id => service.handlePlayerTileClick(id));
        if (i < 9) service.advanceToNextRound();
      }
      expect(submitSpy).toHaveBeenCalledTimes(3);
      expect(submitSpy.calls.mostRecent().args[0]).toEqual(
        jasmine.objectContaining({
          runKind: "span-test",
          mode: "strict",
          dateKeyOrAll: "all",
          score: 0,
          level: 10,
          speedPreset: "normal",
          usedDecoys: false,
        })
      );
      expect(submitSpy.calls.mostRecent().args[0].convergedSpan).toBeGreaterThanOrEqual(2);
    });
  });
});

