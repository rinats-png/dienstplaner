# WP-48.9 – lokale Messung Teilspeicherung und Abschluss (W122)

Stand 04.12.2026, Zweig `w122/wp48-messung` von `acc45/steuerung-archiv` @ `f9e2bb9a`. Betrifft die Funktionen S2 (Teilspeicherung) und S5 (Abschluss segmentweise bzw. ohne Sperre).
Zielwerte: `WP48-TEILSPEICHERUNG.md`, Abschnitt 4.4. Sie sind unverändert übernommen (`ABNAHME_ZIELE` in `werkzeug/wp48-messung.mjs`).

## Messumgebung, ehrlich benannt
- **Lokal, nicht produktionsnah.** Laptop mit Intel i7-11850H (14 logische Kerne), 48 GB RAM, WSL2 (Kernel 6.18.58.1-microsoft-standard-WSL2), Node v24.23.0.
  Produktion läuft dagegen mit Node 22 im Container auf dem IONOS-VPS, mit anderer Platte und anderen Kernen.
- Kein HTTP-Server und kein Netz: Die Anfragen gehen in-process an den echten Handler (`server/funktionen/daten.mjs`). Ablage ist eine Dateiablage auf einer Wegwerfablage in `/tmp` (WSL2-ext4).
- Daten: synthetischer Betrieb aus `bestandErzeugen` (Gestalt des Demobestands, mit Stempeln und Ist-Zeiten). Keine echten Daten, keine Schalter der Produktion.
- Gleichzeitig läuft Mandant B (25 × 12) im selben Prozess und liest bzw. speichert ständig. So teilen sich zwei Betriebe einen Anfrageprozess.
- Lauf: 2026-12-04, 22:37 bis 22:50 UTC, ohne Parallellauf anderer Tests. Höchster Speicherbedarf 2,4 GB RSS.
  Aufruf: `node --max-old-space-size=6144 werkzeug/wp48-messung.mjs --abnahme --wiederholungen 20`.
- Teil-PUT: 20 Läufe je Zelle, p95 nach Rang; bei 20 Läufen ist das der zweitlangsamste.
  GET und Voll-PUT laufen höchstens dreimal. Grund: Bei 20 Wiederholungen riss bei 400 × 24 die Lesebremse des Produkts (429), was richtig ist. Beide Werte gehören nicht zu 4.4.

## Ergebnis (Millisekunden; Status 200, wo nicht anders genannt)
| Personen × Monate | Bestand MB | Teil-PUT Median / p95 | Schleife max | B max | Voll-PUT | Abschluss HTTP | Halt voll / Stufe a / Stufe b |
|---|---|---|---|---|---|---|---|
| 60 × 12 | 5,1 | 314 / 337 | 173 | 306 | 471 | 547 | 362 / 213 / 41 |
| 60 × 24 | 10,5 | 563 / 593 | 366 | 553 | 413 | 858 | 522 / 299 / 43 |
| 60 × 36 | 16,0 | 774 / 845 | 568 | 813 | 413 | 1133 | 768 / 224 / 45 |
| 150 × 12 | 12,8 | 667 / 714 | 466 | 679 | 413 | 1170 | 864 / 697 / 74 |
| 150 × 24 | 26,4 | 1352 / 1421 | 1029 | 1415 | 413 | 1909 | 1550 / 685 / 86 |
| 150 × 36 | 40,1 | 2711 / 3138 | 1963 | 2812 | 413 | 3095 | 2245 / 701 / 80 |
| 400 × 12 | 34,1 | 2179 / 2487 | 1897 | 2491 | 413 | 3717 | 2985 / 1927 / 210 |
| 400 × 24 | 70,6 | 5055 / 6177 | 4211 | 5325 | 413 | 5834 | 5006 / 1873 / 176 |
| 400 × 36 | 107,1 | 7979 / 8836 | 6073 | 8250 | 413 | 8629 | 7600 / 1927 / 200 |

