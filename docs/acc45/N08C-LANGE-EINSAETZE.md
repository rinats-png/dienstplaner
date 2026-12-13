# N-08 c: Ungeplante lange Einsätze (über 24 h) — Analyse und Vorbereitung

Stand 06.12.2026, Paket W209 Teil 3. Grundlage: Betreiberentscheidung N-08 c (`ENTSCHEIDUNG-BETREIBER-2026-12-06.md`) und die Stopp-Begründung zu A-7 aus W206
(`BESTAND-UNABHAENGIG-2026-12-05.md`). **Nur Analyse und Prüffälle. Kein Produktcode für die Erfassung, keine Migration, kein neuer Schalter.**

## 1. Was die Entscheidung verlangt (Kurzfassung)
Ungeplante 24-h-Einsätze sollen tatsächlich erfasst werden können; Bestätigung und Prüfung durch eine unabhängige berechtigte Leitung; die Erfassung scheitert nicht an
einer vorherigen Genehmigung. Zu untersuchen: vollständige Anfangs- und Endzeitpunkte mit Datum als technische Grundlage (auch Einsätze über 24 h und Zeitumstellung).
Pausen und tatsächliche Arbeitszeit getrennt. Keine automatische Bestätigung der Rechtmäßigkeit, kein gewöhnlicher Umgehungsweg, keine umfassende Zeitmigration ohne
gesonderte Risikoprüfung.

## 2. Ist-Stand: wie eine Ist-Zeit heute dargestellt wird
- **Ist-Zeit (`erfassung`)** liegt je `personId|Tag` als `{ start, ende, bestaetigt, grund, pause, zweiterAbschnitt? }` mit Uhrzeiten `HH:MM` (`zeiterfassung.mjs`,
  `UHRZEIT`). Die Dauer ist `(ende − start) mod 24 h`, wobei 0 als 24 h gelesen wird. **Mehr als 24 h und ein Einsatz, der über zwei Kalendertage ohne Plan über
  Mitternacht läuft, sind als Uhrzeit-Paar nicht darstellbar** (Prüffall L2).
- **Stempel (`einstempeln`)** tragen dagegen Serverzeitpunkte (Instants); `gemesseneDauerMin` rechnet damit. Die vollständigen Zeitpunkte mit Datum gibt es also
  bereits für Stempel, nicht für die bestätigte Ist-Zeit. Die Zeitumstellung wird über `bruttoAm`/`uhrDauerAbweichend` (`zeitregeln.mjs`) und `dauerAm`
  (`regelwerk.mjs`) berücksichtigt: In den Umstellungsnächten weicht die Uhrzeit-Dauer um eine Stunde ab (Prüffall L5).
- **Pause:** eine Zahl 0–180 Minuten, kürzer als die Anwesenheit (`PAUSE_MAX`, `pauseZuLang`). Eine getrennte Pausenstruktur (mehrere Abschnitte) gibt es nur als
  „zweiter Abschnitt“ des geteilten Dienstes, nicht als Pause (Prüffall L4).

## 3. Wo „Beginn = Ende“ gesperrt ist (vier Stellen, wie W206)
Sperrtext `BEGINN_GLEICH_ENDE` (`zeiterfassung.mjs:49`): „dieselbe Uhrzeit — das wäre eine Dauer von 0 oder 24 Stunden“. Ausnahme überall: an dem Tag ist ein
Dienst mit Beginn = Ende **geplant** (`geplant24Stunden`).
1. **Selbstauskunft:** `selbstauskunftPruefen` (`zeiterfassung.mjs`) — dazu die zweite Sperre „Ende vor Beginn, der Plan läuft nicht über Mitternacht“ (`uebernacht(da)`).
   Sie verhindert auch den Umweg 06:00–05:59.
2. **Korrektur:** `korrekturAnhaengen` (`stempelintegritaet.mjs`, `start === ende && !geplant24Stunden`).
3. **Antrag:** `antragStellen` (`korrekturworkflow.mjs:83`).
4. **Genehmigung:** prüft den Antrag erneut (dieselbe Sperre) und die Zeitumstellungssperre (`zeitumstellungSperre`).
Dazu die Oberfläche (gepinnte Dateien) und die serverseitige Dauer-/Befundrechnung, die 24 h als Obergrenze annimmt (`dauer > 24 * 60` → „Unplausible Dauer“).

