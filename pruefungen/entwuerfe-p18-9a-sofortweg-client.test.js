/* ==========================================================================
   P18-9a — Client: Tausch und Vergabe über den Sofortweg (P18-8a/8b), dunkel
   --------------------------------------------------------------------------
   Im aktivierten Betrieb (Marke) gehen Tausch (Tauschbörse) und Vergabe (offene Schicht) für heute und künftige Tage eines
   Monats mit Version über POST /api/plan-sofort; der Rest (Status, Protokoll, Antwort an die anderen) danach wie bisher.
   Bei ENTWURFSMODELL_AN = false (Notaus; die Konstante steht seit 17.12.2026 auf true, der Notaus wird hier per vi.doMock geprüft) läuft der
   bisherige Weg unverändert (klassisch, synchron).
   Dazu die Inventur der Schreiber von `abweichungen` in der Oberfläche (P18-9: neue Schreiber fallen auf).
   Feste Uhr (Date gefälscht). Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

/* Speichern (L-8): `offen` setzt jedes mUpd, schreibenAbschliessen schreibt (oder scheitert mit `gescheitert`). */
const SPM = { planSofortSenden: vi.fn(), offen: false, gescheitert: null,
  schreibenAbschliessen: vi.fn(async () => { if (!SPM.gescheitert) SPM.offen = false; }) };
vi.mock("../src/speicher.js", async (original) => ({ ...(await original()), planSofortSenden: (...a) => SPM.planSofortSenden(...a),
  schreibenAusstehend: () => SPM.offen, schreibenAbschliessen: (...a) => SPM.schreibenAbschliessen(...a), ausstehend: () => SPM.gescheitert }));

const WURZEL = path.join(import.meta.dirname, "..");
const YM = "2099-05";
const HEUTE = "2099-05-10";
let W, A, S;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2099-05-10T10:00:00Z"));
  W = await import("../src/lib/sofortweg.js");
  ({ aktionenAssistenz: A } = await import("../src/app/aktionen/assistenz.js"));
  ({ aktionenAusschreibung: S } = await import("../src/app/aktionen/ausschreibung.js"));
});
afterAll(() => { vi.useRealTimers(); });
beforeEach(() => { SPM.planSofortSenden.mockReset(); SPM.schreibenAbschliessen.mockClear(); SPM.offen = false; SPM.gescheitert = null; });

const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
/* Folge F F frei frei ab 2099-05-01: 13. F, 14. F, 15./16. frei. b1 hat am 14. Spät (Abweichung). Ohne Ruhezeitkonflikt. */
function betrieb({ markiert = true, stand = 3, extra = {} } = {}) {
  return { id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "14:00", ende: "22:00" }],
    zyklus: { tage: ["F", "F", "-", "-"] }, anker: "2099-05-01",
    personen: [person("a1"), person("b1"), person("c1"), person("p1", "planer")],
    abweichungen: { "b1|2099-05-14": "S" }, abwesenheiten: [], erfassung: {}, einstempeln: {}, aenderungen: [], nachrichten: [], bestaetigungen: [],
    freigaben: stand ? { [YM]: { stand, zeit: "2099-05-01T08:00:00.000Z", durch: null } } : {},
    einstellungen: markiert ? { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "p1" } } : {},
    anfragen: [{ id: "t1", personId: "a1", art: "tausch", von: "2099-05-14", bis: "2099-05-14", status: "offen", interessenten: ["b1"] },
      { id: "t0", personId: "a1", art: "tausch", von: "2099-05-08", bis: "2099-05-08", status: "offen", interessenten: ["b1"] }],
    ausschreibungen: [{ id: "as1", datum: "2099-05-16", dienstId: "F", status: "offen", bewerbungen: [{ personId: "b1" }, { personId: "c1" }] }],
    ...extra };
}
function kontext(m) {
  const k = { ref: { current: { mandanten: [m], session: { mandantId: "m1" } } }, melde: vi.fn(), wer: () => "Vp1 Np1",
    sitz: { person: { id: "p1", rolle: "planer", bereich: "ALLE" }, rolle: "planer", mandant: {} },
    mUpd: vi.fn((fn) => { SPM.offen = true; const s = k.ref.current; k.ref.current = { ...s, mandanten: s.mandanten.map((x) => (x.id === "m1" ? fn(x) : x)) }; }),
    serverstandNachladen: vi.fn(async (spiegeln) => { k.ref.current = spiegeln(k.ref.current); }) };
  return k;
}
const mand = (k) => k.ref.current.mandanten[0];
const ok = (mehr = {}) => ({ status: 200, daten: { ok: true, geschrieben: true, ym: YM, version: 4, aenderungen: 2, betroffene: 2, mitteilungen: 2, ...mehr } });

