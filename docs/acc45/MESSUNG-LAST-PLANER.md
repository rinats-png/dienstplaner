# Lastmessung der Planer-Funktionen (Betreiber-Auftrag B-4)

Stand 2026-11-29. Messskript: `werkzeug/messung-last-planer.mjs`. Die Messung ist freigegebene Arbeit; die **Grenzwerte unten sind eine Empfehlung, FREIGABE OFFEN**. Kein Produktivcode geändert, `PLANER_AN` und `PLANER_AGGREGATE_AN` bleiben AUS (Aufruf der reinen Engine-Funktionen mit `freigabe: true`, kein Server).

## Entscheidungsblock (FREIGABE OFFEN)

**Empfehlung.** Vor jeder Aktivierung verbindliche Lastgrenzen, gestuft nach Betriebsgröße (Beschäftigte je Betrieb; die Engine rechnet über alle Personen des Betriebs, nicht je Einheit):

| Stufe | Größe | Planer-Vorschlag, Bericht, Übernahme | Verbessern, Nachrechnen, Rücknahme-Warnung |
|---|---|---|---|
| 1 Pilot | bis 120 | im Anfrageprozess; gemessen bei 100 / 120 Personen mit vielen Lücken 7,9 s / 15,9 s (Maximum 17,1 s), mit wenigen Lücken 1,0 s bei 100 | ja (gemessen: 120 und 150 Personen liefern je 1 Änderung) |
| 2 | 121 bis 250 | nur mit Auslagerung (Worker/Kindprozess) und Zeitlimit 60 s; gemessen 160: 31 s, 250: 28 s | Verbessern ausblenden ab 151 (konservative Setzung: bei 150 gemessen 1 Änderung, bei 160 gemessen keine; 151 bis 159 nicht gemessen); Warnung ohne zusätzliche Paargrenze (50 Paare bei 250 gemessen: 2,1 s) |
| 3 | über 250 | nicht anbieten, bis Rechenweg oder Budget überarbeitet ist | nicht anbieten (Verbessern: bei 275 noch `ok`, bei 300 sofort `aufwand`, rechnerische Grenze 284) |

Dazu: kontrollierter Abbruch mit Kennung (Vorschlag: `betrieb-zu-gross`, `planer-zeitueberschreitung`), eine Bremse je Besitzer als Ergänzung zur vorhandenen Zählbremse (ein laufender Planlauf je Betrieb, höchstens ein gleichzeitiger je Prozess, Mindestabstand), Details im Abschnitt „Vorschlag sicherer Grenzen“.

**Alternative.** (a) Nur Stufe 1 für den Pilot und alles darüber später. (b) Aufwandsbudget des Planer-Vorschlags herabsetzen (`opt.aufwand`, nur nach unten möglich) statt Zeitlimit: einfacher, gilt aber nur für `planeVorschlag` und den Bericht (nicht für `planVerbessern`, siehe Abschnitt „Vorschlag sicherer Grenzen“, Punkt 3; `planVerbessern` hat einen eigenen Parameter `opt.aufwand` mit eigenem Budget, planer-verbessern.mjs:304, die Zwischenlösung 300 000 betrifft nur planeVorschlag und Bericht), kostet schon bei 100 bis 120 Personen mit vielen Lücken Güte und gibt keine Zusicherung der Wanduhrzeit, weil die Zeit je Einheit von der Hardware abhängt.

**Auswirkungen.** Für die Pilotbetriebe (Pflege, Sicherheit; **Annahme aus dem Auftrag, nicht belegt:** typisch 20 bis 120 Personen je Einheit) genügt Stufe 1, wenn der Betrieb insgesamt höchstens rund 120 Personen hat; hat ein Betrieb mehrere solcher Einheiten (z. B. 3 × 100), ist Stufe 2 mit Auslagerung nötig. **Offene Frage an den Betreiber:** Wie viele Personen hat der größte Pilotbetrieb insgesamt? Ohne Grenze blockiert ein Lauf bei den gemessenen Größen bis 500 Personen bis rund 40 s den gesamten Serverprozess (alle Betriebe); darüber ist es nicht gemessen.

