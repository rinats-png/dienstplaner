/* ==========================================================================
   Zwischen Anfrage und Entscheidung hat sich der Plan geändert: Tausch,
   Vergabe, Antrag, Urlaubswunsch, Selbstplanung, Einsatzzusage.
   Nichts wird still überschrieben, nichts verschwindet. Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { tauschVeraltet, zuteilungVeraltet, vergabeVeraltet, genehmigungVeraltet, abwesenheitHinweis, eintragHinweis } from "../src/lib/veraltet.js";
import { aktionenPlan } from "../src/app/aktionen/plan.js";
import { aktionenAssistenz } from "../src/app/aktionen/assistenz.js";
import { aktionenAusschreibung } from "../src/app/aktionen/ausschreibung.js";
import { aktionenPlanung } from "../src/app/aktionen/planung.js";
import { aktionenBegleitung } from "../src/app/aktionen/begleitung.js";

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
    expect(k.stand.aenderungen.map((x) => [x.personId, x.datum, x.von, x.nach])).toEqual([["a", TAG, "F", "S"], ["b", TAG, "S", "F"]]);
    expect(k.stand.anfragen[0]).toMatchObject({
      status: "genehmigt",
      partnerId: "b",
      entschieden: new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" }),
      durch: "Planung",
    });
  });
  it("Auditfelder: durch nutzt Vor- und Nachname aus sitz.person wie plan.js", () => {
    const m = betrieb(), k = kontext(m);
    k.sitz = { person: { id: "p", vorname: "Paula", nachname: "Plan", rolle: "planer" }, rolle: "planer" };
    aktionenAssistenz(k).tauschZuteilen("t", "b", null);
    expect(k.stand.anfragen[0]).toMatchObject({
      status: "genehmigt",
      entschieden: new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" }),
      durch: "Paula Plan",
    });
  });
  it("Abwesenheit ausdrücklich aufgehoben: getauscht, die Abwesenheit ist weg", () => {
    const k = kontext(betrieb({ abwesenheiten: [krank("b")] }));
    aktionenAssistenz(k).tauschZuteilen("t", "b", { abwesenheitAufheben: true, eintraege: [] });
    expect(k.stand.abwesenheiten).toEqual([]);
    expect(k.stand.abweichungen).toEqual({ [`a|${TAG}`]: "S", [`b|${TAG}`]: "F" });
  });
  it("defensiv: verschwindet das Gesuch vor dem Schreiben, wird m0 unverändert zurückgegeben (Abwesenheit bleibt)", () => {
    const anfragen = [gesuch()];
    const originalFind = Array.prototype.find;
    let inUpd = false, updAufrufe = 0;
    Object.defineProperty(anfragen, "find", {
      value(...args) {
        if (!inUpd) return originalFind.apply(this, args);
        updAufrufe += 1;
        return updAufrufe <= 2 ? originalFind.apply(this, args) : undefined;
      },
    });
    const m = betrieb({ anfragen, abwesenheiten: [krank("b")] }), k = kontext(m);
    k.mUpd = (fn) => { inUpd = true; try { k.stand = fn(k.stand); } finally { inUpd = false; } };
    aktionenAssistenz(k).tauschZuteilen("t", "b", { abwesenheitAufheben: true, eintraege: [] });
    expect(updAufrufe).toBe(3);
    expect(k.stand).toBe(m);
    expect(k.stand.abwesenheiten).toEqual([krank("b")]);
    expect(k.melde).not.toHaveBeenCalled();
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

describe("Hinweis mit bewusster Bestätigung", () => {
  const fenster = (antwort) => { const confirm = vi.fn(() => antwort); vi.stubGlobal("window", { confirm }); return confirm; };
  afterEach(() => { vi.unstubAllGlobals(); });
  /* Bedarf 1 je Früh, a ist schon eingeteilt: Die Ausschreibung ist anderweitig gedeckt. */
  const gedeckt = () => betrieb({ dienstarten: betrieb().dienstarten.map((d) => ({ ...d, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } })) });

  it("Überbesetzen: ohne Bestätigung bleibt alles, mit Bestätigung wird eingeteilt", () => {
    const m = gedeckt(), k = kontext(m);
    const nein = fenster(false);
    aktionenAusschreibung(k).vergibSchicht("as", "c", null);
    expect(nein.mock.calls[0][0]).toMatch(/bereits besetzt \(1 von 1\)/);
    expect(k.stand).toBe(m);
    fenster(true);
    aktionenAusschreibung(k).vergibSchicht("as", "c", null);
    expect(k.stand.abweichungen[`c|${TAG}`]).toBe("F");
  });
  it("noch offener Bedarf: keine Rückfrage", () => {
    const k = kontext({ ...gedeckt(), abweichungen: {} }), frage = fenster(false);
    aktionenAusschreibung(k).vergibSchicht("as", "c", null);
    expect(frage).not.toHaveBeenCalled();
    expect(k.stand.abweichungen[`c|${TAG}`]).toBe("F");
  });

  const antrag = { id: "u", typ: "abwesenheit", art: "urlaub", personId: "c", von: TAG, bis: TAG, status: "offen" };
  const genehmige = (m) => { const k = kontext(m); aktionenPlan(k).entscheideAntrag("u", true); return k; };
  const faelle = [
    ["Urlaub über Krank", { abwesenheiten: [krank("c")] }, /schon abwesend: Krank/],
    ["abgeschlossener Monat", { monatsabschluss: { "2099-05": { abgeschlossen: true } } }, /Abgeschlossen ist Mai 2099/],
  ];
  it.each(faelle)("Antrag, %s: abgelehnte Rückfrage lässt ihn offen", (_n, mehr, grund) => {
    const m = betrieb({ anfragen: [antrag], ...mehr }), frage = fenster(false);
    const k = genehmige(m);
    expect(frage.mock.calls[0][0]).toMatch(grund);
    expect(k.stand).toBe(m);
    expect(k.melde.mock.calls[0][0]).toMatch(/bleibt offen/);
  });
  it("Krank über Urlaub ist der Regelfall: kein Hinweis", () => {
    const m = betrieb({ abwesenheiten: [{ ...krank("c"), art: "urlaub" }] });
    expect(abwesenheitHinweis(m, { ...antrag, art: "krank" })).toBeNull();
    expect(abwesenheitHinweis(betrieb(), antrag)).toBeNull();
  });
  it("Urlaubswunsch über Krank: nur mit Bestätigung eingetragen", () => {
    const m = betrieb({ abwesenheiten: [krank("c")],
      urlaubsrunde: { wuensche: [{ id: "w", personId: "c", von: TAG, bis: TAG, status: "offen" }] } });
    const k = kontext(m);
    fenster(false);
    aktionenAssistenz(k).wunschEntscheiden("w", true);
    expect(k.stand).toBe(m);
    fenster(true);
    aktionenAssistenz(k).wunschEntscheiden("w", true);
    expect(k.stand.abwesenheiten).toHaveLength(2);
  });
  it("SI-10: Urlaubswunsch mit überlappender Einteilung geht über erstFragen und mitFreigabeSchreiben", () => {
    const m = betrieb({ urlaubsrunde: { wuensche: [{ id: "w-e", personId: "a", von: TAG, bis: TAG, status: "offen" }] } });
    const k = kontext(m);
    const fragen = [];
    k.setEinteilungsfragen = (fn) => {
      const next = fn(fragen);
      fragen.splice(0, fragen.length, ...next);
    };
    aktionenAssistenz(k).wunschEntscheiden("w-e", true);
    expect(fragen).toHaveLength(1);
    expect(fragen[0]).toMatchObject({ wunschId: "w-e", pid: "a", art: "urlaub", von: TAG, bis: TAG });
    expect(k.stand).toBe(m);
    aktionenAssistenz(k).wunschEntscheiden("w-e", true, { freigeben: fragen[0].zellen });
    expect(k.stand.urlaubsrunde.wuensche[0].status).toBe("genehmigt");
    expect(k.stand.abweichungen[`a|${TAG}`]).toBeUndefined();
    expect(k.stand.abwesenheiten).toHaveLength(1);
  });
});

