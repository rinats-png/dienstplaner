/* ==========================================================================
   P18-9b-2 — Client: Planbearbeitung (setzeAbweichung, loescheAbweichung) auf den Entwurf, dunkel
   --------------------------------------------------------------------------
   Im aktivierten Betrieb (Marke) mit Version des Monats (gespiegelt in `freigaben[ym].stand`):
   - Tage nach heute: POST /api/plan-entwurf mit der undurchsichtigen Entwurfsmarke (`entwuerfe[ym].marke`, P18-10a) —
     kein PUT, kein Änderungsprotokoll, keine Mitteilung (wirksam erst mit der Veröffentlichung).
   - Heute und gestern: der Sofortweg (POST /api/plan-sofort, Art „einzel“; der Server teilt mit); gestern bei
     „vergangen“ der PUT (9a-1). Vorgestern und früher: der PUT (Nachtrag).
   - Ohne Version oder ohne Marke des Betriebs: der bisherige Weg.
   Dieser Test schaltet ENTWURFSMODELL_AN per Modul-Attrappe ein; der dunkle Fall steht in entwuerfe-p18-9a (ohne Attrappe).
   Feste Uhr. Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const SPM = { planSofortSenden: vi.fn(), planEntwurfSenden: vi.fn() };
vi.mock("../src/speicher.js", async (original) => ({ ...(await original()),
  planSofortSenden: (...a) => SPM.planSofortSenden(...a), planEntwurfSenden: (...a) => SPM.planEntwurfSenden(...a),
  schreibenAusstehend: () => false, schreibenAbschliessen: async () => {}, ausstehend: () => null }));
vi.mock("../server/lib/entwurfsmodell.mjs", async (original) => ({ ...(await original()), ENTWURFSMODELL_AN: true }));

const WURZEL = path.join(import.meta.dirname, "..");
const YM = "2099-05";
const MARKE = `em1:${"a".repeat(64)}`;
let E, P;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2099-05-10T10:00:00Z"));     // 12:00 Berlin
  E = await import("../src/lib/entwurfsweg.js");
  ({ aktionenPlan: P } = await import("../src/app/aktionen/plan.js"));
});
afterAll(() => { vi.useRealTimers(); });
beforeEach(() => { SPM.planSofortSenden.mockReset(); SPM.planEntwurfSenden.mockReset(); });

const person = (id, rolle = "mitarbeiter", einheit = "e1") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: einheit,
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }] });
/* Folge F F frei frei ab 2099-05-01: 13. F, 14. F, 15./16. frei. b1 hat am 14. Spät (veröffentlichte Abweichung). */
function betrieb({ markiert = true, stand = 3, marke = MARKE, extra = {} } = {}) {
  return { id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }, { id: "e2", name: "Küche" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "14:00", ende: "22:00" }],
    zyklus: { tage: ["F", "F", "-", "-"] }, anker: "2099-05-01",
    personen: [person("a1"), person("b1"), person("x1", "mitarbeiter", "e2"), person("p1", "planer"), person("s1", "subplaner")],
    abweichungen: { "b1|2099-05-14": "S" }, abwesenheiten: [], erfassung: {}, einstempeln: {}, aenderungen: [], nachrichten: [], bestaetigungen: [],
    freigaben: stand ? { [YM]: { stand, zeit: "2099-05-01T08:00:00.000Z", durch: null } } : {},
    einstellungen: markiert ? { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "p1" } } : {},
    entwuerfe: marke ? { [YM]: { status: "offen", basisVersion: stand || 1, marke } } : {},
    entwurfAbweichungen: {},
    ...extra };
}
const PLANER = { person: { id: "p1", rolle: "planer", bereich: "ALLE" }, rolle: "planer", mandant: {} };
function kontext(m, sitz = PLANER) {
  const k = { ref: { current: { mandanten: [m], session: { mandantId: "m1" } } }, melde: vi.fn(), wer: () => "Vp1 Np1", sitz,
    jetzt: () => new Date(),
    mUpd: vi.fn((fn) => { const s = k.ref.current; k.ref.current = { ...s, mandanten: s.mandanten.map((x) => (x.id === "m1" ? fn(x) : x)) }; }),
    serverstandNachladen: vi.fn(async (spiegeln) => { k.ref.current = spiegeln(k.ref.current); }) };
  return k;
}
const mand = (k) => k.ref.current.mandanten[0];
const neueMarke = `em1:${"b".repeat(64)}`;
const entwurfOk = (mehr = {}) => ({ status: 200, daten: { ok: true, geschrieben: true, ym: YM, marke: neueMarke, zellen: 1, verfallen: 0,
  hinweise: { sperrend: 0, warnend: 0 }, ...mehr } });
