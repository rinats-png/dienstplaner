# WP-I31 Teil 1 — F6 Fragen an Daten (deterministischer Katalog, Schalter aus)

Stand: Teil 1 implementiert und lokal getestet. Nicht integriert, nicht auf Staging geprüft, nicht fachlich freigegeben.
Echte Modellaufrufe mit Personendaten bleiben hinter E-25/E-26; in diesem Stand gibt es **keinen** Modellaufruf (kein Gateway eingehängt).

## Was es ist

Eine Frage in einem Satz wird durch Stichwörter und Muster (kein Modell) einer Abfrage aus einem **geschlossenen Katalog** zugeordnet.
Jede Abfrage ist eine reine Rechnung über die Rollensicht (`bestandFuerRolle`) und die Engine (WP-I12). Es gibt keine freie Abfrage.

| Abfrage | Frage (Beispiel) | leitung, planer | subplaner | mitarbeiter |
|---|---|---|---|---|
| `besetzung_tag` | Wie ist die Besetzung am 04.11.? | Betrieb, Ist und Soll | eigene Einheit, nur Ist | nicht erlaubt |
| `frei_am_tag` | Wer ist am Montag frei (mit Qualifikation PFK)? | Betrieb | eigene Einheit | nicht erlaubt |
| `stundenkonto` | Wie sind die Überstunden im November? | Betrieb | nur sich selbst | nur sich selbst |
| `urlaub_uebersicht` | Wer hat im November Urlaub? | Betrieb | eigene Einheit | nur eigener Urlaub |
| `eigene_dienste` | Wann sind meine nächsten Dienste? | nur eigene | nur eigene | nur eigene |

**Zugang heute: nur `leitung` und `planer`** (Positivliste F6, `rolleDarf`). Alle anderen Rollen, auch `subplaner` und `mitarbeiter`: `KI_ROLLE`, ohne dass ein Bestand geladen wird. Die Spalten subplaner/mitarbeiter oben sind die im Code vorbereitete (Tiefenverteidigung) Stufung, bis Frage 2 entschieden ist.

| Teil | Datei |
|---|---|
| Serverseitiger Kern | `server/lib/intelligence/funktionen/fragen-an-daten.mjs` (`frageAnDaten`, `abfrageZuordnen`, `FRAGEN_KATALOG`) |
| Tests | `pruefungen/intelligence-fragen-an-daten.test.js` (läuft in `pruefung:intelligence`) |

## Regeln (per Test belegt)

- **Schalter aus (Vorgabe):** wie das Gateway `gatewayAn(schalter)`; beide Ebenen `"an"`, sonst `KI_AUS` vor allem anderen. Dazu die Freigabe `F6` (`funktionenFreigegeben`), sonst `KI_FUNKTION`.
- **Nur die Rollensicht:** Rolle, Person, Raum, Betrieb kommen aus der Sitzung; die fragende Person muss im Betrieb der Sitzung stehen (sonst `KI_NICHT_GEFUNDEN`). Beschäftigte sehen nur sich selbst; die Schichtverantwortung nur ihre Einheit (Einheit am Stichtag, aus ihrer Sicht).
- **Keine Gesundheits- oder Abwesenheitsangaben:** Krankmeldungsfälle, Klärungsmarkierung, Notizen, Gründe und Abwesenheitsarten werden nie gelesen oder ausgegeben. Urlaub erscheint nur mit Person, Von, Bis. Wer abwesend ist, ist bei „wer ist frei“ nur „nicht aufgeführt“ (ohne Hinweis auf die Art). Betriebsratsmitglieder stehen in keiner Personenliste. Belegt durch exakte Ausgaben, eine Verbotsliste über alle Rollen und Fragen, und Mutationsprüfung (Art/Grund in der Urlaubsliste ausgeben und die Urlaubsfilterung entfernen: fünf Tests schlagen an; „mitarbeiter“ in die Rollenliste von `frei_am_tag` aufnehmen: drei Tests schlagen an).
- **Fragen nach Gesundheit, Gründen, Klärung, Betriebsrat** (Wortliste der Leck-Prüfung plus Stichwörter): `abgelehnt`, vor jeder Abfrage.
- **Ist-Zeiten:** das Stundenkonto rechnet die Engine; ohne Zugang zu den Ist-Daten (Rollenschutz) liefert sie „nicht verfügbar“ (`verfuegbar: false`, `stunden: null`), nie eine Planzeit. Die Funktion rechnet nichts selbst.
- **Frage:** höchstens 300 Zeichen; Kontaktdaten und Kontonummern werden mit `frageBereinigen` (`hilfe/suche.mjs`, importiert, nicht kopiert) entfernt; die Frage wird nicht gespeichert, nicht protokolliert, in keiner Ausgabe und keiner Fehlermeldung wiederholt (Quelltextprüfung: kein console, kein Schreiben, kein Netz).
- **Begrenzung:** höchstens 100 Zeilen (`gekuerzt`), höchstens 400 Personen, Urlaubszeitraum höchstens 62 Tage, Dienste 14 Tage. Bremse: der Aufrufer hängt den bestehenden Mechanismus (`bremse("…", kennungPerson)`) als Funktion ein; nicht frei: `KI_LIMIT`, vor dem Laden des Bestands.
- **Modell:** optional, nur für `leitung`/`planer` (Positivliste F6), nur über das übergebene Gateway (heute keines: „nicht verfügbar“). Das Gateway bekommt ausschließlich die bereinigte Frage, nie ein Ergebnis oder einen Namen; die Antwort ist ein beigefügter Entwurfstext, die berechnete Antwort bleibt die Antwort.
- Keine Route, kein neues Recht: `RECHTEMATRIX.md` und das Routeninventar bleiben unverändert.

