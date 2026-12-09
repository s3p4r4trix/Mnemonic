export type SpeedPreset = "relaxed" | "normal" | "speed";

export interface PlaybackTimings {
  readonly tileLitMs: number;
  readonly tileGapMs: number;
  readonly allLitMs: number;
}

export interface SpeedPresetConfig extends PlaybackTimings {
  readonly id: SpeedPreset;
  readonly label: string;
  /** Round-point multiplier rewarding faster playback (ranked and Practice runs). */
  readonly scoreMultiplier: number;
}

export const SPEED_PRESET_IDS: readonly SpeedPreset[] = [
  "relaxed",
  "normal",
  "speed",
];

export const SPEED_PRESET_CONFIGS: Record<SpeedPreset, SpeedPresetConfig> = {
  relaxed: {
    id: "relaxed",
    label: "Relaxed",
    scoreMultiplier: 0.8,
    tileLitMs: 950,
    tileGapMs: 400,
    allLitMs: 1300,
  },
  normal: {
    id: "normal",
    label: "Normal",
    scoreMultiplier: 1,
    tileLitMs: 700,
    tileGapMs: 300,
    allLitMs: 1000,
  },
  speed: {
    id: "speed",
    label: "Speed",
    scoreMultiplier: 1.25,
    tileLitMs: 450,
    tileGapMs: 180,
    allLitMs: 650,
  },
};

export const SPEED_PRESETS: readonly SpeedPresetConfig[] = SPEED_PRESET_IDS.map(
  id => SPEED_PRESET_CONFIGS[id]
);

export function isSpeedPreset(value: unknown): value is SpeedPreset {
  return typeof value === "string" && (SPEED_PRESET_IDS as readonly string[]).includes(value);
}

/**
 * Returns playback durations for a speed preset.
 */
export function computePlaybackTimings(preset: SpeedPreset): PlaybackTimings {
  const base = SPEED_PRESET_CONFIGS[preset];
  return {
    tileLitMs: base.tileLitMs,
    tileGapMs: base.tileGapMs,
    allLitMs: base.allLitMs,
  };
}

/**
 * Returns the round-point multiplier for a speed preset.
 */
export function speedScoreMultiplier(preset: SpeedPreset): number {
  return SPEED_PRESET_CONFIGS[preset].scoreMultiplier;
}
