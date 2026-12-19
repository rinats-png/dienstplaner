/* ==========================================================================
   W69-ANTRAEGE-AUDIT: Gezielte Umbruch- (320–390 px) & A11y-Tests für
   antraege.jsx, antraegegeteilt.jsx, offeneschichten.jsx & wunschdienste.jsx.
   Rein deterministisch: kein Browser, kein Netz.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { demobestand } from "../src/lib/fachlogik.js";
import { Antraege } from "../src/ansichten/antraege.jsx";
import { AntraegeGeteilt } from "../src/ansichten/antraegegeteilt.jsx";
import { OffeneSchichten } from "../src/ansichten/offeneschichten.jsx";
import { Wunschdienste } from "../src/ansichten/wunschdienste.jsx";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const akt = new Proxy({}, { get: () => () => {} });

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-09-29T07:00:00Z"));
});
afterAll(() => { vi.useRealTimers(); });

describe("W69 Anträge, Offene Schichten & Wunschdienste: Umbruch & A11y", () => {
  it("antraege.jsx: Entscheidungsknöpfe umbrechen, Sperrhinweis mit role=alert", () => {
    const q = lies("src/ansichten/antraege.jsx");
    expect(q).toContain('style={{ display: "flex", gap: 9, flexWrap: "wrap" }}');
    expect(q).toContain('className="hinweisfeld warn" role="alert"');

    const m = demobestand().mandanten[0];
    const person = m.personen.find((p) => p.rolle === "leitung" && p.status === "aktiv");
    const html = renderToStaticMarkup(h(Antraege, { sitz: { rolle: "leitung", mandant: m, person }, akt }));
    expect(html).toContain("Anträge");
  });

  it("antraegegeteilt.jsx: Sammelaktionsleiste & Tastaturlegende umbrechen bei schmaler Breite", () => {
    const q = lies("src/ansichten/antraegegeteilt.jsx");
    expect(q).toContain('style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}');
    expect(q).toContain('style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", fontSize: 11.5, color: C.dim }}');
    expect(q).toContain('role="status"');

    const m = demobestand().mandanten[0];
    const person = m.personen.find((p) => p.rolle === "leitung" && p.status === "aktiv");
    const html = renderToStaticMarkup(h(AntraegeGeteilt, { sitz: { rolle: "leitung", mandant: m, person }, akt }));
    expect(html).toContain("flex-wrap:wrap;font-size:11.5px");
  });

  it("offeneschichten.jsx: Lücken-, Auswahlkarten- und Verlaufszeilen umbrechen sauber", () => {
    const q = lies("src/ansichten/offeneschichten.jsx");
    expect(q).toContain('style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap",\n                  padding: "13px var(--pad-x)",');
    expect(q).toContain('style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}');
    expect(q).toContain('style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap",\n                  padding: "12px var(--pad-x)",');

    const m = demobestand().mandanten[0];
    const person = m.personen.find((p) => p.rolle === "leitung" && p.status === "aktiv");
    const html = renderToStaticMarkup(h(OffeneSchichten, { sitz: { rolle: "leitung", mandant: m, person }, akt, gehZu() {} }));
    expect(html).toContain("Offene Schichten");
  });

  it("wunschdienste.jsx: Monatsanzeige im Blatt trägt aria-live=polite (wie in der Seitenansicht)", () => {
    const q = lies("src/ansichten/wunschdienste.jsx");
    expect(q.match(/aria-live="polite"/g)).toHaveLength(2);

    const m = demobestand().mandanten[0];
    const person = m.personen.find((p) => p.rolle === "mitarbeiter" && p.status === "aktiv");
    const html = renderToStaticMarkup(h(Wunschdienste, { sitz: { rolle: "mitarbeiter", mandant: m, person }, akt, onClose() {} }));
    expect(html).toContain('aria-live="polite"');
    expect(html).not.toMatch(/class="wunschtag"[^>]*aria-label=/);
  });
});