**Freigabebedarf (alles ausdrücklich FREIGABE OFFEN).** (1) Stufengrenzen 120 und 250 (Beschäftigte je Betrieb) und die Grenze 150 für Verbessern/Nachrechnen. (2) Zeitlimit 60 s. (3) Verhalten über der Grenze: abweisen mit Hinweis statt still begrenzen. (4) Kennungen `betrieb-zu-gross` und `planer-zeitueberschreitung` (Namen sind Vorschlag). (5) Bremse je Besitzer: ein laufender Lauf je Betrieb, höchstens ein gleichzeitiger je Prozess, Mindestabstand 30 s, Antwort 429. (6) Zwischenlösung `opt.aufwand` (Alternative b) ja oder nein. (7) **Frage:** Ist eine Blockade aller Betriebe von bis rund 17 s (Stufe 1, Referenzrechner) im Pilot hinnehmbar, oder soll sofort ausgelagert werden? Code für Grenzen, Auslagerung und Bremse ist ein eigenes Paket und nicht Teil dieser Messung. Die Hardware-Vergleichsmessung folgt nach dem Wechsel auf das ThinkPad P15 Gen2; alle Werte sind Referenz, keine Zusicherung.

## Methode

- **Rechner:** Intel Celeron N4120 (4 Kerne, 1,1 GHz Basistakt), 11,8 GB RAM (rund 2,8 GB frei), Windows 11 Pro 26200, Netzbetrieb, Node v24.18.0 (`--max-old-space-size=1536 --expose-gc`). Parallel lief die Arbeitssitzung des Agenten (kein sonst belasteter Node-Prozess über 300 MB, freier RAM über 2,5 GB vor jedem Lauf). Das ist ein sehr schwacher Rechner; der Faktor zur Zielhardware ist unbekannt.
- **Ablauf:** je Größe (80, 100, 250, 500 Beschäftigte) und Funktionsgruppe ein eigener Node-Prozess (statt einem je Größe, damit die RSS-Spitze je Gruppe getrennt bleibt), nacheinander; 1 Aufwärmlauf, dann 3 Läufe (Tabellen: Median und Maximum der 3; der Aufwärmlauf ist in der Rohdatei und meist langsamer). Das Skript schreibt je Messung eine JSON-Zeile; Median und Maximum rechnet `--auswerten <datei>` im selben Skript. Je Lauf ein frischer Bestand (die Zwischenspeicher hängen am Objekt; der Server liest ihn je Anfrage neu). Wanduhr `performance.now()`, CPU `process.cpuUsage()` (ein Faden, CPU gleich Wanduhr), RSS-Spitze aus einem Messfaden, der den RSS des Prozesses alle 15 ms liest, solange der Hauptfaden rechnet; der Prozess selbst belegt rund 66 bis 70 MB. Heap: `total_heap_size` nach dem Lauf (Näherung der Heap-Spitze).
- **Daten (synthetisch, deterministisch, generatorbasiert):** 1 Einheit, Dezember 2026 (31 Tage), Früh/Spät/Nacht mit Bedarf 22 %/18 %/8 % der Personenzahl (Wochenende 80 %), 40 % mit Testqualifikation (Mindestanzahl 25 % des Bedarfs je Dienst), Teilzeit 30 h bei jeder 4. Person. Bestandsplan per Rotation unter Beachtung von Ruhezeit, Folge und höchstens 22 Diensten; Abwesenheiten (Urlaub, jede 17. Person), Anheftungen (jeder 33. künftige Eintrag, dazu freie angeheftete Tage), je 1 Ruhezeit- und Urlaubskonflikt je 40 Personen (mindestens 2), 2 aktive Verteilungsvorgaben (Nachtdienste, Abweichung 1 und 2, Soll). Zwei Lückenszenarien: **typisch** (jede 11. Stelle um 15 % des Bedarfs unterbesetzt) und **viele** (jede 3. Stelle um 40 %, dazu der Nachtdienst an 5 Tagen ganz leer; trifft die bekannte Laufzeit von 6 bis 7 s bei 107 Personen, Quelle `docs/acc45/WP-I8-nachweis.md:226`).
- **Einstellungen:** Planer mit `freigabe: true`, Standardwerte (Aufwand 1 Mio, Züge 100, höchstens 3 Zusatzdienste je Person); `planVerbessern` mit `heute` = 2026-11-30.
- **Wichtig, zwei Einheiten:** Die Aufwandsgrenzen zählen *Einheiten* (Personenprüfungen: 1 Mio; Personentage der Planbefunde: 40 Mio; 372 Tage Fenster der Aggregate, hier nicht erreicht), nicht Sekunden. Wanduhrzeit und Einheiten sind getrennt ausgewiesen.

