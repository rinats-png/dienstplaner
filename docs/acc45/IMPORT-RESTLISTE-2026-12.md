# Import-Restliste (Stand 2026-12-01)

Basis: `origin/integration/release-v4` @ `d6d63070`. Geprüft gegen `IMPORT-VERTRAG.md`, `IMP-8-TESTMATRIX.md` (inkl. Nachträge 2026-11-30),
`RELEASE-PROZESS.md` §10.1 (A1/A2) und §10.3 Nr. 3/6, `work-packages.json` (IMP-0 … IMP-11), `ENTSCHEIDUNGSLISTE.md` (P2-22),
`LOKALE-E2E-ABNAHME-2026-11-20.md` (B-I1) und den Quelltext. `docs/acc45/ENTWICKLUNGSSTAND.md` liegt auf dem Zielbranch noch nicht vor.
Jede Zeile nennt den Beleg (Datei, Zeile oder Test). „Pin“ = Datei mit SHA-Rückrechnung in `pruefungen/v4-3b-import.test.js`
(`pruefungen/fixtures/v4-radiusstufen-basis.json`): `src/ansichten/import.jsx` und `src/ansichten/import-datei.jsx`.

## 1. Abgedeckt (belegt)

| Thema | Beleg |
|---|---|
| Parser-Breite der 20 Fälle (Formate, Zeichensatz, BOM, TSV, XLS, 1904, Formel-Text, Dubletten, Grenzen, ZIP-Bombe, Dateinamen, unbekannte Spalten, nicht unterstützte Formate) | Unit und HTTP: `pruefungen/imp8-testmatrix.test.js`, Matrix `IMP-8-TESTMATRIX.md` §2 (20/20 Unit, 20/20 HTTP) |
| Dateiweg im Browser: Durchstich CSV/XLSX, Dublette, Aktualisieren, neue Einheit, leere Datei, keine Tabelle, Pflichtspalte, Schalter aus, Abbrechen, axe, Mandantentrennung | `e2e/import-datei.spec.mjs` D0–D7 (nur 1024x768) |
| Schichtzyklus (A2) Server, Faden, Wiederholschutz, Rechte, Rückwirkung, 409 bei verändertem Bestand | HTTP `pruefungen/import-schichtzyklus-uebernahme.test.js` (S01–S08); Browser Z1–Z3b `e2e/import-schichtzyklus.spec.mjs` |
| Rechte je Rolle (Leitung/Planung ja; SV, MA, BR, Betreiber, `kunde` 403; neue Einheiten nur `org.edit`) | `server/funktionen/import.mjs:132-142`, `:289`, `:339`; `pruefungen/import-endpunkt.test.js`, `import-org-imp5.test.js`, `import-schicht-einhaengen.test.js` |
| „mit anlegen“ (B-I1) | behoben PR #412 (Haken Vorgabe aus, nur `org.edit`); Server-Durchsetzung für den Textimport (P2-22, `server/lib/import/org.mjs` `textimportOrgVerweigert`); Browser D3 |
| Datenschutz: Vorgänge nur im Arbeitsspeicher, Fristen 30 min / 2 h, nach Übernahme verworfen | `server/lib/import/vorgaenge.mjs:1-40`; `pruefungen/import-analyse-cache-imp6.test.js` (Analyse-Cache am Vorgang) |
| Datenschutz: Protokoll nur Zahlen, Codes, Format; kein Name, kein Dateiname | `server/funktionen/import.mjs:142-414` (alle `protokoll(...)`-Aufrufe); `import-endpunkt.test.js`, F17 [HTTP] |
| Datenschutz: kein Browser-Speicher, kein Service-Worker-Zwischenspeicher, `cache-control: no-store` | `src/lib/import-schnittstelle.js:10-14`; `public/sw.js:139-141` (nur `/api/bestand`); `server/funktionen/import.mjs:61,72` |
| Anmeldekopf im Browser (Upload 401) | behoben, `pruefungen/import-anmeldekopf.test.js` |
| Mehrfach-Dateien | bewusst eine Datei je Vorgang (`<input type="file">` ohne `multiple`, `import-datei.jsx:40`); höchstens 3 offene Vorgänge je Raum, 20 gesamt (`vorgaenge.mjs` `HOECHST`) |
| Last-/Zeitgrenzen | Vertrag §3/§4 (10 MB, 20.000 Zeilen, 200 Spalten, Zeit- und Speichergrenze im Kindprozess, Parser je Raum belegt → 503); `import-sonden.test.js`, `import-rumpfgrenze.test.js`, F14–F16 [HTTP] |