describe("P18-9a sofortwegFuer (rein)", () => {
  const J = new Date("2099-05-10T10:00:00Z");   // 12:00 Berlin
  const z = (tag, person = "a1", wert = "S") => ({ person, tag, wert });
  it("nur mit Schalter, Marke, Version (gespiegelt in freigaben) und Tagen ab heute im selben Monat", () => {
    const m = betrieb();
    expect(W.sofortwegFuer(m, [z("2099-05-13")], J, true)).toEqual({ ym: YM, basisVersion: 3 });
    expect(W.sofortwegFuer(m, [z(HEUTE)], J, true)).toEqual({ ym: YM, basisVersion: 3 });            // heute: Sofortweg (8b)
    expect(W.sofortwegFuer(m, [z("2099-05-09")], J, true)).toEqual({ ym: YM, basisVersion: 3 });   // gestern: erst der Server (9a-1)
    expect(W.sofortwegFuer(m, [z("2099-05-08")], J, true)).toBeNull();                               // vorgestern: PUT
    expect(W.sofortwegFuer(m, [z("2099-05-13")], J, false)).toBeNull();
    expect(W.sofortwegFuer(m, [z("2099-05-13")], J)).toEqual({ ym: YM, basisVersion: 3 });          // ohne Parameter gilt die Konstante (seit 17.12.2026 true)
    expect(W.sofortwegFuer(betrieb({ markiert: false }), [z("2099-05-13")], J, true)).toBeNull();
    expect(W.sofortwegFuer(betrieb({ stand: 0 }), [z("2099-05-13")], J, true)).toBeNull();
    expect(W.sofortwegFuer(m, [z("2099-05-13"), z("2099-06-01")], J, true)).toBeNull();
    expect(W.sofortwegFuer(m, [], J, true)).toBeNull();
  });
  it("M-3: die laufende Nacht von gestern zählt wie heute (genaue Dienstzeit)", () => {
    const m = betrieb({ extra: { dienstarten: [...betrieb().dienstarten, { id: "N", name: "Nacht", start: "22:00", ende: "06:00" }],
      abweichungen: { "a1|2099-05-09": "N" } } });
    const um0230 = new Date("2099-05-10T00:30:00Z");
    expect(W.sofortwegFuer(m, [z("2099-05-09", "a1", "-"), z("2099-05-09", "b1", "N")], um0230, true)).toEqual({ ym: YM, basisVersion: 3 });
    /* Die Oberfläche kennt die Version nicht (Serverfeld). Review 9a-1: für gestern immer zuerst der Sofortweg — der Server
       entscheidet genau und antwortet nach Dienstende „vergangen“, dann der PUT. Sonst bliebe ein Dienst wie 20–14 nach
       12:00 auf beiden Wegen gesperrt. */
    expect(W.sofortwegFuer(m, [z("2099-05-09", "a1", "-")], new Date("2099-05-10T04:30:00Z"), true)).toEqual({ ym: YM, basisVersion: 3 });
    expect(W.sofortwegFuer(m, [z("2099-05-09", "a1", "-")], new Date("2099-05-10T10:30:00Z"), true)).toEqual({ ym: YM, basisVersion: 3 });   // 12:30
    expect(W.sofortwegFuer(m, [z("2099-05-09", "c1", "F")], new Date("2099-05-10T20:30:00Z"), true)).toEqual({ ym: YM, basisVersion: 3 });   // 22:30, Früh
    expect(W.sofortwegFuer(m, [z("2099-05-08", "a1", "N")], um0230, true)).toBeNull();                       // vorgestern: PUT
    expect(W.sofortwegFuer(m, [z("2099-05-09", "a1", "N"), z("2099-05-08", "a1", "-")], um0230, true)).toBeNull();
  });
  it("9a-1: 20–14 von gestern um 13:00 — der Server sagt „vergangen“ (Dienst vorbei), dann der PUT", async () => {
    const m = betrieb({ extra: { dienstarten: [...betrieb().dienstarten, { id: "L", name: "Lang", start: "20:00", ende: "14:00" }],
      zyklus: { tage: ["-"] }, abweichungen: { "a1|2099-05-09": "L" },
      ausschreibungen: [{ id: "as0", datum: "2099-05-09", dienstId: "L", status: "offen", bewerbungen: [{ personId: "c1" }] }] } });
    const k = kontext(m);
    SPM.planSofortSenden.mockResolvedValue({ status: 409, daten: { ok: false, code: "vergangen" } });
    const klassisch = vi.fn();
    vi.setSystemTime(new Date("2099-05-10T11:00:00Z"));   // 13:00 Berlin
    try {
      await W.sofortOderKlassisch(k, "vergabe", { asId: "as0", personId: "c1", best: null }, klassisch, true);
    } finally { vi.setSystemTime(new Date("2099-05-10T10:00:00Z")); }
    expect(SPM.planSofortSenden).toHaveBeenCalledTimes(1);
    expect(klassisch).toHaveBeenCalledTimes(1);
  });
});

