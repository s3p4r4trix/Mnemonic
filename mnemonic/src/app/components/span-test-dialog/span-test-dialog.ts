import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { formatGlobalPercentileText } from '../../models/percentile.model';
import {
  compareSpanToBracket,
  CORSI_AGE_BRACKETS,
  CorsiAgeBracket,
  isCorsiAgeBracketId,
  SPAN_TEST_MAX_SPAN,
  SPAN_TEST_MIN_SPAN,
  SpanTestRecord,
} from '../../models/span-test.model';
import { GameService } from '../../services/game.service';
import { PercentileService } from '../../services/percentile.service';
import { SpanTestService } from '../../services/span-test.service';
import { IconComponent } from '../icon/icon';

interface StaircasePoint {
  readonly round: number;
  readonly span: number;
  readonly x: number;
  readonly y: number;
  readonly passed: boolean;
  readonly isReversal: boolean;
}

interface CorsiPlotPoint {
  readonly bracket: CorsiAgeBracket;
  readonly x: number;
  readonly meanY: number;
  readonly lowY: number;
  readonly highY: number;
}

const CHART_W = 320;
const STAIR_H = 100;
const CORSI_H = 120;
const PAD_LEFT = 26;
const PAD_RIGHT = 12;
const PAD_TOP = 12;
const PAD_BOTTOM = 20;

@Component({
  selector: 'app-span-test-dialog',
  imports: [IconComponent, MatButtonModule, MatDialogModule],
  templateUrl: './span-test-dialog.html',
  styleUrls: ['./span-test-dialog.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SpanTestDialogComponent {
  readonly gameService = inject(GameService);
  readonly spanTestService = inject(SpanTestService);
  readonly percentileService = inject(PercentileService);
  readonly #dialogRef = inject(MatDialogRef<SpanTestDialogComponent>);

  readonly globalPercentileText = computed(() =>
    formatGlobalPercentileText(this.percentileService.lastRunResult())
  );

  readonly ageBrackets = CORSI_AGE_BRACKETS;
  readonly record = computed<SpanTestRecord | null>(
    () => this.gameService.lastSpanTestRecord() ?? this.spanTestService.recentTests()[0] ?? null
  );
  readonly selectedBracketId = this.spanTestService.ageBracket;
  readonly selectedBracket = computed<CorsiAgeBracket | null>(() => {
    const id = this.selectedBracketId();
    return id ? (this.ageBrackets.find(b => b.id === id) ?? null) : null;
  });

  readonly bracketComparison = computed(() => {
    const rec = this.record();
    const bracket = this.selectedBracket();
    if (!rec || !bracket) return null;
    return compareSpanToBracket(rec.convergedSpan, bracket);
  });

  readonly staircasePlot = computed(() => {
    const rec = this.record();
    const rounds = rec?.rounds ?? [];
    const converged = rec?.convergedSpan ?? SPAN_TEST_MIN_SPAN;
    const minSpan = SPAN_TEST_MIN_SPAN;
    const maxObserved = rounds.reduce((m, r) => Math.max(m, r.span), 8);
    const maxSpan = Math.min(SPAN_TEST_MAX_SPAN, Math.max(8, maxObserved + 1));

    const plotW = CHART_W - PAD_LEFT - PAD_RIGHT;
    const plotH = STAIR_H - PAD_TOP - PAD_BOTTOM;
    const yFor = (val: number) =>
      PAD_TOP + ((maxSpan - val) / Math.max(1, maxSpan - minSpan)) * plotH;
    const xFor = (idx: number, count: number) =>
      count <= 1 ? PAD_LEFT + plotW / 2 : PAD_LEFT + (idx / (count - 1)) * plotW;

    const points: StaircasePoint[] = rounds.map((r, idx) => ({
      round: r.round,
      span: r.span,
      x: Number(xFor(idx, rounds.length).toFixed(1)),
      y: Number(yFor(r.span).toFixed(1)),
      passed: r.passed,
      isReversal: r.isReversal,
    }));

    const linePath =
      points.length > 0
        ? points.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join(' ')
        : `M${PAD_LEFT} ${yFor(minSpan).toFixed(1)}`;

    const midSpan = Math.round((minSpan + maxSpan) / 2);
    const yTicks = [maxSpan, midSpan, minSpan].map(val => ({
      val,
      y: Number(yFor(val).toFixed(1)),
    }));
    const gridPath = yTicks
      .map(t => `M${PAD_LEFT} ${t.y}H${CHART_W - PAD_RIGHT}`)
      .join(' ');

    const convergedY = Number(yFor(converged).toFixed(1));
    const convergedPath = `M${PAD_LEFT} ${convergedY}H${CHART_W - PAD_RIGHT}`;

    return {
      points,
      linePath,
      gridPath,
      yTicks,
      convergedY,
      convergedPath,
    };
  });

  readonly corsiPlot = computed(() => {
    const converged = this.record()?.convergedSpan ?? 5.0;
    const minY = SPAN_TEST_MIN_SPAN;
    const maxY = Math.min(SPAN_TEST_MAX_SPAN, Math.max(9, Math.ceil(converged) + 1));
    const plotW = CHART_W - PAD_LEFT - PAD_RIGHT;
    const plotH = CORSI_H - PAD_TOP - PAD_BOTTOM;
    const yFor = (val: number) =>
      PAD_TOP + ((maxY - val) / Math.max(1, maxY - minY)) * plotH;

    const points: CorsiPlotPoint[] = this.ageBrackets.map((bracket, idx) => {
      const x = PAD_LEFT + (idx / (this.ageBrackets.length - 1)) * plotW;
      return {
        bracket,
        x: Number(x.toFixed(1)),
        meanY: Number(yFor(bracket.mean).toFixed(1)),
        lowY: Number(yFor(Math.max(minY, bracket.mean - bracket.sd)).toFixed(1)),
        highY: Number(yFor(Math.min(maxY, bracket.mean + bracket.sd)).toFixed(1)),
      };
    });

    const upper = points.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x} ${p.highY}`).join(' ');
    const lower = [...points]
      .reverse()
      .map(p => `L${p.x} ${p.lowY}`)
      .join(' ');
    const bandPath = `${upper} ${lower} Z`;
    const meanPath = points.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x} ${p.meanY}`).join(' ');

    const yTicks = [maxY, Math.round((minY + maxY) / 2), minY].map(val => ({
      val,
      y: Number(yFor(val).toFixed(1)),
    }));
    const gridPath = yTicks
      .map(t => `M${PAD_LEFT} ${t.y}H${CHART_W - PAD_RIGHT}`)
      .join(' ');

    const playerY = Number(yFor(converged).toFixed(1));
    const playerPath = `M${PAD_LEFT} ${playerY}H${CHART_W - PAD_RIGHT}`;

    const selectedId = this.selectedBracketId();
    const selectedPoint = selectedId
      ? (points.find(p => p.bracket.id === selectedId) ?? null)
      : null;
    const selectedGuidePath = selectedPoint
      ? `M${selectedPoint.x} ${PAD_TOP}V${CORSI_H - PAD_BOTTOM}`
      : null;

    return {
      points,
      bandPath,
      meanPath,
      gridPath,
      yTicks,
      playerY,
      playerPath,
      selectedPoint,
      selectedGuidePath,
    };
  });

  onAgeBracketChange(event: Event): void {
    const raw = (event.target as HTMLSelectElement).value;
    this.spanTestService.setAgeBracket(isCorsiAgeBracketId(raw) ? raw : null);
  }

  onRetest(): void {
    this.#dialogRef.close('retest');
  }

  onClose(): void {
    this.#dialogRef.close();
  }
}
