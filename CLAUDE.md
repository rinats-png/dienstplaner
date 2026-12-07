# CENTRIC – Projektinformationen

Dienstplanungs-SaaS (Schichtplanung, Personaleinsatz, Abwesenheiten, Arbeitszeitprüfung nach ArbZG, Branchenmodule). Diese Datei enthält nur sachliche
Projektinformationen. Aufträge kommen im Gespräch; der laufende Betreiberauftrag liegt in `docs/CENTRIC-AUFTRAG.md`, der Arbeitsstand in `docs/CENTRIC-STAND.md`.

## Architektur
- **Frontend:** React 18 + Vite (`src/`, Einstieg `src/main.jsx`, App `src/App.jsx`). Navigation in `src/app/navigation.js`. Design-Tokens in `src/v4/`.
- **Backend:** ein Node.js-22-Server ohne Datenbank (`server.mjs`, Handler in `server/funktionen/`, Logik in `server/lib/`). Ablage als Dateien unter `CENTRIC_DATEN`
  (Räume, Konten, Sitzungen); Schlüsselepoche getrennt unter `CENTRIC_ZUSTAND`.
- **Fachlogik:** Regelwerk und Planungs-/Prüfengine in `src/` und `server/lib/` (Arbeitszeit, Ruhezeiten, Qualifikationen, Planer, Intelligence).
- **Branchenmodule:** `server/lib/branchenmodule.mjs` (zwölf Module in vier Paketen), Masken in `src/module/`.
- **Website:** statisch, Quelle `website/` (`python3 website/build.py`), Auslieferung über Caddy.
- **Betrieb:** Docker-Image (`Dockerfile`, Node 22 Alpine, Basis per Digest), `deploy/compose.yml`, Caddy als Reverse Proxy, Ziel IONOS-VPS
  (`centric-dienstplanung.de`, `app.centric-dienstplanung.de`). Sicherung mit restic (`deploy/sicherung/`).

## Struktur
`src/` Oberfläche · `server/` Server · `pruefungen/` Vitest-Tests und Prüfskripte · `e2e/` Playwright · `werkzeug/` Hilfswerkzeuge · `deploy/` Betrieb und Skripte ·
`docs/` Fach- und Betriebsdokumentation · `design/` Designreferenzen · `website/` Hauptwebsite · `rechtliches/` Rechtstexte der Oberfläche.

## Befehle
- Entwicklung: `npm ci`, `npm run dev`, `npm run build` (Umgebung: `VITE_ANWENDUNG_URL`, `VITE_KONTAKT_MAIL`).
- Tests: `npx vitest run [Datei]` (Einzeltest), `npm run lint`, `npm run pruefung:typen`, `npm run pruefung` (Sammelprüfung), `npx playwright test <spec> --trace off` (Browser, Chromium).
- Server lokal: `node server.mjs` (Umgebungsvariablen siehe `.env.example` und `docs/BETRIEBSHANDBUCH.md`).
- Bild bauen: `docker build --build-arg VITE_ANWENDUNG_URL=… --build-arg VITE_KONTAKT_MAIL=… -t centric-dp:<tag> .`
- Node 22 ist die Laufzeit des Bildes; lokal getestet auch mit Node 24.

## Technische Besonderheiten
- Feature-Schalter sind Umgebungsvariablen und gelten nur bei genau `true`. Ausnahmen mit anderer Werteform (z. B. `CENTRIC_HILFE_ASSISTENT` = `aus|suche|an`,
  `CENTRIC_KONTOWIEDERHERSTELLUNG` = `1`, `CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE` = Liste `<raum>/<betrieb>=JJJJ-MM-01`) stehen vollständig in
  `NICHT_BOOLESCHE_SCHALTER` (`server/lib/schalter.mjs`) und im Betriebshandbuch („Schalter mit anderer Werteform“), gepinnt durch `pruefungen/w71-schalter-ausnahmen.test.js`.
  Zentral: `server/lib/schalter.mjs`; Liste und Klassen: `docs/acc45/RELEASE-SCHALTER.json`.
