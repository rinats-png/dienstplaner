# WP-16c Teil: Messung des Korrekturpfads

Stand: 2026-11-12. Gemessen auf der Windows-Entwicklermaschine (Node v24.18.0, win32), **Bibliothek ohne HTTP**, synthetische
Daten ohne Personendaten. Alle Zahlen sind Messwerte einer einzelnen Ausführung, **keine Hochrechnung**; andere Hardware
(VPS) wurde nicht gemessen. Lohn-/DATEV-Fachdetails bleiben bei E-29 (Betreiber/extern) und sind nicht Gegenstand.

## Was gemessen wird

Befehl für die volle Matrix (60/150/400 Personen x 12/24/36 Monate, rund 15 Minuten, Speicher bis 8 GB zugelassen):

    node --max-old-space-size=8192 werkzeug/wp16c-messung.mjs            # alle neun Zellen
    node werkzeug/wp16c-messung.mjs --personen 60 --monate 12 --json     # eine Zelle mit Rohwerten

Gerüst und Daten stammen aus `werkzeug/wp16-messung.mjs` (8 Einheiten, Schichtzyklus F F S S N N, Ist je Diensttag, dazu
Zuschläge Nacht/Samstag/Sonntag/Feiertag, damit Lohnzeilen entstehen, und eine zweite Leitung für die Freigabe).
Je Zelle: alle Monate abschließen, jüngsten Monat als Lohnexport bestätigen (Revision 1), dann

1. Runde 1: `korrekturBeginnen` -> Plan-Änderung bei rund 5 % der Personen (ein Nachtdienst entfällt) -> Abschluss ohne
   Freigabe (muss 409 KORREKTUR_FREIGABE_ERFORDERLICH liefern) -> `korrekturFreigeben` (zweite Person, mit Prüfsumme der
   Differenz) -> Abschluss (Revision 2) -> Korrekturexport bestätigen;
2. Runde 2: dasselbe (Revision 3);
3. Runde 3: Beginnen -> Änderung -> `korrekturVerwerfen` -> Änderung zurücknehmen -> Abschluss (Differenz leer, Revision 4).

Geprüft (jede Verletzung wird als Befund ausgegeben): Differenz gleich neue minus exportierte Zeilen je Personalnummer und
Lohnart (unabhängig nachgerechnet); Revision 1 + alle Korrekturexporte gleich volle Zeilen der letzten Revision;
Korrekturzeilen gekennzeichnet; Revisionen lückenlos 1..n und Revision 1 unverändert; Verlauf kompakt (höchstens 20
Ereignisse nach drei Runden); Reproduzierbarkeit (freezeStatus, Prüfsumme, gleiche Eingabe liefert bytegleiches Ergebnis);
keine stille Null (jede Person im jüngsten und im ältesten Monat hat Ist-Stunden oder Abwesenheit, und fehlt sie in den
Lohnzeilen, hat sie einen Freeze-Eintrag).

## Ergebnisse (ms je Schritt; Befunde: in allen neun Zellen keine)

Spalten Runde 1 / Runde 2: beginnen / freigeben / abschließen / Export bestätigen.

| Personen | Monate | alle Monate abschließen | Export R1 | Runde 1 (ms) | Runde 2 (ms) | verwerfen | Diff-Zeilen R2, R3 |
|---:|---:|---:|---:|---|---|---:|---|
| 60 | 12 | 10414 | 495 | 1146/515/566/327 | 825/587/697/344 | 1 | 3, 6 |
| 60 | 24 | 23426 | 1014 | 1641/1287/1040/867 | 1480/1155/1024/808 | 0 | 3, 6 |
| 60 | 36 | 43323 | 1135 | 1998/1820/1637/1245 | 1949/1369/1351/1065 | 0 | 3, 6 |
| 150 | 12 | 21154 | 1100 | 1913/1349/1338/731 | 1414/1412/1144/624 | 0 | 10, 13 |
| 150 | 24 | 31778 | 1524 | 2303/1877/2402/1352 | 2905/2299/2837/1429 | 0 | 10, 13 |
| 150 | 36 | 103742 | 2286 | 3959/3047/3813/2733 | 5956/3219/2982/2222 | 0 | 10, 13 |
| 400 | 12 | 61446 | 4032 | 6496/6111/5115/3183 | 6792/4408/5038/3094 | 0 | 24, 32 |
| 400 | 24 | 155820 | 5898 | 11862/8622/8826/5900 | 11959/8785/10238/7118 | 1 | 24, 32 |
| 400 | 36 | 276150 | 9598 | 15212/12192/10937/9850 | 15102/9808/8787/8110 | 1 | 24, 32 |

Speichergröße (Byte-Summe von JSON.stringify), Revision 1 -> 4:

