import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RunRecord } from '../../models/stats.model';
import { buildCognitiveProgressPlot } from '../../utils/cognitive-analytics';

@Component({
  selector: 'app-progress-chart',
  imports: [],
  templateUrl: './progress-chart.html',
  styleUrls: ['./progress-chart.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProgressChartComponent {
  readonly runs = input.required<readonly RunRecord[]>();
  readonly modeLabel = input.required<string>();

  readonly plot = computed(() => buildCognitiveProgressPlot(this.runs()));
  readonly figureAriaLabel = computed(
    () => `${this.modeLabel()} cognitive progress trend`
  );

  formatSpan(value: number | null): string {
    if (value === null) return '—';
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
  }
}