## Ergebnisse (Median / Maximum von 3 Läufen, Wanduhr in Sekunden)

Szenario **viele** Lücken (Last); RSS = Spitze des Prozesses einschließlich rund 68 MB Basis.

| Funktion | 80 | 100 | 250 | 500 |
|---|---|---|---|---|
| `planeVorschlag` Zeit | 6,0 / 6,2 | 7,9 / 7,9 | 28,0 / 31,8 | 29,5 / 30,6 |
| – eingeteilt / offen | 237 / 3 | 299 / 0 | 506 / 26 | 318 / 38 (22 mit Grund `aufwand`) |
| – Aufwand (Mio Einheiten) | 0,30 | 0,31 | 1,00 (ausgeschöpft) | 1,00 (ausgeschöpft) |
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

Zusätzliche Grenzsuche (150 und 175 bis 400: 1 Lauf nach Aufwärmlauf; 120 und 160: 3 Läufe nach Aufwärmlauf, jeweils eigener Prozess; Rohdaten nicht im Repo, mit dem Skript reproduzierbar): `planVerbessern` liefert bei 120 und 150 Personen je 1 Änderung (120: 6 Konflikte, 5 ungeprüft; 150: 8 Konflikte, 7 ungeprüft), bei 160 keine (9 Konflikte, alle ungeprüft), ab 175 keine Änderung mehr, bei 275 noch `ok`, bei 300 sofort `aufwand`; 151 bis 159 und 276 bis 299 nicht gemessen. `verbesserungNachrechnen` ist bei 120, 150 und 160 `ok` (0,7 bis 2,1 s), ab 175 `aufwand`; 161 bis 174 nicht gemessen (rechnerische Grenze 174). Planer bei 120 Personen (viele): Median 15,9 s, Maximum 17,1 s, 357 eingeteilt, 3 offen, Budget 0,54 Mio, Planbefunde 25,3 Mio; bei 160: Median 31,5 s, Maximum 35,4 s, 460 eingeteilt, 11 offen, Budget 0,80 Mio, Planbefunde 32,4 Mio (81 % der 40 Mio). Planer bei 300 Personen (viele): 32 s, 534 eingeteilt, 29 offen; bei 400: 40 s, 420 eingeteilt, 36 offen (10 mit `aufwand`).

Größen (Mittel der Läufe, KB; typisch / viele):

| Größe | 80 | 100 | 250 | 500 |
|---|---|---|---|---|
| Planer-Ergebnis JSON (mit Abweichungen) | 42 / 58 | 50 / 71 | 123 / 153 | 245 / 236 |
| Antwort an den Browser (Einteilungen + Bericht) | 3,5 / 22,7 | 3,7 / 27,5 | 6,3 / 49,8 | 11 / 36,5 |
| Erfüllungsbericht | 1,9 / 2,4 | 1,9 / 1,9 | 1,9 / 6,5 | 1,9 / 9 |
| Gehaltener Vorschlag im Arbeitsspeicher | 1,3 / 13,4 | 1,5 / 18,9 | 3,5 / 31,8 | 6,8 / 19,6 |
| Bestand (JSON, ein Monat) | 55 / 49 | 65 / 58 | 154 / 136 | 302 / 266 |
| Patch `abweichungen` der Übernahme | 0,5 / 5,8 | 0,6 / 7,3 | 1,3 / 12,4 | 2,6 / 7,8 |
| Rückgängig-Satz der Übernahme (`rueckgaengigKB`) | 1,4 / 15,0 | 1,5 / 18,9 | 3,5 / 31,8 | 6,9 / 20,0 |
| Änderungsprotokoll der Übernahme (`aenderungenKB`) | 2,9 / 35,8 | 3,3 / 45,2 | 8,0 / 76,5 | 16,2 / 48,0 |

