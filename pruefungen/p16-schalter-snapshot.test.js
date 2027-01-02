// P16 / ID 85: Opakes, fail-closed Schalter-Snapshot-Token (WeakMap SNAPSHOT_DATEN),
// Cache-Isolation gegen Mutation von schichtmodellWirkungBetriebe() und sauberes .return()-Ende.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  schichtmodellSchalterLesen,
  mitSchichtmodellSchalter,
  schichtmodellWirkungAb,
  schichtmodellWirkungAbRoh,
  schichtmodellWirkungWirksam,
  schichtmodellWirkungBetriebe,
  schichtmodellWirkungBetriebStichtag,
} from "../server/lib/schalter.mjs";
import { istEinfrierenSchritte } from "../server/lib/isteinfrieren.mjs";
import { schichtmodellWirkungVerbinden } from "../server/lib/schichtmodell-wirkung.mjs";

const ENV_NAMEN = [
  "CENTRIC_SCHICHTMODELL_WIRKUNG",
  "CENTRIC_SCHICHTMODELL_WIRKUNG_AB",
  "CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE",
];

let gesichert = {};
beforeEach(() => {
  schichtmodellWirkungVerbinden();
  gesichert = {};
  for (const k of ENV_NAMEN) {
    gesichert[k] = process.env[k];
    delete process.env[k];
  }
});
afterEach(() => {
  for (const k of ENV_NAMEN) {
    if (gesichert[k] === undefined) delete process.env[k];
    else process.env[k] = gesichert[k];
  }
});

