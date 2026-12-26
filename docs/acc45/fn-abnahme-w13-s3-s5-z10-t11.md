# W13-FN-ABNAHME — Fachliche & Desktop/Mobil-Abnahme (S3, S5, Z10, T11)

- **Datum (UTC):** 2026-12-21
- **Basis-Commit / Branch:** `a8e2b18ec` auf `ag/w13-fn-abnahme`
- **Umgebung:** Ausschließlich lokal auf `127.0.0.1` mit synthetischen Wegwerfdaten und isolierten Testräumen (keine Kundendaten, keine VPS- oder Produktionsänderungen).
- **Wichtige Einordnung zu `docs/kennzahlen/funktionen.json`:** Das Feld `geprueft` bedeutet ausdrücklich *„am laufenden Produkt geprüft (ja/teilweise/nein); lokale Prüfungen zählen nicht, sie stehen nur im Beleg“*. Deshalb wurde **keine** Funktion auf `geprueft: "ja"` hochgestuft; die lokalen Abnahmebelege wurden ehrlich in `beleg` nachgezogen.

## 1. Gesamtergebnis je Funktion

| Funktion | Stand `funktionen.json` (unverändert ehrlich) | Lokale Vitest-Prüfungen | E2E / Browser | Visuelle Prüfung (`read_file`) | Offene Restlücken / Befunde |
|---|---|---|---|---|---|
| **FN:S3** Löschlauf der Leitung als eigener Weg (inkl. Art. 17 / FB5-19) | `entwickelt: ja`, `live: ja`, `geprueft: nein` | **10/10 Dateien, 108/108 Tests grün** | `e2e/w153-loeschlauf-axe.spec.mjs` **6/6 grün** (3 Wege × gesperrt/frei, 390 + 1024 px, hell/dunkel, axe WCAG 2.2 AA) | 5 PNGs geprüft, alle `overflow=0px` | Kein Produktiv-Live-Nachweis. Kleiner Textbefund (UX): bei gesperrter Standort-Altlast (`STEMPEL_UNVERAENDERLICH`) zeigt die Checkbox `(0 fällig)`, der Bestätigungsdialog-Text des Servers nennt dennoch `„1 Standort-Ergebnis entfernt.“`. |
| **FN:S5** Segmentweiser Abschluss / ohne Sperre (`CENTRIC_TEILSPEICHERUNG` vs. `CENTRIC_BESTAND_FENSTER`) | `entwickelt: ja`, `live: ja`, `geprueft: teilweise` | **7/7 Dateien, 98/98 Tests grün** | `e2e/lesefenster-echtserver.spec.mjs` **1/1 grün** (Parität AUS vs. AN über alle 5 Rollen, paralleles Schreiben, Reload, Offline) | 2 PNGs geprüft, alle `overflow=0px` | Kein neuer Produktiv-Live-Nachweis; `WP-48.9` Messung offen. Hinweis: `CENTRIC_BESTAND_FENSTER` ist seit Deploy #24 (`8cc2852a3`) `standard-an` (`!== "aus"`), wirkt jedoch nur zusammen mit `CENTRIC_TEILSPEICHERUNG=true` und Teilweg-Rollen. |
| **FN:Z10** Kontowiederherstellung Zugangscode (Vier-Augen, E7-W) | `entwickelt: ja`, `live: nein`, `geprueft: nein` (`blockerArt: umsetzung`) | **23/23 Dateien, 382/382 Tests grün** (inkl. `be3-`/`w63-widerrufbuch-sicherung`, `z10-nachweis`, `e7w-*`) | `e2e/w52-e7w-notwege-mobil.spec.mjs` **ROT** (Timeout 45 s im Betreiber-Schritt auf Desktop) | 4 PNGs geprüft, alle `overflow=0px` | **Realer A11y-/E2E-Regressionsbefund** in `src/komponenten/betreiber-notwege.jsx` (`b83a6a48a`): siehe § 3. Zusätzlich Doku-Drift: `docs/CENTRIC-STAND.md` meldet seit 18.12. `CENTRIC_KONTOWIEDERHERSTELLUNG=1`, `CENTRIC_ABLOESEBUCH=true`, `CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG=true` als produktiv gesetzt; VPS-Nachweis `WR-3-NACHWEIS §12` / `B6` Widerrufbuch-Sicherung ist hier jedoch nicht verifiziert. |
| **FN:T11** Schichtzyklus-Import inkl. `DOC:P0-E1-ENV-DUPLIKAT` | `entwickelt: ja`, `live: teilweise`, `geprueft: nein` (`blockerArt: umsetzung`) | **5/5 Dateien, 146/146 Tests grün** (inkl. `import-schichtzyklus-uebernahme` 24/24) | `e2e/import-schichtzyklus.spec.mjs` **24/24 grün** (Z0–Z4, E0–E13, T1 390×844, axe hell/dunkel) | 2 PNGs geprüft, alle `overflow=0px` | Kein Produktiv-Live-Nachweis; Planwirkung (`P6`) bleibt hinter Mandantenstichtagen fail-closed. `DOC:P0-E1-ENV-DUPLIKAT` siehe § 4. |

