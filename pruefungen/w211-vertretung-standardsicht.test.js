/* ==========================================================================
   W211 Teil 2 (N-09 a, Betreiberentscheidung 06.12.2026): aggregierte Standardsicht für die Auswertungen der Vertretung (Betriebsrat,
   Personalrat, Mitarbeitervertretung), dunkel hinter CENTRIC_VERTRETUNG_AGGREGIERT (Vorgabe aus, nur genau "true").
   Der Schalter setzt in der Antwort der Vertretung nur die Kennzeichnung `sichtStandard` (nie gespeichert): Auswertungen sind standardmäßig die
   aggregierte Form (br-auswertung, Bestätigungszähler), operative Einzelinformationen bleiben entsprechend der eingeräumten Rechte. Keine
   pauschale Aggregation des Bestands, keine Erweiterung von Zugriffsrechten (Rechtematrix unverändert).
   S1 aus: Antwort wie bisher, kein Feld.  S2 an: nur das Kennzeichen kommt dazu, sonst bytegleich zu aus (Bestand und Rechte unverändert).
   S3 nur die Vertretung bekommt es; andere Rollen nie.  S4 nur genau "true".  S5 das Kennzeichen wird nie gespeichert (Schreibweg entfernt es).
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { bestandFuerRolle, abgeleiteteEntfernen } from "../server/lib/rechte.mjs";
import { vertretungAggregiertAn } from "../server/lib/schalter.mjs";

const gesamt = () => ({ version: 1, stand: 1, mandanten: [{ id: "m1", einheiten: [{ id: "e1" }],
  personen: [{ id: "b1", vorname: "B", nachname: "R", rolle: "betriebsrat", status: "aktiv", bereich: "ALLE" },
    { id: "p1", vorname: "P", nachname: "L", rolle: "planer", status: "aktiv", bereich: "ALLE" }],
  einstellungen: {}, abweichungen: [{ id: "a1", personId: "p1", datum: "2026-12-01", dienstId: "F" }] }] });
const sicht = (rolle, person) => bestandFuerRolle(gesamt(), { rolle, person, betrieb: 0 }).mandanten[0];
const alt = process.env.CENTRIC_VERTRETUNG_AGGREGIERT;
afterEach(() => { if (alt === undefined) delete process.env.CENTRIC_VERTRETUNG_AGGREGIERT; else process.env.CENTRIC_VERTRETUNG_AGGREGIERT = alt; });

describe("W211 N-09 a: Standardsicht der Vertretung (dunkel)", () => {
  it("S1 aus (Vorgabe): kein Kennzeichen", () => {
    delete process.env.CENTRIC_VERTRETUNG_AGGREGIERT;
    expect(vertretungAggregiertAn()).toBe(false);
    expect(sicht("betriebsrat", "b1").sichtStandard).toBeUndefined();
  });
  it("S2 an: nur das Kennzeichen kommt dazu, Bestand und Rechte bleiben gleich", () => {
    delete process.env.CENTRIC_VERTRETUNG_AGGREGIERT;
    const aus = sicht("betriebsrat", "b1");
    process.env.CENTRIC_VERTRETUNG_AGGREGIERT = "true";
    const an = sicht("betriebsrat", "b1");
    expect(an.sichtStandard).toEqual({ auswertung: "aggregiert", operativ: "nach-rechten" });
    const { sichtStandard, ...rest } = an; // eslint-disable-line no-unused-vars
    expect(rest).toEqual(aus);                                   // keine Erweiterung, keine Beschneidung
  });
  it("S3 andere Rollen bekommen es nie", () => {
    process.env.CENTRIC_VERTRETUNG_AGGREGIERT = "true";
    for (const [rolle, person] of [["planer", "p1"], ["leitung", null], ["mitarbeiter", "p1"]]) expect(sicht(rolle, person).sichtStandard, rolle).toBeUndefined();
  });
  it("S4 nur genau true schaltet ein", () => {
    for (const w of ["1", "TRUE", " true", "true ", "an", "yes", ""]) { process.env.CENTRIC_VERTRETUNG_AGGREGIERT = w; expect(vertretungAggregiertAn(), w).toBe(false); }
    process.env.CENTRIC_VERTRETUNG_AGGREGIERT = "true";
    expect(vertretungAggregiertAn()).toBe(true);
  });
  it("S5 das Kennzeichen wird nie gespeichert", () => {
    const g = { mandanten: [{ id: "m1", sichtStandard: { auswertung: "aggregiert" }, personen: [] }] };
    expect(abgeleiteteEntfernen(g)).toEqual({ mandanten: [{ id: "m1", personen: [] }] });
  });
});