describe("Direkt- und Sammeleintrag über bestehende Abwesenheit", () => {
  const fenster = (antwort) => { const confirm = vi.fn(() => antwort); vi.stubGlobal("window", { confirm }); return confirm; };
  afterEach(() => { vi.unstubAllGlobals(); });
  const wege = [
    ["Direkteintrag", (k, art) => aktionenPlan(k).neueAbwesenheit("c", art, TAG, TAG)],
    ["Sammeleintrag", (k, art) => aktionenBegleitung(k).mehrfachAbwesenheit(["a", "c"], TAG, TAG, art)],
  ];
  /* ohne Einteilung am TAG, damit die Rückfrage zu den Diensten nicht dazwischenkommt */
  const frei = (mehr) => betrieb({ abweichungen: {}, ...mehr });

  it.each(wege)("%s: erst bestätigen, dann bleiben beide Einträge", (_n, trage) => {
    const m = frei({ abwesenheiten: [krank("c")] }), k = kontext(m);
    const nein = fenster(false);
    trage(k, "urlaub");
    expect(nein.mock.calls[0][0]).toMatch(/Vc Nc ist in diesem Zeitraum schon abwesend: Krank[\s\S]*Trotzdem eintragen\?/);
    expect(nein.mock.calls[0][0]).not.toMatch(/Va Na/);
    expect(k.stand).toBe(m);
    fenster(true);
    trage(k, "urlaub");
    expect(k.stand.abwesenheiten.filter((a) => a.personId === "c")).toHaveLength(2);
  });
  it.each(wege)("%s: Krank über Urlaub und freier Zeitraum ohne Rückfrage", (_n, trage) => {
    const frage = fenster(false);
    for (const [abwesenheiten, art] of [[[{ ...krank("c"), art: "urlaub" }], "krank"], [[], "urlaub"]]) {
      const k = kontext(frei({ abwesenheiten }));
      trage(k, art);
      expect(k.stand.abwesenheiten.length).toBeGreaterThan(abwesenheiten.length);
    }
    expect(frage).not.toHaveBeenCalled();
  });
  it("viele Betroffene: acht Namen, der Rest gezählt", () => {
    const ids = Array.from({ length: 11 }, (_, i) => `p${i}`);
    const m = frei({ personen: ids.map((id) => person(id)), abwesenheiten: ids.map((id) => krank(id)) });
    const text = eintragHinweis(m, ids, "urlaub", TAG, TAG);
    expect(text.match(/schon abwesend/g)).toHaveLength(8);
    expect(text).toMatch(/und 3 weitere/);
  });
});
