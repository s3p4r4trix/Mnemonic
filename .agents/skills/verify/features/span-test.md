# Adaptive Span Test

Span Test runs a 10-round 2-up/1-down staircase diagnostic on a fixed `4x4` grid starting at span `4`, pauses between rounds, and presents a staircase trace and optional Corsi adult reference curve on completion.

## Sub-features

- `span-launch` opens the Span Test briefing and starts Round `1 / 10` on a `4x4` grid at span `4`.
- `span-between-rounds` pauses after each round (`1`–`9`) on `app-span-round-dialog` with `Start Round N` (`#span-next-round-button`) and `End Test` (`#span-round-end-button`).
- `span-results` opens `app-span-test-dialog` after Round 10 with the 10-round staircase trace and `#span-age-bracket` Corsi reference selector.
- `span-stats` persists completed diagnostics under `Stats > Span` (`#stats-tab-span`).

## How to get to it (user POV)

- Click `Span Test` (`#span-test-button`) in setup, dismiss the briefing, and play through 10 rounds (or choose `End Test` between rounds to abort).

## Driving it with control-mnemonic.mjs

Preconditions:

- `doctor --run <id>` returns `ok: true` on the idle setup screen.

- **Launch Span Test.** Click `#span-test-button`. Run `node .agents/skills/verify/scripts/control-mnemonic.mjs click --run <id> --selector "#span-test-button"`. Dismiss `app-mode-briefing-dialog` (`#briefing-dont-show` + `#briefing-start-button`). The HUD shows `ROUND 1 / 10`, `SPAN 4`, and a `4x4` grid (16 tiles).
- **Complete Round 1.** Wait for `Your turn`, then click a tile to trigger either a clear or a miss (Span Test ends the round on the first wrong tap). After the `450 ms` review beat, `app-span-round-dialog` opens with `#span-next-round-button` (`Start Round 2`) and `#span-round-end-button` (`End Test`).
- **Capture between-round proof.** Run `snapshot --run <id> --out span-test/between-round.aria.txt` and `screenshot --run <id> --out span-test/between-round.png`.
- **Continue or abort.** Click `#span-next-round-button` to advance to Round 2 (or `#span-round-end-button` to return to idle without saving an incomplete diagnostic). Completing Round 10 opens `app-span-test-dialog` and writes `mnemonic:span-test`.

## Gotchas

- Span Test plays at fixed Normal sequential timing (`700 ms` lit, `300 ms` gap) **without** the final simultaneous all-tiles flash.
- Aborting via `End Test` or `#end-span-test-button` discards the partial run and does not write to `mnemonic:span-test`.