| Personen | Monatseintrag des korrigierten Monats (KB) | gesamter Mandant, 12 Monate (MB) | 24 Monate | 36 Monate |
|---:|---|---|---|---|
| 60 | 1 -> 7 -> 13 -> 18 | 1,81 -> 1,82 | 3,60 -> 3,62 | 5,39 -> 5,41 |
| 150 | 1 -> 14 -> 26 -> 37 | 4,52 -> 4,55 | 9,00 -> 9,03 | 13,49 -> 13,52 |
| 400 | 1 -> 32 -> 63 -> 93 | 12,10 -> 12,19 | 24,11 -> 24,19 | 36,13 -> 36,21 |

## Auswertung

- **Korrektheit**: In allen neun Zellen stimmen Differenz, Korrekturexport, Summe über die Revisionen, Revisionsfolge,
  Reproduzierbarkeit und Determinismus; der Abschluss ohne zweite Person wird jedes Mal abgewiesen; nach Verwerfen und
  Zurücknehmen ist die Differenz leer. Keine stille Null im jüngsten und ältesten Monat.
- **Zeit**: Jeder einzelne Schritt wächst etwa linear mit Personen und Monaten (Abschluss 60 x 12: 0,6 s; 400 x 36: 9 bis 11 s).
  Kein quadratischer Sprung erkennbar. Ein einzelner Abschluss oder eine Korrektur bei 400 Personen und 36 Monaten dauert
  also grob 8 bis 15 s in der Bibliothek (ohne HTTP und ohne Lastspitzen); ob das für den Betrieb reicht, ist hier nicht beurteilt.
  Streuung der Werte ist spürbar (eine Ausführung, Maschine nicht isoliert); einzelne Ausreißer (z. B. 150 x 36 alle abschließen)
  nicht untersucht.
- **Speicher**: Jede Revision legt die exportierten Lohnzeilen des Monats kompakt ab (Array je Zeile), also rund 31 KB je
  Revision bei 400 Personen und rund 6 KB bei 60 Personen (linear in Personen, unabhängig von der Monatszahl). Der Verlauf
  bleibt kompakt (11 Ereignisse nach drei Runden). Bezogen auf den Gesamtbestand ist das unter 0,3 %. Die Obergrenze
  REVISIONEN_MAX = 50 begrenzt das Wachstum auf rund 1,6 MB je Monat bei 400 Personen (rechnerische Grenze, nicht gemessen).

## Beobachtungen (kein Defekt, aber festzuhalten)

1. **Reine Ist-Zeit-Änderung ohne Planwirkung gibt keine Lohnzeilen-Differenz.** Die Zuschläge im Freeze stammen aus dem Plan; eine
   geänderte Ist-Zeit verändert nur das Konto, und Mehrarbeit wird nur bei positivem Konto ausgegeben. In der Synthese bleibt
   das Konto negativ. Ergebnis: Abschluss mit Differenz n = 0 (ausdrücklich, Prüfsumme des Abschlusses ändert sich, Revision
   2 mit leerem Korrekturexport). Das ist keine stille Null, aber fachlich zu bestätigen (E-29 / Fachfreigabe): ob Ist-Änderungen
   ohne Zuschlagswirkung für Lohn bewusst keine Korrekturzeile erzeugen. Test: `pruefungen/wp16c-messung.test.js`.
2. Die Messung nutzt die Bibliothek; HTTP-Pfad (daten.mjs, PUT-Grenze RUMPF_MAX 6 MB) wurde für den Korrekturpfad **nicht** gemessen.
   Der gesamte Mandant erreicht bei 400 x 36 bereits 36 MB im Speicher (Bestand der Messung, nicht PUT-Rumpf).

## Befunde

Keine (kein stiller Nullwert, keine nicht reproduzierbare Historie, keine quadratische Zunahme im gemessenen Bereich).

## Nicht gemessen (Stand 2026-11-12; Nachtrag 2026-11-29 unten)

~~HTTP/Server-Pfad der Korrekturaktionen, Offline-Stempel während einer laufenden Revision, Migration alter Abschlüsse ohne
Revisionsschema~~ (Nachtrag unten), Änderung historischer Vertrags-/Tarifparameter (nur Funktionstest), Lohnexport-Dateiformat
(E-29), VPS-Hardware, Parallelzugriffe unter Last, mehr als drei Revisionen, Korrektur mehrerer Monate gleichzeitig.

## Nachtrag 2026-11-29: technische Abnahme (Kriterien 1–4, unabhängig von A-6/E-29)

Messumgebung: Laptop Intel Celeron N4120 (4 Kerne, 1,1 GHz), 11,8 GB RAM, Windows 11, Node v24.18.0, Dateiablage
(`CENTRIC_ABLAGE=dateien`), Serverfunktion `daten.mjs` mit `Request` aufgerufen (ohne Netz-/Proxy-Schicht), Heap 1,5–1,8 GB,
eine Ausführung je Zelle, Maschine nicht isoliert. **Keine VPS-Zahlen**, keine Hochrechnung.

