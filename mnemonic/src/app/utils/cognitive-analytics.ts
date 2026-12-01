import { RunRecord } from '../models/stats.model';

export const ROLLING_MEDIAN_WINDOW = 5;
export const DENSE_MARKER_THRESHOLD = 20;

const CHART_W = 320;
const CHART_H = 116;
const PAD_LEFT = 26;
const PAD_RIGHT = 42;
const PAD_TOP = 12;
const PAD_BOTTOM = 24;

export interface CognitiveTrendPoint {
  readonly runNumber: number;
  readonly maxSpan: number;
  readonly recallMsPerTile: number | null;
  readonly rollingMedianSpan: number;
  readonly rollingMedianRecallMs: number | null;
}

export interface ChartTick {
  readonly label: string;
  readonly pos: number;
}

export interface XAxisTick extends ChartTick {
  readonly anchor: 'start' | 'middle' | 'end';
}

export interface ChartPlotPoint {
  readonly runNumber: number;
  readonly x: number;
  readonly spanY: number;
  readonly paceY: number | null;
}

export interface CognitiveProgressPlot {
  readonly runCount: number;
  readonly timedRunCount: number;
  readonly trend: readonly CognitiveTrendPoint[];
  readonly points: readonly ChartPlotPoint[];
  readonly spanMarkers: readonly ChartPlotPoint[];
  readonly paceMarkers: readonly ChartPlotPoint[];
  readonly gridPath: string;
  readonly spanLinePath: string | null;
  readonly paceLinePath: string | null;
  readonly spanYTicks: readonly ChartTick[];
  readonly paceYTicks: readonly ChartTick[];
  readonly xLabels: readonly XAxisTick[];
  readonly latestMedianSpan: number | null;
  readonly latestMedianRecallMs: number | null;
  readonly baselineMedianSpan: number | null;
  readonly baselineMedianRecallMs: number | null;
}

/**
 * Computes the arithmetic median of finite numbers, or null when empty.
 */
