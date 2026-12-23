# Herkunft, Lizenzen & Nachweis eigenständiger Ableitung (`provenance/SOURCES.md`)

Dieser Skill (`centric-crystal 1.0.0`) ist eine eigenständige CENTRIC-Spezifikation. Es bestehen **0 externe Runtime-Abhängigkeiten**; keine fremden Pakete, CLIs, Hooks oder Remote-Services werden installiert oder aufgerufen.

## Externe Wissensquellen (statisch auditiert am `2026-12-23`)

| Quelle | Repo-URL | Geprüfter Commit-SHA | Lizenz | Verwendung in `centric-crystal` |
|---|---|---|---|---|
| **Better Interface** (`jakubkrehel/skills`) | `https://github.com/jakubkrehel/skills` | `2c72762dbc0c87b787ee4ec3e8c9de2579e57c5a` | **MIT** (`Copyright (c) 2026 Jakub Krehel`) | Eigenständige Ableitung von Review-Disziplin (Evidenz `pfad:zeile`, `Not verified`/`NOT_RUN`-Ehrlichkeit, `HIGH`-Eskalation, Fix-Leiter, Flex-/Grid-Schrumpfschutz `min-width: 0`, Kontrast auf Alpha-Flächen). |
| **Interface Design** (`dammyjay93/interface-design`) | `https://github.com/dammyjay93/interface-design` | `2f9be3206855bcb2d1d0af262c8bae25cba6658d` | **MIT** (`Copyright (c) 2026 Damola Akinleye`) | Eigenständige Ableitung von Deslop-Schutz („What is NOT slop“), Zwei-Pass-Review, konzentrischen Radien (advisory), `tabular-nums`, vollständigen UI-States. |
| **Baseline UI** (`ibelick/skills`) | `https://github.com/ibelick/skills` | `301548b627b2415413756e85203f1cd1d47b77b4` | **MIT** (`Copyright (c) 2026 Julien Thibeaut`) | Eigenständige Ableitung technischer Hygiene-Regeln (Paste nie blockieren, `100dvh`/`safe-area-inset` advisory, kein `will-change` auf Dauer, kein animiertes `backdrop-filter`). |
| **Emil Kowalski Skills** (`emilkowalski/skills`) | `https://github.com/emilkowalski/skills` | `82d613b20ae1ef6e8c1951232d8f8edabf784f95` | **MIT** (`Copyright (c) 2026 Emil Kowalski`) | Eigenständige Ableitung von Motion-Zurückhaltung (Frequenz-Gate `100+/Tag -> 0 ms`), Frame-Budget `16,7/8 ms`, kein `transition: all`, `transition: none` beim Drag, kein `setState` in `requestAnimationFrame`, Unterbrechbarkeit. |
| **Transitions.dev** (`Jakubantalik/transitions.dev`) | `https://github.com/Jakubantalik/transitions.dev` | `b5a62e101c4dab56a63be5fd7839378131ebbeb7` | **Dual-License** (Tooling: MIT; Rezepte/Skills: Custom Transitions.dev License) | **Eigenständige Prinzipien-Ableitung ohne Textübernahme (siehe unten):** Nur abstrakte Prinzipien (z. B. Open/Close-Asymmetrie, `0 ms` Fokusring, 300-ms-Spinner-Delay); **0** übernommene Texte, **0** CSS/JS-Snippets, **0** Pro-Inhalte. |

## MIT-Lizenzhinweise (4 MIT-Quellen)

Für Konzepte aus den vier oben genannten MIT-Repositories wird hiermit die Herkunft dokumentiert (`Permission is hereby granted, free of charge...` unter Erhalt der genannten Copyright-Vermerke). Sämtliche Regeln, Referenzen und Workflows in `centric-crystal` sind eigenständig für CENTRIC Crystal 1.5 neu formuliert; Code- oder Textkopien aus den Upstream-Repositories finden nicht statt.

## Eigenständige Prinzipien-Ableitung ohne Textübernahme zu `Jakubantalik/transitions.dev`

- **Keine wörtliche Übernahme:** Es wurden **keine** Texte, Markdown-Dateien, CSS-Variablen (`--t-*`/`--motion-*`), Rezepte (`t-*`) oder Pro-Platzhalter aus `transitions.dev` kopiert oder umverpackt.
- **Keine Pro-Inhalte:** Sämtliche Pro-/Business-Funktionen und Pro-Rezepte von `transitions.dev` sind ausgeschlossen.
- **Tooling gesperrt:** Die Pakete `transitions-agent`, `transitions-dev`, `transitions-refine` sowie Remote-MCP-/Fix-APIs von `transitions.dev` dürfen im CENTRIC-Umfeld weder installiert noch ausgeführt werden (Vertraulichkeits- und Lizenzschutz).

## Übernommen vs. Verworfen (Kompaktübersicht)

| Bereich | Eigenständig für Crystal 1.5 adaptiert | Strikt verworfen / verboten |
|---|---|---|
| **Architektur & Stack** | Evidenz `pfad:zeile`, `NOT_RUN`-Pflicht, Fix-Leiter, Native HTML zuerst | Tailwind CSS, `cn`/`tw-animate-css`, `motion/react`, `Base UI`-Zwang, `.interface-design/system.md` |
| **Farben & Flächen** | Gemessener Alpha-Kontrast, keine Roh-Hex-Streuung, 4-stufige Text-Hierarchie | Ein-Akzent-Dogma (`60/30/10`), Gradient-/Glow-Verbote, Depth-Monokultur, `oklch()`-Refaktorierung |
| **Typografie & Dichte** | `tabular-nums`, `text-wrap: balance`, iOS-`16px`-Input-Regel, dichte Roster-Matrix (`24×24px` Baseline) | Upstream-Verbot von `Geist` + `Instrument Sans`, `letter-spacing`-Verbot, pauschale `44px`-Zellpflicht, Weißraum-Inflation |
| **Motion & Perf** | `100+/Tag -> 0 ms`, `16,7/8 ms` Budget, kein `transition: all`, `transition: none` beim Drag, Open/Close-Asymmetrie (eigenständige Prinzipien-Ableitung ohne Textübernahme), harter `reduced-motion`-Reset (`App.jsx:650-657`) | Animierter `blur()`, prophylaktisches `will-change`, FLIP auf Massentabellen, `setState` in `rAF`, `transitions-ds`-Distanz-only-Reset |
| **Sicherheit & Tools** | Reine statische Markdown-/JSON-Specs + lokaler `crystal-guard.mjs` | `upskill`, `afk`, `viewport-audit`, `explain-interface`, `find-references`, `session-reels`, `transitions-agent`/`-dev`/`-refine` |
