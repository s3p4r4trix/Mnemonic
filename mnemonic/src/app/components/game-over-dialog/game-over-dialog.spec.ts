import {provideZonelessChangeDetection} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {MatDialogRef} from '@angular/material/dialog';
import {DAILY_STORAGE_KEY_V1, DailyChallengeService} from '../../services/daily-challenge.service';
import {DECOYS_STORAGE_KEY, GameService} from '../../services/game.service';
import {HAPTICS_STORAGE_KEY} from '../../services/haptics.service';
import {
  PERCENTILE_API_BASE_URL_TOKEN,
  PercentileService,
} from '../../services/percentile.service';
import {
  STATS_STORAGE_KEY,
  STATS_STORAGE_KEY_V2,
  STATS_STORAGE_KEY_V3,
  STATS_STORAGE_KEY_V4,
  STATS_STORAGE_KEY_V5,
  STATS_STORAGE_KEY_V6,
} from '../../services/stats.service';

import {GameOverDialogComponent} from './game-over-dialog';

describe('GameOverDialogComponent', () => {
  let component: GameOverDialogComponent;
  let fixture: ComponentFixture<GameOverDialogComponent>;
  let dialogRefSpy: jasmine.SpyObj<MatDialogRef<GameOverDialogComponent>>;
  let gameService: GameService;
  let dailyService: DailyChallengeService;
  let originalClipboardDescriptor: PropertyDescriptor | undefined;

  beforeEach(async () => {
    originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    localStorage.removeItem(DAILY_STORAGE_KEY_V1);
    localStorage.removeItem(DECOYS_STORAGE_KEY);
    localStorage.removeItem(HAPTICS_STORAGE_KEY);
    localStorage.removeItem(STATS_STORAGE_KEY);
    localStorage.removeItem(STATS_STORAGE_KEY_V2);
    localStorage.removeItem(STATS_STORAGE_KEY_V3);
    localStorage.removeItem(STATS_STORAGE_KEY_V4);
    localStorage.removeItem(STATS_STORAGE_KEY_V5);
    localStorage.removeItem(STATS_STORAGE_KEY_V6);
    dialogRefSpy = jasmine.createSpyObj('MatDialogRef', ['close']);

    await TestBed.configureTestingModule({
      imports: [GameOverDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MatDialogRef, useValue: dialogRefSpy }
      ]
    })
      .compileComponents();

    gameService = TestBed.inject(GameService);
    dailyService = TestBed.inject(DailyChallengeService);
    fixture = TestBed.createComponent(GameOverDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    if (originalClipboardDescriptor) {
      Object.defineProperty(navigator, 'clipboard', originalClipboardDescriptor);
    } else {
      delete (navigator as unknown as Record<string, unknown>)['clipboard'];
    }
    localStorage.removeItem(DAILY_STORAGE_KEY_V1);
    localStorage.removeItem(DECOYS_STORAGE_KEY);
    localStorage.removeItem(HAPTICS_STORAGE_KEY);
    localStorage.removeItem(STATS_STORAGE_KEY);
    localStorage.removeItem(STATS_STORAGE_KEY_V2);
    localStorage.removeItem(STATS_STORAGE_KEY_V3);
    localStorage.removeItem(STATS_STORAGE_KEY_V4);
    localStorage.removeItem(STATS_STORAGE_KEY_V5);
    localStorage.removeItem(STATS_STORAGE_KEY_V6);
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should close dialog with "play_again" on onPlayAgain()', () => {
    component.onPlayAgain();
    expect(dialogRefSpy.close).toHaveBeenCalledWith('play_again');
  });

  it('should close dialog with "retry" on onRetryLevel()', () => {
    component.onRetryLevel();
    expect(dialogRefSpy.close).toHaveBeenCalledWith('retry');
  });

  it('should close dialog with undefined on onClose()', () => {
    component.onClose();
    expect(dialogRefSpy.close).toHaveBeenCalledWith();
  });

  it('should show Copy Result and Replay Daily without Retry Level on Daily Challenge completion', async () => {
    const date = new Date(2026, 10, 26, 10, 0);
    gameService.startDailyChallenge(date);
    const seq1 = [...gameService.getSequence()];
    gameService.gameState.set('input');
    seq1.forEach(id => gameService.handlePlayerTileClick(id));
    gameService.advanceToNextRound();

    const seq2 = [...gameService.getSequence()];
    const wrong2 = gameService.tiles().find(t => !seq2.includes(t.id))!;
    gameService.gameState.set('input');
    seq2.slice(0, seq2.length - 1).forEach(id => gameService.handlePlayerTileClick(id));
    gameService.handlePlayerTileClick(wrong2.id);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const text = host.textContent ?? '';
    expect(text).toContain('Daily Challenge Complete');
    expect(text).toContain('Daily Streak: 1d');
    expect(host.querySelector('.round-strip')?.textContent?.trim()).toBe('🟩🟥');
    const buttonTexts = Array.from(host.querySelectorAll('button')).map(b => b.textContent?.trim());
    expect(buttonTexts).not.toContain('Retry Level');
    expect(buttonTexts).toContain('Replay Daily');

    const clipboardSpy = jasmine.createSpy('writeText').and.returnValue(Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: clipboardSpy },
      configurable: true,
    });

    await component.onCopyDailyResult();
    fixture.detectChanges();

    expect(clipboardSpy).toHaveBeenCalledWith(dailyService.getShareText('2026-11-26'));
    expect(component.copyState()).toBe('copied');
    expect(host.querySelector('#copy-daily-result-button')?.textContent?.trim()).toBe('Copied!');

    component.onReplayDaily();
    expect(dialogRefSpy.close).toHaveBeenCalledWith('replay_daily');
  });

  it('should label Copy Official Result on unranked replay and render selectable fallback when clipboard fails', async () => {
    const date = new Date(2026, 10, 26, 10, 0);
    dailyService.recordRun({
      date: '2026-11-26',
      score: 6,
      level: 2,
      maxSpan: 3,
      bestStreak: 1,
      inSequenceTiles: 3,
      outOfSequenceTiles: 0,
      roundOutcomes: ['perfect', 'fail'],
    });

    gameService.startDailyChallenge(date);
    const seq1 = [...gameService.getSequence()];
    const wrong1 = gameService.tiles().find(t => !seq1.includes(t.id))!;
    gameService.gameState.set('input');
    seq1.slice(0, seq1.length - 1).forEach(id => gameService.handlePlayerTileClick(id));
    gameService.handlePlayerTileClick(wrong1.id);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const text = host.textContent ?? '';
    expect(text).toContain('Daily Replay Complete');
    expect(text).toContain('official result: 6 pts, Lvl 2');
    expect(host.querySelector('#copy-daily-result-button')?.textContent?.trim()).toBe('Copy Official Result');

    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true,
    });
    await component.onCopyDailyResult();
    fixture.detectChanges();

    expect(component.copyState()).toBe('error');
    const fallback = host.querySelector('textarea.share-fallback') as HTMLTextAreaElement | null;
    expect(fallback).not.toBeNull();
    expect(fallback?.value).toContain('Score: 6');
  });

  it('should render inline SVG icons on dialog pills and actions and swap copy icon to check on Copied!', async () => {
    const host = fixture.nativeElement as HTMLElement;
    gameService.lastRunWasNewBest.set(true);
    fixture.detectChanges();

    expect(host.querySelector('.new-best-pill app-icon[data-icon="trophy"] svg')).not.toBeNull();
    const retryBtn = Array.from(host.querySelectorAll('button')).find(
      b => b.textContent?.trim() === 'Retry Level'
    );
    const playBtn = Array.from(host.querySelectorAll('button')).find(
      b => b.textContent?.trim() === 'Play Again'
    );
    const closeBtn = Array.from(host.querySelectorAll('button')).find(
      b => b.textContent?.trim() === 'Close'
    );
    expect(retryBtn?.querySelector('app-icon[data-icon="retry"] svg')).not.toBeNull();
    expect(playBtn?.querySelector('app-icon[data-icon="play"] svg')).not.toBeNull();
    expect(closeBtn?.querySelector('svg')).toBeNull();

    const date = new Date(2026, 10, 26, 10, 0);
    gameService.startDailyChallenge(date);
    const seq1 = [...gameService.getSequence()];
    gameService.gameState.set('input');
    seq1.forEach(id => gameService.handlePlayerTileClick(id));
    gameService.advanceToNextRound();

    const seq2 = [...gameService.getSequence()];
    const wrong = gameService.tiles().find(t => !seq2.includes(t.id))!;
    gameService.gameState.set('input');
    seq2.slice(0, seq2.length - 1).forEach(id => gameService.handlePlayerTileClick(id));
    gameService.handlePlayerTileClick(wrong.id);
    fixture.detectChanges();

    expect(host.querySelector('.daily-streak-pill app-icon[data-icon="flame"] svg')).not.toBeNull();
    expect(host.querySelector('#copy-daily-result-button app-icon[data-icon="copy"] svg')).not.toBeNull();
    const replayBtn = Array.from(host.querySelectorAll('button')).find(
      b => b.textContent?.trim() === 'Replay Daily'
    );
    expect(replayBtn?.querySelector('app-icon[data-icon="retry"] svg')).not.toBeNull();

    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: jasmine.createSpy('writeText').and.returnValue(Promise.resolve()) },
      configurable: true,
    });
    await component.onCopyDailyResult();
    fixture.detectChanges();
    expect(host.querySelector('#copy-daily-result-button app-icon[data-icon="check"] svg')).not.toBeNull();
  });

  it('shows Replay and Decoys status for ranked runs and hides them on unranked retry and Daily Challenge', () => {
    const host = fixture.nativeElement as HTMLElement;

    gameService.startGame();
    gameService.gameState.set('over');
    fixture.detectChanges();
    expect(host.querySelector('#game-over-replay-status')?.textContent?.trim()).toBe('Replay lifeline: Unused');
    expect(host.querySelector('#game-over-decoys-status')?.textContent?.trim()).toBe('Decoys: Off');

    gameService.setDecoysEnabled(true);
    gameService.startGame();
    gameService.gameState.set('input');
    expect(gameService.replaySequence()).toBeTrue();
    gameService.gameState.set('over');
    // Toggling Decoys after Game Over must not mutate the finished run's reported status
    gameService.setDecoysEnabled(false);
    fixture.detectChanges();
    expect(host.querySelector('#game-over-replay-status')?.textContent?.trim()).toBe('Replay lifeline: Used');
    expect(host.querySelector('#game-over-decoys-status')?.textContent?.trim()).toBe('Decoys: On (+25%)');

    gameService.retryLastLevel();
    gameService.gameState.set('over');
    fixture.detectChanges();
    expect(host.querySelector('#game-over-replay-status')).toBeNull();
    expect(host.querySelector('#game-over-decoys-status')).toBeNull();

    gameService.startDailyChallenge(new Date(2026, 10, 26, 10, 0));
    gameService.gameState.set('over');
    fixture.detectChanges();
    expect(host.querySelector('#game-over-replay-status')).toBeNull();
    expect(host.querySelector('#game-over-decoys-status')).toBeNull();
  });

  it('shows Avg recall pace only when lastRunRecallMsPerTile is non-null across ranked, Daily, and Retry runs', () => {
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('#game-over-recall-pace')).toBeNull();

    gameService.lastRunRecallMsPerTile.set(530);
    fixture.detectChanges();
    expect(host.querySelector('#game-over-recall-pace')?.textContent?.trim()).toBe('Avg recall pace: 530 ms/tile');

    gameService.startDailyChallenge(new Date(2026, 10, 26, 10, 0));
    gameService.lastRunRecallMsPerTile.set(610);
    gameService.gameState.set('over');
    fixture.detectChanges();
    expect(host.querySelector('#game-over-recall-pace')?.textContent?.trim()).toBe('Avg recall pace: 610 ms/tile');

    gameService.lastRunRecallMsPerTile.set(null);
    fixture.detectChanges();
    expect(host.querySelector('#game-over-recall-pace')).toBeNull();
  });

  it('shows #copy-ranked-result-button on ranked runs, copies link card, and hides on unranked retry', async () => {
    const host = fixture.nativeElement as HTMLElement;
    const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    Object.defineProperty(window, 'matchMedia', {
      value: () => ({ matches: false }),
      configurable: true,
    });
    const clipboardSpy = jasmine.createSpy('writeText').and.resolveTo();
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: clipboardSpy },
      configurable: true,
    });

    try {
      gameService.setMode('reverse');
      gameService.setSpeedPreset('speed');
      gameService.setDecoysEnabled(true);
      gameService.startGame();
      gameService.score.set(48);
      gameService.currentLevel.set(4);
      gameService.maxClearedSpan.set(5);
      gameService.roundOutcomes.set(['perfect', 'partial', 'fail']);
      gameService.gameState.set('over');
      fixture.detectChanges();

      const btn = host.querySelector('#copy-ranked-result-button') as HTMLButtonElement | null;
      expect(btn).not.toBeNull();
      expect(btn?.textContent?.trim()).toBe('Copy Result');
      expect(btn?.querySelector('app-icon[data-icon="copy"] svg')).not.toBeNull();

      await component.onShareOrCopyResult();
      fixture.detectChanges();

      expect(clipboardSpy).toHaveBeenCalledTimes(1);
      const copiedText = clipboardSpy.calls.mostRecent().args[0] as string;
      expect(copiedText).toContain('Mnemonic Reverse Recall · Speed · Decoys');
      expect(copiedText).toContain('🟩🟨🟥');
      expect(copiedText).toContain('Score: 48 · Lvl 4 · Span 5');
      expect(copiedText).toContain('?c=r.reverse.speed.1.48.4.5');
      expect(btn?.textContent?.trim()).toBe('Copied!');

      // Unranked retry hides #copy-ranked-result-button
      gameService.retryLastLevel();
      gameService.gameState.set('over');
      fixture.detectChanges();
      expect(host.querySelector('#copy-ranked-result-button')).toBeNull();
    } finally {
      if (originalMatchMedia) {
        Object.defineProperty(window, 'matchMedia', originalMatchMedia);
      }
    }
  });

  it('renders challenge outcome pill across beat, tied, and short states and adapts to mobile native share', async () => {
    const host = fixture.nativeElement as HTMLElement;
    const originalShare = Object.getOwnPropertyDescriptor(navigator, 'share');
    const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    const shareSpy = jasmine.createSpy('share').and.resolveTo();

    Object.defineProperty(navigator, 'share', {
      value: shareSpy,
      configurable: true,
    });
    Object.defineProperty(window, 'matchMedia', {
      value: (query: string) => ({ matches: query === '(pointer: coarse)' }),
      configurable: true,
    });

    try {
      gameService.startGame();
      gameService.lastRunChallengeOutcome.set({ status: 'beat', delta: 14, targetScore: 42 });
      gameService.gameState.set('over');
      fixture.detectChanges();

      const pill = host.querySelector('#challenge-outcome-pill') as HTMLElement;
      expect(pill.classList.contains('is-beat')).toBeTrue();
      expect(pill.textContent?.trim()).toBe('Challenge Beaten! (+14 vs 42 pts)');
      expect(pill.querySelector('app-icon[data-icon="trophy"] svg')).not.toBeNull();

      const shareBtn = host.querySelector('#copy-ranked-result-button') as HTMLButtonElement;
      expect(shareBtn.textContent?.trim()).toBe('Share Result');
      expect(shareBtn.querySelector('app-icon[data-icon="share"] svg')).not.toBeNull();

      await component.onShareOrCopyResult();
      expect(shareSpy).toHaveBeenCalledTimes(1);

      gameService.lastRunChallengeOutcome.set({ status: 'tied', delta: 0, targetScore: 42 });
      fixture.detectChanges();
      expect(host.querySelector('#challenge-outcome-pill')?.classList.contains('is-tied')).toBeTrue();
      expect(host.querySelector('#challenge-outcome-pill')?.textContent?.trim()).toBe('Tied Challenge! (42 pts)');

      gameService.lastRunChallengeOutcome.set({ status: 'short', delta: 6, targetScore: 42 });
      fixture.detectChanges();
      expect(host.querySelector('#challenge-outcome-pill')?.classList.contains('is-short')).toBeTrue();
      expect(host.querySelector('#challenge-outcome-pill')?.textContent?.trim()).toBe('Target: 42 pts (6 short)');
      expect(host.querySelector('#challenge-outcome-pill app-icon')).toBeNull();
    } finally {
      if (originalShare) {
        Object.defineProperty(navigator, 'share', originalShare);
      } else {
        delete (navigator as unknown as Record<string, unknown>)['share'];
      }
      if (originalMatchMedia) {
        Object.defineProperty(window, 'matchMedia', originalMatchMedia);
      }
    }
  });

  it('shows #game-over-global-percentile only when PercentileService resolves for a ranked/daily run', async () => {
    const fetchSpy = spyOn(globalThis, 'fetch').and.resolveTo(
      new Response(
        JSON.stringify({
          runKind: 'ranked',
          mode: 'classic',
          dateKeyOrAll: 'all',
          bucketWidth: 5,
          totalRuns: 20,
          minSampleSize: 10,
          scoreBucket: 15,
          percentile: 82,
          buckets: [{ scoreBucket: 15, count: 20 }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [GameOverDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MatDialogRef, useValue: dialogRefSpy },
        { provide: PERCENTILE_API_BASE_URL_TOKEN, useValue: 'https://api.example.com' },
      ],
    }).compileComponents();

    const pService = TestBed.inject(PercentileService);
    const gService = TestBed.inject(GameService);
    const localFixture = TestBed.createComponent(GameOverDialogComponent);
    const host = localFixture.nativeElement as HTMLElement;
    localFixture.detectChanges();
    expect(host.querySelector('#game-over-global-percentile')).toBeNull();

    await pService.submitCompletedRun({
      runKind: 'ranked',
      mode: 'classic',
      dateKeyOrAll: 'all',
      score: 16,
      level: 3,
      speedPreset: 'normal',
      usedDecoys: false,
      elapsedMs: 25000,
    });
    localFixture.detectChanges();
    expect(fetchSpy).toHaveBeenCalled();
    expect(host.querySelector('#game-over-global-percentile')?.textContent?.trim()).toBe(
      'Global rank: Top 18% (82nd percentile · 20 runs)'
    );

    gService.isUnrankedRetry.set(true);
    localFixture.detectChanges();
    expect(host.querySelector('#game-over-global-percentile')).toBeNull();
    localFixture.destroy();
  });
});