Hinweis: Zusätzlich lief `pruefungen/fn-abnahme-belege.test.js` (16/16 grün) sowie die Doku-/Status-/Verdrahtungsprüfungen (§ 2).

## 2. Ausgeführte Befehle, Zeitstempel und Ergebnisse

Alle schweren Läufe erfolgten über den lokalen Slot-Wrapper `centric-slot.sh <vitest|playwright> -- <cmd...>`.

### 2.1 Verdrahtung & Kennzahlen-CLI
- `node werkzeug/verdrahtung-pruefen.mjs` → Exit 0: `Verdrahtung ok: 1653 Prüfdateien geprüft.`
- `node werkzeug/kennzahlen.mjs pruefen` → Exit 0: `Quellen und Doku in Ordnung.`

### 2.2 Vitest-Lauf 1 — Doku, Drift, Kennzahlen, ACC45-Status, FN-Abnahme-Belege (`2026-12-21T08:16:42Z`)
Befehl: `centric-slot.sh vitest -- npx vitest run pruefungen/doku.test.js pruefungen/drift-sicherheit.test.js pruefungen/drift-regelwerk.test.js pruefungen/drift-wiederherstellung.test.js pruefungen/oeffentliche-angaben.test.js pruefungen/kennzahlen.test.js pruefungen/acc45-status.test.js pruefungen/fn-abnahme-belege.test.js --testTimeout=120000`
Ergebnis: **8 passed (8), 279 passed (279)** (7,14 s)
- `pruefungen/doku.test.js`: 7/7
- `pruefungen/drift-sicherheit.test.js`: 21/21
- `pruefungen/drift-regelwerk.test.js`: 9/9
- `pruefungen/drift-wiederherstellung.test.js`: 77/77
- `pruefungen/oeffentliche-angaben.test.js`: 99/99
- `pruefungen/kennzahlen.test.js`: 18/18
- `pruefungen/acc45-status.test.js`: 32/32
- `pruefungen/fn-abnahme-belege.test.js`: 16/16

### 2.3 Vitest-Lauf 2 — `FN:S3` und `FN:S5` (`2026-12-21T08:17:01Z`)
Befehl: `centric-slot.sh vitest -- npx vitest run pruefungen/wp48-loeschlauf.test.js pruefungen/wp48-5-loeschlauf-knopf.test.js pruefungen/w149-loeschlauf-vorschau.test.js pruefungen/f-loeschlauf-kategorien.test.js pruefungen/f-datenschutz-zusatz.test.js pruefungen/fb519-datenschutz-dialoge.test.js pruefungen/modul-bereichsprotokoll-art17.test.js pruefungen/w153-loeschlauf-testumgebung.test.js pruefungen/w179-loeschweg-schalter.test.js pruefungen/w179-teilausfuehrung.test.js pruefungen/wp48-7-abschluss-segmentweise.test.js pruefungen/wp48-7-abschluss-vorjahr.test.js pruefungen/wp48-7-stufe-b.test.js pruefungen/w139-abschluss-haeppchen.test.js pruefungen/w152-abschluss-503.test.js pruefungen/wp48-8-lesefenster.test.js pruefungen/wp48-8-lesefenster-oberflaeche.test.js --testTimeout=300000 --hookTimeout=120000`
Ergebnis: **17 passed (17), 206 passed (206)** (34,30 s)

