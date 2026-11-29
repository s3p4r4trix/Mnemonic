import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogRef } from '@angular/material/dialog';
import { GameService } from '../../services/game.service';
import { SpanRoundDialogComponent } from './span-round-dialog';

describe('SpanRoundDialogComponent', () => {
  let fixture: ComponentFixture<SpanRoundDialogComponent>;
  let gameService: GameService;
  let dialogRefSpy: jasmine.SpyObj<MatDialogRef<SpanRoundDialogComponent>>;

  beforeEach(async () => {
    dialogRefSpy = jasmine.createSpyObj('MatDialogRef', ['close']);
    await TestBed.configureTestingModule({
      imports: [SpanRoundDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        GameService,
        { provide: MatDialogRef, useValue: dialogRefSpy },
      ],
    }).compileComponents();

    gameService = TestBed.inject(GameService);
    gameService.startSpanTest();
    fixture = TestBed.createComponent(SpanRoundDialogComponent);
  });

  afterEach(() => {
    fixture.destroy();
  });

  it('displays missed round summary, next span, and closes with next or end', () => {
    const seq = [...gameService.getSequence()];
    const wrong = gameService.tiles().find(t => !seq.includes(t.id))!;
    gameService.gameState.set('input');
    gameService.handlePlayerTileClick(wrong.id);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const text = host.textContent ?? '';
    expect(text).toContain('Round 1 of 10');
    expect(text).toContain('Span 4 Missed');
    expect(text).toContain('Next: Round 2 · Span 3');
    expect(text).toContain('Take a breath and reset');
    expect(host.querySelector('#span-next-round-button')?.textContent?.trim()).toBe('Start Round 2');
    expect(host.querySelector('#span-next-round-button app-icon[data-icon="play"] svg')).not.toBeNull();

    (host.querySelector('#span-next-round-button') as HTMLButtonElement).click();
    expect(dialogRefSpy.close).toHaveBeenCalledWith('next');

    (host.querySelector('#span-round-end-button') as HTMLButtonElement).click();
    expect(dialogRefSpy.close).toHaveBeenCalledWith('end');
  });

  it('displays passed round summary and encourages steady pacing', () => {
    const seq = [...gameService.getSequence()];
    gameService.gameState.set('input');
    seq.forEach(id => gameService.handlePlayerTileClick(id));
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const text = host.textContent ?? '';
    expect(text).toContain('Span 4 Cleared!');
    expect(text).toContain('Next: Round 2 · Span 5');
    expect(text).toContain('Ready when you are');
    expect(host.querySelector('.round-status-banner.is-passed')).not.toBeNull();
  });
});
