# Lastmessung der Planer-Funktionen (Betreiber-Auftrag B-4)

Stand 2026-11-29. Messskript: `werkzeug/messung-last-planer.mjs`. Die Messung ist freigegebene Arbeit; die **Grenzwerte unten sind eine Empfehlung, FREIGABE OFFEN**. Kein Produktivcode geändert, `PLANER_AN` und `PLANER_AGGREGATE_AN` bleiben AUS (Aufruf der reinen Engine-Funktionen mit `freigabe: true`, kein Server).

## Entscheidungsblock (FREIGABE OFFEN)

**Empfehlung.** Vor jeder Aktivierung verbindliche Lastgrenzen, gestuft nach Betriebsgröße (Beschäftigte je Betrieb; die Engine rechnet über alle Personen des Betriebs, nicht je Einheit):

| Stufe | Größe | Planer-Vorschlag, Bericht, Übernahme | Verbessern, Nachrechnen, Rücknahme-Warnung |
|---|---|---|---|
| 1 Pilot | bis 120 | im Anfrageprozess, bis rund 10 s (Referenzrechner, viele Lücken) | ja (bis 150 liefert Verbessern noch eine Änderung) |
| 2 | 121 bis 250 | nur mit Auslagerung (Worker/Kindprozess) und Zeitlimit 60 s | Verbessern ausblenden ab 151 (liefert keine Änderung mehr); Warnung höchstens 10 Paare |
| 3 | über 250 | nicht anbieten, bis Rechenweg oder Budget überarbeitet ist | nicht anbieten (Verbessern ab etwa 285 sofort `aufwand`) |

Dazu: kontrollierter Abbruch mit Kennung (Vorschlag: `betrieb-zu-gross`, `planer-zeitueberschreitung`), eine Bremse je Besitzer (ein laufender Planlauf je Betrieb, höchstens ein gleichzeitiger je Prozess, Mindestabstand), Details im Abschnitt „Vorschlag sicherer Grenzen“.

**Alternative.** (a) Nur Stufe 1 für den Pilot und alles darüber später. (b) Aufwandsbudget herabsetzen (`opt.aufwand`, nur nach unten möglich) statt Zeitlimit: einfacher, aber ohne Zusicherung der Wanduhrzeit, weil die Zeit je Einheit von der Hardware abhängt.

**Auswirkungen.** Für die Pilotbetriebe (Pflege, Sicherheit, typisch 20 bis 120 Personen je Einheit) genügt Stufe 1, wenn der Betrieb insgesamt höchstens rund 120 Personen hat; hat ein Betrieb mehrere solcher Einheiten (z. B. 3 × 100), ist Stufe 2 mit Auslagerung nötig. **Offene Frage an den Betreiber:** Wie viele Personen hat der größte Pilotbetrieb insgesamt? Ohne Grenze blockiert ein Lauf bis rund 40 s den gesamten Serverprozess (alle Betriebe).

**Freigabebedarf.** Betreiber: Stufengrenzen (120/250), Zeitlimit (60 s), Verhalten über der Grenze (abweisen mit Hinweis). Code für Grenzen, Auslagerung und Bremse ist ein eigenes Paket und nicht Teil dieser Messung. Die Hardware-Vergleichsmessung folgt nach dem Wechsel auf das ThinkPad P15 Gen2; alle Werte sind Referenz, keine Zusicherung.

## Methode

