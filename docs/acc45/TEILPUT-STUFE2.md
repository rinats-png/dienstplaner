# Teil-PUT Stufe 2: Klärung und Plan (W127)

Stand 04.12.2026, Zweig `w127/teilput-stufe2` von `w122/wp48-messung` (e4a34035). Nur Analyse, nichts gebaut, kein Schalter geändert.
Quellen: Code, `docs/CENTRIC-STAND.md`, `WP48-TEILSPEICHERUNG.md` (4.4, 4.5, 7.11), Messung W122 (`wp48-nachweis.md`) und ein lokales
CPU-Profil (150 × 36, 10 Teil-PUTs, Node 24, WSL2; synthetische Daten). Das Profil ist eine Schätzung der Anteile und kein Abnahmewert.

## 1. Live-Relevanz
- **Teil-PUT ist live.** `CENTRIC_TEILSPEICHERUNG` ist in der Produktion an (`CENTRIC-STAND.md`, „Schalter live“). Die Oberfläche
  speichert jede Zelländerung über `POST /api/bestand/teile` (Live-Beleg W32, `e2e/live/ablaeufe-5.live.mjs:P1`). Das Image `5a1dca7b`
  enthält dieselbe Stufe-1-Kette wie dieser Zweig (`daten.mjs` dort Z. 1813, 1847, 1995, 2159, 2336). Der Voll-PUT ist ebenfalls live:
  für Dienstarten, Rollen ohne Teilweg und den Rückfall. Über 6 MB antwortet er mit 413.
- **Größter Betrieb:** Das Repo nennt keine Größe eines echten Betriebs. Belegt ist nur der Schnappschuss vom 03.12.: 5 Räume,
  7 Betriebe (`CENTRIC-STAND.md:43`); die Live-Prüfungen liefen mit Prüfbetrieb A und erfundenen Daten. Eine Obergrenze gibt es
  nicht: Selbststart und Demo sind an, die Preisstaffel reicht bis „über 150 Personen“ (`preise.mjs:26–30`). Die Größe pro Raum
  zeigt nur `/gesund` (Prüfung `bestandgroesse`, ab 4,5 MB). Ablesen kann sie nur der Koordinator, lesend.
- **ALT (`73cb0ceb`) blockiert genauso.** Er hat denselben Teilweg und dieselbe Kette. Der Voll-PUT blockiert bis 6 MB mindestens so
  stark wie der Teil-PUT (W122, 60 × 12: 471 ms gegen 337 ms). Darüber endet er früh mit 413.
- **Nicht nur der Teilweg:** Auch `POST /stempeln` liest und schreibt den ganzen Bestand unter der Sperre (`daten.mjs:2764`, `2841`,
  `2914`). Dasselbe gilt für Korrektur, Krankmeldung, Wachbuch und Lohnarten (`daten.mjs:3152–3516`). Das betrifft jedes Image und
  wurde **nicht gemessen**. Der Teilweg erzeugt die Blockade also nicht, er macht große Betriebe nur erst speicherbar.
- **Ab welcher Größe (W122, lokal):** Die Ereignisschleife blockiert 173 ms bei 60 × 12, 366 ms bei 60 × 24, rund 1 s bei 150 × 24 und
  6,1 s bei 400 × 36. Ein Betrieb mit 60 Beschäftigten überschreitet die 200 ms also nach gut einem Jahr Bestand.

## 2. Was Stufe 2 verlangt und wo der Server den ganzen Bestand anfasst
**4.4** fordert bei 400 × 36: Teil-PUT p95 < 1 s (Nr. 3), Haltezeit beim Speichern < 1 s (Nr. 4) und keine Blockade der
Ereignisschleife über 200 ms am Stück (Nr. 5). Die Gleichwertigkeit muss bleiben (Nr. 6, Voll-Weg als Orakel). **2.8/4.5 (WP-48.6):** Es wird nur
gelesen, geprüft, zerlegt und mit Abdruck versehen, was berührt ist, und nichts wird zweimal gelesen. **4.2:** Stufe 2 gilt „vor dem
Freigeben großer Betriebe“.

| Schritt (O(Bestand)) | Datei:Zeile | Anteil laut Profil |
|---|---|---|
| strenges Lesen aller Scherben, Parsen, `zusammenbauen`, `tiefEinfrieren` | `daten.mjs:1957` → `bestand.mjs:382`, `485`, `514` | ≈ 25 % |
| Sicht, virtueller Rumpf | `daten.mjs:1987–1991` | klein |
| unveränderte Scherben (Kennungen aller Monate) | `daten.mjs:2081` → `bestand.mjs:1226` | ≈ 4 % |
| Stempel-Integrität und eigene Ist-Zeit (W78 F4), alle Monate | `daten.mjs:2095–2140` → `stempelintegritaet.mjs:174`, `146` | ≈ 23 % |
| Rechte und Zusammenführen | `daten.mjs:2167` → `rechte.mjs:1791` | < 1 % |
| `stempelSichern` (baut `einstempeln`/`erfassung` aller Monate neu) | `daten.mjs:2319–2321` → `stempelintegritaet.mjs:342` | ≈ 19 % |
| Fachprüfung (ArbZG, Ruhezeit): nur das Umfeld, schon in Häppchen | `daten.mjs:2357` → `schutzdurchsetzung.mjs:325` | ≈ 1 % |
| Gestalt mit `vorher`, ganzer Bestand | `daten.mjs:2489` → `gestalt.mjs:425` | ≈ 9 % |
| `zerlegen` ganz, Abdrücke (unveränderte übernommen), Schreiben | `daten.mjs:2554` → `bestand.mjs:661–662` | ≈ 17 % |
| Antwort: Sicht und Versionen der berührten Segmente | `daten.mjs:2595` | ≈ 3 % |

Zwischen `zusammenbauen` und dem ersten echten I/O in `bestandSchreiben` gibt es kein `await`, das die Ereignisschleife freigibt.
Fast die ganze Laufzeit ist deshalb **ein** Block. Im Profil sind das 1,4 s von 2,0 s bei 150 × 36, bei 400 × 36 laut W122 6,1 s.

**Auf dem Gesamtstand bzw. dem nötigen Umfeld bleiben müssen:**
- **Rechte und Sicht:** Kern mit Personen, Rollen und Bereich (`imBereich`). Der Kern wird immer ganz gelesen.
- **ArbZG und Ruhezeiten:** die geänderten Zellen ± 7 Tage. Bei einer Strukturänderung (Dienstarten, Folge) kommt der Horizont von
  120 Tagen dazu (`schutzdurchsetzung.mjs:83`, `603`). Gelesen werden müssen also auch Nachbarmonate.
- **Revisionskonflikt:** Epoche, Stand, Versionen je Segment und Kernfeld sowie der Hash-Vermerk (`bestand.mjs:791–795`). Das ist
  heute schon segmentweise und bleibt unter der Sperre.
- **Kernprüfungen** (Personalnummer, Standorte, Schrumpfung, Tarif) bleiben ganz. Sie sind klein.

Nur berührte Schlüssel sind fachlich vertretbar bei Stempel-Integrität, Abschluss und Freeze. Bei Gestalt, Löschfrist und
Standort-Stichtag ist das **nicht** trivial (siehe 3C).

