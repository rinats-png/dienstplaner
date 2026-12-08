# CENTRIC – Projektinformationen

Dienstplanungs-SaaS (Schichtplanung, Personaleinsatz, Abwesenheiten, Arbeitszeitprüfung nach ArbZG, Branchenmodule). Diese Datei enthält Projektinformationen und die verbindlichen Arbeits-, Berichts-, Ressourcen- und Wiederanlaufregeln des Betreibers. Laufender Auftrag: `docs/CENTRIC-AUFTRAG.md`; aktueller Stand: `docs/CENTRIC-STAND.md` („Wiederanlaufstand“); Prioritäten: neueste `docs/acc45/ENTSCHEIDUNG-BETREIBER-*.md`.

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
- Entwicklung und Koordination: Lenovo mit WSL2 (Hauptverzeichnis, Worktrees unter `.claude/worktrees/` und daneben). Docker ist dort für den Entwicklungsbenutzer nicht verfügbar; Produktions-Images werden auf dem VPS gebaut.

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
- **Prüfisolation:** Browser-, e2e- und Leistungsprüfungen nur isoliert (`werkzeug/isoliert.sh`: Loopback, kein externes Netz, garantierte Prozessbereinigung); Zweige ohne das Werkzeug mit gleichwertiger Isolation. Unteragenten erhalten diese Vorgabe im Auftrag.
- **Öffentliches Repository:** noch nicht produktiv behobene Schwachstellen und vertrauliche Sicherheitsanalysen nur lokal und zugriffsgeschützt, nicht im Repository, in Commit-Nachrichten oder Pull Requests.
- Strikte Projekttrennung: CENTRIC ist technisch und organisatorisch eigenständig. Nichts aus Kordant, Shotloom, Idea-to-App oder eigenen
  projektübergreifenden Skills und Agentenframeworks übernehmen (keine Komponenten, Prompts, Hooks, MCP-Konfigurationen, Orchestrierungslogik);
  keine gemeinsamen Abhängigkeiten oder Laufzeitkomponenten. Werkzeugstrategie: `docs/acc45/WERKZEUG-ROADMAP.md`.

## Betrieb
- VPS: Benutzer `admin`, Verzeichnis `/opt/apps/centric-dienstplanung` (`compose.yml`, `compose.override.yml`, `.env`, `data/`, `zustand/`), Caddy unter `/opt/proxy`.
- Sicherung außer Haus täglich 02:30 UTC, Wiederherstellungsprobe monatlich (`docs/BETRIEB-SICHERUNG.md`, `docs/RESTORE-ANLEITUNG.md`).
- Weitere Unterlagen: `BEREITSTELLUNG.md`, `docs/BETRIEBSHANDBUCH.md`, `docs/INCIDENT-RUNBOOK.md`, `docs/DEPLOY-AUTOMATISIERUNG.md`.
- GitHub-Repository `rinats-png/dienstplaner`; `main` und `integration/release-v4` sind per Ruleset geschützt (PR-Pflicht, Pflicht-Checks, kein Force-Push).