## 4. Taugen Beginn und Ende mit vollem Datum als Grundlage?
**Ja, fachlich die richtige Grundlage; technisch kein kleiner Schritt.**
- Vorteile: eindeutige Dauer ohne die Null-oder-24-Mehrdeutigkeit; Einsätze über 24 h und über mehrere Tage darstellbar; die Zeitumstellung folgt aus den Zeitpunkten
  statt aus Uhrzeit-Heuristiken; Pausen lassen sich als Zeitabschnitte getrennt von der Arbeitszeit führen; passt zu den Stempel-Instants.
- Nachteile: Der Schlüssel `personId|Tag` bindet jede Ist-Zeit an **einen** Tag. Ein Einsatz über zwei Kalendertage braucht eine Regel für die Zuordnung (Beginntag?)
  und für die Monatsgrenze (Monatsabschluss, Lohnexport, eingefrorenes Ist, Auskunft, Aufbewahrung). ArbZG-Prüfung (Höchstarbeitszeit, Ruhezeit danach, Sonn-/Feiertag
  je Kalendertag) rechnet heute je Tag aus Plan und Uhrzeit; sie müsste Zeitabschnitte über Tagesgrenzen lesen.
- **Empfehlung:** Zeitpunkte als **zusätzliches, optionales Feld** am Einsatz (neben `start`/`ende`), nur für den Ausnahmefall; die Uhrzeit-Paare bleiben
  für alles Bestehende unverändert. Keine Umschreibung des Bestands, keine Migration. Wo das Feld fehlt, gilt das heutige Verhalten.

## 5. Risiko
| Risiko | Einschätzung |
|---|---|
| Doppelzählung oder Lücke an der Tages-/Monatsgrenze (Lohnexport, Abschluss, Auskunft) | hoch, ohne eindeutige Zuordnungsregel |
| ArbZG-Befunde falsch oder verdeckt (Höchstarbeitszeit, Ruhezeit nach dem Einsatz) | hoch; Vorgabe „keine automatische Bestätigung der Rechtmäßigkeit“ |
| Missbrauch als Umgehungsweg der 24-h-Sperre | mittel; verlangt unabhängige Bestätigung, Selbstkorrektur ist schon gesperrt (W78 F4) |
| Gepinnte Oberflächendateien und vier Schreibwege | mittel; Nachträge mit Rückrechnung nötig |
| Altbestand, alte Clients | niedrig, wenn das Feld optional und dunkel bleibt (ohne Migration) |
| Zeitumstellung (23-h- und 25-h-Tag) | mittel; mit Zeitpunkten lösbar, mit Uhrzeiten heute schon Sonderfall (L5) |

## 6. Aufwand (Schätzung, ohne Umsetzung)
- Datenmodell und Prüfung (Zeitpunkte, Zuordnungsregel, Obergrenze, Pausenabschnitte): **M**.
- Vier Schreibwege (Selbstauskunft, Korrektur, Antrag, Genehmigung) mit Antragsdatensatz: **M**.
- Befund- und Rechenkette (ArbZG, Monatsabschluss, Lohnexport, Auskunft, Export): **L**.
- Oberfläche (gepinnte Dateien, Masken, Texte) und neuer dunkler Schalter samt Registrierung: **M**.
- Prüfnetz einschließlich der offenen Fälle aus `pruefungen/w209-n08c-lange-einsaetze.test.js`: **M**.
Gesamt: **L bis XL**, in mindestens drei Schritten (Datenmodell dunkel → Schreibwege dunkel → Rechenkette), jeweils mit Opus-Review.