## 3. Varianten (PT = Entwicklertage, Schätzung)
| | Inhalt | Aufwand | Wirkung bei 400 × 36 | Fachrisiko | Rückweg zu ALT |
|---|---|---|---|---|---|
| **A Häppchen** | `setImmediate` zwischen den Phasen, dann Schleifen je Person/Monat als Generator (wie die Fachprüfung, `HAEPPCHEN_MS` 15) | 2–4 | Blockade < 200 ms erreichbar (Nr. 5); p95 und Haltezeit bleiben ≈ 8–9 s, eher +5–15 % | keins: dieselben Funktionen, dasselbe Ergebnis; `jetzt` ist eingefroren, Schreiber desselben Raums warten auf die Sperre | kein Datenformat geändert; ALT und `5a1dca7b` lesen alles unverändert |
| **B Worker-Thread** | Lesen, Prüfen, Zerlegen im Worker; Hauptfaden nur Sperre, Schreiben, Protokoll | 4–6 | Nr. 5 erfüllt; p95 und Haltezeit unverändert | gering (derselbe Code), aber `schreibKontext`, Protokollzeilen und Schalter müssen übergeben werden | per Schalter zurück zum heutigen Weg. **Betriebsrisiko:** zweite Kopie des Bestands im Speicher (lokal 2,4 GB RSS bei 400 × 36, VPS kleiner), Absturz und Zeitgrenzen des Workers |
| **C Inkrementell (Stufe 2, Rest 48.6)** | Kern, berührte Scherben und Umfeld lesen (`bestandLesenAuswahlStreng`, `bestand.mjs:1177`); Prüfungen, `zerlegen` und Abdrücke nur berührt; Schreiben über `teileSchreiben` (`bestand.mjs:1062`, im Teilweg ohne Aufrufer) | 5–8 + Prüfnetz 2 = **7–10** | Nr. 3, 4 und 5 voraussichtlich erfüllt (Prototyp 2.8: 0,3–0,7 s bei 150 × 12) | **mittel:** Gestalt prüft Altmonate nicht mehr (alte Verstöße sperren dann nicht mehr); Löschfrist und Standort-Stichtag in `stempelSichern`; Umfeld der Fachprüfung über Monatsgrenzen | eigener Schalter, aus heißt Stufe 1 wie heute. Scherben und Hash-Vermerk bleiben gleich, also ist kein Migrationsschritt nötig; ALT und `5a1dca7b` lesen den Stand weiter |

**Empfehlung:** A sofort, weil es die anderen Betriebe schützt und Priorität hat. Danach C mit dem Voll-Weg als Orakel. Gestalt der
Altmonate und Löschfrist brauchen vorher eine Entscheidung des Betreibers. B nicht: Es kostet Speicher auf dem VPS und verkürzt die
Sperre nicht.

## 4. Sofort ohne Fachrisiko
- **`setImmediate` an 4–5 Phasengrenzen** (nach dem Lesen, vor und nach der Stempelprüfung, vor Gestalt, vor `zerlegen`), ≈ 0,5 PT.
  Die längste Phase hat ≈ 25 % → Blockade bei 400 × 36 von 6,1 s auf **≈ 1,5–2 s** (Schätzung, nicht gemessen). Rund ein Viertel der
  heutigen Wartezeit anderer Betriebe.
- **Häppchen in den Schleifen** von `stempelWiderspruch`, `selbstErfassungWiderspruch`, `stempelSichern`, `pruefeGestalt` und
  `zerlegen`, 1,5–3 PT. Erwartet **< 200 ms** am Stück. Eine Scherbe ist bei 400 × 36 ≈ 3 MB, ihr `JSON.parse` dauert einige zehn
  Millisekunden. Gesamtdauer und Sperre bleiben gleich.
- **Serialisierung bzw. Hash nur einmal: kaum Gewinn.** WP-48.6 übernimmt die Abdrücke unveränderter Scherben schon aus dem Lesen
  (`bestand.mjs:195`), und `unveraenderteScherben` zählt nur Kennungen. Abdruck und Hash machen < 5 % aus, das ganze `zerlegen`
  ≈ 10 %. Mehrfaches `personenAngleichen` und `bestandFuerAntwort` ist im Profil vernachlässigbar.
- **Nicht ohne Risiko:** die Stempelprüfung für Monate überspringen, die mit dem Gespeicherten identisch sind (≈ 40 % weniger).
  Wegen Löschfrist und Stichtag braucht das den Orakel-Test, also gehört es zu C.
- Nachweis danach: `werkzeug/wp48-messung.mjs --abnahme` (Spalte Schleife) und die Gleichwertigkeitsprüfungen (`pruefung:wp48-teilweg`).

## 5. W128: erster Schritt von A umgesetzt (setImmediate an den Phasengrenzen)
- **Sperre:** Die Raumsperre gibt es schon. Sie umfasst im Handler Lesen, Prüfen und Schreiben (`raumsperre.mjs:157`,
  `daten.mjs:1954`); Stempeln (`2775`), Wiederherstellen (`5313`) sowie `bestandSchreiben` und `teileSchreiben` (`bestand.mjs:587`,
  `1071`) reihen sich dort ein. Die Kette hatte schon vorher echte `await`s unter der Sperre. Eine neue Sperre und ein neuer
  Schalter sind deshalb nicht nötig; der Rückweg ist der Code davor, das Datenformat ist unverändert.
- **Code:** `server/lib/nachgeben.mjs`, 7 × `await nachgeben()` in `daten.mjs` (nach dem Lesen, je Betrieb vor Stempel- und
  Ist-Prüfung, vor dem Zusammenführen, nach der Stempelsicherung, vor und nach der Gestalt).
- **Prüfung** `pruefungen/w128-teilput-haeppchen.test.js` (8 Tests, in `pruefung:wp48-teilweg`): Phasengrenzen über einen
  setImmediate-Zähler (vorher rot), gleichzeitige Teil-PUTs bzw. Teil-PUT + Stempel bzw. Voll-PUT + Stempel (beide gespeichert oder
  sauberer 409), dieselbe Folge mit und ohne Freigabe: Antworten und Bestand byte-gleich.
- **Messung lokal** (`wp48-messung --abnahme`, 20 Läufe, gleicher Rechner wie W122, je vorher → nachher):

| Zelle | Schleife max | Teil-PUT p95 | Teil-PUT Median | B max | B Median |
|---|---|---|---|---|---|
| 150 × 36 | 1803 → 725 ms | 2730 → 2667 ms | 2304 → 2275 ms | 2445 → 2508 ms | 194 → 462 ms |
| 400 × 36 | 5641 → 2319 ms | 8395 → 8686 ms | 7687 → 8134 ms | 7550 → 7983 ms | 453 → 527 ms |

  Die längste Blockade sinkt um etwa 60 %. p95 bleibt im Rauschen; das Ziel < 200 ms ist nicht erreicht. **Ehrlich:** Die
  Antwortzeit von B (anderer Betrieb) sinkt **nicht**. Eine Anfrage von B braucht mehrere Runden der Ereignisschleife und wartet
  in jeder Runde auf den nächsten Block von A (bis 2,3 s), insgesamt also etwa die Dauer von A. Das hilft erst mit Häppchen von
  wenigen Millisekunden in den Schleifen (zweiter Schritt von A) oder mit C.

