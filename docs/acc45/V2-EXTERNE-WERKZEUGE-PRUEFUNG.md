# Technische Vorprüfung externer Werkzeuge vom 02.12.2026

Historische Befunde zum Messzeitpunkt. Daraus folgt keine Freigabe.

## 1. affaan-m/everything-claude-code (ECC)
1. Identität: Repo erreichbar (origin `.../everything-claude-code.git`; plugin.json/README nennen `affaan-m/ECC`, also umbenannt, nicht verifiziert). Autor Affaan Mustafa, letzter Commit 2026-11-19, MIT (LICENSE:1), v2.2.3 (VERSION). Pin `4adeee6732a12d1540f49a4d50a38ce8c97f9a53`.
2. Inhalt: Riesen-Sammlung: 72 Agenten, 328 Skills, 99 Befehls-Shims (`.claude-plugin/plugin.json` description), 2928 .md-Dateien, 81 MB, 4951 Dateien; dazu Hooks, Rules, MCP-Katalog, Rust-Daemon `ecc2/`, Installer, Auto-Update.
4. Auffälligkeiten: kein eval/Obfuskation (base64 nur für Pfad-Kodierung `scripts/lib/install/claude-settings.js:260`, Header-Decode). "Fact-forcing gate" verweigert die erste Edit/Write-Operation je Datei, "block-no-verify"-Hook: greift aktiv in Agentenverhalten ein. Keine Prompt-Injection gefunden.
6. Überschneidung: ponytail (Verhaltensregeln), RTK/context-mode (Token-Metriken), EGM (Review), Hookify/Ralph, Hallmark/Taste (Design-Skills), Kordant (Workflow).

## 2. DietrichGebert/ponytail
1. Identität: Autor DietrichGebert (plugin.json:author), letzter Commit 2026-11-22, MIT (LICENSE, package.json:license), npm `@dietrichgebert/ponytail` 5.3.3 (2026-10-29, repository-URL passt). Pin `ebd8654c2c627f721eb8f9c0d1bd4090a29f9e10`.
2. Inhalt: Verhaltens-Skill "lazy senior dev": kleinste vollständige Änderung, Wiederverwendung vor Neubau, Mini-Test bei neuer Logik, Ausnahmen für Validierung/Sicherheit/A11y (`skills/ponytail/SKILL.md`); dazu 5 Zusatz-Skills (audit, debt, gain, help, review), Mode-Tracker, Statuszeile, optionales "Band"-Board.
4. Auffälligkeiten: Hook injiziert versteckten Kontext und ein "STATUSLINE"-Nudge, der Claude auffordert, `~/.claude/settings.json` zu ändern (`ponytail-activate.js:8, :134ff`), offen dokumentiert, aber ein Eingriff in Nutzerkonfiguration. Kein eval/base64. Keine Injection-Phrasen.
6. Überschneidung: ponytail-graphify (Erweiterung), ECC-Verhaltensskills, EGM (Review, nur teils).

## 3. rinats-png/Kordant
1. Identität: erreichbar (Klon ohne eigene Zugangsdaten über Proxy gelungen; ob öffentlich, nicht verifiziert). Owner rinats-png, letzter Commit 2026-11-23, MIT (LICENSE:1, package.json), v0.3.1. Pin `ab98eb673b077a0461a875bb9965d2a1d351ba67`.
2. Inhalt: lokales, herstellerneutrales Engineering-Harness: Node-CLI (`bin/kordant.mjs`), 76 Skills, 18 Agentenrollen, 28 Workflow-DAGs, Evidenz-Hashes, statischer Audit, read-only Dashboard auf 127.0.0.1, Policy-Dateien (default deny).
4. Auffälligkeiten: keine. Selbstdeklaration SECURITY.md/`policies`: "Policy document only. Effective OS/tool sandboxing is a future component", "keine validierte Sicherheitslösung". `src/skill-audit.mjs:28` erkennt `--dangerously-skip-permissions`.
6. Überschneidung: idea-to-app (eingebunden, Commit-Pin `integrations/catalog.json:7` = mein idea-to-app-Pin, also konsistent), Hallmark/Taste (Designrollen, `agents/designer.md:4`), ECC (Workflow), Ralph (Loop).