Je Einteilung: 58 bis 72 Byte Heap im gehaltenen Vorschlag (Untergrenze, weil die Zeichenketten der Kennungen gemeinsam genutzt werden; Annahme im Code: 250 Byte), JSON der Antwort rund 88 Byte (ohne Bericht), Patch rund 25 Byte, Rückgängig-Satz rund 63 Byte, Änderungsprotokoll rund 150 Byte. Der Rückgängig-Satz und der gehaltene Vorschlag sind gleich oder nahezu gleich (z. B. 100 Personen viele: 18,9 KB; 250 viele: 31,8 KB; 100 und 250 typisch: 1,5 und 3,5 KB), weil beide rund 63 Byte je Einteilung haben; gegen die Rohdaten geprüft, die Werte der anderen Größen unterscheiden sich (15,0 gegen 13,4; 20,0 gegen 19,6), es ist kein Übertragungsfehler. Beim Beispiel 299 Einteilungen (100 Personen, viele): Patch 7,3 KB, Rückgängig-Satz 18,9 KB, Änderungsprotokoll 45,2 KB; bei der Obergrenze von 2000 Einteilungen hochgerechnet etwa 0,5 MB je Übernahme (Hochrechnung, nicht gemessen). `bestandSchreiben` selbst (Ablage, Journal) ist nicht gemessen.

## Beobachtungen

1. **Skalierung.** Mit wenigen Lücken wächst der Planer etwa mit n^1,8 (80 bis 500: 0,7 s, 1,0 s, 3,7 s, 17 s). Mit vielen Lücken ist es steiler (100: 7,9 s, 120: 15,9 s, 160: 31,5 s), danach begrenzt das Aufwandsbudget: ab 250 Personen ist es nach rund 28 bis 40 s aufgebraucht. Je Einheit 15 bis 32 µs (Median je Größe 19 bis 29 µs); 1 Mio Einheiten entsprechen auf diesem Rechner also rund 20 bis 30 s.
2. **Aufwandsgrenzen: was belegt ist.** Ab 250 Personen (viele Lücken) ist das Budget von 1 Mio erschöpft (`ausgeschoepft: true`); bei 400 und 500 bleiben 10 bzw. 22 Stellen offen mit Grund `aufwand`, dazu offene Stellen ohne Grund, deren Ursache nachträglich ermittelt wird. Es gab nie eine Ausnahme, keinen Speicherabbruch und kein Teilergebnis ohne bestandene Nachprüfung (`durch: true` in allen Läufen). Die Güte sinkt aber leise mit der Größe: bei 500 Personen werden weniger Stellen besetzt (318) als bei 250 (506), weil das Budget früher endet. Belegt ist damit das Verhalten des 1-Mio-Budgets (`aufwand`, `ausgeschoepft`, offene Stellen mit Grund), die bestandene Nachprüfung (`durch: true`), die Warnung mit `null` (50 Paare bei 500 Personen) und der Abbruch von `planVerbessern` mit `aufwand`. **Nicht erprobt** sind das Planbefund-Budget (40 Mio) und das Budget der Vorgaben: beide wurden in keinem Lauf erschöpft (Planbefunde höchstens 36,0 Mio bei 250/viele = 90 %, bei 300 nur 23,7 Mio, weil das 1-Mio-Budget früher endet); ihr fail-closed-Verhalten ist in dieser Messung nicht ausgelöst worden.
3. **Verbessern: das Budget (1 Mio), nicht die Zeit, begrenzt.** Kosten je Prüfung: Schlussprüfung 8·P·357, erste Prüfung 2·P·329, je Kandidat rund 1300·P Einheiten. Daraus folgt: bei 80 Personen bleibt Raum für etwa 1 bis 2 geprüfte Konflikte (gemessen: 5 Konflikte, 1 Änderung, 1 mitgelöst, 3 ungeprüft), bei 100 für etwa 1 (6 bis 7 Konflikte, 1 Änderung, 5 bis 6 ungeprüft), ab 160 gemessen für keinen, ab rund 285 Personen (rechnerisch; bei 275 noch `ok`) bricht der Lauf sofort mit `aufwand` ab (gemessen bei 300). Das bestätigt die Aussage „1 bis 2 Konflikte je Lauf bei 80 Personen“. Die Wanduhr bleibt dabei bei 1 bis 2 s (bekannt 0,9 bis 1,5 s; gemessen Median 1,2 bis 2,0 s, Maximum 2,8 s, abhängig von der Zahl der Konflikte; bei 120 und 160 Median 1,6 s und 0,7 s). `verbesserungNachrechnen` (doppelte Kosten) bricht ab 175 Personen mit `aufwand` ab (gemessen; rechnerische Grenze 174).
4. **Planer 6 bis 7 s bei 107 Personen** (`docs/acc45/WP-I8-nachweis.md:226`: 6,4 s ohne, 6,4 bis 7,2 s mit Bericht): bestätigt (80: 6,0 s, 100: 7,9 s, jeweils viele Lücken; mit wenigen Lücken 0,7 bis 1,0 s). Die Laufzeit hängt stark von der Zahl der offenen Stellen ab, nicht nur von der Personenzahl.
5. **Engpass synchrone Rechenzeit.** `vorschlagErzeugen` (`server/lib/planer-aktion.mjs`, Aufruf von `planerEinstieg` und `berichtFuerAntwort`) und der Verbessern-Weg rechnen synchron im Anfrageprozess ohne Worker; die Ereignisschleife blockiert damit alle Nutzer aller Betriebe: bis rund 8 s bei 100 Personen, rund 30 bis 40 s bei 250 bis 500 (Referenzrechner), Übernahme zusätzlich 1,5 bis 6 s. Das ist der eigentliche Engpass, nicht der Speicher.
6. **Speicher unkritisch:** RSS-Spitze höchstens 278 MB (Basis 68 MB, Zuwachs je Lauf bis 82 MB), Heap höchstens 211 MB, weit unter `--max-old-space-size=1536`. Ein gehaltener Vorschlag mit 500 Einteilungen belegt rund 32 KB.
7. **Warnung (`verbessernNeueBefunde`).** Die Grenze 50 Paare / 20 000 Personentage greift bei 500 Personen schon für 50 über den Monat verteilte Paare (Ergebnis `null`, nicht bewertbar, fail-closed); 10 Paare werden bei 500 Personen in 3,4 bis 4,7 s bewertet. Die Zeit wächst mit der Personenzahl (80: 0,5 bis 0,9 s, 500: 3,4 bis 4,7 s), kaum mit der Paarzahl; der Aufwand der Warnung begrenzt sich selbst über `WARNUNG_GRENZE` (50 Paare, 20 000 Personentage), siehe Vorschlag Punkt 1.
8. **Streuung.** Median und Maximum liegen meist unter 1,3-fach beieinander; einzelne Ausreißer bis 2,3-fach bei Medianen ab 0,3 s (z. B. 50 Paare eng bei 80 und 100 Personen: Maximum 1,7 s gegen Median 0,7 und 0,8 s). Kurze Läufe unter 1 s sind unter parallelen Hintergrundarbeiten unsicher.

