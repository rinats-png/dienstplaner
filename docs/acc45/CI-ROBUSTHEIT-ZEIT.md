# CI-Robustheit: Uhr, feste Tage und Zufallskennungen (R2)

Stand: 2026-12-01, Basis `integration/release-v4` (aff1f22c), Branch `acc45/ci-robustheit`.

Anlass: Am 01.12.2026 kippten Tests am Datumswechsel (rechte.mjs S5 mit festem „künftigem“ Tag, Sicherungstest-Maske
`2026-12-0`, Zeitmasken `\d{2}\.\d{2}` ohne einstellige Tage), und D8 kippte zufällig (~0,56 %), weil
`not.toMatch(/z9|"m2"/)` auf JSON mit zufälliger Anfragekennung lief. Hier steht, was an den übrigen Verdachtsstellen
geprüft wurde, wie, und mit welchem Befund. Geändert wurde nur, was belegt kippt.

## Vorgehen

- **Analyse je Fundstelle:** Woher kommen die Werte im geprüften JSON (feste oder zufällige Kennung, echte oder feste
  Uhr, Uhr im Test oder im Server)? Welche Bedingung würde die Aussage kippen lassen?
- **Datumssimulation für Unit-Tests:** Uhrversatz per `NODE_OPTIONS=--import=<zeitversatz.mjs>` mit
  `ZEITVERSATZ_ZIEL=<ISO>`: `Date`/`Date.now()` springen beim Prozessstart auf das Ziel und laufen danach weiter
  (kein Einfrieren). Wirkt auch in den vitest-Forks (nachgewiesen: Ausgabe `[zeitversatz] pid … jetzt=2026-12-02T10:00:00Z`
  je Fork). Tests mit eigener fester Uhr (`vi.useFakeTimers`) bleiben davon unberührt.
- **Datumssimulation für HTTP-Skripte:** `node pruefungen/serverlauf.mjs <skript>` mit demselben Uhrversatz; der Server
  (`spawn` mit `{...process.env}`) und das Prüfskript erben ihn, beide Prozesse laufen also auf derselben verschobenen Uhr
  — so wie in der CI das Docker-Bild und das Skript auf derselben echten Uhr laufen.
- **Grenze der Simulation:** `Intl.DateTimeFormat#format()` **ohne** Argument nimmt die interne Uhr, nicht das ersetzte
  `Date.now`. Im Server und in den geprüften Skripten kommt das nicht vor (überall `format(new Date())` bzw. `format(d)`).
- Zeitpunkte: 2026-12-02 12:00 Berlin, 2026-12-21 (nach dem festen Urlaubstag 12-20), 2026-12-31 23:30 Berlin
  (22:30Z), 2027-01-01 00:30 Berlin (2026-12-31T23:30Z, UTC-Tag ≠ Berliner Tag), 2027-03-28 03:30 Berlin (01:30Z,
  Zeitumstellung), 2027-02-15 bzw. 2027-06-15 (weit nach den festen Tagen; Minderjährigkeit 2009-05-01 endet).

## Belegte Kipper (behoben)