## 4. rinats-png/idea-to-app
1. Identität: erreichbar (wie Kordant), Owner rinats-png, letzter Commit 2026-10-14, MIT, v1.2.0 (package.json). Pin `00dc23b8f3a20a829f07bd3b7411d6b7a0e12bda`.
2. Inhalt: Markdown-Regelwerk (25 Phasen, Modi "neue Idee"/"bestehende App", `security/` Bedrohungsmodell, Checklisten, Regeln für KI) plus Prüfskript `scripts/pruefe-projekt.mjs`.
4. Auffälligkeiten: keine (Treffer nur Sicherheitsregeln zu innerHTML).
6. Überschneidung: Kordant (bindet es ein), ECC/EGM (Spezifikation/Review).

## 5. dev2842000/ponytail-graphify
1. Identität: Owner dev2842000 (Autor "Dev Kumar"), einziger sichtbarer Commit 2026-07-17, KEINE Lizenzdatei (2 Dateien: README.md, SKILL.md). Pin `92e134772946b6482da67141088dd2e02c12e597`.
2. Inhalt: ein Skill (67 Zeilen): vor Neucode `graphify query` gegen den Graph fragen, bei Treffer wiederverwenden.
4. Auffälligkeiten: README verweist auf `github.com/ponytail-dev/ponytail` als Ponytail-Quelle; `git ls-remote` darauf scheitert (nicht existent oder privat), das echte Repo ist DietrichGebert/ponytail. Dangling Link = Übernahme-/Squatting-Risiko; sonst keine versteckten Befehle.
6. Überschneidung: Ponytail Stufe 2 + Graphify; Serena leistet dasselbe präziser.

## 6. PyPI `graphifyy` und Upstream Graphify-Labs/graphify
1. Identität: PyPI `graphifyy` 0.9.124 (hochgeladen 2026-11-30T16:56:49, Apache-2.0 laut `license_expression`, wheel sha256 `c810ea2a8a3cc9b6680b959d6ad783aa3bc764af3b262df3d82c0387b977cd2f`), 290 Releases seit 2026-04-04. `project_urls.Repository` = https://github.com/Graphify-Labs/graphify; dessen `pyproject.toml` hat `name = "graphifyy"`, `version = "0.9.124"`, Commit 2026-11-30T16:49:57 von safishamsi: Metadaten und Repo stimmen überein. Repo-README:220 sagt ausdrücklich: offizielles Paket ist `graphifyy` (Doppel-y), andere `graphify*`-Pakete nicht verbunden; PyPI `graphify` liefert aktuell 404. Typosquatting-Gefahr real (Dreher/Einzelbuchstabe), also immer `graphifyy` mit Hash/Version. Pin Repo `d249de367088771edfe9acbc9613583899cafc89`.
2. Inhalt: wandelt Ordner (Code per tree-sitter, Docs/PDF/Bilder/Video) in einen abfragbaren Wissensgraphen; Skill + optionaler MCP-Server (stdio).
4. Auffälligkeiten: sehr schnelle Release-Kadenz (290 Versionen in 8 Monaten), Hooks auf alle Lese-/Suchaufrufe. Keine eval/base64/Injection gefunden (nur `_INJECTION_SENTINELS`-Abwehr in `llm.py:669`).
6. Überschneidung: Serena (Code-Navigation), ponytail-graphify, context-mode/RTK (ebenfalls Bash/Read-Hooks, Konfliktgefahr).

## 7. oraios/serena
1. Identität: Oraios AI (Jain & Panchenko), letzter Commit 2026-11-27, Lizenz GPL-3.0-or-later (App) + MIT (SolidLSP) (`LICENSE:1-6`), PyPI `serena-agent` 2.1.0 (Repo 2.1.1.dev0, pyproject.toml:7). Pin `46f5dca7a0847be965bee988b4efa3ca14cedb3b`.
2. Inhalt: MCP-Server mit semantischer Code-Navigation und Bearbeitung über Language Servers (find symbol, references, replace symbol body), Memory-Tools, optional Shell-Tool; ~72k Zeilen Python.
4. Auffälligkeiten: keine versteckten Befehle; Autostart eines Dashboards/Browserfensters beim ersten Start (`serena_config.py:1294`). Eigene Security-Doku vorhanden.
6. Überschneidung: Graphify, ponytail-graphify, context-mode (Kontextsparen), Playwright/agent-browser nicht.

