# CENTRIC – Projektbeschreibung (Stand 17.12.2026, sachlich)

## Maßgeblicher Arbeitsauftrag (seit 16.12.2026)
Bei jedem Wiederanlauf zuerst lesen: den laufenden Wiederanlaufstand (Stand und Entscheidungen) und die Aufträge im lokalen Verzeichnis `~/.local/share/centric-vertraulich/stabil/` (nicht im Repository; Unterordner `auftrag-livegang/`) (Auslieferung und Aktivierung aller freigabefähigen Funktionen; Aktivierungsfreigabe 17.12.2026). Sicherheits-, Berechtigungs-, Datenschutz-, Sicherungs- und Datenintegritätsschutz bleiben unverändert: keine Umgehung technischer Zugriffskontrollen, keine Offenlegung von Geheimnissen, keine ungesicherte Vernichtung von Daten, keine kostenpflichtigen Zusatzdienste, keine vorgetäuschte rechtliche Freigabe. Ältere Aufträge (Funktionsfreeze 14.12.2026, Stabilisierungsauftrag, Arbeitspaketregister) sind Nachweise, kein Arbeitsauftrag.

**Zweck:** Dienstplanungs-SaaS (Schichtplanung, Personaleinsatz, Abwesenheiten, Arbeitszeitprüfung nach ArbZG, Branchenmodule).
**Projektverzeichnis:** `/home/p15/development/projects/dienstplaner` (WSL2 auf dem Lenovo; weitere Worktrees `../dienstplaner-*` und `.claude/worktrees/`).
**Repository:** GitHub `rinats-png/dienstplaner` (öffentlich). `main` und `integration/release-v4` sind per Ruleset geschützt (PR-Pflicht, Pflicht-Checks, kein Force-Push).
**Zweige:** Entwicklung `stabil/paket-1216` (PR #747 nach `main`; `main` wird nach Review des PR auf diesen Stand gebracht); Releasestände `release/rel-app-3`, `rel4/kandidat-1112` (PR #745, Auslieferungsnachweis); Arbeitsbranches kurzlebig, Worker-Worktrees `../dienstplaner-e-*`.

## Architektur
- **Frontend:** React 18 + Vite (`src/`, Einstieg `src/main.jsx`, App `src/App.jsx`, Navigation `src/app/navigation.js`, Design-Tokens `src/v4/`).
- **Backend:** ein Node.js-22-Server ohne Datenbank (`server.mjs`, Handler `server/funktionen/`, Logik `server/lib/`); Dateiablage unter `CENTRIC_DATEN`, Schlüsselepoche getrennt unter `CENTRIC_ZUSTAND`.
- **Fachlogik:** Regelwerk, Planungs- und Prüfengine in `src/` und `server/lib/`; Branchenmodule `server/lib/branchenmodule.mjs` (zwölf Module), Masken `src/module/`.
- **Website:** statisch, Quelle `website/` (`python3 website/build.py`), Auslieferung über Caddy.
- **Struktur:** `pruefungen/` Vitest-Tests, `e2e/` Playwright, `werkzeug/` Hilfswerkzeuge, `deploy/` Betrieb, `docs/` Dokumentation, `design/`, `rechtliches/` Rechtstexte der Oberfläche.

## Build und Start
- `npm ci`, `npm run dev`, `npm run build` (Umgebung `VITE_ANWENDUNG_URL`, `VITE_KONTAKT_MAIL`); Server lokal `node server.mjs` (Variablen `.env.example`, `docs/BETRIEBSHANDBUCH.md`).
- Tests: `npx vitest run [Datei]`, `npm run lint`, `npm run pruefung:typen`, `npm run pruefung`; Browser: `npx playwright test <spec> --trace off`.
- Bild: `docker build --build-arg VITE_ANWENDUNG_URL=… --build-arg VITE_KONTAKT_MAIL=… -t centric-dp:<tag> .` (Node 22 Alpine). Docker ist auf dem Lenovo nicht verfügbar; Images werden auf dem VPS gebaut.
- Feature-Schalter sind Umgebungsvariablen und gelten nur bei genau `true`; Ausnahmen in `server/lib/schalter.mjs` (`NICHT_BOOLESCHE_SCHALTER`) und `docs/BETRIEBSHANDBUCH.md`; Liste `docs/acc45/RELEASE-SCHALTER.json`.

## Deployment und Produktion
- Ziel: IONOS-VPS (`centric-dienstplanung.de`, `app.centric-dienstplanung.de`), Benutzer `admin`, `/opt/apps/centric-dienstplanung` (`compose.yml`, `compose.override.yml`, `.env`, `data/`, `zustand/`), Caddy unter `/opt/proxy`. Zugang per SSH-Schlüssel über den lokalen Agenten.
- Auslieferung: Auslieferungsskript mit Digestbindung, Vorprüfung, Sicherung außer Haus (restic) samt Wiederherstellungsprobe, Rückwegsatz, Kontrollen, Rückweg; Unterlagen `docs/BETRIEBSHANDBUCH.md`, `BEREITSTELLUNG.md`, `docs/DEPLOY-AUTOMATISIERUNG.md`, `docs/INCIDENT-RUNBOOK.md`, `docs/BETRIEB-SICHERUNG.md`, `docs/RESTORE-ANLEITUNG.md`.
- **Produktion läuft:** `centric-dp:0905eb3f`, Commit `0905eb3f29766d84cd13ce0dca4e60747f11c02f`, Image-ID `sha256:e1cc4c52f35dd9ad56abff42aedbe84bbd46260f9851112c0c159bf5fb817f08`, ausgeliefert 17.12.2026 15:32 UTC. Rückweg `centric-dp:47a57c01` (`sha256:0fd75da56682d7ebd8a684166d5dafdd2b03361253b903f2f20a878cb21549a7`).
- **Nachweise der Auslieferungen:** `docs/acc45/REL-APP-4-AUSLIEFERUNG-2026-12-11.md` (Zweig `rel4/kandidat-1112`). Releaseartefakte lokal unter `~/development/scripts/centric-infrastruktur/rel-app-4-kandidat/`.

## Sicherheitsgrenzen
- Mandantentrennung, Rollen- und Rechtemodell (`RECHTEMATRIX.md`, `server/lib/rechte.mjs`, `sicht.mjs`); Autorisierung immer serverseitig. Betreiber-Zugang nur mit zweitem Faktor (TOTP); Verwalterschlüssel für `/einrichten`; `CENTRIC_PFEFFER` nie ändern.
- Der Container läuft nicht privilegiert (`user 1000:1000`, read-only, `cap_drop ALL`); `data/` und `zustand/` nie in die Sicherung zurückspielen. Produktive Daten und die Produktion nur nach Sicherung und mit Rückweg ändern.
- Keine Zugangsdaten in Repository, Logs oder Berichten. Das Repository ist öffentlich: nicht behobene Schwachstellen, vertrauliche Sicherheitsanalysen, Personen- und Vertragsdaten nur lokal (`~/.local/share/centric-vertraulich/`).
- Browser-, e2e- und Leistungsprüfungen nur isoliert (`werkzeug/isoliert.sh`: Loopback, kein externes Netz). Geschützte Pfade (`deploy/`, `Dockerfile`, `.github/workflows/`, `tor/`) nur mit ausdrücklicher Freigabe. Selbstregistrierung und Buchungen sind gesperrt; rechtlich gesperrte Funktionen bleiben aus.
- CENTRIC ist technisch eigenständig; keine gemeinsamen Komponenten oder Abhängigkeiten mit anderen Projekten.

## Fachliche Betreiberentscheidungen
`docs/acc45/ENTSCHEIDUNG-BETREIBER-*.md` (neueste Datei 2026-12-09), `docs/acc45/RESSOURCENSTEUERUNG.md` (Budgetgrenzen) sowie das lokale Beschlussregister (122 konsolidierte Beschlüsse, einschließlich späterer Korrekturen) unter `~/.local/share/centric-vertraulich/`. Frühere Arbeits- und Prozessvorgaben sind archiviert und nicht in Kraft.
