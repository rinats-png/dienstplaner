/* ==========================================================================
   W216 (N-14, Betreiber 06.12.2026): Vergleichsorakel des HEUTIGEN Speicherwegs (Voll-PUT, Teil-PUT, Sicht je Rolle), additiv zur
   Oberflächenbasis (pruefungen/basis/vergleich*.json bleibt unberührt). Ein späteres Variante-C-Ergebnis wird byte-gleich gegen diese Basis
   verglichen (`pruefungen/basis/orakel-2026-12-06.json`).

   Rollen/Fälle (die Oberflächenbasis deckt sie nicht ab, F33 „Grenze“): Leitung, Planung, Schichtverantwortung (subplaner), Mitarbeiter,
   Betriebsrat/Mitarbeitervertretung ohne Person und ohne Einheit, mit Person (personengebunden), mit Einheitszuordnung, betriebsweit (ALLE);
   dazu dieselben Betriebsratsfälle mit CENTRIC_BR_GELTUNG_SERVER=true (F32).
   Je Fall sechs Wege: GET /api/bestand (Sicht), Voll-PUT mit der eigenen Sicht unverändert, Voll-PUT mit geänderter Person,
   Voll-PUT mit geänderter Einstellung, Voll-PUT mit neuem Planeintrag, Teil-POST /api/bestand/teile (kern:einstellungen).
   Gemessen wird nur Beobachtbares: Status, Hash der Antwort-Sicht und Hash des gespeicherten Betriebs — mit normierten Kennungen
   (Kennungen des Demobestands sind zufällig; die Reihenfolge ihres ersten Auftretens ist es nicht) und fester Uhr.
   Neue Basis: W216_BASIS=1 npx vitest run pruefungen/w216-orakel.test.js (schreibt nur diese eine Datei). Eine Abweichung ist ein Befund,
   keine Basis zum Nachziehen. Nur synthetische Daten, Temp-Ordner.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { demobestand } from "../src/lib/fachlogik.js";
import { imWirkungsRaum } from "../server/lib/wirkungsraum.mjs";

const BASIS = new URL("./basis/orakel-2026-12-06.json", import.meta.url).pathname;
const SCHREIBEN = process.env.W216_BASIS === "1";
const LIMIT = 600000;
const WIRT = "127.0.0.1:3000";
const kopie = (x) => JSON.parse(JSON.stringify(x));
const norm = (x) => { const m = new Map(); return JSON.stringify(x).replace(/\b(?:[a-z]{1,3}_)+[a-z0-9]{6,8}\b/g, (t) => { if (!m.has(t)) m.set(t, `ID${m.size}`); return m.get(t); }); };
const hash = (x) => createHash("sha256").update(norm(x)).digest("hex").slice(0, 16);

/* Feste Zeitzone vor jeder Zeitformatierung: demobestand() und der Server schreiben lokale Zeitstrings („6.12.2026, 09:00:00“); ohne feste
   Zeitzone hingen die Hashes an TZ der Umgebung (TZ=UTC: 56 rot). Die Basis ist unter Europe/Berlin entstanden. */
process.env.TZ = "Europe/Berlin";
/* Feste Uhr schon beim Laden: demobestand() stempelt „erstellt“/„zeit“ mit der Uhr. */
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-09-29T07:00:00Z"));
const ROH = demobestand();
const M0 = ROH.mandanten[0];
const EA = M0.einheiten[1].id;
const je = (rolle) => M0.personen.find((p) => p.rolle === rolle && p.status === "aktiv");
const LEIT = je("leitung"), PLAN = je("planer"), SV = je("subplaner"), MA = M0.personen.find((p) => p.rolle === "mitarbeiter" && p.status === "aktiv"), BR = je("betriebsrat");
const FAELLE = {
  leitung: { rolle: "leitung", person: LEIT.id },
  planung: { rolle: "planer", person: PLAN.id },
  schichtverantwortung: { rolle: "subplaner", person: SV.id },
  mitarbeiter: { rolle: "mitarbeiter", person: MA.id },
  "br-code": { rolle: "betriebsrat", person: null, einheit: null },
  "br-person": { rolle: "betriebsrat", person: BR.id, einheit: EA },
  "br-einheit": { rolle: "betriebsrat", person: null, einheit: EA },
  "br-alle": { rolle: "betriebsrat", person: null, einheit: "ALLE" },
  "br-code+f32": { rolle: "betriebsrat", person: null, einheit: null, f32: true },
  "br-einheit+f32": { rolle: "betriebsrat", person: null, einheit: EA, f32: true },
  "br-alle+f32": { rolle: "betriebsrat", person: null, einheit: "ALLE", f32: true },
};