## Offene Fragen (Produktentscheidung nötig)

1. **HTTP-Weg:** Der Gateway-Weg `/ki` ist nicht eingehängt. Eine Route (nach dem Vorbild `/api/hilfe/*`: Arbeitssitzung, `bremse`, Schalter, `arbeitssitzung.test.js`, Routeninventar, `RECHTEMATRIX.md`) und die Oberfläche (Kommandoleiste) fehlen; Betreiberfreigabe nötig.
2. **Rollen über die Positivliste hinaus (offen):** Positivliste F6 nennt nur `leitung` und `planer`; die ganze Funktion ist daran gebunden. Sollen `subplaner` (eigene Einheit) und `mitarbeiter` (nur sich selbst) den Katalog bekommen, ist das eine Produktentscheidung samt Änderung der Positivliste (und ihres Abdrucktests); die Stufung im Code ist vorbereitet.
3. **Offene Krankmeldungen (RB-5):** erledigt wie bei F3: `frei_am_tag` bekommt vom Aufrufer die Pflichtfunktion `ausgeschlossenAm(sicht, tag)` (serverseitig `offenePersonenAm`, klaerung.mjs); Personen mit offenem Fall werden nie als frei aufgeführt, ohne Hinweis auf den Fall. Die Funktion liest selbst keine Fälle (Quelltextprüfung). Der feste Hinweis zu kurzfristigen Ausfällen bleibt.
4. **Zweiter Schritt „Frage → Abfrage durch das Modell“** (Plan: zwei Schritte) und Alias-Weg: erst nach E-25/E-26; der Katalog bleibt dann die einzige Menge möglicher Abfragen.
5. **Katalog erweitern:** Qualifikationsablauf, Wunschfrei, Ruhezeit-Befunde, Zuschläge — je Abfrage Rolle und Sicht neu prüfen.
6. **Person ohne Personensatz im Betrieb** (z. B. reine Organisationszugänge) bekommt `KI_NICHT_GEFUNDEN`.

---

# WP-I31 Rest — Abfrage „ablaufende Nachweise“, Zuordnung durch das Modell (zweiter Schritt), dunkler Weg und Karte

Stand: implementiert und lokal getestet (gezielte Läufe, `--maxWorkers=2`, kein Volllauf, kein Browser). Nicht integriert, nicht auf Staging geprüft, nicht produktiv,
nicht unabhängig reviewt. In der Produktion AUS: beide Wege antworten 404, solange die Konstante `FRAGENDATEN_AN` im Code `false` ist (keine Umgebungsvariable).
Kein Modellaufruf im Weg, kein Anbieter, kein Netz, keine echten Daten.

| Teil | Datei |
|---|---|
| Kern: Abfrage `qualifikation_ablauf`, Zuordnung durch das Modell (`modellZuordnung`) | `server/lib/intelligence/funktionen/fragen-an-daten.mjs` |
| Weg `GET /api/fragendaten/status`, `POST /api/fragendaten` | `server/funktionen/fragendaten.mjs` (Bremse `GRENZEN.fragendaten`, 20 je Minute je Person; `ausgeschlossenAm` aus `offenePersonenAm`, RB-5) |
| Karte (dunkel) in Prioritäten | `src/ansichten/intelligence/FragenAnDaten.jsx`, Abrufe in `src/speicher.js` |
| Tests | `pruefungen/intelligence-fragen-rest.test.js` (15), `pruefungen/intelligence-werkstatt-http.test.js` (beide Wege), `pruefungen/intelligence-werkstatt-ui.test.js`; Katalogpins in `intelligence-fragen-an-daten.test.js` um die neue Abfrage erweitert (Zeilen 95, 223) |

