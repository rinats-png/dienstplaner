/* ==========================================================================
   PR #801 — Regressionstests für Landscape-P1/P2-Fixes und zwei Realbugs
   (Offlineleiste bei Live-200, PostenUebersicht nichtBewertbar / null-Wert).
   Keine Uhr im Prüfwert, kein Netz, kein Browser.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { rahmenStil } from "../src/app/rahmen-stil.js";
import { PostenUebersicht } from "../src/module/posten.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");
const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("PR #801: Landscape-Layout, Kopfzeile, Unterleiste und Paketkarte", () => {
  it("rahmen-stil.js setzt pin-freie Flex-Spalten für Dialoge im Querformat (448 px)", () => {
    const rs = rahmenStil();
    expect(rs).toContain(".sheet-back{padding:8px max(12px, env(safe-area-inset-right)) 8px max(12px, env(safe-area-inset-left));}");
    expect(rs).toContain(".sheet-back > .blatt{max-height:calc(100dvh - 16px - env(safe-area-inset-top) - env(safe-area-inset-bottom)); display:flex; flex-direction:column; overflow:hidden; padding-bottom:0;}");
    expect(rs).toContain(".sheet-back > .blatt > div:first-child{flex:0 0 auto; padding:12px 18px !important;}");
    expect(rs).toContain(".sheet-back > .blatt > div:nth-child(2){flex:1 1 auto; min-height:0; overflow-y:auto; padding:14px 18px !important; overscroll-behavior:contain;}");
    expect(rs).toContain('[role="dialog"][aria-modal="true"]:has(> .blatt){max-height:none; overflow-y:auto;');
    expect(rs).toContain('[role="dialog"][aria-modal="true"]:has(> .blatt) > .blatt{max-height:calc(100dvh - 16px - env(safe-area-inset-top) - env(safe-area-inset-bottom)); margin:auto; display:flex; flex-direction:column; overflow-y:auto;}');
    expect(rs).not.toContain('[role="dialog"][aria-modal="true"]{max-height:');
  });

  it("rahmen-stil.js hält den Landscape-Kopf opak ohne Glas-/Animations-Durchscheinen und nutzt 112 px Scroll-Puffer", () => {
    const rs = rahmenStil();
    expect(rs).toContain("html[data-v4-app] .sw-root:not(.feldmodus) .kopfblock.c15-kopf{background-color:var(--v4-flaeche); background-image:none; animation:none; -webkit-backdrop-filter:none; backdrop-filter:none; border-bottom:1px solid var(--v4-line-soft);}");
    expect(rs).not.toContain("background-color:color-mix(in srgb, var(--v4-flaeche) 94%, transparent)");
    expect(rs.match(/@supports \(color: color-mix\(in srgb, red 50%, blue\)\)/g)).toHaveLength(2);
    expect(rs).toContain("html:has(.kopfblock){scroll-padding-top:calc(96px + env(safe-area-inset-top));}");
    expect(rs).toContain("html[data-v4-app]:has(.kopfblock){scroll-padding-top:calc(112px + env(safe-area-inset-top));}");
    expect(rs).toContain(':root[data-v4-app] main.bereich > :is([role="status"], [role="alert"], section, h2, h3){scroll-margin-top:calc(112px + env(safe-area-inset-top));}');
    expect(rs).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/i);

    const autoCss = lies("src/crystal15/automatisierung-ui.css");
    expect(autoCss).not.toMatch(/scroll-margin-top:\s*(?:76|84)px;/);
    expect(autoCss.match(/scroll-margin-top:\s*calc\(112px \+ env\(safe-area-inset-top, 0px\)\);/g)).toHaveLength(3);
  });

  it("Betreiber-.unterleiste entspannt scroll-snap, setzt 32px 48px Puffer und reagiert auf resize", () => {
    const css = lies("src/tablet/tablet-module-betreiber.css");
    expect(css).toContain("scroll-snap-type: none;");
    expect(css).toContain("scroll-snap-align: none;");
    expect(css).toContain("scroll-padding-inline: 32px 48px;");
    expect(css).toContain("min-height: 44px;");

    const rahmen = lies("src/gestalt/rahmen.jsx");
    expect(rahmen).toContain("a.offsetLeft - 40");
    expect(rahmen).toContain("a.offsetLeft + a.offsetWidth + 56");
    expect(rahmen).toContain('window.addEventListener("resize", aus)');
    expect(rahmen).toContain('window.removeEventListener("resize", aus)');
  });

  it("crystal.css ordnet aktive Branchenpaketkarten ohne Farb-Literale per CSS-Grid an", () => {
    const css = lies("src/crystal15/crystal.css");
    const start = css.indexOf("/* === PR801:");
    const ende = css.indexOf("/* === W17C-CR-REST-POLISH === */");
    expect(start).toBeGreaterThan(-1);
    expect(ende).toBeGreaterThan(start);
    const block = css.slice(start, ende);
    expect(block).toContain(':root[data-v4-app] .zweispaltig > div > .karte > div:has(> div > div > .schalter[aria-label^="Paket "])');
    expect(block).toContain("grid-template-columns: minmax(0, 1fr) minmax(150px, auto);");
    expect(block).toContain("@media (max-width: 640px)");
    expect(block).toContain("grid-template-columns: minmax(0, 1fr);");
    expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/i);
  });
});

describe("PR #801: Realbugs Offlineleiste & PostenUebersicht", () => {
  it("App.jsx löscht das Offline-Banner nach frischer Live-Antwort (ausSpeicher === false)", () => {
    const app = lies("src/App.jsx");
    expect(app).toContain("if (ausSpeicher) setOffline({ geholt }); else if (ausSpeicher === false) setOffline(null);");
  });

  it("PostenUebersicht zeigt nicht bewertbare Einteilungen sichtbar an und posten-pflege.js fängt null ab", () => {
    const datum = "2026-11-14";
    const basis = {
      objekte: [{ id: "o1", name: "Werk Nord", posten: [{ id: "p1", name: "Tor 1", soll: { F: 2 } }, { id: "p2", name: "Tor 2", soll: { F: 1 } }] }],
      dienstarten: [{ id: "F", name: "Frühdienst", start: "06:00", ende: "14:00" }],
    };
    const pA = { id: "a", vorname: "Ada", nachname: "Alpha" };
    const pB = { id: "b", vorname: "Ben", nachname: "Beta" };

    const eins = text(h(PostenUebersicht, {
      m: { ...basis, postenPlan: { [`a|${datum}`]: [{ posten: "p1" }, { ab: "23:00", posten: "p2" }] } },
      datum, dienstId: "F", personenImDienst: [pA],
    }));
    expect(eins).toContain("0 von 2 besetzt — es fehlen 2 Personen — 1 Einteilung nicht bewertbar (Ada Alpha)");

    const zwei = text(h(PostenUebersicht, {
      m: { ...basis, postenPlan: {
        [`a|${datum}`]: [{ posten: "p1" }, { ab: "23:00", posten: "p2" }],
        [`b|${datum}`]: [{ posten: "p1" }, { ab: "22:00", posten: "p2" }],
      } },
      datum, dienstId: "F", personenImDienst: [pA, pB],
    }));
    expect(zwei).toContain("2 Einteilungen nicht bewertbar (Ada Alpha, Ben Beta)");

    expect(lies("src/module/posten-pflege.js")).toContain('value: aktuell == null ? "" : aktuell');
  });
});
