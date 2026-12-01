export type SpeedPreset = "relaxed" | "normal" | "speed";

export interface PlaybackTimings {
  readonly tileLitMs: number;
  readonly tileGapMs: number;
  readonly allLitMs: number;
  readonly retentionLeadMs: number;
  readonly decoyLitMs: number;
  readonly decoyGapMs: number;
  readonly retentionTailMs: number;
}

export interface SpeedPresetConfig extends PlaybackTimings {
  readonly id: SpeedPreset;
  readonly label: string;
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
    tileLitMs: 950,
    tileGapMs: 400,
    allLitMs: 1300,
    retentionLeadMs: 550,
    decoyLitMs: 650,
    decoyGapMs: 320,
    retentionTailMs: 700,
  },
  normal: {
    id: "normal",
    label: "Normal",
    tileLitMs: 700,
    tileGapMs: 300,
    allLitMs: 1000,
    retentionLeadMs: 450,
    decoyLitMs: 500,
    decoyGapMs: 250,
    retentionTailMs: 550,
  },
  speed: {
    id: "speed",
    label: "Speed",
    tileLitMs: 450,
    tileGapMs: 180,
    allLitMs: 650,
    retentionLeadMs: 350,
    decoyLitMs: 350,
    decoyGapMs: 180,
    retentionTailMs: 400,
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
    retentionLeadMs: base.retentionLeadMs,
    decoyLitMs: base.decoyLitMs,
    decoyGapMs: base.decoyGapMs,
    retentionTailMs: base.retentionTailMs,
  };
}
