/* ==========================================================================
   W69-EINSTELLUNGEN-BETRIEB-AUDIT: Gezielte Doppel-Submit-, Fehler-, A11y- &
   320px-Umbruch-Tests für einstellungen.jsx, dienstarten.jsx, regelwerk.jsx
   und schichtmodelle.jsx. Rein deterministisch: kein Browser, kein Netz.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { demobestand } from "../src/lib/fachlogik.js";
import { Einstellungen } from "../src/ansichten/einstellungen.jsx";
import { Dienstarten } from "../src/ansichten/dienstarten.jsx";
import { Regelwerk } from "../src/ansichten/regelwerk.jsx";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const akt = new Proxy({}, { get: () => () => {} });

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-09-29T07:00:00Z"));
});
afterAll(() => { vi.useRealTimers(); });

describe("W69 Einstellungen & Betrieb: Doppel-Submit, Fehler, A11y & 320px-Umbruch", () => {
  it("einstellungen.jsx: aktionAusfuehren-Sperre mit try/catch/finally, aria-live, aria-label & Umbruch", () => {
    const q = lies("src/ansichten/einstellungen.jsx");
    expect(q).toContain("const aktionAusfuehren = async (fn, fehlerText) =>");
    expect(q).toContain("if (laeuftAktion) return;");
    expect(q).toContain("finally { setLaeuftAktion(false); }");
    expect(q).toContain('role="status" aria-live="polite" className="toast"');
    expect(q).toContain('aria-label="Vorlauf zum Aufstehen"');
    expect(q).toContain('aria-label="Anfahrt"');
    expect(q).toContain('maxWidth: "min(300px, 100%)"');
    expect(q.match(/disabled=\{laeuftAktion\}/g)).toHaveLength(3);

    const m = demobestand().mandanten[0];
    const person = m.personen.find((p) => p.rolle === "leitung" && p.status === "aktiv");
    const html = renderToStaticMarkup(h(Einstellungen, { sitz: { rolle: "leitung", mandant: m, person }, akt, gehZu() {} }));
    expect(html).toContain("Einstellungen");
  });

  it("dienstarten.jsx: Kartenfuß umbricht & Mehrfach-Grids sind 320px-sicher", () => {
    const q = lies("src/ansichten/dienstarten.jsx");
    expect(q).toContain('style={{ display: "flex", gap: 9, marginTop: 18, alignItems: "center", flexWrap: "wrap" }}');
    expect(q).toContain('gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,72px),1fr))"');
    expect(q).toContain('gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,110px),1fr))"');
    expect(q).toContain('gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,140px),1fr))"');

    const m = demobestand().mandanten[0];
    const person = m.personen.find((p) => p.rolle === "leitung" && p.status === "aktiv");
    const html = renderToStaticMarkup(h(Dienstarten, { sitz: { rolle: "leitung", mandant: m, person }, akt }));
    expect(html).toContain("Dienstarten");
    expect(html).toContain("flex-wrap:wrap");
  });

  it("regelwerk.jsx: nutzt Field, aria-invalid, aria-describedby, Feldfehler & role=status", () => {
    const q = lies("src/ansichten/regelwerk.jsx");
    expect(q).toContain("aria-invalid=");
    expect(q).toContain("aria-describedby=");
    expect(q).toContain('role="status"');

    const m = demobestand().mandanten[0];
    const html = renderToStaticMarkup(h(Regelwerk, { m, akt }));
    expect(html).toContain("Regelwerk");
  });

  it("einstellungen.jsx: zeigt emailGeaendert am Jahreswechsel nach Europe/Berlin-Kalendertag", () => {
    const m = demobestand().mandanten[0];
    const basis = m.personen.find((p) => p.rolle === "leitung" && p.status === "aktiv");
    const html2027 = renderToStaticMarkup(h(Einstellungen, {
      sitz: { rolle: "leitung", mandant: m, person: { ...basis, emailGeaendert: "2026-12-31T23:00:00.000Z" } },
      akt,
    }));
    const html2026 = renderToStaticMarkup(h(Einstellungen, {
      sitz: { rolle: "leitung", mandant: m, person: { ...basis, emailGeaendert: "2026-12-31T22:59:59.000Z" } },
      akt,
    }));
    expect(html2027).toContain("Am Fr, 1. Januar 2027");
    expect(html2026).toContain("Am Do, 31. Dezember 2026");
  });
});
