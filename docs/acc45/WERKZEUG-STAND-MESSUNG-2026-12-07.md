# Werkzeugmessungen vom 07.12.2026

Historische Befunde zum Messzeitpunkt. Daraus folgt keine Freigabe.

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
