/* ==========================================================================
   P18-9b-3 — Client: mehrfachDienst (begleitung.js) auf Entwurf und Sofortweg, dunkel
   --------------------------------------------------------------------------
   Im aktivierten Betrieb (Marke) teilt zellenSetzen (entwurfsweg.js) die Zellen je Monat mit Version auf:
   - Tage nach heute → POST /api/plan-entwurf, je Monat in Stücken zu höchstens 200 Zellen, die Marke der Antwort geht
     in das nächste Stück.
   - Heute und gestern → POST /api/plan-sofort, je Monat in Stücken zu höchstens 31 Zellen, die Version der Antwort geht
     in das nächste Stück und in den Entwurf desselben Monats; danach das Änderungsprotokoll; „vergangen“ → der PUT.
   - Vorgestern und früher, Monate ohne Version → der PUT (bisheriger Rumpf, nur diese Zellen).
   Scheitert ein Stück, hält der Monat an; die Meldung nennt, was gespeichert ist und was nicht.
   Schalter per Modul-Attrappe; der dunkle Fall steht in entwuerfe-p18-9a. Feste Uhr. Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const SPM = { planSofortSenden: vi.fn(), planEntwurfSenden: vi.fn(), log: [] };
vi.mock("../src/speicher.js", async (original) => ({ ...(await original()),
  planSofortSenden: (...a) => { SPM.log.push("sofort"); return SPM.planSofortSenden(...a); },
  planEntwurfSenden: (...a) => { SPM.log.push("entwurf"); return SPM.planEntwurfSenden(...a); },
  schreibenAusstehend: () => false, schreibenAbschliessen: async () => {}, ausstehend: () => null }));
vi.mock("../server/lib/entwurfsmodell.mjs", async (original) => ({ ...(await original()), ENTWURFSMODELL_AN: true }));

const WURZEL = path.join(import.meta.dirname, "..");
const YM = "2099-05";
const MARKE = `em1:${"a".repeat(64)}`;
const M2 = `em1:${"b".repeat(64)}`;
const M3 = `em1:${"c".repeat(64)}`;
let B, EW, PE, PS;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2099-05-10T10:00:00Z"));     // 12:00 Berlin, heute 10.
  ({ aktionenBegleitung: B } = await import("../src/app/aktionen/begleitung.js"));
  EW = await import("../src/lib/entwurfsweg.js");
  PE = await import("../server/lib/plan-entwurf.mjs");
  PS = await import("../server/lib/plan-sofort.mjs");
});
afterAll(() => { vi.useRealTimers(); });
beforeEach(() => { SPM.planSofortSenden.mockReset(); SPM.planEntwurfSenden.mockReset(); SPM.log = []; });

const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
/* Folge F F frei frei ab 2099-05-01: 08. frei, 09. F, 10. F, 11./12. frei, 13./14. F. */
function betrieb({ markiert = true, stand = 3, marke = MARKE, extra = {} } = {}) {
  return { id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "14:00", ende: "22:00" }],
    zyklus: { tage: ["F", "F", "-", "-"] }, anker: "2099-05-01",
    personen: [...Array.from({ length: 8 }, (_, i) => person(`a${i}`)), person("p1", "planer")],
    abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, aenderungen: [], nachrichten: [], bestaetigungen: [],
    freigaben: stand ? { [YM]: { stand, zeit: "2099-05-01T08:00:00.000Z", durch: null } } : {},
    einstellungen: markiert ? { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "p1" } } : {},
    entwuerfe: marke ? { [YM]: { status: "offen", basisVersion: stand || 1, marke } } : {},
    entwurfAbweichungen: {},
    ...extra };
}
const PLANER = { person: { id: "p1", rolle: "planer", bereich: "ALLE" }, rolle: "planer", mandant: {} };
function kontext(m) {
  const k = { ref: { current: { mandanten: [m], session: { mandantId: "m1" } } }, melde: vi.fn(), wer: () => "Vp1 Np1", sitz: PLANER,
    mUpd: vi.fn((fn) => { SPM.log.push("put"); const s = k.ref.current; k.ref.current = { ...s, mandanten: s.mandanten.map((x) => (x.id === "m1" ? fn(x) : x)) }; }),
    serverstandNachladen: vi.fn(async (spiegeln) => { k.ref.current = spiegeln(k.ref.current); }) };
  return k;
}
const mand = (k) => k.ref.current.mandanten[0];
const entwurfOk = (marke, zellen = 1) => ({ status: 200, daten: { ok: true, geschrieben: true, ym: YM, marke, zellen, verfallen: 0, hinweise: { sperrend: 0, warnend: 0 } } });
const sofortOk = (version) => ({ status: 200, daten: { ok: true, geschrieben: true, ym: YM, version, aenderungen: 1, betroffene: 1, mitteilungen: 1 } });
async function fertig() { for (let i = 0; i < 40; i++) await new Promise((ok) => setTimeout(ok, 0)); }
const IDS = ["a0", "a1"];

