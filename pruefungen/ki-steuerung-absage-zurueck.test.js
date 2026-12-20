/* Browserprobe 18.12.2026: Lehnt der Server das Einschalten ab (Vertretungsfrage nicht beantwortet, 403), darf die Absicht nicht im
   Arbeitsstand der Oberfläche bleiben; sonst schriebe der nächste, unabhängige Klick (Antwort auf die Frage) sie doch noch mit. */
import { describe, it, expect, vi } from "vitest";

const SPM = vi.hoisted(() => ({ schreib: null, liesZumVergleich: async () => ({ mandanten: [] }) }));
vi.mock("../src/speicher.js", () => ({ schreib: (...a) => SPM.schreib(...a), liesZumVergleich: () => SPM.liesZumVergleich() }));
import { kiSteuerungAktionen } from "../src/lib/ki-steuerung-aktionen.js";

const aufbau = (kiSteuerung) => {
  const ref = { current: { session: { mandantId: "m1" }, mandanten: [{ id: "m1", einstellungen: kiSteuerung ? { kiSteuerung } : {} }] } };
  const meldungen = [];
  const akt = kiSteuerungAktionen({ ref, melde: (t, s) => meldungen.push([t, s]), upd: (fn) => { ref.current = fn(ref.current); } });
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

describe("KI-Steuerung: setzeKiPause mit Rollback und Rückleseprüfung (FB4-12)", () => {
  const alt = {
    betrieb: { an: true, am: "2026-11-01T00:00:00.000Z", vonRolle: "leitung" },
    pause: { aktiv: false, nr: 1, am: "2026-11-02T00:00:00.000Z", vonRolle: "leitung" },
  };
  for (const [name, wie] of [["Absage/Fehler", "onFehler"], ["Konflikt", "onKonflikt"]]) {
    it(`${name}: Rollback auf vorherigen Stand (leer und vorhanden), Meldung ohne Rückgängig`, () => {
      SPM.schreib = (_b, opt) => opt[wie]();
      const leer = aufbau(null);
      leer.akt.setzeKiPause(true);
      expect(leer.ref.current.mandanten[0].einstellungen.kiSteuerung).toEqual({});
      expect(leer.meldungen).toHaveLength(1);
      expect(leer.meldungen[0][1]).toBeNull();

      const mitAlt = aufbau(alt);
      mitAlt.akt.setzeKiPause(true);
      expect(mitAlt.ref.current.mandanten[0].einstellungen.kiSteuerung).toEqual(alt);
      expect(mitAlt.meldungen).toHaveLength(1);
      expect(mitAlt.meldungen[0][1]).toBeNull();
    });
  }
  it("bestätigte Rücklesung: übernimmt Serverstand mit Stempel und meldet Erfolg", async () => {
    const serverStand = {
      betrieb: alt.betrieb,
      pause: { aktiv: true, nr: 2, am: "2026-12-20T12:00:00.000Z", vonRolle: "betriebsrat" },
      brPauseWirkt: true,
    };
    SPM.schreib = (_b, opt) => opt.onGespeichert();
    SPM.liesZumVergleich = async () => ({ mandanten: [{ id: "m1", einstellungen: { kiSteuerung: serverStand } }] });
    const { ref, meldungen, akt } = aufbau(alt);
    akt.setzeKiPause(true);
    await vi.waitFor(() => expect(meldungen).toHaveLength(1));
    expect(meldungen[0][0]).toBe("Intelligence ist pausiert.");
    expect(ref.current.mandanten[0].einstellungen.kiSteuerung).toEqual(serverStand);
  });
  it("abweichende Rücklesung: zeigt Serverstand, meldet Nichtübernahme ohne Rückgängig", async () => {
    SPM.schreib = (_b, opt) => opt.onGespeichert();
    SPM.liesZumVergleich = async () => ({ mandanten: [{ id: "m1", einstellungen: { kiSteuerung: alt } }] });
    const { ref, meldungen, akt } = aufbau(alt);
    akt.setzeKiPause(true);
    await vi.waitFor(() => expect(meldungen).toHaveLength(1));
    expect(meldungen[0][0]).toMatch(/nicht übernommen/);
    expect(meldungen[0][1]).toBeNull();
    expect(ref.current.mandanten[0].einstellungen.kiSteuerung).toEqual(alt);
  });
  it("fehlende Steuerung in der Rücklesung: verwirft vorläufige Pause", async () => {
    SPM.schreib = (_b, opt) => opt.onGespeichert();
    SPM.liesZumVergleich = async () => ({ mandanten: [{ id: "m1", einstellungen: {} }] });
    const { ref, meldungen, akt } = aufbau(null);
    akt.setzeKiPause(true);
    await vi.waitFor(() => expect(meldungen).toHaveLength(1));
    expect(meldungen[0][0]).toMatch(/nicht übernommen/);
    expect(meldungen[0][1]).toBeNull();
    expect(ref.current.mandanten[0].einstellungen.kiSteuerung).toEqual({});
  });
  it("Lesefehler oder unlesbare Antwort in der Rücklesung: Rollback, meldet fehlende Bestätigung", async () => {
    SPM.schreib = (_b, opt) => opt.onGespeichert();
    SPM.liesZumVergleich = async () => { throw new Error("offline"); };
    const { ref, meldungen, akt } = aufbau(alt);
    akt.setzeKiPause(true);
    await vi.waitFor(() => expect(meldungen).toHaveLength(1));
    expect(meldungen[0][0]).toMatch(/nicht bestätigen/);
    expect(meldungen[0][1]).toBeNull();
    expect(ref.current.mandanten[0].einstellungen.kiSteuerung).toEqual(alt);

    SPM.liesZumVergleich = async () => null;
    const zweiter = aufbau(alt);
    zweiter.akt.setzeKiPause(true);
    await vi.waitFor(() => expect(zweiter.meldungen).toHaveLength(1));
    expect(zweiter.meldungen[0][0]).toMatch(/nicht bestätigen/);
    expect(zweiter.meldungen[0][1]).toBeNull();
    expect(zweiter.ref.current.mandanten[0].einstellungen.kiSteuerung).toEqual(alt);
  });
  it("überlappende Klicks: ältere Rücklesung überschreibt neuere Absicht nicht", async () => {
    const callbacks = [];
    SPM.schreib = (_b, opt) => callbacks.push(opt);
    const leser = [];
    SPM.liesZumVergleich = () => new Promise((resolve) => leser.push(resolve));
    const { ref, meldungen, akt } = aufbau(null);
    akt.setzeKiSteuerung({ betriebsratFrage: { antwort: "ja" } });
    akt.setzeKiSteuerung({ betrieb: { an: true } });
    callbacks[0].onGespeichert();
    callbacks[1].onGespeichert();
    const stand1 = { betriebsratFrage: { antwort: "ja", am: "2026-12-20T12:00:00.000Z", vonRolle: "leitung" } };
    const stand2 = { ...stand1, betrieb: { an: true, am: "2026-12-20T12:00:01.000Z", vonRolle: "leitung" } };
    leser[0]({ mandanten: [{ id: "m1", einstellungen: { kiSteuerung: stand1 } }] });
    await Promise.resolve();
    await Promise.resolve();
    // Neuere Absicht darf durch ältere Rücklesung nicht verloren gehen.
    expect(ref.current.mandanten[0].einstellungen.kiSteuerung.betrieb).toEqual({ an: true });
    leser[1]({ mandanten: [{ id: "m1", einstellungen: { kiSteuerung: stand2 } }] });
    await vi.waitFor(() => expect(meldungen).toHaveLength(1));
    expect(ref.current.mandanten[0].einstellungen.kiSteuerung).toEqual(stand2);
  });
});