### 1. HTTP-Pfad der Korrekturaktionen

    node werkzeug/wp16c-messung.mjs --http --personen 60 --monate 12          # eine JSON-Zeile je Zelle
    CENTRIC_TEILSPEICHERUNG=true node werkzeug/wp16c-messung.mjs --http --personen 400 --monate 12

Ablauf je Zelle (`zelleKorrekturServer`): alle Monate in der Bibliothek abgeschlossen, Bestand in die Ablage; über HTTP Export R1
bestätigen → Wiederöffnen nach Export 409 `KORREKTUR_ERFORDERLICH` → Beginn durch Beschäftigte 403 → Beginn (Leitung) 200 →
zweiter Beginn 409 → Änderung bei ~5 % der Personen (Voll-PUT; über `RUMPF_MAX` 413, dann Teilweg nur mit Schalter) → Abschluss
ohne Freigabe 409 `KORREKTUR_FREIGABE_ERFORDERLICH` → Freigabe durch den Beginner 403 und durch Beschäftigte 403 (zweite Person
fail-closed) → Vorschau 409 `KORREKTUR_DIFFERENZ_FEHLT` → falsche Prüfsumme 409 → richtige 200 → Abschluss R2 → Korrekturexport
(nur gekennzeichnete Differenzzeilen, R1 unverändert) bestätigen → später Offline-Stempel 409 `lohnexportiert`, Stempel/Erfassung
unverändert → Beginn R3 → Verwerfen 200.

| Personen × Monate | Bestand (MB) | Änderung | Export R1 | Beginnen | Abschluss ohne Freigabe | Vorschau | Freigeben | Abschluss R2 | Export R2 | Verwerfen | Fingerabdruck (2×, ms) | Befunde |
|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---|---|
| 60 × 12 | 1,76 | PUT 1,12 MB: 200, 6,0 s | 1,6 s | 2,3 s | 1,1 s | 1,2 s | 3,0 s | 2,5 s | 1,6 s | 2,0 s | 507 / 376 | keine |
| 150 × 24 | 8,88 | PUT 5,56 MB: 200, 12,9 s | 6,6 s | 10,0 s | 5,2 s | 5,1 s | 11,4 s | 7,5 s | 6,7 s | 10,7 s | 2219 / 1709 | keine |
| 400 × 12 | 11,77 | PUT 7,51 MB: **413**; Teilweg (4 KB): 200, 20,1 s | 7,1 s | 14,5 s | 6,6 s | 8,1 s | 20,4 s | 10,5 s | 8,5 s | 22,3 s | 4350 / 3763 | keine |

Alle Statuscodes in allen drei Zellen wie erwartet (Absagen 403/409, Erfolge 200); Differenzzeilen R2: 3 / 10 / 24.
CI-Stichprobe (12 × 2, gleicher Ablauf, alle Statuscodes einzeln geprüft): `pruefungen/wp16c-messung.test.js`.

**400 × 36 nicht gemessen**: Der Bestand liegt bei rund 36 MB im Speicher, der Bibliotheksabschluss aller Monate brauchte schon
2026-11-12 rund 276 s und bis 8 GB Heap; auf diesem Laptop (Vorgabe ≤ 1,8 GB Heap, freier Speicher ~2 GB) nicht ausführbar.
Stattdessen 400 × 12 (≈ 12 MB, zugleich die L6-Grenze). Aus WP-16 bekannt: bei 400 × 36 ist der Voll-PUT 22 MB (413).

Einordnung: Die Korrekturaktionen selbst sind kleine POST-Rümpfe und von `RUMPF_MAX` nicht betroffen. Die **Änderung** im Monat
geht für Betriebe über ~6 MB PUT-Rumpf (ab etwa 150 × 24 / 400 × 12) nur über den Teilweg (WP-48, Schalter im Betrieb aus) oder
über die Einzelwege (Stempelkorrektur, Anträge). Das ist der bekannte WP-48-Blocker, kein neuer WP-16c-Befund —
**releaseblockierend für große Betriebe** (bis WP-48 aktiviert ist), nicht mergeblockierend. Die Haltezeiten (bis ~22 s je
Schritt bei 400 × 12) liegen unter der Warnschwelle der Raumsperre (30 s), sind aber für den Betrieb zu prüfen (VPS-Messung).

### 2. Offline-Stempel während einer offenen Revision

