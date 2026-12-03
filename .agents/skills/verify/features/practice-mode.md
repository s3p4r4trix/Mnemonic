# Practice sandbox

Practice lets a player drill any fixed level from `1` (`3x3`, `3` tiles) to `30` (`8x8`, `32` tiles) with any mode, speed preset, and optional Decoys without affecting ranked `Stats` or `Daily Challenge`.

## Sub-features

- `practice-toggle` enables Practice mode and reveals the level stepper (`1`–`30`).
- `practice-stepper` adjusts the target level and grid/tile readout (`Level N`, `GxG · T tiles`).
- `practice-review` pauses on the review board after a cleared or missed round with `Practice Same Level` and `Change Level / Mode`.
- `practice-isolation` leaves `mnemonic:stats:v6` and `mnemonic:daily:v1` unchanged.

## How to get to it (user POV)

- Toggle the `Practice` switch (`#practice-toggle-button`) in setup, step to a level with `-` / `+`, and click `Start Practice`.

## Driving it with control-mnemonic.mjs

Preconditions:

- `doctor --run <id>` returns `ok: true` on the idle setup screen.

- **Enable Practice.** Click `#practice-toggle-button`. Run `node .agents/skills/verify/scripts/control-mnemonic.mjs click --run <id> --selector "#practice-toggle-button"`. `#practice-toggle-button` has `aria-checked="true"`, `.practice-controls` appears, and `#start-primary-button` reads `Start Practice`.
- **Step level.** Click `#practice-level-up` (`Increase practice level`). Run `node .agents/skills/verify/scripts/control-mnemonic.mjs click --run <id> --selector "#practice-level-up"`. `.stepper-level` updates to `Level 2` (`3×3 · 4 tiles`).
- **Start Practice & capture sequence.** Click `#start-primary-button`, then record the 4-tile sequence while dismissing the Practice briefing: `record-sequence --run <id> --trigger "document.querySelector('#briefing-dont-show')?.click(); document.querySelector('#briefing-start-button')?.click();" --length 4 --wait-for "Your turn"`. `.badges-row` shows `Practice · Unranked`.
- **Complete round & capture proof.** Click the 4 recorded tiles in order. `.message` announces the clear and `#practice-same-level-button` (`Practice Same Level`) and `#practice-change-setup-button` (`Change Level / Mode`) appear. Capture `snapshot --run <id> --out practice-mode/review.aria.txt` and `screenshot --run <id> --out practice-mode/review.png`.
- **Verify isolation.** Run `eval --run <id> --expr "({ stats: localStorage.getItem('mnemonic:stats:v6'), practiceLevel: localStorage.getItem('mnemonic:practice-level') })"`. `stats` remains `null` (or unchanged) while `practiceLevel` is `"2"`.

## Gotchas

- `Practice` disables `Replay (1)` and never writes to `mnemonic:stats:v6`.
- Clicking `Practice Same Level` starts playback immediately without reopening the briefing dialog.
