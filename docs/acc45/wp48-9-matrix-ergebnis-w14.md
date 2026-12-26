# WP-48.9 — Vollständige 9-Zellen-Einzelmatrix (W14, 2026-12-21)

**LOKALE MESSUNG (Laptop, WSL2, Node 22.23.5, Wegwerfablage, synthetische Daten): kein Produktionsnachweis, nicht auf den VPS übertragbar.**

> **Status `WP48-9-MATRIX`:** **9/9 Zellen einmalig gemessen (`3×` Referenz W13 + `6×` neu in W14), Gesamtabnahme aber weiter offen.**
> Diese Dokumentation führt alle 9 realen Messpunkte aus dem außerhalb des Repositorys gespeicherten Messprotokoll `wp48-9-matrix-w14.json` (Schema `centric-wp48-9-matrix-w14/1`, Auftrag `W14-WP48-9-MATRIX`, Basis `bd01b1a1e`) zusammen.
> Es handelt sich um einen **`9×1`-Einzelmesslauf** auf einem nicht ruhigen Entwicklungsrechner (`loadavg 1.42–3.48` in W14, `2.23–5.14` in W13), **nicht** um den `9×3`-Matrixlauf oder einen Langzeitlauf. Der Status von `WP-48` bleibt daher unverändert `IN_PROGRESS` (vgl. §5).

## 1. Rahmen, Parameter & Grenzen der Aussagekraft

- Werkzeuge: `werkzeug/wp48-lastlauf.mjs`, `werkzeug/wp48-messung.mjs`, `werkzeug/wp48-gleichwertig.mjs`, `werkzeug/wp48-lastdaten.mjs` (über `centric-slot.sh vitest`, Pool `vitest`).
- Umgebung: Node `22.23.5`, `linux 6.18.58.1-microsoft-standard-WSL2`, `11th Gen Intel(R) Core(TM) i7-11850H @ 2.50GHz`, `14 Kerne`, `47 GB RAM`.
- Feste Messparameter (alle 9 Zellen):
  - Einzelzellen-Schema: `centric-wp48-last/1`
  - `seed = 2654435769` (`0x9e3779b9`)
  - `laufender_monat = 2026-11`
  - `durchlaeufe = 1`, `wiederholungen = 20`, `b_takt_ms = 1000`, `timeout_je_zelle_s = 480` *(W14; W13 lief ohne dieses Limit)*
- Zeitfenster W14: `2026-12-21T11:58:10+01:00` bis `2026-12-21T12:14:58+01:00` (`abgeschlossen_w13 = 3`, `abgeschlossen_w14_ok = 6`, `abgeschlossen_gesamt = 9/9`, `offene_zellen = []`).
- Laufreihenfolge W14: `60×24 → 150×12 → 60×36 → 400×12 → 150×36 → 400×24`; alle 6 Läufe endeten mit `exit_code = 0` (`status = ok`, `0` Timeouts).
- Referenzwerte W13 (`60×12`, `150×24`, `400×36`): übernommen aus [wp48-9-matrix-ergebnis-w13.md](wp48-9-matrix-ergebnis-w13.md).
- Ehrliche Einschränkungen:
  - **Lastbedingungen:** Lokale WSL2-Messung bei **`loadavg 1.42–3.48`** (1-min-Last Start/Ende in W14; W13: `2.23–5.14`), kein ruhiger Rechner und keine VPS-Referenz.
  - **Stichprobenumfang:** **`9×1` statt `9×3`/Langzeitlauf** — keine Medianbildung oder Streuung über drei Durchläufe, kein Dauerbetriebstest.
  - **Peak-RSS:** nur für die 6 W14-Zellen erhoben (`referenz_w13` enthält keinen RSS-Wert). Die Angabe `peak_rss_mb` entspricht `peak_rss_kb / 1024` (MiB).
  - **Rundung bei Nr. 1 (`teil_put_rumpf_kb`):** `wp48-messung.mjs` rundet mit `Math.round(bytes / 1024)`; kleine Einzelzellen-Rümpfe (`< 512 B`) erscheinen daher als `0 KB` (`0 B` in `roh_auswertung`).
  - **Nebenbetrieb B:** in Einzellauf-Prozessen summiert sich der Minuten-Zähler der `teile`-Schreibbremse nicht über Zellen hinweg (vgl. [LASTABNAHME-VORMERKUNG.md](LASTABNAHME-VORMERKUNG.md) §2), daher überall `0 / 0` Fehler.
  - **Abgrenzung Kriterium `5 Schleife` vs. Stempel-Schleife:** `roh_auswertung.kriterien["5 Schleife"]` prüft in `wp48-lastlauf.mjs` ausschließlich `schleife_teilput_max_ms` gegen `< 200 ms`. Die separat gemessene Stempel-Schleife (`schleife_stempel_max_ms`) überschreitet `200 ms` bereits ab `150×36` (siehe §2 und §4).

