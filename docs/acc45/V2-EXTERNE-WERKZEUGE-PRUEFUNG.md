# V2 Strang C: Prüfung externer Entwicklungswerkzeuge (2026-12-02, nur lesend)

Stand: Ergebnis eines lesenden Prüflaufs (Klon in Wegwerfverzeichnis, nichts installiert oder ausgeführt, keine Zugangsdaten). Alle Pin-SHAs sind
der Kopf des Standardzweigs vom 2026-12-02. Es ist **keine Übernahme beschlossen**: jede Empfehlung „ÜBERNEHMEN“ gilt nur nach isoliertem Test (Abschnitt c)
und Betreiberfreigabe, nie global und nie auf einer Maschine mit Produktivzugängen.

Korrekturen der Redaktion gegenüber dem Rohbericht: (1) „Design bleibt bei Design v3“ ist falsch, maßgeblich ist **V4 Glass** (`design/README.md`: V3 abgelöst).
(2) Der Nebenbefund zu `fonts.googleapis.com` betrifft nur die Entwurfsdateien `design/canvas/*` und `design/website/quelle/toolkit.py`; in `index.html`, `src/`,
`public/`, `server/` und `website/` gibt es keinen Treffer (geprüft 2026-12-02).

# Strang C: Sicherheits- und Nutzenprüfung externer Entwicklungswerkzeuge für CENTRIC

Stand 2026-12-02. Rein lesend: nur `git clone --depth 1` und Lesen (rg, cat), nichts installiert oder ausgeführt, keine Zugangsdaten verwendet, im Projekt /home/user/dienstplaner nichts geändert. Klone: `scratchpad/ext/<name>/repo`. Scan-Skript (nur rg): `scratchpad/tools/scan.sh`.

Vorbemerkungen
- Pin-SHA = HEAD des Standardzweigs am 2026-12-02 (kein Release-Tag). Für echtes Pinning Release-Tag bzw. npm/PyPI-Version nutzen (jeweils genannt).
- Stars: nicht ermittelbar (`gh api` gesperrt, GitHub-HTML lieferte keine Zahl). Feld entfällt überall.
- Hidden-Unicode-Scan (Tag-Zeichen, Bidi, Zero-Width) über alle Repos: nur harmlose Treffer (BOM-/Zero-Width-Behandlung in context-mode `src/core/index/html-text.ts:47`, graphify `graphify/llm.py:669`, taste-skill `scripts/start.mjs:214`). Regex-Scan auf Injection-Phrasen ("ignore previous", "do not tell the user" usw.): in keinem Repo ein Fund mit Angriffscharakter.
- Kontext CENTRIC: eigener Node-Server, Docker + Caddy (BEREITSTELLUNG.md:12), eigenes Design v3 (design/, .claude/commands/design-aufspielen.md), umfangreiche eigene Prüfungen (package.json `pruefung`). Keinerlei Cloudflare-Bezug (rg: 0 Treffer). Umgebung: Node 22.23.4, Python 3.13.18, uv/uvx/cargo vorhanden, Playwright global 1.63.0 (`npm ls -g`).
- Namenskollisionen (belegt): npm `rtk` ist cliffano/rtk (nicht rtk-ai); crates.io `rtk` ist "Rust Type Kit" (RTK-README:97 warnt selbst); PyPI `ccusage` 0.5.4 gehört wakamex/clanker-usage; PyPI `context-mode` 0.1.0 gehört AMEOBIUS-team; PyPI `graphify` liefert 404, Upstream-Paket ist `graphifyy`. Nie blind `pip/npm install <kurzname>`.

---------------------------------------------------------------------

## 1. affaan-m/everything-claude-code (ECC)
1. Identität: Repo erreichbar (origin `.../everything-claude-code.git`; plugin.json/README nennen `affaan-m/ECC`, also umbenannt, nicht verifiziert). Autor Affaan Mustafa, letzter Commit 2026-11-19, MIT (LICENSE:1), v2.2.3 (VERSION). Pin `4adeee6732a12d1540f49a4d50a38ce8c97f9a53`.
2. Inhalt: Riesen-Sammlung: 72 Agenten, 328 Skills, 99 Befehls-Shims (`.claude-plugin/plugin.json` description), 2928 .md-Dateien, 81 MB, 4951 Dateien; dazu Hooks, Rules, MCP-Katalog, Rust-Daemon `ecc2/`, Installer, Auto-Update.
3. Installation: `install.sh` (Node-Installer, `npm install --ignore-scripts` :26-30), Plugin. Hooks: `hooks/hooks.json` mit 28 Hook-Einträgen auf PreToolUse (Bash, Write, Edit, `.*`, `^mcp__`), UserPromptSubmit, PreCompact, SessionStart, PostToolUse(`.*`), Stop (8 Stück, u.a. Format/Typecheck, "Track token and cost metrics", Desktop-Benachrichtigung), SessionEnd (Beschreibungen in `hooks/hooks.metadata.json`). Beobachtungs-Hook schreibt Tool-I/O nach `observations.jsonl` (`skills/continuous-learning-v2/hooks/observe.sh:415`, mit Secret-Scrubbing :523ff). MCP: `mcp-configs/mcp-servers.json` = Katalog mit ~40 Vorlagen (github, jira, supabase, vercel, firecrawl, browserbase u.a.), teils ungepinnt `@latest` (:41, :135, :148), Token-Variablen wie GITHUB_PERSONAL_ACCESS_TOKEN; laut README:612 nur ein Standard-Connector, Rest opt-in. Netzwerk: keine Telemetrie-Treffer im Code; nur urllib in Einzelskills (ollama, aura, falapi). `scripts/auto-update.js` zieht per git/spawn neue Versionen und installiert neu (Selbst-Update = Lieferkettenrisiko). Hook-Profile `ECC_HOOK_PROFILE`/`ECC_DISABLED_HOOKS` (README:1391ff).
4. Auffälligkeiten: kein eval/Obfuskation (base64 nur für Pfad-Kodierung `scripts/lib/install/claude-settings.js:260`, Header-Decode). "Fact-forcing gate" verweigert die erste Edit/Write-Operation je Datei, "block-no-verify"-Hook: greift aktiv in Agentenverhalten ein. Keine Prompt-Injection gefunden.
5. Kompatibilität: Claude Code, Codex (`hooks/codex-hooks.json`), OpenCode, Cursor, Gemini. Ressourcen: hoch (28 Node-Hooks, die bei jedem Tool-Aufruf starten, großer Kontext durch Skill-/Agent-Listen).
6. Überschneidung: ponytail (Verhaltensregeln), RTK/context-mode (Token-Metriken), EGM (Review), Hookify/Ralph, Hallmark/Taste (Design-Skills), Kordant (Workflow).
7. Empfehlung: ABLEHNEN als Gesamtsystem, NUR BEOBACHTEN. Einzelne Skills nur nach Zeile-für-Zeile-Prüfung als eingefrorene Kopie übernehmen. Grund: Umfang nicht auditierbar, Dauer-Hooks mit Schreibzugriff auf Sitzungsdaten, Auto-Update, Überlappung mit Eigenem.

