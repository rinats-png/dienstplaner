# WP-48.9 — Teilprofilmessung & Laufzeitschätzung (W13, 2026-12-21)

**LOKALE MESSUNG (Laptop, WSL2, Node 22.23.5, Wegwerfablage, synthetische Daten): kein Produktionsnachweis, nicht auf den VPS übertragbar.**

> **Status `WP48-9-MATRIX`:** **weiter offen** (`BLOCKED` in [work-packages.json](work-packages.json) unverändert).
> Die vollständige 9-Zellen-Matrix × 3 Durchläufe überschreitet die 30-Minuten-Grenze deutlich (geschätzt **~100 min**, siehe §3); außerdem lag die Rechnerlast während der Messung bei `loadavg 2.23–5.14` (kein „ruhiger Rechner“). Es wurde deshalb das repräsentative Diagonalprofil **`60 × 12`, `150 × 24`, `400 × 36`** (je 1 Durchlauf, 20 Teil-PUT-Wiederholungen, B-Takt 1000 ms) über `centric-slot.sh vitest -- node werkzeug/wp48-lastlauf.mjs` gemessen. Temp-Artefakte (`ergebnis.json`) wurden nach Auswertung außerhalb des Repos belassen/gelöscht.

## 1. Rahmen & Werkzeuge

- Werkzeuge geprüft: `werkzeug/wp48-messung.mjs`, `werkzeug/wp48-lastlauf.mjs`, `werkzeug/wp48-gleichwertig.mjs`, `werkzeug/wp48-lastdaten.mjs`.
- Umgebung: Node `22.23.5`, `linux 6.18.58.1-microsoft-standard-WSL2`, `11th Gen Intel(R) Core(TM) i7-11850H @ 2.50GHz`, `14 Kerne`, `47 GB RAM`.
- Parameter: Schema `centric-wp48-last/1`, `SEED = 2654435769` (`0x9e3779b9`), Stichtag-Monat `2026-11`, `--durchlaeufe 1`, `--wiederholungen 20`, `--b-takt 1000`.
- Aufruf je Zelle: `/home/p15/.local/share/centric-vertraulich/antigravity/bin/centric-slot.sh vitest -- node werkzeug/wp48-lastlauf.mjs --aus <tmp> --personen <P> --monate <M> --durchlaeufe 1`.
- Hinweis zu Nr. 1 (`teilPutRumpfKB`): `wp48-messung.mjs` rundet mit `Math.round(bytes / 1024)`; kleine Einzelzellen-Rümpfe (< 512 B) erscheinen deshalb als `0 KB` (`0 B` in `zelleAuswerten`).
- Hinweis zu Nr. 5 (`/gesund`): alle drei Zellen meldeten ausschließlich `warnung` (Bestand > 4,5 MB Frühwarnschwelle, `wp48-fruehwarnung`), nie `kritisch`.
- Hinweis zu Nebenbetrieb B: in Einzellauf-Prozessen summiert sich der Minuten-Zähler der `teile`-Schreibbremse nicht über Zellen hinweg (vgl. [LASTABNAHME-VORMERKUNG.md](LASTABNAHME-VORMERKUNG.md) §2), daher überall `0` Fehler.

## 2. Gemessene Ergebnisse (Diagonale, je 1 Durchlauf)

| Zelle | Bestand MB | `bestandHash` (Präfix) | Real-Zeit | `loadavg` (Start → Ende) | Nr. 2 Voll-PUT / Teil-PUT | Nr. 3 Teil-PUT p95 (Oberfl. / Dauer) | Nr. 4 Halt Voll / a / b ms | Nr. 4 Stempel max ms (50×2) | Nr. 5 Schleife ms (Teil-PUT / Stempel) | Nr. 5 `/gesund` (Stufen; Route / Frisch max ms) | Nr. 6 gleichwertig (Orakel Voll-Weg) | Nr. 7 Vermerk KB / Platte A MB | B-Fehler (Oberfl. / Dauer) | alle Ziele |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `60 × 12` | 5,08 | `677a4a5d42108b5c` | **60,3 s** | 2,23 → 3,46 | 200 (5195 KB) / 200 | **240** / 492 ms | 491 / 243 / 54 | 878 (100×200) | 25 / 24 | `warnung: 19`; 32 / 80 | **ja** (10 Schritte, 5 330 429 B) | 0,9 / 5,19 (Kern 75 KB, Scherbe max 528 KB) | 0 / 0 | **ja** |
| `150 × 24` | 26,37 | `35cc31f807d1cb96` | **157,2 s** | 5,14 → 4,61 | **413** (26 976 KB) / 200 | **2923 ✗** / 1631 ms | 1270 / 646 / 65 | 2811 (100×200) | 111 / 105 | `warnung: 53`; 33 / 284 | **ja** (10 Schritte, 27 648 542 B) | 1,6 / 26,56 (Kern 214 KB, Scherbe max 1312 KB) | 0 / 0 | **nein** |
| `400 × 36` | 107,08 | `b362a9067bab8a23` | **597,8 s** | 3,36 → 3,35 | **413** (109 580 KB) / 200 | **6490 ✗** / 9195 ms | 5451 / 999 / 136 | 11 941 (100×200) | **313 ✗** / 369 | `warnung: 198`; 36 / 530 | **ja** (10 Schritte, 112 277 776 B) | 2,3 / 107,51 (Kern 652 KB, Scherbe max 3520 KB) | 0 / 0 | **nein** |

