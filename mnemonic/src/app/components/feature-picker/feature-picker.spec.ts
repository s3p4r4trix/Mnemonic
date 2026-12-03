import {provideZonelessChangeDetection} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {TILE_FEATURES} from '../../models/tile-feature.model';
import {GameService} from '../../services/game.service';
import {FeaturePickerComponent} from './feature-picker';

describe('FeaturePickerComponent', () => {
  let fixture: ComponentFixture<FeaturePickerComponent>;
  let gameService: GameService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FeaturePickerComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();

    gameService = TestBed.inject(GameService);
    gameService.setMode('dual-feature');
    fixture = TestBed.createComponent(FeaturePickerComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
  });

  it('renders radiogroup with 4 feature chips, distinct swatches, icons, and shortcut labels', () => {
    const host = fixture.nativeElement as HTMLElement;
    const group = host.querySelector('.feature-picker') as HTMLElement;
    expect(group.getAttribute('role')).toBe('radiogroup');
    expect(group.getAttribute('aria-label')).toBe('Tile feature');

    const chips = Array.from(host.querySelectorAll<HTMLButtonElement>('.feature-chip'));
    expect(chips.length).toBe(4);

    TILE_FEATURES.forEach((feature, idx) => {
      const chip = chips[idx];
      expect(chip.id).toBe(`feature-chip-${feature.id}`);
      expect(chip.getAttribute('data-feature')).toBe(feature.id);
      expect(chip.getAttribute('role')).toBe('radio');
      expect(chip.getAttribute('aria-label')).toBe(`${feature.label}, shortcut ${feature.shortcut}`);
      expect(chip.querySelector(`.feature-chip-swatch app-icon[data-icon="${feature.icon}"] svg`)).not.toBeNull();
      expect(chip.querySelector('.feature-chip-label')?.textContent?.trim()).toBe(feature.label);
    });
  });

  it('disables chips outside input state and updates activeFeature on click during input', () => {
    const host = fixture.nativeElement as HTMLElement;
    gameService.gameState.set('sequence');
    fixture.detectChanges();

    const chips = Array.from(host.querySelectorAll<HTMLButtonElement>('.feature-chip'));
    expect(chips.every(c => c.disabled)).toBeTrue();
    expect(chips[0].classList.contains('active')).toBeTrue();
    expect(chips[0].getAttribute('aria-checked')).toBe('true');

    gameService.gameState.set('input');
    fixture.detectChanges();
    expect(chips.every(c => !c.disabled)).toBeTrue();

    chips[2].click();
    fixture.detectChanges();
    expect(gameService.activeFeature()).toBe('triangle');
    expect(chips[2].classList.contains('active')).toBeTrue();
    expect(chips[2].getAttribute('aria-checked')).toBe('true');
    expect(chips[0].classList.contains('active')).toBeFalse();
    expect(chips[0].getAttribute('aria-checked')).toBe('false');
  });
});
