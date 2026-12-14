/* Variante C, Schritt C1: Auswahl der Monatsscherben für den Teil-PUT (server/lib/teilweg-auswahl.mjs).
   Reine Funktionen, feste Uhr über das Argument `heute`; noch ohne Aufrufer im Schreibweg (VARIANTE-C-PLAN.md §2, §4). */
import { describe, it, expect } from "vitest";
import {
  teilwegMonate, teilwegAuswahl, grenzMonate, monateZwischen, c2Rueckfall,
  AUSWAHL_HOECHSTENS, KERN_OHNE_FACHWIRKUNG, RAND_TAGE,
} from "../server/lib/teilweg-auswahl.mjs";

const HEUTE = "2026-12-13";
const zelle = (tag, person = "p1") => ({ feld: "abweichungen", k: `${person}|${tag}`, alt: null, neu: "F" });
const rumpf = (zellen, kern) => ({ format: 1, epoche: "abcdef12", zellen, ...(kern ? { kern } : {}) });
const kernMit = (...mandanten) => ({ mandanten });

describe("C1: Monate der Auswahl", () => {
  it("C2: Umfeld ±65 Tage um die Zelle, alle Monate dazwischen (Fachprüfung § 5 Abs. 2 ArbZG: 64 Tage und Vortag)", () => {
    expect(RAND_TAGE).toBe(65);
    expect(teilwegMonate(rumpf([zelle("2026-12-15")]), HEUTE)).toEqual({ monate: ["2026-10", "2026-11", "2026-12", "2027-01", "2027-02"] });
    /* 2026-12-05 − 65 = 2026-10-01, 2026-12-06 − 65 = 2026-10-02; 2026-10-27 + 65 = 2026-12-31. */
    expect(teilwegMonate(rumpf([zelle("2026-12-05")]), HEUTE).monate[0]).toBe("2026-10");
    expect(teilwegMonate(rumpf([zelle("2026-12-04")]), HEUTE).monate[0]).toBe("2026-09");
    expect(teilwegMonate(rumpf([zelle("2026-10-27")]), HEUTE).monate.at(-1)).toBe("2026-12");
    expect(teilwegMonate(rumpf([zelle("2026-10-28")]), HEUTE).monate.at(-1)).toBe("2027-01");
  });

  it("Jahresgrenze und Februar im Schaltjahr", () => {
    expect(teilwegMonate(rumpf([zelle("2027-01-02")]), HEUTE).monate).toEqual(["2026-10", "2026-11", "2026-12", "2027-01", "2027-02", "2027-03"]);
    /* 2028-04-30 − 65 = 2028-02-25 (Schaltjahr), 2028-05-01 − 65 = 2028-02-26. */
    expect(teilwegMonate(rumpf([zelle("2028-04-30")]), HEUTE).monate[0]).toBe("2028-02");
    expect(teilwegMonate(rumpf([zelle("2028-04-01")]), HEUTE).monate[0]).toBe("2028-01");
  });

  it("C2: Kernänderung geht vor dem Lesen auf Stufe 1, reine Zellen nicht", () => {
    expect(c2Rueckfall(rumpf([zelle("2026-12-15")]))).toBe(null);
    expect(c2Rueckfall(rumpf([zelle("2026-12-15")], {}))).toBe(null);
    expect(c2Rueckfall(rumpf([], { abwesenheiten: { basis: "0".repeat(32), wert: [] } }))).toBe("kern");
    expect(c2Rueckfall(rumpf([], /** @type {any} */ ([])))).toBe("kern");
    expect(c2Rueckfall(null)).toBe("ungueltig");
  });

  it("jede Kernänderung (auch nur Abwesenheiten, keine strukturAenderung) bringt den Horizont heute − 7 bis heute + 127", () => {
    const r = teilwegMonate(rumpf([], { abwesenheiten: { basis: "0".repeat(32), wert: [] } }), HEUTE);
    expect(r.monate).toEqual(["2026-12", "2027-01", "2027-02", "2027-03", "2027-04"]);
    /* Am Monatsanfang reicht der Horizont in den Vormonat. */
    const a = teilwegMonate(rumpf([], { dienstarten: { basis: "0".repeat(32), wert: [] } }), "2027-01-03");
    expect(a.monate[0]).toBe("2026-12");
    expect(a.monate.at(-1)).toBe("2027-05");
  });

  it("die Liste wirkungsloser Kernfelder ist leer (jedes Feld darin braucht einen eigenen Nachweis)", () => {
    expect(KERN_OHNE_FACHWIRKUNG).toEqual([]);
    expect(Object.isFrozen(KERN_OHNE_FACHWIRKUNG)).toBe(true);
  });

  it("fail-closed: ungültiger Tag, ungültiger Schlüssel, leerer Rumpf", () => {
    expect(teilwegMonate(rumpf([zelle("2026-02-30")]), HEUTE)).toEqual({ rueckfall: "ungueltig" });
    expect(teilwegMonate(rumpf([{ feld: "abweichungen", k: "ohne-datum" }]), HEUTE)).toEqual({ rueckfall: "ungueltig" });
    expect(teilwegMonate(rumpf([zelle("2026-12-15")]), "13.12.2026")).toEqual({ rueckfall: "ungueltig" });
    expect(teilwegMonate(null, HEUTE)).toEqual({ rueckfall: "ungueltig" });
    expect(teilwegMonate(rumpf([]), HEUTE)).toEqual({ rueckfall: "leer" });
  });

  it("monateZwischen schließt beide Enden ein", () => {
    expect(monateZwischen("2026-11-30", "2027-02-01")).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
  });
});

