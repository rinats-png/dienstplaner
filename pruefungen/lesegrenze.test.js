/* ==========================================================================
   Lesezugriffe begrenzen (server/lib/lesegrenze.mjs)

   - Budget aus der Heapgrenze zur Laufzeit; eine Anfrage läuft immer; der Reihe nach; kurze Reihe; Absage LESEN_BELEGT.
   - Handler: Ist das Budget belegt, antworten GET /api/bestand mit 503 LESEN_BELEGT und PUT /api/bestand mit 503
     SPEICHERN_BELEGT, jeweils mit Retry-After — gelesen und geschrieben wird nichts, die Sitzung bleibt. Danach dieselbe
     Antwort wie ohne Begrenzung.
   - Oberfläche (src/speicher.js): lies() wiederholt nach Retry-After und bleibt angemeldet; ein abgewiesener PUT bleibt
     ausstehend und geht mit „noch einmal senden“ durch.
   Nur synthetische Daten, feste Uhr.
   Aufruf: npx vitest run pruefungen/lesegrenze.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000", RAUM = "lesegrenze";
let wurzel, laden, daten, B, L, sitzungAnlegen, nr = 0, TOKEN = "";
const MB = 1024 * 1024;

const anfrage = async (pfad, { methode = "GET", rumpf, token = TOKEN } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.48.${Math.floor(nr / 250)}.${nr % 250}`,
    authorization: `Bearer ${token}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text(); let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, retryAfter: a.headers.get("retry-after"), d };
};
const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const bestand = () => ({ version: 9, stand: 1, session: null, mandanten: [{ id: "m-l", name: "m-l", status: "aktiv", tarif: "pro",
  einheiten: [{ id: "e1" }], standorte: [], dienstarten: [{ id: "F", name: "F" }], personen: [person("el", "leitung"), person("em", "mitarbeiter")],
  abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [] }] });
const speicherAttrappe = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null),
  setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

/** Heap-Attrappe: Grenze 100 MB, Grundlast 10 MB → Budget 0,7 · 100 − 10 = 60 MB. */
const heapAttrappe = (genutzt = 10 * MB) => () => ({ heap_size_limit: 100 * MB, used_heap_size: genutzt });
/** Das ganze Budget belegen (eine laufende Anfrage, deren Schätzung alles nimmt). */
const ALLES = 2 ** 50;
const alles = () => L.lesenBelegen(ALLES);

