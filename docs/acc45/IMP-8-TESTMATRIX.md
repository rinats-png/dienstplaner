# IMP-8 — Synthetische Testdateien und Testmatrix (20 Fälle)

Stand: 2026-11-19 (HTTP-Rest geschlossen; erste Fassung 2026-11-12, PR #215). Paket: `work-packages.json` IMP-8 („Synthetische Testdateien und Testmatrix (20 Fälle, je Unit/HTTP/E2E)“), Akzeptanz: „Alle Fälle aus der Anforderungsliste durch Tests belegt; keine echten Personendaten“. Abhängigkeit IMP-2 (integriert).
Test: `pruefungen/imp8-testmatrix.test.js` (`npm run pruefung:imp8-testmatrix`, Teil der Kette `pruefung` und des Workflows `pruefung.yml`). Fixtures: `pruefungen/import-fixtures/`.

## 1. Herleitung der 20 Fälle (Annahme, bitte prüfen)

Die im Paket genannte Quelle `docs/acc45/IMPORT-PLAN.md` ist im Repository **nicht vorhanden** (nur Verweise darauf in `DEPENDENCIES.md`, `GESAMTPLAN.md`, `IMP-6-NACHWEIS.md`); eine ausdrückliche „Anforderungsliste“ mit 20 Einträgen gibt es nicht. Die 20 Fälle sind deshalb aus dem Paketauftrag und dem, was der Bestand verbindlich festlegt, **rekonstruiert**:

- Vertrag des Parsers: `docs/acc45/IMPORT-VERTRAG.md` (Formate §2, Grenzen §3, Zip-/CFB-Prüfung §5/§5a, Zellwerte und Datum §6, Hinweise §8, Codes §9, nicht unterstützte Formate §11).
- Dubletten-, Datums- und Pflichtspaltenregeln: Kopf von `server/lib/import/personen.mjs` und `docs/acc45/IMP-1-NACHWEIS.md`.
- Gefahrenklassen aus dem Auftrag: Formel-Injektion (= + - @), Übergröße, Zeilen-/Spaltengrenzen, falsche Kodierung/BOM, doppelte Personalnummern, leere Datei, Binärdatei, ZIP-Bombe, Dateinamen-Tricks, CSV gegen XLSX, unbekannte Spalten, Datumsformen.

Annahmen: (A1) Die Zahl 20 ist erreicht, indem zusammengehörige Prüfungen einem Fall zugeordnet sind (z. B. F15 = Zeilen-, Spalten- und Zellgrenze); jeder Fall hat eine Unit- und, wo der Endpunkt es tragen kann, eine HTTP-Prüfung. (A2) „HTTP“ = der echte Handler `server/funktionen/import.mjs` im Wegwerfverzeichnis, wie in `import-endpunkt.test.js`; der Schalter der Oberfläche (`IMPORT_DATEI_AKTIV`, bleibt aus) wird nicht berührt, der Handler selbst kennt keinen Schalter. (A3) Erwartete Ergebnisse stammen ausschließlich aus Vertrag, Modulkopf und den vorhandenen Tests, nicht aus der Beobachtung neuen Verhaltens. (A4) Kein Fall verlangt neues Produktverhalten.

## 2. Matrix

Status: **belegt** = Test grün; **offen** = Fähigkeit nicht verfügbar (Grund genannt). Spalte E2E: **belegt** = im Browserlauf über die echte Oberfläche des Dateiwegs (`CENTRIC_IMPORT_AKTIV` nur am Testserver aus `e2e/global-setup.mjs`, Produktion unberührt; Zuordnung der Kennungen B0–B11, D0–D7, T1 siehe §6, §8 und §9). Der Stand „E2E offen“ aus der ersten Fassung (2026-11-19) ist durch §6, §8 und §9 überholt. Der eingeschaltete **Textweg** (Einfügen, `e2e/hauptfunktionen-import.spec.mjs` I1/I2, `e2e/lokale-abnahme-luecken.spec.mjs` L5) zählt weiterhin **nicht** als E2E-Beleg dieser Matrix, weil er nicht über Parser und Handler des Dateiwegs läuft.

| Fall | Zweck | Fixture | Erwartetes Ergebnis (Quelle) | Test | Unit | HTTP | E2E |
|---|---|---|---|---|---|---|---|
| F01 | Normalfall CSV (UTF-8, `;`, Kommazahl, zwei Datumsformen, leere Zellen) | `f01-gueltig.csv` | 5 Personen, alle „neu“, keine Fehler; Eintritt ISO bzw. `null` (nie heute), E-Mail leer bleibt leer (Vertrag §2/§6, IMP-1) | F01 [Unit], F01 [HTTP] | belegt | belegt | belegt (D1) |
| F02 | UTF-8-BOM | `erzeuge.mjs csvMitBom` (f01 + BOM) | BOM entfernt, erste Überschrift „Personalnummer“ zugeordnet (§2) | F02 [Unit], F02 [HTTP] | belegt | belegt | belegt (B1) |
| F03 | Falsche Kodierung (Windows-1252) | `csv1252` | Umlaut erhalten, Hinweis `ZEICHENSATZ_ERSATZ` (§2) | F03 [Unit], F03 [HTTP] | belegt | belegt | belegt (B1) |
| F04 | TSV | `f04-tabs.tsv` | Format `tsv`, 2 Personen (§2) | F04 [Unit], F04 [HTTP] | belegt | belegt | belegt (B1) |
| F05 | XLSX (Datumszelle, Zahlen) | `xlsxGueltig` | Datum als `{typ:"datum"}`, ISO-Eintritt, Zahl 38,5 (§6) | F05 [Unit], F05 [HTTP] | belegt | belegt | belegt (D3) |
| F06 | XLS (BIFF) | `xlsGueltig` | gleiche Werte wie F05 als XLSX (§2, §5a) | F06 [Unit], F06 [HTTP] | belegt | belegt | belegt (B2) |
| F07 | Datumsformen | `f07-datumsformate.csv` | ISO und TT.MM.JJJJ gültig; 31.02., 2024-02-30, Monat 13, Text, US-Form: „Eintrittsdatum ungültig“, nur „überspringen“, Meldung ohne Wert; leer = `null` (IMP-1, `datumAusZelle`). E-2 (2026-12-01): zweistellige Jahre (`01.02.26`) und Zahlen statt Datum (`45658` als Text oder Zahlzelle) bleiben ungültig, dazu ein fester Zeilenhinweis mit dem Grund (ohne Wert); echte Excel-Datumszellen bleiben gültig | F07 [Unit], F07b [Unit], F07 [HTTP] | belegt | belegt | belegt (D1) |
| F08 | Datumssystem 1904 | `xlsx1904` | Parser normiert auf 1900, `datumssystemQuelle: "1904"`, Hinweis `DATUMSSYSTEM_1904`, gleiche Kalendertage wie 1900-Mappe, keine Doppelverschiebung (§6) | F08 [Unit], F08 [HTTP] | belegt | belegt | belegt (B2) |
| F09 | Formel-Injektion `=` `+` `-` `@` | `f09-formelzellen.csv`, `xlsxFormelzellen` | Text bleibt unverändert Text, nichts wird ausgewertet; echte Formelzelle liefert nur den gespeicherten Wert (§6); Ausgabeseite neutralisiert über `csvText` (SI-02) | F09 ×3 | belegt | belegt | belegt (B4, B10) |
| F10 | Doppelte Personalnummer in der Datei (auch Groß-/Kleinschreibung) | `f10-doppelte-personalnummer.csv` | alle beteiligten Zeilen „klären“, nur überspringen/klären, Art `personalnummer-datei` (personen.mjs) | F10 [Unit], F10 [HTTP] | belegt | belegt | belegt (B3) |
| F11 | Treffer gegen den Bestand | `f11-gegen-bestand.csv`, `f11b-aehnliche-nummer.csv` | exakte Nummer: klären, nie „neu“; ähnliche Nummer (Trennzeichen, führende Nullen, Schreibweise): klären; nur Name: Vorschlag, klären; neue Nummer: neu (IMP-1, IMP-3) | F11 [Unit] ×2, F11 [HTTP] | belegt | belegt (exakte Nummer und Namens-Treffer aus `f11-gegen-bestand.csv`; ähnliche Nummer `TP-00-01`/`tp0001` je als Einzelzeile gegen den Bestand, Art `personalnummer-aehnlich` → `b1`, seit Review-Nachbesserung #409 mit Mutanten-Gegenprobe; weitere Bestandsfälle in `import-endpunkt.test.js`) | belegt (D1, B11) |
| F12 | Leere Datei, nur Leerraum, nur Kopfzeile | `leer`, `nurLeerraum`, `nurKopf` | leer/Leerraum: Fehler ohne Teilergebnis, HTTP 422 `LEER`; nur Kopfzeile: lesbar, 0 Datensätze (§7, §9) | F12 [Unit], F12 [HTTP] | belegt | belegt | belegt (D4b) |
| F13 | Binär-/Nicht-Textdateien (PNG, EXE, Zufallsbytes, UTF-16-Text **ohne BOM**) | `png`, `exe`, `zufall`, `csvUtf16OhneBom` | `UNBEKANNTES_FORMAT` (Erkennung nach Inhalt, nicht Endung; NUL-Bytes sind kein CSV, §2); HTTP 422 ohne Stacktrace | F13 [Unit], F13 [HTTP] | belegt | belegt | belegt (B5) |
| F13b | Excel „Unicode-Text“: UTF-16 **mit BOM** (LE/BE, Tabulator, CRLF, `.txt`; E-3, 2026-12-01) | `txtUnicode`, `txtUnicodeBe`, `csvUtf16` | gelesen wie UTF-8 (Umlaute richtig, kein Hinweis); Grenzfälle ungerade Länge, halbes Ersatzzeichenpaar, NUL, Steuerzeichen, UTF-32 → `UNBEKANNTES_FORMAT`, XML/HTML → `NICHT_UNTERSTUETZT`; Zeilen-/Größengrenze wie UTF-8 | F13b [Unit] (3), F13b [HTTP] | belegt | belegt | belegt (B7) |
| F14 | Übergröße | 10 MB + 1 Byte (zur Laufzeit) | `DATEI_ZU_GROSS`; HTTP 413; kein Vorgang (§3) | F14 [Unit], F14 [HTTP] | belegt | belegt | belegt (B5) |
| F15 | Zeilen-, Spalten- und Zellgrenzen | `csvZeilen`, `csvSpalten`, `csvZelle` | 20.000 Zeilen ok / 20.001 `ZU_VIELE_ZEILEN`; 200 Spalten ok / 201 `ZU_VIELE_SPALTEN`; Zelle 32.767 ok / 32.768 `TEXT_ZU_GROSS`; HTTP 422 (§3) | F15 [Unit], F15 [HTTP] | belegt | belegt | belegt (B8) |
| F16 | ZIP-Bombe | `bombe*` | erklärt über 100 MB: `ENTPACKT_ZU_GROSS`; 50 MB bei hohem Verhältnis: `KOMPRESSION_VERDAECHTIG`; lügender Kopf: abgelehnt; zu viele Einträge: abgelehnt; schnell, kein Teilergebnis; Server antwortet danach weiter (§3, §5) | F16 [Unit], F16 [HTTP] | belegt | belegt | belegt (B9) |
| F17 | Dateinamen-/Pfadtricks (`../`, `..\`, NUL, RTL-Zeichen, 5000 Zeichen, `CON`, Shell-/HTML-Zeichen) | Namen im Test, Inhalt `f01-gueltig.csv` | Name steuert nie die Erkennung (§1/§2); gleiches Ergebnis bei jedem Namen; Hinweis ohne Namensteil und ohne Endung (E-4); HTTP 201, Name nicht im Ergebnis, keine Datei dieses Namens im Datenverzeichnis | F17 [Unit], F17 [HTTP] | belegt | belegt | belegt (B6, B10) |
| F18 | Unbekannte Spalten | `f18-unbekannte-spalten.csv` | nicht zugeordnet, nicht gelesen, kein Fehler, Werte tauchen in keinem Datensatz auf (FELDER als Weißliste) | F18 [Unit], F18 [HTTP] | belegt | belegt | belegt (B4) |
| F19 | Pflichtspalte fehlt | `f19-pflichtspalte-fehlt.csv` | `fehlendePflicht: ["einheit"]`, keine Datensätze; Vorschau 422 `PFLICHTSPALTE_FEHLT` | F19 [Unit], F19 [HTTP] | belegt | belegt | belegt (D4c) |
| F20 | Nicht unterstützte Formate | `xlsm`, `ods`, `xlsb`, `verschluesselt` | `NICHT_UNTERSTUETZT` (auch mit Endung .xlsx), Meldung „bitte als XLSX oder CSV speichern“ bei ODS; verschlüsselt: `PASSWORTGESCHUETZT`; kein Teilergebnis (§11, §5a) | F20 [Unit], F20 [HTTP] | belegt | belegt | belegt (B5, B10) |

Zählung: 20 Fälle; 20 auf Unit-Ebene belegt; **20 auf HTTP-Ebene** über den echten Handler belegt (2026-11-12: F01, F05, F09, F10, F12, F13, F14, F15, F16, F17, F19, F20; 2026-11-19 ergänzt: F02, F03, F04, F06, F07, F08, F11, F18); E2E-Ebene (Stand 2026-12-09, siehe §9): alle 20 im Browser belegt (die Aussage „offen“ im Text oberhalb der Tabelle ist überholt). **Befunde: 0** (alle acht neuen HTTP-Prüfungen bestätigen das Unit-Ergebnis ohne Abweichung; kein Test hält ein abweichendes Verhalten fest).

## 3. Beobachtungen (kein Befund)

- B-1 (Formel-Injektion): Der Import speichert Text mit führendem `=`, `+`, `-`, `@` unverändert (z. B. Nachname „=1+1“). Das entspricht dem Vertrag (der Parser interpretiert nichts, Formeln werden nicht ausgewertet) und der bestehenden Schutzstelle auf der Ausgabeseite (`csvText`, SI-02); F09 belegt beides. Andere Ausgabewege (Druck, Kalenderexport) sind nicht Gegenstand dieses Pakets.
- B-2 (Dateiname im Hinweis): Bei abweichender Endung erscheinen bis zu 10 Zeichen der Endung im Hinweis (Vertrag §2), also beliebige Zeichen aus dem Namen (z. B. `.csv;rm -rf`). Es sind nur Anzeigetexte; die Oberfläche muss sie als Text rendern (React tut das). Kein Verstoß gegen den Vertrag. **Erledigt 2026-12-01 (E-4):** Der Hinweis nennt nur noch das Format (`parser-kern.mjs`); F17 prüft den festen Satz, `pruefungen/import-datei-hinweise.test.js` den Namen `Liste.Mueller-Joerg`. Die Oberfläche zeigt ohnehin nur feste Sätze (P-1).
- B-3 (Binärdatei-Erwartung): Der bestehende Parsertest lässt für PDF/PNG/EXE sowohl `UNBEKANNTES_FORMAT` als auch `NICHT_UNTERSTUETZT` zu; F13 fixiert für die hier benutzten Dateien `UNBEKANNTES_FORMAT`, wie §2 („Alles Unbekannte“).

## 4. Fixtures und Datenschutz

Alle Personen heißen „Testperson NN“ (Vorname „Fiktiv“), Personalnummern `TP-nnnn`, E-Mail-Adressen nur `@example.invalid`, Einheit „Wohnbereich 1“, Konfession/Ort „Testkonfession“/„Testort“. Statische Textdateien liegen unter `pruefungen/import-fixtures/*.csv|tsv`; alle Binärdateien (XLSX, XLS, ZIP-Bomben, OLE) entstehen zur Laufzeit in `pruefungen/import-fixtures/erzeuge.mjs`, damit keine Binärdateien im Repository liegen. Keine echten Personendaten, kein Netz, kein Schreiben außerhalb des Wegwerfverzeichnisses.

## 5. Nicht geändert

Kein Produktionscode, `IMPORT_DATEI_AKTIV` bleibt aus, IMP-6-Verdrahtung und E-25/E-26 unberührt. Bestehende Importtests unverändert grün (`import-parser`, `import-bestand-imp1`, `import-endpunkt`).

## 6. Nachtrag 2026-11-30: Browser-E2E des Dateiwegs

`e2e/import-datei.spec.mjs` (Projekt 1024x768, echter Testserver mit `CENTRIC_IMPORT_AKTIV`, nur dort gesetzt in `e2e/global-setup.mjs`; antwortet der Importweg 404, werden die Tests übersprungen) spielt den Dateiweg im Browser durch. Im Browser belegt, jeweils über die echte Oberfläche mit Server-Gegenprobe: F01 (CSV, Kommazahl, zwei Datumsformen, leere Zellen; D1), F05 (XLSX mit Datumszelle und Zahl; D3), F07 (ungültiges Datum nur „überspringen“; D1), F11 (Treffer über die Personalnummer, „klären“, Aktualisieren nur mit ausdrücklicher Bestätigung; D1/D2), F12 (leere Datei; D4b), F13 (Nicht-Tabelle mit Endung .csv; D4a), F19 (Pflichtspalte fehlt; D4c), dazu Übernahme, Abbrechen mit Verwerfen (D5), axe WCAG 2.2 AA (D6), Mandantentrennung (D7) und die Meldung bei ausgeschaltetem Server-Schalter (D4d, mit nachgestellter 404-Antwort). Die übrigen Fälle (F02, F03, F04, F06, F08, F09, F10, F14 bis F18, F20) bleiben auf Unit- und HTTP-Ebene belegt; ihre Browser-Breite lohnt erst bei einem Befund der Live-QA. Die Spalte E2E der Tabelle oben ist der Stand vom 2026-11-19.

**Befund der Browser-Abnahme (behoben):** Die Oberfläche sendete keinen Anmeldekopf (`fetch` ohne `authorization`); der Server antwortete bei jedem Upload mit 401 `NICHT_ANGEMELDET`. Die Brückenprüfungen setzten den Kopf selbst und sahen das nicht. Behoben in `src/speicher.js` (`importAnfrage`, nur Adressen unter `/api/import/`) und `src/lib/import-schnittstelle.js`; Prüfung `pruefungen/import-anmeldekopf.test.js` (Produktionsweg gegen den echten Handler; Mutation: blankes `fetch` macht drei Prüfungen rot).

**Nachtrag 2026-12-01 (Browser-Breite):** `e2e/import-datei-breite.spec.mjs` belegt im Browser zusätzlich F02, F03, F04 (B1), F06, F08 (B2), F10 (B3),
F09, F18 (B4), F13 (UTF-16), F14, F20 (xlsm, ODS, verschlüsselt) (B5) und F17 (B6), je mit Server-Gegenprobe, sowie den Durchstich bei 390x844 mit axe (T1).
Damit sind im Browser 18 der 20 Fälle belegt, davon drei nur teilweise: F09 ohne die XLSX-Formelvariante (nur CSV), F20 ohne xlsb, F17 ohne NUL-Name und ohne Namen von 5000 Zeichen (die übrigen Varianten bleiben Unit/HTTP); F15 und F16 bleiben auf Unit-/HTTP-Ebene (Grenzen und ZIP-Bomben, der Browser fügt nichts hinzu).
Mutationen M1 (Windows-1252-Rückfall) und M2 (Dubletten in der Datei) machen B1 bzw. B3 rot. Restliste und Befunde: `IMPORT-RESTLISTE-2026-12.md`.

**Nachtrag 2026-12-17 (Telefonbreite der Zustände):** T2 in `e2e/import-datei-breite.spec.mjs` prüft bei 390x844 die Zustände Dateiwahl, Ablehnung (xlsm), Prüfen mit Zeichensatz-Hinweisliste, Dublette in der Datei, neuer Einheit und vorhandener Person, Aktualisieren mit Bestätigung, Vorschau und Ergebnis: kein waagrechtes Scrollen der Seite, kein Element oder Text außerhalb der Tabelle über dem rechten Rand des Blatts, jedes Bedienelement (auch die Spalte „Wahl“ der Prüftabelle, die im eigenen Bereich scrollt) nach Scrollen im Fenster erreichbar, axe WCAG 2.2 AA ohne Ausnahme in Hell und Dunkel; Gegenprobe über die API. Mutation: `white-space: nowrap` am Hinweistext der Dateiwahl macht T2 rot.

## 7. Nachtrag 2026-11-30: Art `schichtzyklus` (A2, außerhalb der 20 Fälle)

Die 20 Fälle oben gelten dem Personalimport. Für die Übernahme der Schichtmodelle (A2, `IMPORT-VERTRAG.md` §9a „Übernahme der Schichtmodelle“) gilt zusätzlich:

| Fall | Zweck | Unit | HTTP (echter Handler) | E2E |
|---|---|---|---|---|
| S01 | Upload → Analyse → Vorschau mit Prüfzeitraum (Prüfung im Faden) → Übernahme; Modell und Zuordnungen mit Server-Stempel; nur Geplantes geändert; Protokoll ohne Namen | Plan/Anwenden (`import-schichtzyklus-uebernahme.test.js`, Abschnitt Mutationen) | belegt (`import-schichtzyklus-uebernahme.test.js` „Ablauf“) | Server-Durchstich und Sichtbarkeit in der Pflege: `e2e/import-schichtzyklus.spec.mjs` Z1/Z2 (lokal grün, Kopf 7545d155: 18 passed, 1024x768, 1 Arbeiter; Lauf siehe `IMPORT-RESTLISTE-2026-12.md` §6); Dialog im Browser: Z3a (Tastatur, Escape, voller Weg bis Übernahme) und Z3b (axe ohne Ausnahmen, hell und dunkel), lokal 1024x768 grün; Rollen des Knopfs: `import-schicht-einhaengen.test.js` |
| S02 | Modell/Zeile mit Arbeitszeitbefund nur ausdrücklich; unzulässige Wahl 422; veraltete Bestätigung 409 | – | belegt | belegt (`e2e/import-schichtzyklus.spec.mjs` E5, E6a/b: Vorschau fehlt und veraltet 409; E9: unzulässige Wahl, verfälschte Anfrage ⇒ 422; E10: Modell und Zeile mit Arbeitszeitbefund nur ausdrücklich; E9/E10 am 2026-12-17 im Browser gelaufen, siehe §10) |
| S03 | Rückwirkung (Beginn heute): Vorgabe klären, ausdrücklich 422 | – | belegt | belegt (`e2e/import-schichtzyklus.spec.mjs` E3: Rückwirkung, Beginn heute) |
| S04 | Zeitraum ungültig, Beginn außerhalb, Prüfumfang > 20.000 Personentage | Zeitraumtexte (`import-schicht-oberflaeche.test.js`) | belegt | belegt (`e2e/import-schichtzyklus.spec.mjs` E1, E2, E4, T1: Zeitraum ungültig, Beginn außerhalb, Prüfumfang zu groß) |
| S05 | Bestand nach der Vorschau geändert → 409, nichts geschrieben | – | belegt | belegt (`e2e/import-schichtzyklus.spec.mjs` E6a/b) |
| S06 | Mandanten-/Personentrennung, Rollen SV/MA/BR 403, Schalter aus 404 | – | belegt | belegt bis auf die genannten Grenzen (`e2e/import-schichtzyklus.spec.mjs` E8a Schalter aus und E8b 403 nachgestellt, E8c Vorgang unbekannt echt; E11: Rollen SV/MA/BR gegen den echten Testserver 403, E12: Mandantentrennung im Browser, fremde Personalnummer ⇒ nur „klären“; E11/E12 am 2026-12-17 im Browser gelaufen, siehe §10; E13: Oberfläche der Rollen Subplaner, Beschäftigte und Betriebsrat ohne Importknopf und ohne Importdialog, Mutation `importErlaubt` immer wahr macht E13 rot); **nicht im Browser:** Personentrennung innerhalb eines Betriebs (nur HTTP) |
| S07 | Faden: Zeitlimit, Absturz, falsche Antwort, Belegung, Speichergrenze; Differenz Faden = direkt; Umgebung (Drift) | belegt | belegt | – |
| S08 | Wiederholschutz derselben Datei; Wiederverwendung eines gleichen Modells; Namenskonflikt | belegt | belegt | Z1 (Wiederholschutz) |
| S09 | Oberflächen-Schicht gegen den echten Handler: Wahl nur aus `erlaubt`, Häkchen, Doppelklick, keine Namen in der Anzeige | – | belegt (`import-schicht-oberflaeche.test.js`, Einhängepunkt `import-schicht-einhaengen.test.js`) | belegt lokal 1024x768 (`e2e/import-schichtzyklus.spec.mjs` Z3a/Z3b) |

## 8. Nachtrag 2026-12-01: Fehlerzustände des Schicht-Dialogs im Browser

`e2e/import-schichtzyklus.spec.mjs` belegt S03, S04 und S05 vollständig, S02 und S06 nur teilweise (Tabelle §7) im Browser mit Meldungstext, Rückfalloption, ohne Personendaten, axe ohne Ausnahmen; Telefonbreite T1. **Nicht im Browser geprüft:** Arbeitszeitbefund nur ausdrücklich und unzulässige Wahl 422 (S02), Mandanten-/Personentrennung und Rollen SV/MA/BR 403 (S06; der 403 ist nur nachgestellt). Nachgestellt (Serverantwort per Route) sind 503 `ZU_VIEL_GLEICHZEITIG`, Schalter aus und 403; die Rollenprüfung selbst bleibt HTTP-belegt. Einzelheiten: `IMPORT-RESTLISTE-2026-12.md` §6.

## 9. Nachtrag 2026-12-09: Browser-E2E aller 20 Fälle über den Dateiweg

`e2e/import-datei-breite.spec.mjs` ist um B8–B11 ergänzt (Testinstanz aus `e2e/global-setup.mjs`, Schalter `CENTRIC_IMPORT_AKTIV` nur dort, synthetische Dateien aus `pruefungen/import-fixtures/erzeuge.mjs`; Produktion unberührt, Textweg zählt nicht):
B8 F15 (20.001 Zeilen, 201 Spalten, Zelle 32.768 abgelehnt; 200 Spalten und Zelle 32.767 gelesen), B9 F16 (ZIP-Bomben: erklärt über 100 MB, hohes Verhältnis, lügender Kopf, 1001 Einträge; danach geht eine gültige Datei), B10 F09 als XLSX-Formelzellen (Text bleibt Text, keine Verknüpfung), F20 xlsb, F17 mit Namen von 5000 Zeichen, NUL-Zeichen und `CON`, B11 F11 ähnliche Personalnummer (`br0221` gegen `BR-0221`: Vorgabe „klären“, ohne Wahl „Noch offen“, Bestand unverändert).
Damit sind im Browser alle 20 Fälle belegt (Spalte E2E: belegt; Zuordnung F01/F05/F07/F11/F12/F13/F19 `import-datei.spec.mjs`, übrige `import-datei-breite.spec.mjs`). Hinweis zu F20 xlsb: Die Fixture trägt keinen xlsb-Inhaltstyp, die Meldung ist daher „keine unterstützte Tabelle“ (Code `NICHT_UNTERSTUETZT`, wie im Unit-Test). Lauf: Projekt 1024x768, 24 passed. Befunde: keine.

Prüfnachweise zu §9: Beide Specs über alle Projekte (isoliert, 4 Arbeiter): 24 passed, übrige übersprungen (nur 1024x768 schreibt). Mutationsproben (Produktcode temporär geändert, Test rot, zurückgenommen): B8 `zeilen` 20000 auf 30000; B9 `archivEintraege` 1000 auf 5000; B10 Meldungstext „keine unterstützte Tabelle“ geändert; B11 Zweig `personalnummer-aehnlich` abgeschaltet.
Erwartungen gegen den Bestand belegt: F11 ähnlich: `server/lib/import/personen.mjs` Z. 21 („Auswahl je Datensatz: neu | aktualisieren | ueberspringen | klaeren“), Z. 290 (Art `personalnummer-aehnlich`), Z. 303 (`erlaubt = neu, ueberspringen, klaeren`, `vorgabe = klaeren`); nur die exakte Nummer verbietet „neu“ (Z. 301-302); der Vertrag selbst regelt dies nicht, die Matrix-Zeile F11 sagt „ähnliche Nummer: klären“ (Vorgabe, nicht Sperre). F20 xlsb: `IMPORT-VERTRAG.md` Z. 35 und Z. 41 (Paket ohne Arbeitsmappen-Override im Inhaltstyp: `NICHT_UNTERSTUETZT`), Z. 38 und Z. 403 (xlsb nicht unterstützt); Code `parser-kern.mjs` Z. 522.

## 10. Nachtrag 2026-12-11: S02 und S06 im Browser (am 2026-12-17 ausgeführt)

Zweig `import/buendel-1112`. `e2e/import-schichtzyklus.spec.mjs` (Projekt 1024x768, selber Betrieb und Ablauf wie E0–E8c, keine weitere Browser-Anmeldung, **kein** zusätzlicher `/api/zugaenge`-Aufruf) um vier Fälle ergänzt:

| Fall | Matrix | Inhalt |
|---|---|---|
| E9 | S02 | Modell mit Arbeitszeitbefund (sechs Nachtdienste in Folge, Grenze vier): Vorgabe „klären“, „Übernehmen“ nur ausdrücklich wählbar; der Zeile am nicht übernommenen Modell wird „Übernehmen“ nicht angeboten; eine am Netz verfälschte Anfrage (Wahl für die Zeile) beantwortet der echte Server mit 422 `ENTSCHEIDUNG_UNZULAESSIG`, Meldung im Dialog, nichts geschrieben |
| E10 | S02 | ausdrückliche Wahl für Modell, danach für die Zeile; erst die Wahl übernimmt (Zähler, Bestätigung, Gegenprobe über die API) |
| E11 | S06 | Rollenzugänge Subplaner, Beschäftigte, Betriebsrat des Demo-Betriebs (global-setup): Upload der Art `schichtzyklus` 403 `KEINE_BERECHTIGUNG`, Demo-Betrieb unverändert |
| E12 | S06 | Mandantentrennung im Browser: Die Leitung des Demo-Betriebs lädt eine Datei mit der Personalnummer des anderen Betriebs; Vorschau „Personalnummer im Betrieb unbekannt“, nur „klären“, nichts übernommen, beide Betriebe unverändert |
| E13 | S06 | (Nachtrag 2026-12-17) Oberfläche ohne Recht: Subplaner, Beschäftigte, Betriebsrat des Demo-Betriebs melden sich im Browser an; wo „Personal“ offensteht, fehlen „Importieren“, „Liste einlesen“, „Schichtmodelle aus Datei“ und jeder Importdialog |

**Status (2026-12-17):** E9–E13 laufen im Browser grün (`werkzeug/isoliert.sh`, Projekt 1024x768, 1 Arbeiter, gesamte Spec 24 passed, 2,3 min); die Zellen in §7 sind „belegt“. Nicht im Browser abgedeckt bleibt die Personentrennung innerhalb eines Betriebs (nur HTTP); die Oberfläche für Rollen ohne Recht deckt E13 (Server-403 per API: E11). Wächter: `pruefungen/imp8-e2e-abdeckung.test.js` (jede in der Matrix genannte E2E-Kennung steht als Testtitel in der genannten Spec).

## 11. Nachtrag (2026-12-24): Belegte Git-Commit-Referenzen (T11 / IMP-8)

Nachzug der fehlenden Merge- und Folge-Commits (alle direkt aus der Git-Historie geprüft; die Tabellen §2 und §7 bleiben unverändert):

- `80f99de3e` (2026-11-12): Merge PR #215 (`feature/imp-8-testmatrix`).
- `241618265` (2026-11-20): Merge PR #409 (`test/imp8-testmatrix-rest`, HTTP-Rest geschlossen).
- `4562d9013` (2026-12-09): Browser-E2E Dateiweg (`B8–B11`).
- `75834be90` (2026-12-09): `B8–B11` grün, Matrix-Nachtrag (alle 20 Fälle im Browser).
- `32c65dc0a` (2026-12-09): Matrix §2 E2E-Spalte, Mutations- und Vertragsnachweis.
- `09e9501df` (2026-12-01): Merge PR #712 (`acc45/import-rest-inkrement`).
- `a10b9d1e4` (2026-12-11): `S02`/`S06` (`E9–E12` ergänzt; anschließend in `a8455ef6d` im Browser ausgeführt) und Wächter `imp8-e2e-abdeckung.test.js`.
- `a8455ef6d` (2026-12-17): `T2` Telefonbreite, `E9–E12` im Browser ausgeführt, `E13` Rollen ohne Importeinstieg.
- `257e8fc8e` (2026-12-21): `W13` FN-Abnahme `T11` (`docs/acc45/fn-abnahme-w13-s3-s5-z10-t11.md`).
- `25323cb84` (2026-12-23): E2E-Fix in `e2e/import-schichtzyklus.spec.mjs` (Warten auf entprellte Tour-Speicherung).
