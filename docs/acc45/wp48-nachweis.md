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

## Nachtrag W133: 50 parallele Stempel, `/gesund`, Platte (05.12.2026)
Zweig `w133/stempel-last` von `w128/teilput-haeppchen` @ `d907ab23`, also mit den Häppchen aus W128/W131. Nur gemessen, kein Produktcode geändert.

**Umgebung:**
- Dieselbe wie oben: i7-11850H, 14 logische Kerne, 48 GB RAM, WSL2, Node v24.23.0, Dateiablage in `/tmp`, in-process über den echten Handler.
- Lauf am 04.12.2026, 23:53 bis 23:57 UTC. Kein Parallellauf anderer Tests. Höchster Speicherbedarf 2,3 GB RSS.
- Nicht der VPS und nicht Node 22. Synthetische Daten, keine Schalter der Produktion.

**Aufbau:**
- Aufruf: `node --max-old-space-size=6144 werkzeug/wp48-messung.mjs --stempel --personen P --monate 36 [--ohne-abschluss] [--parallel 1]`.
- 50 Beschäftigte stempeln gleichzeitig: Runde 1 „start“, Runde 2 „ende“, zusammen 100 Stempel.
- In Runde 1 schließt die Leitung zugleich den Vormonat ab (voller Weg).
- Anders als beim Teil-PUT gilt die **echte Stempelbremse**. Jede Anfrage kommt von einer eigenen Adresse.
- Daneben arbeitet Mandant B (25 × 12): abwechselnd GET und Teil-PUT.
- `/gesund` wird alle 50 ms über `zustand()` abgefragt, abwechselnd wie die Route (mit Zwischenspeicher) und frisch.
- „Platte“ ist die Summe aller Dateien eines Raums in der Ablage (Kern, Scherben, Vermerke) nach dem Lauf.

| Zelle | Stempel 200 / abgewiesen | Stempel p50 / p95 / max | Abstand zweier Stempel (Median / max) | Abschluss | Schleife max | B Median / max (Fehler) | `/gesund` Route / frisch max, Stufe | Platte A (Kern, größte Scherbe, Vermerk) |
|---|---|---|---|---|---|---|---|---|
| 150 × 36 | 18 / **82 × 503 `SPEICHERN_BELEGT`** | 15443 / 15454 / 16187 | 1588 / 2418 | 200 nach 18,7 s | 1389 | 273 / 1845 (0) | 200 / 1339, immer „ok“ | 40,3 MB (245 KB, 1,3 MB, 2,3 KB) |
| 400 × 36 | 8 / **92 × 503 `SPEICHERN_BELEGT`** | 15573 / 15634 / 20198 | 4420 / 5629 | **503 `SPEICHERN_BELEGT`** nach 18,2 s | 2416 | 334 / 2794 (0) | 398 / 2443, immer „ok“ | 107,1 MB (651 KB, 3,2 MB, 2,3 KB) |
| 400 × 36, ohne Abschluss | 6 / 94 × 503 | 15584 / 15735 / 21167 | 5665 / 7221 | – | 2930 | 355 / 3876 (0) | 461 / 2987, „ok“ | 107,1 MB |
| 150 × 36, ein Stempel allein | 2 / 0 | 2055 / – / 2191 | – | – | 749 | 216 / 1258 (0) | 18 / 64 | 40,1 MB |
| 400 × 36, ein Stempel allein | 2 / 0 | 5973 / – / 6030 | – | – | 2324 | 309 / 2870 (0) | 15 / 147 | 107,1 MB |

Zur Einordnung: Mandant B belegt 2,1 MB (Kern 32 KB, größte Scherbe 200 KB).

**Abweisungen:**
- Alle Abweisungen sind 503 `SPEICHERN_BELEGT`. Die Anfrage hat also `SPERRE_ZEITGRENZE_MS` (15 s) an der Raumsperre erreicht, und es wurde nichts gespeichert. Das ist kein Messfehler.
- Kein 429: Die Lastbremse (je Person; je Raum 900/min bis 1000 Personen) greift bei 100 Stempeln nicht.
- Die abgewiesenen Stempel melden sich nach `retry-after: 5` erneut (Oberfläche). Diese Wiederholungen sind hier nicht nachgespielt.