Spaltenbedeutung:
- „Schleife max“: längste Blockade der Ereignisschleife während der Teil-PUTs.
- „B max“: längste Antwortzeit von Mandant B in dieser Zeit (keine Fehler bei B).
- „Halt“: Zeit unter der Raumsperre beim Abschluss des Vormonats.

## Abnahme 4.4, lokal
| Nr. | Kriterium | Ergebnis |
|---|---|---|
| 1 | Rumpf einer Einteilung ≤ 2 KB | **erfüllt** in allen Zellen (unter 0,5 KB) |
| 2 | nie 413 für Teil-PUT und Abschluss | **erfüllt**. Der Voll-PUT gibt ab 60 × 24 wie erwartet 413. |
| 3 | Teil-PUT, Stufe 2: p95 unter 1 s bei 400 × 36 | **nicht erfüllt**: 8,8 s. Unter 1 s liegen nur die drei 60er-Zellen und 150 × 12. Stufe 1 („≤ heutiger Voll-PUT“) ist nur bei 60 × 12 vergleichbar (337 ms gegen 471 ms), darüber gibt der Voll-PUT 413. |
| 4 | Halt beim Abschluss unter 2 s bei 400 × 36 | **erfüllt** für Stufe a (1,93 s, knapp) und Stufe b (0,2 s). Der volle Weg braucht 7,6 s. Der Lasttest mit 50 parallelen Stempeln wurde **nicht** gemessen. |
| 5 | Blockade der Ereignisschleife unter 200 ms | **nicht erfüllt** ab 60 × 24 (Teil-PUT) und ab 150 × 12 (Abschluss Stufe a und b, rund 0,45–1,8 s). `/gesund` wurde nicht gemessen. |
| 6, 7 | Gleichwertigkeit, Platte | nicht Gegenstand dieser Messung (eigene Tests bzw. nicht gemessen) |

## Was das belegt und was nicht
- **Belegt, lokal:**
  - Der Teilweg nimmt große Betriebe an, wo der Voll-PUT mit 413 scheitert.
  - Der Rumpf ist unabhängig von der Historie.
  - Abschluss Stufe a und b halten die Raumsperre bei 400 × 36 unter 2 s; der volle Weg hält sie fast viermal so lange.
  - Kein Fehler, kein 413 und kein Datenverlust im Lauf; B bekam keine Fehlerantwort.
- **Nicht belegt:**
  - Werte auf dem VPS (Staging, wie WP-48.9 verlangt). Dort können sie deutlich schlechter oder besser liegen.
  - Kriterium 4 mit 50 parallelen Stempeln, `/gesund` und die Plattengrößen (Nr. 7).
- **Befund:**
  - Der Teil-PUT arbeitet serverseitig noch in O(Bestand), also Stufe 1. Bei 400 × 36 blockiert er die Ereignisschleife rund 6 s und hält den anderen Betrieb im selben Prozess bis 8 s auf.
  - Das Ziel aus 4.4 Nr. 3 und 5 verlangt Stufe 2 („vor dem Freigeben großer Betriebe“, Abschnitt 4.2).
  - Für kleine Betriebe (60 × 12 bis 60 × 36, 150 × 12) bleibt der Teil-PUT unter 1 s.

## Folgen für die Kennzahlen
- `funktionen.json` bleibt unverändert. Die Definition von WP-48.9 verlangt ausdrücklich Staging („Matrix über HTTP, Staging, Abnahmekriterien 4.4“, `WP48-TEILSPEICHERUNG.md:457`).
- Die lokalen Werte ersetzen die Staging-Messung nicht. Sie verfehlen zudem 4.4 Nr. 3 und 5 bei großen Betrieben.
- Der Blocker „Messung WP-48.9“ von S2 und S5 bleibt bestehen. Neu ist nur, dass er jetzt beziffert ist.
- Rauchtest: `pruefungen/w122-wp48-messung-rauch.test.js`, eingebunden in `pruefung:wp48-teilweg`. Er prüft die Zielwerte, die Bewertung und einen Lauf 20 × 12 über den Handler.
