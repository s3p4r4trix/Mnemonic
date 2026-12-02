# Mnemonic Trainer Design System

Single-source visual and layout contract for the **Ink & Iris** theme.

## Theme architecture

- Theme classes (`.light`, `.dark`) and `color-scheme` live on `<html>` (`document.documentElement`), never `<body>`.
- `<head>` declares `<meta name="color-scheme" content="light dark">`, runs a synchronous theme script before first paint, and keeps `<meta name="theme-color">` aligned (`#f8f7fc` light, `#11101a` dark).
- Angular Material `--mat-sys-*` tokens emit once from `mat.theme(..., theme.$ink-iris-overrides)` in [styles.scss](mnemonic/src/styles.scss). Legacy `--md-sys-color-*` tokens are disallowed.
- Gameplay states use `--game-*` CSS variables via `light-dark(...)` in [_theme.scss](mnemonic/src/assets/_theme.scss).
- Numeric counters, `.speed-pill-hint`, and tables use `font-variant-numeric: tabular-nums` with loaded Roboto weights `400`, `500`, `600`, and `700`.

## Ink & Iris color tokens

| Token / Role | Light | Dark | Purpose |
| --- | --- | --- | --- |
| `surface`, `background` | `#F8F7FC` | `#11101A` | Page canvas |
| `--game-card-bg`, `surface-container-high` | `#FFFFFF` | `#1B1929` | HUD card, setup card, dialogs |
| `--game-card-border` | `#E3DFEE` | `#2E2A44` | Card and dialog hairlines |
| `--game-board-bg`, `surface-container` | `#ECEAF6` | `#151321` | Recessed grid tray and pill tracks |
| `--game-tile-idle-bg` | `#FFFFFF` | `#252238` | Unselected tile fill |
| `--game-tile-idle-border` | `#D1CCE3` | `#3B3657` | Unselected tile border |
| `primary`, `--game-tile-lit-bg` | `#5B46F5` | `#A78BFA` | Sequence flash, active pills, filled CTA |
| `secondary`, `--game-tile-selected-bg` | `#0F766E` | `#2DD4BF` | Player-selected tile during input |
| `--game-tile-hit-bg` / `-text` | `#DCFCE7` / `#14532D` | `#166534` / `#DCFCE7` | Correct hit review and Round Cleared |
| `--game-tile-hit-pattern` | `rgba(22, 163, 74, 0.16)` (`0.26` high contrast) | `rgba(5, 46, 22, 0.34)` (`0.50` high contrast) | Hit review `radial-gradient` dots (`>= 4.5:1` blended text) |
| `--game-tile-miss-pattern` | `rgba(91, 70, 245, 0.12)` (`0.22` high contrast) | `rgba(167, 139, 250, 0.14)` (`0.24` high contrast) | Missed review `45deg` stripes (`>= 4.5:1` blended text) |
| `--game-tile-wrong-bg` / `-text` | `#FEE2E2` / `#991B1B` | `#991B1B` / `#FEE2E2` | Incorrect tap review |
| `--game-tile-wrong-pattern` | `rgba(220, 38, 38, 0.11)` (`0.15` high contrast) | `rgba(69, 10, 10, 0.28)` (`0.40` high contrast) | Wrong review dual `45deg` / `-45deg` crosshatch (`>= 4.5:1` at 2x overlap) |
| `--game-tile-decoy-bg` / `-text` | `#B45309` / `#FFFFFF` | `#F59E0B` / `#291504` | Interleaved or simultaneous decoy flash (`>= 3.0:1` vs idle, `>= 4.5:1` icon/text) |
| `--game-tile-decoy-border` | `#78350F` | `#FDE68A` | `2px dashed` decoy tile outline |
| `--game-accent-bg` / `-text` | `#FEF3C7` / `#92400E` | `#78350F` / `#FEF3C7` | Streak multiplier, Daily, New Best pills |
| `outline` | `#767194` | `#7E789C` | Outlined toggle borders (`>= 3:1`) |

## Quality gates and responsive targets

