/* ==========================================================================
   Nr. 70: Termine nach Vertragsende (server/lib/vertragsfristen.mjs). Nur Rechnung, feste Daten; keine Sperre, keine Löschung.
   ========================================================================== */
// zeit-ok: alle Tage sind feste Angaben, die Bibliothek liest keine Uhr.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { vertragsendeFristen } from "../server/lib/vertragsfristen.mjs";

const lage = (heute) => vertragsendeFristen("2027-12-31", heute).lage;

describe("Nr. 70 Fristen nach Vertragsende", () => {
  it("Tag 0, 30, 60 als Datum (BE18/19: Erinnerungen separat in mitnahmeTermine)", () => {
    expect(vertragsendeFristen("2027-12-31", "2027-12-31").termine.map((t) => t.datum))
      .toEqual(["2027-12-31", "2028-01-30", "2028-02-29"]);
  });
  it("Lage an den Grenzen (Tag 30 einschließlich)", () => {
    expect([lage("2027-12-30"), lage("2027-12-31"), lage("2028-01-29"), lage("2028-01-30"), lage("2028-01-31"), lage("2028-02-28"), lage("2028-02-29")])
      .toEqual(["vor_ende", "export_vorgesehen", "export_vorgesehen", "export_vorgesehen", "export_beendet", "export_beendet", "loeschpruefung"]);
    expect(vertragsendeFristen("2027-12-31", "2028-01-30").termine.filter((t) => t.erreicht).map((t) => t.tag)).toEqual([0, 30]);
  });
  it("ohne gültiges Vertragsende nichts", () => {
    expect(vertragsendeFristen(null, "2028-01-01")).toBe(null);
    expect(vertragsendeFristen("2027-02-30", "2028-01-01")).toBe(null);
  });
  it("wirkt nirgends außer in der Anzeige und den gesperrten Bibliotheken (vertrags-lebenszyklus.mjs, vertrags-benachrichtigung.mjs, vertragsereignis-lauf.mjs, vertragsereignis-s9-leser.mjs)", () => {
    const wurzel = path.join(import.meta.dirname, "..", "server");
    const treffer = readdirSync(wurzel, { recursive: true }).map(String).filter((p) => p.endsWith(".mjs") && !p.endsWith("vertragsfristen.mjs")
      && /vertragsfristen\.mjs"/.test(readFileSync(path.join(wurzel, p), "utf8")));
    expect(treffer.sort()).toEqual([
      path.join("funktionen", "daten.mjs"),
      path.join("lib", "abrechnung", "vertrags-lebenszyklus.mjs"),
      path.join("lib", "vertrags-benachrichtigung.mjs"),
      path.join("lib", "vertragsereignis-lauf.mjs"),
      path.join("lib", "vertragsereignis-s9-leser.mjs"),
    ]);
  });
});
