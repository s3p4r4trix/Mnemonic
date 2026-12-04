import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import {
  formatPercentileOrdinal,
  formatTopPercent,
  PercentileRunKind,
  PercentileSummary,
  ScoreBucketEntry,
} from '../../models/percentile.model';

interface DisplayBin {
  readonly minBucket: number;
  readonly maxBucket: number;
  readonly count: number;
  readonly isHighlighted: boolean;
}

const CHART_W = 320;
const CHART_H = 76;
const PAD_LEFT = 14;
const PAD_RIGHT = 14;
const PAD_TOP = 8;
const PAD_BOTTOM = 18;
const MAX_DISPLAY_BINS = 16;

function formatAxisValue(runKind: PercentileRunKind, bucketValue: number): string {
  return runKind === 'span-test' ? (bucketValue / 10).toFixed(1) : String(bucketValue);
}

function buildDisplayBins(
  buckets: readonly ScoreBucketEntry[],
  bucketWidth: number,
  targetBucket: number | null
): DisplayBin[] {
  if (buckets.length === 0) return [];

  if (buckets.length <= MAX_DISPLAY_BINS) {
    return buckets.map(b => ({
      minBucket: b.scoreBucket,
      maxBucket: b.scoreBucket + bucketWidth,
      count: b.count,
      isHighlighted: targetBucket !== null && b.scoreBucket === targetBucket,
    }));
  }

  const minVal = buckets[0].scoreBucket;
  const maxVal = buckets[buckets.length - 1].scoreBucket + bucketWidth;
  const span = Math.max(bucketWidth, maxVal - minVal);
  const binSpan = Math.ceil(span / MAX_DISPLAY_BINS / bucketWidth) * bucketWidth;

  const bins: { minBucket: number; maxBucket: number; count: number; isHighlighted: boolean }[] = [];
  for (let start = minVal; start < maxVal; start += binSpan) {
    bins.push({
      minBucket: start,
      maxBucket: start + binSpan,
      count: 0,
      isHighlighted:
        targetBucket !== null && targetBucket >= start && targetBucket < start + binSpan,
    });
  }

  for (const b of buckets) {
    const idx = Math.min(bins.length - 1, Math.floor((b.scoreBucket - minVal) / binSpan));
    bins[idx].count += b.count;
  }

  return bins.filter(b => b.count > 0 || b.isHighlighted);
}

@Component({
  selector: 'app-percentile-distribution',
  imports: [],
  templateUrl: './percentile-distribution.html',
  styleUrls: ['./percentile-distribution.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PercentileDistributionComponent {
  readonly summary = input.required<PercentileSummary | null>();
  readonly label = input.required<string>();
  readonly unitLabel = input<string>('pts');
  readonly userValue = input<number | null>(null);

  readonly figureAriaLabel = computed(
    () => `${this.label()} global score distribution`
  );

  readonly hasBaseline = computed(() => {
    const s = this.summary();
    return s !== null && s.totalRuns >= s.minSampleSize && s.buckets.length > 0;
  });

  readonly topPercent = computed(() => {
    const p = this.summary()?.percentile;
    return p === null || p === undefined ? null : formatTopPercent(p);
  });

  readonly ordinalPercentile = computed(() => {
    const p = this.summary()?.percentile;
    return p === null || p === undefined ? null : formatPercentileOrdinal(p);
  });

  readonly formattedUserValue = computed(() => {
    const val = this.userValue();
    const s = this.summary();
    if (val === null || !s) return null;
    return s.runKind === 'span-test' ? `${val.toFixed(1)} ${this.unitLabel()}` : `${val} ${this.unitLabel()}`;
  });

  readonly histogram = computed(() => {
    const s = this.summary();
    if (!s || s.totalRuns < s.minSampleSize || s.buckets.length === 0) {
      return null;
    }

    const bins = buildDisplayBins(s.buckets, s.bucketWidth, s.scoreBucket);
    if (bins.length === 0) return null;

    const plotW = CHART_W - PAD_LEFT - PAD_RIGHT;
    const plotH = CHART_H - PAD_TOP - PAD_BOTTOM;
    const baselineY = CHART_H - PAD_BOTTOM;
    const maxCount = Math.max(...bins.map(b => b.count), 1);
    const slotW = plotW / bins.length;
    const gap = Math.min(4, slotW * 0.22);
    const barW = Math.max(4, Math.min(28, slotW - gap));

    const otherCmds: string[] = [];
    const highlightCmds: string[] = [];

    bins.forEach((bin, idx) => {
      const x = PAD_LEFT + idx * slotW + (slotW - barW) / 2;
      const barH = Math.max(3, (bin.count / maxCount) * plotH);
      const y = baselineY - barH;
      const cmd = `M${x.toFixed(1)} ${baselineY}V${y.toFixed(1)}H${(x + barW).toFixed(1)}V${baselineY}Z`;
      if (bin.isHighlighted) {
        highlightCmds.push(cmd);
      } else {
        otherCmds.push(cmd);
      }
    });

    const minLabel = formatAxisValue(s.runKind, bins[0].minBucket);
    const maxEnd = bins[bins.length - 1].maxBucket - 1;
    const maxLabel = `${formatAxisValue(s.runKind, maxEnd)} ${this.unitLabel()}`;

    return {
      baselinePath: `M${PAD_LEFT} ${baselineY}H${CHART_W - PAD_RIGHT}`,
      otherBarsPath: otherCmds.join(' '),
      highlightBarPath: highlightCmds.join(' '),
      minLabel,
      maxLabel,
      hasHighlight: highlightCmds.length > 0,
    };
  });
}
