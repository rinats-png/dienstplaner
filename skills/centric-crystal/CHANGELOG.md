# Changelog — `centric-crystal`

Alle nennenswerten Änderungen an diesem Skill werden hier gemäß Semantic Versioning dokumentiert.

## [1.0.1] — 2026-12-23

### Geändert (Doku- & Regel-Nachschliff)
- `references/approved-exceptions.md`: Bereits in `rules/baseline-existing.json` geführte Altlasten `src/pruefung.jsx:1390` (`Calibri`) und `src/App.jsx:617` (`CC-M08`) ergänzt.
- `rules/mandatory.json`: `CC-M04`-Beschreibung um Prüfung jeder fremden Primärschrift vor/ohne `Geist` (inkl. `Calibri`) und `src/pruefung.jsx:1390` präzisiert; `CC-M13`-Beschreibung auf „12 Altlasten + Node-Fallback `src/ui/rueckfrage.jsx` = 13 Einträge“ korrigiert; `CC-M09` (`source`) auf den bestehenden Test-Pin `pruefungen/centric-crystal-skill.test.js:251` (WCAG 2.2 SC 3.3.8) umgestellt.
- `provenance/SOURCES.md`: Formulierung „Clean-Room“ sachlich durch „eigenständige Prinzipien-Ableitung ohne Textübernahme“ ersetzt und Tabellenzeile als „Upstream-Verbot von `Geist` + `Instrument Sans`“ klargestellt.
- `SKILL.md`: Abschnittsüberschrift `## 4. Dienstplan-Dichteschutz` auf `(§ 4; Kernprinzip § 7)` harmonisiert. (`VERSION` bleibt wegen bestehendem Test-Pin in `pruefungen/centric-crystal-skill.test.js:149` unverändert auf `1.0.0`.)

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
