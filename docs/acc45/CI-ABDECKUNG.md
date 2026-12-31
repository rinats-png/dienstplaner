# CI-Abdeckung der Sammelprüfung

Stand: Basis `integration/release-v4` (9831f4e2), Branch `acc45/ci/abdeckung`.

`npm run pruefung` ruft über 130 Skripte auf; `.github/workflows/pruefung.yml` führt sie einzeln als Schritte aus.
Wer ein Skript nur in die Sammelzeile schreibt, hat eine Prüfung, die lokal läuft und in der CI nie. Die Lücke wurde
am Stand oben mit einem Skript neu berechnet (Kette von `pruefung` minus alle `npm run X`-Aufrufe im Workflow samt
mittelbaren Aufrufen). Es fehlten elf Skripte; `pruefung:darstellung` (und `pruefung:geraete`) hat PR #183 inzwischen verdrahtet.

## Ergebnis je Skript

Lokal gemessen unter Windows (Node 24), je Skript einzeln. Die CI (Ubuntu, Node 22) ist für Linux maßgeblich.

| Skript | in CI | Grund | Dauer lokal |
|---|---|---|---|
| `pruefung:v4-tokens` | ja | reine Dateiprüfung, ohne Umgebung | 10 s |
| `pruefung:app-aufbau` | ja | rendert die App serverseitig (react-dom/server), kein Browser | 15 s |
| `pruefung:import-parser` | ja | reiner Parser samt ZIP-Bomben-Proben (Worker-Thread), kein Netz | 116 s |
| `pruefung:import-endpunkt` | ja | Handler gegen Wegwerf-Ablage, ohne Server und Netz | 52 s |
| `pruefung:import-oberflaeche` | ja | Oberfläche gegen Attrappe und echten Handler, ohne Browser | 18 s |
| `pruefung:schreibhalt-last` | ja | Wegwerf-Ablage; läuft allein, weil die Durchsatzprobe neben anderen Dateien zu wenig misst | 39 s |
| `pruefung:konto-wiederherstellung` | ja | Kernlogik gegen Wegwerf-Ablage | 34 s |
| `pruefung:staging-abnahme-3` | ja | startet selbst einen Server auf 127.0.0.1:3917 mit Wegwerf-Ablage; ohne Ziel kein Netzzugriff, mit Ziel nur lesend | 11 s |
| `pruefung:pilot-tagesbericht` | ja | Werkzeug auf synthetischen Eingaben, kein Netz | 6 s |
| `pruefung:serverlauf` | nein | Entwicklungs-Abkürzung: startet 25-mal einen frischen Server und wiederholt Prüfungen, die in der CI bereits als vitest-Skripte (z. B. `pruefung:sicht-schicht`, `pruefung:fachpruefung`) oder gegen das Docker-Bild laufen; der Workflow nennt die Auslassung ausdrücklich. Mit gut 3 Minuten außerdem die längste Einzelposition. Alle 25 Läufe lokal bestanden. | 208 s |
| `pruefung:darstellung` | ja | seit PR #183 im Workflow (zusammen mit `pruefung:geraete`), damit keine Ausnahme mehr nötig | nicht gemessen |
| `pruefung:k4-altbestand` | nein | vorläufig (K4-P3, `"vorlaeufig": true`): Schritt in `pruefung.yml` fehlt noch, weil Workflow-Änderungen der Betreiber gebündelt macht; bis dahin läuft der Test nur lokal (ein Prozess, rund 40 s, braucht das Objekt 274bfa0 per `git fetch`/`git archive` und `tar`). Nach dem Einbau Ausnahme entfernen. | nicht gemessen in der CI |
| `pruefung:sicherung-alarm` | nein | vorläufig (Stabilisierung 15.12.2026, `"vorlaeufig": true`): Schritt in `pruefung.yml` fehlt noch, weil Workflow-Änderungen nur mit Betreiberfreigabe erfolgen; bis dahin läuft das Skript lokal als Teil von `npm run pruefung`. Nach dem Einbau Ausnahme entfernen. | nicht gemessen in der CI |
| `pruefung:fehlerzustaende-ui` | nein | vorläufig (Stabilisierung 15.12.2026, `"vorlaeufig": true`): Schritt in `pruefung.yml` fehlt noch, weil Workflow-Änderungen nur mit Betreiberfreigabe erfolgen; bis dahin läuft das Skript lokal als Teil von `npm run pruefung`. Nach dem Einbau Ausnahme entfernen. | nicht gemessen in der CI |
| `pruefung:mu2-kern` | nein | vorläufig (Stabilisierung 15.12.2026, `"vorlaeufig": true`): Schritt in `pruefung.yml` fehlt noch, weil Workflow-Änderungen nur mit Betreiberfreigabe erfolgen; bis dahin läuft das Skript lokal als Teil von `npm run pruefung`. Nach dem Einbau Ausnahme entfernen. | nicht gemessen in der CI |
| `pruefung:gesamtlauf-lokal` | nein | vorläufig (Stabilisierung 15.12.2026, `"vorlaeufig": true`): Schritt in `pruefung.yml` fehlt noch, weil Workflow-Änderungen nur mit Betreiberfreigabe erfolgen; bis dahin läuft das Skript lokal als Teil von `npm run pruefung`. Prüft das lokale Gesamtlauf-Werkzeug `werkzeug/gesamtlauf-lokal.mjs` (nur mit Attrappen, kein Vollauf; Beschreibung: `docs/LOKALER-GESAMTLAUF.md`). Nach dem Einbau Ausnahme entfernen. | nicht gemessen in der CI |
| `pruefung:ruecksprungsperre` | nein | vorläufig (Stabilisierung 15.12.2026, `"vorlaeufig": true`): Schritt in `pruefung.yml` fehlt noch, weil Workflow-Änderungen nur mit Betreiberfreigabe erfolgen; bis dahin läuft das Skript lokal als Teil von `npm run pruefung`. Nach dem Einbau Ausnahme entfernen. | nicht gemessen in der CI |
| `pruefung:crystal-plan` | nein | vorläufig (Crystal 1.5, Paket Start und Planung, 16.12.2026, `"vorlaeufig": true`): Schritt in `pruefung.yml` fehlt noch, weil Workflow-Änderungen nur mit Betreiberfreigabe erfolgen; bis dahin läuft das Skript lokal als Teil von `npm run pruefung`. Nach dem Einbau Ausnahme entfernen. | nicht gemessen in der CI |
| `pruefung:wiederherstellungsprobe-abgrenzung` | nein | vorläufig (Stabilisierung 15.12.2026, `"vorlaeufig": true`): Schritt in `pruefung.yml` fehlt noch, weil Workflow-Änderungen nur mit Betreiberfreigabe erfolgen; bis dahin läuft das Skript lokal als Teil von `npm run pruefung`. Nach dem Einbau Ausnahme entfernen. | nicht gemessen in der CI |
| `pruefung:crystal-schale` | nein | vorläufig (Crystal 1.5, Paket Schale, 16.12.2026, `"vorlaeufig": true`): Schritt in `pruefung.yml` fehlt noch, weil Workflow-Änderungen nur mit Betreiberfreigabe erfolgen; bis dahin läuft das Skript lokal als Teil von `npm run pruefung`. Nach dem Einbau Ausnahme entfernen. | nicht gemessen in der CI |

