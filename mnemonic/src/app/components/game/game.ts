import {ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, untracked} from '@angular/core';
import {DailyChallengeService} from '../../services/daily-challenge.service';
import {GameService} from '../../services/game.service';
import {SoundService} from '../../services/sound.service';
import {SpanTestService} from '../../services/span-test.service';
import {StatsService} from '../../services/stats.service';
import {GridComponent} from '../grid/grid';

import {MatDialog, MatDialogModule} from '@angular/material/dialog';
import {MatButtonModule} from '@angular/material/button';
import {TILE_FEATURE_IDS} from '../../models/tile-feature.model';
import {FeaturePickerComponent} from '../feature-picker/feature-picker';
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
  imports: [
    FeaturePickerComponent,
    GridComponent,
    IconComponent,
    SetupPanelComponent,
    StatTickDirective,
    MatDialogModule,
    MatButtonModule,
  ],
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

    if (event.key.toLowerCase() === 'r') {
      if (!this.gameService.canUseReplay()) return;
      event.preventDefault();
      this.replaySequence();
      return;
    }

    if (
      this.gameService.isDualFeature() &&
      this.gameService.gameState() === 'input' &&
      event.key >= '1' &&
      event.key <= '4'
    ) {
      const feature = TILE_FEATURE_IDS[Number(event.key) - 1];
      if (feature) {
        event.preventDefault();
        this.gameService.selectFeature(feature);
      }
    }
  }

  async displaySequence(token = ++this.#playbackToken): Promise<void> {
    const sequence = this.gameService.getSequence();
    if (!sequence || sequence.length === 0) return;

    const timings = this.gameService.playbackTimings();

    if (this.gameService.modeConfig().playback === 'sequential') {
      const steps = this.gameService.getPlaybackSteps();
      // Dual-Feature builds the board up: each target stays lit with its symbol once shown.
      const buildUp = this.gameService.isDualFeature();
      const shownTargets: number[] = [];
      let targetIndex = 0;

      // Light targets (and any interleaved decoys) one by one at uniform step tempo
      for (const step of steps) {
        if (token !== this.#playbackToken) return;
        if (step.kind === 'target') {
          shownTargets.push(step.tileId);
          this.gameService.setLitTiles(buildUp ? shownTargets : [step.tileId]);
          this.#soundService.playStepTone(targetIndex++, 'sequence');
        } else {
          this.gameService.setDecoyTiles([step.tileId]);
          this.#soundService.playDecoyTone();
        }
        await this.#delay(timings.tileLitMs);

        if (token !== this.#playbackToken) return;
        if (step.kind === 'decoy') {
          this.gameService.clearDecoyTiles();
        } else if (!buildUp) {
          this.gameService.clearLitTiles();
        }
        await this.#delay(timings.tileGapMs);
      }

      if (token !== this.#playbackToken) return;
      if (buildUp) {
        // Short hold on the completed board (the gap above already elapsed), replacing the final flash
        await this.#delay(Math.max(0, timings.allLitMs - timings.tileGapMs));
      } else if (!this.gameService.isSpanTest() && !this.gameService.decoysActive()) {
        // All target tiles light up together
        this.gameService.setLitTiles(sequence);
        await this.#delay(timings.allLitMs);
      }
    } else {
      const decoys = this.gameService.decoysActive() ? this.gameService.getDecoys() : [];
      this.gameService.setLitTiles(sequence);
      if (decoys.length > 0) {
        this.gameService.setDecoyTiles(decoys);
      }
      this.#soundService.playStepTone(0, 'sequence');
      if (decoys.length > 0) {
        this.#soundService.playDecoyTone();
      }
      await this.#delay(timings.allLitMs);
    }

    if (token !== this.#playbackToken) return;
    this.gameService.completeSequencePlayback();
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