- **Contrast (PR 1, enforced in `e2e-check.mjs`).** Body and control text `>= 4.5:1`; tile state deltas (lit vs idle, selected vs idle) and toggle borders `>= 3.0:1`.
- **Responsive shell (PR 2, enforced in `e2e-check.mjs` and `grid.spec.ts`).** Global `border-box`, `100dvh`, `viewport-fit=cover` with safe-area insets, fluid CSS `aspect-ratio: 1` grid (`8x8` fits inside `320px` phones), aligned columns, and two-column short-landscape playfield verified at `320x568`, `667x375`, and `1440x900`.
- **Dialogs and touch (PR 3, enforced in `e2e-check.mjs`, `stats-dialog.spec.ts`, and `game.spec.ts`).** Shared `.app-dialog-panel` flex container (`maxHeight: 92dvh`) with pinned headers/actions and scrollable `.mat-mdc-dialog-content` (zero clipping at `320x568`, `667x375`, and `1440x900`), horizontally scrollable untruncated Stats tabs at `320px`, tap-inspectable 12-week heatmap button cells with a pre-selected inline `.heatmap-detail` readout bar, `44px` minimum touch targets on UI buttons/controls (excluding dense grid tiles and heatmap cells), extended `prefers-reduced-motion: reduce` across controls, and `.board-stage` prioritized above `.setup-panel` on `over`.
- **Icons (Phase 3.5, enforced in `e2e-check.mjs` and `icon.spec.ts`).** Zero external icon font links or requests. Inline `24x24` `currentColor` SVGs render with non-zero bounding boxes and `aria-hidden="true"`. Excluded surfaces stay icon-free, and icon-bearing buttons do not wrap or overflow across `320x568`, `667x375`, and `1440x900`.
- **Motion and reduced motion (PR 4, enforce in `e2e-check.mjs`).** Pure-CSS transitions driven by `--motion-*` tokens; `Emulation.setEmulatedMedia` with `prefers-reduced-motion: reduce` resolves duration tokens to `0ms` and disables keyframe animations.
- **Practice sandbox (Phase 3, enforced in `practice.mjs`).** Expanded Practice setup (`SetupPanelComponent` at `320x568`, `667x375`, and `1440x900`), active Practice play, and `practice-review` states satisfy zero horizontal and vertical overflow, `44px` minimum touch targets, icon and contrast rules, and reduced-motion zeroing. On short landscape (`667x375`), `.mode-description` hides while Practice is open and `.stepper-readout` arranges inline so setup stays within `375px` height.
- **Span test and mode briefings (Phase 4, enforced in `span-test.mjs` and `briefings.mjs`).** `#span-test-button` in setup and `#rules-guide-button` (`44x44` `?` `mat-icon-button` in `.header-actions`), `ModeBriefingDialogComponent` (pre-run dismissible briefings with `44px` `#briefing-dont-show` row and scrollable 8-tab `How to Play` guide including `Install`), active `4x4` diagnostic HUD (`Round`, `Span`, `Best`, `Tiles`), `.span-missed-banner`, `SpanRoundDialogComponent` between-round pause (`Start Round N` / `End Test`), [SpanTestDialogComponent](mnemonic/src/app/components/span-test-dialog/span-test-dialog.html) (10-round staircase and Corsi reference `<figure>` charts with `45px` `#span-age-bracket` `<select>`), and the **Stats > Span** tab satisfy zero horizontal and vertical overflow, `44px` minimum touch targets, WCAG contrast (`>= 4.5:1` text, `>= 3.0:1` control borders), reduced-motion zeroing, and inline SVG rules across `320x568`, `390x664`, `667x375`, and `1440x900` in light and dark themes.
- **Replay lifeline (Phase 3, enforced in `replay.mjs`).** Persistent tonal `#replay-sequence-button` inside `.play-footer` during ranked runs (`Replay (1)` to `Replay Used`, `44px` minimum touch target, `18px` `retry` inline SVG, non-wrapping single-line text, `aria-keyshortcuts="r"` while enabled, `>= 4.5:1` text contrast in light and dark themes), `#game-over-replay-status` in [GameOverDialogComponent](mnemonic/src/app/components/game-over-dialog/game-over-dialog.html), and icon-free `.replay-tag` `R` badge (`--game-accent-bg` / `--game-accent-text`, `>= 4.5:1` contrast, `.sr-only` `(replay used)` label) in [StatsDialogComponent](mnemonic/src/app/components/stats-dialog/stats-dialog.html) satisfy zero horizontal and vertical overflow across `320x568`, `390x664`, `667x375`, and `1440x900`, plus reduced-motion zeroing (`--motion-dur-*` `0ms`, `0s` transitions, `none` animations).
- **Interleaved and simultaneous Decoys (Phase 4, enforced in `decoys.mjs`).** `#decoys-toggle-button` (`role="switch"`, `44px` minimum target, `16px` `zap` inline SVG, `>= 4.5:1` active contrast, single-row `.setup-toggles` alongside Practice at `667x375`), pure-CSS slide-toggle tracks (`.switch-track` and `.switch-thumb` inside `#practice-toggle-button` and `#decoys-toggle-button`, `aria-hidden="true"`, `>= 3.0:1` active track/thumb contrast, rightward thumb shift on `active`, `0s` reduced-motion transition, omitted on `#span-test-button` and `#rules-guide-button`), icon-free `.decoys-badge` (`Decoys · +25%` ranked, `Decoys` Practice), `.tile.decoy` (`>= 3.0:1` vs idle, `>= 4.5:1` `zap` SVG icon/text contrast, `2px dashed` border + diagonal stripe, `aria-disabled="true"` during `'sequence'` while targets/decoys play interleaved in sequential modes or simultaneously in Spatial Flash, blur-free `150ms` transition), `#game-over-decoys-status`, and icon-free `.decoys-tag` `D` chip (`--mat-sys-primary-container` / `--mat-sys-on-primary-container`, `>= 4.5:1` contrast, `.sr-only` `(decoys active)`) satisfy zero overflow across `320x568`, `390x664`, `667x375`, and `1440x900`, plus reduced-motion zeroing.
- **PWA and offline support (Phase 5, enforced in `pwa.mjs`).** `manifest.webmanifest` uses relative `./` paths (`id`, `start_url`, `scope`), dark `#11101a` `theme_color` and `background_color` aligned with the dark Android WebAPK navigation bar and splash canvas, and Ink & Iris `3x3` tile icons (`192x192` and `512x512` `any` + `maskable` PNGs, `180x180` opaque `apple-touch-icon.png`, and `icon.svg`). `#pwa-update-banner` and `#pwa-install-banner` (`role="status"`, `aria-live="polite"`, `aria-atomic="true"`) share the in-flow slot below `.app-header` only in `'idle'` and `'over'` states (update banner takes precedence; install banner hides in standalone display mode, while Practice setup is expanded so `320x568` fits without vertical overflow, or after `mnemonic:install-dismissed` dismissal, showing `Install` via `beforeinstallprompt` or `How to install` on mobile browsers to open the `Install` guide tab), use `44px` touch targets (`Reload` with `retry`, `Install` / `How to install` with `download`, and icon-free `Later`), keep `>= 4.5:1` contrast in light and dark themes, resolve `--motion-dur-*` to `0ms` with `none` animations under `prefers-reduced-motion: reduce`, and fit without horizontal or vertical overflow across `320x568`, `390x664`, `667x375`, and `1440x900` (with `How to install` guide-tab routing covered in `app.spec.ts` and `briefings.mjs`).
- **Haptics and cognitive analytics (Phase 5, enforced in `analytics-haptics.mjs`).** `#haptics-toggle-button` (`44x44` `mat-icon-button` inside `.header-actions`, rendered only when `typeof navigator.vibrate === 'function'`) toggles `mnemonic:haptics` independently of mute (`aria-pressed`, `vibrate-on` / `vibrate-off` inline SVGs), fires `12 ms` on non-terminal taps and toggle-on preview, `[18, 35, 24]` on round cleared, and `[35, 45, 55]` on wrong tap or Game Over, and suppresses vibration while zeroing icon animations under `prefers-reduced-motion: reduce`. Inside `@media (max-width: 380px)`, `.app-header` keeps aligned `16px` side padding, `0` action gap, and `0.85rem` `.app-title` (`Mnemonic`) so all 5 header buttons stay single-line at `320px` without horizontal overflow. In [GameOverDialogComponent](mnemonic/src/app/components/game-over-dialog/game-over-dialog.html), `#game-over-recall-pace` reports `Avg recall pace: N ms/tile` when >= 1 round cleared without triggering a `1440x900` dialog scrollbar. In [StatsDialogComponent](mnemonic/src/app/components/stats-dialog/stats-dialog.html), [ProgressChartComponent](mnemonic/src/app/components/progress-chart/progress-chart.html) renders a per-mode 5-run rolling median dual-axis `<figure>` (hidden at 0 runs, warm-up baseline caption without `<svg>` at 1 run, dual-axis `<svg class="chart-svg" aria-hidden="true">` with non-empty `<path>` elements at 2+ runs, endpoint-only markers above 20 runs, and a `Base (N runs)` median summary line above 5 runs): solid `--mat-sys-primary` Span curve with filled dots vs dashed `--mat-sys-secondary` Recall Pace curve with hollow ring markers (`>= 3.0:1` stroke contrast and `>= 4.5:1` axis/legend/caption contrast against `--mat-sys-surface-container`), verified across `320x568`, `390x664`, `667x375`, and `1440x900` in light and dark themes.
- **Accessibility tile patterns and web launch metadata (Phase 5, enforced in `a11y-metadata.mjs`, `pwa.mjs`, and `guardrails-check.mjs`).** Always-on CSS patterns distinguish review tile states across `over`, `practice-review`, and `span-missed` in every mode with zero extra toggles or SVGs. `.tile.correct-clicked` uses a `2px solid` border and an `8px` `radial-gradient` dot grid (`--game-tile-hit-pattern`). `.tile.correct-not-clicked` uses a `2px dashed` border, a `45deg` diagonal stripe (`--game-tile-miss-pattern`), and is included in the `:hover` exclusion list in [tile.scss](mnemonic/src/app/components/tile/tile.scss). `.tile.incorrect-clicked` uses a `2px solid` border and a dual `45deg` / `-45deg` crosshatch (`--game-tile-wrong-pattern`). Active `.tile.lit` and `.tile.selected-by-player` tiles stay solid and icon-free, while `.tile.decoy` keeps its `-45deg` amber stripe and `zap` icon. `@media (prefers-contrast: more)` on `html` in [styles.scss](mnemonic/src/styles.scss) raises all three pattern tokens while keeping worst-case blended WCAG contrast `>= 4.5:1` across light and dark themes, including 2x crosshatch intersections and `.tile-order-missed` opacity. [index.html](mnemonic/src/index.html) sets `<title>Mnemonic Trainer</title>`, `<meta name="description">`, `<link rel="canonical">` for `https://s3p4r4trix.github.io/Mnemonic/`, Open Graph tags, and Twitter Card tags pointing to `https://s3p4r4trix.github.io/Mnemonic/og-preview.png` (a dark Ink & Iris `1200x630` PNG preview card excluded from `ngsw-config.json` prefetching via `"!/og-preview.png"`), while keeping PWA `<link>` tags relative.
- **Stateful toggle hover cascade.** Scope neutral hover backgrounds on stateful pills/toggles with `:not(.active):hover` so active primary-container styling cannot be overwritten by cascade order.