## 6. W131: zweiter Schritt von A (Häppchen in den Schleifen)
- **Code:** Die großen Schleifen sind Schritte-Generatoren (`yield` alle `TAKT` = 32 Einträge). `inHaeppchen` bzw.
  `haeppchenUhr` (`server/lib/nachgeben.mjs`) geben die Ereignisschleife nach dem Zeitbudget `HAEPPCHEN_MS` frei. Betroffen sind:
  - Stempelprüfung `stempelWiderspruch` (samt Sichtfilter), `selbstErfassungWiderspruch` und `stempelSichern`;
  - Gestalt `pruefeGestalt` (Längenprüfung jetzt ohne Rekursion), `kalendertagFehler`, `erfassungPauseFehler`;
  - beim Schreiben `zerlegen`, Abdrücke (SHA-256 stückweise über denselben Text) und `scherbenKennungen`;
  - beim Lesen `zusammensetzen`, Abdruck je Scherbe und Einfrieren;
  - die Versionen der Antwort (`teileVersionen`, `beruehrteVersionen`).

  Die synchronen Funktionen bleiben für alle anderen Aufrufer erhalten und laufen dieselben Schritte ohne Pause. Kein neuer
  Schalter. Rückweg: der Code davor; Datenformat, Abdrücke und Antworten sind unverändert.
- **Budget 1 ms statt 20–50 ms, gemessen:** Eine Anfrage von B braucht viele Runden der Ereignisschleife, denn jede gelesene Datei
  ist eine. Jede Runde wartet auf ein Häppchen von A. Bei 400 × 36 (3 Läufe) lag B max bei 20 ms Budget bei 4537 ms, bei 2 ms bei
  1077 ms und bei 1 ms bei 788 ms. Der Teil-PUT von A wird dabei kaum langsamer, weil B mehr Rechenzeit bekommt.
- **Gleich geblieben:**
  - Die Raumsperre gilt über die ganze Strecke; die Häppchen laufen innerhalb von `unterRaumsperre`.
  - `w128-teilput-haeppchen` ist grün. Die Mocks umhüllen jetzt die Schritte-Fassungen. „Ohne Freigabe“ heißt dort: keine
    Häppchen und kein `nachgeben`. Antworten und Bestand sind byte-gleich, bei gleichzeitigen PUTs und Stempeln gibt es
    keinen stillen Verlust.
  - Neu ist `pruefungen/w131-haeppchen-schleifen.test.js` mit 9 Tests:
    - Gleichwertigkeit gegen die Fassungen vor W131, die in der Prüfung als Referenz abgeschrieben sind, einschließlich
      `__proto__`, Schlüsseln ohne Datum oder mit Trennern, spätem Feld und Tiefen- bzw. Listengrenze der Längenprüfung;
    - Budget 0 bzw. ∞;
    - Ende zu Ende 120 × 24: größte Lücke < 150 ms. Mit dem W128-Stand war sie 252–265 ms (rot), jetzt ≈ 50 ms.
  - `stempel-fachpruefung` sucht im Quelltext jetzt `stempelSichernSchritte(altNachId`; die Reihenfolge wird wie bisher geprüft.
    `wp48-mutanten` (W1, T5) sucht die neuen Aufrufe. Alle 92 Mutanten sind anwendbar.
- **Messung lokal** (`wp48-messung --abnahme`, 20 Läufe, W128 → W131):

| Zelle | Schleife max | Teil-PUT p95 | Teil-PUT Median | B max | B Median |
|---|---|---|---|---|---|
| 150 × 36 | 725 → 41 ms | 2667 → 2250 ms | 2275 → 2058 ms | 2508 → **512 ms** | 462 → 259 ms |
| 400 × 36 | 2319 → 219 ms | 8686 → 7163 ms | 8134 → 7032 ms | 7983 → **818 ms** | 527 → 345 ms |

  B allein: 174 bzw. 162 ms max. Das Ziel „B deutlich unter 1 s“ ist bei 150 × 36 erreicht. Bei 400 × 36 liegt B mit 818 ms
  unter 1 s, aber nicht weit darunter. Die Blockade liegt bei 41 bzw. 219 ms; bei 400 × 36 ist sie also noch knapp über 200 ms.
- **Was synchron bleibt** (gemessen bei 400 × 36, Median):
  - `Object.keys` der großen Sammlungen vor jeder Schleife: `erfassung` und `einstempeln` haben je 287 561 Schlüssel, das dauert
    je 62–66 ms. Zusammen mit der Prüfung zwischen zwei `yield` entstehen die restlichen Lücken von 50–100 ms in Stempelprüfung,
    Gestalt und `stempelSichern`.
  - `JSON.parse` einer Scherbe: höchstens 3,13 MB, 17 ms. Der Kern hat 0,64 MB und braucht 2 ms.
  - `JSON.stringify` beim Schreiben: 11 ms je Scherbe, 1,4 ms für den Kern. Prüfsumme und Umschlag des Journals hängen an der Zahl
    der geschriebenen Scherben; beim Teil-PUT ist es eine.
  - Außerhalb des Teil-PUT, ein eigener nächster Schritt: GET bzw. Voll-PUT stringifizieren den ganzen Bestand (107 MB, ≈ 0,5 s
    je Durchgang, `bytesMerken`, Antwort). Das erste Schreiben eines ganzen Bestands bildet Journal-Prüfsumme und Umschlag am Stück.

## 7. W137: Blockade durch Monatsabschluss, GET und Voll-PUT (nur Analyse)
Stand 05.12.2026, Zweig `w137/abschluss-blockade` von `w136/stempelpfad-a2` (bac6e5f7). Es wurde nichts gebaut, es gibt keinen Code in
`daten.mjs`, und kein Schalter wurde geändert. Gemessen wurde lokal mit Node 24 unter WSL2 und synthetischen Daten (`bestandErzeugen`)
bei 400 × 36 (107 MB). Der Abschluss gilt dem Vormonat 2026-11, das sind 10 offene Vormonate im Jahr. Der Abschluss lief über den echten
Handler in einem eigenen Prozess je Weg. Ein `setImmediate`-Ticker zeichnete die Lücken der Ereignisschleife auf, `--cpu-prof` ordnete
sie Funktionen zu. Die Treiber liegen nur im Scratchpad. Die Zahlen sind ohne Profiler gemessen; die Anteile stammen aus dem Profil.

### 7.1 Wo der Abschluss blockiert (Frage 1)
**Gesamt ohne Last:** Der volle Weg braucht 8,1 s und blockiert die Schleife 4,2–4,3 s am Stück. Stufe a braucht 3,2–3,4 s und
blockiert 1,7–1,9 s am Stück. Unter Stempellast (W136) waren es 3,6 bzw. 1,6 s.

Je Weg gibt es **eine** große Lücke. Alles darin läuft synchron ohne ein einziges `await`:

| Stück | Datei:Zeile | voll | Stufe a |
|---|---|---|---|
| Vorratskopie des Lesecaches: `structuredClone` des ganzen Bestands nach dem ersten strengen Lesen unter der Sperre | `server/lib/bestand.mjs:479` (Aufruf `daten.mjs:3761`) | **1,5–2,2 s** | – (Auswahllesen ohne Cache) |
| Rechnung `rechnenM` → `abschliessen` | `daten.mjs:3765` → `monatsabschluss.mjs:478` | **2,1 s** | **1,2 s** |
| darin: Einfrieren des Ists und Stundenkonto | `isteinfrieren.mjs:428`, Personenschleifen `:447` und `:466`, `kontoBis :581` → `monatFuerKonto :564` → `personMonat :501` (je Person die 10 offenen Vormonate neu) | 1,07 s | 0,85 s |
| darin: `offenePunkte` (`Object.entries` über `einstempeln`/`erfassung`) | `monatsabschluss.mjs:374`, Aufruf `:490` | 0,43 s | 0,08 s |
| darin: `istAbdruck` → `istDesMonats` (filtern aller Schlüssel, `geordnet`, stringify, SHA-256) | `monatsabschluss.mjs:310/319`, Aufruf `:519` | 0,46 s | 0,12 s |
| darin: `selbstfreigabenImMonat` | `monatsabschluss.mjs:419`, Aufruf `:525` | 0,22 s | 0,04 s |
| Teile bilden: `zerlegen` synchron | `abschluss-segmentweise.mjs:113` (Aufruf `daten.mjs:3766`) | – | 0,1 s |
| Auswahl zusammensetzen: `zusammensetzen` synchron | `bestand.mjs:1193` `auswahlLesen` | – | 0,08 s |