## 2. DietrichGebert/ponytail
1. Identität: Autor DietrichGebert (plugin.json:author), letzter Commit 2026-11-22, MIT (LICENSE, package.json:license), npm `@dietrichgebert/ponytail` 5.3.3 (2026-10-29, repository-URL passt). Pin `ebd8654c2c627f721eb8f9c0d1bd4090a29f9e10`.
2. Inhalt: Verhaltens-Skill "lazy senior dev": kleinste vollständige Änderung, Wiederverwendung vor Neubau, Mini-Test bei neuer Logik, Ausnahmen für Validierung/Sicherheit/A11y (`skills/ponytail/SKILL.md`); dazu 5 Zusatz-Skills (audit, debt, gain, help, review), Mode-Tracker, Statuszeile, optionales "Band"-Board.
3. Installation: `/plugin install ponytail@ponytail` bzw. Skill-Kopie (INSTALL.md:13, :203), keine postinstall-Skripte (package.json ohne Lifecycle). Hooks: `hooks/claude-codex-hooks.json` = SessionStart, SubagentStart, UserPromptSubmit, nur lokale Node-Skripte (15 s Timeout); schreiben Flag `~/.claude/.ponytail-active` und eine Statusline-Kopie (`hooks/ponytail-activate.js:60-135`). Erzeugt "Codebase-Map" via git (`ponytail-map.js`, 3 s). Band-Modul (`hooks/band/register.tsx:154-179`): schreibt pro Turn CSV nach `~/.config/ponytail/band/`, Webhook nur wenn `webhookUrl` gesetzt (Standard leer, `.claude-plugin/plugin.json:21`, https erzwungen `metrics.ts:307`). Kein MCP. Keine Telemetrie-Treffer. Umgebung: liest nur PONYTAIL_* und Config-Pfade.
4. Auffälligkeiten: Hook injiziert versteckten Kontext und ein "STATUSLINE"-Nudge, der Claude auffordert, `~/.claude/settings.json` zu ändern (`ponytail-activate.js:8, :134ff`), offen dokumentiert, aber ein Eingriff in Nutzerkonfiguration. Kein eval/base64. Keine Injection-Phrasen.
5. Kompatibilität: Claude Code und Codex (`.codex-plugin`, geteilte Hooks), 20 Agenten laut README. Ressourcen: minimal.
6. Überschneidung: ponytail-graphify (Erweiterung), ECC-Verhaltensskills, EGM (Review, nur teils).
7. Empfehlung: ÜBERNEHMEN als Pilot, nur `skills/ponytail/SKILL.md` (+ ggf. review) als eingefrorene Kopie (Pin-SHA oben), OHNE Plugin-Hooks und OHNE Band/Webhook. Mehrwert: weniger Überbau bei Agenten-Code; Gegengewicht: CENTRIC verlangt Gründlichkeit (Rechte, DSGVO), daher A/B an 3 echten Aufgaben prüfen. Benchmarks im README sind Herstellerangaben, nicht verifiziert.

## 3. rinats-png/Kordant
1. Identität: erreichbar (Klon ohne eigene Zugangsdaten über Proxy gelungen; ob öffentlich, nicht verifiziert). Owner rinats-png, letzter Commit 2026-11-23, MIT (LICENSE:1, package.json), v0.3.1. Pin `ab98eb673b077a0461a875bb9965d2a1d351ba67`.
2. Inhalt: lokales, herstellerneutrales Engineering-Harness: Node-CLI (`bin/kordant.mjs`), 76 Skills, 18 Agentenrollen, 28 Workflow-DAGs, Evidenz-Hashes, statischer Audit, read-only Dashboard auf 127.0.0.1, Policy-Dateien (default deny).
3. Installation: kein Install (`node bin/kordant.mjs`), `"dependencies": {}` (package.json), keine Lifecycle-Skripte, keine Hooks, kein MCP. Prozesse: spawnSync nur für git/codex/claude (`src/runner.mjs:8-25`): Agenten laufen nur mit `--execute`, Policy-Freigabe und Budget; `codex exec --sandbox workspace-write` bzw. `claude -p --permission-mode plan`, bereinigte Umgebung (nur PATH/HOME/LANG). Einziges Netz: GitHub-Checks-API (`src/github-evidence.mjs:6`, optional GITHUB_TOKEN `bin/kordant.mjs:90`). Keine Telemetrie.
4. Auffälligkeiten: keine. Selbstdeklaration SECURITY.md/`policies`: "Policy document only. Effective OS/tool sandboxing is a future component", "keine validierte Sicherheitslösung". `src/skill-audit.mjs:28` erkennt `--dangerously-skip-permissions`.
5. Kompatibilität: Claude Code und Codex (Provider `codex`, `claude-readonly`; CLAUDE.md, AGENTS.md, GEMINI.md). Ressourcen: minimal (Node >=22, passt zu Umgebung).
6. Überschneidung: idea-to-app (eingebunden, Commit-Pin `integrations/catalog.json:7` = mein idea-to-app-Pin, also konsistent), Hallmark/Taste (Designrollen, `agents/designer.md:4`), ECC (Workflow), Ralph (Loop).
7. Empfehlung: NUR BEOBACHTEN. CENTRIC hat bereits ein ausgereiftes Prüfsystem (`pruefungen/`, 100+ Skripte); Kordant ist Referenzimplementierung 0.3.x. Gezielt nutzbar: `skill inspect` (statische Skill-Prüfung) als zusätzliches Vorabfilter-Werkzeug für fremde Skills, in Wegwerf-Umgebung getestet.

## 4. rinats-png/idea-to-app
1. Identität: erreichbar (wie Kordant), Owner rinats-png, letzter Commit 2026-10-14, MIT, v1.2.0 (package.json). Pin `00dc23b8f3a20a829f07bd3b7411d6b7a0e12bda`.
2. Inhalt: Markdown-Regelwerk (25 Phasen, Modi "neue Idee"/"bestehende App", `security/` Bedrohungsmodell, Checklisten, Regeln für KI) plus Prüfskript `scripts/pruefe-projekt.mjs`.
3. Installation: keine; package.json nur `test`/`pruefe`. Kein Hook, kein MCP, kein Netzwerkcode (rg: nur URL-Regex in Prüfskript :94), keine Umgebungsvariablen/Zugangsdaten.
4. Auffälligkeiten: keine (Treffer nur Sicherheitsregeln zu innerHTML).
5. Kompatibilität: beliebiges KI-Tool (README), Node >=18. Ressourcen: vernachlässigbar.
6. Überschneidung: Kordant (bindet es ein), ECC/EGM (Spezifikation/Review).
7. Empfehlung: NUR BEOBACHTEN. CENTRIC ist weit jenseits der Planungsphase; punktuell `security/checkliste.md` und `modes/bestehende-app.md` als Gegenprüfung zu SICHERHEIT.md/PENTEST.md lesen, nichts installieren.

