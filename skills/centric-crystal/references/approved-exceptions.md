# Freigegebene Ausnahmen, Altlasten-Baseline & Ungeklärte Konflikte (`approved-exceptions.md`)

Alle Einträge hier entsprechen dem verifizierten Ausgangsstand (`3ed7528e25d40e70403175543eb0d949c1909734`). **`auto_update_forbidden: true`** — weder automatische Bereinigungen noch stille Erweiterungen sind ohne Betreiberfreigabe erlaubt!

## 1. Gepinnte Allowlists (`pruefungen/cr14-crystal-waechter.test.js`)

- **Alt-Petrol (`ALT_PETROL_ALLOWLIST`, 2 Produktdateien):**
  - `src/lib/aushang.js:23-24` (Remap-Keys `"#017070"` -> `"#1f4e99"`, `"#0f766e"` -> `"#126369"` für Altbestandsdaten)
  - `src/pruefung.jsx:5043,5049` (lazy interne Selbsttest-Kopie `leererMandant()`)
  - Doku-Vergleichstabelle: `website/README-QUELLE.md:159,172,176`
- **Schrift-Ausnahme (`SCHRIFT_AUSNAHMEN`):**
  - `src/pruefung.jsx:56` (`const FONT = "'Instrument Sans', ..."`, interne Selbsttest-Kopie)

## 2. Dokumentierte Altlasten in `rules/baseline-existing.json`

- **Schrift-Altlast (`schrift_ausnahmen`):** `src/pruefung.jsx:1390` (interne Selbsttest-Kopie: eingebetteter Word/HTML-Export mit `Calibri,Arial,sans-serif`, Bestandsschutz — zusätzlich zu `SCHRIFT_AUSNAHMEN` `src/pruefung.jsx:56`).
- **Fokus-Altlast (`fokus_altlasten`, `CC-M08`):** `src/App.jsx:617` (vorbestehende Modal-Container-Regel `.sheet-back > .blatt { outline: none }`, Bestandsschutz, Fokus auf Dialog-Inhalt).
- **12 Bestandsdateien mit `window.confirm` / `window.prompt` (neue Aufrufe via `CC-M13` verboten):**
  `src/ansichten/{demozugaenge,einladungen,entwurfsmodell-steuerung,freigabeleiste,monatskorrektur,personalakte,selbststarts}.jsx`, `src/komponenten/{entwurfsansicht,raum-zugaenge}.jsx`, `src/app/abmelden.js`, `src/app/aktionen/stammdaten.js`, `src/lib/veraltet.js` (plus Node-Test-Fallback in `src/ui/rueckfrage.jsx`).
- **11 Dateien mit `--c-ueberlagerung`:** `src/App.jsx:614`, `src/gestalt/stil.js:428`, `src/ui/geraete.js:111`, `src/rechtstexte.jsx:376`, `src/komponenten/demo-registrierung.jsx:52`, `src/ansichten/{ablauf,bestaetigungsfrage,fenster,kommandoleiste,speicherlage,teilkonflikt}.jsx`.
- **4 Dateien mit `C.violet` (gemappt auf `f.info` in `v4AlsAltePalette`):** `src/gestalt/ansichten.jsx:29`, `src/gestalt/bausteine.jsx:19`, `src/gestalt/stil.js:39`, `src/pruefung.jsx:7446`.
- **6 Mikro-`borderRadius`-Literale (`1–4 px`):** `src/gestalt/bausteine.jsx:62,76,151`, `src/ui/diagramme.jsx:128`, `src/ansichten/monatsplan.jsx:280`, `src/ansichten/jahresansicht.jsx:150`.
- **Historische Legacy-Ablagen (nur Doku/Referenz):** `design/v4-glass/`, `design/app/stil.css`, `design/canvas/`, `design/referenz/`.
- **Motion-/Perf-Bestandshinweise:** `src/crystal15/CrystalFormen.jsx:266-289` (`setForm` in `rAF`), `src/app/rahmen-stil.js:182` & `src/tablet/tablet-crystal.css:324` (`width`-Transition), `src/crystal15/betreiber-mobil.css:366-380`, `src/crystal15/kaufmaennisch.css:50`, `src/crystal15/arbeitsflaechen.css:320,445` (über globalen `App.jsx`-Reset abgedeckt).

## 3. Offene Designkonflikte (`E1`–`E7` — `status: ungeklaert`, `severity: INFO`)

| ID | Thema | Quelle | Status |
|---|---|---|---|
| `E1` | Avatar-Kürzel Seitenleiste (`r.kurz`) vs. Kopfzeile (Initialen) | `src/App.jsx:2224` vs. `:2245` (+ 4 Pin-Tests) | `ungeklaert` |
| `E2` | Env-Name `CENTRIC_AUSFALLKETTE_AN` im Admin-UI | `AutomatikEinstellungen.jsx:217,237`, `einstellungen.js:79` | `ungeklaert` |
| `E3` | `betr-selbststarts` Doc-Pfad & 19-Tab-Unterleiste | `betreibercodes-lage.mjs:25`, `betreiber-mobil.css:329-380` | `ungeklaert` |
| `E4` | 7 codeseitig gesperrte Ansichten der 425-Matrix | `FREIGEGEBENER_STAND=null`, `SELBSTBUCHUNG_FREIGEGEBEN=false` | `ungeklaert` |
| `E5` | Verwaiste Parallel-Bibliothek `src/v4/komponenten.jsx` | `v4-tokens.test.js`, `v4-inventar.test.js` | `ungeklaert` |
| `E6` | `DESIGN.md` `version: alpha` / veralteter Kommentar `tokens.js:47-49` | `DESIGN.md:2`, `src/v4/tokens.js:47-49` | `ungeklaert` |
| `E7` | Hell-Filter `blur(16px)/112%` vs. `V4_GLAS`/`glas-renderer.js` `19px/150%` | `src/v4/tokens.js:255` vs. `:106,292`, `glas-renderer.js:52-69` | `ungeklaert` |
