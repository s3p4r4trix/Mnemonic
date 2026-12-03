import {ChangeDetectionStrategy, Component, computed, inject, input, output} from '@angular/core';
import {TILE_FEATURE_CONFIGS, TileFeatureId} from '../../models/tile-feature.model';
import {GameService} from '../../services/game.service';
import {Tile} from '../../models/tile.model';
import {IconComponent} from '../icon/icon';
import {IconName} from '../icon/icon-registry';

@Component({
  selector: "app-tile",
  imports: [IconComponent],
  template: `
    <button
      type="button"
      class="tile"
      [attr.data-tile-id]="tile().id"
      [attr.data-feature]="activeTileFeature()"
      [class.interactive]="gameService.gameState() === 'input'"
      [class.lit]="tile().lit && !gameService.isReviewState()"
      [class.decoy]="tile().decoy && !gameService.isReviewState()"
      [class.selected-by-player]="tile().selectedByPlayer && !gameService.isReviewState()"
      [class.round-cleared]="gameService.gameState() === 'round-cleared' && tile().selectedByPlayer"
      [class.correct-clicked]="gameService.isReviewState() && tile().isCorrectAndClicked"
      [class.correct-not-clicked]="gameService.isReviewState() && tile().isCorrectAndNotClicked"
      [class.incorrect-clicked]="gameService.isReviewState() && tile().isIncorrectAndClicked"
      [class.feature-mismatch]="gameService.isReviewState() && tile().isIncorrectAndClicked && tile().isFeatureMismatch && !!tile().feature"
      [attr.aria-pressed]="tile().selectedByPlayer"
      [attr.aria-disabled]="gameService.gameState() !== 'input'"
      [attr.aria-label]="ariaLabel()"
      (click)="onTileClick()">
      @if (gameService.isReviewState()) {
        @if (tile().isCorrectAndClicked) {
          <span class="tile-order" aria-hidden="true">{{ tile().sequenceOrder }}</span>
          <span class="tile-badge tile-badge-hit" aria-hidden="true">
            <app-icon name="check" [strokeWidth]="2.5" aria-hidden="true" />
          </span>
        } @else if (tile().isCorrectAndNotClicked) {
          <span class="tile-order tile-order-missed" aria-hidden="true">{{ tile().sequenceOrder }}</span>
          @if (tile().feature; as feature) {
            <span class="tile-badge tile-badge-feature" aria-hidden="true">
              <app-icon [name]="featureIcon(feature)" [strokeWidth]="2.25" aria-hidden="true" />
            </span>
          }
        } @else if (tile().isIncorrectAndClicked) {
          @if (tile().isFeatureMismatch && tile().feature; as feature) {
            <span class="tile-badge tile-badge-miss tile-badge-miss-compact" aria-hidden="true">
              <app-icon name="x" [strokeWidth]="2.5" aria-hidden="true" />
            </span>
            <span class="tile-badge tile-badge-feature" aria-hidden="true">
              <app-icon [name]="featureIcon(feature)" [strokeWidth]="2.25" aria-hidden="true" />
            </span>
            @if (tile().sequenceOrder !== undefined) {
              <span class="tile-order" aria-hidden="true">{{ tile().sequenceOrder }}</span>
            }
          } @else {
            <span class="tile-badge tile-badge-miss" aria-hidden="true">
              <app-icon name="x" [strokeWidth]="2.5" aria-hidden="true" />
            </span>
          }
        }
      } @else if (tile().decoy) {
        <span class="tile-badge tile-badge-decoy" aria-hidden="true">
          <app-icon name="zap" [strokeWidth]="2.5" aria-hidden="true" />
        </span>
      } @else if (activeTileFeature(); as feature) {
        <span class="tile-feature-symbol" aria-hidden="true">
          <app-icon [name]="featureIcon(feature)" [strokeWidth]="2.25" aria-hidden="true" />
        </span>
      }
    </button>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: "./tile.scss",
})
export class TileComponent {
  gameService = inject(GameService);

  tile = input.required<Tile>();
  tileClicked = output<number>();

  readonly activeTileFeature = computed<TileFeatureId | null>(() => {
    if (this.gameService.isReviewState()) return null;
    const t = this.tile();
    if (t.lit && t.feature) return t.feature;
    if (t.selectedByPlayer && t.selectedFeature) return t.selectedFeature;
    return null;
  });

  readonly ariaLabel = computed(() => {
    const t = this.tile();
    const base = `Tile ${t.id + 1}`;
    if (this.gameService.isReviewState()) {
      if (t.isCorrectAndClicked) {
        return t.feature
          ? `${base}, correct, ${this.#featureLabel(t.feature)}, sequence step ${t.sequenceOrder}`
          : `${base}, correct, sequence step ${t.sequenceOrder}`;
      }
      if (t.isCorrectAndNotClicked) {
        return t.feature
          ? `${base}, missed target, ${this.#featureLabel(t.feature)}, sequence step ${t.sequenceOrder}`
          : `${base}, missed target, sequence step ${t.sequenceOrder}`;
      }
      if (t.isIncorrectAndClicked) {
        if (t.isFeatureMismatch && t.feature && t.selectedFeature) {
          return `${base}, wrong feature: selected ${this.#featureLabel(t.selectedFeature)}, expected ${this.#featureLabel(t.feature)}, sequence step ${t.sequenceOrder}`;
        }
        return `${base}, incorrect selection`;
      }
    } else if (t.decoy) {
      return `${base}, decoy`;
    } else {
      const feature = this.activeTileFeature();
      if (feature) {
        const prefix = t.lit ? 'flashed' : 'selected';
        return `${base}, ${prefix} ${this.#featureLabel(feature)}`;
      }
    }
    return base;
  });

  featureIcon(feature: TileFeatureId): IconName {
    return TILE_FEATURE_CONFIGS[feature].icon;
  }

  #featureLabel(feature: TileFeatureId): string {
    return TILE_FEATURE_CONFIGS[feature].label;
  }

  onTileClick(): void {
    // Prevent clicking if not in "input" state (already handled by GameService, but good for UI guard)
    if (this.gameService.gameState() === "input") {
      this.tileClicked.emit(this.tile().id);
    }
  }
}
