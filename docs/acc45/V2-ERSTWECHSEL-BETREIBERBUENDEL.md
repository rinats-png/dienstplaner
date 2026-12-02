# V2: Weg zum ersten V4-Testbetrieb auf IONOS – belegter Stand und gebündelte Betreiberhandlungen (2026-12-02)

Quelle der Prozessregeln: `RELEASE-PROZESS.md` (§4, §7, §11), `RUNBOOK-ERSTWECHSEL-V4R1.md` (E1–E15). Dieses Dokument führt nichts aus und
ersetzt kein Gate. „Belegt“ = am 2026-12-02 aus dem Repository oder der GitHub-Lese-API festgestellt; „nicht prüfbar“ = von hier aus nicht sichtbar.

## 1. Belegter Stand

| Punkt | Befund |
|---|---|
| Produktion | `deploy/FREIGEGEBENE-IMAGES.md`: einziges `aktiv`-Bild ist `274bfa0` (2026-11-02). V4 (neues Design, Module, Import …) war nie in Produktion. Tatsächlich laufender VPS-Stand: **nicht prüfbar** |
| `main` | `37121797` (Merge #688, 2026-11-30). Auslieferungslauf auf `main` am 2026-11-30 schlug im Gate `sicherheit/geheimnisse` fehl (gitleaks, 3 Treffer in Testmarken); behoben durch Einträge in `.gitleaksignore`, danach Gate grün |
| `integration/release-v4` | `0eb5cdc6` (2026-12-01), 106 Commits vor dem Kandidatenschnitt r1c (`cd8a8fe2`). Alle 13 Prüfjobs auf `0eb5cdc6` grün (Prüfung, Sicherheit, Lieferkette, Betrieb: Deploy-Skripte/Sicherung) |
| Kandidat r1c | PR #717 (`release/rc-v4-r1c` → `main`), Entwurf, „Nicht mergen“, `freigabeBereit:false`; `deploy.yml` auf r1c am 2026-12-01: Gates grün, Jobs `bild` und `vps` übersprungen (also **kein Bild gebaut**, nichts ausgeliefert) |
| Trockenlauf `release-kandidat.mjs` (Schnitt `0eb5cdc6`, Basis `274bfa0`, `v4-r1`) | Exit 0, `unterlagen-erzeugt`, 1959 Dateien, 82 kritische; G8: 16 und G9: 11 Annahmen-Kandidaten; keine nicht bewertbaren Gründe. Erzeugte Unterlagen liegen nur lokal im Scratchpad dieser Sitzung (nicht im Repo) und sind jederzeit mit demselben Aufruf reproduzierbar |
| Offene PRs | 40 (u. a. #731, #730, #729, #727, #725, #723, #722, #718, #717, #707, #701, #699, #696, #694; Dependabot; ältere Entwürfe). Keiner davon ist als Deployment-Blocker belegt; Zuordnung der inhaltlich deploymentrelevanten in Abschnitt 4 |
| Von hier nicht prüfbar | GitHub-Umgebung `produktion`, Secrets/Variablen (`STAGING_GATE_AKTIV`, `DEPLOY_*`), Rulesets im Detail, VPS (Plattenplatz, Sicherung ≤ 26 h, Restore-Probe), IONOS-Zugang |

## 2. Empfehlung Zielstand

Neuen Schnitt S aus `integration/release-v4` (Kopf bei Schnitt, derzeit `0eb5cdc6`, CI grün) statt r1c nehmen: r1c ist 106 Commits
älter, ein neuer Schnitt kostet einen Werkzeugaufruf und einen CI-Lauf. Release-ID bleibt `v4-r1` (E1), Basis `274bfa0baca5681f383eea334aab69875f31d5c1`.
Erstwechsel-Fenster: bis 2026-12-31 UTC (E9). Alternative: r1c unverändert weiterverfolgen (schneller startklar, aber ohne die Änderungen des 1.12.).

## 3. Einordnung (A Blocker · B nach Deployment im Testbetrieb behebbar · C/D/E zurück ins Audit)

- **A, Blocker (nur Betreiber auflösbar):** siehe Abschnitt 5, Nr. 1–9. Kein Codeblocker bekannt (CI grün, Gitleaks behoben).
- **B:** offene Paket-/Befundannahmen G8 (16) / G9 (11) laut §11 über `akzeptiertePakete`/`akzeptierteBefunde`, die sieben Sicherheits-/Datenbefunde nur einzeln begründet.
- **C–E:** unfertige Module, UI-Befunde (z. B. M-UI-4 in #722/#723), Dependabot-Stau, technische Schulden: Gegenstand des Produktaudits, kein Blocker.

## 4. Inhaltlich deploymentnahe offene PRs (vor dem Schnitt entscheiden, nicht abwarten)

#731 (Startansicht/Bewegung), #730/#729 (Website-Auslieferung, nicht App), #725 (Modell C: autonome Auslieferung nur Vorveröffentlichung),
#727/#699 (Modulstatus/G3-Sollwerte), #718 (Import-Hinweise), #722/#723 (Branchenmodul-Masken). Je PR: Review/CI grün → vor Schnitt in `integration/release-v4`
mergen oder bewusst im nächsten Release lassen. Nicht einzeln geprüft in dieser Sitzung.

## 5. Gebündelte Betreiberhandlungen (Reihenfolge nach `RELEASE-PROZESS.md` §4; nur der Betreiber, nichts davon wurde ausgeführt)

1. Entscheiden: neuer Schnitt `v4-r1` aus `0eb5cdc6`-oder-neuer (Empfehlung) oder r1c.
2. Schnitt erzeugen und Entwurfs-PR öffnen: `node werkzeug/release-kandidat.mjs --kandidat <sha> --basis 274bfa0baca5681f383eea334aab69875f31d5c1 --release-id v4-r1 --ausgabe <Verz. außerhalb des Repos> --anlegen --ausfuehren` (nur auf ausdrücklichen Betreiberauftrag; vorher genau eine `remote.origin.url`, `gh repo set-default`).
3. GitHub: Umgebung `produktion` mit Pflicht-Prüfer; Secrets `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS`; Variable `STAGING_GATE_AKTIV` (Runner-Staging für den Migrationsnachweis, E6/E7). Schreib-Deploy-Key entfernen/ersetzen (B-4/O-5).
4. VPS: `deploy.sh`, `deploy-smoke.mjs`, `deploy-abgleich.mjs`, Forced-Command-Zeile, `CENTRIC_VERTRAUTE_PROXYS` setzen (`docs/DEPLOY-AUTOMATISIERUNG.md`).
5. VPS: Sicherung außer Haus jünger als 26 h und Restore-Probe jünger als 35 Tage nachweisen; vor dem ersten Wechsel Probe K0–K11; Nachweisdateien unter `docs/acc45/releases/v4-r1/nachweise/` (G6).
6. G8/G9-Annahmen je Eintrag begründen; Freigabedatei `docs/acc45/releases/v4-r1.freigabe.json` aus der Vorlage füllen (Digest, Rückweg `r0`, Datum, Freigebender), per PR mit Code-Owner-Freigabe (E14, Vier-Augen).
7. Release-PR nach `main` mergen (Betreiber); danach „Auslieferung“ mit `bauen=true` auslösen (Bild nach GHCR), Digest in `deploy/FREIGEGEBENE-IMAGES.md` (Listen-PR).
8. Endprüfung `release-pruefung.mjs` auf `main`-HEAD (Exit 0), dann „Auslieferung“ mit `ausliefern=true`, `digest=sha256:…`, zuerst `trocken=true`, dann echt; Freigabe in der Umgebung `produktion`.
9. Smoke von außen, Live-Abnahme innerhalb 60 min, 24 h Beobachtung; Rückweg R0 (`deploy/abschalten.sh`) bei Fehler.

Sobald 1–8 vorliegen und der Betreiber den konkreten Digest freigibt, kann die Auslieferung ohne weitere Konzeptphase laufen. Synthetische Testdaten für den
anschließenden Audit: vorhandene Werkzeuge `werkzeug/pilot-seeds.mjs`, `e2e/planer-seed.mjs`, Playwright-Konfiguration `playwright.echtserver.config.mjs`.

## 6. Lenovo (Strang D)

Von dieser Cloud-Sitzung aus nicht erreichbar (kein Rechner angebunden, keine IONOS-/SSH-Verbindung, kein Docker-Daemon geprüft). Auf dem Lenovo zu erledigen:
`git config user.name/user.email` (Git-Identität), `docker version` und WSL2-Integration (Docker Desktop oder Docker in WSL), SSH-Schlüssel
(`ssh-keygen -t ed25519`, öffentlichen Teil beim Betreiber der Umgebung `produktion` bzw. in `authorized_keys` mit Forced Command hinterlegen). Keine
Zugangsdaten in dieses Repository.
