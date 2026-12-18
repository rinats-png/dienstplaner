# Designreferenz und Abdeckungsmatrix (07.12.2026)

Bestandsaufnahme ohne neue Prüfläufe, Stand `acc45/steuerung-archiv` bfc617af. Keine neue Markenfestlegung.

## 1. Verbindliche Referenz

- **Verbindlich (Betreiber 03.12.):** `design/referenz/` – „CENTRIC _ Neues Design.html“ (hell) und „…(1).html“ (dunkel), je 47 Ansichten, PNG unter `ansichten/` (`design/referenz/README.md`, `docs/CENTRIC-AUFTRAG.md`).
- **Umsetzung:** `src/v4/` (Tokens aus der Referenz, Instrument Sans, Petrol), Navigation `src/app/navigation.js`; Website `website/build.py` auf denselben Tokens.
- **Nachrangig:** `design/v4-glass/` (Stand 20.11.; Token-Version 1, Marken-SVGs). **Historisch:** V3 (`design/app/`, `design/canvas/`, `website/quelle/` unter `design/`).
- In den neueren Betreiberentscheidungen (05.–07.12.) wurde per Stichwortsuche keine Änderung der Referenz gefunden. In den Nachbarverzeichnissen `dienstplaner-integration` und `dienstplaner-api` wurde keine neuere Referenz gefunden (Integration: HTML byte-gleich).

### Widersprüche (zu bereinigen)

1. `design/README.md` nennt V4 Glass maßgeblich und kennt `design/referenz/` nicht; darunter stehen noch V3-Tabellen mit „maßgeblich“.
2. `design/v4-glass/DESIGNSYSTEM.md` schreibt Inter vor; App und Website nutzen Instrument Sans.
3. `design/v4-glass/README.md` nennt die Umsetzung „steht noch aus“.
4. `website/README.md` nennt als Live-Stand noch V3 (04.11.); laut `docs/CENTRIC-STAND.md` ist seit 03.12. die Quelle 813555b9 ausgeliefert.
5. `docs/CENTRIC-STAND.md` führt als Produktion `df2b4101`; laut Auftrag zu dieser Aufnahme läuft `5b70b60a` (hier nicht live geprüft).

### Fehlende Referenzen

Keine Referenzansicht für: Anmeldung/Registrierung/Onboarding, Kontowiederherstellung, Betreiberkonsole, Intelligence, Branchenmodule, Betriebsrat-Ansichten, Monatsabschluss als eigene Fläche, Hauptwebsite, Tablet. Telefon nur 4 Ansichten (390×844). Dort gelten Tokens, Komponenten und allgemeine Qualitätsregeln.

### Produktion gegen Entwicklung

`5b70b60a` liegt auf der Hotfix-Linie (Abzweig `90c04c40`, 18 Commits nicht im Entwicklungsstand). `src/v4/`, Navigation, `design/` und `website/` sind gleich. Unter `src/` weichen 46 Dateien ab (+1223/−116): vor allem Art der Vertretung, Zuständigkeiten, Vertragsdaten und Aufbewahrungsregister (Betreiberkonsole), Klärungsbericht, Hinweise (JArbSchG, Krankmeldung), veraltete Folgemonate. Ein Teil ist laut Commit „dunkel“ (Schalter aus). Befunde aus dem Entwicklungsstand gelten daher nicht ungeprüft für die Produktion.

## 2. Abdeckungsmatrix

**Rollen:** L Leitung, P Planung, S Schichtverantwortung (subplaner), M Beschäftigte, B Betriebsrat, O Betreiber, – ohne Anmeldung. Rollenangaben sind die Navigationssicht; verbindlich bleiben `RECHTEMATRIX.md` und der Server.
**Zellen:** Desktop / Tablet / Smartphone, je hell+dunkel. **N** = automatisierter Browsernachweis in beiden Themen vorhanden (Spec im Repo; hier nicht erneut ausgeführt); **h** = nur hell; **T** = Teilfläche; **o** = offen. N heißt axe/Layout, nicht Designabnahme und nicht Live-Nachweis. Alle Browserprüfungen: nur Chromium.
**Schalter:** „aus“ = Code-Vorgabe laut `RELEASE-SCHALTER.json`; Produktionswerte wurden nicht geprüft.

**Belege:** W = `wcag-matrix` (320/390/768/1440, hell+dunkel) · V = `v4-visuell` (375/1280, Beschäftigte 375/1024, hell+dunkel) · D = `dunkel-flaechen` (320–1440, hell+dunkel) · A = `barrierefreiheit[-flaechen]` (360–1024 und quer) · F = `v4-3b-*-form` (390/1024, nur Form) · R = Referenzabgleich `docs/kennzahlen/design.json` (47/47 umgesetzt, 12 deckungsgleich, 35 geringe Abweichung; lokal 03./04.12., hell, 1440 bzw. Telefon 390). Spec-Namen ohne `.spec.mjs` unter `e2e/`.

