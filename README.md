# Mnemonic

Mnemonic is an Angular 22 sequence memory game. The board flashes a sequence of tiles on a square grid, and you click the same tiles back.

## How to play

Each round plays a target sequence using your active mode and speed preset, then prompts you to repeat it.

1. In sequential modes, each tile lights up one by one, then all target tiles light up together (omitted when **Decoys** are active). **Dual-Feature** instead builds the board up: each target stays lit with its symbol as the next one appears, then the full board holds for the preset's full-flash time minus one step gap before hiding (with or without **Decoys**, whose flashes never stay lit). In **Spatial Flash**, all target tiles light up together without the one-by-one step.
2. Select the target tiles according to the active mode's ordering rule.
3. Level 1 starts on a `3x3` grid with `3` tiles. Each cleared round adds `1` tile until `8` tiles (Level `6`), then `1` tile every `2` levels. The grid grows by `1` only once the sequence would cover more than `60%` of its cells:

   | Grid | Levels | Tiles |
   | :--- | :--- | :--- |
   | `3x3` | `1`–`3` | `3`–`5` |
   | `4x4` | `4`–`9` | `6`–`9` |
   | `5x5` | `10`–`21` | `10`–`15` |
   | `6x6` | `22`–`33` | `16`–`21` |
   | `7x7` | `34`–`49` | `22`–`29` |
   | `8x8` | `50`+ | `30`+ |
4. Picking a tile outside the sequence ends the round once your selection count reaches the sequence length, or immediately in **Strict Order**. After **Game Over**, start a new game at level 1 or retry the failed level unranked with a new sequence.
5. Review boards layer always-on colorblind-safe CSS patterns behind sequence numbers and badges, strengthened automatically under `prefers-contrast: more`. Hits show dots, missed targets show `45deg` diagonal stripes, and wrong taps show a crosshatch.

### Speed presets

Each speed pill displays the active mode's flash hint and its score multiplier (for example `450 ms · x1.25`). Ranked and **Practice** round points scale with the preset, while **Daily Challenge** and **Span Test** always play and score at `Normal`.

| Preset | Step lit | Step gap | Full flash | Sequential hint | Spatial Flash hint | Score multiplier |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `Relaxed` | `950 ms` | `400 ms` | `1300 ms` | `950 ms` | `1300 ms` | `x0.8` |
| `Normal` | `700 ms` | `300 ms` | `1000 ms` | `700 ms` | `1000 ms` | `x1` |
| `Speed` | `450 ms` | `180 ms` | `650 ms` | `450 ms` | `650 ms` | `x1.25` |

## Modes and modifiers

### Ranked modes

All five ranked modes support consecutive-clear streaks, **1x Replay**, and **Interleaved Decoys**.

| Mode | Recall rule | Scoring | Miss ends round | Max streak |
| :--- | :--- | :--- | :--- | :--- |
| **Classic** | Forward sequence | `2` pts in order, `1` pt out of order | After full selection count | `2x` |
| **Reverse Recall** | Reverse sequence | `3` pts exact reverse, `1` pt out of order | After full selection count | `2x` |
| **Strict Order** | Exact forward order | `2` pts per tile | Immediately on first wrong tap | `2.5x` |
| **Spatial Flash** | Simultaneous burst | `1` pt per target tile in any order | After full selection count | `2x` |
| **Dual-Feature** | Position + color/symbol (`Circle`, `Diamond`, `Triangle`, `Star`, keys `1`–`4`) | `3` pts exact order & feature, `1` pt out of order with matching feature | After full selection count (wrong tile or wrong feature) | `2x` |

### Run modifiers

