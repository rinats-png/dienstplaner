/* ==========================================================================
   Nr. 63: Zahlungsstufen (server/lib/zahlungsverzug.mjs). Nur Rechnung, feste Daten; keine Sperre, keine Einschränkung.
   ========================================================================== */
// zeit-ok: alle Tage sind feste Angaben, die Bibliothek liest keine Uhr.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import {
  faelligkeitAusDatum,
  verzugTermine,
  zahlungsTermine,
  mandantVerzugAuswerten,
} from "../server/lib/zahlungsverzug.mjs";
import { BETREIBER_LEER } from "../src/lib/fachlogik.js";

const rg = (nummer, faellig, mehr = {}) => ({ nummer, faellig, mandantId: "m1", brutto: 10, ...mehr });

describe("Nr. 63 Zahlungsziel und Stufen", () => {
  it("Vorgabe des Zahlungsziels: 14 Tage", () => expect(BETREIBER_LEER.zahlungsziel).toBe(14));
  it("Tag 0, 3, 7, 14 ab Fälligkeit, über den Jahreswechsel", () => {
    const v = verzugTermine("2027-12-28", "2028-01-04");
    expect(v.termine.map((t) => t.datum)).toEqual(["2027-12-28", "2027-12-31", "2028-01-04", "2028-01-11"]);
    expect(v.termine.map((t) => t.erreicht)).toEqual([true, true, true, false]);
    expect(verzugTermine("2027-12-28", "2027-12-27").termine.some((t) => t.erreicht)).toBe(false);
    expect(verzugTermine("2027-02-30", "2028-01-01")).toBe(null);
  });
  it("nur eigene, nicht stornierte Rechnungen, die jüngsten drei, ohne Beträge", () => {
    const z = zahlungsTermine([rg("R1", "2027-01-01"), rg("R2", "2027-02-01"), rg("R3", "2027-03-01"), rg("R4", "2027-04-01"),
      rg("R5", "2027-05-01"), { art: "storno", bezug: "R5", mandantId: "m1", nummer: "S1", brutto: -10 }, rg("F", "2027-06-01", { mandantId: "m2" })], "m1", "2027-04-02");
    expect(z.rechnungen.map((r) => r.nummer)).toEqual(["R4", "R3", "R2"]);
    expect(JSON.stringify(z)).not.toMatch(/brutto/);
    expect(zahlungsTermine(undefined, "m1", "2027-04-02")).toBe(null);
  });
  it("UB-04.2 (Nr. 63 / B-16): nur daten.mjs und zahlungsstatus.mjs binden zahlungsverzug.mjs ein", () => {
    const wurzel = path.join(import.meta.dirname, "..", "server");
    const treffer = readdirSync(wurzel, { recursive: true }).map(String).filter((p) => p.endsWith(".mjs") && !p.endsWith("zahlungsverzug.mjs")
      && /zahlungsverzug\.mjs"/.test(readFileSync(path.join(wurzel, p), "utf8"))).sort();
    expect(treffer).toEqual([
      path.join("funktionen", "daten.mjs"),
      path.join("funktionen", "zahlungsstatus.mjs"),
    ]);
  });
  it("UB-04.2 (Nr. 63 / B-16): Tag 0/3/7/13/14, Kulanzverlängerung, Testrechnung & Bezahlt sperren nie", () => {
    expect(faelligkeitAusDatum("2027-01-01")).toBe("2027-01-15");
    expect(verzugTermine("2027-01-15", "2027-01-28")).toMatchObject({ tageSeitFaellig: 13, aktuelleStufe: 7, leseUndExportNur: false });
    expect(verzugTermine("2027-01-15", "2027-01-29")).toMatchObject({ tageSeitFaellig: 14, aktuelleStufe: 14, leseUndExportNur: true });

    const realOffen = { id: "z1", rechnungsNummer: "RE-1", mandantId: "m1", status: "offen", istTestrechnung: false, anbieter: "rechnung", faelligAm: "2027-01-01" };
    expect(mandantVerzugAuswerten([realOffen], "m1", "2027-01-14").leseUndExportNur).toBe(false);
    expect(mandantVerzugAuswerten([realOffen], "m1", "2027-01-15").leseUndExportNur).toBe(true);
    expect(mandantVerzugAuswerten([{ ...realOffen, kulanzVerlaengertBis: "2027-01-20" }], "m1", "2027-01-15").leseUndExportNur).toBe(false);
    expect(mandantVerzugAuswerten([{ ...realOffen, status: "bezahlt" }], "m1", "2027-01-20").leseUndExportNur).toBe(false);
    expect(mandantVerzugAuswerten([{ ...realOffen, status: "storniert" }], "m1", "2027-01-20").leseUndExportNur).toBe(false);
    expect(mandantVerzugAuswerten([{ ...realOffen, istTestrechnung: true }], "m1", "2027-01-20").leseUndExportNur).toBe(false);
    expect(mandantVerzugAuswerten([{ ...realOffen, anbieter: "testausgang" }], "m1", "2027-01-20").leseUndExportNur).toBe(false);
  });
});
