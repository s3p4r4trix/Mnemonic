import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogRef } from '@angular/material/dialog';
import { SPAN_TEST_STORAGE_KEY } from '../../models/span-test.model';
import { GameService } from '../../services/game.service';
import {
  PERCENTILE_API_BASE_URL_TOKEN,
  PercentileService,
} from '../../services/percentile.service';
import { SpanTestService } from '../../services/span-test.service';
import { SpanTestDialogComponent } from './span-test-dialog';

describe('SpanTestDialogComponent', () => {
  let fixture: ComponentFixture<SpanTestDialogComponent>;
  let gameService: GameService;
  let spanTestService: SpanTestService;
  let dialogRefSpy: jasmine.SpyObj<MatDialogRef<SpanTestDialogComponent>>;

  beforeEach(async () => {
    localStorage.removeItem(SPAN_TEST_STORAGE_KEY);
    dialogRefSpy = jasmine.createSpyObj('MatDialogRef', ['close']);

    await TestBed.configureTestingModule({
      imports: [SpanTestDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        GameService,
        SpanTestService,
        { provide: MatDialogRef, useValue: dialogRefSpy },
      ],
    }).compileComponents();

    gameService = TestBed.inject(GameService);
    spanTestService = TestBed.inject(SpanTestService);
    const { record, isNewBestSpan } = spanTestService.recordTest([
      { round: 1, span: 4, passed: true, isReversal: false },
      { round: 2, span: 5, passed: false, isReversal: true },
      { round: 3, span: 4, passed: true, isReversal: false },
      { round: 4, span: 4, passed: true, isReversal: true },
      { round: 5, span: 5, passed: false, isReversal: true },
      { round: 6, span: 4, passed: true, isReversal: false },
      { round: 7, span: 4, passed: true, isReversal: true },
      { round: 8, span: 5, passed: true, isReversal: false },
      { round: 9, span: 5, passed: false, isReversal: true },
      { round: 10, span: 4, passed: true, isReversal: false },
    ]);
    gameService.lastSpanTestRecord.set(record);
    gameService.lastSpanTestWasNewBest.set(isNewBestSpan);

    fixture = TestBed.createComponent(SpanTestDialogComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
    localStorage.removeItem(SPAN_TEST_STORAGE_KEY);
  });

  it('renders converged span, summary cards, staircase & Corsi SVGs, and educational disclaimer', () => {
    const host = fixture.nativeElement as HTMLElement;
    const text = host.textContent ?? '';

    expect(text).toContain('Span Test Complete');
    expect(text).toContain('New Best Span!');
    expect(text).toContain('4.6');
    expect(text).toContain('Max Cleared');
    expect(text).toContain('7 / 10');
    expect(text).toContain('Not a clinical or medical score');

    const chartSvgs = Array.from(host.querySelectorAll('figure svg.chart-svg'));
    expect(chartSvgs.length).toBe(2);
    for (const svg of chartSvgs) {
      expect(svg.getAttribute('aria-hidden')).toBe('true');
      const paths = Array.from(svg.querySelectorAll('path'));
      expect(paths.length).toBeGreaterThan(0);
      for (const path of paths) {
        expect((path.getAttribute('d') ?? '').trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('updates Corsi comparison summary and persists optional age bracket selection', () => {
    const host = fixture.nativeElement as HTMLElement;
    const select = host.querySelector('#span-age-bracket') as HTMLSelectElement;
    expect(select.value).toBe('');

    select.value = '30-39';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(spanTestService.ageBracket()).toBe('30-39');
    expect(host.textContent).toContain('Below the 30–39 yrs reference band');
    expect(host.querySelector('circle.corsi-selected-dot')).not.toBeNull();
  });

  it('pre-selects a persisted age bracket in #span-age-bracket when dialog opens', () => {
    spanTestService.setAgeBracket('50-59');
    const reopened = TestBed.createComponent(SpanTestDialogComponent);
    reopened.detectChanges();

    const reopenedHost = reopened.nativeElement as HTMLElement;
    const select = reopenedHost.querySelector('#span-age-bracket') as HTMLSelectElement;
    expect(select.value).toBe('50-59');
    expect(reopenedHost.textContent).toContain('Within the 50–59 yrs reference band');
    reopened.destroy();
  });

  it('closes cleanly on Close and emits retest on Retest Span', () => {
    const host = fixture.nativeElement as HTMLElement;
    const closeBtn = Array.from(host.querySelectorAll('button')).find(
      b => b.textContent?.trim() === 'Close'
    )!;
    closeBtn.click();
    expect(dialogRefSpy.close).toHaveBeenCalledWith();

    (host.querySelector('#retest-span-button') as HTMLButtonElement).click();
    expect(dialogRefSpy.close).toHaveBeenCalledWith('retest');
  });

  it('shows #span-test-global-percentile when Span Test percentile resolves', async () => {
    spyOn(globalThis, 'fetch').and.resolveTo(
      new Response(
        JSON.stringify({
          runKind: 'span-test',
          mode: 'strict',
          dateKeyOrAll: 'all',
          bucketWidth: 1,
          totalRuns: 15,
          minSampleSize: 10,
          scoreBucket: 46,
          percentile: 64,
          buckets: [{ scoreBucket: 46, count: 15 }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [SpanTestDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        GameService,
        SpanTestService,
        { provide: MatDialogRef, useValue: dialogRefSpy },
        { provide: PERCENTILE_API_BASE_URL_TOKEN, useValue: 'https://api.example.com' },
      ],
    }).compileComponents();

    const sService = TestBed.inject(SpanTestService);
    const gService = TestBed.inject(GameService);
    const pService = TestBed.inject(PercentileService);
    const { record } = sService.recordTest([{ round: 1, span: 4, passed: true, isReversal: false }]);
    gService.lastSpanTestRecord.set(record);

    const localFixture = TestBed.createComponent(SpanTestDialogComponent);
    await pService.submitCompletedRun({
      runKind: 'span-test',
      mode: 'strict',
      dateKeyOrAll: 'all',
      score: 0,
      level: 10,
      convergedSpan: 4.6,
      speedPreset: 'normal',
      usedDecoys: false,
      elapsedMs: 32000,
    });
    localFixture.detectChanges();

    const host = localFixture.nativeElement as HTMLElement;
    expect(host.querySelector('#span-test-global-percentile')?.textContent?.trim()).toBe(
      'Global rank: Top 36% (64th percentile · 15 runs)'
    );
    localFixture.destroy();
  });
});
