import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { SwUpdate, UnrecoverableStateEvent, VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { App } from './app';
import { GameService } from './services/game.service';
import { HAPTICS_STORAGE_KEY } from './services/haptics.service';
import {
  BeforeInstallPromptEvent,
  PWA_INSTALL_DISMISSED_KEY,
} from './services/pwa-install.service';
import { PWA_RELOAD_PAGE } from './services/pwa-update.service';

describe('App', () => {
  let createdThemeMeta: HTMLMetaElement | null = null;
  let originalVibrateDescriptor: PropertyDescriptor | undefined;
  let vibrateSpy: jasmine.Spy<(pattern: VibratePattern) => boolean>;
  let versionUpdates$: Subject<VersionEvent>;
  let unrecoverable$: Subject<UnrecoverableStateEvent>;
  let mockSwUpdate: {
    isEnabled: boolean;
    versionUpdates: ReturnType<Subject<VersionEvent>['asObservable']>;
    unrecoverable: ReturnType<Subject<UnrecoverableStateEvent>['asObservable']>;
    checkForUpdate: jasmine.Spy<() => Promise<boolean>>;
    activateUpdate: jasmine.Spy<() => Promise<boolean>>;
  };
  let reloadSpy: jasmine.Spy<() => void>;

  beforeEach(async () => {
    originalVibrateDescriptor = Object.getOwnPropertyDescriptor(navigator, 'vibrate');
    vibrateSpy = jasmine.createSpy('vibrate').and.returnValue(true);
    Object.defineProperty(navigator, 'vibrate', {
      value: vibrateSpy,
      configurable: true,
    });
    localStorage.removeItem(HAPTICS_STORAGE_KEY);

    versionUpdates$ = new Subject<VersionEvent>();
    unrecoverable$ = new Subject<UnrecoverableStateEvent>();
    mockSwUpdate = {
      isEnabled: true,
      versionUpdates: versionUpdates$.asObservable(),
      unrecoverable: unrecoverable$.asObservable(),
      checkForUpdate: jasmine.createSpy('checkForUpdate').and.resolveTo(true),
      activateUpdate: jasmine.createSpy('activateUpdate').and.resolveTo(true),
    };
    reloadSpy = jasmine.createSpy('reload');

    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideZonelessChangeDetection(),
        { provide: SwUpdate, useValue: mockSwUpdate },
        { provide: PWA_RELOAD_PAGE, useValue: reloadSpy },
      ]
    }).compileComponents();
  });

  afterEach(() => {
    if (originalVibrateDescriptor) {
      Object.defineProperty(navigator, 'vibrate', originalVibrateDescriptor);
    } else {
      delete (navigator as unknown as Record<string, unknown>)['vibrate'];
    }
    if (createdThemeMeta) {
      createdThemeMeta.remove();
      createdThemeMeta = null;
    }
    document.documentElement.classList.remove('light', 'dark');
    localStorage.removeItem('theme');
    localStorage.removeItem(HAPTICS_STORAGE_KEY);
    localStorage.removeItem(PWA_INSTALL_DISMISSED_KEY);
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should render title and header help button without switch track', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('Mnemonic');
    expect(compiled.querySelector('h1')?.textContent).not.toContain('Trainer');
    const guideBtn = compiled.querySelector('#rules-guide-button') as HTMLButtonElement | null;
    expect(guideBtn).not.toBeNull();
    expect(guideBtn?.querySelector('app-icon[data-icon="help"] svg')).not.toBeNull();
    expect(guideBtn?.querySelector('.switch-track')).toBeNull();
  });

  it('should toggle theme between light and dark modes on documentElement and update theme-color meta', () => {
    if (!document.querySelector('meta[name="theme-color"]')) {
      createdThemeMeta = document.createElement('meta');
      createdThemeMeta.setAttribute('name', 'theme-color');
      createdThemeMeta.setAttribute('content', '#f8f7fc');
      document.head.appendChild(createdThemeMeta);
    }

    localStorage.setItem('theme', 'light');
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const app = fixture.componentInstance;
    const themeMeta = document.querySelector('meta[name="theme-color"]');

    expect(app.currentTheme()).toBe('light');
    expect(document.documentElement.classList.contains('light')).toBe(true);
    expect(document.body.classList.contains('light')).toBe(false);
    expect(themeMeta?.getAttribute('content')).toBe('#f8f7fc');

    app.toggleTheme();
    fixture.detectChanges();

    expect(app.currentTheme()).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.body.classList.contains('dark')).toBe(false);
    expect(themeMeta?.getAttribute('content')).toBe('#11101a');
    expect(localStorage.getItem('theme')).toBe('dark');
  });

  it('should toggle sound mute state and persist it', () => {
    localStorage.removeItem('mnemonic:muted');
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const app = fixture.componentInstance;
    const muteBtn = (fixture.nativeElement as HTMLElement).querySelector('#mute-toggle-button') as HTMLButtonElement;

    expect(app.soundService.muted()).toBe(false);
    expect(muteBtn.getAttribute('aria-pressed')).toBe('false');

    muteBtn.click();
    fixture.detectChanges();

    expect(app.soundService.muted()).toBe(true);
    expect(muteBtn.getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('mnemonic:muted')).toBe('true');
    localStorage.removeItem('mnemonic:muted');
  });

  it('should render inline SVG icons in header controls, swap icons on toggle, and keep title icon-free', () => {
    localStorage.setItem('theme', 'light');
    localStorage.removeItem('mnemonic:muted');
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    expect(host.querySelector('.app-title svg')).toBeNull();

    const statsIcon = host.querySelector('#stats-button app-icon') as HTMLElement | null;
    const muteIcon = host.querySelector('#mute-toggle-button app-icon') as HTMLElement | null;
    const themeIcon = host.querySelector('#theme-toggle-button app-icon') as HTMLElement | null;

    expect(statsIcon?.getAttribute('data-icon')).toBe('bar-chart');
    expect(statsIcon?.getAttribute('aria-hidden')).toBe('true');
    expect(statsIcon?.querySelector('svg')).not.toBeNull();
    expect(muteIcon?.getAttribute('data-icon')).toBe('volume-on');
    expect(themeIcon?.getAttribute('data-icon')).toBe('moon');

    (host.querySelector('#mute-toggle-button') as HTMLButtonElement).click();
    (host.querySelector('#theme-toggle-button') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(host.querySelector('#mute-toggle-button app-icon')?.getAttribute('data-icon')).toBe('volume-off');
    expect(host.querySelector('#theme-toggle-button app-icon')?.getAttribute('data-icon')).toBe('sun');
    localStorage.removeItem('mnemonic:muted');
  });

  it('shows haptics toggle when supported, swaps icons, and hides it when navigator.vibrate is absent', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const hapticsBtn = host.querySelector('#haptics-toggle-button') as HTMLButtonElement | null;

    expect(hapticsBtn).not.toBeNull();
    expect(hapticsBtn?.getAttribute('aria-pressed')).toBe('true');
    expect(hapticsBtn?.querySelector('app-icon')?.getAttribute('data-icon')).toBe('vibrate-on');

    hapticsBtn?.click();
    fixture.detectChanges();
    expect(hapticsBtn?.getAttribute('aria-pressed')).toBe('false');
    expect(hapticsBtn?.querySelector('app-icon')?.getAttribute('data-icon')).toBe('vibrate-off');
    expect(localStorage.getItem(HAPTICS_STORAGE_KEY)).toBe('false');

    hapticsBtn?.click();
    fixture.detectChanges();
    expect(hapticsBtn?.getAttribute('aria-pressed')).toBe('true');
    expect(hapticsBtn?.querySelector('app-icon')?.getAttribute('data-icon')).toBe('vibrate-on');
    expect(vibrateSpy).toHaveBeenCalledWith(12);

    TestBed.resetTestingModule();
    Object.defineProperty(navigator, 'vibrate', {
      value: undefined,
      configurable: true,
    });
    TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideZonelessChangeDetection(),
        { provide: SwUpdate, useValue: mockSwUpdate },
        { provide: PWA_RELOAD_PAGE, useValue: reloadSpy },
      ],
    });
    const unsupportedFixture = TestBed.createComponent(App);
    unsupportedFixture.detectChanges();
    expect((unsupportedFixture.nativeElement as HTMLElement).querySelector('#haptics-toggle-button')).toBeNull();
  });

  it('hides the PWA update banner by default and gates it to idle and over states', () => {
    const fixture = TestBed.createComponent(App);
    const gameService = TestBed.inject(GameService);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    expect(host.querySelector('#pwa-update-banner')).toBeNull();

    versionUpdates$.next({
      type: 'VERSION_READY',
      currentVersion: { hash: 'v1' },
      latestVersion: { hash: 'v2' },
    });
    fixture.detectChanges();

    const banner = host.querySelector('#pwa-update-banner');
    expect(banner).not.toBeNull();
    expect(banner?.getAttribute('role')).toBe('status');
    expect(banner?.getAttribute('aria-live')).toBe('polite');
    expect(banner?.textContent).toContain('A new version is ready.');
    expect(host.querySelector('#pwa-update-apply-button app-icon')?.getAttribute('data-icon')).toBe('retry');
    expect(host.querySelector('#pwa-update-dismiss-button svg')).toBeNull();
    expect(host.querySelector('#pwa-update-dismiss-button')?.textContent?.trim()).toBe('Later');

    for (const activeState of ['sequence', 'input', 'checking'] as const) {
      gameService.gameState.set(activeState);
      fixture.detectChanges();
      expect(host.querySelector('#pwa-update-banner')).toBeNull();
    }

    gameService.gameState.set('over');
    fixture.detectChanges();
    expect(host.querySelector('#pwa-update-banner')).not.toBeNull();
  });

  it('shows unrecoverable banner copy, supports Later dismiss, and applies updates on Reload click', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    unrecoverable$.next({
      type: 'UNRECOVERABLE_STATE',
      reason: 'Hash mismatch',
    });
    fixture.detectChanges();

    expect(host.querySelector('#pwa-update-banner')?.textContent).toContain(
      'Cached app files need a reload.'
    );

    (host.querySelector('#pwa-update-dismiss-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(host.querySelector('#pwa-update-banner')).toBeNull();

    versionUpdates$.next({
      type: 'VERSION_READY',
      currentVersion: { hash: 'v1' },
      latestVersion: { hash: 'v2' },
    });
    fixture.detectChanges();
    expect(host.querySelector('#pwa-update-banner')).not.toBeNull();

    (host.querySelector('#pwa-update-apply-button') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(mockSwUpdate.activateUpdate).toHaveBeenCalledTimes(1);
    expect(reloadSpy).toHaveBeenCalledTimes(1);
  });

  it('shows the PWA install banner on idle/over, yields to update banner, and persists Later dismiss', async () => {
    const fixture = TestBed.createComponent(App);
    const gameService = TestBed.inject(GameService);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    expect(host.querySelector('#pwa-install-banner')).toBeNull();

    const promptSpy = jasmine.createSpy('prompt').and.resolveTo();
    const promptEvent = new Event('beforeinstallprompt', { cancelable: true }) as BeforeInstallPromptEvent;
    Object.defineProperty(promptEvent, 'prompt', { value: promptSpy });
    Object.defineProperty(promptEvent, 'userChoice', {
      value: Promise.resolve({ outcome: 'accepted', platform: 'web' }),
    });
    window.dispatchEvent(promptEvent);
    fixture.detectChanges();

    const installBanner = host.querySelector('#pwa-install-banner');
    expect(installBanner).not.toBeNull();
    expect(installBanner?.textContent).toContain('Play offline from your home screen.');
    expect(host.querySelector('#pwa-install-action-button app-icon')?.getAttribute('data-icon')).toBe('download');
    expect(host.querySelector('#pwa-install-action-button')?.textContent?.trim()).toBe('Install');
    expect(host.querySelector('#pwa-install-dismiss-button svg')).toBeNull();

    for (const activeState of ['sequence', 'input', 'checking'] as const) {
      gameService.gameState.set(activeState);
      fixture.detectChanges();
      expect(host.querySelector('#pwa-install-banner')).toBeNull();
    }

    gameService.gameState.set('over');
    fixture.detectChanges();
    expect(host.querySelector('#pwa-install-banner')).not.toBeNull();

    gameService.gameState.set('idle');
    gameService.setPracticeEnabled(true);
    fixture.detectChanges();
    expect(host.querySelector('#pwa-install-banner')).toBeNull();
    gameService.setPracticeEnabled(false);
    fixture.detectChanges();
    expect(host.querySelector('#pwa-install-banner')).not.toBeNull();

    versionUpdates$.next({
      type: 'VERSION_READY',
      currentVersion: { hash: 'v1' },
      latestVersion: { hash: 'v2' },
    });
    fixture.detectChanges();
    expect(host.querySelector('#pwa-update-banner')).not.toBeNull();
    expect(host.querySelector('#pwa-install-banner')).toBeNull();

    (host.querySelector('#pwa-update-dismiss-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(host.querySelector('#pwa-install-banner')).not.toBeNull();

    (host.querySelector('#pwa-install-dismiss-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(host.querySelector('#pwa-install-banner')).toBeNull();
    expect(localStorage.getItem(PWA_INSTALL_DISMISSED_KEY)).toBe('1');
  });

  it('opens the Install guide tab when How to install is clicked in manual mode', async () => {
    const originalUa = Object.getOwnPropertyDescriptor(navigator, 'userAgent');
    Object.defineProperty(navigator, 'userAgent', {
      value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15',
      configurable: true,
    });
    const fixture = TestBed.createComponent(App);
    try {
      fixture.detectChanges();
      const host = fixture.nativeElement as HTMLElement;

      expect(host.querySelector('#pwa-install-action-button')?.textContent?.trim()).toBe('How to install');
      (host.querySelector('#pwa-install-action-button') as HTMLButtonElement).click();
      fixture.detectChanges();
      await Promise.resolve();

      const dialogEl = document.querySelector('app-mode-briefing-dialog');
      expect(dialogEl).not.toBeNull();
      expect(dialogEl?.querySelector('#guide-tab-install')?.getAttribute('aria-selected')).toBe('true');
      expect(dialogEl?.textContent).toContain('Install on Phone');
    } finally {
      fixture.debugElement.injector.get(MatDialog).closeAll();
      fixture.destroy();
      if (originalUa) {
        Object.defineProperty(navigator, 'userAgent', originalUa);
      } else {
        delete (navigator as unknown as Record<string, unknown>)['userAgent'];
      }
    }
  });

  it('ignores rapid double-taps on Install without falling back to the manual Install guide', async () => {
    const originalUa = Object.getOwnPropertyDescriptor(navigator, 'userAgent');
    Object.defineProperty(navigator, 'userAgent', {
      value: 'Mozilla/5.0 (Linux; Android 14) Chrome/130.0.0.0 Mobile',
      configurable: true,
    });
    const fixture = TestBed.createComponent(App);
    try {
      fixture.detectChanges();
      const host = fixture.nativeElement as HTMLElement;

      let resolvePrompt!: () => void;
      const promptSpy = jasmine.createSpy('prompt').and.returnValue(
        new Promise<void>((resolve) => {
          resolvePrompt = resolve;
        })
      );
      const promptEvent = new Event('beforeinstallprompt', { cancelable: true }) as BeforeInstallPromptEvent;
      Object.defineProperty(promptEvent, 'prompt', { value: promptSpy });
      Object.defineProperty(promptEvent, 'userChoice', {
        value: Promise.resolve({ outcome: 'accepted', platform: 'web' }),
      });
      window.dispatchEvent(promptEvent);
      fixture.detectChanges();

      const btn = host.querySelector('#pwa-install-action-button') as HTMLButtonElement;
      expect(btn.textContent?.trim()).toBe('Install');
      btn.click();
      fixture.detectChanges();
      expect(btn.textContent?.trim()).toBe('Install');
      btn.click();
      fixture.detectChanges();
      await Promise.resolve();

      expect(promptSpy).toHaveBeenCalledTimes(1);
      expect(document.querySelector('app-mode-briefing-dialog')).toBeNull();

      resolvePrompt();
      await Promise.resolve();
      await Promise.resolve();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(host.querySelector('#pwa-install-banner')).toBeNull();
    } finally {
      fixture.debugElement.injector.get(MatDialog).closeAll();
      fixture.destroy();
      if (originalUa) {
        Object.defineProperty(navigator, 'userAgent', originalUa);
      } else {
        delete (navigator as unknown as Record<string, unknown>)['userAgent'];
      }
    }
  });

  it('opens rules guide from header #rules-guide-button and prioritizes Span Test over leftover Practice state', async () => {
    jasmine.clock().install();
    const fixture = TestBed.createComponent(App);
    const gameService = TestBed.inject(GameService);
    try {
      fixture.detectChanges();
      const host = fixture.nativeElement as HTMLElement;
      const guideBtn = host.querySelector('#rules-guide-button') as HTMLButtonElement;

      guideBtn.click();
      fixture.detectChanges();
      await Promise.resolve();
      expect(document.querySelector('app-mode-briefing-dialog')?.textContent).toContain('How to Play');
      expect(document.querySelector('#guide-tab-classic')?.getAttribute('aria-selected')).toBe('true');

      fixture.debugElement.injector.get(MatDialog).closeAll();
      jasmine.clock().tick(300);
      await Promise.resolve();
      gameService.setPracticeEnabled(true);
      gameService.runKind.set('span-test');
      gameService.gameState.set('over');
      fixture.detectChanges();

      guideBtn.click();
      fixture.detectChanges();
      await Promise.resolve();
      expect(document.querySelector('#guide-tab-span-test')?.getAttribute('aria-selected')).toBe('true');
    } finally {
      fixture.debugElement.injector.get(MatDialog).closeAll();
      jasmine.clock().tick(300);
      fixture.destroy();
      jasmine.clock().uninstall();
    }
  });

  it('parses incoming ?c= challenge query param on init, suppresses install banner, and strips ?c= when cleared', () => {
    const originalUrl = window.location.href;
    const originalUa = Object.getOwnPropertyDescriptor(navigator, 'userAgent');
    Object.defineProperty(navigator, 'userAgent', {
      value: 'Mozilla/5.0 (Linux; Android 14) Chrome/130.0.0.0 Mobile',
      configurable: true,
    });
    window.history.replaceState(null, '', '?c=r.strict.speed.1.30.4.5');

    const fixture = TestBed.createComponent(App);
    const gameService = TestBed.inject(GameService);
    try {
      fixture.detectChanges();
      const host = fixture.nativeElement as HTMLElement;

      expect(gameService.activeChallenge()).toEqual({
        kind: 'ranked',
        mode: 'strict',
        speed: 'speed',
        decoys: true,
        score: 30,
        level: 4,
        maxSpan: 5,
      });
      expect(gameService.mode()).toBe('strict');
      expect(gameService.speedPreset()).toBe('speed');
      expect(gameService.decoysEnabled()).toBeTrue();
      expect(host.querySelector('#pwa-install-banner')).toBeNull();

      gameService.clearActiveChallenge();
      fixture.detectChanges();
      expect(window.location.search).not.toContain('c=');
      expect(host.querySelector('#pwa-install-banner')).not.toBeNull();
    } finally {
      fixture.destroy();
      window.history.replaceState(null, '', originalUrl);
      if (originalUa) {
        Object.defineProperty(navigator, 'userAgent', originalUa);
      } else {
        delete (navigator as unknown as Record<string, unknown>)['userAgent'];
      }
    }
  });
});
