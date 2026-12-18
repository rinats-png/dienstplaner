/* ==========================================================================
   STEMPELN UNTER STÖRUNG — Puffer und Nachsenden (WP-07)

   1. Sendet ein anderer Lauf (Vordergrund, Netz zurück, Zeitgeber) den gerade
      abgelegten Stempel zuerst, meldet das Tippen nicht „offline gespeichert“.
   2. 401 beim Nachsenden beendet die Sitzung; kein Sendeversuch im
      Sekundentakt, der Stempel bleibt liegen.
   3. Bleibt der Antwortrumpf aus, greift die Zeitgrenze von 20 s auch dort.
   4. Start mit gemerktem Bestand (Server nicht erreichbar): Wartendes wird
      ohne weiteres Ereignis nachgesendet.

   Aufruf: npx vitest run pruefungen/stoerung-stempeln.test.js
   ========================================================================== */
import { describe, it, expect, afterEach, vi } from "vitest";

const speicher = () => { const m = new Map(); return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null,
  getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() }; };
const antwort = (status, d, kopf = {}) => new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json", ...kopf } });
const quittung = (b) => antwort(200, { ok: true, art: b.art, datum: "2026-12-12", zeit: "06:00", markierungen: [], eintrag: {} });

/** Frisch geladene, angemeldete Speicherschicht; `stempeln(rumpf, opt)` spielt den Server für /api/stempeln. */
async function angemeldet({ stempeln, ausSpeicher = false }) {
  vi.resetModules();
  vi.stubGlobal("localStorage", speicher());
  vi.stubGlobal("sessionStorage", speicher());
  const lage = { stempeln, ausSpeicher, gesendet: [] };
  vi.stubGlobal("fetch", vi.fn(async (url, opt = {}) => {
    if (url === "/api/anmelden") return antwort(200, { token: "t-nur-zum-pruefen", name: "B", rolle: "mitarbeiter" });
    if (url === "/api/bestand") return antwort(200, { bestand: null, etag: "e", rolle: "mitarbeiter", person: "a1", inhaber: "i1" },
      lage.ausSpeicher ? { "x-centric-offline": "ja" } : {});
    if (url === "/api/stempeln") { const b = JSON.parse(opt.body); lage.gesendet.push(b); return lage.stempeln(b, opt); }
    return antwort(200, {});
  }));
  const SP = await import("../src/speicher.js");
  await SP.anmelden("code-nur-zum-pruefen", false);
  return { SP, lage };
}
async function aktion(melde) {
  const { aktionenZeiterfassung } = await import("../src/app/aktionen/zeiterfassung.js");
  return aktionenZeiterfassung({ melde, ref: { current: null }, sitz: {}, stempelUebernehmen: async () => {} });
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("Meldung nach dem Tippen, wenn ein anderer Lauf schneller war", () => {
  /* Wie ein focus-Ereignis zwischen Ablegen und Senden: Der andere Lauf steht vor dem der Aktion in der Reihe. */
  const dazwischen = (SP) => { let einmal = false; SP.stempelBeobachten((l) => {
    if (!einmal && l.some((e) => e.zustand === "wartet")) { einmal = true; SP.stempelSenden(); } }); };

  it("schon bestätigt: keine Meldung „vorläufig (offline gespeichert)“", async () => {
    const { SP, lage } = await angemeldet({ stempeln: async (b) => quittung(b) });
    await SP.lies();
    dazwischen(SP);
    const melde = vi.fn();
    await (await aktion(melde)).stempeln("a1", "2026-12-12", "start", null);
    expect(lage.gesendet).toHaveLength(1);
    expect(melde).not.toHaveBeenCalled();
  });

  it("schon abgelehnt: die Absage wird gemeldet", async () => {
    const { SP } = await angemeldet({ stempeln: async () => antwort(409, { fehler: "Für diesen Tag ist schon eingestempelt.", code: "STEMPEL_SCHON_EINGESTEMPELT" }) });
    await SP.lies();
    dazwischen(SP);
    const melde = vi.fn();
    await (await aktion(melde)).stempeln("a1", "2026-12-12", "start", null);
    expect(melde.mock.calls).toEqual([["Stempel abgelehnt: Für diesen Tag ist schon eingestempelt."]]);
  });
});

describe("401 beim Nachsenden", () => {
  it("beendet die Sitzung, der Stempel bleibt, nichts wird im Sekundentakt wiederholt", async () => {
    const { SP, lage } = await angemeldet({ stempeln: async () => antwort(401, { fehler: "Nicht angemeldet." }) });
    await SP.lies();
    const ende = vi.fn();
    SP.beiSitzungsende(ende);
    await SP.stempelErfassen("2026-12-12", "start", null);
    vi.useFakeTimers();
    const lauf = await SP.stempelSenden({ sofort: true });
    expect(lauf.angehalten).toBe("abgemeldet");
    await vi.advanceTimersByTimeAsync(60000);
    expect(lage.gesendet).toHaveLength(1);
    expect(ende).toHaveBeenCalledTimes(1);
    const PUF = await import("../src/stempelpuffer.js");
    expect((await PUF.speicherLokal(localStorage).alle()).map((e) => e.zustand)).toEqual(["wartet"]);
  });
});

describe("Antwort kommt, der Rumpf nicht", () => {
  it("nach 20 s abgebrochen: der Stempel wartet und geht mit derselben Kennung erneut hinaus", async () => {
    const haengt = async (b, opt) => ({ status: 200, headers: new Headers(),
      json: () => new Promise((_, nein) => opt.signal.addEventListener("abort", () => nein(new Error("abgebrochen")))) });
    const { SP, lage } = await angemeldet({ stempeln: haengt });
    await SP.lies();
    const ev = await SP.stempelErfassen("2026-12-12", "start", null);
    vi.useFakeTimers();
    let lauf = null;
    SP.stempelSenden({ sofort: true }).then((l) => { lauf = l; });
    await vi.advanceTimersByTimeAsync(20500);
    expect(lauf && lauf.ergebnisse[ev.id].art).toBe("wartet");
    lage.stempeln = async (b) => quittung(b);
    expect((await SP.stempelSenden({ sofort: true })).ergebnisse[ev.id].art).toBe("ok");
    expect(lage.gesendet.map((b) => b.clientEventId)).toEqual([ev.id, ev.id]);
  });
});

describe("Neustart mit wartendem Stempel, Bestand nur aus dem Speicher des Dienstarbeiters", () => {
  it("sendet nach, sobald der Server wieder antwortet — ohne online oder focus", async () => {
    const { SP, lage } = await angemeldet({ stempeln: async (b) => quittung(b), ausSpeicher: true });
    await SP.lies();
    await SP.stempelErfassen("2026-12-12", "start", null);
    vi.useFakeTimers();
    SP.stempelSyncEinrichten(() => {});
    await SP.lies();
    await vi.advanceTimersByTimeAsync(5000);
    expect(lage.gesendet).toHaveLength(1);
  });
});