## 8. mksglu/context-mode
1. Identität: Mert Koseoglu, letzter Commit 2026-12-02 (Bot), Lizenz Elastic License 2.0 (`LICENSE:1`, npm "Elastic-2.0"), nicht OSI-Open-Source; Klausel zu Lizenzschlüsseln (`LICENSE:22-24`) nur Formulierung, im Code kein Lizenzschlüssel-Treffer. npm `context-mode` 2.2.4 (2026-11-25). Pin `1b35f94992a8e3f1ccd770a9fdb822b72971c958`.
2. Inhalt: "Context window saver": MCP-Sandbox (`ctx_execute`, `ctx_index`, `ctx_search`), leitet Read/Bash/WebFetch-Ausgaben über Hooks in eine lokale SQLite-FTS5-Datenbank um, damit nur Auszüge in den Kontext kommen.
4. Auffälligkeiten: ausgeliefert werden vorgebaute, minifizierte Bündel (`plugins/claude-code/hook.mjs` 167 KB, `run.mjs` 212 KB, `search.mjs`); Übereinstimmung mit `src/` nicht prüfbar (SHA256SUMS vorhanden, aber kein Build ausgeführt). Hook verweigert/ersetzt native Read (>16 KB) und Bash durch Sandbox-Aufrufe: ändert Agentenverhalten, kann "Read vor Edit" stören. Keine Injection-Phrasen.
6. Überschneidung: RTK (Bash-Ausgabe), Graphify/Serena (Read/Grep-Umleitung), ECC.

## 9. rtk-ai/rtk
1. Identität: RTK AI Labs, letzter Commit 2026-12-01, Lizenz Apache-2.0 (CLI) + BUSL-1.1 (`engine/`, im Standard-Binary gelinkt; `Cargo.toml:1-5`), `RTK_EDITION=oss` liefert reines Apache-Binary (`install.sh:9-13`). v0.49.0. Pin `c089965bb45fab320403b5f560969d92b22b4f65`. Namenskollision beachten (siehe oben).
2. Inhalt: Rust-CLI-Proxy, der Ausgaben von 100+ Kommandos (git, Tests, Builds) komprimiert; Hook schreibt Bash-Aufrufe auf `rtk <cmd>` um; `rtk gain` zeigt Ersparnis; optionaler `llm-proxy`-Daemon (BUSL, separat).
4. Auffälligkeiten: Umschreiben von Befehlen kann Fehlerausgaben verkürzen (Risiko für CENTRICs `npm run pruefung`-Auswertung); "RTK Pro"-Hinweis einmal täglich (README:122). Kein eval/base64, keine Injection.
6. Überschneidung: context-mode (direkt), ECC-Hooks, ccusage (Ersparnis-Messung).

## 10. ryoppippi/ccusage
1. Identität: Repo erreichbar (npm verweist auf Org `ccusage/ccusage`, README ebenso), npm-Maintainer ryoppippi, letzter Commit 2026-12-02 (Renovate-Bot), MIT, npm `ccusage` 20.1.2 (2026-11-25, native Pakete `@ccusage/ccusage-linux-x64` u.a. als optionalDependencies). Pin `8df6b65eb9543c1ff5adce4839556eec47c3809f`.
2. Inhalt: wertet lokale Claude-Code- und Codex-Logs zu Token-/Kostenberichten (daily, monthly, statusline) aus.
4. Auffälligkeiten: Opt-out statt Opt-in (für DSGVO-Haltung relevant: vor Start Variable setzen). Sonst keine.
6. Überschneidung: ponytail gain, ECC "Track token and cost metrics", RTK gain.

