import { GameMode } from './game-mode.model';

export type BriefingTopicId = GameMode | 'practice' | 'daily' | 'span-test';
export type GuideTopicId = BriefingTopicId | 'install';

export const BRIEFING_TOPIC_IDS: readonly BriefingTopicId[] = [
  'classic',
  'reverse',
  'strict',
  'spatial-flash',
  'dual-feature',
  'practice',
  'daily',
  'span-test',
];

export const GUIDE_TOPIC_IDS: readonly GuideTopicId[] = [
  ...BRIEFING_TOPIC_IDS,
  'install',
];

export const MODE_BRIEFINGS_STORAGE_KEY = 'mnemonic:briefings:v1';

export interface ModeBriefing {
  readonly id: GuideTopicId;
  readonly shortLabel: string;
  readonly title: string;
  readonly badge: string;
  readonly summary: string;
  readonly rules: readonly string[];
  readonly scoringNote: string;
}

export const MODE_BRIEFINGS: Record<BriefingTopicId, ModeBriefing> = {
  classic: {
    id: 'classic',
    shortLabel: 'Classic',
    title: 'Classic Mode',
    badge: 'Ranked · Sequential',
    summary:
      'Watch each tile light up in order followed by a final full flash, then repeat the pattern.',
    rules: [
      'Level 1 starts on a 3x3 grid with 3 tiles; clearing a round adds 1 tile and grows the grid past half capacity.',
      'Tapping all tiles in exact order earns 2 points per tile and builds a streak multiplier up to 2x.',
      'Tapping all target tiles out of order still clears the round at 1 point per tile, while any wrong tile ends the run.',
      'Use your 1x Replay lifeline (or press R) before your first tap to rewatch the sequence; using it resets your streak to 0.',
      'Turn on Decoys in setup to mix amber decoy flashes into sequence playback without a final full-pattern flash, earning +50% round points.',
    ],
    scoringNote: 'Personal bests and recent runs save under Stats > Classic. When global percentiles are enabled, anonymous score buckets sync with zero personal data.',
  },
  reverse: {
    id: 'reverse',
    shortLabel: 'Reverse',
    title: 'Reverse Recall',
    badge: 'Ranked · Sequential',
    summary:
      'Watch the sequence play forward, then tap the target tiles back from last to first.',
    rules: [
      'Tiles light up one by one followed by a brief full-pattern flash.',
      'Tap the final tile first and work backward to the opening tile.',
      'Tapping all target tiles out of order still clears at 1 point per tile; any wrong tile ends the run.',
      'Use your 1x Replay lifeline (or press R) before your first tap to rewatch the sequence; using it resets your streak to 0.',
      'Turn on Decoys in setup to mix amber decoy flashes into sequence playback without a final full-pattern flash, earning +50% round points.',
    ],
    scoringNote: 'Exact reverse order earns 3 points per tile and builds up to a 2x streak.',
  },
  strict: {
    id: 'strict',
    shortLabel: 'Strict',
    title: 'Strict Order',
    badge: 'Ranked · Sudden Death',
    summary:
      'Repeat every flashed step in exact forward order with zero margin for error.',
    rules: [
      'Each tap is checked immediately against the expected sequence step.',
      'One wrong or out-of-order tap ends the round and finishes the run right away.',
      'Tune tempo with Relaxed, Normal, or Speed presets before starting.',
      'Use your 1x Replay lifeline (or press R) before your first tap to rewatch the sequence; using it resets your streak to 0.',
      'Turn on Decoys in setup to mix amber decoy flashes into sequence playback without a final full-pattern flash, earning +50% round points.',
    ],
    scoringNote: 'Every cleared round earns 2 points per tile with up to a 2.5x streak multiplier.',
  },
  'spatial-flash': {
    id: 'spatial-flash',
    shortLabel: 'Flash',
    title: 'Spatial Flash',
    badge: 'Ranked · Simultaneous',
    summary:
      'All target tiles flash together in a single burst with no step-by-step sequence.',
    rules: [
      'Take in the entire spatial arrangement during the flash window.',
      'Tap every flashed tile in any order to clear the round.',
      'Missing a tile ends the run once your selections match the target count.',
      'Use your 1x Replay lifeline (or press R) before your first tap to rewatch the sequence; using it resets your streak to 0.',
      'Turn on Decoys in setup to include amber decoy tiles during the flash burst to ignore for +50% round points.',
    ],
    scoringNote: 'Awards 1 point per target tile and builds consecutive clear streaks up to 2x.',
  },
  'dual-feature': {
    id: 'dual-feature',
    shortLabel: 'Dual',
    title: 'Dual-Feature Recall',
    badge: 'Ranked · Feature + Position',
    summary:
      'Watch the board build up tile by tile, each with a distinct color and symbol, then recall both tile position and feature.',
    rules: [
      'Each step lights a tile with a Circle, Diamond, Triangle, or Star feature, and earlier tiles stay lit so the board builds up before a short hold on the full pattern.',
      'Select the matching feature using the feature picker or keys 1–4 before tapping each tile.',
      'Exact sequence order earns 3 points per tile with up to a 2x streak; out-of-order taps still clear at 1 point per tile if all tiles and features match.',
      'Tapping any non-target tile or a target tile with the wrong feature ends the run.',
      'Use your 1x Replay lifeline (or press R) before your first tap to rewatch the sequence; using it resets your streak to 0.',
      'Turn on Decoys in setup to mix amber decoy flashes into sequence playback without a final full-pattern flash, earning +50% round points.',
    ],
    scoringNote: 'Personal bests and recent runs save under Stats > Dual.',
  },
  practice: {
    id: 'practice',
    shortLabel: 'Practice',
    title: 'Practice Sandbox',
    badge: 'Unranked · Custom Level',
    summary:
      'Drill any fixed level from 1 (3x3, 3 tiles) to 50 (8x8, 30 tiles) using any mode and speed.',
    rules: [
      'Both cleared and missed rounds pause on the review board with numbered step overlays.',
      'Repeat the same level immediately or return to setup to switch mode, speed, or level.',
      'Turn on Decoys in setup to practice ignoring amber decoy flashes during playback.',
      'Tap End Practice at any time to exit cleanly.',
    ],
    scoringNote: 'Practice runs are unranked and never alter Stats or Daily Challenge.',
  },
  daily: {
    id: 'daily',
    shortLabel: 'Daily',
    title: 'Daily Challenge',
    badge: 'Daily Seed · Classic Normal',
    summary:
      'Play today’s deterministic Classic sequence at Normal speed shared for the current local date.',
    rules: [
      'Level sequences are seeded by your local YYYY-MM-DD calendar date.',
      'Your first finished attempt locks today’s official score, daily streak, and 12-week heatmap cell.',
      'Additional attempts play as unranked replays with a copyable result card.',
    ],
    scoringNote: 'Daily scores save separately under Stats > Daily and optionally contribute an anonymous score bucket for daily global percentiles.',
  },
  'span-test': {
    id: 'span-test',
    shortLabel: 'Span Test',
    title: 'Adaptive Span Test',
    badge: 'Diagnostic · 10 Rounds',
    summary:
      'Estimate your working-memory span across 10 adaptive rounds on a fixed 4x4 grid.',
    rules: [
      'Tiles flash one by one at Normal speed (700 ms) with no final simultaneous flash.',
      'Exact forward order is required; any wrong tap ends the round immediately.',
      'Rounds step 1-up until your first miss, then follow 2-up/1-down across spans 2–12 with a calm pause between rounds.',
    ],
    scoringNote:
      'Round 10 charts your converged span against an optional educational Corsi reference curve and saves under Stats > Span.',
  },
};

