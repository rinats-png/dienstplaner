/* ==========================================================================
   W128 — Teil-PUT in Häppchen, erster Schritt (docs/acc45/TEILPUT-STUFE2.md, Variante A)

   Die Schreibkette in daten.mjs (PUT /bestand, POST /bestand/teile, POST /loeschlauf) gibt die
   Ereignisschleife an den Phasengrenzen frei (setImmediate, server/lib/nachgeben.mjs). Geprüft wird:

   1. Phasengrenzen: Zwischen Lesen, Stempelprüfung, Zusammenführen, Stempelsicherung, Gestalt und
      Zerlegen läuft mindestens ein anderer Makrotask (Zähler über setImmediate). Vorher lief die Kette
      vom Ende des Lesens bis zum ersten echten I/O in bestandSchreiben als ein Block.
   2. Nebenläufigkeit: Die Freigabe öffnet nichts Neues — Lesen, Prüfen und Schreiben liegen unter der
      Raumsperre (raumsperre.mjs unterRaumsperre, daten.mjs). Gleichzeitige Teil-PUTs, Teil-PUT + Stempel,
      Voll-PUT + Stempel und Teil-PUT + Wiederherstellen desselben Raums: beide korrekt oder sauberer 409,
      nie ein stiller Verlust.
   3. Gleichwertigkeit: Dieselbe Folge von Anfragen mit und ohne Freigabe (bisheriger Pfad) ergibt
      dieselben Antworten und denselben gespeicherten Bestand.

   Aufruf: npx vitest run pruefungen/w128-teilput-haeppchen.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/* ---- Spur der Phasen: jede beobachtete Funktion vermerkt den Stand des Makrotask-Zählers ---- */
const spur = { an: false, ereignisse: /** @type {{f: string, tick: number}[]} */ ([]) };
let ticks = 0;
const vermerk = (f) => { if (spur.an) spur.ereignisse.push({ f, tick: ticks }); };
const umhuellen = (f, fn) => (...a) => { vermerk(f); const r = fn(...a); vermerk(`${f}:ende`); return r; };
/* W131: Die Kette ruft die Schritte-Fassungen (Generator, lib/nachgeben.mjs inHaeppchen). Vermerkt wird beim ersten
   und nach dem letzten Schritt — dieselbe Phase wie vorher die synchrone Funktion. */
const umhuellenSchritte = (f, gen) => function* (...a) { vermerk(f); const r = yield* gen(...a); vermerk(`${f}:ende`); return r; };

vi.mock("../server/lib/stempelintegritaet.mjs", async (orig) => {
  const o = await orig();
  return { ...o, stempelWiderspruchSchritte: umhuellenSchritte("stempelWiderspruch", o.stempelWiderspruchSchritte),
    selbstErfassungWiderspruchSchritte: umhuellenSchritte("selbstErfassungWiderspruch", o.selbstErfassungWiderspruchSchritte),
    stempelSichernSchritte: umhuellenSchritte("stempelSichern", o.stempelSichernSchritte) };
});
vi.mock("../server/lib/gestalt.mjs", async (orig) => {
  const o = await orig();
  return { ...o, pruefeGestaltSchritte: umhuellenSchritte("pruefeGestalt", o.pruefeGestaltSchritte) };
});
vi.mock("../server/lib/rechte.mjs", async (orig) => {
  const o = await orig();
  return { ...o, zusammenfuehren: umhuellen("zusammenfuehren", o.zusammenfuehren) };
});
vi.mock("../server/lib/teilweg.mjs", async (orig) => {
  const o = await orig();
  return { ...o, teileAnwenden: umhuellen("teileAnwenden", o.teileAnwenden) };
});
vi.mock("../server/lib/scherben.mjs", async (orig) => {
  const o = await orig();
  return { ...o, zerlegenSchritte: umhuellenSchritte("zerlegen", o.zerlegenSchritte) };
});
vi.mock("../server/lib/bestand.mjs", async (orig) => {
  const o = await orig();
  return { ...o, bestandLesenStreng: async (...a) => { const r = await o.bestandLesenStreng(...a); vermerk("gelesen"); return r; } };
});
/* Bisheriger Pfad für den Vergleich: dieselbe Kette ohne Freigabe der Ereignisschleife (W131: auch keine Häppchen —
   die Schritte laufen ohne Pause durch, wie die synchronen Funktionen). */
