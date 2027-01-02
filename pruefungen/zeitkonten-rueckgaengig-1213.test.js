// @ts-check
/* Browser-Durchgang Zeitkonten 13.12.: Was der Server schon geschrieben hat (Stempelkorrektur, Antrag, Entscheidung,
   Bestätigung der eigenen Zeit), bekommt kein „Rückgängig“ — der alte Stand ließe sich nicht zurückschreiben, der Klick
   führte in den Dialog „Gleichzeitig bearbeitet“. */
import { describe, it, expect, vi } from "vitest";

const antwort = { eintrag: { start: "06:00" }, erfassung: { start: "06:00", ende: "14:30", bestaetigt: true } };
vi.mock("../src/speicher.js", () => ({
  stempelKorrektur: async () => antwort,
  korrekturAntrag: async () => antwort,
  korrekturEntscheiden: async () => antwort,
  zeitBestaetigen: async () => antwort,
}));
const { aktionenPlan } = await import("../src/app/aktionen/plan.js");

const bauen = () => {
  const k = { upd: vi.fn(), mUpd: vi.fn(), melde: vi.fn(), serverstandNachladen: vi.fn(async () => {}),
    sitz: { person: { id: "a1" }, mandant: { id: "m1", einstempeln: {} } }, akt: {} };
  return { k, akt: aktionenPlan(k) };
};

describe("Serverwege der Zeiterfassung ohne Rückgängig-Schritt", () => {
  it.each([
    ["stempelKorrigieren", ["a1", "2026-11-12", "06:00", "14:30", "Gehen vergessen, nachgetragen"]],
    ["korrekturBeantragen", ["2026-11-12", "06:00", "14:30", 30, "Gehen vergessen, nachgetragen"]],
    ["korrekturEntscheiden", ["a1", "2026-11-12", "k1", "genehmigt", ""]],
    ["bestaetigeZeit", ["a1", "2026-11-13", "06:00", "15:30", "Übergabe"]],
  ])("%s übernimmt den Serverstand", async (name, args) => {
    const { k, akt } = bauen();
    await akt[name](...args);
    expect(k.serverstandNachladen).toHaveBeenCalledTimes(1);
    expect(k.upd).not.toHaveBeenCalled();
    expect(k.melde.mock.calls[0][0]).not.toMatch(/WP-\d/);
  });
});
