# Vormerkung für die spätere Lastabnahme (Teilspeicherung S2, Abschluss S5, Variante C)

Stand 06.12.2026. Grundlage: lokale Messung W122 (04.12.) und W208 (05.12.), `docs/acc45/wp48-nachweis.md`, `TEILPUT-STUFE2.md`.
Hier steht, was **nicht erreicht** wurde und was bei der Abnahme zu klären ist. Nichts hier ist ein Produktionswert.

## 1. Verfehlte Ziele (lokal, 400 Personen × 36 Monate, Matrix 60/150/400 × 12/24/36)

| Ziel (4.4) | Soll | W122 | W208 | Stand |
|---|---|---|---|---|
| Nr. 3 Teil-PUT p95 | < 1 s | 8,8 s | 7,7 s | **verfehlt** ab 150 × 24 (darunter erfüllt: 60 × 12 bis 60 × 36, 150 × 12). Braucht Stufe 2 = Variante C (F22) |
| Nr. 5 Blockade der Ereignisschleife am Stück | < 200 ms | 6,1 s | **208 ms** (nur 400 × 36, 8 ms darüber) | **knapp verfehlt**; alle anderen Zellen und alle Abschlusswege darunter |
| Nr. 4 Halt beim Abschluss (Stufe a / b) | < 2 s | 1,93 / 0,2 s | 1,49 / 0,17 s | erfüllt (Stufe a knapp bei W122) |
| Nr. 1, 2 | Rumpf ≤ 2 KB, nie 413 | erfüllt | erfüllt | erfüllt |
| Nr. 6, 7 | Gleichwertigkeit, Plattengröße | nicht gemessen | nicht gemessen | **Werkzeug seit W217 vorhanden** (Orakel Voll-Weg, Platte aus dem Stempellauf); Matrixlauf steht aus |

Hinweise zur Einordnung:
- Der Teil-PUT bleibt O(Bestand). Die Häppchen (W128/W131) haben die Blockade am Stück gesenkt, nicht die Laufzeit.
- Anderer Betrieb im selben Prozess wartet höchstens 0,7 s (W122: 8,3 s).
- Der Voll-PUT scheitert ab 60 × 24 erwartungsgemäß mit 413; Vergleich Stufe 1 nur bei 60 × 12 möglich (337 ms Teil-PUT gegen 471 ms Voll-PUT).
- 50 parallele Stempel (Nr. 4), `/gesund` und Plattengrößen (Nr. 7) misst W133; **seit W217** führt `werkzeug/wp48-lastlauf.mjs` alles (je Zelle dreimal, Orakel Voll-Weg für Nr. 6, B getrennt) in `ergebnis.json` und `bericht.md` zusammen.

## 2. Zwei Fehlerantworten des Nebenbetriebs B (W217, 06.12.2026: **belegt**, kein Produktfehler; die Vermutung „Lesebremse“ ist widerlegt)

- **Beobachtung (W208):** Mandant B bekam in 2 von 9 Zellen Fehlerantworten: 60 × 36 (42 im Teil-PUT, 6 im Abschluss), 150 × 24 (18 und 9).
- **Welcher Status (neu erfasst, `--fehler`, `bFehlerStatus`, `bFehlerProben`):** ausschließlich **Teil-PUT 429** (`zu viele Anfragen`, „Bitte in 46 Sekunden erneut versuchen“,
  `wartet` 46). **Kein einziger GET von B** wurde abgewiesen. Das ist die Schreibbremse der Art `teile` (120 je 60 s, Sperre 60 s, je Person), **nicht** die Lesebremse
  (`bestandlesen`/`lesen-raum`, je 300; seit 11.12.2026 zusätzlich `lesen-raum-anteil`, je Person die Hälfte der Raumgrenze, also höchstens 150).
- **Reproduktion:** im Ablauf von W208 (`--abnahme --personen P --wiederholungen 20`, die Zellen eines Personenwerts in einem Prozess nacheinander, B ununterbrochen):
  60 × 36 mit 67 + 7 Fehlern, 150 × 24 mit 20 + 9 (alle Teil-PUT 429). Ein Einzelzellenlauf von 60 × 36 blieb ohne Fehler (wie W208): Die Zähler der Bremse
  überdauern die Zellen im selben Prozess, B heißt in jeder Zelle gleich, die Raten summieren sich in einem Minutenfenster.