## 7. Vorbereitung (dieses Paket)
`pruefungen/w209-n08c-lange-einsaetze.test.js` pinnt den Ist-Stand (L1 bis L5) und führt als `todo` die Fälle, die erst mit Zeitpunkten entscheidbar werden
(L6a bis L6g: Einsatz über 24 h, unabhängige Bestätigung, ArbZG-Befunde sichtbar, Zeitumstellung, getrennte Pausen, Beginn = Ende ohne Umgehung, Monats- und
Auskunftsgrenzen).

## 8. Offene Entscheidungen (Betreiber, nicht vorweggenommen)
1. Zuordnung eines Einsatzes über zwei Kalendertage: Beginntag, oder geteilt am Tageswechsel?
2. Wer ist „unabhängige berechtigte Leitung“ im Ein-Personen-Betrieb (bisher nur die Betreiberfreigabe, W78 F4)?
3. Braucht die Angabe der Person (Selbstauskunft) eine Bestätigung, bevor sie zählt? (offene Fachfrage aus W206)
4. Gesonderte Risikoprüfung vor jeder Änderung an Ist-Zeit, Abschluss oder Export.

---

# Teil B: Architektur- und Risikoprüfung der drei Schritte (W214, 06.12.2026)

**Weiterhin gilt: keine Migration, kein Produktcode für die Erfassung, keine Zeitarchitektur-Änderung.** Dieser Teil prüft nur; Quellen sind die genannten Dateien
(gelesen, nicht verändert). Normbezüge sind **fachlich zu prüfen**; es werden keine Normen neu zitiert und keine Rechtsordnungen gleichgesetzt.

## 9. Betroffene Stellen im Gesamtbild
- **Ist-Zeit `erfassung`** (Uhrzeit-Paar je `personId|Tag`) wird gelesen oder geprüft in: `zeiterfassung.mjs`, `zeitregeln.mjs`, `gestalt.mjs` (Datumsschlüssel `KALENDERTAG_FELDER`,
  `erfassungPauseFehler`), `selbstauskunft.mjs`, `korrekturworkflow.mjs`, `korrektur-klaerungsfrist.mjs`, `klaerungsbericht.mjs`, `monatsabschluss.mjs` (`IST_FELDER`, Abschluss sperrt
  Änderungen), `isteinfrieren.mjs` (eingefrorenes Ist je Monat), `auskunft.mjs` (`istZeiten`), `istdaten.mjs`, `br-auswertung.mjs`, `sicherungen.mjs`, `planer-auftrag.mjs`,
  `modul-stempelabschnitt.mjs`, `rechte.mjs`, `daten.mjs`. Dazu die gepinnten Oberflächendateien (u. a. `src/module/dienstzeit.js`, `src/app/aktionen/zeiterfassung.js`,
  `src/ansichten/selbstauskunft.jsx`, `korrekturantraege.jsx`, `korrekturen.jsx`, `korrekturoffene.jsx`, `ungeplanthinweis.jsx`, `mobil.jsx`, `dienstkarte.jsx`, `datenmitnahme.jsx`).
- **Stempelintegrität** (`stempelintegritaet.mjs`): Stempel tragen Serverzeitpunkte, Korrekturen hängen an (append-only, `KORREKTUREN_MAX`), `stempelWiderspruch` und `stempelSichern`
  schützen die Kette, `SELBSTKORREKTUR` sperrt die Korrektur der eigenen Zeit durch dieselbe Person (W78 F4). Jede neue Ist-Zeit-Form darf diese Kette weder umgehen noch aufweichen.

## 10. Schritt 1: Datenmodell (dunkel, ohne Schreibweg)
Ein **optionales** Feld am Einsatz neben `start`/`ende`: Beginn und Ende als Zeitpunkte mit Datum und Zeitzone (Instants), Pausen als Abschnitte (Beginn, Ende), getrennt von der
Arbeitszeit. Kein Wert ohne ausdrücklichen Schreibweg; ein Zeitpunkt-Paar ersetzt nie ein Uhrzeit-Paar.
- **Betroffene Stellen:** Gestaltprüfung (`gestalt.mjs`), Dauer- und Pausenregeln (`zeiterfassung.mjs`, `zeitregeln.mjs`: `bruttoAm`, `uhrDauerAbweichend`, `pauseZuLang`), Rollensicht (`sicht.mjs`),
  Teilweg (Segmente), Sicherung/Wiederherstellung/Auskunft/Export (Feld mitführen, nicht rechnen), Löschlauf und Aufbewahrung (neues personenbezogenes Feld).
