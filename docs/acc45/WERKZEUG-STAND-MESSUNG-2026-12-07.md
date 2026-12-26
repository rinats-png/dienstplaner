# Werkzeugstand und Messverfahren (W232, 07.12.2026)

Ergänzt `WERKZEUGE-2026-12-03.md` und `WERKZEUG-ROADMAP.md`. Ponytail und ECC: W230. Detailprüfungen: Code Mode (`origin/w220/code-mode`), TokenEconomizer (`origin/w221/tokeneconomizer`); beide Berichte sind zum Stand `24581bdb` **nicht integriert**.

## Stand je Werkzeug

„Genutzt“ = Aufrufe an Befehlsposition in den lokalen Protokollen bis 07.12. 07:30 UTC (vor den Proben dieses Pakets). Aufrufe über Variablen oder Hilfsfunktionen zählen nicht, Hilfeaufrufe zählen mit.

| Werkzeug | recherchiert / evaluiert | installiert | konfiguriert | genutzt | Nutzen nachgewiesen | Ergebnis |
|---|---|---|---|---|---|---|
| Cloudflare Code Mode (`@cloudflare/codemode` 0.5.7, echtes Paket; am 07.12. noch neueste Version) | ja / ja (W220, lokal, 3 Aufgaben) | nur flüchtig im Scratchpad | nein | nur Probe | **nein**: kein Vorteil gegen Bash/`jq`/`grep` | begründet ausgeschlossen |
| Graphify 0.9.125 | ja / ja | ja | `werkzeug/graph-neu.sh` | 8 | teilweise (Wirkungsanalyse in 1 Aufruf); Tokens nicht gemessen | behalten |
| RTK 1.3.0 | ja / ja | ja | kein Hook | 5 | Bytes bei `git log`/`status` −71/−77 %; Wirkung im Betrieb wegen Seltenheit gering | behalten, Nutzung niedrig |
| Serena 2.1.0 | ja / ja | ja | MCP, nur lesende Werkzeuge; ändernde gesperrt; sieht Worker-Worktrees nicht | CLI 1, MCP 0 | **nein** | Nutzen offen |
| Repomix 1.19.0 | ja / ja | ja | – | 2 | Bytes −55 % (einmalig) | behalten, selten |
| Context7 CLI `ctx7` 0.13.1 | ja / ja (W232) | ja, `.werkzeuge/ctx7` | `CTX7_TELEMETRY_DISABLED=1`, eigenes `HOME` | 0, dann 1 Probe | einmalig: Antwort richtig, Qualitäts- oder Tokenvergleich fehlt | nur bei versionsabhängigen Fragen |
| Chrome DevTools (`chrome-devtools-mcp` 1.15.0, CLI) | ja / ja (W232) | ja, `.werkzeuge/devtools` | `--no-usage-statistics --no-performance-crux` (Telemetrie ab Werk **an**); MCP nicht eingerichtet | 0, dann Probe | Lighthouse ohne eigenes Skript; kein Vorher-Nachher | nur CLI, anlassbezogen (Lighthouse, Performance) |
| Playwright CLI (`@playwright/cli` 0.1.25) | ja / ja (W232) | ja, `.werkzeuge/pwcli` | Konfigurationsdatei mit lokalem Chromium | 0, dann Probe | einmalig: Sichtprobe ohne Spec-Datei; kein Vergleich | anlassbezogen für Ad-hoc-Proben; Abnahme bleibt `playwright test` (388 Aufrufe) |
| TokenEconomizer `7993da5` | ja / ja (W221, statisch und synthetisch) | nein | nein | nein | nein | begründet ausgeschlossen (Prüfung unten) |
| Context Mode | – | ja (Plugin) | `ctx_execute`, `ctx_batch`, `ctx_upgrade`, `ctx_purge` gesperrt | – | – | Sperre bleibt; nicht Gegenstand |

## Proben (W232)

Installation je mit `npm install --ignore-scripts --save-exact`, kein Paket der drei Bäume meldet ein Installationsskript. SHA-256 der `package-lock.json`: ctx7 `4964090b…2a0d`, pwcli `7b86c658…9264`, devtools `4e755ecd…aaa`. Quellcode der Pakete **nicht geprüft**. `.werkzeuge/` ist nicht versioniert.

- **ctx7:** nur Bibliotheksname und allgemeine Frage nach außen (`library vite`, `docs /vitejs/vite "build.manifest …"`). 2,6 s, 5 428 Zeichen, Ergebnis: `.vite/manifest.json`. Ohne Versionsangabe wird nicht auf unsere Vite 6 eingeschränkt (Versionskennung angeben).
- **Browser:** Website mit `CENTRIC_OUT` in den Scratchpad gebaut, `python3 -m http.server` auf 127.0.0.1, alles unter `unshare -rn` (kein Außennetz). Startseite bei 390 px: kein Überlauf, 1 `h1`, 0 Konsolenmeldungen (beide Werkzeuge gleich).
- **Playwright CLI:** 5,5 s, 697 Zeichen Ausgabe; ein `snapshot` zusätzlich 22 619 Zeichen (nur gezielt verwenden). Chromium 1255 über `executablePath`; Paket hängt an einer Playwright-**Alpha** (1.66.0-alpha).
- **Chrome DevTools:** 7,7 s einschließlich Lighthouse (Barrierefreiheit, Best Practices, SEO je 100; 55 bestanden, 0 fehlgeschlagen; keine Performance-Kategorie). Positionsargumente weichen je Befehl ab. Berichte landen unter `/tmp`.