- **Gegenprobe (derselbe Ablauf, je Variante):**

| Variante | 60 × 12 / 24 / 36 | 150 × 12 / 24 / 36 |
|---|---|---|
| Bremsen an, B ununterbrochen | 0 / 0 / **74** | 0 / **29** / 0 |
| Lesebremse (`bestandlesen`, `lesen-raum`) aus | 0 / 0 / **110** | nicht gemessen |
| Schreibbremse (`teile`, `schreiben`) aus | 0 / 0 / 0 | 0 / 0 / 0 |
| B auf Oberflächenrate (je 1 s eine Anfrage, 30 Abrufe + 30 Speicherungen je Minute), Bremsen an | 0 / 0 / 0 | 0 / 0 / 0 |

- **Befund:** Die Fehler entstehen, weil das Messwerkzeug B mit weit mehr als 120 Speicherungen je Minute belastet (ununterbrochen im Wechsel GET und Teil-PUT, solange A arbeitet). Die Schreibbremse
  arbeitet wie entworfen. Ohne Schreibbremse oder mit B auf Oberflächenrate treten sie nicht auf; die Lesebremse ändert nichts. **Kein Produktfehler belegt.** Die Latenzen von B sind davon nicht berührt.
- **Beobachtung für die Bewertung (kein Befund):** Eine Oberfläche, die jeden Zwischenschritt einer Bearbeitung einzeln als Teil-PUT sendet, könnte 120 je Minute erreichen; die Oberfläche wartet bei 429 nach `Retry-After`.
  Ob das im Betrieb vorkommt, zeigt nur die Staging-Abnahme.
- Werkzeug: `werkzeug/wp48-messung.mjs --teilput|--abnahme --b-modus dauer|oberflaeche [--b-takt ms] --bremsen an|ohne-lesen|ohne-schreiben|ohne-alle --fehler`
  (die Bremsen werden nur für den Messprozess aus `GRENZEN` genommen und danach wiederhergestellt). Alle Werte lokal (Laptop, WSL2, Node 24), **kein Produktionsnachweis**.

## 3. Einschränkungen der Messungen

- Laptop i7-11850H, WSL2, **Node 24** (Produktion läuft auf Node 22, dort per `nvm use 22` verfügbar), Lastmittel 1,3–2, 2,2 GB RSS.
- Synthetische Daten, lokaler Testserver, jede Zelle einmal; Werte nicht auf den VPS übertragbar.
- Zielwerte unverändert (`ABNAHME_ZIELE`); `funktionen.json` bleibt unverändert, weil WP-48.9 ausdrücklich Staging verlangt.

## 4. Ablauf der Lastabnahme (vor Aktivierung von Variante C, F22)

1. Voraussetzung: E-8 erledigt, Bündel ausgeliefert, W204 ausgeliefert, Prüfnetz und Vergleichsorakel grün.
2. Datenkopie auf dem VPS (kein neuer Dienst, keine Produktionsdaten verändern), Node 22, gleiche Container-Grenzen wie Produktion.
3. Matrix 60/150/400 × 12/24/36 mit `node werkzeug/wp48-lastlauf.mjs --aus <Verzeichnis>` erneut (**jede Zelle dreimal**, Fehlerstatus erfasst, Ergebnis `ergebnis.json` + `bericht.md`); Abschnitt 2 ist geklärt.
4. Zusätzlich: 50 parallele Stempel (Nr. 4), `/gesund` unter Last, Plattengrößen (Nr. 7), Gleichwertigkeit gegen den Voll-Weg als Orakel (Nr. 6).
5. Nebenbetrieb B mit Oberflächenrate und mit Dauerlast getrennt messen.
6. Ergebnis in `wp48-nachweis.md` ergänzen; erst dann den neuen Schalter für Variante C zur Aktivierung vorlegen (Rückweg auf den heutigen Teilweg per Schalter).

## 5. Ehrlicher Stand

- S5 (Abschluss segmentweise): lokal erfüllt, offen nur die Staging-Bestätigung (extern).
- S2 (Teilspeicherung): erfüllt lokal Nr. 1, 2, 4; Nr. 5 knapp verfehlt; Nr. 3 ab 150 × 24 klar verfehlt (Variante C).
- Kleine Betriebe (60 Personen bis 36 Monate, 150 Personen bis 12 Monate) bleiben beim Teil-PUT unter 1 s.