describe("P18-9b-3 mehrfachDienst", () => {
  it("Pflicht-Mutation: künftige Tage → ein POST plan-entwurf mit allen Zellen und der Marke; kein PUT", async () => {
    const k = kontext(betrieb());
    SPM.planEntwurfSenden.mockResolvedValue(entwurfOk(M2, 6));
    B(k).mehrfachDienst(IDS, "2099-05-12", "2099-05-14", "S");
    await fertig();
    expect(SPM.planEntwurfSenden).toHaveBeenCalledTimes(1);
    const r = SPM.planEntwurfSenden.mock.calls[0][0];
    expect(r).toMatchObject({ ym: YM, basisVersion: 3, marke: MARKE });
    expect(r.zellen).toEqual(["a0", "a1"].flatMap((p) => ["2099-05-12", "2099-05-13", "2099-05-14"].map((t) => ({ person: p, tag: t, wert: "S" }))));
    expect(k.mUpd).not.toHaveBeenCalled();
    expect(SPM.planSofortSenden).not.toHaveBeenCalled();
    expect(mand(k).abweichungen).toEqual({});
    expect(mand(k).entwuerfe[YM].marke).toBe(M2);
    expect(k.melde.mock.calls.at(-1)[0]).toMatch(/6 im Entwurf/);
  });
  it("W10 L-18: ein Monat in einem Stück (210 Zellen, ein Request); Grenzen wie am Server", async () => {
    expect(EW.ENTWURF_ZELLEN_JE).toBe(PE.ZELLEN_JE_ANFRAGE);
    expect(EW.SOFORT_ZELLEN_JE).toBe(PS.SOFORT_ZELLEN_JE_ANFRAGE);
    const k = kontext(betrieb());
    SPM.planEntwurfSenden.mockResolvedValueOnce(entwurfOk(M2, 200)).mockResolvedValueOnce(entwurfOk(M3, 168));
    B(k).mehrfachDienst(Array.from({ length: 8 }, (_, i) => `a${i}`), "2099-05-11", "2099-05-31", "S");   // 8 × 21 = 168
    await fertig();
    expect(SPM.planEntwurfSenden).toHaveBeenCalledTimes(1);   // 168 ≤ 200: ein Stück
    SPM.planEntwurfSenden.mockReset();
    const k2 = kontext(betrieb({ extra: { personen: [...Array.from({ length: 10 }, (_, i) => person(`a${i}`)), person("p1", "planer")] } }));
    SPM.planEntwurfSenden.mockResolvedValueOnce(entwurfOk(M3, 210));
    B(k2).mehrfachDienst(Array.from({ length: 10 }, (_, i) => `a${i}`), "2099-05-11", "2099-05-31", "S");   // 10 × 21 = 210
    await fertig();
    expect(SPM.planEntwurfSenden).toHaveBeenCalledTimes(1);
    expect(SPM.planEntwurfSenden.mock.calls[0][0].zellen).toHaveLength(210);
    expect(mand(k2).entwuerfe[YM].marke).toBe(M3);
  });
  it("Monat ohne Version: diese Zellen über den PUT (nur sie), der Monat mit Version in den Entwurf", async () => {
    const k = kontext(betrieb());
    SPM.planEntwurfSenden.mockResolvedValue(entwurfOk(M2, 4));
    B(k).mehrfachDienst(IDS, "2099-05-30", "2099-06-02", "S");
    await fertig();
    expect(SPM.planEntwurfSenden).toHaveBeenCalledTimes(1);
    expect(SPM.planEntwurfSenden.mock.calls[0][0].zellen.map((z) => z.tag)).toEqual(["2099-05-30", "2099-05-31", "2099-05-30", "2099-05-31"]);
    expect(k.mUpd).toHaveBeenCalledTimes(1);
    expect(Object.keys(mand(k).abweichungen).sort()).toEqual(["a0|2099-06-01", "a0|2099-06-02", "a1|2099-06-01", "a1|2099-06-02"]);
  });
  it("vorgestern bis künftig: gestern/heute Sofortweg (ein Stück), Entwurf mit der neuen Version, ZULETZT der PUT (L-19)", async () => {
    const k = kontext(betrieb());
    SPM.planSofortSenden.mockResolvedValueOnce(sofortOk(4));
    SPM.planEntwurfSenden.mockResolvedValue(entwurfOk(M2, 2));
    B(k).mehrfachDienst(IDS, "2099-05-08", "2099-05-11", "S");
    await fertig();
    /* PUT nur für den 8. */
    expect(Object.keys(mand(k).abweichungen).filter((x) => x.endsWith("-08")).sort()).toEqual(["a0|2099-05-08", "a1|2099-05-08"]);
    /* Gestern und heute in EINEM Stück (W10 L-18); die Version läuft in den Entwurf weiter. */
    expect(SPM.planSofortSenden.mock.calls.map((c) => c[0])).toEqual([
      { ym: YM, basisVersion: 3, zellen: [{ person: "a0", tag: "2099-05-09", wert: "S" }, { person: "a0", tag: "2099-05-10", wert: "S" },
        { person: "a1", tag: "2099-05-09", wert: "S" }, { person: "a1", tag: "2099-05-10", wert: "S" }] }]);
    /* W10 L-19: der PUT erst nach den POSTs (kein Wettlauf im selben Monat). */
    expect(SPM.log.indexOf("put")).toBeGreaterThan(SPM.log.lastIndexOf("entwurf"));
    expect(SPM.log.indexOf("put")).toBeGreaterThan(SPM.log.lastIndexOf("sofort"));
    expect(SPM.planEntwurfSenden).toHaveBeenCalledWith({ ym: YM, basisVersion: 4, marke: MARKE, zellen: [
      { person: "a0", tag: "2099-05-11", wert: "S" }, { person: "a1", tag: "2099-05-11", wert: "S" }] });
    const m = mand(k);
    /* Sofort: gespiegelt und protokolliert (von F nach S); keine eigene planGeaendert. */
    expect(m.abweichungen["a0|2099-05-10"]).toBe("S");
    expect(m.aenderungen.filter((a) => a.datum === "2099-05-10").map((a) => [a.personId, a.von, a.nach]).sort()).toEqual([["a0", "F", "S"], ["a1", "F", "S"]]);
    expect(m.abweichungen["a0|2099-05-11"]).toBeUndefined();       // Entwurf: kein PUT
    expect(m.nachrichten.filter((n) => n.art === "planGeaendert")).toEqual([]);
    expect(k.melde.mock.calls.at(-1)[0]).toMatch(/2 im Entwurf.*4 sofort wirksam.*2 direkt/);
  });
  it("unveränderte Zellen gehen nicht in den Sofortweg", async () => {
    const k = kontext(betrieb());
    SPM.planSofortSenden.mockResolvedValue(sofortOk(4));
    B(k).mehrfachDienst(IDS, "2099-05-10", "2099-05-10", "F");    // heute ist ohnehin F
    await fertig();
    expect(SPM.planSofortSenden).not.toHaveBeenCalled();
  });
  it("Sofortweg „vergangen“: gestern über den PUT, heute erneut über den Sofortweg", async () => {
    const k = kontext(betrieb());
    SPM.planSofortSenden.mockResolvedValueOnce({ status: 409, daten: { ok: false, code: "vergangen" } }).mockResolvedValueOnce(sofortOk(4));
    B(k).mehrfachDienst(["a0"], "2099-05-09", "2099-05-10", "S");
    await fertig();
    expect(SPM.planSofortSenden).toHaveBeenCalledTimes(2);
    expect(SPM.planSofortSenden.mock.calls[1][0].zellen).toEqual([{ person: "a0", tag: "2099-05-10", wert: "S" }]);
    expect(mand(k).abweichungen["a0|2099-05-09"]).toBe("S");
    expect(mand(k).abweichungen["a0|2099-05-10"]).toBe("S");
  });
  it("W10 L-17: Wert gleich der Folge → folge: true im Entwurf, wert null im Sofortweg (nur mit veröffentlichter Abweichung)", async () => {
    const k = kontext(betrieb({ extra: { abweichungen: { "a0|2099-05-13": "S", "a0|2099-05-10": "S" } } }));
    SPM.planSofortSenden.mockResolvedValue(sofortOk(4));
    SPM.planEntwurfSenden.mockResolvedValue(entwurfOk(M2, 3));
    B(k).mehrfachDienst(["a0"], "2099-05-09", "2099-05-13", "F");
    await fertig();
    /* 09. F = Folge, keine Abweichung: unverändert, nicht gesendet; 10. F = Folge, Abweichung S: entfernen. */
    expect(SPM.planSofortSenden.mock.calls[0][0].zellen).toEqual([{ person: "a0", tag: "2099-05-10", wert: null }]);
    expect(SPM.planEntwurfSenden.mock.calls[0][0].zellen).toEqual([
      { person: "a0", tag: "2099-05-11", wert: "F" }, { person: "a0", tag: "2099-05-12", wert: "F" }, { person: "a0", tag: "2099-05-13", folge: true }]);
    expect(mand(k).abweichungen["a0|2099-05-10"]).toBeUndefined();
  });
  it("Info: die Hinweiszahlen des Entwurfs stehen in der Meldung", async () => {
    const k = kontext(betrieb());
    SPM.planEntwurfSenden.mockResolvedValue({ status: 200, daten: { ...entwurfOk(M2, 2).daten, hinweise: { sperrend: 1, warnend: 2 } } });
    B(k).mehrfachDienst(IDS, "2099-05-12", "2099-05-12", "S");
    await fertig();
    expect(k.melde.mock.calls.at(-1)[0]).toMatch(/1 sperrender Befund und 2 Warnungen/);
  });
  it("scheitert ein Stück: der Monat hält an, nachladen, die Meldung nennt den Grund", async () => {
    const k = kontext(betrieb({ extra: { personen: [...Array.from({ length: 10 }, (_, i) => person(`a${i}`)), person("p1", "planer")] } }));
    SPM.planEntwurfSenden.mockResolvedValueOnce({ status: 409, daten: { ok: false, code: "entwurf-geaendert" } });
    B(k).mehrfachDienst(Array.from({ length: 10 }, (_, i) => `a${i}`), "2099-05-11", "2099-05-31", "S");
    await fertig();
    expect(SPM.planEntwurfSenden).toHaveBeenCalledTimes(1);
    expect(k.serverstandNachladen).toHaveBeenCalled();
    expect(k.melde.mock.calls.at(-1)[0]).toMatch(/nicht gespeichert.*Entwurf wurde inzwischen geändert/);
  });
  it("W10 L-23: scheitert der Sofortweg, gehen die Entwurfszellen des Monats trotzdem", async () => {
    const k = kontext(betrieb());
    SPM.planSofortSenden.mockResolvedValue({ status: 409, daten: { ok: false, code: "bestaetigung-noetig" } });
    SPM.planEntwurfSenden.mockResolvedValue(entwurfOk(M2, 2));
    B(k).mehrfachDienst(["a0"], "2099-05-10", "2099-05-12", "S");
    await fertig();
    expect(SPM.planEntwurfSenden).toHaveBeenCalledTimes(1);
    expect(SPM.planEntwurfSenden.mock.calls[0][0].basisVersion).toBe(3);
    expect(k.melde.mock.calls.at(-1)[0]).toMatch(/^Mehrere Tage: 2 im Entwurf\. 1 nicht gespeichert: Die Prüfung verlangt/);
    expect(k.melde.mock.calls.at(-1)[0]).not.toMatch(/teilweise/);
  });
  /* Koordinator (Entscheidung 2 zu L-22): auch mehrfachDienst vergleicht mit planDienst. */
  for (const [name, extra] of [["Springer", { springer: true }], ["nicht im Schichtdienst", { imSchichtdienst: false }],
    ["Teilzeit (Wochentage)", { teilzeit: { aktiv: true, modus: "wochentage", wochentage: [6] } }]]) {
    it(`L-22 ${name}: Gruppendienst „F“ wird ausdrücklich gesetzt — Entwurf wert „F“, bisheriger Weg abweichung „F“`, async () => {
      const personen = [person("a0"), person("p1", "planer")].map((x) => (x.id === "a0" ? { ...x, ...extra } : x));
      const k = kontext(betrieb({ extra: { personen, abweichungen: { "a0|2099-05-13": "S" } } }));
      SPM.planEntwurfSenden.mockResolvedValue(entwurfOk(M2, 1));
      const b = B(k);
      b.mehrfachDienst(["a0"], "2099-05-13", "2099-05-13", "F");
      await fertig();
      b.mehrfachDienst(["a0"], "2099-05-05", "2099-05-05", "F");      // vor gestern: bisheriger Weg
      await fertig();
      expect(SPM.planEntwurfSenden.mock.calls[0][0].zellen).toEqual([{ person: "a0", tag: "2099-05-13", wert: "F" }]);
      expect(mand(k).abweichungen["a0|2099-05-05"]).toBe("F");
    });
  }
  it("Netzfehler: nachladen, „Ausgang unklar“", async () => {
    const k = kontext(betrieb());
    SPM.planEntwurfSenden.mockRejectedValue(new Error("netz"));
    B(k).mehrfachDienst(IDS, "2099-05-12", "2099-05-12", "S");
    await fertig();
    expect(k.serverstandNachladen).toHaveBeenCalled();
    expect(k.melde.mock.calls.at(-1)[0]).toMatch(/Ausgang unklar/);
  });
  it("nicht aktiviert: synchron der PUT wie bisher", () => {
    const k = kontext(betrieb({ markiert: false }));
    B(k).mehrfachDienst(IDS, "2099-05-12", "2099-05-13", "S");
    expect(k.mUpd).toHaveBeenCalledTimes(1);
    expect(Object.keys(mand(k).abweichungen)).toHaveLength(4);
    expect(SPM.planEntwurfSenden).not.toHaveBeenCalled();
  });
});

describe("P18-9b-3 Quelltext", () => {
  it("begleitung.js: mehrfachDienst geht über zellenSetzen, der bisherige Rumpf bleibt (nur die übergebenen Zellen)", () => {
    const s = readFileSync(path.join(WURZEL, "src/app/aktionen/begleitung.js"), "utf8");
    expect(s).toContain("mehrfachDienst: (ids, von, bis, dienstId) => zellenSetzen(k, mehrfachZellen(ids, von, bis, dienstId), (nur) => mUpd((m) => {");
  });
});
