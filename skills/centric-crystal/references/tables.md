# Tabellen, Kalender & Dienstplanraster (`tables.md`)

## Opazitätsgebot & Typografie (Pflicht)

- **Kein Glas auf Tabellen:** `table`, `.plan-tabelle` und sich wiederholende Raster erhalten ausdrücklich **kein** `backdrop-filter` (`background-color: var(--c15-plan-flaeche, var(--v4-flaeche))`, `th` auf `var(--c15-plan-kopf, var(--v4-flaeche-still))`).
- **`tabular-nums`:** Alle Stunden, Salden, Datumsangaben und Zähler in Tabellen und Planzellen tragen `font-variant-numeric: tabular-nums` (`.c15-zahl`, `.zeit-ziffern`).

## Standardtabellen (`table.raster`) & Kompakte Planraster (`table[role="grid"]`)

- **Standardtabelle (`table.raster`):** `border-collapse: separate; border-spacing: 0`, sticky `thead th` (`position: sticky; top: 0; z-index: 2`, `11.5px` Versalien, `--v4-dim`), Zeilenhöhe `var(--zeile)` (`48px`, `.dicht`: `36px`), Unterlinie `1px solid var(--v4-line-soft)` (`--v4-line-stark` im `feldmodus`), Zeilen-Hover `bg`, Auswahl `[data-gewaehlt="1"]` auf `accentLight`.
- **Monats-, Einsatz- und Jahresansicht (`.mp-kompakt`, `.ep-kompakt`, `.ja-kompakt`):**
  - `main.bereich` erweitert sich für kompakte Planansichten auf `min(100%, 1920px)` ab `1800px` und `min(100%, 2480px)` ab `2200px` (`src/app/start-stil.js`).
  - Bei `1200–1519px` passen alle 31 Tagesköpfe des Monatsplans ohne horizontalen Scroll; die Werkzeugleiste bleibt bis `1799px` einzeilig.
  - **Fixierte Köpfe & Mitarbeiterspalte:** Sticky Kopfzeile (`z-index: 3`) und sticky erste Mitarbeiterspalte (`z-index: 4`).
  - **Tastaturführung (`src/ui/raster.js`):** `zelleBedienbar` mit `role="gridcell"`, genau eine Zelle mit `tabIndex={0}`, Navigation per Pfeiltasten, `Home`/`End`, `PageUp`/`PageDown`, Auslösung per `Enter`/`Space`.

## Dienstplanzellen & Fachsemantik (Dienstplan-Dichteschutz § 7)

- **Hohe Informationsdichte:** Dienstplanzellen (`Planzelle`, `.leerzelle` mit `--v4-r-klein: 8px`, `min-height: 34px` Desktop / `44px` `<= 560px`) dürfen **nicht** zugunsten generischer Weißraum-Regeln aufgebläht werden.
- **Tag-, Nacht- & monatsübergreifende Dienste:** Schichtfarben (`frueh`, `spaet`, `nacht` + `*Flaeche`) sowie nutzerdefinierte Dienstartfarben werden kontrastkorrigiert dargestellt (`aufhellenBis()`/`lesbar()` im Dark Mode, `planzellenSchrift()` im Light Mode).
- **Abwesenheiten, Qualifikationen, Unter-/Überbesetzung, Konflikte:**
  - Nie allein über Farbe kodieren! Statuspillen und Besetzungsbalken kombinieren Farbe mit Symbol (`▲`, `◆`, Haken, `!`), Zahl und Klartext (`DESIGN.md:801-805`).
  - Fehlerhafte/unterbesetzte Kacheln tragen Signal-Ränder (`danger` / `warn`, `2px` bei `.karte-alarm`).
- **Leere Planzelle:** Muss immer ein aussagekräftiges `aria-label` (z. B. „Freie Zelle besetzen“) tragen.

## Querscroll & Mobile Karten-Stapelung

- **Querscroll (`.scrollbereich`):** `overscroll-behavior-x: contain`, fokussierbar (`tabIndex` + Fokusrahmen), darunter `.scrollhinweis` bis `1024px`.
- **Responsive Stapelung (`table.raster-stapel`):** Löst sich bei `<= 480px` in vertikale Kartenzeilen auf (`thead` per `.nurLeser` zugänglich, jede Zelle beschriftet über `td::before { content: attr(data-label) }`).
- **Große Listen:** `.personenraster .kachel-karte:not(.c15-glas)` und `.befund-zeile` nutzen `content-visibility: auto` und kein `backdrop-filter` (`crystal.css:512-521`).