Die Werte unter „darin“ wurden einzeln am Mandanten gemessen. „voll“ heißt dort alle 36 Monate, „Stufe a“ nur das Jahr (82 307 statt
279 191 Schlüssel in `erfassung`). Dazu kommen GC-Pausen von 0,1–0,35 s. Das Schreiben ist seit W131 in Häppchen; seine Lücken
liegen bei 40–60 ms.

**Befund über den Abschluss hinaus:** Die Vorratskopie in `bestand.mjs:479` trifft **jeden** Schreibweg, der unter der Sperre
`bestandLesenStreng` ohne `merken: false` aufruft. Das sind der Voll-PUT (`daten.mjs:1962`), alle Monatsabschluss-Aktionen,
Korrektur, Krankmeldung, Wachbuch und Lohnarten (`daten.mjs:3188–5341`) sowie der Stempel ohne Stufe a2. Bei 107 MB kostet sie
jedes Mal 1,5–2,2 s am Stück. Gebraucht wird die Kopie nur, wenn derselbe Vorgang ein zweites Mal liest. Das tun nur Wiederanlauf,
Drei-Wege-Abgleich und Mitwirkende einer laufenden Korrektur (`bestand.mjs:716`, `761`, `792`).

### 7.2 Abschluss in Häppchen (Frage 2)
**Ja, ohne Fachrisiko.** Die Rechnung ist eine reine Funktion über einem Mandanten. Der Mandant wurde unter der Sperre (voller Weg,
Stufe a) bzw. als Schnappschuss mit Stand und Epoche gelesen (Stufe b). Eine Pause zwischen zwei Personen ändert deshalb keine
Eingabe. Bei Stufe b sichert das compare-and-set beim Schreiben ab. `jetzt`, `heute` und `id` werden vor der Rechnung festgelegt.
Die Reihenfolge der Personen bleibt gleich und damit auch die des Dienstverzeichnisses (`ref`) und des Gedächtnisses `merk`.

- **Muster wie in W131:** `abschliessenSchritte` als Generator. Das synchrone `abschliessen = synchron(abschliessenSchritte(…))`
  bleibt für alle anderen Aufrufer, etwa die Vorschau in `monatsabschluss.mjs:1225`, die Lohnexporte und die Tests. Darin:
  - `istEinfrierenSchritte`: `yield` je Person in beiden Schleifen und je Monat in `kontoBis`. Eine Person mit 10 Vormonaten kostet
    etwa 2,7 ms, also ist ein `yield` je Monat nötig, um auf etwa 1 ms zu kommen.
  - `offenePunkteSchritte`, `selbstfreigabenSchritte` und `istDesMonatsSchritte`: `yield` alle `TAKT` Einträge. Iteriert wird über
    `for…in` bzw. die Schlüsselliste statt `Object.entries`, denn `Object.entries` erzeugt 287 000 Paare am Stück.
  - In `abschluss-segmentweise.mjs` `zerlegenSchritte` (gibt es schon) über `inHaeppchen`.
  - In `bestand.mjs` `auswahlLesen` `zusammensetzenSchritte` über `inHaeppchen`.
  - Nach Opus nur noch in `daten.mjs`: `rechnenM` wird `async` (`await inHaeppchen(…)`), drei Aufrufe (`:3739`, `:3765`, `:3775`) und
    `abschlussTeile` mit `await`.
- **Vorratskopie (`bestand.mjs:479`, `:473`):** `structuredClone` wird zu einer Kopie in Häppchen, gleiche Semantik, nur in `bestand.mjs`.
  - Der Prototyp im Scratchpad braucht bei 107 MB 1,0–1,1 s gesamt. Das ist weniger als `structuredClone` mit 1,5–2,2 s. Die
    größte Lücke liegt bei 66 ms (GC). Das Ergebnis ist `isDeepStrictEqual` gleich.
  - Zu beachten: Das Lesen mit `segmente` legt in `info` eine `Map` ab. Die Kopie muss `Map` ebenso abbilden wie `structuredClone`.
  - `wp48-speicherkern` („Lesecache unter der Raumsperre“, 5 Tests: Treffer ohne Plattenzugriff, Kopie unabhängig) bleibt dabei
    unverändert gültig.
  - Die Alternative „Treffer liest neu“ widerspräche Test 1 und wird nicht empfohlen.
- **Kein neuer Schalter.** Ergebnis, Abdruck und Scherben sind byte-gleich, wie bei W131. Rückweg ist der Code davor.
- **Aufwand:** Abschluss 1–1,5 PT, Vorratskopie 0,5 PT, jeweils mit Prüfungen.
- **Erwartung:** Die größte Lücke sinkt beim vollen Weg von 4,2 s und bei Stufe a von 1,8 s auf je etwa 70–120 ms. Was bleibt:
  - `Object.keys`/`for…in`-Start über die großen Sammlungen, bis zu 66 ms;
  - `JSON.parse` einer Scherbe, 17 ms;
  - GC.

  Die Dauer des Abschlusses steigt geschätzt um 5–15 %. Die Raumsperre bleibt gleich lang: Stempel **desselben** Raums warten
  weiter (503 `SPEICHERN_BELEGT`, seit c′ mit Wiederholung). Für sie hilft nur Stufe b, die die Rechnung vor die Sperre zieht.
  Stempel und Anfragen **anderer** Räume im Prozess warten nicht mehr.
- **Prüfweg alt gegen neu:**
  1. Referenz: `abschliessen`, `istEinfrieren` und `offenePunkte` vor W137 werden in der Prüfung abgeschrieben, wie
     `w131-haeppchen-schleifen`. Verglichen wird mit `synchron(…)` und mit `inHaeppchen(…)` bei Budget 0 und ∞, über Ergebnis
     (`isDeepStrictEqual` und `JSON.stringify`-Gleichheit, also samt Schlüsselreihenfolge) und `abdruck`. Die Fälle:
     - Prüffälle mit und ohne `trotzPrueffaellen`;
     - Korrekturrevision mit Differenz, Folgemonate, Mehrarbeit als Zuwachs, Zuschlagsbasis;
     - ohne Eintritt, Selbstfreigaben;
     - abgeschlossene und offene Vormonate, Januar ohne Vormonat.
  2. Ende zu Ende über den Handler bei 120 × 24, voller Weg und Stufe a: Die Scherben auf der Platte sind byte-gleich zur Referenz
     (feste `id`/Zeit über die Testhilfe). Die größte Lücke ist < 150 ms; mit dem heutigen Stand wäre das rot.
  3. Bestehende Suiten bleiben grün: `monatsabschluss*`, `wp16c-abschlusspfad`, `wp48-7-abschluss-segmentweise`, `wp48-speicherkern`, `w128`/`w131`, `w136`, Mutanten.
  4. Messung mit `wp48-messung --abschluss` und `--stempel` bei 150 × 36 und 400 × 36: Schleife max, Halt, Dauer.