**Bewertung gegen 4.4 (Zielwerte unverändert):**
- **Nr. 4, nicht erfüllt.** Verlangt ist „Haltezeit beim Speichern < 1 s“ und dass im Lasttest mit 50 Stempeln und einem Abschluss keine wartende Anfrage 15 s erreicht.
  - Ein Stempel hält die Raumsperre bei 150 × 36 rund 1,6 s, bei 400 × 36 rund 4,4 bis 5,7 s.
  - Allein dauert ein Stempel 2,1 s bzw. 6,0 s.
  - Darum passen nur etwa 9 bzw. 3 Stempel in die 15 s. Der Rest bekommt 503.
  - Bei 400 × 36 trifft das auch den Abschluss.
- **Nr. 5:**
  - `/gesund` wurde in keiner Zelle „kritisch“. Die Stufe war immer „ok“.
  - Die Route antwortet aus dem Zwischenspeicher in höchstens 0,2 bzw. 0,5 s. Eine frische Prüfung wartet bis 1,3 bzw. 3,0 s; das ist die Blockade der Ereignisschleife.
  - Die Blockade am Stück bleibt **nicht** unter 200 ms: 1,4 s bei 150 × 36, 2,4 bis 2,9 s bei 400 × 36. Ein einzelner Stempel allein blockiert schon 0,75 s bzw. 2,3 s.
- **Anderer Betrieb:** B bekam keine Fehlerantwort, wartete aber bis 1,8 s (150 × 36) bzw. 2,8 bis 3,9 s (400 × 36).
- **Nr. 7 (Platte):**
  - Vermerk höchstens 2,3 KB (Ziel < 10 KB): **erfüllt**.
  - Das Journal eines Teil-PUT wurde hier nicht einzeln gemessen.
  - Die Platte je Raum entspricht dem Bestand (40 bzw. 107 MB). Ein Ziel ist dafür nicht definiert; nur benannt.
- Ziele für die Stempelantwortzeit selbst (p50/p95) und für `/gesund` als Antwortzeit sind in 4.4 nicht definiert; hier nur gemessen.

**Befund:**
- Der Stempelweg (`/api/stempeln`) liest und schreibt unter der Raumsperre den ganzen Bestand (`bestandLesenStreng`, `bestandSchreiben`). Er ist O(Bestand) und nicht über den Teilweg geführt.
- Die Häppchen aus W131 verkürzen die Blockade, nicht die Haltezeit.
- Bei großen Betrieben ist das der Engpass für den Schichtwechsel: 50 Stempel in einer Minute gehen bei 150 × 36 nicht mehr ohne Abweisung durch.
- Wie viele davon die Wiederholung nach 5 s noch rettet, misst dieser Lauf nicht.

**Rauchtest:** `pruefungen/w133-stempel-messung-rauch.test.js` (20 × 12, 10 parallel), eingebunden in `pruefung:wp48-teilweg`.

## Nachtrag W136: Stempeln segmentweise (`CENTRIC_STEMPEL_SEGMENTWEISE`), Schalter aus gegen an (05.12.2026)
Zweig `w136/stempelpfad-a2`. Variante a2 aus `STEMPELPFAD.md`. Umgebung wie W133: Laptop, WSL2, Node 24, in-process, Lauf 00:16 bis 00:18 UTC. Zielwerte unverändert.

50 parallele Stempel × 2 Runden, echte Bremse:

