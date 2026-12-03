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
const SCHALTER = ["CENTRIC_LOHNARTEN_EDITOR", "CENTRIC_LOHN_MEHRARBEIT_WAHL"];
let wurzel, laden, daten, B, sitzungAnlegen, A, F;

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
  F = await import("../server/lib/isteinfrieren.mjs");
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

/* W9-Lohn 3: Mehrarbeit (Lohnart 1200) als Kontostand oder Monatszuwachs. a1 mit 2 Wochenstunden: Konto September negativ
   (keine Dienste), Oktober deutlich positiv — Kontostand und Zuwachs unterscheiden sich. */
describe("W9-Lohn 3: Mehrarbeit als Kontostand oder Zuwachs", { timeout: 180000 }, () => {
  const SEP = "2026-09", OKT = "2026-10";
  const betriebMehr = () => {
    const m = betrieb();
    m.personen = m.personen.map((p) => (p.id === "a1" ? { ...p, wochenstunden: 2, stundenuebertrag: 50 } : p));
    return m;
  };
  const post = (t, rumpf) => anfrage("monatsabschluss", { token: t, rumpf });
  const abschluss = async (t, monat) => {
    const r = await post(t, { aktion: "abschliessen", monat, trotzPrueffaellen: true });
    expect(r.status, r.roh).toBe(200);
  };
  const zeile = (m, mon, pid) => (F.datevAusFreeze(m, mon) || []).filter((z) => z.personalnummer === `P${Object.keys(ROLLEN).indexOf(pid) + 1}` && z.lohnart === "1200");
  const zuwachsSetzen = async (t) => anfrage("lohnarten", { token: t, rumpf: { lohnarten: voll({ mehrarbeit: { form: "zuwachs" } }) } });

  it("Schalter aus: die Wahl Zuwachs wird abgewiesen (422), der Abschluss rechnet den Kontostand", async () => {
    process.env.CENTRIC_LOHNARTEN_EDITOR = "true";
    const raum = "w9-mehr-aus";
    await raumMit(raum, betriebMehr());
    const tL = await token("l1", raum);
    const r = await zuwachsSetzen(tL);
    expect(r.status, r.roh).toBe(422);
    await abschluss(tL, SEP);
    await abschluss(tL, OKT);
    const m = await mandant(raum);
    const e = m.istEingefroren[`a1|${OKT}`];
    expect(e.kz).toBeUndefined();
    expect(e.k).toBeGreaterThan(0);
    expect(zeile(m, OKT, "a1").map((z) => z.stunden)).toEqual([Math.round(e.k * 100) / 100]);
  });

  it("Schalter an: Zuwachs = Konto Oktober − eingefrorenes Konto September; eingefroren, auch nach dem Abschalten", async () => {
    process.env.CENTRIC_LOHNARTEN_EDITOR = "true";
    process.env.CENTRIC_LOHN_MEHRARBEIT_WAHL = "true";
    const raum = "w9-mehr-an";
    await raumMit(raum, betriebMehr());
    const tL = await token("l1", raum);
    expect((await zuwachsSetzen(tL)).status).toBe(200);
    await abschluss(tL, SEP);
    await abschluss(tL, OKT);
    const m = await mandant(raum);
    const sep = m.istEingefroren[`a1|${SEP}`], okt = m.istEingefroren[`a1|${OKT}`];
    expect(m.istEingefroren[`*|${OKT}`].la.mehrarbeit.form).toBe("zuwachs");
    expect(sep.k).toBeLessThan(0);
    expect(okt.kz).toBe(Math.round((okt.k - sep.k) * 100) / 100);
    expect(okt.kz).toBeGreaterThan(okt.k);
    expect(zeile(m, OKT, "a1").map((z) => z.stunden)).toEqual([okt.kz]);
    /* Abschalten ändert den abgeschlossenen Monat nicht (eingefrorene Wahl, reproduzierbar). */
    delete process.env.CENTRIC_LOHN_MEHRARBEIT_WAHL;
    expect(zeile(await mandant(raum), OKT, "a1").map((z) => z.stunden)).toEqual([okt.kz]);
  });

  it("Schalter an, Vormonat offen: keine Mehrarbeitszeile, sondern Prüffall zuwachsFehlt — kein erfundener Wert", async () => {
    process.env.CENTRIC_LOHNARTEN_EDITOR = "true";
    process.env.CENTRIC_LOHN_MEHRARBEIT_WAHL = "true";
    const raum = "w9-mehr-vormonat-offen";
    await raumMit(raum, betriebMehr());
    const tL = await token("l1", raum);
    expect((await zuwachsSetzen(tL)).status).toBe(200);
    await abschluss(tL, OKT);
    const m = await mandant(raum);
    expect(m.istEingefroren[`a1|${OKT}`].kz).toBeNull();
    expect(zeile(m, OKT, "a1")).toEqual([]);
    expect(F.datevHinweise(m, OKT).zuwachsFehlt.map((x) => x.personId)).toContain("a1");
  });

  it("offener Monat (Oberfläche): Zuwachs nur mit Lohnschalter; Blatt und Erklärung nennen die Form", async () => {
    const FL = await import("../src/lib/fachlogik.js");
    const S = await import("../src/lib/lohn-schalter.js");
    const m = betriebMehr();
    m.lohnarten = voll({ mehrarbeit: { form: "zuwachs" } });
    const a1 = m.personen.find((p) => p.id === "a1");
    const ma = () => FL.datevSaetze(m, OKT).filter((z) => z.lohnart === "1200" && z.personalnummer === a1.personalnummer).map((z) => z.stunden);
    const kOkt = FL.stundenkonto(m, a1, OKT), kSep = FL.stundenkonto(m, a1, SEP);
    S.lohnSchalterSetzen(undefined);
    expect(ma()).toEqual([Math.round(kOkt * 100) / 100]);
    expect(FL.mehrarbeitText(m, OKT)).toBe(FL.KONTOSTAND_TEXT);
    S.lohnSchalterSetzen({ mehrarbeitWahl: true });
    try {
      expect(ma()).toEqual([Math.round((kOkt - kSep) * 100) / 100]);
      expect(FL.mehrarbeitText(m, OKT)).toBe(FL.ZUWACHS_TEXT);
      expect(FL.mehrarbeitForm(m, OKT)).toBe("zuwachs");
    } finally { S.lohnSchalterSetzen(undefined); }
  });

  it("Schalter aus beim Abschluss, Zuwachs gespeichert: Kontostand; die gespeicherte Wahl bleibt am Betrieb", async () => {
    process.env.CENTRIC_LOHNARTEN_EDITOR = "true";
    process.env.CENTRIC_LOHN_MEHRARBEIT_WAHL = "true";
    const raum = "w9-mehr-dunkel";
    await raumMit(raum, betriebMehr());
    const tL = await token("l1", raum);
    expect((await zuwachsSetzen(tL)).status).toBe(200);
    delete process.env.CENTRIC_LOHN_MEHRARBEIT_WAHL;
    await abschluss(tL, SEP);
    await abschluss(tL, OKT);
    const m = await mandant(raum);
    expect(m.lohnarten.mehrarbeit.form).toBe("zuwachs");
    expect(m.istEingefroren[`*|${OKT}`].la.mehrarbeit.form).toBeUndefined();
    expect(m.istEingefroren[`a1|${OKT}`].kz).toBeUndefined();
    expect(F.datevHinweise(m, OKT).zuwachsFehlt).toBeUndefined();
  });
});
