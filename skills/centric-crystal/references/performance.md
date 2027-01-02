# Performance, Compositing & Druck/Export (`performance.md`)

## Frame-Budget & GPU-Compositing

- **Zielbudget:** `16,7 ms` (`60 Hz`) bzw. `8 ms` (`120 Hz`).
- **Nur Compositor-Eigenschaften animieren:** `transform` und `opacity` (sowie statische `background-color`/`border-color`-Hovers `<= 140 ms`).
- **Verboten / Vermeiden:**
  - **`transition: all`** (`CC-M06`): Zwingt den Browser zu unnötigen Eigenschafts- und Stilprüfungen auf tausenden DOM-Knoten.
  - **Animiertes `backdrop-filter` / `blur()` (`CC-M10`):** Auf Crystal-1.5-Flächen führt animierter Blur zu GPU-Re-Composite-Jank.
  - **Layout-Animationen (`CC-A09`):** Keine neuen Transitions auf `width`, `height`, `top`, `left`, `margin`, `padding` (Bestandsausnahmen: `.seitenleiste`/`.inhalt` in `rahmen-stil.js:182`, `.tc-nav-rail` in `tablet-crystal.css:324`).
  - **Prophylaktisches `will-change` (`CC-A05`):** Im Bestand `0` Treffer; nur bei nachgewiesenem Composite-Shift temporär zulässig.

## Konkrete Bestandshinweise (nur dokumentiert, nicht eigenmächtig umbauen)

- **`CrystalFormen.jsx:266-289` (`CC-A06` Hinweis):** Der `requestAnimationFrame`-Loop ruft je Frame React-`setForm(...)` auf. Neue/künftige `rAF`-Animationen dürfen **kein** React-`setState` pro Frame aufrufen, sondern direkt über DOM-Refs (`ref.current.style` / CSS-Custom-Property) arbeiten.
- **Glasstufe `intensiv` (`src/v4/tokens.js:404,418`):** Nutzt `blur(32px)` (über 20 px) — niemals mit animierten Elementen darüber (z. B. `seitenleiste` oder `sheet-back`) ohne 120-Hz-/Tablet-Messung kombinieren.
- **Große Personal- & Befundlisten (`src/crystal15/crystal.css:512-521`):** `.personenraster .kachel-karte:not(.c15-glas)` setzt `backdrop-filter: none` + `content-visibility: auto; contain-intrinsic-size: auto 168px`, `.befund-zeile` nutzt `content-visibility: auto; contain-intrinsic-size: auto 56px`. Dieses Muster bei neuen großen Listen beibehalten.
- **WebGL-Budget (`glas-renderer.js`):** Max. `1` WebGL-Kontext, max. `16` Glasflächen, max. DPR `1.5`, kein Dauer-Renderloop (`80 ms` Zeiger-Budget).

## Druck- & Exportansichten

- **`@media print` (`crystal.css`, `App.jsx`):** Erzwingt `color-scheme: light`, `Canvas`/`CanvasText`, entfernt Hintergründe/Reflexe/Glas/Schatten und blendet Navigation/Toasts/Tourleiste aus.
- **Server-Druckvorlagen (`pruefungen/cr14-crystal-waechter.test.js:82-87`):** `server/lib/crystal-druckmarke.mjs`, `server/lib/testrechnung-html.mjs`, `server/lib/leerbetrieb.mjs`, `server/funktionen/grosskunden.mjs` sowie Aushang-Remap `src/lib/aushang.js` müssen ebenfalls frei von Alt-Petrol-Hex und alten Marken-SVGs bleiben und `Geist` vor `Instrument Sans` führen (`crystal-druckmarke.mjs`).
