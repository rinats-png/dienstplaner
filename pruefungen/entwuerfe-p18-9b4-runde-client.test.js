/* ==========================================================================
   P18-9b-4 — Client: Übernahme einer Selbstplanungsrunde (rundeUebernehmen, planung.js) auf Entwurf und Sofortweg, dunkel
   --------------------------------------------------------------------------
   Im aktivierten Betrieb schreibt der bisherige Rumpf alles wie bisher (Status der Runde, nicht Übernommenes mit
   Kennung, aufgehobene Abwesenheiten, Bestätigungen) — nur die übernommenen Einträge in Monaten mit Version ab gestern
   schreibt er nicht in `abweichungen`, sondern leitet sie um. Nach dem Speichern (Muster L-8) gehen sie über zellenSetzen:
   künftige Tage in den Entwurf, heute und gestern über den Sofortweg. Scheitert das Speichern, wird nichts gesendet.
   Schalter per Modul-Attrappe; der dunkle Fall steht in entwuerfe-p18-9a. Feste Uhr. Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { NICHT_UEBERNOMMEN_GRUENDE } from "../server/lib/selbstplanung.mjs";

const SPM = { planSofortSenden: vi.fn(), planEntwurfSenden: vi.fn(), offen: false, gescheitert: null, aufschieben: false,
  schreibenAbschliessen: vi.fn(async () => { if (!SPM.gescheitert) SPM.offen = false; }) };
vi.mock("../src/speicher.js", async (original) => ({ ...(await original()),
  planSofortSenden: (...a) => SPM.planSofortSenden(...a), planEntwurfSenden: (...a) => SPM.planEntwurfSenden(...a),
  schreibenAusstehend: () => SPM.offen, schreibenAbschliessen: (...a) => SPM.schreibenAbschliessen(...a), ausstehend: () => SPM.gescheitert }));
vi.mock("../server/lib/entwurfsmodell.mjs", async (original) => ({ ...(await original()), ENTWURFSMODELL_AN: true }));

const WURZEL = path.join(import.meta.dirname, "..");
const YM = "2099-05";
const MARKE = `em1:${"a".repeat(64)}`;
const M2 = `em1:${"b".repeat(64)}`;
let P;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2099-05-10T10:00:00Z"));     // 12:00 Berlin, heute 10.
  ({ aktionenPlanung: P } = await import("../src/app/aktionen/planung.js"));
});
afterAll(() => { vi.useRealTimers(); });
beforeEach(() => { SPM.planSofortSenden.mockReset(); SPM.planEntwurfSenden.mockReset(); SPM.schreibenAbschliessen.mockClear(); SPM.offen = false; SPM.gescheitert = null; SPM.aufschieben = false; });

const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
/* Folge F F frei frei ab 2099-05-01: 08. frei, 09./10. F, 11./12. frei, 13. F; 2099-06-02 F. */
const EINTRAEGE = [
  { personId: "a0", datum: "2099-05-12", dienstId: "F" },   // künftig → Entwurf
  { personId: "a2", datum: "2099-05-10", dienstId: "S" },   // heute → Sofortweg
  { personId: "a3", datum: "2099-05-08", dienstId: "F" },   // vorgestern → PUT
  { personId: "a4", datum: "2099-06-02", dienstId: "F" },   // Monat ohne Version → PUT
];
function betrieb({ markiert = true, extra = {} } = {}) {
  return { id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "14:00", ende: "22:00" }],
    zyklus: { tage: ["F", "F", "-", "-"] }, anker: "2099-05-01",
    personen: [...["a0", "a1", "a2", "a3", "a4"].map((x) => person(x)), person("p1", "planer")],
    abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, aenderungen: [], nachrichten: [], bestaetigungen: [],
    freigaben: { [YM]: { stand: 3, zeit: "2099-05-01T08:00:00.000Z", durch: null } },
    einstellungen: markiert ? { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "p1" } } : {},
    entwuerfe: { [YM]: { status: "offen", basisVersion: 3, marke: MARKE } }, entwurfAbweichungen: {},
    selbstplanung: [{ id: "r1", status: "geschlossen", von: "2099-05-01", bis: "2099-06-30", eintraege: EINTRAEGE }],
    ...extra };
}
const PLANER = { person: { id: "p1", rolle: "planer", bereich: "ALLE" }, rolle: "planer", mandant: {} };
function kontext(m) {
  const k = { ref: { current: { mandanten: [m], session: { mandantId: "m1" } } }, melde: vi.fn(), wer: () => "Vp1 Np1", sitz: PLANER,
    mUpd: vi.fn((fn) => {
      /* Wie React: der Updater läuft erst beim nächsten Rendern (M-11), danach steht das Speichern aus. */
      const anwenden = () => { const s = k.ref.current; k.ref.current = { ...s, mandanten: s.mandanten.map((x) => (x.id === "m1" ? fn(x) : x)) }; SPM.offen = true; };
      if (SPM.aufschieben) setTimeout(anwenden, 20); else anwenden();
    }),
    serverstandNachladen: vi.fn(async (spiegeln) => { k.ref.current = spiegeln(k.ref.current); }) };
  return k;
}
const mand = (k) => k.ref.current.mandanten[0];
const entwurfOk = (marke) => ({ status: 200, daten: { ok: true, geschrieben: true, ym: YM, marke, zellen: 1, verfallen: 0, hinweise: { sperrend: 0, warnend: 0 } } });
const sofortOk = (version) => ({ status: 200, daten: { ok: true, geschrieben: true, ym: YM, version, aenderungen: 1, betroffene: 1, mitteilungen: 1 } });
const ALLE = { indizes: [0, 1, 2, 3] };