- **Round points.** Each cleared round earns `round(base points × streak × decoys × speed)`, where base points come from the mode table above.
- **Consecutive streaks.** Clearing rounds in a row builds a score multiplier up to `2x` (`2.5x` in **Strict Order**).
- **1x Replay.** Ranked runs include a one-time **Replay (1)** lifeline (button or `R` shortcut) usable during input before your first tap. Triggering it resets your active streak to `0`, replays the exact sequence (including decoys when active), and switches to **Replay Used** for the rest of the run (reported in **Game Over** and as an `R` tag in **Stats** under `mnemonic:stats:v6`). Excluded from **Daily Challenge**, **Practice**, **Span Test**, and unranked **Retry Level**.
- **Interleaved Decoys.** Turn on **Decoys** in setup to mix non-target amber dashed decoy flashes (`zap` icon and `185 Hz` tone) to ignore across all five ranked modes and **Practice** (excluded from **Daily Challenge** and **Span Test**). Sequential modes insert `1` (Levels `1` to `2`), `2` (Levels `3` to `5`), or `3` (Level `6+`) decoys inside distinct interior gaps at your speed preset's step tempo without a final full-pattern flash, while **Spatial Flash** shows targets and decoys together during the flash burst. Ranked Decoys runs earn `+50%` round points, report `Decoys: On (+50%)` in **Game Over**, and tag runs with `D` in **Stats** under `mnemonic:stats:v6`.

### Standalone modes

- **Daily Challenge.** Plays a deterministic **Classic** run at `Normal` speed seeded by the local `YYYY-MM-DD` date. Your first completed attempt locks the day's official score and updates your daily streak and 12-week tap-inspectable heatmap in **Stats**, while later attempts play unranked with a shareable official summary card and challenge link.
- **Practice sandbox.** Turn on **Practice** in setup to drill any fixed level from `1` (`3x3`, `3` tiles) to `50` (`8x8`, `30` tiles) with any game mode and speed preset. Each cleared or missed round pauses on the review board so you can repeat with **Practice Same Level** or return to setup with **Change Level / Mode**. Practice runs are unranked, never update **Stats** or **Daily Challenge**, and save your chosen Practice level in `localStorage`.
- **Adaptive span test.** Click **Span Test** in setup to run a 10-round diagnostic on a fixed `4x4` grid starting at span `4`. Playback uses `Normal` sequential timing (`700 ms` lit, `300 ms` gap) without the final simultaneous flash, requires exact forward order, and ends each round on the first wrong tap. Rounds step 1-up until the first miss, then follow 2-up/1-down across spans `2` to `12`. Rounds `1` to `9` pause on a between-round dialog (**Start Round N** or **End Test**) after a `450 ms` review beat so you can reset before the next sequence. Round `10` opens a results dialog plotting the staircase trace and an optional age-bracketed Corsi reference curve (educational benchmark, not a clinical score). Span Test results persist in `localStorage` under **Stats > Span**, isolated from ranked stats and **Daily Challenge**.

## App features

### Cognitive stats and analytics

Cleared rounds track input recall pace (`ms/tile`, excluding playback and 1x Replay playback, capped at `10 s/tile`), shown in **Game Over** and plotted per ranked mode in **Stats** as a per-run span and recall pace trend across up to `100` recent runs alongside a 5-run rolling median and full-history `Base (N runs)` summary (with automatic migration from `mnemonic:stats:v5` to `mnemonic:stats:v6`).

### Anonymized global percentiles

When `PERCENTILE_API_BASE_URL` is configured, completed ranked runs, official first-attempt **Daily Challenge** runs, and 10-round **Span Test** runs submit a zero-PII summary (`runKind`, `mode`, `dateKeyOrAll`, `score`/`convergedSpan`, `level`, `speedPreset`, `usedDecoys`, `elapsedMs`) through a fire-and-forget native `fetch()` boundary (`2.5 s` timeout) in `PercentileService`.

