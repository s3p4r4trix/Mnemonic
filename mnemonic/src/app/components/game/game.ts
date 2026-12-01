import {ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, untracked} from '@angular/core';
import {DailyChallengeService} from '../../services/daily-challenge.service';
import {GameService} from '../../services/game.service';
import {SoundService} from '../../services/sound.service';
import {SpanTestService} from '../../services/span-test.service';
import {StatsService} from '../../services/stats.service';
import {GridComponent} from '../grid/grid';

import {MatDialog, MatDialogModule} from '@angular/material/dialog';
import {MatButtonModule} from '@angular/material/button';
import {GameOverDialogComponent} from '../game-over-dialog/game-over-dialog';
import {IconComponent} from '../icon/icon';
import {SetupPanelComponent} from '../setup-panel/setup-panel';
import {SpanRoundDialogComponent} from '../span-round-dialog/span-round-dialog';
import {SpanTestDialogComponent} from '../span-test-dialog/span-test-dialog';
import {StatTickDirective} from '../../directives/stat-tick.directive';

const ROUND_CLEARED_MS = 800;
const SPAN_ROUND_DIALOG_DELAY_MS = 450;

@Component({
  selector: 'app-game',
  imports: [GridComponent, IconComponent, SetupPanelComponent, StatTickDirective, MatDialogModule, MatButtonModule],
  templateUrl: './game.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./game.scss'],
  host: {
    '(window:keydown)': 'onWindowKeydown($event)',
  },
})
export class GameComponent {
  gameService = inject(GameService);
  statsService = inject(StatsService);
  dailyService = inject(DailyChallengeService);
  spanTestService = inject(SpanTestService);
  readonly #soundService = inject(SoundService);
  dialog = inject(MatDialog);
  readonly #destroyRef = inject(DestroyRef);

  #playbackToken = 0;

  readonly replayButtonAriaLabel = computed(() => {
    if (this.gameService.canUseReplay()) {
      return 'Replay (1), resets streak, shortcut R';
    }
    if (this.gameService.replaysRemaining() > 0) {
      return 'Replay (1), available during input before first tap';
    }
    return 'Replay Used';
  });

  constructor() {
    this.#destroyRef.onDestroy(() => {
      this.#playbackToken++;
    });

    effect(() => {
      const gameState = this.gameService.gameState();
      // Cancel any in-flight playback or transition timers whenever state changes
      const token = ++this.#playbackToken;

      untracked(() => {
        if (gameState === 'sequence') {
          void this.displaySequence(token);
        } else if (gameState === 'retention') {
          void this.displayRetentionDecoys(token);
        } else if (gameState === 'round-cleared') {
          if (this.gameService.isSpanTest()) {
            void this.handleSpanRoundPause(token);
          } else {
            void this.handleRoundCleared(token);
          }
        } else if (gameState === 'span-missed') {
          void this.handleSpanRoundPause(token);
        } else if (gameState === 'over') {
          if (this.gameService.isSpanTest()) {
            const dialogRef = this.dialog.open(SpanTestDialogComponent, {
              disableClose: true,
              panelClass: 'app-dialog-panel',
              maxWidth: 'min(92vw, 440px)',
              maxHeight: '92dvh',
            });

            dialogRef.afterClosed().subscribe(result => {
              if (result === 'retest') {
                this.gameService.startSpanTest();
              }
            });
            return;
          }

          const dialogRef = this.dialog.open(GameOverDialogComponent, {
            disableClose: true, // Prevent closing by clicking outside or Escape key
            panelClass: 'app-dialog-panel',
            maxWidth: 'min(92vw, 440px)',
            maxHeight: '92dvh',
          });

          dialogRef.afterClosed().subscribe(result => {
            if (result === 'play_again') {
              this.gameService.startGame();
            } else if (result === 'retry') {
              this.gameService.retryLastLevel();
            } else if (result === 'replay_daily') {
              this.gameService.replayActiveDailyChallenge();
            }
          });
        }
      });
    });
  }

  practiceSameLevel(): void {
    this.gameService.practiceSameLevel();
  }

  endPractice(): void {
    this.gameService.endPractice();
  }

  endSpanTest(): void {
    this.gameService.endSpanTest();
  }

  replaySequence(): void {
    this.gameService.replaySequence();
  }

  onWindowKeydown(event: KeyboardEvent): void {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key.toLowerCase() !== 'r') return;
    if (this.dialog.openDialogs.length > 0) return;

    const target = event.target as { tagName?: string; isContentEditable?: boolean } | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }

    if (!this.gameService.canUseReplay()) return;
    event.preventDefault();
    this.replaySequence();
  }

  async displaySequence(token = ++this.#playbackToken): Promise<void> {
    const sequence = this.gameService.getSequence();
    if (!sequence || sequence.length === 0) return;

    const timings = this.gameService.playbackTimings();

    if (this.gameService.modeConfig().playback === "sequential") {
      // Light up tiles one by one with ascending pentatonic tones
      for (let i = 0; i < sequence.length; i++) {
        if (token !== this.#playbackToken) return;
        this.gameService.setLitTiles([sequence[i]]);
        this.#soundService.playStepTone(i, "sequence");
        await this.#delay(timings.tileLitMs);

        if (token !== this.#playbackToken) return;
        this.gameService.clearLitTiles();
        await this.#delay(timings.tileGapMs);
      }
    } else {
      this.#soundService.playStepTone(0, "sequence");
    }

    if (token !== this.#playbackToken) return;
    if (!this.gameService.isSpanTest()) {
      // All tiles in sequence light up together
      this.gameService.setLitTiles(sequence);
      await this.#delay(timings.allLitMs);
    }

    if (token !== this.#playbackToken) return;
    this.gameService.completeSequencePlayback();
  }

  async displayRetentionDecoys(token = ++this.#playbackToken): Promise<void> {
    const decoys = this.gameService.getDecoys();
    const timings = this.gameService.playbackTimings();

    await this.#delay(timings.retentionLeadMs);
    for (const decoyId of decoys) {
      if (token !== this.#playbackToken) return;
      this.gameService.setDecoyTiles([decoyId]);
      this.#soundService.playDecoyTone();
      await this.#delay(timings.decoyLitMs);

      if (token !== this.#playbackToken) return;
      this.gameService.clearDecoyTiles();
      await this.#delay(timings.decoyGapMs);
    }

    if (token !== this.#playbackToken) return;
    await this.#delay(timings.retentionTailMs);
    if (token !== this.#playbackToken) return;
    this.gameService.completeRetentionPhase();
  }

  async handleRoundCleared(token: number): Promise<void> {
    await this.#delay(ROUND_CLEARED_MS);
    if (token !== this.#playbackToken) return;
    this.gameService.advanceToNextRound();
  }

  async handleSpanRoundPause(token: number): Promise<void> {
    await this.#delay(SPAN_ROUND_DIALOG_DELAY_MS);
    if (token !== this.#playbackToken) return;

    const dialogRef = this.dialog.open(SpanRoundDialogComponent, {
      disableClose: true,
      panelClass: 'app-dialog-panel',
      maxWidth: 'min(92vw, 380px)',
      maxHeight: '92dvh',
    });

    dialogRef.afterClosed().subscribe(result => {
      if (token !== this.#playbackToken) return;
      if (result === 'next') {
        this.gameService.advanceToNextRound();
      } else if (result === 'end') {
        this.gameService.endSpanTest();
      }
    });
  }

  #delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}
