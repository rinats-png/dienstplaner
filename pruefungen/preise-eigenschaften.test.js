/* ==========================================================================
   Eigenschaftstests der Preisberechnung (fast-check, MIT; Koordinator 03.12.2026, docs/acc45/WERKZEUGE-2026-12-03.md)

   Gegen die versionierte Preisquelle (server/lib/preise.mjs preisRechnen) und den App-Rechner (src/stufen.js preisFuer):
     1. Der Betrag ist nie negativ und steigt monoton mit Planern und Standorten (Zahl und Größe).
     2. Jahres- und Pilotrabatt sind nie kombiniert: höchstens ein Rabatt, und zwar der höhere der zulässigen.
     3. Klinik schließt eine Pflege-Position aus (P-4): Pflege kostet neben Klinik nichts, der Betrag ist der ohne Pflege.
     4. Gleiche Eingabe in Server und App ergibt denselben Betrag (je Preisversion).
   Je Eigenschaft ein Lauf mit festem Seed (reproduzierbar); nur synthetische Eingaben.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { preisRechnen, preisversion, AKTUELLE_PREISVERSION, ALTE_PREISVERSION, PREISVERSION_1219 } from "../server/lib/preise.mjs";
import { preisFuer, stufenFuer } from "../src/stufen.js";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { PAKETE_ROH } from "../server/lib/paketliste.mjs";

const SEED = 20261203;
const LAEUFE = 300;
const pruefe = (eig) => fc.assert(eig, { seed: SEED, numRuns: LAEUFE });

const VERSIONEN = [ALTE_PREISVERSION, PREISVERSION_1219, AKTUELLE_PREISVERSION];
const V = preisversion(PREISVERSION_1219);
const TARIFE = V.tarife.map((t) => t.id);
const PAKETE = Object.keys(V.pakete);

const planerA = fc.integer({ min: 0, max: 40 });
const standorteA = fc.array(fc.integer({ min: 0, max: 400 }), { maxLength: 12 });
const paketeA = (ids = PAKETE) => fc.subarray(ids);
const tagA = fc.date({ min: new Date("2025-01-01T00:00:00Z"), max: new Date("2026-12-01T00:00:00Z"), noInvalidDate: true })
  .map((d) => d.toISOString().slice(0, 10));
const pilotA = fc.option(fc.record({ seit: tagA, nummer: fc.integer({ min: -1, max: 14 }) }), { nil: null });
const eingabeA = fc.record({
  tarif: fc.constantFrom(...TARIFE), planer: planerA, standortPersonen: standorteA, pakete: paketeA(),
  zahlweise: fc.constantFrom("monat", "jahr"), pilotrabatt: pilotA, stichtag: tagA, testbetrieb: fc.boolean(),
});

describe("Preisberechnung — Eigenschaften (fast-check, fester Seed)", () => {
  it("1a. der Betrag ist nie negativ (jede Version, jeder Tarif, Rabatte, Pakete, Testbetrieb)", () => {
    pruefe(fc.property(fc.constantFrom(...VERSIONEN), eingabeA, (ver, e) => {
      const r = preisRechnen(ver, { ...e, pakete: e.pakete.filter((id) => Object.hasOwn(preisversion(ver).pakete, id)) });
      expect(r.gesamt).toBeGreaterThanOrEqual(0);
      expect(r.zwischensumme).toBeGreaterThanOrEqual(0);
      for (const p of r.posten) expect(p.betrag, p.art).toBeGreaterThanOrEqual(0);
    }));
  });

  it("1b. monoton: ein Planer mehr, ein Standort mehr oder ein größerer Standort senkt den Betrag nie", () => {
    pruefe(fc.property(fc.constantFrom(...VERSIONEN), eingabeA, fc.integer({ min: 0, max: 400 }), fc.nat({ max: 200 }),
      (ver, e0, neu, mehr) => {
        const e = { ...e0, pakete: e0.pakete.filter((id) => Object.hasOwn(preisversion(ver).pakete, id)) };
        const g = (x) => preisRechnen(ver, x).gesamt;
        const basis = g(e);
        expect(g({ ...e, planer: e.planer + 1 })).toBeGreaterThanOrEqual(basis);
        expect(g({ ...e, standortPersonen: [...e.standortPersonen, neu] })).toBeGreaterThanOrEqual(basis);
        if (e.standortPersonen.length) {
          const groesser = [...e.standortPersonen];
          groesser[0] += mehr;
          expect(g({ ...e, standortPersonen: groesser })).toBeGreaterThanOrEqual(basis);
        }
      }));
  });

  it("2. Jahres- und Pilotrabatt nie kombiniert: höchstens ein Rabatt, der höhere der zulässigen", () => {
    const r0 = V.rabatte;
    pruefe(fc.property(eingabeA, (e0) => {
      const e = { ...e0, testbetrieb: false };
      const r = preisRechnen(PREISVERSION_1219, e);
      const ohne = preisRechnen(PREISVERSION_1219, { ...e, zahlweise: "monat", pilotrabatt: null });
      const nurJahr = preisRechnen(PREISVERSION_1219, { ...e, pilotrabatt: null });
      const nurPilot = preisRechnen(PREISVERSION_1219, { ...e, zahlweise: "monat" });
      expect(ohne.rabatt).toBeNull();
      expect(r.zwischensumme).toBe(ohne.zwischensumme);
      const zulaessig = [nurJahr.rabatt, nurPilot.rabatt].filter(Boolean).map((x) => x.prozent);
      if (!zulaessig.length) expect(r.rabatt).toBeNull();
      else {
        expect(r.rabatt.prozent).toBe(Math.max(...zulaessig));
        /* kein Stapeln: der Abzug ist genau ein Rabatt auf die Basis, nie die Summe beider Sätze */
        expect(r.rabatt.betrag).toBe(Math.round(r.rabatt.basis * r.rabatt.prozent) / 100);
        expect(r.gesamt).toBe(Math.min(nurJahr.gesamt, nurPilot.gesamt));
      }
      expect(r0.kumulierbar).toBe(false);
    }));
  });

  it("3. Klinik schließt eine Pflege-Position aus: Pflege neben Klinik kostet nichts", () => {
    expect(V.paketEnthaelt.klinik).toContain("pflege");
    pruefe(fc.property(eingabeA, (e0) => {
      const andere = e0.pakete.filter((id) => id !== "klinik" && id !== "pflege");
      const mit = preisRechnen(PREISVERSION_1219, { ...e0, pakete: ["klinik", "pflege", ...andere] });
      const ohne = preisRechnen(PREISVERSION_1219, { ...e0, pakete: ["klinik", ...andere] });
      const pflege = mit.posten.filter((p) => p.art === "paket" && p.id === "pflege");
      expect(pflege).toHaveLength(1);
      expect(pflege[0].betrag).toBe(0);
      expect(pflege[0].status).toMatch(/Klinik enthalten/);
      expect(mit.gesamt).toBe(ohne.gesamt);
    }));
  });

  it("4. gleiche Eingabe in Server (preisRechnen) und App (preisFuer) ergibt denselben Betrag, je Version", () => {
    /* Die App rechnet Pakete nur bei Betreiberfreigabe „buchbar“; für den Vergleich gelten alle als buchbar (Angebot). */
    const FREI = Object.fromEntries(PAKETE_ROH.filter((p) => !p.pflicht)
      .map((p) => [p.id, { stufe: "buchbar", datum: "2026-12-01", von: "Betreiber (Eigenschaftstest)", nachweis: "Test" }]));
    pruefe(fc.property(fc.constantFrom(...VERSIONEN), fc.constantFrom(...TARIFE), planerA, standorteA, paketeA(),
      (ver, tarif, planer, standortPersonen, pakete0) => {
        const pakete = pakete0.filter((id) => Object.hasOwn(preisversion(ver).pakete, id));
        const server = preisRechnen(ver, { tarif, planer, standortPersonen, pakete });
        const stufe = stufenFuer(ver).find((s) => s.id === tarif);
        const app = preisFuer(stufe, planer, standortPersonen, pakete, BRANCHENMODULE, FREI, false);
        expect(app.gesamt, `${ver} ${tarif} p${planer} s[${standortPersonen}] [${pakete}]`).toBe(server.gesamt);
      }));
  });
});
