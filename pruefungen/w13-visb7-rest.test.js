/* ==========================================================================
   W13-VISB7-REST — Regressionstest für VISB7-F05 (einzeilig scrollbare
   Betreiber-Unterleiste) und VISB7-F09 (eindeutige, bereits vorhandene
   Icons aus src/gestalt/icons.jsx in der Tablet-Navigation).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BEREICHE, NAV_BETREIBER, NAV_KUNDE } from "../src/app/navigation.js";
import { ICON_NAMEN } from "../src/gestalt/icons.jsx";
import { TABLET_NAV_ICONS, TabletNavigation } from "../src/tablet/TabletNavigation.jsx";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");
const ohneKommentar = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const FARB_RE = /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(/;
const FALLBACK_SVG_RE = /<rect x="4" y="4" width="16" height="16" rx="4"\/><circle cx="12" cy="12" r="2\.2"\/>/;

const NAV_SEL = 'html\\[data-v4-app\\] \\.unterleiste nav\\[aria-label="Ansichten in Betreiberkonsole"\\]';
const extrahiereNavIds = (html) => [...html.matchAll(/data-nav-id="([^"]+)"/g)].map((m) => m[1]);

describe("VISB7-F05: Betreiber-.unterleiste bleibt einzeilig und scrollbar", () => {
  const css = lies("src/crystal15/betreiber-mobil.css");
  const tabletCss = lies("src/tablet/tablet-module-betreiber.css");

  it("setzt flex-wrap: nowrap, overflow-x: auto, scroll-padding-inline, scrollbar-width: thin und white-space: nowrap", () => {
    expect(css).toContain('html[data-v4-app] .unterleiste nav[aria-label="Ansichten in Betreiberkonsole"]');
    expect(css).toMatch(new RegExp(`${NAV_SEL}\\s*\\{[^}]*flex-wrap:\\s*nowrap`));
    expect(css).toMatch(new RegExp(`${NAV_SEL}\\s*\\{[^}]*overflow-x:\\s*auto`));
    expect(css).toMatch(new RegExp(`${NAV_SEL}\\s*\\{[^}]*padding-right:\\s*48px`));
    expect(css).toMatch(new RegExp(`${NAV_SEL}\\s*\\{[^}]*scroll-padding-inline:\\s*24px 48px`));
    expect(css).toMatch(new RegExp(`${NAV_SEL}\\s*\\{[^}]*scrollbar-width:\\s*thin`));
    expect(css).toMatch(/\.unterleiste nav\[aria-label="Ansichten in Betreiberkonsole"\]\s*\.utab\s*\{[^}]*white-space:\s*nowrap/);
    expect(css).toMatch(/\.unterleiste nav\[aria-label="Ansichten in Betreiberkonsole"\]\s*\.utab\s*\{[^}]*flex-shrink:\s*0/);
  });

  it("erreicht html[data-v4-app]-Spezifität gegen tablet-module-betreiber.css und erhält min-height: 44px der Tablet-Tabs", () => {
    expect(tabletCss).toContain('html[data-v4-app] .unterleiste nav[aria-label="Ansichten in Betreiberkonsole"]');
    expect(tabletCss).toMatch(/html\[data-v4-app\] \.unterleiste \.utab\s*\{[^}]*min-height:\s*44px/);
    expect(css).not.toMatch(/\.unterleiste nav\[aria-label="Ansichten in Betreiberkonsole"\]\s*\.utab\s*\{[^}]*min-height:/);
    // betreiber-mobil.css muss in der Ladefolge nach tablet-module-betreiber.css liegen (main.jsx -> crystal15/index.js vor App.jsx)
    expect(lies("src/main.jsx")).toContain('import "./crystal15/index.js";');
    expect(lies("src/crystal15/index.js")).toContain('import "../tablet/tablet-module-betreiber.css";');
    expect(lies("src/ansichten/betreibermandanten.jsx")).toContain('import "../crystal15/betreiber-mobil.css";');
  });

  it("hat saubere Rückfälle für Kontrast-/Druckmodi mit html[data-v4-app]-Spezifität und enthält keine Farbliterale", () => {
    expect(css).toMatch(new RegExp(`@media \\(prefers-contrast:\\s*more\\),\\s*\\(prefers-reduced-transparency:\\s*reduce\\)\\s*\\{\\s*${NAV_SEL}\\s*\\{[^}]*mask-image:\\s*none`));
    expect(css).toMatch(new RegExp(`@media \\(forced-colors:\\s*active\\)\\s*\\{\\s*${NAV_SEL}\\s*\\{[^}]*scrollbar-color:\\s*CanvasText Canvas;[^}]*mask-image:\\s*none`));
    expect(css).toMatch(new RegExp(`@media print\\s*\\{\\s*${NAV_SEL}\\s*\\{[^}]*overflow:\\s*visible;[^}]*flex-wrap:\\s*wrap;[^}]*mask-image:\\s*none`));
    expect(FARB_RE.test(ohneKommentar(css))).toBe(false);
    expect(NAV_BETREIBER).toHaveLength(19);
  });
});

describe("VISB7-F09: TabletNavigation nutzt vorhandene, eindeutige Icons statt Fallback-Quadraten", () => {
  const gueltigeIcons = new Set(ICON_NAMEN);

  it("deckt alle Kunden- und Betreiber-Ansichten ausschließlich mit vorhandenen Icons aus src/gestalt/icons.jsx ab", () => {
    const alleIds = [...new Set([...NAV_KUNDE.map(([id]) => id), ...NAV_BETREIBER.map(([id]) => id)])];
    for (const id of alleIds) {
      expect(TABLET_NAV_ICONS[id], `fehlendes Icon für ${id}`).toBeDefined();
      expect(gueltigeIcons.has(TABLET_NAV_ICONS[id]), `unbekanntes Icon ${TABLET_NAV_ICONS[id]} für ${id}`).toBe(true);
    }
  });

  it("alle 19 Betreiber-Einträge sind eindeutig und jeder Bereich von BEREICHE hat eindeutige Icons", () => {
    const betreiberIcons = NAV_BETREIBER.map(([id]) => TABLET_NAV_ICONS[id]);
    expect(new Set(betreiberIcons).size).toBe(NAV_BETREIBER.length);
    for (const bereich of BEREICHE) {
      const icons = bereich.views.map(([id]) => TABLET_NAV_ICONS[id]);
      expect(new Set(icons).size, `Doppelung in Bereich ${bereich.id}`).toBe(icons.length);
    }
  });

  it("rendert in der Tablet-Rail alle 48 Kunden- und 19 Betreiber-Buttons ohne Fallback-Quadrat-Punkt-Icon", () => {
    const kundeIds = NAV_KUNDE.map(([id]) => id);
    expect(kundeIds).toHaveLength(48);
    const kundeHtml = renderToStaticMarkup(h(TabletNavigation, {
      eintraege: BEREICHE.flatMap((b) => b.views.map(([id, label]) => ({ id, label, gruppe: b.label }))),
      aktivId: "start",
      onAuswahl: () => {},
    }));
    expect(extrahiereNavIds(kundeHtml)).toEqual(kundeIds);
    expect(kundeHtml).not.toMatch(FALLBACK_SVG_RE);

    const betreiberIds = NAV_BETREIBER.map(([id]) => id);
    expect(betreiberIds).toHaveLength(19);
    const betreiberHtml = renderToStaticMarkup(h(TabletNavigation, {
      eintraege: NAV_BETREIBER.map(([id, label]) => ({ id, label, gruppe: "Betreiberkonsole" })),
      aktivId: "mandanten",
      onAuswahl: () => {},
    }));
    expect(extrahiereNavIds(betreiberHtml)).toEqual(betreiberIds);
    expect(betreiberHtml).not.toMatch(FALLBACK_SVG_RE);
  });
});