## 11. google/elephant-goldfish-model (EGM)
1. Identität: Owner google, `plugin.json` Autor "Google", aber "Not an officially supported Google product" (`plugin.json`, longDescription). Letzter Commit 2026-12-01, Apache-2.0, v0.1.1. Pin `f2211869d31deaff59d2b478b824bf82fd7a6f6a`.
2. Inhalt: Skills `egm-draft`, `egm-review`, `egm-review-loop`, `egm-bootstrap`, `egm-drift-report` u.a. und 10 Reviewer-Agenten; "Elephant" entwirft Spezifikation, "Goldfish"-Reviewer prüfen ohne Vorkontext gegen Quellcode/Standards, Mensch entscheidet.
4. Auffälligkeiten: keine; reine Markdown-Prompts. Hinweis: nutzt Subagenten, verbraucht entsprechend Tokens.
6. Überschneidung: ECC-Review-Agenten, Kordant-Reviewer, ponytail-review (kleiner), code-review-Plugin.

## 12. GoogleChrome/modern-web-guidance
1. Identität: GoogleChrome, Release-Spiegel (`package.json` verweist auf `modern-web-guidance-src`, nicht Teil der Liste), Commit 2026-11-30 (Bot, v1.0.3), Apache-2.0, npm `modern-web-guidance` 1.0.3 mit bin `modern-web.mjs`, 16,9 MB. Pin `9eb7c2884b645e85d6da1731fcaa96f5146f01a6`.
2. Inhalt: 239 Markdown-Leitfäden (HTML/CSS/JS, Forms, A11y, Security, Privacy, PWA, Performance), die der Agent per CLI sucht/abruft.
4. Auffälligkeiten: SKILL-Beschreibung "MANDATORY: Execute FIRST for all HTML/CSS and clientside JS tasks. Do NOT skip" (Zeile 3-4) drängt den Agenten zum Aufruf bei jeder UI-Aufgabe (Verhaltenssteuerung, aber offen deklariert).
6. Überschneidung: Hallmark/Taste (Frontend-Qualität), ECC-Frontendskills, Playwright (nur ergänzend).

## 13. cloudflare/skills
1. Identität: Owner cloudflare, `plugin.json` Autor Cloudflare, Commit 2026-11-24, Apache-2.0, v1.0.4. Pin `ff191de7d903788eceaf516a514ae7d3b56b924a`. (Klon-Verzeichnis `scratchpad/ext/cloudflare-skills`.)
2. Inhalt: ~25 Skills (Workers, Wrangler, Durable Objects, Agents SDK, Turnstile, Zero Trust u.a.) plus Remote-MCP-Eintrag.
4. Auffälligkeiten: keine. Skills mahnen selbst, keine Geheimnisse in den Chat (cloudflare-one/SKILL.md:30).
6. Überschneidung: Vercel-Skills (Plattformgruppe), keine mit CENTRIC-Werkzeugen.

## 14. Nutlope/hallmark
1. Identität: Autor Nutlope (`.claude-plugin/plugin.json`), "Made by Together AI", Commit 2026-11-11, MIT, v2.0.0. Pin `04977e15f3dfd6ee4b74c887dac3eb52665d6c92`.
2. Inhalt: Design-Skill mit 50 Themes, "Floor"-Regeln (Kontrast, Fokus, Reduced Motion), `sloplint.mjs` (Lint im Browser), 755 lizenzierte Fotos, `redesign`/`audit`-Befehle; 7,2 MB.
4. Auffälligkeiten: keine versteckten Befehle. Dogmatische Gestaltungsregeln, die Agenten zu eigenem Stil zwingen.
6. Überschneidung: Taste-Skill (direkt, Kordant nutzt beide sequentiell), CENTRIC-Design v3, modern-web-guidance.

## 15. Leonxlnx/taste-skill
1. Identität: Leon Lin / Leonxlnx, Commit 2026-11-27, MIT, Skill v2.5.1 (CHANGELOG), Pin `952435f63acece7d2fcb4b4d3c1786c1c43603e0`. Sponsorenblöcke und Verweis auf Desktop-App "TasteCode" im README.
2. Inhalt: Anti-Slop-Frontend-Skill (`skills/taste-skill`, 40 MB, ~17k Zeilen JS: consistency, perf, moments, gate, icons) mit Browser-Checks und "Finish Gate".
4. Auffälligkeiten: Stop-Hook blockiert Agentenende (bis 10 Minuten), Zwang zu "dealt moments", Shader-Effekten; Konflikt mit eigener Designhoheit.
6. Überschneidung: Hallmark (direkt), CENTRIC-Design v3, Playwright (Browser).

