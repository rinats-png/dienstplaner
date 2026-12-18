/* Browserprobe 18.12.2026: Lehnt der Server das Einschalten ab (Vertretungsfrage nicht beantwortet, 403), darf die Absicht nicht im
   Arbeitsstand der Oberfläche bleiben; sonst schriebe der nächste, unabhängige Klick (Antwort auf die Frage) sie doch noch mit. */
import { describe, it, expect, vi } from "vitest";

const SPM = vi.hoisted(() => ({ schreib: null }));
vi.mock("../src/speicher.js", () => ({ schreib: (...a) => SPM.schreib(...a), liesZumVergleich: async () => ({ mandanten: [] }) }));
import { kiSteuerungAktionen } from "../src/lib/ki-steuerung-aktionen.js";

const aufbau = (kiSteuerung) => {
  const ref = { current: { session: { mandantId: "m1" }, mandanten: [{ id: "m1", einstellungen: kiSteuerung ? { kiSteuerung } : {} }] } };
  const meldungen = [];
  const akt = kiSteuerungAktionen({ ref, melde: (t) => meldungen.push(t), upd: (fn) => { ref.current = fn(ref.current); } });
  return { ref, meldungen, akt };
};

describe("KI-Steuerung: abgewiesene Absicht wird zurückgenommen", () => {
  for (const [name, wie] of [["Absage (403)", "onFehler"], ["Konflikt", "onKonflikt"]]) {
    it(`${name}: Arbeitsstand wie vorher, Meldung steht da`, () => {
      SPM.schreib = (_b, opt) => opt[wie]();
      const { ref, meldungen, akt } = aufbau(null);
      akt.setzeKiSteuerung({ betrieb: { an: true } });
      expect(ref.current.mandanten[0].einstellungen.kiSteuerung).toEqual({});
      expect(meldungen).toHaveLength(1);
    });
  }
  it("mit vorhandenem Stand bleibt dieser erhalten", () => {
    SPM.schreib = (_b, opt) => opt.onFehler();
    const alt = { betrieb: { an: false, am: "2026-11-01T00:00:00.000Z", vonRolle: "leitung" } };
    const { ref, akt } = aufbau(alt);
    akt.setzeKiSteuerung({ betrieb: { an: true } });
    expect(ref.current.mandanten[0].einstellungen.kiSteuerung).toEqual(alt);
  });
});