## 2. Offen ohne Betreiberentscheidung (technisch machbar)

| Nr | Lücke | Beleg | Pin? |
|---|---|---|---|
| O-1 | **Browser-Breite der IMP-8-Fälle**: F02, F03, F04, F06, F08, F09, F10, F13 (UTF-16), F14, F17, F18, F20 nur Unit/HTTP | `IMP-8-TESTMATRIX.md` §6; `RELEASE-PROZESS.md` §10.3 Nr. 6 („Offen bleibt nur die Browser-Breite“) | nein (nur E2E) — **erledigt in diesem Inkrement (§5)**; F15/F16 (Zeilen-/Zellgrenzen, ZIP-Bombe) bleiben bewusst HTTP (Browser fügt nichts hinzu, Laufzeit) |
| O-2 | **Telefonbreite**: Dateiimport im Browser nur bei 1024x768 geprüft, kein Lauf bei 390 px, kein axe dort, kein Überlauftest | `e2e/import-datei.spec.mjs:22,28` (`PROJEKT = "1024x768"`) | nein — **erledigt in diesem Inkrement (§5)**; dabei Befund P-2 (außerhalb des Imports) |
| O-3 | **Datei-Hinweise des Parsers werden nicht angezeigt**: `ZEICHENSATZ_ERSATZ` („bitte Umlaute prüfen“), `DATUMSSYSTEM_1904`, `MAKROS_VERWORFEN`, `AUSGEBLENDETES_BLATT`, `ENDUNG_ABWEICHEND` usw. kommen beim Upload an (`server/funktionen/import.mjs:209`) und landen im Zustand (`src/lib/import-ablauf.js:150` `dateiHinweise`), aber keine Ansicht liest `dateiHinweise` (`grep -rn dateiHinweise src` → nur `import-ablauf.js`). Folge: eine nicht als UTF-8 gespeicherte Datei in einer anderen 8-Bit-Kodierung wird ohne sichtbaren Hinweis als Windows-1252 gelesen. | Quelltext oben; Vertrag §8 | **erledigt 2026-12-01 (P-1)**: Liste „Hinweise zur Datei“ im Schritt „Prüfen“, siehe P-1 |
| O-4 | Schicht-Dialog (A2) im Browser nur Gutweg; Fehlerpfade S02–S06 (Befund nur ausdrücklich, Rückwirkung, Zeitraum ungültig, 409 veraltet, Rollen) nur HTTP | `IMP-8-TESTMATRIX.md` §7 Spalte E2E „offen“ | nein (`import-schicht.jsx` nicht gepinnt) — **überwiegend erledigt im Folgeinkrement (§6)**: `e2e/import-schichtzyklus.spec.mjs` E1–E8, T1; **Nachtrag 2026-12-17: erledigt (§7)** bis auf die Personentrennung innerhalb eines Betriebs (nur HTTP); früher als „nicht im Browser geprüft“ geführt: Arbeitszeitbefund nur ausdrücklich und unzulässige Wahl 422 (S02, E9/E10), Mandantentrennung und Rollen SV/MA/BR (S06, E11–E13); Teilvorbehalt: 503 ZU_VIEL_GLEICHZEITIG, Schalter aus und 403 sind im Browser mit nachgestellter Serverantwort belegt (nicht herstellbar bzw. Rolle ohne Knopf), die Server-Seite bleibt HTTP-belegt |
| O-5 | `e2e/import-schichtzyklus.spec.mjs` nutzt einen festen Kalenderzeitraum (`VON = "2030-06-03"`, Zeile 24) mit Ablaufdatum 2030 | Datei:Zeile | nein — **erledigt im Folgeinkrement (§6)**: Prüfzeitraum = vier Wochen ab dem ersten Montag im Juni des Folgejahres, gerechnet aus der Zeitbasis der Suite (`abnahmeHeute()`, `e2e/zeitbasis.mjs`) |
| O-6 | IMP-8 Status `IN_PROGRESS`, `reviewt: false`; Fallliste nicht gegen eine Betreiberliste bestätigt (`IMPORT-PLAN.md` fehlt) | `work-packages.json` IMP-8 | Koordination, keine Technik |

