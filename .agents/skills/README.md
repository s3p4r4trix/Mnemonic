# Antigravity Skills – Spickzettel

Persönliche, Antigravity-native Skill-Sammlung unter `~/.gemini/skills/`.
Antigravity lädt automatisch Name und Beschreibung jedes Skills (Progressive Disclosure). Bei Bedarf einfach den Skill-Namen direkt im Prompt nennen.

## Übersicht

| Skill | Zweck | Typischer Aufruf |
| --- | --- | --- |
| `poteto-mode` | Haupt-Arbeitsmodus für Bugs, Features, Refactoring, Perf, Prototypen und PRs (inkl. Playbooks, Prinzipien, `unslop` & `technical-writing`) | *„Nutze `poteto-mode`: Fix den Bug, dass …“* |
| `how` | Code-Walkthrough, Architektur verstehen, Zuständigkeiten & Layering klären (Read-only-Subagent) | *„Wie funktioniert das Caching in Modul X?“* |
| `why` | Historie, Design-Entscheidungen und Trade-offs aus Git-Log, PRs und Docs | *„Warum nutzen wir hier X statt Y?“* |
| `create-verification-skill` | Einmalig pro Repo: generiert einen projektlokalen `verify`-Skill unter `.agents/skills/verify/` und testet ihn direkt Ende-zu-Ende | *„Nutze `create-verification-skill` für dieses Repo.“* |
| `interrogate` | Adversarial Review nach einer Änderung oder an einem Plan – nur per echtem Run bewiesene Findings überleben (keine automatischen Fixes) | *„Nutze `interrogate` für meinen aktuellen Branch-Diff.“* |
| `unslop` | Texte, Antworten und PR-Beschreibungen straffen und von KI-Floskeln befreien | *„Nutze `unslop` für diese Release-Notes.“* |
| `technical-writing` | Docs, READMEs, RFCs, ADRs, Commit- und PR-Beschreibungen | *„Nutze `technical-writing`: Schreib die Doku für Feature X.“* |

## Typischer Ablauf im Repo

1. **Einmalig im Repo:** `create-verification-skill` → legt `.agents/skills/verify/` inkl. Feature-Map an.
2. **Orientierung:** `how` (wie läuft es heute?) und `why` (warum wurde es so gebaut?). Bei großen/unklaren Aufgaben davor `/grill-me` oder `/plan`.
3. **Umsetzung:** `poteto-mode` (nutzt bei Bedarf den projektlokalen `verify`-Skill zum Beweisen).
4. **Stresstest vor dem Merge:** `interrogate` auf den Branch-Diff ansetzen.

## Hinweise für die Arbeit im Repo

- **Automatisch vs. explizit:** `how`, `why` und `create-verification-skill` triggern meist von selbst. `poteto-mode`, `interrogate`, `unslop` und `technical-writing` am besten explizit beim Namen nennen.
- **Neue Session nach Änderungen:** Nach dem Hinzufügen oder Ändern von Skills (`~/.gemini/skills/` oder `.agents/skills/`) eine neue Chat-Session starten.
- **`.agents/skills/verify/` in Git:** Pro Repo entscheiden, ob der generierte `verify`-Skill eingecheckt wird (hilft dem Team) oder in `.git/info/exclude` bleibt.
- **Feature-Map pflegen:** Wenn sich Startbefehle, Routen oder CLI-Flags ändern, `.agents/skills/verify/features/` mit aktualisieren lassen.
- **Parallele Subagents:** Während `poteto-mode` oder `interrogate` Subagents laufen lassen, möglichst nicht gleichzeitig im selben Repo Dateien editieren.