describe("C1: Auswahl aus dem Kern", () => {
  const m1 = { id: "m1" }, m2 = { id: "m2" };

  it("Grenzmonate nach F22 2b: Plan-Stichtag mit der Mindestfrist 24 Monate", () => {
    const g = grenzMonate({ id: "m1" }, HEUTE);
    expect(g).toContain("2024-12");
    expect(g.every((m) => /^\d{4}-\d{2}$/.test(m))).toBe(true);
  });

  it("I2: nur Scherben des Betriebs der Sitzung, Zelle und Grenzmonate", () => {
    const w = teilwegAuswahl({ mandantId: "m2" }, rumpf([zelle("2026-12-15")]), HEUTE);
    const ids = w(kernMit(m1, m2));
    expect(w.grund).toBe(null);
    expect(ids.every((id) => id.startsWith("m2::"))).toBe(true);
    expect(ids).toContain("m2::2026-12");
    for (const g of grenzMonate(m2, HEUTE)) expect(ids).toContain(`m2::${g}`);
  });

  it("laufende Korrektur in einem anderen Betrieb des Raums: Stufe 1 (raumweit)", () => {
    const mk = { id: "m1", monatsabschluss: { "2026-11": { korrektur: { offen: true } } } };
    const w = teilwegAuswahl({ mandantId: "m2" }, rumpf([zelle("2026-12-15")]), HEUTE);
    expect(w(kernMit(mk, m2))).toBe(null);
    expect(w.grund).toBe("korrektur");
  });

  it("Betrieb nicht eindeutig oder unbekannt: Stufe 1", () => {
    const w = teilwegAuswahl({ mandantId: "m1" }, rumpf([zelle("2026-12-15")]), HEUTE);
    expect(w(kernMit(m1, { id: "m1" }))).toBe(null);
    expect(w.grund).toBe("betrieb");
    const u = teilwegAuswahl({ mandantId: "mX" }, rumpf([zelle("2026-12-15")]), HEUTE);
    expect(u(kernMit(m1, m2))).toBe(null);
    expect(u.grund).toBe("betrieb");
    const d = teilwegAuswahl({ mandantId: "m1" }, rumpf([zelle("2026-12-15")]), HEUTE);
    expect(d(kernMit(m1, {}, {}))).toBe(null);
    expect(d.grund).toBe("betrieb");
  });

  it(`mehr als ${AUSWAHL_HOECHSTENS} Monate: Stufe 1; Kernänderung mit Zelle außerhalb des Horizonts ebenso`, () => {
    const viele = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07"].map((m) => zelle(`${m}-15`));
    const w = teilwegAuswahl({ mandantId: "m1" }, rumpf(viele), HEUTE);
    expect(w(kernMit(m1))).toBe(null);
    expect(w.grund).toBe("auswahl-gross");
    const k = teilwegAuswahl({ mandantId: "m1" }, rumpf(["2026-03-15", "2026-05-15", "2026-07-15"].map((t) => zelle(t)), { abwesenheiten: { basis: "0".repeat(32), wert: [] } }), HEUTE);
    expect(k(kernMit(m1))).toBe(null);
    expect(k.grund).toBe("auswahl-gross");
  });

  it("Rückfallgrund wird je Aufruf neu gesetzt; ungültiger Rumpf meldet seinen Grund", () => {
    const w = teilwegAuswahl({ mandantId: "m1" }, rumpf([zelle("2026-12-15")]), HEUTE);
    expect(w(kernMit(m1, { id: "m1" }))).toBe(null);
    expect(w(kernMit(m1))).not.toBe(null);
    expect(w.grund).toBe(null);
    const u = teilwegAuswahl({ mandantId: "m1" }, rumpf([]), HEUTE);
    expect(u(kernMit(m1))).toBe(null);
    expect(u.grund).toBe("leer");
    expect(teilwegAuswahl({ mandantId: "m1" }, rumpf([zelle("2026-12-15")]), HEUTE)(null)).toBe(null);
  });
});
