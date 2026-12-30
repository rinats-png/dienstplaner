/* ==========================================================================
   P18-13 Befund F-1 — Entwurfsweg und eigene Speicherwarteschlange

   Befund (E2E W24, docs/acc45/P18-SCHNITT.md P18-13): Wartet ein eigener PUT noch im Zeitgeber von src/speicher.js (etwa
   das Schließen der Tour, `personen[].tour` im Kern), und die Planung setzt gleich danach eine Zelle in den Entwurf, dann
   schreibt POST /api/plan-entwurf `entwuerfe`/`entwurfAbweichungen` (ebenfalls Kern) und hebt den Stand an. Der wartende
   PUT geht danach mit dem ETag von VOR dem Entwurf hinaus; der Drei-Wege-Abgleich (server/lib/bestand.mjs) sieht den
   Kern auf beiden Seiten geändert → 409 `kernBetroffen`, „Gleichzeitig bearbeitet“ — gegen die eigene Änderung.
   Behebung: Der Entwurfsweg (entwurfsweg.js, entwurfsansicht.js) schließt vor dem POST die eigene Warteschlange ab
   (SP.schreibenAbschliessen); steht danach noch etwas aus (Konflikt, Netz), geht nichts in den Entwurf.
   Die Konflikterkennung bleibt: Hat eine andere Person inzwischen den Kern geändert, endet der eigene PUT weiter in 409.

   Echter Client (src/speicher.js, eigene Modulinstanz je Reiter) gegen den echten Handler (fetch auf daten() umgeleitet,
   Dateiablage); Schalter nur per Modul-Attrappe in diesem Testprozess. Seed aus e2e/entwurf-seed.mjs. Alles synthetisch.
   ========================================================================== */
// zeit-ok: feste Uhr (nur Date) auf dem Abnahmetag der E2E (e2e/zeitbasis.mjs); die Zeitgeber von speicher.js laufen echt.

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.mock("../server/lib/entwurfsmodell.mjs", async (original) => ({ ...(await original()), ENTWURFSMODELL_AN: true }));

const WIRT = "127.0.0.1:3000";
let wurzel, laden, daten, B, sitzungAnlegen, E, seed;
let raumNr = 0, RAUM = "", nr = 0;
const TOKEN = {};
const PUTS = [];

const speicherAttrappe = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null),
  setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() }; };

async function neuerRaum() {
  RAUM = `p18-13-f1-${++raumNr}`;
  PUTS.length = 0;
  const EM = await import("../server/lib/entwurfsmodell.mjs");
  const { baueLeerenBetrieb } = await import("../server/lib/leerbetrieb.mjs");
  const g = seed.entwurfBestand({ baueLeerenBetrieb, planInhaltHash: EM.planInhaltHash, aufgeloesterMonat: EM.aufgeloesterMonat,
    dienstzeitenFuerVersion: EM.dienstzeitenFuerVersion });
  /* Wie ohne den Umweg des Seeds: die Tour der Planung ist noch offen. */
  for (const p of g.mandanten[0].personen) delete p.tour;
  await B.bestandSchreiben(laden(), RAUM, g, { durch: "Prüfung" });
  for (const [k, p, rolle] of [["PL", "pl1", "planer"], ["LT", "l1", "leitung"]]) {
    TOKEN[k] = (await sitzungAnlegen({ bestand: RAUM, name: `Stab ${p}`, rolle, person: p, betrieb: 0,
      mandantId: "m-entwurf", einheit: null }, 2 * 3600 * 1000)).token;
  }
}
const gespeichert = async () => (await B.bestandLesen(laden(), RAUM)).bestand.mandanten[0];