- **Migrationsrisiko:** gering, solange das Feld optional ist und nichts umgeschrieben wird. Zu prüfen: Ältere Clients und Server, die ein unbekanntes Feld beim Rückschreiben verlieren
  (Rundreise je Rolle wie `kette-a-rundreise`), und die Stabilität des Monatsabdrucks (`abdruck`) — gehört das Feld in den Abdruck?
- **Integritätsschutz:** Das Feld ist nur über den Server setzbar (nie vom Client mitgeschickt wirksam, Muster der abgeleiteten Felder); Form und Obergrenze prüft der Server; bestehende
  Stempel und Korrekturketten bleiben unberührt.
- **Mitbestimmung:** reine Datenhaltung ohne Nutzung, aber neues personenbezogenes Arbeitszeitfeld: Verarbeitungsverzeichnis, Aufbewahrung und die Unterrichtung der Vertretung gehören
  vor jede Aktivierung (Zuständigkeit je Art der Vertretung fachlich zu prüfen, siehe `N09-TEXTE-VERTRETUNG.md`).
- **Rückweg:** Schalter aus: Feld wird nicht gelesen, nicht gerechnet, nicht angezeigt; ein Entfernen bestehender Werte bräuchte ein eigenes, geprüftes Hilfsskript (nicht gebaut).
- **Test und Abnahme:** reine Validierer (gültig/ungültig: Ende vor Beginn, über der Obergrenze, 23-h- und 25-h-Tag, Pausen außerhalb oder überlappend, Zeitzone), Rundreise je Rolle und Weg,
  Sicht je Rolle, Sicherung/Wiederherstellung, die Prüffälle L6a–L6g in `w209-n08c-lange-einsaetze.test.js` von `todo` auf aktiv (soweit ohne Schreibweg entscheidbar); Opus-Review.

## 11. Schritt 2: Schreibwege (dunkel) mit unabhängiger Bestätigung
Die vier Wege (Selbstauskunft `selbstauskunftPruefen`, Korrektur `korrekturAnhaengen`, Antrag `antragStellen`, Genehmigung) nehmen das Feld an. Die **Erfassung hat keine
Genehmigungshürde**: ein erfasster Einsatz steht sofort als „erfasst, unbestätigt“; die **Bestätigung** erfolgt durch eine unabhängige berechtigte Leitung (nie die Person selbst,
`SELBSTKORREKTUR` bleibt), ohne automatische Bestätigung der Rechtmäßigkeit.
- **Betroffene Stellen:** `zeiterfassung.mjs` (Sperre `BEGINN_GLEICH_ENDE` und „Ende vor Beginn“), `stempelintegritaet.mjs` (`korrekturAnhaengen`, `zeitumstellungSperre`,
  `geplant24Stunden`), `korrekturworkflow.mjs` (Antragsdatensatz, Genehmigung), `korrektur-klaerungsfrist.mjs`, `rechte.mjs` (Schreibrechte, Schreibumfang), `daten.mjs`
  (Protokollzeilen nach dem Speichern), `monatsabschluss.mjs` (Sperre abgeschlossener Monate), gepinnte Masken.
- **Migrationsrisiko:** keines für Altbestand; Risiko liegt im **Umgehungsweg**: Ein Zeitpunkt-Paar über 24 h darf die 24-h-Sperre nie als gewöhnlicher Ausweg dienen (06:00–05:59-Umweg
  ist heute geschlossen). Antragsdatensätze brauchen eine Versionierung, damit alte Genehmigungen nicht neu gedeutet werden.
- **Integritätsschutz (Stempelintegrität):** nur anhängen, nie überschreiben; Wer/Wann setzt der Server; unabhängige Bestätigung mit Rolle und Kennung im Protokoll; keine
  Selbstbestätigung; Obergrenze der Dauer; Monatsabschluss sperrt weiterhin; Betreiberfreigabe nur dort, wo keine unabhängige Leitung existiert (offene Entscheidung 2).
