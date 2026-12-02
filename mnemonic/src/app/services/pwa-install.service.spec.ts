import {DOCUMENT} from '@angular/common';
import {provideZonelessChangeDetection} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {
  BeforeInstallPromptEvent,
  PWA_INSTALL_DISMISSED_KEY,
  PwaInstallService,
} from './pwa-install.service';

describe('PwaInstallService', () => {
  let originalUserAgent: PropertyDescriptor | undefined;
  let originalPlatform: PropertyDescriptor | undefined;
  let originalMaxTouchPoints: PropertyDescriptor | undefined;
  let originalStandalone: PropertyDescriptor | undefined;
  let originalMatchMedia: typeof window.matchMedia;

  function setNavigatorProps(props: {
    userAgent?: string;
    platform?: string;
    maxTouchPoints?: number;
    standalone?: boolean;
  }): void {
    if (props.userAgent !== undefined) {
      Object.defineProperty(navigator, 'userAgent', {
        value: props.userAgent,
        configurable: true,
      });
    }
    if (props.platform !== undefined) {
      Object.defineProperty(navigator, 'platform', {
        value: props.platform,
        configurable: true,
      });
    }
    if (props.maxTouchPoints !== undefined) {
      Object.defineProperty(navigator, 'maxTouchPoints', {
        value: props.maxTouchPoints,
        configurable: true,
      });
    }
    if (props.standalone !== undefined) {
      Object.defineProperty(navigator, 'standalone', {
        value: props.standalone,
        configurable: true,
      });
    }
  }

  function createPromptEvent(outcome: 'accepted' | 'dismissed'): {
    event: BeforeInstallPromptEvent;
    promptSpy: jasmine.Spy<() => Promise<void>>;
  } {
    const promptSpy = jasmine.createSpy('prompt').and.resolveTo();
    const event = new Event('beforeinstallprompt', {cancelable: true}) as BeforeInstallPromptEvent;
    Object.defineProperty(event, 'prompt', {value: promptSpy});
    Object.defineProperty(event, 'userChoice', {
      value: Promise.resolve({outcome, platform: 'web'}),
    });
    return {event, promptSpy};
  }

  beforeEach(() => {
    originalUserAgent = Object.getOwnPropertyDescriptor(navigator, 'userAgent');
    originalPlatform = Object.getOwnPropertyDescriptor(navigator, 'platform');
    originalMaxTouchPoints = Object.getOwnPropertyDescriptor(navigator, 'maxTouchPoints');
    originalStandalone = Object.getOwnPropertyDescriptor(navigator, 'standalone');
    originalMatchMedia = window.matchMedia;
    localStorage.removeItem(PWA_INSTALL_DISMISSED_KEY);
    setNavigatorProps({
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0.0.0',
      platform: 'Linux x86_64',
      maxTouchPoints: 0,
      standalone: false,
    });
  });

  afterEach(() => {
    const restoreProp = (key: 'userAgent' | 'platform' | 'maxTouchPoints' | 'standalone', desc: PropertyDescriptor | undefined) => {
      if (desc) {
        Object.defineProperty(navigator, key, desc);
      } else {
        delete (navigator as unknown as Record<string, unknown>)[key];
      }
    };
    restoreProp('userAgent', originalUserAgent);
    restoreProp('platform', originalPlatform);
    restoreProp('maxTouchPoints', originalMaxTouchPoints);
    restoreProp('standalone', originalStandalone);
    window.matchMedia = originalMatchMedia;
    localStorage.removeItem(PWA_INSTALL_DISMISSED_KEY);
  });

  function createService(): PwaInstallService {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), PwaInstallService],
    });
    return TestBed.inject(PwaInstallService);
  }

  it('defaults to none on desktop when beforeinstallprompt has not fired', () => {
    const service = createService();
    expect(service.installAction()).toBe('none');
  });

  it('captures beforeinstallprompt and completes accepted install flow', async () => {
    const service = createService();
    const doc = TestBed.inject(DOCUMENT);
    const {event, promptSpy} = createPromptEvent('accepted');

    doc.defaultView?.dispatchEvent(event);
    expect(event.defaultPrevented).toBeTrue();
    expect(service.installAction()).toBe('prompt');

    const result = await service.promptInstall();
    expect(result).toBe('accepted');
    expect(promptSpy).toHaveBeenCalledTimes(1);
    expect(service.installed()).toBeTrue();
    expect(service.installAction()).toBe('none');
  });

  it('persists dismissal when native prompt is declined or Later is clicked', async () => {
    const service = createService();
    const doc = TestBed.inject(DOCUMENT);
    const {event} = createPromptEvent('dismissed');

    doc.defaultView?.dispatchEvent(event);
    expect(service.installAction()).toBe('prompt');

    const result = await service.promptInstall();
    expect(result).toBe('dismissed');
    expect(service.dismissed()).toBeTrue();
    expect(service.installAction()).toBe('none');
    expect(localStorage.getItem(PWA_INSTALL_DISMISSED_KEY)).toBe('1');
  });

  it('returns manual on iOS Safari and hides once dismissed', () => {
    setNavigatorProps({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15',
      platform: 'iPhone',
      maxTouchPoints: 5,
    });
    const service = createService();
    expect(service.installAction()).toBe('manual');

    service.dismiss();
    expect(service.installAction()).toBe('none');
    expect(localStorage.getItem(PWA_INSTALL_DISMISSED_KEY)).toBe('1');

    const reloaded = createService();
    expect(reloaded.installAction()).toBe('none');
  });

  it('detects iPadOS desktop-mode Safari via MacIntel + touch points', () => {
    setNavigatorProps({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
      platform: 'MacIntel',
      maxTouchPoints: 5,
    });
    const service = createService();
    expect(service.installAction()).toBe('manual');
  });

  it('returns none when already running in standalone display mode', () => {
    setNavigatorProps({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15',
      standalone: true,
    });
    const service = createService();
    expect(service.installAction()).toBe('none');

    setNavigatorProps({standalone: false});
    window.matchMedia = ((query: string) =>
      ({
        matches: query === '(display-mode: standalone)',
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList);
    const androidStandalone = createService();
    expect(androidStandalone.installAction()).toBe('none');
  });

  it('guards against concurrent promptInstall taps, keeps prompt label while pending, and handles rejection', async () => {
    setNavigatorProps({
      userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/130.0.0.0 Mobile',
      platform: 'Linux armv8l',
      maxTouchPoints: 5,
    });
    const service = createService();
    const doc = TestBed.inject(DOCUMENT);

    let resolvePrompt!: () => void;
    const pendingPrompt = new Promise<void>((resolve) => {
      resolvePrompt = resolve;
    });
    const promptSpy = jasmine.createSpy('prompt').and.returnValue(pendingPrompt);
    const event = new Event('beforeinstallprompt', {cancelable: true}) as BeforeInstallPromptEvent;
    Object.defineProperty(event, 'prompt', {value: promptSpy});
    Object.defineProperty(event, 'userChoice', {
      value: Promise.resolve({outcome: 'accepted', platform: 'web'}),
    });

    doc.defaultView?.dispatchEvent(event);
    expect(service.installAction()).toBe('prompt');

    const firstCall = service.promptInstall();
    expect(service.prompting()).toBeTrue();
    expect(service.installAction()).toBe('prompt');

    const secondCall = await service.promptInstall();
    expect(secondCall).toBe('unavailable');
    expect(promptSpy).toHaveBeenCalledTimes(1);

    resolvePrompt();
    expect(await firstCall).toBe('accepted');
    expect(service.prompting()).toBeFalse();
    expect(service.installAction()).toBe('none');

    // Rejection path clears deferred prompt and resets prompting
    const rejectedService = createService();
    const failingEvent = new Event('beforeinstallprompt', {cancelable: true}) as BeforeInstallPromptEvent;
    Object.defineProperty(failingEvent, 'prompt', {
      value: jasmine.createSpy('prompt').and.rejectWith(new Error('Prompt blocked')),
    });
    Object.defineProperty(failingEvent, 'userChoice', {
      value: Promise.resolve({outcome: 'dismissed', platform: 'web'}),
    });
    doc.defaultView?.dispatchEvent(failingEvent);
    expect(await rejectedService.promptInstall()).toBe('unavailable');
    expect(rejectedService.prompting()).toBeFalse();
    expect(rejectedService.installAction()).toBe('manual');
  });

  it('marks installed on appinstalled and removes listeners on destroy', () => {
    const service = createService();
    const doc = TestBed.inject(DOCUMENT);
    const {event} = createPromptEvent('accepted');

    doc.defaultView?.dispatchEvent(event);
    expect(service.installAction()).toBe('prompt');

    doc.defaultView?.dispatchEvent(new Event('appinstalled'));
    expect(service.installed()).toBeTrue();
    expect(service.installAction()).toBe('none');

    TestBed.resetTestingModule();
    const freshAfterDestroy = new Event('beforeinstallprompt', {cancelable: true}) as BeforeInstallPromptEvent;
    Object.defineProperty(freshAfterDestroy, 'prompt', {value: jasmine.createSpy('prompt')});
    Object.defineProperty(freshAfterDestroy, 'userChoice', {
      value: Promise.resolve({outcome: 'accepted', platform: 'web'}),
    });
    doc.defaultView?.dispatchEvent(freshAfterDestroy);
    expect(freshAfterDestroy.defaultPrevented).toBeFalse();
  });
});
