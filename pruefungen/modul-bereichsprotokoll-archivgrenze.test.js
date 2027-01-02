/* ==========================================================================
   Review W10 L-6 (zu 2beb89a1) — Archivvermerke unter eigener Grenze

   Archivvermerke (bereich-zuordnung-archiviert) sind nach A4 dauerhaft und seit 2beb89a1 nie fristfällig. Zählten sie weiter zur
   gemeinsamen Grenze des Modulprotokolls (MODULPROTOKOLL_GRENZE, MODULPROTOKOLL_BYTES), würden sie Schalter, Parameter, Regelwerte
   und Vorgaben mit jeder Archivierung dauerhaft verdrängen bzw. sperren. Deshalb wie der Lückenvermerk:
     G1  Archivvermerke zählen nicht zur gemeinsamen Grenze (Zahl und Bytes).
     G2  Eigene Höchstzahl BEREICH_ARCHIV_GRENZE: Ist sie erreicht, weist die Archivierung ab (409, Code
         `archiv-vermerke-hoechstzahl`), nichts entfernt, Eingabe unverändert — darunter geht sie wie bisher.
     G3  Obergrenze der Bytes aller Archivvermerke (größter möglicher Vermerk × Höchstzahl) bleibt klein (≤ 256 KiB).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { modulprotokollBelegt, modulprotokollBelegtBytes, modulprotokollUeberGrenze, MODULPROTOKOLL_GRENZE } from "../server/lib/branchenmodule.mjs";
import { bereichsprotokollArchivieren, bereichsprotokollExport, bereichsprotokollPruefsumme, BEREICH_PROTOKOLL_ART, BEREICH_ARCHIV_ART,
  BEREICH_ARCHIV_GRENZE, ARCHIV_VERMERKE_HOECHSTZAHL } from "../server/lib/modul-bereichsplan.mjs";

const AM = "2026-12-03T10:00:00.000Z";
const kopie = (x) => JSON.parse(JSON.stringify(x));
const zuordnung = (i) => ({ art: BEREICH_PROTOKOLL_ART, modul: "bereichsplan", am: AM, von: "s1", einheit: "e1", anzahl: 1,
  zuordnungen: [{ person: `a${i}`, tag: "2026-12-01", vorher: null, nachher: "b1" }] });
const vermerk = (i) => ({ art: BEREICH_ARCHIV_ART, modul: "bereichsplan", am: AM, von: "l1", anzahl: 1, bytes: 100 + i,
  pruefsumme: "0".repeat(64), erster: AM, letzter: AM });
const vermerke = (n) => Array.from({ length: n }, (_, i) => vermerk(i));
const bestaetigung = async (e) => {
  const ex = bereichsprotokollExport(e);
  return { exportGespeichert: true, anzahl: ex.anzahl, bytes: ex.bytes, pruefsumme: await bereichsprotokollPruefsumme(ex.text) };
};

describe("W10 L-6: Archivvermerke unter eigener Grenze", () => {
  it("G1: Archivvermerke belegen die gemeinsame Grenze nicht (Zahl und Bytes)", () => {
    expect(modulprotokollBelegt(vermerke(50))).toBe(0);
    expect(modulprotokollBelegtBytes(vermerke(50))).toBe(2);   // "[]"
    const andere = Array.from({ length: MODULPROTOKOLL_GRENZE - 1 }, (_, i) => ({ art: "parameter", modul: "bereichsplan", am: AM, von: `l${i}` }));
    /* Ein weiterer gemeinsamer Eintrag passt noch — gleich wie viele Archivvermerke daneben stehen. */
    expect(modulprotokollUeberGrenze([...andere, ...vermerke(300)], [{ art: "parameter", modul: "x", am: AM, von: "l" }], "Speichern")).toBeNull();
  });

  it("G2: Höchstzahl erreicht → 409 mit Code, nichts entfernt; eine darunter → archiviert", async () => {
    expect(Number.isInteger(BEREICH_ARCHIV_GRENZE) && BEREICH_ARCHIV_GRENZE > 0).toBe(true);
    const voll = { modulprotokoll: [...vermerke(BEREICH_ARCHIV_GRENZE), zuordnung(1), zuordnung(2)] };
    const vorher = kopie(voll);
    const r = await bereichsprotokollArchivieren(voll, await bestaetigung(voll), { am: AM, von: "l1", freigegeben: true });
    expect(r.status).toBe(409);
    expect(r.code).toBe(ARCHIV_VERMERKE_HOECHSTZAHL);
    expect(voll).toEqual(vorher);
    const fast = { modulprotokoll: [...vermerke(BEREICH_ARCHIV_GRENZE - 1), zuordnung(1), zuordnung(2)] };
    const r2 = await bereichsprotokollArchivieren(fast, await bestaetigung(fast), { am: AM, von: "l1", freigegeben: true });
    expect(r2.grund).toBeUndefined();
    expect(r2.einstellungen.modulprotokoll.filter((x) => x.art === BEREICH_ARCHIV_ART)).toHaveLength(BEREICH_ARCHIV_GRENZE);
  });

  it("G2: ohne Freigabe bleibt es bei 423 (die Sperre kommt zuerst)", async () => {
    const voll = { modulprotokoll: [...vermerke(BEREICH_ARCHIV_GRENZE), zuordnung(1)] };
    const r = await bereichsprotokollArchivieren(voll, await bestaetigung(voll), { am: AM, von: "l1" });
    expect(r.status).toBe(423);
  });

  it("G3: alle Archivvermerke zusammen bleiben unter 256 KiB (größter Vermerk × Höchstzahl)", () => {
    const groesster = { art: BEREICH_ARCHIV_ART, modul: "bereichsplan", am: "2026-12-03T10:00:00.000+00:00".padEnd(40, "0"),
      von: "x".repeat(60), anzahl: 2000, bytes: 1024 * 1024, pruefsumme: "f".repeat(64), erster: "9".repeat(40), letzter: "9".repeat(40),
      aktenzeichen: "A".repeat(20) };
    const bytes = new TextEncoder().encode(JSON.stringify(groesster)).length;
    expect(bytes * BEREICH_ARCHIV_GRENZE).toBeLessThanOrEqual(256 * 1024);
  });
});
