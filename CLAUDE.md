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
- **Bei nahender Erschöpfung** (`centric-kontingent status`/Statuszeile):
  - keine neuen großen Pakete beginnen;
  - Worker an einen konsistenten Zwischenstand bringen, also committen, pushen und als „unvollständig“ markieren;
  - den Wiederanlaufstand aktualisieren;
  - nichts ungeprüft integrieren oder ausliefern.
- **Bei Erschöpfung:** kontrollierte Pause.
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
  6. Höchstens 2 Worker. Einen Zweig nimmt erst wieder jemand auf, wenn sicher ist, dass kein alter Agent mehr schreibt (`ListAgents`).
  7. Offene Reviews und Tests gezielt fortsetzen, also nur die Betroffenen, und vor jeder Integration einen Volllauf machen.
  8. Arbeit nach den Prioritäten der neuesten Betreiberentscheidung aufnehmen.
  9. Berichtserinnerungen mit `CronList` prüfen; nur Fehlende anlegen, nie doppelt.
  10. Einen kurzen Wiederanlaufbericht nach `docs/berichte/<Datum>/HHMM-WIEDERANLAUF.md` schreiben, separat committen.
- **Lokale Erinnerung:** `centric-kontingent` speichert die Rücksetzzeiten (`resets_at`) aus der Statuszeile. Eine Erinnerung ohne Claude-Sitzung ist per Benutzer-crontab möglich, aber nicht eingerichtet; dafür braucht es eine Freigabe. Sie ruft kein Modell auf.
