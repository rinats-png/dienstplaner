# Farben & Farbgruppen (`colors.md`)

Alle 40 semantischen Farben je Theme stehen in `V4_FARBEN` (`src/v4/tokens.js:55-99`) und sind über `V4_FARBGRUPPEN` überschneidungsfrei in 7 Gruppen gegliedert (`flaeche`, `text`, `linie`, `akzent`, `signal`, `schicht`, `kachel`).

## Paletten-Tabelle (`Crystal 1.5 Light` vs. `Midnight Amber`)

| Gruppe | Schlüssel | `hell` (Light) | `dunkel` (Midnight Amber) |
|---|---|---|---|
| **Flächen** | `bg`, `flaeche`, `flaecheStill` | `#f0ece5`, `#fffbf5`, `#f5f1e9` | `#060b13`, `#101b2c`, `#18263c` |
| **Sidebar** | `sidebar`, `sidebarTief` | `#321c16`, `#281711` | `#111e2f`, `#080c13` |
| **Text** | `text`, `dim`, `aus` | `#302721`, `#625950`, `#63574e` | `#f7f9ff`, `#c2cede`, `#bfcdde` |
| **Linien** | `line`, `lineSoft`, `lineStark`, `steuer` | `#d7cdc0`, `#e3dbd0`, `#a38976`, `#886f5c` | `#34455d`, `#24344a`, `#5b7598`, `#94a8c5` |
| **Akzent** | `accent`, `accentHi`, `accentDeep` | `#8f412b`, `#823b2a`, `#5c2a1d` | `#ffd88c`, `#ffe4b4`, `#ffb56a` |
| **Akzent II** | `accentLight`, `aufAkzent`, `marke`, `akzentAufDunkel` | `#f7dece`, `#fffcf8`, `#a74d31`, `#ffcdab` | `#33241a`, `#101520`, `#ffb066`, `#ffda8b` |
| **Fokus** | `focus`, `focusInnen` | `#006d91`, `#fffbf5` | `#75caf2`, `#060b13` |
| **Signal** | `ok`, `warn`, `danger`, `info` | `#2a644a`, `#69580d`, `#a6204b`, `#126369` | `#9df6c3`, `#ecee55`, `#ffbab8`, `#8dd9df` |
| **Signal-Fläche** | `okLight`, `warnLight`, `dangerLight`, `infoLight` | `#e6f2e8`, `#fff1cd`, `#ffeaec`, `#e1eeec` | `#082419`, `#3b3611`, `#521f29`, `#12343f` |
| **Schicht** | `frueh`, `spaet`, `nacht` | `#1f4e99`, `#854078`, `#6049a3` | `#b1cdf7`, `#f6badc`, `#cec5f8` |
| **Schicht-Fläche** | `fruehFlaeche`, `spaetFlaeche`, `nachtFlaeche` | `#dfeafb`, `#f7e3f0`, `#e8e2fa` | `#16243a`, `#3a1b31`, `#231e3c` |
| **Kachel / Avatar** | `akzent1`..`akzent5` | `#f7dece`, `#efe0d4`, `#e9e4f5`, `#dcebf2`, `#dcefe3` | `#3a2a1d`, `#1d2b44`, `#2b2542`, `#17353b`, `#1c3a2e` |

## Seitenleiste (`V4_SEITENLEISTE`, `tokens.js:136-148`, beide Themes)

`schrift: #ffffff`, `schriftLeise: rgba(255,255,255,.74)`, `schriftFuss`/`schriftGruppe`/`schriftKlein: rgba(255,255,255,.72)`, `trenner: rgba(255,255,255,.08)`, `griff: rgba(255,255,255,.16)`, `hover: rgba(255,255,255,.07)`, `an: rgba(255,255,255,.13)`, `zahl: rgba(255,255,255,.14)`, `kuerzel: rgba(255,255,255,.12)`.

## Kontrastmodus (`V4_MODI.kontrast.farben`, `.sw-root.feldmodus` & `prefers-contrast: more`)

- **Light:** `text: #1a0d08`, `dim: #4a3228`, `aus: #54423a`, `line: #908179`, `lineSoft: #8c827b`, `lineStark: #76645a`, `steuer: #6c564a`, `accent: #7e3413`, `accentHi: #6e2a0c`, `accentDeep: #4d1a07`, `aufAkzent: #ffffff`, `marke: #8e3a14`, `ok: #0c5636`, `warn: #584a0b`, `danger: #8d1b40`, `info: #015362`, `focus: #1f3a74`, `focusInnen: #ffffff`, `frueh: #1d4990`, `spaet: #703665`, `nacht: #513d89`.
- **Dunkel:** `text: #ffffff`, `dim: #d9e2f0`, `aus: #c9d5e4`, `line: #66748a`, `lineSoft: #66748a`, `lineStark: #8fa3c0`, `steuer: #b5cae6`, `accent: #ffe0a0`, `accentHi: #fff0cf`, `accentDeep: #ffc680`, `aufAkzent: #060b13`, `marke: #ffbe80`, `ok: #b5fad4`, `warn: #f4f56a`, `danger: #ffc2c0`, `info: #9ad9df`, `focus: #a8dcff`, `focusInnen: #060b13`, `frueh: #b4d0fa`, `spaet: #ffb9e0`, `nacht: #d6cffb`.

## Regeln & Alt-Petrol-Allowlist

- **Schrift auf Akzent:** Auf `accent` steht zwingend `aufAkzent` (`#fffcf8` im Light, `#101520` auf Amber im Dark — niemals Weiß auf hellem Amber erzwingen!).
- **Multi-Akzent-Schutz (§ 7):** Schicht-, Signal- und Kachelfarben sind fachlich notwendig; kein Ein-Akzent-Verbot anwenden.
- **Nutzerdaten-Farben:** Dienstart-/Qualifikationsfarben werden im Dunkelmodus via `aufhellenBis()`/`lesbar()` (`src/gestalt/lesbar.js`) auf `>= 4,5:1` / `>= 3,0:1` und im Hellmodus via `planzellenSchrift()` (`src/ui/bausteine.jsx`) auf `>= 4,55:1` korrigiert.
- **Alt-Petrol-Verbot (`CC-M01`):** `#0b7c7c`, `#10222a`, `#017070`, `#0f766e`, `#2c4e5c`, `#3e6478` (6/8-stellig) verboten außer gepinnte Allowlist (`src/lib/aushang.js:23-24`, `src/pruefung.jsx:5043,5049`).
- **Bestandsbrücken (`approved-exceptions.md`):** 4 `C.violet`-Stellen (gemappt auf `f.info`) und 11 `--c-ueberlagerung`-Dateien dokumentiert.