| Fundstelle | Kipp-Bedingung (Beleg) | Behebung | Mutationsgedanke |
|---|---|---|---|
| `pruefungen/modul-posten-berichtigung.test.js` (S, Liste→Liste): `not.toMatch(/a1\||10:00|11:30|po\d/)` auf dem Protokolleintrag, `not.toMatch(/a1\||2026-11-02|po\d/)` auf dem Vermerk | Der Server stempelt `am = jetzt \|\| new Date().toISOString()` (`server/lib/modulschreibwege.mjs`); der Test hatte keine feste Uhr. „10:00“/„11:30“ treffen den eigenen Zeitstempel als HH:MM (je 60 s/Tag) oder MM:SS (je 24 s/Tag), zusammen rund 170 s/Tag ≈ 0,2 % der Läufe; „2026-11-02“ traf am 02.11.2026 ganztägig. **Nachgestellt:** Uhr 2026-12-02T10:00Z → `1 failed \| 24 passed`, Meldung `expected '{"art":"moduldaten-berichtigung",…' not to match /a1\||10:00|11:30|po\d/`. | Feste Uhr im Block S (`vi.useFakeTimers({ toFake: ["Date"] })`, `2026-12-01T08:15:42.000Z`, enthält keinen der gesuchten Werte); zusätzlich `am: UHR_S` an Protokoll und Vermerk erwartet. Regex unverändert. | Mutation im Server (Protokolleintrag bekommt zusätzlich `mutation: "a1\|2026-11-02"`): Test rot (`1 failed`), Leck bleibt erkannt. |
| `pruefungen/sicherung-fehler-differenziert.test.js` (Klasse C aus Review, optional) | Kein Kipper mehr seit 42ab9a77; die Maske ersetzte aber **jeden** ISO-Zeitstempel mit Uhrzeit — ein durchgesickerter Plantag mit Uhrzeit (`"2026-12-03T06:00:00Z"`) in einem anderen Feld wäre mit maskiert worden. | Maske nur noch auf `"zeit":"<ISO>"` (das Feld der Zeile selbst). | Probe: Zeile mit `tag: "2026-12-03T06:00:00Z"` → alte Maske erkennt das Leck nicht, neue erkennt es; saubere Zeile ohne Fehlalarm. Läufe am 2026-12-02 (Zeitstempel beginnt mit `2026-12-0`) grün. |

## Geprüft und stabil

### Feste Tage in HTTP-Skripten (Server mit echter Uhr)

Simuliert mit `serverlauf.mjs` an allen Zeitpunkten oben; alle Läufe bestanden (Zahlen siehe „Läufe“).

| Skript | feste Tage | Befund |
|---|---|---|
| `sicht-schichtverantwortung.mjs` | krank 2026-12-01/02, Urlaubsantrag 2026-12-20/21, Planänderung `a1\|2026-12-01`, Tagesnotiz 2026-12-01 | **stabil.** Die Sichtbarkeit von Einträgen hängt an der Zugehörigkeit am Tag des Eintrags (`umfangImZeitraum`, `sicht.mjs`), das Sichtfenster (−60/+90 Tage um heute) nur an der Person; alle Personen sind ab 2020 unbefristet zugeordnet. Keine Regel sperrt Planänderungen an vergangenen Tagen für diese Rolle, keine Stempel an diesen Tagen (Stempel-Integrität greift nicht). Der Wochentag ist fest (Dienstag), der Sonntagsschutz für a1 greift nie. Beobachtung: a1 (geburtstag 2009-05-01) ist ab 2027-05-01 volljährig — im Lauf 2027-06-15 trotzdem grün. |
| `kalender-rechte.mjs` | Termin 2026-12-01 | **stabil.** Der Termin ist reine Nutzlast des Kalenderabrufs; kein Server-Weg prüft ihn gegen heute. |
| `zustellung-rechte.mjs` | Tausch 2026-12-01 (Interesse a1) | **stabil.** Die Interessenmeldung an einem fremden offenen Tausch prüft nur Sichtbarkeit und Eigentum (`rechte.mjs`), keinen Tag gegen heute; P2-12 prüft nur, ob es den Kalendertag gibt. |
| `schichtverantwortung.mjs` | 2026-10-01 … 2026-11-11 | **stabil.** Schon vergangen und weiter bestanden; keine Rückblick- oder Aufbewahrungsgrenze im Lauf erreicht (auch 2027-06-15 grün). |
| `mandanten.mjs` | 2026-10-01 … 2026-11-04 | **stabil.** Wie oben. |
| `rechte.mjs` (S5) | seit d7f98943 relativ zu heute (`tagS5`) | **stabil** in allen Simulationen (150/150). |

### Ausschlussprüfungen mit festen Tagen gegen Protokolle