## Regeln (per Test belegt)

- **Neue Abfrage `qualifikation_ablauf`** (nur Leitung und Planung): Qualifikationsnachweise mit Ablaufdatum, die in den nächsten 60 Tagen ablaufen oder abgelaufen sind (`nachweisStand`, Engine-Stand), sortiert nach Ablauf. **Nie:** Nachweise ohne Datum (nurStatus, etwa Masernschutz) und Qualifikationen mit Gesundheitsbezug im Namen (Impfung, Untersuchung, Tauglichkeit …).
- **Zuordnung durch das Modell (zweiter Schritt):** nur auf ausdrücklichen Wunsch des Aufrufers (`modellZuordnung: true`, Vorgabe aus) **und** nur wenn die Regel keine Abfrage fand. Das Modell bekommt `Frage: <bereinigt>` und die Kennungen des Katalogs der Rolle und darf **genau eine Kennung** nennen; alles andere heißt „keine passende Abfrage“. Parameter (Tag, Monat, Qualifikation, Dienst) liest weiter nur der Kern aus der bereinigten Frage; der Katalog bleibt die einzige Menge möglicher Abfragen. Vor dem Aufruf prüft der Kern die Frage lokal (Klarnamen aus der Sicht, Gesundheits-, Kontakt-, Zugangsmuster): bei Befund wird das Modell nicht gefragt (Klarnamen verbleiben lokal). Gesundheitsfragen werden wie bisher schon vorher abgelehnt. Antwort trägt `zuordnung: "modell"`; ohne Modellzuordnung ändert sich kein Antwortschlüssel. Der HTTP-Weg schaltet die Modellzuordnung nie ein (kein Gateway).
- **Alias-Weg:** entfällt für diese Funktion, weil kein Katalogeintrag einen Personenparameter hat; Namen in der Frage gehen nie an ein Modell.
- **Weg:** wie bei WP-I20 (Konstante, Sitzung, wirksame Rolle, zweiter Faktor, Betrieb mit Schalter F6, Bremse im Kern, Rumpf nur `{frage}`); die Frage wird nie gespeichert, protokolliert oder wiederholt (auch nicht im 500er); Herkunft: Rechnung `systemgestuetzt`, ein Modelltext getrennt als `modellText`.

## Offen / Fachfragen

1. **Rollen über die Positivliste hinaus** (Frage 2 oben) bleibt Produktentscheidung; der Weg und die Karte bedienen nur Leitung und Planung.
2. **Standardwert der Modellzuordnung:** heute aus (Opt-in). Ein Standard „an“ würde den bestehenden Test „bei keiner passenden Abfrage wird das Gateway nie gerufen“ widerlegen; Entscheidung der Produktverantwortung, falls gewünscht.
3. **Katalog erweitern:** Ruhezeit-Befunde und Zuschläge bewusst nicht aufgenommen (Personenbezug, Vergütungsbewertung, Mitbestimmung); Wunschfrei nicht aufgenommen (Datenmodell je Betrieb prüfen). Je Abfrage Rolle und Sicht neu prüfen.
4. Die berechnete Liste „frei am Tag“ führt für Leitung und Planung auch Personen mit Rolle `kunde` im Personenbestand auf (bestehendes Verhalten von Teil 1, nicht geändert): prüfen, ob solche Zugänge im Betrieb überhaupt als Personen geführt werden.

## Nachtrag 12.12.2026 (C-2 umgesetzt)

Auch der Erklärtext-Weg prüft die Frage lokal, bevor das Modell gefragt wird (Namen aus der Sicht, Gesundheits-, Kontaktmuster); bei Befund „nicht verfügbar“,
die berechnete Antwort bleibt. Planungsdaten (ohne Jahr oder ab 2020) zählen dabei in beiden Modellwegen nicht als Kontaktangabe (vorher wurde jede Frage mit
ausgeschriebenem Datum nie zugeordnet); ältere Jahre (Geburtsdaten) sperren weiter. Tests: `intelligence-fragen-an-daten.test.js` (rot → grün). Nicht unabhängig reviewt, Schalter unverändert aus.