describe("P18-9a Tausch über den Sofortweg", () => {
  it("Pflicht-Mutation: sendet beide Zellen an plan-sofort, lädt nach (Spiegel setzt die Zellen), danach nur Status und Antwort", async () => {
    const k = kontext(betrieb());
    SPM.planSofortSenden.mockResolvedValue(ok());
    const klassisch = vi.fn();
    await W.sofortOderKlassisch(k, "tausch", { id: "t1", interessentId: "b1", best: null }, klassisch, true);
    expect(klassisch).not.toHaveBeenCalled();
    /* 14.: a1 Früh (F), b1 Spät (S) → getauscht. */
    expect(SPM.planSofortSenden).toHaveBeenCalledWith({ ym: YM, basisVersion: 3,
      zellen: [{ person: "a1", tag: "2099-05-14", wert: "S" }, { person: "b1", tag: "2099-05-14", wert: "F" }],
      tausch: true, tauschAnfrageId: "t1", interessentId: "b1" });
    expect(k.serverstandNachladen).toHaveBeenCalledTimes(1);
    const m = mand(k);
    expect(m.abweichungen).toEqual({ "a1|2099-05-14": "S", "b1|2099-05-14": "F" });
    expect(m.anfragen.find((x) => x.id === "t1")).toMatchObject({
      status: "genehmigt",
      partnerId: "b1",
      entschieden: new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" }),
      durch: "Vp1 Np1",
    });
    /* Die Änderungshistorie schreibt der Server im selben Schreiben (entwuerfe-p18-8a-sofort.test.js); die Oberfläche keine zweite. */
    expect(m.aenderungen).toEqual([]);
    /* Die Mitteilung „sofort wirksam“ an beide schickt der Server; die Oberfläche nur die Entscheidung an die Antragstellerin. */
    expect(m.nachrichten.map((n) => [n.personId, n.art])).toEqual([["a1", "antragEntschieden"]]);
    expect(k.mUpd).toHaveBeenCalledTimes(1);
    expect(k.melde).toHaveBeenCalledWith("Tausch bestätigt: Va1 Na1 und Vb1 Nb1.");
  });

  it("Auditfelder im Sofortweg: durch nutzt Vor- und Nachname aus sitz.person wie plan.js", async () => {
    const k = kontext(betrieb());
    k.sitz = { ...k.sitz, person: { ...k.sitz.person, vorname: "Paula", nachname: "Plan" } };
    SPM.planSofortSenden.mockResolvedValue(ok());
    await W.sofortOderKlassisch(k, "tausch", { id: "t1", interessentId: "b1", best: null }, vi.fn(), true);
    expect(mand(k).anfragen.find((x) => x.id === "t1")).toMatchObject({
      status: "genehmigt",
      entschieden: new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" }),
      durch: "Paula Plan",
    });
  });

  it("S2-16 atomar: bestätigt der Server tauschAbgeschlossen: true, entfällt der zweite PUT (mUpd)", async () => {
    const k = kontext(betrieb());
    k.serverstandNachladen = vi.fn(async (spiegeln) => {
      const s = k.ref.current;
      const nachServer = { ...s, mandanten: s.mandanten.map((x) => (x.id !== "m1" ? x : {
        ...x,
        anfragen: x.anfragen.map((a) => (a.id === "t1" ? { ...a, status: "genehmigt", partnerId: "b1" } : a)),
      })) };
      k.ref.current = spiegeln(nachServer);
    });
    SPM.planSofortSenden.mockResolvedValue(ok({ tauschAbgeschlossen: true }));
    await W.sofortOderKlassisch(k, "tausch", { id: "t1", interessentId: "b1", best: null }, vi.fn(), true);
    expect(k.mUpd).not.toHaveBeenCalled();
    expect(k.melde).toHaveBeenCalledWith("Tausch bestätigt: Va1 Na1 und Vb1 Nb1.");
  });

  it("S2-16 Fallback: scheitert das Folgeschreiben ohne tauschAbgeschlossen, wird neu geladen und gewarnt", async () => {
    const k = kontext(betrieb());
    SPM.planSofortSenden.mockImplementationOnce(async () => {
      SPM.gescheitert = new Error("409");
      return ok();
    });
    await W.sofortOderKlassisch(k, "tausch", { id: "t1", interessentId: "b1", best: null }, vi.fn(), true);
    expect(k.mUpd).toHaveBeenCalledTimes(1);
    expect(k.serverstandNachladen).toHaveBeenCalledTimes(2);
    expect(k.melde.mock.calls.at(-1)[0]).toMatch(/Antragsstatus ist noch nicht gespeichert/);
  });

  for (const code of ["keine-version", "vergangen"])
    it(`${code} am Server: der bisherige Weg (PUT) läuft (W10 I-2: Umlenken statt Fehler)`, async () => {
      const k = kontext(betrieb());
      SPM.planSofortSenden.mockResolvedValue({ status: 409, daten: { ok: false, code } });
      const klassisch = vi.fn();
      await W.sofortOderKlassisch(k, "tausch", { id: "t1", interessentId: "b1", best: null }, klassisch, true);
      expect(klassisch).toHaveBeenCalledTimes(1);
      expect(k.melde).not.toHaveBeenCalled();
    });

  it("Absage (befund-sperrt): Text, nichts weiter", async () => {
    const k = kontext(betrieb());
    SPM.planSofortSenden.mockResolvedValue({ status: 409, daten: { ok: false, code: "befund-sperrt", text: "Ruhezeit." } });
    const klassisch = vi.fn();
    await W.sofortOderKlassisch(k, "tausch", { id: "t1", interessentId: "b1", best: null }, klassisch, true);
    expect(klassisch).not.toHaveBeenCalled();
    expect(k.mUpd).not.toHaveBeenCalled();
    expect(k.serverstandNachladen).not.toHaveBeenCalled();
    expect(k.melde).toHaveBeenCalledWith("Nicht möglich: Ruhezeit.");
    expect(mand(k).anfragen.find((x) => x.id === "t1").status).toBe("offen");
  });

  it("I-6: frische Anmeldung verlangt (403 neuAnmelden): Text des Servers, nichts weiter", async () => {
    const k = kontext(betrieb());
    SPM.planSofortSenden.mockResolvedValue({ status: 403, daten: { fehler: "Bitte neu anmelden.", text: "Für diesen Schritt muss die Anmeldung jünger als zwanzig Minuten sein.", neuAnmelden: true } });
    await W.sofortOderKlassisch(k, "tausch", { id: "t1", interessentId: "b1", best: null }, vi.fn(), true);
    expect(k.melde).toHaveBeenCalledWith("Für diesen Schritt muss die Anmeldung jünger als zwanzig Minuten sein.");
    expect(k.mUpd).not.toHaveBeenCalled();
  });

  it("veroeffentlichung-geaendert: Hinweis und Stand nachladen (ohne Zellen)", async () => {
    const k = kontext(betrieb());
    SPM.planSofortSenden.mockResolvedValue({ status: 409, daten: { ok: false, code: "veroeffentlichung-geaendert" } });
    await W.sofortOderKlassisch(k, "tausch", { id: "t1", interessentId: "b1", best: null }, vi.fn(), true);
    expect(k.serverstandNachladen).toHaveBeenCalledTimes(1);
    expect(mand(k).abweichungen).toEqual({ "b1|2099-05-14": "S" });
    expect(k.melde.mock.calls[0][0]).toMatch(/inzwischen geändert/);
  });

  it("Ausgang unklar (Netz): Stand nachladen, Hinweis, kein Folgeschreiben", async () => {
    const k = kontext(betrieb());
    SPM.planSofortSenden.mockRejectedValue(new Error("netz"));
    await W.sofortOderKlassisch(k, "tausch", { id: "t1", interessentId: "b1", best: null }, vi.fn(), true);
    expect(k.serverstandNachladen).toHaveBeenCalledTimes(1);
    expect(mand(k).abweichungen).toEqual({ "b1|2099-05-14": "S" });
    expect(k.mUpd).not.toHaveBeenCalled();
    expect(k.melde.mock.calls[0][0]).toMatch(/unklar/i);
  });

  it("vergangener Tag, Sperre im Client, unbekannte Anfrage: der bisherige Weg (mit seinen Texten)", async () => {
    for (const args of [{ id: "t0", interessentId: "b1", best: null }, { id: "weg", interessentId: "b1", best: null }]) {
      const k = kontext(betrieb());
      const klassisch = vi.fn();
      await W.sofortOderKlassisch(k, "tausch", args, klassisch, true);
      expect(klassisch).toHaveBeenCalledTimes(1);
    }
    expect(SPM.planSofortSenden).not.toHaveBeenCalled();
  });
});

