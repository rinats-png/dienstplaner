# Übergabestand CENTRIC (Cloud → Lenovo), 2026-12-02 abends

Quelle: Cloud-VM (Hostname `vm`, root), Sitzung `session_01CYuuHiz7iXzfcRLcuPAuhv`. Kein Masterprompt und kein Chatverlauf in dieser Übergabe; der Verlauf bleibt in der Cloud-Sitzung.
Die nächste Aufgabe erteilt die Betreiberin/der Betreiber in einer frischen Unterhaltung. Keine Zugangsdaten enthalten. Weiterer Inhalt: `BETREIBER-AKTIONSLISTE.md` (Reihenfolge Deployment), `anlagen/`.

## 1. Repository und Commit-Stand (live per `git`/API, 2026-12-02)

Repository `https://github.com/rinats-png/dienstplaner`.

| Ref | Commit |
|---|---|
| `integration/release-v4` | `053e668a7e39b1098dd6288e0037f43930ee992a` (Merge #740, Prozess-Bereinigung) |
| `main` | `37121797bb889cd193b42de6329006723172adac` (Release-Commit v4-r1b, #688) |
| `release/rc-v4-r1f` (aktueller Kandidat S) | `429a69a140c176147940f85934a90ccdda5836a2` |
| `handover/lenovo-2026-12-02` | dieser Zweig (Merge-Stand von `integration/release-v4`) |
| Produktion laut `deploy/FREIGEGEBENE-IMAGES.md` | Bild `274bfa0baca5681f383eea334aab69875f31d5c1` (2026-11-02); tatsächlicher VPS-Stand nicht geprüft |

Arbeitsstände: Alle lokalen Zweige der Cloud-VM sind auf `origin` (0 Commits voraus), keine Stashes, keine uncommitteten oder ungetrackten Änderungen in beiden Worktrees (`/home/user/dienstplaner`, `/home/user/wt-int`). Einzige lokale Ausnahme: Zweig `work/base` (nur lokal, in `integration/release-v4` enthalten, nichts zu sichern). Nicht gesichert: Scratchpad-Dateien der VM außer den Kopien in `anlagen/`; Wegwerfklone externer Repos (Strang C, nur lesend).

## 2. PRs und CI (Stand dieser Übergabe)

| PR | Zustand | Nachweis |
|---|---|---|
| #739 Release-Kandidat `v4-r1f` → `main` (Entwurf) | offen, `blocked` (Freigabe fehlt, Autor = Inhaber, siehe Aktionsliste Schritt 7) | CI auf S `429a69a1`: **30 von 30 Checks success** (inkl. `bild-scan`) |
| #740 Prozess-Bereinigung | gemergt | lokal doku/status/verdrahtung/sammelpruefung grün; `koordination.test` H1 auf Integration ohne diese Änderung identisch rot (Cloud-VM) |
| #738, #736, #734, #733, #732 | gemergt | Dockerfile `apk upgrade`, `main` in Integration, openssl, Kalenderbombe, Archiv |
| #737, #735 | geschlossen | überholte Kandidaten r1e, r1d |
| #717 | offen | alter Kandidat r1c, überholt |
| #731, #725, #718, #707, #699, #696, #694, #729, #730 u. a. | offen, nicht gemergt | Feature-PRs (Stand 1.12. grün auf alter Basis); G2 verlangt dokumentierten Review; #725 (Modell C) ist Betreiberentscheidung |
| 44 offene PRs insgesamt (Zählung 2026-12-02 vormittags) | | Dependabot und ältere Entwürfe |

## 3. Release- und Deploymentstatus

- **Kein Bild gebaut, kein Digest, nichts ausgeliefert, nichts nach `main` gemergt.** Release-ID `v4-r1`, Basis `274bfa0b…`.
- Vorprüfung `release-pruefung.mjs` (`anlagen/vorpruefung-v4-r1e-ohne-digest.json`, für den früheren Schnitt r1e, ohne Digest): G1–G10 NO-GO erwartungsgemäß (Review-Belege G2: 457 PRs; G3 vorlagenHashes; G4 Digest; G5 Migrationsnachweis am Digest; G6 Sicherung/Restore-Probe; G7 Rückweg; G8 16 und G9 11 Annahmen; G10 Freigabedatei). Für `v4-r1f` nicht neu gerechnet (braucht Digest).
- Blocker und nächste Handlung: `BETREIBER-AKTIONSLISTE.md`. Zuerst: Autorenproblem für PRs nach `main` lösen (Schritt 7: Maschinenkonto `centric-dev-bot` oder Ruleset-Bypass), Umgebung `produktion`, Secrets, VPS-Sicherung; danach #739 mit Kopf-Pin mergen, Bild bauen, Digest scannen.

## 4. Externe Werkzeugrecherche (nur gelesen, nichts installiert)

Redigiert: `docs/acc45/V2-EXTERNE-WERKZEUGE-PRUEFUNG.md`; Rohbericht: `anlagen/strang-c-rohbericht.md` (Fehler dort: „Design v3“, richtig V4 Glass). Quellen: GitHub-Repos der Liste (Pins im Bericht), PyPI `graphifyy` = `Graphify-Labs/graphify`. Empfehlung nach isoliertem Test auf dem Lenovo: ponytail (nur SKILL.md), Serena, RTK (Bash-Hook), ccusage (`DO_NOT_TRACK=1`), EGM; ablehnen: ECC-Gesamtsystem, context-mode, ponytail-graphify, taste-skill, agent-browser, T3 Code, cloudflare/skills. Installationsstatus: **keine Installation, weder hier noch auf dem Lenovo belegt.**

## 5. Selbstgebaute Steuerung: Deaktivierung und frühere Ladepunkte

| Komponente | Früherer Ladepunkt | Zustand (belegt) |
|---|---|---|
| Lean-Delivery-Skill | `.claude/skills/centric-lean-delivery/` + Verweis in `CLAUDE.md` | verschoben nach `docs/archiv/prozess-v1/centric-lean-delivery/`, #732; `CLAUDE.md` seit #740 ohne Steuerung |
| V3-Befehl `/design-aufspielen` | `.claude/commands/design-aufspielen.md` | verschoben nach `docs/archiv/prozess-v1/design-aufspielen-V3.md`, #740; `.claude/` leer |
| `AGENTS.md` (Dateibesitz, Rollen) | `docs/acc45/AGENTS.md` | verschoben nach `docs/archiv/prozess-v1/AGENTS-acc45.md`, #740 |
| Wiederaufnahme-/Autonomiedokumente | `docs/acc45/WIEDERAUFNAHME.md`, `AUTONOMIE-ARCHITEKTUR.md` | Banner „historisch“; werden von keinem Werkzeug automatisch geladen |
| Cloud-Routine „CENTRIC – Autonome Nachtentwicklung“ | claude.ai Routinen | `list_triggers enabled=true` liefert aktuell **keine** aktive Routine; nicht gelöscht |
| Lease `koordination/lease`, `werkzeug/dauerlauf.mjs` | Remote-Zweig/Werkzeug | Lease abgelaufen (2026-11-26), Dauerlauf nie aktiviert; Werkzeuge bleiben mit Tests in der CI |
| Kordant, idea-to-app | nicht im Repo geladen | nur Recherche (Strang C), keine Skills installiert |

**Nicht aufgelöst:** `main` trägt bis zum Merge von #739 und einem Folge-Release noch das alte `CLAUDE.md` und `.claude/skills/centric-lean-delivery` (der Kandidat r1f enthält die Fassung vor #740; S ist unveränderlich). Eine neue Sitzung auf `main` würde sie laden: auf `integration/release-v4` arbeiten.

## 6. Geprüft, nicht betroffen / weiter aktiv

Cloud-VM, geprüft: keine Benutzer-`CLAUDE.md`, keine `settings*.json`, keine `commands/agents/rules`, kein Auto-Memory-Ordner für dieses Projekt, keine `.mcp.json`; Treffer in `~/.claude` auf CENTRIC/Kordant/Lease: keine (nur Schriftlizenztexte). Weiter aktiv und notwendig: Plattform-Skills (`skills/synced`: Office/PDF/Browser u. a., `session-start-hook`), eingebautes Plugin `agents-md`, Plattform-Hooks (`stop-hook-git-check.sh`, `user-prompt-submit-reply-reminder.py`), GitHub-CI, Rulesets, CODEOWNERS, Sicherungs- und Betriebsautomatisierung des Repos, wöchentlicher Lauf `lieferkette.yml`.

**Nicht prüfbar von hier (Lenovo, vom Betreiber/der lokalen Sitzung zu prüfen):** `~/.claude/CLAUDE.md`, `~/.claude/skills|commands|agents|rules`, `~/.claude/settings*.json` (Hooks), installierte Plugins inkl. Memory-Plugins (`claude plugin list`), MCP-Server (`claude mcp list`), Auto-Memory (`~/.claude/projects/*/memory/`, Einträge zu CENTRIC-Prozess), `~/.codex/`, Startparameter/Aliasse, Docker, SSH, Git-Identität. Die Bereinigung der Cloud-VM ist kein Nachweis für den Lenovo. Der VPS wurde nie angesprochen.

## 7. Nächste ausführbare Handlung

Betreiber: `BETREIBER-AKTIONSLISTE.md` ab Schritt 1 (Umgebung `produktion`, VPS-Ist-Stand lesen) und Entscheidung zu Schritt 7. Danach Merge von #739 mit Kopf-Pin `429a69a140c176147940f85934a90ccdda5836a2`. Offene Entscheidungen: Schreibrechte-Weg, Object-Storage-Kosten, G2/G8/G9-Annahmen, #725.