const warten = () => new Promise((ok) => setTimeout(ok, 0));
/* Die Aktionen geben nichts zurück: auf das Senden warten. */
async function fertig() { for (let i = 0; i < 20; i++) await warten(); }

describe("P18-9b-2 entwurfswegFuer (rein)", () => {
  const J = new Date("2099-05-10T10:00:00Z");
  const z = (tag, wert = "S", person = "a1") => ({ person, tag, wert });
  it("nur mit Schalter, Marke des Betriebs, Version und Tagen nach heute im selben Monat; die Entwurfsmarke wird mitgegeben", () => {
    const m = betrieb();
    expect(E.entwurfswegFuer(m, [z("2099-05-13")], J, true)).toEqual({ ym: YM, basisVersion: 3, marke: MARKE });
    expect(E.entwurfswegFuer(betrieb({ marke: null }), [z("2099-05-13")], J, true)).toEqual({ ym: YM, basisVersion: 3, marke: null });
    expect(E.entwurfswegFuer(m, [z("2099-05-10")], J, true)).toBeNull();          // heute: Sofortweg
    expect(E.entwurfswegFuer(m, [z("2099-05-09")], J, true)).toBeNull();
    expect(E.entwurfswegFuer(m, [z("2099-05-13")], J, false)).toBeNull();
    expect(E.entwurfswegFuer(betrieb({ markiert: false }), [z("2099-05-13")], J, true)).toBeNull();
    expect(E.entwurfswegFuer(betrieb({ stand: 0 }), [z("2099-05-13")], J, true)).toBeNull();
    expect(E.entwurfswegFuer(m, [z("2099-05-13"), z("2099-06-01")], J, true)).toBeNull();
    expect(E.entwurfswegFuer(m, [], J, true)).toBeNull();
  });
  it("Mitternacht in Berlin zählt (Betriebstag), nicht UTC", () => {
    /* 2099-05-10T22:30Z = 11.05. 00:30 Berlin: der 11. ist heute → kein Entwurf mehr. */
    expect(E.entwurfswegFuer(betrieb(), [z("2099-05-11")], new Date("2099-05-10T22:30:00Z"), true)).toBeNull();
  });
});

