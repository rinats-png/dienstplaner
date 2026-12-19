/* ==========================================================================
   STÖRUNGEN der eigenen Meldewege (Zeit bestätigen, Korrekturantrag, Krankmeldung): Netzfehler, Absage, hängende
   Antwort, Doppelklick. Es darf nichts verloren gehen, nichts doppelt entstehen und nichts als gespeichert gelten,
   was nicht bestätigt ist.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import * as SP from "../src/speicher.js";
import { aktionenPlan } from "../src/app/aktionen/plan.js";
import { blattAbsenden } from "../src/ansichten/selbstauskunft.jsx";

const antwort = (status, d) => ({ ok: status < 300, status, json: async () => d });
const netzfehler = async () => { throw new TypeError("Failed to fetch"); };
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const WEGE = [
  ["Zeit", () => SP.zeitBestaetigen("2026-12-01", "06:00", "14:00", "Übergabe")],
  ["Korrekturantrag", () => SP.korrekturAntrag("2026-12-01", "06:00", "14:00", 30, "vergessen auszustempeln")],
  ["Krankmeldung", () => SP.krankmeldung("melden", { personId: "p1", von: "2026-12-01", bis: "2026-12-02" })],
];

describe.each(WEGE)("%s", (_, senden) => {
  it("Netzfehler: verständliche Meldung statt „Failed to fetch“", async () => {
    vi.stubGlobal("fetch", netzfehler);
    await expect(senden()).rejects.toThrow(/Keine Antwort vom Server/);
  });
  it("2xx ohne lesbare Antwort gilt nicht als gespeichert", async () => {
    vi.stubGlobal("fetch", async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError("x"); } }));
    await expect(senden()).rejects.toThrow(/Keine Antwort vom Server/);
  });
  it("401: verständliche Meldung und derselbe Weg zur Anmeldung wie bei den übrigen Aufrufen", async () => {
    vi.stubGlobal("fetch", async () => antwort(200, { code: "x", token: "t1" }));
    await SP.anmelden("code");
    const ende = vi.fn(), ab = SP.beiSitzungsende(ende);
    vi.stubGlobal("fetch", async () => antwort(401, { fehler: "Nicht angemeldet." }));
    await expect(senden()).rejects.toThrow(/Sitzung ist beendet/);
    ab();
    expect(ende).toHaveBeenCalledTimes(1);
    expect(SP.angemeldet()).toBe(false);
  });
  it("429, 500: der Grund des Servers bzw. der feste Satz", async () => {
    for (const [status, d, text] of [[429, { fehler: "Zu viele Anfragen." }, /Zu viele/],
      [500, {}, /ließ sich nicht/]]) {
      vi.stubGlobal("fetch", async () => antwort(status, d));
      await expect(senden()).rejects.toThrow(text);
    }
  });
  it("hängende Antwort: bricht nach der Zeitgrenze ab", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", (_u, o) => new Promise((_j, nein) => { o.signal.addEventListener("abort", () => nein(new Error("abort"))); }));
    const p = expect(senden()).rejects.toThrow(/Keine Antwort vom Server/);
    await vi.advanceTimersByTimeAsync(SP.SCHREIBEN_ZEITGRENZE);
    await p;
  });
  it("Doppelklick: eine Anfrage; danach ist ein neuer Versuch möglich", async () => {
    const f = vi.fn(async () => antwort(200, { ok: true }));
    vi.stubGlobal("fetch", f);
    await Promise.all([senden(), senden()]);
    expect(f).toHaveBeenCalledTimes(1);
    await senden();
    expect(f).toHaveBeenCalledTimes(2);
  });
});

const sitz = { rolle: "mitarbeiter", person: { id: "p1" }, mandant: { id: "m1", personen: [] } };
const aktionen = () => {
  const k = { sitz, melde: vi.fn(), upd: vi.fn(), mUpd: vi.fn(), serverstandNachladen: vi.fn(async () => {}), jetzt: () => "", wer: () => ({}) };
  k.akt = aktionenPlan(k);
  return k;
};

describe("Krankmeldung: erneuter Versuch", () => {
  it("trägt dieselbe clientEventId, bis ein Versuch gelungen ist", async () => {
    const ids = [];
    let geht = false;
    vi.stubGlobal("fetch", async (_u, o) => {
      ids.push(JSON.parse(o.body).clientEventId);
      if (!geht) throw new TypeError("Failed to fetch");
      return antwort(200, { ok: true, fall: { id: "km-1", status: "eingegangen" } });
    });
    const melden = () => aktionen().akt.krankmelden("p1", "2026-12-01", "2026-12-02", "");   // je Klick neu aufgebaute Aktionen
    expect(await melden()).toBe(false);
    geht = true;
    expect(await melden()).toBe(true);
    await melden();
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[1]);
  });
});

describe("„Tatsächliche Zeit“", () => {
  const wert = { datum: "2026-12-01", start: "06:00", ende: "15:00", grund: "Übergabe" };
  const lauf = async () => {
    let zustand = wert;
    const setze = (x) => { zustand = typeof x === "function" ? x(zustand) : x; };
    const k = aktionen();
    await blattAbsenden(wert, (w) => k.akt.bestaetigeZeit("p1", w.datum, w.start, w.ende, w.grund), setze);
    return zustand;
  };
  it("bei Netzfehler bleiben die Angaben, der Grund steht im Blatt und der Knopf ist wieder frei", async () => {
    vi.stubGlobal("fetch", netzfehler);
    const z = await lauf();
    expect(z).toMatchObject({ ...wert, sendet: false });
    expect(z.fehler).toMatch(/Keine Antwort vom Server/);
  });
  it("bei Erfolg schließt das Blatt", async () => {
    vi.stubGlobal("fetch", async () => antwort(200, { ok: true, eintrag: {} }));
    expect(await lauf()).toBeNull();
  });
});

describe("Antrag: Meldung erst nach bestätigtem Speichern", () => {
  const stelle = { typ: "abwesenheit", art: "urlaub", von: "2026-12-21", bis: "2026-12-23", text: "" };
  /* Der Zustand der Anwendung im Kleinen: mUpd ändert ihn und speichert wie App.jsx über SP.schreib. */
  const anwendung = () => {
    const mandant = { id: "m1", personen: [], anfragen: [] };
    const bestand = { session: { mandantId: "m1" }, mandanten: [mandant] };
    const lagen = [];
    const sitzA = { rolle: "mitarbeiter", person: { id: "p1" }, mandant };
    const k = { sitz: sitzA, melde: vi.fn(), jetzt: () => "", wer: () => ({}), ref: { current: bestand } };
    k.mUpd = (fn) => {
      k.ref.current = { ...k.ref.current, mandanten: k.ref.current.mandanten.map(fn) };
      SP.schreib(k.ref.current, { durch: "Prüfung", onFehler: (l) => lagen.push(l) });
    };
    k.akt = aktionenPlan(k);
    return { k, lagen, antraege: () => k.ref.current.mandanten[0].anfragen };
  };
  it("Netzfehler: keine Erfolgsmeldung, erneutes Senden ohne zweiten Antrag, dann gemeldet", async () => {
    vi.useFakeTimers();
    let geht = false;
    const rumpfe = [];
    vi.stubGlobal("fetch", async (_u, o = {}) => {
      if (o.method !== "PUT") return antwort(200, {});
      if (!geht) throw new TypeError("Failed to fetch");
      rumpfe.push(o.body);
      return { ...antwort(200, { etag: "2" }), headers: { get: () => null }, text: async () => "" };
    });
    const { k, lagen, antraege } = anwendung();
    const erst = k.akt.stelleAntrag(stelle);
    expect(k.melde).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect((await erst).fehler).toMatch(/Noch nicht gespeichert/);
    expect(k.melde).not.toHaveBeenCalled();
    expect(lagen.length).toBe(1);
    geht = true;
    const zweit = k.akt.stelleAntrag(stelle);
    await vi.advanceTimersByTimeAsync(2000);
    expect(await zweit).toBe(true);
    expect(antraege()).toHaveLength(1);
    expect(rumpfe).toHaveLength(1);
    expect(k.melde.mock.calls).toEqual([["Antrag abgesendet."]]);
  });
});

