# F36 (W188): Plandaten jenseits der Frist kommen nicht zurück

Grundlage: Betreiberentscheidung vom 05.12.2026, 11:00 (F36), und Befund B-W177-1 (`VARIANTE-C-ENTWURF.md`). Bis jetzt ließ sich nach dem Löschlauf eine Einteilung jenseits der Plandatenfrist wieder speichern, auch aus einer alten Kopie. Ist-Zeiten und Stempel waren schon geschützt (`stempelSichern`, B1).

## Regel

Umgesetzt in `server/lib/plandaten-frist.mjs` (`plandatenFristSichern`). Aufgerufen wird es in `bestandSchreiben` (`server/lib/bestand.mjs`) für jeden Betrieb, der schon gespeichert ist.

- **Stichtag:** aus dem gespeicherten Betrieb, nach derselben Rechnung wie der Löschlauf (`loeschStichtag`: Frist des Betriebs, mindestens 24 Monate). Ist die Fristangabe ungültig, gibt es keinen Stichtag, und nichts wird verworfen. Das ist dasselbe fail-closed-Verhalten wie beim Löschlauf, der dann auch nicht löscht.
- **Einträge vor dem Stichtag, die gespeichert nicht (mehr) vorhanden sind,** werden nicht übernommen und als `planVerworfen` gezählt. Das betrifft wirksam Gelöschtes aus einer alten Kopie ebenso wie neu Geschriebenes jenseits der Frist.
- **Gespeicherte Einträge vor dem Stichtag** bleiben, wie die Übermittlung sie bringt: unverändert, geändert oder gelöscht. Das sind Einträge, für die der Löschlauf noch nicht gelaufen ist oder die eine Aufbewahrungssperre hält.
- **Felder:**
  - Einteilungen (`abweichungen`) und Entwurfszellen (`entwurfAbweichungen`), Prüfung gegen die gespeicherte Monatsscherbe.
  - Tageszuordnung zum Einsatzbereich (`einsatzbereiche`) und Anheftungen (`angeheftet`) im Kern.
  - Monatsfelder des Entwurfsmodells (`veroeffentlichung`, `entwuerfe`), nur wenn der ganze Monat vor dem Stichtag liegt.
  - Änderungsverlauf (`aenderungen`, über `datum`). Ob ein Eintrag gespeichert ist, entscheidet seine Kennung (`id`, dann auch bei geändertem Inhalt), ohne Kennung der schlüsselgeordnete Inhalt. Eine andere Schlüsselreihenfolge verwirft also nichts Gespeichertes (X3).
- **Antwort (Voll-PUT, Teilweg):** Der Status bleibt 200. Die Antwort trägt `fristVerworfen` (Anzahl) und einen Hinweis wie bei den verworfenen Ist-Zeiten. Die Oberfläche zeigt eine verständliche Meldung und lädt danach den gespeicherten Stand nach (`src/app/modulstand.js`, `serverstandNachladen`). So bleibt die verworfene Zeile nicht lokal als gespeichert stehen. Steht lokal noch etwas aus, bleibt der lokale Stand, und der nächste Abgleich versucht es erneut (X1).
- **Protokoll:** `bestandSchreiben` schreibt für jeden Weg genau eine Zeile `plan-verworfen`, nur mit Anzahl und Weg, ohne Person-Tag-Schlüssel. Beim Voll-PUT und Teilweg trägt sie Kennung und Rolle der Sitzung, sonst ist es eine Systemzeile mit dem Weg (X2).
- **Import:** Personen- und Schichtimport zählen Verworfenes als `planFristNichtUebernommen` und nennen die Zahl im Erfolgsprotokoll und im Ergebnis der Oberfläche (X2). Im heutigen Ablauf bauen beide auf dem gespeicherten Stand auf, die Zahl ist dort also regelmäßig 0.

## Warum ohne Schalter

Es ist eine reine Verschärfung ohne Datenverlust:
- Verworfen wird nur, was gespeichert nicht vorhanden ist und jenseits der Frist liegt. Solche Daten dürften gar nicht gespeichert sein.
- Nichts Gespeichertes wird entfernt oder verändert.
- Die übrigen Änderungen derselben Übermittlung wirken.

Eine Abweisung der ganzen Anfrage wurde verworfen. Jede Kopie, die vor einem Löschlauf geladen wurde, wäre sonst insgesamt gescheitert, mit allen anderen Änderungen darin. Das ist dieselbe Abwägung wie bei B1.

## Schreibwege

| Weg | Wirkung |
|---|---|
| Voll-PUT, Teilweg (`/api/bestand`, `/api/bestand/teile`) | über `bestandSchreiben`, geprüft (W188-Test über HTTP; Voll gegen Teil in `w177-variante-c-netz.test.js`, Pin umgestellt) |
| Import, Stapel, Gestalt, Serverwege (Planer-Aktionen, Veröffentlichen, Zusagen, Erstleitung …) | über `bestandSchreiben`, dieselbe Regel (W188-Test direkt an `bestandSchreiben`) |
| Segmentweise Wege (`teileSchreiben`: Stempeluhr, Monatsabschluss) | Sie rechnen aus dem gespeicherten Stand und schreiben nur Stempel, Ist und Abschluss des laufenden Fensters, keine Einteilungen aus einer Übermittlung. Nicht betroffen. |
| Löschlauf, Datenschutzlauf | löschen nur, unverändert |
| Erstes Schreiben eines Raums (Anlegen, Rücksicherung in einen leeren Raum) | unberührt, es gibt keinen gespeicherten Stand |

## Zulässige Datenrettungswege (bleiben)

- **Wiederherstellen einer Sicherung** (`bestandSchreiben` mit neuer Epoche, Wiederherstellen in der Anwendung): Das ist der Rettungsweg, die Regel greift dort bewusst nicht. Der aktuelle Stand kann gerade das verloren haben, was eine Aufbewahrungssperre halten sollte. Eine Prüfung gegen ihn würde dann rechtmäßig gehaltene Daten verwerfen. Mit `CENTRIC_LOESCHBUCH=true` wird der zurückgespielte Stand vor dem Schreiben um die dokumentierten Löschungen bereinigt (`loeschbuch.mjs`, `bestandVorFreigabe` und `raumFreigabe`). Ohne diesen Schalter bleibt ein zurückgespielter Eintrag jenseits der Frist bis zum nächsten Löschlauf. Das ist der offene Punkt aus F37 und hier nicht geändert.
- **Rücksicherung außer Haus** (restic, `docs/RESTORE-ANLEITUNG.md`): Sie läuft außerhalb der Anwendung. Beim ersten Ausliefern des Raums wendet `raumFreigabe` das Löschbuch an, wie oben nur mit `CENTRIC_LOESCHBUCH=true`.
- **Aufbewahrungssperren** (S-8, `ohne`): Gesperrte Kategorien bleiben gespeichert und sind deshalb von der Regel nicht betroffen.

## Grenzen

- Ein neu angelegter Betrieb in einem bestehenden Raum hat keinen gespeicherten Stand und wird nicht geprüft.
- Ein bisher nicht gespeicherter Monatsfeld-Eintrag wird nur verworfen, wenn der **ganze** Monat vor dem Stichtag liegt (wie beim Löschlauf).

## Nebenpunkt aus der Opus-Prüfung

Das gezielte Aufräumen alter `brist`-Rahmen (`br-auswertung.mjs`, `aufraeumen`) läuft unter der Raumsperre, mit 1 s Wartezeit. Ist die Sperre belegt, rechnet die Auswertung ohne Aufräumen fertig, und der nächste Lauf holt es nach.