Funktionstest über HTTP (`pruefungen/wp16c-korrekturrevision.test.js`, „Abnahme: Offline-Stempel …“): Stempel offline am Samstag
erfasst (vor dem Beginn der Korrektur), nach dem Beginn synchronisiert ⇒ 200, Beginn/Ende und Ereigniskennungen unverändert
gespeichert, Erfassung **nicht still bestätigt** (Prüffall `UNGEPLANT`, `bestaetigt: false`); dieselben Ereignisse noch einmal
gesendet ⇒ `wiederholt`, Bestand byte-gleich, genau zwei Spur-Einträge `stempeln … · offline`; Bestätigung durch die Leitung
(Stempelkorrektur) ⇒ Differenz genau die Samstagszeile der Person ⇒ zweite Leitung gibt frei ⇒ Revision 2, Korrekturexport =
diese eine Zeile, R1 + Korrektur = volle Zeilen R2, Stempel-Original unverändert (Korrektur angehängt). Danach (R2 zu, nicht
exportiert) wird ein weiterer später Offline-Stempel mit 409 `MONAT_ABGESCHLOSSEN` abgewiesen und am Abschluss vermerkt; nach dem
Export mit `lohnexportiert` (bestehender Test und HTTP-Messung). Messung: kein eigener Lastwert (ein Stempel ist ein kleiner
Schreibvorgang; Kosten wie Kriterium 4).

### 3. Migration alter Abschlüsse ohne Revisionsschema

Testfall Altbestand (gleiche Datei, „Altbestand Schema 1 und 2“): bestätigter Lohnexport, ohne `revision`/`revisionen`/`korrektur`;
Schema 2 (kompakt, Betriebseintrag `v: 2`) und Schema 1 (je Tag volle Dienstart-Kopie aus `istEinfrierenSchema1`, kein `schema`).
Bibliothek und HTTP: Beginnen 409 `KORREKTUR_BASIS_FEHLT`, Wiederöffnen 409 `KORREKTUR_ERFORDERLICH`, Freigabe 409, später Stempel
409 `lohnexportiert`; der Bestand bleibt bis auf den Vermerk des abgewiesenen Stempels byte-gleich. Fail-closed: Ein solcher Monat
ist weder korrigierbar noch wiederöffenbar — die echte Prod-Migration (gibt es solche Abschlüsse im Bestand?) bleibt Betreiber/G5.

### 4. L6: Fingerabdruck bei offener Korrektur

`korrekturFingerabdruck` (je Schreibvorgang mit offener Korrektur und berührtem Kern/Scherbe zweimal: vorher, nachher) am
gespeicherten Bestand: 60 × 12 ~0,4–0,5 s, 150 × 24 ~1,7–2,2 s, **400 × 12 (≈ 12 MB) ~3,8–4,4 s je Aufruf, also ~8 s
zusätzlich je Schreibvorgang** (unter der Raumsperre, nur während einer Korrektur). Gemessener Teilweg-Schreibvorgang bei 400 × 12:
20,1 s gesamt. Grenze: linear in Personen (der Korrekturmonat wird zweimal eingefroren); bei 400 Personen sind Schreibvorgänge
während einer offenen Korrektur im Bereich 10–20 s. Kein Defekt; für den Betrieb (VPS) zu bewerten, optional zu verkürzen
(z. B. Fingerabdruck des Vorher-Stands cachen) — **optional**, nicht release-blockierend nach dieser Messung.

### Mutationen (je Prüfung entfernt ⇒ rot)

Zweite Person (Beginner-/Autoren-Sperre in `korrekturFreigeben` aus) ⇒ HTTP-Stichprobe rot (`freigabeBeginner` 409 statt 403);
Reproduzierbarkeit in `korrekturBeginnen` nicht geprüft ⇒ Altbestand rot (Schema 1 dann `ABDRUCK_ABWEICHEND` statt
`KORREKTUR_BASIS_FEHLT`, weiterhin fail-closed, aber nicht mehr der dokumentierte Grund); ungeplanter Stempel still bestätigt
(`daten.mjs`) ⇒ Offline-Test rot.


**Offen, nicht entschieden (E-29, Frage 10 in `wp16c-fragen.md`):** Der Samstagszuschlag wird auf die Anwesenheit von 8 h gerechnet, nicht auf die Arbeitszeit von 7,5 h nach Pause; geplanter und gestempelter Dienst rechnen gleich. Der Test hält den IST-STAND fest, KEINE Entscheidung.

Für V4.0 ist die Korrektur nach Lohnexport per Betreiberentscheidung (2026-11-29) abgeschaltet; der Befund „Voll-PUT > RUMPF_MAX ab ~150×24/400×12, Korrektur nur über den WP-48-Teilweg“ wirkt damit erst bei der Aktivierung (V4.1), die Einordnung bleibt.

## CI

Kleiner Maßstab (12 x 2 und 30 x 3, rund 20 s): `npm run pruefung:wp16c-messung` (`pruefungen/wp16c-messung.test.js`), in
`pruefung` und `.github/workflows/pruefung.yml` verdrahtet.