- **No accounts or PII.** Practice runs and unranked retries are excluded, and offline or timed-out requests degrade silently without affecting local stats or gameplay. Players can toggle **Share anonymous scores** (`mnemonic:percentiles-enabled`) inside **Stats**.
- **Bucketed D1 aggregation (`worker/`).** The Cloudflare Worker validates every submission against mathematical minimum and maximum scores for `(mode, level, usedDecoys, speedPreset)` (mirroring the app's level curve and score multipliers), minimum playback plus tap duration (`elapsedMs`), CORS origin allowlists, hashed-IP rate limits (`30 POST/hr`, `60 GET/min`), and a household-safe `5`-per-day IP cap on `daily` runs (extra hits return `200` without incrementing buckets). Accepted runs increment `(run_kind, mode, date_key_or_all, score_bucket, country)` counters (`5`-point score buckets for ranked/daily, `0.1`-tile tenths for Span Test, and ISO-2 country from `request.cf.country` defaulting to `'XX'`) and rotating period-scoped `usage_visitors` / `usage_summary` counters in D1 (`0002_usage_and_daily_dedup.sql`), summing across countries for global percentiles.
- **10-run threshold.** Numeric global percentiles (`Top X%`) and **Stats** distribution histograms display once a mode or daily challenge reaches `10` global runs; smaller samples show baseline progress instead.

### Audio, haptics, and briefings

- **Web Audio and haptics.** Pentatonic Web Audio tones include a header mute toggle. On devices supporting `navigator.vibrate()`, a header haptics toggle (`mnemonic:haptics`, defaulting on and suppressed under `prefers-reduced-motion: reduce`) vibrates on non-terminal taps (`12 ms`), cleared rounds (`[18, 35, 24]`), and misses (`[35, 45, 55]`), independently of sound mute.
- **Mode briefings and rules guide.** First-time runs for each ranked mode, **Practice**, **Daily Challenge**, and **Span Test** open a briefing dialog explaining sequence rules and scoring with a `Don't show this briefing again` preference saved in `localStorage`. Click the `?` button in the header anytime to browse rules for all modes or re-enable dismissed briefings.
- **Shareable score challenge links.** Ranked runs (excluding unranked **Retry Level**) and **Daily Challenge** runs include a **Copy Result** action in **Game Over** (switching automatically to **Share Result** with `navigator.share()` on coarse-pointer mobile devices) that shares the emoji round strip, score summary, and a compact `?c=` challenge URL (`r.<mode>.<speed>.<decoys>.<score>.<level>.<span>` or `d.<date>.<score>.<level>.<span>`). Opening a challenge link pre-selects the sender's mode, speed, and **Decoys** setting, shows a dismissible challenge banner with the target score, plays a fresh random sequence (or today's **Daily Challenge**), and compares your result against the friend's target in **Game Over** with a one-tap counter-challenge share button. Changing mode, speed, **Decoys**, or starting **Practice** or **Span Test** clears the active challenge target.

### Install and offline play

Mnemonic ships a relative-path web manifest (`manifest.webmanifest`) and `@angular/service-worker` configuration (`ngsw-config.json`) so you can install it to your home screen and play cached rounds offline, including under GitHub Pages subpath hosting. While idle or on **Game Over** outside standalone display mode, a dismissible install banner (`mnemonic:install-dismissed`) triggers the native install prompt when supported or opens the **Install** tab in the `?` rules guide with iOS Safari and Android steps. When a newer production build finishes caching, an update banner takes priority in the same slot so active rounds are never interrupted. `mnemonic/src/index.html` also declares canonical, Open Graph, and Twitter Card metadata backed by a `1200x630` preview image (`public/og-preview.png`) excluded from `ngsw-config.json` prefetching.

## Repository layout