`pruefung:serverlauf` steht zu Recht in der Sammelzeile (für Entwickler ohne Docker), ist aber in der CI
bewusst ersetzt. Die Sammelzeile wurde nicht verändert.

## Wächter gegen neue Lücken

`npm run pruefung:ci-abdeckung` (Schritt „CI-Abdeckung der Sammelprüfung“ im Workflow) rechnet die Lücke bei jedem
Lauf neu. Er schlägt fehl, wenn

- ein Skript der Sammelzeile weder im Workflow (direkt oder mittelbar) noch in
  `pruefungen/ci-abdeckung-ausnahmen.json` steht;
- eine Ausnahme keinen Grund (mindestens 20 Zeichen) hat, doppelt steht, auf kein Skript oder kein Skript der
  Sammelzeile zeigt oder das Skript inzwischen in der CI läuft (veralteter Eintrag).

Ein Eintrag mit `"vorlaeufig": true` meldet Veraltung nur als Warnung (gedacht für Skripte, deren Verdrahtung in einem
anderen, noch offenen Pull Request liegt). Nur das Prüf-Gate `pruefung.yml` zählt; andere Workflows ersetzen es nicht.
Neue Ausnahmen gehören mit Grund in die JSON-Datei und in die Tabelle oben.

## Lokaler Gesamtlauf und CI

