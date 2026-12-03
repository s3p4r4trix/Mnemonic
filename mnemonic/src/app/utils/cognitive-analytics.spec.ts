import { RunRecord } from '../models/stats.model';
import {
  buildCognitiveProgressPlot,
  buildCognitiveTrend,
  formatPaceAxisTick,
  median,
} from './cognitive-analytics';

function makeRun(
  idx: number,
  maxSpan: number,
  recallMsPerTile: number | null = null
): RunRecord {
  return {
    id: `r-${idx}`,
    timestamp: 1_700_000_000_000 + idx * 1000,
    score: maxSpan * 4,
    level: Math.max(1, maxSpan - 1),
    maxSpan,
    bestStreak: 1,
    inSequenceTiles: maxSpan,
    outOfSequenceTiles: 0,
    usedReplay: false,
    usedDecoys: false,
    recallMsPerTile,
  };
}

describe('cognitive-analytics', () => {
  it('computes medians accurately for empty, odd, even, and non-finite inputs', () => {
    expect(median([])).toBeNull();
    expect(median([Number.NaN, Number.POSITIVE_INFINITY])).toBeNull();
    expect(median([7])).toBe(7);
    expect(median([9, 3, 5])).toBe(5);
    expect(median([10, 4, 8, 6])).toBe(7);
  });

  it('formats recall pace axis ticks cleanly under and over 1000 ms', () => {
    expect(formatPaceAxisTick(482.6)).toBe('483ms');
    expect(formatPaceAxisTick(1000)).toBe('1.0s');
    expect(formatPaceAxisTick(1450)).toBe('1.5s');
  });

  it('reverses recentRuns to chronological order and computes a 5-run rolling median', () => {
    // Newest-first input (chronological spans: 3, 4, 5, 6, 7, 10, 4)
    const newestFirst: RunRecord[] = [
      makeRun(7, 4, 500),
      makeRun(6, 10, 900),
      makeRun(5, 7, 700),
      makeRun(4, 6, 600),
      makeRun(3, 5, 550),
      makeRun(2, 4, 450),
      makeRun(1, 3, 400),
    ];

    const trend = buildCognitiveTrend(newestFirst);
    expect(trend.map(t => t.runNumber)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    // Windows for span:
    // [3]->3, [3,4]->3.5, [3,4,5]->4, [3,4,5,6]->4.5, [3,4,5,6,7]->5, [4,5,6,7,10]->6, [5,6,7,10,4]->6
    expect(trend.map(t => t.rollingMedianSpan)).toEqual([3, 3.5, 4, 4.5, 5, 6, 6]);
    // Windows for pace:
    // [400]->400, [400,450]->425, [400,450,550]->450, [400,450,550,600]->500,
    // [400,450,550,600,700]->550, [450,550,600,700,900]->600, [550,600,700,900,500]->600
    expect(trend.map(t => t.rollingMedianRecallMs)).toEqual([
      400, 425, 450, 500, 550, 600, 600,
    ]);
  });

  it('handles migrated null recall times independently from span series', () => {
    const newestFirst: RunRecord[] = [
      makeRun(4, 6, 650),
      makeRun(3, 5, 550),
      makeRun(2, 4, null),
      makeRun(1, 3, null),
    ];

    const plot = buildCognitiveProgressPlot(newestFirst);
    expect(plot.runCount).toBe(4);
    expect(plot.timedRunCount).toBe(2);
    expect(plot.medianWindowSize).toBe(4);
    expect(plot.spanLinePath).toBeTruthy();
    expect(plot.paceLinePath).toBeTruthy();
    expect(plot.spanYTicks.map(t => t.label)).toEqual(['7', '5', '3']);
    expect(plot.paceYTicks.length).toBe(3);
    expect(plot.points[0].paceY).toBeNull();
    expect(plot.points[1].paceY).toBeNull();
    expect(plot.points[2].paceY).not.toBeNull();
    expect(plot.points[3].paceY).not.toBeNull();
    expect(plot.latestSpan).toBe(6);
    expect(plot.latestRecallMs).toBe(650);
    expect(plot.latestMedianSpan).toBe(4.5);
    expect(plot.latestMedianRecallMs).toBe(600);
  });

  it('plots actual per-run spans and paces instead of flattening peaks into rolling medians', () => {
    // Newest-first runs matching chronological spans [6, 7, 8, 9, 12]
    const newestFirst: RunRecord[] = [
      makeRun(5, 12, 640),
      makeRun(4, 9, 770),
      makeRun(3, 8, 740),
      makeRun(2, 7, 515),
      makeRun(1, 6, 740),
    ];

    const plot = buildCognitiveProgressPlot(newestFirst);
    expect(plot.runCount).toBe(5);
    expect(plot.medianWindowSize).toBe(5);
    expect(plot.spanYTicks.map(t => t.label)).toEqual(['12', '9', '6']);
    expect(plot.points[0].spanY).toBe(plot.spanYTicks[2].pos);
    expect(plot.points[3].spanY).toBe(plot.spanYTicks[1].pos);
    expect(plot.points[4].spanY).toBe(plot.spanYTicks[0].pos);
    expect(plot.latestSpan).toBe(12);
    expect(plot.latestRecallMs).toBe(640);
    expect(plot.latestMedianSpan).toBe(8);
    expect(plot.latestMedianRecallMs).toBe(740);
  });

  it('omits paceLinePath when fewer than 2 timed runs exist and pads flat span domains', () => {
    const plot = buildCognitiveProgressPlot([
      makeRun(2, 4, 520),
      makeRun(1, 4, null),
    ]);
    expect(plot.runCount).toBe(2);
    expect(plot.timedRunCount).toBe(1);
    expect(plot.spanLinePath).toBeTruthy();
    expect(plot.paceLinePath).toBeNull();
    expect(plot.paceYTicks).toEqual([]);
    expect(plot.spanYTicks.map(t => t.label)).toEqual(['5', '4', '3']);
    expect(plot.gridPath.length).toBeGreaterThan(0);
    expect(plot.xLabels.map(l => l.label)).toEqual(['#1', '#2']);
  });

  it('computes 100-run longitudinal baseline and uses endpoint-only markers above 20 runs', () => {
    // Newest-first: runs 51..100 have span 6 & pace 500; runs 1..50 have span 4 & pace 700
    const newestFirst: RunRecord[] = [];
    for (let r = 100; r >= 1; r--) {
      newestFirst.push(makeRun(r, r > 50 ? 6 : 4, r > 50 ? 500 : 700));
    }

    const plot = buildCognitiveProgressPlot(newestFirst);
    expect(plot.runCount).toBe(100);
    expect(plot.timedRunCount).toBe(100);
    expect(plot.latestMedianSpan).toBe(6);
    expect(plot.latestMedianRecallMs).toBe(500);
    expect(plot.baselineMedianSpan).toBe(5);
    expect(plot.baselineMedianRecallMs).toBe(600);
    expect(plot.spanMarkers.length).toBe(1);
    expect(plot.spanMarkers[0].runNumber).toBe(100);
    expect(plot.paceMarkers.length).toBe(1);
    expect(plot.paceMarkers[0].runNumber).toBe(100);
    expect(plot.xLabels.map(l => [l.label, l.anchor])).toEqual([
      ['#1', 'start'],
      ['#50', 'middle'],
      ['#100', 'end'],
    ]);
  });
});