## Arbeitsweise und Eigenverantwortung (Betreiber 08.12.2026, ersetzt ältere abweichende Prozessanweisungen)
- **Ziel:** weitgehend autonome Entwicklung und Fertigstellung; die persönliche Arbeitslast des Betreibers sinkt dauerhaft.
- **Selbst entscheiden:** Lösungswege, Paketschnitt und Priorität, Implementierung, Prüfverfahren, Reviews und Nacharbeiten, Recherche, Dokumentation, Entwürfe (Rechtstexte, Verträge, Marketing, SEO), Werkzeugbewertung, Verwerfen von Ansätzen, Wiederaufnahme.
- **Ablauf ohne Zwischenfreigaben:** untersuchen → lösen → umsetzen → testen → unabhängig prüfen → Mängel selbst beheben → abschließend prüfen → integrieren, soweit genehmigt → nur falls nötig einen vollständig geprüften Auslieferungsstand zur Freigabe vorlegen.
- **Betreiber nur einbeziehen,** wenn: Wissen nur bei ihm liegt; eine grundlegende Geschäftsentscheidung nötig ist; Kosten außerhalb genehmigter Budgets entstehen; eine rechtsverbindliche Erklärung oder ein Vertrag nötig ist; eine unabhängige Produktionsfreigabe ansteht; produktive Löschwirkungen oder wesentliche Änderungen der Datenverarbeitung, Rechte oder Sicherheitsgrenzen betroffen sind; ein Sicherheitsvorfall oder eine Störung vorliegt; es innerhalb der Genehmigungen nicht geht. Immer mit begründeter Empfehlung; nicht Dringendes gebündelt in den regulären Berichten; Betreiberangaben in einer einzigen fortgeschriebenen Liste.
- **Auslieferungen** möglichst gebündelt, ohne Sicherheits- oder Tatsachenkorrekturen zu verzögern. Ziel: keine regulären Deployment-Befehle des Betreibers mehr (E-DEPLOY, hohe Priorität; einmalige Einrichtung in einem Betreiberpaket; unabhängige Freigabe eines unveränderlichen Artefakts, keine pauschalen Root-Rechte).
- **Keine zusätzliche Prozessbürokratie:** vorhandene Struktur, Paketliste und native Claude-Funktionen; keine eigenen Skills oder Agentenframeworks; keine großen Tokenoptimierungsprojekte ohne erheblichen Bedarf. Push nur für allgemeine Hinweise ohne Vertrauliches.
- Sicherheitsgrenzen, Budgetobergrenzen, geschützte Pfade und Produktionsfreigaben bleiben unverändert.