## Vorschlag sicherer Grenzen (Empfehlung, FREIGABE OFFEN)

1. **Maximalgröße je Funktion** (Beschäftigte je Betrieb): Planer und Bericht Stufe 1 bis 120, Stufe 2 bis 250 (mit Auslagerung); `planVerbessern` und `verbesserungNachrechnen` bis 150 (konservative Setzung: bei 150 gemessen 1 Änderung, bei 160 keine, Nachrechnen rechnerisch bis 174). Für `verbessernNeueBefunde` ist **keine zusätzliche Paargrenze** nötig: die Engine begrenzt selbst (`WARNUNG_GRENZE`: 50 Paare, 20 000 Personentage, darüber `null`), die Messung zeigt kaum Abhängigkeit von der Paarzahl (1 bis 50 Paare: bei 250 Personen 1,3 bis 2,1 s), und bei 500 Personen liefert schon ein über den Monat verteilter Satz von 50 Paaren `null`. Die Anzeige sollte „nicht bewertbar“ ausdrücklich nennen. (Eine frühere Fassung dieses Dokuments nannte „höchstens 10 Paare“; das war eine Setzung ohne Messgrundlage und ist gestrichen.) Darüber abweisen mit eigener Kennung statt still zu begrenzen.
2. **Zeitlimit und Abbruch:** Die Engine hat kein Zeitlimit (nur Einheiten). Empfehlung: Rechnung in einem Worker-Thread oder Kindprozess mit hartem Limit von 60 s (rund das 1,5- bis 2-fache der gemessenen Maxima: 35,4 s bei 160, 31,8 s bei 250, 40 s bei 400) und Antwort mit Kennung `planer-zeitueberschreitung`; kein Teilergebnis, nichts geschrieben.
3. **Aufwandsbudget als Zwischenlösung (nur Planer-Vorschlag und Bericht):** `opt.aufwand` von `planeVorschlag` ließe sich serverseitig senken; er gilt **nicht** für `planVerbessern`, das ein eigenes Budget mit Mindestbedarf 3514·P Einheiten hat (P = 100: 351 000, P = 120: 422 000; ein Budget von 300 000 ließe Verbessern schon bei 100 Personen sofort mit `aufwand` abbrechen). Ein Budget von 300 000 entspricht dem gemessenen Verbrauch bei 100 Personen mit vielen Lücken (312 000, 7,9 s); schon dort sinkt die Güte leicht, bei 120 (Verbrauch 539 000) und mehr bleiben mehr Stellen offen mit Grund `aufwand`, obwohl Stufe 1 bis 120 reichen soll. `planVerbessern` hat einen eigenen Parameter `opt.aufwand` mit eigenem Budget (planer-verbessern.mjs:304); die Zwischenlösung 300 000 betrifft nur planeVorschlag und Bericht. Getrennte Budgets je Funktion wären Folgearbeit und sind hier nicht umgesetzt. Die Wanduhr bleibt hardwareabhängig (rund 20 bis 30 µs je Einheit auf dem Referenzrechner).
4. **Kontrollierter Abbruch mit Kennung:** vorhandene Kennungen (`aufwand`, `ungeprueft`, Grund `aufwand`) bleiben; neu für Größe und Zeit; Anzeige „zu groß für den Planer“ statt eines leeren Vorschlags.
5. **Bremse je Besitzer (Ergänzung):** Vorhanden ist `bremse("schreiben", kennung)` (`server/lib/schutz.mjs`, aufgerufen in `server/funktionen/daten.mjs` vor den Planer- und Verbessern-Wegen): eine Zählbremse mit 120 Versuchen je 60 s, Sperre 60 s; sie zählt Anfragen und begrenzt keine Rechenzeit (120 Planläufe je Minute wären möglich). Ebenso begrenzen die Speichergrenzen (5 Vorschläge je Besitzer, 10 000 Einteilungen je Raum) nur den Speicher. Ergänzend vorgeschlagen (FREIGABE OFFEN): höchstens ein laufender Planlauf je Betrieb, ein gleichzeitiger je Prozess (Warteschlange), Mindestabstand rund 30 s zwischen zwei Läufen je Besitzer, Antwort 429 mit Kennung.
6. **Speicher:** keine zusätzliche Grenze nötig (Gesamtgrenze 100 000 Einteilungen entspricht bei 65 Byte rund 7 MB Heap).
7. **Option Auslagerung:** Worker oder getrennter Rechenprozess; dann entfällt der Grund für die Größengrenze Stufe 1, nicht aber die Budgets und die Bremse.

