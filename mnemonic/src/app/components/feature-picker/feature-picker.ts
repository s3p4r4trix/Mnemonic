import {ChangeDetectionStrategy, Component, inject} from '@angular/core';
import {TILE_FEATURES, TileFeatureId} from '../../models/tile-feature.model';
import {GameService} from '../../services/game.service';
import {IconComponent} from '../icon/icon';

@Component({
  selector: 'app-feature-picker',
  imports: [IconComponent],
  templateUrl: './feature-picker.html',
  styleUrls: ['./feature-picker.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FeaturePickerComponent {
  readonly gameService = inject(GameService);
  readonly features = TILE_FEATURES;

  selectFeature(feature: TileFeatureId): void {
    this.gameService.selectFeature(feature);
  }
}
