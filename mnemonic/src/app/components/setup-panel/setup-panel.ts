import {ChangeDetectionStrategy, Component, computed, inject} from '@angular/core';
import {MatButtonModule} from '@angular/material/button';
import {MatDialog, MatDialogModule} from '@angular/material/dialog';
import {GAME_MODES, GAME_MODE_CONFIGS, GameMode} from '../../models/game-mode.model';
import {BriefingTopicId} from '../../models/mode-briefing.model';
import {MAX_PRACTICE_LEVEL, MIN_PRACTICE_LEVEL} from '../../models/practice.model';
import {SPEED_PRESET_CONFIGS, SPEED_PRESETS, SpeedPreset, SpeedPresetConfig} from '../../models/speed-preset.model';
import {DailyChallengeService} from '../../services/daily-challenge.service';
import {GameService} from '../../services/game.service';
import {ModeBriefingService} from '../../services/mode-briefing.service';
import {IconComponent} from '../icon/icon';
import {
  ModeBriefingDialogComponent,
  ModeBriefingDialogData,
} from '../mode-briefing-dialog/mode-briefing-dialog';

@Component({
  selector: 'app-setup-panel',
  imports: [IconComponent, MatButtonModule, MatDialogModule],
  templateUrl: './setup-panel.html',
  styleUrls: ['./setup-panel.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.is-practice-open]': 'gameService.practiceEnabled()',
    '[class.is-challenge-open]': 'challengeBanner() !== null',
  },
})
export class SetupPanelComponent {
  readonly gameService = inject(GameService);
  readonly dailyService = inject(DailyChallengeService);
  readonly #briefingService = inject(ModeBriefingService);
  readonly #dialog = inject(MatDialog);

  readonly modes = GAME_MODES;
  readonly speedPresets = SPEED_PRESETS;
  readonly minPracticeLevel = MIN_PRACTICE_LEVEL;
  readonly maxPracticeLevel = MAX_PRACTICE_LEVEL;

  readonly activeModeIndex = computed(() =>
    Math.max(0, this.modes.findIndex(m => m.id === this.gameService.mode()))
  );
  readonly activeSpeedIndex = computed(() =>
    Math.max(0, this.speedPresets.findIndex(p => p.id === this.gameService.speedPreset()))
  );
  readonly challengeBanner = computed(() => {
    if (this.gameService.gameState() !== 'idle') return null;
    const challenge = this.gameService.activeChallenge();
    if (!challenge) return null;

    if (challenge.kind === 'ranked') {
      const modeLabel = GAME_MODE_CONFIGS[challenge.mode].label;
      const speedLabel = SPEED_PRESET_CONFIGS[challenge.speed].label;
      const decoysSuffix = challenge.decoys ? ' · Decoys' : '';
      return {
        kind: 'ranked' as const,
        title: `Challenge: Beat ${challenge.score} pts`,
        meta: `${modeLabel} · ${speedLabel}${decoysSuffix} · Lvl ${challenge.level} · Span ${challenge.maxSpan}`,
        canPlayDaily: false,
      };
    }

    const todayKey = this.dailyService.todayKey();
    const isToday = challenge.date === todayKey;
    const officialToday = isToday ? this.dailyService.todayResult() : null;
    if (officialToday) {
      const delta = officialToday.score - challenge.score;
      const outcome =
        delta > 0
          ? `Beat by +${delta}`
          : delta === 0
            ? 'Tied'
            : `${Math.abs(delta)} pts short`;
      return {
        kind: 'daily' as const,
        title: `Daily Challenge: ${outcome}`,
        meta: `Your official ${officialToday.score} vs target ${challenge.score} pts (${challenge.date})`,
        canPlayDaily: false,
      };
    }

    return {
      kind: 'daily' as const,
      title: isToday
        ? `Daily Challenge: Beat ${challenge.score} pts`
        : `Daily ${challenge.date}: ${challenge.score} pts`,
      meta: isToday
        ? `${challenge.date} · Classic · Normal · Lvl ${challenge.level} · Span ${challenge.maxSpan}`
        : `Today is ${todayKey} · Target was ${challenge.score} pts (Lvl ${challenge.level})`,
      canPlayDaily: isToday,
    };
  });

  dismissChallenge(): void {
    this.gameService.clearActiveChallenge();
  }

  selectMode(mode: GameMode): void {
    this.gameService.setMode(mode);
  }

  selectSpeedPreset(preset: SpeedPreset): void {
    this.gameService.setSpeedPreset(preset);
  }

  speedHintMs(preset: SpeedPresetConfig): number {
    return GAME_MODE_CONFIGS[this.gameService.mode()].playback === 'simultaneous'
      ? preset.allLitMs
      : preset.tileLitMs;
  }

  togglePractice(): void {
    this.gameService.setPracticeEnabled(!this.gameService.practiceEnabled());
  }

  toggleDecoys(): void {
    this.gameService.setDecoysEnabled(!this.gameService.decoysEnabled());
  }

  stepPracticeLevel(delta: number): void {
    this.gameService.stepPracticeLevel(delta);
  }

  startPrimaryRun(): void {
    if (this.gameService.practiceEnabled()) {
      this.#runWithBriefing('practice', 'Start Practice', () => this.gameService.startPractice());
      return;
    }
    this.#runWithBriefing(this.gameService.mode(), 'Start Game', () => this.gameService.startGame());
  }

  startDailyChallenge(): void {
    this.#runWithBriefing('daily', 'Start Daily', () => this.gameService.startDailyChallenge());
  }

  startSpanTest(): void {
    this.#runWithBriefing('span-test', 'Start Span Test', () => this.gameService.startSpanTest());
  }

  retryLevel(): void {
    this.gameService.retryLastLevel();
  }

  #runWithBriefing(topic: BriefingTopicId, startLabel: string, onStart: () => void): void {
    if (this.#briefingService.isDismissed(topic)) {
      onStart();
      return;
    }
    const dialogRef = this.#dialog.open(ModeBriefingDialogComponent, {
      data: {
        mode: 'pre-run',
        topic,
        startLabel,
      } satisfies ModeBriefingDialogData,
      panelClass: 'app-dialog-panel',
      maxWidth: 'min(92vw, 440px)',
      maxHeight: '92dvh',
    });
    dialogRef.afterClosed().subscribe(confirmed => {
      if (confirmed) {
        onStart();
      }
    });
  }
}
