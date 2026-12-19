# PERFORMANCE 2027 — Phase 1: Reproduzierbare Benchmarks & Baseline

- **Zeitpunkt:** `2026-12-19T21:50:26.019Z`
- **Seed:** `20270101` (vollständig synthetisch, 0 reale Daten)
- **Umgebung:** Node `v22.23.5`, `linux-x64`, 11th Gen Intel(R) Core(TM) i7-11850H @ 2.50GHz (14 Kerne), 47.05 GiB RAM
- **Generator:** `werkzeug/perf-referenz/betrieb-generator.mjs`
- **Runner:** `werkzeug/perf-referenz/p2027-baseline-runner.mjs`
- **Rohdaten:** `performance-2027/PERFORMANCE-BASELINE.json`

## 1. Kernfunktionen-Matrix (`1` bis `50 000` MA — strikt `gemessen` vs. `extrapoliert`)

| MA | OE | Gen (ms) | `personTag` p50/p95 (ms) | `besetzung` p50 (ms) | `ist/soll` p50 (ms) | `jahresansicht` p50 (ms) | `preise` p50 (ms) | `pruefen` p50/p95/max (ms) | RSS (MB) | Art |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 1 | 3 | 1.417 | 0.003 / 0.013 | 0.001 | 0.004 | 0.015 | 0.014 | 3.245 / 3.976 / 3.976 | 76.56 | gemessen |
| 10 | 3 | 0.416 | 0.004 / 0.018 | 0 | 0.007 | 0.048 | 0.004 | 5.935 / 6.587 / 6.587 | 82.78 | gemessen |
| 25 | 3 | 0.515 | 0.016 / 0.059 | 0 | 0.023 | 0.197 | 0.005 | 9.209 / 10.033 / 10.033 | 87.76 | gemessen |
| 50 | 6 | 0.479 | 0.011 / 0.031 | 0 | 0.028 | 0.065 | 0.002 | 13.039 / 13.365 / 13.365 | 89.68 | gemessen |
| 99 | 6 | 0.72 | 0.021 / 0.051 | 0 | 0.055 | 0.201 | 0.003 | 24.36 / 26.895 / 26.895 | 118.64 | gemessen |
| 100 | 6 | 0.737 | 0.021 / 0.06 | 0 | 0.044 | 0.121 | 0.002 | 26.012 / 27.229 / 27.229 | 120.89 | gemessen |
| 101 | 12 | 0.793 | 0.022 / 0.087 | 0 | 0.065 | 0.055 | 0.002 | 23.348 / 26.087 / 26.087 | 141.62 | gemessen |
| 199 | 12 | 1.457 | 0.041 / 0.152 | 0 | 0.043 | 0.153 | 0.002 | 46.398 / 47.519 / 47.519 | 142.27 | gemessen |
| 200 | 12 | 1.442 | 0.038 / 0.122 | 0 | 0.053 | 0.093 | 0.002 | 58.238 / 60.306 / 60.306 | 141.97 | gemessen |
| 201 | 12 | 1.081 | 0.037 / 0.089 | 0 | 0.049 | 0.098 | 0.002 | 48.472 / 50.354 / 50.354 | 160 | gemessen |
| 499 | 12 | 2.746 | 0.105 / 0.269 | 0 | 0.043 | 0.35 | 0.003 | 133.126 / 191.852 / 191.852 | 197.16 | gemessen |
| 500 | 12 | 2.538 | 0.168 / 0.372 | 0.001 | 0.043 | 0.329 | 0.002 | 119.55 / 144.92 / 144.92 | 212.43 | gemessen |
| 501 | 20 | 2.539 | 0.108 / 0.351 | 0 | 0.038 | 0.149 | 0.002 | 109.165 / 125.055 / 125.055 | 214.68 | gemessen |
| 1000 | 20 | 7.066 | 0.092 / 0.318 | 0 | 0.072 | 0.271 | 0.002 | 242.983 / 247.998 / 247.998 | 218.74 | gemessen |
| 2500 | 20 | 12.048 | 0.108 / 0.225 | 0 | 0.039 | 0.28 | 0.002 | 748.025 / 893.272 / 893.272 | 251.39 | gemessen |
| 5000 | 100 | 24.615 | 0.163 / 0.385 | 0 | 0.087 | 0.27 | 0.002 | 1760.835 / 1760.835 / 1760.835 | 360.13 | gemessen |
| 10000 | 100 | 15.373 | 0.315 / 0.997 | 0.001 | extrap. | extrap. | 0.003 | ~3521.7* | 368.38 | Probe + *extrapoliert* |
| 25000 | 200 | 63.527 | 0.278 / 0.501 | 0 | extrap. | extrap. | 0.002 | ~8804.2* | 359.66 | Probe + *extrapoliert* |
| 50000 | 200 | 66.089 | 0.237 / 0.447 | 0.001 | extrap. | extrap. | 0.002 | ~17608.4* | 345.89 | Probe + *extrapoliert* |