## 2. Gesamtmatrix (9/9 Zellen, je 1 Durchlauf)

Alle Werte sind exakt aus `referenz_w13` (W13) und `gemessen_w14` (W14) des Protokolls übernommen.

| Zelle | Quelle | Bestand MB | `bestand_hash` (Präfix) | Dauer `real_s` | Peak-RSS (`kB` / `MB`) | `loadavg` (Start → Ende) | Nr. 2 Voll-PUT / Teil-PUT | Nr. 3 Teil-PUT p95 (Oberfl. / Dauer) | Nr. 4 Halt Voll / a / b ms | Nr. 4 Stempel max ms (50×2) | Nr. 5 Schleife ms (Teil-PUT / Stempel) | Nr. 5 `/gesund` (Stufen; Route / Frisch max ms) | Nr. 6 gleichwertig | Nr. 7 Vermerk KB / Platte A MB | B-Fehler (Oberfl. / Dauer) | `alle_ziele` |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `60 × 12` | W13 | 5,08 | `677a4a5d42108b5c` | 60,3 s | k. A. | 2,23 → 3,46 | 200 (5195 KB) / 200 | **240** / 492 ms | 491 / 243 / 54 | 878 (100×200) | 25 / 24 | `warnung: 19`; 32 / 80 | **ja** | 0,9 / 5,19 | 0 / 0 | **ja** |
| `60 × 24` | W14 | 10,53 | `226a4adf3a194c8f` | 67,6 s | 797 020 / 778,3 | 1,42 → 1,82 | **413** (10 775 KB) / 200 (0 KB) | **386** / 587 ms | 372 / 152 / 38 | 1168 (100×200) | 27 / 33 | `warnung: 26`; 38 / 124 | **ja** | 1,6 / 10,64 | 0 / 0 | **ja** |
| `60 × 36` | W14 | 15,98 | `fffeb8a8834590e0` | 77,64 s | 958 532 / 936,1 | 3,26 → 2,33 | **413** (16 354 KB) / 200 (0 KB) | **728** / 736 ms | 692 / 161 / 39 | 1921 (100×200) | 31 / 26 | `warnung: 39`; 48 / 184 | **ja** | 2,3 / 16,10 | 0 / 0 | **ja** |
| `150 × 12` | W14 | 12,75 | `29083b47bfd69bdc` | 74,59 s | 825 656 / 806,3 | 1,82 → 3,26 | **413** (13 032 KB) / 200 (0 KB) | **595** / 782 ms | 657 / 388 / 56 | 1701 (100×200) | 29 / 43 | `warnung: 31`; 45 / 183 | **ja** | 0,9 / 12,94 | 0 / 0 | **ja** |
| `150 × 24` | W13 | 26,37 | `35cc31f807d1cb96` | 157,2 s | k. A. | 5,14 → 4,61 | **413** (26 976 KB) / 200 | **2923 ✗** / 1631 ms | 1270 / 646 / 65 | 2811 (100×200) | 111 / 105 | `warnung: 53`; 33 / 284 | **ja** | 1,6 / 26,56 | 0 / 0 | **nein** |
| `150 × 36` | W14 | 40,07 | `2a34334e7f0577b1` | 215,92 s | 2 068 188 / 2019,7 | 2,30 → 3,48 | **413** (41 004 KB) / 200 (0 KB) | **2026 ✗** / 3180 ms | 1724 / 393 / 63 | 4491 (100×200) | 110 / **221** | `warnung: 85`; 45 / 283 | **ja** | 2,3 / 40,27 | 0 / 0 | **nein** |
| `400 × 12` | W14 | 34,04 | `be770c5464c8583c` | 192,03 s | 2 040 340 / 1992,5 | 2,33 → 2,30 | **413** (34 789 KB) / 200 (0 KB) | **1918 ✗** / 2391 ms | 1923 / 919 / 137 | 4310 (100×200) | 78 / 114 | `warnung: 73`; 80 / 398 | **ja** | 0,9 / 34,46 | 0 / 0 | **nein** |
| `400 × 24` | W14 | 70,56 | `027f0550387ef99b` | 379,26 s | 2 880 688 / 2813,2 | 3,48 → 2,23 | **413** (72 188 KB) / 200 (0 KB) | **4179 ✗** / 5196 ms | 3558 / 1114 / 150 | 7530 (100×200) | 179 / **250** | `warnung: 123`; 56 / 474 | **ja** | 1,6 / 70,99 | 0 / 0 | **nein** |
| `400 × 36` | W13 | 107,08 | `b362a9067bab8a23` | 597,8 s | k. A. | 3,36 → 3,35 | **413** (109 580 KB) / 200 | **6490 ✗** / 9195 ms | 5451 / 999 / 136 | 11 941 (100×200) | **313 ✗** / **369** | `warnung: 198`; 36 / 530 | **ja** | 2,3 / 107,51 | 0 / 0 | **nein** |

