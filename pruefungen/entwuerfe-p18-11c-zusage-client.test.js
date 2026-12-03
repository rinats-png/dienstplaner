/* ==========================================================================
   P18 Entscheidung 4 — Client: beantworteEinsatz (plan.js) über POST /api/einsatz-zusagen, dunkel

   Im aktivierten Betrieb sagt eine Person ein markiertes Angebot der Planung (angebotVon/angebotAm, Review W10 H-3) über
   den neuen Weg zu — kein PUT. Danach Stand nachladen und eine Meldung; „planung-entscheidet“ erscheint als Hinweis
   (Text des Servers), nicht als Fehler. Absagen, Angebote ohne Marke und der nicht aktivierte Betrieb: der bisherige Weg.
   Schalter per Modul-Attrappe; der dunkle Fall steht in entwuerfe-p18-9a (ohne Attrappe). Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";

const SPM = { einsatzZusagen: vi.fn() };
vi.mock("../src/speicher.js", async (original) => ({ ...(await original()),
  einsatzZusagen: (...a) => SPM.einsatzZusagen(...a),
  schreibenAusstehend: () => false, schreibenAbschliessen: async () => {}, ausstehend: () => null }));
vi.mock("../server/lib/entwurfsmodell.mjs", async (original) => ({ ...(await original()), ENTWURFSMODELL_AN: true }));

let P, E;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2099-05-10T10:00:00Z"));
  ({ aktionenPlan: P } = await import("../src/app/aktionen/plan.js"));
  E = await import("../src/lib/entwurfsweg.js");
});
afterAll(() => { vi.useRealTimers(); });
beforeEach(() => { SPM.einsatzZusagen.mockReset(); });

const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const MARKE = { angebotVon: "p1", angebotAm: "2099-05-01T08:00:00.000Z" };
const angebot = (id, extra = {}) => ({ id, personId: "a1", typ: "einsatz", status: "offen", erstellt: "", antwort: "",
  von: "2099-05-12", bis: "2099-05-12", dienstId: "F", text: "Einsatzanfrage der Planung", ...MARKE, ...extra });
function betrieb({ markiert = true, extra = {} } = {}) {
  return { id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }], zyklus: { tage: ["F", "F", "-", "-"] }, anker: "2099-05-01",
    personen: [person("a1"), person("a2"), person("p1", "planer")],
    abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, aenderungen: [], nachrichten: [], einspruenge: [],
    anfragen: [angebot("r1"), angebot("r2", { angebotVon: undefined, angebotAm: undefined })],
    freigaben: { "2099-05": { stand: 3, zeit: "2099-05-01T08:00:00.000Z", durch: null } },
    einstellungen: markiert ? { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "p1" } } : {},
    ...extra };
}
const MA = { person: { id: "a1", rolle: "mitarbeiter", bereich: "e1" }, rolle: "mitarbeiter", mandant: {} };
function kontext(m) {
  const k = { ref: { current: { mandanten: [m], session: { mandantId: "m1" } } }, melde: vi.fn(), wer: () => "Va1 Na1", sitz: MA,
    jetzt: () => new Date(),
    mUpd: vi.fn((fn) => { const s = k.ref.current; k.ref.current = { ...s, mandanten: s.mandanten.map((x) => (x.id === "m1" ? fn(x) : x)) }; }),
    serverstandNachladen: vi.fn(async (spiegeln) => { k.ref.current = spiegeln(k.ref.current); }) };
  return k;
}
const mand = (k) => k.ref.current.mandanten[0];
async function fertig() { for (let i = 0; i < 20; i++) await new Promise((ok) => setTimeout(ok, 0)); }

describe("beantworteEinsatz über einsatz-zusagen", () => {
  it("Pflicht-Mutation: Zusage eines markierten Angebots geht über den neuen Weg — kein PUT, nachladen, Meldung", async () => {
    const k = kontext(betrieb());
    SPM.einsatzZusagen.mockResolvedValue({ status: 200, daten: { ok: true, geschrieben: true, ym: "2099-05", version: 4, aenderungen: 1, mitteilungen: 1 } });
    P(k).beantworteEinsatz("r1", true);
    await fertig();
    expect(SPM.einsatzZusagen).toHaveBeenCalledWith({ anfrage: "r1" });
    expect(k.mUpd).not.toHaveBeenCalled();
    expect(k.serverstandNachladen).toHaveBeenCalled();
    expect(k.melde.mock.calls.at(-1)[0]).toBe("Zusage erfasst, du bist eingeteilt.");
  });
  it("Warnung: „Planung muss entscheiden“ als Hinweis (Text des Servers), kein PUT", async () => {
    const k = kontext(betrieb());
    const text = "Die Regelprüfung meldet einen Hinweis zu diesem Einsatz. Die Planung muss entscheiden — deine Zusage ist noch nicht eingetragen.";
    SPM.einsatzZusagen.mockResolvedValue({ status: 409, daten: { ok: false, code: "planung-entscheidet", text } });
    P(k).beantworteEinsatz("r1", true);
    await fertig();
    expect(k.melde.mock.calls.at(-1)[0]).toBe(text);
    expect(k.mUpd).not.toHaveBeenCalled();
  });
  it("Absagen der Server: verständliche Meldung", async () => {
    for (const [code, muster] of [["luecke-geschlossen", /inzwischen besetzt/], ["angebot-unbekannt", /gilt nicht mehr/],
      ["befund-sperrt", /Regel sperrt/], ["vergangen", /vorbei/]]) {
      const k = kontext(betrieb());
      SPM.einsatzZusagen.mockResolvedValueOnce({ status: 409, daten: { ok: false, code, text: "Ruhezeit." } });
      P(k).beantworteEinsatz("r1", true);
      await fertig();
      expect(k.melde.mock.calls.at(-1)[0], code).toMatch(muster);
      expect(k.mUpd).not.toHaveBeenCalled();
    }
  });
  it("Netzfehler: nachladen, „Ausgang unklar“; neu anmelden: Hinweis", async () => {
    const k = kontext(betrieb());
    SPM.einsatzZusagen.mockRejectedValueOnce(new Error("netz"));
    P(k).beantworteEinsatz("r1", true);
    await fertig();
    expect(k.serverstandNachladen).toHaveBeenCalled();
    expect(k.melde.mock.calls.at(-1)[0]).toMatch(/Ausgang unklar/);
    SPM.einsatzZusagen.mockResolvedValueOnce({ status: 401, daten: { neuAnmelden: true, text: "Bitte neu anmelden." } });
    P(k).beantworteEinsatz("r1", true);
    await fertig();
    expect(k.melde.mock.calls.at(-1)[0]).toBe("Bitte neu anmelden.");
  });
  it("keine-version: der bisherige Weg", async () => {
    const k = kontext(betrieb());
    SPM.einsatzZusagen.mockResolvedValue({ status: 409, daten: { ok: false, code: "keine-version" } });
    P(k).beantworteEinsatz("r1", true);
    await fertig();
    expect(k.mUpd).toHaveBeenCalledTimes(1);
  });
  it("bisheriger Weg (synchron, nichts gesendet): Absage, Angebot ohne Marke, Betrieb nicht aktiviert, unbekannte Kennung", () => {
    const faelle = [[betrieb(), "r1", false], [betrieb(), "r2", true], [betrieb({ markiert: false }), "r1", true], [betrieb(), "rx", true]];
    for (const [m, id, ja] of faelle) {
      const k = kontext(m);
      expect(P(k).beantworteEinsatz(id, ja), `${id} ${ja}`).toBeUndefined();
      expect(k.mUpd, `${id} ${ja}`).toHaveBeenCalledTimes(1);
    }
    expect(SPM.einsatzZusagen).not.toHaveBeenCalled();
  });
  it("einsatzZusagen ohne Schalter: bisheriger Weg, ohne den Stand zu lesen", () => {
    const unberuehrt = { get ref() { throw new Error("gelesen"); } };
    for (const an of [false, null, "true", 1]) expect(E.einsatzZusagen(unberuehrt, "r1", () => "klassisch", an)).toBe("klassisch");
  });
});