export const MODE_BRIEFING_LIST: readonly ModeBriefing[] = BRIEFING_TOPIC_IDS.map(
  id => MODE_BRIEFINGS[id]
);

export const INSTALL_GUIDE_TOPIC: ModeBriefing = {
  id: 'install',
  shortLabel: 'Install',
  title: 'Install on Phone',
  badge: 'Offline App · Home Screen',
  summary:
    'Add Mnemonic Trainer to your home screen to launch full-screen and play cached rounds offline.',
  rules: [
    'iPhone or iPad (Safari): tap Share in the browser bar, then choose Add to Home Screen.',
    'Android (Chrome or Edge): tap the browser menu, then choose Install app or Add to Home screen.',
    'Android (Firefox): tap the browser menu, then choose Install.',
    'App updates cache quietly in the background and prompt you to reload only between rounds.',
  ],
  scoringNote:
    'Your stats, daily streaks, and Span Test history stay in local browser storage on that device.',
};

export const GUIDE_BRIEFINGS: Record<GuideTopicId, ModeBriefing> = {
  ...MODE_BRIEFINGS,
  install: INSTALL_GUIDE_TOPIC,
};

export const GUIDE_BRIEFING_LIST: readonly ModeBriefing[] = GUIDE_TOPIC_IDS.map(
  id => GUIDE_BRIEFINGS[id]
);

/**
 * Type guard verifying a value matches one of the supported briefing topics.
 */
export function isBriefingTopicId(value: unknown): value is BriefingTopicId {
  return (
    typeof value === 'string' &&
    (BRIEFING_TOPIC_IDS as readonly string[]).includes(value)
  );
}