## Icon system

All UI icons use a zero-dependency inline SVG registry in [icon-registry.ts](mnemonic/src/app/components/icon/icon-registry.ts) rendered by [IconComponent](mnemonic/src/app/components/icon/icon.ts). [index.html](mnemonic/src/index.html) loads Roboto weights only and excludes external icon font stylesheets.

### Stroke and sizing contract

- **Canvas and stroke.** Icons share a `24x24` `viewBox`, `fill="none"`, `stroke="currentColor"`, `stroke-linecap="round"`, and `stroke-linejoin="round"`. Default `strokeWidth` is `2`. Compact Game Over tile review markers use `2.5`.
- **Accessibility.** Every `<app-icon>` sets `aria-hidden="true"` on both host and `<svg>` elements and omits `<title>` elements so button text labels stay unchanged. Icon-only header controls and Practice level stepper buttons rely on `aria-label` on the parent `<button>`.
- **Size scale.** `<app-icon>` defaults to `--icon-size: 1em`. Header `mat-icon-button` controls inherit `24px`. Action `matButton` controls and `.stepper-btn` buttons use `18px`. `.practice-toggle`, `.decoys-toggle`, and `.span-test-trigger` use `16px`. Status pills (`.streak-badge`, `.daily-streak-pill`, `.new-best-pill`) use `14px`. Game Over tile markers scale from `--tile-badge-hit-size` and `--tile-badge-miss-size` in [grid.ts](mnemonic/src/app/components/grid/grid.ts).

