import { IconName } from '../components/icon/icon-registry';

export type TileFeatureId = 'circle' | 'diamond' | 'triangle' | 'star';

export interface TileFeatureConfig {
  readonly id: TileFeatureId;
  readonly label: string;
  readonly icon: IconName;
  readonly shortcut: string;
}

export const TILE_FEATURE_IDS: readonly TileFeatureId[] = [
  'circle',
  'diamond',
  'triangle',
  'star',
];

export const TILE_FEATURE_CONFIGS: Record<TileFeatureId, TileFeatureConfig> = {
  circle: {
    id: 'circle',
    label: 'Circle',
    icon: 'shape-circle',
    shortcut: '1',
  },
  diamond: {
    id: 'diamond',
    label: 'Diamond',
    icon: 'shape-diamond',
    shortcut: '2',
  },
  triangle: {
    id: 'triangle',
    label: 'Triangle',
    icon: 'shape-triangle',
    shortcut: '3',
  },
  star: {
    id: 'star',
    label: 'Star',
    icon: 'shape-star',
    shortcut: '4',
  },
};

export const TILE_FEATURES: readonly TileFeatureConfig[] = TILE_FEATURE_IDS.map(
  id => TILE_FEATURE_CONFIGS[id]
);