describe("P18-9b-2 setzeAbweichung auf den Entwurf", () => {
  it("Pflicht-Mutation: künftiger Tag → POST plan-entwurf mit Marke, kein PUT, kein Protokoll, keine Mitteilung", async () => {
    const k = kontext(betrieb());
    SPM.planEntwurfSenden.mockResolvedValue(entwurfOk());
    P(k).setzeAbweichung("a1", "2099-05-13", "S");
    await fertig();
    expect(SPM.planEntwurfSenden).toHaveBeenCalledWith({ ym: YM, basisVersion: 3, marke: MARKE, zellen: [{ person: "a1", tag: "2099-05-13", wert: "S" }] });
    expect(SPM.planSofortSenden).not.toHaveBeenCalled();
    expect(k.mUpd).not.toHaveBeenCalled();
    const m = mand(k);
    expect(m.abweichungen).toEqual({ "b1|2099-05-14": "S" });          // der veröffentlichte Plan bleibt
    expect(m.aenderungen).toEqual([]);
    expect(m.nachrichten).toEqual([]);
    /* Nachladen; steht lokal etwas aus, wird die neue Marke gespiegelt (sonst scheiterte das nächste Schreiben). */
    expect(k.serverstandNachladen).toHaveBeenCalledTimes(1);
    expect(m.entwuerfe[YM].marke).toBe(neueMarke);
    expect(k.melde.mock.calls.at(-1)[0]).toMatch(/^Im Entwurf gespeichert/);
  });
  it("frei als \"-\"; Monat ohne Entwurf: Marke null", async () => {
    const k = kontext(betrieb({ marke: null }));
    SPM.planEntwurfSenden.mockResolvedValue(entwurfOk());
    P(k).setzeAbweichung("a1", "2099-05-13", "-");
    await fertig();
    expect(SPM.planEntwurfSenden).toHaveBeenCalledWith({ ym: YM, basisVersion: 3, marke: null, zellen: [{ person: "a1", tag: "2099-05-13", wert: "-" }] });
  });
  it("letzte Zelle verworfen: Antwort ohne Marke → kein Entwurf im Monat", async () => {
    const k = kontext(betrieb());
    SPM.planEntwurfSenden.mockResolvedValue(entwurfOk({ marke: null, zellen: 0 }));
    P(k).setzeAbweichung("a1", "2099-05-13", "F");
    await fertig();
    expect(mand(k).entwuerfe[YM]).toBeUndefined();
  });
  it("Hinweise der Prüfung werden genannt, sperren aber nicht", async () => {
    const k = kontext(betrieb());
    SPM.planEntwurfSenden.mockResolvedValue(entwurfOk({ hinweise: { sperrend: 2, warnend: 1 } }));
    P(k).setzeAbweichung("a1", "2099-05-13", "S");
    await fertig();
    const t = k.melde.mock.calls.at(-1)[0];
    expect(t).toMatch(/^Im Entwurf gespeichert/);
    expect(t).toMatch(/2 sperrende/);
    expect(t).toMatch(/1 Warnung/);
  });
  it("Entwurf inzwischen geändert: nachladen, Hinweis, kein zweiter Versuch, kein PUT", async () => {
    const k = kontext(betrieb());
    SPM.planEntwurfSenden.mockResolvedValue({ status: 409, daten: { ok: false, code: "entwurf-geaendert" } });
    P(k).setzeAbweichung("a1", "2099-05-13", "S");
    await fertig();
    expect(SPM.planEntwurfSenden).toHaveBeenCalledTimes(1);
    expect(k.serverstandNachladen).toHaveBeenCalledTimes(1);
    expect(k.mUpd).not.toHaveBeenCalled();
    expect(k.melde.mock.calls.at(-1)[0]).toMatch(/Entwurf wurde inzwischen geändert/);
  });
  it("keine-version: der bisherige Weg (PUT)", async () => {
    const k = kontext(betrieb());
    SPM.planEntwurfSenden.mockResolvedValue({ status: 409, daten: { ok: false, code: "keine-version" } });
    P(k).setzeAbweichung("a1", "2099-05-13", "S");
    await fertig();
    expect(k.mUpd).toHaveBeenCalledTimes(1);
    expect(mand(k).abweichungen["a1|2099-05-13"]).toBe("S");
  });
  it("vergangen (Mitternacht dazwischen): der Tag ist heute → Sofortweg", async () => {
    const k = kontext(betrieb());
    SPM.planEntwurfSenden.mockResolvedValue({ status: 409, daten: { ok: false, code: "vergangen" } });
    SPM.planSofortSenden.mockResolvedValue({ status: 200, daten: { ok: true, version: 4 } });
    P(k).setzeAbweichung("a1", "2099-05-13", "S");
    await fertig();
    expect(SPM.planSofortSenden).toHaveBeenCalledWith({ ym: YM, basisVersion: 3, zellen: [{ person: "a1", tag: "2099-05-13", wert: "S" }] });
  });
  it("einrichtung-fehlt und andere Absagen: Text, nichts lokal geschrieben", async () => {
    const k = kontext(betrieb());
    SPM.planEntwurfSenden.mockResolvedValue({ status: 503, daten: { ok: false, code: "einrichtung-fehlt" } });
    P(k).setzeAbweichung("a1", "2099-05-13", "S");
    await fertig();
    expect(k.mUpd).not.toHaveBeenCalled();
    expect(k.melde.mock.calls.at(-1)[0]).toMatch(/nicht eingerichtet/);
    SPM.planEntwurfSenden.mockResolvedValue({ status: 403, daten: { ok: false, code: "keine-berechtigung" } });
    P(k).setzeAbweichung("a1", "2099-05-13", "S");
    await fertig();
    expect(k.melde.mock.calls.at(-1)[0]).toMatch(/Berechtigung/);
    expect(k.mUpd).not.toHaveBeenCalled();
  });
  it("Netzfehler: nachladen und „Ausgang unklar“", async () => {
    const k = kontext(betrieb());
    SPM.planEntwurfSenden.mockRejectedValue(new Error("netz"));
    P(k).setzeAbweichung("a1", "2099-05-13", "S");
    await fertig();
    expect(k.serverstandNachladen).toHaveBeenCalledTimes(1);
    expect(k.melde.mock.calls.at(-1)[0]).toMatch(/Ausgang unklar/);
    expect(k.mUpd).not.toHaveBeenCalled();
  });
  it("Schichtverantwortung, fremde Einheit: der bisherige Weg meldet es, nichts gesendet", async () => {
    const SV = { person: { id: "s1", rolle: "subplaner", bereich: "e1" }, rolle: "subplaner", mandant: {} };
    const k = kontext(betrieb(), SV);
    P(k).setzeAbweichung("x1", "2099-05-13", "S");
    await fertig();
    expect(SPM.planEntwurfSenden).not.toHaveBeenCalled();
    expect(k.melde.mock.calls.at(-1)[0]).toMatch(/Keine Berechtigung/);
    expect(mand(k).abweichungen["x1|2099-05-13"]).toBeUndefined();
  });
});

