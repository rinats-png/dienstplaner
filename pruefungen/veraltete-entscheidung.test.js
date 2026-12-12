/* ==========================================================================
   Zwischen Anfrage und Entscheidung hat sich der Plan geändert: Tausch,
   Vergabe, Antrag, Urlaubswunsch, Selbstplanung, Einsatzzusage.
   Nichts wird still überschrieben, nichts verschwindet. Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { tauschVeraltet, zuteilungVeraltet, vergabeVeraltet, genehmigungVeraltet } from "../src/lib/veraltet.js";
import { aktionenAssistenz } from "../src/app/aktionen/assistenz.js";
import { aktionenAusschreibung } from "../src/app/aktionen/ausschreibung.js";
import { aktionenPlanung } from "../src/app/aktionen/planung.js";

beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2099-05-10T10:00:00Z")); });
afterAll(() => { vi.useRealTimers(); });

const TAG = "2099-05-14";
const person = (id, mehr = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle: "mitarbeiter", bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...mehr });
const gesuch = (mehr = {}) => ({ id: "t", typ: "tausch", personId: "a", von: TAG, bis: TAG, status: "offen",
  dienstId: "F", partnerId: null, interessenten: ["b"], ...mehr });
/* a hat am TAG Früh, b Spät, c frei. */
const betrieb = (mehr = {}) => ({ id: "m1", einheiten: [{ id: "e1", name: "WB" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "14:00", ende: "22:00" }],
  zyklus: { tage: ["-"] }, anker: "2099-05-01", personen: [person("a"), person("b"), person("c")],
  abweichungen: { [`a|${TAG}`]: "F", [`b|${TAG}`]: "S" }, abwesenheiten: [], erfassung: {}, einstempeln: {},
  aenderungen: [], nachrichten: [], bestaetigungen: [], freigaben: {}, einstellungen: {},
  anfragen: [gesuch()], ausschreibungen: [{ id: "as", datum: TAG, dienstId: "F", status: "offen", bewerbungen: [{ personId: "c" }] }],
  ...mehr });
function kontext(m) {
  const k = { stand: m, melde: vi.fn(), wer: () => "Planung", sitz: { person: { id: "p", rolle: "planer" }, rolle: "planer" },
    ref: { current: { mandanten: [m], session: { mandantId: "m1" } } },
    mUpd: (fn) => { k.stand = fn(k.stand); } };
  return k;
}
const krank = (pid) => ({ id: "k", personId: pid, art: "krank", von: TAG, bis: TAG });

describe("Tausch", () => {
  const faelle = [
    ["entschieden", { anfragen: [gesuch({ status: "abgelehnt" })] }, /inzwischen entschieden/],
    ["Meldung zurückgenommen", { anfragen: [gesuch({ interessenten: [] })] }, /zurückgenommen/],
    ["Dienst gestrichen", { abweichungen: { [`b|${TAG}`]: "S" } }, /keinen Dienst mehr/],
    ["Dienst verschoben", { abweichungen: { [`a|${TAG}`]: "S" } }, /wurde seit dem Gesuch geändert/],
    ["Partner abwesend", { abwesenheiten: [krank("b")] }, /abwesend/],
    ["Partner ausgeschieden", { personen: [person("a"), person("b", { austritt: "2099-05-12" })] }, /nicht beschäftigt/],
    ["inzwischen derselbe Dienst", { abweichungen: { [`a|${TAG}`]: "F", [`b|${TAG}`]: "F" } }, /denselben Dienst/],
    ["Tag vorbei", { anfragen: [gesuch({ von: "2099-05-01" })] }, /vorbei/],
  ];
  it.each(faelle)("%s: Plan bleibt, Grund wird gemeldet", (_n, mehr, grund) => {
    const m = betrieb(mehr), k = kontext(m);
    aktionenAssistenz(k).tauschZuteilen("t", "b", null);
    expect(k.stand).toBe(m);
    expect(k.melde.mock.calls[0][0]).toMatch(grund);
  });
  it("unverändert: beide Dienste werden getauscht", () => {
    const k = kontext(betrieb());
    aktionenAssistenz(k).tauschZuteilen("t", "b", null);
    expect(k.stand.abweichungen).toEqual({ [`a|${TAG}`]: "S", [`b|${TAG}`]: "F" });
  });
  it("Abwesenheit ausdrücklich aufgehoben: getauscht, die Abwesenheit ist weg", () => {
    const k = kontext(betrieb({ abwesenheiten: [krank("b")] }));
    aktionenAssistenz(k).tauschZuteilen("t", "b", { abwesenheitAufheben: true, eintraege: [] });
    expect(k.stand.abwesenheiten).toEqual([]);
    expect(k.stand.abweichungen).toEqual({ [`a|${TAG}`]: "S", [`b|${TAG}`]: "F" });
  });
});

