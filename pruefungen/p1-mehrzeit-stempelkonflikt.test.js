/* ==========================================================================
   P1 (Stabilisierung 14.12.2026) — bestätigte verlängerte Einsätze: Überschneidung mit nachträglich eintreffendem Stempel,
   Wiederholung und gleichzeitige Bestätigung. Gegen den echten Handler, nur erfundene Daten.

   Eine von einer Person bestätigte Ist-Zeit (Nachtrag/Selbstauskunft, Eingabe der Leitung) oder ein offener Antrag darf
   durch einen später eintreffenden Stempel desselben Tages nicht still ersetzt werden. Der Stempel bleibt als Beleg
   gespeichert, trägt KONFLIKT und wird von der Leitung geklärt.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { offenePunkte } from "../server/lib/monatsabschluss.mjs";
import { erfassungZweiterAbschnitt, IST_VORHANDEN } from "../server/lib/modul-stempelabschnitt.mjs";

const WIRT = "127.0.0.1:3000";
let wurzel, laden, daten, sitzungAnlegen, B;

let nr = 0;
const anfrage = async (pfad, { rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": `10.31.0.${nr % 250}` };
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: "POST", headers: kopf, body: JSON.stringify(rumpf || {}) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { ...d, status: a.status };
};

const TAG = "2026-11-10";
const K = `a1|${TAG}`;
const person = (id, rolle) => ({ id, vorname: "V", nachname: id, rolle, bereich: "e1",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
async function raumAnlegen(raum, extra = {}) {
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [{ id: "m1", name: "Haus",
    einheiten: [{ id: "e1", name: "WB 1" }], dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
    personen: [person("a1", "mitarbeiter"), person("l1", "leitung")], abweichungen: { [K]: "F" }, abwesenheiten: [],
    erfassung: {}, einstempeln: {}, ...extra }] }, { durch: "Pruefung" });
}
const sitzung = async (raum, id) => (await sitzungAnlegen({ bestand: raum, name: id, rolle: id === "l1" ? "leitung" : "mitarbeiter",
  person: id, betrieb: 0, mandantId: "m1", einheit: null }, 24 * 60 * 60 * 1000)).token;
const zeitAuf = (iso) => vi.setSystemTime(new Date(iso));
const mandant = async (raum) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];

/* Am Folgetag: Antrag auf die verlängerte Zeit (06:00–17:00), auf Wunsch gleich freigegeben. */
async function nachtragen(raum, { freigeben = true } = {}) {
  zeitAuf("2026-11-11T08:00:00Z");
  const r = await anfrage("zeit-bestaetigen", { token: await sitzung(raum, "a1"),
    rumpf: { datum: TAG, start: "06:00", ende: "17:00", pause: 45, grund: "Dienst verlängert, Ablösung fehlte" } });
  expect(r.status, r.fehler).toBe(200);
  const rumpf = { personId: "a1", datum: TAG, antragId: r.antrag.id, entscheidung: "genehmigt" };
  if (!freigeben) return rumpf;
  const e = await anfrage("selbstauskunft-entscheiden", { token: await sitzung(raum, "l1"), rumpf });
  expect(e.status, e.fehler).toBe(200);
  return rumpf;
}
/* Offline am Tag gestempelt (06:00 und 14:00), erst am Folgetag nach dem Nachtrag übertragen. */
async function stempelNachreichen(raum) {
  zeitAuf("2026-11-11T09:00:00Z");
  const token = await sitzung(raum, "a1");
  for (const [art, am] of [["start", `${TAG}T05:00:00.000Z`], ["ende", `${TAG}T13:00:00.000Z`]]) {
    const r = await anfrage("stempeln", { token, rumpf: { art, offline: true, erfasstAm: am, gesendetAm: "2026-11-11T09:00:00.000Z" } });
    expect(r.status, `${art} ${r.fehler}`).toBe(200);
    if (art === "ende") expect(r.erfassung).toBeNull();
  }
}
const korrigieren = async (raum, start, ende, pause) => anfrage("stempel-korrektur", { token: await sitzung(raum, "l1"),
  rumpf: { personId: "a1", datum: TAG, start, ende, ...(pause === undefined ? {} : { pause }), grund: "Konflikt geklärt, Zeit geprüft" } });

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p1-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  B = await import("../server/lib/bestand.mjs");
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterAll(async () => {
  vi.useRealTimers();
  await rm(wurzel, { recursive: true, force: true });
});

