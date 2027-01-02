/* ==========================================================================
   W69-LAGE-REGELN-AUDIT: Gezielte A11y-, Scrollbereich- & 320px-Umbruch-Tests
   für lagebild.jsx, schichtuebergabe.jsx, untergrenzen.jsx & lenkzeiten.jsx.
   Rein deterministisch: kein Browser, kein Netz.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { demobestand } from "../src/lib/fachlogik.js";
import { Lagebild } from "../src/ansichten/lagebild.jsx";
import { Schichtuebergabe } from "../src/ansichten/schichtuebergabe.jsx";
import { Untergrenzen } from "../src/ansichten/untergrenzen.jsx";
import { Lenkzeiten } from "../src/ansichten/lenkzeiten.jsx";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const akt = new Proxy({}, { get: () => () => {} });

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-09-29T07:00:00Z"));
});
afterAll(() => { vi.useRealTimers(); });

describe("W69 Lage & Regeln: A11y, Scrollbereich & 320px-Umbruch", () => {
  it("lagebild.jsx: alle Tabellenkopf-<th> in BereichsVerlauf und Schichtfolge tragen scope=col", () => {
    const q = lies("src/ansichten/lagebild.jsx");
    const ths = q.match(/<th\b[^>]*>/g) || [];
    expect(ths).toHaveLength(5);
    for (const th of ths) expect(th).toContain('scope="col"');

    const m = demobestand().mandanten[0];
    const person = m.personen.find((p) => p.rolle === "leitung" && p.status === "aktiv");
    const html = renderToStaticMarkup(h(Lagebild, { sitz: { rolle: "leitung", mandant: m, person }, oeffneTag() {}, akt }));
    expect(html).toContain('<th scope="col"');
  });

  it("schichtuebergabe.jsx: Nachtragseingabe mit aria-label und flexWrap", () => {
    const q = lies("src/ansichten/schichtuebergabe.jsx");
    expect(q).toContain('style={{ display: "flex", gap: 10, flexWrap: "wrap" }}');
    expect(q).toContain('aria-label="Ergänzung zur Übergabe"');

    const m = demobestand().mandanten[0];
    const person = m.personen.find((p) => p.rolle === "leitung" && p.status === "aktiv");
    const html = renderToStaticMarkup(h(Schichtuebergabe, { sitz: { rolle: "leitung", mandant: m, person }, akt }));
    expect(html).toContain("Übergabe");
  });

  it("untergrenzen.jsx: Tabelle im benannten Scrollbereich mit scope=col", () => {
    const q = lies("src/ansichten/untergrenzen.jsx");
    expect(q).toContain('<Scrollbereich label="Pflegepersonaluntergrenzen, Tabelle je Tag und Schicht">');
    expect(q).toContain('scope="col"');
    expect(q).not.toContain('overflowX: "auto"');

    const m = demobestand().mandanten[0];
    const person = m.personen.find((p) => p.rolle === "leitung" && p.status === "aktiv");
    const html = renderToStaticMarkup(h(Untergrenzen, { sitz: { rolle: "leitung", mandant: m, person }, akt, ym: "2026-09" }));
    expect(html).toContain("Untergrenzen");
  });

  it("lenkzeiten.jsx: Wochennavigation umbricht, alle Tabellenkopf-<th> tragen scope=col", () => {
    const q = lies("src/ansichten/lenkzeiten.jsx");
    expect(q).toContain('style={{ display: "flex", gap: 9, flexWrap: "wrap" }}');
    expect(q).toContain('scope="col"');

    const m = demobestand().mandanten[0];
    const person = m.personen.find((p) => p.rolle === "leitung" && p.status === "aktiv");
    const html = renderToStaticMarkup(h(Lenkzeiten, { sitz: { rolle: "leitung", mandant: m, person }, akt }));
    expect(html).toContain("flex-wrap:wrap");
    expect(html).toContain('<th scope="col"');
  });
});
