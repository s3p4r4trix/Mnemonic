import {ChangeDetectionStrategy, Component, computed, inject, signal} from '@angular/core';

import {MatDialogModule, MatDialogRef} from '@angular/material/dialog';
import {MatButtonModule} from '@angular/material/button';
import {formatGlobalPercentileText} from '../../models/percentile.model';
import {DailyChallengeService} from '../../services/daily-challenge.service';
import {GameService} from '../../services/game.service';
import {PercentileService} from '../../services/percentile.service';
import {
  buildRankedShareText,
  copyTextToClipboard,
  isMobileNativeShareSupported,
  shareChallengeText,
} from '../../utils/challenge-link';
import {computeDailyStreaks, formatRoundOutcomes} from '../../utils/daily-rng';
import {IconComponent} from '../icon/icon';
import {IconName} from '../icon/icon-registry';

@Component({
  selector: 'app-game-over-dialog',
  imports: [IconComponent, MatDialogModule, MatButtonModule],
  templateUrl: './game-over-dialog.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./game-over-dialog.scss']
})
export class GameOverDialogComponent {
  readonly gameService = inject(GameService);
  readonly dailyService = inject(DailyChallengeService);
  readonly percentileService = inject(PercentileService);
  dialogRef = inject(MatDialogRef<GameOverDialogComponent>);

  readonly globalPercentileText = computed(() =>
    this.gameService.isUnrankedRetry()
      ? null
      : formatGlobalPercentileText(this.percentileService.lastRunResult())
  );

  // Expose signals to the template
  readonly correctlyClickedTilesInSequence = this.gameService.correctlyClickedTilesInSequence;
  readonly correctlyClickedTilesNotInSequence = this.gameService.correctlyClickedTilesNotInSequence;
  readonly copyState = signal<'idle' | 'copied' | 'error'>('idle');

  readonly officialDailyResult = computed(() => {
    const key = this.gameService.activeDailyDateKey();
    return key ? (this.dailyService.history()[key] ?? null) : this.dailyService.todayResult();
  });

  readonly officialDailyStreak = computed(() => {
    const key = this.gameService.activeDailyDateKey() ?? this.dailyService.todayKey();
    return computeDailyStreaks(this.dailyService.history(), key).currentStreak;
  });

  readonly shareText = computed<string | null>(() => {
    if (this.gameService.isDailyChallenge()) {
      return this.dailyService.getShareText(this.gameService.activeDailyDateKey() ?? undefined);
    }
    if (this.gameService.runKind() === 'ranked' && !this.gameService.isUnrankedRetry()) {
      return buildRankedShareText({
        mode: this.gameService.runMode(),
        speed: this.gameService.runSpeedPreset(),
        decoys: this.gameService.runUsedDecoys(),
        score: this.gameService.score(),
        level: this.gameService.currentLevel(),
        maxSpan: this.gameService.maxClearedSpan(),
        roundOutcomes: this.gameService.roundOutcomes(),
      });
    }
    return null;
  });

  readonly showShareAction = computed(
    () =>
      this.gameService.isDailyChallenge() ||
      (this.gameService.runKind() === 'ranked' && !this.gameService.isUnrankedRetry())
  );

  readonly shareActionDisabled = computed(
    () => this.gameService.isDailyChallenge() && !this.officialDailyResult()
  );

  readonly challengeOutcomeLabel = computed(() => {
    const outcome = this.gameService.lastRunChallengeOutcome();
    if (!outcome) return null;
    if (outcome.status === 'beat') {
      return `Challenge Beaten! (+${outcome.delta} vs ${outcome.targetScore} pts)`;
    }
    if (outcome.status === 'tied') {
      return `Tied Challenge! (${outcome.targetScore} pts)`;
    }
    return `Target: ${outcome.targetScore} pts (${outcome.delta} short)`;
  });

  isNativeShareActive(): boolean {
    return isMobileNativeShareSupported();
  }

  shareButtonIcon(): IconName {
    if (this.copyState() === 'copied') return 'check';
    return this.isNativeShareActive() ? 'share' : 'copy';
  }

  shareButtonLabel(): string {
    if (this.copyState() === 'copied') return 'Copied!';
    const isDailyReplay = this.gameService.isDailyChallenge() && this.gameService.isUnrankedRetry();
    if (this.isNativeShareActive()) {
      return isDailyReplay ? 'Share Official' : 'Share Result';
    }
    return isDailyReplay ? 'Copy Official Result' : 'Copy Result';
  }

  readonly roundStrip = computed(() =>
    formatRoundOutcomes(this.gameService.roundOutcomes())
  );

  readonly roundStripAriaLabel = computed(() => {
    const outcomes = this.gameService.roundOutcomes();
    const perfect = outcomes.filter(o => o === 'perfect').length;
    const partial = outcomes.filter(o => o === 'partial').length;
    return `${perfect} perfect rounds, ${partial} out-of-order rounds, ended on level ${this.gameService.currentLevel()}`;
  });

  async onShareOrCopyResult(): Promise<void> {
    const text = this.shareText();
    if (!text) {
      this.copyState.set('error');
      return;
    }
    if (this.isNativeShareActive()) {
      const result = await shareChallengeText(text);
      if (result === 'shared') {
        this.copyState.set('idle');
        return;
      }
      if (result === 'cancelled') {
        if (this.copyState() === 'error') {
          this.copyState.set('idle');
        }
        return;
      }
    }
    this.copyState.set(await copyTextToClipboard(text));
  }

  async onCopyDailyResult(): Promise<void> {
    await this.onShareOrCopyResult();
  }

  onReplayDaily(): void {
    this.dialogRef.close('replay_daily');
  }

  onPlayAgain(): void {
    this.dialogRef.close('play_again'); // Pass 'play_again' to indicate "Play Again"
  }

  onRetryLevel(): void {
    this.dialogRef.close('retry'); // Pass 'retry' to indicate "Retry Level"
  }

  onClose(): void {
    this.dialogRef.close();
  }
}
