/* ==========================================================================
   P18-3b — ENTWURFSZELLEN: LÖSCHFRIST UND AUSKUNFT (WP-23 Option C)

   Review W6b I-4, Koordinatorentscheidung: Bevor ein Schreiber (P18-4) integriert wird,
   gehen Entwurfszellen mit der Plandatenfrist (aufbewahrung PLAN_FELDER), und die
   Selbstauskunft (Art. 15) nennt die eigenen Entwurfszellen — gekennzeichnet
   „Entwurf, nicht veröffentlicht“, ohne `von` (Vorlage 2.2, wie PR-B uebernommenVon).
   Ohne Feld bleibt alles wie heute (kein neuer Schlüssel im Betrieb, im Bericht, in der Auskunft).
   Alles synthetisch.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { PLAN_FELDER, raeumen, vorschau, stichtage } from "../server/lib/aufbewahrung.mjs";
import { auskunftBauen } from "../server/lib/auskunft.mjs";

const HEUTE = "2029-06-15";
const ALT = "2026-01-10";      // älter als die Plandatenfrist (mindestens 24 Monate)
const JUNG = "2029-07-02";
const person = (id) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle: "mitarbeiter", bereich: "e1", eintritt: "2020-01-01" });
const zelle = (wert, basis, von = "p1") => ({ wert, basis, herkunft: "mensch", am: "2029-06-01T08:00:00Z", von });
const betrieb = (extra = {}) => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }], zyklus: { tage: ["F", "-"] }, anker: "2020-01-01",
  personen: [person("a1"), person("b1"), person("p1")], abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {},
  aenderungen: [], nachrichten: [], ...extra });
const mitEntwurf = () => betrieb({ entwurfAbweichungen: {
  [`a1|${ALT}`]: zelle("F", "-"), [`a1|${JUNG}`]: zelle("-", "F"), [`b1|${JUNG}`]: zelle("F", "-"), "kaputt": zelle("F", "-") } });

describe("P18-3b Löschfrist", () => {
  it("Vorbedingung: ALT liegt vor dem Plan-Stichtag, JUNG danach", () => {
    const st = stichtage(betrieb(), HEUTE);
    expect(ALT < st.plan && JUNG > st.plan).toBe(true);
  });

  it("PLAN_FELDER führt entwurfAbweichungen", () => {
    expect(PLAN_FELDER).toContain("entwurfAbweichungen");
  });

  it("Pflicht-Mutation: der Löschlauf entfernt die abgelaufene Entwurfszelle, behält junge und unlesbare Schlüssel", () => {
    const { mandant } = raeumen(mitEntwurf(), HEUTE);
    expect(Object.keys(mandant.entwurfAbweichungen).sort()).toEqual([`a1|${JUNG}`, `b1|${JUNG}`, "kaputt"]);
  });

  it("die Vorschau zählt die abgelaufene Entwurfszelle", () => {
    expect(vorschau(mitEntwurf(), HEUTE).plandaten.entwurfAbweichungen).toBe(1);
  });

  it("ohne Feld: kein neuer Schlüssel im Betrieb und im Bericht (keine Verhaltensänderung bei aus)", () => {
    const { mandant } = raeumen(betrieb(), HEUTE);
    expect("entwurfAbweichungen" in mandant).toBe(false);
    expect("entwurfAbweichungen" in vorschau(betrieb(), HEUTE).plandaten).toBe(false);
  });
});

describe("P18-3b Selbstauskunft", () => {
  const bau = (m, pid, umfang = "selbst") => auskunftBauen(m, m.personen.find((p) => p.id === pid),
    { raum: "r", erstellt: "2029-06-15T10:00:00.000Z", umfang });

  it("nennt nur die eigenen Entwurfszellen, gekennzeichnet, ohne von", () => {
    const a = bau(mitEntwurf(), "a1");
    expect(a.entwurfszellen).toEqual([
      { datum: ALT, status: "unveröffentlicht", entwurf: "F", veroeffentlicht: "-", herkunft: "mensch", am: "2029-06-01T08:00:00Z" },
      { datum: JUNG, status: "unveröffentlicht", entwurf: "-", veroeffentlicht: "F", herkunft: "mensch", am: "2029-06-01T08:00:00Z" }]);
    expect(a.entwurfHinweis).toMatch(/Entwurf, nicht veröffentlicht/);
    expect(JSON.stringify(a.entwurfszellen)).not.toMatch(/p1|"von"/);
    expect(JSON.stringify(a)).not.toContain(`b1|${JUNG}`);
  });

  it("wert null (Abweichung entfernen) heißt in der Auskunft: Schichtfolge", () => {
    const m = betrieb({ entwurfAbweichungen: { [`a1|${JUNG}`]: zelle(null, "F") } });
    expect(bau(m, "a1").entwurfszellen).toEqual([{ datum: JUNG, status: "unveröffentlicht", entwurf: null, veroeffentlicht: "F", herkunft: "mensch", am: "2029-06-01T08:00:00Z" }]);
  });

  it("ohne eigene Entwurfszelle: kein Feld (Auskunft wie heute)", () => {
    expect("entwurfszellen" in bau(betrieb(), "a1")).toBe(false);
    expect("entwurfHinweis" in bau(betrieb(), "a1")).toBe(false);
    expect("entwurfszellen" in bau(mitEntwurf(), "p1")).toBe(false);
  });
});
