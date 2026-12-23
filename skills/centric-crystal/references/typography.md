# Typografie (`typography.md`)

## Schriftfamilie & Selbst-Hosting (Pflicht)

- **`V4_SCHRIFT.familie` (`src/v4/tokens.js:182`):**
  `"Geist, 'Instrument Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, system-ui, sans-serif"` (`--v4-schrift`).
- **Selbst gehostete WOFF2:** `src/crystal15/Geist.woff2` (SIL OFL 1.1, Lizenz `src/crystal15/Geist-OFL.txt`), eingebunden per `@font-face` in `src/v4/stil.js:22-24` (`font-weight: 100 900`, `font-display: swap`). `Instrument Sans` (`src/schrift.css`) ist die lokale Rückfallschrift.
- **Unveränderbarkeit:** Keine Änderung der Schriftfamilie, **kein** `fonts.googleapis.com` / `fonts.gstatic.com` (`CC-M05`), **kein** `Instrument Sans` vor oder ohne `Geist` außerhalb `@font-face` (`CC-M04`, Ausnahme: `src/pruefung.jsx:56` in `SCHRIFT_AUSNAHMEN`).
- **Dichteschutz gegen fremde Regeln:** Die bewusste Paarung `Geist` + `Instrument Sans` darf **nicht** beanstandet werden; gezieltes `letter-spacing` auf Überschriften/Rubriken bleibt erlaubt.

## Normative Token-Stufen (`V4_SCHRIFT`, `tokens.js:184-186`)

| Token-Schlüssel | CSS-Variable | Größe | Zeilenhöhe | Typische Verwendung |
|---|---|---|---|---|
| `klein` | `--v4-schrift-klein` / `--v4-zeile-klein` | `12.5px` | `1.5` | Labels, Metadaten, Badges |
| `text` | `--v4-schrift-text` / `--v4-zeile-text` | `14.5px` | `1.55` | Fließtext, Tabellen, Eingaben |
| `gross` | `--v4-schrift-gross` / `--v4-zeile-gross` | `17px` | `1.5` | Sektionsköpfe, hervorgehobene Texte |
| `titel` | `--v4-schrift-titel` / `--v4-zeile-titel` | `22px` | `1.25` | Karten-/Dialogtitel |
| `anzeige` | `--v4-schrift-anzeige` / `--v4-zeile-anzeige` | `30px` | `1.15` | Anzeigewerte, Seitenköpfe |

- **Token-Gewichte (`V4_SCHRIFT.gewicht`):** `normal: 400`, `mittel: 550`, `fett: 700` (Zwischengewichte `500`–`660` auf der variablen `Geist`-Schrift in App-/Rahmen-CSS im Bestand).

## Crystal-Typografieklassen & App-Skalierung

- `.c15-titel` (`src/crystal15/crystal.css:297`): `letter-spacing: -.03em; text-wrap: balance;`
- `.c15-zahl` (`crystal.css:298`) & `.zeit-ziffern`: `font-variant-numeric: tabular-nums;` — Pflicht für alle Zeiten, Stundensummen, Tabellenwerte und Zähler.
- `h1.titel`: `clamp(26px, 1.2vw + 15px, 32px)`, `font-weight: 640`, `letter-spacing: -.03em`, `line-height: 1.12`, `overflow-wrap: break-word; hyphens: auto;`.
- `.rubrik` / `.sgruppe`: `11px` / `10.5px`, `font-weight: 700`, `text-transform: uppercase`, `letter-spacing: .10em`–`.11em`.

## Responsive & Barrierefreiheit

- **Dichte (`.dicht`):** `--schrift` sinkt von `14.5px` auf `13.5px`.
- **Kontrastmodus (`.feldmodus`):** `--schrift` steigt auf `16px`.
- **Smartphone (`<= 560px`):** `.inp, .sel, textarea { font-size: 16px !important }` verhindert den iOS-Auto-Zoom beim Fokus.
- **WCAG 1.4.12 Textabstände & 1.4.10 Reflow:** Überschriften und Kacheln erlauben Zeilenumbruch (`overflow-wrap`, `hyphens: auto`), keine abgeschnittenen statischen Labels ohne Volltextzugang.