- **Mitbestimmung:** Erfassung und Prüfung von Arbeitszeiten sind mitbestimmungsrelevant (Bezug „§ 87 Abs. 1 Nr. 6 BetrVG“ steht bereits im Bestand, **fachlich zu prüfen**; für Personalrat
  und Mitarbeitervertretung gilt eigenes Recht). Vor Aktivierung: Information und Beteiligung der Vertretung, Betriebs- oder Dienstvereinbarung, Rechtsprüfung (keine Rechtsentscheidung hier).
- **Rückweg:** Schalter aus; bereits erfasste Zeitpunkt-Werte bleiben gespeichert, unberührt und ungelesen; Anträge in Bearbeitung werden mit klarer Meldung abgewiesen (zu entscheiden).
- **Test und Abnahme:** je Weg Rechte-Matrix (wer darf erfassen, wer bestätigen), Umgehungsfälle (L6f), Selbstbestätigung abgewiesen, Zeitumstellungsnächte, Protokollzeilen nur nach Erfolg,
  Pin-Nachträge mit Rückrechnung, Rundreise; Opus-Review (Rechtepfad) und Betreiberabnahme.

## 12. Schritt 3: Rechenkette (ArbZG, Zuordnung, Abschluss, Lohn, Auskunft, Export)
- **Betroffene Stellen:** ArbZG-Befunde (Höchstarbeitszeit, Ruhezeit nach dem Einsatz, Sonn- und Feiertag je Kalendertag), Tageszuordnung, `monatsabschluss.mjs` und `isteinfrieren.mjs`
  (eingefrorenes Ist, Abdruck), Lohnkette (`lohnrechnung.mjs`, `lohnarten.mjs`, Lohnfreigabe), `auskunft.mjs`, Export, `br-auswertung.mjs` (Aggregate mit Mindestgruppe).
- **Migrationsrisiko: hoch.** Doppelzählung oder Lücke an Tages- und Monatsgrenze, abweichende Lohnwerte, geänderte eingefrorene Monate. Altbestand muss **byte-gleich** rechnen.
- **Integritätsschutz:** eingefrorene Monate bleiben unverändert; neue Rechnung nur für Einsätze mit Zeitpunkt-Feld; Befunde werden angezeigt, nie unterdrückt; keine automatische Bestätigung.
- **Mitbestimmung:** wie Schritt 2, zusätzlich Auswirkungen auf Vergütungs- und Zuschlagsberechnung; die Vertretung sieht Aggregate nur mit Mindestgruppe (`N09-RUECKSCHLUSS.md`).
- **Rückweg:** Schalter aus stellt die alte Rechnung her; zuvor mit Zeitpunkten berechnete, noch nicht abgeschlossene Monate werden neu gerechnet; abgeschlossene bleiben eingefroren.
- **Test und Abnahme:** Differenzlauf alt gegen neu auf dem Golden-Bestand (ohne Zeitpunkt-Feld byte-gleich), Monats- und Tagesgrenzen, Zeitumstellung, Lohnexport-Prüfsumme, Auskunft/Export,
  Lastlauf; Opus-Review und Betreiberabnahme mit Echtfall-Probe auf synthetischen Daten.

## 13. Vorschlag: die konservativste Reihenfolge
Abweichend von Abschnitt 6 (Datenmodell, Schreibwege, Rechenkette) empfohlen: **Datenmodell → Rechenkette im Schattenmodus → Schreibwege.**
1. **Datenmodell dunkel** (Schritt 1) mit reinen Validierern und aktivierten Prüffällen.
2. **Rechenkette im Schattenmodus**: Befunde, Zuordnung und Lohn werden für Prüfdaten gerechnet und verglichen, schreiben aber nichts und fließen nirgends ein.
3. **Schreibwege dunkel** (Schritt 2) erst, wenn die Rechenkette geprüft ist — sonst erzeugten die Schreibwege Daten, auf die Abschluss und Lohn unvorbereitet träfen.
4. **Rechenkette scharf** (Schritt 3) als eigener Schalter nach Differenzlauf, Beteiligung der Vertretung und Betreiberfreigabe.
Jeder Schritt hinter eigenem dunklem Schalter, mit Opus-Review; nichts davon ohne Betreiberentscheidung und ohne die Beteiligung der Vertretung.

