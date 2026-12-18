/* Störungsfälle der Entscheidungen von Leitung und Planung: kein Erfolg ohne lesbare Antwort, begrenzte Wartezeit,
   Doppelklick und Sammelentscheidung wirken nur einmal. */
import { describe, it, expect, vi, afterEach } from "vitest";

/* Die Ansicht wird ohne DOM als Elementbaum gelesen: die Haken liefern nur ihren Anfangswert. */
vi.mock("react", async (echt) => ({ ...(await echt()), useState: (x) => [x, () => {}], useMemo: (f) => f(),
  useRef: (x) => ({ current: x }), useEffect: () => {} }));

import * as SP from "../src/speicher.js";
import { aktionenPlan } from "../src/app/aktionen/plan.js";
import { AntraegeGeteilt } from "../src/ansichten/antraegegeteilt.jsx";
import { FreigabeKnopf } from "../src/ansichten/freigabeleiste.jsx";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const antwort = (status, d) => ({ ok: status < 300, status, json: async () => d });
const WEGE = [
  ["Korrekturantrag entscheiden", () => SP.korrekturEntscheiden("p1", "2026-12-01", "k1", "abgelehnt", "zu kurz belegt")],
  ["Selbstauskunft entscheiden", () => SP.selbstauskunftEntscheiden("p1", "2026-12-01", "s1", "genehmigt")],
  ["Zeit korrigieren", () => SP.stempelKorrektur("p1", "2026-12-01", "06:00", "14:00", "Grund")],
  ["Monatsabschluss", () => SP.monatsabschluss("abschliessen", "2026-11")],
];

describe.each(WEGE)("%s", (_, senden) => {
  it("2xx ohne lesbare Antwort gilt nicht als Erfolg", async () => {
    vi.stubGlobal("fetch", async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError("x"); } }));
    await expect(senden()).rejects.toThrow(/Keine Antwort vom Server.*neu laden/);
  });
  it("Netzfehler und ausbleibende Antwort: verständliche Meldung statt endlosem Warten", async () => {
    vi.stubGlobal("fetch", async () => { throw new TypeError("Failed to fetch"); });
    await expect(senden()).rejects.toThrow(/Keine Antwort vom Server/);
    vi.useFakeTimers();
    vi.stubGlobal("fetch", (_u, o) => new Promise((_ja, nein) => o.signal.addEventListener("abort", () => nein(new Error("abort")))));
    const p = expect(senden()).rejects.toThrow(/Keine Antwort vom Server/);
    await vi.advanceTimersByTimeAsync(SP.SCHREIBEN_ZEITGRENZE);
    await p;
  });
  it("Doppelklick: eine Anfrage, beide Aufrufer bekommen dieselbe Antwort", async () => {
    const f = vi.fn(async () => antwort(200, { eintrag: { n: 1 } }));
    vi.stubGlobal("fetch", f);
    const [a, b] = await Promise.all([senden(), senden()]);
    expect(f).toHaveBeenCalledTimes(1);
    expect(b).toEqual(a);
  });
  it("Absage: Text und Angaben des Servers bleiben, auch beim zweiten Klick", async () => {
    vi.stubGlobal("fetch", async () => antwort(409, { text: "Schon entschieden.", code: "X", offen: { a: 1 } }));
    const r = await Promise.allSettled([senden(), senden()]);
    for (const x of r) expect(x.reason).toMatchObject({ message: "Schon entschieden.", code: "X", offen: { a: 1 } });
  });
});

/* Ein Betrieb im Kleinen: Sonderurlaub braucht zwei Stufen, Urlaub eine. */
const betrieb = (anfragen) => ({ id: "m1", einheiten: [{ id: "e1", name: "A" }], dienstarten: [], abwesenheiten: [],
  nachrichten: [], abweichungen: {}, anfragen, qualifikationen: [], einstellungen: {},
  personen: [{ id: "p1", vorname: "A", nachname: "B", qualifikationen: [], zugehoerigkeit: [{ ab: null, einheitId: "e1" }] }] });
const antrag = (x) => ({ id: "r1", personId: "p1", typ: "abwesenheit", art: "urlaub", status: "offen",
  von: "2027-03-01", bis: "2027-03-02", text: "", erstellt: "", ...x });

describe("Antrag nur einmal entscheiden", () => {
  const anwendung = (a) => {
    let m = betrieb([a]);
    const sitz = { rolle: "leitung", person: { id: "l1", vorname: "L", nachname: "M" }, mandant: m };
    const k = { sitz, melde: vi.fn(), setEinteilungsfragen: vi.fn(), ref: { current: null } };
    k.mUpd = (fn) => { m = fn(m); k.ref.current = { session: { mandantId: "m1" }, mandanten: [m] }; };
    k.mUpd((x) => x);
    k.akt = aktionenPlan(k);
    return { k, stand: () => m };
  };
  it("zweite Entscheidung (Sammelauswahl) trägt nichts doppelt ein und kehrt nichts um", () => {
    const { k, stand } = anwendung(antrag());
    k.akt.entscheideAntrag("r1", true);
    k.akt.entscheideAntrag("r1", true);
    k.akt.entscheideAntrag("r1", false);
    expect(stand().abwesenheiten).toHaveLength(1);
    expect(stand().anfragen[0].status).toBe("genehmigt");
    expect(stand().nachrichten).toHaveLength(1);
    expect(k.melde.mock.calls.at(-1)[0]).toMatch(/inzwischen entschieden/);
  });
});

/** Alle Elemente des Baums (ohne Kindkomponenten auszuführen). */
const elemente = (e) => (Array.isArray(e) ? e.flatMap(elemente)
  : e && e.props ? [e, ...elemente(e.props.children)] : []);
const knopf = (baum, text) => elemente(baum).find((e) => typeof e.props.onClick === "function" && e.props.children === text);

describe("Doppelklick in der Oberfläche", () => {
  const sitz = (m) => ({ rolle: "leitung", person: { id: "l1", rolle: "leitung", bereich: "ALLE" }, mandant: m });
  it.each([["urlaub", "Genehmigen"], ["sonder", "Mitzeichnen"]])("Antrag (%s): nur der erste Klick entscheidet", (art, text) => {
    const m = betrieb([antrag({ art })]);
    const akt = { entscheideAntrag: vi.fn() };
    const baum = AntraegeGeteilt({ sitz: sitz(m), akt });
    for (const t of [text, "Ablehnen"]) {
      const b = knopf(baum, t);
      b.props.onClick({ detail: 2, stopPropagation() {} });
    }
    expect(akt.entscheideAntrag).not.toHaveBeenCalled();
    knopf(baum, text).props.onClick({ detail: 1, stopPropagation() {} });
    expect(akt.entscheideAntrag.mock.calls).toEqual([["r1", true]]);
  });
  it("Plan freigeben: der zweite Klick erzeugt keinen zweiten Stand", () => {
    const m = { ...betrieb([]), freigaben: {} };
    const akt = { freigeben: vi.fn() };
    const k = FreigabeKnopf({ sitz: sitz(m), ym: "2027-03", akt });
    k.props.onClick({ detail: 2 });
    expect(akt.freigeben).not.toHaveBeenCalled();
    k.props.onClick({ detail: 1 });
    expect(akt.freigeben).toHaveBeenCalledTimes(1);
  });
});
