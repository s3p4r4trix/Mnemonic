import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  BRIEFING_TOPIC_IDS,
  MODE_BRIEFINGS_STORAGE_KEY,
} from '../models/mode-briefing.model';
import { ModeBriefingService } from './mode-briefing.service';

describe('ModeBriefingService', () => {
  let service: ModeBriefingService;

  beforeEach(() => {
    localStorage.removeItem(MODE_BRIEFINGS_STORAGE_KEY);
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), ModeBriefingService],
    });
    service = TestBed.inject(ModeBriefingService);
  });

  afterEach(() => {
    localStorage.removeItem(MODE_BRIEFINGS_STORAGE_KEY);
  });

  it('starts with no dismissed topics and persists individual dismissals across reload', () => {
    expect(service.hasDismissedAny()).toBeFalse();
    expect(service.isDismissed('classic')).toBeFalse();

    service.dismiss('classic');
    service.dismiss('span-test');

    expect(service.hasDismissedAny()).toBeTrue();
    expect(service.isDismissed('classic')).toBeTrue();
    expect(service.isDismissed('span-test')).toBeTrue();
    expect(service.isDismissed('reverse')).toBeFalse();

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), ModeBriefingService],
    });
    const reloaded = TestBed.inject(ModeBriefingService);
    expect(reloaded.isDismissed('classic')).toBeTrue();
    expect(reloaded.isDismissed('span-test')).toBeTrue();
    expect(reloaded.isDismissed('reverse')).toBeFalse();
  });

  it('supports dismissAll and resetBriefings', () => {
    service.dismissAll();
    for (const id of BRIEFING_TOPIC_IDS) {
      expect(service.isDismissed(id)).toBeTrue();
    }
    expect(service.hasDismissedAny()).toBeTrue();

    service.resetBriefings();
    expect(service.hasDismissedAny()).toBeFalse();
    expect(localStorage.getItem(MODE_BRIEFINGS_STORAGE_KEY)).toBeNull();
    for (const id of BRIEFING_TOPIC_IDS) {
      expect(service.isDismissed(id)).toBeFalse();
    }
  });

  it('ignores malformed JSON, wrong version, and unknown topic keys in localStorage', () => {
    localStorage.setItem(MODE_BRIEFINGS_STORAGE_KEY, '{not-json');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), ModeBriefingService],
    });
    expect(TestBed.inject(ModeBriefingService).hasDismissedAny()).toBeFalse();

    localStorage.setItem(
      MODE_BRIEFINGS_STORAGE_KEY,
      JSON.stringify({ version: 2, dismissed: { classic: true } })
    );
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), ModeBriefingService],
    });
    expect(TestBed.inject(ModeBriefingService).hasDismissedAny()).toBeFalse();

    localStorage.setItem(
      MODE_BRIEFINGS_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        dismissed: {
          classic: true,
          reverse: false,
          unknown: true,
        },
      })
    );
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), ModeBriefingService],
    });
    const sanitized = TestBed.inject(ModeBriefingService);
    expect(sanitized.isDismissed('classic')).toBeTrue();
    expect(sanitized.isDismissed('reverse')).toBeFalse();
    expect(sanitized.dismissedTopics().size).toBe(1);
  });
});
