# Crystal 1.5 Designsystem (`crystal-system.md`)

## Verbindlicher Standard

- **Autoritativer Standard:** **CENTRIC Crystal 1.5** in beiden gleichberechtigten Erscheinungsbildern:
  - **Crystal 1.5 Light (`hell`):** Warme Papier- und Alabasterflächen (`#f0ece5` / `#fffbf5`) vor Soft-Apricot-Hintergrund mit Kupfer-Akzent (`#8f412b`) und dunkler Espresso-Seitenleiste (`#321c16`).
  - **Midnight Amber (`dunkel`):** Tiefes Nachtblau (`#060b13` / `#101b2c`) als Rauchglas mit warmem Amber-Akzent (`#ffd88c`) und dunkler Rauchglas-Seitenleiste (`#111e2f`).
- **Einheitlicher CSS-Pfad:** Beide Themes laufen über exakt dieselben Struktur- und Komponentenregeln (`src/crystal15/crystal.css`, `src/v4/stil.js`, `src/v4/app-stil.js`, `src/app/rahmen-stil.js`, `src/app/start-stil.js`, `src/tablet/tablet-crystal.css`).
- **Kanonische Token-Version:** `V4_TOKENS_VERSION = 4` in `src/v4/tokens.js` (darf nur erhöht, niemals zurückgestuft werden — geprüft durch `pruefungen/crystal15-designsystem.test.js`).
- **`Crystal 1.6` verworfen:** `Crystal 1.6` ist ausdrücklich **kein** Designstandard. Im aktiven Codebase existieren weder `src/crystal16/` noch `V4_TOKENS_VERSION = 5`. Archivierte/pausierte Branches zu `Crystal 1.6` dürfen nicht reaktiviert werden.

## Implementierte Schichten im Repository

- `src/v4/` (`tokens.js`, `stil.js`, `thema.js`, `app-stil.js`, `komponenten.jsx`)
- `src/crystal15/` (`crystal.css`, `Glas.jsx`, `GlasSchicht.jsx`, `glas-renderer.js`, `reflex.js`, `Antragsglas.jsx`, `PlanGlas.jsx`, `CrystalFormen.jsx`, Fach-CSS-Module, `Geist.woff2`, `Geist-OFL.txt`)
- `src/icons/` (`register.js`, `tabler-map.js`, `CentricIcon.jsx`, `IconButton.jsx`, `NavIcon.jsx`, `LICENSE-TABLER-MIT.txt`)
- `src/tablet/` (`tablet-crystal.css`, `tablet-monatsplan.css`, `tablet-kernansichten.css`, `tablet-module-betreiber.css`, Tablet-JSX-Komponenten & Hooks)
- `src/app/` (`rahmen-stil.js`, `start-stil.js`), `src/App.jsx`, `src/ui/geraete.js`, `src/schrift.css`
- `website/` (`website/build.py` mit Single-Source-`CRYSTAL`-Tabelle, `website/quelle/{crystal,optik,tablet}.css`, `website/assets/marke/*.svg`, `website/assets/fonts/`)

## Kanonische Marken-SVGs (5 Dateien)

Exakt **5** Marken-SVGs sind zwischen `public/marke/` und `website/assets/marke/` byte-identisch gepinnt (`pruefungen/cr14-crystal-waechter.test.js:74-80`), zusätzlich gilt `public/icon.svg === centric15-icon.svg`:
1. `centric15-logo.svg`
2. `centric15-icon.svg`
3. `centric15-inverse.svg`
4. `amber-icon.svg`
5. `amber-inverse.svg`

Verbotene Legacy-Muster: `centric-(bildmarke|logo|wortmarke)*.svg` sowie `icon-v4-*` (sobald `public/icon-c15-*.png` aktiv sind).

## `DESIGN.md` vs. Code-Details & offene Konflikte (`ungeklaert`)

| ID | Gegenstand | Befund / Quelle | Status |
|---|---|---|---|
| `E1` | Avatar-Kürzel `pers-betrieb` / `pers-betrieb-planer` | Seitenleiste zeigt Rollenkürzel (`r.kurz` = `"OL"`/`"PL"`, `src/App.jsx:2224`), Kopfzeile persönliche Initialen (`"IS"`/`"OD"`, `src/App.jsx:2245`). Synchronisation von 4 Pin-Tests nötig. | `ungeklaert` |
| `E2` | Env-Name `CENTRIC_AUSFALLKETTE_AN` im UI | `src/ansichten/AutomatikEinstellungen.jsx:217,237` + `src/app/aktionen/einstellungen.js:79` (gepinnt in `pruefungen/p0-ac-ui-optin-regression.test.js:198`). | `ungeklaert` |
| `E3` | `betr-selbststarts` Hinweise & 19-Tab-Leiste | Interner Doc-Pfad in `server/lib/betreibercodes-lage.mjs:25`, rechts scrollbare 19-Tab-Leiste in `src/crystal15/betreiber-mobil.css:329-380`. | `ungeklaert` |
| `E4` | 7 gesperrte Ansichten der 425-Matrix | `zug-selbststart-*`, `zug-konto-*`, `zeit-vertragsunterlagen`, `zeit-selbstbuchung` codeseitig gesperrt (`FREIGEGEBENER_STAND=null`, `SELBSTBUCHUNG_FREIGEGEBEN=false`). | `ungeklaert` |
| `E5` | Verwaiste Parallel-Bibliothek `src/v4/komponenten.jsx` | Exportiert `V4Karte`, `V4Knopf`, `V4Feld`, `V4Dialog`, `V4Hinweis`; produktiv im `src/`-Baum nicht importiert, aber in `v4-tokens.test.js` / `v4-inventar.test.js` getestet. | `ungeklaert` |
| `E6` | Detail-Abweichungen in `DESIGN.md` / `tokens.js` | `DESIGN.md:2` trägt `version: alpha`; `src/v4/tokens.js:47-49` enthält historischen Kommentar zu Türkis/Petrol; `DESIGN.md:754-755` verbietet `text-shadow`/`drop-shadow` in `crystal.css`. | `ungeklaert` |
| `E7` | Filter-Unterschied CSS-Standard vs. WebGL-Profil (Hell) | `V4_CRYSTAL.hell.filter` nutzt `blur(16px) saturate(112%)` (`tokens.js:255`), `V4_GLAS.weichzeichner` `19px` + `V4_GLASFORM.saettigung` `150%` und `glas-renderer.js:52-69` `cssBlurPx = 19, cssSaturate = 1.5`. | `ungeklaert` |
