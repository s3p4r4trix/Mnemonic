import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  HAPTIC_ERROR_PATTERN,
  HAPTIC_ROUND_CLEARED_PATTERN,
  HAPTIC_TAP_MS,
  HAPTICS_STORAGE_KEY,
  HapticsService,
} from './haptics.service';

describe('HapticsService', () => {
  let originalVibrateDescriptor: PropertyDescriptor | undefined;
  let originalMatchMedia: typeof window.matchMedia;
  let vibrateSpy: jasmine.Spy<(pattern: VibratePattern) => boolean>;
  let reducedMotionMatches = false;

  beforeEach(() => {
    originalVibrateDescriptor = Object.getOwnPropertyDescriptor(navigator, 'vibrate');
    originalMatchMedia = window.matchMedia;
    localStorage.removeItem(HAPTICS_STORAGE_KEY);
    reducedMotionMatches = false;

    vibrateSpy = jasmine.createSpy('vibrate').and.returnValue(true);
    Object.defineProperty(navigator, 'vibrate', {
      value: vibrateSpy,
      configurable: true,
    });
    Object.defineProperty(window, 'matchMedia', {
      value: (query: string) => ({
        matches: query.includes('prefers-reduced-motion') ? reducedMotionMatches : false,
        media: query,
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      }),
      configurable: true,
    });

    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), HapticsService],
    });
  });

  afterEach(() => {
    if (originalVibrateDescriptor) {
      Object.defineProperty(navigator, 'vibrate', originalVibrateDescriptor);
    } else {
      delete (navigator as unknown as Record<string, unknown>)['vibrate'];
    }
    Object.defineProperty(window, 'matchMedia', {
      value: originalMatchMedia,
      configurable: true,
    });
    localStorage.removeItem(HAPTICS_STORAGE_KEY);
  });

  it('defaults enabled to true, detects vibrate support, and triggers distinct haptic patterns', () => {
    const service = TestBed.inject(HapticsService);
    expect(service.supported()).toBeTrue();
    expect(service.enabled()).toBeTrue();

    service.playTap();
    expect(vibrateSpy).toHaveBeenCalledWith(HAPTIC_TAP_MS);

    service.playRoundCleared();
    expect(vibrateSpy).toHaveBeenCalledWith([...HAPTIC_ROUND_CLEARED_PATTERN]);

    service.playError();
    expect(vibrateSpy).toHaveBeenCalledWith([...HAPTIC_ERROR_PATTERN]);
  });

  it('persists toggle state, skips vibration when off, and plays a preview tap when toggled back on', () => {
    const service = TestBed.inject(HapticsService);

    service.toggle();
    expect(service.enabled()).toBeFalse();
    expect(localStorage.getItem(HAPTICS_STORAGE_KEY)).toBe('false');
    expect(vibrateSpy).not.toHaveBeenCalled();

    service.playTap();
    service.playRoundCleared();
    service.playError();
    expect(vibrateSpy).not.toHaveBeenCalled();

    service.toggle();
    expect(service.enabled()).toBeTrue();
    expect(localStorage.getItem(HAPTICS_STORAGE_KEY)).toBe('true');
    expect(vibrateSpy).toHaveBeenCalledTimes(1);
    expect(vibrateSpy).toHaveBeenCalledWith(HAPTIC_TAP_MS);
  });

  it('restores disabled preference from localStorage on startup', () => {
    localStorage.setItem(HAPTICS_STORAGE_KEY, 'false');
    const service = TestBed.inject(HapticsService);
    expect(service.enabled()).toBeFalse();

    service.playTap();
    expect(vibrateSpy).not.toHaveBeenCalled();
  });

  it('suppresses vibration when prefers-reduced-motion: reduce matches', () => {
    reducedMotionMatches = true;
    const service = TestBed.inject(HapticsService);

    service.playTap();
    service.playRoundCleared();
    service.playError();
    expect(vibrateSpy).not.toHaveBeenCalled();
  });

  it('reports unsupported and skips vibration when navigator.vibrate is unavailable or throws', () => {
    Object.defineProperty(navigator, 'vibrate', {
      value: undefined,
      configurable: true,
    });
    const unsupportedService = TestBed.inject(HapticsService);
    expect(unsupportedService.supported()).toBeFalse();
    expect(() => unsupportedService.playTap()).not.toThrow();

    TestBed.resetTestingModule();
    Object.defineProperty(navigator, 'vibrate', {
      value: () => {
        throw new Error('Blocked');
      },
      configurable: true,
    });
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), HapticsService],
    });
    const throwingService = TestBed.inject(HapticsService);
    expect(throwingService.supported()).toBeTrue();
    expect(() => throwingService.playError()).not.toThrow();
  });
});
