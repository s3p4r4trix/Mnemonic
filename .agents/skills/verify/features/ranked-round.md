# Ranked round and 1x Replay

Ranked round lets a player pick a mode and speed preset, dismiss the first-run briefing, memorize and repeat a flashed tile sequence, optionally trigger the 1x Replay lifeline, and view the Game Over summary.

## Sub-features

- `ranked-setup` selects a ranked mode (`Classic`, `Reverse`, `Strict`, `Flash`, `Dual`) and speed (`Relaxed`, `Normal`, `Speed`).
- `ranked-briefing` opens and dismisses the mode briefing dialog on first run.
- `ranked-clear` records the flashed sequence, clicks the matching tiles back, and advances to Level 2.
- `ranked-replay` triggers the one-time **Replay (1)** lifeline before the first tap and resets streak to `0`.
- `ranked-gameover` ends the run on a miss and records the run in `mnemonic:stats:v6`.

## How to get to it (user POV)

- Choose a mode radio (`Classic`, `Reverse`, `Strict`, `Flash`, `Dual`) and speed radio (`Relaxed`, `Normal`, `Speed`) in setup, then click `Start Game`.
- In `Dual` mode, select the active feature chip (`#feature-chip-circle`, `#feature-chip-diamond`, `#feature-chip-triangle`, `#feature-chip-star`) or press `1`–`4` before tapping tiles.
- During input before tapping any tile, click `Replay (1)` or press `R` to replay the sequence once.

## Driving it with control-mnemonic.mjs

Preconditions:

- `doctor --run <id>` returns `ok: true` on the idle setup screen (`LEVEL 1`, `SCORE 0`, `TILES 0 / 3`).
- `Practice` switch (`#practice-toggle-button`) has `aria-checked="false"`.

- **Select speed.** Choose `Speed` (`450 ms`) for fast playback. Run `node .agents/skills/verify/scripts/control-mnemonic.mjs click-role --run <id> --role radio --name "Speed"`. The `Speed` radio reports `aria-checked="true"`.
- **Start and dismiss briefing.** Click `Start Game`. Run `node .agents/skills/verify/scripts/control-mnemonic.mjs click --run <id> --selector "#start-primary-button"`. On a fresh profile, `app-mode-briefing-dialog` opens; capture or dismiss it via `record-sequence` with `--trigger "document.querySelector('#briefing-dont-show')?.click(); document.querySelector('#briefing-start-button')?.click();" --length 3 --wait-for "Your turn"`. The `record-sequence` command prints the 3 flashed tile IDs once `.message` reaches `Your turn`.
- **Capture input-state proof.** Before clicking tiles, run `node .agents/skills/verify/scripts/control-mnemonic.mjs snapshot --run <id> --out ranked-round/input.aria.txt` and `node .agents/skills/verify/scripts/control-mnemonic.mjs screenshot --run <id> --out ranked-round/input.png`. Both artifacts show the 3x3 grid (`role="grid"`), `#replay-sequence-button` (`Replay (1)`), and `Your turn`.
- **Replay lifeline (optional check).** Before tapping any tile, run `node .agents/skills/verify/scripts/control-mnemonic.mjs record-sequence --run <id> --trigger "document.querySelector('#replay-sequence-button')?.click()" --length 3 --wait-for "Your turn"`. The sequence replays identically and `#replay-sequence-button` becomes `Replay Used`.
- **Clear Level 1.** Click each recorded tile ID in order using `click --run <id> --selector "button[data-tile-id='<tileId>']"`, then wait for Level 2 playback with `wait-message --run <id> --text "Your turn"`. Confirm `eval --run <id> --expr "document.querySelector('.stats')?.innerText"` shows `LEVEL 2` and `SCORE > 0`.
- **Trigger Game Over & capture end proof.** On Level 2, click 4 tiles outside the sequence (or any 4 distinct tiles until `app-game-over-dialog` appears), then run `snapshot --run <id> --out ranked-round/gameover.aria.txt` and `screenshot --run <id> --out ranked-round/gameover.png`. `app-game-over-dialog` is visible with `#game-over-replay-status` and `#game-over-decoys-status`, and `eval --run <id> --expr "localStorage.getItem('mnemonic:stats:v6')"` returns the persisted run.

## Gotchas

- `record-sequence` must attach its `MutationObserver` **before** clicking `#briefing-start-button` (or `#start-primary-button` when briefing is already dismissed), otherwise the first flashed tile can be missed.
- Sequential modes flash each tile one by one **and then** flash all target tiles together; `installSequenceRecorder` ignores simultaneous multi-tile flashes (`lit.length === 1`), so `record-sequence` returns only the sequential steps.
- `Replay (1)` is disabled once you tap your first tile in the round or after it has been used once in the run.
- The round-cleared status message is brief before Level 2 playback begins; wait for `Your turn` on Level 2 and assert `LEVEL 2` / `SCORE > 0` rather than polling for the transient cleared banner across separate CLI calls.