- **Rechner:** Intel Celeron N4120 (4 Kerne, 1,1 GHz Basistakt), 11,8 GB RAM (rund 2,8 GB frei), Windows 11 Pro 26200, Netzbetrieb, Node v24.18.0 (`--max-old-space-size=1536 --expose-gc`). Parallel lief die Arbeitssitzung des Agenten (kein sonst belasteter Node-Prozess über 300 MB, freier RAM über 2,5 GB vor jedem Lauf). Das ist ein sehr schwacher Rechner; der Faktor zur Zielhardware ist unbekannt.
- **Ablauf:** je Größe (80, 100, 250, 500 Beschäftigte) und Funktionsgruppe ein eigener Node-Prozess (statt einem je Größe, damit die RSS-Spitze je Gruppe getrennt bleibt), nacheinander; 1 Aufwärmlauf, dann 3 Läufe (Tabellen: Median und Maximum der 3; der Aufwärmlauf ist in der Rohdatei und meist langsamer). Je Lauf ein frischer Bestand (die Zwischenspeicher hängen am Objekt; der Server liest ihn je Anfrage neu). Wanduhr `performance.now()`, CPU `process.cpuUsage()` (ein Faden, CPU gleich Wanduhr), RSS-Spitze aus einem Messfaden, der den RSS des Prozesses alle 15 ms liest, solange der Hauptfaden rechnet; der Prozess selbst belegt rund 66 bis 70 MB. Heap: `total_heap_size` nach dem Lauf (Näherung der Heap-Spitze).
- **Daten (synthetisch, deterministisch, generatorbasiert):** 1 Einheit, Dezember 2026 (31 Tage), Früh/Spät/Nacht mit Bedarf 22 %/18 %/8 % der Personenzahl (Wochenende 80 %), 40 % mit Testqualifikation (Mindestanzahl 25 % des Bedarfs je Dienst), Teilzeit 30 h bei jeder 4. Person. Bestandsplan per Rotation unter Beachtung von Ruhezeit, Folge und höchstens 22 Diensten; Abwesenheiten (Urlaub, jede 17. Person), Anheftungen (jeder 33. künftige Eintrag, dazu freie angeheftete Tage), je 1 Ruhezeit- und Urlaubskonflikt je 40 Personen (mindestens 2), 2 aktive Verteilungsvorgaben (Nachtdienste, Abweichung 1 und 2, Soll). Zwei Lückenszenarien: **typisch** (jede 11. Stelle um 15 % des Bedarfs unterbesetzt) und **viele** (jede 3. Stelle um 40 %, dazu der Nachtdienst an 5 Tagen ganz leer; trifft die bekannte Laufzeit von 6 bis 7 s bei 107 Personen).
- **Einstellungen:** Planer mit `freigabe: true`, Standardwerte (Aufwand 1 Mio, Züge 100, höchstens 3 Zusatzdienste je Person); `planVerbessern` mit `heute` = 2026-11-30.
- **Wichtig, zwei Einheiten:** Die Aufwandsgrenzen zählen *Einheiten* (Personenprüfungen: 1 Mio; Personentage der Planbefunde: 40 Mio; 372 Tage Fenster der Aggregate, hier nicht erreicht), nicht Sekunden. Wanduhrzeit und Einheiten sind getrennt ausgewiesen.

## Ergebnisse (Median / Maximum von 3 Läufen, Wanduhr in Sekunden)

Szenario **viele** Lücken (Last); RSS = Spitze des Prozesses einschließlich rund 68 MB Basis.

| Funktion | 80 | 100 | 250 | 500 |
|---|---|---|---|---|
| `planeVorschlag` Zeit | 6,0 / 6,2 | 7,9 / 7,9 | 28,0 / 31,8 | 29,5 / 30,6 |
| – eingeteilt / offen | 237 / 3 | 299 / 0 | 506 / 26 | 318 / 38 (22 mit Grund `aufwand`) |
| – Aufwand (Mio Einheiten) | 0,30 | 0,31 | 1,00 (leer) | 1,00 (leer) |
| – Planbefunde (Mio, Grenze 40) | 17,2 | 21,5 | 36,0 | 13,7 (Budget 1 Mio endet zuerst) |
| – RSS-Spitze (MB) | 200 | 208 | 242 | 278 |
| `planerEinstieg` (1 Lauf) | 5,4 | 8,1 | 27,7 | 28,8 |
| `nachpruefen` (allein) | 0,8 / 1,4 | 0,9 / 1,0 | 2,9 / 4,4 | 2,9 / 3,1 |
| `erfuellungsbericht` | 0,7 / 1,2 | 0,9 / 0,9 | 2,9 / 3,1 | 3,0 / 3,8 |
| `vorschlagBasis` (Fingerabdruck) | 0,01 | 0,02 | 0,04 | 0,06 |
| `uebernahmeAnwenden` (Prüfung und Patch) | 1,1 / 1,2 | 1,5 / 1,5 | 5,5 / 5,5 | 6,1 / 6,2 |
| `planVerbessern` | 1,2 / 1,2 | 1,5 / 2,1 | 0,7 (keine Änderung) | 0,001 (`aufwand`) |
| `verbesserungNachrechnen` | 0,5 / 0,5 | 0,6 / 0,6 | 0,000 (`aufwand`) | 0,000 (`aufwand`) |