describe("P18-9a Vergabe über den Sofortweg", () => {
  it("Pflicht-Mutation: sendet die Zelle, danach Status, Protokoll und Absagen an die anderen — keine eigene planGeaendert", async () => {
    const k = kontext(betrieb());
    SPM.planSofortSenden.mockResolvedValue(ok({ aenderungen: 1, betroffene: 1, mitteilungen: 1 }));
    const klassisch = vi.fn();
    await W.sofortOderKlassisch(k, "vergabe", { asId: "as1", personId: "b1", best: null }, klassisch, true);
    expect(klassisch).not.toHaveBeenCalled();
    expect(SPM.planSofortSenden).toHaveBeenCalledWith({ ym: YM, basisVersion: 3, zellen: [{ person: "b1", tag: "2099-05-16", wert: "F" }] });
    const m = mand(k);
    expect(m.abweichungen).toEqual({ "b1|2099-05-14": "S", "b1|2099-05-16": "F" });
    expect(m.ausschreibungen[0]).toMatchObject({ status: "vergeben", vergebenAn: "b1" });
    expect(m.aenderungen[0]).toMatchObject({ personId: "b1", datum: "2099-05-16", nach: "F" });
    expect(m.nachrichten.map((n) => [n.personId, n.art])).toEqual([["c1", "antragEntschieden"]]);
    expect(k.melde).toHaveBeenCalledWith("Vb1 Nb1 eingeteilt.");
  });

  it("L-8 Pflicht-Mutation: abwesend mit „Abwesenheit aufheben“ — erst aufheben (mit antragEntschieden) und speichern, dann vergeben", async () => {
    const k = kontext(betrieb({ extra: { abwesenheiten: [{ id: "abw1", personId: "b1", von: "2099-05-16", bis: "2099-05-16", art: "urlaub" }] } }));
    SPM.planSofortSenden.mockResolvedValue(ok());
    const klassisch = vi.fn();
    await W.sofortOderKlassisch(k, "vergabe", { asId: "as1", personId: "b1", best: { abwesenheitAufheben: true } }, klassisch, true);
    expect(klassisch).not.toHaveBeenCalled();
    expect(SPM.schreibenAbschliessen.mock.invocationCallOrder[0]).toBeLessThan(SPM.planSofortSenden.mock.invocationCallOrder[0]);
    expect(SPM.planSofortSenden).toHaveBeenCalledWith({ ym: YM, basisVersion: 3, zellen: [{ person: "b1", tag: "2099-05-16", wert: "F" }] });
    const m = mand(k);
    expect(m.abwesenheiten).toEqual([]);
    const aufgehoben = m.nachrichten.filter((n) => n.personId === "b1" && n.art === "antragEntschieden");
    expect(aufgehoben).toHaveLength(1);
    expect(aufgehoben[0].titel).toMatch(/am .*16\.05\..* aufgehoben/);
    expect(m.ausschreibungen[0]).toMatchObject({ status: "vergeben", vergebenAn: "b1" });
    expect(k.melde.mock.calls.at(-1)[0]).toBe("Vb1 Nb1 eingeteilt.");
  });
});

