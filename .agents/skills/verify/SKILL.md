---
name: verify
description: "Drive and verify Mnemonic's Angular 22 web UI in a real headless Chrome session over CDP. Use when proving user-facing gameplay, dialogs, themes, PWA, or stats behavior, or after modifying components, services, or E2E flows."
---

# Verify Mnemonic

Mnemonic is a client-only Angular 22 SPA and PWA (`mnemonic/`, built into `docs/`). All persistent state lives in browser `localStorage` (`mnemonic:stats:v6`, `mnemonic:daily:v1`, `mnemonic:span-test`, `mnemonic:briefings:v1`, `theme`, `mnemonic:muted`, `mnemonic:haptics`). Concurrent verification runs are isolated using ephemeral `127.0.0.1` ports and separate `/tmp/mnemonic-verify-<runId>/chrome-profile` directories.

## Launch

Ensure `docs/` is built from the current checkout before driving:

```bash
cd mnemonic && npm run build
```

Launch an isolated static server (`docs/`) and headless Chrome instance via the shipped driver:

```bash
node .agents/skills/verify/scripts/control-mnemonic.mjs launch --run <id> --artifacts-dir <artifacts-dir>
```

Ready means the command exits `0` and prints JSON with `runId`, `hostPid`, `chromePid`, `url`, `wsUrl`, and `artifactsDir`, after confirming HTTP `200`, an active CDP page target, and `<h1>Mnemonic</h1>` in the DOM. To drive an already-running `ng serve` (`http://localhost:4200/`), pass `--url http://127.0.0.1:4200`. Always pair `launch` with `stop` (see Cleanup).

## Doctor

Run this read-only check before driving or whenever anything looks off:

```bash
node .agents/skills/verify/scripts/control-mnemonic.mjs doctor --run <id>
```

It verifies that both `hostPid` and `chromePid` are alive, the served URL returns HTTP `200`, the CDP target matches `wsUrl`, and the page renders `<h1>Mnemonic</h1>`.

## Drive

Use `.agents/skills/verify/scripts/control-mnemonic.mjs` with stable IDs and ARIA handles from `mnemonic/src/app/components/`:

- **Header controls:** `#stats-button`, `#mute-toggle-button`, `#haptics-toggle-button`, `#theme-toggle-button`, `#rules-guide-button`
- **Mode & speed radios:** `click-role --role radio --name "Classic"` (`Reverse`, `Strict`, `Flash`, `Dual`; `Relaxed`, `Normal`, `Speed`)
- **Setup switches & triggers:** `#practice-toggle-button`, `#decoys-toggle-button`, `#span-test-button`, `#start-primary-button`, `#daily-challenge-button`
- **Briefing dialog:** `#briefing-dont-show`, `#briefing-start-button`, `#briefing-cancel-button`, `#reset-briefings-button`, `#briefing-close-button`
- **Board & tiles:** `role="grid"` (`aria-label="Memory tile grid"`), `button[data-tile-id="<n>"]`, `#feature-chip-<circle|diamond|triangle|star>` (Dual mode), `#replay-sequence-button`
- **Status banner:** `.message[role="status"]` (`Memorize...`, `Your turn`, `Level N cleared!`, `Game Over`)
- **Dialogs:** `app-game-over-dialog`, `app-stats-dialog` (`#stats-tab-daily`, `#stats-tab-span`, `#reset-stats-button`, `#confirm-reset-stats`), `app-span-round-dialog` (`#span-next-round-button`, `#span-round-end-button`), `app-span-test-dialog` (`#span-age-bracket`, `#retest-span-button`)

Read [the feature map](./features/README.md) before driving a journey. For full regression verification before a PR, also run:

```bash
cd mnemonic && npm run verify
```

## Evidence

Store all proof artifacts under the `--artifacts-dir` passed to `launch` (default: `artifacts/verify/<id>/`):

- Capture **both** an accessibility snapshot (`snapshot --run <id> --out <feature>/state.aria.txt`) and a PNG screenshot (`screenshot --run <id> --out <feature>/state.png`).
- Exercise the real user path (click setup controls, dismiss briefings through `#briefing-start-button`, observe flashed tiles, click `button[data-tile-id="..."]` back) rather than calling internal Angular service methods.
- Capture the action and the resulting state (for example, sequence playback / input state and the cleared or Game Over state), and verify `localStorage` side effects via `eval` when testing persistence.
- Seed non-monotonic sample data (e.g., `[12, 9, 8]`) when verifying charts or rolling aggregates so smoothing or sorting bugs are visible.

## Cleanup

Tear down only the instance started by this run:

```bash
node .agents/skills/verify/scripts/control-mnemonic.mjs stop --run <id>
```

Never kill by process name (`pkill chrome`). `stop` terminates only `hostPid` and `chromePid` recorded in `/tmp/mnemonic-verify-<id>/session.json` and deletes `/tmp/mnemonic-verify-<id>/`, leaving `--artifacts-dir` untouched. Run `stop` after failed iterations too.

## Helpers

`.agents/skills/verify/scripts/control-mnemonic.mjs` (executable, Node 22 + `mnemonic/scripts/e2e/cdp.mjs`, zero extra dependencies):

- `launch [--run <id>] [--artifacts-dir <dir>] [--url <url>]` — start isolated server + headless Chrome
- `doctor --run <id>` — read-only health check
- `click --run <id> --selector <css>` — click element by CSS selector
- `click-role --run <id> --role <role> --name <name>` — click element by ARIA role and accessible name/text
- `wait-message --run <id> --text <substr> [--timeout <ms>]` — wait for `.message` status text
- `record-sequence --run <id> --trigger <js> [--length <n>] [--wait-for <substr>]` — observe `button.tile.lit` during playback and return flashed tile IDs
- `eval --run <id> --expr <js>` — evaluate JS in the page and print JSON result
- `snapshot --run <id> --out <relpath>` — save filtered `Accessibility.getFullAXTree` snapshot to `<artifactsDir>/<relpath>`
- `screenshot --run <id> --out <relpath>` — save PNG screenshot to `<artifactsDir>/<relpath>`
- `stop --run <id>` — tear down server, Chrome, and `/tmp` profile while keeping `<artifactsDir>`
