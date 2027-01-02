/* Jahresurlaubsrunde aus Leitungssicht: Frist und Überschneidungen. Feste Uhr. */
import { describe, it, expect, vi, afterEach } from "vitest";
import { urlaubskonflikte } from "../src/lib/fachlogik.js";
import { aktionenAssistenz } from "../src/app/aktionen/assistenz.js";

afterEach(() => vi.useRealTimers());

const eroeffne = (heuteIso) => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(`${heuteIso}T12:00:00Z`));
  let m = {};
  aktionenAssistenz({ mUpd: (f) => { m = f(m); }, sitz: {} }).eroeffneRunde(2027);
  return m.urlaubsrunde.frist;
};

describe("Jahresurlaubsrunde", () => {
  it("Frist ist der 31.10. des Vorjahres, solange er nicht vorbei ist", () => {
    expect(eroeffne("2026-10-31")).toBe("2026-10-31");
    expect(eroeffne("2026-12-13")).toBeNull();
  });
  it("zwei überlappende Wünsche derselben Person belegen nur einen Platz", () => {
    const wunsch = (id, personId) => ({ id, personId, von: "2027-07-01", bis: "2027-07-01", status: "offen" });
    const m = (wuensche) => ({ einstellungen: { maxUrlaubJeEinheit: 1 }, personen: [{ id: "a", bereich: "e1", zugehoerigkeit: [{ ab: null, einheitId: "e1" }] },
      { id: "b", bereich: "e1", zugehoerigkeit: [{ ab: null, einheitId: "e1" }] }], urlaubsrunde: { jahr: 2027, kontingent: {}, wuensche } });
    expect(urlaubskonflikte(m([wunsch("1", "a"), wunsch("2", "a")]))).toEqual([]);
    expect(urlaubskonflikte(m([wunsch("1", "a"), wunsch("2", "b")]))[0]).toMatchObject({ anzahl: 2, grenze: 1 });
  });
});
