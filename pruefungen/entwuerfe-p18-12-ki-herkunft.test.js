/* ==========================================================================
   P18-12 — Intelligence im Entwurfsmodell (docs/acc45/P18-SCHNITT.md, Review W10 I-o)
   Über den echten Handler (daten.mjs): Planvorschlag (planer-vorschlag/-uebernahme/-rueckgaengig) und Verbessern
   (planer-verbessern/-uebernahme/-rueckgaengig) in einem Monat mit Version, Entwurfsmodell an (nur in diesem Testprozess über den
   Prüfhaken von planer-entwurfsziel.mjs; die Konstante im Code ist seit 17.12.2026 an).
   - Pflicht-Mutation: Intelligence schreibt nie `abweichungen` in einem Monat mit Version — nur Entwurfszellen; die Herkunft
     (centric-vorschlag bzw. centric-verbessern) setzt der Server; ein Herkunftsfeld im Rumpf wird abgewiesen (400), nichts geschrieben.
   - Pflicht-Mutation: Rückgängig greift nach einer Veröffentlichung nicht (monat-veroeffentlicht, nichts geschrieben).
   - Gerechnet auf „veröffentlicht ⊕ Entwurf“; Basis-Fingerprint mit dem Entwurf-Hash; ohne Schalter bleibt die Sperre wie bisher.
   Nur synthetische Daten, Uhr fest.
   Aufruf: TZ=UTC npx vitest run pruefungen/entwuerfe-p18-12-ki-herkunft.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { nachAuftrag } from "./hilfen/planer-auftrag-pruefung.mjs";
import { aufgeloesterMonat, planInhaltHash, entwurfZellenHash, pruefeEntwurfsmodell, ENTWURFSMODELL_AN } from "../server/lib/entwurfsmodell.mjs";

vi.mock("../server/lib/engine/planer.mjs", async (original) => {
  const o = /** @type {any} */ (await original());
  return { ...o, get PLANER_AN() { return globalThis.__p1812Frei === true; },
    planerEinstieg: (...a) => { globalThis.__p1812Gesehen = a[0]; return o.planerEinstieg(...a); } };
});
/* B2: ein Haken MITTEN im Lauf (zwischen Start und Abschluss des Auftrags), damit der Wechsel des Ziels deterministisch dort geschieht und nicht von der Zeit abhängt. */
vi.mock("../server/lib/engine/planer-verbessern.mjs", async (original) => {
  const o = /** @type {any} */ (await original());
  return { ...o, planVerbessern: (...a) => { if (typeof globalThis.__p1812Bei === "function") globalThis.__p1812Bei(); return o.planVerbessern(...a); } };
});
vi.mock("../server/lib/planer-rechenpool.mjs", async (original) => {
  const o = /** @type {any} */ (await original());
  const h = await import("./hilfen/planer-auftrag-pruefung.mjs");
  return { ...o, rechenpoolErzeugen: (e) => h.rechenpoolImFaden(e) };
});

const T0 = "2026-11-27T10:00:00.000Z";
const YM = "2026-12";
const WIRT = "127.0.0.1:3000";
const st = { am: T0, vonRolle: "leitung" };
const FREI = Object.freeze({ betrieb: { an: true, ...st }, betriebsratFrage: { antwort: "nein", ...st }, planerSchalter: { an: true, ...st } });
const kopie = (x) => JSON.parse(JSON.stringify(x));
let wurzel, S, Z, nr = 0, raumNr = 0;

beforeAll(async () => {
  vi.useFakeTimers({ now: new Date(T0), toFake: ["Date"] });
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p1812-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 1000000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  S = { laden: () => getStore({ name: "centric", consistency: "strong" }), daten: (await import("../server/funktionen/daten.mjs")).default,
    B: await import("../server/lib/bestand.mjs"), G: await import("../server/lib/gestalt.mjs"), sitzungAnlegen: (await import("../server/lib/sitzungen.mjs")).sitzungAnlegen,
    U: await import("../server/lib/engine/planer-uebernahme.mjs") };
  Z = await import("../server/lib/planer-entwurfsziel.mjs");
  globalThis.__p1812Frei = true;
}, 180000);
afterAll(async () => {
  await (await import("../server/lib/planer-auftrag.mjs")).planerAuftraegeSchliessen();
  vi.useRealTimers();
  globalThis.__p1812Frei = false;
  if (Z) Z._pruefhaken.an = null;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});
