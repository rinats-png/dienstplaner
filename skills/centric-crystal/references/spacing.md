# Abstände, Radien & Schatten (`spacing.md`)

## 4-px-Abstandsraster (`V4_ABSTAND`, `src/v4/tokens.js:177`)

| Stufe | CSS-Variable | Basiswert | `.dicht` (`V4_MODI.dicht`) |
|---|---|---|---|
| `0` | `--v4-abstand-0` | `0px` | `0px` |
| `1` | `--v4-abstand-1` | `4px` | `4px` |
| `2` | `--v4-abstand-2` | `8px` | `8px` |
| `3` | `--v4-abstand-3` | `12px` | `10px` |
| `4` | `--v4-abstand-4` | `16px` | `12px` |
| `5` | `--v4-abstand-5` | `24px` | `16px` |
| `6` | `--v4-abstand-6` | `32px` | `24px` |
| `7` | `--v4-abstand-7` | `48px` | `32px` |
| `8` | `--v4-abstand-8` | `64px` | `64px` |

## App-Layout- & Dichte-Variablen (`src/App.jsx:383-395`)

| Variable | Basis | `.sw-root.dicht` |
|---|---|---|
| `--zeile` | `48px` | `36px` |
| `--pad-y` | `14px` | `8px` |
| `--pad-x` | `20px` | `14px` |
| `--luft` | `32px` | `20px` |
| `--block` | `48px` | `26px` |
| `--schrift` | `14.5px` | `13.5px` |
| `--sidebar-breite` | `252px` (zugeklappt `72px`) | `252px` (`72px`) |
| `--kopf-hoehe` | `64px` | `64px` |
| `--unter-hoehe` | `48px` | `48px` |

- **Zielgröße (`--v4-ziel`):** Basis `44px`, `.dicht` `36px` (Touch-Minimum im dichten Raster `>= 24px` nach WCAG 2.5.8).
- **Kartenkörper (`.c15-kartenkoerper`):** `padding: var(--pad-y, 18px) var(--pad-x, 24px); display: grid; gap: 12px`.

## Radien-System (`V4_RADIEN`, `V4_RADIUS_KACHEL`, `V4_RADIUS_MIKRO`)

- `--v4-r-mikro`: `4px` (`V4_RADIUS_MIKRO`) — kleine Quadrate (`14–17px`), Legenden, Ladebalken.
- `--v4-r-klein`: `8px` — Planzellen (`.planzelle`), `.leerzelle`, `.schicht`, Spezialeingaben.
- `--v4-r-mittel`: `12px` (`--c15-radius-klein: 12px`) — Eingaben (`.inp`, `.sel`), `.slink`, `.symbolfeld`, `.toast`, `.v4-hinweis`.
- `--v4-r-gross`: `18px` — Dialogblätter (`.v4-dialog`, `.blatt`), Menüs (`.menue`).
- `--v4-r-kachel`: `24px` (`V4_RADIUS_KACHEL`, `--c15-radius`) — Kacheln/Karten (`.karte`, `.karte-still`, `.v4-karte`, `.c15f-karte`) & `.seitenleiste`.
- `--v4-r-pille`: `999px` — Buttons, Pillen, `.seg`, `.m-tabs`, `.tabbar`, `.schalter`.
- **Squircle (`@supports (corner-shape: squircle)`):** Auf `.c15-glas`, `.c15-knopf`, `.c15-squircle`, `.karte`, `.blatt`, `.toast`, `.btn-primary`, `.c15f-karte` mit regulärem `border-radius` als Rückfall.
- **Konzentrische Radien (`advisory`):** Bei neu geschachtelten Containern nach Möglichkeit `outerRadius = innerRadius + padding` einhalten, sofern die V4-Radiusskala passt (kein Aufbrechen bestehender Crystal-Kacheln!).

## Schatten-Ebenen (`V4_SCHATTEN`, `tokens.js:120-129`, `V4_CRYSTAL`)

- **`hell`:** `karte` (E2) `0 1px 2px rgba(60,28,12,.05), 0 8px 22px rgba(60,28,12,.07)`; `hoch` (E3) `0 4px 12px -2px rgba(60,28,12,.10), 0 16px 32px -12px rgba(60,28,12,.15)`; `blatt` (E5) `0 20px 48px rgba(49,26,22,.22)`; `toast` (E6) `0 12px 32px rgba(49,26,22,.30)`; `regler` `0 1px 2px rgba(0,0,0,.2)`; `schublade` `0 0 40px rgba(0,0,0,.3)`.
- **`dunkel`:** `karte` `0 0 0 1px rgba(255,255,255,.05)`; `hoch` `0 1px 2px rgba(0,0,0,.30)`; `blatt` `0 20px 48px rgba(0,0,0,.55)`; `toast` `0 12px 32px rgba(0,0,0,.5)`; `regler`/`schublade` wie `hell`.
- **Crystal-Schatten:** `box-shadow: var(--c15-kante), var(--c15-tiefe)`.
- **Verboten:** `text-shadow` und `filter: drop-shadow(...)` in `src/crystal15/crystal.css` (`pruefungen/crystal15-designsystem.test.js`); neue rohe `box-shadow`-Literale außerhalb der Tokens (`CC-A03`).