> Hinweis: Die W13-Zelle `150 × 24` lief unter deutlich höherer Fremdlast (`loadavg 5.14 → 4.61`), weshalb `teil_put_p95` Oberfläche (`2923 ms`) höher ausfiel als bei den größeren, aber ruhiger gemessenen W14-Zellen `400 × 12` (`1918 ms`) und `150 × 36` (`2026 ms`).

## 3. Detailwerte der 6 neuen W14-Zellen

### 3.1 Laufzeiten, CPU & Peak-RSS-Quellen

| Zelle | `dauer_s` (`real_s_time`) | `wall_inkl_slot_s` | `slot_warte_s` | `user_s` / `sys_s` | `/usr/bin/time` Max-RSS (kB) | `VmHWM` (kB) | `VmRSS`-Poll (kB) | `loadavg` 1/5/15 (Start → Ende) |
|---|---|---|---|---|---|---|---|---|
| `60 × 24` | 67,60 s | 62,27 s | 0,5 s | 41,97 / 4,45 s | 797 020 | 741 400 | 741 400 | 1,42/0,75/0,59 → 1,82/0,96/0,67 |
| `60 × 36` | 77,64 s | 73,85 s | 0,5 s | 57,86 / 6,19 s | 958 532 | 956 908 | 944 540 | 3,26/1,48/0,87 → 2,33/1,62/0,97 |
| `150 × 12` | 74,59 s | 72,53 s | 0,5 s | 57,06 / 5,39 s | 824 904 | 825 656 | 825 656 | 1,82/0,96/0,67 → 3,26/1,48/0,87 |
| `150 × 36` | 215,92 s | 205,94 s | 0,5 s | 196,25 / 16,26 s | 2 068 188 | 2 068 188 | 2 043 240 | 2,30/1,88/1,18 → 3,48/2,87/1,73 |
| `400 × 12` | 192,03 s | 181,73 s | 0,5 s | 173,06 / 13,48 s | 2 039 432 | 2 040 340 | 2 040 340 | 2,33/1,62/0,97 → 2,30/1,88/1,18 |
| `400 × 24` | 379,26 s | 365,51 s | 0,5 s | 370,14 / 26,78 s | 2 880 688 | 2 880 688 | 2 870 172 | 3,48/2,87/1,73 → 2,23/2,59/1,99 |

- Bei `400 × 24` liegt `user_s + sys_s = 396,92 s` über `real_s = 379,26 s` (parallele GC-/Worker-Threads).
- Summen über alle 9 Einzelzellläufe (`322,46 MB` Bestand gesamt):
  - **W13 (3 Zellen, `138,53 MB`):** `815,3 s` (`~13,6 min`)
  - **W14 (6 Zellen, `183,93 MB`):** `1007,04 s` (`~16,8 min`; `wall_inkl_slot_s` `961,83 s`, Wanduhrzeit inkl. Rahmen `16 min 48 s`)
  - **Alle 9 Zellen (`9×1`):** `1822,34 s` (`~30,4 min`)
- Vergleich gegen das lineare W13-Schätzmodell `t(M) ≈ 33,4 s + 5,26 s/MB × M`:
  - `60 × 24` (10,53 MB): Schätzung `88,8 s` · gemessen **`67,6 s`**
  - `60 × 36` (15,98 MB): Schätzung `117,5 s` · gemessen **`77,6 s`**
  - `150 × 12` (12,75 MB): Schätzung `100,5 s` · gemessen **`74,6 s`**
  - `150 × 36` (40,07 MB): Schätzung `244,2 s` · gemessen **`215,9 s`**
  - `400 × 12` (34,04 MB): Schätzung `212,5 s` · gemessen **`192,0 s`**
  - `400 × 24` (70,56 MB): Schätzung `404,5 s` · gemessen **`379,3 s`**
  - Alle 6 W14-Zellen liefen bei moderaterer Last (`1.42–3.48`) schneller als die 3-Punkt-Schätzung aus W13 (`~20 min` erwartet vs. `16,8 min` gemessen).

