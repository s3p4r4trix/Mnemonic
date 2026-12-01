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
      expect(button().getAttribute('aria-label')).toBe('Tile 1, correct, sequence step 2');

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
      expect(button().getAttribute('aria-label')).toBe('Tile 4, missed target, sequence step 4');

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
      expect(button().getAttribute('aria-label')).toBe('Tile 6, incorrect selection');
    }
  });

  it('renders decoy visual class, zap icon, and aria-disabled during retention, and clears in review states', () => {
    const button = () =>
      (fixture.nativeElement as HTMLElement).querySelector('button.tile') as HTMLButtonElement;

    gameService.gameState.set('retention');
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
});
