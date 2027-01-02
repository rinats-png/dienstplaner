import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Einstellungen } from "../src/ansichten/einstellungen.jsx";
import { Standorte } from "../src/ansichten/standorte.jsx";
import { ResturlaubBand } from "../src/ansichten/resturlaub-hinweise.jsx";
import { baueReferenzfirma } from "../werkzeug/crystal15-v3-abnahme/referenzfirma-fixture.mjs";
import { abwesenheitAm } from "../server/lib/engine/plan.mjs";

const akt = new Proxy({}, { get: () => () => {} });

describe("W12 Einstellungen, Standorte (.bis) & minimaler/synthetischer Mandant", () => {
  it("rendert Standorte crashfrei bei leerer STANDORT_BAENDER (Preisversion 2026-12-19)", () => {
    const m = {
      id: "m-st", name: "Standort-Test", tarif: "basis",
      standorte: [{ id: "s1", name: "Hauptstandort", bundesland: "BE" }],
      einheiten: [{ id: "e1", name: "Team A", standortId: "s1" }],
      personen: [{ id: "p1", rolle: "leitung", vorname: "Ada", nachname: "Test", status: "aktiv", bereich: "e1" }],
    };
    const html = renderToStaticMarkup(h(Standorte, { sitz: { rolle: "leitung", mandant: m, person: m.personen[0] }, akt }));
    expect(html).toContain("Standorte");
    expect(html).not.toContain("NaN"); // kollision-ok: fester Fehlerwert aus fehlerhafter Zahlenformatierung
  });

  it("rendert Einstellungen crashfrei mit minimalem Mandanten ohne Listen", () => {
    const m = { id: "m-min", name: "Minimal" };
    const p = { id: "p1", rolle: "leitung", vorname: "Ada", nachname: "Test", status: "aktiv" };
    const html = renderToStaticMarkup(h(Einstellungen, { sitz: { rolle: "leitung", mandant: m, person: p }, akt, gehZu() {} }));
    expect(html).toContain("Einstellungen");
  });

  it("rendert Einstellungen crashfrei mit aktivem Weckruf und fehlenden Arrays", () => {
    const m = { id: "m-min2", name: "Minimal 2", personen: [{ id: "p1", rolle: "leitung", vorname: "Ada", nachname: "Test", status: "aktiv", weckzeit: { aktiv: true } }] };
    const p = m.personen[0];
    const html = renderToStaticMarkup(h(Einstellungen, { sitz: { rolle: "leitung", mandant: m, person: p }, akt, gehZu() {} }));
    expect(html).toContain("Einstellungen");
  });

  it("rendert Einstellungen & abwesenheitAm() crashfrei mit baueReferenzfirma()", () => {
    const m = baueReferenzfirma();
    const p = m.personen[0];
    expect(() => abwesenheitAm(m, p.id, "2026-12-15")).not.toThrow();
    const html = renderToStaticMarkup(h(Einstellungen, { sitz: { rolle: "leitung", mandant: m, person: p }, akt, gehZu() {} }));
    expect(html).toContain("Einstellungen");
  });

  it("rendert Einstellungen crashfrei mit leerem/defektem abwesenheiten-Eintrag", () => {
    const m = { id: "m-def", name: "Defekt", personen: [{ id: "p1", rolle: "leitung", vorname: "Ada", nachname: "Test", status: "aktiv", weckzeit: { aktiv: true } }], dienstarten: [], abwesenheiten: [null, undefined, { personId: "p1" }] };
    const html = renderToStaticMarkup(h(Einstellungen, { sitz: { rolle: "leitung", mandant: m, person: m.personen[0] }, akt, gehZu() {} }));
    expect(html).toContain("Einstellungen");
  });

  it("rendert Einstellungen crashfrei für Mitarbeiter, Planer, Betriebsrat & Betreiber", () => {
    const m = { id: "m-min3", name: "Minimal 3", personen: [] };
    for (const rolle of ["mitarbeiter", "planer", "betriebsrat", "betreiber"]) {
      const sitz = rolle === "betreiber"
        ? { rolle: "betreiber", mandant: null, person: null }
        : { rolle, mandant: m, person: { id: `p-${rolle}`, rolle, vorname: "V", nachname: "N", status: "aktiv", weckzeit: { aktiv: true } } };
      const html = renderToStaticMarkup(h(Einstellungen, { sitz, akt, gehZu() {} }));
      expect(html).toContain("Einstellungen");
    }
  });

  it("rendert ResturlaubBand kompakt", () => {
    const html = renderToStaticMarkup(h(ResturlaubBand, { anzahl: 2, onVerschicken() {} }));
    expect(html).toContain("2 Hinweise zum Resturlaub fällig.");
    expect(html).toContain("c15f-hinweis-kompakt");
  });
});
