# Barrierefreiheit (WCAG 2.2 AA) (`accessibility.md`)

## Fokusdarstellung (`V4_FOKUS`, `src/v4/tokens.js:192`, `DESIGN.md:868-873`)

- **Tokens:** `breite: "3px"` (im `feldmodus`: `"4px"`), `abstand: "2px"`, `ziel: "44px"`.
- **Doppelring (`:focus-visible`):** Äußerer Ring `outline: var(--v4-fokus-breite) solid var(--v4-focus)` (Light `#006d91`, Dark `#75caf2`) mit `outline-offset: var(--v4-fokus-abstand)` + innerer Kontrastring `box-shadow: 0 0 0 var(--v4-fokus-abstand) var(--v4-focus-innen)` (`#fffbf5` / `#060b13`).
- **Sonderflächen:** Dunkle Seitenleiste nutzt außen `--v4-akzent-auf-dunkel` + innen `--sl-schrift`; `forced-colors: active` nutzt `outline: var(--v4-fokus-breite) solid Highlight`.
- **Fokus-Verbot (`CC-M08`):** Niemals `outline: none` oder `outline: 0` ohne direkt sichtbaren `:focus-visible`-Ersatzfokus im selben Block!
- **Verdeckungsschutz (WCAG 2.4.11):** `scroll-padding-top: calc(var(--kopf-hoehe) + 108px)` (Landscape `calc(112px + env(safe-area-inset-top))`), `scroll-padding-bottom: calc(96px + env(safe-area-inset-bottom))`.

## Zielgrößen & Dienstplan-Dichteschutz (WCAG 2.5.8)

- **Touch / `pointer: coarse` / Hauptbedienelemente:** Mindestens `44×44px` (`--v4-ziel: 44px`), insbesondere `IconButton` und mobile Tabs.
- **Dichtemodus & dichte Planraster (§ 7):** In `.dicht` (`--v4-ziel: 36px`) und im dichten Dienstplanraster gilt WCAG `2.5.8` (**`24×24px`** Baseline) — Rasterzellen nicht pauschal auf `44px` aufblähen (`Planzelle` `min-height: 34px` Desktop, `44px` `<= 560px`).

## Kontrast, Glas-Komposit & Modi (`DESIGN.md:613-623`)

- **WCAG 1.4.3 / 1.4.11:** Normaler Text `>= 4,5:1`; großer Text (`>= 18,66px` fett / `>= 24px`) & Bedienkomponenten (`steuer`, Fokusring) `>= 3,0:1`.
- **Komposit-Kontrast auf Glas (`werkzeug/crystal15-kontrast-komposit.mjs`):** Porter-Duff-Alpha-Compositing über allen `grundStuetzen` in allen 3 Glasintensitäten (`dezent`/`standard`/`intensiv`) — jede Text-/UI-Änderung auf Alpha-Flächen muss gegen die *tatsächlich gerenderte* Hintergrundfarbe `>= 4,5:1` bzw. `>= 3,0:1` erfüllen.
- **4 A11y-Medienabfragen + Nutzer-Modi:**
  - `.sw-root.feldmodus` / `@media (prefers-contrast: more)`: Text `>= 7:1`, opake Flächen, `2px`-Konturen, `4px`-Fokusring.
  - `@media (forced-colors: active)`: Systemfarben, kein `backdrop-filter`, transparente Borders nicht wegkürzen (`border: 1px solid transparent` wo Schatten Konturen ersetzen).
  - `@media (prefers-reduced-transparency: reduce)`: Opakes `--v4-glas-grund`, kein Blur.
  - `@media (prefers-reduced-motion: reduce)` & `html.weniger-bewegung`: Harter Reset (`App.jsx:650-657`).

## Pflichtzustände & Semantik

- **Fünf Pflichtzustände neuer UI-Flächen:** Leer (`Leer`), Laden (`Laden` mit `aria-busy="true"`), Fehler (`Feldfehler`/`V4Hinweis` mit `role="alert"` + Recovery-Pfad), Fokus (`:focus-visible`, Dialog-Trap + `inert`), Deaktiviert (`disabled` / `aria-disabled`, `cursor: not-allowed`).
- **Nie nur Farbe:** Status, Fehler und Schichtbesetzung immer mit Icon/Symbol (`▲`, `◆`, `!`, Haken) + Text/ARIA kombinieren.
- **Native Elemente (`CC-A07`):** `<button>`/`<a>` statt `<div onClick>`/`<span onClick>` ohne `role` und Tastaturbedienung (`Enter`/`Space`).
