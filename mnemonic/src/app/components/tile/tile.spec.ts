import {Component, provideZonelessChangeDetection, signal} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {Tile} from '../../models/tile.model';
import {GameService} from '../../services/game.service';
import {TileComponent} from './tile';

@Component({
  imports: [TileComponent],
  template: `<app-tile [tile]="tile()" />`,
})
class TestHostComponent {
  readonly tile = signal<Tile>({
    id: 0,
    lit: false,
    selectedByPlayer: false,
    isCorrectAndClicked: true,
    isCorrectAndNotClicked: false,
    isIncorrectAndClicked: false,
    sequenceOrder: 2,
  });
}

describe('TileComponent', () => {
  let fixture: ComponentFixture<TestHostComponent>;
  let host: TestHostComponent;
  let gameService: GameService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TestHostComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();

    gameService = TestBed.inject(GameService);
    fixture = TestBed.createComponent(TestHostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('renders hit, missed, and wrong overlays in over, practice-review, and span-missed states', () => {
    const button = () =>
      (fixture.nativeElement as HTMLElement).querySelector('button.tile') as HTMLButtonElement;

    for (const state of ['over', 'practice-review', 'span-missed'] as const) {
      gameService.gameState.set(state);

      host.tile.set({
        id: 0,
        lit: false,
        selectedByPlayer: true,
        isCorrectAndClicked: true,
        isCorrectAndNotClicked: false,
        isIncorrectAndClicked: false,
        sequenceOrder: 2,
      });
      fixture.detectChanges();
      expect(button().classList.contains('correct-clicked')).toBeTrue();
      expect(button().classList.contains('selected-by-player')).toBeFalse();
      expect(button().querySelector('.tile-order')?.textContent?.trim()).toBe('2');
      expect(button().querySelector('app-icon[data-icon="check"] svg')).not.toBeNull();
      expect(button().querySelectorAll('svg').length).toBe(1);
      expect(button().getAttribute('aria-label')).toBe('Tile 1, correct, sequence step 2');
      const hitStyle = getComputedStyle(button());
      expect(hitStyle.backgroundImage).toContain('radial-gradient');
      expect(hitStyle.borderTopStyle).toBe('solid');
      expect(hitStyle.borderTopWidth).toBe('2px');

      host.tile.set({
        id: 3,
        lit: false,
        selectedByPlayer: false,
        isCorrectAndClicked: false,
        isCorrectAndNotClicked: true,
        isIncorrectAndClicked: false,
        sequenceOrder: 4,
      });
      fixture.detectChanges();
      expect(button().classList.contains('correct-not-clicked')).toBeTrue();
      expect(button().querySelector('.tile-order-missed')?.textContent?.trim()).toBe('4');
      expect(button().querySelectorAll('svg').length).toBe(0);
      expect(button().getAttribute('aria-label')).toBe('Tile 4, missed target, sequence step 4');
      const missStyle = getComputedStyle(button());
      expect(missStyle.backgroundImage.match(/repeating-linear-gradient/g)?.length).toBe(1);
      expect(missStyle.borderTopStyle).toBe('dashed');
      expect(missStyle.borderTopWidth).toBe('2px');

      host.tile.set({
        id: 5,
        lit: false,
        selectedByPlayer: true,
        isCorrectAndClicked: false,
        isCorrectAndNotClicked: false,
        isIncorrectAndClicked: true,
        sequenceOrder: undefined,
      });
      fixture.detectChanges();
      expect(button().classList.contains('incorrect-clicked')).toBeTrue();
      expect(button().querySelector('app-icon[data-icon="x"] svg')).not.toBeNull();
      expect(button().querySelectorAll('svg').length).toBe(1);
      expect(button().getAttribute('aria-label')).toBe('Tile 6, incorrect selection');
      const wrongStyle = getComputedStyle(button());
      expect(wrongStyle.backgroundImage.match(/repeating-linear-gradient/g)?.length).toBe(2);
      expect(wrongStyle.borderTopStyle).toBe('solid');
      expect(wrongStyle.borderTopWidth).toBe('2px');
    }
  });

  it('keeps active lit and player-selected tiles solid without background patterns', () => {
    const button = () =>
      (fixture.nativeElement as HTMLElement).querySelector('button.tile') as HTMLButtonElement;

    gameService.gameState.set('sequence');
    host.tile.set({
      id: 1,
      lit: true,
      selectedByPlayer: false,
    });
    fixture.detectChanges();
    expect(button().classList.contains('lit')).toBeTrue();
    expect(getComputedStyle(button()).backgroundImage).toBe('none');

    gameService.gameState.set('input');
    host.tile.set({
      id: 1,
      lit: false,
      selectedByPlayer: true,
    });
    fixture.detectChanges();
    expect(button().classList.contains('selected-by-player')).toBeTrue();
    expect(getComputedStyle(button()).backgroundImage).toBe('none');
  });

  it('renders decoy visual class, zap icon, and aria-disabled during sequence, and clears in review states', () => {
    const button = () =>
      (fixture.nativeElement as HTMLElement).querySelector('button.tile') as HTMLButtonElement;

    gameService.gameState.set('sequence');
    host.tile.set({
      id: 2,
      lit: false,
      decoy: true,
      selectedByPlayer: false,
    });
    fixture.detectChanges();

    expect(button().classList.contains('decoy')).toBeTrue();
    expect(button().getAttribute('aria-disabled')).toBe('true');
    expect(button().getAttribute('aria-label')).toBe('Tile 3, decoy');
    expect(button().querySelector('.tile-badge-decoy app-icon[data-icon="zap"] svg')).not.toBeNull();

    gameService.gameState.set('over');
    fixture.detectChanges();
    expect(button().classList.contains('decoy')).toBeFalse();
    expect(button().querySelector('.tile-badge-decoy')).toBeNull();
  });

  it('renders feature symbol and data-feature when lit or selected, and clears data-feature with mismatch/missed review hints', () => {
    const button = () =>
      (fixture.nativeElement as HTMLElement).querySelector('button.tile') as HTMLButtonElement;

    gameService.gameState.set('sequence');
    host.tile.set({
      id: 0,
      lit: true,
      feature: 'diamond',
      selectedByPlayer: false,
    });
    fixture.detectChanges();
    expect(button().getAttribute('data-feature')).toBe('diamond');
    expect(button().querySelector('.tile-feature-symbol app-icon[data-icon="shape-diamond"] svg')).not.toBeNull();
    expect(button().getAttribute('aria-label')).toBe('Tile 1, flashed Diamond');

    gameService.gameState.set('input');
    host.tile.set({
      id: 0,
      lit: false,
      selectedByPlayer: true,
      selectedFeature: 'star',
    });
    fixture.detectChanges();
    expect(button().getAttribute('data-feature')).toBe('star');
    expect(button().querySelector('.tile-feature-symbol app-icon[data-icon="shape-star"] svg')).not.toBeNull();
    expect(button().getAttribute('aria-label')).toBe('Tile 1, selected Star');

    // Review: feature mismatch shows wrong state, clears data-feature, reveals expected feature + order + x, and describes expected vs selected
    gameService.gameState.set('over');
    host.tile.set({
      id: 0,
      lit: false,
      feature: 'diamond',
      selectedByPlayer: true,
      selectedFeature: 'star',
      isCorrectAndClicked: false,
      isCorrectAndNotClicked: false,
      isIncorrectAndClicked: true,
      isFeatureMismatch: true,
      sequenceOrder: 1,
    });
    fixture.detectChanges();
    expect(button().getAttribute('data-feature')).toBeNull();
    expect(button().querySelector('.tile-feature-symbol')).toBeNull();
    expect(button().classList.contains('incorrect-clicked')).toBeTrue();
    expect(button().classList.contains('feature-mismatch')).toBeTrue();
    expect(button().querySelector('.tile-order')?.textContent?.trim()).toBe('1');
    expect(button().querySelector('.tile-badge-miss app-icon[data-icon="x"] svg')).not.toBeNull();
    expect(button().querySelector('.tile-badge-feature app-icon[data-icon="shape-diamond"] svg')).not.toBeNull();
    expect(button().getAttribute('aria-label')).toBe(
      'Tile 1, wrong feature: selected Star, expected Diamond, sequence step 1'
    );

    // Review: wrong-tile miss (non-mismatch) keeps only centered x without order or expected feature badge
    host.tile.set({
      id: 4,
      lit: false,
      selectedByPlayer: true,
      isCorrectAndClicked: false,
      isCorrectAndNotClicked: false,
      isIncorrectAndClicked: true,
      isFeatureMismatch: false,
      sequenceOrder: undefined,
    });
    fixture.detectChanges();
    expect(button().classList.contains('incorrect-clicked')).toBeTrue();
    expect(button().classList.contains('feature-mismatch')).toBeFalse();
    expect(button().querySelector('.tile-order')).toBeNull();
    expect(button().querySelector('.tile-badge-feature')).toBeNull();
    expect(button().querySelector('.tile-badge-miss app-icon[data-icon="x"] svg')).not.toBeNull();

    // Review: hit tile stays clean with sequence order and check badge only
    host.tile.set({
      id: 1,
      lit: false,
      feature: 'circle',
      selectedByPlayer: true,
      selectedFeature: 'circle',
      isCorrectAndClicked: true,
      isCorrectAndNotClicked: false,
      isIncorrectAndClicked: false,
      sequenceOrder: 3,
    });
    fixture.detectChanges();
    expect(button().getAttribute('data-feature')).toBeNull();
    expect(button().querySelector('.tile-order')?.textContent?.trim()).toBe('3');
    expect(button().querySelector('.tile-badge-hit app-icon[data-icon="check"] svg')).not.toBeNull();
    expect(button().querySelector('.tile-badge-feature')).toBeNull();

    // Review: missed target reveals corner feature badge alongside sequence step
    host.tile.set({
      id: 2,
      lit: false,
      feature: 'triangle',
      selectedByPlayer: false,
      isCorrectAndClicked: false,
      isCorrectAndNotClicked: true,
      isIncorrectAndClicked: false,
      sequenceOrder: 2,
    });
    fixture.detectChanges();
    expect(button().querySelector('.tile-order-missed')?.textContent?.trim()).toBe('2');
    expect(button().querySelector('.tile-badge-feature app-icon[data-icon="shape-triangle"] svg')).not.toBeNull();
    expect(button().getAttribute('aria-label')).toBe('Tile 3, missed target, Triangle, sequence step 2');
  });
});