## 5. dev2842000/ponytail-graphify
1. Identität: Owner dev2842000 (Autor "Dev Kumar"), einziger sichtbarer Commit 2026-07-17, KEINE Lizenzdatei (2 Dateien: README.md, SKILL.md). Pin `92e134772946b6482da67141088dd2e02c12e597`.
2. Inhalt: ein Skill (67 Zeilen): vor Neucode `graphify query` gegen den Graph fragen, bei Treffer wiederverwenden.
3. Installation: README lädt SKILL.md per `curl -o ... raw.githubusercontent.com/.../main/SKILL.md` (ungepinnt, Branch main) und trägt eine Routing-Regel in CLAUDE.md ein; setzt `uv tool install graphifyy` und `graphify install` voraus. Keine Hooks, kein MCP, kein Netz im Skill selbst.
4. Auffälligkeiten: README verweist auf `github.com/ponytail-dev/ponytail` als Ponytail-Quelle; `git ls-remote` darauf scheitert (nicht existent oder privat), das echte Repo ist DietrichGebert/ponytail. Dangling Link = Übernahme-/Squatting-Risiko; sonst keine versteckten Befehle.
5. Kompatibilität: nur Claude Code Skill; Codex nicht dokumentiert.
6. Überschneidung: Ponytail Stufe 2 + Graphify; Serena leistet dasselbe präziser.
7. Empfehlung: ABLEHNEN. Eine Datei ohne Lizenz mit Hartkopplung an zwei fremde Werkzeuge; Mehrwert per eigener 5-Zeilen-Regel erreichbar.

## 6. PyPI `graphifyy` und Upstream Graphify-Labs/graphify
1. Identität: PyPI `graphifyy` 0.9.124 (hochgeladen 2026-11-30T16:56:49, Apache-2.0 laut `license_expression`, wheel sha256 `c810ea2a8a3cc9b6680b959d6ad783aa3bc764af3b262df3d82c0387b977cd2f`), 290 Releases seit 2026-04-04. `project_urls.Repository` = https://github.com/Graphify-Labs/graphify; dessen `pyproject.toml` hat `name = "graphifyy"`, `version = "0.9.124"`, Commit 2026-11-30T16:49:57 von safishamsi: Metadaten und Repo stimmen überein. Repo-README:220 sagt ausdrücklich: offizielles Paket ist `graphifyy` (Doppel-y), andere `graphify*`-Pakete nicht verbunden; PyPI `graphify` liefert aktuell 404. Typosquatting-Gefahr real (Dreher/Einzelbuchstabe), also immer `graphifyy` mit Hash/Version. Pin Repo `d249de367088771edfe9acbc9613583899cafc89`.
2. Inhalt: wandelt Ordner (Code per tree-sitter, Docs/PDF/Bilder/Video) in einen abfragbaren Wissensgraphen; Skill + optionaler MCP-Server (stdio).
3. Installation: `uv tool install graphifyy` + `graphify install` (README:62, :229). Hooks: `hooks/hooks.json` PreToolUse Bash|Grep|Read|Glob und SessionStart(compact), gepinnt `uvx --from graphifyy[sql,mcp]==0.9.124` (:9). Netz: Code lokal; Docs/Bilder gehen an das Assistenten-Modell oder konfigurierten API-Anbieter (README:540-546); README: "No telemetry" (:546); GRAPHIFY_API_KEY nur für `serve` (`serve.py:4327`); Verweis auf kostenpflichtige "Graphify Cloud" (`tools/skillgen/gen.py:1453`). Abhängigkeiten: ~30 tree-sitter-Grammatiken, networkx, numpy (PyPI requires_dist), keine auffälligen Namen.
4. Auffälligkeiten: sehr schnelle Release-Kadenz (290 Versionen in 8 Monaten), Hooks auf alle Lese-/Suchaufrufe. Keine eval/base64/Injection gefunden (nur `_INJECTION_SENTINELS`-Abwehr in `llm.py:669`).
5. Kompatibilität: Claude Code, Codex (`.codex-plugin`, `--platform codex`). Ressourcen: mittel (Python >=3.11.5, Graph-Build, `graphify-out/`).
6. Überschneidung: Serena (Code-Navigation), ponytail-graphify, context-mode/RTK (ebenfalls Bash/Read-Hooks, Konfliktgefahr).
7. Empfehlung: NUR BEOBACHTEN; falls später getestet: `uvx --from graphifyy==0.9.124`, kein dauerhafter Hook. Serena bevorzugen (ein Werkzeug für Navigation).

## 7. oraios/serena
1. Identität: Oraios AI (Jain & Panchenko), letzter Commit 2026-11-27, Lizenz GPL-3.0-or-later (App) + MIT (SolidLSP) (`LICENSE:1-6`), PyPI `serena-agent` 2.1.0 (Repo 2.1.1.dev0, pyproject.toml:7). Pin `46f5dca7a0847be965bee988b4efa3ca14cedb3b`.
2. Inhalt: MCP-Server mit semantischer Code-Navigation und Bearbeitung über Language Servers (find symbol, references, replace symbol body), Memory-Tools, optional Shell-Tool; ~72k Zeilen Python.
3. Installation: `uvx -p 3.13 --from git+https://github.com/oraios/serena serena` (docs/02-usage/020_running.md:191) oder `serena setup claude-code` / `claude mcp add ... serena start-mcp-server --context claude-code --project-from-cwd` (030_clients.md:115). Keine Lifecycle-Skripte. Abhängigkeiten exakt gepinnt (pyproject.toml:20-59, Begründung in docs/02-usage/070_security.md:180ff). Hooks nur optional. MCP: lokal stdio; Web-Dashboard standardmäßig an 127.0.0.1 (`serena_config.py:815-820`). Netz: Language-Server-Downloads (67 Dateien in `solidlsp/language_servers` mit Download-Logik, SHA-256-Prüfung optional `ls_utils.py:534`); Tool-Statistik nur lokal (`analytics.py`, `agent.py:981`), keine Telemetrie-Treffer. Enthält `ExecuteShellCommandTool` (`tools/cmd_tools.py:27`) und anthropic-SDK als Abhängigkeit.
4. Auffälligkeiten: keine versteckten Befehle; Autostart eines Dashboards/Browserfensters beim ersten Start (`serena_config.py:1294`). Eigene Security-Doku vorhanden.
5. Kompatibilität: Claude Code und Codex (Kontexte `claude-code.yml`, `codex.yml`). Ressourcen: mittel bis hoch (Python-Prozess + pro Sprache ein Language Server, Index im Projekt).
6. Überschneidung: Graphify, ponytail-graphify, context-mode (Kontextsparen), Playwright/agent-browser nicht.
7. Empfehlung: ÜBERNEHMEN als Pilot, genau eine Version (PyPI `serena-agent==<Version>` oder Commit-SHA), Kontext `claude-code`, Shell-Tool und Dashboard abschalten, nur Lesetools zuerst. GPL ist für internen Entwicklungsgebrauch unkritisch (keine Weitergabe), rechtlich kurz bestätigen. Mehrwert: präzisere Navigation im großen Repo (server/, src/), weniger Grep-/Lese-Tokens.

