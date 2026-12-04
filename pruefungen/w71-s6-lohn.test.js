/* W71 S6 Lohnexport (Betreiberentscheidung 03.12. A-5, Lückenliste docs/acc45/ABSCHLUSS-ABGLEICH.md):
   1. „Keine erfundenen DATEV- oder Gesetzesvorgaben“: Die eigene DATEV-Aussage der Lohnausgabe („zwei Formate … mit
      vorgeschriebenem Kopfsatz“) war nicht belegt und entfällt. Die Lohnausgabe behauptet nur noch, was gilt: Lohnarten
      „lassen sich je Betrieb anpassen“ nur, wenn der Editor (CENTRIC_LOHNARTEN_EDITOR) an ist. */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";

const HEUTE = "2026-11-04";
let F, L;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  F = await import("../src/lib/fachlogik.js");
  L = await import("../src/lib/lohn-schalter.js");
}, 120000);
afterAll(() => { vi.useRealTimers(); });
afterEach(() => { L.lohnSchalterSetzen({}); });

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const lindenhof = () => F.demobestand().mandanten.find((m) => m.id === "m-lindenhof");
const sitzVon = (m) => ({ rolle: "kunde", mandant: m, person: m.personen.find((p) => p.rolle === "leitung"), db: { session: { rolle: "kunde" } } });

describe("W71 S6: Lohnausgabe ohne unbelegte DATEV-Aussage", () => {
  it("keine eigene Formatbehauptung (LODAS, Kopfsatz) in der Lohnausgabe", () => {
    const q = lies("src/ansichten/lohnausgabe.jsx");
    expect(q).not.toMatch(/vorgeschriebene[mn]? Kopfsatz/);
    expect(q).not.toMatch(/LODAS/);
    expect(q).toContain("Sie ist kein amtliches DATEV-Importformat");
  });

  it("„je Betrieb anpassen“ nur mit eingeschaltetem Lohnarten-Editor", async () => {
    const { Lohnausgabe } = await import("../src/ansichten/lohnausgabe.jsx");
    const ym = "2026-10";
    L.lohnSchalterSetzen({});
    const aus = text(h(Lohnausgabe, { sitz: sitzVon(lindenhof()), ym, akt: {} }));
    expect(aus).not.toContain("lassen sich je Betrieb anpassen");
    expect(aus).toContain("Lohnartennummern dort geführt werden");
    L.lohnSchalterSetzen({ lohnartenEditor: true });
    const an = text(h(Lohnausgabe, { sitz: sitzVon(lindenhof()), ym, akt: {} }));
    expect(an).toContain("lassen sich je Betrieb anpassen");
  });
});
