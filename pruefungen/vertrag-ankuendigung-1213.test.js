/* ==========================================================================
   Nr. 69 und Nr. 73: Ankündigungstermine (server/lib/vertragsankuendigung.mjs). Nur Rechnung, feste Daten; kein Versand,
   keine Preisänderung, keine Sperre.
   ========================================================================== */
// zeit-ok: alle Tage sind feste Angaben, die Bibliothek liest keine Uhr.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { preisankuendigungVorschau as preis, unterauftragAnkuendigungen as ankuendigungen, UNTERAUFTRAG_ANKUENDIGUNGEN }
  from "../server/lib/vertragsankuendigung.mjs";

describe("Nr. 69 Preisankündigung", () => {
  it("monatlich: frühestens 90 Tage später, Stufen 90/60/30/7, Sonderkündigung bis zum Vortag", () => {
    const v = preis({ heute: "2027-01-01" });
    expect(v).toMatchObject({ fruehestensAb: "2027-04-01", bezahltBis: null, sonderkuendigungBis: "2027-03-31" });
    expect(v.stufen.map((s) => [s.tageVorher, s.datum, s.erreicht])).toEqual([[90, "2027-01-01", true], [60, "2027-01-31", false],
      [30, "2027-03-02", false], [7, "2027-03-25", false]]);
  });
  it("bezahlte Jahreslaufzeit: erst nach ihrem Ende, auch wenn sie noch nicht begonnen hat", () => {
    expect(preis({ heute: "2027-03-01", jahresAb: "2027-01-15" })).toMatchObject({ fruehestensAb: "2028-01-15", bezahltBis: "2028-01-14" });
    expect(preis({ heute: "2027-03-01", jahresAb: "2027-09-01" })).toMatchObject({ fruehestensAb: "2028-09-01", bezahltBis: "2028-08-31" });
  });
  it("Jahr endet innerhalb der 90 Tage oder ist abgelaufen: es zählt der Vorlauf", () => {
    expect(preis({ heute: "2027-12-01", jahresAb: "2027-01-15" })).toMatchObject({ fruehestensAb: "2028-02-29", bezahltBis: null });
    expect(preis({ heute: "2029-01-01", jahresAb: "2027-01-15" })).toMatchObject({ fruehestensAb: "2029-04-01", bezahltBis: null });
  });
  it("ungültige Angaben: nichts gerechnet", () => {
    expect(preis({ heute: "2027-02-30" })).toBe(null);
    expect(preis({ heute: "2027-01-01", jahresAb: "bald" })).toBe(null);
  });
});

const ganz = { kennung: "u1", angekuendigtAm: "2027-01-01", geplantAm: "2027-01-29", dienstleister: "Beispiel", zweck: "z",
  verarbeitung: "v", speicherregion: "r", datenschutzgrundlage: "d", einspruch: "e" };

describe("Nr. 73 Unterauftragsverarbeiter", () => {
  it("heute ist nichts angekündigt", () => expect(UNTERAUFTRAG_ANKUENDIGUNGEN).toEqual([]));
  it("Stufen 28/14/3 vor dem geplanten Zeitpunkt", () => {
    const [a] = ankuendigungen([ganz], "2027-01-15");
    expect(a).toMatchObject({ vollstaendig: true, fehlt: [] });
    expect(a.stufen.map((s) => [s.datum, s.erreicht])).toEqual([["2027-01-01", true], ["2027-01-15", true], ["2027-01-26", false]]);
  });
  it("zu kurzer Vorlauf, fehlende Angaben oder ungültige Daten: nicht vollständig", () => {
    expect(ankuendigungen([{ ...ganz, angekuendigtAm: "2027-01-02" }], "2027-01-02")[0]).toMatchObject({ vorlaufEingehalten: false, vollstaendig: false });
    expect(ankuendigungen([{ ...ganz, speicherregion: " " }], "2027-01-02")[0]).toMatchObject({ fehlt: ["speicherregion"], vollstaendig: false });
    expect(ankuendigungen([{ ...ganz, geplantAm: "offen" }], "2027-01-02")[0]).toMatchObject({ vollstaendig: false, stufen: [] });
  });
});

describe("Nr. 69/73 ohne Wirkung", () => {
  it("nur daten.mjs und die gesperrten OP-09-Wiedervorlage-Bibliotheken binden das Modul ein", () => {
    const wurzel = path.join(import.meta.dirname, "..", "server");
    const treffer = readdirSync(wurzel, { recursive: true }).map(String).filter((p) => p.endsWith(".mjs") && !p.endsWith("vertragsankuendigung.mjs")
      && /vertragsankuendigung\.mjs"/.test(readFileSync(path.join(wurzel, p), "utf8")));
    expect(treffer.sort()).toEqual([
      path.join("funktionen", "daten.mjs"),
      path.join("lib", "preiserinnerungen.mjs"),
      path.join("lib", "preiswiedervorlage.mjs"),
    ]);
  });
});

describe("OP-09 Routen-Sonden (fail-closed bei deaktivierten Schaltern)", () => {
  it("weist /api/preiswiedervorlage und /api/sla-wartung ohne Freigabe mit 404 ab", async () => {
    const altV = process.env.CENTRIC_VERTRAGSDATEN;
    const altB = process.env.CENTRIC_BUCHUNG_AKTIV;
    const altN = process.env.CENTRIC_BETREIBER_FREIGABEN_NOTAUS;
    process.env.CENTRIC_VERTRAGSDATEN = "false";
    process.env.CENTRIC_BUCHUNG_AKTIV = "false";
    process.env.CENTRIC_BETREIBER_FREIGABEN_NOTAUS = "true";
    try {
      const { default: preiswiedervorlage } = await import("../server/funktionen/preiswiedervorlage.mjs");
      const { default: sla } = await import("../server/funktionen/sla-wartung.mjs");
      const headers = { host: "127.0.0.1", origin: "http://127.0.0.1" };
      const rPreis = await preiswiedervorlage(new Request("http://127.0.0.1/api/preiswiedervorlage", { method: "GET", headers }));
      const rSla = await sla(new Request("http://127.0.0.1/api/sla-wartung", { method: "GET", headers }));
      expect(rPreis.status).toBe(404);
      expect(rSla.status).toBe(404);
    } finally {
      if (altV === undefined) delete process.env.CENTRIC_VERTRAGSDATEN; else process.env.CENTRIC_VERTRAGSDATEN = altV;
      if (altB === undefined) delete process.env.CENTRIC_BUCHUNG_AKTIV; else process.env.CENTRIC_BUCHUNG_AKTIV = altB;
      if (altN === undefined) delete process.env.CENTRIC_BETREIBER_FREIGABEN_NOTAUS; else process.env.CENTRIC_BETREIBER_FREIGABEN_NOTAUS = altN;
    }
  });
});
