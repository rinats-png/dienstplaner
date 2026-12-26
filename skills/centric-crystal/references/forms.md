# Formulare, Eingabefelder & Bestätigungen (`forms.md`)

## Opake Eingabefelder & Kontrast (Pflicht)

- **Kein Glas auf Eingaben:** `.inp`, `.sel`, `textarea.inp` und `.v4-feld-eingabe` stehen immer opak auf `--v4-flaeche` (`border: 1px solid var(--v4-steuer)`, garantiert `>= 3:1` nach WCAG 1.4.11), Radius `--v4-r-mittel` (`12px`; `8px` in speziellen Betreiber-/Datenschutzformularen).
- **Höhe & iOS-Zoom-Schutz:** Mindesthöhe `40px` bzw. `--v4-ziel` (`44px` in `.v4-feld-eingabe` und bei `<= 560px`). Bei `<= 560px` gilt `font-size: 16px !important` für `.inp, .sel, textarea`.

## Labels, Auswahlfelder, Checkboxen, Filter & Suche

- **Struktur (`Field` in `src/ui/bausteine.jsx`, `V4Feld` in `src/v4/komponenten.jsx`):** Zwingende `htmlFor`/`id`-Verknüpfung zwischen `<label>` (`12.5px`, `dim`) und Input; Hinweise und Fehlertexte per `aria-describedby` koppeln. Platzhalter (`placeholder`) ersetzen niemals ein sichtbares `<label>`.
- **Auswahlfelder (`.sel`):** `appearance: none` mit CSS-gezeichnetem Pfeil in `--v4-dim`.
- **Checkboxen, Radios & Schalter:** Native Checkboxen/Radios nutzen `accent-color: var(--v4-accent)` und mindestens `24×24px` bis `1024px` (`.ziel-haken`, `44×44px` bei `pointer: coarse`). `.schalter` (`role="switch"`, `aria-checked`) misst `40×24px` auf `--v4-steuer` (aus) bzw. `--v4-accent` (an) mit `--v4-auf-akzent`-Knopf.
- **Filter & Suchfelder:** `.suchfeld` nutzt Pillenradius (`--v4-r-pille`), direkte Eingabe ohne verzögernde Animation; Ergebnisse/Filterzustände über eindeutige ARIA-/Live-Hinweise kommunizieren.

## Paste-Schutz & Formularvalidierung

- **Paste niemals blockieren (`CC-M09`):** `onPaste` darf in Eingabefeldern/Textareas **niemals** `preventDefault()` aufrufen (Wichtig für Zugangscodes, Passwortmanager, Betreiber-Workflows).
- **Validierung & Fehler direkt am Feld:** Fehlerhafte Felder setzen `aria-invalid="true"` (`border-width: 2px; border-color: var(--v4-danger)`) und rendern `Feldfehler` / `.v4-feld-fehler` (`role="alert"`, Symbol `!` oder Icon `warnung`, Text `--v4-danger`, verbunden via `aria-describedby`).

## Bestätigung irreversibler Aktionen (Altbestand beachten)

- **Neue Bestätigungen über `Rueckfrage` (`src/ui/rueckfrage.jsx`)** bzw. einen zugänglichen Modal-Dialog (`useDialogFokus`) umsetzen — **keine** neuen `window.confirm(` / `window.prompt(`-Aufrufe in `src/` einführen (`CC-M13`).
- **Dokumentierter Altbestand (12 Produktdateien, nicht unaufgefordert anfassen):**
  `src/ansichten/{demozugaenge,einladungen,entwurfsmodell-steuerung,freigabeleiste,monatskorrektur,personalakte,selbststarts}.jsx`, `src/komponenten/{entwurfsansicht,raum-zugaenge}.jsx`, `src/app/abmelden.js`, `src/app/aktionen/stammdaten.js`, `src/lib/veraltet.js` (plus Node-Test-Fallback in `src/ui/rueckfrage.jsx`).