## 16. microsoft/playwright
1. Identität: Microsoft, Commit 2026-12-01, Apache-2.0 (`packages/playwright/package.json`), Repo-HEAD 1.66.0-next. npm `playwright`: latest 1.65.2 (2026-12-01), global installiert 1.63.0 (`npm ls -g`), Browser unter `PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers`. Pin Repo `6160f8f2f0c64f7c680f8dc8755ce64b3f0b80e9` (nur Referenz, nicht verwenden).
2. Inhalt: Browser-Automatisierung/E2E; `@playwright/mcp` 0.0.86 als MCP-Variante.
4. Auffälligkeiten: keine geprüft (Standardprodukt, nicht auditiert).
6. Überschneidung: agent-browser (direkt), Hallmark/Taste-Capture.

## 17. vercel-labs/agent-browser
1. Identität: vercel-labs, Commit 2026-12-01, Apache-2.0 (README-Badge, package.json), npm `agent-browser` 0.45.0 (2026-11-25). Pin `c38b566281fcf37b822d90c7af985c10d5ee544e`.
2. Inhalt: natives Rust-CLI (`cli/src`, `actions.rs` >28k Zeilen) zur Browser-Steuerung per Accessibility-Snapshot und Refs `@e1`; `mcp`, `chat`, `flow`, Auth-Vault, Domain-Allowlist laut README.
4. Auffälligkeiten: Postinstall mit Netzwerk und Bin-Überschreibung; sonst keine.
6. Überschneidung: Playwright (vollständig).

## 18. vercel-labs/skills (CLI `skills`)
1. Identität: vercel-labs, Commit 2026-12-02 ("publish bot"), MIT, v1.10.0 (npm `skills` 1.10.0, 2026-12-02). Pin `45961128e9e3ef2e3e7d4214bef9d4a1a3949bd6`. (Klon `scratchpad/ext/vercel-skills`; der Ordnername `skills` kollidierte zunächst mit cloudflare/skills.)
2. Inhalt: Installer-CLI für Agent-Skills (`npx skills add <owner/repo>`), kopiert/verlinkt in 80+ Agentenverzeichnisse, Update, Suche über skills.sh.
4. Auffälligkeiten: keine versteckten Befehle; Kombination Telemetrie plus Token-Nutzung beachten.
6. Überschneidung: Plugin-Marketplaces von Claude/Codex, Kordant (manuelle Skill-Installation).

## 19. Ralph-Implementierungen
1. Identität: (a) OFFIZIELL: Plugin `ralph-loop` v1.0.1, Autor Anthropic, in `anthropics/claude-plugins-official/plugins/ralph-loop` (Apache-2.0, `plugin.json`), Repo-Pin `9555ab2ea7f859f614e6302923fc9a4b559c3f99` (2026-12-01). (b) `snarktank/ralph` (MIT, Commit 2026-02-01, Pin `6c53cb0b831ebe8739c6a003e22af14902d8b0b5`, README: "Based on Geoffrey Huntley's Ralph pattern"). (c) Konzeptquelle `ghuntley/how-to-ralph-wiggum` (Pin `88d488a148af97e4a3f22b11b4c3598c79d6a577`, 2026-01-10, KEINE Lizenzdatei).
2. Inhalt: Ralph-Technik = dieselbe Aufgabe in Dauerschleife an den Agenten, bis ein Abschlusszeichen erscheint. Offizielles Plugin per Stop-Hook (`hooks/hooks.json`, `hooks/stop-hook.sh`, State `.claude/ralph-loop.local.md`, max_iterations und completion_promise, Sitzungsisolation :30ff). snarktank: Bash-Schleife `ralph.sh` mit PRD-JSON und progress.txt.
4. Auffälligkeiten: `snarktank/ralph/ralph.sh:92,95` ruft `amp --dangerously-allow-all` bzw. `claude --dangerously-skip-permissions --print` auf; `ghuntley .../files/loop.sh:51-57` dito "YOLO mode". Das hebt alle Berechtigungsabfragen auf. Das offizielle Plugin enthält diesen Schalter nicht (rg: kein Treffer in `ralph-loop`).
6. Überschneidung: Kordant-Taskschleife, ECC-Loop-Skills, T3 Code (Mehrfach-Threads).