\* *Lineare Extrapolation aus dem real gemessenen `5000`-MA-Lauf — ausdrücklich kein Messwert.*

## 2. Historien-Streaming (`1d` bis `10y`, konstanter RAM-Verbrauch)

| Spanne | Tage | Zeitraum | Stream-Dauer (ms) | Art |
|---|---:|---|---:|---|
| `1d` | 1 | `2026-12-31` – `2026-12-31` | 0.18 | gemessen |
| `1m` | 31 | `2026-12-01` – `2026-12-31` | 0.047 | gemessen |
| `6m` | 183 | `2026-07-02` – `2026-12-31` | 0.175 | gemessen |
| `1y` | 365 | `2026-01-01` – `2026-12-31` | 0.445 | gemessen |
| `3y` | 1096 | `2024-01-01` – `2026-12-31` | 0.653 | gemessen |
| `5y` | 1826 | `2022-01-01` – `2026-12-31` | 1.179 | gemessen |
| `10y` | 3652 | `2017-01-01` – `2026-12-31` | 2.098 | gemessen |

## 3. Alle 12/12 Branchenmodule (verifizierte Referenz aus W66–W71)

| Modul | 500 MA / 31 T (ms) | 5000 MA / 31 T (ms) | RSS 5000 (MB) | SHA-256 (500 MA) | Quelle |
|---|---:|---:|---:|---|---|
| `pflegequal` | 23.473 | 152.877 | 135.72 | `bd21c4022aa3` | `perf-w71-pflegequal-nachher.json` |
| `bereitschaftsdienst` | 31.81 | 219.421 | 166.64 | `29c1bc75f109` | `perf-vergleich-bereitschaft-nachher-2026-12-19.json` |
| `geteilterdienst` | 26.944 | — | — | `d8fc77923456` | `perf-referenz-geteilterdienst-2026-12-19.json` |
| `maschinenqual` | 25.637 | 151.298 | 262.99 | `aecbc18852d7` | `perf-w69-maschinenqual-nachher.json` |
| `anlagen` | 20.668 | 106.886 | 169.98 | `45b3c4c552e1` | `perf-w69-anlagen-nachher.json` |
| `kontimodelle` | 1.854 | 11.572 | 60.57 | `df266a6d9b1f` | `perf-w69-kontimodelle-baseline.json` |
| `bereichsplan` | 19.703 | 332.118 | 154.58 | `ee10e84f4070` | `perf-w69-bereichsplan-nachher.json` |
| `rotation` | 3.326 | 30.963 | 95.47 | `d50d17075677` | `perf-w69-rotation-nachher.json` |
| `posten` | 93.924 | 930.012 | 190.6 | `648c1251a647` | `perf-w69-posten-nachher.json` |
| `wachbuch` | 38.9 | 1020.66 | 107.97 | `77deb757ca49` | `perf-w69-wachbuch-baseline.json` |
| `objektbericht` | 16.923 | 161.758 | 124.88 | `ceb16e2bb422` | `perf-w69-objektbericht-baseline.json` |
| `funktionsdienst` | 91.027 | 1002.252 | 173.71 | `299a3ab64b4d` | `perf-w69-funktionsdienst-nachher.json` |

## 4. Reproduzierbarkeit

```bash
node werkzeug/perf-referenz/betrieb-generator.mjs --ma 500 --standorte 4 --historie 1m
node werkzeug/perf-referenz/p2027-baseline-runner.mjs
```
