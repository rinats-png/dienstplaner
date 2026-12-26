/* Eine Einheit bleibt, solange ihr jemand heute oder künftig zugeordnet ist. Feste Uhr. */
import { describe, it, expect, vi, afterEach } from "vitest";
import { aktionenBetrieb } from "../src/app/aktionen/betrieb.js";

afterEach(() => vi.useRealTimers());

function loesche(person) {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-13T12:00:00Z"));
  let m = { einheiten: [{ id: "e1" }, { id: "e2" }], personen: [{ id: "p", status: "aktiv", ...person }], rotationen: [] };
  aktionenBetrieb({ mUpd: (f) => { m = f(m); }, melde: () => {}, sitz: {} }).loescheEinheit("e2");
  return m.einheiten.map((e) => e.id);
}

describe("Einheit löschen", () => {
  it("bleibt bei künftigem Eintritt und bei künftiger Versetzung", () => {
    expect(loesche({ eintritt: "2027-01-04", zugehoerigkeit: [{ ab: "2027-01-04", einheitId: "e2" }] })).toEqual(["e1", "e2"]);
    expect(loesche({ eintritt: "2024-01-01", zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }, { ab: "2027-01-01", einheitId: "e2" }] }))
      .toEqual(["e1", "e2"]);
  });
  it("wird gelöscht, wenn niemand mehr betroffen ist", () => {
    expect(loesche({ eintritt: "2024-01-01", austritt: "2026-11-30", zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e2" }] })).toEqual(["e1"]);
    expect(loesche({ eintritt: "2024-01-01", zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }] })).toEqual(["e1"]);
  });
});
