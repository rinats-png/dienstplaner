/* W9-Lohn (Betreiberentscheidung 03.12. §5): die Lohnschritte über den echten Serverweg (server/funktionen/daten.mjs),
   jeweils mit Schalter AUS und AN. Wegwerfablage im Temp-Verzeichnis, erfundene Daten. */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { VERSION } from "../src/migration.js";
import { LOHNARTEN_STD } from "../server/lib/lohnrechnung.mjs";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-11-05T09:00:00Z";
const SCHALTER = ["CENTRIC_LOHNARTEN_EDITOR"];
let wurzel, laden, daten, B, sitzungAnlegen, A;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w9-lohn-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  A = await import("../src/App.jsx");
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});
afterEach(() => { for (const k of SCHALTER) delete process.env[k]; });

const ROLLEN = { l1: "leitung", l2: "leitung", p1: "planer", a1: "mitarbeiter", a2: "mitarbeiter" };
function betrieb() {
  const m = A.leererMandant("Lohn W9 (erfunden)", "pflege");
  const e1 = m.einheiten[0].id;
  const ohneVorgabe = { mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} };
  m.id = "m1";
  m.bundesland = "BY";
  m.dienstarten = [{ ...m.dienstarten[0], ...ohneVorgabe, id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel" }];
  m.einstellungen = { ...m.einstellungen, nachtVon: "23:00", nachtBis: "06:00", ruhezeit: 11 };
  m.zuschlaege = [{ id: "z-sa", art: "samstag", name: "Samstag", prozent: 10, aktiv: true }, { id: "z-so", art: "sonntag", name: "Sonntag", prozent: 50, aktiv: true }];
  m.personen = Object.keys(ROLLEN).map((id, i) => ({ ...A.zugangsPerson(ROLLEN[id], e1, i + 1), id, vorname: "V", nachname: id.toUpperCase(),
    personalnummer: `P${i + 1}`, rolle: ROLLEN[id], eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e1 }],
    imSchichtdienst: false, wochenstunden: 39, geburtstag: "1985-01-01" }));
  m.abweichungen = {}; m.erfassung = {};
  for (const id of ["a1", "a2"]) for (const t of ["05", "06", "07", "08", "09", "18", "31"]) {
    m.abweichungen[`${id}|2026-10-${t}`] = "F";
    m.erfassung[`${id}|2026-10-${t}`] = { start: null, ende: null, bestaetigt: true, grund: "" };
  }
  m.einstempeln = {}; m.abwesenheiten = []; m.anfragen = []; m.nachrichten = []; m.monatsabschluss = {};
  m.lohnarten = undefined;
  return m;
}

let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.29.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const token = async (id, raum) => (await sitzungAnlegen({ bestand: raum, name: `V ${id.toUpperCase()}`, rolle: ROLLEN[id], person: id,
  betrieb: 0, mandantId: "m1", einheit: null }, 24 * 3600 * 1000)).token;
const mandant = async (raum) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
const raumMit = async (raum, m = betrieb()) => { await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" }); };
const voll = (ueber = {}) => Object.fromEntries(Object.entries(LOHNARTEN_STD).map(([k, v]) =>
  [k, { nr: v.nr, text: v.text, quelle: "Lohnartenschlüssel Lohnbüro (erfunden)", ...(ueber[k] || {}) }]));

describe("W9-Lohn 2: POST /api/lohnarten", { timeout: 120000 }, () => {
  it("Schalter aus: 404, nichts gelesen oder geschrieben; GET meldet keinen Lohnschalter", async () => {
    const raum = "w9-lohnarten-aus";
    await raumMit(raum);
    const t = await token("l1", raum);
    const r = await anfrage("lohnarten", { token: t, rumpf: { lohnarten: voll() } });
    expect(r.status).toBe(404);
    expect((await mandant(raum)).lohnarten ?? null).toBeNull();
    expect((await anfrage("bestand", { methode: "GET", token: t })).lohn).toBeUndefined();
  });

  it("Schalter an: Planung und Beschäftigte 403; Leitung 200 mit Verlauf vom Server; ungültig 422", async () => {
    process.env.CENTRIC_LOHNARTEN_EDITOR = "true";
    const raum = "w9-lohnarten-an";
    await raumMit(raum);
    const [tL, tP, tA] = [await token("l1", raum), await token("p1", raum), await token("a1", raum)];
    expect((await anfrage("bestand", { methode: "GET", token: tL })).lohn).toEqual({ lohnartenEditor: true });
    expect((await anfrage("bestand", { methode: "GET", token: tA })).lohn).toBeUndefined();
    for (const t of [tP, tA]) expect((await anfrage("lohnarten", { token: t, rumpf: { lohnarten: voll() } })).status).toBe(403);
    expect((await anfrage("lohnarten", { token: tL, rumpf: { lohnarten: voll({ grund: { quelle: "" } }) } })).status).toBe(422);
    const gefaelscht = voll({ grund: { nr: "2000" } });
    gefaelscht.grund.verlauf = [{ nr: "0", text: "erfunden", bis: "2000-01-01T00:00:00.000Z" }];
    const r = await anfrage("lohnarten", { token: tL, rumpf: { lohnarten: gefaelscht } });
    expect(r.status, r.roh).toBe(200);
    const m = await mandant(raum);
    expect(m.lohnarten.grund).toMatchObject({ nr: "2000", quelle: "Lohnartenschlüssel Lohnbüro (erfunden)" });
    expect(m.lohnarten.grund.verlauf).toEqual([{ nr: "1000", text: "Gehalt", startwert: true, bis: new Date(JETZT).toISOString(),
      geaendertVon: { personId: "l1", name: "V L1", rolle: "leitung" } }]);
    expect(r.lohnarten).toEqual(m.lohnarten);
    expect((await anfrage("lohnarten", { token: tL, rumpf: { lohnarten: voll({ grund: { nr: "2000" } }) } })).status).toBe(409);
  });

  it("der allgemeine Schreibweg ändert Lohnarten weiterhin nicht (Betreiberstamm)", async () => {
    process.env.CENTRIC_LOHNARTEN_EDITOR = "true";
    const raum = "w9-lohnarten-put";
    await raumMit(raum);
    const tL = await token("l1", raum);
    expect((await anfrage("lohnarten", { token: tL, rumpf: { lohnarten: voll() } })).status).toBe(200);
    const vorher = (await mandant(raum)).lohnarten;
    const g = await anfrage("bestand", { methode: "GET", token: tL });
    const b = JSON.parse(JSON.stringify(g.bestand));
    b.mandanten[0].lohnarten = voll({ grund: { nr: "7777" } });
    b.mandanten[0].notizen = { "2026-11-05": "x" };
    const put = await anfrage("bestand", { methode: "PUT", token: tL, rumpf: { bestand: b, etag: g.etag } });
    expect(put.status, put.roh).toBe(200);
    expect((await mandant(raum)).lohnarten).toEqual(vorher);
  });
});