Aufruf (aus einem Scratch-Ordner): `.werkzeuge/pwcli/node_modules/.bin/playwright-cli --config=cfg.json open <URL>`; `.werkzeuge/devtools/node_modules/.bin/chrome-devtools start --headless --isolated --executablePath <chrome> --no-usage-statistics --no-performance-crux`.

## Ist die Ablehnung von TokenEconomizer belegt?

**Ja, in den tragenden Punkten.** Am selben Commit statisch nachgeprüft (nichts ausgeführt):

- Voreinstellung `toolprune="auto"`, 60 Minuten Ruhe (`tokeneconomizer/plugin/config.py:194,198`).
- Ziel ist `.claude/settings.local.json` (`plugin/denylist.py:52`).
- Schutzlisten (`toolprune/tools.py:41`, `plugin/adapter.py:37`) enthalten weder `SendMessage`, `SubagentHandback`, `EnterWorktree`, `Cron*` noch MCP-Werkzeuge.
- Loop guard ist in Subagenten aus (`plugin/controller.py:422`).

Grenzen: Der dynamische Nachbau (5 synthetische Sitzungen) liegt nicht im Repo und wurde hier nicht wiederholt. Ob eine Sperre `SubagentHandback` wirklich entfernt, ist nicht erprobt. Einsparpotenzial (rund 16 000 Tokens je Kontext) ist geschätzt. Mit `toolprune=propose` wäre eine risikoarme Erprobung denkbar; sie brächte nur Vorschläge, aber weiterhin Hooks, die dieses Paket nicht einrichten darf.

## Überschneidungen

| Aufgabe | Werkzeuge | Vorrang |
|---|---|---|
| Wer ruft X? Wirkung | Graphify, Serena, `grep` | Graphify bei „VERWENDBAR“, sonst `grep`; Serena nur im Hauptordner |
| Große Ausgaben kürzen | RTK, Repomix, Context Mode, Code Mode | RTK (Git), Repomix (Signaturen), sonst gezieltes Lesen |
| Browser | `playwright test`, Playwright CLI, Chrome DevTools, Playwright MCP (nicht installiert) | Tests: `playwright test`; Ad-hoc: CLI; Lighthouse/Performance: DevTools |
| Bibliotheksdoku | Context7, WebFetch, `mwg` | Web-Plattform: `mwg`; Bibliotheksversion: `ctx7` |
| Kontext verkleinern | TokenEconomizer, Konnektoren abschalten | Abschalten ungenutzter Konnektoren (Betreiberentscheidung) |

## Messverfahren

`python3 werkzeug/paket-messung.py ~/.claude/projects/-home-p15-development-projects-dienstplaner [--ab ISO] [--bis ISO]` liefert je Paket Modellaufrufe, Werkzeugaufrufe, lesende und wiederholte Aufrufe, Tokens, gewichtete Einheiten, Dauer, Leerlauf sowie die Werkzeugnutzung. Es gibt nur Zähler und Paketnummern aus.

- **Vorher-Nachher:** eine Änderung je Messung, Zeitpunkt notieren, `--bis` (vorher) gegen `--ab` (nachher); Median je Paket statt Summe. Pakete sind verschieden groß: belastbar nur mit den Vergleichsaufgaben aus dem W221-Verfahren (je mindestens 3 Läufe), dazu Qualität (Opus-Befunde, rote Tests).
- **Grenzen:** Wiederholung erkennt nur wortgleiche lesende Aufrufe im selben Protokoll (Untergrenze, auch berechtigtes Neulesen zählt). Leerlauf (> 5 Minuten ohne Eintrag) enthält Warten auf Tests, Agenten und Pausen. Dauer ist erster bis letzter Eintrag; summiert über Protokolle zählt Parallelarbeit mehrfach. Fortgesetzte Agenten zählen zur ersten W-Nummer der Beschreibung. Modelle werden nicht getrennt.

## Ausgangsmessung (alle Protokolle bis 07.12. 07:30 UTC)

| Größe | Median je Paket (n = 96) | Koordinator (2 Sitzungen) | Alle (157 Protokolle) |
|---|---:|---:|---:|
| Modellaufrufe | 46 | 4 273 | 39 195 |
| Werkzeugaufrufe | 49 | 3 786 | 43 842 |
| davon lesend | 34 | 1 005 | 20 765 |
| wortgleich wiederholt | 0 | 40 | 394 |
| Eingang (Tokens, mit Cache) | 7,0 Mio | 1 212 Mio | 9 275 Mio |
| Ausgabe (Tokens) | 31 263 | 3,1 Mio | 28,9 Mio |
| gewichtet | 1,16 Mio | 156 Mio | 1 272 Mio |
| Dauer | 430 s | 114 h | 687 h |
| Leerlauf | 0 s | 76 h | 536 h |

Werkzeugnutzung gesamt: `grep` 21 287, `playwright test` 388, Graphify 8, RTK 5, Repomix 2, Serena CLI 1, Serena MCP 0. Per `Read` in mindestens 5 Protokollen gelesen: 11 Dateien (Lesen über Bash nicht erfasst).

**Befund:** Die eingeführten Sparwerkzeuge werden fast nicht genutzt. Der nächste messbare Schritt ist, die vorhandenen in die Worker-Briefs zu nehmen und zu messen, statt weitere Werkzeuge zu installieren.
