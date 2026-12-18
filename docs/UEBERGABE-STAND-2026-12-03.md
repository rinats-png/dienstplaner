# CENTRIC – Übergabestand (2026-12-03)

Rein sachlicher Stand für eine neue Sitzung. Keine Zugangsdaten, keine Arbeitsanweisungen. Was gilt, steht in `CLAUDE.md` und im Gespräch.

## 1. Entwicklungsstand (GitHub `rinats-png/dienstplaner`)
| Zweig | Commit | Inhalt |
|---|---|---|
| `integration/release-v4` | `053e668` | Integrationsstand, entspricht der laufenden Produktion |
| `acc45/volle-aktivierung` | `8162a454` | Integration + Aktivierung (siehe unten), nicht ausgeliefert |
| `acc45/steuerung-archiv` | `14b50e24` | wie oben + archivierte Entwicklungssteuerung; **aktueller Arbeitsstand**, lokal ausgecheckt |
| `ccr-9d49e38c-tpomun` | `34ef0d4a` | älterer Cloud-Stand (Vorläufer von `volle-aktivierung`) |

Inhalt von `acc45/volle-aktivierung` gegenüber der Produktion:
- Alle zwölf Branchenmodule im Register auf `vorlaeufig` mit Abnahmeeintrag 2026-12-02 (`server/lib/branchenmodule.mjs`). Das ist eine technische Freigabe, **keine fachliche Abnahme**.
  Wirkung je Betrieb weiter nur mit gebuchtem Paket, eingeschaltetem Modul und (bei Wachbuch/Objektbericht) Mitbestimmungsbestätigung.