describe("P18-9b-2 setzeAbweichung heute, gestern, früher", () => {
  it("heute: Sofortweg (Art einzel), danach Änderungsprotokoll ohne eigene planGeaendert", async () => {
    const k = kontext(betrieb());
    SPM.planSofortSenden.mockResolvedValue({ status: 200, daten: { ok: true, version: 4 } });
    P(k).setzeAbweichung("a1", "2099-05-10", "S");
    await fertig();
    expect(SPM.planEntwurfSenden).not.toHaveBeenCalled();
    expect(SPM.planSofortSenden).toHaveBeenCalledWith({ ym: YM, basisVersion: 3, zellen: [{ person: "a1", tag: "2099-05-10", wert: "S" }] });
    const m = mand(k);
    expect(m.abweichungen["a1|2099-05-10"]).toBe("S");                 // gespiegelt
    expect(m.aenderungen.map((a) => [a.personId, a.datum, a.von, a.nach])).toEqual([["a1", "2099-05-10", "F", "S"]]);   // Folge: 10. Früh
    expect(m.nachrichten).toEqual([]);
  });
  it("gestern: erst der Sofortweg; „vergangen“ → der PUT", async () => {
    const k = kontext(betrieb());
    SPM.planSofortSenden.mockResolvedValue({ status: 409, daten: { ok: false, code: "vergangen" } });
    P(k).setzeAbweichung("a1", "2099-05-09", "S");
    await fertig();
    expect(SPM.planSofortSenden).toHaveBeenCalledTimes(1);
    expect(k.mUpd).toHaveBeenCalledTimes(1);
    expect(mand(k).abweichungen["a1|2099-05-09"]).toBe("S");
  });
  it("vorgestern: der PUT (Nachtrag), nichts gesendet", async () => {
    const k = kontext(betrieb());
    P(k).setzeAbweichung("a1", "2099-05-08", "S");
    await fertig();
    expect(SPM.planSofortSenden).not.toHaveBeenCalled();
    expect(SPM.planEntwurfSenden).not.toHaveBeenCalled();
    expect(k.mUpd).toHaveBeenCalledTimes(1);
  });
  it("Betrieb nicht aktiviert oder Monat ohne Version: der PUT", async () => {
    for (const m of [betrieb({ markiert: false }), betrieb({ stand: 0 })]) {
      const k = kontext(m);
      P(k).setzeAbweichung("a1", "2099-05-13", "S");
      await fertig();
      expect(k.mUpd).toHaveBeenCalledTimes(1);
    }
    expect(SPM.planEntwurfSenden).not.toHaveBeenCalled();
    expect(SPM.planSofortSenden).not.toHaveBeenCalled();
  });
});