Szenario **typisch** (wenige Lücken), Zeit in Sekunden:

| Funktion | 80 | 100 | 250 | 500 |
|---|---|---|---|---|
| `planeVorschlag` | 0,7 / 1,1 | 1,0 / 1,2 | 3,7 / 5,2 | 17,0 / 18,7 |
| – eingeteilt / offen | 19 / 0 | 22 / 0 | 53 / 0 | 107 / 0 |
| `erfuellungsbericht` | 0,1 | 0,1 | 0,4 / 0,6 | 1,4 / 2,6 |
| `uebernahmeAnwenden` | 0,2 | 0,2 / 0,3 | 0,7 / 0,9 | 3,2 / 3,7 |
| `planVerbessern` (Bestand mit Konflikten) | 2,0 / 2,2 | 1,9 / 2,8 | 0,8 (keine Änderung) | 0,001 (`aufwand`) |
| `verbessernNeueBefunde` 1 Paar | 0,7 / 1,0 | 0,6 / 0,8 | 1,3 / 1,5 | 3,9 / 4,0 |
| – 10 Paare, über den Monat verteilt | 0,7 / 0,9 | 0,7 / 0,8 | 1,7 / 1,7 | 4,5 / 4,7 |
| – 10 Paare, enges Fenster | 0,5 / 0,6 | 0,6 / 0,6 | 1,4 / 1,5 | 3,4 / 3,5 |
| – 50 Paare, verteilt | 0,7 / 0,8 | 1,2 / 1,2 | 2,1 / 2,2 | **`null` (nicht bewertbar)** |
| – 50 Paare, enges Fenster | 0,7 / 1,7 | 0,8 / 1,7 | 2,0 / 2,1 | 4,1 / 4,3 |

Zusätzliche Grenzsuche (1 Lauf nach Aufwärmlauf, Rohdaten nicht im Repo, mit dem Skript reproduzierbar): `planVerbessern` liefert bis 150 Personen eine Änderung (8 Konflikte, 1 Änderung, 7 ungeprüft), ab 175 keine Änderung mehr (fast alle Konflikte `ungeprueft`), bei 275 noch `ok`, bei 300 sofort `aufwand`; `verbesserungNachrechnen` ist bei 150 `ok`, ab 175 `aufwand`. Planer bei 300 Personen (viele): 32 s, 534 eingeteilt, 29 offen; bei 400: 40 s, 420 eingeteilt, 36 offen (10 mit `aufwand`).

Größen (Mittel der Läufe, KB; typisch / viele):

| Größe | 80 | 100 | 250 | 500 |
|---|---|---|---|---|
| Planer-Ergebnis JSON (mit Abweichungen) | 42 / 58 | 50 / 71 | 123 / 153 | 245 / 236 |
| Antwort an den Browser (Einteilungen + Bericht) | 3,5 / 22,7 | 3,7 / 27,5 | 6,3 / 49,8 | 11 / 36,5 |
| Erfüllungsbericht | 1,9 / 2,4 | 1,9 / 1,9 | 1,9 / 6,5 | 1,9 / 9 |
| Gehaltener Vorschlag im Arbeitsspeicher | 1,3 / 13,4 | 1,5 / 18,9 | 3,5 / 31,8 | 6,8 / 19,6 |
| Bestand (JSON, ein Monat) | 55 / 49 | 65 / 58 | 154 / 136 | 302 / 266 |
| Patch `abweichungen` der Übernahme | 0,5 / 5,8 | 0,6 / 7,3 | 1,3 / 12,4 | 2,6 / 7,8 |

Je Einteilung: rund 58 bis 72 Byte Heap im gehaltenen Vorschlag (Annahme im Code: 250 Byte, also konservativ), JSON der Antwort rund 100 Byte, Patch rund 24 Byte. Beim Beispiel 299 Einteilungen (100 Personen, viele): Patch 7,3 KB, Rückgängig-Satz 18,9 KB, Änderungsprotokoll 45 KB; bei der Obergrenze von 2000 Einteilungen hochgerechnet etwa 0,5 MB je Übernahme (Hochrechnung, nicht gemessen). `bestandSchreiben` selbst (Ablage, Journal) ist nicht gemessen.

