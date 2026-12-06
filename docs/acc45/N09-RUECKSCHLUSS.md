# N-09: Rückschlussprüfung der aggregierten Ausgaben für Betriebsrat, Personalrat und Mitarbeitervertretung

Stand 06.12.2026, Paket W211. Grundlage: N-09 (`ENTSCHEIDUNG-BETREIBER-2026-12-06.md`), A-6 (`BETREIBER-ABSTIMMUNG-2026-12-06.md`),
`KONZEPT-KLEINGRUPPEN.md`, W207-Teilplanung (`BESTAND-UNABHAENGIG-2026-12-05.md`). **F18 bleibt unverändert:** keine personenbezogenen
Leseprotokolle; es gibt auch keinen neuen technischen Zähler. Mindestgruppe 5 ist ein technischer Schutzwert, keine gesetzliche Grenze.

## 1. Teil 1: Bestätigungszähler (`bestaetigungenBetriebsrat`, `server/lib/sicht.mjs`)

Die Ausgabe ist ein Zählwert je (Monat, Regel, Stufe), unter k als „<k“. Vor W211 zählte sie live.

| Nr. | Rückschlussweg (vorher) | Maßnahme (W211) | Beleg (Test `pruefungen/w211-bestaetigungszaehler.test.js`) |
|---|---|---|---|
| D1 | Zwei Abrufe vor und nach einer Bestätigung: Differenz = die Bestätigung (auch eine neue Zelle, auch der Sprung „<5“ zu 5) | Ein Monat zählt erst, wenn er **abschließend** ist: abgeschlossen, Nachbestätigungsfrist (14 Tage nach Monatsende) vorbei. Davor keine Zeile, auch keine neue Zelle | D1: Ausgabe vor und nach einer Bestätigung gleich (leer) |
| D2 | – | Nach Abschluss und Frist stehen die Zähler wie bisher (k-unterdrückt) | D2 |
| D3 | Ein Monat wird wiedergeöffnet und neu abgeschlossen: ein früher ausgegebener Wert ließe sich mit dem neuen differenzieren | Ein Monat mit Wiederöffnung oder Korrekturrevision bleibt **dauerhaft** ohne Zähler | D3 |
| D4 | Eine Zelle unter k, die übrigen mit Zahl: ist die Summe der Gruppe woanders bekannt, ergibt sich die kleine Zelle | Komplementärunterdrückung: ist in einer Gruppe (Monat, Regel) genau eine Zelle unter k, wird die kleinste Zahl der Gruppe als „unterdrückt“ verborgen | D4 |
| D5 | Wiederholte Abfragen, um Muster zu sammeln | Die Ausgabe ist eine reine Funktion des Bestands: gleiche Eingabe, gleiche Ausgabe. **Kein Abfragebudget** (Entscheidung N-09 b), kein Zähler, kein Protokoll | D5 (50 Abrufe) |
| D6 | Kombinierte Filter | Die Ausgabe hat keine Filter: nur die feste Zellenform Monat × Regel × Stufe; Einheit, Person, Tag und Dienst fehlen | `datenschutz-schutz.test.js` (Schlüsselmenge), D7 |

**Kombinierte Filter und wiederholte Abfragen (Bewertung):** Weil es keine Filterparameter und keinen Zustand gibt, schafft eine Wiederholung oder
Kombination keine neue Information. Eine Obergrenze für Abfragen wäre ohne Nutzen und ist ausdrücklich nicht gebaut.

**Restrisiko (offen, Betreiberentscheidung nötig):** Entsteht nach der Freigabe eines abschließenden Monats noch eine Bestätigung für einen Tag dieses
Monats (der Plan bleibt dort änderbar, Bestätigungen tragen keine verlässliche ISO-Zeit), unterscheidet sich ein später ausgegebener Wert vom früheren.
Vollständig schließt das nur ein **dauerhaftes Einfrieren** je Monat wie beim Ist der Auswertung (`brist:`, eigener Schlüssel in der Ablage, Umfang M) oder eine
Server-Zeit an jeder Bestätigung. Das ist eine Entscheidung über Datenmodell und Ablage und nicht Teil dieses Pakets. Bis dahin: Monate mit Wiederöffnung sind gesperrt,
und das Schreiben in abgeschlossene Monate ist im Betrieb selten.

**Auswirkung auf den Betriebsrat (zur Kenntnis, F32):** Der Betriebsrat sieht die Bestätigungszähler des laufenden Monats nicht mehr, sondern erst nach Abschluss und
Frist. Das ist die entschiedene Schließung der Differenzlücke (N-09 c), keine Einschränkung von Einzelpersonendaten. Der Plan mit Personenbezug bleibt unverändert lesbar.

## 2. Weitere aggregierte Ausgaben (Bestand der Prüfung)
- `br-auswertung.mjs` (Monat × Einheit): Mindestgruppe, Komplementsperre der Gesamtzeile, Ist erst nach Abschluss und Frist, eingefroren je Monat (`brist:`). Unverändert.
- `engine/erfuellungsbericht.mjs` (Verteilung): liest dieselbe Mindestgruppe. Unverändert.