### Scoped icon placement

- **Icon surfaces.** Header buttons (`bar-chart`, `volume-on`, `volume-off`, `vibrate-on`, `vibrate-off`, `moon`, `sun`, `help`), primary and secondary action buttons (`play`, `calendar`, `calendar-check`, `retry` including `Practice Same Level`, `Retest Span`, `#replay-sequence-button`, and `#pwa-update-apply-button`, `download` on `#pwa-install-action-button`, `sliders` on `Change Level / Mode`, `copy` swapping to `check` on `Copied!`, `trash`), `.practice-toggle` (`flask`), `.decoys-toggle` (`zap`), `.span-test-trigger` (`activity`), `.stepper-btn` (`minus`, `plus`), status badges and pills (`flame`, `trophy`), decoy flash markers (`.tile.decoy`, `zap`), and tile review markers (`check`, `x`). Diagnostic chart `<svg class="chart-svg">` elements in [span-test-dialog.html](mnemonic/src/app/components/span-test-dialog/span-test-dialog.html) and [progress-chart.html](mnemonic/src/app/components/progress-chart/progress-chart.html) set `aria-hidden="true"`, draw geometry with `<path>` elements, and sit inside labeled `<figure>` wrappers with plain-text captions.
- **Icon-free surfaces.** Mode pills, speed pills, Stats tabs, guide tabs, HUD counters, Stats and Span Test summary/metric cards, `.app-title`, `.daily-badge`, `.unranked-badge`, `.practice-badge`, `.span-test-badge`, `.decoys-badge`, `.briefing-badge`, `.replay-tag`, `.decoys-tag`, `.round-status-banner`, `.next-round-card`, `.stepper-readout`, text-only utility actions (`Close`, `Cancel`, `Confirm Reset`, `Show Briefings Again`, `End Practice`, `End Test`, `Later`), and active `.tile.lit` / `.tile.selected-by-player` tiles.

