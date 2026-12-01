import {ChangeDetectionStrategy, Component, provideZonelessChangeDetection, signal} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {StatTickDirective} from './stat-tick.directive';

@Component({
  imports: [StatTickDirective],
  template: `<span class="stat-value" [appStatTick]="stat()" [attr.data-other]="other()">{{ stat() }}</span>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class StatTickHostComponent {
  readonly stat = signal<string | number | null | undefined>(0);
  readonly other = signal(0);
}

describe('StatTickDirective', () => {
  let fixture: ComponentFixture<StatTickHostComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StatTickHostComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();

    fixture = TestBed.createComponent(StatTickHostComponent);
    fixture.detectChanges();
  });

  it('alternates stat-tick-a and stat-tick-b on value changes without recreating the host element', () => {
    const initialSpan = fixture.nativeElement.querySelector('.stat-value') as HTMLSpanElement;

    expect(initialSpan.classList.contains('stat-tick-a')).toBe(false);
    expect(initialSpan.classList.contains('stat-tick-b')).toBe(false);

    fixture.componentInstance.stat.set(10);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.stat-value')).toBe(initialSpan);
    expect(initialSpan.classList.contains('stat-tick-a')).toBe(true);
    expect(initialSpan.classList.contains('stat-tick-b')).toBe(false);

    // Re-evaluating template when another signal changes preserves the current phase
    fixture.componentInstance.other.set(1);
    fixture.detectChanges();
    expect(initialSpan.classList.contains('stat-tick-a')).toBe(true);
    expect(initialSpan.classList.contains('stat-tick-b')).toBe(false);

    fixture.componentInstance.stat.set(null);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.stat-value')).toBe(initialSpan);
    expect(initialSpan.classList.contains('stat-tick-a')).toBe(false);
    expect(initialSpan.classList.contains('stat-tick-b')).toBe(true);

    fixture.componentInstance.stat.set(undefined);
    fixture.detectChanges();
    expect(initialSpan.classList.contains('stat-tick-a')).toBe(true);
    expect(initialSpan.classList.contains('stat-tick-b')).toBe(false);

    fixture.componentInstance.stat.set('20');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.stat-value')).toBe(initialSpan);
    expect(initialSpan.classList.contains('stat-tick-a')).toBe(false);
    expect(initialSpan.classList.contains('stat-tick-b')).toBe(true);
  });
});
