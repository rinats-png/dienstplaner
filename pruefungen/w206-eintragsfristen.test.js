/* ==========================================================================
   W206 Teil 5 (A-8, FN-32): Datenmodell „Frist je Eintragsart“ des Modulprotokolls mit Anker „Ende der Nutzung“.
   Nur Modell und Vorgabe (Regel vorläufig) — OHNE Löschwirkung: Kein Lauf liest es.
   E1 Vorgabe: personenbezogene Zuordnungen 24 Monate ab Erfassung; Nachweise (Schalter, Mitbestimmung, Parameter,
      Regelwerte) 24 Monate ab Ende der Nutzung; Vermerke des Bereichsprotokolls dauerhaft; Regel vorläufig.
   E2 Ende der Nutzung: Modul zuletzt ausgeschaltet → dessen Zeitpunkt; eingeschaltet oder nie → offen (null).
      Regelwert zuletzt entfernt → dessen Zeitpunkt.
   E3 Fristende je Eintrag; unbekannte Art → keine Regel (bleibt); Nutzung läuft → kein Fristende.
   E4 Keine Wirkung: nur dieser Test importiert das Modul.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { EINTRAGSFRISTEN, EINTRAGSFRISTEN_REGEL, nutzungsende, eintragFristende } from "../server/lib/eintragsfristen.mjs";
import { BEREICH_PROTOKOLL_ART, BEREICH_ARCHIV_ART, BEREICH_LUECKE_ART } from "../server/lib/branchenmodule.mjs";

const liste = [
  { art: "eingeschaltet", modul: "pflege", am: "2025-01-10T08:00:00.000Z", von: "p1" },
  { art: "mitbestimmung", modul: "pflege", am: "2025-01-11T08:00:00.000Z", von: "p1" },
  { art: "ausgeschaltet", modul: "pflege", am: "2025-06-30T08:00:00.000Z", von: "p1" },
  { art: "eingeschaltet", modul: "wache", am: "2025-02-01T08:00:00.000Z", von: "p1" },
  { art: "regelwert", regelId: "R1", am: "2025-03-01T08:00:00.000Z", von: "p1" },
  { art: "regelwert-entfernt", regelId: "R1", am: "2025-08-31T08:00:00.000Z", von: "p1" },
  { art: BEREICH_PROTOKOLL_ART, modul: "bereichsplan", am: "2025-04-30T08:00:00.000Z", von: "p1" },
  { art: BEREICH_LUECKE_ART, modul: "bereichsplan", am: "2025-05-01T08:00:00.000Z", von: "p1" },
];

describe("W206 Frist je Eintragsart (Modell, ohne Löschwirkung)", () => {
  it("E1 Vorgabe und Regelstatus", () => {
    expect(EINTRAGSFRISTEN_REGEL).toMatchObject({ regelId: "AUFB-EINTRAGSART-01", pruefstatus: "vorlaeufig" });
    expect(EINTRAGSFRISTEN[BEREICH_PROTOKOLL_ART]).toMatchObject({ anker: "erfassung", monate: 24, personenbezogen: true });
    for (const a of ["eingeschaltet", "ausgeschaltet", "mitbestimmung", "parameter", "regelwert", "regelwert-entfernt"])
      expect(EINTRAGSFRISTEN[a], a).toMatchObject({ anker: "nutzungsende", monate: 24, personenbezogen: false });
    for (const a of [BEREICH_ARCHIV_ART, BEREICH_LUECKE_ART]) expect(EINTRAGSFRISTEN[a], a).toMatchObject({ anker: "dauerhaft", monate: null });
    expect(Object.isFrozen(EINTRAGSFRISTEN)).toBe(true);
    expect(Object.isFrozen(EINTRAGSFRISTEN[BEREICH_PROTOKOLL_ART])).toBe(true);
  });
  it("E2 Ende der Nutzung", () => {
    expect(nutzungsende(liste, liste[1])).toBe("2025-06-30");
    expect(nutzungsende(liste, liste[3])).toBeNull();
    expect(nutzungsende(liste, liste[4])).toBe("2025-08-31");
    expect(nutzungsende([...liste, { art: "eingeschaltet", modul: "pflege", am: "2025-09-01T00:00:00.000Z" }], liste[1])).toBeNull();
  });
  it("E3 Fristende je Eintrag", () => {
    expect(eintragFristende(liste, liste[6])).toEqual({ art: BEREICH_PROTOKOLL_ART, anker: "erfassung", ab: "2025-04-30", ende: "2027-04-30", regelId: "AUFB-EINTRAGSART-01" });
    expect(eintragFristende(liste, liste[1])).toEqual({ art: "mitbestimmung", anker: "nutzungsende", ab: "2025-06-30", ende: "2027-06-30", regelId: "AUFB-EINTRAGSART-01" });
    expect(eintragFristende(liste, liste[3])).toMatchObject({ anker: "nutzungsende", ab: null, ende: null });
    expect(eintragFristende(liste, liste[7])).toMatchObject({ anker: "dauerhaft", ende: null });
    expect(eintragFristende(liste, { art: "unbekannt", am: "2020-01-01" })).toBeNull();
    expect(eintragFristende(liste, { art: BEREICH_PROTOKOLL_ART, am: "kaputt" })).toMatchObject({ ab: null, ende: null });
    expect(eintragFristende([], { art: BEREICH_PROTOKOLL_ART, am: "2024-02-29T10:00:00Z" })).toMatchObject({ ende: "2026-02-28" });
  });
  it("E4 keine Wirkung: kein Modul in server/ oder src/ importiert es", () => {
    const treffer = [];
    const lauf = (dir) => { for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) lauf(p); else if (/\.(mjs|js|jsx)$/.test(e.name) && readFileSync(p, "utf8").includes("eintragsfristen")) treffer.push(p);
    } };
    lauf("server"); lauf("src");
    expect(treffer.filter((p) => p !== path.join("server", "lib", "eintragsfristen.mjs"))).toEqual([]);
  });
});
