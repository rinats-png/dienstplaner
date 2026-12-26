/* ==========================================================================
   Reine Client-Sperren (E-2 Nachtrag, 2026-12-03): Was die Oberfläche nur mit org.edit (Leitung, Kundenrolle) freigibt,
   muss auch der Server nur mit org.edit annehmen — über den vollen Schreibweg (PUT /api/bestand → zusammenfuehren).
     K1  Zuschlagsregeln `zuschlaege` (abrechnungsdaten.jsx: Felder und Löschen nur org.edit; wirken auf Lohnexport und Ist-Einfrieren).
     K2  Einstufung der Einheit für PpUG und PPP-RL `einheiten[].ppugvBereich`, `pppBereich`, `pppArt`
         (untergrenzen.jsx, therapieminuten.jsx: nur org.edit; bestimmen, welche Untergrenzen gelten).
   Für die Planung (ohne org.edit) bleibt der gespeicherte Stand; Leitung und Kundenrolle ändern weiter.
   ========================================================================== */
import "./hilfen/ohne-produktschalter.mjs";   // Zustand „Schalter aus“ unabhängig von der Umgebung (Lohn, Tarifwechsel, Selbststart)
import { describe, it, expect } from "vitest";
import { branchenbestand, schreibeAls, SITZUNGEN } from "./hilfen/branchenbetrieb.mjs";
import { bestandFuerRolle, zusammenfuehren } from "../server/lib/rechte.mjs";
import { teileAnwenden, version } from "../server/lib/teilweg.mjs";

const ZUSCHLAG = { id: "z1", name: "Nacht", art: "nacht", prozent: 25, aktiv: true };
const QUAL = { id: "q1", name: "Erste Hilfe", kurz: "EH" };
function bestand() {
  const g = branchenbestand();
  const m = g.mandanten[0];
  m.zuschlaege = [{ ...ZUSCHLAG }];
  m.qualifikationen = [{ ...QUAL }];
  m.einheiten = [{ id: "e1", versatzTage: 0, ppugvBereich: "intensiv", pppBereich: "erwachsene", pppArt: "vollstationaer" }];
  return g;
}
const betrieb = (r) => {
  expect(r.verweigert, r.verweigert).toBeUndefined();
  return r.mandanten[0];
};

