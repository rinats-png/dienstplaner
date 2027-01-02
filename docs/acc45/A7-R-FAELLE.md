# A-7: Prüffälle R-1 bis R-10 (W203, 05.12.2026)

Quelle: `ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md` Z. 39 („R-1 bis R-10 an Fällen vorbereiten; keine unbelegten Ausnahmen
aktivieren“). Die Fragen stehen in `KONZEPT-ARBEITSZEIT-AUSNAHMEN.md` Abschnitt 5.3.

Prüfung: `pruefungen/w203-arbeitszeit-r-faelle.test.js` (in `pruefung:querschnitt`). Je Frage gibt es:

- einen Fall „heute“: Was ergibt der geltende Code mit synthetischen Daten? Der Fall ist festgeschrieben. Eine spätere
  Ausnahmeregel weicht damit sichtbar davon ab.
- einen Fall „offen“ (`it.todo`): die Rechtsfrage selbst. Dort steht **kein** Soll. Die Antwort kommt aus der
  Rechtsprüfung (E-30) bzw. aus E-A1 bis E-A5.

Nichts hier aktiviert eine Ausnahme.

| Frage | Fall „heute“ (synthetisch) | Ergebnis nach geltendem Code | Fundstelle | Offen |
|---|---|---|---|---|
| R-1 Betriebsart § 5 Abs. 2 | Pflege/Klinik/Rettung/Sicherheit, Einstellung 10 h, 10 h Ruhe zwischen S (bis 20 Uhr) und F (ab 6 Uhr) | wirksam 11 h, „unter“; Verstoß | `regelwerk.mjs` `ruhezeitLage`, `ruhezeitVerletzt` | welche Betriebsarten, welcher Beleg |
| R-2 bis R-4 Ausgleich | 10 h Ruhe, danach 24 h Ruhe | der erste Abstand bleibt ein Verstoß; es gibt kein Ausgleichsmodell | `regelwerk.mjs` (Kommentar „noch kein Datenmodell“), `ruhezeitVerletzt` | Art, Frist, Umfang des Ausgleichs |
| R-5 § 7 Abs. 1 Nr. 3 | Einstellung 9, 10, 10,5 h neu schreiben; Altwert 9 | neu: abgewiesen; Altwert: gilt als 11 h | `ruhezeitEinstellungFehler`, `bestandRuhezeitFehler`, `ruhezeitLage` | Untergrenze, Voraussetzungen, Ausgleichszeitraum |
| R-6 Tarifbindung | Zuschlagsbasis „tarif“ ohne bzw. mit Beleg | ohne Beleg abgewiesen. Seit W206 gibt es das Merkmal `einstellungen.tarifbindung` am Betrieb (gebunden nur mit Art, Bezeichnung, Fundstelle und Gültigkeit); es hat keine Wirkung auf Prüfungen | `zuschlagsbasis.mjs` `zuschlagsbasisFehler`, `tarifbindung.mjs` | § 7 Abs. 3 ArbZG, Nachweis, Sperre |
| R-7 Rufbereitschaft | Dienstform „ruf“; Merker ohne Form | „ruf“ zählt nicht zur Ruhezeitprüfung; Merker ohne Form wird abgewiesen | `ruhezeitAusgenommen`, `rufmerkerOhneForm`; `engine/befunde.mjs` | Wirkung von Inanspruchnahmen (FN-19) |
| R-8 § 3 Bezugszeitraum | 24 Wochen Mo–Sa je 10 h; Einstellung 60 Wochen | 144 Werktage, 1440 h > 1152 h, Überhang 288 h; 60 Wochen werden ohne Obergrenze übernommen | `ausgleichszeitraum`, `AUSGLEICH_WOCHEN`; `src/lib/fachlogik.js` `ausgleichPruefen` | 6 Kalendermonate oder 24 Wochen; tarifliche Verlängerung; Obergrenze |
| R-9 Mitbestimmung | Einstellung 11 → 12 h | nur Wertprüfung, kein Beteiligungsschritt | `bestandRuhezeitFehler` | ob und wie zu beteiligen |
| R-10 Schutzgesetze | Jugendliche (16) Nachtdienst; Mutterschutz Nacht ohne Einwilligung; Jugendliche 9 h Dienst; Einstellung {}, 9, 24 | JArbSchG § 14, MuSchG § 5, JArbSchG § 8 hart, unabhängig von der Einstellung | `schutzpruefung.mjs` `schutzBefunde` | Bestätigung „nichtFuer genügt“ |

## Befund (zur Entscheidung, kein R-Punkt)

Die Ruhezeitprüfung (`engine/befunde.mjs`, `regelwerk.mjs`) kennt keine eigene Grenze für Jugendliche. Für alle gelten
11 h. JArbSchG § 13 nennt für Jugendliche eine ununterbrochene Freizeit von mindestens 12 Stunden. Im Code gibt es dazu
keinen Treffer.

Festgeschrieben ist nur der heutige Stand (11,5 h Ruhe ergeben keinen Befund). Die Ergänzung steht als `it.todo`. Ob und
wie sie gebaut wird, entscheidet der Betreiber nach fachlicher Prüfung. Sie wäre strenger als heute und lockert nichts.
