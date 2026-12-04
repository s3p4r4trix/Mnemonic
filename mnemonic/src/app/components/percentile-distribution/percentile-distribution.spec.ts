import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PercentileSummary } from '../../models/percentile.model';
import { PercentileDistributionComponent } from './percentile-distribution';

function makeSummary(overrides: Partial<PercentileSummary> = {}): PercentileSummary {
  return {
    runKind: 'ranked',
    mode: 'classic',
    dateKeyOrAll: 'all',
    bucketWidth: 5,
    totalRuns: 20,
    minSampleSize: 10,
    scoreBucket: 15,
    percentile: 82,
    buckets: [
      { scoreBucket: 5, count: 6 },
      { scoreBucket: 10, count: 8 },
      { scoreBucket: 15, count: 4 },
      { scoreBucket: 20, count: 2 },
    ],
    ...overrides,
  };
}

describe('PercentileDistributionComponent', () => {
  let fixture: ComponentFixture<PercentileDistributionComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PercentileDistributionComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();

    fixture = TestBed.createComponent(PercentileDistributionComponent);
  });

  it('renders nothing when summary is null', () => {
    fixture.componentRef.setInput('summary', null);
    fixture.componentRef.setInput('label', 'Classic');
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('.chart-figure')).toBeNull();
  });

  it('renders baseline progress without SVG when totalRuns < minSampleSize', () => {
    fixture.componentRef.setInput(
      'summary',
      makeSummary({ totalRuns: 4, percentile: null })
    );
    fixture.componentRef.setInput('label', 'Classic');
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.chart-baseline-pending')?.textContent).toContain('4 / 10 runs');
    expect(host.querySelector('svg')).toBeNull();
  });

  it('renders aria-hidden histogram SVG with non-empty paths and percentile caption at >= 10 runs', () => {
    fixture.componentRef.setInput('summary', makeSummary());
    fixture.componentRef.setInput('label', 'Classic');
    fixture.componentRef.setInput('unitLabel', 'pts');
    fixture.componentRef.setInput('userValue', 16);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const svg = host.querySelector('svg.chart-svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('aria-hidden')).toBe('true');

    const paths = Array.from(svg?.querySelectorAll('path') ?? []);
    expect(paths.length).toBeGreaterThanOrEqual(2);
    for (const p of paths) {
      expect((p.getAttribute('d') ?? '').trim().length).toBeGreaterThan(0);
    }

    const caption = host.querySelector('.chart-caption')?.textContent ?? '';
    expect(caption).toContain('Your score (16 pts): Top 18% (82nd percentile · 20 runs)');
  });

  it('merges >16 Span Test buckets and labels the inclusive upper tenth on the right axis', () => {
    const buckets = Array.from({ length: 20 }, (_, i) => ({
      scoreBucket: 40 + i,
      count: 1,
    }));
    fixture.componentRef.setInput(
      'summary',
      makeSummary({
        runKind: 'span-test',
        mode: 'strict',
        bucketWidth: 1,
        totalRuns: 20,
        scoreBucket: 50,
        percentile: 55,
        buckets,
      })
    );
    fixture.componentRef.setInput('label', 'Span Test');
    fixture.componentRef.setInput('unitLabel', 'tiles');
    fixture.componentRef.setInput('userValue', 5.0);
    fixture.detectChanges();

    const texts = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('svg.chart-svg text')
    ).map(el => el.textContent?.trim());
    expect(texts).toEqual(['4.0', '5.9 tiles']);
  });
});
