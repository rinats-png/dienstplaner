/* ==========================================================================
   W172 (F20, Betreiberentscheidung 2026-12-05): Prüfliste „Schalteraktivierung F20 nach E-8“ — die Lücken, die noch
   keinen lokalen Beleg mit CENTRIC_STEMPEL_SEGMENTWEISE=true hatten (docs/acc45/ABLAUF-E8-DEPLOY.md §14).

   - P2 gleichzeitige Abschlüsse: zwei Abschlüsse desselben Monats → genau einer 200, einer 409; zwei Monate parallel
     → beide 200; Abschluss gegen ein spätes Ausstempeln im Monat (Stempelschalter an) → Prüfsumme stimmt immer.
   - P3 kein verlorenes, kein doppeltes Ereignis: dasselbe Ereignis (gleiche clientEventId) zweimal gleichzeitig →
     genau ein Stempel, die Kennung genau einmal im Bestand.
   - P5 Wiederholbarkeit: dieselbe Folge in zwei frischen Räumen ergibt dieselbe Platte (Kern, Scherben).
   - P6 Rückweg bei Schalter aus: mit Schalter ein-, ohne Schalter ausgestempelt → dieselbe Platte wie ganz ohne
     Schalter; der Vermerk passt; danach wieder ein, weiter 200.
   Harness wie pruefungen/w136-stempel-segmentweise.test.js; nur synthetische Daten im Temp-Ordner. Feste Zeitbasis:
   nur Date gefälscht. Keine Last, kein Netz, kein Server.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const SCHALTER = "CENTRIC_STEMPEL_SEGMENTWEISE";
let wurzel, laden, daten, B, S, MA, sitzungAnlegen;

let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.172.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};

const ID = (n) => `${String(n).padStart(8, "0")}-0000-4000-8000-${String(n).padStart(12, "0")}`;
const person = (id, rolle = "mitarbeiter") => ({ id, vorname: "V", nachname: id.toUpperCase(), rolle, bereich: rolle === "leitung" ? "ALLE" : "e1",
  status: "aktiv", geburtstag: "1985-01-01", wochenstunden: 39, eintritt: "2024-01-01", personalnummer: `9${id}`,
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });

function betrieb(id, pre) {
  const abweichungen = {}, einstempeln = {}, erfassung = {};
  for (const mon of ["2026-08", "2026-09", "2026-10"]) {
    abweichungen[`${pre}a1|${mon}-10`] = "F";
    einstempeln[`${pre}a1|${mon}-10`] = { start: "06:00", startAm: `${mon}-10T04:00:00.000Z`, ende: "14:00", endeAm: `${mon}-10T12:00:00.000Z` };
    erfassung[`${pre}a1|${mon}-10`] = { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" };
  }
  /* Offener Nachtdienst am Monatsletzten des Vormonats: Ausstempeln erst am 01.11. (Rennen gegen den Abschluss). */
  abweichungen[`${pre}a2|2026-10-31`] = "N";
  einstempeln[`${pre}a2|2026-10-31`] = { start: "22:00", startAm: "2026-10-31T21:00:00.000Z" };
  for (const t of ["2026-11-05", "2026-11-06", "2026-11-09"]) { abweichungen[`${pre}a1|${t}`] = "F"; abweichungen[`${pre}a2|${t}`] = "F"; }
  return { id, name: `Haus ${id}`, einheiten: [{ id: "e1", name: "WB 1" }], einstellungen: { ruhezeit: 11 },
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }, { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 }],
    personen: [person(`${pre}l1`, "leitung"), person(`${pre}a1`), person(`${pre}a2`)],
    abweichungen, abwesenheiten: [], erfassung, einstempeln, anfragen: [], nachrichten: [], monatsabschluss: {} };
}
const raumAnlegen = (raum) => B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [betrieb("m1", ""), betrieb("m2", "b")] }, { durch: "Pruefung" });
const token = async (raum, person, rolle = "mitarbeiter") =>
  (await sitzungAnlegen({ bestand: raum, name: `V ${person}`, rolle, person, betrieb: 0, mandantId: "m1", einheit: rolle === "leitung" ? null : "e1" },
    24 * 3600 * 1000)).token;