- `mnemonic/` holds the Angular application, unit tests, and live-browser E2E scripts.
  - `src/app/services/` holds signal-backed state and side-effect services for gameplay, daily challenges, ranked stats (`mnemonic:stats:v6`), diagnostic span tests, mode briefings, Web Audio, haptics, PWA updates, and anonymized percentiles (`PercentileService`).
  - `src/app/models/` defines game modes, run kinds, level configurations, mode briefings, span test records, percentile summaries, tiles, and stats types.
  - `src/app/utils/` holds cognitive analytics calculations (rolling median span and recall pace), daily challenge helpers (seeded PRNG, streaks, heatmap grid builder, and share text), and compact `?c=` challenge link encoding, boundary parsing, and share helpers.
  - `src/app/directives/` holds the DOM-preserving HUD counter tick directive.
  - `src/app/components/` holds the game shell, setup panel, tile grid, inline SVG icon wrapper, trend chart, global distribution chart, and modal dialogs.
  - `ngsw-config.json`, `public/manifest.webmanifest`, `public/og-preview.png`, and `public/icons/` define offline asset caching, relative subpath PWA metadata, social link preview art, and Ink & Iris launcher icons.
  - `scripts/guardrails-check.mjs` runs static checks for CSS tokens, `documentElement` theme scoping, `@for` array literals, single-quoted TypeScript imports, relative PWA subpath links, web launch metadata, and `index.html` Content Security Policy script hashes.
  - `scripts/e2e-check.mjs` and `scripts/e2e/` run the zero-dependency Node 22 and Chrome DevTools Protocol E2E suite.
- `worker/` holds the zero-dependency Cloudflare Worker (`mnemonic-api`) and D1 SQLite migrations (`0001_init.sql`, `0002_usage_and_daily_dedup.sql`) for anonymized score buckets, rate limits, daily deduplication, and aggregate usage counts. Run `npm test` from `worker/` for Worker unit tests, configure `RATE_LIMIT_SALT` via `npx wrangler secret put RATE_LIMIT_SALT` in production (never commit production salts; `ALLOW_LOCALHOST_ORIGINS="true"` is enabled only for local/E2E runs), and run `npm run db:migrate:remote` and `npm run deploy` with Wrangler when deploying schema or Worker changes.
- `docs/` is git-ignored build output generated locally by `npm run build` and built in CI for GitHub Pages.
- `.github/workflows/ci-deploy.yml` defines the CI and GitHub Pages deployment workflow.
- [AGENTS.md](AGENTS.md) defines repository rules for coding agents.
- [ARCHITECTURE.md](ARCHITECTURE.md) maps Mnemonic's runtime processes, state transitions, storage keys, and Worker/D1 flows.
- [DESIGN.md](DESIGN.md) defines the Ink & Iris color tokens, contrast gates, responsive targets, and motion rules.
- [ROADMAP.md](ROADMAP.md) lists planned work.
- [LICENSE](LICENSE) contains the GNU General Public License v3.0.

## Local development

Run all commands from the `mnemonic/` directory:

```bash
cd mnemonic
npm ci
```

Start the development server at `http://localhost:4200/`:

```bash
npm start
```

Run the repository guardrails check:

```bash
npm run check:guardrails
```

Run the unit tests once in headless Chrome:

```bash
npm run test:ci
```

Build the production bundle into `docs/`:

```bash
npm run build
```

Run the live-browser E2E check against the built bundle, or pass `--url http://127.0.0.1:4200` against a running dev server:

```bash
npm run test:e2e
```

Run the full verification suite (`check:guardrails`, `test:ci`, `build`, and `test:e2e`) in one command:

```bash
npm run verify
```

## CI and deployment

On every push and pull request to `main`, `.github/workflows/ci-deploy.yml` runs `npm run check:guardrails` and `npm run build` in parallel with `npm run test:ci`, runs the live-browser E2E suite across two parallel shards (`--groups core-daily,briefings-span,pwa` and `--groups practice-replay,decoys,dual-feature,analytics-haptics` with `--workers 2`), and reports the `test-and-build` summary status check. Pushes to `main` deploy the built `docs/` artifact to GitHub Pages after `test-and-build` succeeds.

## License

This project is licensed under the [GPL-3.0 license](LICENSE).
