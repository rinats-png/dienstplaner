# Übergabe Cloud → Lenovo (Stand 2026-12-02, aktualisiert nach #738/Schnitt v4-r1f)

> **Aktualisierung:** #738 ist gemergt (Integration `429a69a1`). Aktueller Kandidat: `release/rc-v4-r1f`, S = `429a69a140c176147940f85934a90ccdda5836a2`, Entwurfs-PR #739; #737 geschlossen. Reihenfolge der Betreiberhandlungen: `BETREIBER-AKTIONSLISTE.md`. Cloud-Sitzung arbeitet vorübergehend weiter (Betreiberauftrag Übergangsphase). Die Tabellen unten zeigen den Stand vom Vormittag (r1e/#738 offen) und sind insoweit überholt.


Quelle: Cloud-Sitzung `session_01CYuuHiz7iXzfcRLcuPAuhv` („Centric Neuentwicklung“, Gesprächsverlauf bleibt dort lesbar). Diese Sitzung arbeitet nach dieser Übergabe
nicht mehr schreibend. Wiederaufnahme lokal: `claude --teleport session_01CYuuHiz7iXzfcRLcuPAuhv` (bzw. `/teleport`), danach diese Datei lesen.
Aktive Steuerung: `CLAUDE.md` (Strategie V2). Keine Zugangsdaten in dieser Übergabe.

## 1. Gesicherter Stand (alles auf GitHub)