## Berichtsstrategie (Betreiber 07.12.2026 abends, ersetzt alle früheren Berichtszeiten und Berichtspausen; gilt bis zur ausdrücklichen Änderung)
- **Genau drei reguläre Berichte täglich** (Europe/Berlin), erstmals Di 08.12.2026 07:00: **07:00 Morgenbericht** (Nachtarbeit, Projektstand, offene Entscheidungen, Arbeiten des Vormittags); **13:00 Zwischenbericht** (Fortschritt seit 07:00, Entwicklungsgeschwindigkeit, Kontingent und ggf. Reset, Prioritäten am Nachmittag); **19:00 Tagesabschlussbericht** (seit 13:00 plus Tagesbilanz: tatsächlich erreicht, produktiv ausgeliefert, Meilensteine, Offenes, Produktivität gemessen an Ressourcen und Kontingent, autonome Nachtaufgaben). Jeder Bericht deckt den Zeitraum seit dem vorherigen regulären Bericht ab.
- **Ablage und Zeitplanung:** `docs/berichte/<Datum>/HHMM-*.md`, separat committet; native Claude-Code-Zeitplanung, je Termin genau eine Erinnerung, keine doppelten Aufträge; nach Sitzungswechsel oder Neustart mit `CronList` prüfen und Fehlendes anlegen; ausgefallene Berichte beim nächsten möglichen Zeitpunkt nachholen. Das Repository ist öffentlich: keine Zugangsdaten, vertraulichen Angaben oder kommerziellen Interna (Vertrauliches lokal und zugriffsgeschützt, im Bericht nur Verweis). Berichten darf die Entwicklung nicht unnötig unterbrechen oder viele Ressourcen verbrauchen.
- **Struktur (seit 08.12.2026):** 1. Management-Zusammenfassung; 2. offene Betreiberentscheidungen und persönliche Handlungen (ganz vorn); 3. Fortschritt seit dem letzten Bericht; 4. abgeschlossene, integrierte, laufende Pakete; 5. produktive Auslieferungen (ggf. Rückweg); 6. Sicherheit und Datenschutz; 7. Tests und unabhängige Reviews; 8. fehlgeschlagene Prüfungen und Regressionen; 9. Entwicklungs- und Produktionsstand; 10. Blockaden und Risiken; 11. eingesetzte Werkzeuge und tatsächlicher Nutzen; 12. Kontingent, Ressourcen, Kosten; 13. nächste Schritte; 14. Gesamtfortschritt und Prognosen.
- **Kontingentbewertung in jedem Bericht** (nur Messbares, sonst „nicht messbar“, bei dünner Datenbasis vorsichtig): Wochenverbrauch und Rest, Zeit bis zum Reset, Verbrauch seit dem letzten Bericht, Agentenzahl und Modelle, Abweichung vom Korridor, Prognose und Reserve, erzielter Fortschritt, nötige Anpassung. Status: „im nachhaltigen Verbrauchskorridor“, „unterhalb – zusätzliche Kapazität möglich“ oder „oberhalb – Anpassung erforderlich“.
- **Kennzeichnung wichtiger Meldungen** in der ersten Zeile: „🚨 KRITISCHER SICHERHEITS- ODER BETRIEBSBEFUND“, „🔴 BETREIBERENTSCHEIDUNG ERFORDERLICH“, „🟠 PERSÖNLICHE HANDLUNG ERFORDERLICH“. Normale Berichte ohne Warnzeichen; keine ANSI-Zeichen oder HTML. Push-Benachrichtigung nur bei wirklich Wichtigem; keine inhaltsgleichen Wiederholungen.
- **Format einer Entscheidung:** dauerhafte Kennung und Titel, Sachverhalt, warum der Betreiber entscheiden muss, Optionen mit Vor- und Nachteilen, Empfehlung, Folgen und Risiken, Dringlichkeit, was ohne Antwort weiterläuft, kurze Antwortform (z. B. „WEB-1 A“). Status: offen, entschieden, in Umsetzung, erledigt. Entschiedenes nicht erneut vorlegen; Schweigen ist keine Zustimmung.
- **Inhalt:** abgeschlossene, integrierte und laufende Pakete; umgesetzte Funktionen; Befunde und Behebung; GitHub-Commits, Pull Requests, Integrationen; E-8 und E-DEPLOY; Performance, Skalierung, Design; SEO, GEO, Marketingvorbereitung; externe Werkzeuge mit nachgewiesenem Nutzen. Immer unterscheiden: **vorbereitet, implementiert, geprüft, integriert, ausgeliefert, produktiv abgenommen**. Fortschritt, Produktivität, Probleme, Verzögerungen, Fehlentscheidungen, Rückschritte und erfolglose Untersuchungen ehrlich benennen; keine erfundenen Messwerte oder geschönten Fertigstellungsgrade; Veränderungen des kritischen Pfads; Prognosen anpassen, wenn neue Erkenntnisse es rechtfertigen.
- **Offene Entscheidungen** gesammelt mit unveränderter Kennung, begründeter Empfehlung, Alternativen und Folgen, in jedem Bericht bis zur Erledigung; ebenso gemeldete, noch offene kritische Punkte; erledigte kritische Vorgänge einmal mit Ergebnis.
- **Sofort melden (unabhängig von den Terminen):** kritische Sicherheitsbefunde, Verdacht auf Datenabfluss, Gefahr für die Datenintegrität, Produktionsstörungen, fehlgeschlagene Deployments, zwingende Betreiberentscheidungen, erforderliche Produktionsfreigaben, notwendige persönliche Authentifizierungen, erreichte Budget- oder Kontingentgrenzen, wesentliche nicht autonom lösbare Blockaden. Fehlende Rückmeldung ist keine Zustimmung.
- Abwesenheit und offene Entscheidungen halten die unabhängige Arbeit nicht an.