export function median(values: readonly number[]): number | null {
  const finite = values.filter(v => Number.isFinite(v));
  if (finite.length === 0) return null;
  const sorted = [...finite].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Formats millisecond recall-pace values compactly for the right Y-axis ticks.
 */
export function formatPaceAxisTick(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0ms';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(Math.round(ms / 100) / 10).toFixed(1)}s`;
}

/**
 * Builds chronological rolling-median trend points from newest-first RunRecord history.
 */
export function buildCognitiveTrend(
  runs: readonly RunRecord[]
): readonly CognitiveTrendPoint[] {
  const chronological = [...runs].reverse();
  const timedHistory: number[] = [];
  const points: CognitiveTrendPoint[] = [];

  for (let i = 0; i < chronological.length; i++) {
    const run = chronological[i];
    const spanWindow = chronological
      .slice(Math.max(0, i - ROLLING_MEDIAN_WINDOW + 1), i + 1)
      .map(r => r.maxSpan);
    const rollingMedianSpan = median(spanWindow) ?? run.maxSpan;

    let rollingMedianRecallMs: number | null = null;
    if (
      run.recallMsPerTile !== null &&
      Number.isFinite(run.recallMsPerTile) &&
      run.recallMsPerTile > 0
    ) {
      timedHistory.push(run.recallMsPerTile);
      const paceWindow = timedHistory.slice(-ROLLING_MEDIAN_WINDOW);
      const medPace = median(paceWindow);
      rollingMedianRecallMs = medPace !== null ? Math.round(medPace) : null;
    }

    points.push({
      runNumber: i + 1,
      maxSpan: run.maxSpan,
      recallMsPerTile: run.recallMsPerTile,
      rollingMedianSpan,
      rollingMedianRecallMs,
    });
  }

  return points;
}

/**
 * Projects chronological cognitive trends onto dual-axis SVG coordinates.
 */
export function buildCognitiveProgressPlot(
  runs: readonly RunRecord[]
): CognitiveProgressPlot {
  const trend = buildCognitiveTrend(runs);
  const runCount = trend.length;
  const timedTrend = trend.filter(t => t.rollingMedianRecallMs !== null);
  const timedRunCount = timedTrend.length;

  const plotW = CHART_W - PAD_LEFT - PAD_RIGHT;
  const plotH = CHART_H - PAD_TOP - PAD_BOTTOM;
  const plotBottom = CHART_H - PAD_BOTTOM;
  const plotRight = CHART_W - PAD_RIGHT;

  const midGridY = Number((PAD_TOP + plotH / 2).toFixed(1));
  const gridYs = [PAD_TOP, midGridY, plotBottom];
  const gridPath = gridYs
    .map(y => `M${PAD_LEFT} ${y}H${plotRight}`)
    .join(' ');

  if (runCount === 0) {
    return {
      runCount: 0,
      timedRunCount: 0,
      trend,
      points: [],
      spanMarkers: [],
      paceMarkers: [],
      gridPath,
      spanLinePath: null,
      paceLinePath: null,
      spanYTicks: [],
      paceYTicks: [],
      xLabels: [],
      latestMedianSpan: null,
      latestMedianRecallMs: null,
      baselineMedianSpan: null,
      baselineMedianRecallMs: null,
    };
  }

  const spanValues = trend.map(t => t.rollingMedianSpan);
  const rawMinSpan = Math.min(...spanValues);
  const rawMaxSpan = Math.max(...spanValues);
  const minSpanDomain =
    rawMinSpan === rawMaxSpan
      ? Math.max(0, Math.floor(rawMinSpan) - 1)
      : Math.max(0, Math.floor(rawMinSpan));
  let maxSpanDomain =
    rawMinSpan === rawMaxSpan
      ? Math.max(minSpanDomain + 2, Math.ceil(rawMaxSpan) + 1)
      : Math.max(minSpanDomain + 1, Math.ceil(rawMaxSpan));
  if ((maxSpanDomain - minSpanDomain) % 2 === 1) {
    maxSpanDomain += 1;
  }

  const spanYFor = (val: number): number =>
    Number(
      (
        PAD_TOP +
        ((maxSpanDomain - val) / Math.max(1, maxSpanDomain - minSpanDomain)) * plotH
      ).toFixed(1)
    );

  const spanYTicks: ChartTick[] = [
    maxSpanDomain,
    (minSpanDomain + maxSpanDomain) / 2,
    minSpanDomain,
  ].map((val, idx) => ({
    label: String(val),
    pos: gridYs[idx],
  }));

  let minPaceDomain = 0;
  let maxPaceDomain = 0;
  let paceYTicks: ChartTick[] = [];
  if (timedRunCount >= 2) {
    const paceValues = timedTrend.map(t => t.rollingMedianRecallMs!);
    const rawMinPace = Math.min(...paceValues);
    const rawMaxPace = Math.max(...paceValues);
    const pad =
      rawMinPace === rawMaxPace
        ? Math.max(25, Math.round(rawMinPace * 0.15))
        : Math.max(10, Math.round((rawMaxPace - rawMinPace) * 0.12));
    minPaceDomain = Math.max(0, rawMinPace - pad);
    maxPaceDomain = Math.max(minPaceDomain + 1, rawMaxPace + pad);
    const midPace = Math.round((minPaceDomain + maxPaceDomain) / 2);
    paceYTicks = [maxPaceDomain, midPace, minPaceDomain].map((val, idx) => ({
      label: formatPaceAxisTick(val),
      pos: gridYs[idx],
    }));
  }

  const paceYFor = (val: number): number =>
    Number(
      (
        PAD_TOP +
        ((maxPaceDomain - val) / Math.max(1, maxPaceDomain - minPaceDomain)) * plotH
      ).toFixed(1)
    );

  const xFor = (idx: number): number =>
    runCount <= 1
      ? Number((PAD_LEFT + plotW / 2).toFixed(1))
      : Number((PAD_LEFT + (idx / (runCount - 1)) * plotW).toFixed(1));

  const points: ChartPlotPoint[] = trend.map((pt, idx) => ({
    runNumber: pt.runNumber,
    x: xFor(idx),
    spanY: spanYFor(pt.rollingMedianSpan),
    paceY:
      timedRunCount >= 2 && pt.rollingMedianRecallMs !== null
        ? paceYFor(pt.rollingMedianRecallMs)
        : null,
  }));

  const spanLinePath =
    points.length >= 2
      ? points.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x} ${p.spanY}`).join(' ')
      : null;

  const pacePoints = points.filter(p => p.paceY !== null);
  const paceLinePath =
    pacePoints.length >= 2
      ? pacePoints.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x} ${p.paceY}`).join(' ')
      : null;

  const spanMarkers: readonly ChartPlotPoint[] =
    runCount > DENSE_MARKER_THRESHOLD ? [points[runCount - 1]] : points;
  const paceMarkers: readonly ChartPlotPoint[] =
    timedRunCount < 2
      ? []
      : timedRunCount > DENSE_MARKER_THRESHOLD
        ? [pacePoints[pacePoints.length - 1]]
        : pacePoints;

  const xLabels: XAxisTick[] = [];
  if (runCount >= 2) {
    xLabels.push({ label: '#1', pos: points[0].x, anchor: 'start' });
    if (runCount >= 3) {
      const midIdx = Math.floor((runCount - 1) / 2);
      xLabels.push({ label: `#${midIdx + 1}`, pos: points[midIdx].x, anchor: 'middle' });
    }
    xLabels.push({ label: `#${runCount}`, pos: points[runCount - 1].x, anchor: 'end' });
  }

  const latestMedianSpan = trend[runCount - 1].rollingMedianSpan;
  const latestMedianRecallMs =
    timedTrend.length > 0 ? timedTrend[timedTrend.length - 1].rollingMedianRecallMs : null;

  const baselineMedianSpan = median(trend.map(t => t.maxSpan));
  const rawTimedValues = trend
    .map(t => t.recallMsPerTile)
    .filter((v): v is number => v !== null && Number.isFinite(v) && v > 0);
  const rawBaselinePace = median(rawTimedValues);
  const baselineMedianRecallMs =
    rawBaselinePace !== null ? Math.round(rawBaselinePace) : null;

  return {
    runCount,
    timedRunCount,
    trend,
    points,
    spanMarkers,
    paceMarkers,
    gridPath,
    spanLinePath,
    paceLinePath,
    spanYTicks,
    paceYTicks,
    xLabels,
    latestMedianSpan,
    latestMedianRecallMs,
    baselineMedianSpan,
    baselineMedianRecallMs,
  };
}