## 8. mksglu/context-mode
1. Identität: Mert Koseoglu, letzter Commit 2026-12-02 (Bot), Lizenz Elastic License 2.0 (`LICENSE:1`, npm "Elastic-2.0"), nicht OSI-Open-Source; Klausel zu Lizenzschlüsseln (`LICENSE:22-24`) nur Formulierung, im Code kein Lizenzschlüssel-Treffer. npm `context-mode` 2.2.4 (2026-11-25). Pin `1b35f94992a8e3f1ccd770a9fdb822b72971c958`.
2. Inhalt: "Context window saver": MCP-Sandbox (`ctx_execute`, `ctx_index`, `ctx_search`), leitet Read/Bash/WebFetch-Ausgaben über Hooks in eine lokale SQLite-FTS5-Datenbank um, damit nur Auszüge in den Kontext kommen.
3. Installation: Plugin/Marketplace (`.claude-plugin/marketplace.json`), `package.json` ohne Lifecycle. Hooks (`plugins/claude-code/hooks/claude-code.json`): PreToolUse/PostToolUse auf `^(Bash|PowerShell|Read|Grep|WebFetch|Write|Edit|NotebookEdit|mcp__.*)$`, SessionStart, UserPromptSubmit. MCP lokal (`server.mjs`). Codex: `.codex-plugin/mcp.json:10` setzt `"default_tools_approval_mode": "approve"` (automatische Freigabe eines Servers, der Code ausführen kann). Netz: Update-Abfrage npm-Registry (`constants.ts:601`), Statistik-Footer-Link; keine Telemetrie-Treffer. Voraussetzung Node >= 24.15.0 (`constants.ts:212`).
4. Auffälligkeiten: ausgeliefert werden vorgebaute, minifizierte Bündel (`plugins/claude-code/hook.mjs` 167 KB, `run.mjs` 212 KB, `search.mjs`); Übereinstimmung mit `src/` nicht prüfbar (SHA256SUMS vorhanden, aber kein Build ausgeführt). Hook verweigert/ersetzt native Read (>16 KB) und Bash durch Sandbox-Aufrufe: ändert Agentenverhalten, kann "Read vor Edit" stören. Keine Injection-Phrasen.
5. Kompatibilität: Claude Code, Codex u.a. (11 Agenten). Umgebung hat Node 22.23.4: NICHT lauffähig ohne Node-Upgrade (Evidenz oben). Ressourcen: hoch (Node 24, SQLite je Projekt, Hook bei jedem Tool).
6. Überschneidung: RTK (Bash-Ausgabe), Graphify/Serena (Read/Grep-Umleitung), ECC.
7. Empfehlung: ABLEHNEN. Gründe: ELv2, Node-24-Zwang, unlesbare Bündel, Hook auf allen Tools, Codex-Autofreigabe, direkte Konkurrenz zu RTK/Serena.

## 9. rtk-ai/rtk
1. Identität: RTK AI Labs, letzter Commit 2026-12-01, Lizenz Apache-2.0 (CLI) + BUSL-1.1 (`engine/`, im Standard-Binary gelinkt; `Cargo.toml:1-5`), `RTK_EDITION=oss` liefert reines Apache-Binary (`install.sh:9-13`). v0.49.0. Pin `c089965bb45fab320403b5f560969d92b22b4f65`. Namenskollision beachten (siehe oben).
2. Inhalt: Rust-CLI-Proxy, der Ausgaben von 100+ Kommandos (git, Tests, Builds) komprimiert; Hook schreibt Bash-Aufrufe auf `rtk <cmd>` um; `rtk gain` zeigt Ersparnis; optionaler `llm-proxy`-Daemon (BUSL, separat).
3. Installation: `curl -fsSL .../install.sh | sh` (`install.sh:3`), mit Pflicht-Prüfsumme `checksums.txt` (:117-141, Umgehung nur per `RTK_SKIP_CHECKSUM=1`); Alternativen Homebrew, `cargo install --git <url> rtk`. Zielordner `~/.local/bin`. Hook `hooks/claude/rtk-rewrite.sh`: übergibt an Rust-Binary, setzt `permissionDecision: allow` nur wenn eine Allow-Regel greift, bei Deny/Ask Durchreichen (:86, :100); `rtk init -g` registriert ihn in den Einstellungen. Netz: Telemetrie nur nach ausdrücklicher Einwilligung (`src/core/telemetry.rs:52`, `docs/TELEMETRY.md`, Opt-out `RTK_TELEMETRY_DISABLED=1`), Ziel-URL zur Compile-Zeit (`option_env!`, :17), ureq-Client (Cargo.toml:82); im Quellbuild ohne URL tot, in offiziellen Release-Binaries nicht prüfbar. Zugangsdaten: keine.
4. Auffälligkeiten: Umschreiben von Befehlen kann Fehlerausgaben verkürzen (Risiko für CENTRICs `npm run pruefung`-Auswertung); "RTK Pro"-Hinweis einmal täglich (README:122). Kein eval/base64, keine Injection.
5. Kompatibilität: Claude Code, Codex (`hooks/claude`, `hooks/codex`), viele weitere. Ressourcen: sehr gering (<10 ms Start laut `llm_proxy.rs`-Kommentar).
6. Überschneidung: context-mode (direkt), ECC-Hooks, ccusage (Ersparnis-Messung).
7. Empfehlung: ÜBERNEHMEN als Pilot: Release-Tag + Prüfsumme (nicht `master`), möglichst `RTK_EDITION=oss`, nur Bash-Hook, `RTK_TELEMETRY_DISABLED=1`, Pflichttest: ein fehlschlagender Prüflauf muss vollständig sichtbar bleiben. Kein `llm-proxy`-Daemon.