describe("Stempel nach bestätigtem oder beantragtem Nachtrag", { timeout: 120000 }, () => {
  it("freigegebene Mehrzeit bleibt; der Stempel steht mit KONFLIKT daneben und sperrt den Abschluss bis zur Klärung", async () => {
    await raumAnlegen("p1-frei");
    await nachtragen("p1-frei");
    const vorher = (await mandant("p1-frei")).erfassung[K];
    await stempelNachreichen("p1-frei");
    const m = await mandant("p1-frei");
    expect(m.erfassung[K]).toEqual(vorher);
    expect(m.einstempeln[K]).toMatchObject({ start: "06:00", ende: "14:00", konfliktGrund: "ist_vorhanden" });
    expect(m.einstempeln[K].markierungen).toContain("KONFLIKT");
    expect(offenePunkte(m, "2026-11").offeneStempel).toBe(1);

    /* Die Leitung bestätigt dieselbe Zeit: möglich (sonst bliebe der Konflikt stehen), aber nur einmal. */
    const erst = await korrigieren("p1-frei", "06:00", "17:00", 45);
    expect(erst.status, erst.fehler).toBe(200);
    expect((await korrigieren("p1-frei", "06:00", "17:00", 45)).status).toBe(409);
    const n = await mandant("p1-frei");
    expect(n.erfassung[K]).toMatchObject({ start: "06:00", ende: "17:00", pause: 45, bestaetigt: true,
      selbstauskunft: { status: "genehmigt", entschieden: { durch: { personId: "l1" } } } });
    expect(n.einstempeln[K].korrekturen).toHaveLength(1);
    expect(offenePunkte(n, "2026-11").offeneStempel).toBe(0);
  });

  it("eine schon vorher korrigierte Ist-Zeit klärt den später eintreffenden Stempel nicht", async () => {
    await raumAnlegen("p1-korr", { erfassung: { [K]: { start: "06:00", ende: "17:00", pause: 45, bestaetigt: true, korrigiert: true } } });
    await stempelNachreichen("p1-korr");
    const m = await mandant("p1-korr");
    expect(m.einstempeln[K]).toMatchObject({ konfliktGrund: "ist_vorhanden", konfliktAb: 0 });
    expect(offenePunkte(m, "2026-11").offeneStempel).toBe(1);
    const k = await korrigieren("p1-korr", "06:00", "17:00", 45);
    expect(k.status, k.fehler).toBe(200);
    expect(offenePunkte(await mandant("p1-korr"), "2026-11").offeneStempel).toBe(0);
  });
  it("offener Antrag bleibt erhalten; die Freigabe ist wegen des Stempels verweigert", async () => {
    await raumAnlegen("p1-offen");
    const rumpf = await nachtragen("p1-offen", { freigeben: false });
    await stempelNachreichen("p1-offen");
    const m = await mandant("p1-offen");
    expect(m.erfassung[K]).toMatchObject({ bestaetigt: false, selbstauskunft: { id: rumpf.antragId, status: "offen" } });
    const e = await anfrage("selbstauskunft-entscheiden", { token: await sitzung("p1-offen", "l1"), rumpf });
    expect(e).toMatchObject({ status: 409, code: "STEMPEL_VORHANDEN" });
    /* Die Korrektur übergeht den offenen Antrag nicht. */
    expect((await korrigieren("p1-offen", "06:00", "14:00")).status).toBe(409);
    const ab = await anfrage("selbstauskunft-entscheiden", { token: await sitzung("p1-offen", "l1"),
      rumpf: { ...rumpf, entscheidung: "abgelehnt", begruendung: "Stempel liegt vor, bitte korrigieren" } });
    expect(ab.status, ab.fehler).toBe(200);
    expect((await korrigieren("p1-offen", "06:00", "17:00", 45)).status).toBe(200);
  });

  it("Eingabe der Leitung ohne Antrag bleibt ebenfalls", async () => {
    const eingabe = { start: "06:00", ende: "17:00", pause: 45, bestaetigt: true, grund: "Verlängert, durch Leitung erfasst" };
    await raumAnlegen("p1-leitung", { erfassung: { [K]: eingabe } });
    await stempelNachreichen("p1-leitung");
    expect((await mandant("p1-leitung")).erfassung[K]).toEqual(eingabe);
  });
});

describe("Gleichzeitige Bestätigungen derselben Zeit", { timeout: 120000 }, () => {
  it("zwei Freigaben eines Antrags: eine wirkt, eine 409; ein Eintrag", async () => {
    await raumAnlegen("p1-zwei");
    const rumpf = await nachtragen("p1-zwei", { freigeben: false });
    const t = await sitzung("p1-zwei", "l1");
    const r = await Promise.all([1, 2].map(() => anfrage("selbstauskunft-entscheiden", { token: t, rumpf })));
    expect(r.map((x) => x.status).sort()).toEqual([200, 409]);
    expect((await mandant("p1-zwei")).erfassung[K]).toMatchObject({ ende: "17:00", bestaetigt: true });
  });

  it("zwei gleiche Stempelkorrekturen: ein Ereignis", async () => {
    await raumAnlegen("p1-korr", { einstempeln: { [K]: { start: "06:00", startAm: `${TAG}T05:00:00.000Z`,
      ende: "19:00", endeAm: `${TAG}T18:00:00.000Z`, markierungen: ["LANGER_DIENST"] } },
    erfassung: { [K]: { start: "06:00", ende: "19:00", bestaetigt: false, grund: "LANGER_DIENST: 13 Stunden — bitte prüfen" } } });
    zeitAuf("2026-11-11T08:00:00Z");
    const r = await Promise.all([1, 2].map(() => korrigieren("p1-korr", "06:00", "19:00", 45)));
    expect(r.map((x) => x.status).sort()).toEqual([200, 409]);
    expect((await mandant("p1-korr")).einstempeln[K].korrekturen).toHaveLength(1);
  });
});

describe("Geteilter Dienst bei diesem Konflikt", () => {
  it("das zweite Stempelpaar ändert die bestätigte Ist-Zeit nicht", () => {
    const erf = { start: "06:00", ende: "10:00", bestaetigt: true, grund: "" };
    expect(erfassungZweiterAbschnitt(erf, { konfliktGrund: IST_VORHANDEN }, { start: "14:00", ende: "18:00" })).toBeNull();
  });
});
