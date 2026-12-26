# WP-33 Teil 3: Playwright und axe-core in der CI

Stand 2026-11-13, Basis `integration/release-v4` 54ec5804. Betreiberfreigabe 2026-11-13 für `@playwright/test` und `axe-core`
als devDependencies (exakt gepinnt, mindestens zwei Wochen alt, Lizenz-, Schwachstellen- und Lieferkettenprüfung, CI-Einbindung,
keine bestehende Prüfung abgeschwächt).

## 1. Abhängigkeiten

| Paket | Fassung (exakt) | Veröffentlicht | Alter am 2026-11-13 | Lizenz | Installationsskript | Herkunftsnachweis |
|---|---|---|---|---|---|---|
| `@playwright/test` | 1.64.1 | 2026-10-14 | 30 Tage | Apache-2.0 | keines | npm-Provenance (SLSA v1) |
| `playwright` (indirekt) | 1.64.1 | 2026-10-14 | 30 Tage | Apache-2.0 | keines | npm-Provenance (SLSA v1) |
| `playwright-core` (indirekt) | 1.64.1 | 2026-10-14 | 30 Tage | Apache-2.0 | keines | npm-Provenance (SLSA v1) |
| `axe-core` | 4.14.0 | 2026-10-05 | 39 Tage | MPL-2.0 | keines | npm-Provenance (SLSA v1) |

- Nicht gewählt: `@playwright/test` 1.65.0 (2026-11-05, erst 8 Tage alt). `@axe-core/playwright` ist **nicht** nötig: axe-core
  wird wie im offiziellen Wrapper per `page.evaluate(axe.source)` eingespielt (vom CSP der Seite nicht erfasst), dann `axe.run`.
- Paketumfang neu im Lockfile: genau diese vier Pakete (`playwright` bringt nur das schon vorhandene optionale `fsevents` mit,
  nur macOS). Alle aus `https://registry.npmjs.org/` mit sha512-Integrität.
- Betreuer: Playwright vom Microsoft-Team (pavelfeldman, yurys, dgozman-ms, microsoft-oss-releases, microsoft1es); axe-core von
  Deque (dylanb, wilcofiers, dqlabs, npmdeque).
- Lizenzen: Apache-2.0 ist mit dem Projekt unproblematisch. MPL-2.0 (axe-core) ist eine Copyleft-Lizenz auf Dateiebene; sie greift
  nur bei Weitergabe veränderter axe-Dateien. axe-core wird unverändert und nur als Entwicklungswerkzeug im Testbrowser
  benutzt, nie ausgeliefert (das Bild baut mit `npm ci --omit=dev`, die Oberfläche importiert axe nicht).
- `playwright-core` 1.64.1 nutzten die vorhandenen Browserproben (`pruefungen/browser/*.mjs`) schon bisher, aber ohne Lockfile-
  Eintrag (lokal installiert). Jetzt ist es über `@playwright/test` gepinnt.

### Prüfausgaben

```
$ npm audit
found 0 vulnerabilities
metadata.vulnerabilities: {"info":0,"low":0,"moderate":0,"high":0,"critical":0,"total":0}  (371 Pakete)

$ node werkzeug/sicherheit/abhaengigkeiten.mjs
Lockfile: v3, 371 Pakete, Befunde: 0
Pakete mit Installationsskript: fsevents, vite/node_modules/esbuild      (beide unverändert, vor dieser Änderung schon da)
npm audit Laufzeit (--omit=dev): {"info":0,"low":0,"moderate":0,"high":0,"critical":0,"total":0}
npm audit gesamt: {"info":0,"low":0,"moderate":0,"high":0,"critical":0,"total":0}
```

Lieferkette (Trivy auf dem Bild) ist nicht berührt: devDependencies gelangen nicht ins Bild.

## 2. Suite (`e2e/`, `playwright.config.mjs`)

- Nur Chromium, headless. Acht Projekte = die acht Viewports der Gerätematrix WP-21 (`GERAETE_VIEWPORTS` und
  `GERAETE_VIEWPORTS_QUER` aus `src/ui/geraete.js`), Touch unter 1000 px Breite, reduzierte Bewegung.
- `e2e/global-setup.mjs` nutzt dasselbe Verfahren wie `pruefungen/browser/wcag-wp40.mjs`: Bau in ein Wegwerfverzeichnis,
  `server.mjs` auf 127.0.0.1 (Port 3231, `istLoopback` aus `pruefungen/browser/abnahme-kern.mjs`) mit frischem Datenordner,
  Zufalls-Verwalterschlüssel, `NODE_ENV=development`, Demo-Bestand (erfundene Personen), je Rolle ein Zugang über `/api/zugaenge`.
  Keine echten Daten, keine Staging- oder Produktionsumgebung. Zugangscodes gehen nur über eine Umgebungsvariable an die Tests
  und werden nie ausgegeben. Keine Spuren, Videos oder Bildschirmfotos.