| Bereich (Quelle: View-ID / Datei) | Rollen | Schalter | Prüfungen / Altnachweis | D | T | S |
|---|---|---|---|---|---|---|
| Anmeldung (`src/main.jsx`) | – | – | V, A | N | h | N |
| Registrierung, Selbststart | –, O | `SELBSTSTART*`, `PUBLIC_REGISTRATION` aus | `schalter-registrierung-w5` (390/1440), F einstieg | h | o | h |
| Onboarding (Tour, `src/lib/tour.js`) | alle | – | kein eigener Spec gefunden | o | o | o |
| Dashboard (`start`, `lage`; Telefon Heute) | L P S M B | – | W, V (M), R | N | N | N |
| Monatsplan (`plan`) | L P S B | Teilen aus: `PLAN_NACHTRAG` | W, V, R, F plan | N | N | N |
| Jahr, Zeitachse (`jahr`, `zeitachse`) | L P S B | – | R | h | o | o |
| Personaleinsatz (`einsatz`) | L P S B | – | W (P), R | N | N | N |
| Personal (`personal`) | L P S B | Import: `IMPORT_AKTIV` aus | W (L), V, A, R, `a11y-1/2`, `import-*` | N | N | N |
| Schichtmodelle, Dienstarten (`folge`, `dienste`) | L P | `SCHICHTMODELL_*` aus | `imp6-schichtmodelle`, R; D (Wirkungsbeginn, T) | h | o | o |
| Zeiterfassung (Telefon Heute, Stempelbefunde) | M L | `STEMPEL_SEGMENTWEISE` aus | `hauptfunktionen-zeit-abrechnung`, D (Befunde), F zeit | T | T | T |
| Monatsabschluss | L | `ABSCHLUSS_*` aus | D (Hinweis, Verlaufsvermerk) | T | T | T |
| Abwesenheiten, Anträge (`antraege`, Anliegen) | L P S M | – | W (P, M), V, A, R | N | N | N |
| Urlaubsplanung (in Jahr/Anträge) | L P S M | – | Abläufe in `abnahme-*`; keine Flächenprüfung | o | o | o |
| Tausch, offene Schichten, Wünsche, Notrufe | L P S M | – | A (Tauschbörse), R | h | h | h |
| Qualifikationen, Nachweise, Kompetenzen | L P S B | – | R | h | o | o |
| Lohnexport (`abrechnung`, `mitnahme`) | L | `LOHN_*` aus | `exportwege-w5`, A, D (Zuschläge), R | T | T | T |
| Arbeitnehmervertretung (`brauswertung`, `brmodule`) | B | `BR_*`, `VERTRETUNG_*` aus | W (Start, Plan, Auswertung); `brmodule` und dunkle Flächen offen | T | T | T |
| Kontowiederherstellung | –, L, O | `KONTOWIEDERHERSTELLUNG*` aus | kein UI-Flächennachweis gefunden | o | o | o |
| Intelligence (Planer, Verbessern, KI-Grundlagen) | L P | Steuerung je Betrieb; Stand nicht geprüft | `intelligence-*` (axe; Themen/Breiten nicht belegt) | h | o | o |
| Branchenmodule, 12 (siehe unten) | L P; S M B teils | je Betrieb | `branchenmodule-ablauf/-rest`, F branchenmodule (390/1024) | h | h | h |
| Betreiberkonsole (`NAV_BETREIBER`) | O | teils aus (Vertragsdaten) | V (Pakete), D (Selbststarts), F betreiber | T | T | T |
| Einstellungen (`einstellungen`) | alle | – | W (L), V, A, R | N | N | N |
| Prüfung, Untergrenzen, Belastung u. a. | L P S (B teils) | `KLAERUNGSBERICHT` aus | W (L: Prüfung), A, R | T | T | T |
| Hilfe, Handbuch | alle | `HILFE_ASSISTENT` aus | A, R | h | h | h |
| Übrige: Übergabe, Aushang, Dienstbuch, Bereitschaft, Betrieb, Datenschutz, Rechtliches u. a. | je Navigation | – | R; A (Rechtliches); `w153-loeschlauf-axe` (T) | h | o | o |
| Hauptwebsite (`website/`) | – | – | `website-pruefsatz`; Live-Prüfung 03.12.: 15 Seiten × 4 Breiten × hell/dunkel | N | N | N |
| PWA (installiert, offline) | alle | – | `pwa-dienstarbeiter` (320/390, Chromium); echte Geräte offen | o | o | T |

**Branchenmodule** (`server/lib/branchenmodule.mjs`, Masken `src/module/`): posten, wachbuch, objektbericht, bereichsplan, pflegequal, bereitschaftsdienst, geteilterdienst, funktionsdienst, rotation, anlagen, maschinenqual, kontimodelle. Ablauf-E2E vorhanden; Themen- und Tablet-Nachweis je Modul offen.

**Querschnitt offen:** Safari/WebKit und Firefox; Dunkelabgleich gegen die dunkle Referenz; Extremdaten, Leer- und Fehlerzustände; Rolle S in W/V; Live-Nachweis der App je Thema. Altnachweise gelten weiter, solange die Fläche unverändert ist; nicht wiederholen, sondern nur geänderte Flächen nachprüfen.

## 3. Vorschlag erste Prüfung (4 Bereiche)

Synthetische Daten, Stand `5b70b60a` und Entwicklung getrennt benennen; 1440, 768, 390; hell und dunkel; vorhandene axe-Läufe nicht doppeln.

1. **Monatsplan (L, P, B):** meistgenutzte und dichteste Fläche. Neu zu prüfen: lange Namen, viele Personen, Lesbarkeit auf Tablet/Telefon, Dunkelabgleich mit der Referenz.
2. **Beschäftigten-Telefonschale (Heute, Plan, Anliegen) einschließlich Stempeln:** größte Nutzergruppe; Referenz vorhanden. Neu: Dunkelabgleich, Fehler-/Offline-Zustände, echte PWA.
3. **Anmeldung, Registrierung, Kontowiederherstellung:** erster Eindruck, ohne Referenz, Nachweise lückenhaft (Wiederherstellung dunkel geschaltet: nur lokal).
4. **Zwei Branchenmodule (wachbuch am Telefon, pflegequal am Desktop):** ohne Referenz und Themennachweis; zeigt, ob das Muster der übrigen zehn trägt.
