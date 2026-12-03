import { TileFeatureId } from './tile-feature.model';

export interface Tile {
  id: number;
  lit: boolean;
  decoy?: boolean;
  feature?: TileFeatureId;
  selectedByPlayer: boolean;
  selectedFeature?: TileFeatureId;
  isCorrectAndClicked?: boolean;
  isCorrectAndNotClicked?: boolean;
  isIncorrectAndClicked?: boolean;
  isFeatureMismatch?: boolean;
  sequenceOrder?: number;
}
