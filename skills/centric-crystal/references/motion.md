# Motion & Mikro-Interaktionen (`motion.md`)

## Normative Bewegungs-Tokens (`V4_BEWEGUNG`, `src/v4/tokens.js:194,431`)

- `kurz`: `.14s` (`140ms`) — Button-/Navigations-Hover (nur `background`, `border-color`, `color`).
- `mittel`: `.2s` (`200ms`) — Seitenleisten-Breite (`.leiste-zu`), Inhalts-Einrückung, `.toast`-Einblendung.
- `kurve`: `cubic-bezier(.4,0,.2,1)` (Tablet `--tc-kurve`: `cubic-bezier(0.22,1,0.36,1)`).

## Bestehendes CENTRIC-Motion-Inventar (Stand `3ed7528e2`)

- **`@keyframes` (2 in Zielordnern + 4 in `src/App.jsx`):**
  - `src/app/rahmen-stil.js:101`: `kopfblock-glas` (scroll-getriebene Kopfzeile hinter `@supports (animation-timeline: scroll())`)
  - `src/crystal15/betreiber-mobil.css:366`: `c15-ul-scroll-fade` (horizontale Scroll-Maske via `@property --c15-ul-fade-l/-r`)
  - `src/App.jsx:620-638`: `blattauf` (`.16s` `opacity`), `auf` (`.2s` Toast), `uhr` (`5s linear` Toast-Ring), `pulsieren` (`1.4s`/`1.6s` Lade-Skeleton)
- **Sonstige Animationen/Transitions:** `Antragsglas.jsx` (`--c15-y`-Kerbe mit `rAF` + `(prefers-reduced-motion: no-preference)`), `CrystalFormen.jsx:266-289` (`rAF`-Tween `240ms`), `GlasSchicht.jsx` (WebGL-Einzel-`rAF`, kein Dauer-Loop), `tablet-crystal.css` (`--tc-dauer: 180ms`), mobiles Tipp-Feedback (`scale(.97); opacity: .85` auf `:active` in `app-stil.js`).

## Frequenz-Gate & Pflichtregeln

1. **Frequenz-Gate (`100+/Tag -> 0 ms`):**
   - **0 ms (keine Animation):** Tastaturkürzel, Schnellsuche (`kommandoleiste`), Monats-/Wochenwechsel, Schichtzellen-Klick, Tabellensortierung, Fokusring (`:focus-visible`).
   - **10er/Tag (Hover/Listen):** Maximal schnelle Farb-/Border-Transitions (`<= 140 ms`), kein `scale` oder FLIP auf Massentabellen.
   - **Gelegentlich (Modals/Drawers/Toasts):** `140–240 ms` `ease-out`, nur `transform`/`opacity`.
2. **Open/Close-Asymmetrie (Clean-Room-Prinzip):** Schließen kürzer als Öffnen (z. B. `200–250 ms` rein, `140–150 ms` raus), keine Close-Delays, keine Hover-Out-Delays. Bei Spinnern ~`300 ms` Verzögerung vor Einblendung bevorzugen, um Flackern zu vermeiden.
3. **Unterbrechbarkeit & Drag:**
   - Umkehrbare Overlays als Transitions statt starrer `@keyframes`; sofort `pointer-events: none` beim Schließen; keine `isAnimating`-Sperren.
   - Während aktivem Drag (`ziehen.jsx`) gilt **`transition: none`**; keine vererbten CSS-Variablen über lange Listen animieren.
4. **Verbotenes & Harter Reset (`CC-M06`, `CC-M10`, `CC-M12`, `CC-A09`):**
   - Strikt **kein `transition: all`** (`CC-M06`).
   - Strikt **kein animiertes `backdrop-filter`** oder animiertes `blur()` (`CC-M10`).
   - Kein neues `@keyframes` / `animation:` ohne `prefers-reduced-motion` oder `html.weniger-bewegung` (`CC-M12`).
   - **Kill-Switch (`src/App.jsx:650-657`):** `animation-duration: .01ms !important; transition-property: none !important; scroll-behavior: auto !important` zwingend erhalten (verhindert mehrsekündige Stil-Neuberechnung auf großen Prüfansichten)!
