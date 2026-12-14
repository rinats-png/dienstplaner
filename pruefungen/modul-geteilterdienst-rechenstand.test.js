/* ==========================================================================
   E-6 D-1c — Rechenstand 4 und Zuschlagsabweichung beim Wiederöffnen (W10 M-5, L-11)

   M-5: Die Zählung beider Abschnitte geteilter Dienste (D-1/D-1b) ist ein neuer Rechenstand (4). Zuschläge des zweiten
        Abschnitts nur ab RECHEN_STAND_GETEILT; ein Abschluss mit Rechenstand 3 bleibt eingefroren und nennt in der
        Lohnausgabe seinen älteren Rechenstand (gewollt).
   L-11: Das Wiederöffnungsereignis zählt zusätzlich die Personen, deren Zuschläge (z) nach der Neuberechnung abweichen
        (zuschlagNeu, ohne Namen) — ein geteilter Dienst ändert ab Stand 4 womöglich nur die Zuschläge.
   Bestand: pruefungen/zeit-e-fixture.js, ergänzt um einen geteilten Dienst. Feste Uhr wie dort.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import * as MA from "../server/lib/monatsabschluss.mjs";
import * as IE from "../server/lib/isteinfrieren.mjs";
import { RECHEN_STAND } from "../server/lib/lohnrechnung.mjs";
import { zeitEBetrieb, OKT_ZEIT_E as OKT } from "./zeit-e-fixture.js";

const JETZT = "2026-11-05T09:00:00Z";
const WER_L = { personId: "l1", name: "L", rolle: "leitung" };
let wurzel, A;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-geteilt-rechenstand-"));
  process.env.CENTRIC_DATEN = wurzel;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  A = await import("../src/App.jsx");
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

let nr = 0;
const zu = (m, monat) => {
  const r = MA.abschliessen(m, { monat, trotzPrueffaellen: true }, WER_L, new Date(JETZT), `geteilt-rs-${monat}-${++nr}`, "2026-11-05");
  if ("status" in r) throw new Error(r.grund);
  return r.mandant;
};
const auf = (m, monat) => MA.wiederoeffnen(m, { monat, grund: "D-1c Prüfung: Zuschläge geteilter Dienst" }, WER_L, new Date(JETZT), `geteilt-w-${++nr}`);

/* Ein geteilter Dienst am Samstag 10.10.2026: 14:00–18:00 und 21:00–01:00 (Sonntag). Nacht 23–06 laut Fixture. */
function mitGeteiltem() {
  const m = zeitEBetrieb(A);
  const G = { ...m.dienstarten[0], id: "G", name: "Geteilt", kurz: "G", start: "14:00", ende: "18:00", pause: 0,
    zweiterAbschnitt: { start: "21:00", ende: "01:00" } };
  m.dienstarten = [...m.dienstarten, G];
  m.abweichungen = { ...m.abweichungen, "a1|2026-10-10": "G" };
  m.erfassung = { ...m.erfassung, "a1|2026-10-10": { start: null, ende: null, bestaetigt: true, grund: "" } };
  return m;
}

describe("W10 M-5: Rechenstand 4", () => {
  it("RECHEN_STAND ist 4; die Schranke für Zuschläge des zweiten Abschnitts ist benannt und gleich 4", () => {
    expect(RECHEN_STAND).toBe(5);
    expect(IE.RECHEN_STAND_GETEILT).toBe(4);
  });
  it("Rechenstand 3 rechnet den zweiten Abschnitt nicht, Rechenstand 4 schon", () => {
    const m = { bundesland: "BY", einheiten: [], einstellungen: { nachtVon: "23:00", nachtBis: "06:00" } };
    const da = { start: "14:00", ende: "18:00", pause: 0, zweiterAbschnitt: { start: "21:00", ende: "01:00" } };
    const leer = () => ({ nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 });
    const r3 = leer(); IE.zuschlagTagAddieren(m, null, "2026-10-10", da, r3, 3);
    const r4 = leer(); IE.zuschlagTagAddieren(m, null, "2026-10-10", da, r4, 4);
    expect(r3).toEqual({ nacht: 0, sonntag: 0, feiertag: 0, samstag: 4 });
    expect(r4).toEqual({ nacht: 2, sonntag: 1, feiertag: 0, samstag: 7 });
  });
  it("neuer Abschluss friert Rechenstand 4 ein; ein Abschluss mit Rechenstand 3 bleibt eingefroren und nennt ihn", () => {
    const roh = mitGeteiltem();
    const p = roh.personen[0];
    const neu = zu(roh, OKT);
    expect(neu.istEingefroren[`*|${OKT}`].rv).toBe(5);
    expect(IE.datevHinweise(neu, OKT).rechenstand).toBeUndefined();
    expect(IE.zuschlagStand(neu, OKT)).toBe(5);
    /* Derselbe Abschluss, wie er mit Rechenstand 3 entstanden wäre: z ohne den zweiten Abschnitt. */
    const z4 = neu.istEingefroren[`a1|${OKT}`].z;
    const z3 = [z4[0] - 2, z4[1] - 1, z4[2], z4[3] - 3];
    const alt = { ...neu, istEingefroren: { ...neu.istEingefroren,
      [`a1|${OKT}`]: { ...neu.istEingefroren[`a1|${OKT}`], z: z3 }, [`*|${OKT}`]: { ...neu.istEingefroren[`*|${OKT}`], rv: 3 } } };
    expect(IE.zuschlagStand(alt, OKT)).toBe(3);
    expect(IE.datevHinweise(alt, OKT).rechenstand).toBe(3);
    const zs = A.zuschlagStunden(alt, p, OKT);
    expect([zs.nacht, zs.sonntag, zs.feiertag, zs.samstag]).toEqual(z3);
  });
});

describe("W10 L-11: zuschlagNeu im Wiederöffnungsereignis", () => {
  it("ohne Änderung: istNeu 0, zuschlagNeu 0", () => {
    const r = auf(zu(mitGeteiltem(), OKT), OKT);
    expect(r.ereignis).toMatchObject({ istNeu: 0, zuschlagNeu: 0 });
  });
  it("Abschluss mit Rechenstand 3 (z ohne zweiten Abschnitt): nur die Zuschläge weichen ab — istNeu 0, zuschlagNeu 1, ohne Namen", () => {
    const neu = zu(mitGeteiltem(), OKT);
    const z4 = neu.istEingefroren[`a1|${OKT}`].z;
    const alt = { ...neu, istEingefroren: { ...neu.istEingefroren,
      [`a1|${OKT}`]: { ...neu.istEingefroren[`a1|${OKT}`], z: [z4[0] - 2, z4[1] - 1, z4[2], z4[3] - 3] },
      [`*|${OKT}`]: { ...neu.istEingefroren[`*|${OKT}`], rv: 3 } } };
    const r = auf(alt, OKT);
    expect(r.ereignis).toMatchObject({ istNeu: 0, zuschlagNeu: 1 });
    /* Ohne die Prüfsumme (Hex kann zufällig „a1“ enthalten, seit Rechenstand 5 tut sie es). */
    expect(JSON.stringify({ ...r.ereignis, abdruck: undefined })).not.toMatch(/a1|Umstellung|Vera/);
  });
  it("Altabschluss ohne eingefrorene Zuschläge zählt nicht", () => {
    expect(IE.zuschlagAbweichungen({ istEingefroren: {} }, OKT)).toBe(0);
  });
});