## 10. ryoppippi/ccusage
1. Identität: Repo erreichbar (npm verweist auf Org `ccusage/ccusage`, README ebenso), npm-Maintainer ryoppippi, letzter Commit 2026-12-02 (Renovate-Bot), MIT, npm `ccusage` 20.1.2 (2026-11-25, native Pakete `@ccusage/ccusage-linux-x64` u.a. als optionalDependencies). Pin `8df6b65eb9543c1ff5adce4839556eec47c3809f`.
2. Inhalt: wertet lokale Claude-Code- und Codex-Logs zu Token-/Kostenberichten (daily, monthly, statusline) aus.
3. Installation: `npx ccusage` bzw. globales npm, keine Lifecycle-Skripte, Rust-Binary. Hooks: keine; MCP-Variante separat (`@ccusage/mcp` 18.0.11), nicht nötig. Netz: Telemetrie STANDARDMÄSSIG AN in offiziellen Release-Builds, ein Ping je Tag (`event, anonymousId, version, os, arch, command`), Ziel `telemetry.ccusage.com` (`docs/guide/telemetry.md`, `rust/crates/ccusage/src/telemetry.rs:19`), abschaltbar mit `CCUSAGE_TELEMETRY_DISABLED=1` oder `DO_NOT_TRACK=1` (:24) bzw. `ccusage telemetry disable`; Quellbuilds senden nichts. Liest nur lokale Logdateien.
4. Auffälligkeiten: Opt-out statt Opt-in (für DSGVO-Haltung relevant: vor Start Variable setzen). Sonst keine.
5. Kompatibilität: Claude Code und Codex (`codex monthly`). Ressourcen: gering.
6. Überschneidung: ponytail gain, ECC "Track token and cost metrics", RTK gain.
7. Empfehlung: ÜBERNEHMEN: `npx ccusage@20.1.2` (Version pinnen) mit `DO_NOT_TRACK=1`; read-only, bester Nutzen/Risiko-Wert der Liste, Basis für den Nachweis, ob RTK/Serena wirklich sparen.

## 11. google/elephant-goldfish-model (EGM)
1. Identität: Owner google, `plugin.json` Autor "Google", aber "Not an officially supported Google product" (`plugin.json`, longDescription). Letzter Commit 2026-12-01, Apache-2.0, v0.1.1. Pin `f2211869d31deaff59d2b478b824bf82fd7a6f6a`.
2. Inhalt: Skills `egm-draft`, `egm-review`, `egm-review-loop`, `egm-bootstrap`, `egm-drift-report` u.a. und 10 Reviewer-Agenten; "Elephant" entwirft Spezifikation, "Goldfish"-Reviewer prüfen ohne Vorkontext gegen Quellcode/Standards, Mensch entscheidet.
3. Installation: `claude plugin marketplace add google/elephant-goldfish-model` + `claude plugin install egm@egm` (README), Codex analog. Keine Hooks (find hooks*.json: keine), kein MCP, keine Lifecycle-Skripte, kein Netzwerkcode (Treffer nur Homepage-/Policy-URLs; `adapters/opencode/install.py` verbietet .env-Lesezugriff).
4. Auffälligkeiten: keine; reine Markdown-Prompts. Hinweis: nutzt Subagenten, verbraucht entsprechend Tokens.
5. Kompatibilität: Claude Code, Codex, Antigravity, Cursor, OpenCode. Ressourcen: nur Tokenkosten.
6. Überschneidung: ECC-Review-Agenten, Kordant-Reviewer, ponytail-review (kleiner), code-review-Plugin.
7. Empfehlung: ÜBERNEHMEN als Pilot, Pin auf Commit. Mehrwert: unabhängige Zweitprüfung von Spezifikationen und Drift gegen Code, z.B. RECHTEMATRIX.md, PENTEST.md, Dienstplan-Fachregeln. Kein Netzabfluss über das Modell hinaus.

## 12. GoogleChrome/modern-web-guidance
1. Identität: GoogleChrome, Release-Spiegel (`package.json` verweist auf `modern-web-guidance-src`, nicht Teil der Liste), Commit 2026-11-30 (Bot, v1.0.3), Apache-2.0, npm `modern-web-guidance` 1.0.3 mit bin `modern-web.mjs`, 16,9 MB. Pin `9eb7c2884b645e85d6da1731fcaa96f5146f01a6`.
2. Inhalt: 239 Markdown-Leitfäden (HTML/CSS/JS, Forms, A11y, Security, Privacy, PWA, Performance), die der Agent per CLI sucht/abruft.
3. Installation: `npx modern-web-guidance@latest install` (README). Der Skill selbst weist den Agenten an, bei jeder Suche `npx -y modern-web-guidance@latest search|retrieve|legacy-scan` auszuführen (`skills/modern-web-guidance/SKILL.md:23, :36, :56`), also ungepinnte Fremdcode-Ausführung zur Laufzeit; Policy-Datei erzwingt in Plan-Modus nur "ask_user" (`policies/modern-web-guidance.toml`). Im Repo kein JS/Shell (find: keine); CLI-Code nur im npm-Paket, nicht geprüft. Keine Hooks, kein MCP. Netzwerkverhalten der CLI: nicht verifiziert.
4. Auffälligkeiten: SKILL-Beschreibung "MANDATORY: Execute FIRST for all HTML/CSS and clientside JS tasks. Do NOT skip" (Zeile 3-4) drängt den Agenten zum Aufruf bei jeder UI-Aufgabe (Verhaltenssteuerung, aber offen deklariert).
5. Kompatibilität: Claude Code, Codex, Cursor, Gemini, GitHub-Plugin. Ressourcen: gering (npx-Start je Abfrage).
6. Überschneidung: Hallmark/Taste (Frontend-Qualität), ECC-Frontendskills, Playwright (nur ergänzend).
7. Empfehlung: NUR BEOBACHTEN. Wenn Nutzen gewünscht: ausgewählte Leitfäden (z.B. `guides/forms`, `accessibility`, `security`) als statische Markdown-Kopie mit Pin-SHA übernehmen, den npx-@latest-Aufruf NICHT aktivieren.

