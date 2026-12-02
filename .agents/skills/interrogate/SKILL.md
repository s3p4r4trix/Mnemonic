---
name: interrogate
description: "Use for \"interrogate\", \"adversarial review\", \"challenge this\", \"stress test this code\", \"find blind spots\", or \"tear this apart\". Spawns adversaries that try to break a change or design, and only findings proven by an actual run survive."
---

# Interrogate

Adversaries try to break a change or a design. A finding survives only when a real run proves it. Report verified findings only — do not apply fixes unless the user asks.

## 1. Frame

Determine the scope: what the user names, or otherwise the branch diff from its merge base with the base branch through the current working tree.

Restate the **intent** concisely in your own words from the user's message, commits, and PR description. If the intent is ambiguous, ask the user before fanning out.

## 2. Fan out

Spawn 2 to 3 parallel adversarial subagents in one turn using `invoke_subagent` (`TypeName: "self"`, `Model: "inherit"`, `Workspace: "share"`).

- If there are uncommitted changes in the working tree that adversaries need to test, copy or apply the working tree diff into each adversary's workspace (or isolate with temporary `git worktree` directories and clean them up afterward).
- Give each adversary the scope, the restated intent, a distinct attack lens (e.g., **Edge cases & state corruption**, **Error handling, boundaries & concurrency**, **Spec / intent mismatch & regressions**), and this brief:

> Break this change. Prove each finding with a run against the real code, such as a failing test, a repro script, or command output that shows the wrong behavior. For a design or plan, run a prototype or probe the current tree. Keep any repro files inside your own workspace. Report each finding with a title, the exact command, the output it printed, and the output the intent requires. Leave out anything you did not run — no style, naming, structure, or hypothetical risks that need a future change to matter. No findings is a valid result.

End the turn to wait for the subagents to finish.

## 3. Verify

Independently rerun each reported finding's command against the target code (without leaving repro artifacts behind in the user's working tree).

- Keep a finding only when the rerun reproduces the failure **and** the failure actually breaks the stated intent.
- Drop unverified, non-reproducible, or non-breaking findings.
- Merge duplicate findings that share a root cause.
- Clean up any temporary worktrees or repro files.

## 4. Output

- **Intent:** the restated intent.
- **Findings:** for each verified finding, include the title, exact command, observed output, how it breaks the intent, and which adversary lens found it. Say "No verified findings" when none survive.
- **Dropped:** count of dropped findings per adversary and a one-line reason why.