## 14. Entscheidungen, die der Betreiber treffen muss
1. Zuordnung eines Einsatzes über zwei Kalendertage: Beginntag oder geteilt am Tageswechsel (Auswirkung auf Abschluss, Lohn, ArbZG je Tag).
2. Obergrenze der Dauer (z. B. 24, 48, 72 Stunden oder keine) und Behandlung darüber (Sperre oder Befund).
3. „Unabhängige berechtigte Leitung“ im Ein-Personen-Betrieb: bisher nur die Betreiberfreigabe (W78 F4); gilt das weiter?
4. Zählt die Angabe der Person (Selbstauskunft) vor der Bestätigung (Status „erfasst, unbestätigt“) in Anzeige, Auskunft und Lohn, oder erst danach?
5. Pausenmodell: Abschnitte mit Zeitpunkten oder weiterhin eine Summe; Umgang mit Pausen über Mitternacht.
6. Reihenfolge nach Abschnitt 13 (Schattenmodus vor den Schreibwegen) und der Umfang der Schattenrechnung.
7. Voraussetzungen vor jeder Aktivierung: Beteiligung der Vertretung je Art, Betriebs- oder Dienstvereinbarung, Verarbeitungsverzeichnis, Aufbewahrungsfrist des neuen Feldes, Rechtsprüfung.
8. Wer führt die gesonderte Risikoprüfung vor einer Änderung an Ist-Zeit, Abschluss oder Export (Opus plus Betreiber, Prüfstelle)?


## 15. Nachtrag 2026-12-11: Auswertungskern umgesetzt (N08C-EINSAETZE, nur lesend)

Stand: implementiert und geprüft, nicht integriert, nicht aktiviert. Es gibt keinen Schreibweg und keinen Schalter.

- `server/lib/einsatz.mjs`: ein zusammenhängender Einsatz (Beginn und Ende als UTC-Zeitpunkte) wird an den Mitternachten der Betriebszone in Abschnitte zerlegt. Je Abschnitt: Anwesenheit, Pause, Arbeitszeit, Vergütungsbasis, Nacht-, Sonntags-, Feiertags- und Samstagsanteil; je Monat Summen (Monats- und Jahreswechsel). Kalendertage mit 23 oder 25 Stunden rechnen mit der wirklich verstrichenen Zeit. Feiertage kommen vom Aufrufer (Standort-Bundesland); ohne Angabe gibt es einen Befund, keinen stillen Feiertag.
- Befunde zur Höchstarbeitszeit, Mindestpause und Ruhezeit (`ruheNachEinsatz`, ab dem tatsächlichen Ende, nie unter 11 Stunden) werden nie unterdrückt; Ausnahmen werden nicht unterstellt. Fehlen Zeitpunkte, gibt es „nicht bewertbar“.
- `einsatzAbschlussSperre`: prüft alle Kalendertage des Einsatzes gegen abgeschlossene Monate (gleiche Sperre wie `abschlussSperre`).
- `server/lib/einsatz-schatten.mjs`: Schattenvergleich einer Person und eines Monats mit der heutigen Monatsrechnung (Abschnitt 13); schreibt nichts.
- Prüfung: `pruefungen/einsatz-zeitabschnitte.test.js` (Teil von `pruefung:zeiterfassung`). Zuordnung zu den offenen Fällen in `w209-n08c-lange-einsaetze.test.js`: L6a, L6c, L6d, L6e, L6g hier abgedeckt; L6b und L6f gehören zum Schreibweg (N08C-REST).
- Weiterhin offen (Fachfragen, nicht erfunden): Obergrenze der Einsatzdauer und Behandlung darüber (technische Vorgabe 72 Stunden als Befund, 14 Tage als Plausibilitätsgrenze); Pausenabzug der Vergütung (P2-23; konfigurierbar `unbezahlte` / `alle` / `keine`); Zuschlagssätze und Lohnarten (nicht Teil); weitere Betriebszonen (heute nur Europe/Berlin zugelassen); Zuordnung zum Beginntag oder zum Kalendertag (der Schatten zeigt die Abweichung).