- Der Container läuft nicht privilegiert (`user 1000:1000`, read-only, `cap_drop ALL`); Daten `./data`, Zustand `./zustand` (nie in die Sicherung zurückspielen).
- Der Server liest Schalter bei jeder Anfrage, nicht beim Start; Änderungen an der `.env` brauchen eine Neuerzeugung des Containers.
- Viele Tests pinnen Zeilen-/Hashstände von UI-Dateien (`pruefungen/v4-3b-*.test.js`); Änderungen an `src/main.jsx` und `src/betreiber-2fa.jsx` ziehen diese Pins nach.
- `inventur-*` und `import-schicht*` schlugen in einer Cloud-Umgebung unabhängig von Änderungen fehl; auf dem Lenovo (WSL2) laufen sie grün.
- `intelligence-*`: Unter Last rissen die Vorgabefristen der Testhilfen (250 ms je Stufe, echte Uhr). Seit W48 gelten 5000/20000 ms;
  Tests, die eine Zeitüberschreitung prüfen, setzen ihre Fristen selbst. Unter Last grün: 88 Dateien, `--maxWorkers=2`, neben einer
  zweiten Vitest-Gruppe auf WSL2.

## Sicherheit
- Mandantentrennung, Rollen- und Rechtemodell (`RECHTEMATRIX.md`, `server/lib/rechte.mjs`, `sicht.mjs`); Autorisierung immer serverseitig.
- Betreiber-Zugang nur mit zweitem Faktor (TOTP); Verwalterschlüssel für `/einrichten`; Pfeffer `CENTRIC_PFEFFER` nie ändern (alle Codes hängen daran).
- Datenschutz: Löschlauf, Aufbewahrung, Auskunft (`docs/legal/`, `SICHERHEIT.md`). Testbetrieb nur mit synthetischen Daten. Keine Zugangsdaten in Repo, Logs oder Berichten.
- Produktive Daten und die Produktion nur nach Sicherung und mit Rückweg ändern.
- Strikte Projekttrennung: CENTRIC ist technisch und organisatorisch eigenständig. Nichts aus Kordant, Shotloom, Idea-to-App oder eigenen
  projektübergreifenden Skills und Agentenframeworks übernehmen (keine Komponenten, Prompts, Hooks, MCP-Konfigurationen, Orchestrierungslogik);
  keine gemeinsamen Abhängigkeiten oder Laufzeitkomponenten. Werkzeugstrategie: `docs/acc45/WERKZEUG-ROADMAP.md`.

## Betrieb
- VPS: Benutzer `admin`, Verzeichnis `/opt/apps/centric-dienstplanung` (`compose.yml`, `compose.override.yml`, `.env`, `data/`, `zustand/`), Caddy unter `/opt/proxy`.
- Sicherung außer Haus täglich 02:30 UTC, Wiederherstellungsprobe monatlich (`docs/BETRIEB-SICHERUNG.md`, `docs/RESTORE-ANLEITUNG.md`).
- Weitere Unterlagen: `BEREITSTELLUNG.md`, `docs/BETRIEBSHANDBUCH.md`, `docs/INCIDENT-RUNBOOK.md`, `docs/DEPLOY-AUTOMATISIERUNG.md`.
- GitHub-Repository `rinats-png/dienstplaner`; `main` und `integration/release-v4` sind per Ruleset geschützt (PR-Pflicht, Pflicht-Checks, kein Force-Push).