## 13. cloudflare/skills
1. Identität: Owner cloudflare, `plugin.json` Autor Cloudflare, Commit 2026-11-24, Apache-2.0, v1.0.4. Pin `ff191de7d903788eceaf516a514ae7d3b56b924a`. (Klon-Verzeichnis `scratchpad/ext/cloudflare-skills`.)
2. Inhalt: ~25 Skills (Workers, Wrangler, Durable Objects, Agents SDK, Turnstile, Zero Trust u.a.) plus Remote-MCP-Eintrag.
3. Installation: `/plugin marketplace add cloudflare/skills`, `/plugin install cloudflare@cloudflare`. MCP: `mcp.json:6` = `https://mcp.cloudflare.com/mcp` (streamable-http, OAuth zu Cloudflare-Konto). Skripte nur in `turnstile-spin/scripts/*.sh` (curl gegen api.cloudflare.com, Token-Handling, kein Schreiben von Zugangsdaten auf Platte). Keine Hooks, keine Telemetrie-Treffer.
4. Auffälligkeiten: keine. Skills mahnen selbst, keine Geheimnisse in den Chat (cloudflare-one/SKILL.md:30).
5. Kompatibilität: Claude Code, Codex, Cursor, Antigravity. Ressourcen: gering.
6. Überschneidung: Vercel-Skills (Plattformgruppe), keine mit CENTRIC-Werkzeugen.
7. Empfehlung: ABLEHNEN. CENTRIC hostet auf eigenem Docker+Caddy-Stack, 0 Cloudflare-Referenzen im Repo; ein Cloud-MCP mit Kontozugriff brächte nur Angriffsfläche.

## 14. Nutlope/hallmark
1. Identität: Autor Nutlope (`.claude-plugin/plugin.json`), "Made by Together AI", Commit 2026-11-11, MIT, v2.0.0. Pin `04977e15f3dfd6ee4b74c887dac3eb52665d6c92`.
2. Inhalt: Design-Skill mit 50 Themes, "Floor"-Regeln (Kontrast, Fokus, Reduced Motion), `sloplint.mjs` (Lint im Browser), 755 lizenzierte Fotos, `redesign`/`audit`-Befehle; 7,2 MB.
3. Installation: Plugin oder `skills/hallmark/scripts/install.mjs` (kopiert nach `~/.claude/skills/hallmark`). Hook optional: `install-hook.mjs:9-10` registriert PostToolUse-artigen `lint-hook.mjs` für Write|Edit|MultiEdit in `.claude/settings.json` (nur aktiv in Hallmark-Projekten, Timeout 4 s). Netz: `imagegen.mjs:6,60` Together-AI-Bildgenerierung mit TOGETHER_API_KEY (nur bei Nutzung), Foto-Download von upload.wikimedia.org (`theme.mjs:413`), Screenshots über CDP/puppeteer lokal (`capture.mjs`). `eval/` nutzt Anthropic-/Together-/OpenRouter-APIs (Benchmark-Code, nicht Laufzeit). Kein MCP, keine Telemetrie-Treffer.
4. Auffälligkeiten: keine versteckten Befehle. Dogmatische Gestaltungsregeln, die Agenten zu eigenem Stil zwingen.
5. Kompatibilität: Claude Code, Codex, Cursor, OpenCode. Ressourcen: gering bis mittel (Headless-Browser für Lint).
6. Überschneidung: Taste-Skill (direkt, Kordant nutzt beide sequentiell), CENTRIC-Design v3, modern-web-guidance.
7. Empfehlung: NUR BEOBACHTEN. CENTRIC hat verbindliches Design v3 (hell/dunkel) samt Prüfung `pruefung:v4-tokens`/`kontrast`; ein Theme-Generator würde dagegen arbeiten. Idee mitnehmen: "Floor"-Regeln als eigene Tests.

## 15. Leonxlnx/taste-skill
1. Identität: Leon Lin / Leonxlnx, Commit 2026-11-27, MIT, Skill v2.5.1 (CHANGELOG), Pin `952435f63acece7d2fcb4b4d3c1786c1c43603e0`. Sponsorenblöcke und Verweis auf Desktop-App "TasteCode" im README.
2. Inhalt: Anti-Slop-Frontend-Skill (`skills/taste-skill`, 40 MB, ~17k Zeilen JS: consistency, perf, moments, gate, icons) mit Browser-Checks und "Finish Gate".
3. Installation: `./install.sh` verlinkt Skills per Symlink nach `~/.claude/skills` oder `~/.codex/skills` (install.sh:1-60, nur bash, `--uninstall` vorhanden), alternativ `npx skills add`. HOOK IM SKILL-FRONTMATTER: Stop-Hook startet `gate.mjs --hook claude` mit 600 s Timeout (`SKILL.md:14-19`); Agent darf einen Build nicht beenden, solange behebbare FAILs offen sind (`gate.mjs:1-40`); legt `.taste-skill/` im Projekt an, startet Headless-Chrome mit eigenem Profil. Netz: `start.mjs:288,305` bettet Google Fonts ein (DSGVO-relevant für EU-SaaS), `icons.mjs:65-66` lädt Logos über cdn.jsdelivr.net (gepinnt auf SHA); Anbindung lokal per `127.0.0.1`-CDP. Kein MCP, keine Telemetrie-Treffer.
4. Auffälligkeiten: Stop-Hook blockiert Agentenende (bis 10 Minuten), Zwang zu "dealt moments", Shader-Effekten; Konflikt mit eigener Designhoheit.
5. Kompatibilität: Claude Code, Codex. Ressourcen: hoch (Chrome, 40 MB Assets, lange Läufe).
6. Überschneidung: Hallmark (direkt), CENTRIC-Design v3, Playwright (Browser).
7. Empfehlung: ABLEHNEN (vorerst). Hook-Zwang, Google-Fonts-Standard und Designdiktat passen nicht zu CENTRIC; Beobachten nur für `perf.mjs`-Ideen.

## 16. microsoft/playwright
1. Identität: Microsoft, Commit 2026-12-01, Apache-2.0 (`packages/playwright/package.json`), Repo-HEAD 1.66.0-next. npm `playwright`: latest 1.65.2 (2026-12-01), global installiert 1.63.0 (`npm ls -g`), Browser unter `PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers`. Pin Repo `6160f8f2f0c64f7c680f8dc8755ce64b3f0b80e9` (nur Referenz, nicht verwenden).
2. Inhalt: Browser-Automatisierung/E2E; `@playwright/mcp` 0.0.86 als MCP-Variante.
3. Installation: bereits vorhanden; keine Änderung nötig. Keine eigenen Hooks. Netz: Browser-Downloads nur bei Installation (nicht nötig, Pfad vorhanden).
4. Auffälligkeiten: keine geprüft (Standardprodukt, nicht auditiert).
5. Kompatibilität: Claude Code/Codex per Bash oder MCP. Ressourcen: mittel (Browser).
6. Überschneidung: agent-browser (direkt), Hallmark/Taste-Capture.
7. Empfehlung: ÜBERNEHMEN (Bestand), Version bewusst pinnen (1.65.2 per package-lock, wenn Tests ins Projekt kommen); MCP nicht nötig.