### 3.2 Teilphasen, Platte A/B & Nebenbetrieb B (W14)

| Zelle | `teilput` (Oberfl.: Gesamt, GET Med/Max, Teil-PUT Med/Max) | `abschluss` (gesamt V / a / b) | `stempel` (p50 / p95 / max; Abschluss; Dauer) | `gleichwertig` (Größe; Teil / Voll; übersprungen) | Platte A (Dateien / Kern / Scherbe max) · Platte B | Nebenbetrieb B (Oberfl. allein · unter Teil-PUT · Dauerlast unter Teil-PUT) |
|---|---|---|---|---|---|---|
| `60 × 24` | 30,3 s · GET 158/344 ms · Teil-PUT 340/523 ms | 0,48 / 0,27 / 0,25 s | 708 / 1167 / 1168 ms · 813 ms · 1880 ms | 11 043 478 B · 4,0 / 2,2 s · `3× 403` | A: 33 / 87 KB / 528 KB · B: 2,13 MB (21) | allein 91/166 ms · Oberfl. TP 35/47 ms (`n=1`) · Dauer 104/394 ms (`n=4`) |
| `60 × 36` | 31,1 s · GET 211/520 ms · Teil-PUT 578/952 ms | 0,71 / 0,34 / 0,30 s | 1072 / 1920 / 1921 ms · 1348 ms · 2997 ms | 16 756 979 B · 6,2 / 3,1 s · `3× 403` | A: 45 / 99 KB / 527 KB · B: 2,13 MB (23) | allein 90/171 ms · Oberfl. TP 37/55 ms (`n=1`) · Dauer 175/363 ms (`n=4`) |
| `150 × 12` | 31,3 s · GET 186/494 ms · Teil-PUT 513/624 ms | 0,62 / 0,48 / 0,54 s | 877 / 1701 / 1701 ms · 1226 ms · 2582 ms | 13 369 999 B · 5,8 / 2,8 s · `3× 403` | A: 21 / 184 KB / 1322 KB · B: 2,13 MB (21) | allein 108/197 ms · Oberfl. TP 60/62 ms (`n=1`) · Dauer 163/394 ms (`n=4`) |
| `150 × 36` | 68,7 s · GET 1068/2670 ms · Teil-PUT 1769/2088 ms | 2,10 / 0,89 / 0,86 s | 3032 / 4491 / 4491 ms · 3194 ms · 7527 ms | 42 014 084 B · 19,8 / 10,2 s · `3× 403` | A: 45 / 245 KB / 1326 KB · B: 2,13 MB (24) | allein 101/189 ms · Oberfl. TP 390/603 ms (`n=2`) · Dauer 208/650 ms (`n=10`) |
| `400 × 12` | 65,7 s · GET 860/1927 ms · Teil-PUT 1710/1921 ms | 1,61 / 1,28 / 1,38 s | 2346 / 4309 / 4310 ms · 3144 ms · 6661 ms | 35 692 259 B · 18,7 / 7,4 s · `3× 403` | A: 21 / 487 KB / 3528 KB · B: 2,13 MB (24) | allein 87/171 ms · Oberfl. TP 388/507 ms (`n=2`) · Dauer 189/596 ms (`n=9`) |
| `400 × 24` | 121,4 s · GET 2203/4564 ms · Teil-PUT 3819/4441 ms | 3,33 / 1,91 / 2,12 s | 4371 / 7530 / 7530 ms · 5631 ms · 11 905 ms | 73 988 597 B · 41,4 / 15,9 s · `3× 403` | A: 33 / 569 KB / 3545 KB · B: 2,13 MB (25) | allein 94/172 ms · Oberfl. TP 228/425 ms (`n=4`) · Dauer 279/649 ms (`n=18`) |

- Alle 6 W14-Gleichwertigkeitsläufe hatten `schritte = 10`, `erster_unterschied = null` und `geaendert_gegen_start = true` (`hash_teilweg === hash_vollweg`).
- `halt_stufe_a_ms` skaliert sichtbar stärker mit der Personenzahl (`kernKB`) als mit der reinen Gesamtgröße: `60 × 36` (15,98 MB, 99 KB Kern) `161 ms` vs. `150 × 12` (12,75 MB, 184 KB Kern) `388 ms`; analog `150 × 36` (40,07 MB, 245 KB Kern) `393 ms` vs. `400 × 12` (34,04 MB, 487 KB Kern) `919 ms`.

## 4. Einordnung: Erfüllte vs. verfehlte Kriterien (9/9)