afterEach(() => { Z._pruefhaken.an = true; vi.setSystemTime(new Date(T0)); });

/* ---------------------------------- Betriebe ---------------------------------- */
const STAB = [["l1", "leitung"], ["pl1", "planer"]];
const stab = (e1) => STAB.map(([pid, rolle]) => ({ id: pid, vorname: "Stab", nachname: `Stabname-${pid}`, rolle, status: "aktiv", wochenstunden: 40, bereich: "ALLE", qualifikationen: [] }));
const planbar = (id, e1) => ({ id, vorname: "Vorname", nachname: `Zuname-${id}`, eintritt: "2020-01-01", zugehoerigkeit: [{ einheitId: e1, ab: "2020-01-01" }],
  wochenstunden: 40, status: "aktiv", qualifikationen: [] });
/** Entwurfsmodell an, Monat YM mit Version 1 (veröffentlicht). */
function modell(m) {
  m.einstellungen = { ...m.einstellungen, entwurfsmodell: { aktiv: true, am: "2026-11-01T08:00:00Z", von: "l1" } };
  const inhalt = planInhaltHash(aufgeloesterMonat(m, YM));
  m.veroeffentlichung = { [YM]: { version: 1, inhalt, am: "2026-11-20T08:00:00Z", von: "pl1", rolle: "planer", art: "veroeffentlichung",
    verlauf: [{ version: 1, art: "veroeffentlichung", am: "2026-11-20T08:00:00Z", von: "pl1", inhalt, geaendert: 0 }] } };
  m.freigaben = { [YM]: { stand: 1, zeit: "2026-11-20T08:00:00.000Z", durch: null } };
  m.entwurfAbweichungen = {};
  m.entwuerfe = {};
  return m;
}
/** Planvorschlag: vier planbare Personen, Frühdienst je Tag eine Person. */
function vorschlagBetrieb() {
  const g = baueLeerenBetrieb({ name: "T", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" });
  const m = g.mandanten[0];
  m.id = "m1"; m.status = "aktiv";
  const e1 = m.einheiten[0].id;
  m.personen = [...["p1", "p2", "p3", "p4"].map((id) => planbar(id, e1)), ...stab(e1)];
  m.dienstarten = m.dienstarten.map((d) => (d.id === "F" ? { ...d, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } } : d));
  m.einstellungen = { ...m.einstellungen, kiSteuerung: structuredClone(FREI) };
  m.abweichungen = { "p4|2026-12-20": "-" };
  modell(m);
  g.version = 9;
  return g;
}
/** Verbessern: zwei Ruhezeitkonflikte (wie intelligence-planer-verbessern-aktion.test.js). */
const P = (i) => `tp-${1000 + i}`;
function verbessernBetrieb() {
  const g = baueLeerenBetrieb({ name: "T", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" });
  const m = g.mandanten[0];
  m.id = "m1"; m.status = "aktiv";
  const e1 = m.einheiten[0].id;
  m.personen = [...[0, 1, 2, 3, 4].map((i) => planbar(P(i), e1)), ...stab(e1)];
  m.einstellungen = { ...m.einstellungen, kiSteuerung: structuredClone(FREI), maxFolge: 1 };
  m.abweichungen = { [`${P(0)}|2026-12-09`]: "S", [`${P(0)}|2026-12-10`]: "F", [`${P(1)}|2026-12-10`]: "S", [`${P(1)}|2026-12-11`]: "F",
    ...Object.fromEntries([P(2), P(3), P(4), "l1", "pl1"].map((pid) => [`${pid}|2026-12-11`, "-"])) };
  modell(m);
  g.version = 9;
  return g;
}
async function raum(g) {
  const name = `p1812-${++raumNr}`;
  await S.B.bestandSchreiben(S.laden(), name, S.G.personenAngleichen(g), { durch: "Pruefung" });
  const r = { name, t: {} };
  for (const [k, pid, rolle] of [["LT", "l1", "leitung"], ["PL", "pl1", "planer"]])
    r.t[k] = (await S.sitzungAnlegen({ bestand: name, name: `Stab ${pid}`, rolle, person: pid, betrieb: 0, mandantId: "m1", einheit: null }, 30 * 24 * 3600 * 1000)).token;
  return r;
}
async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.83.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await S.daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf === undefined ? {} : rumpf) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
const post = async (weg, rumpf, token) => {
  const a = await anfrage(`/api/${weg}`, { methode: "POST", token, rumpf });
  return weg === "planer-vorschlag" || weg === "planer-verbessern" ? nachAuftrag(anfrage, a, token) : a;
};
const lesen = async (name) => S.B.bestandLesenStreng(S.laden(), name);
const gespeichert = async (name) => (await lesen(name)).bestand.mandanten[0];
const abdruck = async (name) => { const l = await lesen(name); return JSON.stringify({ stand: l.stand, bestand: l.bestand }); };
const aendern = async (name, f) => { const b = kopie((await lesen(name)).bestand); f(b.mandanten[0]); await S.B.bestandSchreiben(S.laden(), name, b, { durch: "Pruefung" }); };
/** Eine Veröffentlichung nachbilden: die Entwurfszellen in `abweichungen`, Version 2, Entwurf weg. */
const veroeffentlicht = (m) => {
  for (const [k, z] of Object.entries(m.entwurfAbweichungen || {})) if (z.wert === null) delete m.abweichungen[k]; else m.abweichungen[k] = z.wert;
  m.entwurfAbweichungen = {};
  m.entwuerfe = {};
  const inhalt = planInhaltHash(aufgeloesterMonat(m, YM));
  const v = m.veroeffentlichung[YM];
  m.veroeffentlichung[YM] = { ...v, version: 2, inhalt, verlauf: [...v.verlauf, { version: 2, art: "veroeffentlichung", am: "2026-11-27T09:00:00Z", von: "pl1", inhalt, geaendert: 1 }] };
  m.freigaben[YM] = { ...m.freigaben[YM], stand: 2 };
};
const MONAT_VEROEFFENTLICHT = { status: 409, code: "monat-veroeffentlicht", hinweis: "entwurfsweg" };

describe("P18-12 Planvorschlag im Monat mit Version", { timeout: 300000 }, () => {
  it("Grundlage: die Konstante ist an (17.12.2026); der Prüfhaken überstimmt sie nur hier, in beide Richtungen", () => {
    expect(ENTWURFSMODELL_AN).toBe(true);
    Z._pruefhaken.an = true;
    expect(Z.entwurfsziel(vorschlagBetrieb().mandanten[0], YM)).toEqual({ version: 1 });
    expect(Z.entwurfsziel(vorschlagBetrieb().mandanten[0], "2027-01")).toBeNull();
    Z._pruefhaken.an = false;
    expect(Z.entwurfsziel(vorschlagBetrieb().mandanten[0], YM)).toBeNull();
  });

  it("Pflicht-Mutation: Übernahme schreibt Entwurfszellen mit Herkunft centric-vorschlag, nie `abweichungen`; Rücknahme stellt den Entwurf her", async () => {
    Z._pruefhaken.an = true;
    const r = await raum(vorschlagBetrieb());
    const vorher = await gespeichert(r.name);
    const v = await post("planer-vorschlag", { ym: YM }, r.t.LT);
    expect(v.status, JSON.stringify(v).slice(0, 300)).toBe(201);
    const gewaehlt = v.eintraege.slice(0, 3);
    const u = await post("planer-uebernahme", { vorschlag: v.vorschlag, auswahl: gewaehlt.map((e) => e.index), bestaetigt: true }, r.t.LT);
    expect(u.status, JSON.stringify(u).slice(0, 300)).toBe(200);
    const m = await gespeichert(r.name);
    expect(m.abweichungen).toEqual(vorher.abweichungen);
    expect(m.aenderungen || []).toEqual(vorher.aenderungen || []);
    expect(m.veroeffentlichung).toEqual(vorher.veroeffentlichung);
    for (const e of gewaehlt)
      expect(m.entwurfAbweichungen[`${e.personId}|${e.datum}`]).toEqual({ wert: e.dienstId, basis: aufgeloesterMonat(vorher, YM)[`${e.personId}|${e.datum}`],
        herkunft: "centric-vorschlag", am: T0, von: "l1" });
    expect(Object.keys(m.entwurfAbweichungen)).toHaveLength(3);
    expect(m.entwuerfe[YM]).toEqual({ status: "offen", basisVersion: 1, entwurf: entwurfZellenHash(m, YM), geaendertAm: T0, zurPruefung: null });
    expect(pruefeEntwurfsmodell(m)).toBeNull();
    const satz = m.planerRueckgaengig.find((s) => s.id === u.uebernahme);
    expect(satz).toMatchObject({ ziel: "entwurf", version: 1 });
    /* Rücknahme: Zellen weg, Kopf weg, `abweichungen` unverändert. */
    const z = await post("planer-rueckgaengig", { uebernahme: u.uebernahme, bestaetigt: true }, r.t.LT);
    expect(z.status, JSON.stringify(z).slice(0, 300)).toBe(200);
    const n = await gespeichert(r.name);
    expect(n.abweichungen).toEqual(vorher.abweichungen);
    expect(n.entwurfAbweichungen).toEqual({});
    expect(n.entwuerfe).toEqual({});
  });

  it("Pflicht: der Rumpf bestimmt die Herkunft nie — ein Herkunftsfeld ist 400 anfrage-ungueltig, nichts geschrieben", async () => {
    Z._pruefhaken.an = true;
    const r = await raum(vorschlagBetrieb());
    const v = await post("planer-vorschlag", { ym: YM }, r.t.LT);
    expect(v.status).toBe(201);
    const vorher = await abdruck(r.name);
    for (const mehr of [{ herkunft: "mensch" }, { herkunft: "centric-verbessern" }, { zellen: [{ herkunft: "mensch" }] }, { ziel: "bestand" }]) {
      const x = await post("planer-uebernahme", { vorschlag: v.vorschlag, auswahl: [0], bestaetigt: true, ...mehr }, r.t.LT);
      expect([x.status, x.code], JSON.stringify(mehr)).toEqual([400, "anfrage-ungueltig"]);
    }
    expect(await abdruck(r.name)).toBe(vorher);
    for (const mehr of [{ ym: YM, herkunft: "mensch" }]) expect((await post("planer-vorschlag", mehr, r.t.LT)).code).toBe("anfrage-ungueltig");
  });

  it("gerechnet auf „veröffentlicht ⊕ Entwurf“: der Planer sieht die Entwurfszelle; der Fingerprint trägt den Entwurf-Hash", async () => {
    Z._pruefhaken.an = true;
    const g = vorschlagBetrieb();
    const m0 = g.mandanten[0];
    m0.entwurfAbweichungen = { "p1|2026-12-15": { wert: "F", basis: aufgeloesterMonat(m0, YM)["p1|2026-12-15"], herkunft: "mensch", am: T0, von: "pl1" } };
    m0.entwuerfe = { [YM]: { status: "offen", basisVersion: 1, entwurf: entwurfZellenHash(m0, YM), geaendertAm: T0, zurPruefung: null } };
    const r = await raum(g);
    const v = await post("planer-vorschlag", { ym: YM }, r.t.LT);
    expect(v.status, JSON.stringify(v).slice(0, 300)).toBe(201);
    expect(globalThis.__p1812Gesehen.abweichungen["p1|2026-12-15"]).toBe("F");
    expect(v.eintraege.some((e) => e.datum === "2026-12-15")).toBe(false);   // der Tag ist schon besetzt (durch den Entwurf)
    /* Gebunden an den Entwurf: ändert sich nur dessen Basis (nicht der Wert), ist der Vorschlag verbraucht — nichts geschrieben. */
    await aendern(r.name, (m) => {
      m.entwurfAbweichungen["p1|2026-12-15"].basis = m.entwurfAbweichungen["p1|2026-12-15"].basis === "-" ? "F" : "-";
      m.entwuerfe[YM].entwurf = entwurfZellenHash(m, YM);
    });
    const vorher = await abdruck(r.name);
    const u = await post("planer-uebernahme", { vorschlag: v.vorschlag, auswahl: [0], bestaetigt: true }, r.t.LT);
    expect([u.status, u.code]).toEqual([409, "seit-vorschlag-geaendert"]);
    expect(await abdruck(r.name)).toBe(vorher);
    expect([(await post("planer-uebernahme", { vorschlag: v.vorschlag, auswahl: [0], bestaetigt: true }, r.t.LT)).status]).toEqual([404]);
  });

  it("Pflicht-Mutation: Rückgängig nach der Veröffentlichung — monat-veroeffentlicht, nichts geschrieben (Prüfung und Ausführung)", async () => {
    Z._pruefhaken.an = true;
    const r = await raum(vorschlagBetrieb());
    const v = await post("planer-vorschlag", { ym: YM }, r.t.LT);
    const u = await post("planer-uebernahme", { vorschlag: v.vorschlag, auswahl: [0, 1], bestaetigt: true }, r.t.LT);
    expect(u.status).toBe(200);
    await aendern(r.name, veroeffentlicht);
    const vorher = await abdruck(r.name);
    for (const bestaetigt of [true, false])
      expect(await post("planer-rueckgaengig", { uebernahme: u.uebernahme, bestaetigt }, r.t.LT)).toMatchObject(MONAT_VEROEFFENTLICHT);
    expect(await abdruck(r.name)).toBe(vorher);
  });

  it("ein Datensatz ohne Ziel (vor der ersten Version übernommen) greift im Monat mit Version nicht", async () => {
    Z._pruefhaken.an = true;
    const g = vorschlagBetrieb();
    const m0 = g.mandanten[0];
    for (const f of ["veroeffentlichung", "entwurfAbweichungen", "entwuerfe"]) delete m0[f];
    m0.freigaben = {};
    const r = await raum(g);
    const v = await post("planer-vorschlag", { ym: YM }, r.t.LT);
    const u = await post("planer-uebernahme", { vorschlag: v.vorschlag, auswahl: [0], bestaetigt: true }, r.t.LT);
    expect(u.status, JSON.stringify(u).slice(0, 300)).toBe(200);
    expect((await gespeichert(r.name)).planerRueckgaengig.find((s) => s.id === u.uebernahme)).not.toHaveProperty("ziel");
    /* Ohne Spiegel in `freigaben`: die eigene Regel greift, nicht erst die Sichtbarkeitssperre. */
    await aendern(r.name, (m) => { modell(m); m.freigaben = {}; });
    const vorher = await abdruck(r.name);
    expect(await post("planer-rueckgaengig", { uebernahme: u.uebernahme, bestaetigt: true }, r.t.LT)).toMatchObject(MONAT_VEROEFFENTLICHT);
    expect(await abdruck(r.name)).toBe(vorher);
  });

  it("ohne Schalter: wie bisher gesperrt (monat-veroeffentlicht), nichts gerechnet oder geschrieben", async () => {
    Z._pruefhaken.an = false;
    const r = await raum(vorschlagBetrieb());
    const vorher = await abdruck(r.name);
    expect(await post("planer-vorschlag", { ym: YM }, r.t.LT)).toMatchObject(MONAT_VEROEFFENTLICHT);
    expect(await abdruck(r.name)).toBe(vorher);
  });

  it("Rücknahme stellt eine frühere menschliche Zelle unverändert her (Herkunft mensch bleibt)", () => {
    Z._pruefhaken.an = true;
    const m = vorschlagBetrieb().mandanten[0];
    const k = "p2|2026-12-16";
    const basis = aufgeloesterMonat(m, YM)[k];
    const mensch = { wert: "-", basis, herkunft: "mensch", am: "2026-11-26T08:00:00.000Z", von: "pl1" };
    m.entwurfAbweichungen = { [k]: mensch };
    m.entwuerfe = { [YM]: { status: "offen", basisVersion: 1, entwurf: entwurfZellenHash(m, YM), geaendertAm: T0, zurPruefung: null } };
    const o = { herkunft: "centric-vorschlag", am: T0, von: "l1", version: 1, heute: "2026-11-27" };
    const hin = Z.patchInEntwurf(m, YM, { abweichungen: { [k]: "F" } }, o);
    expect(hin.ok).toBe(true);
    expect(hin.mandant.entwurfAbweichungen[k]).toEqual({ wert: "F", basis, herkunft: "centric-vorschlag", am: T0, von: "l1" });
    expect(hin.vorher).toEqual({ [k]: mensch });
    const zurueck = Z.patchInEntwurf(hin.mandant, YM, { abweichungen: { [k]: "-" } }, { ...o, zurueck: hin.vorher });
    expect(zurueck.mandant.entwurfAbweichungen[k]).toEqual(mensch);
    expect(zurueck.mandant.abweichungen).toEqual(m.abweichungen);
    /* Herkunft nur aus der festen Liste der KI-Wege; heute und vergangene Tage nie. */
    expect(Z.patchInEntwurf(m, YM, { abweichungen: { [k]: "F" } }, { ...o, herkunft: "mensch" })).toEqual({ ok: false, grund: "anwendung-fehlgeschlagen" });
    expect(Z.patchInEntwurf(m, YM, { abweichungen: { "p2|2026-12-01": "F" } }, { ...o, heute: "2026-12-01" })).toEqual({ ok: false, grund: "vergangen" });
  });
});

describe("P18-12 Verbessern im Monat mit Version", { timeout: 300000 }, () => {
  it("Pflicht-Mutation: Übernahme schreibt Entwurfszellen mit Herkunft centric-verbessern, nie `abweichungen`; Rücknahme danach nur bis zur Veröffentlichung", async () => {
    Z._pruefhaken.an = true;
    const r = await raum(verbessernBetrieb());
    const vorher = await gespeichert(r.name);
    const v = await post("planer-verbessern", { ym: YM }, r.t.LT);
    expect(v.status, JSON.stringify(v).slice(0, 300)).toBe(201);
    expect(v.aenderungen.length).toBeGreaterThan(0);
    for (const mehr of [{ herkunft: "mensch" }, { herkunft: "centric-vorschlag" }])
      expect((await post("planer-verbessern-uebernahme", { vorschlag: v.vorschlag, auswahl: [0], bestaetigt: true, nichtBewertetBestaetigt: true, ...mehr }, r.t.LT)).code)
        .toBe("anfrage-ungueltig");
    const u = await post("planer-verbessern-uebernahme", { vorschlag: v.vorschlag, auswahl: [0], bestaetigt: true, nichtBewertetBestaetigt: true }, r.t.LT);
    expect(u.status, JSON.stringify(u).slice(0, 300)).toBe(200);
    const m = await gespeichert(r.name);
    expect(m.abweichungen).toEqual(vorher.abweichungen);
    expect(m.aenderungen || []).toEqual(vorher.aenderungen || []);
    const zellen = Object.values(m.entwurfAbweichungen);
    expect(zellen.length).toBeGreaterThan(0);
    for (const z of zellen) expect(z).toMatchObject({ herkunft: "centric-verbessern", am: T0, von: "l1" });
    expect(m.entwuerfe[YM]).toMatchObject({ status: "offen", basisVersion: 1, entwurf: entwurfZellenHash(m, YM) });
    expect(pruefeEntwurfsmodell(m)).toBeNull();
    /* Nach der Veröffentlichung greift die Rücknahme nicht mehr. */
    await aendern(r.name, veroeffentlicht);
    const davor = await abdruck(r.name);
    expect(await post("planer-verbessern-rueckgaengig", { uebernahme: u.uebernahme, bestaetigt: true }, r.t.LT)).toMatchObject(MONAT_VEROEFFENTLICHT);
    expect(await abdruck(r.name)).toBe(davor);
    const liste = await post("planer-verbessern-rueckgaengig-liste", { ym: YM }, r.t.LT);
    expect(liste.eintraege.find((e) => e.uebernahme === u.uebernahme).gesperrt).toBe("monat-veroeffentlicht");
  });

  it("Rücknahme vor der Veröffentlichung: der Entwurf ist wieder leer, `abweichungen` unverändert", async () => {
    Z._pruefhaken.an = true;
    const r = await raum(verbessernBetrieb());
    const vorher = await gespeichert(r.name);
    const v = await post("planer-verbessern", { ym: YM }, r.t.LT);
    const u = await post("planer-verbessern-uebernahme", { vorschlag: v.vorschlag, auswahl: [0], bestaetigt: true, nichtBewertetBestaetigt: true }, r.t.LT);
    expect(u.status).toBe(200);
    const liste = await post("planer-verbessern-rueckgaengig-liste", { ym: YM }, r.t.LT);
    expect(liste.eintraege.find((e) => e.uebernahme === u.uebernahme).gesperrt).toBeNull();
    const z = await post("planer-verbessern-rueckgaengig", { uebernahme: u.uebernahme, bestaetigt: true }, r.t.LT);
    expect(z.status, JSON.stringify(z).slice(0, 300)).toBe(200);
    const n = await gespeichert(r.name);
    expect(n.abweichungen).toEqual(vorher.abweichungen);
    expect(n.entwurfAbweichungen).toEqual({});
    expect(n.entwuerfe).toEqual({});
  });

  it("WP-I9 PR-C: der Server nennt das Ziel für die Oberfläche (`ziel`: entwurf) in Liste, Prüfung, Übernahme, Rücknahme-Liste und Rücknahme; sonst nichts Neues, keine Mitteilung", async () => {
    Z._pruefhaken.an = true;
    const r = await raum(verbessernBetrieb());
    const v = await post("planer-verbessern", { ym: YM }, r.t.LT);
    expect(v).toMatchObject({ status: 201, ziel: "entwurf", mitteilungen: { versandt: false } });
    const p = await post("planer-verbessern-uebernahme", { vorschlag: v.vorschlag, auswahl: [0] }, r.t.LT);
    expect(p).toMatchObject({ status: 200, geprueft: true, geschrieben: false, ziel: "entwurf" });
    const u = await post("planer-verbessern-uebernahme", { vorschlag: v.vorschlag, auswahl: [0], bestaetigt: true, nichtBewertetBestaetigt: true }, r.t.LT);
    expect(u).toMatchObject({ status: 200, geschrieben: true, ziel: "entwurf", mitteilungen: { versandt: false, planFreigegeben: false } });
    const liste = await post("planer-verbessern-rueckgaengig-liste", { ym: YM }, r.t.LT);
    expect(liste.eintraege.find((e) => e.uebernahme === u.uebernahme)).toMatchObject({ ziel: "entwurf", gesperrt: null });
    const rp = await post("planer-verbessern-rueckgaengig", { uebernahme: u.uebernahme }, r.t.LT);
    expect(rp).toMatchObject({ status: 200, geprueft: true, geschrieben: false, ziel: "entwurf" });
    const z = await post("planer-verbessern-rueckgaengig", { uebernahme: u.uebernahme, bestaetigt: true }, r.t.LT);
    expect(z).toMatchObject({ status: 200, geschrieben: true, ziel: "entwurf" });
  });

  it("WP-I9 PR-C: nach einer Veröffentlichung zeigt die gesperrte Rücknahme weiter das Ziel des Datensatzes (entwurf), und die Prüfung der Rücknahme ist abgewiesen", async () => {
    Z._pruefhaken.an = true;
    const r = await raum(verbessernBetrieb());
    const v = await post("planer-verbessern", { ym: YM }, r.t.LT);
    const u = await post("planer-verbessern-uebernahme", { vorschlag: v.vorschlag, auswahl: [0], bestaetigt: true, nichtBewertetBestaetigt: true }, r.t.LT);
    expect(u.status).toBe(200);
    await aendern(r.name, veroeffentlicht);
    const e = (await post("planer-verbessern-rueckgaengig-liste", { ym: YM }, r.t.LT)).eintraege.find((x) => x.uebernahme === u.uebernahme);
    expect(e).toMatchObject({ gesperrt: "monat-veroeffentlicht", ziel: "entwurf" });
    const rp = await post("planer-verbessern-rueckgaengig", { uebernahme: u.uebernahme }, r.t.LT);
    expect(rp).toMatchObject({ status: 409, code: "monat-veroeffentlicht" });
    expect(rp.ziel).toBeUndefined();
  });

  it("WP-I9 PR-C Negativ: Betriebsrat, Kunde, Beschäftigte und fremder Betrieb bekommen weder Liste noch `ziel`; die Liste eines anderen Betriebs ist unbekannt", async () => {
    Z._pruefhaken.an = true;
    const r = await raum(verbessernBetrieb());
    const v = await post("planer-verbessern", { ym: YM }, r.t.LT);
    expect(v.status).toBe(201);
    const fremd = await raum(verbessernBetrieb());
    for (const rolle of ["betriebsrat", "kunde", "mitarbeiter", "schichtleitung"]) {
      const t = (await S.sitzungAnlegen({ bestand: r.name, name: `Test ${rolle}`, rolle, person: rolle === "betriebsrat" ? null : P(0), betrieb: 0, mandantId: "m1", einheit: null }, 3600 * 1000)).token;
      for (const [weg, rumpf] of [["planer-verbessern", { ym: YM }], ["planer-verbessern-uebernahme", { vorschlag: v.vorschlag, auswahl: [0] }],
        ["planer-verbessern-rueckgaengig-liste", { ym: YM }], ["planer-verbessern-rueckgaengig", { uebernahme: "pu-" + "0".repeat(32) }]]) {
        const x = await anfrage(`/api/${weg}`, { methode: "POST", token: t, rumpf });
        expect([rolle, weg, x.status], JSON.stringify(x).slice(0, 200)).toEqual([rolle, weg, 403]);
        expect(x.ziel, `${rolle} ${weg}`).toBeUndefined();
      }
    }
    const x = await post("planer-verbessern-uebernahme", { vorschlag: v.vorschlag, auswahl: [0] }, fremd.t.LT);
    expect(x.ziel).toBeUndefined();
    expect([x.status, x.code]).toEqual([404, "vorschlag-unbekannt"]);
  });

  /** Monat mit Version, aber ohne Freigabe dieses Monats und mit einem anderen freigegebenen Monat: mit Entwurfsmodell Ziel „entwurf“, ohne es der bisherige Weg ohne Sperre. */
  const zweiZiele = () => {
    const g = verbessernBetrieb();
    g.mandanten[0].freigaben = { "2026-11": { stand: 1, zeit: "2026-11-20T08:00:00.000Z", durch: null } };
    return g;
  };
  it("WP-I9 PR-C B2: wechselt das Ziel zwischen Start und Abschluss der Berechnung, ist der Auftrag „veraltet“ (seit-vorschlag-geaendert); ohne Wechsel entsteht die Liste mit dem Ziel", async () => {
    Z._pruefhaken.an = true;
    const r0 = await raum(zweiZiele());
    const ohne = await post("planer-verbessern", { ym: YM }, r0.t.LT);
    expect(ohne, JSON.stringify(ohne).slice(0, 300)).toMatchObject({ status: 201, ziel: "entwurf" });
    for (const nachher of [false, true]) {
      Z._pruefhaken.an = !nachher;
      const r = await raum(zweiZiele());
      let gerufen = 0;
      /* Der Haken steht vor dem Start (die Berechnung beginnt gleich danach) und greift erst IM Lauf, nach den Prüfungen des Starts. */
      globalThis.__p1812Bei = () => { gerufen += 1; Z._pruefhaken.an = nachher; };   // zwischen Start und Abschluss: das Ziel wechselt (Entwurf <-> Plan)
      let x;
      try {
        const start = await anfrage("/api/planer-verbessern", { methode: "POST", token: r.t.LT, rumpf: { ym: YM } });
        expect(start, JSON.stringify(start).slice(0, 300)).toMatchObject({ status: 202 });
        x = await nachAuftrag(anfrage, start, r.t.LT);
      } finally { globalThis.__p1812Bei = undefined; }
      expect(gerufen, "der Wechsel geschah im Lauf").toBe(1);
      expect(x.auftrag.zustand, JSON.stringify(x).slice(0, 300)).toBe("veraltet");
      expect([x.status, x.code]).toEqual([409, "seit-vorschlag-geaendert"]);
    }
  });
  it("WP-I9 PR-C B1: wechselt das Ziel zwischen Liste und Übernahme, gilt die Liste als veraltet; nichts wird geschrieben, die Liste ist verbraucht", async () => {
    Z._pruefhaken.an = true;
    const r = await raum(zweiZiele());
    const v = await post("planer-verbessern", { ym: YM }, r.t.LT);
    expect(v).toMatchObject({ status: 201, ziel: "entwurf" });
    const vorher = await abdruck(r.name);
    Z._pruefhaken.an = false;
    const x = await post("planer-verbessern-uebernahme", { vorschlag: v.vorschlag, auswahl: [0], bestaetigt: true, nichtBewertetBestaetigt: true }, r.t.LT);
    expect([x.status, x.code, x.ziel]).toEqual([409, "seit-vorschlag-geaendert", undefined]);
    expect(await abdruck(r.name)).toBe(vorher);
    expect((await post("planer-verbessern-uebernahme", { vorschlag: v.vorschlag, auswahl: [0] }, r.t.LT)).code).toBe("vorschlag-unbekannt");
  });

  it("ohne Schalter: wie bisher gesperrt", async () => {
    Z._pruefhaken.an = false;
    const r = await raum(verbessernBetrieb());
    expect(await post("planer-verbessern", { ym: YM }, r.t.LT)).toMatchObject(MONAT_VEROEFFENTLICHT);
  });
});