describe("P16: schichtmodellSchalterLesen / mitSchichtmodellSchalter (opakes Token, fail-closed)", () => {
  it("gibt nur ein opakes, eingefrorenes Token ohne öffentliche Nutzdaten oder Live-Map zurück", () => {
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "true";
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = "2027-01-01";
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = "raum-a/b1=2027-02-01";

    const snap = schichtmodellSchalterLesen();
    expect(Object.isFrozen(snap)).toBe(true);
    expect(Object.getOwnPropertyNames(snap)).toEqual([]);
    expect(Object.getOwnPropertySymbols(snap)).toEqual([]);
    expect(/** @type {any} */ (snap).betriebe).toBeUndefined();
    expect(/** @type {any} */ (snap).wirkungWirksam).toBeUndefined();

    // Defensive Kopie bei schichtmodellWirkungBetriebe(): Mutation darf globalen Cache und Snapshot nicht vergiften
    const kopie = schichtmodellWirkungBetriebe();
    kopie.eintraege.set("raum-evil/x", "2027-01-01");
    kopie.eintraege.delete("raum-a/b1");
    expect(schichtmodellWirkungBetriebStichtag("raum-evil", "x")).toBeNull();
    expect(schichtmodellWirkungBetriebStichtag("raum-a", "b1")).toBe("2027-02-01");

    mitSchichtmodellSchalter(snap, () => {
      const snapKopie = schichtmodellWirkungBetriebe();
      snapKopie.eintraege.clear();
      expect(schichtmodellWirkungBetriebStichtag("raum-a", "b1")).toBe("2027-02-01");
    });
  });

  it("weist fremde, nachgebaute oder kopierte Snapshot-Objekte fail-closed mit TypeError ab", () => {
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "aus";
    const echtes = schichtmodellSchalterLesen();
    const gefaelschte = [
      null,
      undefined,
      true,
      "snap",
      {},
      { ...echtes },
      Object.freeze({
        wirkungAn: true,
        wirkungAbRoh: "2027-01-01",
        wirkungAb: "2027-01-01",
        wirkungWirksam: true,
        betriebe: { eintraege: new Map([["raum-a/b1", "2027-01-01"]]), ungueltig: 0 },
      }),
    ];
    for (const f of gefaelschte) {
      let aufgerufen = false;
      expect(() => mitSchichtmodellSchalter(/** @type {any} */ (f), () => { aufgerufen = true; })).toThrow(TypeError);
      expect(aufgerufen).toBe(false);
    }
    expect(schichtmodellWirkungWirksam()).toBe(false);
  });

  it("isoliert verschachtelte Snapshots gegen Live-Env-Änderungen und stellt Zustand auch bei Fehlern wieder her", () => {
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "true";
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = " 2027-02-01 ";
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = "raum-a/b1=2027-02-01";
    const outer = schichtmodellSchalterLesen();

    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = "2027-03-15";
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = "raum-b/b2=2027-04-01";
    const aus = mitSchichtmodellSchalter(outer, () => {
      const inner = schichtmodellSchalterLesen();
      const vor = [
        schichtmodellWirkungWirksam(),
        schichtmodellWirkungAbRoh(),
        schichtmodellWirkungAb(),
        schichtmodellWirkungBetriebStichtag("raum-a", "b1"),
      ];
      const innen = mitSchichtmodellSchalter(inner, () => [
        schichtmodellWirkungWirksam(),
        schichtmodellWirkungAbRoh(),
        schichtmodellWirkungAb(),
        schichtmodellWirkungBetriebStichtag("raum-a", "b1"),
        schichtmodellWirkungBetriebStichtag("raum-b", "b2"),
      ]);
      const nach = [
        schichtmodellWirkungWirksam(),
        schichtmodellWirkungAb(),
        schichtmodellWirkungBetriebStichtag("raum-a", "b1"),
        schichtmodellWirkungBetriebStichtag("raum-b", "b2"),
      ];
      return { vor, innen, nach };
    });

    expect(aus.vor).toEqual([true, "2027-02-01", "2027-02-01", "2027-02-01"]);
    expect(aus.innen).toEqual([false, "2027-03-15", null, null, "2027-04-01"]);
    expect(aus.nach).toEqual([true, "2027-02-01", "2027-02-01", null]);

    expect(() => mitSchichtmodellSchalter(outer, () => { throw new Error("abbruch"); })).toThrow("abbruch");
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "aus";
    expect(schichtmodellWirkungWirksam()).toBe(false);
    expect(schichtmodellWirkungBetriebStichtag("raum-b", "b2")).toBe("2027-04-01");
  });

  it("istEinfrierenSchritte: vorzeitiges .return() im zweiten Gang (mitSchalterSchritte) hinterlässt keinen aktiven Snapshot", () => {
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "true";
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = "2027-01-01";
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = "raum-a/b1=2027-02-01";

    const m = {
      id: "b1",
      bundesland: "BE",
      anker: "2026-01-05",
      zyklus: { tage: ["T", "T", "T", "T", "T", "-", "-"] },
      einheiten: [{ id: "e1", name: "E1", versatz: 0 }],
      dienstarten: [{ id: "T", name: "Tag", start: "08:00", ende: "16:30", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } }],
      personen: [
        { id: "p1", vorname: "A", nachname: "B", wochenstunden: 40, eintritt: "2025-01-01", zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }] },
        { id: "p2", vorname: "C", nachname: "D", wochenstunden: 40, eintritt: "2025-01-01", zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }] },
      ],
      abwesenheiten: [],
      abweichungen: {},
      erfassung: {},
    };

    const gen = istEinfrierenSchritte(m, "2026-06");
    // Gang 1: 2 Personen + Einstieg in Gang 2 (mitSchalterSchritte -> kontoBisSchritte über offene Vormonate)
    expect(gen.next().done).toBe(false);
    expect(gen.next().done).toBe(false);
    expect(gen.next().done).toBe(false);
    expect(gen.return(undefined).done).toBe(true);

    // Nach Abbruch muss Live-Env sofort wieder greifen
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "aus";
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = "";
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = "";
    expect(schichtmodellWirkungWirksam()).toBe(false);
    expect(schichtmodellWirkungAb()).toBeNull();
    expect(schichtmodellWirkungBetriebStichtag("raum-a", "b1")).toBeNull();
  });
});
