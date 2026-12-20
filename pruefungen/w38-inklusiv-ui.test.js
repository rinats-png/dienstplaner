/* ==========================================================================
   W38-INKLUSIV-UI-UND-CLEANUP:
   1. inklusivPaketEntfernen in src/paketlogik.js (passend, anders, fehlend, Prototyp-Fälle)
   2. Preisgestaltung (src/ansichten/preisgestaltung.jsx): Inklusivpaket-Auswahl
      für Basis (kein Selektor), Enterprise ohne Pakete und Enterprise mit 2 Paketen
      inkl. aktuellem Wert via inklusivPaketVon(m) und onChange -> akt.setzeGestaltung
   3. setzePaket(..., false) in src/app/aktionen/betreiber.js bereinigt
      preisgestaltung.inklusivPaket zusammen mit paketKuendigungen und grundEntziehen
   ========================================================================== */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const haken = vi.hoisted(() => ({ aktiv: false, werte: [], stelle: 0 }));
vi.mock("react", async (echt) => {
  const o = /** @type {any} */ (await echt());
  const useState = (start) => {
    if (!haken.aktiv) return o.useState(start);
    const i = haken.stelle++;
    if (!(i in haken.werte)) haken.werte[i] = typeof start === "function" ? start() : start;
    return [haken.werte[i], (x) => { haken.werte[i] = typeof x === "function" ? x(haken.werte[i]) : x; }];
  };
  return { ...o, useState, default: { ...o, useState } };
});

import { inklusivPaketEntfernen } from "../src/paketlogik.js";
import { Preisgestaltung } from "../src/ansichten/preisgestaltung.jsx";
import { aktionenBetreiber } from "../src/app/aktionen/betreiber.js";
import { paketVon } from "../src/stufen.js";
import { AKTUELLE_PREISVERSION, PREISVERSION_1211 } from "../server/lib/preise.mjs";
import { Sel } from "../src/ui/bausteine.jsx";

function findeAlle(knoten, bed, out = []) {
  if (!knoten || typeof knoten !== "object") return out;
  if (Array.isArray(knoten)) {
    for (const k of knoten) findeAlle(k, bed, out);
    return out;
  }
  if (bed(knoten)) out.push(knoten);
  if (knoten.props && knoten.props.children !== undefined) findeAlle(knoten.props.children, bed, out);
  return out;
}

const renderMitState = (fn, props) => {
  haken.aktiv = true;
  haken.stelle = 0;
  try { return fn(props); } finally { haken.aktiv = false; }
};

const preisDummy = {
  tarifwert: 299,
  brutto: 0, netto: 0, gesamt: 0, rabatt: 0,
  gestaltung: { herkunft: "tarif", abweichung: 0, effektiverPreis: 0, gratis: false, ausgesetzt: false },
};

beforeEach(() => {
  haken.aktiv = false;
  haken.werte = [];
  haken.stelle = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-19T10:00:00Z"));
});

afterEach(() => {
  haken.aktiv = false;
  vi.useRealTimers();
});

describe("1. inklusivPaketEntfernen", () => {
  it("entfernt passendes inklusivPaket, lässt andere Felder unberührt und mutiert nicht", () => {
    const pg = {
      inklusivPaket: "pflege",
      freiBis: "2027-01-31",
      sonderpreis: { betrag: 200, bezeichnung: "Rahmenvertrag" },
      paketKuendigungen: { industrie: { bis: "2026-12", zum: "2027-01" } },
    };
    const m = { preisgestaltung: pg };
    const neu = inklusivPaketEntfernen(m, "pflege");
    expect(neu).toEqual({
      freiBis: "2027-01-31",
      sonderpreis: { betrag: 200, bezeichnung: "Rahmenvertrag" },
      paketKuendigungen: { industrie: { bis: "2026-12", zum: "2027-01" } },
    });
    expect("inklusivPaket" in neu).toBe(false);
    expect(m.preisgestaltung.inklusivPaket).toBe("pflege");
  });

  it("lässt anderes inklusivPaket unverändert", () => {
    const m = { preisgestaltung: { inklusivPaket: "industrie", freiBis: "2027-01-31" } };
    expect(inklusivPaketEntfernen(m, "pflege")).toEqual({ inklusivPaket: "industrie", freiBis: "2027-01-31" });
  });

  it("behandelt fehlende, null-, Array- und leere Eingaben sicher", () => {
    expect(inklusivPaketEntfernen(null, "pflege")).toEqual({});
    expect(inklusivPaketEntfernen(undefined, "pflege")).toEqual({});
    expect(inklusivPaketEntfernen([], "pflege")).toEqual({});
    expect(inklusivPaketEntfernen({}, "pflege")).toEqual({});
    expect(inklusivPaketEntfernen({ preisgestaltung: null }, "pflege")).toEqual({});
    expect(inklusivPaketEntfernen({ preisgestaltung: [] }, "pflege")).toEqual({});
    expect(inklusivPaketEntfernen({ preisgestaltung: "x" }, "pflege")).toEqual({});
    expect(inklusivPaketEntfernen({ preisgestaltung: { freiBis: "2027-01-31" } }, "pflege")).toEqual({ freiBis: "2027-01-31" });
    expect(inklusivPaketEntfernen({ preisgestaltung: { inklusivPaket: undefined } }, undefined)).toEqual({ inklusivPaket: undefined });
    expect(inklusivPaketEntfernen({ preisgestaltung: { inklusivPaket: "" } }, "")).toEqual({ inklusivPaket: "" });
  });

  it("ist null-Prototyp- und Prototyp-sicher", () => {
    const nullPg = Object.create(null);
    nullPg.inklusivPaket = "pflege";
    nullPg.freiBis = "2027-03-31";
    const nullM = Object.create(null);
    nullM.preisgestaltung = nullPg;
    expect(inklusivPaketEntfernen(nullM, "pflege")).toEqual({ freiBis: "2027-03-31" });

    const geerbtPgBasis = { inklusivPaket: "pflege" };
    const geerbtPg = Object.create(geerbtPgBasis);
    geerbtPg.freiBis = "2027-04-30";
    expect(inklusivPaketEntfernen({ preisgestaltung: geerbtPg }, "pflege")).toEqual({ freiBis: "2027-04-30" });
    expect(geerbtPgBasis.inklusivPaket).toBe("pflege");

    const geerbtM = Object.create({ preisgestaltung: { inklusivPaket: "pflege" } });
    expect(inklusivPaketEntfernen(geerbtM, "pflege")).toEqual({});

    const spezial = Object.assign(new Date("2026-01-01T00:00:00Z"), { inklusivPaket: "pflege" });
    expect(inklusivPaketEntfernen({ preisgestaltung: spezial }, "pflege")).toEqual({ inklusivPaket: "pflege" });

    for (const schluessel of ["__proto__", "constructor", "prototype"]) {
      const m = { preisgestaltung: { inklusivPaket: "pflege" } };
      expect(inklusivPaketEntfernen(m, schluessel)).toEqual({ inklusivPaket: "pflege" });
    }
  });
});

