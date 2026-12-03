# Mnemonic verification map

This directory is the maintained source for verifying the user-facing behavior of Mnemonic. Read this index before driving the app, then use the matching feature file as the recipe.

## Baseline preconditions

- Build the production bundle (`cd mnemonic && npm run build`) so `docs/` matches the current checkout.
- Launch an isolated instance with `node .agents/skills/verify/scripts/control-mnemonic.mjs launch --run <id> --artifacts-dir <artifacts-dir>`.
- Run `node .agents/skills/verify/scripts/control-mnemonic.mjs doctor --run <id>` and confirm `ok: true` and `title: "Mnemonic"`.
- Start from a fresh Chrome profile (`launch` creates `/tmp/mnemonic-verify-<id>/chrome-profile` automatically).
- Never drive an instance that was not started by this verification run.

## Driving conventions

- Start every recipe from the idle setup screen unless its preconditions say otherwise.
- Prefer stable IDs (`#start-primary-button`, `#briefing-start-button`), `data-tile-id` attributes, and ARIA roles (`click-role`) over coordinates or DOM order.
- Treat every command as literal. Replace `<id>` with your active run ID.
- Capture both an accessibility snapshot (`snapshot`) and a screenshot (`screenshot`) for proof.
- Always run `stop --run <id>` after the recipe (even on failure); proof artifacts in `--artifacts-dir` are preserved.

## Proof and skip reporting

- Capture the user action and the resulting state, not only the final screen.
- UI proof includes an ARIA snapshot (`*.aria.txt`) and a PNG screenshot (`*.png`) showing Mnemonic's HUD or dialog state.
- Persistence proof includes a read-only `eval` of `localStorage` or a page reload check.
- Report an unreachable path with the attempted command and the unmet precondition.
- Do not report a skipped entry point as verified through a different path.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior. It then uses exactly four H2 sections in this order:

1. `Sub-features` lists short IDs with one line for each behavior.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with control-mnemonic.mjs` starts with `Preconditions:` and uses labeled bullets that pair each user action with an exact command and observable result.
4. `Gotchas` lists traps that can waste or invalidate a verification run.

## Features

- [Ranked round and 1x Replay](./ranked-round.md) covers mode/speed setup (including Dual-Feature Recall), briefing dismissal, sequence playback, tile recall, 1x Replay, and Game Over.
- [Dual-Feature Recall](./dual-feature.md) covers the `Dual` mode pill, feature picker chips (`#feature-chip-*` and keys `1`–`4`), 1x Replay, feature-mismatch review tiles, and `Stats > Dual`.
- [Practice sandbox](./practice-mode.md) covers the Practice switch, level 1–30 stepper, Decoys toggle, review board, and stats isolation.
- [Daily Challenge and Stats](./daily-challenge.md) covers deterministic daily runs, locked official score, Cognitive Analytics trend charts, and the Stats Daily heatmap/share card.
- [Adaptive Span Test](./span-test.md) covers the 10-round 4x4 staircase diagnostic, between-round dialog, and results/Corsi curve.
- [Theme, Haptics, and Rules Guide](./theme-and-briefings.md) covers Light/Dark theme toggling, Mute/Haptics persistence, and the `?` Rules Guide dialog.
