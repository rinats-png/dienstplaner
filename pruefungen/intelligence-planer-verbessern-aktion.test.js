/* ==========================================================================
   WP-I9 PR-B — VERBESSERN, SERVER-AKTION: server/lib/planer-verbessern-aktion.mjs über den echten Handler (daten.mjs)
   POST /api/planer-verbessern, /api/planer-verbessern-uebernahme, /api/planer-verbessern-rueckgaengig, /api/planer-verbessern-ablehnen

   Nur synthetische Daten, Uhr fest (vi.useFakeTimers, nur Date). PLANER_AN ist im Code AN (Betreiberauftrag 30.11.2026); ohne Merker steht der Mock auf AUS (Notschalter), die Prüfung gibt den Planer nur über
   den Prüf-Zugang frei (vi.mock von engine/planer.mjs, Schalter globalThis.__verbFrei) — nie über die Anfrage. Die Engine
   (engine/planer-verbessern.mjs) bleibt echt; der Mock zählt nur die Läufe und kann für einzelne Fälle eine verfälschte Liste
   unterschieben (globalThis.__verbErsatz), um zu zeigen, dass der Server nie der gehaltenen Wirkung traut.

   Betrieb: fünf planbare Personen tp-1000…tp-1004, Stab z…; maxFolge 1; zwei Ruhezeitkonflikte (tp-1000 S 09.12./F 10.12.,
   tp-1001 S 10.12./F 11.12.) ⇒ zwei Ersetzungen. Am 11.12. stehen alle übrigen Personen ausdrücklich auf „-“ (Vorwert „-“), am
   10.12. fehlt ihr Schlüssel (Vorwert „fehlte“).
   Aufruf: TZ=UTC npx vitest run pruefungen/intelligence-planer-verbessern-aktion.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { nachAuftrag } from "./hilfen/planer-auftrag-pruefung.mjs";

vi.mock("../server/lib/engine/planer.mjs", async (original) => {
  const o = /** @type {any} */ (await original());
  return { ...o, get PLANER_AN() { return globalThis.__verbFrei === true; } };
});
/* B-4 Schritt 2: gerechnet wird im Prüfprozess statt im Faden (Ersatz des Pools, pruefungen/hilfen/planer-auftrag-pruefung.mjs), damit Zähler und
   untergeschobene Ergebnisse oben wirken; den echten Faden samt Schnittstelle prüft pruefungen/intelligence-planer-auftrag.test.js. */
vi.mock("../server/lib/planer-rechenpool.mjs", async (original) => {
  const o = /** @type {any} */ (await original());
  const h = await import("./hilfen/planer-auftrag-pruefung.mjs");
  return { ...o, rechenpoolErzeugen: (e) => h.rechenpoolImFaden(e) };
});
vi.mock("../server/lib/engine/planer-verbessern.mjs", async (original) => {
  const o = /** @type {any} */ (await original());
  return { ...o,
    planVerbessern: (...a) => { globalThis.__verbLaeufe = (globalThis.__verbLaeufe || 0) + 1;
      const r = o.planVerbessern(...a);
      return typeof globalThis.__verbErsatz === "function" ? globalThis.__verbErsatz(r, ...a) : r; },
    verbesserungNachrechnen: (...a) => { globalThis.__nachLaeufe = (globalThis.__nachLaeufe || 0) + 1; globalThis.__nachArgs = a[2];
      /* Nur Test 9: Die erste Nachprüfung dauert spürbar (Wartezeit der Hauptschleife), damit die zweite Anfrage sicher in ihr Fenster fällt; auf schnellen Maschinen war sie sonst vorbei, bevor die zweite begann. */
      if (globalThis.__verbDauer) { const bis = performance.now() + globalThis.__verbDauer; while (performance.now() < bis) { /* wartet */ } }
      return o.verbesserungNachrechnen(...a); } };
});

const T0 = "2026-11-27T10:00:00.000Z";
const YM = "2026-12";
const WIRT = "127.0.0.1:3000";
const st = { am: T0, vonRolle: "leitung" };
const FREI = Object.freeze({ betrieb: { an: true, ...st }, betriebsratFrage: { antwort: "nein", ...st }, planerSchalter: { an: true, ...st } });
const kopie = (x) => JSON.parse(JSON.stringify(x));
const frei = (an) => { globalThis.__verbFrei = an; };
const laeufe = () => globalThis.__verbLaeufe || 0;
const nachLaeufe = () => globalThis.__nachLaeufe || 0;
const NAMEN = /Zuname|Stabname|Vorname|Stab z/;

let wurzel, S, nr = 0, raumNr = 0;

beforeAll(async () => {
  vi.useFakeTimers({ now: new Date(T0), toFake: ["Date"] });
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-wpi9b-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 1000000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  S = { laden: () => getStore({ name: "centric", consistency: "strong" }), daten: (await import("../server/funktionen/daten.mjs")).default,
    B: await import("../server/lib/bestand.mjs"), G: await import("../server/lib/gestalt.mjs"), sitzungAnlegen: (await import("../server/lib/sitzungen.mjs")).sitzungAnlegen,
    A: await import("../server/lib/planer-aktion.mjs"), V: await import("../server/lib/planer-verbessern-aktion.mjs"), R: await import("../server/lib/planer-rueckgaengig.mjs"),
    E: await import("../server/lib/engine/planer-verbessern.mjs"), U: await import("../server/lib/engine/planer-uebernahme.mjs"),
    SI: await import("../server/lib/sicherungen.mjs"), AK: await import("../server/lib/auskunft.mjs") };
}, 180000);
afterAll(async () => {
  await (await import("../server/lib/planer-auftrag.mjs")).planerAuftraegeSchliessen();
  vi.useRealTimers();
  frei(false);
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});
afterEach(() => {
  S.A._pruefhaken.ablage = null;
  S.A._pruefhaken.vorSchreiben = null;
  S.A._pruefhaken.nachlesen = null;
  S.V._pruefhaken.hoechst = null;
  S.V._pruefhaken.dauerMs = null;
  S.V._pruefhaken.vorLesen = null;
  globalThis.__verbErsatz = undefined;
  vi.setSystemTime(new Date(T0));
  frei(false);
});

