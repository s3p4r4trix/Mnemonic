import {computed, inject, Injectable, signal} from '@angular/core';
import {DailyDateKey, RoundOutcome} from '../models/daily.model';
import {GAME_MODE_CONFIGS, GameMode} from '../models/game-mode.model';
import {
  clampPracticeLevel,
  levelConfigFor,
  parsePracticeLevel,
  PRACTICE_LEVEL_STORAGE_KEY,
  PracticeOutcome,
  RunKind,
} from '../models/practice.model';
import {
  computePlaybackTimings,
  isSpeedPreset,
  SpeedPreset,
  speedScoreMultiplier,
} from '../models/speed-preset.model';
import {
  createInitialSpanTestProgress,
  SPAN_TEST_GRID_SIZE,
  SPAN_TEST_START_SPAN,
  SPAN_TEST_TOTAL_ROUNDS,
  SpanTestProgress,
  SpanTestRecord,
  SpanTestRound,
  stepSpanTest,
} from '../models/span-test.model';
import {TILE_FEATURE_IDS, TileFeatureId} from '../models/tile-feature.model';
import {Tile} from '../models/tile.model';
import {
  CHALLENGE_QUERY_PARAM,
  ChallengeComparison,
  ChallengeTarget,
  compareScoreToChallenge,
  parseChallengeFromSearch,
} from '../utils/challenge-link';
import {createSeededRng} from '../utils/daily-rng';
import {DailyChallengeService} from './daily-challenge.service';
import {HapticsService} from './haptics.service';
import {PercentileService} from './percentile.service';
import {SoundService} from './sound.service';
import {SpanTestService} from './span-test.service';
import {StatsService} from './stats.service';

export type GameState =
  | 'idle'
  | 'sequence'
  | 'input'
  | 'checking'
  | 'round-cleared'
  | 'span-missed'
  | 'practice-review'
  | 'over';

export interface PlaybackStep {
  readonly kind: 'target' | 'decoy';
  readonly tileId: number;
}

/**
 * Interleaves each decoy into a distinct interior target gap without adjacent or leading/trailing decoys.
 */
export function interleaveDecoys(
  sequence: readonly number[],
  decoys: readonly number[],
  rng: () => number = Math.random
): PlaybackStep[] {
  const gapCount = sequence.length - 1;
  if (decoys.length === 0 || gapCount <= 0) {
    return sequence.map(tileId => ({ kind: 'target', tileId }));
  }

  const availableGaps = Array.from({ length: gapCount }, (_, idx) => idx + 1);
  const decoySlots = Math.min(decoys.length, gapCount);
  const chosenGaps: number[] = [];

  for (let i = 0; i < decoySlots; i++) {
    const pick = Math.floor(rng() * availableGaps.length);
    chosenGaps.push(availableGaps.splice(pick, 1)[0]);
  }
  chosenGaps.sort((a, b) => a - b);

  const decoyByGap = new Map<number, number>();
  for (let i = 0; i < chosenGaps.length; i++) {
    decoyByGap.set(chosenGaps[i], decoys[i]);
  }

  const steps: PlaybackStep[] = [];
  for (let i = 0; i < sequence.length; i++) {
    const decoyId = decoyByGap.get(i);
    if (decoyId !== undefined) {
      steps.push({ kind: 'decoy', tileId: decoyId });
    }
    steps.push({ kind: 'target', tileId: sequence[i] });
  }
  return steps;
}

export const SPEED_PRESET_STORAGE_KEY = 'mnemonic:speed-preset';
export const DECOYS_STORAGE_KEY = 'mnemonic:decoys';
export const DECOYS_SCORE_MULTIPLIER = 1.5;
export const DECOYS_BONUS_PERCENT = Math.round((DECOYS_SCORE_MULTIPLIER - 1) * 100);
export const MAX_RECALL_MS_PER_TILE = 10_000;

/**
 * Returns the number of decoy tiles to include per round for a level.
 */
export function decoyCountForLevel(level: number): number {
  const safeLevel = Number.isFinite(level) ? Math.max(1, Math.floor(level)) : 1;
  if (safeLevel <= 2) return 1;
  if (safeLevel <= 5) return 2;
  return 3;
}

export function streakMultiplier(streak: number, maxMultiplier = 2): number {
  if (streak <= 1) return 1;
  return Math.min(maxMultiplier, 1 + 0.25 * (streak - 1));
}

@Injectable({
  providedIn: 'root',
})
export class GameService {
  readonly #dailyService = inject(DailyChallengeService);
  readonly #hapticsService = inject(HapticsService);
  readonly #percentileService = inject(PercentileService);
  readonly #soundService = inject(SoundService);
  readonly #spanTestService = inject(SpanTestService);
  readonly #statsService = inject(StatsService);

