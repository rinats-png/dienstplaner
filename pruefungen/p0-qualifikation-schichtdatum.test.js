/* ==========================================================================
   P0 — Qualifikation zum Schichtdatum (Betreiberentscheidung 01.01.2027, P0-Zusatzauftrag §§ 5–7)

   Für die Bewertung einer konkreten geplanten Schicht ist die Gültigkeit einer Qualifikation zum Zeitpunkt DIESER Schicht maßgeblich.
   heute() darf für eine datierte Schicht nicht ersatzweise gelten. Beispiel: heute 01.01.2027, gültig bis 15.01.2027, Schicht 20.01.2027
   → die Person zählt für die Mindestqualifikation dieser Schicht nicht. Aktuelle Bestandsanzeigen ohne Schichtdatum (nachweisStand ohne Tag)
   rechnen weiter gegen heute().
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { besetzung } from "../server/lib/engine/plan.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { qualGueltig, nachweisStand } from "../server/lib/fachpruefung.mjs";

function erstelleMandant(ablauf = "2026-12-31") {
  const stempel = { am: "2026-12-01T08:00:00.000Z", vonRolle: "leitung", vonPerson: "p1" };
  return {
    id: "p32-w07-m",
    name: "Mitternacht-Testbetrieb",
    bundesland: "NW",
    anker: "2026-12-28",
    zyklus: { wochen: 1, tage: ["F", "F", "F", "F", "F", "F", "F"] },
    einheiten: [{ id: "e1", name: "Einheit 1", versatzTage: 0 }],
    dienstarten: [
      {
        id: "F",
        name: "Früh",
        start: "06:00",
        ende: "14:00",
        pause: 30,
        mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 },
        mindestQual: { fk: 1 },
      },
    ],
    qualifikationen: [
      { id: "fk", name: "Fachkraft", kurz: "FK", gueltigMonate: 12, nachweisPflicht: true },
    ],
    personen: [
      {
        id: "p1",
        vorname: "Ada",
        nachname: "Nacht",
        bereich: "e1",
        zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }],
        eintritt: "2026-01-01",
        wochenstunden: 40,
        qualifikationen: ["fk"],
        qualNachweise: [{ qualId: "fk", ablauf }],
        imSchichtdienst: true,
        rolle: "mitarbeiter",
      },
    ],
    abwesenheiten: [],
    abweichungen: {},
    freigaben: {},
    vorgaben: [],
    wuensche: [],
    einstellungen: {
      planFreigabe: true,
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      kiSteuerung: {
        betrieb: { an: true, ...stempel },
        betriebsratFrage: { antwort: "nein", ...stempel },
        pause: { aktiv: false, nr: 1, ...stempel },
        planerSchalter: { an: true, ...stempel },
        planerModus: { modus: "automatisch", ...stempel },
      },
    },
  };
}


const HEUTE = "2027-01-01";

describe("P0 — Qualifikation gilt zum Schichtdatum d, nicht zu heute()", () => {
  it("Beispiel aus dem Auftrag: heute 01.01.2027, gültig bis 15.01.2027 → Schicht 20.01. nicht qualifiziert, Schicht 10.01. und 15.01. qualifiziert", () => {
    const m = erstelleMandant("2027-01-15");
    mitTagesdatum(HEUTE, () => {
      expect(besetzung(m, "2027-01-10").F.qualFehlt).toBe(false);
      expect(besetzung(m, "2027-01-15").F.qualFehlt).toBe(false);
      const spaet = besetzung(m, "2027-01-20");
      expect(spaet.F.qual).toEqual([{ qid: "fk", noetig: 1, ist: 0, ok: false }]);
      expect(spaet.F.qualFehlt).toBe(true);
      expect(spaet.F.status).toBe("warn");
    });
  });

  it("Verlängerung: ein verlängerter Nachweis zählt an allen Schichten bis zum neuen Ablauf", () => {
    const m = erstelleMandant("2027-12-31");
    mitTagesdatum(HEUTE, () => {
      expect(besetzung(m, "2027-01-20").F.qualFehlt).toBe(false);
      expect(besetzung(m, "2028-01-02").F.qualFehlt).toBe(true);
    });
  });

  it("fehlender Nachweis (Pflichtqualifikation ohne Eintrag) zählt an keiner Schicht", () => {
    const m = erstelleMandant("2027-12-31");
    m.personen[0].qualNachweise = [];
    mitTagesdatum(HEUTE, () => {
      expect(besetzung(m, "2027-01-20").F.qualFehlt).toBe(true);
    });
  });

  it("Ergebnis hängt am Schichtdatum, nicht am Tag der Abfrage", () => {
    const m1 = erstelleMandant("2027-01-15");
    const m2 = erstelleMandant("2027-01-15");
    const a = mitTagesdatum("2026-12-20", () => besetzung(m1, "2027-01-20").F.qualFehlt);
    const b = mitTagesdatum("2027-01-18", () => besetzung(m2, "2027-01-20").F.qualFehlt);
    expect(a).toBe(true);
    expect(b).toBe(true);
    const c = mitTagesdatum("2027-01-18", () => besetzung(erstelleMandant("2027-01-15"), "2027-01-10").F.qualFehlt);
    expect(c).toBe(false);
  });

  it("qualGueltig/nachweisStand mit Tagesargument sind stichtagsgenau; ohne Argument gilt der aktuelle Tag (Bestandsanzeige)", () => {
    const m = erstelleMandant("2027-01-15");
    const p = m.personen[0];
    expect(qualGueltig(m, p, "fk", "2027-01-15")).toBe(true);
    expect(qualGueltig(m, p, "fk", "2027-01-16")).toBe(false);
    expect(nachweisStand(m, p, "fk", "2027-01-16").stand).toBe("abgelaufen");
  });
});