**`FN:S3` (10 Dateien, 108 Tests):**
- `pruefungen/wp48-loeschlauf.test.js`: 28/28
- `pruefungen/wp48-5-loeschlauf-knopf.test.js`: 25/25
- `pruefungen/w149-loeschlauf-vorschau.test.js`: 8/8
- `pruefungen/f-loeschlauf-kategorien.test.js`: 7/7
- `pruefungen/f-datenschutz-zusatz.test.js`: 6/6
- `pruefungen/fb519-datenschutz-dialoge.test.js`: 9/9
- `pruefungen/modul-bereichsprotokoll-art17.test.js`: 8/8
- `pruefungen/w153-loeschlauf-testumgebung.test.js`: 2/2
- `pruefungen/w179-loeschweg-schalter.test.js`: 3/3
- `pruefungen/w179-teilausfuehrung.test.js`: 12/12
  (Summe: **108 Tests**)

**`FN:S5` (7 Dateien, 98 Tests):**
- `pruefungen/wp48-7-abschluss-segmentweise.test.js`: 12/12
- `pruefungen/wp48-7-abschluss-vorjahr.test.js`: 5/5
- `pruefungen/wp48-7-stufe-b.test.js`: 21/21
- `pruefungen/w139-abschluss-haeppchen.test.js`: 20/20
- `pruefungen/w152-abschluss-503.test.js`: 4/4
- `pruefungen/wp48-8-lesefenster.test.js`: 17/17
- `pruefungen/wp48-8-lesefenster-oberflaeche.test.js`: 19/19
  (Summe: 12+5+21+20+4+17+19 = **98 Tests**; 108 + 98 = **206**!)

### 2.4 Vitest-Lauf 3 — `FN:Z10` und `FN:T11` (`2026-12-21T08:17:48Z`)
Befehl: `centric-slot.sh vitest -- npx vitest run <23 Z10/E7-W/BE3-Dateien> <5 T11/IMP-6-Dateien> --testTimeout=180000 --hookTimeout=120000`
Ergebnis: **28 passed (28), 528 passed (528)** (87,31 s)

**`FN:Z10` (23 Dateien, 382 Tests):**
- `pruefungen/kontowiederherstellung-kern.test.js`: 33/33
- `pruefungen/kontowiederherstellung-http.test.js`: 18/18
- `pruefungen/kontowiederherstellung-angriffe.test.js`: 3/3
- `pruefungen/kontowiederherstellung-missbrauch.test.js`: 17/17
- `pruefungen/verlustbuch-ruecksprung.test.js`: 6/6
- `pruefungen/kontowiederherstellung-benachrichtigung.test.js`: 6/6
- `pruefungen/e7-kontowiederherstellung-pruefung.test.js`: 10/10
- `pruefungen/e7-abschluss.test.js`: 15/15
- `pruefungen/e7-1-kontofaktor-ruecksprung.test.js`: 5/5
- `pruefungen/e7-1-w13-zustand.test.js`: 2/2
- `pruefungen/e7-1-w13-nachpruefung.test.js`: 8/8
- `pruefungen/z10-nachweis.test.js`: 16/16
- `pruefungen/e7w-vertretung-kern.test.js`: 36/36
- `pruefungen/e7w-vertretung-benennung.test.js`: 18/18
- `pruefungen/e7w-vertretung-http.test.js`: 31/31
- `pruefungen/e7w-nr1-rueckruf.test.js`: 17/17
- `pruefungen/e7w-vertretung-liste.test.js`: 10/10
- `pruefungen/z10-sicherungsnachweis.test.js`: 36/36
- `pruefungen/abloesebuch-vorpruefung.test.js`: 8/8
- `pruefungen/w246-kontowiederherstellung-kennung.test.js`: 9/9
- `pruefungen/s24-08-vertretung-governance.test.js`: 14/14
- `pruefungen/w63-widerrufbuch-sicherung.test.js`: 29/29
- `pruefungen/be3-widerrufbuch-sicherung.test.js`: 35/35
  (Summe: **382 Tests**)

