/* Wertform der Lenk- und Ruhezeiten (server/lib/fahrzeiten-wert.mjs): ein Eintrag mit Text statt Minuten brachte die Ansicht „Lenkzeiten“ zum Absturz. */
import { describe, it, expect } from "vitest";
import { fahrzeitenWertFehler } from "../server/lib/fahrzeiten-wert.mjs";

const bestand = (fahrzeiten) => ({ mandanten: [{ id: "m1", fahrzeiten }] });

describe("fahrzeitenWertFehler", () => {
  it("lässt gültige Einträge und fehlende Sammlung zu", () => {
    expect(fahrzeitenWertFehler(null, bestand({ "p1|2026-11-10": { lenkzeit: 300, ruhezeitDavor: 660, unterbrechungen: [45], kennzeichen: "TS-LK 1" } }))).toBeNull();
    expect(fahrzeitenWertFehler(null, { mandanten: [{ id: "m1" }] })).toBeNull();
    expect(fahrzeitenWertFehler(null, bestand({}))).toBeNull();
  });
  it("weist Text, negative und unendliche Werte sowie falsche Formen ab", () => {
    for (const e of [{ lenkzeit: "abc" }, { lenkzeit: -1 }, { lenkzeit: 99999 }, { ruhezeitDavor: {} }, { unterbrechungen: "x" },
      { unterbrechungen: [0] }, { unterbrechungen: ["45"] }, { kennzeichen: 5 }, [], "x", null]) {
      expect(fahrzeitenWertFehler(null, bestand({ "p1|2026-11-10": e })), JSON.stringify(e)).toEqual(expect.any(String));
    }
    expect(fahrzeitenWertFehler(null, bestand([]))).toEqual(expect.any(String));
  });
  it("lässt einen schon gespeicherten, unverändert zurückgeschriebenen Eintrag durch", () => {
    const alt = bestand({ "p1|2026-11-10": { lenkzeit: "alt" } });
    expect(fahrzeitenWertFehler(alt, bestand({ "p1|2026-11-10": { lenkzeit: "alt" } }))).toBeNull();
    expect(fahrzeitenWertFehler(alt, bestand({ "p1|2026-11-10": { lenkzeit: "neu" } }))).toEqual(expect.any(String));
  });
});
