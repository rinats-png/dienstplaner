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