### 7.3 GET und Voll-PUT (Frage 3)
**GET** (400 × 36, 3 Läufe): 3,97 s, Antwort 107 MB, Schleife max 558 ms. Es gibt zwei getrennte Blöcke von je 0,5–0,85 s (Profil):
- `bytesMerken` mit `Buffer.byteLength(JSON.stringify(mit.bestand))` in `daten.mjs:242`. Das Ergebnis wird je Stand gemerkt, aber
  nach jedem Speichern ist der Stand neu.
- `antwort` mit `JSON.stringify(daten)` in `daten.mjs:163`, Aufruf `:1805`.

**Voll-PUT:** Bei 400 × 36 antwortet er schon beim Rumpf mit 413 (`RUMPF_MAX` 6 MB, `daten.mjs:182`, `rumpfLesen`) und stringifiziert
nichts. Unter 6 MB Sicht kostet ein Durchgang höchstens etwa 30 ms. Groß wird es nur, wenn der gespeicherte Bestand viel größer ist
als die Sicht:
- Vorratskopie (7.1, `daten.mjs:1962`): Sie wird mit 7.2 behoben.
- Die 409-Antwort mit dem ganzen Bestand (`daten.mjs:2585`): Für sie gilt dasselbe wie für das GET.

**Serialisierung als Strom je Teilbaum:**
- **Strom:** Ein Generator `jsonStuecke(x)` liefert Textstücke, deren Verkettung genau `JSON.stringify(x)` ist. Er teilt bis Tiefe 4
  (Bestand → `mandanten[]` → Feld → Schlüssel) und stringifiziert darunter am Stück. Die Regeln von `JSON.stringify` sind
  nachgebildet: `undefined`, Funktion und Symbol werden im Objekt ausgelassen und im Array zu `null`; `toJSON` wird beachtet.
  Prototyp bei 107 MB: 0,84 s gesamt (sonst 0,48–0,53 s), größte Lücke 57 ms, Text gleich.
  - Bei Tiefe 3 (86 Stücke) blieb eine Lücke von 328 ms. Ein Feld eines Mandanten, etwa `erfassung`, ist dafür zu groß.
  - Eine Teilung je Scherbe passt nicht: Die Antwort ist der zusammengesetzte Bestand, nicht die Scherben.
- **Antwort:** Neu ist `antwortStrom(daten)` als `Response` mit `ReadableStream`, gespeist über `inHaeppchen`. `server.mjs:289–296` reicht
  Web-Ströme schon heute über `Readable.fromWeb` weiter. Die Änderungen:
  - Statt `Content-Length` kommt chunked.
  - Ein Fehler mitten im Strom bricht die Verbindung ab. Der Client sieht dann einen Netzfehler und nie gültiges JSON.
  - Die Daten sind die frisch gebaute Sicht über gelesenen Objekten; eine Änderung während des Stroms ist nicht möglich.
- **Größe:** `bytesMerken` summiert `Buffer.byteLength` der Stücke, ohne den 107-MB-Text zu bauen. Die Größe muss vor der Antwort
  feststehen, weil `bestandGroesse` in der Antwort vor dem Bestand steht.
- **Aufwand:** 1–1,5 PT mit Prüfungen. `daten.mjs` ist an zwei Stellen betroffen (`:242`, `:1805`, dazu `:2585`), also erst nach Opus.
- **Erwartung:** GET Schleife max von 558 ms auf < 100 ms. Die Dauer bleibt gleich oder steigt um bis zu 0,4 s.
- **Prüfweg alt gegen neu:**
  - Eigenschaftsprüfung: Die Verkettung der Stücke ist gleich `JSON.stringify`, die Bytesumme gleich `Buffer.byteLength`. Geprüft
    an synthetischen Beständen (25 × 12, 120 × 24) und an Rändern:
    - `undefined` in Objekt und Array, `toJSON`/`Date`, `NaN`/`-0`/`Infinity`;
    - Umlaute, Ersatzpaare und einzelne Surrogate, `__proto__` als Schlüssel;
    - leere Sammlungen, Tiefe größer als 4.
  - Über den Handler: Der SHA-256 des Antwortrumpfs eines GET ist vor und nach der Änderung gleich, ebenso bei der 409 des Voll-PUT.
  - Die Lesebremse (`lesenGrenze`) bekommt dieselbe Zahl.
  - Playwright `e2e` und ein Durchgang hinter Caddy (chunked, `encode`) lokal.
- **Schalter:** Für die Kopie und den Abschluss empfohlen ohne Schalter (byte-gleich). Für den Strom **mit** Schalter (Vorgabe aus),
  weil sich der Transport ändert (kein `Content-Length`, Abbruch statt 500). Die Entscheidung trifft der Koordinator.

### 7.4 Empfehlung und Reihenfolge (Frage 4)
1. **Vorratskopie in Häppchen** (`bestand.mjs:473/479`, 0,5 PT, kein `daten.mjs`, sofort möglich). Das ist der größte einzelne Block
   (1,5–2,2 s) und trifft jeden vollen Schreibweg unter der Sperre, nicht nur den Abschluss. Der Abschluss auf dem vollen Weg
   blockiert danach noch 2,1 s statt 4,2 s.
2. **Abschluss in Häppchen** (1–1,5 PT). Die Bibliotheken `monatsabschluss.mjs`, `isteinfrieren.mjs`, `abschluss-segmentweise.mjs` und
   `bestand.mjs` (`auswahlLesen`) gehen sofort. Das Einhängen in `daten.mjs` (`rechnenM` async, drei Aufrufe) kommt nach Opus.
   Danach liegen voller Weg und Stufe a bei etwa 0,1 s statt 4,2 bzw. 1,8 s.
3. **GET als Strom und Größe in Häppchen** (1–1,5 PT, `daten.mjs`, nach Opus, mit Schalter). Die Schleife sinkt von 558 ms auf < 100 ms.
   Die 409 des Voll-PUT läuft über denselben Weg.
4. Danach erneut `wp48-messung --stempel` bei 400 × 36 mit Abschluss. Erwartet wird, dass die Blockade mit Abschluss gleich der ohne
   Abschluss ist (etwa 125 ms). Für Stempel im **selben** Raum bleibt die Haltezeit des Abschlusses (Stufe a ≈ 3 s). Diese Wartezeit
   nimmt erst Stufe b (`CENTRIC_ABSCHLUSS_OHNE_SPERRE`) weg; ihre Freigabe ist eine eigene Entscheidung.

### 7.5 W139: Schritte 1 und 2 umgesetzt
Zweig `w139/abschluss-haeppchen` von `w137/abschluss-blockade`. Kein neuer Schalter. Ergebnis, Abdruck und Platte sind dieselben.
Rückweg ist der Code davor. Schritt 3 (GET als Strom) ist noch nicht gebaut.

**Code:**
- `server/lib/nachgeben.mjs`:
  - `tiefKopieSchritte`: tiefe Kopie mit demselben Ergebnis wie `structuredClone`. Eigenes `__proto__`, Lücken, geteilte
    Verweise, Zyklen, Map/Set und Eingefrorenes verhalten sich gleich. Funktionen werfen.
  - `vereinigtSchritte` (wie `{ ...a, ...b }`) und `eigenSetzen`.
- `server/lib/bestand.mjs` `mitLesecache`:
  - Die Vorratskopie und die Kopie beim Treffer laufen über `inHaeppchen(tiefKopieSchritte(…))`.
  - Gemerkt bzw. herausgegeben wird erst die fertige Kopie. Vorher wird geprüft, dass derselbe Eintrag noch gilt (kein Schreiben hat
    geleert) und die Marke der Platte gleich ist; sonst wird frisch gelesen bzw. nichts gemerkt.
  - `auswahlLesen` setzt den Bestand mit `zusammensetzenSchritte` in Häppchen zusammen.
