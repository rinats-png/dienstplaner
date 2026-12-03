/* ==========================================================================
   IMP-6 Planwirkung, Vorbedingung 5 vor AN (Befund 5, Review #431): Offline-Merker

   src/speicher.js (lies) darf die Planwirkung (`schichtmodellWirkung`) und den vom
   Server gerechneten Dienst der Teilrollen (`schichtfolgeServer`) NUR aus einer
   echten Antwort des Servers übernehmen, nie aus dem Speicher des Dienstarbeiters
   (Kopf `x-centric-offline: ja`). Sonst rechnete ein Client, der offline startet,
   nach dem Abschalten des Schalters weiter mit den Modellen.

   O1  Kaltstart offline mit gemerkter Antwort „an" → Wirkung aus, kein Serverdienst,
       kein Kopf x-centric-schichtfolge.
   O2  Frisch „an", danach eine gemerkte Antwort ohne Angabe → bleibt beim zuletzt
       frisch Gemeldeten (die gemerkte Antwort ist keine Quelle, auch nicht für „aus").
   O3  Frisch „an", danach frisch ohne Angabe → aus (Abschalten wirkt beim nächsten
       echten Lesen).
   O4  Teilrolle: Serverdienst nur aus frischer Antwort.
   Kein Server, kein Netz: fetch liefert feste Antworten.
   Aufruf: npx vitest run pruefungen/imp6-offline-merker.test.js
   ========================================================================== */

import { describe, it, expect, afterEach, vi } from "vitest";

const speicherAttrappe = (vorab = {}) => { const m = new Map(Object.entries(vorab)); return { getItem: (k) => (m.has(k) ? m.get(k) : null),
  setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() }; };

const TAG = "2026-12-03";
const FOLGE = { von: TAG, bis: TAG, personen: { p2: ["F"] } };
const AB = "2000-01-01";
const grund = { bestand: { mandanten: [] }, etag: "1", rolle: "planer", person: null, betrieb: 0, name: "Prüfung",
  schreiben: "voll", inhaber: null, merkenErlaubt: false };

/** Antworten der Reihe nach: { daten, offline } — offline = aus dem Speicher des Dienstarbeiters. */
let folge = [];
const kopfe = [];
function fetchStub() {
  vi.stubGlobal("fetch", async (url, opt = {}) => {
    kopfe.push({ url, kopf: { ...(opt.headers || {}) } });
    if (url !== "/api/bestand") return new Response("{}", { status: 404, headers: { "content-type": "application/json" } });
    const n = folge.shift();
    return new Response(JSON.stringify({ ...grund, ...n.daten }), { status: 200,
      headers: { "content-type": "application/json", ...(n.offline ? { "x-centric-offline": "ja" } : {}) } });
  });
}
async function oberflaeche() {
  vi.resetModules();
  vi.stubGlobal("sessionStorage", speicherAttrappe({ "centric:token": "t-pruefung" }));
  vi.stubGlobal("localStorage", speicherAttrappe());
  fetchStub();
  const SP = await import("../src/speicher.js");
  const F = await import("../server/lib/fachpruefung.mjs");   // dieselbe Modulinstanz wie in speicher.js
  return { SP, F };
}

afterEach(() => { folge = []; kopfe.length = 0; vi.unstubAllGlobals(); });

describe("IMP-6 Offline-Merker (Vorbedingung 5)", () => {
  it("O1 Kaltstart offline: eine gemerkte Antwort mit Wirkung schaltet nichts ein", async () => {
    const { SP, F } = await oberflaeche();
    folge = [{ offline: true, daten: { schichtmodellWirkung: true, schichtmodellWirkungAb: AB, schichtfolgeServer: FOLGE } }];
    const g = await SP.lies();
    expect(g.ausSpeicher).toBe(true);
    expect(F.schichtmodellWirkungAktiv()).toBe(false);
    expect(F.schichtfolgeServerAktiv()).toBe(false);
  });

  it("O2 frisch an, dann gemerkt ohne Angabe: bleibt beim zuletzt frisch Gemeldeten", async () => {
    const { SP, F } = await oberflaeche();
    folge = [{ offline: false, daten: { schichtmodellWirkung: true, schichtmodellWirkungAb: AB } }, { offline: true, daten: {} }];
    await SP.lies();
    expect(F.schichtmodellWirkungAktiv()).toBe(true);
    await SP.lies();
    expect(F.schichtmodellWirkungAktiv()).toBe(true);
  });

  it("O3 frisch an, dann frisch ohne Angabe: aus", async () => {
    const { SP, F } = await oberflaeche();
    folge = [{ offline: false, daten: { schichtmodellWirkung: true, schichtmodellWirkungAb: AB } }, { offline: false, daten: {} }];
    await SP.lies();
    expect(F.schichtmodellWirkungAktiv()).toBe(true);
    await SP.lies();
    expect(F.schichtmodellWirkungAktiv()).toBe(false);
  });

  it("O5 P2-27: Wirkung nur mit gültigem Stichtag des Servers; der Stichtag wird übernommen", async () => {
    const { SP, F } = await oberflaeche();
    folge = [
      { offline: false, daten: { schichtmodellWirkung: true } },                                   // ohne Stichtag: aus
      { offline: false, daten: { schichtmodellWirkung: true, schichtmodellWirkungAb: "2027-02-30" } }, // kein Kalendertag: aus
      { offline: false, daten: { schichtmodellWirkung: true, schichtmodellWirkungAb: "2027-01-10" } },
    ];
    await SP.lies();
    expect(F.schichtmodellWirkungAktiv()).toBe(false);
    await SP.lies();
    expect(F.schichtmodellWirkungAktiv()).toBe(false);
    await SP.lies();
    expect(F.schichtmodellWirkungAktiv()).toBe(true);
    expect(F.schichtmodellStichtag()).toBe("2027-01-10");
    expect(F.schichtmodellWirkungAm("2027-01-09")).toBe(false);
    expect(F.schichtmodellWirkungAm("2027-01-10")).toBe(true);
  });

  it("O4 Teilrolle: Serverdienst nur aus frischer Antwort; gemerkt weder ein noch aus", async () => {
    const { SP, F } = await oberflaeche();
    const ma = { rolle: "mitarbeiter", person: "p1" };
    folge = [
      { offline: true, daten: { ...ma, schichtfolgeServer: FOLGE } },     // Kaltstart offline: keine Quelle
      { offline: false, daten: { ...ma, schichtfolgeServer: FOLGE } },    // frisch: übernommen
      { offline: true, daten: { ...ma } },                                // gemerkt ohne Angabe: bleibt
      { offline: false, daten: { ...ma } },                               // frisch ohne Angabe: weg
    ];
    await SP.lies();
    expect(F.schichtfolgeServerAktiv()).toBe(false);
    await SP.lies();
    expect(F.schichtfolgeServerAktiv()).toBe(true);
    await SP.lies();
    expect(F.schichtfolgeServerAktiv()).toBe(true);
    await SP.lies();
    expect(F.schichtfolgeServerAktiv()).toBe(false);
  });
});