## Was nicht gemessen wurde

- Echte Server-Anfragen (Anmeldung, HTTP, Lesen des Bestands mit Prüfung, `bestandSchreiben`, restic), Parallelität mehrerer Anfragen und die Wirkung der Blockade auf andere Betriebe; gemessen sind nur die reinen Funktionen sowie `vorschlagBasis` und `uebernahmeAnwenden` (Patch, Rückgängig-Satz, Änderungsprotokoll). Die Schemakopie des Berichts für die Antwort (`berichtFuerAntwort`) ist nicht gemessen. Nicht betrachtet: HTTP-, Proxy- und Browser-Zeitlimits bei Antwortzeiten von 30 bis 40 s (ein Proxy mit 30 s Grenze würde einen Planlauf bei 250 Personen abbrechen, während der Server weiterrechnet und das Ergebnis hält) sowie das vorhandene Lasttest-Werkzeug `werkzeug/last/` für den Server (nicht auf die Planer-Wege erweitert).
- Betriebe über 500 Personen, Bestände mit langer Historie, Ist-Daten und Stempelungen (der synthetische Bestand enthält einen Monat Planung), mehrere Einheiten oder Schichtmodelle je Person, Aggregate (`PLANER_AGGREGATE_AN` AUS, 372-Tage-Fenster nicht erreicht), Browser-Rechenzeit.
- Zielhardware (ThinkPad P15 Gen2) und Produktionsserver; kein Lauf musste abgebrochen werden (kein Speicher-, Zeit- oder Heap-Abbruch; kein Lauf über 10 Minuten, längster Lauf 40 s). Größen über 500 Personen mit Dauerlast wurden nicht gemessen (nicht versucht, daher keine Aussage, ob sie auf diesem Rechner möglich wären).