- `e2e/barrierefreiheit.spec.mjs`: je Viewport Anmeldung, Einstellungen (Leitung) und je Rollenfamilie eine Planansicht
  (Mitarbeiter „Mein Plan“, Schichtverantwortung „Personaleinsatz“, Planung, Leitung und Betriebsrat „Monatsplan“), dazu die
  Prüfung der Ausnahmeliste: 7 x 8 = 56 axe-Läufe.
- axe mit den Tags `wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22a, wcag22aa`. **Gate: jeder Fund der Schwere serious oder
  critical schlägt fehl**, außer er steht begründet in `e2e/axe-ausnahmen.json` (Regel, Fläche, optional Viewports, Grund,
  Arbeitspaket). Der volle Befund aller Schweregrade steht je Fläche und Viewport in `e2e/ergebnisse/axe/*.json` (CI-Artefakt).
- vitest nimmt `e2e/**` nicht auf (`test.exclude` in `vite.config.js`); ESLint hat einen eigenen Block für `e2e/**/*.mjs`.

Aufruf lokal: `npm run e2e:browser` (einmal, Chromium), dann `npm run e2e`. Fertigen Bau verwenden: `E2E_DIST=<Ordner>`.

## 3. CI

Neuer Job `browser-abnahme` in `.github/workflows/pruefung.yml`, neben `pruefen` (die vitest-Kette bleibt unverändert):
`npm ci`, `npx --no-install playwright install --with-deps chromium` (Browserfassung durch die gepinnte Playwright-Fassung
festgelegt), `npm run e2e`, Artefakt `browser-abnahme` (axe-JSON, Bericht). Keine Geheimnisse, Actions per SHA gepinnt wie im
übrigen Workflow. Da `deploy.yml` `pruefung.yml` aufruft, gilt das Gate auch vor der Auslieferung. `e2e` ist kein Glied der Kette
`pruefung`; `pruefung:ci-abdeckung` und `pruefung:sammelpruefung` bleiben unverändert grün.

## 4. Befunde des ersten Laufs (lokal, Windows, 2026-11-13)

| Fläche | Regel (Schwere) | Viewports | Behandlung |
|---|---|---|---|
| anmeldung | target-size (serious), Links Impressum/AGB 19 px hoch, beim Umbruch zu dicht | 430x932 | **behoben**: `minHeight: 24` in `RechtLeiste` (`src/rechtstexte.jsx`) |
| einstellungen-leitung, alle plan-* außer mitarbeiter | label-content-name-mismatch (serious, axe „experimental“, WCAG 2.5.3): Kontoknopf (Initialen vs. „Konto: Name“), Tageskarten und Personenzellen im Plan | alle | Ausnahme, WP-40 |
| plan-mitarbeiter | nested-interactive (serious): Schichtkarte `div[role=button]` mit bedienbaren Kindern | alle | Ausnahme, WP-40 |
| plan-mitarbeiter | target-size (serious): dieselbe Karte teilweise unter fester Leiste | alle | Ausnahme, WP-21 |

Lauf nach Behebung und mit der Ausnahmeliste (lokal, Windows, Chromium 1.64.1, nacheinander): **57 bestanden, 7 übersprungen
(Listenprüfung läuft nur einmal), 0 fehlgeschlagen, 11,5 min**. Keine critical-Funde. Ungenutzte Ausnahmen meldet der Test als Anmerkung `axe-ausnahme-ungenutzt`.

Nebenbefund (kein axe-Fund, nicht behoben): Mit drei parallelen Testprozessen (mehrere Sitzungen von Planung und Leitung im selben
Betrieb, ohne Eingabe) erschien in zwei Läufen der Dialog „Gleichzeitig bearbeitet“ und verdeckte die Navigation. Die Suite läuft
deshalb nacheinander (`workers: 1`). Ob das bloße Öffnen in zwei Sitzungen einen Schreibkonflikt auslösen darf, gehört fachlich
geprüft (WP-48/WP-16-Umfeld).

Nachtrag 2026-11-22 (WP-48-GB): Das bloße Öffnen schreibt seit #271/#365/#374 nicht mehr. Der verbliebene Grund für
`workers: 1` waren echte Konflikte: Die Specs schreiben in den gemeinsamen Demo-Raum (Tour schließen, Abläufe). Seitdem legt
`e2e/global-setup.mjs` je Arbeiter einen eigenen Raum an (`e2e/umgebung.mjs` `arbeiterRaumWaehlen`); die Suite läuft mit zwei
Arbeitern (`E2E_WORKERS`, höchstens vier). Analyse: `docs/acc45/WP-48-GB-ANALYSE.md` Abschnitt 9.

## 4a. Teil 4: Toast-Kontrast und stabile Prüfung (2026-11-13)