describe("Vergabe", () => {
  const as = (mehr) => [{ ...betrieb().ausschreibungen[0], ...mehr }];
  const faelle = [
    ["schon vergeben", { ausschreibungen: as({ status: "vergeben", vergebenAn: "b" }) }, /inzwischen vergeben/],
    ["zurückgezogen", { ausschreibungen: as({ status: "zurueckgezogen" }) }, /zurückgezogen/],
    ["anderweitig eingeteilt", { abweichungen: { [`c|${TAG}`]: "S" } }, /für Spät eingeteilt/],
    ["ausgeschieden", { personen: [person("c", { austritt: "2099-05-12" })] }, /nicht beschäftigt/],
    ["Bewerbung zurückgezogen", { ausschreibungen: as({ bewerbungen: [] }) }, /zurückgezogen/],
    ["Dienstart entfernt", { ausschreibungen: as({ dienstId: "X" }) }, /nicht mehr/],
  ];
  it.each(faelle)("%s: nichts wird überschrieben", (_n, mehr, grund) => {
    const m = betrieb(mehr), k = kontext(m);
    aktionenAusschreibung(k).vergibSchicht("as", "c", null);
    expect(k.stand).toBe(m);
    expect(k.melde.mock.calls[0][0]).toMatch(grund);
  });
  it("unverändert: eingeteilt", () => {
    const k = kontext(betrieb());
    aktionenAusschreibung(k).vergibSchicht("as", "c", null);
    expect(k.stand.abweichungen[`c|${TAG}`]).toBe("F");
    expect(vergabeVeraltet(k.stand, "as", "c")).toMatch(/inzwischen vergeben/);
  });
});

describe("Anträge, Urlaubswunsch, Selbstplanung", () => {
  it("Genehmigen: Tausch ohne Partner, Einsatzanfrage, ausgeschieden", () => {
    const m = betrieb({ personen: [person("a", { austritt: "2099-05-01" })] });
    expect(genehmigungVeraltet(betrieb(), gesuch())).toMatch(/kein Tauschpartner/);
    expect(genehmigungVeraltet(betrieb(), gesuch({ partnerId: "b" }))).toBeNull();
    expect(genehmigungVeraltet(betrieb(), { typ: "einsatz", personId: "a" })).toMatch(/angefragte Person/);
    expect(genehmigungVeraltet(m, { typ: "abwesenheit", personId: "a", von: TAG, bis: TAG })).toMatch(/nicht beschäftigt/);
    expect(tauschVeraltet(betrieb(), undefined, "b")).toMatch(/nicht mehr/);
    expect(zuteilungVeraltet(betrieb(), "t", "b")).toBeNull();
  });
  it("ein entschiedener Urlaubswunsch trägt nicht zweimal ein", () => {
    const m = betrieb({ urlaubsrunde: { wuensche: [{ id: "w", personId: "a", von: TAG, bis: TAG, status: "genehmigt" }] } });
    const k = kontext(m), a = aktionenAssistenz(k);
    a.wunschEntscheiden("w", true);
    a.wunschEntscheiden("weg", true);
    expect(k.stand).toBe(m);
  });
  it("Selbstplanung: ein inzwischen vergebener Dienst bleibt, die Runde sagt warum", () => {
    const m = betrieb({ selbstplanung: [{ id: "r", status: "geschlossen", eintraege: [{ personId: "b", datum: TAG, dienstId: "F" }] }] });
    const k = kontext(m);
    aktionenPlanung(k).rundeUebernehmen("r");
    expect(k.stand.abweichungen[`b|${TAG}`]).toBe("S");
    expect(k.stand.selbstplanung[0].nichtUebernommen[0].grund).toBe("belegt");
    const vorher = k.stand;
    aktionenPlanung(k).rundeUebernehmen("r");
    expect(k.stand).toBe(vorher);
  });
});
