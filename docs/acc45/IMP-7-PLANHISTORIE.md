# IMP-7 — Historische Dienstpläne: Analyse wiederkehrender Muster (Stand 2026-12-11)

Zweig `import/buendel-1112`. Betreiberentscheidung 11.12.2026 (UMFANG-2 B): auch zurückgestellte Pakete werden vollständig entwickelt und getestet; die produktive Aktivierung bleibt gesperrt. Vertrag: `IMPORT-VERTRAG.md` §14. Test: `pruefungen/import-planmuster-imp7.test.js` (`npm run pruefung:import-planmuster`).

## 1. Prüfung der Blockade (Register: BLOCKED, Abhängigkeit IMP-6)

Das Register (Notiz vom 2026-11-13) nannte fünf Voraussetzungen aus IMP-6. Stand im Code:

| Voraussetzung | Stand | Beleg |
|---|---|---|
| (a) Bibliothek und Modellformat | vorhanden | `server/lib/import/schichtmodelle.mjs`, `server/lib/schichtzuordnung.mjs` |
| (b) Speicherweg für Zuordnungen mit Server-Stempeln | vorhanden | PR #263, `schichtzuordnung.mjs` |
| (c) historischer Schutz abgeschlossener und freigegebener Monate | vorhanden; Fragen 1 bis 3 und 8 sind entschieden (Q1 bis Q3 am 2026-11-14, Frage 8 als P2-26) | `ENTSCHEIDUNGSLISTE.md`, `ABSCHLUSS-ABGLEICH.md` (P2-26) |
| (d) Übernahme der Importzuordnungen in den Bestand | vorhanden (A2) | `server/lib/import/schichtuebernahme.mjs`, `IMPORT-VERTRAG.md` §9a |
| (e) Wirkung der Zuordnung auf die Planrechnung | vorhanden, hinter `CENTRIC_SCHICHTMODELL_WIRKUNG` mit Stichtag (E-9, entschieden 2026-12-03), aus | `server/lib/schichtmodell-wirkung.mjs`, `fachpruefung.mjs` |

Für den **lesenden** Teil sind die Abhängigkeiten damit erfüllt. Das Register führt IMP-6 weiter als `IN_PROGRESS` (Review, Staging und Abnahme offen); das ist eine Entscheidung des Koordinators und hindert die Analyse nicht, weil sie weder Modelle noch Zuordnungen schreibt.

## 2. Gebaut (nur lesend, hinter Schalter, Vorgabe aus)

- **Importart `planhistorie`** in `/api/import/*` hinter `CENTRIC_IMPORT_PLANMUSTER` (zusätzlich zu `CENTRIC_IMPORT_AKTIV`). Tabelle `Personalnummer | Datum | Dienst`, eine Zeile je Person und Tag.
- **Mustererkennung** je Person: kleinste Zykluslänge 1 bis 84 (Ressourcenlimit, keine Geschäftsregel), bei der jeder Zyklustag an mindestens zwei bekannten Tagen belegt ist und derselbe Dienst wiederkehrt; zuerst exakt, dann mit Abweichungen (je Zyklustag mindestens 75 % und insgesamt mindestens 90 % Übereinstimmung). Abweichungen werden mit Datum genannt (bis zu zehn). Unbelegte Zyklustage werden nie geraten: Ergebnis `zu-wenig-daten` oder `kein-muster` (mit `geprueftBis`).
- **Modellkandidaten:** gleiche Muster, auch gegeneinander verschoben, werden zu einer Gruppe mit kleinster Drehung als Kandidat zusammengefasst. `beginn` und `versatz` je Person haben das Format der Zuordnung aus IMP-6 (am Beginn arbeitet die Person Zyklustag Versatz + 1); der Rundlauf gegen `zyklusIndex` ist getestet. Für einen anderen Beginn gilt `versatz' = (versatz + Tage zwischen beginn und neuem Beginn) mod Länge`.
- **Keine Schreibwirkung:** `uebernahme` antwortet 422 `NUR_ANALYSE`, `vorschau` ist nie `bereit`, es gibt keine Bestätigung; Bestand byte-gleich geprüft. Nur vergangene Tage werden ausgewertet (heute und Zukunft: gezählt, nicht ausgewertet), damit historische Daten nie mit künftiger Planung vermischt werden. Ein auswählbarer Zeitraum (`von`/`bis`) begrenzt die Auswertung.
- **Lücken sind unbekannt, nie frei:** `luecken` je Person zählt die unbekannten Tage zwischen erstem und letztem Tag. Eine Datei ohne die freien Tage ergibt ein Muster „nur Dienst“ mit vielen Lücken; die Zahl macht das sichtbar.
- **Datenschutz:** Antwort und Protokoll ohne Namen, Personalnummern, Dateinamen und Zelltexte; unbekannte Kürzel nur als `?n`.

**Freigabe der Ablage (18.12.2026, Betreiberauftrag; Produktion nur Demobetriebe):** Die Code-Konstante `PLANHISTORIE_FREIGEGEBEN` steht auf `true`. Speichern bleibt an `CENTRIC_IMPORT_AKTIV` und `CENTRIC_IMPORT_PLANMUSTER` gebunden (sonst 404); Lesen, Auskunft, Ausgabe und Löschen gehen immer. Die Frist (24 Monate) ist eine vorläufige Annahme, je Betrieb einstellbar (`aufbewahrung.planhistorieMonate`), kennzeichnet nur und löscht nichts; Ansicht, CSV-Ausgabe, Löschvorschau am Prüftermin und Frist in Verwaltung > Datenschutz. Die rechtlichen Punkte aus §3 Punkt 3 bleiben für echte Kunden offen; Beschluss und Schritte: `LOESCHWEG-FREISCHALTUNG-1218.md`.