## Beobachtungen

1. **Skalierung.** Der Planer wächst etwa mit n² (typisch 80 bis 500: 0,7 s, 1,0 s, 3,7 s, 17 s). Mit vielen Lücken übernimmt das Aufwandsbudget die Begrenzung: ab 250 Personen ist es nach rund 28 bis 40 s aufgebraucht (25 bis 30 µs je Einheit; 1 Mio Einheiten entsprechen auf diesem Rechner rund 30 s).
2. **Aufwandsgrenzen und fail-closed.** Ab 250 Personen (viele Lücken) ist das Budget von 1 Mio erschöpft (`ausgeschoepft: true`); bei 400 und 500 bleiben 10 bzw. 22 Stellen offen mit Grund `aufwand`, dazu offene Stellen ohne Grund, deren Ursache nachträglich ermittelt wird. Es gab nie eine Ausnahme, keinen Speicherabbruch und kein Teilergebnis ohne bestandene Nachprüfung (`durch: true` in allen Läufen). Die Güte sinkt aber leise mit der Größe: bei 500 Personen werden weniger Stellen besetzt (318) als bei 250 (506), weil das Budget früher endet. Das Planbefund-Budget (40 Mio) wurde nie ausgeschöpft: bei 250/viele 36,0 Mio (90 %), bei 300 nur 23,7 Mio, weil das 1-Mio-Budget früher endet; beide Grenzen sollten zusammen beobachtet werden.
3. **Verbessern: das Budget (1 Mio), nicht die Zeit, begrenzt.** Kosten je Prüfung: Schlussprüfung 8·P·357, erste Prüfung 2·P·329, je Kandidat rund 1300·P Einheiten. Daraus folgt: bei 80 Personen bleibt Raum für etwa 1 bis 2 geprüfte Konflikte (gemessen: 5 Konflikte, 1 Änderung, 1 mitgelöst, 3 ungeprüft), bei 100 für etwa 1 (6 bis 7 Konflikte, 1 Änderung, 5 bis 6 ungeprüft), ab 175 für keinen, ab rund 285 Personen bricht der Lauf sofort mit `aufwand` ab (gemessen bei 300). Das bestätigt die Aussage „1 bis 2 Konflikte je Lauf bei 80 Personen“. Die Wanduhr bleibt dabei bei 1 bis 2 s (bekannt 0,9 bis 1,5 s; gemessen Median 1,2 bis 2,0 s, Maximum 2,8 s, abhängig von der Zahl der Konflikte). `verbesserungNachrechnen` (doppelte Kosten) bricht ab 175 Personen mit `aufwand` ab.
4. **Planer 6 bis 7 s bei 107 Personen:** bestätigt (80: 6,0 s, 100: 7,9 s, jeweils viele Lücken; mit wenigen Lücken 0,7 bis 1,0 s). Die Laufzeit hängt stark von der Zahl der offenen Stellen ab, nicht nur von der Personenzahl.
5. **Engpass synchrone Rechenzeit.** `vorschlagErzeugen` (`server/lib/planer-aktion.mjs`, Aufruf von `planerEinstieg` und `berichtFuerAntwort`) und der Verbessern-Weg rechnen synchron im Anfrageprozess ohne Worker; die Ereignisschleife blockiert damit alle Nutzer aller Betriebe: bis rund 8 s bei 100 Personen, rund 30 bis 40 s bei 250 bis 500 (Referenzrechner), Übernahme zusätzlich 1,5 bis 6 s. Das ist der eigentliche Engpass, nicht der Speicher.
6. **Speicher unkritisch:** RSS-Spitze höchstens 278 MB (Basis 68 MB, Zuwachs je Lauf bis 82 MB), Heap höchstens 211 MB, weit unter `--max-old-space-size=1536`. Ein gehaltener Vorschlag mit 500 Einteilungen belegt rund 32 KB.
7. **Warnung (`verbessernNeueBefunde`).** Die Grenze 50 Paare / 20 000 Personentage greift bei 500 Personen schon für 50 über den Monat verteilte Paare (Ergebnis `null`, nicht bewertbar, fail-closed); 10 Paare werden bei 500 Personen in 3,4 bis 4,7 s bewertet. Die Zeit wächst mit der Personenzahl (80: 0,5 bis 0,9 s, 500: 3,4 bis 4,7 s), kaum mit der Paarzahl.
8. **Streuung.** Median und Maximum liegen meist unter 1,3-fach beieinander; einzelne Ausreißer bis 2-fach (z. B. 50 Paare eng bei 80/100). Kurze Läufe unter 1 s sind unter parallelen Hintergrundarbeiten unsicher.