Der lokale Gesamtlauf (`werkzeug/gesamtlauf-lokal.mjs`, Beschreibung `docs/LOKALER-GESAMTLAUF.md`) führt die sieben Freigabetor-Dateien
`pruefungen/edeploy1*.test.js` in einem eigenen Schritt über `werkzeug/tor-pruefungen.sh` aus und alle übrigen Testdateien in
`werkzeug/isoliert.sh`; das entspricht der Aufteilung der CI (die sieben Dateien laufen dort nur im Schritt „Tor gegen Attrappen
(E-DEPLOY-1a)“ von `betrieb-deploy.yml`). Sein Ergebnis ist ein LOKALES Gesamtergebnis und ersetzt kein Ergebnis der GitHub-CI.

## Manuelle Skripte

Skripte außerhalb der Sammelzeile `pruefung` prüft der Wächter nicht: Sie sind bewusst nur von Hand aufrufbar. Damit das
nicht unbemerkt geschieht, stehen hier **alle** `pruefung:*`-Skripte aus `package.json`, die weder in der Sammelzeile
stehen noch vom Prüf-Gate `.github/workflows/pruefung.yml` per `npm run` (direkt oder mittelbar) aufgerufen werden.
Stand 2026-12-12 (Basis `rel4/kandidat-1112`): achtzehn Skripte (zwölf seit 2026-11-21, dazu `pruefung:faktor-assistent`, `pruefung:k4-bericht` und seit 2026-12-17 `pruefung:telefon-messung`, `pruefung:bedienbarkeit-messung`, `pruefung:pflegebetrieb` und `pruefung:ansichten-rundlauf`). Nachgerechnet mit `luecke()` aus
`werkzeug/ci-abdeckung.mjs`: Skripte `pruefung:*` minus Sammelkette minus abgedeckte Menge des Workflows. Kommt ein
Skript dazu, gehört es hier in die Tabelle (die Liste ist vollständig gemeint, kein Beispiel).

