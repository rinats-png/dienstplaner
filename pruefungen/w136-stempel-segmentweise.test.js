/* ==========================================================================
   W136 a2: STEMPELN SEGMENTWEISE (CENTRIC_STEMPEL_SEGMENTWEISE, Vorgabe aus)

   docs/acc45/STEMPELPFAD.md, Variante a2. Mit Schalter liest POST /api/stempeln unter der Raumsperre nur den Kern und
   die Monatsscherben des Stempelfensters (lib/stempel-segmentweise.mjs) und schreibt Kern + berührte Scherben über den
   Segmentschreiber. Muster und Prüfaufbau wie wp48-7-abschluss-segmentweise.test.js.

   - Gleichwertigkeit: dieselbe Folge von Stempeln in zwei gleichen Räumen, voller Weg gegen segmentweise — Status,
     Antwort, zusammengesetzter Bestand und jede Datei (Kern, Scherben) gleich; der Vermerk passt zur Platte. Die Folge
     deckt ab: Ruhezeit (§ 5 ArbZG) zum Vortag, auch über die Monatsgrenze; Nachtdienst über Mitternacht am
     Monatsersten und über den Jahreswechsel; Doppelstempel; Wiederholung derselben Kennung; offline spät (Fenster mit
     drei Monaten); abgeschlossener Monat (Abweisungsvermerk im Kern); Sitzung ohne Person.
   - Zugriff: eine unlesbare Scherbe außerhalb des Fensters stört den Segmentweg nicht; der volle Weg bricht ab (503).
   - Fail-closed: Schalter nur bei genau „true“; stempelTeile null → voller Weg, trotzdem 200.
   - Rennen: Stempel und PUT gleichzeitig — kein stiller Verlust.
   - W138: geteilter Dienst (zwei Stempelpaare, Modul geteilterdienst) in beiden Wegen gleich; laufende Korrektur →
     voller Weg (stempelTeile nicht aufgerufen), Ergebnis gleich; Betriebshandbuch-Zeile mit allen Spalten.

   Feste Zeitbasis: nur Date gefälscht.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/* Zählt, wie oft der Endpunkt stempelTeile aufruft (= Segmentweg genommen); auf Wunsch null (Rückfall). */
vi.mock("../server/lib/stempel-segmentweise.mjs", async (original) => {
  const echt = await original();
  return { ...echt, stempelTeile: (...a) => {
    globalThis.__w136teile = (globalThis.__w136teile || 0) + 1;
    return globalThis.__w136nichtTeile ? null : echt.stempelTeile(...a);
  } };
});

const WIRT = "127.0.0.1:3000";
const SCHALTER = "CENTRIC_STEMPEL_SEGMENTWEISE";
let wurzel, laden, daten, B, S, SG, sitzungAnlegen, dateiname;