## Berichtsstrategie (Betreiber 05.12.2026, ersetzt alle älteren Berichtsvorgaben)
- **Berichtspause** bis zum Kontingentreset Di 08.12.2026 13:00 MEZ; danach einmalig ein vollständiger Zusammenfassungsbericht über die Pause (bzw. nach kontrolliertem Wiederanlauf).
- **Danach dauerhaft:** 07:00 Morgenbericht (Nacht), 19:00 Abendbericht (Tag), `docs/berichte/<Datum>/HHMM-*.md`, separat committet. Keine weiteren regulären Zwischenberichte; je Termin genau eine Erinnerung, nie doppelt.
- **Sofort melden (auch in der Pause):** dringende Sicherheitsbefunde, Produktionsstörungen, Datenintegritätsprobleme, zwingende Betreiberhandlungen, blockierende Betreiberentscheidungen, verlässlich erkennbare Annäherung an die Kontingentgrenze; Meldungen zu E-8 (Zugang, Deployment, Live-Abnahme). Nicht dringende Entscheidungen sammeln. Fehlende Rückmeldung ist keine Zustimmung.
- **Pflichtinhalt jedes Berichts:** 1. dringende Meldungen und offene Betreiberhandlungen; 2. Gesamt-, Funktions-, Design-, Produktions- und Abnahmestand; 3. alle abgeschlossenen, begonnenen und laufenden Pakete; 4. Architektur- und technische Änderungen; 5. Sicherheitsbefunde, Opus-Reviews, Korrekturen, Restrisiken; 6. Tests (bestanden/fehlgeschlagen/übersprungen/erwartet fehlschlagend/ausstehend); 7. Integrationen, Commits, Deployments, Produktion; 8. Kontingent, Token, API-Kosten, Restkontingent (soweit messbar); 9. Arbeitszeit, Auslastung, Parallelität, Leerlauf mit Ursache; 10. alle neuen und offenen Betreiberentscheidungen; 11. offene persönliche Betreiberhandlungen; 12. Prognoseänderungen; 13. Planung der nächsten 12 Stunden. Eigenständig verständlich.
- **Offene Entscheidungen** erscheinen in jedem Bericht bis zur Entscheidung: Kennung (unverändert), Erstvorlage, Frage, Hintergrund/Auswirkung, Optionen, begründete Empfehlung, Aufwand, Abhängigkeiten, Folgen des Ausstehens, Dringlichkeit; neu und alt getrennt; Beantwortete mit Umsetzungsstatus separat. Dringende Meldungen stehen zusätzlich im nächsten Bericht, ungeklärte in jedem weiteren.
- **Prognosen** wöchentlich im Montagmorgenbericht, außerplanmäßig bei wesentlicher Änderung. Delta-Prinzip nur gegen Wiederholung unveränderter Technik, nie zulasten von Ergebnissen, Risiken, Entscheidungen oder Betreiberhandlungen.
- In der Pause weiter kompakt pflegen: Arbeitsstand, Zweige/Worktrees, Pakete, Tests, Befunde, Entscheidungen, Wiederanlaufstand. Keine Kennzahlenläufe nur für Berichte, keine künstliche Beschäftigung; keine feste Verbrauchsdrosselung (seit 07.12.2026, siehe unten).

## Entwicklungsbetrieb und Ressourcen (Betreiber 07.12.2026, ersetzt frühere Drosselungs- und Pausenvorgaben)
- Regulärer Betrieb ohne feste Verbrauchsdrosselung und ohne Warten auf E-8 oder den Wochenreset. Keine feste Worker- oder Reviewerzahl (Betreiber 07.12.2026): Parallelität dynamisch nach tatsächlichen Ressourcen, Testlast, Aufgabenabhängigkeiten, Produktivität und genehmigten Kontingenten. Ziel ist sinnvoller Durchsatz, keine künstliche Beschäftigung.
- Sonnet regulär, Opus für anspruchsvolle und sicherheitskritische Reviews. Kontextsparend arbeiten (`docs/acc45/WERKZEUGE-2026-12-03.md`); Graphify vor Wirkungsanalysen mit `werkzeug/graph-neu.sh` bauen; nur bei „VERWENDBAR“ (Exit 0) als Grundlage nutzen.
- Ressourcenreihenfolge: 1. Abonnement, 2. vorhandenes Zusatzguthaben (Extra Usage, 100 USD laut Betreiber), 3. API-Guthaben nach den Sicherheits- und Budgetbedingungen. Keine Käufe, keine automatische Aufladung, keine Ausgaben über vorhandene Guthaben hinaus.
- Die Berichtspause bis Di 08.12.2026 13:00 MEZ und alle Freigabegrenzen bleiben.