describe("2. Preisgestaltung: Inklusivpaket (Enterprise)", () => {
  it("Basis-Tarif zeigt keinen Inklusivpaket-Selektor", () => {
    const m = {
      id: "m-basis",
      name: "Basis GmbH",
      tarif: "basis",
      preisversion: AKTUELLE_PREISVERSION,
      pakete: ["pflege", "industrie"],
      preisgestaltung: {},
    };
    const html = renderToStaticMarkup(h(Preisgestaltung, { m, p: preisDummy, akt: { setzeGestaltung: () => {} } }));
    expect(html).not.toContain("Inklusivpaket (Enterprise)");
    expect(html).not.toContain("Automatisch (teuerstes berechenbares Paket)");
  });

  it("Enterprise ohne gebuchte Nicht-kern-Pakete zeigt 2 Plätze mit Automatik-Option", () => {
    const m = {
      id: "m-ent-0",
      name: "Enterprise Leer",
      tarif: "enterprise",
      preisversion: AKTUELLE_PREISVERSION,
      pakete: ["kern"],
      preisgestaltung: {},
    };
    const html = renderToStaticMarkup(h(Preisgestaltung, { m, p: preisDummy, akt: { setzeGestaltung: () => {} } }));
    expect(html).toContain("Inklusivpakete (Enterprise · 2 Plätze)");
    expect(html).toContain("Automatisch (teuerstes berechenbares Paket)");
    expect(html).toContain("Derzeit sind keine zusätzlichen Branchenpakete gebucht.");

    const baum = renderMitState(Preisgestaltung, { m, p: preisDummy, akt: { setzeGestaltung: () => {} } });
    const selects = findeAlle(baum, (el) => el.type === Sel);
    expect(selects).toHaveLength(2);
    expect(selects[0].props.value).toBe("");
    expect(selects[1].props.value).toBe("");
    const optionen = findeAlle(selects[0], (el) => el.type === "option");
    expect(optionen.map((o) => o.props.value)).toEqual([""]);
  });

  it("Enterprise mit 2 gebuchten Paketen zeigt 2 Plätze, Optionen mit Preis und ruft setzeGestaltung mit inklusivPakete", () => {
    const aufrufe = [];
    const akt = { setzeGestaltung: (id, k, v) => aufrufe.push({ id, k, v }) };
    const m = {
      id: "m-ent-2",
      name: "Enterprise Plus",
      tarif: "enterprise",
      preisversion: AKTUELLE_PREISVERSION,
      pakete: ["kern", "pflege", "industrie"],
      preisgestaltung: { inklusivPaket: "industrie" },
    };
    const html = renderToStaticMarkup(h(Preisgestaltung, { m, p: preisDummy, akt }));
    expect(html).toContain("Inklusivpakete (Enterprise · 2 Plätze)");
    expect(html).toContain(paketVon("pflege").name);
    expect(html).toContain(paketVon("industrie").name);

    const baum = renderMitState(Preisgestaltung, { m, p: preisDummy, akt });
    const selects = findeAlle(baum, (el) => el.type === Sel);
    expect(selects).toHaveLength(2);
    expect(selects[0].props.value).toBe("industrie");
    expect(selects[1].props.value).toBe("");
    const optionen1 = findeAlle(selects[0], (el) => el.type === "option");
    expect(optionen1.map((o) => o.props.value)).toEqual(["", "pflege", "industrie"]);
    expect(optionen1[1].props.children).toContain(paketVon("pflege").name);
    expect(optionen1[2].props.children).toContain(paketVon("industrie").name);

    selects[0].props.onChange({ target: { value: "pflege" } });
    selects[1].props.onChange({ target: { value: "pflege" } });
    selects[0].props.onChange({ target: { value: "" } });
    expect(aufrufe).toEqual([
      { id: "m-ent-2", k: "inklusivPakete", v: ["pflege"] },
      { id: "m-ent-2", k: "inklusivPakete", v: ["industrie", "pflege"] },
      { id: "m-ent-2", k: "inklusivPakete", v: null },
    ]);
  });

  it("Historische Preisversion 2026-12-11 zeigt weiterhin genau 1 Inklusivpaket-Platz", () => {
    const m = {
      id: "m-ent-1211",
      name: "Enterprise Bestand",
      tarif: "enterprise",
      preisversion: PREISVERSION_1211,
      pakete: ["kern", "pflege", "industrie"],
      preisgestaltung: { inklusivPaket: "industrie" },
    };
    const html = renderToStaticMarkup(h(Preisgestaltung, { m, p: preisDummy, akt: { setzeGestaltung: () => {} } }));
    expect(html).toContain("Inklusivpaket (Enterprise)");
    const baum = renderMitState(Preisgestaltung, { m, p: preisDummy, akt: { setzeGestaltung: () => {} } });
    const selects = findeAlle(baum, (el) => el.type === Sel);
    expect(selects).toHaveLength(1);
    expect(selects[0].props.value).toBe("industrie");
  });
});

