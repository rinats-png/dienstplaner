import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Verfuegbarkeit } from "../src/ansichten/verfuegbarkeit.jsx";
import { Kontoblatt } from "../src/ansichten/kontoblatt.jsx";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("W70-Zeit-Abwesenheit-Audit", () => {
  it("Verfuegbarkeit stürzt bei fehlender Person nicht ab", () => {
    const sitz = { mandant: { personen: [] }, person: { id: "fehlt" } };
    const html = renderToStaticMarkup(h(Verfuegbarkeit, { sitz, akt: {}, personId: "fehlt", onClose: () => {} }));
    expect(html).toBe("");
  });

  it("Verfuegbarkeit sperrt Raster-Knöpfe nativ (disabled), solange v.aktiv false ist", () => {
    const sitz = {
      mandant: { personen: [{ id: "p1", vorname: "Ada", nachname: "Test", verfuegbarkeit: { aktiv: false, raster: Array(21).fill(true) } }] },
      person: { id: "p1" },
    };
    const html = renderToStaticMarkup(h(Verfuegbarkeit, { sitz, akt: {}, personId: "p1", onClose: () => {} }));
    const zellen = html.match(/<button[^>]*aria-label="Mo, [^"]*"[^>]*>/g) || [];
    expect(zellen.length).toBeGreaterThan(0);
    for (const tag of zellen) expect(tag).toMatch(/\bdisabled(?:="")?/);
  });

  it("Kontoblatt erlaubt Umbruch im Kopf bei 320 px", () => {
    const html = renderToStaticMarkup(h(Kontoblatt, {
      m: { einstellungen: { ausgleichGrenze: 40 } },
      verlauf: [{ kto: 2, label: "Jan" }, { kto: 12.5, label: "Feb" }],
    }));
    expect(html).toContain("flex-wrap:wrap");
  });

  it("Doppel-Submit-Sperren mit try/finally in Zeit-/Krankmeldungsformularen", () => {
    const k = lies("src/ansichten/korrekturen.jsx");
    expect(k).toContain("if (sperre.current) return;");
    expect(k).toContain("disabled={sendet}");
    expect(k).toContain("finally {");

    const ka = lies("src/ansichten/korrekturantraege.jsx");
    expect(ka).toContain("if (auftragLaeuft) return;");
    expect(ka).toContain("disabled={ueberholt || entscheidet}");
    expect(ka).toContain("finally {");

    const mk = lies("src/ansichten/monatskorrektur.jsx");
    expect(mk).toContain("Scrollbereich");
    expect(mk).toContain("if (sperre.current) return;");
    expect(mk).toContain("disabled={sendet}");

    const ma = lies("src/ansichten/monatsabschluss.jsx");
    expect(ma).toContain("ausfuehren");
    expect(ma).toContain("finally {");

    const km = lies("src/ansichten/krankmeldung.jsx");
    expect(km).toContain("if (ok === false)");
    expect(km).toContain("disabled={!f.personId || sendet}");

    const ko = lies("src/ansichten/krankmeldungen-offen.jsx");
    expect(ko).toMatch(/try\s*\{\s*const ok = await akt\.krankBestaetigen/);
    expect(ko).toContain("finally {");
  });

  it("scope=\"col\" und 320-px-sichere Breiten in Abrechnung, Urlaub und AZV", () => {
    expect(lies("src/ansichten/abrechnungsdaten.jsx")).toContain('scope="col"');
    expect(lies("src/ansichten/lohnausgabe.jsx")).toContain('scope="col"');
    expect(lies("src/ansichten/urlaubsanspruch.jsx")).toContain('minmax(min(100%, 140px), 1fr)');
    expect(lies("src/ansichten/arbeitszeitverteilung.jsx")).toContain('minmax(min(100%, 160px), 1fr)');
    expect(lies("src/ansichten/krankmeldung.jsx")).toContain('minmax(min(100%, 140px), 1fr)');
  });
});
