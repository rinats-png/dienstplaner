/* ==========================================================================
   P32-W07 — Mitternachts-Cache-Regression für besetzung() (Option A)

   Prüft, dass cache(m).bes unter dem Schlüssel `${d}|${heute()}` arbeitet:
   - Betreiberentscheidung 01.01.2027 (P0-Zusatzauftrag § 5): besetzung() bewertet eine Qualifikation zum
     Schichtdatum d, nicht zu heute(). Der Nachweis läuft am 2026-12-31 ab und gilt für d = 2026-12-31 vor UND nach
     Mitternacht; für d = 2027-01-02 gilt er vor UND nach Mitternacht nicht.
   - Dasselbe Mandanten-Objekt `m` liefert je Betriebstag ein eigenes, frisches Ergebnisobjekt (Schlüssel
     `${d}|${heute()}`), dessen Inhalt vom Schichtdatum abhängt.
   - Innerhalb desselben Betriebstags wird der Cache-Eintrag wiederverwendet;
     beim Tageswechsel entsteht ein neuer Eintrag unter `${d}|${heute()}`
     (auch bei echter Systemuhr über Europe/Berlin-Mitternacht).
   ========================================================================== */
import { describe, it, expect, afterEach, vi } from "vitest";
import { besetzung, cache } from "../server/lib/engine/plan.mjs";
import { planeVorschlag } from "../server/lib/engine/planer.mjs";
import { mitTagesdatum, heute } from "../server/lib/engine/zeit.mjs";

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

afterEach(() => {
  vi.useRealTimers();
});

describe("P32-W07 — cache(m).bes Schlüssel `${d}|${heute()}` über Mitternacht", () => {
  it("liefert auf demselben m-Objekt vor und nach Mitternacht frische besetzung()-Ergebnisse und nutzt cache(m).bes sauber", () => {
    const m = erstelleMandant("2026-12-31");
    const d = "2026-12-31";

    const besVor = mitTagesdatum("2026-12-31", () => besetzung(m, d));
    expect(besVor.F.anzahl).toBe(1);
    expect(besVor.F.diff).toBe(0);
    expect(besVor.F.qual).toEqual([{ qid: "fk", noetig: 1, ist: 1, ok: true }]);
    expect(besVor.F.qualFehlt).toBe(false);
    expect(besVor.F.status).toBe("ok");

    // Gleiches heute() -> Cache-Treffer (exakt dieselbe Objekt-Referenz)
    const besVorWieder = mitTagesdatum("2026-12-31", () => besetzung(m, d));
    expect(besVorWieder).toBe(besVor);

    // Nach Mitternacht auf demselben m-Objekt -> frisches Ergebnisobjekt; die Schicht am 2026-12-31 bleibt qualifiziert,
    // weil der Nachweis an diesem Schichtdatum noch gilt (nicht heute(), sondern d ist maßgeblich).
    const besNach = mitTagesdatum("2027-01-01", () => besetzung(m, d));
    expect(besNach).not.toBe(besVor);
    expect(besNach.F.anzahl).toBe(1);
    expect(besNach.F.diff).toBe(0);
    expect(besNach.F.qual).toEqual([{ qid: "fk", noetig: 1, ist: 1, ok: true }]);
    expect(besNach.F.qualFehlt).toBe(false);
    expect(besNach.F.status).toBe("ok");

    // Gleiches neues heute() -> neuer Cache-Eintrag wird wiederverwendet
    const besNachWieder = mitTagesdatum("2027-01-01", () => besetzung(m, d));
    expect(besNachWieder).toBe(besNach);

    // cache(m).bes trennt beide Betriebstage sauber über `${d}|${heute()}`
    const bm = cache(m).bes;
    expect(bm.size).toBe(2);
    expect(bm.get(`${d}|2026-12-31`)).toBe(besVor);
    expect(bm.get(`${d}|2027-01-01`)).toBe(besNach);
    expect(mitTagesdatum("2026-12-31", () => besetzung(m, d))).toBe(besVor);
  });

  it("erkennt echten Systemuhr-Wechsel über 00:00 Europe/Berlin ohne mitTagesdatum()", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const m = erstelleMandant("2026-12-31");
    const d = "2027-01-02";

    // 2026-12-31 23:59:30 CET = 2026-12-31T22:59:30Z
    vi.setSystemTime(new Date("2026-12-31T22:59:30Z"));
    expect(heute()).toBe("2026-12-31");
    const vor = besetzung(m, d);
    // Schichtdatum 2027-01-02 liegt nach Ablauf (2026-12-31): nicht qualifiziert, unabhängig vom heutigen Tag.
    expect(vor.F.qualFehlt).toBe(true);
    expect(vor.F.status).toBe("warn");

    // 2027-01-01 00:00:30 CET = 2026-12-31T23:00:30Z
    vi.setSystemTime(new Date("2026-12-31T23:00:30Z"));
    expect(heute()).toBe("2027-01-01");
    const nach = besetzung(m, d);
    expect(nach).not.toBe(vor);
    expect(nach.F.qualFehlt).toBe(true);
    expect(nach.F.status).toBe("warn");
    // Gleiche Schicht, gleiche Bewertung vor und nach dem Tageswechsel der Systemuhr.
    expect(nach.F.qual).toEqual(vor.F.qual);
  });

  it("hält besMapFuer() in planeVorschlag() mit dem Schlüssel `${d}|${heute()}` konsistent", () => {
    const m = erstelleMandant("2028-12-31");
    m.zyklus = { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] };
    m.qualifikationen = [{ id: "fk", name: "Fachkraft", kurz: "FK", gueltigMonate: 12, harteSperre: true, ebene: "bund" }];
    const erg = mitTagesdatum("2026-12-31", () => planeVorschlag(m, "2027-02", { freigabe: true, sollOrientiert: true, zuege: 0 }));
    expect(erg.gesetzt.length).toBeGreaterThan(0);
    // Jeder gesetzte Tag darf höchstens den Tagesbedarf (1) füllen (keine Mehrfachbesetzung durch veralteten Cache)
    const jeTag = new Map();
    for (const g of erg.gesetzt) jeTag.set(g.datum, (jeTag.get(g.datum) || 0) + 1);
    for (const anzahl of jeTag.values()) expect(anzahl).toBe(1);
  });
});