| Skript | Aufruf | Warum nicht in der CI (Prüf-Gate) |
|---|---|---|
| `pruefung:verwalter` | `node pruefungen/verwalter.mjs` | braucht einen laufenden Server (`CENTRIC_BASIS`). Läuft im Prüf-Gate trotzdem, aber nicht über `npm run`: Schritt `node pruefungen/serverlauf.mjs verwalter` (frischer Server mit Wegwerfablage). Der Wächter sieht diesen Aufruf nicht. |
| `pruefung:last-stempeln` | `node pruefungen/last-stempeln.mjs` | Lastprobe WP-02 (R7), etwa eine Minute; misst Zeiten, die auf einem geteilten Prüfrechner wenig aussagen (Kopf der Datei). |
| `pruefung:pentest` | `node pruefungen/pentest.mjs` | Penetrationstest gegen einen laufenden Server (`CENTRIC_BASIS`, `CENTRIC_ADMIN`); von Hand vor Sicherheitsabnahmen. In keinem Workflow. |
| `pruefung:sicherheit-intern` | `vitest run pruefungen/sicherheit-intern.test.js …` (sechs Dateien) | läuft in einem eigenen Workflow (`.github/workflows/sicherheit.yml`, `npm run pruefung:sicherheit-intern`), nicht im Prüf-Gate; der Wächter zählt nur `pruefung.yml`. |
| `pruefung:vergleich` | `node pruefungen/vergleich.mjs` | Oberflächenvergleich gegen eine von Hand geschriebene Basis; braucht Dev-Server und Playwright (`NODE_PATH`). |
| `pruefung:darstellung-browser` | `node pruefungen/browser/darstellung-wp35.mjs` | Browserprobe WP-35 (lokal, Wegwerfdaten, playwright-core); braucht einen fertigen Bau. Die Logik prüft `pruefung:darstellung` in der CI. |
| `pruefung:geraete-browser` | `node pruefungen/browser/geraete-wp21.mjs` | Gerätematrix WP-21 (lokal, manuell, Browser); „Kein CI-Bestandteil“ (Kopf der Datei). Die Logik prüft `pruefung:geraete` in der CI. |
| `pruefung:geraete-ablaeufe-browser` | `node pruefungen/browser/geraete-wp21-ablaeufe.mjs` | Bedienabläufe WP-21 Teil 2 (lokal, manuell, Browser); im Workflow als Hinweis genannt, die Logik prüft `pruefung:geraete-ablaeufe` ohne Browser. |
| `pruefung:verlustweg-browser` | `node pruefungen/browser/verlustweg-wr6.mjs` | WR-6 am Telefon (lokal, manuell, Browser); im Workflow als Hinweis genannt, die Logik prüft `pruefung:verlustweg-oberflaeche`. |
| `pruefung:telefon-messung` | `vitest run pruefungen/telefon-messung.test.js` und Browsermessung `e2e/telefon-messung.spec.mjs` | Messung der Telefonbedienung (390 px: Zielgrößen, Überlauf, axe); die Logik prüft der Vitest-Teil, die Browsermessung läuft nur isoliert über `werkzeug/isoliert.sh`; ein Workflow-Eintrag wäre ein geschützter Pfad. |
| `pruefung:pflegebetrieb` | `werkzeug/isoliert.sh --zeit 1500 -- node werkzeug/messung-pflegebetrieb.mjs` | Messung mit einem synthetischen Pflegebetrieb (200 Personen, acht Wohnbereiche, Springerpool, Rufbereitschaft; `werkzeug/pflegebetrieb-synthetisch.mjs`): Laden je Rolle, gleichzeitiges Laden, Schichtwechsel-Stempeln, Ausfall, Teilwege, Abschluss, Lohnexport, Planer, Freigabe, Mandantentrennung. Startet einen eigenen Server mit Wegwerf-Daten; läuft nur isoliert, dauert mehrere Minuten und misst Zeiten, die auf einem geteilten Prüfrechner wenig aussagen. |
| `pruefung:ansichten-rundlauf` | `werkzeug/isoliert.sh --zeit 900 -- node e2e/ansichten-rundlauf-lauf.mjs` | Browser-Rundlauf über alle Navigationsansichten (Leitung, Planung, Schichtverantwortung, Betriebsrat, Beschäftigte am Rechner, Beschäftigte am Telefon 390 x 844) mit dem synthetischen Pflegebetrieb (200 Personen, `werkzeug/pflegebetrieb-synthetisch.mjs`): Seitenfehler, `console.error`, Antworten >= 400, Querscrollen, Elemente über dem Fensterrand, leere oder abgestürzte Ansichten, Zeit bis bedienbar. Spec `e2e/ansichten-rundlauf-200.spec.mjs` mit eigener Konfiguration `playwright.rundlauf.config.mjs` (kein globalSetup, eigener Wegwerfserver, feste Uhr); ohne `E2E_RUNDLAUF_200=1` übersprungen, also nie Teil von `npm run e2e`. Läuft nur isoliert (Loopback), dauert rund zwei Minuten; ein Workflow-Eintrag wäre ein geschützter Pfad. Bei direktem Aufruf von `werkzeug/isoliert.sh --env NAME -- node e2e/ansichten-rundlauf-lauf.mjs` ändert `E2E_RUNDLAUF_FENSTER=1024x768` die Fenstergröße und `E2E_RUNDLAUF_BILDER=<Ordner>` legt Bilder zur Sichtprüfung ab. |
| `pruefung:bedienbarkeit-messung` | `vitest run pruefungen/bedienbarkeit-messung.test.js` und Browsermessung `e2e/bedienbarkeit-messung.spec.mjs` | Messung der Bedienbarkeit bei 768/1024/1440 px (axe, Zielgrößen, Überlauf, Tab-Lauf, Dialoge, PWA); die Logik prüft der Vitest-Teil, die Browsermessung läuft nur isoliert über `werkzeug/isoliert.sh`; ein Workflow-Eintrag wäre ein geschützter Pfad. |
| `pruefung:schnell` | `node werkzeug/pruefung-schnell.mjs` | Entwicklungs-Abkürzung: Lint, Typen, CI-Abdeckung und nur die berührten Tests gegenüber der Basis; die CI führt alles vollständig aus. |
| `pruefung:wcag-wp40-browser` | `node pruefungen/browser/wcag-wp40.mjs` | WCAG-2.2-Browserabnahme WP-40 (lokal, manuell, Wegwerfdaten); die Bewertung prüft `pruefung:wcag-wp40` ohne Browser in der CI. |
| `pruefung:v4-radiusbasis` | `node werkzeug/v4-radiusstufen-basis.mjs --pruefen` | vergleicht die Fixture `pruefungen/fixtures/v4-radiusstufen-basis.json` mit den Basis-Commits der V4-3b-Schnitte (`git show`); der flache CI-Checkout hat diesen Verlauf nicht. In der CI läuft stattdessen der Fixture-Abgleich der Tests `v4-3b-*`. Restrisiko (Tabelle, Fixture und Prüfsumme gemeinsam geändert) in `V4-IST-STAND-2026-11-20.md`, Nachtrag V4-3b Einstellungen (Review #444). Aufruf vor jedem Review, der Tabelle oder Fixture ändert. |
| `pruefung:faktor-assistent` | `vitest run pruefungen/faktor-assistent-*.test.js …` | Einzelprüfung des 2FA-Assistenten (S5); die Testdateien laufen im vitest-Gesamtlauf der CI bzw. werden von Hand gezielt gestartet; kein eigener Schritt im Prüf-Gate. |
| `pruefung:k4-bericht` | `vitest run pruefungen/k4-bericht.test.js` | Schwärzungs-Wrapper K4 (Berichte ohne Klarnamen); von Hand bei Änderungen am Wrapper, Ausnahme in `pruefungen/ci-abdeckung-ausnahmen.json`. |
| `pruefung:schalter-b` | `vitest run pruefungen/e2e-schalter-b.test.js …` (elf Dateien) | Bündelprüfung der aktivierten B-Schalter (Stempeln segmentweise, Erstleitung, Mailbestätigung je Person, Ablösebuch); wird gezielt bei Änderungen an den Schaltern gestartet. |
| `pruefung:w4b-ux-teilweg` | `vitest run pruefungen/w4b-ux-teilweg.test.js` | Gezielter Test für `/starten/modus`-Überspringen, Einzelauflistung der Datei-Sicherung, Codewechsel-Rückfrage und SV-Protokollweg; läuft in der gezielten Oberflächen-/Teilwegprüfung. |
| `pruefung:fachablaeufe-c1` | `vitest run pruefungen/fachablaeufe-c1.test.js` | Fachablaufprüfung für Planhistorie, Urlaubsverfall, Bereitschaftskern und Stapeleinladung bestätigter Adressen; wird gezielt bei Änderungen dieser Abläufe ausgeführt. |
| `pruefung:fachablaeufe-b2` | `vitest run pruefungen/fachablaeufe-b2.test.js` | Fachablaufprüfung (Server + Client) für br-geltung-server, berichtigung-nachtrag (Art. 16), kontowiederherstellung mit Vertretung, jarbschg13, vertragsdaten und vertretung-aggregiert; wird gezielt bei Änderungen dieser Abläufe ausgeführt. |
| `pruefung:w7a-lohn-zeit-klaerung` | `vitest run pruefungen/w7a-lohn-zeit-klaerung.test.js` | Fachablaufprüfung (Server + Client) für lohn-zweite-freigabe (5 Schalter), zeitmodell-2 + Plausibilität, klaerungsbericht + Klärungsfrist sowie einsatz-auswertung; wird gezielt bei Änderungen dieser Abläufe ausgeführt. |
| `pruefung:w8b-betreiber-notwege` | `vitest run pruefungen/w8b-betreiber-notwege.test.js` | Ende-zu-Ende- und Renderprüfung der Betreiber-Notwege (Rückrufweg, Vier-Augen-Rückruf, Notweg Datenrettung) über `src/speicher.js`, echte Server-Handler und `src/komponenten/betreiber-notwege.jsx`. |
| `pruefung:intelligence` | `npm run pruefung:intelligence-planer-kern && npm run pruefung:intelligence-planer-rest && npm run pruefung:intelligence-sonstige` | Lokaler Meta-Wrapper über die drei disjunkten Intelligence-Teilgruppen (151 Dateien). In der CI und in `npm run pruefung` laufen die drei Teilskripte direkt auf getrennten Shards (`vitest-4/5/6`). |
| `pruefung:vor-push` | `node werkzeug/ci/pre-push-diff-pruefen.mjs` | Diff-bewusste lokale Vorprüfung vor dem Push (ruft gezielt vorhandene Prüfwerkzeuge je geändertem Pfad auf, optional `--base`, `--nur-listen`, `--mit-e2e`, `--voll`); ersetzt nicht die verbindliche GitHub-CI (`pruefung.yml`). Der zugehörige Modultest `pruefungen/pre-push-diff-pruefen.test.js` läuft in `pruefung:ci-phase2`. |
