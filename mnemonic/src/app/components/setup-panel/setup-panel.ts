import {ChangeDetectionStrategy, Component, computed, inject} from '@angular/core';
import {MatButtonModule} from '@angular/material/button';
import {GAME_MODES, GAME_MODE_CONFIGS, GameMode} from '../../models/game-mode.model';
import {MAX_PRACTICE_LEVEL, MIN_PRACTICE_LEVEL} from '../../models/practice.model';
import {SPEED_PRESETS, SpeedPreset, SpeedPresetConfig} from '../../models/speed-preset.model';
import {DailyChallengeService} from '../../services/daily-challenge.service';
import {GameService} from '../../services/game.service';
import {IconComponent} from '../icon/icon';

@Component({
  selector: 'app-setup-panel',
  imports: [IconComponent, MatButtonModule],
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

  stepPracticeLevel(delta: number): void {
    this.gameService.stepPracticeLevel(delta);
  }

  startPrimaryRun(): void {
    if (this.gameService.practiceEnabled()) {
      this.gameService.startPractice();
      return;
    }
    this.gameService.startGame();
  }

  startDailyChallenge(): void {
    this.gameService.startDailyChallenge();
  }

  startSpanTest(): void {
    this.gameService.startSpanTest();
  }

  retryLevel(): void {
    this.gameService.retryLastLevel();
  }
}
