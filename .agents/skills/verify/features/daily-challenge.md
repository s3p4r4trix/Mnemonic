# Daily Challenge and Stats

Daily Challenge plays a deterministic Classic run at Normal speed seeded by the local `YYYY-MM-DD` date, locks the first completed score as official, and displays the 12-week heatmap and share card in Stats.

## Sub-features

- `daily-launch` starts today's deterministic Classic run from setup.
- `daily-lock` records the first completed run in `mnemonic:daily:v1` and updates the setup button to `Daily Done (N)`.
- `daily-stats` opens `Stats > Daily`, renders the 84-day (`12`-week) heatmap, and copies the shareable summary.
- `mode-analytics` switches to any ranked mode tab in Stats to verify `app-progress-chart` (Progress Trend) with non-monotonic history.

## How to get to it (user POV)

- Click `Daily Challenge` (`#daily-challenge-button`) in setup, dismiss the Daily briefing, and play until Game Over.
- Click the header `Stats` button and select the `Daily` tab (`#stats-tab-daily`), or select any ranked mode tab (`Classic`, `Reverse`, `Strict`, `Flash`, `Dual`) to view `app-progress-chart`.

## Driving it with control-mnemonic.mjs

Preconditions:

- `doctor --run <id>` returns `ok: true` on a fresh profile with no prior daily run.

- **Launch Daily Challenge.** Click `#daily-challenge-button`. Run `node .agents/skills/verify/scripts/control-mnemonic.mjs click --run <id> --selector "#daily-challenge-button"`. The Daily briefing opens; dismiss it via `#briefing-dont-show` and `#briefing-start-button`. `.daily-badge` displays `Daily YYYY-MM-DD`.
- **Complete the run.** Wait for `Your turn` and tap a wrong tile until `Game Over` (`app-game-over-dialog`) appears. The dialog shows the daily streak pill and `#copy-daily-result-button`.
- **Verify setup button & storage.** Close Game Over, then run `eval --run <id> --expr "({ btn: document.querySelector('#daily-challenge-button')?.textContent?.trim(), daily: localStorage.getItem('mnemonic:daily:v1') })"`. The button reads `Daily Done (...)` and `mnemonic:daily:v1` contains today's result.
- **Inspect Stats > Daily & capture proof.** Open `Stats` (`click-role --role button --name "Stats"`), click `#stats-tab-daily`, and run `snapshot --run <id> --out daily-challenge/stats-daily.aria.txt` and `screenshot --run <id> --out daily-challenge/stats-daily.png`. The Daily tab shows the 84-item `.heatmap-grid[role="list"]` and shareable result textarea.
- **Inspect mode analytics (`Progress Trend`).** With at least 2 ranked runs persisted in `mnemonic:stats:v6` (seed non-monotonic span/pace history across runs when testing charts), open `Stats` (`#stats-button`) and click a mode tab (`click-role --run <id> --role tab --name "Classic"`). `app-progress-chart` renders per-run span and recall pace curves with caption readout.

## Gotchas

- Daily Challenge always uses Classic mode at Normal speed (`700 ms` lit, `300 ms` gap) with Decoys and `Replay (1)` disabled, regardless of setup selections.
- Replaying the Daily Challenge on the same local date runs as `Unranked Replay` and never overwrites the locked official score.
