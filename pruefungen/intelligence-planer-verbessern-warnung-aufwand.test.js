/* WP-I9, Rücknahme-Warnung (Delta-Review #623 C1): Die Ersatzruhe wird je Person und Monatsansicht nur EINMAL gerechnet, nicht je
   Ersetzung — die Rechnung läuft synchron unter der Raumsperre. */
import { describe, it, expect, vi } from "vitest";

vi.mock("../server/lib/engine/befunde.mjs", async (original) => {
  const o = await original();
  return { ...o, ersatzruheBefunde: vi.fn(o.ersatzruheBefunde) };
});
const { ersatzruheBefunde } = await import("../server/lib/engine/befunde.mjs");
const { verbessernNeueBefunde } = await import("../server/lib/engine/planer-verbessern.mjs");
const { baueLeerenBetrieb } = await import("../server/lib/leerbetrieb.mjs");

function betrieb() {
  const m = baueLeerenBetrieb({ name: "Testbetrieb Aufwand", branche: "pflege", email: "test@example.org", land: "HE", raum: "r-test" }).mandanten[0];
  const e = m.einheiten[0].id;
  m.personen = ["tp-1", "tp-2"].map((id) => ({ id, vorname: "Test", nachname: id, geburtstag: "1980-05-05", eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: e, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [] }));
  return m;
}
const HEUTE = { heute: "2026-12-01" };

describe("Rücknahme-Warnung: Aufwand", () => {
  it("zwei Ersetzungen derselben Personen im selben Monat kosten so viele Ersatzruhe-Rechnungen wie eine — gleiches Ergebnis", () => {
    const m = betrieb(), dienstId = m.dienstarten[0].id;
    const paar = (datum) => ({ datum, dienstId, wiederPersonId: "tp-1", freiPersonId: "tp-2" });
    const nachher = { ...m, abweichungen: { "tp-1|2026-12-09": dienstId, "tp-1|2026-12-10": dienstId } };
    const zaehlen = (paare) => { vi.mocked(ersatzruheBefunde).mockClear(); const r = verbessernNeueBefunde(m, nachher, paare, HEUTE);
      return { r, n: vi.mocked(ersatzruheBefunde).mock.calls.length }; };
    const eins = zaehlen([paar("2026-12-09")]);
    expect(eins.r).not.toBeNull();
    expect(eins.n).toBeGreaterThan(0);
    expect(zaehlen([paar("2026-12-09"), paar("2026-12-10")]).n).toBe(eins.n);
  });
});