Nicht gepushte Änderungen: **keine**. Alle lokalen Zweige der Cloud-VM stehen auf `origin` (geprüft); `work/base` (nur lokal) ist in `integration/release-v4` enthalten.
Der Cloud-Checkout stand auf dem alten Zweig `acc45/sicherheit/si-p6` (bereits integriert, #111). Nicht gesichert und nicht nötig: Wegwerfklone externer Repos
(Strang C, nur lesend; Pins im Bericht) und das Scratchpad der VM (Inhalt hier unter `anlagen/`).

| Ref | SHA | Bedeutung |
|---|---|---|
| `integration/release-v4` | `5e6229609468ed8fdcbf77d4b61e357d5c13ac2d` | Kopf, enthält `main` (#736, Baum unverändert) |
| `main` | `37121797…` | Release-Commit v4-r1b (#688), 2026-11-30 |
| `release/rc-v4-r1e` | `5e6229609468…` | aktueller Release-Kandidat (Schnitt S), PR #737 (Entwurf) |
| `acc45/bildscan-apk-upgrade` | `44e0d5dc…` | PR #738 (Dockerfile `apk upgrade --no-cache`) |
| `handover/lenovo-2026-12-02` | dieser Zweig | Übergabe |

## 2. Pull Requests (Stand dieser Übergabe, live per API)

| PR | Zustand | Inhalt / nächster Schritt |
|---|---|---|
| #738 | offen, CI zuletzt 27 Jobs, 18 grün, 9 liefen noch; `bild-scan` grün | **Betreiberfreigabe nötig** (CODEOWNERS `/Dockerfile`). Behebt `bild-scan` HIGH busybox CVE-2026-140044 (davor #734: openssl CVE-2026-107494) |
| #737 | offen, Entwurf, `blocked` | Release-Kandidat `v4-r1e` nach `main`. `bild-scan` auf S rot (Ursache busybox, Fix #738) ⇒ **nach #738 neuer Schnitt `v4-r1f` nötig** (S ist unveränderlich). Außerdem Autorenproblem, siehe §4 |
| #717 | offen | alter Kandidat r1c (`cd8a8fe2`), überholt, bei Bedarf schließen |
| #735 | geschlossen | `v4-r1d`, konfliktbehaftet (main kein Vorfahr), überholt durch #736/#737 |
| #736 | gemergt | `main` tree-neutral in Integration (Vorbild #386) |
| #732 | gemergt | Archiv der alten Prozesssteuerung, neue `CLAUDE.md`, Strang-C-Bericht |
| #733 | gemergt | Tests: Kalenderbombe (Intelligence-Planer) behoben |
| #734 | gemergt | Dockerfile openssl-Anhebung |
| #731, #725, #718, #707, #699, #696, #694, #729, #730 | offen, zuletzt 27 grüne Checks (Stand 1.12., alte Basis) | nicht gemergt: G2 verlangt dokumentierten Review je PR; #725 (Modell C, Auslieferungskontrolle) ist Betreiberentscheidung |
| #111 / #113 / #100 / #110 | gemergt | SI-P6, SI-P7, WP-28b/2, WP-28c |
| 44 offene PRs gesamt (Zählung 2026-12-02) | | Dependabot und ältere Entwürfe; keiner als Deployment-Blocker belegt |

## 3. Release-Kandidat und Digest

- Release-ID bleibt `v4-r1` (Freigabedatei `docs/acc45/releases/v4-r1.freigabe.json`), Basis `274bfa0baca5681f383eea334aab69875f31d5c1`. Zweigname trägt Suffix (r1d, r1e …), weil die Namen vergeben sind.
- Aktueller Schnitt `5e6229609468` (r1e) ist wegen `bild-scan` **nicht verwendbar**; neuer Schnitt erst nach Merge von #738.
- **Image-Digest: existiert nicht.** Kein Bild gebaut, nichts ausgeliefert, nichts gemergt nach `main`. Produktion laut `deploy/FREIGEGEBENE-IMAGES.md`: `274bfa0` (2026-11-02), tatsächlicher VPS-Stand nicht geprüft.
- Schnitt-Weg (`werkzeug/release-kandidat.mjs --anlegen --ausfuehren`) bricht in der Cloud-VM fail-closed ab (`gh pr list` per GraphQL gesperrt). Dort wurde dasselbe per Git (`push --force-with-lease=refs/heads/release/rc-<id>:`) und REST (Entwurfs-PR) getan. Auf dem Lenovo funktioniert das Werkzeug direkt.
- Vorprüfung `release-pruefung.mjs` auf `5e622960` (ohne Digest): **lief durch (22 min, Exit 1, NO-GO), kein Stillstand.** Ergebnis `anlagen/vorpruefung-v4-r1e-ohne-digest.json`. Laufzeit lang wegen über 600 PRs über die API.
  G1 NO-GO (damals Checks noch laufend), G2 NO-GO (457 PRs ohne Review-Beleg, 151 Commits ohne PR), G3 (keine vorlagenHashes), G4 (Digest/Bildangaben fehlen), G5 (Migrationsnachweis am Digest fehlt), G6 (Sicherung, Restore-Probe, Widerrufbuch-Probe fehlen), G7 (Rückweg fehlt), G8 (16) und G9 (11) Annahmen offen, G10 (Freigabedatei fehlt).
- Trockenlauf-Unterlagen (Freigabe-Vorlage, G2-Belege, G8/G9-Listen) in `anlagen/` (für S `5e622960`; nach neuem Schnitt neu erzeugen: gleicher Aufruf).

## 4. Tatsächliche Deployment-Blocker

1. **#738 nicht gemergt** (Betreiberfreigabe) ⇒ danach neuer Schnitt `v4-r1f` und CI auf S (~40 min, GitHub-Queue langsam).
2. **Release-PR nach `main` nicht freigebbar:** Autor = `rinats-png` = Inhaber (in der Cloud-Umgebung ist `gh` als `rinats-png` angemeldet); `CENTRIC-main-protection` verlangt 1 Freigabe, Code-Owner, letzte-Push-Freigabe, keine Bypass-Akteure. #688 kam vom Maschinenkonto `centric-dev-bot`. Optionen: (a) PR als `centric-dev-bot` stellen (empfohlen), (b) Ruleset kurz lockern, (c) Token über `request_credential`.
3. Bild bauen: nur Inhaber über Workflow „Auslieferung“ (`bauen=true`), danach Digest in `deploy/FREIGEGEBENE-IMAGES.md` (Listen-PR).
4. Betreiberseitig (von der Cloud nicht prüfbar): GitHub-Umgebung `produktion` mit Pflicht-Prüfer, Secrets `DEPLOY_HOST/USER/SSH_KEY/KNOWN_HOSTS`, Variable `STAGING_GATE_AKTIV` (Runner-Staging für G5/E6/E7), Forced-Command-Skripte und `CENTRIC_VERTRAUTE_PROXYS` auf dem VPS, Schreib-Deploy-Key ersetzen.
5. VPS-Nachweise: Sicherung außer Haus ≤ 26 h, Restore-Probe ≤ 35 Tage, Probe K0–K11, Widerrufbuch-Probe/Ausnahme (G6, E-Bedingungen).
6. G2/G8/G9: Betreiber bestätigt Reviews (`reviewBestaetigt`), nimmt Pakete/Befunde einzeln an (`akzeptiertePakete`, `akzeptierteBefunde`); die sieben Sicherheits-/Datenbefunde je mit eigenem Grund (RELEASE-PROZESS §11).
7. Fenster Erstwechsel: bis 2026-12-31 UTC (E9).
Gelöst: gitleaks-Befund (`.gitleaksignore`), Kalenderbombe (#733), openssl (#734). SI-P6 B1 ist auf der Integration behoben (für synthetischen Testbetrieb ohnehin ohne Wirkung).
Weiterführend: `docs/acc45/V2-ERSTWECHSEL-BETREIBERBUENDEL.md` (Reihenfolge der Betreiberhandlungen, §5), `RELEASE-PROZESS.md` §4, §11, `RUNBOOK-ERSTWECHSEL-V4R1.md`.

## 5. Offene Betreiberentscheidungen

- #738 freigeben und mergen.
- Weg für den Release-PR nach `main` (a/b/c in §4 Nr. 2).
- Schnitt: neuer `v4-r1f` aus Integration nach #738 (Empfehlung) – r1c/r1e nicht verwenden.
- #725 (Modell C, autonome Auslieferung nur Vorveröffentlichung): ja/nein.
- G8/G9-Annahmen (16/11) und die sieben Einzelannahmen, G2-Sammelbestätigung.
- Übernahme externer Werkzeuge (Strang C), nach isoliertem Test.
- Ersatzregel für die frühere Grenze von drei Schreibern (messbasiert): Entwurf noch nicht geschrieben.

## 6. Offene Aufgaben (nicht begonnen)

- Produktaudit nach dem Testdeployment (Rollen, Browser, Mobile, PWA, Sicherheit); Werkzeuge vorhanden: `werkzeug/pilot-seeds.mjs`, `e2e/planer-seed.mjs`, `playwright.echtserver.config.mjs`.
- Verifizierter Backlog aus dem Audit; historische Pakete (`docs/acc45/work-packages.json`) gegen das Produkt prüfen.
- Strang D (Lenovo): Git-Identität, Docker/WSL2, SSH-Schlüssel einrichten (keine Schlüssel ins Repo). Strang B-Rest: lokale Config prüfen (`~/.claude`, `~/.codex`, Hooks, Plugins, MCP-Server).
- SI-P6-Review-Befunde B2–B4 (Raumlöschen-Teilfall, Fenster, `mitglied:`-Zählung) nicht erneut geprüft (Echtbetrieb-relevant, nicht Testbetrieb).
- Cloud-Routine „Autonome Nachtentwicklung“ (`trig_0144efYeRu3BMqUGbXuGTDRB`) ist ausgeschaltet, nicht gelöscht.

## 7. Strang C (externe Werkzeuge), vollständig gesichert

- Redigierter Bericht (bereits auf Integration, #732): `docs/acc45/V2-EXTERNE-WERKZEUGE-PRUEFUNG.md`.
- Unveränderter Rohbericht des Agenten: `anlagen/strang-c-rohbericht.md` (enthält den Fehler „Design v3“; richtig ist V4 Glass).
- Kurzfassung: übernehmen nach Test: ponytail (nur `SKILL.md`), Serena, RTK (nur Bash-Hook), ccusage (`DO_NOT_TRACK=1`), EGM, Playwright (Bestand). Ablehnen: ECC-Gesamtsystem, context-mode, ponytail-graphify, taste-skill, agent-browser, T3 Code, cloudflare/skills. Beobachten: Graphify (`graphifyy` = `Graphify-Labs/graphify`), Hallmark, modern-web-guidance, vercel skills, Kordant, idea-to-app, Ralph (nur offizielles Plugin, Sandbox). Nichts installiert oder ausgeführt.

## 8. Laufende Prozesse zum Übergabezeitpunkt

Keine Agenten, keine Hintergrund-Jobs von dieser Sitzung (Vorprüfung beendet, Exit 1). Es wurden keine Cron-Routinen oder Trigger angelegt.