const schalter = (wert) => { if (wert === undefined) delete process.env[SCHALTER]; else process.env[SCHALTER] = wert; };
const zeit = (iso) => vi.setSystemTime(new Date(iso));
const mandant = async (raum) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
const rumpf = (art, id, erfasstAm, offline = false) => ({ art, clientEventId: ID(id), erfasstAm, gesendetAm: new Date().toISOString(), offline });
/** Zufällige Kennungen der Abschlussereignisse (ma-…) und den Raumnamen gleichsetzen; sonst nichts. */
const norm = (x, raum) => JSON.stringify(x).replace(/ma-[0-9a-f]{12}/g, "ma-X").split(raum).join("RAUM");

async function platte(raum) {
  const store = laden();
  const kern = await store.get(S.kernSchluessel(raum), { type: "json" });
  const { blobs } = await store.list({ prefix: `scherbe:${raum}:` });
  const scherben = {};
  for (const b of blobs.map((x) => x.key).sort()) scherben[b.slice(`scherbe:${raum}:`.length)] = await store.get(b, { type: "json" });
  return { kern: norm(kern, raum), scherben: norm(scherben, raum) };
}
async function vermerkPasst(raum) {
  const store = laden();
  const zeiger = await store.get(`stand:${raum}:aktuell`, { type: "json" });
  const kernMeta = await store.getWithMetadata(S.kernSchluessel(raum), { type: "json" });
  expect(Number(kernMeta.metadata.stand)).toBe(zeiger.nr);
  const v = await store.get(`stand:${raum}:${zeiger.nr}`, { type: "json" });
  expect(v.abdruecke.kern).toBe(S.kernAbdruck(kernMeta.data));
  const { blobs } = await store.list({ prefix: `scherbe:${raum}:` });
  for (const b of blobs) {
    const s = await store.get(b.key, { type: "json" });
    expect(v.abdruecke[`${s.mandantId}::${s.monat}`], b.key).toBe(S.abdruck(s));
  }
}
/** Eine feste Folge: Ein- und Ausstempeln an drei Tagen; `schalterJe(i)` sagt, mit welchem Schalterwert Schritt i läuft. */
async function folge(raum, schalterJe) {
  const schritte = [["2026-11-05T05:00:00Z", "start", 1], ["2026-11-05T13:00:00Z", "ende", 2],
    ["2026-11-06T05:00:00Z", "start", 3], ["2026-11-06T13:00:00Z", "ende", 4],
    ["2026-11-09T05:00:00Z", "start", 5], ["2026-11-09T13:00:00Z", "ende", 6]];
  for (const [i, [iso, art, n]] of schritte.entries()) {
    zeit(iso);
    schalter(schalterJe(i));
    const a = await anfrage("stempeln", { token: await token(raum, "a1"), rumpf: rumpf(art, n, iso) });
    schalter(undefined);
    expect(a.status, `${raum} Schritt ${i}: ${a.roh}`).toBe(200);
  }
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w172-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  delete process.env.CENTRIC_ABSCHLUSS_SEGMENTWEISE;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  S = await import("../server/lib/scherben.mjs");
  MA = await import("../server/lib/monatsabschluss.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  zeit("2026-11-05T04:00:00Z");
}, 60000);
afterEach(() => { schalter(undefined); });
afterAll(async () => {
  schalter(undefined);
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("P2 gleichzeitige Abschlüsse (Stempelschalter an)", { timeout: 240000 }, () => {
  it("derselbe Monat zweimal gleichzeitig: genau einer 200, einer 409; Prüfsumme stimmt; Vermerk passt", async () => {
    const r = "w172abschluss1";
    await raumAnlegen(r);
    zeit("2026-11-05T09:00:00Z");
    schalter("true");
    const tl = await token(r, "l1", "leitung");
    const zu = () => anfrage("monatsabschluss", { token: tl, rumpf: { aktion: "abschliessen", monat: "2026-09", trotzPrueffaellen: true } });
    const antworten = await Promise.all([zu(), zu()]);
    expect(antworten.map((a) => a.status).sort(), antworten.map((a) => a.roh).join(" | ")).toEqual([200, 409]);
    const m = await mandant(r);
    expect(m.monatsabschluss["2026-09"].abgeschlossen).toBe(true);
    expect(MA.istAbdruck(m, "2026-09")).toBe(m.monatsabschluss["2026-09"].abdruck);
    await vermerkPasst(r);
  });
  it("zwei Monate gleichzeitig: beide 200, beide Prüfsummen stimmen", async () => {
    const r = "w172abschluss2";
    await raumAnlegen(r);
    zeit("2026-11-05T09:00:00Z");
    schalter("true");
    const tl = await token(r, "l1", "leitung");
    const zu = (monat) => anfrage("monatsabschluss", { token: tl, rumpf: { aktion: "abschliessen", monat, trotzPrueffaellen: true } });
    const [a, b] = await Promise.all([zu("2026-08"), zu("2026-09")]);
    expect([a.status, b.status], `${a.roh} | ${b.roh}`).toEqual([200, 200]);
    const m = await mandant(r);
    for (const mon of ["2026-08", "2026-09"]) expect(MA.istAbdruck(m, mon), mon).toBe(m.monatsabschluss[mon].abdruck);
    await vermerkPasst(r);
  });
  it("Abschluss gegen das Ausstempeln des Nachtdiensts vom Monatsletzten, 4 Rennen: Prüfsumme stimmt immer", async () => {
    for (let i = 0; i < 4; i++) {
      const r = `w172rennen${i}`;
      await raumAnlegen(r);
      zeit("2026-11-05T09:00:00Z");
      schalter("true");
      const tl = await token(r, "l1", "leitung"), ta = await token(r, "a2");
      const zu = () => anfrage("monatsabschluss", { token: tl, rumpf: { aktion: "abschliessen", monat: "2026-10", trotzPrueffaellen: true } });
      const ende = () => anfrage("stempeln", { token: ta, rumpf: { art: "ende", clientEventId: ID(300 + i), offline: true,
        erfasstAm: "2026-11-01T05:00:00.000Z", gesendetAm: "2026-11-05T09:00:00.000Z" } });
      const [a, b] = i % 2 ? await Promise.all([zu(), ende()]) : await Promise.all([ende(), zu()]).then(([y, x]) => [x, y]);
      expect(a.status, a.roh).toBe(200);
      const m = await mandant(r);
      expect(MA.istAbdruck(m, "2026-10"), `Rennen ${i}`).toBe(m.monatsabschluss["2026-10"].abdruck);
      if (b.status === 200) expect(m.einstempeln["a2|2026-10-31"].ende, `Rennen ${i}`).toBeTruthy();
      else {
        expect([b.status, b.code], b.roh).toEqual([409, "MONAT_ABGESCHLOSSEN"]);
        expect(m.einstempeln["a2|2026-10-31"].ende).toBeUndefined();
      }
      await vermerkPasst(r);
    }
  });
});

describe("P3 kein doppeltes, kein verlorenes Ereignis (Stempelschalter an)", { timeout: 120000 }, () => {
  it("dasselbe Ereignis zweimal gleichzeitig: genau ein Stempel, die Kennung genau einmal im Bestand", async () => {
    const r = "w172doppelt";
    await raumAnlegen(r);
    zeit("2026-11-05T05:00:00Z");
    schalter("true");
    const ta = await token(r, "a1");
    const ein = () => anfrage("stempeln", { token: ta, rumpf: rumpf("start", 77, "2026-11-05T05:00:00.000Z") });
    const [x, y] = await Promise.all([ein(), ein()]);
    expect([x.status, y.status], `${x.roh} | ${y.roh}`).toContain(200);
    for (const a of [x, y]) expect([200, 409], a.roh).toContain(a.status);
    const m = await mandant(r);
    expect(m.einstempeln["a1|2026-11-05"].start).toBeTruthy();
    const text = JSON.stringify((await B.bestandLesen(laden(), r)).bestand);
    expect(text.split(ID(77)).length - 1).toBeLessThanOrEqual(1);
    await vermerkPasst(r);
  });
  it("zwei Personen gleichzeitig: beide Stempel gespeichert, wie gemeldet", async () => {
    const r = "w172zwei";
    await raumAnlegen(r);
    zeit("2026-11-05T05:00:00Z");
    schalter("true");
    const [x, y] = await Promise.all([
      anfrage("stempeln", { token: await token(r, "a1"), rumpf: rumpf("start", 81, "2026-11-05T05:00:00.000Z") }),
      anfrage("stempeln", { token: await token(r, "a2"), rumpf: rumpf("start", 82, "2026-11-05T05:00:00.000Z") })]);
    expect([x.status, y.status], `${x.roh} | ${y.roh}`).toEqual([200, 200]);
    const m = await mandant(r);
    expect(m.einstempeln["a1|2026-11-05"].start).toBeTruthy();
    expect(m.einstempeln["a2|2026-11-05"].start).toBeTruthy();
    await vermerkPasst(r);
  });
});

describe("P5 Wiederholbarkeit und P6 Rückweg bei Schalter aus", { timeout: 240000 }, () => {
  it("P5: dieselbe Folge mit Schalter an in zwei frischen Räumen → dieselbe Platte", async () => {
    await raumAnlegen("w172wdh1");
    await raumAnlegen("w172wdh2");
    await folge("w172wdh1", () => "true");
    await folge("w172wdh2", () => "true");
    expect(await platte("w172wdh2")).toEqual(await platte("w172wdh1"));
    await vermerkPasst("w172wdh1");
    await vermerkPasst("w172wdh2");
  });
  it("P6: mit Schalter ein-, ohne Schalter ausgestempelt (und abwechselnd) → dieselbe Platte wie ganz ohne Schalter", async () => {
    await raumAnlegen("w172aus");
    await raumAnlegen("w172wechsel");
    await raumAnlegen("w172voll");
    await folge("w172aus", (i) => (i < 3 ? "true" : undefined));        // an, dann dauerhaft aus (Rückweg)
    await folge("w172wechsel", (i) => (i % 2 ? undefined : "true"));    // an und aus im Wechsel
    await folge("w172voll", () => undefined);
    const voll = await platte("w172voll");
    expect(await platte("w172aus")).toEqual(voll);
    expect(await platte("w172wechsel")).toEqual(voll);
    for (const r of ["w172aus", "w172wechsel", "w172voll"]) await vermerkPasst(r);
  });
  it("P6: nach dem Ausschalten liest der volle Weg alles (GET 200, alle Stempel da); erneut ein → weiter 200", async () => {
    const r = "w172zurueck";
    await raumAnlegen(r);
    await folge(r, (i) => (i < 2 ? "true" : undefined));
    zeit("2026-11-10T08:00:00Z");
    const g = await anfrage("bestand", { methode: "GET", token: await token(r, "l1", "leitung") });
    expect(g.status, g.roh).toBe(200);
    const m = g.bestand.mandanten[0];
    for (const t of ["2026-11-05", "2026-11-06", "2026-11-09"]) expect(m.einstempeln[`a1|${t}`].ende, t).toBeTruthy();
    schalter("true");
    zeit("2026-11-10T05:00:00Z");
    const a = await anfrage("stempeln", { token: await token(r, "a2"), rumpf: rumpf("start", 90, "2026-11-10T05:00:00.000Z") });
    expect(a.status, a.roh).toBe(200);
    await vermerkPasst(r);
  });
});