describe("P18-9b-2 loescheAbweichung", () => {
  /* Review W10 M-9: „zurück zur Schichtfolge“ als Marker (folge: true), nie ein geratener Wert. */
  it("künftiger Tag: Entwurfszelle mit folge: true (die Abweichung entfällt mit der Veröffentlichung)", async () => {
    const k = kontext(betrieb());
    SPM.planEntwurfSenden.mockResolvedValue(entwurfOk());
    P(k).loescheAbweichung("b1", "2099-05-14");                        // veröffentlicht S, Folge F
    await fertig();
    expect(SPM.planEntwurfSenden).toHaveBeenCalledWith({ ym: YM, basisVersion: 3, marke: MARKE, zellen: [{ person: "b1", tag: "2099-05-14", folge: true }] });
    expect(mand(k).abweichungen).toEqual({ "b1|2099-05-14": "S" });
  });
  /* M-9: Springer, nicht im Schichtdienst, Teilzeit — die rohe Folge wäre „F“, der Plan ist es nicht. */
  for (const [name, extra] of [["Springer", { springer: true }], ["nicht im Schichtdienst", { imSchichtdienst: false }],
    ["Teilzeit (Wochentage)", { teilzeit: { aktiv: true, modus: "wochentage", wochentage: [6] } }]]) {
    it(`M-9 ${name}: künftig folge: true, heute wert null an den Sofortweg (nie ein explizites „F“)`, async () => {
      const personen = [person("a1"), person("b1", "mitarbeiter", "e1"), person("p1", "planer")].map((x) => (x.id === "b1" ? { ...x, ...extra } : x));
      const k = kontext(betrieb({ extra: { personen, abweichungen: { "b1|2099-05-14": "S", "b1|2099-05-10": "S" } } }));
      SPM.planEntwurfSenden.mockResolvedValue(entwurfOk());
      SPM.planSofortSenden.mockResolvedValue({ status: 200, daten: { ok: true, version: 4 } });
      const akt = P(k);
      akt.loescheAbweichung("b1", "2099-05-14");
      await fertig();
      akt.loescheAbweichung("b1", "2099-05-10");
      await fertig();
      expect(SPM.planEntwurfSenden.mock.calls[0][0].zellen).toEqual([{ person: "b1", tag: "2099-05-14", folge: true }]);
      expect(SPM.planSofortSenden.mock.calls[0][0].zellen).toEqual([{ person: "b1", tag: "2099-05-10", wert: null }]);
      expect(mand(k).abweichungen["b1|2099-05-10"]).toBeUndefined();   // gespiegelt: entfernt
    });
  }
  it("Folge frei (15.): ebenso folge: true, kein Wert", async () => {
    const k = kontext(betrieb({ extra: { abweichungen: { "b1|2099-05-15": "S" } } }));
    SPM.planEntwurfSenden.mockResolvedValue(entwurfOk());
    P(k).loescheAbweichung("b1", "2099-05-15");
    await fertig();
    expect(SPM.planEntwurfSenden.mock.calls[0][0].zellen).toEqual([{ person: "b1", tag: "2099-05-15", folge: true }]);
  });
  it("heute ohne veröffentlichte Abweichung: nichts zu entfernen, nichts gesendet", async () => {
    const k = kontext(betrieb());
    P(k).loescheAbweichung("a1", "2099-05-10");
    await fertig();
    expect(SPM.planSofortSenden).not.toHaveBeenCalled();
    expect(SPM.planEntwurfSenden).not.toHaveBeenCalled();
  });
  it("vorgestern: der PUT wie bisher", async () => {
    const k = kontext(betrieb({ extra: { abweichungen: { "b1|2099-05-08": "S" } } }));
    P(k).loescheAbweichung("b1", "2099-05-08");
    await fertig();
    expect(SPM.planEntwurfSenden).not.toHaveBeenCalled();
    expect(mand(k).abweichungen).toEqual({});
  });
});

/* Review W10 L-22: „wie Folge“ heißt wie der Plan der Person (planDienst) — bei Springern, nicht im Schichtdienst und
   Teilzeit ist der Gruppendienst KEIN Folgewert; die Abweichung bleibt (sonst hätte die Person frei). */
