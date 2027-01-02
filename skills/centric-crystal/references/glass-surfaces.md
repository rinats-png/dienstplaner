# Glasflächen, WebGL-Hybrid & Opak-Rückfälle (`glass-surfaces.md`)

Crystal 1.5 trennt den feststehenden Hintergrund (`--c15-grund`) räumlich von schwebenden Glasflächen (Navigation, Karten, Dialoge, Toasts).

## Glas-Tokens (`V4_GLAS`, `V4_CRYSTAL`, `V4_GLASFORM`)

- **`V4_GLAS` (`src/v4/tokens.js:103-107`):**
  - `hell`: `flaeche: rgba(255,251,245,.78)`, `rand: rgba(87,42,18,.16)`, `grund: #fffbf5`
  - `dunkel`: `flaeche: rgba(16,27,44,.78)`, `rand: rgba(213,230,255,.28)`, `grund: #101b2c`
  - `weichzeichner`: `"19px"`
- **`V4_UEBERLAGERUNG` (`tokens.js:161`):** `hell: rgba(49,26,22,.40)`, `dunkel: rgba(0,0,0,.60)`.
- **`V4_GLASFORM` (`tokens.js:292`):** `saettigung: "150%"`, `kantenbreite: "1px"`, `reflexVarianten: 8` (`data-c15-reflex="1..8"` via `src/crystal15/reflex.js`).
- **Drei Glasflächen-Stufen (`V4_CRYSTAL`):**
  - `glasLeicht` (`--c15-glas-leicht`): dekorative Flächen mit wenig Text
  - `glas` (`--c15-glas`): Standard-Glas für Kacheln
  - `glasStark` (`--c15-glas-stark`): textreiche Karten, Dialoge (`.v4-dialog`, `.blatt`), Toasts (`.toast`), Planer-Panels
- **`kleinFlaeche` (`V4_CRYSTAL`):** `color-mix(in srgb, #f5f1e9 58%, transparent)` (hell) / `color-mix(in srgb, #18263c 62%, transparent)` (dunkel) nur hinter `@supports`, nie in Barrierefreiheitsmodi.

## Drei wählbare Glasintensitäten (`V4_MODI.glasIntensitaet`)

1. **`dezent` (`data-c15-glas="dezent"`):** `blur(8px) saturate(108%)`, höhere Deckkraft (`rgba(..., .95)`), gedämpfte Reflexe/Schatten.
2. **`standard` (Default ohne Attribut):** `dunkel` nutzt `blur(19px) saturate(150%)`; `hell` nutzt `blur(16px) saturate(112%)` (`V4_CRYSTAL.hell.filter`, `tokens.js:255`).
   - **Konflikt `E7` (`ungeklaert`):** `V4_CRYSTAL.hell.filter` (`blur(16px) saturate(112%)`) weicht bewusst von `V4_GLAS.weichzeichner` (`19px`), `V4_GLASFORM.saettigung` (`150%`) und `glas-renderer.js:52-69` (`cssBlurPx = 19, cssSaturate = 1.5`) ab — nicht eigenmächtig angleichen!
3. **`intensiv` (`data-c15-glas="intensiv"`):** `blur(32px) saturate(215%)`, reduzierte Deckkraft (`rgba(..., .52)`), weiterhin WCAG-AA-geprüft über `grundStuetzen`.

## WebGL-Hybrid-Renderer (`src/crystal15/glas-renderer.js`, `GlasSchicht.jsx`)

- **Hard-Limits (`glas-renderer.js`):** `GLAS_MAX_KONTEXTE = 1`, `GLAS_MAX_FLAECHEN = 16`, `GLAS_MAX_DPR = 1.5`.
- **Deduplizierung:** Bei aktivem WebGL-Raymarcher (`.sw-root[data-c15-renderer="webgl"]:not(.feldmodus) [data-c15-gl="1"]`) werden doppeltes CSS-`backdrop-filter`, äußere `border-color`, `::before`-Kantenring und `tiefe`-Schatten deaktiviert; nur die innere Haarlinie (`--c15-kante`) bleibt aktiv.
- **Automatische Abschaltung:** Bei `prefers-reduced-motion`, `html.weniger-bewegung`, Software-WebGL oder `hidden`-Tab erfolgt Rückfall auf `css-glas`.

## Verbindliche Glas-Ausschlüsse & 5 Opak-Rückfälle

- **Kein `backdrop-filter` auf:** Eingabefeldern (`.inp`, `.sel`, `textarea.inp`, `.v4-feld-eingabe`), Tabellen (`table`, `.plan-tabelle`) und wiederkehrenden Personalkarten (`.personenraster .kachel-karte:not(.c15-glas)`, `crystal.css:512`).
- **5 zwingende Opak-Rückfälle (`crystal.css:302-504`, `stil.js`, `rahmen-stil.js`):**
  1. Browser ohne `@supports (backdrop-filter: ...)` -> `--v4-glas-grund`
  2. `@media (prefers-reduced-transparency: reduce)` (`V4_MODI.transparenz`) -> `backdrop-filter: none`, `--v4-glas-grund`
  3. `.sw-root.feldmodus` / `@media (prefers-contrast: more)` -> komplett opak `--v4-flaeche`, `2px`-Konturen (`--v4-line-stark`)
  4. `@media (forced-colors: active)` -> Systemfarben `Canvas`, `CanvasText`, `ButtonFace`, `Highlight`, kein `::before`-Ring
  5. `@media print` -> helles `Canvas`/`CanvasText`, kein Glas/Verlauf/Schatten