**`FN:T11` (5 Dateien, 146 Tests):**
- `pruefungen/import-schichtzyklus-uebernahme.test.js`: 24/24
- `pruefungen/import-schichtmodelle-imp6.test.js`: 26/26
- `pruefungen/import-schichtmodell-vorschau-imp6.test.js`: 21/21
- `pruefungen/e9-schichtmodell-wirkungsbeginn.test.js`: 40/40
- `pruefungen/imp6-teilrollen.test.js`: 35/35
  (Summe: **146 Tests**; 382 + 146 = **528**!)

### 2.5 Build & Playwright-E2E
- `npx vite build` → Exit 0 (`dist/` gebaut in 31,95 s, gitignored).
- **`FN:Z10` (`2026-12-21T08:19:14Z`):** `centric-slot.sh playwright -- npx playwright test --config playwright.eigenserver.config.mjs e2e/w52-e7w-notwege-mobil.spec.mjs` → **Timeout 4,0 m (Desktop)** (abgebrochen nach Reproduktion mit `--project=1024x768 --timeout=45000`: **1 failed, 1 did not run**; Ursache siehe § 3).
- **`FN:S3`, `FN:S5`, `FN:T11` (`2026-12-21T08:25:18Z`):** `E2E_PORT=auto E2E_DIST=.../dist E2E_LAUF_ID=w13-fn-abnahme E2E_WORKERS=1 centric-slot.sh playwright -- npx playwright test e2e/w153-loeschlauf-axe.spec.mjs e2e/lesefenster-echtserver.spec.mjs e2e/import-schichtzyklus.spec.mjs --project=1024x768 --reporter=list` → **31 passed (31)** in 4,2 m:
  - `e2e/import-schichtzyklus.spec.mjs`: **24/24** (Z0–Z4, E0–E13, T1 390×844, axe WCAG 2.2 AA hell/dunkel)
  - `e2e/lesefenster-echtserver.spec.mjs`: **1/1** (`CENTRIC_TEILSPEICHERUNG=true` + `CENTRIC_BESTAND_FENSTER=true`, 5 Rollen Parität AUS vs. AN)
  - `e2e/w153-loeschlauf-axe.spec.mjs`: **6/6** (`leitung-teilweg`, `kunde-teilweg`, `leitung-ohne-teilweg` × gesperrt/frei, 390×844 + 1024×768, hell/dunkel, axe WCAG 2.2 AA)

### 2.6 Screenshot-Aufnahme & visuelle Prüfung per `read_file`
Erstellt über lokales Scratch-Skript (nicht ins Repo eingecheckt) gegen lokale `127.0.0.1`-Testserver mit synthetischen Daten (`2026-12-21T08:29:58Z` und `08:31Z`), Ablage lokal im Scratch-Ordner `.../brain/6d9492f5-90de-4ac8-b50a-0ff5e776d195/scratch/screenshots/`:
- **`FN:S3`:** `s3-datenschutz-desktop-hell.png`, `s3-dialog-bestaetigen-desktop-hell.png`, `s3-dialog-art17-desktop-hell.png`, `s3-datenschutz-mobil-dunkel.png`, `s3-dialog-bestaetigen-mobil-dunkel.png` — alle `overflow=0px`, `ERRORS: []`.
  - Bestätigt FB5-19-`<Fenster>`-Dialoge (`Löschlauf bestätigen`, `Vorzeitiger Antrag nach Artikel 17 DSGVO` mit `Nicht freigegeben` und Gesetzesverweisen).
  - Textbefund: Bei `STEMPEL_UNVERAENDERLICH` steht an der Kategorie-Checkbox `(0 fällig)`, im Bestätigungsdialog-Text des Servers jedoch `„1 Standort-Ergebnis entfernt.“`.
  - Kleiner Stilbefund mobil dunkel: native `<fieldset>`-Linien und vergrößerte Checkboxen im Kategorienblock wirken visuell grob (funktional & axe ok).