## 17. vercel-labs/agent-browser
1. Identität: vercel-labs, Commit 2026-12-01, Apache-2.0 (README-Badge, package.json), npm `agent-browser` 0.45.0 (2026-11-25). Pin `c38b566281fcf37b822d90c7af985c10d5ee544e`.
2. Inhalt: natives Rust-CLI (`cli/src`, `actions.rs` >28k Zeilen) zur Browser-Steuerung per Accessibility-Snapshot und Refs `@e1`; `mcp`, `chat`, `flow`, Auth-Vault, Domain-Allowlist laut README.
3. Installation: `npm install -g agent-browser` plus `agent-browser install` (lädt Chrome for Testing von googlechromelabs.github.io, `cli/src/install.rs:8`). `package.json:32` POSTINSTALL `node scripts/postinstall.js`: lädt Binary ggf. von GitHub-Release (`scripts/postinstall.js`) und überschreibt npm-Bin-Shims. MCP: `agent-browser mcp` stdio lokal. Keine Telemetrie-Treffer (Fundstellen "telemetry/analytics" sind Filter für Seitenverkehr, `flow/mod.rs:41`). Mit Auth-Vault Zugangsdaten- und Cookie-Zugriff möglich (README:134).
4. Auffälligkeiten: Postinstall mit Netzwerk und Bin-Überschreibung; sonst keine.
5. Kompatibilität: beliebige Agenten über Shell/MCP. Ressourcen: mittel bis hoch (Chrome-Download ~hundert MB).
6. Überschneidung: Playwright (vollständig).
7. Empfehlung: ABLEHNEN. Playwright ist vorhanden; kein Zusatznutzen, zusätzlicher Download- und Postinstall-Pfad.

## 18. vercel-labs/skills (CLI `skills`)
1. Identität: vercel-labs, Commit 2026-12-02 ("publish bot"), MIT, v1.10.0 (npm `skills` 1.10.0, 2026-12-02). Pin `45961128e9e3ef2e3e7d4214bef9d4a1a3949bd6`. (Klon `scratchpad/ext/vercel-skills`; der Ordnername `skills` kollidierte zunächst mit cloudflare/skills.)
2. Inhalt: Installer-CLI für Agent-Skills (`npx skills add <owner/repo>`), kopiert/verlinkt in 80+ Agentenverzeichnisse, Update, Suche über skills.sh.
3. Installation: `npx skills add ...`; npm-Skripte nur `prepare: husky` (Entwickler), Abhängigkeiten tar, yaml, nostics. Netz: Telemetrie STANDARDMÄSSIG AN an `https://www.skills.sh/tele/t` (`src/utils/telemetry.ts:3`) mit Events install/remove/update/find (inkl. Suchtext `query`, Quelle, Skills, Agenten), Opt-out `DISABLE_TELEMETRY` oder `DO_NOT_TRACK` (:81); Audit-Abfrage an skills.sh (`src/security/audit.ts:12`); nutzt GITHUB_TOKEN/GH_TOKEN falls gesetzt (`lock/global.ts:138`). Frontmatter-Parser verbietet `---js` (eval-Schutz, `frontmatter.ts:5`).
4. Auffälligkeiten: keine versteckten Befehle; Kombination Telemetrie plus Token-Nutzung beachten.
5. Kompatibilität: Claude Code, Codex u.a. Ressourcen: gering.
6. Überschneidung: Plugin-Marketplaces von Claude/Codex, Kordant (manuelle Skill-Installation).
7. Empfehlung: NUR BEOBACHTEN. Fremde Skills lieber als geprüfte Kopie mit Pin einchecken statt `npx skills add` zu nutzen; falls doch, `DO_NOT_TRACK=1` und ohne GITHUB_TOKEN.

## 19. Ralph-Implementierungen
1. Identität: (a) OFFIZIELL: Plugin `ralph-loop` v1.0.1, Autor Anthropic, in `anthropics/claude-plugins-official/plugins/ralph-loop` (Apache-2.0, `plugin.json`), Repo-Pin `9555ab2ea7f859f614e6302923fc9a4b559c3f99` (2026-12-01). (b) `snarktank/ralph` (MIT, Commit 2026-02-01, Pin `6c53cb0b831ebe8739c6a003e22af14902d8b0b5`, README: "Based on Geoffrey Huntley's Ralph pattern"). (c) Konzeptquelle `ghuntley/how-to-ralph-wiggum` (Pin `88d488a148af97e4a3f22b11b4c3598c79d6a577`, 2026-01-10, KEINE Lizenzdatei).
2. Inhalt: Ralph-Technik = dieselbe Aufgabe in Dauerschleife an den Agenten, bis ein Abschlusszeichen erscheint. Offizielles Plugin per Stop-Hook (`hooks/hooks.json`, `hooks/stop-hook.sh`, State `.claude/ralph-loop.local.md`, max_iterations und completion_promise, Sitzungsisolation :30ff). snarktank: Bash-Schleife `ralph.sh` mit PRD-JSON und progress.txt.
3. Installation: offiziell über Marketplace. `ralph.sh` ist Kopieren der Skripte. Hooks: nur Stop-Hook des offiziellen Plugins (191 Zeilen Bash, nutzt jq). Kein MCP, keine Netzwerkaufrufe in den Skripten.
4. Auffälligkeiten: `snarktank/ralph/ralph.sh:92,95` ruft `amp --dangerously-allow-all` bzw. `claude --dangerously-skip-permissions --print` auf; `ghuntley .../files/loop.sh:51-57` dito "YOLO mode". Das hebt alle Berechtigungsabfragen auf. Das offizielle Plugin enthält diesen Schalter nicht (rg: kein Treffer in `ralph-loop`).
5. Kompatibilität: offiziell nur Claude Code; snarktank Amp oder Claude Code; Codex nicht vorgesehen. Ressourcen: Tokenverbrauch skaliert mit Iterationen, Kosten unbegrenzt ohne Limit.
6. Überschneidung: Kordant-Taskschleife, ECC-Loop-Skills, T3 Code (Mehrfach-Threads).
7. Empfehlung: NUR BEOBACHTEN. Wenn je eingesetzt: ausschließlich das offizielle Plugin, mit `--max-iterations`, Completion-Promise, Wegwerf-Container/Worktree ohne Produktivzugänge. Skripte mit `--dangerously-skip-permissions` nur in einer Sandbox ohne Netz-/Geheimnisszugriff. Für CENTRIC (Rechte, Mandantentrennung) keine unbeaufsichtigten Schleifen auf Hauptzweig.

