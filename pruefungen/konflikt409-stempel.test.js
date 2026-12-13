/* ==========================================================================
   VERALTETER STAND VOR STEMPEL-ABSAGE

   Ein Voll-PUT mit altem ETag, dessen Widerspruch zum Stempel nur daher kommt,
   dass im betroffenen Monat inzwischen gespeichert (z. B. gestempelt) wurde,
   ist ein Konflikt (409, Konfliktfenster) — keine 403. Die Unveränderlichkeit
   bleibt: aktueller Stand mit verändertem Stempel ⇒ 403, gespeichert wird in
   keinem Fall etwas.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const HEUTE = "2026-11-10";
const VORMONAT = "2026-10-12";
let wurzel, laden, daten, kontoSchreiben, ablageSchluessel, B, teileVersionen;
let nr = 0, raumNr = 0;

const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.49.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};

const person = (id, rolle) => ({ id, vorname: "V", nachname: id.toUpperCase(), rolle, bereich: "e1",
  wochenstunden: 39, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });

/** Frischer Raum je Fall: a1 hat heute Frühdienst und eine von Hand erfasste Ist-Zeit von a2 liegt im Oktober. */
async function raum(erfassung = {}) {
  const name = `konflikt409-${++raumNr}`;
  await B.bestandSchreiben(laden(), name, { version: 9, mandanten: [{ id: "m1", name: "Haus",
    einheiten: [{ id: "e1", name: "WB 1" }], dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
    personen: [person("l1", "leitung"), person("a1", "mitarbeiter"), person("a2", "mitarbeiter")],
    abweichungen: { [`a1|${HEUTE}`]: "F" }, abwesenheiten: [], erfassung, einstempeln: {}, einstellungen: {} }] }, { durch: "Pruefung" });
  const T = {};
  for (const [rolle, pid] of [["leitung", "l1"], ["mitarbeiter", "a1"]]) {
    const code = `K409-${String(raumNr).padStart(4, "0")}-${rolle.slice(0, 4).toUpperCase()}`;
    await kontoSchreiben(laden(), ablageSchluessel(code), { name: `Probe ${rolle}`, bestand: name, rolle, person: pid,
      betrieb: 0, mandantId: "m1", angelegt: "2026-01-01T00:00:00.000Z" });
    const a = await anfrage("anmelden", { rumpf: { zugangscode: code } });
    expect(a.token, a.roh).toBeTruthy();
    T[rolle] = a.token;
  }
  return { name, T };
}
const gespeichert = async (name) => (await B.bestandLesen(laden(), name)).bestand.mandanten[0];
const holen = async (token) => {
  const r = await anfrage("bestand", { methode: "GET", token });
  expect(r.status, r.roh).toBe(200);
  return r;
};
const stempeln = async (token, art) => {
  const a = await anfrage("stempeln", { token, rumpf: { datum: HEUTE, art } });
  expect(a.status, a.roh).toBe(200);
};
/** Voll-PUT: die gelesene Antwort `g`, darin `aendern` auf dem eigenen Betrieb. */
const voll = (token, g, aendern) => {
  const bestand = JSON.parse(JSON.stringify(g.bestand));
  aendern(bestand.mandanten.find((x) => x && x.id === "m1"));
  return anfrage("bestand", { methode: "PUT", token, rumpf: { bestand, etag: g.etag, durch: "Test" } });
};
const ist = (start, ende) => ({ start, ende, bestaetigt: true, grund: "" });
const K = `a1|${HEUTE}`;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${HEUTE}T06:00:00Z`) });
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-konflikt409-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  ({ teileVersionen } = await import("../server/lib/teilweg.mjs"));
  B = await import("../server/lib/bestand.mjs");
});
afterAll(async () => {
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  vi.useRealTimers();
  await rm(wurzel, { recursive: true, force: true });
});

describe("Voll-PUT mit veraltetem Stand: Konflikt vor Stempel-Absage", () => {
  it("zwischenzeitlich eingestempelt, Ist-Zeit desselben Tages geändert ⇒ 409 mit aktuellem Stand", async () => {
    const { name, T } = await raum();
    const g = await holen(T.leitung);
    await stempeln(T.mitarbeiter, "start");
    const vorher = await gespeichert(name);
    const w = await voll(T.leitung, g, (m) => { m.erfassung = { ...(m.erfassung || {}), [K]: ist("06:00", "14:00") }; });
    expect([w.status, w.fehler], w.roh).toEqual([409, "konflikt"]);
    expect(w.monate).toEqual([HEUTE.slice(0, 7)]);
    expect(w.kernBetroffen).toBe(false);
    expect(w.etag).not.toBe(g.etag);
    expect(w.bestand.mandanten[0].einstempeln[K]).toBeTruthy();
    expect(await gespeichert(name)).toEqual(vorher);

    /* „Meinen Stand übernehmen“: derselbe Inhalt mit dem neuen ETag — der Stempel bleibt unantastbar. */
    const n = await voll(T.leitung, { bestand: g.bestand, etag: w.etag }, (m) => { m.erfassung = { ...(m.erfassung || {}), [K]: ist("06:00", "14:00") }; });
    expect([n.status, n.code], n.roh).toEqual([403, "STEMPEL_UNVERAENDERLICH"]);
    expect(await gespeichert(name)).toEqual(vorher);
  });

  it("alte Ist-Zeit von Hand in der Kopie, inzwischen gestempelt; geändert wird nur ein anderer Monat ⇒ 409", async () => {
    const { name, T } = await raum({ [K]: ist("05:00", "13:00") });
    const g = await holen(T.leitung);
    await stempeln(T.mitarbeiter, "start");
    vi.setSystemTime(new Date(`${HEUTE}T06:20:00Z`));
    await stempeln(T.mitarbeiter, "ende");
    vi.setSystemTime(new Date(`${HEUTE}T06:00:00Z`));
    const vorher = await gespeichert(name);
    const w = await voll(T.leitung, g, (m) => { m.abweichungen[`a2|${VORMONAT}`] = "F"; });
    expect([w.status, w.fehler, w.monate], w.roh).toEqual([409, "konflikt", [HEUTE.slice(0, 7)]]);
    expect(await gespeichert(name)).toEqual(vorher);
  });

  it("aktueller Stand mit verändertem Stempel bleibt 403", async () => {
    const { name, T } = await raum();
    await stempeln(T.mitarbeiter, "start");
    const g = await holen(T.leitung);
    const vorher = await gespeichert(name);
    for (const aendern of [
      (m) => { m.einstempeln[K] = { ...m.einstempeln[K], start: "05:00" }; },
      (m) => { delete m.einstempeln[K]; },
      (m) => { m.erfassung = { ...(m.erfassung || {}), [K]: ist("05:00", "15:00") }; },
    ]) {
      const w = await voll(T.leitung, g, aendern);
      expect([w.status, w.code], w.roh).toEqual([403, "STEMPEL_UNVERAENDERLICH"]);
    }
    expect(await gespeichert(name)).toEqual(vorher);
  });

  it("veralteter Stand, aber der Monat des Stempels ist unverändert ⇒ 403 (der Widerspruch ist echt)", async () => {
    const { name, T } = await raum();
    await stempeln(T.mitarbeiter, "start");
    const g = await holen(T.leitung);
    const fremd = await voll(T.leitung, g, (m) => { m.abweichungen[`a2|${VORMONAT}`] = "F"; });
    expect(fremd.status, fremd.roh).toBe(200);
    const vorher = await gespeichert(name);
    const w = await voll(T.leitung, g, (m) => { m.einstempeln[K] = { ...m.einstempeln[K], start: "05:00" }; });
    expect([w.status, w.code], w.roh).toEqual([403, "STEMPEL_UNVERAENDERLICH"]);
    expect(await gespeichert(name)).toEqual(vorher);
  });
});

describe("Teil-PUT: die Zellprüfung meldet den Konflikt schon vor der Stempel-Prüfung", () => {
  const teil = (token, g, zellen) => anfrage("bestand/teile", { token, rumpf: { format: 1, epoche: g.teile.epoche, durch: "Test", zellen } });
  const lesen = async (token) => {
    const g = await holen(token);
    expect(g.teile && g.teile.epoche, "Teilweg an").toBeTruthy();
    expect(typeof teileVersionen).toBe("function");
    return g;
  };

  it("Zelle seit dem Lesen durch das Ausstempeln geändert ⇒ 409 TEILE_KONFLIKT", async () => {
    const { name, T } = await raum();
    const g = await lesen(T.leitung);
    await stempeln(T.mitarbeiter, "start");
    vi.setSystemTime(new Date(`${HEUTE}T06:20:00Z`));
    await stempeln(T.mitarbeiter, "ende");
    vi.setSystemTime(new Date(`${HEUTE}T06:00:00Z`));
    const vorher = await gespeichert(name);
    const w = await teil(T.leitung, g, [{ feld: "erfassung", k: K, neu: ist("06:00", "14:00") }]);
    expect([w.status, w.code], w.roh).toEqual([409, "TEILE_KONFLIKT"]);
    expect(await gespeichert(name)).toEqual(vorher);
  });

  it("aktueller Stand, Ist-Zeit eines gestempelten Tages ⇒ 403", async () => {
    const { name, T } = await raum();
    await stempeln(T.mitarbeiter, "start");
    const g = await lesen(T.leitung);
    const vorher = await gespeichert(name);
    const w = await teil(T.leitung, g, [{ feld: "erfassung", k: K, neu: ist("05:00", "15:00") }]);
    expect([w.status, w.code], w.roh).toEqual([403, "STEMPEL_UNVERAENDERLICH"]);
    expect(await gespeichert(name)).toEqual(vorher);
  });
});
