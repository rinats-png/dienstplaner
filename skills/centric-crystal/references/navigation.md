# Navigation, Rollen & Schnellsuche (`navigation.md`)

## Desktop-Seitenleiste (`>= 1025px`)

- **Maße & Stil (`src/app/rahmen-stil.js`, `src/App.jsx`):** Schwebende dunkle Glas-Seitenleiste (`.seitenleiste`, `--leiste-b: 252px`, `12px` Randabstand, `--v4-r-kachel: 24px`, `z-index: 40`).
- **Einklappbar auf `72px` (`.leiste-zu`):** `48×48px` Icon-Pillen, `22px` Tabler-Icons (`HAUPTNAV_ICONS`, 8 Schlüssel in `src/icons/register.js`), `.bname` als sr-only Text, Zähler auf `99+` gedeckelt; Zustand lokal in `centric.seitenleiste`.
- **Einträge:** `.bpille` / `.slink` mit `44px` Mindesthöhe (`38px` in `.dicht`), aktiver Eintrag mit `aria-current="page"`, `3px` Akzentbalken `--v4-akzent-auf-dunkel` links und `--sl-an`-Füllung.
- **Fokusmodus (`.sw-root.fokus`):** Seitenleiste per `translateX` + `visibility: hidden` vollständig aus Sicht- und Tab-Reihenfolge entfernt.
- **Kopfblock & Unterleiste:** Sticky `.kopfblock.c15-kopf` (`--kopf-hoehe: 64px`) + `.unterleiste` (`--unter-hoehe: 48px`) mit `.utab`-Pillen.

## Tablet & Mobile Navigation (`<= 1024px`)

- **Leitung/Planung (`<= 1024px`):** Seitenleiste wird zur Ein-/Ausklapp-Schublade (`.seitenleiste.offen` + `.seiten-abdunkelung`, `z-index: 39`, `blur(6px)`, `seitenleisteFokus`); zusätzlich schwebende Glas-`.tabbar` unten (`safe-area-inset-bottom`, Pillenradius). Keine doppelte Navigation (`e2e/crystal-schale.spec.mjs`).
- **Mitarbeiter-Telefonschale (`.m-schale`):** Sticky `.m-kopf` oben und schwebende Glas-`.m-tabs` unten (`min-height: 48px` pro Tab).
- **Tablet-Crystal-Schicht (`src/tablet/`):** `.tc-shell` / `.tc-nav-rail` (`TabletNavigation.jsx`, `useGeraeteklasse.js`).
- **Sprungmarke:** `.sprung` (`z-index: 100`, `top: 8px` bei Fokus) springt direkt in `<main>`.

## Rollen, Schnellsuche & offene Konflikte (`ungeklaert`)

- **Rollen & Rechte:** Navigation folgt strikt `src/app/navigation.js` & `RECHTEMATRIX.md`; `Ladefehlerseite` bietet niemals einen Rollenwechsel an (`DESIGN.md:854`).
- **Schnellsuche (`src/ansichten/kommandoleiste.jsx`):** `z-index: 95`, ohne Öffnungs-/Schließ-Verzögerung (`0 ms` gemäß Frequenz-Gate).
- **Offener Konflikt `E1` (`ungeklaert`):** Avatar-Kürzel `pers-betrieb` / `pers-betrieb-planer` — Seitenleiste zeigt Rollenkürzel (`"OL"`/`"PL"`, `src/App.jsx:2224`), Kopfzeile persönliche Initialen (`"IS"`/`"OD"`, `src/App.jsx:2245`). Änderung erfordert Betreiberentscheidung + Synchronisation von 4 Pin-Tests.
- **Offener Konflikt `E3` (`ungeklaert`):** `betr-selbststarts` zeigt Warnhinweis mit Doc-Pfad (`server/lib/betreibercodes-lage.mjs:25`) und rechts scrollbare 19-Tab-Betreiber-Unterleiste (`src/crystal15/betreiber-mobil.css:329-380`).
- **Unerreichbare Zweige (dokumentiert):** `sys-schmal-hinweis` (`App.jsx:2020-2030`) und `sys-kein-zugriff-betrieb` (`App.jsx:759`).
