# Changelog — `centric-crystal`

Alle nennenswerten Änderungen an diesem Skill werden hier gemäß Semantic Versioning dokumentiert.

## [1.0.0] — 2026-12-23

### Hinzugefügt
- Erstfassung des CENTRIC-Crystal-1.5-Schutz- und Qualitätssystems (`SKILL.md`, `AGENTS.md`).
- 15 quellenrückgeführte Referenzdokumente unter `references/` für Crystal 1.5 Light & Midnight Amber (`V4_TOKENS_VERSION = 4`), Tokens, Glas, Typografie, Abstände, Komponenten, Tabellen, Formulare, Navigation, Responsive, A11y, Motion, Performance und Ausnahmen (`E1`–`E7` als `ungeklaert`).
- Maschinenlesbares Regelwerk unter `rules/`: `rule-schema.json` (Draft 2020-12), `mandatory.json` (`CC-M01`–`CC-M13`), `advisory.json` (`CC-A01`–`CC-A10`), `protected-design.json` und `baseline-existing.json`.
- 5 Workflow-Leitfäden unter `workflows/` (`worker-start`, `implementation`, `audit`, `review`, `integration`).
- Herkunfts- und Lizenzdokumentation unter `provenance/SOURCES.md` (MIT-Nachweise + Clean-Room-Abgrenzung).

---

## SemVer- & Änderungs-Policy

- **`PATCH` (`1.0.x`):** Tippfehler, präzisierte Beschreibungen, Korrektur von Datei-/Zeilenverweisen ohne Änderung der Prüfschärfe oder Design-Tokens.
- **`MINOR` (`1.x.0`):** Neue `advisory`-Regeln (`CC-A*`), neue Prüfhinweise, Workflow-Ergänzungen oder dokumentierte Baseline-Bereinigungen (wenn Altlasten im Produktcode abgebaut wurden).
- **`MAJOR` (`x.0.0`):** Neue `BLOCKER`-Regeln (`CC-M*`), Änderung des Betriebsmodells oder eine explizit vom Betreiber freigegebene neue Design-Token-Generation (`V4_TOKENS_VERSION > 4`).
- **Verbot automatischer Updates:**
  - Automatische Übernahmen aus externen Upstream-Repositories sind **verboten** (`auto_update_forbidden: true`).
  - Automatische Änderungen an `rules/protected-design.json`, `rules/baseline-existing.json`, `src/v4/tokens.js` oder `DESIGN.md` ohne explizite Betreiberfreigabe sind **verboten**.