- `server/lib/isteinfrieren.mjs`: `istEinfrierenSchritte`. Ein `yield` je Person in beiden Gängen und je Monat des Kontos
  (`kontoBisSchritte`); die Vereinigung mit dem schon Eingefrorenen läuft in Häppchen.
- `server/lib/monatsabschluss.mjs`:
  - `abschliessenSchritte` mit `offenePunkteSchritte`, `istDesMonatsSchritte`/`istAbdruckSchritte`, `selbstfreigabenSchritte`
    und `ohneMonatSchritte`.
  - Die synchronen Fassungen (`abschliessen`, `istEinfrieren`, `offenePunkte`, …) bleiben für alle anderen Aufrufer.
    Sie laufen dieselben Schritte ohne Pause.
- `server/funktionen/daten.mjs`: `rechnenM` ist async. Das Abschließen rechnet über `inHaeppchen(abschliessenSchritte(…))`,
  und zwar auf allen drei Wegen (voll, Stufe a, Stufe b). Die Raumsperre bzw. der Schnappschuss der Stufe b gilt wie bisher über die
  ganze Strecke.
- Nicht in Häppchen: `abschlussTeile` (Stufe a, `zerlegen` ≈ 0,1 s bei 400 × 36). Die Prüfung `wp48-7` umhüllt die Funktion
  synchron, deshalb bleibt sie es.

**Prüfungen:** `pruefungen/w139-abschluss-haeppchen.test.js` hat 16 Tests und ist in `pruefung:wp48-abschluss` verdrahtet.
- **Kopie:** tief gleich und textgleich zu `structuredClone`, an den Rändern und an einem ganzen Bestand.
- **Lesecache unter der Sperre:**
  - Ein Treffer liest ohne Plattenzugriff und gibt die Schleife frei.
  - Gleichzeitige Leser derselben Sperre bekommen vollständige, voneinander unabhängige Bestände.
  - Ein Schreiben im selben Sperrkontext neben dem Lesen: Gelesen wird ganz alt oder ganz neu, danach gilt der neue Stand.
  - Bewegt sich die Platte, wird nichts gemerkt.
- **Alt gegen neu:** Die Referenz ist eingefroren unter `pruefungen/hilfen/w139-alt/` (`monatsabschluss.mjs`, `isteinfrieren.mjs`
  aus 8784eee5). Verglichen wird ohne Maske, alt gegen neu synchron gegen neu in Häppchen (Budget 0), tief und als Text. Die Fälle:
  - 2026 Monat für Monat;
  - November mit zehn offenen Vormonaten;
  - offene und abgeschlossene Vormonate gemischt;
  - Jahresgrenze Dezember/Januar;
  - Prüffälle, offene Anträge, Selbstklärung, schon abgeschlossen, laufender und ungültiger Monat;
  - Personen ohne Ist, ohne Eintritt, ausgetreten, neu im Jahr;
  - Selbstfreigaben;
  - Korrekturrevision: Freigabe fehlt, Vorschau, freigegeben mit Folgemonaten.

  Dazu kommen die Teile einzeln: Einfrieren, offene Punkte, Abdruck, Selbstfreigaben.
- **Über den Handler** (120 × 24, voll und Stufe a):
  - Gespeichert ist genau die alte Rechnung mit Kennung und Zeit der Antwort.
  - Ein Leser ohne Sperre sieht nie „abgeschlossen“ ohne Eingefrorenes oder umgekehrt.
  - Die größte Lücke ist < 150 ms; vorher war sie 652 bzw. 348 ms, rot.
- **Mutant K9** (`wp48-mutanten`) sucht die neuen Kopierstellen; alle 93 sind anwendbar.

**Messung** (lokal, 400 × 36, alt = 8784eee5 gegen neu, je ein Lauf, Zielwerte unverändert) steht in `wp48-nachweis.md`, Nachtrag W139.

## 8. W141: Woher B max ≈ 1,2 s bei 276 ms Schleifenblockade kommt (nur Messung)
Zweig `w141/rest-blockade` von `w139/abschluss-haeppchen`. Kein Produktcode, kein Schalter geändert (der Lauf mit
Segmentschalter setzt die Variable nur im lokalen Messprozess). Lokal (WSL2, Node 24) mit synthetischen Daten, je ein Lauf.

**Werkzeuge:**
- Die Messskripte liegen außerhalb des Repos. Sie bauen `wp48-messung.mjs --stempel` nach: 400 × 36, 50 Stempel, voller Abschluss
  und Mandant B (eigener Raum, 25 × 12) im Wechsel GET und Teil-PUT.
- Dazu kommen:
  - `PerformanceObserver("gc")`;
  - `eventLoopUtilization`;
  - eine `setImmediate`-Kette, die jede Runde der Ereignisschleife über 2 ms mit Zeitstempel festhält;
  - Hüllen um `fs/promises` und `FileHandle` (open, readFile, sync, rename, …). Sie ordnen jede Plattenoperation über
    `AsyncLocalStorage` der Anfrage von B zu, mit Ziel (Bestand B, Bremse, Sitzung).
- Ein `--cpu-prof` über das unveränderte Messwerkzeug.
- Die Hüllen verfälschen kaum. Ohne sie ist B max 1153 bzw. 1221 ms, mit ihnen 1166 ms.

**Zerlegung der langsamsten B-Anfrage** (Teil-PUT, 1166 ms, ELU 100 % während des Laufs):

| Anteil | ms | % |
|---|---:|---:|
| Warten auf Runden der Schleife, in denen andere Arbeit läuft (74 Runden, längste 50 ms) | 995 | 85 |
| davon GC (innerhalb dieser Runden) | 114 | 10 |
| eigene Plattenwartezeit ohne Überlappung mit diesen Runden (82 Operationen, davon 26 readFile; fsync, Bremse, Sitzung zusammen < 50) | 70 | 6 |
| Rest (eigene Rechnung von B) | ≈ 100 | 9 |
| Raumsperre | 0 | 0 |

**Ausgeschlossen bzw. klein:**
- **Raumsperre:** B schreibt einen eigenen Raum, und zwar nacheinander. Ein Schreib-Halt war nicht aktiv.
- **fsync bzw. Thread-Pool:** Mit `UV_THREADPOOL_SIZE=16` ist B max 1127 ms statt 1166 ms. Der fsync von B liegt bei p50 3 ms.
- **Bremse:** 4 bis 7 Plattenoperationen je Anfrage, zusammen ≤ 40 ms.
- **Eine einzelne Blockade:** Die längste Runde während der langsamsten B-Anfrage dauerte 50 ms. Die größte Blockade des ganzen
  Laufs (≈ 400 ms) fiel nicht in diese Anfrage.

**Kontrollen** (B max / B Median):

| Lauf | B max | B Median |
|---|---:|---:|
| B allein | 157 ms | 57 ms |
| Stempel ohne Abschluss | 824 ms | 330 ms |
| Stempel mit Abschluss | 1166 ms | 333 ms |
| Mit `CENTRIC_STEMPEL_SEGMENTWEISE=true`, nur lokal, mit Hüllen | 800 ms | 160 ms |
| Mit `CENTRIC_STEMPEL_SEGMENTWEISE=true`, nur lokal, ohne Hüllen | 1397 ms | 162 ms |

Mit Segmentschalter waren 100 % der Stempel 200. Das Maximum aus einem einzelnen Lauf streut stark, der Median ist belastbar.