## Kontingenterschöpfung und Wiederanlauf („CENTRIC WAKE UP“)
- **Laufend:** Der Abschnitt „Wiederanlaufstand“ in `docs/CENTRIC-STAND.md` wird bei jeder Integration und jedem Bericht aktuell gehalten, nicht erst kurz vor dem Limit. Er nennt:
  - geprüften Stand und Produktionsstand;
  - Worker mit Worktree und Zweig;
  - Offenes und ausstehende Prüfungen;
  - Betreiberentscheidungen;
  - nächste Schritte;
  - API-Status;
  - Berichtsaufträge.

  Worker committen und pushen ihren Zweig nach jedem Teilschritt, damit ein abrupter Abbruch nichts verliert.
- **Bei nahender Erschöpfung aller verfügbaren Stufen** (`centric-kontingent status`/Statuszeile):
  - keine neuen großen Pakete beginnen;
  - Worker an einen konsistenten Zwischenstand bringen, also committen, pushen und als „unvollständig“ markieren;
  - den Wiederanlaufstand aktualisieren;
  - nichts ungeprüft integrieren oder ausliefern.
- **Bei Erschöpfung aller verfügbaren Stufen:** kontrollierte Pause.
  - Keine Aufladung, keine Budgetüberschreitung, kein Modell- oder Anbieterwechsel, keine Wiederholungsschleifen.
  - Die API-Überbrückung gilt nur nach den bestehenden Freigaberegeln (`docs/acc45/RESSOURCENSTEUERUNG.md`).
  - Produktion und Betriebsinfrastruktur bleiben unverändert.
- **Startsignal „CENTRIC WAKE UP“** (in laufender oder neuer Sitzung):
  1. Diese Datei und den Wiederanlaufstand lesen, dazu `docs/CENTRIC-AUFTRAG.md` und die neueste `docs/acc45/ENTSCHEIDUNG-BETREIBER-*.md`.
  2. Den tatsächlichen Stand prüfen: `git fetch`, `git status`, `git worktree list`, `git log origin/acc45/steuerung-archiv -1`.
  3. Unterbrochenes erkennen:
     - Worktrees der aktiven Worker auf uncommittete Änderungen prüfen (`git -C <wt> status --short`);
     - hängende Prozesse suchen (`pgrep -af "vitest|node server"`);
     - `.git/index.lock` prüfen.
  4. Unfertiges sichern: in einem eigenen WIP-Commit auf dem Worker-Zweig, nie auf `acc45`. Dann prüfen, nichts verwerfen.
  5. Die API-Überbrückung beenden, falls aktiv (`centric-kontingent status`, Modus zurück auf `abo`).
  6. Workerzahl dynamisch (siehe „Entwicklungsbetrieb und Ressourcen“). Einen Zweig nimmt erst wieder jemand auf, wenn sicher ist, dass kein alter Agent mehr schreibt (`ListAgents`).
  7. Offene Reviews und Tests gezielt fortsetzen, also nur die Betroffenen, und vor jeder Integration einen Volllauf machen.
  8. Arbeit nach den Prioritäten der neuesten Betreiberentscheidung aufnehmen.
  9. Berichtserinnerungen mit `CronList` prüfen; nur Fehlende anlegen, nie doppelt.
  10. Einen kurzen Wiederanlaufbericht nach `docs/berichte/<Datum>/HHMM-WIEDERANLAUF.md` schreiben, separat committen.
- **Lokale Erinnerung:** `centric-kontingent` speichert die Rücksetzzeiten (`resets_at`) aus der Statuszeile. Eine Erinnerung ohne Claude-Sitzung ist per Benutzer-crontab möglich, aber nicht eingerichtet; dafür braucht es eine Freigabe. Sie ruft kein Modell auf.
