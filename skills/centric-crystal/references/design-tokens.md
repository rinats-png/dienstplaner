# Design-Tokens & Variablen-Architektur (`design-tokens.md`)

## Single Source of Truth

**`src/v4/tokens.js`** (`V4_TOKENS_VERSION = 4`) ist die einzige autoritative Token-Quelle für Farben, Glas, Verläufe, Schatten, Seitenleiste, Überlagerung, Radien, Abstände, Schrift, Breakpoints, Fokus, Bewegung, Crystal-Oberflächen und Modi.

Wichtige Exporte in `src/v4/tokens.js`:
- `V4_TOKENS_VERSION` (`4`)
- `V4_FARBEN` (`hell`, `dunkel` — je 40 semantische Schlüssel)
- `V4_FARBGRUPPEN` (`flaeche`, `text`, `linie`, `akzent`, `signal`, `schicht`, `kachel`)
- `V4_GLAS`, `V4_VERLAUF`, `V4_SCHATTEN`, `V4_SEITENLEISTE`, `V4_UEBERLAGERUNG`
- `V4_RADIEN`, `V4_RADIUS_KACHEL` (`24px`), `V4_RADIUS_MIKRO` (`4px`), `V4_ABSTAND` (`0..8`)
- `V4_SCHRIFT`, `V4_BREAKPOINTS`, `V4_FOKUS`, `V4_BEWEGUNG`
- `V4_CRYSTAL`, `V4_GLASFORM`, `V4_MODI` (`kontrast`, `transparenz`, `glasIntensitaet`, `dicht`, `bewegung`)
- `v4AvatarPaare(thema)`, `v4AlsAltePalette(thema)`

## CSS-Variablen-Präfixe (`src/v4/stil.js`, `src/App.jsx`)

- **`--v4-*`:** Kanonische V4-/Crystal-1.5-Tokens, generiert durch `v4Variablen()` / `v4AppVariablen()` (`--v4-bg`, `--v4-flaeche`, `--v4-text`, `--v4-accent`, `--v4-r-*`, `--v4-abstand-*`, `--v4-schrift-*`, `--v4-kurz`, `--v4-mittel`, `--v4-kurve`, `--v4-fokus-*`, `--v4-bp-*`).
- **`--c15-*`:** Crystal-1.5-Glas-, Kanten-, Licht-, Reflex- und Filter-Variablen (`--c15-grund`, `--c15-glas`, `--c15-glas-leicht`, `--c15-glas-stark`, `--c15-licht`, `--c15-kopf`, `--c15-kopf-flaeche`, `--c15-leiste`, `--c15-leiste-kante`, `--c15-kante`, `--c15-tiefe`, `--c15-kantenverlauf`, `--c15-akzent-flaeche`, `--c15-knopf`, `--c15-glanz`, `--c15-glanz-hell`, `--c15-streifen`, `--c15-klein-flaeche`, `--c15-filter`, `--c15-plan-flaeche`, `--c15-plan-kopf`, `--c15-kantenbreite`).
- **`--sl-*`:** Gemeinsame Seitenleisten-Tokens aus `V4_SEITENLEISTE` (`src/App.jsx:375-376`), für beide Themes dunkel.
- **`--tc-*` / `--tmp-*`:** Tablet-Schicht-Tokens (`src/tablet/tablet-crystal.css`, `tablet-monatsplan.css`), abgeleitet aus `--v4-*` / `--c15-*`.

## Themenauflösung (`src/v4/thema.js`)

- `centric.thema`: `hell` | `dunkel` | `auto` -> setzt `data-thema` / `data-v4-thema`.
- `centric.glas`: `dezent` | `standard` | `intensiv` -> setzt `data-c15-glas` (bei `standard` kein Attribut, Basistokens aktiv).
- `v4EinstiegAnwenden()`: Wendet Theme & Glasintensität beim Start an.

## Alt-Brücken & Verbotenes

- **Alias-Brücken (Bestand):** `--r`, `--r-gross`, `--c-*`, `--st-*`, `--schatten-*` werden in `src/App.jsx:380-396`, `src/app/rahmen-stil.js:24-27`, `src/app/start-stil.js:16-21` auf `--v4-*` abgebildet. Neue Komponenten nutzen direkt `--v4-*` / `--c15-*`.
- **Verbotenes Token:** `--v4-violet*` existiert **nicht** und wird durch `CC-M03` und `cr14-crystal-waechter.test.js` geblockt.
- **Kein CSS-Hardcoding in `crystal.css` / Rahmenstilen:** `src/crystal15/crystal.css`, `src/app/rahmen-stil.js` und `src/app/start-stil.js` beziehen Farben über `--v4-*` / `--c15-*`, nicht über neue Farbliterale (`CC-A01`).
