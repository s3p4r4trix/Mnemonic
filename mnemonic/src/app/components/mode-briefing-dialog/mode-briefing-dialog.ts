import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import {
  BriefingTopicId,
  GUIDE_BRIEFINGS,
  GUIDE_BRIEFING_LIST,
  GuideTopicId,
} from '../../models/mode-briefing.model';
import { ModeBriefingService } from '../../services/mode-briefing.service';
import { IconComponent } from '../icon/icon';

export type ModeBriefingDialogData =
  | { readonly mode: 'pre-run'; readonly topic: BriefingTopicId; readonly startLabel: string }
  | { readonly mode: 'guide'; readonly activeTopic: GuideTopicId };

@Component({
  selector: 'app-mode-briefing-dialog',
  imports: [IconComponent, MatButtonModule, MatDialogModule],
  templateUrl: './mode-briefing-dialog.html',
  styleUrls: ['./mode-briefing-dialog.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ModeBriefingDialogComponent {
  readonly data = inject<ModeBriefingDialogData>(MAT_DIALOG_DATA);
  readonly briefingService = inject(ModeBriefingService);
  readonly #dialogRef = inject(MatDialogRef<ModeBriefingDialogComponent>);
  readonly #hostEl = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly topics = GUIDE_BRIEFING_LIST;
  readonly selectedTopic = signal<GuideTopicId>(
    this.data.mode === 'pre-run' ? this.data.topic : this.data.activeTopic
  );
  readonly dontShowAgain = signal(false);
  readonly activeBriefing = computed(() => GUIDE_BRIEFINGS[this.selectedTopic()]);

  constructor() {
    effect(() => {
      this.selectedTopic();
      if (this.data.mode !== 'guide') return;
      queueMicrotask(() => {
        this.#hostEl.nativeElement
          .querySelector<HTMLElement>('.guide-tab.active')
          ?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
      });
    });
  }

  selectTopic(topic: GuideTopicId): void {
    this.selectedTopic.set(topic);
  }

  onDontShowChange(event: Event): void {
    this.dontShowAgain.set((event.target as HTMLInputElement).checked);
  }

  resetBriefings(): void {
    this.briefingService.resetBriefings();
    queueMicrotask(() => {
      this.#hostEl.nativeElement
        .querySelector<HTMLButtonElement>('#briefing-close-button')
        ?.focus();
    });
  }

  onStart(): void {
    if (this.data.mode === 'pre-run' && this.dontShowAgain()) {
      this.briefingService.dismiss(this.data.topic);
    }
    this.#dialogRef.close(true);
  }

  onCancel(): void {
    this.#dialogRef.close(false);
  }
}