**Ursache: Fairness unter voller CPU-Last, keine Blockade.**
- Die Schleife ist zu 100 % ausgelastet. Jedes `await` von B kostet deshalb eine ganze Runde.
- In einer Runde läuft von jeder wartenden Arbeit ein Häppchen (Budget 1 ms). Dazu kommen Stücke, die nicht unterteilt werden.
  Im Mittel dauert eine Runde ≈ 15 ms.
- Ein Teil-PUT von B braucht ≈ 60 bis 74 Runden, weil `lesen()` in `bestand.mjs` die Scherben **nacheinander** liest (eine Runde je
  Scherbe, auch beim Prüflesen).
- Was die Runden füllt (`--cpu-prof`, Selbstzeit):

  | Posten | Anteil |
  |---|---:|
  | Kopie des Lesecaches (`tiefKopieSchritte`) | 15 % |
  | `JSON.parse` der Scherben in `ablage.umschlagLesen`, je Aufruf ungeteilt, bis 3,5 MB | 13 % |
  | `abdruckStuecke` | 9 % |
  | GC | 8 % |
  | `zusammensetzenSchritte` und `zerlegenSchritte` | 12 % |

- Der Grund ist der volle Stempelweg: Jeder Stempel liest und kopiert den ganzen Bestand von 107 MB. Der Abschluss legt ≈ 340 ms
  auf B max.

**Kleinste ehrliche Abhilfe:**
1. **Scherben eines Lesens gleichzeitig lesen** (`bestand.mjs` `lesen()`: `Promise.all`, begrenzt auf etwa 8). Dann braucht jeder
   Leser statt einer Runde je Scherbe nur wenige Runden. Bei B (12 Scherben, zweimal gelesen) sind das ≈ 20 Runden weniger, also
   etwa −300 ms.
   - Die Reihenfolge im Ergebnis bleibt gleich (Map in der Reihenfolge der Liste). Die Klammer Stand/Journal/Stand bleibt
     unverändert.
   - Aufwand ≈ 0,5 PT mit Test und Messung. Die Gesamtlast sinkt dadurch nicht, sie wird nur gerechter verteilt.
   - Umsetzbar erst nach dem Opus-Urteil zu W139, weil die Änderung in `bestand.mjs` liegt.
2. **Die Last selbst senken:** Mit `CENTRIC_STEMPEL_SEGMENTWEISE` liest ein Stempel nur Kern und Fenster. Der Median von B halbiert
   sich (Vorlage W140), der Aufwand ist schon geleistet.
3. **Erst danach, wenn nötig:** `JSON.parse` großer Scherben und die Lesecache-Kopie in einen Worker auslagern. Das ist mittlerer
   Aufwand (≈ 2 PT) und verlangt ein neues Muster.

## 9. W144: GET als Strom (Schritt 3 aus 7.4)
Zweig `w144/get-strom` von `w141/rest-blockade`. Neuer Schalter `CENTRIC_BESTAND_STROM`, Vorgabe aus, voll registriert (RELEASE-SCHALTER
`schalter-aus`, `haertung-soll.json`, Inventur-Konsole, Handbuchzeile, `.env.example`). Aus: Code wie vorher.

**Code:**
- `server/lib/nachgeben.mjs`:
  - `jsonSchritte(wert, schreibe)`: derselbe Text wie `JSON.stringify`, als Schritte, nach SerializeJSONProperty (toJSON einmal mit
    Schlüssel, umhüllte Werte ausgepackt, undefined/Funktion/Symbol ausgelassen bzw. „null“, Zyklus und BigInt werfen TypeError).
    Kleine schlichte Sammlungen (≤ 64 einfache Werte) setzt `JSON.stringify` selbst. Bekannte Grenze: Ein Getter in so einer
    Sammlung würde zweimal gelesen; Bestandsdaten kommen aus JSON und tragen keine.
  - `jsonBytesSchritte`: Bytezahl wie `Buffer.byteLength(JSON.stringify(…))`, ohne den Text zu bauen.
  - `jsonStrom`: `ReadableStream` mit Stücken von ≈ 64 K Zeichen. Die Uhr für die Freigabe läuft über die Stücke hinweg, weil ein
    sofort weiterlesender Leser `pull` als Mikrotask ruft (ohne das: Lücken um 30 ms). Abbruch des Lesers beendet den Erzeuger.
- `server/funktionen/daten.mjs`, `GET /api/bestand`: mit Schalter `bytesMerkenH` (in Häppchen, nur bei neuem Stand) und
  `antwortStrom` statt `antwort`. Der zweite Durchlauf für die Bytezahl bleibt: Die Lesebremse misst den ganzen Bestand, die
  Antwort trägt die Sicht der Rolle. Der Weg ohne Bestand (`bestand: null`) bleibt `antwort`.
- **Kopfzeilen:** dieselben wie bisher. Auch `antwort()` setzt keine Content-Length; `server.mjs` leitet jeden Rumpf als Strom
  weiter, Node sendet „chunked“. Eine Länge vorab hieße, den Text vorher ganz zu bauen. Kein HTTP-ETag (der Stand steht im Rumpf).
- **Abbruch mitten im Strom:** Der Strom endet mit Fehler, `server.mjs` trennt die Verbindung (`headersSent` → `res.destroy`), es
  fehlt das Ende des Rumpfs. Im Browser verwirft der Dienstarbeiter die Antwort (`blob()` wirft) und liefert, wenn vorhanden, den
  gemerkten Stand mit `x-centric-offline: ja`. Ohne Dienstarbeiter liefert `ruf` `daten: null`; `lies()` wirft jetzt dafür
  „Laden fehlgeschlagen.“ statt eines TypeError (`src/speicher.js`, eine Zeile). Die übrigen GET-Aufrufer prüfen `!daten` schon.

**Prüfungen:** `pruefungen/w144-get-strom.test.js`, 33 Tests, in `pruefung:wp48-teilweg` verdrahtet.
- Text gegen `JSON.stringify` an 22 Fallgruppen, oberster Ebene undefined, Zyklus/BigInt und an einem ganzen Bestand; Bytezahl
  ebenso.
- Schleife: größte Lücke < 30 ms beim Lesen von 13 MB.
- Abbruch: Fehler beim Leser, das Empfangene ist kein gültiges JSON; `cancel` hält den Erzeuger an; Client übernimmt nichts.
- Handler alt gegen neu ohne Maske: Status, alle Kopfzeilen, jedes Byte des Rumpfs und die vermerkte Bytezahl gleich (Leitung mit
  Teilweg, Beschäftigte, leerer Raum). Schalter nur bei genau `true`, mit Gegenprobe.
- Drei Mutanten von Hand (Bytezahl +1, „null“ in Listen weggelassen, keine Freigabe im Strom): alle rot.

**Messung** (lokal, `wp48-messung.mjs --teilput --personen 400 --monate 36`, je ein Lauf, Antwort 107 MB):

| GET, 400 × 36 | Schalter aus | Schalter an |
|---|---:|---:|
| Schleifenblockade max | 532 ms | 82 ms |
| B max | 2860 ms | 1208 ms |
| B Median | 574 ms | 408 ms |
| Dauer des GET (Mittel / max) | 3672 / 3998 ms | 6258 / 9333 ms |

Der GET selbst dauert länger, weil er die Schleife teilt; das Ziel ist die Schleife, nicht die eigene Dauer. Die verbleibenden
82 ms sind nicht zugeordnet (Kandidaten: `personenAngleichen` und `bestandFuerAntwort`, beide synchron).

