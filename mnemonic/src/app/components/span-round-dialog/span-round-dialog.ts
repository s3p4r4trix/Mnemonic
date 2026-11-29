import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { GameService } from '../../services/game.service';
import { IconComponent } from '../icon/icon';

@Component({
  selector: 'app-span-round-dialog',
  imports: [IconComponent, MatButtonModule, MatDialogModule],
  templateUrl: './span-round-dialog.html',
  styleUrls: ['./span-round-dialog.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SpanRoundDialogComponent {
  readonly gameService = inject(GameService);
  readonly #dialogRef = inject(MatDialogRef<SpanRoundDialogComponent>);

  readonly round = this.gameService.lastSpanTestRound;
  readonly nextRound = computed(
    () => this.gameService.nextSpanTestRound() ?? this.gameService.spanTestRound() + 1
  );
  readonly nextSpan = computed(
    () => this.gameService.nextSpanTestSpan() ?? this.gameService.spanTestCurrentSpan()
  );
  readonly stepSummary = computed(() => {
    const r = this.round();
    const hint = this.gameService.spanTestStepHint();
    if (!r) return hint;
    if (hint === '1 more pass to step up') return 'Holding span (1 more pass to step up)';
    if (hint.startsWith('Holding at')) return hint;
    return r.passed ? 'Stepping up (+1 tile)' : 'Stepping down (-1 tile)';
  });

  onNextRound(): void {
    this.#dialogRef.close('next');
  }

  onEndTest(): void {
    this.#dialogRef.close('end');
  }
}