/* ---------------------------------- Betrieb ---------------------------------- */
const STAB = [["zl1", "leitung"], ["zl2", "leitung"], ["zpl1", "planer"], ["zs1", "subplaner"], ["za1", "mitarbeiter"], ["zb1", "betriebsrat"], ["zk1", "kunde"]];
const P = (i) => `tp-${1000 + i}`;
/** Betrieb mit zwei Ruhezeitkonflikten (oder eigenen Einteilungen `ab`). */
function bestandFuer(id = "m1", { steuerung = FREI, ab = null, maxFolge = 1 } = {}) {
  const g = baueLeerenBetrieb({ name: "T", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" });
  const m = g.mandanten[0];
  m.id = id;
  m.status = "aktiv";
  const e1 = m.einheiten[0].id;
  m.personen = [
    ...[0, 1, 2, 3, 4].map((i) => ({ id: P(i), vorname: "Vorname", nachname: `Zuname${i}`, eintritt: "2020-01-01", zugehoerigkeit: [{ einheitId: e1, ab: "2020-01-01" }],
      wochenstunden: 40, status: "aktiv", qualifikationen: [] })),
    ...STAB.map(([pid, rolle]) => ({ id: pid, vorname: "Stab", nachname: `Stabname-${pid}`, rolle, status: "aktiv", wochenstunden: 40, bereich: rolle === "subplaner" ? e1 : "ALLE", qualifikationen: [] })),
  ];
  m.einstellungen = { ...m.einstellungen, kiSteuerung: structuredClone(steuerung), ...(maxFolge ? { maxFolge } : {}) };
  m.abweichungen = ab ? { ...ab } : {
    [`${P(0)}|2026-12-09`]: "S", [`${P(0)}|2026-12-10`]: "F", [`${P(1)}|2026-12-10`]: "S", [`${P(1)}|2026-12-11`]: "F",
    ...Object.fromEntries([P(2), P(3), P(4), ...STAB.map(([pid]) => pid)].map((pid) => [`${pid}|2026-12-11`, "-"])),
    [`${P(4)}|2026-12-20`]: "-",
  };
  m.angeheftet = { [`${P(4)}|2026-12-20`]: { am: T0, vonRolle: "leitung" } };
  g.version = 9;
  return g;
}
const SITZ = { LT: ["zl1", "leitung"], PL: ["zpl1", "planer"], SV: ["zs1", "subplaner"], MA: ["za1", "mitarbeiter"], BR: ["zb1", "betriebsrat"],
  KD: ["zk1", "kunde"], DLT: ["zl1", "leitung", true], DPL: ["zpl1", "planer", true], LTO: [null, "leitung"] };
async function raum(o = {}) {
  const name = `wpi9b-${++raumNr}`;
  const g = o.bestand || bestandFuer(o.id || "m1", o);
  await S.B.bestandSchreiben(S.laden(), name, S.G.personenAngleichen(g), { durch: "Pruefung" });
  const r = { name, t: {}, mid: g.mandanten[0].id, einheit: g.mandanten[0].einheiten[0].id };
  await frisch(r);
  return r;
}
async function frisch(r) {
  for (const [k, [person, rolle, demo]] of Object.entries(SITZ))
    r.t[k] = (await S.sitzungAnlegen({ bestand: r.name, name: `Stab ${person}`, rolle, person, betrieb: 0, mandantId: r.mid, einheit: rolle === "subplaner" ? r.einheit : null,
      ...(demo ? { demo: true } : {}) }, 30 * 24 * 3600 * 1000)).token;
  return r;
}
async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.82.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await S.daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf === undefined ? {} : rumpf) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
/** Die vier Wege (Sonden für routen-inventar.test.js). */
const WEGE = Object.freeze({ liste: "/api/planer-verbessern", uebernahme: "/api/planer-verbessern-uebernahme", rueckgaengig: "/api/planer-verbessern-rueckgaengig",
  ablehnen: "/api/planer-verbessern-ablehnen" });
const post = async (weg, rumpf, token) => { const a = await anfrage(WEGE[weg], { methode: "POST", token, rumpf }); return weg === "liste" ? nachAuftrag(anfrage, a, token) : a; };
const lesen = async (name) => S.B.bestandLesenStreng(S.laden(), name);
const gespeichert = async (name) => (await lesen(name)).bestand.mandanten[0];
const abdruck = async (name) => { const l = await lesen(name); return JSON.stringify({ stand: l.stand, bestand: l.bestand }); };
const liste = (r, token = r.t.LT, ym = YM) => post("liste", { ym }, token);
const uebernehmen = (id, auswahl, token, bestaetigt = true) => post("uebernahme", { vorschlag: id, auswahl, bestaetigt, ...(bestaetigt ? { nichtBewertetBestaetigt: true } : {}) }, token);
const zuruecknehmen = (id, token, bestaetigt = true) => post("rueckgaengig", { uebernahme: id, bestaetigt }, token);
const aendern = async (name, f) => { const b = kopie((await lesen(name)).bestand); f(b.mandanten[0], b); await S.B.bestandSchreiben(S.laden(), name, b, { durch: "Pruefung" }); };
const schl = (a) => [`${a.vonPersonId}|${a.datum}`, `${a.nachPersonId}|${a.datum}`];
/** Planer frei, Liste erzeugt (zwei Ersetzungen), Auswahl übernommen. */
async function uebernommen(r, auswahl = [0, 1], token = r.t.LT) {
  frei(true);
  const v = await liste(r, token);
  expect(v.status, JSON.stringify(v).slice(0, 400)).toBe(201);
  const u = await uebernehmen(v.vorschlag, auswahl, token);
  expect(u.status, JSON.stringify(u).slice(0, 400)).toBe(200);
  return { v, u };
}
function kaputtAb(n) {
  return (store) => {
    let i = 0;
    return new Proxy(store, { get(t, k) {
      const f = t[k];
      if (typeof f !== "function") return f;
      if (k === "set" || k === "setJSON" || k === "delete") return async (...a) => { i += 1; if (i >= n) throw new Error("Platte voll (Pruefung)"); return f.apply(t, a); };
      return f.bind(t);
    } });
  };
}

/* ------------------------------------------------------------------------------ */
describe("0. Grundlage", { timeout: 300000 }, () => {
  it("PLANER_AN ist im Code AN; die Liste liefert zwei Ersetzungen nur mit Kennungen und Zählern, ohne Namen; nichts geschrieben", async () => {
    const echt = /** @type {any} */ (await vi.importActual("../server/lib/engine/planer.mjs"));
    expect(echt.PLANER_AN).toBe(true);
    const r = await raum();
    const vorher = await abdruck(r.name);
    frei(true);
    const v = await liste(r);
    expect(v.status, JSON.stringify(v).slice(0, 400)).toBe(201);
    expect(v.vorschlag).toMatch(/^vv-[0-9a-f]{32}$/);
    expect(v.aenderungen.map((a) => [a.index, a.typ, a.datum, a.dienstId, a.vonPersonId, a.grund])).toEqual([
      [0, "ersetzen", "2026-12-10", "F", P(0), "ruhezeit"], [1, "ersetzen", "2026-12-11", "F", P(1), "ruhezeit"]]);
    expect(v).toMatchObject({ ym: YM, variante: "standard", ziel: "plan", mitteilungen: { versandt: false }, konflikteAbgeschnitten: 0, ungeprueft: 0 });
    expect(v.nichtBewertet).toEqual(expect.arrayContaining(["ausgleichszeitraum", "wunsch"]));
    expect(typeof v.aufwand.ausgeschoepft).toBe("boolean");
    expect(NAMEN.test(JSON.stringify(v))).toBe(false);
    expect(/\|\d{4}-\d{2}-\d{2}/.test(JSON.stringify(v))).toBe(false);
    expect(await abdruck(r.name)).toBe(vorher);
  });
});

describe("1. Planer nicht freigegeben: nichts gerechnet, nichts geschrieben", { timeout: 300000 }, () => {
  it("Liste und Übernahme `planer-nicht-freigegeben` vor jedem Lesen/Rechnen; Rücknahme und Ablehnung gehen ohne Freigabe", async () => {
    const r = await raum();
    frei(false);
    const vorher = await abdruck(r.name);
    const n0 = laeufe(), k0 = nachLaeufe();
    for (const rumpf of [{ ym: YM }, { ym: YM, freigabe: true }]) {
      const x = await post("liste", rumpf, r.t.LT);
      expect([x.status, x.code], JSON.stringify(rumpf)).toEqual([409, "planer-nicht-freigegeben"]);
    }
    expect((await uebernehmen(`vv-${"0".repeat(32)}`, [0], r.t.LT)).code).toBe("planer-nicht-freigegeben");
    expect([laeufe(), nachLaeufe()]).toEqual([n0, k0]);
    expect(await abdruck(r.name)).toBe(vorher);
    /* Gehaltene Liste nach dem Ausschalten: keine Übernahme; Rücknahme einer früheren Übernahme und Ablehnung gehen. */
    const { u } = await uebernommen(r, [0]);
    frei(true);
    const v2 = await liste(r);
    expect(v2.status).toBe(201);
    frei(false);
    const k1 = nachLaeufe();
    expect((await uebernehmen(v2.vorschlag, [0], r.t.LT)).code).toBe("planer-nicht-freigegeben");
    expect(nachLaeufe()).toBe(k1);
    expect((await zuruecknehmen(u.uebernahme, r.t.LT)).status).toBe(200);
    const ab = await post("ablehnen", { vorschlag: v2.vorschlag }, r.t.LT);
    expect(ab, JSON.stringify(ab)).toMatchObject({ status: 200, abgelehnt: 1 });
  });
  it("Planer-Schalter im Betrieb aus: fail closed, nichts gerechnet", async () => {
    const r = await raum({ steuerung: { ...FREI, planerSchalter: { an: false, ...st } } });
    frei(true);
    const n0 = laeufe();
    const x = await liste(r);
    expect([x.status, x.code]).toEqual([409, "planer-im-betrieb-aus"]);
    expect(laeufe()).toBe(n0);
  });
});

describe("2. Rollen, Benutzerkennung und Rumpf", { timeout: 300000 }, () => {
  it("Leitung und Planung ja; Schichtverantwortung, Beschäftigte, Betriebsrat, Kundenrolle, Demo nie (alle vier Wege); ohne Sitzung 401", async () => {
    const r = await raum();
    frei(true);
    const vPl = await liste(r, r.t.PL);
    expect(vPl.status).toBe(201);
    const { v, u } = await uebernommen(r, [0]);
    const vorher = await abdruck(r.name);
    const n0 = laeufe();
    for (const k of ["SV", "MA", "BR", "KD", "DLT", "DPL"]) {
      for (const x of [await liste(r, r.t[k]), await uebernehmen(v.vorschlag, [1], r.t[k]), await zuruecknehmen(u.uebernahme, r.t[k]),
        await post("ablehnen", { vorschlag: vPl.vorschlag }, r.t[k])]) expect([x.status, x.code], k).toEqual([403, "keine-berechtigung"]);
    }
    for (const x of [await post("liste", { ym: YM }), await post("uebernahme", { vorschlag: v.vorschlag, auswahl: [1], bestaetigt: true }),
      await post("rueckgaengig", { uebernahme: u.uebernahme, bestaetigt: true }), await post("ablehnen", { vorschlag: vPl.vorschlag })]) expect(x.status).toBe(401);
    expect(laeufe()).toBe(n0);
    expect(await abdruck(r.name)).toBe(vorher);
  });
  it("Leitung OHNE Personenkennung (keine stabile Benutzerkennung): alle vier Wege `benutzerkennung-fehlt`, nichts gerechnet oder geschrieben", async () => {
    const r = await raum();
    const { u } = await uebernommen(r, [0]);
    frei(true);
    const v = await liste(r);
    const vorher = await abdruck(r.name);
    const n0 = laeufe();
    for (const x of [await liste(r, r.t.LTO), await uebernehmen(v.vorschlag, [1], r.t.LTO), await zuruecknehmen(u.uebernahme, r.t.LTO),
      await post("ablehnen", { vorschlag: v.vorschlag }, r.t.LTO)]) expect([x.status, x.code]).toEqual([409, "benutzerkennung-fehlt"]);
    expect(laeufe()).toBe(n0);
    expect(await abdruck(r.name)).toBe(vorher);
  });
  it("Rumpf-Positivliste: freigabe, basis, aenderungen, wirkung, rolle, demo und falsche Bestätigung 400; ungültige Auswahl 400; nichts gerechnet", async () => {
    const r = await raum();
    frei(true);
    const v = await liste(r);
    const vorher = await abdruck(r.name);
    const n0 = laeufe(), k0 = nachLaeufe();
    for (const rumpf of [{ ym: YM, freigabe: true }, { ym: YM, rolle: "leitung" }, { ym: YM, demo: false }, { ym: YM, basis: "sha256:00" }, { ym: 202612 }, { ym: "2026-13" }, []]) {
      const x = await post("liste", rumpf, r.t.LT);
      expect(x.status, JSON.stringify(rumpf)).toBe(400);
    }
    const gut = { vorschlag: v.vorschlag, auswahl: [0], bestaetigt: true };
    for (const mehr of [{ aenderungen: v.aenderungen }, { wirkung: v.aenderungen[0].wirkung }, { basis: "sha256:00" }, { freigabe: true }, { rolle: "leitung" },
      { demo: false }, { patch: { abweichungen: {} } }, { bestaetigt: "ja" }, { bestaetigt: 1 }]) {
      const x = await post("uebernahme", { ...gut, ...mehr }, r.t.LT);
      expect([x.status, x.code], JSON.stringify(mehr).slice(0, 80)).toEqual([400, "anfrage-ungueltig"]);
    }
    for (const auswahl of [[{ index: 0 }], ["0"], [0.5], [-1], [2], "0"]) expect((await post("uebernahme", { ...gut, auswahl }, r.t.LT)).code, JSON.stringify(auswahl)).toBe("auswahl-ungueltig");
    expect((await post("uebernahme", { ...gut, auswahl: [0, 0] }, r.t.LT)).code).toBe("auswahl-doppelt");
    expect((await post("uebernahme", { ...gut, auswahl: [] }, r.t.LT)).code).toBe("auswahl-leer");
    for (const rumpf of [{ uebernahme: `pu-${"a".repeat(32)}`, bestaetigt: true, eintraege: [] }, { uebernahme: "pu-xyz" }])
      expect((await post("rueckgaengig", rumpf, r.t.LT)).code).toBe("anfrage-ungueltig");
    expect((await post("ablehnen", { vorschlag: v.vorschlag, auswahl: [0] }, r.t.LT)).code).toBe("anfrage-ungueltig");
    expect([laeufe(), nachLaeufe()]).toEqual([n0, k0]);
    expect(await abdruck(r.name)).toBe(vorher);
  });
});

describe("3. Veröffentlichter Monat, Vergangenheit, Abschluss", { timeout: 300000 }, () => {
  it("veröffentlichter Monat: Liste, Übernahme und Rücknahme `monat-veroeffentlicht` mit Hinweis entwurfsweg — nichts gerechnet, geschrieben, protokolliert", async () => {
    const r = await raum({ bestand: (() => { const g = bestandFuer(); g.mandanten[0].freigaben = { [YM]: { am: T0, von: "zl1" } }; return g; })() });
    frei(true);
    const vorher = await abdruck(r.name);
    const n0 = laeufe();
    const x = await liste(r);
    expect(x, JSON.stringify(x)).toMatchObject({ status: 409, code: "monat-veroeffentlicht", hinweis: "entwurfsweg" });
    expect(laeufe()).toBe(n0);
    expect(await abdruck(r.name)).toBe(vorher);
    /* Liste im Entwurf, danach veröffentlicht: keine Übernahme, keine Rücknahme einer früheren Übernahme. */
    const r2 = await raum();
    const { u } = await uebernommen(r2, [0]);
    frei(true);
    const v = await liste(r2);
    await aendern(r2.name, (m) => { m.freigaben = { [YM]: { am: T0, von: "zl1" } }; });
    const vorher2 = await abdruck(r2.name);
    const k0 = nachLaeufe();
    for (const y of [await uebernehmen(v.vorschlag, [0], r2.t.LT), await uebernehmen(v.vorschlag, [0], r2.t.LT, false), await zuruecknehmen(u.uebernahme, r2.t.LT)])
      expect(y, JSON.stringify(y)).toMatchObject({ status: 409, code: "monat-veroeffentlicht", hinweis: "entwurfsweg" });
    expect(nachLaeufe()).toBe(k0);
    expect(await abdruck(r2.name)).toBe(vorher2);
    const m = await gespeichert(r2.name);
    expect((m.nachrichten || []).length).toBe(0);
  });
  it("vergangener Monat und abgeschlossener Monat; Tag der Änderung inzwischen heute: `vergangen`", async () => {
    const r = await raum();
    frei(true);
    expect((await liste(r, r.t.LT, "2026-10")).code).toBe("vergangen");
    vi.setSystemTime(new Date("2026-12-09T10:00:00.000Z"));
    await frisch(r);
    const v = await liste(r);
    expect(v.status).toBe(201);
    vi.setSystemTime(new Date("2026-12-09T23:30:00.000Z"));   // Berlin: 10.12., 00:30 — der Tag der ersten Änderung ist heute
    await frisch(r);
    const vorher = await abdruck(r.name);
    expect((await uebernehmen(v.vorschlag, [0], r.t.LT)).code).toBe("vergangen");
    expect(await abdruck(r.name)).toBe(vorher);
    vi.setSystemTime(new Date(T0));
    const r2 = await raum({ bestand: (() => { const g = bestandFuer(); g.mandanten[0].monatsabschluss = { [YM]: { abgeschlossen: true } }; return g; })() });
    frei(true);
    expect((await liste(r2)).code).toBe("monat-abgeschlossen");
  });
});

describe("4. Übernahme: Teilmenge, Neuprüfung am Server, Atomarität", { timeout: 300000 }, () => {
  it("nur die Schlüsselpaare der gewählten Änderung; nicht Gewähltes als abgelehnt protokolliert; Anheftungen byte-gleich; Prüfen schreibt nichts", async () => {
    const r = await raum();
    frei(true);
    const v = await liste(r);
    const vor = await gespeichert(r.name);
    const vorher = await abdruck(r.name);
    const p = await uebernehmen(v.vorschlag, [1], r.t.LT, false);
    expect(p, JSON.stringify(p)).toMatchObject({ status: 200, geprueft: true, geschrieben: false, anzahl: 1, nichtGewaehlt: 1, ziel: "plan" });
    expect(await abdruck(r.name)).toBe(vorher);
    const k0 = nachLaeufe();
    const u = await uebernehmen(v.vorschlag, [1], r.t.LT);
    expect(u, JSON.stringify(u)).toMatchObject({ status: 200, geschrieben: true, anzahl: 1, nichtGewaehlt: 1, ziel: "plan", rueckgaengigBis: "2027-01-07", rueckgaengigVerdraengt: 0,
      mitteilungen: { versandt: false, planFreigegeben: false } });
    expect(nachLaeufe()).toBe(k0 + 1);
    expect(globalThis.__nachArgs.map((x) => x.datum)).toEqual(["2026-12-11"]);
    const b = v.aenderungen[1];
    const nach = await gespeichert(r.name);
    const erwartet = { ...vor.abweichungen, [`${b.vonPersonId}|${b.datum}`]: "-", [`${b.nachPersonId}|${b.datum}`]: b.dienstId };
    expect(nach.abweichungen).toEqual(erwartet);
    expect(JSON.stringify(nach.angeheftet)).toBe(JSON.stringify(vor.angeheftet));
    const prot = nach.einstellungen.modulprotokoll.slice(-2);
    expect(prot.map((x) => [x.art, x.anzahl, x.von, x.rolle, x.variante])).toEqual([["verbessern-uebernommen", 1, "zl1", "leitung", "standard"],
      ["verbessern-abgelehnt", 1, "zl1", "leitung", "standard"]]);
    expect(prot[0].zeitraum).toEqual({ von: "2026-12-11", bis: "2026-12-11" });
    expect(prot[1].zeitraum).toEqual({ von: "2026-12-10", bis: "2026-12-10" });
    for (const x of prot) expect(Object.keys(x).sort()).toEqual(["am", "anzahl", "art", "modul", "rolle", "variante", "von", "vorgang", "zeitraum"]);
    expect(/\|\d{4}|Zuname|Stabname|ruhezeit|grund/.test(JSON.stringify(prot))).toBe(false);
    /* Zweiter Versuch derselben Liste: bereits übernommen. */
    expect((await uebernehmen(v.vorschlag, [0], r.t.LT)).code).toBe("bereits-uebernommen");
  });
  it("Wechselwirkung: zwei gewählte Änderungen werden GEMEINSAM neu geprüft (dieselbe Ersatzperson an zwei Tagen ⇒ abgelehnt, nichts geschrieben); einzeln geht", async () => {
    const r = await raum();
    frei(true);
    globalThis.__verbErsatz = (echt) => ({ ...echt, aenderungen: [echt.aenderungen[0], { ...echt.aenderungen[1], nachPersonId: echt.aenderungen[0].nachPersonId }] });
    const v = await liste(r);
    expect(v.aenderungen[0].nachPersonId).toBe(v.aenderungen[1].nachPersonId);
    const vorher = await abdruck(r.name);
    const x = await uebernehmen(v.vorschlag, [0, 1], r.t.LT);
    expect(x, JSON.stringify(x)).toMatchObject({ status: 422, code: "verbesserung-abgelehnt" });
    expect(["nachpruefung", "neuer_befund"]).toContain(x.pruefung);
    expect(await abdruck(r.name)).toBe(vorher);
    expect((await uebernehmen(v.vorschlag, [0], r.t.LT)).status).toBe(200);
  });
  it("Rang am Server neu gerechnet: eine verfälschte gehaltene Wirkung wirkt nie; eine Änderung ohne Auslöser wird abgelehnt", async () => {
    const r = await raum();
    frei(true);
    const falsch = { vorher: { gesetz: 99, qualifikation: 99, besetzung: 99, muss: 99, soll: 0, verteilung: 0 }, nachher: { gesetz: 0, qualifikation: 0, besetzung: 0, muss: 0, soll: 0, verteilung: 0 } };
    globalThis.__verbErsatz = (echt) => ({ ...echt, aenderungen: [{ ...echt.aenderungen[0], wirkung: falsch },
      { typ: "ersetzen", datum: "2026-12-09", dienstId: "S", vonPersonId: P(0), nachPersonId: P(4), grund: "ruhezeit", wirkung: falsch }] });
    const v = await liste(r);
    expect(v.aenderungen[0].wirkung.vorher.gesetz).toBe(99);   // die (verfälschte) Liste wird nur angezeigt
    globalThis.__verbErsatz = undefined;
    const p = await uebernehmen(v.vorschlag, [0], r.t.LT, false);
    expect(p.status, JSON.stringify(p)).toBe(200);
    const mSt = (await gespeichert(r.name));
    const { wirkung: _w, index: _i, ...ohneWirkung } = v.aenderungen[0];
    const direkt = S.E.verbesserungNachrechnen(mSt, YM, [ohneWirkung], { heute: "2026-11-27" });
    expect(p.wirkung).toEqual(direkt.wirkung);
    expect(p.wirkung.vorher.gesetz).not.toBe(99);
    const vorher = await abdruck(r.name);
    const x = await uebernehmen(v.vorschlag, [1], r.t.LT);
    expect(x, JSON.stringify(x)).toMatchObject({ status: 422, code: "verbesserung-abgelehnt" });
    expect(await abdruck(r.name)).toBe(vorher);
  });
  it("seit der Liste geändert (Basis): `seit-vorschlag-geaendert`, Liste verbraucht; Anheftung eines Schlüssels zählt mit", async () => {
    for (const art of ["einteilung", "anheftung"]) {
      const r = await raum();
      frei(true);
      const v = await liste(r);
      await aendern(r.name, (m) => {
        if (art === "einteilung") m.abweichungen[`${P(3)}|2026-12-15`] = "S";
        else m.angeheftet[`${P(0)}|2026-12-10`] = { am: T0, vonRolle: "leitung" };
      });
      const vorher = await abdruck(r.name);
      expect((await uebernehmen(v.vorschlag, [0], r.t.LT)).code, art).toBe("seit-vorschlag-geaendert");
      expect((await uebernehmen(v.vorschlag, [0], r.t.LT)).code, art).toBe("vorschlag-unbekannt");
      expect(await abdruck(r.name)).toBe(vorher);
    }
  });
  it("Doppelklick/parallel: genau eine Übernahme", async () => {
    const r = await raum();
    frei(true);
    const v = await liste(r);
    const vor = await gespeichert(r.name);
    const [a, b] = await Promise.all([uebernehmen(v.vorschlag, [0, 1], r.t.LT), uebernehmen(v.vorschlag, [0, 1], r.t.LT)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(["uebernahme-laeuft", "bereits-uebernommen"]).toContain((a.status === 409 ? a : b).code);
    const m = await gespeichert(r.name);
    expect(m.aenderungen.length).toBe((vor.aenderungen || []).length + 4);
    expect(m.planerRueckgaengig).toHaveLength(1);
  });
  it("Konflikt (ETag/erwarteter Stand): 409, nichts geschrieben; der nächste Versuch rechnet auf dem frischen Stand", async () => {
    const r = await raum();
    frei(true);
    const v = await liste(r);
    const vor = await gespeichert(r.name);
    S.A._pruefhaken.vorSchreiben = async ({ store, raum: rn }) => {
      S.A._pruefhaken.vorSchreiben = null;
      const l = await S.B.bestandLesenStreng(store, rn);
      const b = kopie(l.bestand);
      b.mandanten[0].notizen = [...(b.mandanten[0].notizen || []), { id: "n-pruef", text: "parallel" }];
      await S.B.bestandSchreiben(store, rn, b, { durch: "Parallel" });
    };
    const x = await uebernehmen(v.vorschlag, [0, 1], r.t.LT);
    expect([x.status, x.code]).toEqual([409, "konflikt"]);
    const m = await gespeichert(r.name);
    expect(m.abweichungen).toEqual(vor.abweichungen);
    expect(m.planerRueckgaengig).toBeUndefined();
    expect((await uebernehmen(v.vorschlag, [0, 1], r.t.LT)).status).toBe(200);
  });
  it("Fehler beim n-ten Schreibzugriff (1./2./3./4./6.): alles oder nichts — Patch, Änderungen, Protokoll, Rückgängig-Datensatz zusammen", async () => {
    for (const ab of [1, 2, 3, 4, 6]) {
      const r = await raum();
      frei(true);
      const v = await liste(r);
      const vor = await gespeichert(r.name);
      S.A._pruefhaken.ablage = kaputtAb(ab);
      const x = await uebernehmen(v.vorschlag, [0, 1], r.t.LT);
      S.A._pruefhaken.ablage = null;
      const m = await gespeichert(r.name);
      const teile = [
        v.aenderungen.every((a) => m.abweichungen[schl(a)[0]] === "-" && m.abweichungen[schl(a)[1]] === a.dienstId),
        (m.aenderungen || []).length === (vor.aenderungen || []).length + 4,
        (m.einstellungen.modulprotokoll || []).some((p) => p.art === "verbessern-uebernommen"),
        Array.isArray(m.planerRueckgaengig) && m.planerRueckgaengig.length === 1,
      ];
      expect(new Set(teile).size, `Zugriff ${ab}: ${JSON.stringify(teile)}`).toBe(1);
      expect(x.status === 200, `Zugriff ${ab}: Antwort ${x.status} ${x.code}`).toBe(teile[0]);
    }
  });
});

describe("5. Rückgängig (verallgemeinert: exakte Vorwerte, beide Schlüssel)", { timeout: 300000 }, () => {
  it("Vorwert „fehlte“ und „-“ exakt zurück; einmalig (danach 404); Protokoll verbessern-rueckgaengig; Prüfen schreibt nichts", async () => {
    const r = await raum();
    const vor = await gespeichert(r.name);
    const { v, u } = await uebernommen(r);
    const [a, b] = v.aenderungen;
    expect(Object.prototype.hasOwnProperty.call(vor.abweichungen, schl(a)[1])).toBe(false);   // Ersatz am 10.12.: Schlüssel fehlte
    expect(vor.abweichungen[schl(b)[1]]).toBe("-");                                              // Ersatz am 11.12.: „-“
    const satz = (await gespeichert(r.name)).planerRueckgaengig[0];
    expect(satz).toMatchObject({ art: "verbessern-uebernahme", ym: YM, aufbewahrenBis: "2027-01-07" });
    expect(satz.eintraege).toEqual([{ schluessel: schl(a)[0], vorher: "F", nachher: "-" }, { schluessel: schl(a)[1], vorher: null, nachher: "F" },
      { schluessel: schl(b)[0], vorher: "F", nachher: "-" }, { schluessel: schl(b)[1], vorher: "-", nachher: "F" }]);
    const nachU = await abdruck(r.name);
    const p = await zuruecknehmen(u.uebernahme, r.t.PL, false);
    expect(p, JSON.stringify(p)).toMatchObject({ status: 200, geprueft: true, geschrieben: false, anzahl: 2 });
    expect(await abdruck(r.name)).toBe(nachU);
    const z = await zuruecknehmen(u.uebernahme, r.t.PL);
    expect(z, JSON.stringify(z)).toMatchObject({ status: 200, geschrieben: true, anzahl: 2 });
    const m = await gespeichert(r.name);
    expect(m.abweichungen).toEqual(vor.abweichungen);
    expect(Object.prototype.hasOwnProperty.call(m.abweichungen, schl(a)[1])).toBe(false);
    expect(m.planerRueckgaengig).toBeUndefined();
    expect(m.einstellungen.modulprotokoll.at(-1)).toMatchObject({ modul: "planer", art: "verbessern-rueckgaengig", von: "zpl1", rolle: "planer", anzahl: 2, variante: "standard" });
    const nachZ = await abdruck(r.name);
    expect((await zuruecknehmen(u.uebernahme, r.t.LT)).code).toBe("rueckgaengig-unbekannt");
    expect(await abdruck(r.name)).toBe(nachZ);
  });
  it("nach unabhängiger Änderung EINES Schlüssels (von geändert, von gelöscht, nach geändert): abgelehnt, nichts geschrieben, Datensatz bleibt", async () => {
    for (const [art, idx] of [["von-geaendert", 0], ["von-geloescht", 0], ["nach-geaendert", 1]]) {
      const r = await raum();
      const { v, u } = await uebernommen(r, [0]);
      const [kv, kn] = schl(v.aenderungen[0]);
      await aendern(r.name, (m) => {
        if (art === "von-geaendert") m.abweichungen[kv] = "N";
        else if (art === "von-geloescht") delete m.abweichungen[kv];
        else m.abweichungen[kn] = "-";
      });
      const vorher = await abdruck(r.name);
      const z = await zuruecknehmen(u.uebernahme, r.t.LT);
      expect([z.status, z.code], art).toEqual([422, "eintrag-abgelehnt"]);
      expect(z.abgelehnt, art).toEqual([{ index: idx, grund: "seit-uebernahme-geaendert" }]);
      expect(await abdruck(r.name)).toBe(vorher);
      expect((await gespeichert(r.name)).planerRueckgaengig.map((s) => s.id), art).toEqual([u.uebernahme]);
    }
  });
  it("Frist Monatsende + 7 Tage (410 danach); höchstens zehn Datensätze je Betrieb, der älteste fällt weg (Hinweis)", async () => {
    const r = await raum();
    const { u } = await uebernommen(r, [0]);
    vi.setSystemTime(new Date("2027-01-08T10:00:00.000Z"));
    await frisch(r);
    expect((await zuruecknehmen(u.uebernahme, r.t.LT)).code).toBe("rueckgaengig-abgelaufen");
    vi.setSystemTime(new Date(T0));
    const hex = (n) => n.toString(16).padStart(32, "0");
    const alt = Array.from({ length: 10 }, (_, i) => ({ id: `pu-${hex(i + 1)}`, vorschlag: `pv-${hex(i + 100)}`, art: "planer-uebernahme", ym: YM, basis: `sha256:${hex(i)}`,
      am: `2026-11-2${i % 7}T09:00:00.000Z`, eintraege: [{ schluessel: `${P(4)}|2026-12-2${i % 9}`, vorher: null, nachher: "S" }], aufbewahrenBis: "2027-01-07" }));
    const r2 = await raum({ bestand: (() => { const g = bestandFuer(); g.mandanten[0].planerRueckgaengig = alt; return g; })() });
    await frisch(r2);
    const { u: u2 } = await uebernommen(r2, [0]);
    expect(u2.rueckgaengigVerdraengt).toBe(1);
    const saetze = (await gespeichert(r2.name)).planerRueckgaengig;
    expect(saetze).toHaveLength(10);
    expect(saetze.some((s) => s.id === u2.uebernahme)).toBe(true);
    const aeltester = [...alt].sort((x, y) => x.am.localeCompare(y.am))[0].id;
    expect(saetze.some((s) => s.id === aeltester)).toBe(false);
  });
  it("Wiederherstellung aus einer Sicherung: kein Datensatz aus der Zeit vor dem Rückspiel greift (Sicherung vor UND nach der Übernahme)", async () => {
    for (const wann of ["vorher", "nachher"]) {
      const r = await raum();
      const sitz = { bestand: r.name, rolle: "leitung", person: "zl1", betrieb: 0, mandantId: r.mid };
      let sicherung = null;
      if (wann === "vorher") sicherung = S.SI.betriebsSicherung((await lesen(r.name)).bestand, S.SI.eigenerBetrieb((await lesen(r.name)).bestand, sitz));
      const { u } = await uebernommen(r);
      if (wann === "nachher") sicherung = S.SI.betriebsSicherung((await lesen(r.name)).bestand, S.SI.eigenerBetrieb((await lesen(r.name)).bestand, sitz));
      expect((await gespeichert(r.name)).planerRueckgaengig).toHaveLength(1);
      const jetzt = (await lesen(r.name)).bestand;
      const w = S.SI.betriebWiederherstellen(jetzt, sicherung, sitz, { marke: "2026-11-27-10-00-00-0001", heute: new Date(T0), datenschutz: "aus" });
      expect(w.bestand, JSON.stringify(w).slice(0, 200)).toBeTruthy();
      expect(w.bestand.mandanten[0].planerRueckgaengig, wann).toBeUndefined();
      await S.B.bestandSchreiben(S.laden(), r.name, w.bestand, { durch: "Wiederherstellung" });
      const vorher = await abdruck(r.name);
      for (const bestaetigt of [false, true]) expect((await zuruecknehmen(u.uebernahme, r.t.LT, bestaetigt)).code, wann).toBe("rueckgaengig-unbekannt");
      expect(await abdruck(r.name)).toBe(vorher);
    }
  });
  it("Zustandsnachweis: ein veränderter Datensatz (Vorwert oder Paar verfälscht) ist unbrauchbar; ein Planvorschlag-Datensatz gilt hier nicht", async () => {
    const r = await raum();
    const { u } = await uebernommen(r, [0]);
    const echt = (await gespeichert(r.name)).planerRueckgaengig[0];
    for (const f of [(s) => { s.eintraege[1].vorher = "-"; }, (s) => { s.eintraege[0].vorher = "S"; s.eintraege[1].nachher = "S"; }, (s) => { s.zustand = "sha256:00"; },
      (s) => { s.eintraege = s.eintraege.slice(0, 1); }]) {
      await aendern(r.name, (m) => { const s = kopie(echt); f(s); m.planerRueckgaengig = [s]; });
      expect((await zuruecknehmen(u.uebernahme, r.t.LT)).code).toBe("rueckgaengig-ungueltig");
    }
    await aendern(r.name, (m) => { m.planerRueckgaengig = [{ ...kopie(echt), art: "planer-uebernahme" }]; });
    expect((await zuruecknehmen(u.uebernahme, r.t.LT)).code).toBe("rueckgaengig-unbekannt");
    /* Umgekehrt nimmt der Planvorschlag-Weg einen Verbessern-Datensatz nie an, und seine Liste nennt ihn nicht. */
    await aendern(r.name, (m) => { m.planerRueckgaengig = [echt]; });
    expect((await anfrage("/api/planer-rueckgaengig", { methode: "POST", token: r.t.LT, rumpf: { uebernahme: u.uebernahme, bestaetigt: true } })).code).toBe("rueckgaengig-ungueltig");
    const l = await anfrage("/api/planer-rueckgaengig-liste", { methode: "POST", token: r.t.LT, rumpf: { ym: YM } });
    expect(l.eintraege).toEqual([]);
    expect((await zuruecknehmen(u.uebernahme, r.t.LT)).status).toBe(200);
  });
});

describe("6. Provenienz, Protokoll, Sichten, Ablehnung", { timeout: 300000 }, () => {
  it("Herkunft je Änderung mit stabiler Benutzerkennung (kein Name); Beschäftigte und Betriebsrat sehen keine Herkunft, kein Protokoll; Auskunft ohne Kennung Dritter", async () => {
    const r = await raum();
    const vor = await gespeichert(r.name);
    const { v, u } = await uebernommen(r, [0], r.t.PL);
    const m = await gespeichert(r.name);
    const neu = m.aenderungen.slice((vor.aenderungen || []).length);
    const a = v.aenderungen[0];
    expect(neu.map((x) => [x.personId, x.datum, x.von, x.nach, x.quelle, x.herkunft, x.variante, x.uebernommenVon])).toEqual([
      [a.vonPersonId, a.datum, "F", "-", "planer-verbessern", "centric-verbessern", "standard", "zpl1"],
      [a.nachPersonId, a.datum, "-", "F", "planer-verbessern", "centric-verbessern", "standard", "zpl1"]]);
    expect(NAMEN.test(JSON.stringify(neu))).toBe(false);
    expect(NAMEN.test(JSON.stringify(m.einstellungen.modulprotokoll.filter((x) => x.modul === "planer")))).toBe(false);
    for (const k of ["MA", "BR", "SV"]) {
      const g = await anfrage("/api/bestand", { token: r.t[k] });
      expect(g.status, k).toBe(200);
      const text = JSON.stringify(g);
      for (const wort of ["centric-verbessern", "uebernommenVon", "verbessern-uebernommen", "verbessern-abgelehnt", u.uebernahme, v.vorschlag, "planerRueckgaengig"])
        expect(text.includes(wort), `${k}: ${wort}`).toBe(false);
    }
    const gPl = await anfrage("/api/bestand", { token: r.t.LT });
    expect(JSON.stringify(gPl).includes("planerRueckgaengig")).toBe(false);
    const person = m.personen.find((p) => p.id === a.vonPersonId);
    const ak = S.AK.auskunftBauen(m, person, { raum: r.name, erstellt: T0, umfang: "selbst" });
    const eigen = ak.planaenderungen.filter((x) => x.herkunft === "centric-verbessern");
    expect(eigen).toHaveLength(1);
    expect(JSON.stringify(ak.planaenderungen).includes("uebernommenVon")).toBe(false);
    expect(JSON.stringify(ak.planaenderungen).includes("zpl1")).toBe(false);
  });
  it("Ablehnen: `verbessern-abgelehnt` (Anzahl, Zeitraum, Kennung) atomar, Liste entwertet; keine Planänderung, keine Mitteilung", async () => {
    const r = await raum();
    frei(true);
    const v = await liste(r);
    const vor = await gespeichert(r.name);
    const x = await post("ablehnen", { vorschlag: v.vorschlag }, r.t.LT);
    expect(x, JSON.stringify(x)).toMatchObject({ status: 200, geschrieben: true, abgelehnt: 2 });
    const m = await gespeichert(r.name);
    expect(m.abweichungen).toEqual(vor.abweichungen);
    expect((m.nachrichten || []).length).toBe((vor.nachrichten || []).length);
    expect(m.einstellungen.modulprotokoll.at(-1)).toMatchObject({ modul: "planer", art: "verbessern-abgelehnt", anzahl: 2, von: "zl1", rolle: "leitung", variante: "standard",
      zeitraum: { von: "2026-12-10", bis: "2026-12-11" }, vorgang: v.vorschlag });
    expect((await uebernehmen(v.vorschlag, [0], r.t.LT)).code).toBe("vorschlag-unbekannt");
    expect((await post("ablehnen", { vorschlag: v.vorschlag }, r.t.LT)).code).toBe("vorschlag-unbekannt");
    /* Fehler beim Schreiben: nichts protokolliert, die Liste bleibt. */
    const v2 = await liste(r);
    const vorher = await abdruck(r.name);
    S.A._pruefhaken.ablage = kaputtAb(1);
    expect((await post("ablehnen", { vorschlag: v2.vorschlag }, r.t.LT)).code).toBe("schreiben-fehlgeschlagen");
    S.A._pruefhaken.ablage = null;
    expect(await abdruck(r.name)).toBe(vorher);
    expect((await post("ablehnen", { vorschlag: v2.vorschlag }, r.t.LT)).status).toBe(200);
  });
  it("Mandantentrennung: anderer Raum und zweiter Betrieb im selben Raum (gleiche Personenkennungen) nutzen Liste und Datensatz nie", async () => {
    const a = await raum({ id: "m-a" });
    const b = await raum({ id: "m-b" });
    frei(true);
    const vA = await liste(a);
    const vorherB = await abdruck(b.name);
    expect((await uebernehmen(vA.vorschlag, [0], b.t.LT)).code).toBe("vorschlag-unbekannt");
    expect((await post("ablehnen", { vorschlag: vA.vorschlag }, b.t.LT)).code).toBe("vorschlag-unbekannt");
    const uA = await uebernehmen(vA.vorschlag, [0], a.t.LT);
    expect(uA.status).toBe(200);
    for (const bestaetigt of [false, true]) expect((await zuruecknehmen(uA.uebernahme, b.t.LT, bestaetigt)).code).toBe("rueckgaengig-unbekannt");
    expect(await abdruck(b.name)).toBe(vorherB);
    const g = bestandFuer("m-a");
    g.mandanten.push(bestandFuer("m-b").mandanten[0]);
    const r = await raum({ bestand: g });
    const tB = (await S.sitzungAnlegen({ bestand: r.name, name: "Stab zl1", rolle: "leitung", person: "zl1", betrieb: 1, mandantId: "m-b", einheit: null }, 30 * 24 * 3600 * 1000)).token;
    const v = await liste(r);
    expect(v.status).toBe(201);
    const vorher = await abdruck(r.name);
    expect((await uebernehmen(v.vorschlag, [0], tB)).code).toBe("vorschlag-unbekannt");
    expect(await abdruck(r.name)).toBe(vorher);
    const u = await uebernehmen(v.vorschlag, [0], r.t.LT);
    expect(u.status).toBe(200);
    expect((await zuruecknehmen(u.uebernahme, tB)).code).toBe("rueckgaengig-unbekannt");
    expect((await lesen(r.name)).bestand.mandanten[1].planerRueckgaengig).toBeUndefined();
  });
  it("PUT /api/bestand mit mitgeschickten Rückgängig-Daten lässt den Datensatz unberührt; die Rücknahme geht danach", async () => {
    const r = await raum();
    const { u } = await uebernommen(r, [0]);
    const satz = (await gespeichert(r.name)).planerRueckgaengig;
    const g = await anfrage("/api/bestand", { token: r.t.LT });
    const b = kopie(g.bestand);
    b.mandanten[0].planerRueckgaengig = [{ ...kopie(satz[0]), id: `pu-${"b".repeat(32)}` }];
    const p = await anfrage("/api/bestand", { methode: "PUT", token: r.t.LT, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
    expect(p.status, JSON.stringify(p).slice(0, 300)).toBe(200);
    expect((await gespeichert(r.name)).planerRueckgaengig).toEqual(satz);
    expect((await zuruecknehmen(`pu-${"b".repeat(32)}`, r.t.LT)).code).toBe("rueckgaengig-unbekannt");
    expect((await zuruecknehmen(u.uebernahme, r.t.LT)).status).toBe(200);
  });
});

describe("8. Review #623: sichtbarer Plan, Warnung, Bestätigung, Grenzen", { timeout: 300000 }, () => {
  const ohnePflicht = (mehr = {}) => { const g = bestandFuer(); g.mandanten[0].einstellungen.planFreigabePflicht = false; Object.assign(g.mandanten[0], mehr); return g; };
  it("A1: Betrieb ohne Planfreigabe (nichts ist Entwurf, Beschäftigte sehen alles): Liste, Übernahme, Rücknahme `plan-sichtbar`, nichts gerechnet oder geschrieben", async () => {
    const r = await raum({ bestand: ohnePflicht() });
    frei(true);
    const vorher = await abdruck(r.name);
    const n0 = laeufe();
    const x = await liste(r);
    expect(x, JSON.stringify(x)).toMatchObject({ status: 409, code: "plan-sichtbar", hinweis: "planfreigabe" });
    expect(laeufe()).toBe(n0);
    expect(await abdruck(r.name)).toBe(vorher);
    /* Entwurf zur Zeit der Liste und der Übernahme; danach schaltet die Leitung die Pflicht ab: keine weitere Übernahme, keine Rücknahme. */
    const r2 = await raum();
    const { u } = await uebernommen(r2, [0]);
    frei(true);
    const v = await liste(r2);
    await aendern(r2.name, (m) => { m.einstellungen.planFreigabePflicht = false; delete m.freigaben; });
    const vorher2 = await abdruck(r2.name);
    const k0 = nachLaeufe();
    for (const y of [await uebernehmen(v.vorschlag, [0], r2.t.LT), await uebernehmen(v.vorschlag, [0], r2.t.LT, false), await zuruecknehmen(u.uebernahme, r2.t.LT),
      await zuruecknehmen(u.uebernahme, r2.t.LT, false)]) expect(y, JSON.stringify(y)).toMatchObject({ status: 409, code: "plan-sichtbar" });
    expect(nachLaeufe()).toBe(k0);
    expect(await abdruck(r2.name)).toBe(vorher2);
  });
  it("A1: Freigabe genutzt (ein anderer Monat freigegeben, keine Pflicht): Entwurfsmonat erlaubt, freigegebener Monat gesperrt — auch über den Jahreswechsel", async () => {
    vi.setSystemTime(new Date("2026-12-30T10:00:00.000Z"));
    const g = bestandFuer("m1", { ab: { [`${P(0)}|2027-01-04`]: "S", [`${P(0)}|2027-01-05`]: "F" }, maxFolge: 0 });
    g.mandanten[0].einstellungen.planFreigabePflicht = false;
    g.mandanten[0].freigaben = { "2026-12": { am: T0, von: "zl1" } };
    const r = await raum({ bestand: g });
    frei(true);
    const jan = await liste(r, r.t.LT, "2027-01");
    expect(jan.status, JSON.stringify(jan).slice(0, 300)).toBe(201);
    expect((await liste(r, r.t.LT, "2026-12")).code).toBe("monat-veroeffentlicht");
    /* Januar wird nach der Liste freigegeben: tagesgenau gesperrt. */
    await aendern(r.name, (m) => { m.freigaben["2027-01"] = { am: T0, von: "zl1" }; });
    expect((await uebernehmen(jan.vorschlag, [0], r.t.LT)).code).toBe("monat-veroeffentlicht");
  });
  it("B1: Rücknahme warnt (Prüfung und Ergebnis) mit Befunden je Stufe und Unterbesetzung, sperrt aber nicht", async () => {
    const r = await raum();
    const { u } = await uebernommen(r, [0]);
    const p = await zuruecknehmen(u.uebernahme, r.t.LT, false);
    expect(p.status, JSON.stringify(p)).toBe(200);
    expect(Object.keys(p.warnung.befunde).sort()).toEqual(["gesetz", "muss", "nichtBewertbar", "qualifikation", "sonstige"]);
    expect(p.warnung).toMatchObject({ vollstaendigBewertbar: false, nichtBewertet: ["ausgleichszeitraum", "wunsch"] });   // nie „unbedenklich“; vor der Bestätigung geliefert
    expect(p.warnung.befunde.gesetz).toBeGreaterThanOrEqual(1);   // der Ruhezeitkonflikt kommt mit der Rücknahme zurück
    expect(Array.isArray(p.warnung.unterbesetzt)).toBe(true);
    const z = await zuruecknehmen(u.uebernahme, r.t.LT);
    expect(z.status, JSON.stringify(z)).toBe(200);
    expect(z.warnung.befunde.gesetz).toBeGreaterThanOrEqual(1);
    expect(NAMEN.test(JSON.stringify(z.warnung)) || /personId|\|\d{4}/.test(JSON.stringify(z.warnung))).toBe(false);
  });
  it("B1 (Delta): unabhängige Änderung am Folgetag ⇒ die Warnung zählt den neuen Verstoß (Datum des späteren Dienstes)", async () => {
    /* Spätdienst S verlangt die Testqualifikation; tp-1000 (ohne) hat S am 10.12. ⇒ Ersetzung an eine qualifizierte Person. Unabhängig bekommt
       tp-1000 danach am 11.12. einen Frühdienst. Die Rücknahme stellt S am 10.12. wieder her ⇒ Ruhezeit 8 h, Befund mit Datum 11.12. (späterer
       Dienst). Vergleich mit demselben Ablauf ohne den Folgetag: nur dort kommt ein Gesetzesverstoß hinzu. */
    const zaehle = async (mitFolgetag) => {
      const g = bestandFuer("m1", { ab: { [P(0) + "|2026-12-10"]: "S" }, maxFolge: 0 });
      const m = g.mandanten[0];
      m.qualifikationen = [...(m.qualifikationen || []), { id: "qt", name: "Testqualifikation", kurz: "TQ", ebene: "betrieb", bezug: "person", gueltigMonate: null, nachweisPflicht: false, fachkraft: false }];
      for (const pr of m.personen) if (pr.id === P(3) || pr.id === P(4)) pr.qualifikationen = ["qt"];
      for (const pr of m.personen) pr.geburtstag = "1980-05-05";   // sonst Schutzhinweis JArbSchG am Spätdienst (Geburtsdatum fehlt)
      m.dienstarten = m.dienstarten.map((d) => (d.id === "S" ? { ...d, mindestQual: { qt: 1 } } : d));
      const r = await raum({ bestand: g });
      frei(true);
      const v = await liste(r);
      expect(v.aenderungen.map((x) => [x.datum, x.dienstId, x.vonPersonId, x.grund]), JSON.stringify(v).slice(0, 300)).toEqual([["2026-12-10", "S", P(0), "qualifikation"]]);
      const u = await uebernehmen(v.vorschlag, [0], r.t.LT);
      expect(u.status, JSON.stringify(u).slice(0, 300)).toBe(200);
      if (mitFolgetag) await aendern(r.name, (mm) => { mm.abweichungen[P(0) + "|2026-12-11"] = "F"; });
      const p = await zuruecknehmen(u.uebernahme, r.t.LT, false);
      expect(p.status, JSON.stringify(p)).toBe(200);
      return p.warnung.befunde;
    };
    const ohne = await zaehle(false), mit = await zaehle(true);
    expect(ohne.qualifikation, JSON.stringify(ohne)).toBeGreaterThanOrEqual(1);   // der Ausgangskonflikt kommt zurück
    expect(mit.gesetz, JSON.stringify({ ohne, mit })).toBeGreaterThan(ohne.gesetz);   // der neue Ruhezeitverstoß am 11.12. zählt
  });
  it("C6: das nicht Bewertete braucht eine eigene ausdrückliche Bestätigung; M24: neu nicht Bewertetes ⇒ `nicht-bewertet-unbestaetigt`", async () => {
    const r = await raum();
    frei(true);
    const v = await liste(r);
    const vorher = await abdruck(r.name);
    const x = await post("uebernahme", { vorschlag: v.vorschlag, auswahl: [0], bestaetigt: true }, r.t.LT);
    expect(x, JSON.stringify(x)).toMatchObject({ status: 409, code: "bestaetigung-fehlt" });
    expect(x.nichtBewertet).toEqual(expect.arrayContaining(["ausgleichszeitraum", "wunsch"]));
    expect((await post("uebernahme", { vorschlag: v.vorschlag, auswahl: [0], bestaetigt: true, nichtBewertetBestaetigt: "ja" }, r.t.LT)).code).toBe("anfrage-ungueltig");
    expect(await abdruck(r.name)).toBe(vorher);
    globalThis.__verbErsatz = (echt) => ({ ...echt, nichtBewertet: echt.nichtBewertet.filter((k) => k !== "verteilung") });
    const w = await liste(r);
    expect(w.nichtBewertet.includes("verteilung")).toBe(false);
    const y = await uebernehmen(w.vorschlag, [0], r.t.LT);
    expect(y, JSON.stringify(y)).toMatchObject({ status: 409, code: "nicht-bewertet-unbestaetigt" });
    expect(y.nichtBewertet).toContain("verteilung");
    expect(await abdruck(r.name)).toBe(vorher);
  });
  it("M20: Ablehnen während einer laufenden Übernahme ⇒ `uebernahme-laeuft`", async () => {
    const r = await raum();
    frei(true);
    const v = await liste(r);
    /* Die Übernahme hält im Haken vor dem Schreiben an; die Ablehnung kommt von außen (eigener Ablauf, nicht innerhalb der Sperre). */
    let weiter, drin;
    const halt = new Promise((f) => { weiter = f; });
    const angekommen = new Promise((f) => { drin = f; });
    S.A._pruefhaken.vorSchreiben = async () => { S.A._pruefhaken.vorSchreiben = null; drin(); await halt; };
    const uP = uebernehmen(v.vorschlag, [0, 1], r.t.LT);
    await angekommen;
    const ab = await post("ablehnen", { vorschlag: v.vorschlag }, r.t.LT);
    weiter();
    expect((await uP).status).toBe(200);
    expect(ab.code).toBe("uebernahme-laeuft");
  });
  it("C1: Ablehnen an der Protokollgrenze ⇒ `protokoll-voll`, nichts geschrieben", async () => {
    const g = bestandFuer();
    g.mandanten[0].einstellungen.modulprotokoll = Array.from({ length: 2000 }, (_, i) => ({ modul: "vorgaben", art: "pruef-fuellung", am: T0, anzahl: i }));
    const r = await raum({ bestand: g });
    frei(true);
    const v = await liste(r);
    const vorher = await abdruck(r.name);
    expect((await post("ablehnen", { vorschlag: v.vorschlag }, r.t.LT)).code).toBe("protokoll-voll");
    expect((await uebernehmen(v.vorschlag, [0], r.t.LT)).code).toBe("protokoll-voll");
    expect(await abdruck(r.name)).toBe(vorher);
  });
  it("D1: eine während des Wartens verdrängte Liste meldet `vorschlag-unbekannt` (nicht „bereits übernommen“)", async () => {
    const g = bestandFuer();
    Object.assign(g.mandanten[0].abweichungen, { [`${P(2)}|2027-01-11`]: "S", [`${P(2)}|2027-01-12`]: "F", [`${P(3)}|2027-02-09`]: "S", [`${P(3)}|2027-02-10`]: "F" });
    const r = await raum({ bestand: g });
    frei(true);
    S.V._pruefhaken.hoechst = { ...S.V.VERBESSERN_HOECHST, jeBesitzer: 2 };
    const a = await liste(r);
    const b = await liste(r, r.t.LT, "2027-01");
    expect([a.status, b.status]).toEqual([201, 201]);
    /* A hält im Haken vor dem Schreiben (unter der Raumsperre); von außen wartet die Prüfung von B auf die Sperre, dann verdrängt eine neue Liste B. */
    let weiter, drin;
    const halt = new Promise((f) => { weiter = f; });
    const angekommen = new Promise((f) => { drin = f; });
    S.A._pruefhaken.vorSchreiben = async () => { S.A._pruefhaken.vorSchreiben = null; drin(); await halt; };
    const uA = uebernehmen(a.vorschlag, [0], r.t.LT);
    await angekommen;
    const pruefung = uebernehmen(b.vorschlag, [0], r.t.LT, false);
    await new Promise((f) => setTimeout(f, 50)); // zeit-ok: echte kurze Wartezeit, damit die Prüfung an der Sperre steht (Uhr nur Date gefälscht)
    expect((await liste(r, r.t.LT, "2027-02")).status).toBe(201);   // verdrängt B (A läuft, nie verdrängt)
    weiter();
    expect((await uA).status).toBe(200);
    expect((await pruefung).code).toBe("vorschlag-unbekannt");
  });
  it("D2: Sitzung eines zweiten Betriebs im selben Raum (gleiche Personenkennung) unterscheidet abgelaufen nie von unbekannt und setzt keine Laufmarke", async () => {
    const g = bestandFuer("m-a");
    g.mandanten.push(bestandFuer("m-b").mandanten[0]);
    const r = await raum({ bestand: g });
    frei(true);
    const v = await liste(r);
    const tB = async () => (await S.sitzungAnlegen({ bestand: r.name, name: "Stab zl1", rolle: "leitung", person: "zl1", betrieb: 1, mandantId: "m-b", einheit: null }, 30 * 24 * 3600 * 1000)).token;
    expect((await uebernehmen(v.vorschlag, [0], await tB())).code).toBe("vorschlag-unbekannt");
    expect(S.V._listen.roh(v.vorschlag).laeuft).toBe(false);
    vi.setSystemTime(new Date(Date.parse(T0) + 25 * 3600 * 1000));
    const t = await tB();
    expect((await uebernehmen(v.vorschlag, [0], t)).code).toBe("vorschlag-unbekannt");
    expect((await post("ablehnen", { vorschlag: v.vorschlag }, t)).code).toBe("vorschlag-unbekannt");
    await frisch(r);
    expect((await uebernehmen(v.vorschlag, [0], r.t.LT)).code).toBe("vorschlag-abgelaufen");
  });
  it("D4: `__proto__` im Rumpf ist ein unbekanntes Feld (400), nichts gerechnet", async () => {
    const r = await raum();
    frei(true);
    const v = await liste(r);
    const n0 = laeufe();
    for (const [weg, roh] of [["liste", `{"ym":"${YM}","__proto__":{"freigabe":true}}`], ["uebernahme", `{"vorschlag":"${v.vorschlag}","auswahl":[0],"bestaetigt":true,"__proto__":{"x":1}}`],
      ["ablehnen", `{"vorschlag":"${v.vorschlag}","__proto__":{}}`]]) {
      const x = await post(weg, JSON.parse(roh), r.t.LT);
      expect([x.status, x.code], weg).toEqual([400, "anfrage-ungueltig"]);
    }
    expect(laeufe()).toBe(n0);
  });
});

describe("7. Kalender", { timeout: 300000 }, () => {
  it("Jahreswechsel (Liste im Dezember für Januar, Frist bis 07.02.) und 29.02.2028", async () => {
    for (const [jetzt, ym, s, f, bis] of [["2026-12-30T10:00:00.000Z", "2027-01", "2027-01-04", "2027-01-05", "2027-02-07"],
      ["2028-02-10T10:00:00.000Z", "2028-02", "2028-02-28", "2028-02-29", "2028-03-07"]]) {
      vi.setSystemTime(new Date(jetzt));
      const r = await raum({ ab: { [`${P(0)}|${s}`]: "S", [`${P(0)}|${f}`]: "F" }, maxFolge: 0 });
      frei(true);
      const v = await liste(r, r.t.LT, ym);
      expect(v.status, `${ym} ${JSON.stringify(v).slice(0, 300)}`).toBe(201);
      expect(v.aenderungen.map((a) => [a.datum, a.vonPersonId, a.grund])).toEqual([[f, P(0), "ruhezeit"]]);
      const u = await uebernehmen(v.vorschlag, [0], r.t.LT);
      expect(u, JSON.stringify(u).slice(0, 300)).toMatchObject({ status: 200, rueckgaengigBis: bis });
      expect((await zuruecknehmen(u.uebernahme, r.t.LT)).status).toBe(200);
      expect((await gespeichert(r.name)).abweichungen).toEqual({ [`${P(0)}|${s}`]: "S", [`${P(0)}|${f}`]: "F" });
    }
  });
});

describe("9. Tauschen und Verschieben: erst die ausdrückliche Übernahme schreibt, die Rücknahme stellt den Ausgangsstand her", { timeout: 300000 }, () => {
  const fuell = (tag, wer, dienst) => Object.fromEntries(wer.map((i) => [`${P(i)}|${tag}`, dienst]));
  /* Auch die Stabspersonen sind an dem Tag eingeteilt: kein Ersetzen möglich. */
  const stab = (tag) => Object.fromEntries(STAB.map(([pid]) => [`${pid}|${tag}`, "F"]));
  const fall = async (ab, f = () => {}) => {
    const g = bestandFuer("m1", { ab, maxFolge: 0 });
    f(g.mandanten[0]);
    const r = await raum({ bestand: g });
    frei(true);
    return r;
  };
  const hinUndZurueck = async (r, erwartet, nachher) => {
    const vorher = (await gespeichert(r.name)).abweichungen;
    const v = await liste(r);
    expect(v.status, JSON.stringify(v).slice(0, 600)).toBe(201);
    expect(v.aenderungen.map((a) => a.typ)).toEqual([erwartet]);
    expect((await gespeichert(r.name)).abweichungen).toEqual(vorher);
    const u = await uebernehmen(v.vorschlag, [0], r.t.LT);
    expect(u.status, JSON.stringify(u).slice(0, 600)).toBe(200);
    const stand = (await gespeichert(r.name)).abweichungen;
    for (const [k, w] of Object.entries(nachher)) expect(stand[k], k).toBe(w);
    const z = await zuruecknehmen(u.uebernahme, r.t.LT);
    expect(z.status, JSON.stringify(z).slice(0, 600)).toBe(200);
    expect(z.warnung.befunde).not.toBeNull();
    expect((await gespeichert(r.name)).abweichungen).toEqual(vorher);
  };
  it("Tausch", async () => {
    const r = await fall({ [`${P(0)}|2026-12-09`]: "S", [`${P(0)}|2026-12-10`]: "F", [`${P(1)}|2026-12-10`]: "N", ...fuell("2026-12-10", [2, 3, 4], "F"), ...stab("2026-12-10") });
    await hinUndZurueck(r, "tauschen", { [`${P(0)}|2026-12-10`]: "N", [`${P(1)}|2026-12-10`]: "F" });
  });
  it("Verschieben", async () => {
    const r = await fall({ [`${P(0)}|2026-12-08`]: "S", ...fuell("2026-12-09", [0, 1, 2, 3, 4], "F"), ...stab("2026-12-09") },
      (m) => { m.dienstarten.find((d) => d.id === "F").mindest = { mo_do: 1, fr: 1, sa: 0, so: 0 }; });
    await hinUndZurueck(r, "verschieben", { [`${P(0)}|2026-12-09`]: "-", [`${P(0)}|2026-12-10`]: "F" });
  });
});

describe("9. Rechnungen im Hauptprozess: nie mehrfach zugleich, nie unbegrenzt wiederholt", () => {
  const pruefe = (vorschlag, auswahl, token) => uebernehmen(vorschlag, auswahl, token, false);
  it("parallele reine Prüfungen desselben Raums: eine rechnet, die andere ist `pruefung-kurz-warten`", async () => {
    const r = await raum();
    frei(true);
    const v = await liste(r);
    const n0 = nachLaeufe();
    let weiter, drin;
    const halt = new Promise((f) => { weiter = f; });
    const angekommen = new Promise((f) => { drin = f; });
    S.V._pruefhaken.vorLesen = async () => { S.V._pruefhaken.vorLesen = null; drin(); await halt; };
    const aP = pruefe(v.vorschlag, [0], r.t.LT);
    let b;
    try {
      await angekommen;
      b = await pruefe(v.vorschlag, [1], r.t.LT);
    } finally { weiter(); }
    const a = await aP;
    expect([a.status, b.status].sort()).toEqual([200, 429]);
    expect((a.status === 429 ? a : b).code).toBe("pruefung-kurz-warten");
    expect(nachLaeufe()).toBe(n0 + 1);
  });
  it("dieselbe reine Prüfung wird nicht neu gerechnet; eine andere Auswahl und die Bestätigung schon", async () => {
    const r = await raum();
    frei(true);
    const v = await liste(r);
    const n0 = nachLaeufe();
    const a = await pruefe(v.vorschlag, [0, 1], r.t.LT);
    const b = await pruefe(v.vorschlag, [1, 0], r.t.LT);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(b.wirkung).toEqual(a.wirkung);
    expect(nachLaeufe()).toBe(n0 + 1);
    expect((await pruefe(v.vorschlag, [0], r.t.LT)).status).toBe(200);
    expect(nachLaeufe()).toBe(n0 + 2);
    expect((await uebernehmen(v.vorschlag, [0], r.t.LT)).status).toBe(200);
    expect(nachLaeufe()).toBe(n0 + 3);
  });
  it("Bestätigung ohne das Nicht-Bewertete: abgewiesen, ohne zu rechnen", async () => {
    const r = await raum();
    frei(true);
    const v = await liste(r);
    const n0 = nachLaeufe();
    const x = await post("uebernahme", { vorschlag: v.vorschlag, auswahl: [0], bestaetigt: true }, r.t.LT);
    expect(x.code).toBe("bestaetigung-fehlt");
    expect(nachLaeufe()).toBe(n0);
  });
  it("nach langer Rechnung: Pause für weitere Prüfungen, die Bestätigung der geprüften Auswahl wartet nicht", async () => {
    const r = await raum();
    frei(true);
    const v = await liste(r);
    S.V._pruefhaken.dauerMs = 60000;
    expect((await pruefe(v.vorschlag, [0], r.t.LT)).status).toBe(200);
    const n0 = nachLaeufe(), vorher = await abdruck(r.name);
    expect((await pruefe(v.vorschlag, [1], r.t.LT)).code).toBe("pruefung-kurz-warten");
    expect((await uebernehmen(v.vorschlag, [1], r.t.LT)).code).toBe("pruefung-kurz-warten");
    expect([nachLaeufe(), await abdruck(r.name)]).toEqual([n0, vorher]);
    expect((await pruefe(v.vorschlag, [0], r.t.LT)).status).toBe(200);   // eben gerechnet: ohne neue Rechnung
    expect((await uebernehmen(v.vorschlag, [0], r.t.LT)).status).toBe(200);
  });
  it("die Pause endet; eine kurze Rechnung setzt keine", async () => {
    const r = await raum();
    frei(true);
    const v = await liste(r);
    S.V._pruefhaken.dauerMs = 100;
    for (const i of [0, 1, 0]) expect((await pruefe(v.vorschlag, [i], r.t.LT)).status).toBe(200);
    S.V._pruefhaken.dauerMs = 250;
    expect((await pruefe(v.vorschlag, [0, 1], r.t.LT)).status).toBe(200);
    expect((await pruefe(v.vorschlag, [0], r.t.LT)).code).toBe("pruefung-kurz-warten");
    await new Promise((f) => setTimeout(f, 1100)); // zeit-ok: die Pause läuft an der echten Uhr (performance.now), vier mal 250 ms
    expect((await pruefe(v.vorschlag, [0], r.t.LT)).status).toBe(200);
  });
  it("Rücknahme: die reine Prüfung läuft nicht parallel und pausiert, die bestätigte Rücknahme nie", async () => {
    const r = await raum();
    frei(true);
    const v = await liste(r);
    const u = await uebernehmen(v.vorschlag, [0, 1], r.t.LT);
    const zurueck = (bestaetigt) => post("rueckgaengig", { uebernahme: u.uebernahme, ...(bestaetigt ? { bestaetigt: true } : {}) }, r.t.LT);
    let weiter, drin;
    const halt = new Promise((f) => { weiter = f; });
    const angekommen = new Promise((f) => { drin = f; });
    S.V._pruefhaken.vorLesen = async () => { S.V._pruefhaken.vorLesen = null; drin(); await halt; };
    const aP = zurueck(false);
    let b;
    try {
      await angekommen;
      b = await zurueck(false);
    } finally { weiter(); }
    const a = await aP;
    expect([a.status, b.status].sort()).toEqual([200, 429]);
    S.V._pruefhaken.dauerMs = 60000;
    expect((await zurueck(false)).status).toBe(200);
    expect((await zurueck(false)).code).toBe("pruefung-kurz-warten");
    expect((await zurueck(true)).status).toBe(200);
  });
});

describe("10. Abweisung durch Laufmarke oder Pause: die Meldung nennt die kurze Wartezeit", () => {
  it("Laufmarke und Pause (Übernahme und Rücknahme) melden denselben Text; er nennt keine Minuten", async () => {
    const { planerWegFehler, VORSCHLAG_FEHLER } = await import("../src/lib/planer-oberflaeche.js");
    const r = await raum();
    frei(true);
    const v = await liste(r);
    const pruefe = (auswahl) => uebernehmen(v.vorschlag, auswahl, r.t.LT, false);
    let weiter, drin;
    const halt = new Promise((f) => { weiter = f; });
    const angekommen = new Promise((f) => { drin = f; });
    S.V._pruefhaken.vorLesen = async () => { S.V._pruefhaken.vorLesen = null; drin(); await halt; };
    const aP = pruefe([0]);
    let b;
    try {
      await angekommen;
      b = await pruefe([1]);
    } finally { weiter(); }
    const marke = [await aP, b].find((x) => x.status === 429);
    const u = await uebernehmen(v.vorschlag, [0], r.t.LT);
    const zurueck = () => post("rueckgaengig", { uebernahme: u.uebernahme }, r.t.LT);
    S.V._pruefhaken.dauerMs = 60000;
    expect((await zurueck()).status).toBe(200);
    const pause = await zurueck();
    for (const x of [marke, pause]) {
      expect(x).toMatchObject({ status: 429, code: "pruefung-kurz-warten" });
      const text = planerWegFehler(x.status, x).text;
      expect(text).toBe(VORSCHLAG_FEHLER["pruefung-kurz-warten"]);
      expect(text).toContain("kurz warten");
      expect(text).not.toMatch(/Minute/);
    }
    /* Der gemeinsam genutzte Text der vollen Warteschlange bleibt. */
    expect(VORSCHLAG_FEHLER["planer-ausgelastet"]).toContain("in einigen Minuten");
  });
});

describe("10. Tauschen und Verschieben: Rechte, Parallelität, Freigabe, Warnung der Rücknahme, Nachvollziehbarkeit", { timeout: 300000 }, () => {
  const fuell = (tag, wer, dienst) => Object.fromEntries(wer.map((i) => [`${P(i)}|${tag}`, dienst]));
  const stab = (tag) => Object.fromEntries(STAB.map(([pid]) => [`${pid}|${tag}`, "F"]));
  const tauschRaum = async () => {
    const r = await raum({ bestand: bestandFuer("m1", { maxFolge: 0,
      ab: { [`${P(0)}|2026-12-09`]: "S", [`${P(0)}|2026-12-10`]: "F", [`${P(1)}|2026-12-10`]: "N", ...fuell("2026-12-10", [2, 3, 4], "F"), ...stab("2026-12-10") } }) });
    frei(true);
    return r;
  };
  const schiebeRaum = async () => {
    const g = bestandFuer("m1", { maxFolge: 0, ab: { [`${P(0)}|2026-12-08`]: "S", ...fuell("2026-12-09", [0, 1, 2, 3, 4], "F"), ...stab("2026-12-09") } });
    g.mandanten[0].dienstarten.find((d) => d.id === "F").mindest = { mo_do: 1, fr: 1, sa: 0, so: 0 };
    const r = await raum({ bestand: g });
    frei(true);
    return r;
  };
  const fertig = async (r) => { const v = await liste(r); expect(v.status, JSON.stringify(v).slice(0, 400)).toBe(201); return v; };

  it("Rechte: nur Leitung und Planung übernehmen und nehmen zurück; alle anderen werden abgewiesen, nichts geschrieben", async () => {
    for (const bau of [tauschRaum, schiebeRaum]) {
      const r = await bau();
      const v = await fertig(r);
      const vorher = await abdruck(r.name);
      for (const k of ["SV", "MA", "BR", "KD", "DLT", "DPL"]) {
        expect((await liste(r, r.t[k])).status, `Liste ${k}`).toBe(403);
        expect((await uebernehmen(v.vorschlag, [0], r.t[k])).status, `Übernahme ${k}`).toBe(403);
        expect((await zuruecknehmen(`pu-${"0".repeat(32)}`, r.t[k])).status, `Rücknahme ${k}`).toBe(403);
      }
      expect(await abdruck(r.name)).toBe(vorher);
    }
  });

  it("Parallele Änderung zwischen Liste und Übernahme: Liste veraltet, nichts geschrieben", async () => {
    for (const [bau, person, tag] of [[tauschRaum, P(1), "2026-12-10"], [schiebeRaum, P(0), "2026-12-09"]]) {
      const r = await bau();
      const v = await fertig(r);
      await aendern(r.name, (m) => { m.abweichungen[`${person}|${tag}`] = "-"; });
      const vorher = await abdruck(r.name);
      const u = await uebernehmen(v.vorschlag, [0], r.t.LT);
      expect([u.status, u.code]).toEqual([409, "seit-vorschlag-geaendert"]);
      expect(await abdruck(r.name)).toBe(vorher);
    }
  });

  it("Gleichzeitige Übernahme derselben Liste durch zwei Anfragen: genau eine schreibt", async () => {
    const r = await tauschRaum();
    const v = await fertig(r);
    const [a, b] = await Promise.all([uebernehmen(v.vorschlag, [0], r.t.LT), uebernehmen(v.vorschlag, [0], r.t.LT)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const m = await gespeichert(r.name);
    expect([m.abweichungen[`${P(0)}|2026-12-10`], m.abweichungen[`${P(1)}|2026-12-10`]]).toEqual(["N", "F"]);
    expect(m.aenderungen.filter((x) => x.quelle === "planer-verbessern")).toHaveLength(2);
  });

  it("Veröffentlichter Monat: keine Übernahme und keine Rücknahme, nichts geschrieben", async () => {
    for (const bau of [tauschRaum, schiebeRaum]) {
      const r = await bau();
      const v = await fertig(r);
      const u = await uebernehmen(v.vorschlag, [0], r.t.LT);
      expect(u.status).toBe(200);
      await aendern(r.name, (m) => { m.freigaben = { [YM]: { am: T0, vonRolle: "leitung" } }; });
      const vorher = await abdruck(r.name);
      const z = await zuruecknehmen(u.uebernahme, r.t.LT);
      expect([z.status, z.code]).toEqual([409, "monat-veroeffentlicht"]);
      expect(await abdruck(r.name)).toBe(vorher);
    }
  });

  it("Verschieben, Rücknahme: die Warnung nennt die Lücke am Zieltag, die dadurch wieder entsteht; Protokoll ohne Person und Tag", async () => {
    const r = await schiebeRaum();
    const v = await fertig(r);
    const [a] = v.aenderungen;
    const u = await uebernehmen(v.vorschlag, [0], r.t.LT);
    expect(u.status).toBe(200);
    const l = await anfrage("/api/planer-verbessern-rueckgaengig-liste", { methode: "POST", token: r.t.LT, rumpf: { ym: YM } });
    expect(l.eintraege).toMatchObject([{ uebernahme: u.uebernahme, anzahl: 1, gesperrt: null }]);
    for (const bestaetigt of [false, true]) {
      const z = await zuruecknehmen(u.uebernahme, r.t.LT, bestaetigt);
      expect(z.status, JSON.stringify(z).slice(0, 400)).toBe(200);
      expect(z.warnung.unterbesetzt, `bestätigt: ${bestaetigt}`).toEqual([{ datum: a.zielDatum, dienstId: "F", fehlt: 1, qualFehlt: false }]);
    }
    const protokoll = (await gespeichert(r.name)).einstellungen.modulprotokoll.filter((e) => e.modul === "planer");
    expect(protokoll.map((e) => [e.anzahl, e.von])).toEqual([[1, "zl1"], [1, "zl1"]]);
    expect(protokoll.map((e) => e.art)).toHaveLength(2);
    expect(JSON.stringify(protokoll)).not.toContain(P(0));
  });
});

describe("11. Protokoll: der Ausgang der Berechnung ist je Zustand unterscheidbar", () => {
  const zeilen = async () => { const { spurLesen } = await import("../server/lib/schutz.mjs"); return (await spurLesen(1)).filter((z) => String(z.zusatz).startsWith("Verbessern Ergebnis: ")); };
  /** Zeilen, die durch `f` hinzukommen (die Zeile entsteht beim Ende des Auftrags, ohne dass die Antwort auf sie wartet). */
  const neue = async (f) => {
    const vorher = (await zeilen()).length;
    await f();
    for (let i = 0; i < 200; i++) { const z = await zeilen(); if (z.length > vorher) { z.sort((a, b) => a.zeit.localeCompare(b.zeit)); return z.slice(vorher); }
      await new Promise((r) => setTimeout(r, 10)); } // zeit-ok: Warten auf das Schreiben der Protokollzeile (echte Platte)
    return [];
  };
  const eintrag = (z) => z.map((x) => [x.ausgang, x.zusatz]);
  it("gefunden, blockiert, nicht durchgeführt — ohne Personen und Tage", async () => {
    vi.setSystemTime(new Date(Date.parse(T0) + 60_000));
    const r = await raum();
    frei(true);
    const a = await neue(() => liste(r));
    expect(eintrag(a)).toEqual([["erfolg", "Verbessern Ergebnis: gefunden, 2 Änderungen"]]);
    await aendern(r.name, (m) => { for (const k of ["2026-12-09", "2026-12-10"]) m.angeheftet[`${P(0)}|${k}`] = { am: T0, vonRolle: "leitung" };
      for (const k of ["2026-12-10", "2026-12-11"]) m.angeheftet[`${P(1)}|${k}`] = { am: T0, vonRolle: "leitung" }; });
    let v;
    vi.setSystemTime(new Date(Date.parse(T0) + 120_000));
    const b = await neue(async () => { v = await liste(r); });
    expect(v).toMatchObject({ status: 200, ergebnisArt: "blockiert", aenderungen: [] });
    expect(eintrag(b)).toEqual([["erfolg", `Verbessern Ergebnis: blockiert (${v.blockiert} von ${v.konflikte} Konflikten)`]]);
    vi.setSystemTime(new Date(Date.parse(T0) + 180_000));
    globalThis.__verbErsatz = () => ({ ok: false, grund: "aufwand" });
    const c = await neue(() => liste(r));
    expect(eintrag(c)).toEqual([["abgewiesen", "Verbessern Ergebnis: nicht durchgeführt (aufwand-erschoepft)"]]);
    for (const z of [...a, ...b, ...c]) expect(z.zusatz).not.toMatch(/tp-\d|\d{4}-\d{2}-\d{2}|Zuname/);
  });
});

describe("12. Wiederverwendete Prüfung nur auf demselben gespeicherten Stand; Pause nach fehlgeschlagener Bestätigung", { timeout: 300000 }, () => {
  const pruefe = (v, r) => uebernehmen(v.vorschlag, [0], r.t.LT, false);
  const bestaetige = (v, r) => uebernehmen(v.vorschlag, [0], r.t.LT);
  /* Ruhezeitkonflikt auf einem Sonntag (13.12.): ob die Ersatzperson ihn übernehmen darf, hängt am ganzen Kalenderjahr (§ 11 Abs. 1),
     also an Tagen außerhalb des Fensters, an das die Liste gebunden ist (Monat ± 31 Tage). */
  const sonntagsRaum = async () => {
    const r = await raum({ ab: { [`${P(0)}|2026-12-12`]: "S", [`${P(0)}|2026-12-13`]: "F" } });
    frei(true);
    const v = await liste(r);
    expect(v.status, JSON.stringify(v).slice(0, 400)).toBe(201);
    return { r, v, q: v.aenderungen[0].nachPersonId };
  };
  /* 43 Sonntage von Januar bis Oktober: danach bleiben keine 15 freien Sonntage. */
  const SONNTAGE = Array.from({ length: 43 }, (_, i) => new Date(Date.UTC(2026, 0, 4 + 7 * i)).toISOString().slice(0, 10));
  const belegen = (r, q) => aendern(r.name, (m) => { for (const d of SONNTAGE) m.abweichungen[`${q}|${d}`] = "F"; });
  const raeumen = (r, q) => aendern(r.name, (m) => { for (const d of SONNTAGE) delete m.abweichungen[`${q}|${d}`]; });
  const schreibfehler = async (f) => { S.A._pruefhaken.ablage = kaputtAb(1); try { return await f(); } finally { S.A._pruefhaken.ablage = null; } };

  it("eine bestandene Prüfung gilt nicht weiter, wenn sich außerhalb des Fensters etwas geändert hat", async () => {
    const { r, v, q } = await sonntagsRaum();
    expect((await pruefe(v, r)).status).toBe(200);
    await belegen(r, q);
    expect(await pruefe(v, r)).toMatchObject({ status: 422, code: "verbesserung-abgelehnt" });
  });
  it("eine Ablehnung bleibt nicht stehen, wenn ihr Grund außerhalb des Fensters wieder weg ist", async () => {
    const { r, v, q } = await sonntagsRaum();
    await belegen(r, q);
    expect(await pruefe(v, r)).toMatchObject({ status: 422, code: "verbesserung-abgelehnt" });
    await raeumen(r, q);
    expect((await bestaetige(v, r)).status).toBe(200);
  });
  it("nach fehlgeschlagenem Schreiben geht die Bestätigung auf demselben Stand trotz Pause, ohne neue Rechnung", async () => {
    const r = await raum();
    frei(true);
    const v = await liste(r);
    S.V._pruefhaken.dauerMs = 60000;
    expect((await pruefe(v, r)).status).toBe(200);
    expect(await schreibfehler(() => bestaetige(v, r))).toMatchObject({ status: 503, code: "schreiben-fehlgeschlagen" });
    const n0 = nachLaeufe();
    expect((await pruefe(v, r)).status).toBe(200);
    expect((await bestaetige(v, r)).status).toBe(200);
    expect(nachLaeufe()).toBe(n0);
  });
  it("hat sich der Stand seit dem fehlgeschlagenen Schreiben geändert, gilt die Pause weiter", async () => {
    const { r, v, q } = await sonntagsRaum();
    S.V._pruefhaken.dauerMs = 60000;
    expect((await pruefe(v, r)).status).toBe(200);
    expect((await schreibfehler(() => bestaetige(v, r))).status).toBe(503);
    await belegen(r, q);
    const n0 = nachLaeufe();
    expect((await bestaetige(v, r)).code).toBe("pruefung-kurz-warten");
    expect(nachLaeufe()).toBe(n0);
  });
});