describe("P18-9b-1 Einsprung über den Sofortweg", () => {
  it("Pflicht-Mutation: sendet die Zelle, danach Einsprung und Änderungsprotokoll — keine eigene planGeaendert", async () => {
    const k = kontext(betrieb());
    SPM.planSofortSenden.mockResolvedValue(ok({ aenderungen: 1, betroffene: 1, mitteilungen: 1 }));
    const klassisch = vi.fn();
    await W.sofortOderKlassisch(k, "einsprung", { pid: "c1", d: "2099-05-16", dienstId: "F", best: null }, klassisch, true);
    expect(klassisch).not.toHaveBeenCalled();
    expect(SPM.planSofortSenden).toHaveBeenCalledWith({ ym: YM, basisVersion: 3, zellen: [{ person: "c1", tag: "2099-05-16", wert: "F" }] });
    expect(k.serverstandNachladen).toHaveBeenCalledTimes(1);
    expect(k.mUpd).toHaveBeenCalledTimes(1);
    const m = mand(k);
    expect(m.abweichungen).toEqual({ "b1|2099-05-14": "S", "c1|2099-05-16": "F" });
    expect(m.einspruenge[0]).toMatchObject({ personId: "c1", datum: "2099-05-16", dienstId: "F" });
    expect(m.aenderungen[0]).toMatchObject({ personId: "c1", datum: "2099-05-16", von: "-", nach: "F" });
    expect(m.nachrichten).toEqual([]);
    expect(k.melde).toHaveBeenCalledTimes(1);
    expect(k.melde.mock.calls[0][0]).toMatch(/^Vc1 Nc1 für .*16\.05\..* eingeteilt\.$/);
  });
  it("Umteilung: der Text nennt den Stand vor dem Senden („umgeteilt“), nicht den nachgeladenen", async () => {
    const k = kontext(betrieb());
    SPM.planSofortSenden.mockResolvedValue(ok());
    await W.sofortOderKlassisch(k, "einsprung", { pid: "a1", d: "2099-05-14", dienstId: "S", best: null }, vi.fn(), true);
    expect(SPM.planSofortSenden).toHaveBeenCalledWith({ ym: YM, basisVersion: 3, zellen: [{ person: "a1", tag: "2099-05-14", wert: "S" }] });
    expect(k.melde.mock.calls[0][0]).toMatch(/umgeteilt\.$/);
  });
  it("bereits eingeteilt, unbekannte Person, vergangener Tag: der bisherige Weg (mit seinen Texten)", async () => {
    for (const args of [{ pid: "a1", d: "2099-05-13", dienstId: "F" }, { pid: "weg", d: "2099-05-16", dienstId: "F" },
      { pid: "c1", d: "2099-05-09", dienstId: "F" }]) {
      const k = kontext(betrieb());
      const klassisch = vi.fn();
      await W.sofortOderKlassisch(k, "einsprung", { ...args, best: null }, klassisch, true);
      expect(klassisch, JSON.stringify(args)).toHaveBeenCalledTimes(1);
    }
    expect(SPM.planSofortSenden).not.toHaveBeenCalled();
  });
  it("Sperre im Client (Ruhezeit): der bisherige Weg meldet sie", async () => {
    /* a1 hat am 13. Früh; Spät am 12. ließe weniger als elf Stunden Ruhe (22:00 → 06:00). */
    const k = kontext(betrieb({ extra: { abweichungen: { "b1|2099-05-14": "S", "a1|2099-05-12": "-" } } }));
    const klassisch = vi.fn();
    await W.sofortOderKlassisch(k, "einsprung", { pid: "a1", d: "2099-05-12", dienstId: "S", best: null }, klassisch, true);
    expect(klassisch).toHaveBeenCalledTimes(1);
    expect(SPM.planSofortSenden).not.toHaveBeenCalled();
  });
  const ABW = { abwesenheiten: [{ id: "abw2", personId: "c1", von: "2099-05-15", bis: "2099-05-17", art: "krank" }] };
  const EIN = { pid: "c1", d: "2099-05-16", dienstId: "F", best: { abwesenheitAufheben: true } };
  it("abwesend ohne Aufheben: der bisherige Weg (er meldet es)", async () => {
    const k0 = kontext(betrieb({ extra: ABW }));
    const kl0 = vi.fn();
    await W.sofortOderKlassisch(k0, "einsprung", { ...EIN, best: null }, kl0, true);
    expect(kl0).toHaveBeenCalledTimes(1);
    expect(SPM.planSofortSenden).not.toHaveBeenCalled();
  });
  it("L-8 Pflicht-Mutation: mit „Abwesenheit aufheben“ erst aufheben (antragEntschieden) und das Speichern abwarten, dann der Sofortweg", async () => {
    const k = kontext(betrieb({ extra: ABW }));
    SPM.planSofortSenden.mockResolvedValue(ok());
    const klassisch = vi.fn();
    await W.sofortOderKlassisch(k, "einsprung", EIN, klassisch, true);
    expect(klassisch).not.toHaveBeenCalled();
    expect(SPM.schreibenAbschliessen).toHaveBeenCalledTimes(1);
    expect(SPM.schreibenAbschliessen.mock.invocationCallOrder[0]).toBeLessThan(SPM.planSofortSenden.mock.invocationCallOrder[0]);
    expect(SPM.planSofortSenden).toHaveBeenCalledWith({ ym: YM, basisVersion: 3, zellen: [{ person: "c1", tag: "2099-05-16", wert: "F" }] });
    const m = mand(k);
    /* Nur der Tag ist aufgehoben, der übrige Zeitraum bleibt. */
    expect(m.abwesenheiten.map((a) => [a.von, a.bis])).toEqual([["2099-05-15", "2099-05-15"], ["2099-05-17", "2099-05-17"]]);
    const n = m.nachrichten.filter((x) => x.personId === "c1" && x.art === "antragEntschieden");
    expect(n).toHaveLength(1);
    expect(n[0].titel).toMatch(/^Krank.* am .*16\.05\..* aufgehoben$/);
    expect(m.nachrichten.some((x) => x.art === "planGeaendert")).toBe(false);   // die schickt der Server
    expect(m.einspruenge[0]).toMatchObject({ personId: "c1", datum: "2099-05-16", dienstId: "F" });
    expect(k.melde.mock.calls.at(-1)[0]).toMatch(/eingeteilt\.$/);
  });
  it("L-8: scheitert der Sofortweg, ausdrücklich „Abwesenheit aufgehoben, Einteilung nicht gespeichert: <Grund>“", async () => {
    const k = kontext(betrieb({ extra: ABW }));
    SPM.planSofortSenden.mockResolvedValue({ status: 409, daten: { ok: false, code: "befund-sperrt", text: "Ruhezeit." } });
    await W.sofortOderKlassisch(k, "einsprung", EIN, vi.fn(), true);
    expect(k.melde.mock.calls.at(-1)[0]).toBe("Abwesenheit aufgehoben, Einteilung nicht gespeichert: Nicht möglich: Ruhezeit.");
    expect(mand(k).einspruenge).toBeUndefined();
    const k2 = kontext(betrieb({ extra: ABW }));
    SPM.planSofortSenden.mockRejectedValue(new Error("netz"));
    await W.sofortOderKlassisch(k2, "einsprung", EIN, vi.fn(), true);
    expect(k2.melde.mock.calls.at(-1)[0]).toMatch(/^Abwesenheit aufgehoben, Einteilung nicht gespeichert: Ausgang unklar/);
  });
  it("L-8: nach dem Aufheben rechnet der Sofortweg auf dem neuen Stand (geplanter Dienst wieder sichtbar: „umgeteilt“)", async () => {
    const k = kontext(betrieb({ extra: { abwesenheiten: [{ id: "abw3", personId: "a1", von: "2099-05-14", bis: "2099-05-14", art: "urlaub" }] } }));
    SPM.planSofortSenden.mockResolvedValue(ok());
    await W.sofortOderKlassisch(k, "einsprung", { pid: "a1", d: "2099-05-14", dienstId: "S", best: { abwesenheitAufheben: true } }, vi.fn(), true);
    expect(SPM.planSofortSenden).toHaveBeenCalledWith({ ym: YM, basisVersion: 3, zellen: [{ person: "a1", tag: "2099-05-14", wert: "S" }] });
    expect(k.melde.mock.calls.at(-1)[0]).toMatch(/umgeteilt\.$/);
  });
  it("L-8: scheitert schon das Speichern der Aufhebung, wird nichts gesendet und das gemeldet", async () => {
    const k = kontext(betrieb({ extra: ABW }));
    SPM.gescheitert = { lage: { art: "netz" } };
    await W.sofortOderKlassisch(k, "einsprung", EIN, vi.fn(), true);
    expect(SPM.planSofortSenden).not.toHaveBeenCalled();
    expect(k.melde.mock.calls.at(-1)[0]).toMatch(/Aufhebung der Abwesenheit ist nicht gespeichert/);
  });
});