| Zelle | Schalter | Abschluss dabei | Stempel 200 | Stempel p50 / p95 / max | Abstand zweier Stempel (Median) | Schleife max | B max | Abschluss |
|---|---|---|---|---|---|---|---|---|
| 150 × 36 | aus | ja (voll) | 18 % (82 × 503) | 15448 / 15827 / 16558 | 1770 | 1229 | 1426 | 200, 18,5 s |
| 150 × 36 | **an** | ja (voll) | **100 %** | 2406 / 4058 / 4360 | 73 | 1378 | 1724 | 200, 7,4 s |
| 150 × 36 | **an** | nein | **100 %** | 1986 / 3439 / 3614 | 71 | **40** | 328 | – |
| 400 × 36 | aus | ja (voll) | 6 % (94 × 503) | 15534 / 15630 / 16800 | 4989 | 4320 | 5021 | 200, 24,3 s |
| 400 × 36 | **an** | ja (voll) | **100 %** | 3822 / 7271 / 7722 | 95 | 3571 | 4102 | 200, 15,6 s |
| 400 × 36 | **an** | nein | **100 %** | 2759 / 4746 / 4913 | 92 | **125** | 660 | – |
| 400 × 36 | an, dazu `CENTRIC_ABSCHLUSS_SEGMENTWEISE` | ja (Stufe a) | 100 % | 4236 / 7000 / 7442 | 97 | 1640 | 2074 | 200, 10,8 s |

`/gesund` war in allen Läufen „ok“. Die Platte ist mit beiden Wegen gleich groß.

**Bewertung gegen 4.4:**
- **Nr. 4, mit Schalter an erfüllt:**
  - Haltezeit je Stempel rund 0,1 s (Ziel unter 1 s).
  - Kein Stempel erreicht die Sperrzeitgrenze, auch nicht neben dem Abschluss.
  - Die Stempel p95 von 3,4 bis 7,3 s ist Wartezeit in der Reihe der 50, keine Haltezeit.
- **Nr. 5, Blockade:** Ohne Abschluss bleibt sie mit Schalter an unter 200 ms (40 bzw. 125 ms). Mit Abschluss blockiert der Abschluss selbst, auch mit `CENTRIC_ABSCHLUSS_SEGMENTWEISE`: 1,4 s bzw. 1,6 bis 3,6 s. Das ist eine eigene Baustelle (WP-48.7), keine des Stempels.
- **Gleichwertigkeit:** `pruefungen/w136-stempel-segmentweise.test.js` vergleicht voll gegen segmentweise. Gleich sind Status, Antwort, Bestand und jede Datei (Kern, Scherben), über Monats- und Jahresgrenze, für die Nacht am Monatsersten, Ruhezeit, Doppelstempel, Wiederholung, Offline spät und den abgeschlossenen Monat. Rennen Stempel gegen PUT: kein stiller Verlust.

## Nachtrag W139: Monatsabschluss und Lesecache in Häppchen (05.12.2026)
Zweig `w139/abschluss-haeppchen`. Umgebung wie W136: Laptop, WSL2, Node 24, in-process, synthetische Daten, 400 × 36 (107 MB).
„alt“ ist der Stand 8784eee5 (vor W139). Je ein Lauf. Zielwerte unverändert.

`wp48-messung --abschluss` (Abschluss allein):

| Weg | Schleife max alt → neu | Gesamt alt → neu | Halt alt → neu |
|---|---|---|---|
| voll | 4012 → **196** ms | 7566 → 6950 ms | 6733 → 6032 ms |
| Stufe a | 1602 → **136** ms | 3003 → 3118 ms | 2028 → 2007 ms |
| Stufe b | 1537 → **147** ms | 3134 → 3015 ms | 183 → 186 ms |

`wp48-messung --stempel` (50 parallele Stempel × 2 Runden, `CENTRIC_STEMPEL_SEGMENTWEISE=true`, Runde 1 mit Abschluss):

| Abschluss | Stempel 200 alt → neu | Stempel p95 alt → neu | Schleife max alt → neu | B max alt → neu | Abschluss alt → neu |
|---|---|---|---|---|---|
| voll | 100 % → 100 % | 7772 → 7617 ms | 4278 → **276** ms | 4618 → **1227** ms | 17,2 → 18,0 s |
| Stufe a (`CENTRIC_ABSCHLUSS_SEGMENTWEISE`) | 100 % → 100 % | 6951 → 7434 ms | 1684 → **149** ms | 2182 → **801** ms | 10,9 → 11,7 s |

