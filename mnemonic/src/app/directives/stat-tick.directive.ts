import {Directive, input, linkedSignal} from '@angular/core';

/**
 * Alternates between two animation classes whenever the bound value changes so CSS keyframe ticks
 * re-trigger without tearing down or re-creating the host DOM element.
 */
@Directive({
  selector: '[appStatTick]',
  host: {
    '[class.stat-tick-a]': 'tickPhase() === 1',
    '[class.stat-tick-b]': 'tickPhase() === 2',
  },
})
export class StatTickDirective {
  readonly value = input<string | number | null | undefined>(undefined, {alias: 'appStatTick'});

  readonly tickPhase = linkedSignal<string | number | null | undefined, 0 | 1 | 2>({
    source: this.value,
    computation: (next, previous) => {
      if (!previous) return 0;
      if (Object.is(next, previous.source)) return previous.value;
      return previous.value === 1 ? 2 : 1;
    },
  });
}
