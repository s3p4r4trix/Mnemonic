# Theme, Haptics, and Rules Guide

Players can switch between Light and Dark themes, toggle Sound and Haptics, and open the `?` Rules Guide dialog to inspect mode rules or re-enable dismissed briefings.

## Sub-features

- `theme-toggle` applies `.light` or `.dark` on `document.documentElement` and persists `mnemonic:theme`.
- `audio-haptics-toggles` toggle Sound mute (`mnemonic:muted`) and Haptics (`mnemonic:haptics`) independently.
- `rules-guide` opens `app-mode-briefing-dialog` in guide mode with mode tabs (`role="tablist"`) and `Reset Dismissed Briefings` (`#reset-briefings-button`).

## How to get to it (user POV)

- Click the header theme toggle, sound mute toggle, or haptics toggle buttons.
- Click the `?` button (`#rules-guide-button`, `aria-label="How to play and mode rules"`) in setup.

## Driving it with control-mnemonic.mjs

Preconditions:

- `doctor --run <id>` returns `ok: true` on the idle setup screen.

- **Toggle Dark theme.** Click the header theme button (`click-role --run <id> --role button --name "Switch to dark"` or inspect `button[aria-label*="theme" i], button[aria-label*="dark" i]`). Verify `eval --run <id> --expr "({ isDark: document.documentElement.classList.contains('dark'), bodyHasClass: document.body.classList.contains('dark'), stored: localStorage.getItem('mnemonic:theme') })"` returns `isDark: true`, `bodyHasClass: false`, `stored: "dark"`.
- **Open Rules Guide.** Click `#rules-guide-button`. Run `node .agents/skills/verify/scripts/control-mnemonic.mjs click --run <id> --selector "#rules-guide-button"`. `app-mode-briefing-dialog` opens with `[role="tablist"][aria-label="Game modes and options"]`.
- **Capture proof.** Run `snapshot --run <id> --out theme-and-briefings/guide-dark.aria.txt` and `screenshot --run <id> --out theme-and-briefings/guide-dark.png`. Both artifacts show Dark mode and the Rules Guide tabs.
- **Close guide.** Click `#briefing-close-button` to return to setup.

## Gotchas

- Theme classes (`.light` / `.dark`) must be on `document.documentElement`, never `document.body`.
- Under `prefers-reduced-motion: reduce`, haptics are suppressed even when the haptics toggle is on.