`/gesund` war in allen Läufen „ok“. Die Platte ist alt und neu gleich groß.

**Bewertung gegen 4.4 Nr. 5 (Blockade < 200 ms):**
- Stufe a mit Stempeln: erfüllt (149 ms).
- Abschluss allein: erfüllt auf allen drei Wegen (136–196 ms).
- Voller Weg mit Stempeln: knapp verfehlt (276 ms). Der Rest ist noch nicht zugeordnet. Kandidaten sind `Object.keys` über die großen
  Sammlungen und GC; ein Profil steht aus.
- Der Abschluss wird 0,6–0,8 s langsamer. Er hält die Raumsperre so lange wie vorher: Stempel desselben Raums warten weiter, Stempel
  und Anfragen anderer Räume nicht mehr.

## Nachtrag W208: volle Matrix 4.4 auf dem heutigen Stand (05.12.2026, lokal)
Zweig `w208/wp48-messung` von `acc45/steuerung-archiv` @ `648ce1b4`. Der Stand enthält die Häppchen aus W128/W131/W139. Gegenüber W122 ist
kein Produktcode geändert. **Alle Werte sind lokal**, keine Staging-Bestätigung.

**Umgebung:**
- Laptop mit Intel i7-11850H (14 logische Kerne), 47 GB RAM, WSL2 (Kernel 6.18.58.1-microsoft-standard-WSL2), Node v24.23.0.
- Produktion läuft mit Node 22 im Container auf dem VPS. Ein lokales Node 22 gab es nicht; die Werte stammen aus Node 24.
- In-process gegen den echten Handler, Dateiablage auf einer Wegwerfablage in `/tmp`. Synthetische Daten (`bestandErzeugen`), keine Schalter der Produktion.
- Last: Lastmittel 1,96 beim Start und 1,25 am Ende. Kein Vitest und kein Server in diesem Arbeitsbereich parallel; andere Sitzungen auf dem Rechner liefen.
- Lauf: 21:04 bis 21:15 UTC (11 min 09 s). Höchster Speicherbedarf 2,2 GB RSS.
- Aufruf (einmal): `node --max-old-space-size=6144 werkzeug/wp48-messung.mjs --abnahme --wiederholungen 20`.
- Teil-PUT: 20 Läufe je Zelle, p95 nach Rang. Mandant B (25 × 12) liest und speichert daneben ständig.

| Personen × Monate | Bestand MB | Teil-PUT Median / p95 | Schleife max (Teil-PUT) | B max | Voll-PUT | Abschluss HTTP | Halt voll / Stufe a / Stufe b | Schleife max Abschluss voll / a / b |
|---|---|---|---|---|---|---|---|---|
| 60 × 12 | 5,1 | 304 / 333 | 19 | 249 | 200, 489 | 566 | 289 / 222 / 36 | 18 / 21 / 15 |
| 60 × 24 | 10,5 | 508 / 565 | 21 | 378 | 413 | 855 | 450 / 195 / 35 | 25 / 16 / 15 |
| 60 × 36 | 16,0 | 775 / 870 | 21 | 335 | 413 | 1089 | 637 / 199 / 42 | 24 / 21 / 15 |
| 150 × 12 | 12,8 | 650 / 724 | 22 | 418 | 413 | 1099 | 773 / 590 / 82 | 43 / 45 / 37 |
| 150 × 24 | 26,4 | 1268 / 1442 | 29 | 467 | 413 | 1930 | 1242 / 618 / 67 | 62 / 58 / 39 |
| 150 × 36 | 40,1 | 2176 / 2317 | 40 | 484 | 413 | 2906 | 1717 / 500 / 65 | 61 / 55 / 38 |
| 400 × 12 | 34,1 | 2058 / 2241 | 35 | 575 | 413 | 3477 | 2167 / 1488 / 154 | 124 / 111 / 103 |
| 400 × 24 | 70,6 | 4395 / 4831 | 62 | 630 | 413 | 5224 | 3785 / 1575 / 156 | 132 / 120 / 124 |
| 400 × 36 | 107,1 | 7271 / 7710 | 208 | 677 | 413 | 7532 | 4758 / 1488 / 168 | 162 / 120 / 124 |