## Entwicklungsbetrieb und Ressourcen (Betreiber 08.12.2026, ersetzt die Fassung vom 07.12.)
- **Ziel:** höchster nachhaltiger Entwicklungsdurchsatz über das ganze Wochenkontingent; kein Sprint mit anschließendem Stillstand. Zusatznutzung und API sind Reserve, keine reguläre Erweiterung.
- **Korridor:** anfänglich etwa 12 % des Wochenkontingents je 24 h plus 10–15 % flexible Reserve; keine starren Tageslimits, Übertrag erlaubt. Unter dem Korridor mehr parallelisieren und Prüfungen vorziehen; darüber früh und moderat gegensteuern (Aufgaben, Modellwahl, Redundanz, Warteschleifen). Messen mit `centric-kontingent status`, ohne Dauerabfragen.
- **Ausnahme:** Sicherheit, Produktionsstörung, Datenintegrität dürfen mehr verbrauchen; Abweichung begründen, Wochenplan anpassen, berichten.
- Keine feste Worker- oder Reviewerzahl: nach Rechnerlast, Abhängigkeiten, Konflikten, Produktivität und Korridor. Keine künstliche Kleinteiligkeit, keine doppelten Aufträge. Getrennte Worktrees; Geprüftes zeitnah integrieren; Messungen ungestört.
- Modellwahl: siehe „Modellverteilung“.
- **Struktur und Ergebnisqualität vor reiner Tokenoptimierung.** Erfolg zählt in abgeschlossenen, integrierten und ausgelieferten Ergebnissen, nicht in Aktivität. Werkzeugstand: `docs/acc45/WERKZEUG-ROADMAP.md`; Graphify nur bei „VERWENDBAR“ (`werkzeug/graph-neu.sh`).
- Reihenfolge der Ressourcen: 1. Abonnement, 2. genehmigtes Zusatzguthaben, 3. genehmigte API (Gesamtobergrenze 190 USD einschließlich Kosten). Keine Käufe, keine Aufladung. Alle Freigabegrenzen bleiben.

## Modellverteilung (Betreiber 08.12.2026, native Claude-Code-Funktionen; Qualität vor Tokenersparnis)
- **Sonnet 5.5** (Vorgabe): Koordination, Implementierung, Fehlerbehebung, Integration, Design, Dokumentation, gewöhnliche Entscheidungen.
- **Haiku 5.5:** eng begrenzte, grundsätzlich lesende Aufträge mit klarem Abnahmekriterium (Suche, Inventuren, Aufruferanalyse, Vorsortierung von Testprotokollen, Dokumentabgleich, Quellenbeschaffung, mechanische Vergleiche). Befunde mit Folgen gegenprüfen; Fehlschläge und Warnungen nie wegfiltern.
- **Opus 5.5:** Architektur, Sicherheit, Mandantentrennung, Datenschutz und Datenintegrität, schwierige Fehler und Performance, rechtlich Sensibles, E-DEPLOY, Variante C, unabhängige sicherheitskritische Reviews.
- Modell und Effort je Agentenaufruf nach Aufgabenschwere wählen; kein globales Erzwingen. Nicht jeden einfachen Befehl delegieren.
- **Advisor (Opus):** nur sitzungsweise für eine konkrete schwierige Aufgabe (`claude --advisor opus`), nicht dauerhaft und nicht über Nutzereinstellungen; er verarbeitet bei jedem Aufruf den ganzen Verlauf, Subagenten erben ihn. Er ersetzt kein unabhängiges Review. Wirkung (Erstqualität, Nacharbeit, Schleifen, Dauer, Verbrauch) im Bericht nennen; bei Verschlechterung zurück.
- **Werkzeuge:** Die Modellverteilung ergänzt die Werkzeugstrategie, sie ersetzt nichts; `docs/acc45/WERKZEUG-ROADMAP.md` bleibt vollständig verbindlich (alle Bereiche von Architektur bis Intelligence). Je Paket die vorhandenen oder für die Phase vorgemerkten Werkzeuge mit konkretem Mehrwert einsetzen und Vorgemerktes bei Erreichen der Phase ohne erneute Aufforderung aufgreifen. Subagenten haben nicht zwingend dieselben MCP-Werkzeuge und lokalen Ressourcen: bei Bedarf prüfen und Aufgaben entsprechend verteilen. Kein Zwang, keine Doppelanalyse; Sicherheits-, Lizenz-, Installations-, Datenschutz- und Kostengrenzen gelten. Berichte nennen die tatsächlich genutzten Spezialwerkzeuge und ihren Beitrag.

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
