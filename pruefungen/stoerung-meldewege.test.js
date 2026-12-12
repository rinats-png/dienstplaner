/* ==========================================================================
   STÖRUNGEN der eigenen Meldewege (Zeit bestätigen, Korrekturantrag, Krankmeldung): Netzfehler, Absage, hängende
   Antwort, Doppelklick. Es darf nichts verloren gehen, nichts doppelt entstehen und nichts als gespeichert gelten,
   was nicht bestätigt ist.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import * as SP from "../src/speicher.js";
import { aktionenPlan } from "../src/app/aktionen/plan.js";
import { zeitAbsenden } from "../src/ansichten/selbstauskunft.jsx";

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
  it("401, 429, 500: der Grund des Servers bzw. der feste Satz", async () => {
    for (const [status, d, text] of [[401, { fehler: "Nicht angemeldet." }, /Nicht angemeldet/], [429, { fehler: "Zu viele Anfragen." }, /Zu viele/],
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
    await zeitAbsenden(wert, (w) => k.akt.bestaetigeZeit("p1", w.datum, w.start, w.ende, w.grund), setze);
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