## Motion system (PR 4 specification)

Pure CSS inspired by https://transitions.dev/library with zero third-party runtime packages.

### Tokens

Define inside `@mixin game-tokens()` in [_theme.scss](mnemonic/src/assets/_theme.scss):

- `--motion-dur-quick: 150ms;` for prompt swaps, icon swaps, and HUD number ticks.
- `--motion-dur-fast: 250ms;` for sliding segmented pills and control state transitions.
- `--motion-dur-emphasis: 280ms;` for wrong-tap shakes and badge pop-ins.
- `--motion-ease-out: cubic-bezier(0.22, 1, 0.36, 1);` for sliding pills, prompt swaps, and icon swaps.
- `--motion-ease-bounce: cubic-bezier(0.34, 1.36, 0.64, 1);` for badge pop-in only.

In [styles.scss](mnemonic/src/styles.scss), add `@media (prefers-reduced-motion: reduce)` on `html` setting all three `--motion-dur-*` tokens to `0ms`.

### Scoped effects and target files

- **Sliding active indicator (`P16`).** [setup-panel.scss](mnemonic/src/app/components/setup-panel/setup-panel.scss) (`.mode-selector`, `.speed-selector`) and [stats-dialog.scss](mnemonic/src/app/components/stats-dialog/stats-dialog.scss) (`.stats-mode-tabs`).
- **Wrong-tap horizontal shake (`P12`).** [tile.scss](mnemonic/src/app/components/tile/tile.scss) (`.tile.incorrect-clicked`, 4-step `translateX` up to `6px` over `var(--motion-dur-emphasis)`).
- **Badge pop-in (`P1`) and status prompt swap (`P6`).** [game.scss](mnemonic/src/app/components/game/game.scss) (`.streak-badge`, `.round-cleared-banner`, `.span-missed-banner`, `.message`, `.practice-actions`) and [setup-panel.scss](mnemonic/src/app/components/setup-panel/setup-panel.scss) (`.practice-controls`, `.switch-track`, `.switch-thumb`, `.span-test-trigger`).
- **Header icon swap, update banner reveal, and HUD number tick.** [app.scss](mnemonic/src/app/app.scss) (`#theme-toggle-button`, `#mute-toggle-button`, `#haptics-toggle-button`, `.pwa-update-banner`) and [game.scss](mnemonic/src/app/components/game/game.scss) (`.stat-value` on value change).

### Guardrails

- Keep `.tile.lit` blur-free with transitions no slower than `150ms` because the `Speed` preset flashes each tile for `450ms` in [speed-preset.model.ts](mnemonic/src/app/models/speed-preset.model.ts).
- Keep Angular Material `MatDialog` built-in overlay transitions and focus trapping unchanged.
- Skip high-distraction effects (`3D tilt`, confetti, shimmer, smoky dissolve, and loaders).

### Verification bar

Run `npm run verify` (`check:guardrails`, `test:ci`, `build`, and `test:e2e`), including a `prefers-reduced-motion: reduce` check via `Emulation.setEmulatedMedia` that verifies `--motion-dur-*` tokens resolve to `0ms` and tile and badge animations are disabled.
