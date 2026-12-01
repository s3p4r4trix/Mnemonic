import {ChangeDetectionStrategy, Component, computed, inject} from '@angular/core';
import {MatButtonModule} from '@angular/material/button';
import {MatDialog, MatDialogModule} from '@angular/material/dialog';
import {GAME_MODES, GAME_MODE_CONFIGS, GameMode} from '../../models/game-mode.model';
import {BriefingTopicId} from '../../models/mode-briefing.model';
import {MAX_PRACTICE_LEVEL, MIN_PRACTICE_LEVEL} from '../../models/practice.model';
import {SPEED_PRESETS, SpeedPreset, SpeedPresetConfig} from '../../models/speed-preset.model';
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

  openRulesGuide(): void {
    const activeTopic: BriefingTopicId = this.gameService.isSpanTest()
      ? 'span-test'
      : this.gameService.isDailyChallenge()
        ? 'daily'
        : this.gameService.practiceEnabled()
          ? 'practice'
          : this.gameService.mode();
    this.#dialog.open(ModeBriefingDialogComponent, {
      data: {
        mode: 'guide',
        activeTopic,
      } satisfies ModeBriefingDialogData,
      panelClass: 'app-dialog-panel',
      maxWidth: 'min(92vw, 440px)',
      maxHeight: '92dvh',
    });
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