### Detail-Zeitanteile je Durchlauf

| Zelle | `teilput` (Oberfl.) | `abschluss` (gesamt V / a / b) | `stempel` (50×2 + Abschluss) | `gleichwertig` (Teil / Voll) |
|---|---|---|---|---|
| `60 × 12` | 30,4 s (GET 96 ms, Teil-PUT Median 205 ms, Max 261 ms) | 0,64 / 0,43 / 0,34 s | 1,4 s (Abschluss 608 ms) | 2,6 s / 1,4 s (3× 403 übersprungen) |
| `150 × 24` | 71,6 s (GET 1574 ms, Teil-PUT Median 1483 ms, Max 4181 ms) | 1,31 / 0,69 / 0,66 s | 4,5 s (Abschluss 2018 ms) | 10,8 s / 5,3 s (3× 403 übersprungen) |
| `400 × 36` | 165,3 s (GET 3033 ms, Teil-PUT Median 5878 ms, Max 6742 ms) | 4,14 / 2,05 / 2,05 s | 19,5 s (Abschluss 8028 ms) | 68,5 s / 27,1 s (3× 403 übersprungen) |

### Vergleich gegen Nebenbetrieb B

- `60 × 12`: Oberfläche allein Median 91 ms / max 167 ms, unter A Median 40 ms / max 52 ms; Dauerlast Median 63 ms / max 481 ms.
- `150 × 24`: Oberfläche allein Median 275 ms / max 637 ms, unter A Median 281 ms / max 730 ms; Dauerlast Median 254 ms / max 522 ms.
- `400 × 36`: Oberfläche allein Median 102 ms / max 179 ms, unter A Median 175 ms / max 590 ms; Dauerlast Median 293 ms / max 946 ms.

## 3. Laufzeitschätzung für den Rest der Matrix

Die drei Messpunkte folgen sehr eng dem linearen Modell `t(M) ≈ 33,4 s + 5,26 s/MB × M` je Durchlauf (`M` = Bestand in MB):

- `60 × 12` (5,08 MB): Modell 60,1 s · gemessen **60,3 s**
- `150 × 24` (26,37 MB): Modell 172,1 s · gemessen **157,2 s** (bei höherer Fremdlast `loadavg ~5`)
- `400 × 36` (107,08 MB): Modell 596,6 s · gemessen **597,8 s**

Über alle 9 Zellen (`60/150/400 × 12/24/36`, Summe = 43 920 Personenmonate ≈ 323 MB bei ~7,35 KB/PM):

- **9 Zellen × 1 Durchlauf:** `9 × 33,4 s + 323 × 5,26 s ≈ 2000 s` ≈ **~33 min** (knapp über dem 30-min-Budget).
- **9 Zellen × 3 Durchläufe (Vorgabe `wp48-lastlauf.mjs`):** `3 × 33 min` ≈ **~100 min** (realistisch 1,5–2,5 h inklusive GC-/Lastschwankungen).
- **Rest (die 6 nicht gemessenen Zellen: `60×24`, `60×36`, `150×12`, `150×36`, `400×12`, `400×24`, zusammen ~184 MB):** ≈ **~20 min** für 1 Durchlauf bzw. **~60 min** für 3 Durchläufe (plus die 3 bereits einfach gemessenen Zellen erneut für 3 vollständige Durchläufe).

## 4. Einordnung der offenen Ziele (4.4)

- **Erfüllt in allen 3 Diagonalzellen:** Nr. 1 (Rumpf ≤ 2 KB), Nr. 2 (kein 413 am Teil-PUT; Voll-PUT erwartungsgemäß 413 ab `150 × 24`), Nr. 4 Halt Stufe a/b (< 2 s; `400 × 36`: 999 ms / 136 ms), Nr. 4 Stempel max (< 15 s; `400 × 36`: 11 941 ms, nur 3,1 s Reserve), Nr. 5 `/gesund` (nie kritisch, nur `warnung`), Nr. 6 Gleichwertigkeit (`true`, kanonisch byte-gleich), Nr. 7 Vermerk max (< 10 KB; `400 × 36`: 2,3 KB).
- **Verfehlt:**
  - **Nr. 3 Teil-PUT p95 (< 1 s):** `150 × 24` **2923 ms**, `400 × 36` **6490 ms** (Dauerlast 9195 ms) — bekannter O(Bestand)-Engpass vor Variante C.
  - **Nr. 5 Blockade der Ereignisschleife am Stück (< 200 ms):** `400 × 36` **313 ms** (Teil-PUT) bzw. **369 ms** (Stempel).
- **Nicht geändert:** `docs/acc45/work-packages.json` (`WP-48`, `WP48-9-MATRIX`) und `AUTO`-Blöcke bleiben unverändert, da kein vollständiger 9×3-Matrixlauf bei ruhigem Rechner stattgefunden hat.
