# `centric-crystal` (`1.0.0`)

Schutz-, Referenz- und Qualitätssystem für **CENTRIC Crystal 1.5** (`Crystal 1.5 Light` & `Midnight Amber`, `V4_TOKENS_VERSION = 4`).

## Zweck

- **Designbestandsschutz:** Verhindert unbeabsichtigte Abweichungen von Crystal 1.5, Token-Umgehungen, Tailwind-/CDN-Einschleppung, Alt-Petrol-Rückfälle und unerlaubte `Crystal 1.6`-Übernahmen.
- **Dienstplan-Dichteschutz:** Schützt dichte Planungsansichten, Fach-/Schichtfarben und die `0 ms`-Frequenzdisziplin gegen unpassende generische UI-Regeln.
- **Progressive Disclosure:** `AGENTS.md` und `SKILL.md` halten den Einstieg kompakt; Detailwissen unter `references/` wird nur bei Bedarf je Modus geladen.

## Verzeichnisstruktur

- `SKILL.md` — Kompakter Hauptskill (Triage, 8 Modi, Schutzregeln, Statuswerte, Übergabeformat)
- `VERSION` / `CHANGELOG.md` — Version `1.0.0` & SemVer-Policy
- `references/` — 15 quellenrückgeführte Fachreferenzen (`crystal-system.md` bis `approved-exceptions.md`)
- `rules/` — Maschinenlesbare Regeln (`rule-schema.json`, `mandatory.json`, `advisory.json`, `protected-design.json`, `baseline-existing.json`)
- `workflows/` — 5 schlanke Arbeitsabläufe (`worker-start`, `implementation`, `audit`, `review`, `integration`)
- `provenance/SOURCES.md` — Exakte Commit-SHAs, MIT-Hinweise & Clean-Room-Erklärung

## Verifikation & Skripte im Repository

- Deterministischer Guard: `npm run crystal:guard -- --mode <MODUS> --diff HEAD --json` (ausgeführt über `scripts/crystal-guard.mjs`)
- Skill- & Regel-Prüfung: `npm run pruefung:centric-crystal`
- Rückbau-Skript (falls erforderlich): `scripts/rollback-centric-crystal.sh`
- Bestehende Designsystem-Pins: `npm run pruefung:crystal-designsystem`, `npm run pruefung:v4-tokens`