Alle Werte in ms. Teil-PUT und Abschluss gaben in allen Zellen 200. Den Voll-PUT gibt es nur bis 6 MB (60 × 12), darüber ist 413 erwartet.

**Bewertung gegen 4.4 (Zielwerte unverändert, `ABNAHME_ZIELE`):**

| Nr. | Kriterium | W122 (400 × 36) | W208 (400 × 36) | Ergebnis |
|---|---|---|---|---|
| 1 | Rumpf einer Einteilung ≤ 2 KB | unter 0,5 KB | unter 0,5 KB | **erfüllt**, alle Zellen |
| 2 | nie 413 für Teil-PUT und Abschluss | erfüllt | erfüllt | **erfüllt**, alle Zellen |
| 3 | Teil-PUT p95 < 1 s | 8836 | 7710 | **nicht erfüllt** ab 150 × 24; erfüllt bis 60 × 36 und bei 150 × 12 |
| 4 | Halt beim Abschluss < 2 s (Stufe a / b) | 1927 / 200 | 1488 / 168 | **erfüllt** (Stufe a mit mehr Abstand); der volle Weg hält 4,8 s |
| 5 | Schleife am Stück < 200 ms | 6073 (Teil-PUT) | 208 (Teil-PUT) | **knapp nicht erfüllt**, nur bei 400 × 36 (8 ms darüber); alle anderen Zellen und alle Abschlusswege darunter |

**Was sich seit W122 geändert hat:**
- Die Blockade der Ereignisschleife ist fast verschwunden: beim Teil-PUT von 6,1 s auf 0,2 s, beim Abschluss von bis zu 4 s auf höchstens 0,16 s. Das ist der Effekt der Häppchen.
- Der andere Betrieb (B) wartet höchstens 0,7 s statt 8,3 s.
- Die Laufzeit des Teil-PUT bleibt dagegen O(Bestand): 7,7 s p95 bei 400 × 36. Der Server arbeitet weiter, er blockiert nur nicht mehr am Stück.
- Nr. 3 verlangt Stufe 2 (`TEILPUT-STUFE2.md`). Ohne sie bleibt S2 für Betriebe ab etwa 150 × 24 über dem Ziel.

**Beobachtung, nicht geklärt:**
- Mandant B bekam in 2 von 9 Zellen Fehlerantworten: 60 × 36 mit 42 im Teil-PUT und 6 im Abschluss, 150 × 24 mit 18 und 9, jeweils über alle Läufe summiert. Den Status hält `--abnahme` nicht fest.
- Ein gezielter Wiederholungslauf von 60 × 36 (`--teilput --wiederholungen 20 --fehler`) war ohne B-Fehler; der Fall ist also nicht reproduziert.
- Wahrscheinlich, aber **nicht belegt**: die Lesebremse des Produkts (`bestandlesen` bzw. `lesen-raum`, je 300 Anfragen in 60 s). B fragt in der Messung ununterbrochen, weit über einer echten Oberfläche; W122 vermerkt dasselbe 429 für GET.
- A hatte keine Fehlerantwort; kein Datenverlust erkennbar.
- Zur Klärung müsste `--abnahme` die Fehler mit Status festhalten (Werkzeug, nicht Produkt). Das ist nicht gemacht, weil kein Produktfehler belegt ist.

**Folgen:**
- S2 und S5 bleiben blockiert, jetzt mit aktuellen Zahlen.
- S5 (Abschluss segmentweise): erfüllt lokal Nr. 4 und Nr. 5. Offen bleibt nur die **Staging-Bestätigung (extern)**.
- S2 (Teilspeicherung): erfüllt lokal Nr. 1, 2 und 4. Nr. 5 verfehlt sie nur knapp bei 400 × 36, Nr. 3 ab 150 × 24 klar (Stufe 2, intern). Dazu fehlt die **Staging-Bestätigung (extern)**.
- `funktionen.json` bleibt unverändert, weil WP-48.9 ausdrücklich Staging verlangt.
- Rauchtest: unverändert `pruefungen/w122-wp48-messung-rauch.test.js` (in `pruefung:wp48-teilweg`), siehe `INTERN-BLOCKIERT.md` Nr. 1.