- Übernommene Feature-Zweige: Eingabemasken Industrie/Klinik/Pflege (#722, #723), Browser-Tests der Module (#694, #701), persönliche Einstellungen (#731),
  Import-Hinweise (#718), Website-Texte (#729).
- Betreiber-Anmeldemaske: erstmalige Einrichtung des Authenticators und neue Wiederherstellungscodes (`src/main.jsx`, `src/betreiber-2fa.jsx`).
- Intelligence-Steuerung sichtbar (`KI_STEUERUNG_PROZESS = "an"`); Paketliste Industrie beschreibt die aktiven Module.
- `GET /einrichten/umgebung` meldet `betriebsbereit` (Registrierung/Kontowiederherstellung erst mit funktionierendem Mailweg).
- Tests an den neuen Modulstatus angepasst (Fixture-Listen für den Zustand „geplant“); `website/build.py` Paketzustand 3.

Prüfstand: Lint 0 Fehler, Typprüfung ok, Modul-Browsertests lokal 30 bestanden. Ein vollständiger Testlauf auf `acc45/steuerung-archiv` auf dem Lenovo steht aus.
Die in einer Cloud-Sitzung (2026-12-02) auch auf `053e668` roten Dateien `inventur-install`, `inventur-konsole`, `inventur-phase2`, `import-schichtzyklus-uebernahme`,
`intelligence-*`, `import-schicht-oberflaeche` sind auf dem Lenovo grün (Node 22 und 24, Nachtrag 2026-12-03); `rst5-migrationsprobe-lauf` war ein echter Testfehler (fehlende Zeitgrenze, behoben in `9a6869da`). `koordination.test` ist archiviert.

## 2. Tatsächlicher Produktionsstand (gelesen 2026-12-03)
- VPS `srv-prod-01` (IONOS), Verzeichnis `/opt/apps/centric-dienstplanung`. Container `centric-dp-web` (healthy, seit 2026-12-02 16:05 UTC), `caddy` (healthy), `centric-staging-web` (healthy, isoliert, eigener Datenpfad).
- Läuft das lokal gebaute Bild `centric-dp:053e668` über `compose.override.yml` (`image: centric-dp:053e668`, `pull_policy: never`); `compose.yml` verweist auf den älteren Digest (274bfa0).
- `.env` enthält nur Basisvariablen (Namen: `CENTRIC_ABLAGE, CENTRIC_BASIS, CENTRIC_DATEN, CENTRIC_PFEFFER, CENTRIC_VERTRAUTE_PROXYS, IMAGE_DIGEST, NODE_ENV, PORT, VAPID_KONTAKT`). **Keine Feature-Schalter gesetzt, kein Mailweg, keine VAPID-Schlüssel.**
- `https://app.centric-dienstplanung.de/gesund` 200, `https://centric-dienstplanung.de/` 200.
- Sicherung: täglich 02:30 UTC; letzte 2026-12-03 02:30 ok (215 Dateien, mit Snapshot-ID); Wiederherstellungsprobe monatlich am 3. 04:15 (letzte bestätigte Probe 2026-11-22 ok); Acronis-Probe 2026-11-22 ok.
  Sicherungskonfiguration: `~/.config/centric-sicherung/env` (`CENTRIC_PROD_IMAGE` muss auf das laufende Bild zeigen – offen, siehe 4).
- Rückweg: Image `centric-dp:053e668` lokal vorhanden; ältere Ankerkopien (`data.vor-rc-20261011…`, `compose.yml.vor-*`) liegen im Verzeichnis. Vor jeder Umstellung frische Sicherung und Kopie von `data/`, `zustand/`, `.env`, `compose*.yml`.

## 3. GitHub-Schutz (zuletzt gelesen 2026-12-03)
- `main` (Ruleset `CENTRIC-main-protection`): PR-Pflicht, 1 Freigabe, 13 Pflicht-Checks; zusätzlich `CENTRIC-main-operator-update` (nur Administrator im Modus „Pull request“).
- `integration/release-v4`: PR-Pflicht, 0 Freigaben, dieselben 13 Pflicht-Checks. Code-Owner-Review greift bei 0 Freigaben nicht (getestet).
- Pflicht-Checks: `pruefen-a`, `pruefen-b`, `pruefen-c`, `browser-abnahme`, `abhaengigkeiten`, `geheimnisse`, `interne-pruefung`, `muster`, `bild-scan`, `caddy-vorlage`, `shellcheck`, `compose`, `skripte`.
- PR #739 (`release/rc-v4-r1f` → `main`): Entwurf, blockiert; der Zweig enthält noch alte Steuerdateien (siehe 7).

## 4. Offene Produktanforderungen
1. **Neues Design vollständig umsetzen** (verbindliche Referenz: zwei HTML-Dateien „CENTRIC – Neues Design“ hell/dunkel, je 47 Ansichten, 43 Desktop 1440×1024 und 4 Telefon 390×844; App **und** Hauptwebsite; Funktionen, Daten, Rollen, Sicherheit erhalten).
   Die Dateien liegen nicht im Repo und müssen erneut bereitgestellt werden. Aus der Auswertung: Schrift Instrument Sans; hell Grund `#D9E4E8`, Kachel `#FFFFFF`, Text `#0E1A1F`, Akzent `#017070`, Hero `#06363D`;
   dunkel Grund `#0B1418`, Kachel `#121E23`, Akzent `#3FBFBF`; Kachelradius 24 px; Kopf mit Pillen-Navigation (Heute, Planen, Entscheiden, Team, Prüfung, Verwaltung), Telefon-Tabs Heute/Plan/Anliegen/Mehr.
   Die laufende Oberfläche (Inter, sechs Bereiche, älteres V4-Glass-System unter `src/v4/`, `design/v4-glass/`) ist eine Mischung und weicht ab.
2. **Vollständige Funktionsaktivierung** auf der Produktion über `.env`-Schalter: `CENTRIC_DEMO`, `CENTRIC_SELBSTSTART`, `CENTRIC_PUBLIC_REGISTRATION` (je `true`), `CENTRIC_TEILSPEICHERUNG`, `CENTRIC_ABSCHLUSS_SEGMENTWEISE`, `CENTRIC_ABSCHLUSS_OHNE_SPERRE`,
   `CENTRIC_IMPORT_AKTIV`, `CENTRIC_SCHICHTMODELL_PFLEGE`, `CENTRIC_SCHICHTMODELL_WIRKUNG` (je `true`), `CENTRIC_HILFE_ASSISTENT=an`, `CENTRIC_KONTOWIEDERHERSTELLUNG=1`.
   Bewusst aus: `CENTRIC_DATENSCHUTZLAUF` (an = löscht Personendaten), `CENTRIC_KI_BR_PAUSE` (rechtlich nicht freigegeben), `CENTRIC_KETTE_AUS`, `CENTRIC_ERSTLEITUNG_STRENG`; im Code fest aus: Archiv endgültig entfernen, Betriebsrat-Lesesicht Vorgaben, stilles Zubuchen von Paketen beim Selbststart.
   Die neuen Schalter gehören schon in den isolierten Probestart der Migrationsprobe.
3. **Zwölf Module und vier Pakete müssen für Testbetriebe tatsächlich freischaltbar und bedienbar sein.** Pakete sind nach `server/lib/paketstand.mjs` zubuchbar bei Zustand 5 oder Pilot; im Live-Betrieb nicht belegt.
4. **Betreiberzugang:** Ersteinrichtung des zweiten Faktors in der Maske (im Code, nicht ausgeliefert); sichere Erneuerung von Betreibercode/Verwalterschlüssel und zweitem Faktor (Befehle: `docs/acc45/DIREKT-DEPLOY-2026-12-02.md`, Abschnitt 9). Offengelegte Betreiber-Zugangsdaten sind zu erneuern.
5. **Auslieferung:** nur eine dauerhafte Compose-Konfiguration (bestehendes `compose.override.yml` berücksichtigen), Sicherungskonfiguration an das laufende Bild anpassen (`CENTRIC_PROD_IMAGE`), konsistente Sicherung vor der Umstellung, Rückweg auf `053e668`.
6. **Registrierung und Kontowiederherstellung nur mit funktionierendem Mailweg als betriebsbereit ausweisen** (Anzeige im Umgebungsbericht vorhanden).

## 5. Bekannte Fehler und Restpunkte
- Live: Betreiber-Anmeldemaske verlangte einen Authenticator ohne Ersteinrichtung (Code-Korrektur vorhanden, nicht ausgeliefert).
- Textuell veraltet: Kommentare in `e2e/module-testumgebung.mjs`, `e2e/global-setup.mjs`, `e2e/branchenmodule-*.spec.mjs` sprechen noch von „geplant“; `pruefungen/hilfen/modulabnahme.mjs`, `branchenbetrieb.mjs`, `src/komponenten/ki-grundlagen.jsx` ebenso.
- Uneinheitliche Meldung beim Schreiben auf `posten` ohne Paket („nur lesbar“) vs. Modul aus („wirkt nicht“).
- Von den Playwright-Specs außer den Modul-Specs ist keine mit dem neuen Stand gelaufen (Modul-Läufe: 90 übersprungen, Grund nicht geprüft).
- Fachlich offen laut Dokumentation: u. a. Lohnexport-Fachfragen (WP16C-Q10, LOHN-A-6), Rechtsprüfung Betriebsrat/Intelligence, Messung WP-48.9 für Teilspeicherung und segmentweisen Abschluss.
  Backlog-Daten: `docs/acc45/work-packages.json`.

## 6. Betreiberaufgaben (ohne Zugangsdaten im Repo)
- Mailweg bereitstellen: SMTP (`CENTRIC_SMTP_*`) oder `RESEND_API_KEY` mit eigener Absenderadresse `CENTRIC_ABSENDER`; Push: `VAPID_PUBLIC`/`VAPID_PRIVATE`.
- Betreiber-Zugangsdaten erneuern, Authenticator einrichten.
- Design-Referenzdateien erneut auf den Lenovo legen.
- GitHub: Entscheidung zum Ruleset von `main` (derzeit 1 Freigabe); Token des Maschinenkontos `centric-dev-bot` lokal per `gh auth login` (nicht in der Cloud); Existenz der Umgebung `produktion` samt Secrets ist von der Cloud aus nicht prüfbar gewesen.
- Acronis: Plan und letzter Lauf in der IONOS-Konsole bestätigen.
- Rechtliche Freigaben für `CENTRIC_KI_BR_PAUSE`, Betriebsrat-Lesesicht, Datenschutzlauf mit Löschen.

## 7. Technische Zugänge und Betrieb
- Lenovo (WSL2 Ubuntu 24.04, Benutzer `p15`), Projekt `/home/p15/development/projects/dienstplaner`. Node 24 lokal (Image: Node 22), Docker, Playwright vorhanden. Git-Identität nicht gesetzt (Commits mit `-c user.name=… -c user.email=…`).
- GitHub: `gh` als `rinats-png` (Administrator). SSH zum VPS: Alias `centric-vps` (Benutzer `admin`, Gruppen `docker`, `sudo` mit Passwort); Docker und die App-/Caddy-Verzeichnisse sind ohne sudo bedienbar.
- Bau: `docker build --build-arg VITE_ANWENDUNG_URL=https://app.centric-dienstplanung.de --build-arg VITE_KONTAKT_MAIL=info@centric-dienstplanung.de -t centric-dp:<tag> .`
  Ohne Zugriff auf Docker Hub/Alpine-Mirror scheitert der Bau in eingeschränkten Netzen (Cloud-Proxy); auf dem Lenovo und dem VPS erwartet funktionsfähig.
- Technische Befehlssammlung (Bau, Scan, Migrationsprobe auf Datenkopie, Sicherung, Umstellung, Rückweg, Website): `docs/acc45/DIREKT-DEPLOY-2026-12-02.md` (nur Befehle).
- Betriebsdokumente: `BEREITSTELLUNG.md`, `docs/BETRIEBSHANDBUCH.md`, `docs/BETRIEB-SICHERUNG.md`, `docs/RESTORE-ANLEITUNG.md`, `docs/INCIDENT-RUNBOOK.md`.

## 8. Branch-Hinweis (alte Steuerdateien)
`origin/main`, `release/rc-v4-r1c` und `release/rc-v4-r1f` enthalten noch `.claude/skills/centric-lean-delivery/SKILL.md`, `.claude/commands/design-aufspielen.md` und eine alte `CLAUDE.md`;
insgesamt tragen 869 von 914 Remote-Branches diese Dateien. Frei davon sind `integration/release-v4`, `ccr-9d49e38c-tpomun`, `acc45/volle-aktivierung`, `acc45/steuerung-archiv`, `handover/lenovo-2026-12-02`.
Vor Checkout, Merge oder Rebase eines fremden Zweigs: `git ls-tree -r --name-only <ref> | grep -E '^\.claude/|^AGENTS\.md$'` – bei Treffern diese Dateien nicht übernehmen. Merge von `release/rc-v4-r1f` nach `main` (PR #739) würde die Dateien behalten.
