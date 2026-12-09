import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MODE_BRIEFINGS_STORAGE_KEY } from '../../models/mode-briefing.model';
import { ModeBriefingService } from '../../services/mode-briefing.service';
import { ModeBriefingDialogComponent, ModeBriefingDialogData } from './mode-briefing-dialog';

describe('ModeBriefingDialogComponent', () => {
  let dialogRefSpy: jasmine.SpyObj<MatDialogRef<ModeBriefingDialogComponent>>;
  let briefingService: ModeBriefingService;

  function createDialog(data: ModeBriefingDialogData): ComponentFixture<ModeBriefingDialogComponent> {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [ModeBriefingDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        ModeBriefingService,
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: dialogRefSpy },
      ],
    });
    briefingService = TestBed.inject(ModeBriefingService);
    const fixture = TestBed.createComponent(ModeBriefingDialogComponent);
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(() => {
    localStorage.removeItem(MODE_BRIEFINGS_STORAGE_KEY);
    dialogRefSpy = jasmine.createSpyObj('MatDialogRef', ['close']);
  });

  afterEach(() => {
    localStorage.removeItem(MODE_BRIEFINGS_STORAGE_KEY);
  });

  it('renders pre-run briefing, persists dismissal only when checked, and returns start/cancel result', () => {
    const fixture = createDialog({
      mode: 'pre-run',
      topic: 'span-test',
      startLabel: 'Start Span Test',
    });
    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent).toContain('Adaptive Span Test');
    expect(host.textContent).toContain('Diagnostic · 10 Rounds');
    expect(host.querySelector('#briefing-start-button app-icon[data-icon="play"] svg')).not.toBeNull();

    (host.querySelector('#briefing-cancel-button') as HTMLButtonElement).click();
    expect(dialogRefSpy.close).toHaveBeenCalledWith(false);
    expect(briefingService.isDismissed('span-test')).toBeFalse();

    const checkbox = host.querySelector('#briefing-dont-show') as HTMLInputElement;
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    (host.querySelector('#briefing-start-button') as HTMLButtonElement).click();
    expect(dialogRefSpy.close).toHaveBeenCalledWith(true);
    expect(briefingService.isDismissed('span-test')).toBeTrue();
    fixture.destroy();
  });

  it('renders guide mode with all 9 tabs including Install, switches topics, and resets dismissed briefings', () => {
    const tempService = new ModeBriefingService();
    tempService.dismiss('classic');

    const fixture = createDialog({ mode: 'guide', activeTopic: 'reverse' });
    const host = fixture.nativeElement as HTMLElement;

    expect(host.textContent).toContain('How to Play');
    expect(host.querySelectorAll('.guide-tab').length).toBe(9);
    expect(host.querySelector('#guide-tab-dual-feature')).not.toBeNull();
    expect(host.querySelector('#guide-tab-reverse')?.getAttribute('aria-selected')).toBe('true');
    expect(host.textContent).toContain('Reverse Recall');
    expect(host.querySelector('#reset-briefings-button')).not.toBeNull();

    (host.querySelector('#guide-tab-install') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(host.textContent).toContain('Install on Phone');
    expect(host.textContent).toContain('Add to Home Screen');

    (host.querySelector('#guide-tab-span-test') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(host.textContent).toContain('Adaptive Span Test');

    (host.querySelector('#reset-briefings-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(briefingService.hasDismissedAny()).toBeFalse();
    expect(host.querySelector('#reset-briefings-button')).toBeNull();

    (host.querySelector('#briefing-close-button') as HTMLButtonElement).click();
    expect(dialogRefSpy.close).toHaveBeenCalledWith(false);
    fixture.destroy();
  });

  it('documents 1x Replay and shortcut R in all 5 ranked mode briefings', () => {
    for (const topic of ['classic', 'reverse', 'strict', 'spatial-flash', 'dual-feature'] as const) {
      const fixture = createDialog({ mode: 'guide', activeTopic: topic });
      const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
      expect(text).toContain('1x Replay');
      expect(text).toContain('press R');
      if (topic === 'dual-feature') {
        expect(text).toContain('Dual-Feature Recall');
        expect(text).toContain('1–4');
        expect(text).not.toContain('Decoys');
        expect(text).toContain('Stats > Dual');
      }
      fixture.destroy();
    }
  });
});