## Nachtrag 13.12.2026: echter Server, heute / Teilweg / Lesefenster, vor Variante C
Zweig `lokal/lastmessung-1213` auf `6a1b0322`. **Lokal, kein Produktionsnachweis.** Kein Schalter geändert, kein Produktcode geändert.

**Aufbau:** `werkzeug/isoliert.sh -- node werkzeug/wp48-messung.mjs --server --personen P --monate M` (neuer Modus). Je Stand ein eigener
`node server.mjs` mit Node 22.23.5 (im PATH), 4 Kernen (`taskset`), Heap 1024 MB (nachgeprüft: unter 2048 MB cgroup wählt Node 1048 MB, wie im
Container), Dateiablage auf der Platte, HTTP über Loopback, ohne Caddy, TLS und Netz. Synthetischer Betrieb wie oben, Mindestbesetzung 0.
Stände: heute (Schalter aus), Teil (`CENTRIC_TEILSPEICHERUNG`), Fenster (dazu `CENTRIC_BESTAND_FENSTER`). Rechner: i7-11850H, 47 GB, WSL2,
09:14 bis 10:08 Uhr. Last vor und nach jeder Zelle protokolliert (Lastmittel 0,0 bis 2,0 zu Beginn, fremde Prozesse alle 5 s geprüft);
das Fenster fremder Browsertests (09:53 bis 10:00) wurde ausgespart. Je Zelle ein Lauf; Zeiten p50 aus 3 (Lesen, Voll-PUT) bzw. 10 (Teil-PUT).

**Zeiten in ms (Leitung), Antwortgrößen unkomprimiert** (Caddy komprimiert in der Auslieferung; nicht gemessen). Das volle GET ist so groß wie
der Bestand, die Antwort für Beschäftigte 0,16 bis 1,39 MB.

| Zelle | Bestand MB | GET heute / Teil | Fenster: erstes GET (MB) / vollständig | GET Beschäftigte | Voll-PUT | Teil-PUT p50 / p95 | 5 Teil-PUT zugleich (längste) | 20 Stempel zugleich (längster; gespeichert) |
|---|---|---|---|---|---|---|---|---|
| 60 × 12 | 5,08 | 79 / 116 | 103 (0,56) / 272 | 70 | 409 ms (5,08 MB) | 207 / 323 | 997 | 3615; 20 von 20 |
| 60 × 24 | 10,53 | 150 / 205 | 183 (0,57) / 497 | 143 | 413 | 405 / 570 | 2078 | 6889; 20 von 20 |
| 60 × 36 | 15,98 | 233 / 302 | 272 (0,58) / 743 | 197 | 413 | 678 / 886 | 3482 | 10362; 20 von 20 |
| 150 × 12 | 12,75 | 178 / 252 | 242 (1,39) / 644 | 169 | 413 | 541 / 741 | 2596 | 8158; 20 von 20 |
| 150 × 24 | 26,37 | 377 / 562 | 456 (1,41) / 1311 | 320 | 413 | 1068 / 1378 | 5454 | 15672; 19 von 20 |
| 150 × 36 | 40,08 | 571 / 767 | 713 (1,45) / 2115 | 498 | 413 | 1777 / 2155 | 8965 | 15279; 11 von 20 |
| 400 × 12 | 34,05 | 497 / 701 | 615 (3,7) / 1727 | 431 | 413 | 1715 / 2035 | 8513 | 15712; 14 von 20 |
| 400 × 24 | 70,58 | 1092 / 1502 | 1298 (3,79) / 3873 | 975 | 413 | 3806 / 4327 | 15381 (1× 503) | 15215; 6 von 20 |
| 400 × 36 | 107,1 | 1510 / 2105 | 1921 (3,86) / 5514 | 1380 | 413 (nicht gemessen) | 5692 / 6479 | 16806 (2× 503) | 18549; 5 von 20 |