## 3. Entscheidung nötig (nicht umgesetzt)

| Nr | Frage | Beleg | Vorschlag |
|---|---|---|---|
| E-1 | **Import rückgängig machen.** Heute ausdrücklich nicht vorhanden („Eine Funktion, um einen Import rückgängig zu machen, gibt es nicht“, `src/handbuch-inhalt.js:487`); Rückweg nur über Wiederherstellen eines Sicherungsstands (ganzer Bestand). Ein gezieltes Rückgängig müsste neu angelegte Personen löschen (Folgen: Dienste, Stempel, Zugänge) und Aktualisierungen zurücksetzen. | Handbuch; `uebernahme.mjs` (keine Rücknahme-Aktion) | Option A: Rücknahme nur, solange keine angelegte Person Dienste/Stempel/Zugang hat (Frist z. B. 24 h, Protokoll „rückgängig“); Option B: bleibt beim Wiederherstellen. |
| E-2 | **Zweistellige Jahre und Excel-Seriennummern als Text** (`01.02.26`, `45658` in CSV) sind „Eintrittsdatum ungültig“ (`server/lib/import/personen.mjs` `datumAusZelle`). Excel speichert deutsche Kurzdaten beim CSV-Export oft zweistellig. | Quelltext | **Entschieden 2026-12-01: Option A, bleibt ungültig.** Begründung: (1) Zweistellige Jahre sind beim Eintritt fachlich mehrdeutig — `01.02.26` kann 1926 oder 2026 sein, `15.08.89` ist 1989 plausibel, `15.08.30` weder 1930 noch 2030 sicher; jede Jahrhundertregel (Excel: 00–29 → 20xx) rät still und verschiebt Betriebszugehörigkeit, Urlaubsanspruch und Jubiläen um 100 Jahre, ohne dass es in der Vorschau auffällt. (2) Eine Zahl als Text hat in CSV kein Datumssystem: `45658` ist im System 1900 der 01.01.2025, im System 1904 der 02.01.2029 (1462 Tage Versatz), und sie kann ebenso eine falsch zugeordnete Personal- oder Lohnnummer sein (Zuordnung „aus dem Inhalt“). Die sicheren eindeutigen Regeln gelten bereits: vierstelliges Jahr immer (`TT.MM.JJJJ`, `JJJJ-MM-TT`), Seriennummer nur in einer echten Excel-Datumszelle mit Datumsformat (System der Mappe bekannt, 1904 umgerechnet). Neu: ein fester Zeilenhinweis nennt den Grund („zweistellige Jahreszahl … das Jahrhundert wird nicht geraten“ bzw. „eine Zahl statt eines Datums …“), nie den Wert; die Zeile bleibt „überspringen“. Beleg: F07b [Unit] in `pruefungen/imp8-testmatrix.test.js`. |
| E-3 | **Excel „Unicode-Text“ (UTF-16)** wurde als `UNBEKANNTES_FORMAT` abgewiesen (Vertrag §2, F13). | `parser-kern.mjs` `erkenne` | **Entschieden und umgesetzt 2026-12-01: Option B, nur mit BOM.** Die BOM (`FF FE`/`FE FF`) kennzeichnet UTF-16 eindeutig; ohne BOM (und UTF-32 `FF FE 00 00`) bleibt die Abweisung. Dekodierung mit `TextDecoder` (`fatal`, kein Nachladen, keine weitere Kodierung): ungerade Länge, halbe Ersatzzeichenpaare, NUL, ≥ 1 % Steuerzeichen → `UNBEKANNTES_FORMAT` ohne Teilergebnis; XML/HTML → `NICHT_UNTERSTUETZT`; die 10-MB-Grenze gilt vor dem Dekodieren für die Bytes (Text höchstens halb so lang), Zeilen-/Spalten-/Textgrenzen unverändert. Dateidialog bietet `.txt` an (Excel speichert „Unicode-Text“ so). Vertrag §2, F13 (ohne BOM) und F13b in `IMP-8-TESTMATRIX.md`; Tests F13b [Unit] ×3, F13b [HTTP], Browser B7 (LE übernommen bis in den Bestand, BE gelesen), B5 (ohne BOM abgewiesen). |
| E-4 | **Anzeige von `ENDUNG_ABWEICHEND`** zeigt bis zu 10 Zeichen aus dem Dateinamen (Vertrag §2, Beobachtung B-2 in `IMP-8-TESTMATRIX.md`). Bei Umsetzung von P-1: Hinweis ohne die Endung anzeigen? | Vertrag §2 | **Entschieden und umgesetzt 2026-12-01 (PR #718):** Hinweis nennt am Server nur das Format, keinen Namensteil und keine Endung; die Oberfläche zeigt feste Sätze (Datenschutz D4). Belege siehe P-1. |

## 4. Pin-Anträge

- **P-1** `src/ansichten/import-datei.jsx` (Pin über `v4-3b-import.test.js`, SHA-Rückrechnung): im Schritt „Prüfen“ eine Hinweisliste `z.dateiHinweise` (nur `nachricht`, als Text gerendert; ohne Namensteil bei `ENDUNG_ABWEICHEND`, siehe E-4) über den erkannten Spalten. Umfang ca. 4–6 Zeilen; Fixture-Nachführung der Basis (`v4-radiusstufen-basis.json`, Eintrag der Datei) gehört zur Genehmigung. Test: Unit gegen die Attrappe (Hinweis sichtbar, kein Dateiname), E2E-Fall E1 dieses Inkrements um „Hinweis sichtbar“ ergänzen.
  **Umgesetzt 2026-12-01** (Betreiber 01.12.: nicht sicherheitsrelevante Pins bei begrenztem Umfang genehmigt): vier Zeilen in `import-datei.jsx` (243 → 247), feste Sätze je Code aus `src/lib/import-ablauf.js` `dateiHinweiseText` statt `nachricht` des Servers (kein Datei-, Blatt- oder Zellwert; Bereinigungs-Hinweise `LEERE_*`/`LEERES_BLATT` und unbekannte Codes erscheinen nicht). Die Basis-Fixture `v4-radiusstufen-basis.json` bleibt unverändert; die vier Zeilen sind in `pruefungen/v4-3b-import.test.js` als dokumentierte Abweichung `DATEI_HINWEISE` nach dem Muster `EINHAENGUNG` (#693/#705) eingetragen, die Rückrechnung entfernt sie und prüft weiter byte-gleich. Tests: `pruefungen/import-datei-hinweise.test.js`; Browser `e2e/import-datei-breite.spec.mjs` B1 (F03 ⇒ Zeichensatz-Hinweis sichtbar, F02/F04 ⇒ keine Liste) und B2 (F08 ⇒ Hinweis Datumssystem 1904, F06 ⇒ keine Liste); axe ohne Ausnahme mit sichtbarer Liste in B1 (Betrieb noch leer). Vor #719 schlug diese axe-Prüfung in B1 mit genau dem Befund P-2 an (Karte „Erster Schritt“ unter dem Dialog) — unabhängige Bestätigung von P-2; nach dem Merge von #719 grün.
  **E-4 entschieden und umgesetzt (gleicher PR):** `ENDUNG_ABWEICHEND` nennt am Server nur noch das erkannte Format, keinen Teil des Dateinamens, auch nicht die Endung (`parser-kern.mjs`; die „Endung“ ist alles nach dem letzten Punkt und kann ein Name sein, z. B. `Liste.Mueller-Joerg`). Die Oberfläche zeigt ohnehin den festen Satz „… nach ihrem Inhalt gelesen (als CSV).“ Belege: `import-datei-hinweise.test.js` (Server und Oberfläche, auch mit einer alten Servermeldung samt Namensteil), F17 [Unit]/[HTTP] prüft den festen Satz; Vertrag §2/§8 und B-2 in `IMP-8-TESTMATRIX.md` nachgeführt.

- **P-2** `src/ansichten/personal.jsx` (Pin über die V4-3b-Rückrechnung, `v4-radiusstufen-basis.json`): **axe-Befund, gefunden mit diesem Inkrement.**
  Im leeren Betrieb (höchstens eine Person) zeigt Personal die Karte „Erster Schritt“; deren zwei klickbaren Karten tragen `aria-label="Liste einlesen"`
  bzw. „Person einzeln anlegen“ (`personal.jsx:92` `klickbar(akt.oeffneImport, "Liste einlesen")` und `:100`), der sichtbare Text ist länger
  (Titel, Beschreibung, „Importieren“). axe meldet `label-content-name-mismatch` (serious), gesehen bei 390x844 mit offenem Dateidialog (Lauf 1 dieses PR).
  Der Befund gehört nicht zum Import (dieselbe Karte bei jeder Breite, sobald der Betrieb leer ist). Vorschlag: `aria-label` entfernen (Name aus dem Inhalt)
  oder den sichtbaren Titel als Namen verwenden (`aria-labelledby`). Bis dahin legt T1 eine Beschäftigte über die API an, damit die Karte nicht erscheint —
  der Befund ist damit nicht ausgenommen (`e2e/axe-ausnahmen.json` unverändert leer), sondern hier gemeldet.
  **Umgesetzt 2026-12-01** (Betreiber 01.12.: nicht sicherheitsrelevante Pins bei begrenztem Umfang genehmigt): Variante „`aria-label` entfernen“ — `klickbar(akt.oeffneImport)` und `klickbar(() => setNeu(true))`, 2 Zeilen geändert, Zeilenzahl gleich. Der zugängliche Name kommt aus dem Inhalt und ist damit der sichtbare Text („Liste einlesen Aus Excel, … Importieren“ bzw. „Einzeln anlegen Name, Einheit, … Person hinzufügen“), WCAG 2.5.3 erfüllt. `aria-labelledby` auf den Titel wäre kürzer, aber die Regel verlangt den ganzen sichtbaren Inhalt im Namen und würde dann nach ihrer Logik wieder anschlagen (nicht eigens gemessen). Pin: Die Rückrechnung von `personal.jsx` (V4-3b Personal) prüft die Radius-Literale und ihre Stilobjekte gegen `v4-radiusstufen-basis.json`; beide Zeilen tragen kein Stilobjekt, Fixture und Zuordnungstabelle bleiben unverändert, `pruefungen/v4-3b-personal.test.js` grün ohne Nachführung. Belege: `pruefungen/personal-rollenauswahl-name.test.js` (leerer Betrieb: beide Kartenknöpfe ohne `aria-label`, Name beginnt mit dem Titel; Gegenprobe mit Personal: keine Karte) und Browser `e2e/import-datei-breite.spec.mjs` B0 (leerer Betrieb direkt nach der Einrichtung, Rollen/Namen der Kartenknöpfe, axe WCAG 2.2 AA ohne Ausnahme bei 1024x768 und im Fenster 390x844; kein neuer Betrieb, kein zusätzlicher `/api/zugaenge`-Aufruf, keine zusätzliche Anmeldung). Die Beschäftigte in T1 bleibt (Import mit vorhandenem Personal), ist aber keine Umgehung mehr.

## 5. Dieses Inkrement (O-1 und O-2): erledigt

`e2e/import-datei-breite.spec.mjs`: Browser-Breite der IMP-8-Fälle F02, F03, F04, F06, F08, F09, F10, F13 (UTF-16), F14, F17, F18, F20 (xlsm, ods, verschlüsselt)
über die echte Oberfläche mit Server-Gegenprobe (B0–B6, 1024x768), dazu der Durchstich bei Fenstergröße 390x844 (T1, im selben Betrieb und Projekt 1024x768; zuvor eigenes Projekt mit eigenem Betrieb) mit axe und Überlaufprüfung. Eigene Betriebe je Projekt
(Raum-Isolation bei 2 Arbeitern in CI), Datumswerte relativ zu heute. Keine Produktionsdatei, kein Pin, kein Schalter geändert.

Läufe (lokal, 1 Arbeiter, `TZ` des Rechners, echter Testserver aus `e2e/global-setup.mjs`):

| Lauf | Ergebnis |
|---|---|
| 1 (erste Fassung, beide Projekte) | 2 passed, 2 failed: T1 axe-Befund P-2 (Karte „Erster Schritt“), B2 Navigation nach „Fertig“ (Testfehler, Hilfsfunktion lädt jetzt neu) |
| 2 (beide Projekte) | T1 grün; B2 rot (Seitenleiste nach „Fertig“ zu; Testfehler) |
| 3 (1024x768) | 7 passed (B0–B6) |
| Mutation M1: Windows-1252-Rückfall durch UTF-8 ersetzt (`parser-kern.mjs` `dekodiere`) | B1 rot (Zeile „Müller-…, Jörg“ nicht gefunden), Rest nicht gelaufen (serial) |
| Mutation M2: Dubletten-Erkennung in der Datei aus (`personen.mjs` `gleicheNr`) | B0–B2 grün, B3 rot („steht in der Datei mehrfach“ fehlt) |
| Abschluss (beide Projekte, Mutationen zurückgenommen) | 8 passed (B0–B6, T1), 8 übersprungen (fremdes Projekt) |

## 6. Folgeinkrement (O-4 und O-5): O-5 erledigt, O-4 überwiegend

`e2e/import-schichtzyklus.spec.mjs`: Fehlerzustände des Dialogs „Schichtmodelle aus Datei“ im Browser, je mit Meldungstext, Rückfalloption, Prüfung auf Personendaten, Bestandsgegenprobe und axe WCAG 2.2 AA ohne Ausnahmen (hell und dunkel). Im Betrieb und Ablauf der bestehenden Spec (Z0–Z3b), eigene Beschäftigte `SF-4711`; kein zusätzlicher Betrieb, kein zusätzlicher Zugangsaufruf, keine zusätzliche Browser-Anmeldung (Sitzung des Browsers aus dem API-Token der Leitung).

| Fall | Zustand | Herkunft der Serverantwort |
|---|---|---|
| E1 | Zeitraum ungültig (Beginn nach Ende, leeres Datum): Meldung, Knopf gesperrt, Korrektur ⇒ Prüfung | Oberfläche (der Server wird nicht erreicht) |
| E2 | Beginn außerhalb des Prüfzeitraums: Konflikt, „Übernehmen“ nicht wählbar; passender Zeitraum ⇒ Zuordnung übernommen | echt |
| E3 | Rückwirkung (Beginn heute): Konflikt, „Übernehmen“ nicht wählbar; Übernahme legt nur das Modell an | echt |
| E4 | Prüfumfang zu groß (422 `PRUEFUMFANG_ZU_GROSS`); kürzerer Zeitraum ⇒ Vorschau | echt |
| E5 | Vorschau fehlt (409 `VORSCHAU_FEHLT`); neue Vorschau ⇒ Übernahme | echt |
| E6a/b | Vorschau veraltet (409): andere Wahl am Server bzw. Betrieb geändert; neue Vorschau ⇒ Übernahme | echt |
| E7 | Prüfung belegt (503 `ZU_VIEL_GLEICHZEITIG`); erneuter Versuch gelingt | **nachgestellt** (Wortlaut aus `server/funktionen/import.mjs`), Belegung des Prüffadens im Browserlauf nicht herstellbar |
| E8a | Schalter aus (404) ⇒ Meldung, Rückfall Textimport | **nachgestellt** |
| E8b | 403 `KEINE_BERECHTIGUNG` | **nachgestellt** (ohne Recht erscheint der Knopf gar nicht; die Serverseite ist per HTTP belegt) |
| E8c | Vorgang unbekannt (404 `NICHT_GEFUNDEN`) ⇒ zurück zur Dateiwahl, neuer Versuch gelingt | echt |
| T1 (390x844) | Zeitraum ungültig und Konflikt „Beginn außerhalb“: Meldung im Sichtfeld, kein waagrechtes Scrollen, axe; läuft im Projekt 1024x768 mit Fenstergröße 390x844 im selben Raum | echt |

O-5: `e2e/import-schichtzyklus.spec.mjs` rechnet den Prüfzeitraum aus der Zeitbasis der Suite (`abnahmeHeute()`, `e2e/zeitbasis.mjs`, Uhr des Testservers): vier Wochen ab dem ersten Montag im Juni des Folgejahres. Die Aussagen von Z0–Z3b sind unverändert. Alle Daten der neuen Spec (auch die Rückwirkung „Beginn heute“) hängen an derselben Zeitbasis; mit `new Date()` stünde „heute“ vor dem Abnahmetag des Servers und die Rückwirkung würde nicht erkannt.

Läufe (lokal, echter Testserver, Kopf 7545d155): `import-schichtzyklus.spec.mjs` 1024x768, 1 Arbeiter: 18 passed (Z0–Z3b, E0–E8c, T1). Mutation (erwarteter Meldungstext in E1 falsch, in der früheren eigenen Spec) ⇒ E1 rot; nach dem Umzug der Fälle in diese Spec nicht wiederholt. Lauf mit 2 Arbeitern (`E2E_WORKERS=2`, Projekte 1024x768 und 390x844) zusammen mit `lokale-abnahme-luecken`, `import-datei`, `import-datei-breite`, `import-schichtzyklus`, `hauptfunktionen-import`, `-personal-plan`, `-zeit-abrechnung`, `abnahme-a-ablauf` und `imp6-schichtmodelle`: 78 passed, 78 übersprungen (fremdes Projekt), 8,0 min, ohne 429. Die CI (alle Specs, alle Projekte) bleibt der maßgebliche Beleg für die Bremse.

### Bremsen (CI #713: `lokale-abnahme-luecken` L0 `Zugang 429`, zweimal rot)

Ursache nach Quelltext (`server/lib/schutz.mjs`, `server/funktionen/daten.mjs`): `/api/zugaenge` zählt je **Betreibersitzung** (`kennung`: `s:<Raum der Sitzung>`, nicht je X-Forwarded-For) mit 10 Aufrufen je 600 s (gleitend gewichtet: das Vorfenster zählt anteilig mit; danach Sperre 1800 s, steigend) und installationsweit 40 je 600 s. Jeder Arbeiter hat einen eigenen Betreiber-Raum und damit einen eigenen Zähler; die Specs eines Arbeiters teilen ihn. Zählt gleich: Raumlöschen, Übersicht, Sperren (`/api/bestand-anlegen` zählt hier nicht). Aufrufe je Lauf: `global-setup` 2 je Raum, `abnahme-a-ablauf` 2, `hauptfunktionen-import`, `-personal-plan`, `-zeit-abrechnung`, `imp6-schichtmodelle`, `import-datei`, `import-schichtzyklus` je 1, `import-datei-breite` 1 (seit R2-Sammel-PR: T1 läuft im 1024x768-Betrieb per `page.setViewportSize` 390x844, vorher 2), `lokale-abnahme-luecken` 2 = 15 (vorher 16; `retries: 0`). Das liegt nahe an der Grenze von 10 je Zähler; wegen der gleitenden Gewichtung genügt schon ein weiterer Aufruf je nach Verteilung der Dateien auf die Arbeiter. Gleiches gilt für `anmelden-code` (20 gelungene Anmeldungen je Code in 5 Minuten).

Lösung: Die Fehlerzustände (E0–E8c, T1) liegen am Ende von `e2e/import-schichtzyklus.spec.mjs` im selben Betrieb (netto 0 zusätzliche Zugangsaufrufe gegenüber `main`/#712) und melden sich nicht im Browser an, sondern setzen den API-Token der Leitung aus Z0 als Sitzung des Reiters. Die Bremsen sind unverändert. Die frühere eigene Spec `import-schicht-fehler.spec.mjs` entfällt.

Nachtrag (R2-Sammel-PR): `import-datei-breite` legt T1 in den 1024x768-Betrieb (Fenster 390x844 per `page.setViewportSize`); damit entfällt je Lauf ein `/api/zugaenge`-Aufruf (15 statt 16). Läufe lokal, Kopf 03129266 plus diese Änderung: `import-datei-breite` allein, beide Projekte, 1 Arbeiter: 8 passed (B0–B6, T1), 56 übersprungen (andere Projekte); `E2E_WORKERS=2` mit `import-datei`, `import-datei-breite`, `import-schichtzyklus`, `lokale-abnahme-luecken`, nur Projekt 1024x768: 47 passed, 5,6 min, ohne 429. Die CI (alle Projekte) bleibt der maßgebliche Beleg.

## 7. Nachtrag 2026-12-17 (Fertigstellung ohne Betreiberentscheidung)

Stand der Prüfung vor Beginn: `e2e/import-datei-breite.spec.mjs` 13 passed (B0–B11, T1), `e2e/import-schichtzyklus.spec.mjs` 23 passed (Z0–Z4, E0–E12; E9–E12 waren „Lauf ausstehend“), jeweils isoliert (`werkzeug/isoliert.sh`), 1024x768, 1 Arbeiter. Keine Produktionsdatei und kein Pin geändert; es fand sich kein Oberflächenfehler.

| Punkt | Ergebnis |
|---|---|
| O-2 Telefonbreite | T1 deckte nur den Gutweg ab. Neu **T2** (390x844, selber Betrieb, kein zusätzlicher Zugangsaufruf): Dateiwahl, Ablehnung (xlsm), Prüfen mit Zeichensatz-Hinweisliste, Dublette in der Datei, neue Einheit (Haken „mit anlegen“), vorhandene Person, Aktualisieren mit Bestätigung, Vorschau, Ergebnis; kein waagrechtes Scrollen der Seite, kein Kasten oder Text außerhalb der Tabelle über dem rechten Rand, jedes Bedienelement nach Scrollen im Fenster erreichbar, axe WCAG 2.2 AA ohne Ausnahme in Hell und Dunkel, Gegenprobe über die API. Mutation `white-space: nowrap` am Hinweistext der Dateiwahl ⇒ T2 rot (zuerst nicht: die erste Fassung prüfte nur die Kastenränder; Text, der aus dem Kasten läuft, wird jetzt über `scrollWidth` erkannt). Beobachtung, kein Fehler: Die Spalte „Wahl“ der Prüftabelle liegt am Telefon im waagrecht scrollbaren Tabellenbereich (Mindestbreite 760 px); sie ist erreichbar, ein Kartenlayout wäre eine Änderung an der gepinnten Datei und nicht nötig. |
| O-1 Browser-Breite | Unverändert grün; seit dem Stand dieser Liste zusätzlich B7 (F13b), B8 (F15), B9 (F16), B10 (Restvarianten F09/F20/F17), B11 (F11) in der Spec. Die Angabe „F15/F16 bleiben bewusst HTTP“ oben ist damit überholt: beide laufen auch im Browser. |
| O-4 Schicht-Dialog | E9–E12 (S02, S06) zum ersten Mal im Browser gelaufen, grün; Matrix §7/§10 und Wächter `pruefungen/imp8-e2e-abdeckung.test.js` nachgeführt. Neu **E13**: Oberfläche der Rollen Subplaner, Beschäftigte, Betriebsrat ohne Importeinstieg (Mutation: `importErlaubt` immer wahr ⇒ E13 rot). Offen bleibt nur die Personentrennung innerhalb eines Betriebs im Browser (HTTP belegt). |
| O-6 | Koordination (IMP-8 `reviewt: false`), keine Technik. |

Läufe nach den Änderungen: `import-datei-breite` 14 passed (1,8 min), `import-schichtzyklus` 24 passed (2,3 min).