describe("Kernfixes: Tausch-Dedup, Pause-Durchreichen, Freigabe-Empfänger", () => {
  it("stelleAntrag (tausch): anderer Partner oder anderer Dienst am selben Tag wird nicht still abgewiesen", async () => {
    const anfragen = [{ id: "r-alt", personId: "p1", status: "offen", typ: "tausch", von: "2026-12-20", bis: "2026-12-20", partnerId: "p2", dienstId: "F" }];
    const mandant = { id: "m1", personen: [], anfragen };
    const k = { sitz: { rolle: "mitarbeiter", person: { id: "p1" }, mandant }, melde: vi.fn(), jetzt: () => "", wer: () => ({}),
      ref: { current: { session: { mandantId: "m1" }, mandanten: [mandant] } },
      mUpd: (fn) => { const n = fn(k.ref.current.mandanten[0]); k.ref.current.mandanten[0] = n; mandant.anfragen = n.anfragen; } };
    k.akt = aktionenPlan(k);
    k.akt.stelleAntrag({ typ: "tausch", von: "2026-12-20", bis: "2026-12-20", partnerId: "p2", dienstId: "F", text: "" });
    k.akt.stelleAntrag({ typ: "tausch", von: "2026-12-20", bis: "2026-12-20", partnerId: "p3", dienstId: "F", text: "" });
    k.akt.stelleAntrag({ typ: "tausch", von: "2026-12-20", bis: "2026-12-20", partnerId: "p2", dienstId: "S", text: "" });
    expect(mandant.anfragen).toHaveLength(3);
    expect(k.melde).toHaveBeenCalledWith("Dieser Antrag liegt bereits offen vor.");
  });

  it("bestaetigeZeit (eigene Person): reicht pause an /api/zeit-bestaetigen durch", async () => {
    const bodies = [];
    vi.stubGlobal("fetch", async (_u, o) => { bodies.push(JSON.parse(o.body)); return antwort(200, { ok: true, eintrag: {} }); });
    const k = aktionen();
    expect(await k.akt.bestaetigeZeit("p1", "2026-12-01", "06:00", "15:00", "Übergabe", undefined, 45)).toBe(true);
    expect(bodies[0]).toMatchObject({ datum: "2026-12-01", start: "06:00", ende: "15:00", grund: "Übergabe", pause: 45 });
  });

  it("freigeben: schließt anonymisierte Personen als Empfänger aus", () => {
    const m = { id: "m1", dienstarten: [], einheiten: [], abwesenheiten: [], abweichungen: {}, freigaben: {}, planstaende: {}, nachrichten: [],
      personen: [
        { id: "p1", vorname: "A", nachname: "Aktiv", rolle: "mitarbeiter" },
        { id: "p2", vorname: "X", nachname: "Anon", rolle: "mitarbeiter", anonym: true },
      ] };
    let ergebnis = null;
    const k = { sitz: { rolle: "leitung", person: { id: "p1", vorname: "A", nachname: "Aktiv" }, mandant: m },
      melde: vi.fn(), jetzt: () => "", wer: () => ({}), ref: { current: { session: { mandantId: "m1" }, mandanten: [m] } },
      mUpd: (fn) => { ergebnis = fn(m); } };
    aktionenPlan(k).freigeben("2026-12");
    expect(ergebnis.nachrichten.map((n) => n.personId)).toEqual(["p1"]);
  });
});
