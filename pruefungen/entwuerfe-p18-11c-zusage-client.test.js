/* ==========================================================================
   Review W10 M-12 (a) — Client: beantworteEinsatz (plan.js) über POST /api/einsatz-zusagen bzw. /api/einsatz-absagen

   Der PUT war für Beschäftigte wirkungslos (der Server verwarf Status und Abweichung), die Oberfläche meldete trotzdem
   „eingeteilt“. Jetzt: Zusage und Absage immer über den Server, unabhängig vom Schalter (hier ohne Attrappe des
   Schalters: der echte, ausgeschaltete Wert). Erfolg nur auf eine Antwort mit Wirkung; „planung-entscheidet“ ist ein
   Hinweis mit dem Text des Servers; „angebot-unbekannt“ (auch Altangebote ohne Marke): „Bitte die Planung um ein neues
   Angebot“. Nie ein PUT. Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const SPM = { einsatzZusagen: vi.fn(), einsatzAbsagen: vi.fn() };
vi.mock("../src/speicher.js", async (original) => ({ ...(await original()),
  einsatzZusagen: (...a) => SPM.einsatzZusagen(...a), einsatzAbsagen: (...a) => SPM.einsatzAbsagen(...a),
  schreibenAusstehend: () => false, schreibenAbschliessen: async () => {}, ausstehend: () => null }));

const WURZEL = path.join(import.meta.dirname, "..");
let P, SCHALTER;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2099-05-10T10:00:00Z"));
  ({ aktionenPlan: P } = await import("../src/app/aktionen/plan.js"));
  ({ ENTWURFSMODELL_AN: SCHALTER } = await import("../server/lib/entwurfsmodell.mjs"));
});
afterAll(() => { vi.useRealTimers(); });
beforeEach(() => { SPM.einsatzZusagen.mockReset(); SPM.einsatzAbsagen.mockReset(); });

const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const angebot = (id, extra = {}) => ({ id, personId: "a1", typ: "einsatz", status: "offen", erstellt: "", antwort: "",
  von: "2099-05-12", bis: "2099-05-12", dienstId: "F", text: "Einsatzanfrage der Planung", angebotVon: "p1", angebotAm: "2099-05-01T08:00:00.000Z", ...extra });
function betrieb() {
  return { id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }], zyklus: { tage: ["F", "F", "-", "-"] }, anker: "2099-05-01",
    personen: [person("a1"), person("p1", "planer")],
    abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, aenderungen: [], nachrichten: [], einspruenge: [],
    anfragen: [angebot("r1"), angebot("r2", { angebotVon: undefined, angebotAm: undefined })] };
}
const MA = { person: { id: "a1", rolle: "mitarbeiter", bereich: "e1" }, rolle: "mitarbeiter", mandant: {} };
function kontext(m) {
  const k = { ref: { current: { mandanten: [m], session: { mandantId: "m1" } } }, melde: vi.fn(), wer: () => "Va1 Na1", sitz: MA,
    jetzt: () => new Date(),
    mUpd: vi.fn(),
    serverstandNachladen: vi.fn(async (spiegeln) => { k.ref.current = spiegeln(k.ref.current); }) };
  return k;
}
const OK = { status: 200, daten: { ok: true, geschrieben: true, ym: "2099-05", version: 0, aenderungen: 1, mitteilungen: 0 } };

describe("beantworteEinsatz über den Server (M-12 (a))", () => {
  it("der Schalter ist an (seit 17.12.2026) — der Weg über den Server gilt unabhängig vom Schalter (M-12 (a))", () => { expect(SCHALTER).toBe(true); });
  it("Pflicht-Mutation: Zusage → POST einsatz-zusagen, kein PUT, nachladen, Erfolg erst nach der Antwort", async () => {
    const k = kontext(betrieb());
    let antworten;
    SPM.einsatzZusagen.mockReturnValue(new Promise((ok) => { antworten = ok; }));
    const lauf = P(k).beantworteEinsatz("r1", true);
    await Promise.resolve();
    expect(k.melde).not.toHaveBeenCalled();                  // kein Erfolg vor der Antwort
    antworten(OK);
    await lauf;
    expect(SPM.einsatzZusagen).toHaveBeenCalledWith({ anfrage: "r1" });
    expect(SPM.einsatzAbsagen).not.toHaveBeenCalled();
    expect(k.mUpd).not.toHaveBeenCalled();
    expect(k.serverstandNachladen).toHaveBeenCalled();
    expect(k.melde.mock.calls.at(-1)[0]).toBe("Zusage erfasst, du bist eingeteilt.");
  });
  it("Absage → POST einsatz-absagen, kein PUT", async () => {
    const k = kontext(betrieb());
    SPM.einsatzAbsagen.mockResolvedValue({ status: 200, daten: { ok: true, geschrieben: true } });
    await P(k).beantworteEinsatz("r1", false);
    expect(SPM.einsatzAbsagen).toHaveBeenCalledWith({ anfrage: "r1" });
    expect(SPM.einsatzZusagen).not.toHaveBeenCalled();
    expect(k.mUpd).not.toHaveBeenCalled();
    expect(k.melde.mock.calls.at(-1)[0]).toBe("Absage erfasst.");
  });
  it("kein Erfolg ohne Wirkung: 200 ohne geschrieben, ok false", async () => {
    for (const r of [{ status: 200, daten: { ok: true } }, { status: 200, daten: { ok: false } }, { status: 500, daten: {} }]) {
      const k = kontext(betrieb());
      SPM.einsatzZusagen.mockResolvedValueOnce(r);
      await P(k).beantworteEinsatz("r1", true);
      expect(k.melde.mock.calls.at(-1)[0], JSON.stringify(r)).not.toMatch(/eingeteilt/);
    }
  });
  it("Warnung: „Planung muss entscheiden“ als Hinweis (Text des Servers)", async () => {
    const k = kontext(betrieb());
    const text = "Die Regelprüfung meldet einen Hinweis zu diesem Einsatz. Die Planung muss entscheiden — deine Zusage ist noch nicht eingetragen.";
    SPM.einsatzZusagen.mockResolvedValue({ status: 409, daten: { ok: false, code: "planung-entscheidet", text } });
    await P(k).beantworteEinsatz("r1", true);
    expect(k.melde.mock.calls.at(-1)[0]).toBe(text);
    expect(k.mUpd).not.toHaveBeenCalled();
  });
  it("Absagen des Servers: verständliche Meldung; Altangebot ohne Marke → „Bitte die Planung um ein neues Angebot“", async () => {
    for (const [id, code, muster] of [["r2", "angebot-unbekannt", /Bitte die Planung um ein neues Angebot/],
      ["r1", "luecke-geschlossen", /inzwischen besetzt/], ["r1", "befund-sperrt", /Regel sperrt/], ["r1", "vergangen", /vorbei/]]) {
      const k = kontext(betrieb());
      SPM.einsatzZusagen.mockResolvedValueOnce({ status: code === "angebot-unbekannt" ? 404 : 409, daten: { ok: false, code, text: "Ruhezeit." } });
      await P(k).beantworteEinsatz(id, true);
      expect(k.melde.mock.calls.at(-1)[0], code).toMatch(muster);
      expect(k.serverstandNachladen, code).toHaveBeenCalled();
      expect(k.mUpd).not.toHaveBeenCalled();
    }
  });
  it("Netzfehler: nachladen, „Ausgang unklar“; neu anmelden: Hinweis", async () => {
    const k = kontext(betrieb());
    SPM.einsatzZusagen.mockRejectedValueOnce(new Error("netz"));
    await P(k).beantworteEinsatz("r1", true);
    expect(k.serverstandNachladen).toHaveBeenCalled();
    expect(k.melde.mock.calls.at(-1)[0]).toMatch(/Ausgang unklar/);
    SPM.einsatzAbsagen.mockResolvedValueOnce({ status: 401, daten: { neuAnmelden: true, text: "Bitte neu anmelden." } });
    await P(k).beantworteEinsatz("r1", false);
    expect(k.melde.mock.calls.at(-1)[0]).toBe("Bitte neu anmelden.");
  });
  it("Quelltext: plan.js schreibt zu Einsatzanfragen nichts mehr selbst", () => {
    const s = readFileSync(path.join(WURZEL, "src/app/aktionen/plan.js"), "utf8");
    const i = s.indexOf("beantworteEinsatz:");
    const zeile = s.slice(i, s.indexOf("\n", i));
    expect(zeile).toBe("beantworteEinsatz: (id, ja) => einsatzBeantworten(k, id, ja === true),");
  });
});