vi.mock("../server/lib/nachgeben.mjs", async (orig) => {
  const o = await orig();
  const ohne = () => !!globalThis.__w128OhneNachgeben;
  return { ...o, nachgeben: () => (ohne() ? Promise.resolve() : o.nachgeben()),
    inHaeppchen: (it, opt) => (ohne() ? Promise.resolve(o.synchron(it)) : o.inHaeppchen(it, opt)),
    haeppchenUhr: (opt) => { const u = o.haeppchenUhr(opt); return () => (ohne() ? Promise.resolve() : u()); } };
});

const WIRT = "127.0.0.1:3000";
let wurzel, laden, daten, B, G, sitzungAnlegen, HEUTE, tag;
const kopie = (x) => JSON.parse(JSON.stringify(x));

let nr = 0;
async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.128.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
const teile = (token, rumpf) => anfrage("/api/bestand/teile", { methode: "POST", token, rumpf });
const voll = (token, rumpf) => anfrage("/api/bestand", { methode: "PUT", token, rumpf });
const stempeln = (token, art) => anfrage("/api/stempeln", { methode: "POST", token, rumpf: { datum: HEUTE, art } });

const ROLLEN = { LT: { rolle: "leitung", person: "l1" }, PL: { rolle: "planer", person: "p1" },
  A1: { rolle: "mitarbeiter", person: "a1" } };

const person = (id, rolle, einheit) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: einheit, status: "aktiv",
  geburtstag: "1980-01-01", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }],
  telefon: "0", email: `${id}@example.org` });

function bestand() {
  const plan = {}, ist = {}, stempel = {};
  for (const pid of ["m0", "a1", "b1"]) {
    for (const n of [-40, -35, -3, -1, 0, 2, 20, 40]) plan[`${pid}|${tag(n)}`] = n % 2 ? "F" : "N";
    for (const n of [-40, -3, -1]) {
      ist[`${pid}|${tag(n)}`] = { start: "06:00", ende: "14:05", bestaetigt: true, grund: "" };
      stempel[`${pid}|${tag(n)}`] = { start: "05:58", ende: "14:05", quelle: "app" };
    }
  }
  return { version: 9, stand: 1, mandanten: [{
    id: "m1", name: "Haus", branche: "pflege", bundesland: "BE", einheitLabel: "Wohnbereich", status: "aktiv",
    stichtag: null, laeuftAb: null, pakete: [], matrix: null,
    einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }, { id: "e2", name: "WB 2", versatzTage: 0 }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 }],
    zyklus: ["F", "F", "N", "N", "-", "-"], anker: "2026-01-05", zyklusLaenge: 6, gruppen: [], versatzTageVon: {},
    zuschlaege: [], einstellungen: { ruhezeit: 11, maxFolge: 6 }, rollennamen: {}, briefing: [], aufgaben: [],
    qualifikationen: [], genehmigungsstufen: [], tarifwerk: null, version: 9, stand: 1,
    personen: [person("m0", "mitarbeiter", "e1"), person("a1", "mitarbeiter", "e1"), person("b1", "mitarbeiter", "e2"),
      person("p1", "planer", "ALLE"), person("l1", "leitung", "ALLE")],
    abweichungen: plan, planstaende: {}, freigaben: {}, unterschreitungen: [], belegung: {}, therapie: {}, aushang: [],
    monatsabschluss: {}, istEingefroren: {}, standorte: [], abwesenheiten: [], krankmeldungen: [], anfragen: [],
    wuensche: [], einspruenge: [], ausschreibungen: [], selbstplanung: [], nachrichten: [], notrufe: [],
    erfassung: ist, einstempeln: stempel, fahrzeiten: {}, checks: {}, ansichten: {}, kompetenzen: [], einarbeitung: [],
    aenderungen: [], bestaetigungen: [], dienstbuch: [], uebergaben: [], protokoll: [], notizen: {}, tagesnotizen: {},
    tarif: "basis", seit: "2026-01-01", preisgestaltung: {}, kontakt: "k@example.org",
  }] };
}

