# Mnemonic Trainer Roadmap

Planned improvements ordered by priority. Completed Phase 1 work (responsive grid, compact header, cancellable playback, HUD progress, round-cleared transition, Game Over review overlays, keyboard navigation, `OnPush`, live-browser E2E checks, and GitHub Actions CI/Pages), Phase 2 work (Web Audio pentatonic tones and mute toggle, `localStorage` stats and stats dialog, and consecutive in-sequence streak multiplier), completed Phase 3 work (mode selector for Classic, Reverse Recall, Strict Order, Spatial Flash, per-mode stats, Relaxed/Normal/Speed presets with inline millisecond hints, date-seeded Daily Challenge with streak tracking, shareable summary cards, a 12-week Stats heatmap, and unranked Practice sandbox with selectable level 1–30, mode, and post-round repeat or setup swap), Phase 3.5 PR 1–4 plus the inline SVG icon system (unified Ink & Iris theme tokens, WCAG contrast gates, fluid CSS `aspect-ratio` grid, `border-box`, `100dvh`, safe-area insets, aligned columns, two-column short-landscape playfield, scrollable `92dvh` dialogs, scrollable `320px` Stats tabs, tap-inspectable heatmap detail bar, `44px` UI touch targets, extended `prefers-reduced-motion`, review board prioritized above setup controls on `over`, zero-dependency `currentColor` inline SVG icons, and pure-CSS motion tokens with sliding segmented pills, wrong-tap shake, badge pop-ins, prompt swaps, header icon swaps, and HUD ticks), and completed Phase 4 Adaptive staircase span test (10-round 1-up fast-start into 2-up/1-down diagnostic on a fixed `4x4` grid with strict sequential Normal playback, player-paced `SpanRoundDialogComponent` between-round pauses, dismissible first-run `ModeBriefingDialogComponent` briefings plus `?` rules guide, `SpanTestDialogComponent` staircase trace and optional age-bracketed Corsi reference curve, `SpanTestService` persistence, and **Stats > Span** tab) have been removed.

## Phase 3: Game Modes and Replayability

- **Optional lifelines.** Optional 3-lives or one-time replay-sequence lifeline.

## Phase 4: Cognitive Training Depth

- **Interference and retention delay.** Optional decoy flashes during playback or a brief delay before input to train working-memory maintenance under distraction.
- **Dual-feature recall.** Tiles flash with distinct colors or symbols in addition to position, requiring combined feature and spatial recall.

## Phase 5: Platform, Accessibility, and Analytics

- **Accessibility tile patterns.** Colorblind-safe tile patterns for hit, miss, and wrong states (complementary to sequence numbers and badges).
- **PWA and offline support.** Add `@angular/pwa` (web manifest and service worker) for home-screen install and offline play.
- **Haptics and cognitive analytics.** Optional `navigator.vibrate()` on mobile taps and a lightweight progress chart tracking rolling median working-memory span and recall time per tile across sessions.
