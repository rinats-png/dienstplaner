/* ==========================================================================
   W69-EINLADUNGEN-DATENSCHUTZ-AUDIT — Regressionstests für scope="col",
   Single-Flight-Sperren und 320–390px-Umbruch.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { StapelAnzeige, StapelAuswahl } from "../src/ansichten/einladungen-stapel.jsx";
import { EinladungsListe, ZugangslisteTabelle } from "../src/ansichten/einladungen.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8");

describe("W69-EINLADUNGEN-DATENSCHUTZ-AUDIT", () => {
  it("alle Tabellenkopfzeilen in einladungen-stapel.jsx & einladungen.jsx tragen scope=\"col\"", () => {
    const html = [
      renderToStaticMarkup(h(StapelAnzeige, {
        stapel: { status: "fertig", bearbeitet: 1, gesamt: 1, zaehler: { fehler: 1 }, posten: [{ person: { id: "p1", name: "A" }, stand: "fehler", text: "x" }] },
      })),
      renderToStaticMarkup(h(StapelAuswahl, {
        vorschau: { personen: [{ id: "p1", name: "A", rolle: "mitarbeiter", stand: "einladbar" }] },
        gewaehlt: new Set(["p1"]),
        ersetzen: false,
      })),
      renderToStaticMarkup(h(EinladungsListe, {
        liste: [{ id: "e1", person: { id: "p1", name: "A" }, rolle: "mitarbeiter", ausgestellt: "2026-12-19T10:00:00.000Z", bis: Date.UTC(2026, 11, 26), status: "offen" }],
        laeuft: false,
      })),
      renderToStaticMarkup(h(ZugangslisteTabelle, {
        zugaenge: [{ person: { id: "p1", name: "A" }, rolle: "mitarbeiter", art: "code", stand: "aktiv", seit: "2026-12-19T10:00:00.000Z" }],
      })),
    ].join("\n");

    const ths = html.match(/<th\b[^>]*>/g) || [];
    expect(ths.length).toBeGreaterThanOrEqual(18);
    for (const th of ths) expect(th).toContain('scope="col"');
  });

  it("synchroner Single-Flight-Schutz (laeuftRef / sichertRef) in allen 3 Dateien", () => {
    const stapel = lies("src/ansichten/einladungen-stapel.jsx");
    expect(stapel).toContain("laeuftRef.current");

    const einl = lies("src/ansichten/einladungen.jsx");
    expect((einl.match(/const laeuftRef = useRef\(false\);/g) || []).length).toBe(3);

    const ds = lies("src/ansichten/datenschutz.jsx");
    expect(ds).toContain("sichertRef.current");
    expect(ds).toMatch(/disabled=\{sichert\}/);
  });

  it("datenschutz.jsx: Posten und Einzeln-anonymisieren umbrechen auf 320–390 px", () => {
    const ds = lies("src/ansichten/datenschutz.jsx");
    expect(ds).toMatch(/alignItems: "baseline", gap: 10, flexWrap: "wrap"/);
    expect(ds).toMatch(/alignItems: "center", gap: 12, flexWrap: "wrap"/);
  });
});