describe("P18-9a dunkel: bei ENTWURFSMODELL_AN = false (Notaus) unverändert", () => {
  /* Die Konstante steht im Code auf true; für den Notaus werden die Module dieses Blocks mit false neu geladen und danach zurückgestellt. */
  let gemerkt;
  beforeAll(async () => {
    gemerkt = { W, A, S };
    vi.resetModules();
    vi.doMock("../server/lib/entwurfsmodell.mjs", async (original) => ({ ...(await original()), ENTWURFSMODELL_AN: false }));
    W = await import("../src/lib/sofortweg.js");
    ({ aktionenAssistenz: A } = await import("../src/app/aktionen/assistenz.js"));
    ({ aktionenAusschreibung: S } = await import("../src/app/aktionen/ausschreibung.js"));
  });
  afterAll(() => {
    vi.doUnmock("../server/lib/entwurfsmodell.mjs");
    vi.resetModules();
    ({ W, A, S } = gemerkt);
  });
  it("9b-1: der Einsprung läuft über mUpd wie bisher (mit planGeaendert), nichts an plan-sofort", async () => {
    const { aktionenPlan } = await import("../src/app/aktionen/plan.js");
    const k = kontext(betrieb());
    aktionenPlan(k).setzeEinsprung("c1", "2099-05-16", "F", null);
    expect(SPM.planSofortSenden).not.toHaveBeenCalled();
    expect(k.mUpd).toHaveBeenCalledTimes(1);
    const m = mand(k);
    expect(m.abweichungen).toEqual({ "b1|2099-05-14": "S", "c1|2099-05-16": "F" });
    expect(m.nachrichten.map((n) => [n.personId, n.art])).toEqual([["c1", "planGeaendert"]]);
  });
  it("9b-2: setzeAbweichung und loescheAbweichung schreiben synchron über mUpd wie bisher, nichts gesendet", async () => {
    const { aktionenPlan } = await import("../src/app/aktionen/plan.js");
    const k = kontext(betrieb());
    const akt = aktionenPlan(k);
    akt.setzeAbweichung("a1", "2099-05-13", "S");
    expect(k.mUpd).toHaveBeenCalledTimes(1);                         // synchron
    akt.loescheAbweichung("b1", "2099-05-14");
    expect(k.mUpd).toHaveBeenCalledTimes(2);
    expect(SPM.planSofortSenden).not.toHaveBeenCalled();
    const m = mand(k);
    expect(m.abweichungen).toEqual({ "a1|2099-05-13": "S" });
    expect(m.nachrichten.map((n) => [n.personId, n.art])).toEqual([["a1", "planGeaendert"]]);
  });
  it("9b-2: zelleSetzen ruft ohne Schalter den bisherigen Weg synchron, ohne den Stand zu lesen", async () => {
    const { zelleSetzen } = await import("../src/lib/entwurfsweg.js");
    const unberuehrt = { get ref() { throw new Error("gelesen"); }, get sitz() { throw new Error("gelesen"); } };
    expect(zelleSetzen(unberuehrt, { pid: "a1", d: "2099-05-13", wert: "S" }, () => "klassisch")).toBe("klassisch");
  });
  it("9b-3: mehrfachDienst schreibt synchron über mUpd wie bisher; zellenSetzen liest ohne Schalter nichts", async () => {
    const { aktionenBegleitung } = await import("../src/app/aktionen/begleitung.js");
    const k = kontext(betrieb());
    aktionenBegleitung(k).mehrfachDienst(["a1", "c1"], "2099-05-15", "2099-05-16", "S");
    expect(k.mUpd).toHaveBeenCalledTimes(1);
    expect(SPM.planSofortSenden).not.toHaveBeenCalled();
    expect(Object.keys(mand(k).abweichungen).sort()).toEqual(["a1|2099-05-15", "a1|2099-05-16", "b1|2099-05-14", "c1|2099-05-15", "c1|2099-05-16"]);
    const { zellenSetzen } = await import("../src/lib/entwurfsweg.js");
    const unberuehrt = { get ref() { throw new Error("gelesen"); }, get sitz() { throw new Error("gelesen"); } };
    expect(zellenSetzen(unberuehrt, [{ person: "a1", tag: "2099-05-13", wert: "S" }], (nur) => (nur === null ? "klassisch" : "falsch"))).toBe("klassisch");
  });
  it("9b-4: rundeUebernehmen schreibt synchron über mUpd wie bisher", async () => {
    const { aktionenPlanung } = await import("../src/app/aktionen/planung.js");
    const k = kontext(betrieb({ extra: { selbstplanung: [{ id: "r1", status: "geschlossen", eintraege: [{ personId: "a1", datum: "2099-05-16", dienstId: "F" }] }] } }));
    const r = aktionenPlanung(k).rundeUebernehmen("r1", { indizes: [0] });
    expect(r).toBeUndefined();                                        // synchron, kein Versprechen
    expect(k.mUpd).toHaveBeenCalledTimes(1);
    expect(mand(k).abweichungen).toEqual({ "b1|2099-05-14": "S", "a1|2099-05-16": "F" });
    expect(mand(k).selbstplanung[0]).toMatchObject({ status: "uebernommen", uebernommen: 1 });
  });
  it("Tausch und Vergabe laufen über mUpd wie bisher, nichts an plan-sofort", () => {
    const k = kontext(betrieb());
    A(k).tauschZuteilen("t1", "b1", null);
    S(k).vergibSchicht("as1", "c1", null);
    expect(SPM.planSofortSenden).not.toHaveBeenCalled();
    expect(k.mUpd).toHaveBeenCalledTimes(2);
    const m = mand(k);
    expect(m.abweichungen).toEqual({ "a1|2099-05-14": "S", "b1|2099-05-14": "F", "c1|2099-05-16": "F" });
    expect(m.nachrichten.map((n) => n.art).sort()).toEqual(["antragEntschieden", "antragEntschieden", "planGeaendert", "planGeaendert"]);
  });
  it("sofortOderKlassisch ruft ohne Schalter den bisherigen Weg synchron und gibt sein Ergebnis zurück", () => {
    const k = kontext(betrieb());
    expect(W.sofortOderKlassisch(k, "tausch", { id: "t1", interessentId: "b1", best: null }, () => "klassisch")).toBe("klassisch");
    /* Ohne Schalter liest es nicht einmal den Stand (nichts rechnet mit). */
    const unberuehrt = { get ref() { throw new Error("gelesen"); }, get melde() { throw new Error("gelesen"); } };
    expect(W.sofortOderKlassisch(unberuehrt, "vergabe", { asId: "as1", personId: "b1", best: null }, () => "klassisch")).toBe("klassisch");
  });
});