| Fundstelle | Befund |
|---|---|
| `intelligence-anheften.test.js:206` `/a1\|2026-12-01/` | **stabil.** Feste Uhr (`vi.useFakeTimers({ now: FEST })`) und gesäter Zufall; der Protokolleintrag hat nur `art, modul, am, von, anzahl` (keine Kennung) — Inhalt deterministisch. |
| `intelligence-anheften.test.js:252` `/a1\|2026-12/` | **stabil.** `modulProtokollZeilen` baut Text aus Art/Anzahl/Rolle, ohne Zeitstempel; feste Uhr. |
| `intelligence-nachrichten-werkstatt.test.js:176` `/Dezember\|2026-12/` | **stabil.** `heute` ist injiziert (`2026-11-02`); die Ausgabe enthält keinen Zeitstempel der echten Uhr — belegt: grün am echten 01.12.2026 und an allen Simulationszeitpunkten im Dezember. |
| `fachpruefung-server.test.js:463` `/f1\|Nf1\|2026-11-26/` | **stabil.** Feste Uhr (2026-11-18); `e` ist `{ verweigert: <fester Text> }` („…außerhalb deines Bereichs…“, `schutzdurchsetzung.mjs`). |
| `modul-posten-berichtigung.test.js:211` | **Kipper**, siehe oben (behoben). |

### Kurze Kennungen in `not.toMatch` auf JSON

| Fundstelle | Befund |
|---|---|
| `fachpruefung-server.test.js:266` `/f1\|Nf1/` | **stabil.** `e` ist bei Abweisung `{ verweigert: <fester Text> }` ohne Kennung oder Zeitstempel; MITTWOCH ist relativ zu heute, taucht aber nicht auf und enthält ohnehin kein `f1`. |
| `intelligence-faktenpaket.test.js:325` `l1\|m1` nach `fold` | **stabil.** Das Audit-Ereignis hat genau `anzahl, art, funktion, kategorien, rolle` (vom Test selbst erzwungen) mit festen Werten. |
| `intelligence-gateway-kern.test.js:450` `l1\|pl1` | **stabil.** Auftragskennungen sind im Test deterministisch (`Testauftrag000001…`, seit dem früheren Befund), Uhr fest (`uhr.t`); `dauerMs` ist eine Zahl. |
| `intelligence-gateway-limits.test.js:180` `p1` | **stabil.** `stand()` liefert nur Zahlen (`anteilMonat, ieMonat, ieTag, laufend`). |
| `bremse-wp47.test.js:189` `p7` | **stabil.** `kennungPerson` ist `s:<sha256-hex16>:<sha256-hex16>` aus festen Eingaben — deterministisch, und Hex enthält kein `p`. |

### Einträge mit echter Uhr

| Fundstelle | Befund |
|---|---|
| `abnahme-a-ablauf.test.js:345` `zeit: new Date().toLocaleString(…)` | **stabil.** Freitext der Freigabe (anderswo im selben Test `"x"`, `"jetzt"`); geprüft wird nur das Vorhandensein der Freigabe, nie der Text. |
| `antrag-kapern-orakel.test.js:513` `jetztText` | **stabil.** Globale feste Uhr (`vi.useFakeTimers` + `setSystemTime(JETZT)`, Zeilen 33/34). |
| `wp48-loeschlauf.test.js:174` Protokoll `zeit` | **stabil** für den Inhalt (Anzeigetext, nicht geprüft). **Offen (gering):** `HEUTE` wird einmal in `beforeAll` mit echter Uhr bestimmt; ein Lauf genau über Berliner Mitternacht würde Client-`HEUTE` und Server-„heute“ trennen. Nicht beobachtet. **Behoben (R2-Sammel-PR):** `beforeAll` friert nur `Date` ein (`vi.useFakeTimers({ toFake: ["Date"] })`, `setSystemTime` 2026-06-15T10:00Z), Raumsperre und Timer bleiben echt; Assertions unverändert, 17/17 grün. |