let wurzel, daten, B, G, S, store, nr = 0;
const ergebnis = {};
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-09-29T07:00:00Z"));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w216-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-w216-0123456789";
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 1000000 };
  store = (await import("../server/lib/ablage.mjs")).getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  S = await import("../server/lib/sitzungen.mjs");
  daten = (await import("../server/funktionen/daten.mjs")).default;
}, LIMIT);
afterAll(async () => {
  delete process.env.CENTRIC_TEILSPEICHERUNG; delete process.env.CENTRIC_BR_GELTUNG_SERVER; vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (SCHREIBEN) {
    writeFileSync(BASIS, JSON.stringify({ format: 1, festzeit: "2026-09-29T07:00:00Z", faelle: ergebnis }, null, 1) + "\n");
  }
});

async function anfrage(pfad, token, methode = "GET", rumpf) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.216.${Math.floor(nr / 250) % 250}.${nr % 250}`, authorization: `Bearer ${token}`,
    ...(methode === "GET" ? {} : { "content-type": "application/json" }) };
  const a = await imWirkungsRaum(null, () => daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf) }) }), {}));
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}

/** Ein frischer Raum und eine Sitzung je Weg: Wege beeinflussen sich nicht. */
async function frisch(fall, weg) {
  const f = FAELLE[fall];
  const raum = `w216-${fall}-${weg}`.replace(/[^a-z0-9-]/g, "-");
  if (f.f32) process.env.CENTRIC_BR_GELTUNG_SERVER = "true"; else delete process.env.CENTRIC_BR_GELTUNG_SERVER;
  await B.bestandSchreiben(store, raum, G.personenAngleichen(kopie(ROH)), { durch: "Pruefung" });
  const { f32, ...s } = f; void f32;
  const token = (await S.sitzungAnlegen({ bestand: raum, name: `${fall}-${weg}`, betrieb: 0, mandantId: M0.id, ...s }, 2 * 3600 * 1000)).token;
  const gespeichert = async () => hash((await B.bestandLesenStreng(store, raum)).bestand);
  return { raum, token, gespeichert };
}

const antwortHash = (r) => hash(r.bestand ? { bestand: r.bestand } : { fehler: r.fehler || r.grund || r.meldung || null, rest: Object.keys(r).sort() });
const fehlertext = (r) => (r.bestand ? undefined : norm(r.fehler || r.grund || r.meldung || r.error || "").slice(0, 200));
const messen = async (r, gespeichert) => ({ status: r.status, antwort: antwortHash(r), ...(r.bestand ? {} : { fehlertext: fehlertext(r) }), gespeichert: await gespeichert() });

const WEGE = {
  async get(fall) {
    const { token, gespeichert } = await frisch(fall, "get");
    const r = await anfrage("/api/bestand", token);
    return { status: r.status, antwort: antwortHash(r), versionen: r.teile ? Object.keys(r.teile.versionen || {}).sort() : null, gespeichert: await gespeichert() };
  },
  async rueck(fall) {
    const { token, gespeichert } = await frisch(fall, "rueck");
    const g = await anfrage("/api/bestand", token);
    if (g.status !== 200) return { get: g.status };
    return messen(await anfrage("/api/bestand", token, "PUT", { bestand: kopie(g.bestand), etag: g.etag }), gespeichert);
  },
  async person(fall) {
    const { token, gespeichert } = await frisch(fall, "person");
    const g = await anfrage("/api/bestand", token);
    if (g.status !== 200) return { get: g.status };
    const b = kopie(g.bestand); const p = b.mandanten[0].personen.find((x) => x.rolle === "mitarbeiter") || b.mandanten[0].personen[0];
    if (!p) return { ohne: "keine Person in der Sicht" };
    p.nachname = "Orakel";
    return messen(await anfrage("/api/bestand", token, "PUT", { bestand: b, etag: g.etag }), gespeichert);
  },
  async einstellung(fall) {
    const { token, gespeichert } = await frisch(fall, "einstellung");
    const g = await anfrage("/api/bestand", token);
    if (g.status !== 200) return { get: g.status };
    const b = kopie(g.bestand);
    b.mandanten[0].einstellungen = { ...(b.mandanten[0].einstellungen || {}), ruhezeit: 12 };
    return messen(await anfrage("/api/bestand", token, "PUT", { bestand: b, etag: g.etag }), gespeichert);
  },
  async plan(fall) {
    const { token, gespeichert } = await frisch(fall, "plan");
    const g = await anfrage("/api/bestand", token);
    if (g.status !== 200) return { get: g.status };
    const b = kopie(g.bestand); const m = b.mandanten[0];
    const ids = new Set(m.personen.filter((x) => x.rolle === "mitarbeiter").map((x) => String(x.id)));
    /* Auswahl unabhängig von den zufälligen Kennungen: kleinster Tag, dann Reihenfolge der Person im Betrieb (nicht die Kennung). */
    const rang = new Map(m.personen.map((x, i) => [String(x.id), i]));
    const schluessel = Object.keys(m.abweichungen || {}).filter((k) => ids.has(k.split("|")[0]) && k.split("|")[1] > "2026-10-01")
      .sort((x, y) => (x.split("|")[1] < y.split("|")[1] ? -1 : x.split("|")[1] > y.split("|")[1] ? 1 : rang.get(x.split("|")[0]) - rang.get(y.split("|")[0])))[0];
    if (!schluessel) return { ohne: "kein künftiger Planeintrag in der Sicht" };
    const { [schluessel]: _weg, ...rest } = m.abweichungen; void _weg;       // Streichung eines künftigen Eintrags (ein erlaubter Planwechsel)
    m.abweichungen = rest;
    return messen(await anfrage("/api/bestand", token, "PUT", { bestand: b, etag: g.etag }), gespeichert);
  },
  async teil(fall) {
    const { token, gespeichert } = await frisch(fall, "teil");
    const g = await anfrage("/api/bestand", token);
    if (g.status !== 200) return { get: g.status };
    const basis = g.teile && g.teile.versionen ? g.teile.versionen["kern:einstellungen"] : null;
    if (!basis) return { teile: g.teile ? "ohne Segment kern:einstellungen" : "kein Teilweg" };
    const wert = { ...(g.bestand.mandanten[0].einstellungen || {}), ruhezeit: 12 };
    return messen(await anfrage("/api/bestand/teile", token, "POST", { format: 1, epoche: g.teile.epoche, durch: "Pruefung", kern: { einstellungen: { basis, wert } } }), gespeichert);
  },
};

const basis = !SCHREIBEN && existsSync(BASIS) ? JSON.parse(readFileSync(BASIS, "utf8")) : null;

describe("W216 N-14: Vergleichsorakel des heutigen Speicherwegs", () => {
  it("Vorbedingung: Rollenpersonen und Einheit sind vorhanden", () => {
    for (const x of [LEIT, PLAN, SV, MA, BR, EA]) expect(x).toBeTruthy();
    if (!SCHREIBEN) expect(basis, "Basis fehlt: W216_BASIS=1 npx vitest run pruefungen/w216-orakel.test.js").toBeTruthy();
  });
  for (const fall of Object.keys(FAELLE)) {
    for (const weg of Object.keys(WEGE)) {
      it(`${fall} / ${weg}`, async () => {
        const e = await WEGE[weg](fall);
        ergebnis[`${fall}/${weg}`] = e;
        if (!SCHREIBEN) expect(e, `${fall}/${weg} weicht von der Orakelbasis ab`).toEqual(basis.faelle[`${fall}/${weg}`]);
      }, LIMIT);
    }
  }
  it("Determinismus: derselbe Fall zweimal im selben Lauf gibt dasselbe", async () => {
    const a = await WEGE.rueck("planung"), b = await WEGE.rueck("planung");
    expect(a).toEqual(b);
    const c = await WEGE.get("br-einheit"), d = await WEGE.get("br-einheit");
    expect(c).toEqual(d);
  }, LIMIT);
  it("Abdeckung: die Basis enthält genau die Fälle dieser Datei", () => {
    if (SCHREIBEN) return;
    expect(Object.keys(basis.faelle).sort()).toEqual(Object.keys(FAELLE).flatMap((f) => Object.keys(WEGE).map((w) => `${f}/${w}`)).sort());
  });
});