/** Ein Reiter: eigene Modulinstanz von speicher.js und entwurfsweg.js; fetch → echter Handler. */
async function reiter(k) {
  vi.resetModules();
  vi.stubGlobal("sessionStorage", (() => { const s = speicherAttrappe(); s.setItem("centric:token", TOKEN[k]); return s; })());
  vi.stubGlobal("localStorage", speicherAttrappe());
  vi.stubGlobal("window", { addEventListener: () => {} });
  vi.stubGlobal("document", { visibilityState: "visible", addEventListener: () => {} });
  vi.stubGlobal("fetch", async (url, opt = {}) => {
    nr += 1;
    const methode = opt.method || "GET";
    const kopf = { ...(opt.headers || {}), host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.51.${Math.floor(nr / 250) % 250}.${nr % 250}` };
    if (methode === "PUT") PUTS.push({ token: String(new Headers(opt.headers || {}).get("authorization") || "").replace(/^Bearer /, ""), url });
    return daten(new Request(`http://${WIRT}${url}`, { method: methode, headers: kopf, ...(opt.body ? { body: opt.body } : {}) }), {});
  });
  const SP = await import("../src/speicher.js");
  const W = await import("../src/lib/entwurfsweg.js");
  const g = await SP.lies();
  SP.teilwegUebernehmen(g.teilAntwort);
  const pid = k === "PL" ? "pl1" : "l1";
  const r = { SP, W, konflikt: [], fehler: [], meldungen: [], posts: [] };
  r.db = { ...g.bestand, session: { mandantId: "m-entwurf", personId: pid } };
  const person = r.db.mandanten[0].personen.find((p) => p.id === pid);
  /* Kontext der Aktionen wie in App.jsx: serverstandNachladen liest nur ohne Ausstehendes nach, sonst wird gespiegelt. */
  r.k = { ref: { get current() { return r.db; } }, sitz: { person, rolle: person.rolle, mandant: r.db.mandanten[0] },
    melde: (t) => r.meldungen.push(t), wer: () => ({ personId: pid, name: "Stab", rolle: person.rolle }),
    mUpd: (fn) => { r.db = { ...r.db, mandanten: r.db.mandanten.map((m) => (m.id === "m-entwurf" ? fn(m) : m)) }; },
    serverstandNachladen: async (spiegeln) => {
      if (!SP.schreibenAusstehend()) {
        const neu = await SP.lies();
        SP.teilwegUebernehmen(neu.teilAntwort);
        r.db = { ...neu.bestand, session: r.db.session };
        return;
      }
      r.db = spiegeln(r.db);
    } };
  r.opt = { durch: `Stab ${pid}`, onKonflikt: (d) => r.konflikt.push(d), onFehler: (l) => r.fehler.push(l) };
  /** Eigene Änderung am Kern (Tour schließen) — wartet im Zeitgeber wie der Speicher-Effekt von App.jsx. */
  r.tourSchliessen = () => {
    r.db = { ...r.db, mandanten: r.db.mandanten.map((m) => ({ ...m,
      personen: m.personen.map((p) => (p.id === pid ? { ...p, tour: { fertig: true } } : p)) })) };
    return SP.schreib(r.db, r.opt);
  };
  return r;
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-14T09:00:00.000Z"));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p18-13-f1-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  seed = await import("../e2e/entwurf-seed.mjs");
  E = await import("../server/lib/entwurfsmodell.mjs");
}, 60000);
afterEach(() => { vi.unstubAllGlobals(); });
afterAll(async () => { vi.useRealTimers(); if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

describe("F-1 eigener wartender PUT und Entwurfsweg", { timeout: 120000 }, () => {
  it("Vorbedingung: Schalter in diesem Testprozess an, Raum aktiviert", async () => {
    expect(E.ENTWURFSMODELL_AN).toBe(true);
    await neuerRaum();
    const m = await gespeichert();
    expect(m.freigaben[seed.ENTWURF_YM].stand).toBe(1);
    expect(m.personen.find((p) => p.id === "pl1").tour).toBeUndefined();
  });

  it("Tour schließen (PUT wartet), dann Zelle in den Entwurf: kein 409, beides gespeichert, nichts steht aus", async () => {
    await neuerRaum();
    const pl = await reiter("PL");
    await pl.tourSchliessen();
    expect(pl.SP.schreibenAusstehend(), "PUT wartet im Zeitgeber").toBe(true);
    await pl.W.zelleSetzen(pl.k, { pid: "a1", d: seed.TAG_ENTWURF, wert: "-" }, () => { throw new Error("bisheriger Weg"); });
    await pl.SP.schreibenAbschliessen();
    expect(pl.konflikt, "kein „Gleichzeitig bearbeitet“ gegen die eigene Änderung").toEqual([]);
    expect(pl.SP.ausstehend()).toBeNull();
    expect(pl.SP.schreibenAusstehend()).toBe(false);
    expect(pl.meldungen.at(-1)).toMatch(/^Im Entwurf gespeichert/);
    const m = await gespeichert();
    expect(m.personen.find((p) => p.id === "pl1").tour).toEqual({ fertig: true });
    expect(Object.keys(m.entwurfAbweichungen)).toEqual([`a1|${seed.TAG_ENTWURF}`]);
    /* Der nachgeladene Stand trägt die Marke des Entwurfs; ein weiterer PUT geht mit dem frischen ETag durch. */
    expect(typeof pl.db.mandanten[0].entwuerfe[seed.ENTWURF_YM].marke).toBe("string");
    pl.db = { ...pl.db, mandanten: pl.db.mandanten.map((x) => ({ ...x, einstellungen: { ...(x.einstellungen || {}), reihenfolge: "wunsch" } })) };
    await pl.SP.schreib(pl.db, { ...pl.opt, sofort: true });
    expect(pl.konflikt).toEqual([]);
    expect((await gespeichert()).einstellungen.reihenfolge).toBe("wunsch");
  });

  it("mehrere Tage (zellenSetzen) und Entwurfsansicht (verwerfen) mit wartendem PUT: kein 409", async () => {
    await neuerRaum();
    const pl = await reiter("PL");
    await pl.tourSchliessen();
    const zellen = [{ person: "a1", tag: seed.TAG_ENTWURF, wert: "-" }, { person: "a2", tag: seed.TAG_ENTWURF, wert: "-" }];
    const aus = await pl.W.zellenSetzen(pl.k, zellen, () => { throw new Error("bisheriger Weg"); }, pl.W.FOLGE_MEHRFACH);
    await pl.SP.schreibenAbschliessen();
    expect(pl.konflikt).toEqual([]);
    expect([...aus.nicht]).toEqual([]);
    let m = await gespeichert();
    expect(m.personen.find((p) => p.id === "pl1").tour).toEqual({ fertig: true });
    expect(Object.keys(m.entwurfAbweichungen).sort()).toEqual([`a1|${seed.TAG_ENTWURF}`, `a2|${seed.TAG_ENTWURF}`]);
    /* Wieder eine eigene Änderung am Kern im Zeitgeber, dann „verwerfen“ über die Entwurfsansicht. */
    pl.db = { ...pl.db, mandanten: pl.db.mandanten.map((x) => ({ ...x, einstellungen: { ...(x.einstellungen || {}), reihenfolge: "ausgleich" } })) };
    await pl.SP.schreib(pl.db, pl.opt);
    const A = await import("../src/lib/entwurfsansicht.js");
    expect(await A.entwurfVerwerfen(pl.k, seed.ENTWURF_YM, [`a1|${seed.TAG_ENTWURF}`])).toBe(true);
    await pl.SP.schreibenAbschliessen();
    expect(pl.konflikt).toEqual([]);
    m = await gespeichert();
    expect(m.einstellungen.reihenfolge).toBe("ausgleich");
    expect(Object.keys(m.entwurfAbweichungen)).toEqual([`a2|${seed.TAG_ENTWURF}`]);
  });

  it("echte gleichzeitige Bearbeitung: Leitung ändert den Kern, der eigene PUT endet weiter in 409; nichts geht in den Entwurf", async () => {
    await neuerRaum();
    const pl = await reiter("PL");
    const lt = await reiter("LT");
    lt.db = { ...lt.db, mandanten: lt.db.mandanten.map((x) => ({ ...x, name: "Testhaus Leitung" })) };
    await lt.SP.schreib(lt.db, { ...lt.opt, sofort: true });
    expect(lt.konflikt).toEqual([]);
    /* zurück zum Reiter der Planung (globale Attrappen gehören dem zuletzt geöffneten Reiter; fetch ist für beide gleich) */
    vi.stubGlobal("sessionStorage", (() => { const s = speicherAttrappe(); s.setItem("centric:token", TOKEN.PL); return s; })());
    await pl.tourSchliessen();
    await pl.W.zelleSetzen(pl.k, { pid: "a1", d: seed.TAG_ENTWURF, wert: "-" }, () => { throw new Error("bisheriger Weg"); });
    await pl.SP.schreibenAbschliessen();
    expect(pl.konflikt, "Konflikt mit der Leitung erkannt").toHaveLength(1);
    expect(pl.konflikt[0]).toMatchObject({ kernBetroffen: true });
    expect(pl.SP.ausstehend()).toMatchObject({ status: 409 });
    const m = await gespeichert();
    expect(m.name, "Änderung der Leitung bleibt").toBe("Testhaus Leitung");
    expect(m.personen.find((p) => p.id === "pl1").tour).toBeUndefined();
    expect(m.entwurfAbweichungen, "nichts in den Entwurf, solange der Konflikt offen ist").toEqual({});
    expect(pl.meldungen.at(-1)).toMatch(/nicht in den Entwurf/);
  });
});

/* Koordinator 2026-12-03: dieselbe Lücke im Sofortweg (sofortweg.js senden, POST /api/plan-sofort schreibt Version und
   Abweichungen) — dieselbe Vorstufe. Heute ist der Abnahmetag (2026-11-14), der Sofortweg gilt für heute. */
const HEUTE = "2026-11-14";
describe("F-1 im Sofortweg", { timeout: 120000 }, () => {
  it("Tour schließen (PUT wartet), dann Sofortänderung heute: kein 409, beides gespeichert, Version 2", async () => {
    await neuerRaum();
    const pl = await reiter("PL");
    await pl.tourSchliessen();
    expect(pl.SP.schreibenAusstehend()).toBe(true);
    await pl.W.zelleSetzen(pl.k, { pid: "a1", d: HEUTE, wert: "F" }, () => { throw new Error("bisheriger Weg"); });
    await pl.SP.schreibenAbschliessen();
    expect(pl.konflikt, "kein „Gleichzeitig bearbeitet“ gegen die eigene Änderung").toEqual([]);
    expect(pl.SP.ausstehend()).toBeNull();
    const m = await gespeichert();
    expect(m.personen.find((p) => p.id === "pl1").tour).toEqual({ fertig: true });
    expect(m.abweichungen[`a1|${HEUTE}`]).toBe("F");
    expect(m.freigaben[seed.ENTWURF_YM].stand).toBe(2);
  });

  it("echte gleichzeitige Bearbeitung: Leitung ändert den Kern, eigener PUT 409; keine Sofortänderung", async () => {
    await neuerRaum();
    const pl = await reiter("PL");
    const lt = await reiter("LT");
    lt.db = { ...lt.db, mandanten: lt.db.mandanten.map((x) => ({ ...x, name: "Testhaus Leitung" })) };
    await lt.SP.schreib(lt.db, { ...lt.opt, sofort: true });
    expect(lt.konflikt).toEqual([]);
    await pl.tourSchliessen();
    await pl.W.zelleSetzen(pl.k, { pid: "a1", d: HEUTE, wert: "F" }, () => { throw new Error("bisheriger Weg"); });
    await pl.SP.schreibenAbschliessen();
    expect(pl.konflikt).toHaveLength(1);
    expect(pl.konflikt[0]).toMatchObject({ kernBetroffen: true });
    const m = await gespeichert();
    expect(m.name).toBe("Testhaus Leitung");
    expect(m.abweichungen[`a1|${HEUTE}`], "keine Sofortänderung, solange der Konflikt offen ist").toBeUndefined();
    expect(m.freigaben[seed.ENTWURF_YM].stand).toBe(1);
    expect(pl.meldungen.at(-1)).toMatch(/noch nicht gespeichert/);
  });
});
