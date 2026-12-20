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
  it("überlappende Klicks: zweiter Klick wird abgewiesen und schmuggelt keine abgelehnte Absicht in den Serverstand", async () => {
    const schreibAufrufe = [];
    SPM.schreib = (bestand, opt) => schreibAufrufe.push({ bestand, opt });
    const leser = [];
    SPM.liesZumVergleich = () => new Promise((resolve) => leser.push(resolve));
    const { ref, meldungen, akt } = aufbau(null);

    akt.setzeKiSteuerung({ betrieb: { an: true } });
    // Solange die erste Änderung noch unterwegs ist, müssen alle drei Aktionen abgewiesen werden.
    akt.setzeKiSteuerung({ betriebsratFrage: { antwort: "nein" } });
    akt.setzeKiPause(true);
    akt.verlangeKiPause(0);

    expect(schreibAufrufe).toHaveLength(1);
    expect(ref.current.mandanten[0].einstellungen.kiSteuerung).toEqual({ betrieb: { an: true } });
    expect(meldungen).toHaveLength(3);
    for (const [text, schritt] of meldungen) {
      expect(text).toBe("Eine andere Änderung der Steuerung wird noch gespeichert. Bitte warten, bis sie bestätigt ist, und dann erneut versuchen.");
      expect(schritt).toBeNull();
    }

    // Der Server lehnt die erste Änderung ab: sauber zurücknehmen und Sperre erst nach Rücklesung freigeben.
    schreibAufrufe[0].opt.onGespeichert();
    akt.setzeKiSteuerung({ betriebsratFrage: { antwort: "nein" } });
    expect(schreibAufrufe).toHaveLength(1);
    expect(meldungen).toHaveLength(4);
    expect(meldungen[3][0]).toBe("Eine andere Änderung der Steuerung wird noch gespeichert. Bitte warten, bis sie bestätigt ist, und dann erneut versuchen.");
    leser[0]({ mandanten: [{ id: "m1", einstellungen: {} }] });
    await vi.waitFor(() => expect(meldungen).toHaveLength(5));
    expect(meldungen[4][0]).toMatch(/nicht übernommen/);
    expect(meldungen[4][1]).toBeNull();
    expect(ref.current.mandanten[0].einstellungen.kiSteuerung).toEqual({});

    // Erst nach der Rücknahme ist der Weg wieder frei — die neue Absicht enthält das abgelehnte Einschalten nicht.
    akt.setzeKiSteuerung({ betriebsratFrage: { antwort: "nein" } });
    expect(schreibAufrufe).toHaveLength(2);
    expect(schreibAufrufe[1].bestand.mandanten[0].einstellungen.kiSteuerung).toEqual({ betriebsratFrage: { antwort: "nein" } });
    schreibAufrufe[1].opt.onGespeichert();
    const stand2 = { betriebsratFrage: { antwort: "nein", am: "2026-12-20T12:00:01.000Z", vonRolle: "leitung" } };
    leser[1]({ mandanten: [{ id: "m1", einstellungen: { kiSteuerung: stand2 } }] });
    await vi.waitFor(() => expect(meldungen).toHaveLength(6));
    expect(ref.current.mandanten[0].einstellungen.kiSteuerung).toEqual(stand2);
  });

  it("setzeKiSteuerung: !gelesen (Lesefehler oder unlesbar) nimmt vorläufige Absicht zurück und gibt Sperre frei", async () => {
    const altSteuerung = { betrieb: { an: false, am: "2026-11-01T00:00:00.000Z", vonRolle: "leitung" } };
    SPM.schreib = (_b, opt) => opt.onGespeichert();
    SPM.liesZumVergleich = async () => { throw new Error("offline"); };
    const erster = aufbau(altSteuerung);
    erster.akt.setzeKiSteuerung({ betrieb: { an: true } });
    await vi.waitFor(() => expect(erster.meldungen).toHaveLength(1));
    expect(erster.meldungen[0][0]).toMatch(/nicht bestätigen/);
    expect(erster.meldungen[0][1]).toBeNull();
    expect(erster.ref.current.mandanten[0].einstellungen.kiSteuerung).toEqual(altSteuerung);

    SPM.liesZumVergleich = async () => null;
    const zweiter = aufbau(altSteuerung);
    zweiter.akt.setzeKiSteuerung({ betrieb: { an: true } });
    await vi.waitFor(() => expect(zweiter.meldungen).toHaveLength(1));
    expect(zweiter.meldungen[0][0]).toMatch(/nicht bestätigen/);
    expect(zweiter.meldungen[0][1]).toBeNull();
    expect(zweiter.ref.current.mandanten[0].einstellungen.kiSteuerung).toEqual(altSteuerung);
  });

  it("Sperre wird bei synchronem Throw, gesperrtem Speicherweg, Fehler, Konflikt und verlangeKiPause wieder freigegeben", async () => {
    // Synchroner Throw in SP.schreib
    SPM.schreib = () => { throw new Error("kaputt"); };
    const s1 = aufbau(alt);
    s1.akt.setzeKiSteuerung({ betrieb: { an: false } });
    expect(s1.meldungen).toHaveLength(1);
    expect(s1.meldungen[0][0]).toMatch(/konnte nicht gespeichert werden/);
    expect(s1.meldungen[0][1]).toBeNull();
    expect(s1.ref.current.mandanten[0].einstellungen.kiSteuerung).toEqual(alt);

    // Gesperrter Speicherweg ({ ok: false, gesperrt: true }) ohne Callback
    SPM.schreib = () => Promise.resolve({ ok: false, gesperrt: true });
    const s2 = aufbau(alt);
    s2.akt.setzeKiPause(true);
    await vi.waitFor(() => expect(s2.meldungen).toHaveLength(1));
    expect(s2.meldungen[0][0]).toMatch(/konnte nicht gespeichert werden/);
    expect(s2.meldungen[0][1]).toBeNull();
    expect(s2.ref.current.mandanten[0].einstellungen.kiSteuerung).toEqual(alt);

    // verlangeKiPause blockiert während laufendem Speichern und gibt nach Erfolg/Fehler/Konflikt wieder frei
    const verlangen = [];
    SPM.schreib = (_b, opt) => verlangen.push(opt);
    const s3 = aufbau(alt);
    s3.akt.verlangeKiPause(1);
    s3.akt.setzeKiSteuerung({ betrieb: { an: false } });
    expect(verlangen).toHaveLength(1);
    expect(s3.meldungen[0][0]).toMatch(/wird noch gespeichert/);
    verlangen[0].onKonflikt();
    expect(s3.ref.current.mandanten[0].einstellungen.kiSteuerung).toEqual(alt);

    s3.akt.verlangeKiPause(1);
    expect(verlangen).toHaveLength(2);
    verlangen[1].onGespeichert();
    expect(s3.meldungen.at(-1)[0]).toMatch(/Leitung ist benachrichtigt/);

    // Danach wieder frei für Fehler-Ausgang (vorheriges gespeichertes Verlangen bleibt erhalten)
    s3.akt.verlangeKiPause(2);
    expect(verlangen).toHaveLength(3);
    verlangen[2].onFehler();
    expect(s3.meldungen.at(-1)[1]).toBeNull();
    expect(s3.ref.current.mandanten[0].einstellungen.kiSteuerung).toEqual({ ...alt, pauseVerlangen: { status: "offen", nr: 1 } });

    // Synchroner Throw in upd() gibt die Sperre ebenfalls wieder frei
    const refThrow = { current: { session: { mandantId: "m1" }, mandanten: [{ id: "m1", einstellungen: { kiSteuerung: alt } }] } };
    const aktThrow = kiSteuerungAktionen({ ref: refThrow, melde: () => {}, upd: () => { throw new Error("upd-fehler"); } });
    expect(() => aktThrow.setzeKiSteuerung({ betrieb: { an: false } })).toThrow("upd-fehler");
    SPM.schreib = (_b, opt) => opt.onFehler();
    const s4 = aufbau(alt);
    s4.akt.setzeKiSteuerung({ betrieb: { an: false } });
    expect(s4.meldungen).toHaveLength(1);
    expect(s4.meldungen[0][0]).toMatch(/konnte nicht gespeichert werden/);
  });
});
