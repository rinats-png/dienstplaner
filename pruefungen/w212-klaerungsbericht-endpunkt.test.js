/* ==========================================================================
   W212 Teil 1c (N-05 a): GET /api/klaerungsbericht?monat=JJJJ-MM, dunkel hinter CENTRIC_KLAERUNGSBERICHT (Vorgabe aus).
   Nur lesend; nur Personen, die den Lohnexport freigeben dürfen (freigabeBerechtigte, keine neuen Rechte); nur der eigene Betrieb;
   dem Exportstand zugeordnet (optional `abdruck` muss passen). Echte Handler, Wegwerfablage, synthetische Daten.
   ========================================================================== */
// zeit-ok: Uhr fest (fake timers, nur Date).
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { VERSION } from "../src/migration.js";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-12-06T09:00:00Z";
const PFEFFER = "pfeffer-w212-nur-zum-pruefen-0123456789";
let wurzel, zustand, laden, daten, B, sitzungAnlegen, A, MA, LP, LZ, ABDRUCK = "";

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w212-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w212-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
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
  MA = await import("../server/lib/monatsabschluss.mjs");
  LP = await import("../server/lib/lohnfreigabe-person.mjs");
  LZ = await import("../server/lib/lohnfreigabe-zugang.mjs");
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});
afterEach(() => { delete process.env.CENTRIC_KLAERUNGSBERICHT; delete process.env.CENTRIC_KORREKTUR_KLAERUNGSFRIST; delete process.env.CENTRIC_LOHN_FREIGABE_PERSON; });

