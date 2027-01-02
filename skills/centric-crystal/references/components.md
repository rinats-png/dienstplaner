# Komponenten, Icons & Z-Index-Hierarchie (`components.md`)

## Bestehende Bausteine wiederverwenden (keine Parallelimplementierungen)

- **App-Bausteine (`src/ui/bausteine.jsx`, `src/gestalt/bausteine.jsx`):** `Btn`, `Field`, `Laden`, `Leer`, `Feldfehler`, `Planzelle`, `Rueckfrage` (`src/ui/rueckfrage.jsx`).
- **Crystal-1.5-Spezialkomponenten (`src/crystal15/`):** `Glas`, `GlasSchicht`, `Antragsglas`, `PlanGlas`, `CrystalFormen`.
- **Parallel-Bibliothek `src/v4/komponenten.jsx` (`E5` — `ungeklaert`):** Exportiert `V4Karte`, `V4Knopf`, `V4Feld`, `V4Dialog`, `V4Hinweis`. Im produktiven `src/`-Baum derzeit nicht importiert, aber per `pruefungen/v4-tokens.test.js` & `v4-inventar.test.js` getestet — nicht eigenmächtig löschen oder neu verdrahten ohne Klärung.

## Buttonvarianten (`DESIGN.md:815-820`)

- **Klassen:** `.btn` (`.btn-primary`, `.btn-ok`, `.btn-danger`, `.btn-warn`, `.btn-quiet`, `.btn-plain`, `.btn-sm`), `.c15-knopf`, `.v4-knopf-{primaer,sekundaer,leise}`, mobil `.m-tinte`, `.m-neutral`.
- **Größen:** Pillenradius (`--v4-r-pille`), `--v4-ziel` (`44px`; `.btn-sm` `34px` Desktop; `.dicht` `36px`).
- **Zustände:** Hover nutzt `filter: brightness(1.06)`; `disabled` ist opak auf `--v4-flaeche-still` / `--v4-dim` / `--v4-line` mit `cursor: not-allowed`; `laeuft` setzt `disabled` + `aria-busy="true"` (`cursor: progress`).
- **Gefahr-Button (`.btn-danger`):** Light `dangerLight`/`danger` + `danger`-Rand (`>= 6,2:1`), Hover invertiert zu `danger`/`flaeche`; in `[role="alert"]` ruht er auf `flaeche`.

## Karten, Dialogfenster, Tooltips & Toasts

- **Karten:** `.karte`, `.karte-still`, `.c15-glas` (`--v4-r-kachel: 24px`), im `.personenraster` ohne `backdrop-filter` (`crystal.css:512`).
- **Dialogfenster:** `.sheet-back` + `.blatt` (`z-index: 90`), `.v4-dialog-rueck` + `.v4-dialog` (`z-index: 100`), Telefon `.m-blattrahmen` + `.m-blatt` (`z-index: 80`). Fokus-Management über `useDialogFokus()` & `hintergrundInertSetzen()` (`src/ui/dialogfokus.js`), `margin: auto` gegen Abschneiden oben, `Escape`-Schutz über `useVerwerfSchutz`.
- **Toasts (`.toast`, `src/App.jsx:624`):** `z-index: 95`, `var(--v4-schatten-toast)`, optionaler 5s-Rücknahme-Ring (`.toast-uhr i`), in `@media print` ausgeblendet.
- **Tooltips / Popover:** Landscape-Popover `z-index: 40`, `.menue` `z-index: 90` mit `overscroll-behavior: contain` (`CC-A08` / Scroll-Schutz).

## Z-Index-Hierarchie (verbindliche Ebenen)

| Bereich | Komponenten / Klassen |
|---|---|
| `-2` .. `-1` | `Antragsglas.jsx:234,236` (Schatten/Fläche), `GlasSchicht.jsx:85` (WebGL-Host) |
| `0` .. `5` | `crystal-formen.css`, `crystal.css:71` (`::before`), Landscape-Sticky-Footer (`4`), Tabellen-`thead` (`2..4`, `start-stil.js`), `diagramme.jsx:97` (`5`) |
| `15` .. `35` | `tablet-monatsplan.css` (`15..30`), `tablet-crystal.css` (`30..35`), `farbwahl.jsx:52` (`20`) |
| `39` .. `40` | `.seiten-abdunkelung` (`39`), `.seitenleiste` (`40`), Landscape-Popover (`40`) |
| `60` .. `61` | Tablet-Kopf / -Drawer (`tablet-crystal.css`, `tablet-monatsplan.css`) |
| `90` .. `100` | `.sheet-back` / `.blatt` (`90`), `.toast` / `ruhewarnung` / `kommandoleiste` (`95`), `ablauf.jsx` (`96`), `.v4-dialog-rueck` & `.sprung` (`100`) |
| `120` .. `400` | `betreibergrosskunden.jsx` (`120`), `rechtstexte.jsx` & `demo-registrierung.jsx` (`400`) |
| `900` .. `2000` | `tourleiste.jsx` (`900`), `ziehen.jsx` / Drag-Overlay (`998`), Drag-Ghost (`999`), `einladungen.jsx` (`2000`) |

## Icon-System (`src/icons/register.js`)

- **Bibliothek:** Ausschließlich `@tabler/icons-react` (Outline, MIT in `src/icons/LICENSE-TABLER-MIT.txt`), über `ICON_REGISTER` (`103` Einträge), `HAUPTNAV_ICONS` (`8` Einträge) und `ICON_ALIAS` (`6` Einträge).
- **Größen & Strichstärke:** Standard `18px`, Navigation `22px`, Rahmenaktionen `20px`, `stroke-width: 1.7` (`haken` / `x`: `1.8`). `IconButton` erzwingt `aria-label` und `44×44px`.
- **Verbote:** Keine fremden Icon-Pakete (`lucide-react`, `heroicons`, `react-icons`, `@fortawesome/`, `feather-icons`, `phosphor-react` — `CC-M07`), keine Wildcard-Imports, keine Inline-SVGs in `TabletNavigation.jsx` / `Antragsglas.jsx` (`pruefungen/crystal-icons-register.test.js`).