**Oberfläche (13.12.):** Im Dialog „Schichtmodelle aus Datei“ führt „Alte Dienstpläne auf Muster auswerten“ (nur wenn `GET /api/bestand` `planmusterImport` meldet: Leitung/Planung und beide Schalter) zu Upload, Spaltenzuordnung, Mustern, Ergebnis je Person und Zeitraumwahl. „Muster als Schichtmodelle prüfen“ gibt die übernehmbaren Muster als Modelltabelle (ohne Personendaten, ohne Zuordnungen) an den Schichtmodell-Import (A2) mit dessen Arbeitszeitprüfung und Bestätigung. Tests: `pruefungen/import-planhistorie-ui-imp7.test.js`. Browser: `e2e/import-schichtzyklus.spec.mjs` Z4 (1024x768, isoliert, axe).

## 3. Nicht gebaut: Import ausgewählter Zeiträume (Schreiben historischer Pläne)

Der Schreibteil der Registerzeile („Import ausgewählter Zeiträume mit Vorschau“) bleibt offen, weil dafür Fachentscheidungen fehlen (nichts erfunden, keine Annahme im Code):

1. **Ablage:** Wohin gehört ein historischer Plan? Die Akzeptanz verlangt „historische Daten klar von künftiger Planung getrennt“ und „keine unbeabsichtigte Änderung vorhandener Pläne“. Ein eigener Bereich (Datenmodell) oder die vorhandenen Einteilungen/Abweichungen vergangener Monate? Der Betrieb kennt Monatsabschluss, Freigabe und Eingefrorenes; Zusammenspiel mit F37 (Eingefrorenes Ist nachspielen) und P2-16 A (keine automatische Änderung historischer Stunden).
2. **Wirkung auf Konten:** Darf importierte Historie Salden, Ist-Stunden, Urlaub oder Zuschläge berühren? Empfehlung: nein (nur Anzeige und Mustergrundlage), bis entschieden.
3. **Aufbewahrung und Datenschutz:** Historische Pläne enthalten Daten auch ausgeschiedener Beschäftigter. Plandatenfrist (F36), Löschlauf, Auskunft nach Art. 15 DSGVO und Rechtsgrundlage sind vor einer Speicherung zu klären (Betreiber/Datenschutz).
4. **Rechte:** Wer darf historische Pläne importieren (Leitung, Planung, nur mit `org.edit`)?

## 4. Offene Fachfragen an den Betreiber

- F1 Bedeutung eines Tages **ohne Zeile**: unbekannt (gebaut, Vorgabe) oder frei? Empfehlung: unbekannt, weil Exporte oft nur Arbeitstage enthalten.
- F2 **Format:** gebaut ist nur die lange Form. Welche Exporte anderer Planungsprogramme sollen unterstützt werden (Breitformat, Mehrfachblätter)? Dafür werden anonymisierte Beispielexporte gebraucht; ohne sie wird nichts nachgebaut.
- F3 **Abwesenheitskürzel** in Historien (Urlaub, Krank, Feiertag): Sie sind keine Dienstarten des Betriebs und erscheinen heute als `?n` (Kandidat nicht modellfähig). Sollen sie als unbekannter Tag zählen, auf Abwesenheitsarten des Betriebs abgebildet oder getrennt ausgewiesen werden?
- F4 **Schwellen** der Mustererkennung (mindestens zwei Beobachtungen je Zyklustag, 75 % je Zyklustag, 90 % insgesamt, Länge bis 84): fachlich bestätigen oder ändern.
- F5 Punkte 1 bis 4 aus Abschnitt 3 (Ablage, Wirkung auf Konten, Aufbewahrung/Datenschutz, Rechte) vor dem Schreibteil.

## 5. Für den unabhängigen Opus-Review kritisch

- `server/funktionen/import.mjs`: die drei neuen Zweige `planhistorie` (analyse, vorschau, uebernahme) und `artenAktiv()`; Schalter bei jeder Anfrage gelesen, offene Vorgänge sterben mit dem Schalter (404); kein Zweig schreibt (`v.plan = null`, kein `uebernehmen`).
- Mandantentrennung: `mandant` stammt nur aus `eigenerMandant(bestand, sitzung)`; `personId` nur aus dessen Personen.
- Antwortinhalt ohne Personendaten (Test `ohneGeheimes`), Protokollzeile nur mit Zahlen.
- Last: Kosten O(Tage × Länge) je Person, gemessen 20.000 Tage einer Person unter 3 s, 20.000 Personen mit je einer Zeile unter 3 s (synchron im Prozess, ohne Faden, Bremse „schreiben“ wie die Schichtvorschau). Ob die Rechnung bei der größten zulässigen Eingabe (20.000 Zeilen) für den Ereignisschleifen-Takt vertretbar ist oder in den Faden gehört, ist zu beurteilen.
- Statistische Aussage: Muster sind Vorschläge; die Schwellen sind nicht fachlich bestätigt (F4).
