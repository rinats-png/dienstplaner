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
