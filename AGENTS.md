# Mnemonic agent guidelines

## Source-of-truth documents

- Read [DESIGN.md](DESIGN.md) before changing themes, colors, layout, responsive rules, or motion.
- Read [ROADMAP.md](ROADMAP.md) for phase order and scope; [README.md](README.md) for game rules and layout.

## Workflow and branch hygiene

- Check `git status` first; branch off `origin/main` before editing (use a separate `git worktree` if another session has uncommitted edits), open a PR or report unmerged worktree branches, and remove worktrees after merge.
- Before opening a feature PR, update [ROADMAP.md](ROADMAP.md), plus [README.md](README.md) or [DESIGN.md](DESIGN.md) when player behavior or visual contracts change, and [ARCHITECTURE.md](ARCHITECTURE.md) when state machines, storage keys, or Worker/D1 contracts change.
- Run one independent read-only diff review (edge cases, ARIA, E2E timing) and inspect + share live screenshots for UI changes before opening a PR; include a next-session handoff prompt after opening or merging a PR.

## Build and output layout

- Run `npm` and `ng` from `mnemonic/`; `npm run build` writes to git-ignored `docs/` (never track `docs/`). Components omit `.component.` suffixes; `tile.ts`, `grid.ts`, and `icon.ts` use inline templates.
- Style and bundle budgets are enforced in `mnemonic/angular.json`.

## Architecture guardrails

- Write Angular 22 standalone components with `ChangeDetectionStrategy.OnPush`, `inject()`, and signals.
- Drive template state through signals (`provideZonelessChangeDetection()`): bind `[selected]` on `@for` `<option>` elements instead of `<select [value]>`, and schedule post-render DOM reads/scrolls via `afterNextRender` or `effect()` rather than constructor microtasks.
- Theme scoping (`.light`/`.dark` on `documentElement`) and CSS tokens (`--mat-sys-*/--game-*`) are enforced by `check:guardrails`.
- Add zero runtime UI or animation dependencies; use only Node 22 built-ins and CDP in `mnemonic/scripts/e2e-check.mjs`, `mnemonic/scripts/e2e/`, and `mnemonic/scripts/guardrails-check.mjs`.

## Verification before a pull request

Run `npm run verify` from `mnemonic/` before opening a PR (`check:guardrails`, `test:ci`, `build` into `docs/`, and `test:e2e`).