### Planer-Tests ohne Uhr-Injektion

`intelligence-planer-bericht-ui`, `-lauf-ui`, `-monatswechsel`, `-verbessern-ui`, `-verteilung-anzeige`,
`pruefungsfaelle-verhalten` (MONAT 2026-11): **stabil.** Keine Uhr im Test; die geprüften Funktionen rechnen mit dem
übergebenen Monat. Belegt durch Läufe an allen Simulationszeitpunkten bis 2027-02-15 (Dezember 2026 und Januar 2027
dann vergangen): jeweils 17/17 Dateien, 535/535 Tests grün.

### Weitere bei der Suche gefundene Stellen

| Fundstelle | Befund |
|---|---|
| `objektbericht-dienstzeit.test.js:64` `/06:00\|14:00/` | **stabil.** `r` ist exakt `{ dienstzeit: null, grund: <Konstante> }` (vorher `toEqual`). |
| `monatsabschluss-nachtrag.test.js:347`, `wachbuch-endpunkt.test.js:278` | **stabil.** Feste Uhr im Test. |
| `monatsabschluss-lib.test.js:343` `/2026-10-31\|e-a2/` | **stabil.** `erstellt` injiziert, Inhalt aus festen Daten. |
| `wp48-5-konflikt.test.js:382`, `intelligence-planer-uebernahme-ui.test.js:262` | **stabil.** Muster verlangen `\|` vor dem Datum (Schlüsselform), das kommt in Zeitstempeln nicht vor. |

## Strukturbefund (offen, kein Eingriff)

Der Wächter `prozess-wachen.test.js` (`uhrBefund`) erkennt nur `new Date()`/`Date.now()` **im Testtext**. Der Kipper in
`modul-posten-berichtigung` lag eine Ebene tiefer: Der Test selbst nennt keine Uhr, der aufgerufene Server stempelt mit
der echten. Solche Fälle findet der Wächter nicht. Vorschlag (nicht umgesetzt, eigener Auftrag): Ausschlussprüfungen
(`not.toMatch`) mit Uhrzeit- oder Datumsliteral nur in Dateien mit fester Uhr zulassen.

## Läufe

Alle lokal (Windows, Node 24.18.0), `TZ=UTC npx vitest run <dateien> --maxWorkers=1 --testTimeout=180000`, globaler
Testmutex; HTTP-Skripte über `node pruefungen/serverlauf.mjs <skript>`.

| Lauf | Ergebnis |
|---|---|
| 17 verdächtige Unit-Testdateien, echte Uhr (01.12.2026) | 17/17 Dateien, 535/535 Tests |
| dieselben, Uhr 2026-12-02T11:00Z, 2026-12-31T22:30Z, 2026-12-31T23:30Z, 2027-03-28T01:30Z, 2027-02-15T11:00Z | je 17/17, 535/535 |
| `modul-posten-berichtigung` vor der Änderung, Uhr 2026-12-02T10:00Z | **1 failed**, 24 passed (Kipper belegt) |
| nach der Änderung: `modul-posten-berichtigung` + `sicherung-fehler-differenziert` + `prozess-wachen`, echte Uhr und Uhr 2026-12-02T10:00Z, 2026-12-02T11:30Z, 2026-12-31T23:30Z | je 59/59 |
| Mutation (Server schreibt Person\|Tag ins Protokoll), feste Uhr | **1 failed** (Leck erkannt) |
| HTTP: `sicht-schichtverantwortung` (48), `kalender-rechte` (14), `zustellung-rechte` (30), `schichtverantwortung` (25), `mandanten` (22), `rechte` (150 Prüfpunkte); echte Uhr und Uhr 2026-12-02, 2026-12-21, 2026-12-31T22:30Z, 2026-12-31T23:30Z, 2027-03-28T01:30Z, 2027-06-15 | 42/42 Läufe grün (je Skript alle Prüfpunkte bestanden, 0 fehlgeschlagen) |
