# Dual-Feature Recall

Dual-Feature Recall adds a color and shape symbol to every flashed tile so players memorize both tile positions and features, select matching chips before each tap, and review feature-mismatch misses on Game Over.

## Sub-features

- `dual-setup` selects the `Dual` mode pill (`aria-checked="true"`) alongside a speed preset.
- `dual-playback` flashes each target tile with a color and symbol (`data-feature` in `circle`, `diamond`, `triangle`, `star`) while keeping `#feature-chip-*` disabled.
- `dual-input` activates `#feature-chip-circle`, `#feature-chip-diamond`, `#feature-chip-triangle`, and `#feature-chip-star` (clickable or keys `1`–`4`) plus `#replay-sequence-button` (`Replay (1)`).
- `dual-mismatch-review` ends the round on a wrong feature tap and shows the expected `.tile-badge-feature` icon, `sequenceOrder`, and `x` cue on `.tile.incorrect-clicked.feature-mismatch` while keeping `data-feature` cleared.
- `dual-stats` persists runs under `mnemonic:stats:v6` (`byMode['dual-feature']`) and renders `Stats > Dual`.

## How to get to it (user POV)

- Choose the `Dual` mode radio in setup and click `Start Game` (or `Start Practice` when `Practice` is on).
- During input (`Pick a feature, then tap each flashed tile.`), click `#feature-chip-*` or press keys `1`–`4` before tapping each tile, or press `R` / click `Replay (1)` before the first tap.

## Driving it with control-mnemonic.mjs

Preconditions:

- `doctor --run <id>` returns `ok: true` on the idle setup screen (`LEVEL 1`, `SCORE 0`, `TILES 0 / 3`).
- `Practice` switch (`#practice-toggle-button`) has `aria-checked="false"`.

- **Select Dual and Speed.** Click the `Dual` mode pill and `Speed` preset (`450 ms`). Run `node .agents/skills/verify/scripts/control-mnemonic.mjs click-role --run <id> --role radio --name "Dual"` and `node .agents/skills/verify/scripts/control-mnemonic.mjs click-role --run <id> --role radio --name "Speed"`. Both radios report `aria-checked="true"`.
- **Start and capture flashed feature sequence.** Run `node .agents/skills/verify/scripts/control-mnemonic.mjs click --run <id> --selector "#start-primary-button"`. On a fresh profile, dismiss `app-mode-briefing-dialog` and wait for input via `eval` or `record-sequence --run <id> --trigger "document.querySelector('#briefing-dont-show')?.click(); document.querySelector('#briefing-start-button')?.click();" --length 3 --wait-for "Pick a feature, then tap each flashed tile."` (recording `button.tile.lit[data-feature]` during playback). Once `.message` reaches `Pick a feature, then tap each flashed tile.`, all four `#feature-chip-*` buttons are enabled.
- **Test 1x Replay (optional check).** Before tapping any tile, run `node .agents/skills/verify/scripts/control-mnemonic.mjs record-sequence --run <id> --trigger "document.querySelector('#replay-sequence-button')?.click()" --length 3 --wait-for "Pick a feature, then tap each flashed tile."`. `#replay-sequence-button` transitions to `Replay Used` and the sequence repeats.
- **Clear Level 1 with chip clicks or keys `1`–`4`.** For each recorded `(id, feature)` step, select `#feature-chip-<feature>` (or dispatch key `1` for `circle`, `2` for `diamond`, `3` for `triangle`, `4` for `star`) and click `button[data-tile-id="<id>"]`, then wait for Level 2 input with `wait-message --run <id> --text "Pick a feature, then tap each flashed tile."`. Capture `snapshot --run <id> --out dual-feature/input.aria.txt` and `screenshot --run <id> --out dual-feature/input.png`.
- **Trigger feature-mismatch Game Over & capture review proof.** On Level 2, tap the target tiles in order with matching features except choose an incorrect `#feature-chip-*` on the final tile. Wait for `app-game-over-dialog`, close it (`click-role --run <id> --role button --name "Close"`), wait for `!document.querySelector('app-game-over-dialog')` via `eval`, and capture `snapshot --run <id> --out dual-feature/review.aria.txt` and `screenshot --run <id> --out dual-feature/review.png`. Verify the mismatch tile has `.feature-mismatch`, `data-feature === null`, `.tile-order` (`4`), `.tile-badge-miss app-icon[data-icon="x"]`, `.tile-badge-feature`, and `aria-label` matching `wrong feature: selected ..., expected ..., sequence step 4`, while `eval --run <id> --expr "JSON.parse(localStorage.getItem('mnemonic:stats:v6') || '{}').byMode?.['dual-feature']"` shows `gamesPlayed: 1`.

## Gotchas

- `Dual` uses `Pick a feature, then tap each flashed tile.` as its input prompt instead of `Your turn`; always pass `--wait-for "Pick a feature, then tap each flashed tile."` (or `"Pick a feature"`) when driving `record-sequence` or `wait-message`.
- `record-sequence` captures tile IDs only (`window.__recordedSeq`); to capture each tile's `data-feature` during live driving via `control-mnemonic.mjs`, install a temporary observer on `button.tile.lit` for `data-feature` before clicking `#briefing-start-button` / `#start-primary-button`, or inspect `button.tile.lit[data-feature]` during playback.
- Keyboard shortcuts `1`–`4` (`Circle`, `Diamond`, `Triangle`, `Star`) and `#feature-chip-*` are disabled during `sequence` playback and active only during `input`.
- On review boards, `data-feature` is cleared (`null`) on all tiles; inspect `.tile-badge-feature app-icon[data-icon]` or `aria-label` to verify the expected feature cue on missed and feature-mismatch tiles.