let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.136.${Math.floor(nr / 250) % 250}.${nr % 250}` };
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
const MONATE = ["2024-06", "2026-09", "2026-10", "2026-11"];

function betrieb(id, pre) {
  const abweichungen = {}, einstempeln = {}, erfassung = {};
  for (const mon of MONATE) {
    abweichungen[`${pre}a1|${mon}-10`] = "F";
    einstempeln[`${pre}a1|${mon}-10`] = { start: "06:00", startAm: `${mon}-10T05:00:00.000Z`, ende: "14:00", endeAm: `${mon}-10T13:00:00.000Z` };
    erfassung[`${pre}a1|${mon}-10`] = { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" };
  }
  /* Spätdienst am Vortag des ersten Stempels: Ruhezeit 8 h → Hinweis. */
  erfassung[`${pre}a1|2026-11-04`] = { start: "14:00", ende: "22:00", bestaetigt: true, grund: "" };
  for (const [p, t, d] of [["a1", "2026-11-05", "F"], ["a2", "2026-11-30", "N"], ["a2", "2026-12-01", "S"], ["a1", "2026-12-31", "N"],
    ["a2", "2026-12-29", "F"], ["a2", "2026-11-20", "F"], ["a1", "2026-10-30", "F"]]) abweichungen[`${pre}${p}|${t}`] = d;
  return { id, name: `Haus ${id}`, einheiten: [{ id: "e1", name: "WB 1" }], einstellungen: { ruhezeit: 11 },
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }, { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30 },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 }],
    personen: [person(`${pre}l1`, "leitung"), person(`${pre}a1`), person(`${pre}a2`)],
    abweichungen, abwesenheiten: [], erfassung, einstempeln, anfragen: [], nachrichten: [], monatsabschluss: {} };
}
/** W138: Betrieb mit wirkendem Modul geteilterdienst und geplantem geteiltem Dienst (06–10 und 15–19 Uhr). */
function geteiltBetrieb(id, pre) {
  const b = betrieb(id, pre);
  b.pakete = ["klinik"];
  b.einstellungen = { ...b.einstellungen, branchenmodule: { geteilterdienst: { an: true } } };
  b.dienstarten = [...b.dienstarten, { id: "G", name: "Geteilt", start: "06:00", ende: "10:00", zweiterAbschnitt: { start: "15:00", ende: "19:00" } }];
  for (const t of ["2026-11-12", "2026-11-30", "2026-12-01"]) b.abweichungen[`${pre}a1|${t}`] = "G";
  return b;
}
const raumAnlegen = (raum) => B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [betrieb("m1", ""), betrieb("m2", "b")] }, { durch: "Pruefung" });
const raumGeteilt = (raum) => B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [geteiltBetrieb("m1", ""), betrieb("m2", "b")] }, { durch: "Pruefung" });
/** W138: Betrieb mit laufender Korrektur eines Vormonats (hatLaufendeKorrektur) → der Segmentweg fällt auf den vollen Weg zurück. */
const raumKorrektur = (raum) => {
  const m = betrieb("m1", "");
  m.monatsabschluss = { "2026-09": { korrektur: { offen: true, anlass: "fehler", grund: "Prüfung des Rückfalls (W138)" } } };
  return B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [m, betrieb("m2", "b")] }, { durch: "Pruefung" });
};
/** W138: dieselben Schritte im vollen Weg und segmentweise; Status, Antwort, Kern, Scherben, Bestand gleich; Vermerk passt. */
async function gleicheFolge(voll, teil, schritte, { segmentweg = true } = {}) {
  for (const [i, [iso, wer, bau, erwartet]] of schritte.entries()) {
    zeit(iso);
    const r0 = bau();
    schalter(undefined);
    const av = await anfrage("stempeln", { token: await token(voll, wer), rumpf: r0 });
    schalter("true");
    const vorher = globalThis.__w136teile || 0;
    const at = await anfrage("stempeln", { token: await token(teil, wer), rumpf: r0 });
    schalter(undefined);
    if (!segmentweg) expect(globalThis.__w136teile || 0, `Schritt ${i}: Rückfall, kein Segmentweg`).toBe(vorher);
    expect(av.status, `Schritt ${i}: ${av.roh}`).toBe(erwartet);
    expect(at.status, `Schritt ${i}: ${at.roh}`).toBe(av.status);
    expect(ohneInhaber(at.roh), `Schritt ${i}`).toBe(ohneInhaber(av.roh));
    const [pv, pt] = [await platte(voll), await platte(teil)];
    expect(pt.kern, `Schritt ${i}: Kern`).toBe(pv.kern);
    expect(pt.scherben, `Schritt ${i}: Scherben`).toBe(pv.scherben);
    expect(norm((await B.bestandLesen(laden(), teil)).bestand), `Schritt ${i}: Bestand`).toBe(norm((await B.bestandLesen(laden(), voll)).bestand));
    await vermerkPasst(teil);
  }
}
const token = async (raum, person, rolle = "mitarbeiter") =>
  (await sitzungAnlegen({ bestand: raum, name: `V ${person}`, rolle, person, betrieb: 0, mandantId: "m1", einheit: rolle === "leitung" ? null : "e1" },
    24 * 3600 * 1000)).token;
const schalter = (wert) => { if (wert === undefined) delete process.env[SCHALTER]; else process.env[SCHALTER] = wert; };
const datei = (schluessel) => path.join(wurzel, "centric", dateiname(schluessel));
const zeit = (iso) => vi.setSystemTime(new Date(iso));

async function platte(raum) {
  const store = laden();
  const kern = await store.get(S.kernSchluessel(raum), { type: "json" });
  const { blobs } = await store.list({ prefix: `scherbe:${raum}:` });
  const scherben = {};
  for (const b of blobs.map((x) => x.key).sort()) scherben[b.slice(`scherbe:${raum}:`.length)] = await store.get(b, { type: "json" });
  return { kern: norm(kern), scherben: norm(scherben) };
}
async function vermerkPasst(raum) {
  const store = laden();
  const zeiger = await store.get(`stand:${raum}:aktuell`, { type: "json" });
  const kernMeta = await store.getWithMetadata(S.kernSchluessel(raum), { type: "json" });
  expect(Number(kernMeta.metadata.stand)).toBe(zeiger.nr);
  const v = await store.get(`stand:${raum}:${zeiger.nr}`, { type: "json" });
  expect(v.abdruecke.kern).toBe(S.kernAbdruck(kernMeta.data));
  const { blobs } = await store.list({ prefix: `scherbe:${raum}:` });
  const ids = [];
  for (const b of blobs) {
    const s = await store.get(b.key, { type: "json" });
    const id = `${s.mandantId}::${s.monat}`;
    ids.push(id);
    expect(v.abdruecke[id], id).toBe(S.abdruck(s));
  }
  expect(Object.keys(v.abdruecke).filter((x) => x !== "kern").sort()).toEqual(ids.sort());
}
/** Zur Zeit `iso` mit frischer Sitzung stempeln (Sitzungen gelten 24 h; die Folgen laufen über Monate). */
const stempelnAls = async (raum, wer, iso, r) => { zeit(iso); return anfrage("stempeln", { token: await token(raum, wer), rumpf: r() }); };
/** Antwort ohne `inhaber` (Prüfsumme über den Raumnamen, je Raum verschieden). */
const ohneInhaber = (roh) => norm({ ...JSON.parse(roh), inhaber: undefined });
/** Zufällige Kennungen der Abschlussereignisse (ma-…) gleichsetzen; sonst nichts. */
function norm(x) { return JSON.stringify(x).replace(/ma-[0-9a-f]{12}/g, "ma-X"); }
const rumpf = (art, id, erfasstAm, offline = false) => ({ art, clientEventId: ID(id), erfasstAm, gesendetAm: new Date().toISOString(), offline });

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w136-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  ({ dateiname } = await import("../server/lib/ablage.mjs"));
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  S = await import("../server/lib/scherben.mjs");
  SG = await import("../server/lib/stempel-segmentweise.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  zeit("2026-11-05T04:00:00Z");
}, 60000);
afterEach(() => { schalter(undefined); delete globalThis.__w136nichtTeile; });
afterAll(async () => {
  schalter(undefined);
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("Fenster", () => {
  it("laufender Monat und Vormonat; am Monatsende der Folgemonat; offline spät weiter zurück", () => {
    expect(SG.stempelMonate("2026-11-05", "2026-11-05")).toEqual(["2026-10", "2026-11"]);
    expect(SG.stempelMonate("2026-11-30", "2026-11-30")).toEqual(["2026-11", "2026-12"]);
    expect(SG.stempelMonate("2027-01-01", "2026-12-31")).toEqual(["2026-12", "2027-01"]);
    expect(SG.stempelMonate("2027-01-02", "2026-11-20")).toEqual(["2026-11", "2026-12", "2027-01"]);
    expect(SG.stempelMonate("2026-11-20", "2026-11-20")).toEqual(["2026-11"]);
    expect(SG.stempelMonate("kaputt", "2026-11-20")).toBe(null);
  });
});

describe("Gleichwertigkeit: voller Weg und segmentweise ergeben dieselbe Platte", { timeout: 240000 }, () => {
  it("Folge über Monats- und Jahresgrenze: Status, Antwort, Bestand und jede Datei gleich; der Vermerk passt", async () => {
    const voll = "w136voll", teil = "w136teil";
    await raumAnlegen(voll); await raumAnlegen(teil);
    /* Sitzungen je Schritt frisch (24 h gültig; die Folge läuft über zwei Monate). */
    const tokens = async (r) => ({ a1: await token(r, "a1"), a2: await token(r, "a2"), l1: await token(r, "l1", "leitung"),
      ohne: await token(r, null, "leitung") });
    let t = { [voll]: await tokens(voll), [teil]: await tokens(teil) };
    /* Oktober abschließen (in beiden Räumen über den vollen Weg). */
    zeit("2026-11-05T04:30:00Z");
    for (const r of [voll, teil])
      expect((await anfrage("monatsabschluss", { token: t[r].l1, rumpf: { aktion: "abschliessen", monat: "2026-10", trotzPrueffaellen: true } })).status).toBe(200);
    const SCHRITTE = [
      ["2026-11-05T05:00:00Z", "a1", () => rumpf("start", 1, "2026-11-05T05:00:00Z"), 200],
      ["2026-11-05T13:05:00Z", "a1", () => rumpf("ende", 2, "2026-11-05T13:05:00Z"), 200],          // Ruhezeit 8 h zum Vortag
      ["2026-11-05T13:06:00Z", "a1", () => rumpf("start", 3, "2026-11-05T13:06:00Z"), 409],         // schon ausgestempelt
      ["2026-11-05T13:07:00Z", "a1", () => rumpf("ende", 2, "2026-11-05T13:05:00Z"), 200],          // Wiederholung derselben Kennung
      ["2026-11-05T13:08:00Z", "a1", () => rumpf("start", 4, "2026-10-30T05:00:00Z", true), 409],   // Oktober abgeschlossen → Vermerk im Kern
      ["2026-11-05T13:09:00Z", "ohne", () => rumpf("start", 5, "2026-11-05T13:09:00Z"), 400],       // Sitzung ohne Person
      ["2026-11-30T21:00:00Z", "a2", () => rumpf("start", 6, "2026-11-30T21:00:00Z"), 200],         // Nacht ab 30.11.
      ["2026-12-01T05:00:00Z", "a2", () => rumpf("ende", 7, "2026-12-01T05:00:00Z"), 200],          // Ende am Monatsersten → Vormonat
      ["2026-12-01T13:00:00Z", "a2", () => rumpf("start", 8, "2026-12-01T13:00:00Z"), 200],
      ["2026-12-01T21:00:00Z", "a2", () => rumpf("ende", 9, "2026-12-01T21:00:00Z"), 200],          // Ruhezeit über die Monatsgrenze
      ["2026-12-31T21:00:00Z", "a1", () => rumpf("start", 10, "2026-12-31T21:00:00Z"), 200],        // Nacht über den Jahreswechsel
      ["2027-01-01T05:00:00Z", "a1", () => rumpf("ende", 11, "2027-01-01T05:00:00Z"), 200],
      ["2027-01-01T05:01:00Z", "a1", () => rumpf("ende", 12, "2027-01-01T05:01:00Z"), 200],         // zweites Ende: neuer Tag, START_FEHLT
      ["2027-01-02T08:00:00Z", "a2", () => rumpf("start", 13, "2026-12-29T05:00:00Z", true), 200],  // offline, 4 Tage alt
      ["2027-01-02T08:05:00Z", "a2", () => rumpf("start", 14, "2026-11-20T05:00:00Z", true), 200],  // offline, Fenster mit drei Monaten
    ];
    globalThis.__w136teile = 0;
    for (const [i, [iso, wer, bau, erwartet]] of SCHRITTE.entries()) {
      zeit(iso);
      t = { [voll]: await tokens(voll), [teil]: await tokens(teil) };
      const r0 = bau();
      schalter(undefined);
      const vorher = globalThis.__w136teile;
      const av = await anfrage("stempeln", { token: t[voll][wer], rumpf: r0 });
      expect(globalThis.__w136teile, `Schritt ${i}: voller Weg nimmt keinen Segmentweg`).toBe(vorher);
      schalter("true");
      const at = await anfrage("stempeln", { token: t[teil][wer], rumpf: r0 });
      schalter(undefined);
      expect(av.status, `Schritt ${i}: ${av.roh}`).toBe(erwartet);
      expect(at.status, `Schritt ${i}: ${at.roh}`).toBe(av.status);
      expect(ohneInhaber(at.roh), `Schritt ${i}`).toBe(ohneInhaber(av.roh));
      const [pv, pt] = [await platte(voll), await platte(teil)];
      expect(pt.kern, `Schritt ${i}: Kern`).toBe(pv.kern);
      expect(pt.scherben, `Schritt ${i}: Scherben`).toBe(pv.scherben);
      expect(norm((await B.bestandLesen(laden(), teil)).bestand), `Schritt ${i}: Bestand`)
        .toBe(norm((await B.bestandLesen(laden(), voll)).bestand));
      await vermerkPasst(teil);
    }
    /* Der Segmentweg wurde genommen (jeder schreibende Schritt), und die Folge hat die Fachfälle wirklich berührt. */
    expect(globalThis.__w136teile).toBeGreaterThanOrEqual(10);
    const m = (await B.bestandLesen(laden(), teil)).bestand.mandanten[0];
    expect(m.einstempeln["a2|2026-11-30"]).toMatchObject({ start: "22:00", ende: "06:00" });
    expect(m.einstempeln["a1|2026-12-31"]).toMatchObject({ start: "22:00", ende: "06:00" });
    expect(m.einstempeln["a2|2026-11-20"].markierungen).toContain("OFFLINE_ALT");
    expect(m.monatsabschluss["2026-10"].abgewiesen.length).toBe(1);
    expect(m.erfassung["a1|2026-11-05"]).toBeTruthy();
  });

  it("Hinweise: Ruhezeit über die Monatsgrenze kommt in beiden Wegen", async () => {
    const r = "w136ruhe";
    await raumAnlegen(r);
    schalter("true");
    for (const [art, id, iso] of [["start", 31, "2026-11-30T21:00:00Z"], ["ende", 32, "2026-12-01T05:00:00Z"], ["start", 33, "2026-12-01T13:00:00Z"]])
      expect((await stempelnAls(r, "a2", iso, () => rumpf(art, id, iso))).status).toBe(200);
    const e = await stempelnAls(r, "a2", "2026-12-01T21:00:00Z", () => rumpf("ende", 34, "2026-12-01T21:00:00Z"));
    expect(e.status).toBe(200);
    expect(e.hinweise.map((h) => h.code)).toContain("RUHEZEIT");
  });
});

describe("W138: geteilter Dienst in beiden Wegen gleich", { timeout: 240000 }, () => {
  it("zwei Stempelpaare (auch über die Monatsgrenze 30.11./01.12.), drittes Paar abgewiesen: Platte gleich", async () => {
    const voll = "w138gvoll", teil = "w138gteil";
    await raumGeteilt(voll); await raumGeteilt(teil);
    globalThis.__w136teile = 0;
    const S2 = [];
    let n = 200;
    for (const tag of ["2026-11-12", "2026-11-30", "2026-12-01"]) {
      for (const [art, uhr] of [["start", "05:00"], ["ende", "09:00"], ["start", "14:00"], ["ende", "18:00"]]) {
        const iso = `${tag}T${uhr}:00Z`;
        const id = ++n;
        S2.push([iso, "a1", () => rumpf(art, id, iso), 200]);
      }
      const iso = `${tag}T18:30:00Z`, id = ++n;
      S2.push([iso, "a1", () => rumpf("start", id, iso), 409]);          // drittes Paar: schon ausgestempelt
    }
    await gleicheFolge(voll, teil, S2);
    expect(globalThis.__w136teile, "der Segmentweg wurde genommen").toBeGreaterThanOrEqual(12);
    const m = (await B.bestandLesen(laden(), teil)).bestand.mandanten[0];
    for (const tag of ["2026-11-12", "2026-11-30", "2026-12-01"]) {
      expect(m.einstempeln[`a1|${tag}`], tag).toMatchObject({ start: "06:00", ende: "10:00", abschnitt2: { start: "15:00", ende: "19:00" } });
      expect(m.erfassung[`a1|${tag}`], tag).toMatchObject({ zweiterAbschnitt: { start: "15:00", ende: "19:00" } });
    }
  });
});

describe("W138: Rückfall bei laufender Korrektur", { timeout: 120000 }, () => {
  it("laufende Korrektur: voller Weg (stempelTeile nicht aufgerufen), Ergebnis gleich dem vollen Weg", async () => {
    const voll = "w138kvoll", teil = "w138kteil";
    await raumKorrektur(voll); await raumKorrektur(teil);
    globalThis.__w136teile = 0;
    await gleicheFolge(voll, teil, [
      ["2026-11-12T05:00:00Z", "a1", () => rumpf("start", 301, "2026-11-12T05:00:00Z"), 200],
      ["2026-11-12T13:00:00Z", "a1", () => rumpf("ende", 302, "2026-11-12T13:00:00Z"), 200],
    ], { segmentweg: false });
    expect(globalThis.__w136teile).toBe(0);
    expect((await B.bestandLesen(laden(), teil)).bestand.mandanten[0].einstempeln["a1|2026-11-12"]).toMatchObject({ start: "06:00", ende: "14:00" });
  });
});

describe("W138: Betriebshandbuch", () => {
  it("Zeile CENTRIC_STEMPEL_SEGMENTWEISE trägt Vorgabe „aus“ und „ja (auskommentiert)“ wie die Nachbarzeilen", async () => {
    const { readFileSync } = await import("node:fs");
    const zeile = readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "..", "docs/BETRIEBSHANDBUCH.md"), "utf8")
      .split("\n").find((z) => z.startsWith("| `CENTRIC_STEMPEL_SEGMENTWEISE` |"));
    expect(zeile).toBeTruthy();
    expect(zeile.trimEnd()).toMatch(/\| aus \| ja \(auskommentiert\) \|$/);
    expect(zeile.split("|").length).toBe("| a | b | c | d |".split("|").length);
  });
});

describe("Zugriff und Rückfall", { timeout: 120000 }, () => {
  it("unlesbare Scherbe außerhalb des Fensters: Segmentweg 200, voller Weg 503", async () => {
    const r = "w136kaputt";
    await raumAnlegen(r);
    await writeFile(datei(S.scherbenSchluessel(r, "m1", "2024-06")), "{kaputt");
    const iso = "2026-11-06T05:00:00Z";
    schalter(undefined);
    expect((await stempelnAls(r, "a1", iso, () => rumpf("start", 41, iso))).status).toBe(503);
    schalter("true");
    expect((await stempelnAls(r, "a1", iso, () => rumpf("start", 41, iso))).status).toBe(200);
  });

  it("nur genau „true“ schaltet ein; stempelTeile null → voller Weg, trotzdem genau ein Stempel", async () => {
    const r = "w136rueck";
    await raumAnlegen(r);
    globalThis.__w136teile = 0;
    schalter("1");
    expect((await stempelnAls(r, "a1", "2026-11-07T05:00:00Z", () => rumpf("start", 51, "2026-11-07T05:00:00Z"))).status).toBe(200);
    expect(globalThis.__w136teile).toBe(0);
    schalter("true");
    globalThis.__w136nichtTeile = true;
    const e = await stempelnAls(r, "a1", "2026-11-07T13:00:00Z", () => rumpf("ende", 52, "2026-11-07T13:00:00Z"));
    expect(e.status, e.roh).toBe(200);
    expect(globalThis.__w136teile).toBe(1);
    const m = (await B.bestandLesen(laden(), r)).bestand.mandanten[0];
    expect(m.einstempeln["a1|2026-11-07"]).toMatchObject({ start: "06:00", ende: "14:00" });
  });
});

describe("Rennen: Stempel und PUT gleichzeitig", { timeout: 120000 }, () => {
  it("kein stiller Verlust: der Stempel steht, der PUT ist gespeichert oder sichtbar abgewiesen", async () => {
    const r = "w136rennen";
    await raumAnlegen(r);
    schalter("true");
    for (let runde = 0; runde < 3; runde++) {
      zeit(`2026-11-${String(13 + runde).padStart(2, "0")}T05:00:00Z`);
      const a1 = await token(r, "a1"), l1 = await token(r, "l1", "leitung");
      const g = await anfrage("bestand", { methode: "GET", token: l1 });
      expect(g.status).toBe(200);
      const b = g.bestand;
      const k = `a2|2026-11-${String(20 + runde).padStart(2, "0")}`;
      b.mandanten[0].abweichungen[k] = "S";
      const [st, put] = await Promise.all([
        anfrage("stempeln", { token: a1, rumpf: rumpf("start", 60 + runde, new Date().toISOString()) }),
        anfrage("bestand", { methode: "PUT", token: l1, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } })]);
      expect(st.status, st.roh).toBe(200);
      const m = (await B.bestandLesen(laden(), r)).bestand.mandanten[0];
      expect(m.einstempeln[`a1|2026-11-${String(13 + runde).padStart(2, "0")}`], `Runde ${runde}: Stempel`).toBeTruthy();
      if (put.status === 200) expect(m.abweichungen[k], `Runde ${runde}: PUT`).toBe("S");
      else expect([409, 412], `Runde ${runde}: ${put.roh}`).toContain(put.status);
    }
  });
});