Die Schreibwege sind im Stand Fenster dieselben wie im Stand Teil (bis 400 × 24 gleich gemessen, ±5 %; 400 × 36 dort durch die
Lesebremse nicht gemessen). Stempeln (heutiger Weg,
`CENTRIC_STEMPEL_SEGMENTWEISE` aus und hier nicht gemessen): 503 heißt `SPEICHERN_BELEGT` nach 15 s Wartezeit, nichts gespeichert.

**Spitzenspeicher des Serverprozesses in MB** (VmHWM je Schritt, Leerlauf 120 MB; Grenze des Containers 2048 MB, Heap davon rund 1 GB):

| Zelle | Lesen Leitung | Teil-PUT | 5 Abrufe zugleich | 10 Abrufe zugleich | 3 Leitungsansichten zugleich |
|---|---|---|---|---|---|
| 60 × 12 | 162 | 214 | 274 | 308 | 521 |
| 60 × 24 | 196 | 241 | 306 | 417 | 871 |
| 60 × 36 | 215 | 252 | 394 | 516 | 1059 |
| 150 × 12 | 248 | 250 | 410 | 479 | 986 |
| 150 × 24 | 270 | 295 | 557 | 814 | 458 |
| 150 × 36 | 333 | 385 | 688 | 1036 | 576 |
| 400 × 12 | 308 | 344 | 615 | 930 | 522 |
| 400 × 24 | 443 | 545 | 1027 | 1211 | 851 |
| 400 × 36 | 566 | 680 | 1208 | – | 1147 |

Höhere Stufen gleichzeitiger Abrufe sind hier nicht ausgewiesen (lokale Unterlagen). Die Lesebremse (429) griff in den Stufen mit vielen
Abrufen wie entworfen.

**Bewertung für Variante C (4.4, `VARIANTE-C-PLAN.md` §7):**
- **Nr. 3 (Teil-PUT p95 < 1 s): verfehlt ab 150 × 24**, erfüllt bis 60 × 36 und 150 × 12. Gleiches Bild wie W208. **Nach den Bedingungen ist
  Variante C (oder eine Begrenzung des Betriebsumfangs auf höchstens diese Größen) nötig;** F22 führt sie ohnehin als verbindlich.
- Raumsperre: fünf gleichzeitige Teil-PUTs brauchen zusammen bis 16,8 s; über 15 s kommt 503.
- **Variante C ändert nur den Teil-PUT.** Lesen (GET, auch mit Fenster: der Server liest je Abruf den ganzen Bestand), Spitzenspeicher beim
  Lesen und Stempeln bleiben. Das Fenster verkleinert die erste Antwort (0,6 bis 3,86 MB), das vollständige Nachladen bleibt so groß wie das
  volle GET und dauert etwas länger. Für Stempeln gibt es `CENTRIC_STEMPEL_SEGMENTWEISE` (W136), für das Lesen noch nichts Gebautes.
- Nicht erneut gemessen: Nr. 4 Haltezeit Abschluss und Nr. 5 wie in W208 (dort `--abnahme`, in-process); Nr. 6, 7.

**Produktionshardware (Einschätzung, nicht gemessen):** VPS mit 4 zugeteilten vCPU und 2048 MB. Der Server rechnet im Wesentlichen auf einem
Faden, also zählt die Leistung je Kern; die eines VPS liegt erfahrungsgemäß unter diesem Laptop, dazu schwankt die Platte (fsync). Zeiten eher
höher, die Größen, ab denen Ziele verfehlt werden, eher kleiner. Der Speicherbedarf hängt am Bestand, nicht am Rechner; langsamere Kerne halten
Anfragen länger offen, sie überlappen dann häufiger. Die Messung nach VARC-1 auf der Zielmaschine bleibt nötig.