## 11. W152: Monatsabschluss bekommt unter Stempellast 503
Zweig `w152/abschluss-503` von `acc45/steuerung-archiv`. (Abschnitt 10, W150 „Scherben gleichzeitig lesen“, liegt auf dem
geparkten Zweig `w150/scherben-parallel`: nicht übernommen, weil B max stieg.) Lokal, WSL2, Node 24, synthetisch. Schalter nur im
Messprozess gesetzt.

**1. Wann:** `wp48-messung.mjs --stempel` (50 parallele Stempel, 2 Runden, der Abschluss des Vormonats zugleich mit Runde 1),
je Zelle 2 Läufe. Angegeben sind Abschluss-Status (Dauer in s) und Stempel 200 von 100.

| Zelle | Stempel voll, Abschluss voll | Stufe a | Stufe b | Stempel segmentweise, voll | Stufe a | Stufe b |
|---|---|---|---|---|---|---|
| 150 × 36, Lauf 1 | 200 (18,8) · 13 | **503** (16,3) · 14 | 200 (18,6) · 13 | 200 (7,7) · 100 | 200 (5,8) · 100 | 200 (5,8) · 100 |
| 150 × 36, Lauf 2 | **503** (16,1) · 18 | 200 (16,6) · 16 | 200 (16,6) · 15 | 200 (7,9) · 100 | 200 (6,1) · 100 | 200 (5,9) · 100 |
| 400 × 36, Lauf 1 | 200 (22,9) · 6 | **503** (18,0) · 6 | 200 (20,5) · 6 | 200 (15,5) · 100 | 200 (10,6) · 100 | 200 (10,9) · 100 |
| 400 × 36, Lauf 2 | 200 (24,0) · 6 | **503** (18,3) · 6 | 200 (22,5) · 5 | 200 (16,9) · 100 | 200 (11,8) · 100 | 200 (12,1) · 100 |

- **Stempel auf dem vollen Weg** (`CENTRIC_STEMPEL_SEGMENTWEISE` aus, wie in Produktion): Der Abschluss bekam in 4 von 12
  Läufen 503 `SPEICHERN_BELEGT`, in W150 zusätzlich in 4 von 6 (voller Abschluss). Die Stempel selbst bekamen zu 82–95 % ebenfalls 503 (bekannt seit
  W133).
- In Stufe b trat bisher kein 503 auf. Ausgeschlossen ist es nicht, denn auch Stufe b schreibt unter der Sperre und steht dafür in
  derselben Reihe.
- **Stempel segmentweise:** 0 von 12, alle Stempel 200, Abschluss 6–17 s.

**2. Was die Leitung sieht und was geschrieben ist:**
- Server, `server/funktionen/daten.mjs:5502–5506`: Die Zeitgrenze der Raumsperre ergibt 503 `SPEICHERN_BELEGT` mit
  `retry-after: 5` und dem Text „Es wurde nichts gespeichert. Bitte in einigen Sekunden noch einmal versuchen.“
- `server/lib/raumsperre.mjs:62,187–196`: Nach 15 s Warten in der Reihe gibt die Anfrage auf. Ihre Arbeit läuft dann nie (`if
  (aufgegeben) return`), und die Zeitgrenze gilt nur fürs Warten, nicht für laufende Arbeit.
  - Der gesperrte Weg (`daten.mjs:3776`, voll und Stufe a) liest, rechnet und schreibt erst unter der Sperre.
  - Stufe b (`daten.mjs:3754–3772`) rechnet vorher ohne Sperre und schreibt erst unter der Sperre (`:3764`).
  - Bei 503 ist also **gar nichts** geschrieben, weder halb noch inkonsistent.
  - Das bestätigt der Test `pruefungen/w152-abschluss-503.test.js` für voll, Stufe a und Stufe b: alle Dateien des Raums wörtlich
    gleich, Monat offen, danach Wiederholung mit 200, Revision 1 und genau einem Abschlussereignis.
  - Mutant „aufgegebene Arbeit läuft doch“: rot.
- Client, `src/speicher.js:2064` und `src/app/aktionen/plan.js:204`: Es gibt keine automatische Wiederholung. Bisher erschien der
  allgemeine Server-Text. Dass der Monat offen ist, stand nicht da, und „in einigen Sekunden“ war bei einer Stempelwelle von
  30–40 s zu kurz. Eine Wiederholung durch die Leitung ist sicher.

**3. Ursache:** Die Raumsperre wartet länger als 15 s hinter Stempeln. Auf dem vollen Weg hält jeder Stempel die Sperre etwa
2 s (150 × 36) bzw. 5 s (400 × 36), Median des Abstands erfolgreicher Stempel. In 15 s kommen deshalb nur 3 bis 7 Arbeiten
durch. Steht der Abschluss in der Reihe dahinter, läuft er in die Zeitgrenze.
- Ob er durchkommt, hängt von seiner Stelle in der Reihe ab. Das ist ein Los, keine Eigenschaft des Abschlusswegs.
- Andere Ursachen sind nicht beteiligt: kein Lesefehler, kein Schreib-Halt, kein Journal.
- Mit segmentweisen Stempeln (≈ 0,1 s Halt) verschwindet das Problem ganz.

**4. Varianten:**

| Variante | Aufwand | Risiko | Wirkung |
|---|---|---|---|
| a) Stempel segmentweise (`CENTRIC_STEMPEL_SEGMENTWEISE`, Vorlage W140/W142) | 0 PT Code, Betreiberentscheidung | fachlich geprüft (W140/W142); Schalterwechsel in Produktion | beseitigt die Ursache: 0/12 und alle Stempel 200 |
| b) Abschluss mit Vorrang in der Raumsperre | ≈ 1 PT (Reihe mit Klassen, Tests der Fairness) | mittel, zentrale Stelle; die Stempel hinter dem Abschluss (Halt bis 9 s voll) laufen häufiger in 503 | verschiebt das Los auf die Stempel |
| c) Stufe b als Standard (`CENTRIC_ABSCHLUSS_SEGMENTWEISE` + `_OHNE_SPERRE`) | 0 PT Code, Betreiberentscheidung | geprüft (WP-48.7), Halt kurz | 0/4 gemessen, aber strukturell möglich: das Schreiben steht in derselben Reihe |
| d) Ehrliche Meldung im Client | ≈ 0,2 PT | keines (Server schreibt bei 503 nachweislich nichts) | sagt „nicht abgeschlossen, nichts geändert, in 1–2 Minuten erneut“ |
| e) Automatische Wiederholung im Client (Retry-After, begrenzt) | ≈ 0,3–0,5 PT, in `speicher.js` | gering, aber die Schaltfläche wartet bis zu Minuten; `speicher.js` ist eingefroren | nimmt der Leitung den zweiten Klick ab |

**5. Umgesetzt: d)**, test-first (`pruefungen/w152-abschluss-503.test.js`, Teil Oberfläche zuerst rot).
- In `plan.js` `monatAbschliessen` lautet die Meldung bei `SPEICHERN_BELEGT` jetzt: „Der Monat ist nicht abgeschlossen: Gerade
  wird sehr viel gespeichert (etwa viele Stempel zum Schichtwechsel). Es wurde nichts geändert. Bitte in ein bis zwei Minuten
  noch einmal abschließen.“
- Das gilt auch nach der Rückfrage „trotz Prüffällen“. Andere Fehler bleiben unverändert.
- Kein Server- und kein Schaltercode geändert.
- Empfehlung: a) entscheiden (beseitigt die Ursache für Stempel und Abschluss). b) und e) nicht ohne Not.
