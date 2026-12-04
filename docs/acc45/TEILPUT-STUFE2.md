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