describe("P18-9b-4 rundeUebernehmen", () => {
  it("Pflicht-Mutation: Runde wie bisher gespeichert, Einträge ab gestern in Monaten mit Version umgeleitet (Sofortweg, Entwurf)", async () => {
    const k = kontext(betrieb());
    SPM.planSofortSenden.mockResolvedValue(sofortOk(4));
    SPM.planEntwurfSenden.mockResolvedValue(entwurfOk(M2));
    await P(k).rundeUebernehmen("r1", ALLE);
    const m = mand(k);
    /* Der Rumpf: nur vorgestern und der Monat ohne Version in abweichungen; die Runde zählt alle vier als übernommen. */
    const r = m.selbstplanung[0];
    expect(r).toMatchObject({ status: "uebernommen", uebernommen: 4, verworfen: 0 });
    /* Vorgestern und der Monat ohne Version gehen mit der Runde in DEMSELBEN Speichern (ein PUT, nicht nachgeschoben). */
    expect(k.mUpd.mock.calls[0][0](betrieb()).abweichungen).toEqual({ "a3|2099-05-08": "F", "a4|2099-06-02": "F" });
    expect(SPM.schreibenAbschliessen).toHaveBeenCalled();        // erst gespeichert, dann gesendet
    expect(SPM.planSofortSenden).toHaveBeenCalledWith({ ym: YM, basisVersion: 3, zellen: [{ person: "a2", tag: "2099-05-10", wert: "S" }] });
    expect(SPM.planEntwurfSenden).toHaveBeenCalledWith({ ym: YM, basisVersion: 4, marke: MARKE, zellen: [{ person: "a0", tag: "2099-05-12", wert: "F" }] });
    expect(m.abweichungen).toEqual({ "a3|2099-05-08": "F", "a4|2099-06-02": "F", "a2|2099-05-10": "S" });   // a2 gespiegelt (Sofortweg)
    expect(m.abweichungen["a0|2099-05-12"]).toBeUndefined();     // Entwurf
    expect(m.entwuerfe[YM].marke).toBe(M2);
    /* Info W10: die Meldung spricht von der Runde. */
    expect(k.melde.mock.calls.map((c) => c[0])).toContain("Runde: 1 im Entwurf, 1 sofort wirksam.");   // (Zeile 79 ruft den Rumpf erneut)
  });
  it("W10 L-23: die im Dialog erteilten Bestätigungen gehen mit dem Sofortweg (nur die Zellen dieses Stücks)", async () => {
    const k = kontext(betrieb());
    SPM.planSofortSenden.mockResolvedValue(sofortOk(4));
    SPM.planEntwurfSenden.mockResolvedValue(entwurfOk(M2));
    const best = { indizes: [0, 1, 2, 3], grundArt: "betrieb", grundText: "Engpass", gelesen: true, eintraege: [
      { personId: "a2", datum: "2099-05-10", dienstId: "S", befunde: [{ regel: "ruhezeit", stufe: "achtung" }] },
      { personId: "a0", datum: "2099-05-12", dienstId: "F", befunde: [{ regel: "ruhezeit", stufe: "achtung" }] }] };
    await P(k).rundeUebernehmen("r1", best);
    const rumpf = SPM.planSofortSenden.mock.calls[0][0];
    expect(rumpf.bestaetigungen).toHaveLength(1);
    expect(rumpf.bestaetigungen[0]).toMatchObject({ personId: "a2", datum: "2099-05-10", dienstId: "S", aktion: "selbstplanung", grundArt: "betrieb" });
    expect(SPM.planEntwurfSenden.mock.calls[0][0].bestaetigungen).toBeUndefined();
    /* Koordinator (Entscheidung 3): eine Bestätigung je Befund und Zelle — die Zelle des Sofortwegs steht nicht auch im
       PUT der Runde (Schlüssel Person|Tag|Regel). */
    const imPut = mand(k).bestaetigungen;
    const schluessel = (e) => e.befunde.map((b) => `${e.personId}|${e.datum}|${b.regel}`);
    const alle = [...imPut.flatMap(schluessel), ...rumpf.bestaetigungen.flatMap(schluessel)];
    expect(new Set(alle).size).toBe(alle.length);
    expect(imPut.map((e) => e.personId)).toEqual(["a0"]);
  });
  it("W10 L-25: fällt der Sofortweg (vergangen) auf den PUT zurück, gehen die Bestätigungen dieser Zelle mit ihm — einmal", async () => {
    const eintraege = [{ personId: "a1", datum: "2099-05-09", dienstId: "S" }];   // gestern (Folge F) → Sofortweg; am 10. frei (Ruhezeit)
    const k = kontext(betrieb({ extra: { abweichungen: { "a1|2099-05-10": "-" }, selbstplanung: [{ id: "r1", status: "geschlossen", von: "2099-05-01", bis: "2099-06-30", eintraege }] } }));
    SPM.planSofortSenden.mockResolvedValue({ status: 409, daten: { ok: false, code: "vergangen" } });
    const best = { indizes: [0], grundArt: "betrieb", grundText: "Engpass", gelesen: true, eintraege: [
      { personId: "a1", datum: "2099-05-09", dienstId: "S", befunde: [{ regel: "ruhezeit", stufe: "achtung" }] }] };
    await P(k).rundeUebernehmen("r1", best);
    expect(SPM.planSofortSenden, JSON.stringify(k.melde.mock.calls)).toHaveBeenCalledTimes(1);
    expect(SPM.planSofortSenden.mock.calls[0][0].bestaetigungen).toHaveLength(1);
    expect(mand(k).abweichungen["a1|2099-05-09"]).toBe("S");
    const imPut = mand(k).bestaetigungen;
    expect(imPut).toHaveLength(1);
    expect(imPut[0]).toMatchObject({ personId: "a1", datum: "2099-05-09", dienstId: "S", aktion: "selbstplanung", grundArt: "betrieb" });
  });
  it("W10 M-11: Updater aufgeschoben (wie React) — trotzdem gesendet", async () => {
    const k = kontext(betrieb());
    SPM.aufschieben = true;
    SPM.planSofortSenden.mockResolvedValue(sofortOk(4));
    SPM.planEntwurfSenden.mockResolvedValue(entwurfOk(M2));
    await P(k).rundeUebernehmen("r1", ALLE);
    expect(SPM.planSofortSenden).toHaveBeenCalledTimes(1);
    expect(SPM.planEntwurfSenden).toHaveBeenCalledTimes(1);
    expect(mand(k).selbstplanung[0]).toMatchObject({ status: "uebernommen", uebernommen: 4 });
  });
  it("scheitert das Speichern der Runde: nichts gesendet, Hinweis; die Einträge stehen als nicht gespeichert, neuer Versuch möglich (M-10)", async () => {
    const k = kontext(betrieb());
    SPM.gescheitert = { lage: { art: "netz" } };
    await P(k).rundeUebernehmen("r1", ALLE);
    expect(SPM.planSofortSenden).not.toHaveBeenCalled();
    expect(SPM.planEntwurfSenden).not.toHaveBeenCalled();
    expect(k.melde.mock.calls.at(-1)[0]).toMatch(/Runde ist nicht gespeichert/);
    const r = mand(k).selbstplanung[0];
    expect(r).toMatchObject({ status: "geschlossen", uebernommen: 2, verworfen: 2 });
    expect(r.nichtUebernommen).toEqual([
      { personId: "a0", datum: "2099-05-12", dienstId: "F", grund: "nichtgespeichert" },
      { personId: "a2", datum: "2099-05-10", dienstId: "S", grund: "nichtgespeichert" }]);
  });
  it("W10 M-10: scheitert der Entwurf (befund-sperrt), steht der Eintrag mit Grund an der Runde; Zähler korrigiert, neuer Versuch möglich", async () => {
    const k = kontext(betrieb());
    SPM.planSofortSenden.mockResolvedValue(sofortOk(4));
    SPM.planEntwurfSenden.mockResolvedValue({ status: 409, daten: { ok: false, code: "befund-sperrt", text: "Ruhezeit." } });
    await P(k).rundeUebernehmen("r1", ALLE);
    const r = mand(k).selbstplanung[0];
    expect(r).toMatchObject({ status: "geschlossen", uebernommen: 3, verworfen: 1 });
    expect(r.nichtUebernommen).toEqual([{ personId: "a0", datum: "2099-05-12", dienstId: "F", grund: "nichtgespeichert" }]);
    expect(mand(k).abweichungen["a2|2099-05-10"]).toBe("S");          // der Sofortweg ging durch
    expect(k.melde.mock.calls.at(-1)[0]).toMatch(/^Runde: 1 sofort wirksam\. 1 nicht gespeichert: Eine Regel sperrt: Ruhezeit\./);
    /* Neuer Versuch: der Knopf erscheint bei „geschlossen“ (selbstplanung.jsx). */
    expect(NICHT_UEBERNOMMEN_GRUENDE.nichtgespeichert).toMatch(/erneut/);
  });
  it("W10 M-10: Netzfehler beim Senden — alle nicht bestätigten Einträge an der Runde", async () => {
    const k = kontext(betrieb());
    SPM.planSofortSenden.mockRejectedValue(new Error("netz"));
    await P(k).rundeUebernehmen("r1", ALLE);
    const r = mand(k).selbstplanung[0];
    expect(r).toMatchObject({ status: "geschlossen", uebernommen: 2, verworfen: 2 });
    expect(r.nichtUebernommen.map((e) => e.personId).sort()).toEqual(["a0", "a2"]);
  });
  it("nichts umzuleiten (alles vor gestern bzw. ohne Version): kein Senden", async () => {
    const k = kontext(betrieb({ extra: { selbstplanung: [{ id: "r1", status: "geschlossen", eintraege: [EINTRAEGE[2], EINTRAEGE[3]] }] } }));
    await P(k).rundeUebernehmen("r1", { indizes: [0, 1] });
    expect(SPM.planSofortSenden).not.toHaveBeenCalled();
    expect(SPM.planEntwurfSenden).not.toHaveBeenCalled();
    expect(mand(k).abweichungen).toEqual({ "a3|2099-05-08": "F", "a4|2099-06-02": "F" });
    expect(k.mUpd).toHaveBeenCalledTimes(1);
  });
  it("nicht aktiviert: synchron wie bisher, alle vier in abweichungen", () => {
    const k = kontext(betrieb({ markiert: false }));
    P(k).rundeUebernehmen("r1", ALLE);
    expect(k.mUpd).toHaveBeenCalledTimes(1);
    expect(Object.keys(mand(k).abweichungen).sort()).toEqual(["a0|2099-05-12", "a2|2099-05-10", "a3|2099-05-08", "a4|2099-06-02"]);
    expect(SPM.planEntwurfSenden).not.toHaveBeenCalled();
  });
});

describe("P18-9b-4 Quelltext", () => {
  it("planung.js: rundeUebernehmen geht über rundeUmleiten, der Rumpf leitet nur übernommene Einträge um", () => {
    const s = readFileSync(path.join(WURZEL, "src/app/aktionen/planung.js"), "utf8");
    expect(s).toContain("rundeUebernehmen: (id, best) => rundeUmleiten(k, id, (umleiten) => mUpd((m0) => {");
    const i = s.indexOf("const weg = umleiten ? umleiten(e.personId, e.datum, e.dienstId) : false;");
    expect(i).toBeGreaterThan(s.indexOf("if (!nehmen)"));
    expect(i).toBeGreaterThan(s.indexOf("abwesenheitTagAufheben(m, e.personId, e.datum)"));
    expect(i).toBeLessThan(s.indexOf("neu[`${e.personId}|${e.datum}`] = e.dienstId;"));
  });
});