- **`FN:S5`:** `s5-monatsabschluss-desktop-hell.png`, `s5-monatsabschluss-mobil-dunkel.png` — alle `overflow=0px`, `ERRORS: []`, API-Gegenprobe `GET /api/bestand?von=2026-10&bis=2027-01`: `fenster: true`, `teile: true`, `loeschlaufKategorien: true`, `importAktiv: true`.
  - Hinweis: Das Banner `„Keine Verbindung“`, das in `s5-monatsabschluss-desktop-hell.png` sichtbar ist, stammt vom Offline-Zustand der Sandbox (`navigator.onLine`).
- **`FN:T11`:** `t11-import-vorschau-desktop-hell.png`, `t11-import-vorschau-mobil-dunkel.png` — alle `overflow=0px`, `ERRORS: []`.
  - Keine Modell- oder Personennamen im Dialog (`Modell #1`, `Zeile 1`); `Jetzt übernehmen` erst nach Bestätigungshäkchen aktiv.
  - Kleiner Layoutbefund Desktop: Knopf `Abbrechen` bricht in eine zweite Zeile unter `Zeitraum ändern` / `Jetzt übernehmen` um.
- **`FN:Z10`:** `z10-vertretung-leitung-desktop-hell.png`, `z10-vertretung-leitung-mobil-dunkel.png`, `z10-betreiber-rueckruf-desktop-hell.png`, `z10-betreiber-rueckruf-mobil-dunkel.png` — alle `overflow=0px`.
  - Leitung (`<VertretungBenennungen />`) und Betreiber (`<VertretungBetreiberKarte />`) rendern sauber in hell und dunkel; **Z10-Betreiber-Formular jedoch funktional blockiert durch den A11y-/Label-Bug aus § 3**.

## 3. Bestätigter Regressionsbefund (nicht gepatcht, außerhalb des Doku-/Abnahme-Auftrags)

- **Datei:** `src/komponenten/betreiber-notwege.jsx`, Zeilen **140–142**, **165–167**, **271–273**
- **Verursachender Commit:** `b83a6a48a` (`fix(vis): W-VIS-FIX-2 B2-F08/F07, B4 Grammatik/Notwege/GD, B3-F02..F08 & Scroll-Header`)
- **Befund:** `<div className="notweg-code">` wurde innerhalb von `<Field label="Code aus der Authenticator-App (…)">` um `<Inp>` gelegt. `Field` (`src/ui/bausteine.jsx:197-212`) überträgt `id` und `aria-describedby` via `React.cloneElement` nur an das **direkte** Kindelement. Im Barrierefreiheitsbaum erhalten alle drei TOTP-Felder daher statt des `<label>` nur noch den Platzhalter `textbox "6-stelliger Code"`.
- **Auswirkung:** (1) Barrierefreiheitsbruch für Screenreader in allen drei Betreiber-Notwegen (`Rückrufweg hinterlegen`, `Rückruf vermerken`, `Notweg Datenrettung`); (2) `e2e/w52-e7w-notwege-mobil.spec.mjs` scheitert in Zeile 585 an `getByLabel("Code aus der Authenticator-App (Rückrufweg hinterlegen)")` mit Timeout.
- **Empfohlener Fix:** Wrapper `<div className="notweg-code">` entfernen und `maxWidth: 220` direkt über `<Inp>` bzw. `<Field style={{ maxWidth: 220 }}>` lösen (anschließend `e2e/w52-e7w-notwege-mobil.spec.mjs` erneut laufen lassen).