let raumNr = 0;
async function neuerRaum() {
  const raum = `w128-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen(bestand())), { durch: "Pruefung" });
  const token = {};
  for (const [k, r] of Object.entries(ROLLEN))
    token[k] = (await sitzungAnlegen({ bestand: raum, name: `V N${r.person}`, rolle: r.rolle, person: r.person, betrieb: 0,
      mandantId: "m1", einheit: null }, 2 * 3600 * 1000)).token;
  return { raum, token };
}
async function gespeichert(raum) {
  const g = await B.bestandLesenStreng(laden(), raum);
  return g.bestand.mandanten[0];
}
const lesen = (token) => anfrage("/api/bestand", { token });
function delta(g, zellen, kern = {}) {
  const m = g.bestand.mandanten[0];
  const k = {};
  for (const [feld, fn] of Object.entries(kern)) k[feld] = { basis: g.teile.versionen[`kern:${feld}`], wert: fn(kopie(m[feld])) };
  return { format: 1, epoche: g.teile.epoche, durch: "Pruefung", ...(Object.keys(k).length ? { kern: k } : {}),
    zellen: zellen.map((z) => ({ feld: z.feld, k: z.k, alt: Object.prototype.hasOwnProperty.call(m[z.feld] || {}, z.k) ? m[z.feld][z.k] : null, neu: z.neu })) };
}
function vollRumpf(g, aendern) {
  const b = kopie(g.bestand);
  aendern(b.mandanten[0]);
  return { bestand: b, etag: g.etag, durch: "Pruefung" };
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w128-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  const Z = await import("../server/lib/zeiterfassung.mjs");
  HEUTE = Z.heuteBerlin();
  tag = (n) => Z.tagePlus(HEUTE, n);
});
afterAll(async () => {
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  delete globalThis.__w128OhneNachgeben;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

/** Führt `arbeit` mit laufendem Makrotask-Zähler und eingeschalteter Spur aus. */
async function mitSpur(arbeit) {
  let laeuft = true;
  const tick = () => { ticks += 1; if (laeuft) setImmediate(tick); };
  setImmediate(tick);
  spur.ereignisse = []; spur.an = true;
  try { return await arbeit(); } finally { spur.an = false; laeuft = false; }
}
const erstes = (f) => spur.ereignisse.find((e) => e.f === f);
const letztes = (f) => [...spur.ereignisse].reverse().find((e) => e.f === f);
/** Zwischen dem Ende von `a` und dem Beginn von `b` lief mindestens ein anderer Makrotask. */
function freigegeben(a, b) {
  const x = letztes(a), y = erstes(b);
  expect(x, `${a} nicht beobachtet: ${JSON.stringify(spur.ereignisse.map((e) => e.f))}`).toBeTruthy();
  expect(y, `${b} nicht beobachtet: ${JSON.stringify(spur.ereignisse.map((e) => e.f))}`).toBeTruthy();
  expect(y.tick, `${a} → ${b} ohne Freigabe der Ereignisschleife`).toBeGreaterThan(x.tick);
}

describe("W128 Phasengrenzen geben die Ereignisschleife frei", () => {
  it("Teil-PUT: virtueller Rumpf | Stempelprüfung | Zusammenführen | Stempelsicherung | Gestalt | Zerlegen", async () => {
    const { token } = await neuerRaum();
    const g = await lesen(token.LT);
    const r = await mitSpur(() => teile(token.LT, delta(g, [{ feld: "abweichungen", k: `a1|${tag(21)}`, neu: "-" }])));
    expect(r.status, JSON.stringify(r).slice(0, 300)).toBe(200);
    freigegeben("teileAnwenden:ende", "stempelWiderspruch");
    freigegeben("stempelWiderspruch:ende", "selbstErfassungWiderspruch");
    freigegeben("selbstErfassungWiderspruch:ende", "zusammenfuehren");
    freigegeben("stempelSichern:ende", "pruefeGestalt");
    freigegeben("pruefeGestalt:ende", "zerlegen");
  });

  it("Voll-PUT: Lesen | Stempelprüfung, dieselben Grenzen wie der Teilweg", async () => {
    const { token } = await neuerRaum();
    const g = await lesen(token.LT);
    const r = await mitSpur(() => voll(token.LT, vollRumpf(g, (m) => { m.abweichungen[`a1|${tag(21)}`] = "-"; })));
    expect(r.status, JSON.stringify(r).slice(0, 300)).toBe(200);
    freigegeben("gelesen", "stempelWiderspruch");
    freigegeben("stempelWiderspruch:ende", "selbstErfassungWiderspruch");
    freigegeben("selbstErfassungWiderspruch:ende", "zusammenfuehren");
    freigegeben("stempelSichern:ende", "pruefeGestalt");
  });
});

describe("W128 Nebenläufigkeit unter der Raumsperre: beide korrekt oder sauberer 409, nie stiller Verlust", () => {
  it("zwei Teil-PUTs auf verschiedene Zellen gleichzeitig → beide 200, beide Werte gespeichert", async () => {
    const { raum, token } = await neuerRaum();
    const [gL, gP] = await Promise.all([lesen(token.LT), lesen(token.PL)]);
    const [a, b] = await Promise.all([
      teile(token.LT, delta(gL, [{ feld: "abweichungen", k: `a1|${tag(21)}`, neu: "-" }])),
      teile(token.PL, delta(gP, [{ feld: "abweichungen", k: `b1|${tag(22)}`, neu: "-" }]))]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const m = await gespeichert(raum);
    expect(m.abweichungen[`a1|${tag(21)}`]).toBe("-");
    expect(m.abweichungen[`b1|${tag(22)}`]).toBe("-");
  });

  it("zwei Teil-PUTs auf dieselbe Zelle gleichzeitig → genau einer 200, der andere 409, Wert des Gewinners", async () => {
    const { raum, token } = await neuerRaum();
    const [gL, gP] = await Promise.all([lesen(token.LT), lesen(token.PL)]);
    const k = `a1|${tag(20)}`;
    const [a, b] = await Promise.all([
      teile(token.LT, delta(gL, [{ feld: "abweichungen", k, neu: "-" }])),
      teile(token.PL, delta(gP, [{ feld: "abweichungen", k, neu: null }]))]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect((await gespeichert(raum)).abweichungen[k]).toBe(a.status === 200 ? "-" : undefined);
  });

  it("Teil-PUT und Stempel desselben Raums gleichzeitig → beide 200, Zelle und Stempel gespeichert", async () => {
    const { raum, token } = await neuerRaum();
    const g = await lesen(token.LT);
    const k = `b1|${tag(1)}`;
    const [a, s] = await Promise.all([
      teile(token.LT, delta(g, [{ feld: "abweichungen", k, neu: "-" }])), stempeln(token.A1, "start")]);
    expect([a.status, s.status], `${JSON.stringify(a).slice(0, 200)} ${JSON.stringify(s).slice(0, 200)}`).toEqual([200, 200]);
    const m = await gespeichert(raum);
    expect(m.abweichungen[k]).toBe("-");
    expect(m.einstempeln[`a1|${HEUTE}`] && m.einstempeln[`a1|${HEUTE}`].start).toBeTruthy();
  });

  it("Voll-PUT und Stempel gleichzeitig → Stempel bleibt; der PUT ist gespeichert oder sauber 409", async () => {
    const { raum, token } = await neuerRaum();
    const g = await lesen(token.LT);
    const k = `b1|${tag(1)}`;
    const [p, s] = await Promise.all([
      voll(token.LT, vollRumpf(g, (m) => { m.abweichungen[k] = "-"; })), stempeln(token.A1, "start")]);
    expect(s.status).toBe(200);
    expect([200, 409]).toContain(p.status);
    const m = await gespeichert(raum);
    expect(m.einstempeln[`a1|${HEUTE}`] && m.einstempeln[`a1|${HEUTE}`].start).toBeTruthy();
    expect(m.abweichungen[k]).toBe(p.status === 200 ? "-" : g.bestand.mandanten[0].abweichungen[k]);
  });

  it("zehn Teil-PUTs und fünf Stempel gemischt → jede 200-Antwort ist gespeichert, sonst nur 409", async () => {
    const { raum, token } = await neuerRaum();
    const g = await lesen(token.LT);
    const zellen = Array.from({ length: 10 }, (_, i) => `${["m0", "a1", "b1"][i % 3]}|${tag(21 + i)}`);
    const auftraege = [
      ...zellen.map((k) => teile(token.LT, delta(g, [{ feld: "abweichungen", k, neu: "-" }]))),
      ...Array.from({ length: 5 }, () => stempeln(token.A1, "start"))];
    const erg = await Promise.all(auftraege);
    const m = await gespeichert(raum);
    erg.slice(0, 10).forEach((r, i) => {
      expect([200, 409], JSON.stringify(r).slice(0, 200)).toContain(r.status);
      if (r.status === 200) expect(m.abweichungen[zellen[i]]).toBe("-");
    });
    expect(erg.slice(0, 10).every((r) => r.status === 200)).toBe(true);
    expect(m.einstempeln[`a1|${HEUTE}`] && m.einstempeln[`a1|${HEUTE}`].start).toBeTruthy();
  });
});

describe("W128 Gleichwertigkeit: mit und ohne Freigabe dieselben Antworten und derselbe Bestand", () => {
  const maske = (x) => JSON.parse(JSON.stringify(x)
    .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z/g, "ZEIT")
    .replace(/"(etag|epoche|stand|zeit|inhaber)":("[^"]*"|\d+|null)/g, "\"$1\":\"X\""));

  async function folge() {
    const { raum, token } = await neuerRaum();
    const antworten = [];
    const g1 = await lesen(token.LT);
    const gP = await lesen(token.PL);
    antworten.push(await teile(token.LT, delta(g1, [{ feld: "abweichungen", k: `a1|${tag(21)}`, neu: "-" },
      { feld: "abweichungen", k: `b1|${tag(40)}`, neu: null }])));
    /* veraltet, dieselbe Zelle → 409 TEILE_KONFLIKT */
    antworten.push(await teile(token.PL, delta(gP, [{ feld: "abweichungen", k: `a1|${tag(21)}`, neu: null }])));
    /* Kernfeld über den Teilweg */
    const g2 = await lesen(token.LT);
    antworten.push(await teile(token.LT, delta(g2, [], { dienstarten: (w) => w.map((d) => (d.id === "F" ? { ...d, ende: "14:15" } : d)) })));
    /* Stempel-Integrität im Voll-PUT → 403 */
    const g3 = await lesen(token.LT);
    antworten.push(await voll(token.LT, vollRumpf(g3, (m) => { m.einstempeln[`a1|${tag(-3)}`] = { start: "04:00", ende: "14:05", quelle: "app" }; })));
    /* gültiger Voll-PUT */
    antworten.push(await voll(token.LT, vollRumpf(g3, (m) => { m.abweichungen[`m0|${tag(2)}`] = "-"; })));
    antworten.push(await stempeln(token.A1, "start"));
    const g4 = await lesen(token.LT);
    antworten.push(await teile(token.LT, delta(g4, [{ feld: "erfassung", k: `b1|${tag(-2)}`, neu: { start: "06:00", ende: "14:00", bestaetigt: false, grund: "" } }])));
    const m = await gespeichert(raum);
    return { status: antworten.map((a) => a.status), antworten: maske(antworten), bestand: maske(m) };
  }

  it("dieselbe Folge (Teil-PUT, Konflikt, Kernfeld, Stempel-Absage, Voll-PUT, Stempel, Ist) → byte-gleich", async () => {
    /* Beide Läufe zur selben Uhrzeit (nur Date; setImmediate und Zeitgeber bleiben echt). */
    const uhr = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    let bisher, neu;
    try {
      vi.setSystemTime(uhr);
      globalThis.__w128OhneNachgeben = true;
      try { bisher = await folge(); } finally { globalThis.__w128OhneNachgeben = false; }
      vi.setSystemTime(uhr);
      neu = await folge();
    } finally { vi.useRealTimers(); }
    expect(bisher.status).toEqual([200, 409, 200, 403, 200, 200, 200]);
    expect(neu.status).toEqual(bisher.status);
    expect(JSON.stringify(neu.antworten)).toBe(JSON.stringify(bisher.antworten));
    expect(JSON.stringify(neu.bestand)).toBe(JSON.stringify(bisher.bestand));
  });
});