## Vorschlag sicherer Grenzen (Empfehlung, FREIGABE OFFEN)

1. **Maximalgröße je Funktion** (Beschäftigte je Betrieb): Planer und Bericht Stufe 1 bis 120, Stufe 2 bis 250 (mit Auslagerung); `planVerbessern` und `verbesserungNachrechnen` bis 150; `verbessernNeueBefunde` höchstens 10 Paare, über 250 Personen nur noch mit Hinweis „nicht bewertbar“. Darüber abweisen mit eigener Kennung statt still zu begrenzen.
2. **Zeitlimit und Abbruch:** Die Engine hat kein Zeitlimit (nur Einheiten). Empfehlung: Rechnung in einem Worker-Thread oder Kindprozess mit hartem Limit von 60 s (rund das Doppelte des Messwerts) und Antwort mit Kennung `planer-zeitueberschreitung`; kein Teilergebnis, nichts geschrieben.
3. **Automatische Begrenzung (Zwischenlösung ohne Worker):** `opt.aufwand` serverseitig auf rund 300 000 setzen (entspricht bei 100 Personen mit vielen Lücken dem tatsächlichen Verbrauch von 312 000, also rund 8 s). Nachteil: größere Betriebe bekommen mehr offene Stellen mit Grund `aufwand`; die Wanduhr bleibt hardwareabhängig.
4. **Kontrollierter Abbruch mit Kennung:** vorhandene Kennungen (`aufwand`, `ungeprueft`, Grund `aufwand`) bleiben; neu für Größe und Zeit; Anzeige „zu groß für den Planer“ statt eines leeren Vorschlags.
5. **Bremse je Besitzer (Rate):** höchstens ein laufender Planlauf je Betrieb, ein gleichzeitiger je Prozess (Warteschlange), Mindestabstand rund 30 s zwischen zwei Läufen je Besitzer, Antwort 429 mit Kennung. Die vorhandenen Grenzen (5 Vorschläge je Besitzer, 10 000 Einteilungen je Raum) begrenzen nur den Speicher, nicht die Rechenzeit.
6. **Speicher:** keine zusätzliche Grenze nötig (Gesamtgrenze 100 000 Einteilungen entspricht bei 65 Byte rund 7 MB Heap).
7. **Option Auslagerung:** Worker oder getrennter Rechenprozess; dann entfällt der Grund für die Größengrenze Stufe 1, nicht aber die Budgets und die Bremse.

## Was nicht gemessen wurde

- Echte Server-Anfragen (Anmeldung, HTTP, Lesen des Bestands mit Prüfung, `bestandSchreiben`, restic), Parallelität mehrerer Anfragen und die Wirkung der Blockade auf andere Betriebe; gemessen sind nur die reinen Funktionen sowie `vorschlagBasis` und `uebernahmeAnwenden` (Patch, Rückgängig-Satz, Änderungsprotokoll). Die Schemakopie des Berichts für die Antwort (`berichtFuerAntwort`) ist nicht gemessen.
- Betriebe über 500 Personen, Bestände mit langer Historie, Ist-Daten und Stempelungen (der synthetische Bestand enthält einen Monat Planung), mehrere Einheiten oder Schichtmodelle je Person, Aggregate (`PLANER_AGGREGATE_AN` AUS, 372-Tage-Fenster nicht erreicht), Browser-Rechenzeit.
- Zielhardware (ThinkPad P15 Gen2) und Produktionsserver; kein Lauf musste abgebrochen werden (kein Speicher-, Zeit- oder Heap-Abbruch; kein Lauf über 10 Minuten, längster Lauf 40 s). Nicht messbar auf diesem Rechner (Celeron N4120, 11,8 GB RAM) wäre nur Größe über 500 mit Dauerlast; sie wurde nicht versucht.