  // Game State
  mode = signal<GameMode>('classic');
  runKind = signal<RunKind>('ranked');
  readonly isDailyChallenge = computed(() => this.runKind() === 'daily');
  readonly isPractice = computed(() => this.runKind() === 'practice');
  readonly isSpanTest = computed(() => this.runKind() === 'span-test');
  activeDailyDateKey = signal<DailyDateKey | null>(null);
  readonly effectiveMode = computed<GameMode>(() =>
    this.isDailyChallenge() ? 'classic' : this.isSpanTest() ? 'strict' : this.mode()
  );
  readonly isDualFeature = computed(() => this.effectiveMode() === 'dual-feature');
  readonly activeFeature = signal<TileFeatureId>('circle');
  readonly modeConfig = computed(() => GAME_MODE_CONFIGS[this.effectiveMode()]);
  speedPreset = signal<SpeedPreset>(this.#loadSpeedPreset());
  runMode = signal<GameMode>('classic');
  runSpeedPreset = signal<SpeedPreset>(this.speedPreset());
  decoysEnabled = signal<boolean>(this.#loadDecoysEnabled());
  runUsedDecoys = signal<boolean>(false);
  activeChallenge = signal<ChallengeTarget | null>(null);
  lastRunChallengeOutcome = signal<ChallengeComparison | null>(null);
  readonly activeRunChallenge = computed<ChallengeTarget | null>(() => {
    const challenge = this.activeChallenge();
    if (!challenge || this.isUnrankedRetry()) return null;
    if (challenge.kind === 'ranked') {
      return this.runKind() === 'ranked' &&
        this.mode() === challenge.mode &&
        this.speedPreset() === challenge.speed &&
        this.decoysEnabled() === challenge.decoys
        ? challenge
        : null;
    }
    return this.isDailyChallenge() && this.activeDailyDateKey() === challenge.date
      ? challenge
      : null;
  });
  readonly showChallengeBadge = computed(
    () => this.gameState() !== 'idle' && this.activeRunChallenge() !== null
  );
  readonly decoysActive = computed(
    () => (this.runKind() === 'ranked' || this.runKind() === 'practice') && this.runUsedDecoys()
  );
  readonly showDecoysBadge = computed(() => this.decoysActive() && this.gameState() !== 'idle');
  practiceEnabled = signal<boolean>(false);
  practiceLevel = signal<number>(this.#loadPracticeLevel());
  practiceOutcome = signal<PracticeOutcome>(null);
  practiceRoundCount = signal<number>(0);
  readonly practiceLevelConfig = computed(() => levelConfigFor(this.practiceLevel()));
  readonly #spanTestProgress = signal<SpanTestProgress>(createInitialSpanTestProgress());
  readonly #pendingSpanTestProgress = signal<SpanTestProgress | null>(null);
  readonly spanTestRound = computed(() => this.#spanTestProgress().round);
  readonly spanTestTotalRounds = computed(() => this.#spanTestProgress().totalRounds);
  readonly spanTestCurrentSpan = computed(() => this.#spanTestProgress().currentSpan);
  readonly spanTestRounds = computed(() => this.#spanTestProgress().rounds);
  readonly nextSpanTestRound = computed(() => this.#pendingSpanTestProgress()?.round ?? null);
  readonly nextSpanTestSpan = computed(() => this.#pendingSpanTestProgress()?.currentSpan ?? null);
  spanTestStepHint = signal<string>('');
  lastSpanTestRound = signal<SpanTestRound | null>(null);
  lastSpanTestRecord = signal<SpanTestRecord | null>(null);
  lastSpanTestWasNewBest = signal<boolean>(false);
  currentLevel = signal(1);
  /** Speed preset that drives playback and scoring (Daily Challenge and Span Test always use Normal). */
  readonly effectiveSpeedPreset = computed<SpeedPreset>(() =>
    this.isDailyChallenge() || this.isSpanTest() ? 'normal' : this.speedPreset()
  );
  readonly playbackTimings = computed(() => computePlaybackTimings(this.effectiveSpeedPreset()));
  readonly speedMultiplier = computed(() => speedScoreMultiplier(this.effectiveSpeedPreset()));
  correctlyClickedTilesInSequence = signal(0);
  correctlyClickedTilesNotInSequence = signal(0);
  score = signal(0);
  gameState = signal<GameState>('idle');
  readonly isReviewState = computed(
    () =>
      this.gameState() === 'over' ||
      this.gameState() === 'practice-review' ||
      this.gameState() === 'span-missed'
  );
  readonly showPracticeHud = computed(
    () => this.isPractice() || (this.gameState() === 'idle' && this.practiceEnabled())
  );
  readonly displayLevel = computed(() =>
    this.gameState() === 'idle' && this.practiceEnabled() ? this.practiceLevel() : this.currentLevel()
  );
  readonly displayGridSize = computed(() =>
    this.gameState() === 'idle' && this.practiceEnabled()
      ? this.practiceLevelConfig().gridSize
      : this.gridSize()
  );
  readonly displayTargetTiles = computed(() =>
    this.gameState() === 'idle' && this.practiceEnabled()
      ? this.practiceLevelConfig().sequenceLength
      : this.numTilesToLight()
  );
  selectedCount = signal(0);

  // Streak & Run Stats
  streak = signal(0);
  bestRunStreak = signal(0);
  maxClearedSpan = signal(0);
  isUnrankedRetry = signal(false);
  replaysRemaining = signal(0);
  usedReplay = signal(false);
  isReplayingSequence = signal(false);
  readonly showReplayAction = computed(
    () =>
      this.runKind() === 'ranked' &&
      !this.isUnrankedRetry() &&
      this.gameState() !== 'idle' &&
      this.gameState() !== 'over'
  );
  readonly canUseReplay = computed(
    () =>
      this.showReplayAction() &&
      this.gameState() === 'input' &&
      this.selectedCount() === 0 &&
      this.replaysRemaining() > 0
  );
  lastRoundPoints = signal(0);
  lastRoundMultiplier = signal(1);
  lastRoundUsedDecoys = signal(false);
  lastRoundSpeedMultiplier = signal(1);
  /** Bonus breakdown for the last cleared round, e.g. "(1.5x streak · +50% decoys · x1.25 speed)". */
  readonly lastRoundBonusDetail = computed(() => {
    const parts: string[] = [];
    if (this.lastRoundMultiplier() > 1) parts.push(`${this.lastRoundMultiplier()}x streak`);
    if (this.lastRoundUsedDecoys()) parts.push(`+${DECOYS_BONUS_PERCENT}% decoys`);
    if (this.lastRoundSpeedMultiplier() !== 1) parts.push(`x${this.lastRoundSpeedMultiplier()} speed`);
    return parts.length > 0 ? `(${parts.join(' \u00b7 ')})` : '';
  });
  lastRunWasNewBest = signal(false);
  lastRunRecallMsPerTile = signal<number | null>(null);
  roundOutcomes = signal<readonly RoundOutcome[]>([]);
  currentMultiplier = computed(() =>
    streakMultiplier(this.streak(), this.modeConfig().maxStreakMultiplier)
  );

  // Grid Configuration
  gridSize = signal(3); // Initial grid size (3x3)
  tiles = signal<Tile[]>([]);
  numTilesToLight = signal(3); // Initial number of tiles to light

  // Sequence and Player Input
  #sequence: number[] = [];
  #sequenceFeatures: TileFeatureId[] = [];
  #decoys: number[] = [];
  #playbackSteps: PlaybackStep[] = [];
  #playerInput: number[] = [];
  #playerInputFeatures: TileFeatureId[] = [];
  #rng: () => number = Math.random;
  #runStartedAt: number | null = null;
  #roundInputStartedAt: number | null = null;
  #runClearedRecallMs = 0;
  #runClearedTiles = 0;

  constructor() {
    this.initializeGrid();
  }

  initializeGrid(): void {
    const size = this.gridSize();
    const newTiles: Tile[] = [];
    for (let i = 0; i < size * size; i++) {
      newTiles.push(this.#createDefaultTile(i));
    }
    this.tiles.set(newTiles);
    this.#playerInput = [];
    this.#playerInputFeatures = [];
    this.selectedCount.set(0);
  }

  selectFeature(feature: TileFeatureId): void {
    this.activeFeature.set(feature);
  }

  setMode(mode: GameMode): void {
    const active = this.activeChallenge();
    if (active && (active.kind !== 'ranked' || active.mode !== mode)) {
      this.clearActiveChallenge();
    }
    this.mode.set(mode);
    this.runMode.set(mode);
    this.#statsService.activeMode.set(mode);
    this.runKind.set('ranked');
    this.activeDailyDateKey.set(null);
    this.practiceOutcome.set(null);
    this.practiceRoundCount.set(0);
    this.#rng = Math.random;
    this.#resetRunState();
    this.gameState.set('idle');
  }

  setSpeedPreset(preset: SpeedPreset): void {
    const active = this.activeChallenge();
    if (active && (active.kind !== 'ranked' || active.speed !== preset)) {
      this.clearActiveChallenge();
    }
    this.speedPreset.set(preset);
    if (this.gameState() === 'idle') {
      this.runSpeedPreset.set(preset);
    }
    this.#saveStorageItem(SPEED_PRESET_STORAGE_KEY, preset);
  }

  setDecoysEnabled(enabled: boolean): void {
    const active = this.activeChallenge();
    if (active && (active.kind !== 'ranked' || active.decoys !== enabled)) {
      this.clearActiveChallenge();
    }
    this.decoysEnabled.set(enabled);
    this.#saveStorageItem(DECOYS_STORAGE_KEY, String(enabled));
  }

  setPracticeEnabled(enabled: boolean): void {
    if (enabled && this.activeChallenge()) {
      this.clearActiveChallenge();
    }
    this.practiceEnabled.set(enabled);
  }

  applyChallengeFromSearch(search: string): ChallengeTarget | null {
    const target = parseChallengeFromSearch(search);
    if (!target) return null;

    this.lastRunChallengeOutcome.set(null);
    this.practiceEnabled.set(false);
    if (target.kind === 'ranked') {
      this.mode.set(target.mode);
      this.runMode.set(target.mode);
      this.#statsService.activeMode.set(target.mode);
      this.speedPreset.set(target.speed);
      this.runSpeedPreset.set(target.speed);
      this.decoysEnabled.set(target.decoys);
    }
    this.activeChallenge.set(target);
    return target;
  }

  clearActiveChallenge(): void {
    this.activeChallenge.set(null);
    try {
      if (typeof window === 'undefined' || !window.location?.search) return;
      const url = new URL(window.location.href);
      if (!url.searchParams.has(CHALLENGE_QUERY_PARAM)) return;
      url.searchParams.delete(CHALLENGE_QUERY_PARAM);
      window.history?.replaceState?.(null, '', url.toString());
    } catch {
      // Ignore history API errors
    }
  }

  setPracticeLevel(level: number): void {
    const clamped = clampPracticeLevel(level);
    this.practiceLevel.set(clamped);
    this.#saveStorageItem(PRACTICE_LEVEL_STORAGE_KEY, String(clamped));
  }

  stepPracticeLevel(delta: number): void {
    this.setPracticeLevel(this.practiceLevel() + delta);
  }

  startGame(): void {
    if (this.activeChallenge()?.kind === 'daily') {
      this.clearActiveChallenge();
    }
    this.runKind.set('ranked');
    this.activeDailyDateKey.set(null);
    this.#rng = Math.random;
    this.#resetRunState();
    this.runMode.set(this.mode());
    this.runSpeedPreset.set(this.speedPreset());
    this.#runStartedAt = Date.now();
    this.runUsedDecoys.set(this.decoysEnabled());
    this.replaysRemaining.set(1);
    this.nextRound();
  }

  startPractice(): void {
    this.clearActiveChallenge();
    this.#resetRunState();
    this.runKind.set('practice');
    this.activeDailyDateKey.set(null);
    this.#rng = Math.random;
    this.practiceEnabled.set(true);
    this.practiceOutcome.set(null);
    this.practiceRoundCount.set(1);
    const cfg = this.practiceLevelConfig();
    this.currentLevel.set(cfg.level);
    this.gridSize.set(cfg.gridSize);
    this.numTilesToLight.set(cfg.sequenceLength);
    this.initializeGrid();
    this.runUsedDecoys.set(this.decoysEnabled());
    this.nextRound();
  }

  practiceSameLevel(): void {
    if (!this.isPractice() || this.gameState() !== 'practice-review') return;
    this.practiceRoundCount.update(c => c + 1);
    this.practiceOutcome.set(null);
    this.nextRound();
  }

  endPractice(): void {
    if (!this.isPractice()) return;
    this.practiceEnabled.set(true);
    this.runKind.set('ranked');
    this.activeDailyDateKey.set(null);
    this.practiceOutcome.set(null);
    this.practiceRoundCount.set(0);
    this.#resetRunState();
    this.gameState.set('idle');
  }

  startSpanTest(): void {
    this.clearActiveChallenge();
    this.#resetRunState(SPAN_TEST_GRID_SIZE, SPAN_TEST_START_SPAN);
    this.runKind.set('span-test');
    this.activeDailyDateKey.set(null);
    this.#rng = Math.random;
    this.#runStartedAt = Date.now();
    this.nextRound();
  }

  endSpanTest(): void {
    if (!this.isSpanTest()) return;
    this.runKind.set('ranked');
    this.activeDailyDateKey.set(null);
    this.#resetRunState();
    this.gameState.set('idle');
  }

  startDailyChallenge(now?: Date): void {
    const dateKey = this.#dailyService.refreshToday(now);
    this.#beginDailyRun(dateKey);
  }

  replayActiveDailyChallenge(): void {
    const dateKey = this.activeDailyDateKey() ?? this.#dailyService.refreshToday();
    this.#beginDailyRun(dateKey);
  }

  #beginDailyRun(dateKey: DailyDateKey): void {
    if (this.activeChallenge()?.kind === 'ranked') {
      this.clearActiveChallenge();
    }
    this.#resetRunState();
    this.runKind.set('daily');
    this.activeDailyDateKey.set(dateKey);
    this.isUnrankedRetry.set(Boolean(this.#dailyService.history()[dateKey]));
    this.#rng = createSeededRng(dateKey);
    this.#runStartedAt = Date.now();
    this.nextRound();
  }

  #resetRunState(initialGridSize = 3, initialNumTiles = 3): void {
    this.currentLevel.set(1);
    this.correctlyClickedTilesInSequence.set(0);
    this.correctlyClickedTilesNotInSequence.set(0);
    this.numTilesToLight.set(initialNumTiles);
    this.gridSize.set(initialGridSize);
    this.score.set(0);
    this.streak.set(0);
    this.bestRunStreak.set(0);
    this.maxClearedSpan.set(0);
    this.isUnrankedRetry.set(false);
    this.replaysRemaining.set(0);
    this.usedReplay.set(false);
    this.isReplayingSequence.set(false);
    this.runUsedDecoys.set(false);
    this.lastRoundPoints.set(0);
    this.lastRoundMultiplier.set(1);
    this.lastRoundUsedDecoys.set(false);
    this.lastRoundSpeedMultiplier.set(1);
    this.lastRunWasNewBest.set(false);
    this.lastRunChallengeOutcome.set(null);
    this.lastRunRecallMsPerTile.set(null);
    this.roundOutcomes.set([]);
    this.practiceOutcome.set(null);
    this.practiceRoundCount.set(0);
    this.#spanTestProgress.set(createInitialSpanTestProgress());
    this.#pendingSpanTestProgress.set(null);
    this.spanTestStepHint.set('');
    this.lastSpanTestRound.set(null);
    this.lastSpanTestRecord.set(null);
    this.lastSpanTestWasNewBest.set(false);
    this.#sequence = [];
    this.#sequenceFeatures = [];
    this.#decoys = [];
    this.#playbackSteps = [];
    this.activeFeature.set('circle');
    this.#runStartedAt = null;
    this.#roundInputStartedAt = null;
    this.#runClearedRecallMs = 0;
    this.#runClearedTiles = 0;
    this.#percentileService.clearLastRunResult();
    this.initializeGrid();
  }

  retryLastLevel(): void {
    if (this.isDailyChallenge() || this.isPractice() || this.isSpanTest()) return;
    this.#playerInput = []; // Clear previous input
    this.#playerInputFeatures = [];
    this.activeFeature.set('circle');
    this.selectedCount.set(0);
    this.isUnrankedRetry.set(true);
    this.runUsedDecoys.set(this.decoysEnabled());
    this.replaysRemaining.set(0);
    this.isReplayingSequence.set(false);
    this.streak.set(0);
    this.lastRoundPoints.set(0);
    this.lastRoundMultiplier.set(1);
    this.lastRoundUsedDecoys.set(false);
    this.lastRoundSpeedMultiplier.set(1);
    this.lastRunWasNewBest.set(false);
    this.lastRunChallengeOutcome.set(null);
    this.lastRunRecallMsPerTile.set(null);
    this.#runStartedAt = null;
    this.#roundInputStartedAt = null;
    this.#runClearedRecallMs = 0;
    this.#runClearedTiles = 0;
    this.#percentileService.clearLastRunResult();
    // Ensure tiles are reset visually (no selections, no final state colors)
    // but maintain the current grid size and level parameters.
    this.tiles.update(tiles => tiles.map(t => this.#createDefaultTile(t.id)));
    // The score is maintained from the point of failure.
    // currentLevel, numTilesToLight, and gridSize are already set to what they were for the failed level.
    this.#generateSequence(); // Generate a new sequence for the same level settings
    this.gameState.set('sequence');
  }

  nextRound(): void {
    this.#playerInput = [];
    this.#playerInputFeatures = [];
    this.activeFeature.set('circle');
    this.selectedCount.set(0);
    this.isReplayingSequence.set(false);
    this.#roundInputStartedAt = null;
    this.tiles.update(tiles => tiles.map(t => this.#createDefaultTile(t.id)));
    this.#generateSequence();
    // Logic to display a sequence will be handled by components observing state
    this.gameState.set('sequence');
  }

  /**
   * Replays the current sequence once per ranked run before any tile tap, resetting streak to 0.
   */
  replaySequence(): boolean {
    if (!this.canUseReplay()) return false;
    this.replaysRemaining.set(0);
    this.usedReplay.set(true);
    this.isReplayingSequence.set(true);
    this.streak.set(0);
    this.#roundInputStartedAt = null;
    this.clearLitTiles();
    this.clearDecoyTiles();
    this.gameState.set('sequence');
    return true;
  }

  advanceToNextRound(): void {
    if (this.isSpanTest()) {
      if (this.gameState() !== 'round-cleared' && this.gameState() !== 'span-missed') return;
      const nextProgress = this.#pendingSpanTestProgress();
      if (!nextProgress) return;
      this.#pendingSpanTestProgress.set(null);
      this.#spanTestProgress.set(nextProgress);
      this.gridSize.set(SPAN_TEST_GRID_SIZE);
      this.numTilesToLight.set(nextProgress.currentSpan);
      this.initializeGrid();
      this.nextRound();
      return;
    }

    if (this.gameState() !== 'round-cleared') return;

    const nextCfg = levelConfigFor(this.currentLevel() + 1);
    this.currentLevel.set(nextCfg.level);
    this.numTilesToLight.set(nextCfg.sequenceLength);
    this.gridSize.set(nextCfg.gridSize);
    this.initializeGrid();
    this.nextRound();
  }

  setLitTiles(tileIds: ReadonlyArray<number>): void {
    const litSet = new Set(tileIds);
    const featureByTileId = new Map<number, TileFeatureId>();
    if (this.isDualFeature()) {
      for (let i = 0; i < this.#sequence.length; i++) {
        const feature = this.#sequenceFeatures[i];
        if (feature !== undefined) {
          featureByTileId.set(this.#sequence[i], feature);
        }
      }
    }
    this.tiles.update(tiles =>
      tiles.map(t => ({
        ...t,
        lit: litSet.has(t.id),
        feature: litSet.has(t.id) ? featureByTileId.get(t.id) : undefined,
      }))
    );
  }

  clearLitTiles(): void {
    this.tiles.update(tiles =>
      tiles.map(t => (t.lit || t.feature !== undefined ? { ...t, lit: false, feature: undefined } : t))
    );
  }

  setDecoyTiles(tileIds: ReadonlyArray<number>): void {
    const decoySet = new Set(tileIds);
    this.tiles.update(tiles =>
      tiles.map(t => ({ ...t, decoy: decoySet.has(t.id) }))
    );
  }

  clearDecoyTiles(): void {
    this.tiles.update(tiles => tiles.map(t => (t.decoy ? { ...t, decoy: false } : t)));
  }

  completeSequencePlayback(): void {
    if (this.gameState() === 'sequence') {
      this.clearLitTiles();
      this.clearDecoyTiles();
      this.isReplayingSequence.set(false);
      this.#roundInputStartedAt = Date.now();
      this.gameState.set('input');
    }
  }

  #createDefaultTile(id: number): Tile {
    return {
      id,
      lit: false,
      decoy: false,
      feature: undefined,
      selectedByPlayer: false,
      selectedFeature: undefined,
      isCorrectAndClicked: false,
      isCorrectAndNotClicked: false,
      isIncorrectAndClicked: false,
      isFeatureMismatch: false,
      sequenceOrder: undefined,
    };
  }

  #generateSequence(): void {
    const availableTiles = this.tiles().map(t => t.id);
    this.#sequence = [];
    this.#sequenceFeatures = [];
    this.#decoys = [];
    this.#playbackSteps = [];
    const numToLight = this.numTilesToLight();

    for (let i = 0; i < numToLight; i++) {
      if (availableTiles.length === 0) break;
      const randomIndex = Math.floor(this.#rng() * availableTiles.length);
      this.#sequence.push(availableTiles.splice(randomIndex, 1)[0]);
    }

    if (this.isDualFeature()) {
      for (let i = 0; i < this.#sequence.length; i++) {
        const featureIdx = Math.floor(this.#rng() * TILE_FEATURE_IDS.length);
        this.#sequenceFeatures.push(TILE_FEATURE_IDS[featureIdx]);
      }
      if (
        this.#sequence.length >= 2 &&
        this.#sequenceFeatures.every(f => f === this.#sequenceFeatures[0])
      ) {
        const changeIdx = Math.floor(this.#rng() * this.#sequenceFeatures.length);
        const current = this.#sequenceFeatures[changeIdx];
        const alternatives = TILE_FEATURE_IDS.filter(f => f !== current);
        const altIdx = Math.floor(this.#rng() * alternatives.length);
        this.#sequenceFeatures[changeIdx] = alternatives[altIdx];
      }
    }

    if (this.decoysActive()) {
      const decoyCount = Math.min(decoyCountForLevel(this.currentLevel()), availableTiles.length);
      for (let i = 0; i < decoyCount; i++) {
        const randomIndex = Math.floor(this.#rng() * availableTiles.length);
        this.#decoys.push(availableTiles.splice(randomIndex, 1)[0]);
      }
    }

    this.#playbackSteps = interleaveDecoys(this.#sequence, this.#decoys, this.#rng);
  }

  #expectedSequence(): readonly number[] {
    return this.effectiveMode() === "reverse" ? [...this.#sequence].reverse() : this.#sequence;
  }

  handlePlayerTileClick(tileId: number): void {
    if (this.gameState() !== "input") return;

    if (this.#playerInput.includes(tileId)) {
      // Already selected - do nothing
      return;
    }
    const tapIndex = this.#playerInput.length;
    const isDual = this.isDualFeature();
    const chosenFeature = isDual ? this.activeFeature() : undefined;
    this.#playerInput.push(tileId);
    if (isDual && chosenFeature !== undefined) {
      this.#playerInputFeatures.push(chosenFeature);
    }
    this.selectedCount.set(this.#playerInput.length);
    this.tiles.update(tiles =>
      tiles.map(t =>
        t.id === tileId
          ? {
              ...t,
              selectedByPlayer: true,
              selectedFeature: isDual ? chosenFeature : undefined,
            }
          : t
      )
    );
    this.#soundService.playStepTone(tapIndex, "input");

    if (this.effectiveMode() === "strict") {
      const expected = this.#expectedSequence();
      if (tileId !== expected[tapIndex]) {
        this.gameState.set("checking");
        this.#finishGameOver();
        return;
      }
      if (this.#playerInput.length === expected.length) {
        this.gameState.set("checking");
        this.#finishRoundCleared(expected.length, 0, true);
        return;
      }
      this.#hapticsService.playTap();
      return;
    }

    // Check if player has made enough selections
    if (this.#playerInput.length === this.#sequence.length) {
      this.#checkRound();
      return;
    }

    this.#hapticsService.playTap();
  }

  #checkRound(): void {
    this.gameState.set("checking");
    const expected = this.#expectedSequence();

    if (!this.modeConfig().orderMatters) {
      const expectedSet = new Set(expected);
      const correctCount = this.#playerInput.filter(id => expectedSet.has(id)).length;
      if (correctCount === expected.length) {
        this.#finishRoundCleared(0, correctCount, true);
      } else {
        this.#finishGameOver();
      }
      return;
    }

    if (this.isDualFeature()) {
      let inSequenceCount = 0;
      let notInSequenceCount = 0;
      let hasMismatch = false;

      for (let i = 0; i < this.#playerInput.length; i++) {
        const tileId = this.#playerInput[i];
        const tappedFeature = this.#playerInputFeatures[i];
        const seqIdx = expected.indexOf(tileId);
        if (seqIdx === -1 || tappedFeature !== this.#sequenceFeatures[seqIdx]) {
          hasMismatch = true;
          break;
        }
        if (seqIdx === i) {
          inSequenceCount++;
        } else {
          notInSequenceCount++;
        }
      }

      if (!hasMismatch && inSequenceCount + notInSequenceCount === expected.length) {
        this.#finishRoundCleared(
          inSequenceCount,
          notInSequenceCount,
          inSequenceCount === expected.length
        );
      } else {
        this.#finishGameOver();
      }
      return;
    }

    let inSequenceCount = 0;
    let notInSequenceCount = 0;

    for (let i = 0; i < this.#playerInput.length; i++) {
      const tileId = this.#playerInput[i];
      if (expected.includes(tileId)) {
        if (expected[i] === tileId) {
          inSequenceCount++;
        } else {
          notInSequenceCount++;
        }
      }
    }

    if (inSequenceCount + notInSequenceCount === expected.length) {
      this.#finishRoundCleared(inSequenceCount, notInSequenceCount, inSequenceCount === expected.length);
    } else {
      this.#finishGameOver();
    }
  }

  #finishRoundCleared(
    inSequenceCount: number,
    notInSequenceCount: number,
    isPerfect: boolean
  ): void {
    if (this.isSpanTest()) {
      this.#handleSpanTestRoundOutcome(true);
      return;
    }

    if (this.#roundInputStartedAt !== null && this.#sequence.length > 0) {
      const rawElapsed = Math.max(1, Date.now() - this.#roundInputStartedAt);
      const cappedElapsed = Math.min(rawElapsed, this.#sequence.length * MAX_RECALL_MS_PER_TILE);
      this.#runClearedRecallMs += cappedElapsed;
      this.#runClearedTiles += this.#sequence.length;
      this.lastRunRecallMsPerTile.set(
        Math.max(1, Math.round(this.#runClearedRecallMs / this.#runClearedTiles))
      );
    }
    this.#roundInputStartedAt = null;

    const { inSequencePoints, maxStreakMultiplier } = this.modeConfig();
    const nextStreak = isPerfect ? this.streak() + 1 : 0;
    const multiplier = isPerfect ? streakMultiplier(nextStreak, maxStreakMultiplier) : 1;
    const usedDecoys = this.decoysActive();
    const decoyMultiplier = usedDecoys ? DECOYS_SCORE_MULTIPLIER : 1;
    const speedMultiplier = this.speedMultiplier();
    const basePoints = inSequenceCount * inSequencePoints + notInSequenceCount;
    const roundPoints = Math.round(basePoints * multiplier * decoyMultiplier * speedMultiplier);

    this.streak.set(nextStreak);
    if (nextStreak > this.bestRunStreak()) {
      this.bestRunStreak.set(nextStreak);
    }
    this.maxClearedSpan.set(Math.max(this.maxClearedSpan(), this.#sequence.length));
    this.lastRoundPoints.set(roundPoints);
    this.lastRoundMultiplier.set(multiplier);
    this.lastRoundUsedDecoys.set(usedDecoys);
    this.lastRoundSpeedMultiplier.set(speedMultiplier);

    this.correctlyClickedTilesInSequence.update(s => s + inSequenceCount);
    this.correctlyClickedTilesNotInSequence.update(s => s + notInSequenceCount);
    this.score.update(s => s + roundPoints);
    this.roundOutcomes.update(outcomes => [
      ...outcomes,
      isPerfect ? 'perfect' : 'partial',
    ]);
    this.#soundService.playRoundCleared(nextStreak);
    this.#hapticsService.playRoundCleared();

    if (this.isPractice()) {
      this.#applyReviewTiles();
      this.practiceOutcome.set('cleared');
      this.gameState.set('practice-review');
      return;
    }

    this.gameState.set('round-cleared');
  }

  #finishGameOver(): void {
    if (this.isSpanTest()) {
      this.#handleSpanTestRoundOutcome(false);
      return;
    }

    this.#roundInputStartedAt = null;
    this.streak.set(0);
    this.lastRoundPoints.set(0);
    this.lastRoundMultiplier.set(1);
    this.lastRoundUsedDecoys.set(false);
    this.lastRoundSpeedMultiplier.set(1);
    this.roundOutcomes.update(outcomes => [...outcomes, 'fail']);

    this.#applyReviewTiles();

    if (this.isPractice()) {
      this.lastRunWasNewBest.set(false);
      this.practiceOutcome.set('missed');
      this.#soundService.playGameOver();
      this.#hapticsService.playError();
      this.gameState.set('practice-review');
      return;
    }

    const elapsedMs = this.#consumeRunElapsedMs();
    if (this.isDailyChallenge()) {
      const dailyDate = this.activeDailyDateKey();
      if (!this.isUnrankedRetry() && dailyDate) {
        this.#dailyService.recordRun({
          date: dailyDate,
          score: this.score(),
          level: this.currentLevel(),
          maxSpan: this.maxClearedSpan(),
          bestStreak: this.bestRunStreak(),
          inSequenceTiles: this.correctlyClickedTilesInSequence(),
          outOfSequenceTiles: this.correctlyClickedTilesNotInSequence(),
          roundOutcomes: this.roundOutcomes(),
        });
        this.#percentileService.submitCompletedRun({
          runKind: 'daily',
          mode: 'classic',
          dateKeyOrAll: dailyDate,
          score: this.score(),
          level: this.currentLevel(),
          speedPreset: 'normal',
          usedDecoys: false,
          elapsedMs,
        });
      }
      this.lastRunWasNewBest.set(false);
    } else if (!this.isUnrankedRetry()) {
      const { isNewBestScore } = this.#statsService.recordRun(
        {
          score: this.score(),
          level: this.currentLevel(),
          maxSpan: this.maxClearedSpan(),
          bestStreak: this.bestRunStreak(),
          inSequenceTiles: this.correctlyClickedTilesInSequence(),
          outOfSequenceTiles: this.correctlyClickedTilesNotInSequence(),
          usedReplay: this.usedReplay(),
          usedDecoys: this.runUsedDecoys(),
          recallMsPerTile: this.lastRunRecallMsPerTile(),
        },
        this.mode()
      );
      this.lastRunWasNewBest.set(isNewBestScore);
      this.#percentileService.submitCompletedRun({
        runKind: 'ranked',
        mode: this.mode(),
        dateKeyOrAll: 'all',
        score: this.score(),
        level: this.currentLevel(),
        speedPreset: this.speedPreset(),
        usedDecoys: this.runUsedDecoys(),
        elapsedMs,
      });
    } else {
      this.lastRunWasNewBest.set(false);
    }

    const challengeTarget = this.activeRunChallenge();
    this.lastRunChallengeOutcome.set(
      challengeTarget ? compareScoreToChallenge(this.score(), challengeTarget) : null
    );

    this.#soundService.playGameOver();
    this.#hapticsService.playError();
    this.gameState.set('over');
  }

  #handleSpanTestRoundOutcome(passed: boolean): void {
    this.#roundInputStartedAt = null;
    const result = stepSpanTest(this.#spanTestProgress(), passed);
    this.lastSpanTestRound.set(result.recordedRound);
    this.spanTestStepHint.set(result.stepHint);

    if (result.isComplete) {
      this.#pendingSpanTestProgress.set(null);
      this.#spanTestProgress.set({
        ...result.nextProgress,
        round: SPAN_TEST_TOTAL_ROUNDS,
        currentSpan: result.recordedRound.span,
      });
      this.#applyReviewTiles();
      const { record, isNewBestSpan } = this.#spanTestService.recordTest(
        result.nextProgress.rounds
      );
      this.lastSpanTestRecord.set(record);
      this.lastSpanTestWasNewBest.set(isNewBestSpan);
      this.#percentileService.submitCompletedRun({
        runKind: 'span-test',
        mode: 'strict',
        dateKeyOrAll: 'all',
        score: 0,
        level: record.totalRounds,
        convergedSpan: record.convergedSpan,
        speedPreset: 'normal',
        usedDecoys: false,
        elapsedMs: this.#consumeRunElapsedMs(),
      });
      if (passed) {
        this.#soundService.playRoundCleared(1);
        this.#hapticsService.playRoundCleared();
      } else {
        this.#soundService.playGameOver();
        this.#hapticsService.playError();
      }
      this.gameState.set('over');
      return;
    }

    this.#applyReviewTiles();
    this.#pendingSpanTestProgress.set(result.nextProgress);
    if (passed) {
      this.#soundService.playRoundCleared(1);
      this.#hapticsService.playRoundCleared();
      this.gameState.set('round-cleared');
    } else {
      this.#soundService.playGameOver();
      this.#hapticsService.playError();
      this.gameState.set('span-missed');
    }
  }

  #applyReviewTiles(): void {
    const expected = this.#expectedSequence();
    const playerInput = this.#playerInput;
    const isDual = this.isDualFeature();
    this.tiles.update(tiles =>
      tiles.map(tile => {
        const seqIndex = expected.indexOf(tile.id);
        const isInSequence = seqIndex !== -1;
        const playerIndex = playerInput.indexOf(tile.id);
        const isClickedByPlayer = playerIndex !== -1;

        if (isDual) {
          const expectedFeature = isInSequence ? this.#sequenceFeatures[seqIndex] : undefined;
          const tappedFeature = isClickedByPlayer ? this.#playerInputFeatures[playerIndex] : undefined;
          const featureMatched = isInSequence && isClickedByPlayer && tappedFeature === expectedFeature;
          const isFeatureMismatch = isInSequence && isClickedByPlayer && tappedFeature !== expectedFeature;
          return {
            ...tile,
            feature: expectedFeature,
            selectedFeature: tappedFeature,
            isCorrectAndClicked: featureMatched,
            isCorrectAndNotClicked: isInSequence && !isClickedByPlayer,
            isIncorrectAndClicked: isClickedByPlayer && (!isInSequence || isFeatureMismatch),
            isFeatureMismatch,
            sequenceOrder: isInSequence ? seqIndex + 1 : undefined,
          };
        }

        return {
          ...tile,
          feature: undefined,
          selectedFeature: undefined,
          isCorrectAndClicked: isInSequence && isClickedByPlayer,
          isCorrectAndNotClicked: isInSequence && !isClickedByPlayer,
          isIncorrectAndClicked: !isInSequence && isClickedByPlayer,
          isFeatureMismatch: false,
          sequenceOrder: isInSequence ? seqIndex + 1 : undefined,
        };
      })
    );
  }

  // Method to get the current sequence (e.g., for the grid component to light up tiles)
  getSequence(): ReadonlyArray<number> {
    return this.#sequence;
  }

  getSequenceFeatures(): readonly TileFeatureId[] {
    return this.#sequenceFeatures;
  }

  getDecoys(): ReadonlyArray<number> {
    return this.#decoys;
  }

  getPlaybackSteps(): readonly PlaybackStep[] {
    return this.#playbackSteps;
  }

  #consumeRunElapsedMs(): number {
    const started = this.#runStartedAt;
    this.#runStartedAt = null;
    return started === null ? 1 : Math.max(1, Date.now() - started);
  }

  #loadSpeedPreset(): SpeedPreset {
    const raw = this.#readStorageItem(SPEED_PRESET_STORAGE_KEY);
    return isSpeedPreset(raw) ? raw : 'normal';
  }

  #loadDecoysEnabled(): boolean {
    return this.#readStorageItem(DECOYS_STORAGE_KEY) === 'true';
  }

  #loadPracticeLevel(): number {
    return parsePracticeLevel(this.#readStorageItem(PRACTICE_LEVEL_STORAGE_KEY));
  }

  #readStorageItem(key: string): string | null {
    try {
      return typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
    } catch {
      return null;
    }
  }

  #saveStorageItem(key: string, value: string): void {
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(key, value);
      }
    } catch {
      // Ignore storage quota or privacy mode errors
    }
  }
}
