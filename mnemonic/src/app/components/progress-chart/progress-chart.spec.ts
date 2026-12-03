import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RunRecord } from '../../models/stats.model';
import { ProgressChartComponent } from './progress-chart';

@Component({
  imports: [ProgressChartComponent],
  template: `<app-progress-chart [runs]="runs()" [modeLabel]="modeLabel()" />`,
})
class TestHostComponent {
  readonly runs = signal<readonly RunRecord[]>([]);
  readonly modeLabel = signal('Classic');
}

function makeRun(
  idx: number,
  maxSpan: number,
  recallMsPerTile: number | null
): RunRecord {
  return {
    id: `run-${idx}`,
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

describe('ProgressChartComponent', () => {
  let fixture: ComponentFixture<TestHostComponent>;
  let host: TestHostComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TestHostComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();

    fixture = TestBed.createComponent(TestHostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('hides the figure when zero runs exist', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.chart-figure')).toBeNull();
    expect(el.querySelector('svg')).toBeNull();
  });

  it('renders a warm-up baseline caption without an SVG at 1 run', () => {
    host.runs.set([makeRun(1, 4, 620)]);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const fig = el.querySelector('.chart-figure.chart-warmup');
    expect(fig).not.toBeNull();
    expect(el.querySelector('svg')).toBeNull();
    expect(fig?.textContent).toContain('Baseline span 4');
    expect(fig?.textContent).toContain('620 ms/tile');
    expect(fig?.textContent).toContain('Finish 1 more ranked Classic run');
  });

  it('renders an accessible dual-axis SVG with non-empty paths for 2+ timed runs', () => {
    host.runs.set([
      makeRun(3, 6, 510),
      makeRun(2, 5, 590),
      makeRun(1, 4, 700),
    ]);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const svg = el.querySelector('svg.chart-svg') as SVGSVGElement | null;
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('focusable')).toBe('false');

    const paths = Array.from(svg!.querySelectorAll('path'));
    expect(paths.length).toBe(3);
    for (const p of paths) {
      expect((p.getAttribute('d') ?? '').trim().length).toBeGreaterThan(0);
    }

    expect(svg!.querySelectorAll('.chart-span-point').length).toBe(3);
    expect(svg!.querySelectorAll('.chart-pace-point').length).toBe(3);
    const axisSpans = Array.from(svg!.querySelectorAll('.chart-axis-span')).map(el => el.textContent?.trim());
    expect(axisSpans).toEqual(['6', '5', '4']);
    const caption = el.querySelector('.chart-caption')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    expect(caption).toContain('Latest: span 6 · 510 ms/tile');
    expect(caption).toContain('3-run median: span 5 · 590 ms/tile');
  });

  it('omits pace path when migrated runs lack timing data', () => {
    host.runs.set([
      makeRun(2, 5, null),
      makeRun(1, 3, null),
    ]);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const svg = el.querySelector('svg.chart-svg') as SVGSVGElement;
    expect(svg.querySelector('.chart-span-line')).not.toBeNull();
    expect(svg.querySelector('.chart-pace-line')).toBeNull();
    expect(svg.querySelectorAll('path').length).toBe(2);
    expect(el.querySelector('.chart-caption')?.textContent).toContain('play 2 timed runs to plot recall pace');
  });

  it('renders endpoint-only markers and full-history baseline comparison for 100 runs', () => {
    const newestFirst: RunRecord[] = [];
    for (let r = 100; r >= 1; r--) {
      newestFirst.push(makeRun(r, r > 50 ? 7 : 3, r > 50 ? 480 : 760));
    }
    host.runs.set(newestFirst);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const svg = el.querySelector('svg.chart-svg') as SVGSVGElement;
    expect(svg.querySelectorAll('.chart-span-point').length).toBe(1);
    expect(svg.querySelectorAll('.chart-pace-point').length).toBe(1);
    const caption = el.querySelector('.chart-caption')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    expect(caption).toContain('Latest: span 7 · 480 ms/tile');
    expect(caption).toContain('5-run median: span 7 · 480 ms/tile');
    expect(caption).toContain('Base (100 runs): span 5 · 620 ms/tile');
  });
});