- **Bestandene Zellen (`alle_ziele = true`): 4/9** — `60 × 12`, `60 × 24`, `60 × 36`, `150 × 12` (alle `5,08–15,98 MB`).
- **Nicht bestandene Zellen (`alle_ziele = false`): 5/9** — `150 × 24`, `400 × 12`, `150 × 36`, `400 × 24`, `400 × 36` (alle `≥ 26,37 MB`).
- **In allen 9/9 Zellen erfüllt:**
  - **Nr. 1 Rumpf (≤ 2 KB):** `0 KB` (`0 B` gerundet) in allen 9 Zellen.
  - **Nr. 2 kein 413 am Teil-PUT:** durchgängig `200`; der Voll-PUT liefert erwartungsgemäß nur bei `60 × 12` (`5,08 MB`) noch `200`, in allen 8 übrigen Zellen (`≥ 10,53 MB`) `413`.
  - **Nr. 4 Halt Stufe a / b (< 2 s):** Stufe a `152–1114 ms`, Stufe b `38–150 ms`. (Voll-Halt informativ: `372–5451 ms`.)
  - **Nr. 4 Stempel max (< 15 s) & Status:** `878–11 941 ms`, in jeder Zelle `100 × 200` (`stempel_nicht_200 = 0`).
  - **Nr. 5 `/gesund` unter Last:** ausschließlich `warnung` (Frühwarnschwelle), nie `kritisch`; Route max `32–80 ms`, Frisch max `80–530 ms`.
  - **Nr. 6 Gleichwertigkeit (Orakel Voll-Weg):** `true` in 9/9 Zellen (`10` Schritte, `3× 403` übersprungen).
  - **Nr. 7 Vermerk max (< 10 KB):** `0,9–2,3 KB`.
  - **Nebenbetrieb B:** `0 / 0` Fehler in allen 9 Zellen (`fehler_anzahl_gesamt = 0` in den 6 W14-JSON-Einträgen; W13 `b_fehler_oberfl_dauer = [0, 0]`, `0` Timeouts).
- **Verfehlte Kriterien:**
  - **Nr. 3 Teil-PUT p95 (< 1 s):** verfehlt in **5/9** Zellen — in **allen** Zellen ab `150 × 24` / `≥ 26 MB` (bekannter O(Bestand)-Engpass vor Variante C):
    - `150 × 24` (`26,37 MB`): `2923 ms` Oberfl. / `1631 ms` Dauer
    - `400 × 12` (`34,04 MB`): `1918 ms` Oberfl. / `2391 ms` Dauer
    - `150 × 36` (`40,07 MB`): `2026 ms` Oberfl. / `3180 ms` Dauer
    - `400 × 24` (`70,56 MB`): `4179 ms` Oberfl. / `5196 ms` Dauer
    - `400 × 36` (`107,08 MB`): `6490 ms` Oberfl. / `9195 ms` Dauer
  - **Nr. 5 Blockade der Ereignisschleife (< 200 ms):**
    - **Teil-PUT-Schleife** (in `nicht_erfuellte_kriterien` geführt): verfehlt in **1/9** (`400 × 36`: `313 ms`); `400 × 24` liegt mit `179 ms` nur noch knapp unter der Grenze.
    - **Stempel-Schleife** (`schleife_stempel_max_ms`, separat gemessen und **nicht** in `nicht_erfuellte_kriterien` enthalten): **`> 200 ms` ab `150 × 36`**, betroffen sind **3/9** Zellen (`150 × 36`: `221 ms`, `400 × 24`: `250 ms`, `400 × 36`: `369 ms`).
- **Speicherbedarf (W14 Peak-RSS):** Anstieg von `778,3 MB` (`60 × 24`) auf `2813,2 MB` (`400 × 24`); für `400 × 36` liegt aus W13 kein RSS-Wert vor.

## 5. Einordnung in Gesamtstatus (`work-packages.json`, `STATUS.md` & `design.json`)

- In Wave 15 wird in `docs/acc45/work-packages.json` (sowie generiert in `docs/acc45/STATUS.md`) ausschließlich eine sachliche Notiz zum `9×1`-Einzelmesslauf ergänzt; der Status von `WP-48` bleibt unverändert `IN_PROGRESS`, da weiterhin kein `9×3`-Matrixlauf, kein Langzeitlauf bei ruhigem Rechner und keine VPS-Messung vorliegen und die Leistungsziele ab `≥ 26 MB` (Nr. 3) bzw. `≥ 150 × 36` (Stempel-Schleife) und `400 × 36` (Teil-PUT-Schleife) verfehlt sind. `docs/kennzahlen/design.json` wird in Wave 15 ausschließlich für die CR425-Designkennzahlen aktualisiert (nicht für `WP-48`).
