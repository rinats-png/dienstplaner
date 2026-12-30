/* ==========================================================================
   W69-KERNANSICHTEN-AUDIT: Gezielte Robustheits-, 320px-Umbruch- und
   A11y-Tests für einsatzplan.jsx, meineschichten.jsx, stempeluhr.jsx und
   monatsplan.jsx. Rein deterministisch: kein Browser, kein Netz.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { demobestand } from "../src/lib/fachlogik.js";
import { Einsatzplan } from "../src/ansichten/einsatzplan.jsx";
import { Stempeluhr } from "../src/ansichten/stempeluhr.jsx";
import { MeineSchichten } from "../src/ansichten/meineschichten.jsx";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const akt = new Proxy({}, { get: () => () => {} });

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-09-29T07:00:00Z"));
});
afterAll(() => { vi.useRealTimers(); });

describe("W69 Kernansichten: A11y, Doppel-Submit & Fehlerwiederherstellung", () => {
  it("einsatzplan.jsx: Regelsperre-Hinweis als role=alert, alle Tabellenköpfe mit scope=col", () => {
    const q = lies("src/ansichten/einsatzplan.jsx");
    expect(q).toContain('<p id={SPERRE_HINWEIS} role="alert"');
    const ths = q.match(/<th\b[^>]*>/g) || [];
    expect(ths).toHaveLength(3);
    for (const th of ths) expect(th).toContain('scope="col"');

    const m = demobestand().mandanten[0];
    const person = m.personen.find((p) => p.rolle === "planer" && p.status === "aktiv");
    const html = renderToStaticMarkup(h(Einsatzplan, { sitz: { rolle: "planer", mandant: m, person }, ym: "2026-09", setYm() {}, akt, oeffnePerson() {} }));
    expect(html).toContain('<th scope="col"');
  });

  it("meineschichten.jsx: try/finally-Fehlerwiederherstellung, if(sendet)-Sperre & 320px-Umbruch", () => {
    const q = lies("src/ansichten/meineschichten.jsx");
    expect(q.match(/if \(sendetRef\.current \|\| sendet\) return;/g)).toHaveLength(2);
    expect(q.match(/finally \{\s*sendetRef\.current = false;\s*setSendet\(false\);\s*\}/g)).toHaveLength(2);
    expect(q).toContain("Der Antrag konnte nicht gesendet werden.");
    expect(q).toContain("Die Tauschanfrage konnte nicht gesendet werden.");
    expect(q).toContain('flexWrap: "wrap", padding: "13px 22px"');
    expect(q.match(/minmax\(min\(100%, 140px\), 1fr\)/g)).toHaveLength(2);

    const m = demobestand().mandanten[0];
    const person = m.personen.find((p) => p.rolle === "mitarbeiter" && p.status === "aktiv");
    m.anfragen = [{ id: "a-w69", personId: person.id, typ: "abwesenheit", art: "urlaub", status: "offen", von: "2026-10-05", bis: "2026-10-06", erstellt: "2026-09-29T06:00:00Z" }];
    const html = renderToStaticMarkup(h(MeineSchichten, { sitz: { rolle: "mitarbeiter", mandant: m, person }, akt, ym: "2026-09" }));
    expect(html).toContain("flex-wrap:wrap;padding:13px 22px");
  });

  it("stempeluhr.jsx: synchroner Doppel-Submit-Schutz & role=status bei veraltetem Beginn", () => {
    const q = lies("src/ansichten/stempeluhr.jsx");
    expect(q).toMatch(/const stempeln = \(art, tag = datum\) => \{\s*if \(laeuft\) return;/);

    const m = demobestand().mandanten[0];
    const person = m.personen.find((p) => p.rolle === "mitarbeiter" && p.status === "aktiv");
    const html = renderToStaticMarkup(h(Stempeluhr, {
      sitz: { rolle: "mitarbeiter", mandant: m, person },
      akt,
      vorgang: { datum: "2026-09-28", st: { start: "06:00" }, vortag: true, veraltet: true, nachtEnde: false, abschnitt: 1 },
    }));
    expect(html).toContain('role="status"');
    expect(html).toContain("Ende trotzdem erfassen");
  });

  it("monatsplan.jsx: nutzt Scrollbereich, Wochenliste (schmal), role=grid & Accessible Names", () => {
    const q = lies("src/ansichten/monatsplan.jsx");
    expect(q).toContain("<Scrollbereich ");
    expect(q).toContain("<Wochenliste ");
    expect(q).toContain('role="grid"');
    expect(q).toContain('aria-label="Nach Dienstart filtern"');
  });
});