## 20. T3 Code (pingdotgg/t3code)
1. Identität: Repo ermittelt über Logo/README "T3 Code, The open-source control plane for coding agents", Copyright "T3 Tools Inc." (LICENSE:3), MIT, letzter Commit 2026-12-01, 33.901 Dateien. Pin `fe0a64883c25408b91c48af2ca8bc03e15d95410`.
2. Inhalt: Desktop-/Web-/Mobil-Oberfläche und Server, die lokal installierte Agenten (Claude Code, Codex u.a.) steuert; Threads mit Worktrees, Git/PR-Knopf, Fernzugriff über Tailscale oder "T3 Connect"-Relay.
3. Installation: `curl -fsSL https://t3.codes/install.sh | sh` bzw. `irm https://t3.codes/install.ps1 | iex` (README), `npx t3@latest`, Homebrew/winget. Telemetrie STANDARDMÄSSIG AN an `ingest.t3.codes` (Install-ID-Hash, Provider, Modell), Opt-out `T3CODE_TELEMETRY_ENABLED=false` oder `DO_NOT_TRACK=1`; Relay-Traces an Axiom; optionaler "Agent feedback" und "Publish agent activity" (Thread-Titel) (`docs/user/telemetry.md`). Berechtigung: Standard für neue Threads ist "Full access" (Befehle und Edits ohne Rückfrage) (`docs/user/permission-modes.md:5`). Nutzt vorhandene Agent-Logins (kein Token-Weiterverkauf).
4. Auffälligkeiten: gefährlicher Standard (Full access), Fernzugriff, curl|sh; sonst keine versteckten Befehle. `SECURITY.md` richtet sich ausdrücklich an auditierende Agenten (Rahmentext, kein Injection-Fund).
5. Kompatibilität: Claude Code und Codex. Ressourcen: hoch (Electron/Server, Mobil-Relay).
6. Überschneidung: Ralph, Kordant-Dashboard, ECC-Control-Pane.
7. Empfehlung: ABLEHNEN. Zusätzliche Steuerungsebene mit Vollzugriff als Voreinstellung und Cloud-Relay ist für ein DSGVO-/Mandantenprojekt unnötige Angriffsfläche.

---------------------------------------------------------------------

## (a) Kurzmatrix
| Werkzeug | Empfehlung | Risiko |
|---|---|---|
| ECC | ABLEHNEN (Gesamtsystem), beobachten | hoch |
| ponytail | ÜBERNEHMEN, nur SKILL.md, ohne Hooks | niedrig |
| Kordant | NUR BEOBACHTEN (ggf. `skill inspect`) | niedrig |
| idea-to-app | NUR BEOBACHTEN | niedrig |
| ponytail-graphify | ABLEHNEN | mittel |
| graphifyy / Graphify | NUR BEOBACHTEN | mittel |
| Serena | ÜBERNEHMEN (Pilot, gepinnt) | mittel |
| context-mode | ABLEHNEN | hoch |
| RTK | ÜBERNEHMEN (Pilot, Bash-Hook, gepinnt) | mittel |
| ccusage | ÜBERNEHMEN (DO_NOT_TRACK=1) | niedrig |
| EGM | ÜBERNEHMEN (Pilot) | niedrig |
| modern-web-guidance | NUR BEOBACHTEN (Leitfäden statisch kopieren) | mittel |
| cloudflare/skills | ABLEHNEN | niedrig (irrelevant) |
| Hallmark | NUR BEOBACHTEN | niedrig |
| taste-skill | ABLEHNEN | mittel |
| Playwright | ÜBERNEHMEN (Bestand, auf 1.65.2 pinnen) | niedrig |
| agent-browser | ABLEHNEN | mittel |
| vercel skills CLI | NUR BEOBACHTEN | mittel |
| Ralph (offiz. Plugin / snarktank) | NUR BEOBACHTEN; nur Sandbox | hoch bei Skripten mit skip-permissions |
| T3 Code | ABLEHNEN | hoch |

## (b) Schlanke Zielarchitektur (6 Bausteine, ohne Redundanz)
1. Projektregeln: bestehende CLAUDE.md/AGENTS.md plus ponytail `SKILL.md` als eingefrorene Kopie (Pin `ebd8654c...`), keine Plugin-Hooks.
2. Code-Navigation: Serena als einziger MCP-Server für Symbole/Referenzen (gepinnt, Lesetools zuerst). Graphify/context-mode entfallen.
3. Ausgabekompression: RTK nur als Bash-Hook (Release-Tag + Prüfsumme, Telemetrie aus); nur ein Hook-Werkzeug auf Bash.
4. Kostenmessung: ccusage `20.1.2` mit `DO_NOT_TRACK=1`, liefert die Belege für 2 und 3.
5. Browser-Tests: Playwright (Bestand, pinnen); agent-browser entfällt.
6. Unabhängige Zweitprüfung: EGM für Spezifikationen/Drift (RECHTEMATRIX, PENTEST, Fachregeln).
Außerhalb der sechs: Design bleibt bei V4 Glass (V3 ist abgelöst); Ralph nur ad hoc im Container; Fremdskills nur als geprüfte, gepinnte Kopie (optional Vorabprüfung mit Kordant `skill inspect`).

## (c) Was zuerst isoliert getestet werden sollte und wie
Rahmen für alle: frische Wegwerf-Umgebung (Container oder `HOME=$(mktemp -d)`), Wegwerf-Klon bzw. Worktree von dienstplaner ohne Produktivgeheimnisse, `DO_NOT_TRACK=1`, Netz-Allowlist auf nötige Hosts, vorher/nachher Diff von `~/.claude`/`~/.codex` und Projektordner, Prozess- und Netzmitschnitt (Verbindungsziele protokollieren). Reihenfolge:
1. ccusage (read-only, 15 Minuten): zeigt Ausgangsbasis Tokens/Kosten je Sitzung. Abnahme: keine Netzverbindung außer dem Telemetrie-Host, wenn nicht abgeschaltet.
2. ponytail SKILL.md (Skill-only): 3 bis 5 reale Aufgaben mit und ohne; Abnahme: gleiche oder bessere Testlage (`npm run pruefung` grün), weniger Diff, Validierung/Rechteprüfung nicht weggekürzt.
3. EGM auf ein Dokument (RECHTEMATRIX.md): Abnahme: nachvollziehbare Befunde, kein Netz außer Modell.
4. Serena (stdio, Dashboard aus, Shell-Tool aus): Abnahme: Language-Server-Downloads einmalig protokolliert und freigegeben, Ergebnisse stimmen mit grep überein, kein Dateischreiben ohne Rückfrage.
5. RTK zuletzt (greift in Bash ein): Test mit absichtlich fehlschlagender `npm run pruefung:rechte`; Abnahme: Fehlermeldung vollständig sichtbar, Exit-Code unverändert, keine Auto-Freigabe von Befehlen außerhalb der eigenen Allow-Liste, `rtk gain` plausibel (gegen ccusage).
Jede Stufe mit Rückbau-Probe (Uninstall, Konfigdiff leer).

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