Nach dem Merge (#262) schlug `browser-abnahme` in der CI zeitabhängig fehl, beide Male `[360x740] einstellungen-leitung`:
`serious color-contrast [.toast > button]`. Bei der ersten Anmeldung der Leitung erscheint ein Meldungsstreifen mit „Rückgängig“;
ob er beim Scan noch sichtbar war (3 s), hing von der Laufzeit ab (CI schnell, Windows langsam).

- **Behebung in der Anwendung:** In der V4-Anwendung liegt der Streifen auf dem hellen Glasgrund, der Knopf trug aber
  `accentGlanz` (für den dunklen Streifen gedacht), hell rund 2:1. Jetzt `html[data-v4-app] .toast button{color:var(--v4-accent)}`
  (`src/v4/app-stil.js`), hell und dunkel >= 4,5:1; abgesichert in `pruefungen/v4-tokens.test.js`. Keine Ausnahme.
- **Deterministische Prüfung (`e2e/hilfen.mjs`):** Nichts wird versteckt oder weggeklickt. axe und ein Beobachter werden per
  `addInitScript` vor der Anwendung geladen; der Beobachter prüft **jeden** Meldungsstreifen, sobald er erscheint (gleiche Regeln,
  gleiches Gate, keine Ausnahmen), unabhängig davon, ob er beim Seitenscan noch sichtbar ist. Am Testende schlagen serious/critical
  fehl; die Befunde stehen in `e2e/ergebnisse/axe/meldung-<test>-<viewport>.json` und als Anmerkung `axe-meldung`. Alle axe-Läufe
  einer Seite laufen über eine Kette (kein „Axe is already running“). Ein beim Seitenscan sichtbarer Streifen wird dort
  zusätzlich mitgeprüft (`meldungSichtbar`). Vor jedem Scan und nach jeder Navigation wird auf Netzruhe gewartet statt fester
  Pausen. Erscheint der Dialog „Gleichzeitig bearbeitet“, scheitert der Test mit genau dieser Meldung, statt an einer verdeckten
  Navigation. Der automatische Urlaubshinweis-Lauf beim ersten Öffnen durch die Leitung schreibt Daten; er ist die
  wahrscheinliche Ursache des Konfliktdialogs bei parallelen Sitzungen (Nebenbefund oben).
- Kontrast: Rücknahmeknopf hell vorher 1,98:1, jetzt 7,36:1 (hell) und 11,0:1 (dunkel).

## 4a-2. Lokale E2E-Abnahme 2026-11-19

`e2e/lokale-abnahme-luecken.spec.mjs` (nur Projekt `1024x768`, eigene Betriebe): Urlaubsantrag und Genehmigung, 409 mit Sendesperre,
Sitzungsende und Wiederanmeldung (B-L4 behoben durch #378: Anmeldung mit Hinweis; Sitzungsende bei offener Seite L4c: Anmelden und senden speichert mit altem ETag, B-L4c behoben durch #381; L4d anderer Zugang verwirft), Import-Fehlerfall, Mandantentrennung bei Anträgen. Matrix, Läufe und
Befund: [LOKALE-E2E-ABNAHME-2026-11-19.md](LOKALE-E2E-ABNAHME-2026-11-19.md).

## 4b. WP-33 Rest: weitere axe-Flächen (2026-11-17)

Neu: `e2e/barrierefreiheit-flaechen.spec.mjs` mit den Flächen aus `e2e/weitere-flaechen.mjs` (reine Daten), je Viewport der Gerätematrix:
Anträge und Tauschbörse (Planung), Personal, Prüfung, Abrechnungsdaten, Hilfe und Rechtliches (Leitung) = 7 x 8 = 56 axe-Läufe, nur lesend
(Anmelden, Navigieren). Gleiches Gate (serious/critical), gleiche Meldungsstreifen-Prüfung. Zusätzlich `pruefungen/e2e-flaechen.test.js`
(Skript `pruefung:e2e-flaechen`, Glied der Kette `pruefung` vor `pruefung:wcag-wp40`, eigener Schritt in `pruefung.yml`): Ohne Browser wird geprüft,
dass Namen eindeutig sind, die Rolle zur Suite gehört, der Navigationseintrag in `src/app/navigation.js` genau einmal besteht und die Ausnahmeliste
nur bekannte Flächen nennt (kein Platzhalter). Die Listenprüfung in `barrierefreiheit.spec.mjs` kennt die neuen Flächen.

Befund des Laufs (lokal, Windows, Chromium 1.64.1, axe-core 4.14.0): keine critical-Funde, nur Funde der schon bekannten Ursachen, die als
begründete Ausnahmen (WP-40) in `e2e/axe-ausnahmen.json` stehen: `label-content-name-mismatch` (Kontoknopf, ab Tabletbreite Suchknopf, auf
`personal-leitung` rund 87 Personenzellen) auf allen sieben Flächen, `nested-interactive` auf `antraege-planer` (Antragszeilen). Keine bestehende
Ausnahme und kein Gate wurde geändert oder gelockert. Entscheidungsvorlage zum Abbau: ENTSCHEIDUNGSLISTE P2-11.

**Offener Mangel:** `nested-interactive` auf `antraege-planer` (WCAG 4.1.2) ist ein echter Bedienmangel (Antragszeilen `div[role=button]` mit bedienbaren Kindern), kein Namensschema-Befund; **Behoben 2026-11-18 (P2-11a Option A):** Antragszeile in `src/ansichten/antraegegeteilt.jsx` ist ein nicht interaktiver Container, der Inhaltsbereich die eigene Schaltfläche, Kästchen und Entscheidungsknöpfe stehen daneben; die Ausnahme ist gestrichen, der Beleg kommt aus dem Browser-axe-Lauf der CI. Die Ausnahmen in `e2e/axe-ausnahmen.json` (jetzt 16 Einträge) haben keinen Ablauf; ihr Abbau hängt an WP-40, ein Ablaufdatum-Mechanismus ist nicht vorgesehen. Die 8 neuen Ausnahmen sind eng, begründet und unabhängig geprüft und verdecken nichts, was bisher geprüft wurde (nur neue Abdeckung). Der Betreiber ist über die Entscheidungsliste informiert; das ist keine stille Freigabe.

**Anmeldebremse (CI-Befund 2026-11-17):** Der Server lässt je Zugangscode nur 20 gelungene Anmeldungen je 5 Minuten zu, danach 5 Minuten Sperre (`server/lib/schutz.mjs`, „anmelden-code“). Mit einer Anmeldung je Fläche (und 8 Viewports) überschritt die Leitung die Grenze auf dem schnellen CI-Runner (Run 44026690544, 844x390: `hilfe-leitung`, `rechtliches-leitung` und die Leitungs-Tests danach, Fehler `waitForSelector(".m-tabs, .kopfleiste")` nach der Anmeldung). Behebung ohne Änderung der Bremse und ohne Gate-Änderung: `barrierefreiheit-flaechen.spec.mjs` meldet sich je Rolle und Viewport einmal an (zwei Tests je Viewport: Planung, Leitung) und prüft die Flächen nacheinander; jede Fläche behält Namen, Ergebnisdatei und Ausnahmen, ein Fund bricht die übrigen nicht ab. Das senkt die Leitungs-Anmeldungen der Suite je Viewport von 7 auf 3. Gesamt jetzt 16 statt 56 Läufe, aber dieselben 56 axe-Prüfungen.

Lauf mit den Ausnahmen (lokal, Windows, einzeln nacheinander): **56 von 56 bestanden** (alle acht Viewports, 19,2 min) plus die Listenprüfung (1 bestanden).

## 5. Offen

- ~~Ausnahmen abbauen (WP-40/WP-21): Namensschema Kontoknopf und Plan, Schichtkarte „Mein Plan“.~~ Erledigt 2026-11-19
  (WP-40, P2-11 Option A), siehe Abschnitt 6.
- Weitere Flächen: Anträge, Tauschbörse, Personal, Prüfung, Abrechnungsdaten, Hilfe, Rechtliches und Lagebild sind in der Suite (siehe 4b); offen bleiben die Betreiberkonsole (eigener Zugang, eigener Betrieb) und weitere Verwaltungsansichten. Offline: Stempeln ohne Netz deckt B7 der Abnahme B ab; weitere Offline-Fälle brauchen eine Fachvorgabe.
- Erster Lauf auf dem GitHub-Runner (Chromium-Download) steht mit dem PR aus.

## 6. WP-40: Abbau aller axe-Ausnahmen (P2-11 Option A, 2026-11-19)

Betreiberentscheidung 2026-11-18: zugängliche Namen korrigieren, verschachtelte Bedienelemente beseitigen, Ausnahmen nach
Korrektur streichen, keine Abschwächung der Prüfungen. Alle 16 Einträge in `e2e/axe-ausnahmen.json` sind gestrichen; an
Gate, Regeln, Tags und Viewports ist nichts geändert. Ursachen und Korrektur (nur Markup/ARIA, keine Logik):

| Ursache (Regel) | Flächen | Korrektur |
|---|---|---|
| Kontoknopf `.avatarknopf`: sichtbar Initialen, Name „Konto: Name“ (label-content-name-mismatch) | alle Flächen mit Kopfleiste | Name `„<Initialen>, Konto <Name>“` (`src/gestalt/rahmen.jsx`) |
| Suchknopf `.suchknopf`: sichtbar „Suchen … Strg K“, Name „Suchen (Strg K)“ (axe streicht Klammerinhalt) | ab Tabletbreite | Name „Suchen, Strg K“, dazu `aria-keyshortcuts` |
| Monatsplan-Raster: Kopfzellen („So 01“), Einheitszellen (Kürzel, „2 ab“), Besetzungszellen („3/4“) mit abweichendem Namen | plan-planer, plan-leitung, plan-betriebsrat | Name beginnt mit dem sichtbaren Text, danach die Erklärung; Kopf weiter mit „Tag · “ (`src/ansichten/monatsplan.jsx`) |
| Tageskarten der Wochenliste (schmale Monatsplanansicht): ganze Karte als Knopf mit Name nur des Kopfes | plan-* an schmalen Viewports | Maus öffnet weiter über die ganze Karte; Bedienelement für Tastatur und Vorlesesoftware ist die Kopfzeile, Name = ihr sichtbarer Text (`src/ansichten/wochenliste.jsx`) |
| Personenzellen `td[role=button]` „Name öffnen“ bei sichtbarer Funktion/Rolle; Tageszellen ohne Kürzel im Namen | plan-subplaner, personal-leitung | Personenzelle ohne eigenen Namen (Inhalt ist der Name); Tageszelle beginnt mit dem Kürzel (`einsatzplan.jsx`, `personal.jsx`) |
| Achtungszeilen im Lagebild: Name „Datum: Titel“, sichtbar „Titel Datum“ | abnahme-b-lagebild-planer | Zeile ohne eigenen Namen (`src/ansichten/lagebild.jsx`) |
| Karte „Zeiten bestätigen“ in Mein Plan: Knopf mit Zeile `role=button` darin (nested-interactive); axe zieht die innere Zielfläche von der äußeren ab, daher der 17-px-Streifen (target-size) | plan-mitarbeiter | innere Zeile ohne Bedienung, nur die Karte ist Knopf (`src/ansichten/mobil.jsx`) |

Nach Review (#389): Der Fokusrahmen der Wochenlisten-Kopfzeile liegt innen (`outlineOffset: -3`), weil die Karte mit
`overflow: hidden` abschneidet (WCAG 2.4.7). Vorsorglich gleich behandelt, obwohl die Suite diese Ansichten nicht abdeckt:
Zeitachse (Tageszellen), Jahresansicht (Personenzeile), Bereitschaft (Tageszeile) und „Tag öffnen“ bei offenen
Krankmeldungen („Tag öffnen: <Datum> in der Planung“).

Absicherung ohne Browser: `pruefungen/wcag-wp40.test.js` (Abschnitt P2-11; bildet die Wortfolge-Prüfung von axe 4.14 nach
und verlangt eine ganz leere Ausnahmeliste). Gate bleibt der Browser-axe-Lauf der CI an allen acht Viewports; lokal liefen
1024x768 (alle betroffenen Flächen) und 390x844 (plan-planer, plan-mitarbeiter), Ergebnisse im PR. `target-size` auf
plan-mitarbeiter ist für die Telefone quer (feste untere Leiste) nur durch die CI belegbar.

Nachtrag 2026-11-20: `target-size`/Telefon-Viewports: an allen acht Viewports durch die CI belegt (browser-abnahme beider Läufe auf `96550b70` grün; Läufe 44602429299 und 44602446785).

## 7. Echtserver-Modus (2026-11-29, Vorbereitung der Vollauslieferung)

Der Standard bleibt: `npm run e2e` läuft nur gegen den eigenen Wegwerfserver auf 127.0.0.1 und verweigert die Variablen dieses
Abschnitts. Für die Prüfung am ausgelieferten Stand gibt es einen ausdrücklich bestätigten, nur lesend und im eigenen Testbetrieb
schreibenden Teilsatz (`npm run e2e:echtserver`, `werkzeug/e2e-echtserver.mjs`, `playwright.echtserver.config.mjs`, Logik in
`e2e/echtserver.mjs`, Konfigurationstest `pruefungen/e2e-echtserver-modus.test.js`).

- **Opt-in, kein stiller Produktionstest:** `E2E_BASIS_URL` (nur `https://<hostname>`, keine IP, kein localhost, kein Punkt am Ende, kein Pfad; ein Port in der Adresse ist erlaubt, die Bestätigung nennt nur den Hostnamen ohne Port) und
  `E2E_ECHTSERVER_BESTAETIGT` mit genau demselben Hostnamen. Fehlt die Bestätigung oder weicht sie ab, startet nichts (Exit 2).
  Kein lokaler Webserver, kein Container, kein Bau; keine Mischung mit `E2E_EXTERN_ADMIN`.
- **Zugänge nur aus der Umgebung:** `CENTRIC_E2E_ZUGAENGE` (JSON `{rolle: code}` für mitarbeiter, subplaner, planer, leitung, betriebsrat;
  optional weitere Schlüssel `rolle~2` für die Anmeldebremse je Code). Nie im Repository, in Argumenten, Logs oder Berichten; ein
  Betreibercode wird abgelehnt. Erlaubt sind nur die fünf Rollen und `rolle~2` bis `rolle~4`, jeder andere Schlüssel ist ein Fehler. Fehler beim Eintragen des Codes in das Anmeldefeld (Playwright schreibt den Wert sonst ins Aufrufprotokoll) werden ohne den Wert neu geworfen (`zugangEintragen`). Die Zugänge beschafft der Betreiber über einen sicheren Kanal (Betreiber-Checkliste im Abschnitt „Vollauslieferung“ von `BETREIBERAUFGABEN.md`, sobald gemergt).
- **Synthetischer Testbetrieb:** Betriebsname mit Präfix `ZZ-E2E-`. Die Vorabprüfung (nur Produkt-API: `/gesund`, Anmelden, Bestand lesen,
  Abmelden) bricht ab, wenn irgendein Zugang (auch `rolle~2` bis `rolle~4`) zu einem anderen Betrieb gehört; Weiterleitungen gelten als Fehler (Anmeldecode geht nie an einen anderen Host). Die Suite legt keinen Betrieb an und löscht keinen
  (keine Ablage-Schreibzugriffe; der Betreiber legt ihn in der Betreiberkonsole an). **Aufräumen:** Der tägliche Löschlauf
  (`server/lib/aufraeumen.mjs`, W-7) löscht nur selbst angelegte Testbetriebe (Raum mit Präfix `t-`, `status: "test"`, 30 Tage plus 90 Tage); ein
  vom Betreiber angelegter Raum `zz-e2e-…` wird davon NICHT erfasst und wird nach der Abnahme in der Betreiberkonsole gelöscht
  (`/api/raum-loeschen`, Bestätigung durch Wiederholen des Raumnamens).
- **Teilsatz** (`ECHT_SPECS`): `echtserver-grundprobe` (Anmeldung und Hauptansicht je Rolle, Rollenmatrix, Laden, Speichern als
  Dienstart hin und zurück, nur im gekennzeichneten Betrieb), `barrierefreiheit` (axe serious/critical, Anmeldung und je Rollenfamilie
  eine Ansicht), `v4-variablen` (V4-Design, hell/dunkel), `wcag-320`, `pwa-dienstarbeiter` (erlaubt den Dienstarbeiter selbst über
  `test.use`, https ist ein sicherer Ursprung; schreibt nichts). Viewports 390x844, 768x1024, 1024x768, ein Arbeiter. Ausgelassen:
  Betreiberkonsole und alle Specs, die Betriebe oder Bestandsdaten anlegen. Ohne Testbetrieb und Zugänge läuft nichts.
- **Echtserver-Unterschiede zum lokalen Lauf:** keine erfundene Herkunft (`X-Forwarded-For` setzt der Proxy; weder die Hilfen noch die Specs senden den Header im Echtserver-Modus), echte Uhr (Versatz 0), eigene
  Ergebnisdatei `e2e/ergebnisse/ergebnis-echtserver.json` (ignoriert, ohne Zugangswerte).
- **Zugangsbeschränkung am Proxy (2026-11-30, `docs/CADDY-UND-XFF.md` Abschnitt 8):** Ist die ganze App für die Live-QA hinter Caddy gesperrt,
  zusätzlich `CENTRIC_APP_ZUGANG=<64 Zeichen 0-9a-f>` setzen (derselbe Wert wie in der Caddy-Site; nur aus der Umgebung, z. B. `read -rs`).
  Der Browserkontext bekommt ihn als Cookie `centric_zugang` (`context`-Fixture in `e2e/hilfen.mjs`; Navigation, Dienstarbeiter und Manifest
  tragen es), Node-Aufrufe (Vorabprüfung, Grundprobe, Dienstarbeiter-Spec, Befüllung) als Kopf `x-centric-zugang` (`mitAppZugang`,
  `appZugangKopf` in `e2e/echtserver.mjs`), nur an genau den Ursprung der Basis. Andere Form: Abbruch vor jedem Netzaufruf (Exit 2), Meldung
  nur mit der Länge. Der Wert erscheint in keiner Ausgabe. Fehlt die Variable bei aktiver Sperre, meldet die Vorabprüfung „/gesund: Status 403
  (Zugangsbeschränkung des Proxys?)“. Ohne die Variable bleibt alles wie oben. Die Guards (https, exakter Hostname, ZZ-E2E-Vorabprüfung,
  `redirect: "error"`) sind unverändert. Smoke von außen: `CENTRIC_APP_ZUGANG` gilt dort ebenso (`deploy/deploy-smoke.mjs`).
- **Befüllung des Testbetriebs** (`npm run e2e:echtserver-testbetrieb`, `werkzeug/echtserver-testbetrieb.mjs`, Logik `e2e/testbetrieb.mjs`, Test `pruefungen/e2e-testbetrieb-seed.test.js`):
  füllt den vom Betreiber angelegten, noch LEEREN Betrieb `ZZ-E2E-…` für die Live-QA mit erfundenen Daten, ausschließlich über die Produkt-API mit dem Zugang der
  Rolle Leitung (GET und PUT `/api/bestand`, genau der Weg der Oberfläche; kein Betreibercode, kein Ablagezugriff, kein Anlegen oder Löschen von Betrieben). Dieselben Wachen wie
  die Suite (https, bestätigter Hostname, kein Redirect, Zugänge nur aus der Umgebung, Vorabprüfung für JEDEN Zugang inklusive `rolle~2` bis `rolle~4`); dazu bricht es ab, wenn eine
  Person ohne Namenspräfix `ZZ-E2E`, eine Mailadresse außerhalb von `@example.invalid`, eine fremde Einheit, Abwesenheit, Vorgabe oder Einteilung oder ein freigegebener Monat
  vorhanden ist. Aufrufe: `-- --trocken` (nur Konfiguration, kein Netz), `-- --pruefen` (liest nur und nennt, was geschrieben würde), `E2E_TESTBETRIEB_BEFUELLEN=ja` (schreibt;
  ohne diese Variable passiert nichts). Optional `E2E_BEZUGSDATUM=JJJJ-MM-TT`, sonst das Datum aus dem Date-Header des Servers; der Planmonat ist der Monat danach und bleibt
  nicht freigegeben.
  - **Was gesetzt wird** (je Schritt ein Speichern, danach frisch gelesen; nur Fehlendes mit festen Kennungen `ze2e-…`, ein zweiter Lauf schreibt nichts): eine zweite Einheit und zwölf
    Personen (Vorname `ZZ-E2E`, Mail `zz-e2e-NN@example.invalid`, Qualifikationen aus dem Katalog des Betriebs); Bedarf je Tag für F, S, N (nur wo er noch auf Null steht) und die Dienstart
    Rufbereitschaft (Form `ruf`); vier Abwesenheiten (Urlaub, Schulung; nie Krank); ein Plan für den Planmonat (Mo bis Do, Wechsel F, S, N, frei; einzelne Lücken bleiben offen);
    zwei aktive Planer-Vorgaben. Die Planungsreife meldet für das Ergebnis „bereit“ (Test).
  - **Nicht gesetzt, mit Grund** (Ausgabe „nicht gesetzt: <Bereich>, <Grund>“): `kiSteuerung` (Hauptschalter, Frage zur Mitbestimmungsvertretung, Planerschalter, Modus). Der Server nähme den Wert
    von der Leitung über `PUT /api/bestand` an (kein Betreiberrecht nötig), aber die Karte „Intelligence: Steuerung“ ist noch gesperrt (`KI_STEUERUNG_PROZESS="aus"`), und die Antwort auf die Frage
    nach der Mitbestimmungsvertretung gibt die Leitung selbst; das Werkzeug setzt sie bewusst nicht (der Planer ist seit 2026-11-30 global an, `PLANER_AN=true`). Einrichtung: Abschnitt
    „Einrichtung eines Testbetriebs für den Planer“ unten. Ebenso gemeldet: fehlen die Dienstarten F, S, N (andere
    Betriebsform), wird nichts erfunden; lehnt der Server einen Bereich ab oder verlangt eine Bestätigung, steht der Bereich als „nicht gesetzt“ da (nie automatisch bestätigt; Exit 1).
  - **Grenzen des Wiederholens und Bekannte Eigenheiten (V-12, Korrektur nach Review):** (1) Eine **Teilspeicherung** der Oberfläche wird bewusst ignoriert; das Werkzeug sendet immer das volle `PUT /api/bestand` (der Weg der Leitung), nie einen Teilstand. (2) „Ein zweiter Lauf schreibt nichts“ gilt **nur innerhalb desselben Monats**: Ein Lauf im neuen Monat hat einen neuen Planmonat und schreibt einen weiteren Plan (ohne Abwesenheiten) zusätzlich zum alten. (3) **Von Menschen gelöschte** `ze2e-…`-Einträge (Personen, Abwesenheiten, Vorgaben, Einteilungen) legt ein neuer Lauf wieder an, weil das Werkzeug nur auf die festen Kennungen schaut. (4) `E2E_BEZUGSDATUM` wird gegen das Serverdatum geprüft: liegt der Monat des Bezugsdatums vor dem Monat des Servers, bricht der Lauf ab, ohne zu schreiben (auch bei `--pruefen`). (5) Die Vorabprüfung der Anmeldungen bricht nach der **ersten** Ablehnung (401/403, ebenso bei 429) sofort ab: „Zugang abgelehnt: <Schlüsselname>; Lauf abgebrochen, keine weiteren Versuche“ (nie ein Wert), damit veraltete Codes keine Fehlversuche je Herkunft sammeln und den Betreiberzugang vom selben Rechner nicht mitsperren. (6) Fehlertexte werden erst maskiert, dann auf 200 Zeichen gekürzt (nie umgekehrt), damit an der Schnittkante kein Bruchstück eines Zugangscodes bleibt.
  - **Bremse:** wenige Anfragen (je Schritt ein Lesen und ein Schreiben, 1,5 s Pause), bei 429 Wartezeit nach `Retry-After` (höchstens 120 s, drei Wiederholungen).
  - **Einrichtung eines Testbetriebs für den Planer (V-12, Stand 2026-11-30, Betreiberauftrag Planer-Aktivierung):** `PLANER_AN` und `PLANER_AGGREGATE_AN` sind im Code an; je Betrieb
    rechnet der Planer erst, wenn ALLE folgenden Voraussetzungen erfüllt sind (sonst 409 `planer-im-betrieb-aus`, `planer-pausiert` oder 422 `nicht-planungsreif`; belegt am echten
    `node server.mjs` in `pruefungen/intelligence-planer-testumgebung.test.js`, Abschnitt 4):
    1. **Leitungszugang mit persönlicher Kennung:** ein Zugang der Rolle Leitung (oder Planung für Vorschlag und Übernahme; die Einrichtung selbst nur Leitung, `KI_RECHTE`), an eine Person
       des Betriebs gebunden (der Verbessern-Weg verlangt eine Benutzerkennung im Betrieb, sonst `benutzerkennung-fehlt`); kein Betreibercode, kein Demozugang.
    2. **Hauptschalter an** und 3. **Frage nach der Mitbestimmungsvertretung beantwortet** — beides in EINEM Speichern, weil der Hauptschalter ohne beantwortete Frage abgewiesen wird.
       Bedeutung der Antwort: „nein“ erklärt die Leitung, dass es im Betrieb keinen Betriebsrat, Personalrat und keine Mitarbeitervertretung gibt; dann gibt es keine automatische Pause.
       Für einen **synthetischen** Testbetrieb ist „nein“ zutreffend. „ja“ setzt der Server sofort eine Pause der Leitung (`leitungPause`); der Planer bleibt pausiert, bis die Leitung sie
       mit dem gesehenen Stempel (`am`, `nr`) aufhebt — im echten Betrieb erst nach geklärter Mitbestimmung. Die Antwort ist eine Erklärung der Leitung, keine Rechtsbewertung.
    4. **Planerschalter an** (`planerSchalter`; in der Oberfläche unter „Planer“ in den Einstellungen, `src/ansichten/planer-steuerung.jsx`); Modus ohne Angabe = Knopfdruck.
    5. **keine Pause** (weder `pause` des Betriebsrats noch `leitungPause`; ein unlesbarer Stand zählt als Pause).
    6. **Planungsreife** des Monats (Personen, Dienstarten mit Bedarf, aktive Vorgaben ohne Entwurf; die Befüllung oben liefert sie) und ein **künftiger, nicht freigegebener Monat** in einem
       Betrieb, in dem die **Planfreigabe wirkt** (Pflicht oder mindestens ein freigegebener Monat). Sonst sperrt die Sichtbarkeitssperre T0 (`planer-aktion.mjs` `sichtbarGrund`): ein
       veröffentlichter Monat ergibt 409 `monat-veroeffentlicht` (Hinweis `entwurfsweg`), ein Betrieb ohne Planfreigabe 409 `plan-sichtbar` (Hinweis `planfreigabe`). Die Übernahme schreibt
       damit nur in Entwurfsmonate und versendet keine Mitteilung (`mitteilungen.versandt: false`).

    **Weg in der Oberfläche (PR `acc45/ki-steuerung-bedienweg`):** Einstellungen → „Planer: Voraussetzungen im Betrieb“ (Frage, Hauptschalter, Pause der Leitung,
    Protokoll; `src/komponenten/ki-grundlagen.jsx`), danach der Planerschalter in der Planer-Karte darüber. Browserprobe: `e2e/intelligence-ki-grundlagen.spec.mjs`.
    **Weg über die API (vorher und weiterhin möglich)** (kleinste Alternative ohne Oberflächenänderung, keine neue Route, kein neues Recht): die Leitung
    liest `GET /api/bestand`, setzt im eigenen Betrieb `einstellungen.kiSteuerung` auf die Absicht `{ "betrieb": { "an": true }, "betriebsratFrage": { "antwort": "nein" }, "planerSchalter": { "an": true } }`
    und schreibt mit `PUT /api/bestand` (Rumpf `{ bestand, etag }`) zurück — derselbe Weg, den die Karte nutzt (`src/lib/ki-steuerung-aktionen.js`). Der Server stempelt Rolle und Zeit
    selbst und führt das Protokoll; Planung oder andere Rollen können die Steuerung so nicht ändern (ihre Absicht zählt nicht). `werkzeug/echtserver-testbetrieb.mjs` setzt `kiSteuerung`
    bewusst NICHT; der Schritt ist eine eigene, bewusste Handlung der Leitung (Betreiberaufgabe, `BETREIBERAUFGABEN.md`). Warum die Karte nicht einfach auf „an“ gestellt wird:
    `RELEASE-PROZESS.md` §10.1 Zeile F1 (sie zeigte 18 Funktionsschalter ohne Implementierung).
  - **Belegt und nicht belegt:** Fake-Server und der echte Handler (Wegwerf-Ablage) nehmen die Fixtures an (Leitung, fünf Speichern, zweiter Lauf ohne Schreiben); gegen einen echten Server mit Proxy lief
    es noch nie. Aufräumen wie oben: Betrieb in der Betreiberkonsole löschen, Codes widerrufen.
- **Produktionsimage unberührt:** `e2e/`, `werkzeug/e2e-echtserver.mjs` und die Playwright-Konfigurationen stehen in der
  Bau-Stufe nicht in der Endstufe des `Dockerfile` (nur `server`, `vendor`, `dist` und namentlich genannte Werkzeuge) und `.dockerignore`
  schließt `e2e` und `werkzeug/*` aus; der Konfigurationstest prüft das.
- **Belegt und nicht belegt:** Konfiguration, Zugangsschutz und Vorabprüfung sind durch den Konfigurationstest belegt; die Grundprobe lief lokal gegen den
  Wegwerfserver (7 von 7, Projekt 1024x768, Windows, 2026-11-29). Der Teilsatz lief noch **nie gegen einen echten Server** (kein https-Ziel in dieser Umgebung); die Vorabprüfung
  gegen eine nicht erreichbare Adresse bricht wie vorgesehen ohne Zugangswerte in der Ausgabe ab. Der erste echte Lauf ist Teil der Live-Abnahme.
