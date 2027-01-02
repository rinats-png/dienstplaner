/* ==========================================================================
   CRYSTAL ICON SYSTEM & LANDSCAPE REGRESSION — Dauerhafter CI-Schutztest

   Prüft:
   - Exakt gepinnte Tabler-Icons-Version + MIT-Lizenzdatei vorhanden
   - Keine externen CDN-/Font-Referenzen in src/icons/, src/gestalt/, src/tablet/
   - Alle 7 verbindlichen Hauptnavigations-Icons (§ 5) im Register & renderbar
   - src/gestalt/stil.js blendet .bpille svg NICHT mehr aus
   - src/app/rahmen-stil.js erzwingt sichtbare eingeklappte Icons, scrollbare
     Seitenleiste, einzeilige Landscape-Unterleiste und >= 96 px scroll-padding
   - TabletNavigation.jsx enthält keine Inline-<svg> mehr & zeigt 99+ Badges
   - IconButton.jsx erzwingt aria-label und >= 44×44 px Touchziel
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CentricIcon,
  IconButton,
  NavIcon,
  ICON_REGISTER,
  HAUPTNAV_ICONS,
  TABLER_KOMPONENTEN,
} from "../src/icons/index.js";

const WURZEL = join(import.meta.dirname, "..");
const lies = (rel) => readFileSync(join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");
const alleDateien = (dir, out = []) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) alleDateien(p, out);
    else if (/\.(js|jsx|css)$/.test(name)) out.push(p);
  }
  return out;
};

describe("Crystal Icon System (Tabler Outline, MIT, lokal)", () => {
  it("package.json pinnt @tabler/icons-react exakt und LICENSE-TABLER-MIT.txt existiert", () => {
    const pkg = JSON.parse(lies("package.json"));
    const ver = pkg.dependencies?.["@tabler/icons-react"];
    expect(ver).toBeDefined();
    expect(ver).toMatch(/^\d+\.\d+\.\d+$/);
    expect(existsSync(join(WURZEL, "src/icons/LICENSE-TABLER-MIT.txt"))).toBe(true);
    expect(lies("src/icons/LICENSE-TABLER-MIT.txt")).toContain("MIT License");
  });

  it("keine externen CDNs, Google Fonts, @import url() oder Wildcard-Tabler-Imports", () => {
    for (const sub of ["src/icons", "src/gestalt", "src/tablet"]) {
      for (const file of alleDateien(join(WURZEL, sub))) {
        const txt = readFileSync(file, "utf8");
        expect(txt, file).not.toMatch(/cdn\.jsdelivr|unpkg\.com|cdnjs\.|fonts\.googleapis|@import\s+url\(/i);
        expect(txt, file).not.toMatch(/import\s+\*\s+as\s+\w+\s+from\s+["']@tabler\/icons-react["']/);
      }
    }
  });

  it("alle 7 verbindlichen Hauptnavigations-Icons (§ 5) sind zugeordnet und renderbar", () => {
    const soll = {
      heute: "layout-dashboard",
      planung: "calendar-week",
      anliegen: "checks",
      team: "users",
      auswertung: "clipboard-check",
      verwaltung: "settings",
      abmelden: "logout",
    };
    for (const [bereich, tabler] of Object.entries(soll)) {
      expect(HAUPTNAV_ICONS[bereich], bereich).toBe(tabler);
      expect(TABLER_KOMPONENTEN[tabler], tabler).toBeTruthy();
      const html = renderToStaticMarkup(React.createElement(NavIcon, { bereich }));
      expect(html, bereich).toContain("<svg");
      expect(html, bereich).toContain('aria-hidden="true"');
      expect(html, bereich).toContain('stroke="currentColor"');
      expect(html, bereich).toContain('width="22"');
      expect(html, bereich).toContain('height="22"');
    }
  });

  it("jeder Eintrag in ICON_REGISTER verweist auf eine vorhandene Tabler-Komponente", () => {
    for (const [name, eintrag] of Object.entries(ICON_REGISTER)) {
      expect(TABLER_KOMPONENTEN[eintrag.tabler], `${name} -> ${eintrag.tabler}`).toBeTruthy();
      const html = renderToStaticMarkup(React.createElement(CentricIcon, { name }));
      expect(html, name).toContain("<svg");
      expect(html, name).toContain('stroke="currentColor"');
    }
  });

  it("IconButton erzwingt aria-label und >= 44×44 px Touch-Ziel", () => {
    const html = renderToStaticMarkup(React.createElement(IconButton, { icon: "plus", label: "Person hinzufügen" }));
    expect(html).toContain('aria-label="Person hinzufügen"');
    expect(html).toContain("min-width:44px");
    expect(html).toContain("min-height:44px");
    expect(html).toContain("<svg");
  });

  it("TabletNavigation.jsx enthält keine Inline-<svg> mehr und deckelt kollabierte Badges bei 99+", () => {
    const src = lies("src/tablet/TabletNavigation.jsx");
    expect(src).not.toContain("<svg");
    expect(src).toContain('"99+"');
    expect(src).toContain("tc-nav-abzeichen-kompakt");
  });

  it("W5-W10: contrast ist registriert; Antragsglas & TabletMonatsplanWerkzeugleiste nutzen CentricIcon", () => {
    expect(ICON_REGISTER.contrast?.tabler).toBe("contrast");
    expect(TABLER_KOMPONENTEN.contrast).toBeTruthy();

    const antragsglas = lies("src/crystal15/Antragsglas.jsx");
    expect(antragsglas).not.toContain("<svg");
    expect(antragsglas).toContain('<CentricIcon name="arrow-right" size={22} strokeWidth={1.7} />');
    expect(antragsglas).toContain('className="c15-antragsglas__pfeil"');

    const werkzeugleiste = lies("src/tablet/TabletMonatsplanWerkzeugleiste.jsx");
    expect(werkzeugleiste).not.toContain("⚠"); // kollision-ok: konkretes Emoji-Warnzeichen im Button-Markup
    expect(werkzeugleiste).toContain('<CentricIcon name="alert-triangle" size={16} strokeWidth={1.7} />');
  });

  it("W5-W10: website/build.py nutzt Tabler-Outline-Pfade für IKONEN und THEMA_KNOPF ohne Inline-Style", () => {
    const py = lies("website/build.py");
    const ikonenBlock = /IKONEN = \{([\s\S]*?)\n\}/.exec(py);
    expect(ikonenBlock).not.toBeNull();
    expect(ikonenBlock[1]).not.toMatch(/style=/i);
    for (const key of ["kalender", "zurueck", "weiter", "pfeil", "rotation", "team", "antrag", "haken", "warnung"]) {
      expect(ikonenBlock[1], key).toContain(`"${key}": '<path d="`);
    }
    expect(ikonenBlock[1]).not.toMatch(/<(rect|circle)\b/);

    const themaBlock = /THEMA_KNOPF = \(([\s\S]*?<\/button>'\))/.exec(py);
    expect(themaBlock).not.toBeNull();
    const thema = themaBlock[1];
    expect(thema).not.toMatch(/style=/i);
    expect(thema).not.toMatch(/<circle\b/);
    for (const cls of ["tk-system", "tk-hell", "tk-dunkel"]) {
      expect(thema, cls).toContain(`class="${cls}"`);
    }
    expect(py).toContain(".thema-knopf svg{width:20px; height:20px; fill:none; stroke:currentColor; stroke-width:1.75; stroke-linecap:round; stroke-linejoin:round}");
    expect(thema.match(/aria-hidden="true" focusable="false"/g)).toHaveLength(3);
  });
});

describe("Responsive Landscape Root-Cause-Schutz (Pixel 10 Pro XL)", () => {
  it("src/gestalt/stil.js blendet .bpille svg bei 1025-1199px NICHT mehr aus", () => {
    const stil = lies("src/gestalt/stil.js");
    expect(stil).not.toMatch(/\.bpille\s+svg\s*\{\s*display\s*:\s*none/i);
  });

  it("src/app/rahmen-stil.js erzwingt sichtbare Icons, scrollbare Seitenleiste und einzeilige Landscape-Unterleiste", () => {
    const css = lies("src/app/rahmen-stil.js");
    expect(css).toContain(".leiste-zu .seitenleiste .bereiche .bpille svg{display:block !important;");
    expect(css).toContain(".seitenleiste .snav{flex:1 1 auto; min-height:0; overflow-y:auto;");
    expect(css).toContain(".unterleiste nav{flex-wrap:nowrap !important; overflow-x:auto !important;");
    expect(css).toContain("html:has(.kopfblock){scroll-padding-top:calc(96px + env(safe-area-inset-top));}");
    expect(css).toContain(".tourleiste{bottom:calc(6px + env(safe-area-inset-bottom)) !important;");
  });

  it("src/gestalt/rahmen.jsx nutzt alle verbindlichen §-5-Hauptnavigations-Icons", () => {
    const rahmen = lies("src/gestalt/rahmen.jsx");
    for (const key of ["layout-dashboard", "calendar-week", "checks", "users", "clipboard-check", "settings"]) {
      expect(rahmen, key).toContain(`"${key}"`);
    }
    expect(rahmen).toContain("<NavIcon ");
  });
});
