/* ==========================================================================
   Einführung als modaler Dialog (W1-Livelauf, Befund 6, 2026-12-03)

   Das Einführungs-Overlay (src/ansichten/ablauf.jsx, Einfuehrung) legte sich über die ganze Anwendung, war aber für
   Hilfsmittel kein Dialog: kein role="dialog", kein aria-modal, der Fokus blieb hinter dem Overlay, Escape tat nichts.
   Jetzt nach dem Muster der übrigen Blätter (src/ui/dialogfokus.js, WP-40): role="dialog", aria-modal="true",
   tabIndex -1 am Blatt, Name aus der Schrittüberschrift, Beschreibung aus dem Schritttext; Fokus hinein, Tab bleibt
   darin, Escape schließt — wie „Überspringen“ (sonst öffnete die Anwendung die unerledigte Einführung sofort wieder),
   der Fokus kehrt zurück. Ein DOM gibt es in vitest nicht: Verhalten über den gemeinsamen Hook (wp40-zugaenglichkeit),
   Verdrahtung über Quelltext und statisches Rendern.

   Aufruf: npx vitest run pruefungen/w2-einfuehrung-dialog.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { demobestand } from "../src/lib/fachlogik.js";
import { Einfuehrung } from "../src/ansichten/ablauf.jsx";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const rumpf = () => {
  const q = lies("src/ansichten/ablauf.jsx");
  const a = q.indexOf("export function Einfuehrung(");
  return q.slice(a, q.indexOf("\n/* ----", a));
};

describe("Einführung: modaler Dialog", () => {
  const akt = new Proxy({}, { get: () => () => {} });
  const html = () => {
    const db = demobestand();
    const m = db.mandanten[0];
    const p = m.personen.find((x) => x.rolle === "planer") || m.personen[0];
    return renderToStaticMarkup(h(Einfuehrung, { sitz: { rolle: p.rolle, db, mandant: m, person: p }, akt, gehZu() {}, onClose() {} }));
  };

  it("Render: genau ein Dialog mit aria-modal, tabIndex -1, Name aus der Überschrift, Beschreibung aus dem Text", () => {
    const x = html();
    expect(x.match(/role="dialog"/g)).toHaveLength(1);
    const kopf = /<div[^>]*role="dialog"[^>]*>/.exec(x)[0];
    expect(kopf).toContain('aria-modal="true"');
    expect(kopf).toContain('tabindex="-1"');
    const name = /aria-labelledby="([^"]+)"/.exec(kopf)[1];
    const beschr = /aria-describedby="([^"]+)"/.exec(kopf)[1];
    expect(x).toMatch(new RegExp(`<h2[^>]*id="${name}"`));
    expect(x).toMatch(new RegExp(`<p[^>]*id="${beschr}"`));
    /* Der Dialog ist das Blatt, nicht der abgedunkelte Hintergrund. */
    expect(kopf).toContain('class="blatt"');
  });

  it("Fokusführung und Escape über den gemeinsamen Hook; Escape wirkt wie „Überspringen“", () => {
    const r = rumpf();
    expect(lies("src/ansichten/ablauf.jsx")).toMatch(/import \{ useDialogFokus \} from "\.\.\/ui\/dialogfokus\.js";/);
    expect(r).toMatch(/const ueberspringen = \(\) => \{ akt\.einfuehrungFertig\(\); onClose\(\); \};/);
    expect(r).toContain("useDialogFokus(blatt, true, ueberspringen);");
    expect(r).toMatch(/ref=\{blatt\}/);
    expect(r).toMatch(/onClick=\{ueberspringen\}>Überspringen<\/Btn>/);
  });

  it("der Hook selbst: Fokus hinein, Tab bleibt im Blatt, Escape schließt, Fokus zurück", () => {
    const hook = lies("src/ui/dialogfokus.js");
    expect(hook).toMatch(/knoten\.focus\(\)/);
    expect(hook).toMatch(/e\.key === "Escape"/);
    expect(hook).toMatch(/e\.key !== "Tab"/);
    expect(hook).toMatch(/vorher\.focus\(\)/);
  });
});