## 4. `DOC:P0-E1-ENV-DUPLIKAT` & `.env`-Vorlagenprüfung

Geprüft wurden ausschließlich Repository-Vorlagen (`.env.example`, `deploy/qa-abnahme/env.qa.beispiel`, `deploy/staging-o2/*.env.beispiel`, `deploy/alarm/alarm.env.beispiel`, `deploy/sicherung/*.env.beispiel`, `werkzeug/sicherung-alarm/*.env.beispiel`); **keine echte Server-`.env` wurde berührt**.

1. **`CENTRIC_SCHICHTMODELL_WIRKUNG` (`DOC:P0-E1-ENV-DUPLIKAT`):** Im Repository **nicht** doppelt vorhanden (einziger Eintrag: `.env.example:373` `# CENTRIC_SCHICHTMODELL_WIRKUNG=true`). Laut `docs/CENTRIC-STAND.md:9,15,32` betrifft das Duplikat (erst `false`, dann `true`) die **produktive Server-`.env` auf dem VPS**, die von hier nicht geprüft oder geändert wird.
2. **Zusatzbefund in `.env.example`:** Die auskommentierte Zuweisung `# CENTRIC_LOESCHBUCH=true   (S-4: ...)` ist in `.env.example` **doppelt** vorhanden (Zeilen **132–134** und **146–148**, wortgleich). In allen übrigen `*.env.beispiel`-Dateien wurden keine doppelten Zuweisungen gefunden.
3. **Veralteter Kommentar (Doku-Drift):** In `server/lib/schalter.mjs:470` lautet der Kommentar noch `Schalter genau \`true\` UND gültiger Stichtag`, obwohl `schichtmodellWirkungAn()` (Zeile 439) seit `1d9d24ac4` `!== "aus"` (`standard-an`) prüft.
4. **Doku-Drift `FN:Z10`:** `docs/CENTRIC-STAND.md:10,15` weist `CENTRIC_KONTOWIEDERHERSTELLUNG=1`, `CENTRIC_ABLOESEBUCH=true` und `CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG=true` seit 18.12. als produktiv gesetzt aus; `docs/kennzahlen/funktionen.json` führt `Z10` mangels verifiziertem VPS-Nachweis (`WR-3-NACHWEIS §12` / `B6`) weiterhin konservativ als `live: "nein"`, `geprueft: "nein"`, `blockerArt: "umsetzung"`.

## 5. Geschlossene rechtliche/kommerzielle Gates

Unverändert geschlossen (nicht verändert):
- `FREIGEGEBENER_STAND = null`
- `FREIGEGEBENE_UNTERLAGEN = null`
- `SELBSTBUCHUNG_FREIGEGEBEN = false`
- `SELBSTSTART_BUCHT_PAKET = false`
- `REGELREGISTER_WIRKSAM = false`
- `LOESCHWIRKUNG_FREIGEGEBEN = false`
- `GENEHMIGT_DURCH_ZEITABLAUF = false`

## Nachtrag (2026-12-24): Nachgezogene Commit-Referenzen (T11 / IMP-3 / IMP-6 / IMP-8)

- Der in § 4 Nr. 3 genannte veraltete Kommentar in `server/lib/schalter.mjs:470` wurde in `7563e1f28` (2026-12-21, `W17A`) bereinigt; der E2E-Wartefix für `e2e/import-schichtzyklus.spec.mjs` landete in `25323cb84` (2026-12-23).
- Die vollständigen, gegen Git geprüften Merge- und Folge-Commit-Referenzen für `IMP-3`, `IMP-6` und `IMP-8` stehen in [IMP-3-NACHWEIS.md](IMP-3-NACHWEIS.md), [IMP-6-NACHWEIS.md](IMP-6-NACHWEIS.md) und [IMP-8-TESTMATRIX.md](IMP-8-TESTMATRIX.md) (Nachträge 2026-12-24).
