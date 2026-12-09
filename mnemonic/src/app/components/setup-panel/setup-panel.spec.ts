import {provideZonelessChangeDetection} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {MatDialog} from '@angular/material/dialog';
import {MODE_BRIEFINGS_STORAGE_KEY} from '../../models/mode-briefing.model';
import {
  MAX_PRACTICE_LEVEL,
  MIN_PRACTICE_LEVEL,
  PRACTICE_LEVEL_STORAGE_KEY,
} from '../../models/practice.model';
import {SPAN_TEST_STORAGE_KEY} from '../../models/span-test.model';
import {DAILY_STORAGE_KEY_V1} from '../../services/daily-challenge.service';
import {DECOYS_STORAGE_KEY, GameService, SPEED_PRESET_STORAGE_KEY} from '../../services/game.service';
import {ModeBriefingService} from '../../services/mode-briefing.service';
import {
  STATS_STORAGE_KEY,
  STATS_STORAGE_KEY_V2,
  STATS_STORAGE_KEY_V3,
  STATS_STORAGE_KEY_V4,
  STATS_STORAGE_KEY_V5,
  STATS_STORAGE_KEY_V6,
} from '../../services/stats.service';
import {SetupPanelComponent} from './setup-panel';

describe('SetupPanelComponent', () => {
  let fixture: ComponentFixture<SetupPanelComponent>;
  let gameService: GameService;
  let briefingService: ModeBriefingService;

  beforeEach(async () => {
    localStorage.removeItem(STATS_STORAGE_KEY);
    localStorage.removeItem(STATS_STORAGE_KEY_V2);
    localStorage.removeItem(STATS_STORAGE_KEY_V3);
    localStorage.removeItem(STATS_STORAGE_KEY_V4);
    localStorage.removeItem(STATS_STORAGE_KEY_V5);
    localStorage.removeItem(STATS_STORAGE_KEY_V6);
    localStorage.removeItem(DAILY_STORAGE_KEY_V1);
    localStorage.removeItem(SPAN_TEST_STORAGE_KEY);
    localStorage.removeItem(MODE_BRIEFINGS_STORAGE_KEY);
    localStorage.removeItem(SPEED_PRESET_STORAGE_KEY);
    localStorage.removeItem(DECOYS_STORAGE_KEY);
    localStorage.removeItem(PRACTICE_LEVEL_STORAGE_KEY);

    await TestBed.configureTestingModule({
      imports: [SetupPanelComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();

    gameService = TestBed.inject(GameService);
    briefingService = TestBed.inject(ModeBriefingService);
    fixture = TestBed.createComponent(SetupPanelComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    TestBed.inject(MatDialog).closeAll();
    fixture.destroy();
    localStorage.removeItem(STATS_STORAGE_KEY);
    localStorage.removeItem(STATS_STORAGE_KEY_V2);
    localStorage.removeItem(STATS_STORAGE_KEY_V3);
    localStorage.removeItem(STATS_STORAGE_KEY_V4);
    localStorage.removeItem(STATS_STORAGE_KEY_V5);
    localStorage.removeItem(STATS_STORAGE_KEY_V6);
    localStorage.removeItem(DAILY_STORAGE_KEY_V1);
    localStorage.removeItem(SPAN_TEST_STORAGE_KEY);
    localStorage.removeItem(MODE_BRIEFINGS_STORAGE_KEY);
    localStorage.removeItem(SPEED_PRESET_STORAGE_KEY);
    localStorage.removeItem(DECOYS_STORAGE_KEY);
    localStorage.removeItem(PRACTICE_LEVEL_STORAGE_KEY);
  });

  it('toggles Practice sandbox controls with flask icon and updates primary CTA', () => {
    const host = fixture.nativeElement as HTMLElement;
    const practiceBtn = host.querySelector('#practice-toggle-button') as HTMLButtonElement;
    const primaryBtn = host.querySelector('#start-primary-button') as HTMLButtonElement;

    expect(practiceBtn.getAttribute('role')).toBe('switch');
    expect(practiceBtn.getAttribute('aria-checked')).toBe('false');
    expect(practiceBtn.querySelector('app-icon[data-icon="flask"] svg')).not.toBeNull();
    expect(practiceBtn.querySelector('.switch-track[aria-hidden="true"] .switch-thumb')).not.toBeNull();
    expect(host.querySelector('#span-test-button .switch-track')).toBeNull();
    expect(host.querySelector('.practice-controls')).toBeNull();
    expect(primaryBtn.textContent?.trim()).toBe('Start Game');

    practiceBtn.click();
    fixture.detectChanges();

    expect(practiceBtn.getAttribute('aria-checked')).toBe('true');
    expect(practiceBtn.classList.contains('active')).toBeTrue();
    expect(host.classList.contains('is-practice-open')).toBeTrue();
    expect(host.querySelector('.practice-controls')).not.toBeNull();
    expect(primaryBtn.textContent?.trim()).toBe('Start Practice');
    expect(host.querySelector('.stepper-readout')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Level 3 3×3 · 5 tiles'
    );
  });

  it('renders mode-aware millisecond hints on speed preset pills', () => {
    const host = fixture.nativeElement as HTMLElement;
    const readHints = () =>
      Array.from(host.querySelectorAll('.speed-pill-hint')).map(el => el.textContent?.trim());

    expect(readHints()).toEqual(['950 ms · x0.8', '700 ms · x1', '450 ms · x1.25']);

    // Switch to Flash (spatial-flash) mode -> hints show full-flash durations
    const modePills = host.querySelectorAll<HTMLButtonElement>('.mode-selector .mode-pill');
    modePills[3].click();
    fixture.detectChanges();
    expect(readHints()).toEqual(['1300 ms · x0.8', '1000 ms · x1', '650 ms · x1.25']);

    // Switch back to Reverse (sequential) -> hints restore per-tile durations
    modePills[1].click();
    fixture.detectChanges();
    expect(readHints()).toEqual(['950 ms · x0.8', '700 ms · x1', '450 ms · x1.25']);
  });

  it('steps practice level within bounds, disables limit buttons, and preserves config on mode change', () => {
    const host = fixture.nativeElement as HTMLElement;
    (host.querySelector('#practice-toggle-button') as HTMLButtonElement).click();
    fixture.detectChanges();

    const downBtn = host.querySelector('#practice-level-down') as HTMLButtonElement;
    const upBtn = host.querySelector('#practice-level-up') as HTMLButtonElement;

    downBtn.click();
    downBtn.click();
    fixture.detectChanges();

    expect(gameService.practiceLevel()).toBe(MIN_PRACTICE_LEVEL);
    expect(downBtn.disabled).toBeTrue();
    expect(host.querySelector('.stepper-readout')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Level 1 3×3 · 3 tiles'
    );
    expect(localStorage.getItem(PRACTICE_LEVEL_STORAGE_KEY)).toBe('1');

    upBtn.click();
    fixture.detectChanges();
    expect(gameService.practiceLevel()).toBe(2);
    expect(downBtn.disabled).toBeFalse();

    const modePills = host.querySelectorAll<HTMLButtonElement>('.mode-selector .mode-pill');
    modePills[1].click();
    fixture.detectChanges();
    expect(gameService.mode()).toBe('reverse');
    expect(gameService.practiceEnabled()).toBeTrue();
    expect(gameService.practiceLevel()).toBe(2);

    gameService.setPracticeLevel(MAX_PRACTICE_LEVEL);
    fixture.detectChanges();
    expect(upBtn.disabled).toBeTrue();
    expect(host.querySelector('.stepper-readout')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Level 50 8×8 · 30 tiles'
    );
  });

  it('invokes startPractice when Practice is enabled and startGame when disabled when briefings are dismissed', () => {
    briefingService.dismissAll();
    const host = fixture.nativeElement as HTMLElement;
    const startGameSpy = spyOn(gameService, 'startGame').and.callThrough();
    const startPracticeSpy = spyOn(gameService, 'startPractice').and.callThrough();

    (host.querySelector('#start-primary-button') as HTMLButtonElement).click();
    expect(startGameSpy).toHaveBeenCalledTimes(1);
    expect(startPracticeSpy).not.toHaveBeenCalled();

    gameService.gameState.set('idle');
    (host.querySelector('#practice-toggle-button') as HTMLButtonElement).click();
    fixture.detectChanges();

    (host.querySelector('#start-primary-button') as HTMLButtonElement).click();
    expect(startPracticeSpy).toHaveBeenCalledTimes(1);
  });

  it('shows dismissible first-run briefing dialogs before launching runs', async () => {
    jasmine.clock().install();
    try {
      const host = fixture.nativeElement as HTMLElement;
      const startSpanSpy = spyOn(gameService, 'startSpanTest').and.callThrough();

      // 1. Clicking Span Test before dismissal opens pre-run briefing; Cancel aborts start
      (host.querySelector('#span-test-button') as HTMLButtonElement).click();
      fixture.detectChanges();
      await Promise.resolve();
      expect(startSpanSpy).not.toHaveBeenCalled();
      expect(document.querySelector('app-mode-briefing-dialog')?.textContent).toContain('Adaptive Span Test');

      (document.querySelector('#briefing-cancel-button') as HTMLButtonElement).click();
      jasmine.clock().tick(300);
      await Promise.resolve();
      fixture.detectChanges();
      expect(startSpanSpy).not.toHaveBeenCalled();
      expect(gameService.gameState()).toBe('idle');

      // 2. Re-open, check "Don't show again", and confirm Start -> starts and persists dismissal
      (host.querySelector('#span-test-button') as HTMLButtonElement).click();
      fixture.detectChanges();
      await Promise.resolve();
      const checkbox = document.querySelector('#briefing-dont-show') as HTMLInputElement;
      checkbox.checked = true;
      checkbox.dispatchEvent(new Event('change'));
      (document.querySelector('#briefing-start-button') as HTMLButtonElement).click();
      jasmine.clock().tick(300);
      await Promise.resolve();
      fixture.detectChanges();

      expect(startSpanSpy).toHaveBeenCalledTimes(1);
      expect(briefingService.isDismissed('span-test')).toBeTrue();

      // 3. Subsequent click skips briefing immediately
      gameService.endSpanTest();
      fixture.detectChanges();
      (host.querySelector('#span-test-button') as HTMLButtonElement).click();
      expect(startSpanSpy).toHaveBeenCalledTimes(2);
      gameService.endSpanTest();
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('launches Span Test from #span-test-button with activity icon and hides Retry Level on Span Test over', () => {
    briefingService.dismiss('span-test');
    const host = fixture.nativeElement as HTMLElement;
    const spanBtn = host.querySelector('#span-test-button') as HTMLButtonElement;
    expect(spanBtn.querySelector('app-icon[data-icon="activity"] svg')).not.toBeNull();
    expect(spanBtn.textContent?.trim()).toBe('Span Test');

    const startSpanSpy = spyOn(gameService, 'startSpanTest').and.callThrough();
    spanBtn.click();
    fixture.detectChanges();
    expect(startSpanSpy).toHaveBeenCalledTimes(1);
    expect(gameService.isSpanTest()).toBeTrue();

    gameService.gameState.set('over');
    fixture.detectChanges();
    const buttonTexts = Array.from(host.querySelectorAll('button')).map(b => b.textContent?.trim());
    expect(buttonTexts).not.toContain('Retry Level');
  });

  it('toggles Decoys switch with zap icon, aria-checked, and localStorage persistence', () => {
    const host = fixture.nativeElement as HTMLElement;
    const decoysBtn = host.querySelector('#decoys-toggle-button') as HTMLButtonElement;

    expect(decoysBtn).not.toBeNull();
    expect(decoysBtn.getAttribute('role')).toBe('switch');
    expect(decoysBtn.getAttribute('aria-checked')).toBe('false');
    expect(decoysBtn.classList.contains('active')).toBeFalse();
    expect(decoysBtn.querySelector('app-icon[data-icon="zap"] svg')).not.toBeNull();
    expect(decoysBtn.querySelector('.switch-track[aria-hidden="true"] .switch-thumb')).not.toBeNull();

    decoysBtn.click();
    fixture.detectChanges();

    expect(gameService.decoysEnabled()).toBeTrue();
    expect(decoysBtn.getAttribute('aria-checked')).toBe('true');
    expect(decoysBtn.classList.contains('active')).toBeTrue();
    expect(localStorage.getItem(DECOYS_STORAGE_KEY)).toBe('true');

    decoysBtn.click();
    fixture.detectChanges();
    expect(gameService.decoysEnabled()).toBeFalse();
    expect(decoysBtn.getAttribute('aria-checked')).toBe('false');
    expect(decoysBtn.classList.contains('active')).toBeFalse();
    expect(localStorage.getItem(DECOYS_STORAGE_KEY)).toBe('false');
  });

  it('renders and clears the ranked challenge banner on dismiss or config change', () => {
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('#challenge-banner')).toBeNull();

    gameService.applyChallengeFromSearch('?c=r.dual-feature.speed.1.42.4.6');
    fixture.detectChanges();

    const banner = host.querySelector('#challenge-banner') as HTMLElement;
    expect(banner).not.toBeNull();
    expect(banner.textContent).toContain('Challenge: Beat 42 pts');
    expect(banner.textContent).toContain('Dual-Feature · Speed · Decoys · Lvl 4 · Span 6');
    expect(host.querySelector('#challenge-play-daily-button')).toBeNull();

    // Switching mode clears the active challenge banner
    const modePills = host.querySelectorAll<HTMLButtonElement>('.mode-selector .mode-pill');
    modePills[0].click();
    fixture.detectChanges();
    expect(host.querySelector('#challenge-banner')).toBeNull();
    expect(gameService.activeChallenge()).toBeNull();

    // Dismiss button clears the banner
    gameService.applyChallengeFromSearch('?c=r.classic.normal.0.25.3.4');
    fixture.detectChanges();
    expect(host.querySelector('#challenge-banner')).not.toBeNull();
    (host.querySelector('#dismiss-challenge-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(host.querySelector('#challenge-banner')).toBeNull();
  });

  it('renders Daily challenge banner with Play Daily CTA for unplayed today and official comparison once completed', () => {
    const host = fixture.nativeElement as HTMLElement;
    const dailyService = fixture.componentInstance.dailyService;
    const today = dailyService.todayKey();

    gameService.applyChallengeFromSearch(`?c=d.${today}.30.4.5`);
    fixture.detectChanges();

    const banner = host.querySelector('#challenge-banner') as HTMLElement;
    expect(banner.textContent).toContain('Daily Challenge: Beat 30 pts');
    expect(host.querySelector('#challenge-play-daily-button')).not.toBeNull();

    dailyService.recordRun({
      date: today,
      score: 45,
      level: 5,
      maxSpan: 6,
      bestStreak: 3,
      inSequenceTiles: 15,
      outOfSequenceTiles: 0,
      roundOutcomes: ['perfect', 'perfect', 'fail'],
    });
    fixture.detectChanges();

    expect(host.querySelector('#challenge-banner')?.textContent).toContain('Daily Challenge: Beat by +15');
    expect(host.querySelector('#challenge-play-daily-button')).toBeNull();

    gameService.applyChallengeFromSearch('?c=d.2020-01-01.30.4.5');
    fixture.detectChanges();
    expect(host.querySelector('#challenge-banner')?.textContent).toContain('Daily 2020-01-01: 30 pts');
    expect(host.querySelector('#challenge-play-daily-button')).toBeNull();
  });
});