describe("3. setzePaket(..., false) bereinigt inklusivPaket, paketKuendigungen und grundEntziehen", () => {
  const erzeugeAktionen = (startState) => {
    let state = startState;
    const meldungen = [];
    const k = {
      bLog: (s) => s,
      db: state,
      melde: (t) => meldungen.push(t),
      setAusgabe: () => {},
      setDetail: () => {},
      upd: (fn) => { state = fn(state); },
      ym: "2026-12",
    };
    return { akt: aktionenBetreiber(k), zustand: () => state, meldungen };
  };

  it("entfernt passendes inklusivPaket, Kündigung und Abrechnungsgrund beim Abschalten", () => {
    const start = {
      mandanten: [{
        id: "m1",
        name: "Haus Muster",
        tarif: "enterprise",
        preisversion: AKTUELLE_PREISVERSION,
        pakete: ["pflege", "industrie"],
        paketZustimmungen: [{ paket: "pflege", datum: "2026-11-01" }, { paket: "industrie", datum: "2026-11-01" }],
        paketGrundlage: [{ paket: "pflege", datum: "2026-11-01" }, { paket: "industrie", datum: "2026-11-01" }],
        preisgestaltung: {
          inklusivPaket: "pflege",
          freiBis: "2027-02-28",
          paketKuendigungen: {
            pflege: { bis: "2026-12", zum: "2027-01" },
            industrie: { bis: "2027-01", zum: "2027-02" },
          },
        },
      }],
    };
    const { akt, zustand } = erzeugeAktionen(start);
    akt.setzePaket("m1", "pflege", false);
    const m = zustand().mandanten[0];
    expect(m.pakete).toEqual(["industrie"]);
    expect(m.paketZustimmungen).toEqual([{ paket: "industrie", datum: "2026-11-01" }]);
    expect(m.paketGrundlage).toEqual([{ paket: "industrie", datum: "2026-11-01" }]);
    expect(m.preisgestaltung).toEqual({
      freiBis: "2027-02-28",
      paketKuendigungen: {
        industrie: { bis: "2027-01", zum: "2027-02" },
      },
    });
    expect("inklusivPaket" in m.preisgestaltung).toBe(false);
  });

  it("lässt anderes inklusivPaket stehen und legt ohne Bereinigungsbedarf keine leere preisgestaltung an", () => {
    const start = {
      mandanten: [
        {
          id: "m1",
          name: "Anderes Inklusiv",
          pakete: ["pflege", "industrie"],
          paketZustimmungen: [{ paket: "pflege" }, { paket: "industrie" }],
          paketGrundlage: [],
          preisgestaltung: { inklusivPaket: "industrie" },
        },
        {
          id: "m2",
          name: "Ohne Preisgestaltung",
          pakete: ["pflege"],
          paketZustimmungen: [{ paket: "pflege" }],
          paketGrundlage: [],
        },
      ],
    };
    const { akt, zustand } = erzeugeAktionen(start);
    akt.setzePaket("m1", "pflege", false);
    akt.setzePaket("m2", "pflege", false);
    expect(zustand().mandanten[0].preisgestaltung).toEqual({ inklusivPaket: "industrie" });
    expect("preisgestaltung" in zustand().mandanten[1]).toBe(false);
  });
});
