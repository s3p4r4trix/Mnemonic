export type GameMode = "classic" | "reverse" | "strict" | "spatial-flash" | "dual-feature";

export interface GameModeConfig {
  readonly id: GameMode;
  readonly label: string;
  readonly shortLabel: string;
  readonly description: string;
  readonly inputHint: string;
  readonly playback: "sequential" | "simultaneous";
  readonly orderMatters: boolean;
  readonly inSequencePoints: number;
  readonly maxStreakMultiplier: number;
}

export const GAME_MODE_IDS: readonly GameMode[] = [
  "classic",
  "reverse",
  "strict",
  "spatial-flash",
  "dual-feature",
];

export const GAME_MODE_CONFIGS: Record<GameMode, GameModeConfig> = {
  classic: {
    id: "classic",
    label: "Classic",
    shortLabel: "Classic",
    description: "Repeat the sequence. Exact order earns double points.",
    inputHint: "Your turn! Double score when in sequence!",
    playback: "sequential",
    orderMatters: true,
    inSequencePoints: 2,
    maxStreakMultiplier: 2,
  },
  reverse: {
    id: "reverse",
    label: "Reverse Recall",
    shortLabel: "Reverse",
    description: "Tap the sequence in reverse order. Exact reverse earns triple points.",
    inputHint: "Your turn! Triple score in reverse order!",
    playback: "sequential",
    orderMatters: true,
    inSequencePoints: 3,
    maxStreakMultiplier: 2,
  },
  strict: {
    id: "strict",
    label: "Strict Order",
    shortLabel: "Strict",
    description: "Exact order required. One wrong tap ends the run. Streaks reach 2.5x.",
    inputHint: "Your turn! Tap in exact order.",
    playback: "sequential",
    orderMatters: true,
    inSequencePoints: 2,
    maxStreakMultiplier: 2.5,
  },
  "spatial-flash": {
    id: "spatial-flash",
    label: "Spatial Flash",
    shortLabel: "Flash",
    description: "All target tiles flash together. Recall every tile.",
    inputHint: "Your turn! Tap all flashed tiles.",
    playback: "simultaneous",
    orderMatters: false,
    inSequencePoints: 1,
    maxStreakMultiplier: 2,
  },
  "dual-feature": {
    id: "dual-feature",
    label: "Dual-Feature",
    shortLabel: "Dual",
    description: "Tiles build up with color and symbol. Recall both tile and feature.",
    inputHint: "Pick a feature, then tap each flashed tile.",
    playback: "sequential",
    orderMatters: true,
    inSequencePoints: 3,
    maxStreakMultiplier: 2,
  },
};

export const GAME_MODES: readonly GameModeConfig[] = GAME_MODE_IDS.map(
  id => GAME_MODE_CONFIGS[id]
);