let nr = 0;
const anfrage = async (pfad, token, methode = "GET") => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.212.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (token) kopf.authorization = `Bearer ${token}`;
  if (methode !== "GET") kopf["content-type"] = "application/json";
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf, ...(methode === "GET" ? {} : { body: "{}" }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const lesen = (pfad, token) => anfrage(pfad, token);
const sitzung = async (raum, rolle, person, betrieb = 0, extra = {}) => {
  nr += 1;
  return (await sitzungAnlegen({ bestand: raum, name: "Pruefperson", rolle, person, betrieb, mandantId: betrieb === 0 ? "m1" : "m2", einheit: null,
    konto: `pruef-w212-${rolle}-${nr}`, zweifaktor: true, ...extra }, 3600000)).token;
};
/* Zwei Betriebe: m1 mit zwei ungeklärten Fällen im November 2026 (abgeschlossen), m2 mit einem eigenen. Erfundene Daten. */
const raum = async (name, opt = {}) => {
  const m1 = A.leererMandant("W212 Haus Eins (erfunden)", "pflege");
  m1.id = "m1";
  m1.personen = [{ id: "l1", name: "Lena Leitung", rolle: "leitung", personalnummer: "L-1" }, { id: "b1", name: "Bert Beschaeftigt", rolle: "mitarbeiter", personalnummer: "B-1" },
    { id: "pl", name: "Paula Planung", rolle: "planung", personalnummer: "P-1" }];
  m1.einstempeln = { "b1|2026-11-10": { antraege: [{ id: "a1", status: "offen", selbstKlaerung: true, grund: "geheimer Grund" }] } };
  m1.erfassung = { "b1|2026-11-12": { selbstauskunft: { status: "offen", selbstKlaerung: true, text: "geheimer Freitext" } } };
  m1.monatsabschluss = { "2026-11": { abgeschlossen: true, am: "2026-12-01T08:00:00.000Z", abdruck: "", stand: "ev-1", revision: 1, verlauf: [{ art: "abschluss" }] } };
  m1.monatsabschluss["2026-11"].abdruck = ABDRUCK = MA.istAbdruck(m1, "2026-11");
  if (opt.extra) opt.extra(m1);
  const m2 = A.leererMandant("W212 Haus Zwei (erfunden)", "pflege");
  m2.id = "m2";
  m2.personen = [{ id: "x1", name: "Xaver Zwei", rolle: "leitung", personalnummer: "X-1" }];
  m2.einstempeln = { "x1|2026-11-03": { antraege: [{ id: "z1", status: "offen", selbstKlaerung: true }] } };
  await B.bestandSchreiben(laden(), name, { version: VERSION, mandanten: [m1, m2] }, { durch: "Pruefung" });
};
const an = () => { process.env.CENTRIC_KLAERUNGSBERICHT = "true"; process.env.CENTRIC_KORREKTUR_KLAERUNGSFRIST = "true"; };

describe("W212 Klärungsbericht-Endpunkt", () => {
  it("E1 Schalter explizit aus: 404 für alle, auch für die Leitung; Vorgabe an (19.12.2026)", async () => {
    await raum("w212-e1");
    const t = await sitzung("w212-e1", "leitung", "l1");
    expect((await lesen("/api/klaerungsbericht?monat=2026-11", t)).status).toBe(200);
    process.env.CENTRIC_KLAERUNGSBERICHT = "aus";
    expect((await lesen("/api/klaerungsbericht?monat=2026-11", t)).status).toBe(404);
    delete process.env.CENTRIC_KLAERUNGSBERICHT;
  });
  it("E2 Leitung: Bericht des eigenen Betriebs mit Exportbezug und Hash; keine Namen, Texte, Werte, kein fremder Betrieb", async () => {
    an(); await raum("w212-e2");
    const t = await sitzung("w212-e2", "leitung", "l1");
    const r = await lesen("/api/klaerungsbericht?monat=2026-11", t);
    expect(r.status).toBe(200);
    expect(r.bericht.summe).toEqual({ offen: 2, abgelaufen: 0 });
    expect(r.bericht.exportBezug).toEqual({ monat: "2026-11", abgeschlossen: true, exportstand: "abgeschlossen", revision: 1, abdruck: ABDRUCK, abdruckStimmt: true, stand: "ev-1" });
    expect(r.bericht.vollstaendig).toBe(true);
    expect(r.bericht.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(r.bericht.faelle.map((f) => f.person.personalnummer)).toEqual(["B-1", "B-1"]);
    for (const n of ["Lena", "Bert", "Paula", "Xaver", "Haus", "geheimer", "X-1", "z1"]) expect(r.roh).not.toContain(n);
  });
  it("E3 Bezug auf den Exportstand: passender Abdruck 200, abweichender 409 ohne Bericht", async () => {
    an(); await raum("w212-e3");
    const t = await sitzung("w212-e3", "leitung", "l1");
    expect((await lesen(`/api/klaerungsbericht?monat=2026-11&abdruck=${ABDRUCK}`, t)).status).toBe(200);
    const f = await lesen(`/api/klaerungsbericht?monat=2026-11&abdruck=${"cd".repeat(16)}`, t);
    expect(f.status).toBe(409);
    expect(f.bericht).toBeUndefined();
  });
  it("E4 Mandantentrennung: Leitung des zweiten Betriebs sieht nur dessen Fall", async () => {
    an(); await raum("w212-e4");
    const t = await sitzung("w212-e4", "leitung", "x1", 1);
    const r = await lesen("/api/klaerungsbericht?monat=2026-11", t);
    expect(r.status).toBe(200);
    expect(r.bericht.faelle.map((f) => f.person.personalnummer)).toEqual(["X-1"]);
    expect(r.roh).not.toContain("B-1"); // kollision-ok: fester Testwert, Kennung des fremden Betriebs ist im Rohtext nur dort möglich
  });
  it("E5 Negativtests je Rolle: Planung, Beschäftigte, Betreiber, ohne Anmeldung, Person fehlt im Betrieb — nie 200", async () => {
    an(); await raum("w212-e5");
    const rollen = [["planung", "pl"], ["mitarbeiter", "b1"], ["betreiber", null], ["leitung", "fremd"], ["betriebsrat", "br"], ["planer", "pl"]];
    for (const [rolle, person] of rollen) {
      const t = await sitzung("w212-e5", rolle, person);
      const r = await lesen("/api/klaerungsbericht?monat=2026-11", t);
      expect([401, 403], `${rolle}/${person}`).toContain(r.status);
      expect(r.roh).not.toContain("B-1"); // kollision-ok: fester Testwert, Kennung des fremden Betriebs
    }
    expect((await lesen("/api/klaerungsbericht?monat=2026-11")).status).toBe(401);
  });
  it("E6 Eingaben: Monat fehlt oder ohne Form 400; nur GET", async () => {
    an(); await raum("w212-e6");
    const t = await sitzung("w212-e6", "leitung", "l1");
    for (const q of ["", "?monat=morgen", "?monat=2026-13"]) expect((await lesen(`/api/klaerungsbericht${q}`, t)).status).toBe(400);
    expect([404, 405]).toContain((await anfrage("/api/klaerungsbericht?monat=2026-11", t, "POST")).status);
  });
  it("E7 schreibt nichts: der Bestand ist nach dem Lesen unverändert", async () => {
    an(); await raum("w212-e7");
    const vorher = JSON.stringify((await B.bestandLesenStreng(laden(), "w212-e7")).bestand);
    const t = await sitzung("w212-e7", "leitung", "l1");
    await lesen("/api/klaerungsbericht?monat=2026-11", t);
    expect(JSON.stringify((await B.bestandLesenStreng(laden(), "w212-e7")).bestand)).toBe(vorher);
  });

  it("E8 Review 1: Betriebsrat und Beschäftigte bekommen 403; die Rolle kommt wie überall aus der Personalliste (wirksameRolle), nicht aus dem Code", async () => {
    an(); await raum("w212-e8", { extra: (m) => { m.personen.push({ id: "br", name: "Bruno Rat", rolle: "betriebsrat", personalnummer: "R-1" }); } });
    for (const [rolle, person] of [["mitarbeiter", "b1"], ["betriebsrat", "br"], ["leitung", "b1"], ["leitung", "br"]]) {
      const r = await lesen("/api/klaerungsbericht?monat=2026-11", await sitzung("w212-e8", rolle, person));
      expect(r.status, `${rolle}/${person}`).toBe(403);
      expect(r.roh).not.toContain("B-1"); // kollision-ok: fester Testwert, Kennung des fremden Betriebs
    }
    /* Ein an eine Leitungsperson gebundener Code IST in diesem Betrieb die Leitung (rechte.mjs wirksameRolle): derselbe Rahmen wie
       beim Lohnexport bestätigen — kein zusätzliches Recht. */
    expect((await lesen("/api/klaerungsbericht?monat=2026-11", await sitzung("w212-e8", "mitarbeiter", "l1"))).status).toBe(200);
  });
  it("E9 Review 2: Klärungsbericht an, Klärungsfrist aus: 409, kein „0 offen“; Ein-Personen-Betrieb mit offener Selbstauskunft", async () => {
    process.env.CENTRIC_KLAERUNGSBERICHT = "true";
    process.env.CENTRIC_KORREKTUR_KLAERUNGSFRIST = "aus";
    await raum("w212-e9", { extra: (m) => { m.personen = [m.personen[0]]; m.einstempeln = {}; m.erfassung = { "l1|2026-11-12": { selbstauskunft: { status: "offen", text: "eigene Sache" } } };
      m.monatsabschluss["2026-11"].abdruck = MA.istAbdruck(m, "2026-11"); } });
    const t = await sitzung("w212-e9", "leitung", "l1");
    const r = await lesen("/api/klaerungsbericht?monat=2026-11", t);
    expect(r.status).toBe(409);
    expect(r.code).toBe("KLAERUNGSFRIST_AUS");
    expect(r.bericht).toBeUndefined();
    expect(r.roh).not.toMatch(/"offen":\s*0/);
  });
  it("E10 Review 3: nach dem Abschluss geänderte Ist-Daten: 409 ABDRUCK_ABWEICHEND; offener Monat mit abdruck: 409 gepinnt, ohne abdruck Kennzeichen „kein Exportstand“", async () => {
    an(); await raum("w212-e10", { extra: (m) => { m.einstempeln["b1|2026-11-10"].start = "07:00"; } });
    const t = await sitzung("w212-e10", "leitung", "l1");
    const g = await lesen("/api/klaerungsbericht?monat=2026-11", t);
    expect(g.status).toBe(409);
    expect(g.code).toBe("ABDRUCK_ABWEICHEND");
    await raum("w212-e10b");
    const t2 = await sitzung("w212-e10b", "leitung", "l1");
    const offen = await lesen("/api/klaerungsbericht?monat=2026-12", t2);
    expect(offen.status).toBe(200);
    expect(offen.bericht.exportBezug).toMatchObject({ exportstand: "kein", abgeschlossen: false, abdruck: null });
    expect((await lesen(`/api/klaerungsbericht?monat=2026-12&abdruck=${ABDRUCK}`, t2)).status).toBe(409);
  });
  it("E11 Review 5: Die Spur nach erfolgreichem Abruf enthält weder Anzahl noch Personenkennung (keine Erfolgsspur)", async () => {
    an(); await raum("w212-e11");
    const quelle = (await import("node:fs")).readFileSync(path.join(import.meta.dirname, "..", "server/funktionen/daten.mjs"), "utf8");
    const block = quelle.slice(quelle.indexOf('pfad === "klaerungsbericht"'), quelle.indexOf('pfad === "lohnfreigabe-wartend"'));
    expect(block).toContain("protokoll(");
    expect(block).not.toMatch(/"erfolg"/);
    expect(block).not.toMatch(/offen`|\.summe\.offen/);
    const t = await sitzung("w212-e11", "leitung", "l1");
    expect((await lesen("/api/klaerungsbericht?monat=2026-11", t)).status).toBe(200);
  });
});

/* Review 6: Einzelrecht Lohnfreigabe (wirksam, widerrufen, Karenz, Betreiberfreigabe verfallen), ausgetretene Leitung, Demo, Sicherungsschlüssel. */
describe("W212 Klärungsbericht-Endpunkt: Einzelrecht und weitere Negativfälle", () => {
  const planer = (extra = {}) => (m) => {
    m.personen.push({ id: "e1", name: "Erika Einzel", rolle: "planer", personalnummer: "E-1", ...extra });
  };
  const mitRecht = async (name, am, extra = {}) => {
    process.env.CENTRIC_LOHN_FREIGABE_PERSON = "true";
    await LZ.widerrufbuchLaden();
    const gen = LP.buchGeneration();
    await raum(name, { extra: planer({ lohnfreigabe: { rolle: "planer", am, buch: gen, ...extra } }) });
    const m = (await B.bestandLesenStreng(laden(), name)).bestand.mandanten[0];
    return { gen, m, p: m.personen.find((x) => x.id === "e1") };
  };
  it("E12 wirksames Einzelrecht (Planer, nach der Karenz): 200", async () => {
    an(); await mitRecht("w212-e12", "2026-11-01T08:00:00.000Z");
    const r = await lesen("/api/klaerungsbericht?monat=2026-11", await sitzung("w212-e12", "planer", "e1"));
    expect(r.status, r.roh).toBe(200);
  });
  it("E13 widerrufenes, in der Karenz liegendes und ohne Schalter gespeichertes Einzelrecht: 403", async () => {
    an(); const { m, p } = await mitRecht("w212-e13", "2026-11-01T08:00:00.000Z");
    await LZ.widerrufEintragen(LP.rechtPruefwert(m, p));
    expect((await lesen("/api/klaerungsbericht?monat=2026-11", await sitzung("w212-e13", "planer", "e1"))).status).toBe(403);
    await mitRecht("w212-e13b", "2026-12-04T08:00:00.000Z");
    expect((await lesen("/api/klaerungsbericht?monat=2026-11", await sitzung("w212-e13b", "planer", "e1"))).status).toBe(403);
    await mitRecht("w212-e13c", "2026-11-01T08:00:00.000Z");
    delete process.env.CENTRIC_LOHN_FREIGABE_PERSON;
    expect((await lesen("/api/klaerungsbericht?monat=2026-11", await sitzung("w212-e13c", "planer", "e1"))).status).toBe(403);
  });
  it("E14 verfallene Betreiberfreigabe des Einzelrechts („abgelaufen“): 403", async () => {
    an(); await mitRecht("w212-e14", "2026-09-01T08:00:00.000Z", { betreiberFreigabe: { status: "ausstehend", seit: "2026-09-01T08:00:00.000Z" } });
    expect((await lesen("/api/klaerungsbericht?monat=2026-11", await sitzung("w212-e14", "planer", "e1"))).status).toBe(403);
  });
  it("E15 ausgetretene Leitung, Demo und Sicherungsschlüssel: 403", async () => {
    an(); await raum("w212-e15", { extra: (m) => { m.personen[0].austritt = "2026-11-30"; } });
    expect([401, 403]).toContain((await lesen("/api/klaerungsbericht?monat=2026-11", await sitzung("w212-e15", "leitung", "l1"))).status);   // ausgetretene Person: schon die Sitzung gilt nicht mehr (401)
    await raum("w212-e15b");
    expect([401, 403]).toContain((await lesen("/api/klaerungsbericht?monat=2026-11", await sitzung("w212-e15b", "leitung", "l1", 0, { demo: true }))).status);
    expect([401, 403]).toContain((await lesen("/api/klaerungsbericht?monat=2026-11", await sitzung("w212-e15b", "leitung", "l1", 0, { nurSicherung: true }))).status);
  });
});
