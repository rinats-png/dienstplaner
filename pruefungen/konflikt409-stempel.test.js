/* ==========================================================================
   VERALTETER STAND VOR STEMPEL-ABSAGE

   Ein Voll-PUT mit altem ETag, dessen Widerspruch zum Stempel nur daher kommt,
   dass im betroffenen Monat inzwischen gespeichert (z. B. gestempelt) wurde,
   ist ein Konflikt (409, Konfliktfenster) — keine 403. Ebenso eigene Ist-Zeit
   und Monatsabschluss. „Meinen Stand übernehmen“ speichert den Rest und nennt,
   was nicht geht. Die Unveränderlichkeit
   bleibt: aktueller Stand mit verändertem Stempel ⇒ 403, gespeichert wird in
   keinem Fall etwas.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { meinStandAngleichen } from "../src/app/uebernahme.js";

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

/** Fremde Änderung am gespeicherten Betrieb, an den Schreibwegen vorbei (zweite Sitzung). */
async function fremd(name, aendern) {
  const g = await B.bestandLesen(laden(), name);
  const b = JSON.parse(JSON.stringify(g.bestand));
  aendern(b.mandanten[0]);
  expect((await B.bestandSchreiben(laden(), name, b, { erwarteterStand: g.stand, durch: "Zweite Sitzung" })).ok).toBe(true);
}
const abschliessen = async (token) => {
  const a = await anfrage("monatsabschluss", { token, rumpf: { aktion: "abschliessen", monat: "2026-10", trotzPrueffaellen: true } });
  expect(a.status, a.roh).toBe(200);
};
const LEITUNG = { rolle: "leitung", person: "l1" };
/** „Meinen Stand übernehmen“ wie die Oberfläche: angleichen und mit dem ETag der Absage senden. */
const uebernehmen = (token, meiner, absage) => {
  const a = meinStandAngleichen(meiner, absage.bestand, LEITUNG);
  return anfrage("bestand", { methode: "PUT", token, rumpf: { bestand: a.bestand, etag: absage.etag, durch: "Übernahme" } })
    .then((r) => ({ ...r, ausgelassen: a.ausgelassen }));
};
const mein = (g, aendern) => { const b = JSON.parse(JSON.stringify(g.bestand)); aendern(b.mandanten[0]); return b; };

describe("Eigene Ist-Zeit und Monatsabschluss: bei veraltetem Stand ebenfalls zuerst der Konflikt", () => {
  const EIGEN = `l1|${VORMONAT}`;
  const OKT = `a2|${VORMONAT}`;

  it("eigene Ist-Zeit inzwischen von anderer Stelle geändert ⇒ 409; übernehmen speichert den Rest", async () => {
    const { name, T } = await raum({ [EIGEN]: ist("06:00", "14:00") });
    const g = await holen(T.leitung);
    await fremd(name, (m) => { m.erfassung[EIGEN] = ist("06:00", "15:00"); });
    const meiner = mein(g, (m) => { m.abweichungen[`a2|${HEUTE}`] = "F"; });
    const w = await anfrage("bestand", { methode: "PUT", token: T.leitung, rumpf: { bestand: meiner, etag: g.etag, durch: "Test" } });
    expect([w.status, w.fehler, w.monate], w.roh).toEqual([409, "konflikt", [VORMONAT.slice(0, 7)]]);
    const n = await uebernehmen(T.leitung, meiner, w);
    expect(n.status, n.roh).toBe(200);
    expect(n.ausgelassen.map((a) => [a.datum, a.meiner.ende, a.gespeichert.ende])).toEqual([[VORMONAT, "14:00", "15:00"]]);
    const m = await gespeichert(name);
    expect(m.erfassung[EIGEN].ende).toBe("15:00");
    expect(m.abweichungen[`a2|${HEUTE}`]).toBe("F");
  });

  it("eigene Ist-Zeit mit aktuellem Stand geändert bleibt 403 SELBSTKORREKTUR", async () => {
    const { name, T } = await raum({ [EIGEN]: ist("06:00", "14:00") });
    const g = await holen(T.leitung);
    const w = await voll(T.leitung, g, (m) => { m.erfassung[EIGEN] = ist("06:00", "15:00"); });
    expect([w.status, w.code], w.roh).toEqual([403, "SELBSTKORREKTUR"]);
    expect((await gespeichert(name)).erfassung[EIGEN].ende).toBe("14:00");
  });

  for (const [titel, bestandIst] of [["mit Ist-Zeiten im Monat", { [OKT]: ist("06:00", "14:00") }], ["Monat ohne Ist-Zeiten", {}]]) {
    it(`Monat inzwischen abgeschlossen (${titel}) ⇒ 409; übernehmen speichert den Rest, mit aktuellem Stand 403`, async () => {
      const { name, T } = await raum(bestandIst);
      await fremd(name, (m) => { m.abweichungen[OKT] = "F"; });
      const g = await holen(T.leitung);
      await abschliessen(T.leitung);
      const aendern = (m) => { m.erfassung = { ...(m.erfassung || {}), [OKT]: ist("07:00", "15:00") };
        m.abweichungen[`a2|${HEUTE}`] = "F"; };
      const meiner = mein(g, aendern);
      const w = await anfrage("bestand", { methode: "PUT", token: T.leitung, rumpf: { bestand: meiner, etag: g.etag, durch: "Test" } });
      expect([w.status, w.fehler], w.roh).toEqual([409, "konflikt"]);
      const n = await uebernehmen(T.leitung, meiner, w);
      expect(n.status, n.roh).toBe(200);
      expect(n.ausgelassen.map((a) => a.datum)).toEqual([VORMONAT]);
      const m = await gespeichert(name);
      expect(m.erfassung[OKT]).toEqual(bestandIst[OKT]);
      expect(m.abweichungen[`a2|${HEUTE}`]).toBe("F");
      const a = await voll(T.leitung, await holen(T.leitung), aendern);
      expect([a.status, a.code], a.roh).toEqual([403, "MONAT_ABGESCHLOSSEN"]);
    });
  }
});