describe("Reine Client-Sperren: Server hält org.edit", () => {
  /* W14 L-3: Eine echte Änderung ohne org.edit → 403 (wie Dienstarten), nicht still zurückgestellt — die Oberfläche folgt einer
     Betriebsmatrix (mandant.matrix), der Server der statischen; sonst sähe die Planung „gespeichert“, ohne dass etwas wirkt.
     Fehlt das Feld, bleibt der gespeicherte Stand (eine Kopie ohne das Feld ist keine Änderung). */
  it("K1: Planung ändert, ergänzt oder leert Zuschlagsregeln → 403; fehlt das Feld → gespeicherter Stand", () => {
    for (const aendern of [
      (m) => { m.zuschlaege[0].prozent = 99; },
      (m) => { m.zuschlaege[0].aktiv = false; },
      (m) => { m.zuschlaege.push({ id: "z2", name: "Extra", art: "sonntag", prozent: 50, aktiv: true }); },
      (m) => { m.zuschlaege = []; },
    ]) expect(schreibeAls(bestand(), "PL", aendern).verweigert).toMatch(/Zuschlagsregeln/);
    expect(betrieb(schreibeAls(bestand(), "PL", (m) => { delete m.zuschlaege; })).zuschlaege).toEqual([ZUSCHLAG]);
    expect(betrieb(schreibeAls(bestand(), "PL", () => {})).zuschlaege).toEqual([ZUSCHLAG]);
  });

  it("K1: Leitung und Kundenrolle ändern Zuschlagsregeln", () => {
    for (const r of ["LT", "KD"])
      expect(betrieb(schreibeAls(bestand(), r, (m) => { m.zuschlaege[0].prozent = 30; })).zuschlaege[0].prozent).toBe(30);
  });

  it("K2: Planung stuft Einheiten um (PpUG/PPP-RL) → 403; fehlt das Feld → gespeicherter Stand; andere Einheitsfelder weiter", () => {
    for (const aendern of [
      (m) => { m.einheiten[0].ppugvBereich = ""; },
      (m) => { m.einheiten[0].pppBereich = "kinder"; },
      (m) => { m.einheiten.push({ id: "e2", versatzTage: 0, ppugvBereich: "intensiv" }); },
    ]) expect(schreibeAls(bestand(), "PL", aendern).verweigert).toMatch(/Einstufung/);
    const r = betrieb(schreibeAls(bestand(), "PL", (m) => { delete m.einheiten[0].pppArt; m.einheiten[0].versatzTage = 1; }));
    expect(r.einheiten[0]).toMatchObject({ ppugvBereich: "intensiv", pppBereich: "erwachsene", pppArt: "vollstationaer", versatzTage: 1 });
    const neu = betrieb(schreibeAls(bestand(), "PL", (m) => { m.einheiten.push({ id: "e2", versatzTage: 0 }); }));
    expect(neu.einheiten.find((e) => e.id === "e2")).toBeTruthy();
  });

  it("K3 (hält schon): die letzte aktive Leitung kann ihre Zugangsart nicht umstellen (Oberfläche: plan.js setzeRolle)", () => {
    const r = schreibeAls(bestand(), "LT", (m) => { m.personen.find((p) => p.id === "l1").rolle = "planer"; });
    const leitungen = r.verweigert ? 1 : r.mandanten[0].personen.filter((p) => p.rolle === "leitung").length;
    expect(leitungen, "letzte Leitung abgestuft").toBe(1);
  });

  it("K4 (hält schon): Schichtverantwortung, Beschäftigte und Betriebsrat ändern Betriebsmittel nicht (Oberfläche: staff.edit oder org.edit)", () => {
    for (const r of ["SV", "MA", "BR"]) {
      const g = bestand();
      g.mandanten[0].betriebsmittel = [{ id: "bm1", name: "Defibrillator", pruefung: "2027-01-01" }];
      const aus = schreibeAls(g, r, (m) => { if (Array.isArray(m.betriebsmittel) && m.betriebsmittel[0]) m.betriebsmittel[0].pruefung = "2030-01-01"; else m.betriebsmittel = []; });
      if (aus && !aus.verweigert) expect(aus.mandanten[0].betriebsmittel, r).toEqual(g.mandanten[0].betriebsmittel);
    }
  });

  it("K2: Leitung stuft um", () => {
    const r = betrieb(schreibeAls(bestand(), "LT", (m) => { m.einheiten[0].ppugvBereich = "geriatrie"; m.einheiten[0].pppArt = "teilstationaer"; }));
    expect(r.einheiten[0]).toMatchObject({ ppugvBereich: "geriatrie", pppArt: "teilstationaer" });
  });

  it("K5 (R-02): Planung ändert, ergänzt oder leert Qualifikationskatalog → 403; fehlt das Feld → gespeicherter Stand", () => {
    for (const aendern of [
      (m) => { m.qualifikationen[0].name = "Umbenannt"; },
      (m) => { m.qualifikationen.push({ id: "q2", name: "Brandschutz", kurz: "BS" }); },
      (m) => { m.qualifikationen = []; },
    ]) expect(schreibeAls(bestand(), "PL", aendern).verweigert).toMatch(/Qualifikationskatalog/);
    expect(betrieb(schreibeAls(bestand(), "PL", (m) => { delete m.qualifikationen; })).qualifikationen).toEqual([QUAL]);
    expect(betrieb(schreibeAls(bestand(), "PL", () => {})).qualifikationen).toEqual([QUAL]);
  });

  it("K5 (R-02): Schichtverantwortung, Beschäftigte und Betriebsrat ändern Qualifikationskatalog nicht", () => {
    expect(schreibeAls(bestand(), "SV", (m) => { m.qualifikationen.push({ id: "q2", name: "Brandschutz", kurz: "BS" }); }).verweigert)
      .toMatch(/Qualifikationskatalog/);
    for (const r of ["MA", "BR"]) {
      const g = bestand();
      const aus = schreibeAls(g, r, (m) => { m.qualifikationen = [{ id: "q2", name: "Fremd", kurz: "FR" }]; });
      if (aus && !aus.verweigert) expect(aus.mandanten[0].qualifikationen, r).toEqual([QUAL]);
    }
  });

  it("K5 (R-02): Leitung und Kundenrolle ändern Qualifikationskatalog", () => {
    for (const r of ["LT", "KD"])
      expect(betrieb(schreibeAls(bestand(), r, (m) => { m.qualifikationen[0].name = `Neu ${r}`; })).qualifikationen[0].name).toBe(`Neu ${r}`);
  });

  it("K5 (R-02): Teilweg (kern:qualifikationen) verweigert Planung und erlaubt Leitung", () => {
    const g = bestand();
    const id = g.mandanten[0].id;
    const neuQ = [{ ...QUAL }, { id: "q2", name: "Brandschutz", kurz: "BS" }];
    const versuch = (rolle) => {
      const sitz = SITZUNGEN[rolle];
      const sicht = bestandFuerRolle(g, sitz);
      const t = teileAnwenden(sicht, id, { kern: { qualifikationen: { basis: version(sicht.mandanten[0].qualifikationen), wert: neuQ } } });
      expect(t.konflikt).toBeUndefined();
      return zusammenfuehren(g, t.virtuell, sitz);
    };
    expect(versuch("PL").verweigert).toMatch(/Qualifikationskatalog/);
    expect(betrieb(versuch("LT")).qualifikationen).toEqual(neuQ);
  });
});