beforeAll(async () => {
  vi.useFakeTimers({ now: new Date("2026-11-14T09:00:00.000Z"), toFake: ["Date"] });   // zeit-ok: feste Uhr der Prüfung
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-lesegrenze-"));
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789" });
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  L = await import("../server/lib/lesegrenze.mjs");
  VORGABE = { ...L.LESEGRENZE };
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  await B.bestandSchreiben(laden(), RAUM, bestand(), { durch: "Prüfung" });
  TOKEN = (await sitzungAnlegen({ bestand: RAUM, name: "Leitung", rolle: "leitung", sitzung: "el", betrieb: 0, mandantId: "m-l", einheit: null },
    3600 * 1000)).token;
}, 60000);
let VORGABE;
afterEach(() => { L.lesegrenzeZuruecksetzen(); Object.assign(L.LESEGRENZE, VORGABE); vi.unstubAllGlobals(); });
afterAll(async () => { vi.useRealTimers(); if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

describe("Budget und Reihe", () => {
  it("Budget aus der Heapgrenze: zwei Anteile zu 25 MB passen, der dritte wartet bis zur Freigabe", async () => {
    L.LESEGRENZE.heap = heapAttrappe();
    const a = await L.lesenBelegen(25 * MB), b = await L.lesenBelegen(25 * MB);
    let c = null;
    const p = L.lesenBelegen(25 * MB).then((f) => { c = f; });
    await Promise.resolve();
    expect(c).toBeNull();
    expect(L.lesegrenzeStand()).toEqual({ laufend: 2, belegt: 50 * MB, wartend: 1 });
    a(); a();                                           // doppelt freigeben wirkt einmal
    await p;
    expect(typeof c).toBe("function");
    expect(L.lesegrenzeStand()).toEqual({ laufend: 2, belegt: 50 * MB, wartend: 0 });
    b(); c();
    expect(L.lesegrenzeStand()).toEqual({ laufend: 0, belegt: 0, wartend: 0 });
  });

  it("eine Anfrage läuft immer, auch über dem Budget; Kosten nach Bestandsgröße, unbekannt = kleine feste Annahme", async () => {
    L.LESEGRENZE.heap = heapAttrappe();
    expect(L.lesekosten(10 * MB)).toBe(10 * MB * L.LESEGRENZE.faktor);
    expect(L.lesekosten(1)).toBe(L.LESEGRENZE.mindest);
    expect(L.lesekosten(undefined)).toBe(L.LESEGRENZE.unbekanntBytes * L.LESEGRENZE.faktor);
    expect(L.lesekosten(undefined)).toBeLessThan(60 * MB);
    const frei = await alles();
    expect(L.lesegrenzeStand().laufend).toBe(1);
    frei();
  });

  it("voller Heap: nichts Neues neben einer laufenden Anfrage", async () => {
    L.LESEGRENZE.heap = heapAttrappe();
    const a = await L.lesenBelegen(5 * MB);
    L.LESEGRENZE.heap = heapAttrappe(79 * MB);
    L.LESEGRENZE.warteMs = 20;
    await expect(L.lesenBelegen(5 * MB)).rejects.toMatchObject({ code: "LESEN_BELEGT" });
    a();
  });

  it("Wartezeit um oder Reihe voll: Absage LESEN_BELEGT mit Wartezeit, vorübergehend", async () => {
    L.LESEGRENZE.heap = heapAttrappe();
    L.LESEGRENZE.warteMs = 20;
    L.LESEGRENZE.reiheMax = 1;
    const frei = await alles();
    const warten = L.lesenBelegen(10 * MB).catch((e) => e);
    const voll = await L.lesenBelegen(10 * MB).catch((e) => e);
    expect(voll.code).toBe("LESEN_BELEGT");
    const e = await warten;
    expect(e.code).toBe("LESEN_BELEGT");
    expect(e.wartet).toBeGreaterThanOrEqual(2);
    expect(B.voruebergehend(e)).toBe(true);
    expect(L.lesegrenzeStand()).toEqual({ laufend: 1, belegt: ALLES, wartend: 0 });
    frei();
  });
});

describe("Größe, Person, Betrieb, Überholen (Review)", () => {
  it("A: Raumgröße von der Platte ohne Lesen; unbekannte Größe sperrt nicht alles", async () => {
    const n = await L.raumGroesse(laden(), RAUM);
    expect(n).toBeGreaterThan(100);
    expect(await L.raumGroesse(laden(), "gibt-es-nicht")).toBe(0);
    expect(await L.raumGroesse({}, "ohne-ablage")).toBeNull();
    L.LESEGRENZE.heap = heapAttrappe();
    const a = await L.lesenBelegen(L.lesekosten(undefined), { sitzung: "a" });
    const b = await L.lesenBelegen(L.lesekosten(undefined), { sitzung: "b" });   // läuft daneben, wartet nicht
    expect(L.lesegrenzeStand()).toMatchObject({ laufend: 2, wartend: 0 });
    a(); b();
  });

  it("B: je Sitzung laufen höchstens jeSitzung, weitere warten; Absage erst bei vielen Wartenden; voller Betrieb sperrt andere nicht", async () => {
    L.LESEGRENZE.heap = heapAttrappe();
    L.LESEGRENZE.warteMs = 50;
    const s = await Promise.all([1, 2, 3].map(() => L.lesenBelegen(1, { sitzung: "s" })));
    let vierte = null;
    const p4 = L.lesenBelegen(1, { sitzung: "s" }).then((f) => { vierte = f; });
    await Promise.resolve();
    expect(vierte).toBeNull();                                   // wartet statt Absage
    expect(L.lesegrenzeStand()).toMatchObject({ laufend: 3, wartend: 1 });
    await expect(L.lesenBelegen(1, { sitzung: "t" })).resolves.toBeTypeOf("function");   // andere Sitzung zieht vorbei
    s[0]();
    await p4;
    expect(typeof vierte).toBe("function");
    L.LESEGRENZE.jeSitzungWartend = 1;
    const w = L.lesenBelegen(1, { sitzung: "s" }).catch((e) => e);
    await expect(L.lesenBelegen(1, { sitzung: "s" })).rejects.toMatchObject({ code: "LESEN_BELEGT" });
    s[1](); await w;
    L.lesegrenzeZuruecksetzen();
    L.LESEGRENZE.jeBetrieb = 2;
    const frei = await L.lesenBelegen(50 * MB, { sitzung: "x", betrieb: "B1" });
    const ws = [L.lesenBelegen(20 * MB, { sitzung: "p", betrieb: "B1" }).catch((e) => e),
      L.lesenBelegen(20 * MB, { sitzung: "q", betrieb: "B1" }).catch((e) => e)];
    await expect(L.lesenBelegen(20 * MB, { sitzung: "r", betrieb: "B1" })).rejects.toMatchObject({ code: "LESEN_BELEGT" });
    const anderer = L.lesenBelegen(20 * MB, { sitzung: "u", betrieb: "B2" }).catch((e) => e);
    expect(L.lesegrenzeStand().wartend).toBe(3);
    frei();
    await Promise.all([...ws, anderer]);
  });

  it("B: kleine Anfragen ziehen an einer großen vorbei, aber nur ueberholenMax-mal", async () => {
    L.LESEGRENZE.heap = heapAttrappe();
    L.LESEGRENZE.warteMs = 200;
    const lauf = await L.lesenBelegen(40 * MB, { sitzung: "l" });
    let gross = null;
    const g = L.lesenBelegen(40 * MB, { sitzung: "g" }).then((f) => { gross = f; });
    const klein = [];
    for (let i = 0; i < L.LESEGRENZE.ueberholenMax; i++) klein.push(await L.lesenBelegen(4 * MB, { sitzung: `k${i}` }));
    let spaet = null;
    const s = L.lesenBelegen(4 * MB, { sitzung: "spaet" }).then((f) => { spaet = f; });
    await Promise.resolve();
    expect(spaet).toBeNull();                              // die große geht jetzt vor
    lauf(); for (const f of klein) f();
    await g;
    expect(typeof gross).toBe("function");
    await s;
    expect(typeof spaet).toBe("function");
    gross(); spaet();
  });

  it("C: läuft die Wartezeit der ersten ab, rückt die Reihe nach", async () => {
    L.LESEGRENZE.heap = heapAttrappe();
    L.LESEGRENZE.warteMs = 30;
    L.LESEGRENZE.ueberholenMax = 0;
    const lauf = await L.lesenBelegen(40 * MB, { sitzung: "l" });
    const erste = L.lesenBelegen(40 * MB, { sitzung: "e" }).catch((e) => e);
    await new Promise((r) => setTimeout(r, 10));
    const zweite = L.lesenBelegen(10 * MB, { sitzung: "z" });
    expect((await erste).code).toBe("LESEN_BELEGT");
    const f = await zweite;                                // vor ihrer eigenen Wartezeit zugelassen
    expect(typeof f).toBe("function");
    f(); lauf();
  });
});

describe("Handler", { timeout: 60000 }, () => {
  it("GET und PUT bei belegtem Budget: 503 mit Retry-After, nichts geschrieben, Sitzung bleibt; danach dieselbe Antwort", async () => {
    const vorher = await anfrage("/api/bestand");
    expect(vorher.status, vorher.roh).toBe(200);
    expect(L.lesegrenzeStand().laufend).toBe(0);           // nach der Antwort freigegeben
    L.LESEGRENZE.warteMs = 20; L.LESEGRENZE.warteSchreibenMs = 20;
    const frei = await alles();
    const g = await anfrage("/api/bestand");
    expect(g.status).toBe(503);
    expect(g.d.code).toBe("LESEN_BELEGT");
    expect(Number(g.retryAfter)).toBeGreaterThanOrEqual(2);
    const neu = vorher.d.bestand;
    neu.mandanten[0].abweichungen = { "em|2026-11-20": "F" };
    const p = await anfrage("/api/bestand", { methode: "PUT", rumpf: { bestand: neu, etag: vorher.d.etag, durch: "Prüfung" } });
    expect(p.status).toBe(503);
    expect(p.d.code).toBe("SPEICHERN_BELEGT");
    expect(p.d.text).toMatch(/nichts gespeichert/);
    expect(Number(p.retryAfter)).toBeGreaterThanOrEqual(2);
    expect((await B.bestandLesenStreng(laden(), RAUM)).bestand.mandanten[0].abweichungen).toEqual({});
    frei();
    const nachher = await anfrage("/api/bestand");
    expect(nachher.status).toBe(200);
    expect(nachher.roh).toBe(vorher.roh);
    const p2 = await anfrage("/api/bestand", { methode: "PUT", rumpf: { bestand: neu, etag: vorher.d.etag, durch: "Prüfung" } });
    expect(p2.status, p2.roh).toBe(200);
    expect(L.lesegrenzeStand()).toEqual({ laufend: 0, belegt: 0, wartend: 0 });
  });

  it("Oberflächenstart mit 8 parallelen Abrufen + 2 Reiter: kein 503 bei freiem Budget", async () => {
    const zweiter = (await sitzungAnlegen({ bestand: RAUM, name: "Leitung", rolle: "leitung", person: "el", betrieb: 0, mandantId: "m-l",
      einheit: null }, 3600 * 1000)).token;
    const pfade = ["/api/bestand", "/api/bestand", "/api/gesundheit-gibt-es-nicht", "/api/bestand", "/api/bestand",
      "/api/bestand", "/api/bestand", "/api/bestand"];
    const alle = await Promise.all([TOKEN, zweiter].flatMap((t) => pfade.map((p) => anfrage(p, { token: t }))));
    expect(alle.filter((a) => a.status === 503)).toEqual([]);
    expect(alle.filter((a) => a.status === 200).length).toBe(14);
    expect(L.lesegrenzeStand()).toEqual({ laufend: 0, belegt: 0, wartend: 0 });
  });

  it("wartet kurz statt abzusagen, wenn das Budget rechtzeitig frei wird", async () => {
    const frei = await alles();
    const g = anfrage("/api/bestand");
    await new Promise((r) => setTimeout(r, 30));
    expect(L.lesegrenzeStand().wartend).toBe(1);
    frei();
    expect((await g).status).toBe(200);
  });
});

describe("Oberfläche (src/speicher.js) gegen den Handler", { timeout: 60000 }, () => {
  /** Ein Reiter: eigene Modulinstanz, fetch → echter Handler. */
  async function reiter() {
    vi.resetModules();
    vi.stubGlobal("sessionStorage", (() => { const s = speicherAttrappe(); s.setItem("centric:token", TOKEN); return s; })());
    vi.stubGlobal("localStorage", speicherAttrappe());
    vi.stubGlobal("window", { addEventListener: () => {} });
    vi.stubGlobal("document", { visibilityState: "visible", addEventListener: () => {} });
    vi.stubGlobal("fetch", async (url, opt = {}) => {
      nr += 1;
      const kopf = { ...(opt.headers || {}), host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.49.${Math.floor(nr / 250) % 250}.${nr % 250}` };
      return daten(new Request(`http://${WIRT}${url}`, { method: opt.method || "GET", headers: kopf, ...(opt.body ? { body: opt.body } : {}) }), {});
    });
    return await import("../src/speicher.js");
  }

  it("lesenMitWiederholung: höchstens dreimal nach Retry-After, nur bei LESEN_BELEGT", async () => {
    const SP = await reiter();
    const gewartet = [];
    let n = 0;
    const holen = async () => (++n <= 5 ? { status: 503, daten: { code: "LESEN_BELEGT" }, retryAfter: "4" } : { status: 200, daten: {} });
    const r = await SP.lesenMitWiederholung(holen, { warten: async (ms) => { gewartet.push(ms); }, zufall: () => 0 });
    expect(r.status).toBe(503);
    expect(gewartet).toEqual([4000, 4000, 4000]);
    n = 0;
    const anders = await SP.lesenMitWiederholung(async () => { n += 1; return { status: 503, daten: { code: "BESTAND_UNLESBAR" } }; },
      { warten: async () => { throw new Error("nicht warten"); } });
    expect(anders.status).toBe(503);
    expect(n).toBe(1);
  });

  it("lies() bei belegtem Budget: wiederholt, bleibt angemeldet, liest denselben Bestand", async () => {
    const SP = await reiter();
    L.LESEGRENZE.warteMs = 20;
    const frei = await alles();
    const p = SP.lies();
    await new Promise((r) => setTimeout(r, 300));
    frei();
    const g = await p;
    expect(SP.angemeldet()).toBe(true);
    expect(g.bestand.mandanten[0].id).toBe("m-l");
  });

  it("PUT bei belegtem Budget: bleibt ausstehend (nichts verloren), angemeldet; erneutes Senden speichert", async () => {
    const SP = await reiter();
    const g = await SP.lies();
    const fehler = [];
    L.LESEGRENZE.warteMs = 20; L.LESEGRENZE.warteSchreibenMs = 20;
    const frei = await alles();
    const db = { ...g.bestand, mandanten: g.bestand.mandanten.map((m) => ({ ...m, abweichungen: { ...m.abweichungen, "em|2026-11-21": "F" } })) };
    await SP.schreib(db, { durch: "Prüfung", sofort: true, onFehler: (l) => fehler.push(l) });
    await SP.schreibenAbschliessen();
    expect(SP.angemeldet()).toBe(true);
    /* Seit 15.12.2026 (Entscheidung 3): 503 SPEICHERN_BELEGT heißt in der Leiste „zu viele Anfragen“, nicht „Fehler auf der Gegenseite“. */
    expect(SP.ausstehend()).toMatchObject({ art: "zuViel" });
    expect((await B.bestandLesenStreng(laden(), RAUM)).bestand.mandanten[0].abweichungen["em|2026-11-21"]).toBeUndefined();
    frei();
    expect(await SP.nochmalSchreiben()).toEqual({ ok: true });
    expect(SP.ausstehend()).toBeNull();
    expect((await B.bestandLesenStreng(laden(), RAUM)).bestand.mandanten[0].abweichungen["em|2026-11-21"]).toBe("F");
  });
});