describe("Oberfläche: „Meinen Stand übernehmen“", () => {
  it("nach Stempelkonflikt: eigene Änderungen werden gespeichert, Stempel und gestempelte Ist-Zeit bleiben", async () => {
    const { name, T } = await raum();
    const g = await holen(T.leitung);
    await stempeln(T.mitarbeiter, "start");
    const vorher = await gespeichert(name);
    const meiner = mein(g, (m) => { m.erfassung = { ...(m.erfassung || {}), [K]: ist("06:00", "14:00") };
      m.abweichungen[`a2|${VORMONAT}`] = "F"; });
    const w = await anfrage("bestand", { methode: "PUT", token: T.leitung, rumpf: { bestand: meiner, etag: g.etag, durch: "Test" } });
    expect(w.status, w.roh).toBe(409);
    const n = await uebernehmen(T.leitung, meiner, w);
    expect(n.status, n.roh).toBe(200);
    expect(n.ausgelassen).toEqual([{ name: "V A1", datum: HEUTE, meiner: ist("06:00", "14:00"), gespeichert: null }]);
    const m = await gespeichert(name);
    expect(m.einstempeln).toEqual(vorher.einstempeln);
    expect(m.erfassung[K]).toEqual((vorher.erfassung || {})[K]);
    expect(m.abweichungen[`a2|${VORMONAT}`]).toBe("F");
  });

  it("das Konfliktfenster nennt vor der Entscheidung, was nicht übernommen wird", async () => {
    const { Konfliktfenster } = await import("../src/ansichten/speicherlage.jsx");
    const m = (extra) => ({ mandanten: [{ id: "m1", personen: [person("a1", "mitarbeiter")], ...extra }] });
    const html = (lage) => renderToStaticMarkup(createElement(Konfliktfenster, { lage, onSchliessen() {}, onUebernehmen() {}, melde() {} }));
    const lage = { monate: ["2026-11"], meiner: m({ erfassung: { [K]: ist("06:00", "14:00") } }),
      bestand: m({ erfassung: {}, einstempeln: { [K]: { start: "07:00" } } }) };
    expect(html(lage)).toContain("Nicht übernommen");
    expect(html(lage)).toContain("10.11.2026");
    expect(html({ ...lage, bestand: m({ erfassung: {} }) })).not.toContain("Nicht übernommen");
  });

  it("Erfolg wird erst nach dem Speichern gemeldet (App.jsx)", async () => {
    const quelle = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
    expect(quelle.split("Dein Stand wurde übernommen.")).toHaveLength(2);
    expect(quelle).toContain('onGespeichert: () => melde("Dein Stand wurde übernommen.")');
  });
});