describe("P18-9a Quelltext", () => {
  const q = (d) => readFileSync(path.join(WURZEL, d), "utf8");
  it("9b-1: setzeEinsprung geht über sofortOderKlassisch, der bisherige Rumpf bleibt", () => {
    expect(q("src/app/aktionen/plan.js")).toContain(
      'setzeEinsprung: (pid, d, dienstId, best) => sofortOderKlassisch(k, "einsprung", { pid, d, dienstId, best }, () => mUpd((m0) => {');
  });
  it("Tausch und Vergabe gehen über sofortOderKlassisch; der bisherige Rumpf bleibt (Sperrprüfung vor der Bestätigung)", () => {
    expect(q("src/app/aktionen/assistenz.js")).toContain(
      'tauschZuteilen: (id, interessentId, best) => sofortOderKlassisch(k, "tausch", { id, interessentId, best }, () => mUpd((m0) => {');
    expect(q("src/app/aktionen/ausschreibung.js")).toContain(
      'vergibSchicht: (asId, personId, best) => sofortOderKlassisch(k, "vergabe", { asId, personId, best }, () => mUpd((m0) => {');
  });
  it("speicher.js: planSofortSenden ist ein POST an plan-sofort, Status und Antwort unverändert", () => {
    const s = q("src/speicher.js");
    const i = s.indexOf("export async function planSofortSenden(");
    expect(i).toBeGreaterThan(0);
    expect(s.slice(i, s.indexOf("\n}\n", i))).toMatch(/ruf\("plan-sofort", \{ method: "POST", body: JSON\.stringify\(rumpf\) \}\)/);
  });

  /* Inventur (P18-9): Dateien der Oberfläche, die `abweichungen` nennen. Ein neuer Schreiber fällt hier auf und braucht eine
     Entscheidung: Sofortweg (P18-8, wie Tausch und Vergabe), Entwurf (P18-7, P18-9b) oder Lesen. */
  it("Inventur der Oberfläche: wer `abweichungen` nennt", () => {
    const dateien = (dir) => readdirSync(dir).flatMap((n) => {
      const p = path.join(dir, n);
      return statSync(p).isDirectory() ? dateien(p) : /\.(m?js|jsx)$/.test(n) ? [p] : [];
    });
    const nennen = dateien(path.join(WURZEL, "src")).filter((p) => /\babweichungen\b/.test(readFileSync(p, "utf8")))
      .map((p) => path.relative(WURZEL, p).split(path.sep).join("/")).sort();
    expect(nennen).toEqual([
      "src/App.jsx",                        // Anzeige, Krankmeldung, Einsprung (W3) — P18-9b
      "src/ansichten/assistent2.jsx",       // Lesen (Umfang der Rückfrage vor „Neu einrichten“)
      "src/ansichten/dienstarten.jsx",      // Lesen (Verwendung einer Dienstart)
      "src/ansichten/einsatzplan.jsx",      // Schreiber (Planbearbeitung) — P18-9b Entwurf
      "src/ansichten/import-schicht.jsx", // Lesen (Anzeige der Musteranalyse alter Pläne, IMP-7)
      "src/app/aktionen/assistenz.js",      // Tausch: Sofortweg (P18-9a); Assistent (Ersteinrichtung)
      "src/app/aktionen/ausschreibung.js",  // Vergabe: Sofortweg (P18-9a)
      "src/app/aktionen/begleitung.js",     // Schreiber — P18-9b
      "src/app/aktionen/plan.js",           // Schreiber (Planbearbeitung) — P18-9b Entwurf
      "src/app/aktionen/planung.js",        // Schreiber — P18-9b
      "src/app/lesefenster.js",             // Lesen (WP-48.8: nennt das Monatsfeld nur in MONATSFELDER, setzt die Sicht zusammen; schreibt nicht)
      "src/app/teilkonflikt.js",            // Teilweg (Konfliktauflösung)
      "src/komponenten/startkacheln.jsx",   // Lesen (P2027-Anzeige, schreibt nicht)
      "src/lib/abwesenheit-einteilungen.js", // Abwesenheit: Einteilung freigeben — bisheriger Weg; im Entwurfsmodell über zellenSetzen (P18-9b-3)
      "src/lib/dienstart-archiv.js",        // Lesen (W189 F31 a: nur vergangene Verwendung einer Dienstart)
      "src/lib/entwurfsweg.js",             // P18-9b-3: Spiegel der Sofortweg-Zellen (mehrfachDienst)
      "src/lib/fachlogik.js",               // Lesen
      "src/lib/mandant-anlage.js",          // Anlage eines Betriebs (leer)
      "src/lib/planer-aktionen.js",         // Planer-Übernahme (Server, P18-12)
      "src/lib/planer-oberflaeche.js",      // Planer-Übernahme (Server, P18-12)
      "src/lib/ruhewarnung.js",          // Lesen: rechnet die Ruhezeit auf einer Kopie, schreibt nicht
      "src/lib/selbstplanung.js",           // Lesen (belegtDurch: Konflikt vor der Übernahme)
      "src/lib/sofortweg.js",               // P18-9a
      "src/pruefung.jsx",                   // Lesen (Prüfansicht)
      "src/speicher.js",                    // Transport
    ]);
  });
});