## 20. T3 Code (pingdotgg/t3code)
1. Identität: Repo ermittelt über Logo/README "T3 Code, The open-source control plane for coding agents", Copyright "T3 Tools Inc." (LICENSE:3), MIT, letzter Commit 2026-12-01, 33.901 Dateien. Pin `fe0a64883c25408b91c48af2ca8bc03e15d95410`.
2. Inhalt: Desktop-/Web-/Mobil-Oberfläche und Server, die lokal installierte Agenten (Claude Code, Codex u.a.) steuert; Threads mit Worktrees, Git/PR-Knopf, Fernzugriff über Tailscale oder "T3 Connect"-Relay.
4. Auffälligkeiten: gefährlicher Standard (Full access), Fernzugriff, curl|sh; sonst keine versteckten Befehle. `SECURITY.md` richtet sich ausdrücklich an auditierende Agenten (Rahmentext, kein Injection-Fund).
6. Überschneidung: Ralph, Kordant-Dashboard, ECC-Control-Pane.

## (d) Nicht verifiziert
- Stars/Popularität aller Repos (API gesperrt); behauptete Benchmarks (ponytail -53 % Code, RTK/context-mode Einsparungen) sind Herstellerangaben, nicht nachgemessen.
- Es wurde NICHTS ausgeführt: Laufzeitverhalten der Hooks, tatsächliche Netzverbindungen, Konfigurationsänderungen nur aus dem Quelltext gelesen.
- Release-Binaries (RTK, ccusage, agent-browser, T3) nicht gegen Quelltext verglichen; ob Telemetrie-URLs in Release-Builds einkompiliert sind, ist offen (Quelltext nutzt `option_env!`).
- context-mode: minifizierte Bündel (hook.mjs, run.mjs, search.mjs, server.mjs) nicht gelesen und nicht gegen `src/` rekonstruiert.
- modern-web-guidance: CLI-Code liegt nur im npm-Paket (nicht heruntergeladen); Netzverhalten offen. Quellrepo `GoogleChrome/modern-web-guidance-src` nicht geprüft.
- ECC (4951 Dateien) und T3 Code (33.901 Dateien) nur stichprobenartig (Hooks, Installer, Netz-/eval-Grep, Telemetrie-Doku) geprüft; Serena (72k Zeilen), Graphify, Playwright, agent-browser nicht vollständig auditiert; transitive Python-/npm-/Rust-Abhängigkeiten nicht geprüft; Serena-Language-Server-Downloads (67 Dateien) nicht einzeln gelesen.
- Kordant und idea-to-app: Klon gelang ohne eigene Zugangsdaten; ob die Repos wirklich öffentlich sind, ist offen. Beide stammen vom selben Owner rinats-png; unabhängige Fremdprüfung fehlt (Eigenangabe "keine validierte Sicherheitslösung").
- `ponytail-dev/ponytail` (README-Link in ponytail-graphify) nicht auflösbar: ob nicht existent oder privat, offen. Ob `affaan-m/ECC` die Umbenennung von `everything-claude-code` ist, nicht belegt.
- Lizenzen: Einordnung von ELv2 (context-mode), GPL-3.0 (Serena), BUSL-1.1 (RTK engine) ist technisch gelesen, keine Rechtsberatung; ponytail-graphify und ghuntley/how-to-ralph-wiggum haben keine Lizenzdatei.
- Codex-Kompatibilität nur aus Manifesten/Docs abgeleitet, nicht getestet.
- Nebenbefund außerhalb des Auftrags (nur gelesen): `design/canvas/*.html` und `design/website/quelle/toolkit.py:8` binden `fonts.googleapis.com` ein; ob das ausgelieferte App-Bundle dasselbe tut, nicht geprüft (DSGVO-Relevanz).
