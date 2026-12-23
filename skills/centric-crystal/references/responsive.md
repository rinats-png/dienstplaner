# Responsive Verhalten & Viewport-Matrix (`responsive.md`)

## Normative Breakpoints (`src/v4/tokens.js:190`, `src/ui/geraete.js:23`)

- **`V4_BREAKPOINTS` (`--v4-bp-*`):** `s: 360px`, `m: 430px`, `tablet: 768px`, `desktop: 1024px`, `breit: 1440px`.
- **`UMBRUCH` (`geraete.js`):** `telefon: 560`, `schmal: 820`, `seitenleiste: 1024`.
- **Weitere aktive CSS-Umbruchpunkte im Bestand:** `359px`, `419/420px`, `480px`, `520px`, `599/600px`, `640px`, `720px`, `760px`, `820/821px`, `833/834px`, `900px`, `1024/1025px`, `1100px`, `1180/1181px`, `1199px`, `1800px`, `2200px`.

## Testbreiten-Matrix (`320px` bis `2560px+`)

- **Smartphone Hochformat:** `320×568` (`<= 359px`, Reflow WCAG 1.4.10), `360×740`, `390×844`, `430×932`.
- **Smartphone / Kleinst-Landscape (`@media (max-height: 500px) and (orientation: landscape)`):** `568×320`, `740×360`, `844×390`, `915×412`, `932×430`, `1060×448`, `1080×450`.
- **Tablet:** `768×1024`, `834×...`, `1024×768` (Portrait & Landscape).
- **Desktop / Breitbild:** `1280×720`, `1366×768`, `1440×900`, `1536×864`, `1920×1080`, `2560×1440` (inkl. kompakte Planansichten bis `2480px` ab `2200px`).

## Kernregeln je Geräteklasse

- **Desktop (`>= 1025px`):** Seitenleiste `252px`/`72px`, 12-Spalten-Bento `.st-bento` (`<= 1180px` 1-spaltig), zweispaltige Arbeitsraster stapeln bei `<= 1100px` / `<= 900px`. Niedrige Desktop-Höhe (`<= 780px`): Scrollcontainer `calc(100dvh - 200px)`.
- **Smartphone (`<= 640px` / `<= 560px` / `<= 420px` / `<= 359px`):**
  - `<= 640px`: `52px`-Kopf (`44×44px` Icon-Knöpfe), Startseite ordnet `st-gruss` -> `st-bento` -> `st-aktionen` (`2×2`).
  - `<= 560px`: `44px` Mindesthöhe für `.planzelle`, `.inp`, `.sel`, `input[type="file"]`; `16px` Eingabeschrift; Blatt-Radius `--v4-r-mittel` (`12px`).
  - `<= 480px`: `table.raster-stapel` stapelt Tabellenzeilen zu Karten mit `data-label`.
  - `< 420px`: Kombimarke wechselt auf reines Icon; `.tourleiste .tour-titel` ausgeblendet.
  - `<= 359px`: Kopfleiste `50px`, Icon-Knöpfe `40×40px`, `.st-bes` einspaltig.
- **Landscape (`max-height: 500px`):**
  - `.kopfblock.c15-kopf` **opak** (`background-color: var(--v4-flaeche)`, kein `backdrop-filter`, `44px` Höhe, `safe-area-inset`).
  - `.unterleiste nav` **einzeilig** (`flex-wrap: nowrap; overflow-x: auto`, `<= 48px`, `aria-current="page"`).
  - Dialoge (`pruefungen/crystal-landscape-p801.test.js`): `max-height: calc(100dvh - 16px - env(safe-area-inset-top) - env(safe-area-inset-bottom))`, fester Kopf + scrollbarer Body (`flex: 1 1 auto; min-height: 0; overflow-y: auto`).
- **Mobile Viewport-Höhe & Safe-Area (`advisory` `CC-A04`):** Bei neuen Vollhöhen-Layouts/Overlays **`100dvh`** statt `100vh` und `env(safe-area-inset-*)` für `fixed`-Elemente verwenden; in Flex-/Grid-Containern `min-width: 0` bzw. `minmax(0, 1fr)` gegen Blowout (`CC-A08`).