## 16. Nachtrag 2026-12-12: Auswertung für die Leitung, nur lesend (Schalter aus)

Stand: implementiert und gezielt geprüft, nicht integriert, nicht aktiviert.

- `GET /api/einsatzauswertung?person=…&monat=JJJJ-MM` hinter `CENTRIC_EINSATZ_AUSWERTUNG` (nur genau `true`; aus = nicht eingehängt). Nur Leitung persönlich, je Abruf eine Protokollzeile. `server/lib/einsatz-uebersicht.mjs`: je Tag bestätigte Ist-Zeit, sonst Stempel (unbestätigt), Ruhezeit ab tatsächlichem Ende, Vorschläge zur Zusammenführung, Schattenvergleich (nicht für abgeschlossene Monate). Keine Oberfläche.
- Prüfung: `pruefungen/einsatz-auswertung-n08c.test.js` (Teil von `pruefung:zeiterfassung`).
- Weiterhin nicht gebaut: Schreibwege (Vier-Augen-Bestätigung, Selbstbestätigung bei nur einer Leitung, Notlage; L6b, L6f). Sie ändern Ist-Zeiten; Nr. 92 verlangt davor die gesonderte Risikoprüfung, und „soweit zulässig“ (Selbstbestätigung) ist eine Rechtsfrage. Ebenso unverändert: ein über 20 Stunden offener Stempel wird nicht als ein Einsatz fortgeschrieben (nur Vorschlag).

## 17. Nachtrag 2026-12-13: Nachweise mit Vier-Augen-Bestätigung (Schalter aus)

`POST /api/einsatzauswertung` hinter demselben Schalter (`server/lib/einsatz-nachweis.mjs`, Oberfläche in Personalakte, „Meine Schichten“ und Smartphone): Erfassen mit Beginn und Ende, Entscheiden durch eine unabhängige Leitung, erklärte Selbstbestätigung nur bei genau einer berechtigten Leitungsperson. Die Nachweise liegen je Raum und Betrieb außerhalb des Bestands; Ist-Zeit, Konto, Abschluss und Lohnexport bleiben unverändert. Prüfung: `pruefungen/einsatz-nachweis.test.js`.

Offen: Übernahme eines bestätigten Nachweises in Ist-Zeit und Lohn (gesonderte Risikoprüfung), Zulässigkeit der Selbstbestätigung, zwei Leitungen ohne unabhängige dritte Person (bleibt unbestätigt), Aufbewahrungsfrist, Auskunft, Betriebssicherung, Obergrenze der Dauer.

## 18. Nachtrag 2026-12-13: Einsätze ab 72 Stunden (Entscheidung 3A, weiter hinter demselben Schalter)

- Nachweise werden unabhängig von der Dauer unverändert erfasst (bisher Abweisung über 14 Tage). Verblieben ist eine technische Grenze von 366 Tagen gegen Tippfehler im Datum; sie weist mit Meldung ab und kürzt nie.
- Ab 72 Stunden (einschliesslich) schwerwiegender Befund in Auswertung und Nachweis. Jede Entscheidung darüber braucht ein Prüfergebnis; wer, wann und Ergebnis stehen am Nachweis, das Protokoll vermerkt den Befund. Offene Befunde anderer Personen nennt die Karte der Leitung.
- Zusammenführungsvorschläge erfassen auch Stempel, die mehr als einen Tag offen blieben.
- Unverändert: Uhrzeit-Paare der Ist-Zeit (höchstens 24 Stunden), Planung, Ruhezeitprüfung, Abschluss, Lohnexport. Die Übernahme bestätigter Nachweise bleibt ungebaut (Nr. 92).