describe("P18-9b-2 L-22: Vergleich gegen planDienst (bisheriger Weg und Entwurf)", () => {
  for (const [name, extra] of [["Springer", { springer: true }], ["nicht im Schichtdienst", { imSchichtdienst: false }],
    ["Teilzeit (Wochentage)", { teilzeit: { aktiv: true, modus: "wochentage", wochentage: [6] } }]]) {
    const personen = () => [person("a1"), person("b1", "mitarbeiter", "e1"), person("p1", "planer")].map((x) => (x.id === "b1" ? { ...x, ...extra } : x));
    it(`${name}: Gruppendienst „F“ wird ausdrücklich gesetzt — Entwurf wert „F“, bisheriger Weg abweichung „F“`, async () => {
      const k = kontext(betrieb({ extra: { personen: personen() } }));
      SPM.planEntwurfSenden.mockResolvedValue(entwurfOk());
      const akt = P(k);
      akt.setzeAbweichung("b1", "2099-05-13", "F");                  // künftig, Gruppenfolge F
      await fertig();
      akt.setzeAbweichung("b1", "2099-05-05", "F");                  // vor gestern: bisheriger Weg (PUT)
      await fertig();
      expect(SPM.planEntwurfSenden.mock.calls[0][0].zellen).toEqual([{ person: "b1", tag: "2099-05-13", wert: "F" }]);
      expect(mand(k).abweichungen["b1|2099-05-05"]).toBe("F");
    });
  }
});

describe("P18-9b-2 L-17: Wert gleich der Folge → Abweichung entfernen (wie der bisherige Weg)", () => {
  it("künftig: folge: true statt „F“", async () => {
    const k = kontext(betrieb({ extra: { abweichungen: { "a1|2099-05-13": "S" } } }));
    SPM.planEntwurfSenden.mockResolvedValue(entwurfOk());
    P(k).setzeAbweichung("a1", "2099-05-13", "F");                    // Folge 13.: F
    await fertig();
    expect(SPM.planEntwurfSenden.mock.calls[0][0].zellen).toEqual([{ person: "a1", tag: "2099-05-13", folge: true }]);
  });
  it("frei an einem freien Folgetag: folge: true", async () => {
    const k = kontext(betrieb({ extra: { abweichungen: { "a1|2099-05-15": "S" } } }));
    SPM.planEntwurfSenden.mockResolvedValue(entwurfOk());
    P(k).setzeAbweichung("a1", "2099-05-15", "-");                    // Folge 15.: frei
    await fertig();
    expect(SPM.planEntwurfSenden.mock.calls[0][0].zellen).toEqual([{ person: "a1", tag: "2099-05-15", folge: true }]);
  });
  it("heute: wert null an den Sofortweg", async () => {
    const k = kontext(betrieb({ extra: { abweichungen: { "a1|2099-05-10": "S" } } }));
    SPM.planSofortSenden.mockResolvedValue({ status: 200, daten: { ok: true, version: 4 } });
    P(k).setzeAbweichung("a1", "2099-05-10", "F");
    await fertig();
    expect(SPM.planSofortSenden.mock.calls[0][0].zellen).toEqual([{ person: "a1", tag: "2099-05-10", wert: null }]);
    expect(mand(k).aenderungen.map((a) => [a.von, a.nach])).toEqual([["S", "F"]]);
  });
});

describe("P18-9b-2 Quelltext", () => {
  const q = (d) => readFileSync(path.join(WURZEL, d), "utf8");
  it("plan.js: beide Schreiber gehen über zelleSetzen, der bisherige Rumpf bleibt", () => {
    const s = q("src/app/aktionen/plan.js");
    expect(s).toContain('setzeAbweichung: (pid, d, dienstId, best) => zelleSetzen(k, { pid, d, wert: dienstId, ...(best ? { best } : {}) }, () => mUpd((m) => {');   // ANW-T03-1: Bestätigungen des Warndialogs
    expect(s).toContain('loescheAbweichung: (pid, d) => zelleSetzen(k, { pid, d, zurueck: true }, () => mUpd((m) => { const ab = { ...m.abweichungen }; delete ab[`${pid}|${d}`]; return { ...m, abweichungen: ab }; }, null)),');
  });
  it("speicher.js: planEntwurfSenden ist ein POST an plan-entwurf, Status und Antwort unverändert", () => {
    const s = q("src/speicher.js");
    const i = s.indexOf("export async function planEntwurfSenden(");
    expect(i).toBeGreaterThan(0);
    expect(s.slice(i, s.indexOf("\n}\n", i))).toMatch(/ruf\("plan-entwurf", \{ method: "POST", body: JSON\.stringify\(rumpf\) \}\)/);
  });
});
