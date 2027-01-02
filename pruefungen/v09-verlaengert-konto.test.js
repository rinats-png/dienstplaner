/* ==========================================================================
   V09 (Stabilisierung 14.12.2026) — verlängerte Einsätze im Zeitkonto: weder doppelt noch still verbucht.
   Gegen den echten Handler, nur erfundene Daten. Geprüft wird die Kontozahl (istStunden), nicht nur der Eintrag.

   Plan am Tag: 06:00–14:00, Pause 30 = 7,5 h. Verlängert: 06:00–17:00, Pause 45 = 10,25 h.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { offenePunkte } from "../server/lib/monatsabschluss.mjs";
import { istStunden } from "../server/lib/engine/plan.mjs";
import { IST_VORHANDEN } from "../server/lib/modul-stempelabschnitt.mjs";

const WIRT = "127.0.0.1:3000";
let wurzel, laden, daten, sitzungAnlegen, B;

let nr = 0;
const anfrage = async (pfad, { rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": `10.39.0.${nr % 250}` };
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
const konto = async (raum) => {
  const m = await mandant(raum);
  const k = istStunden(m, m.personen[0], "2026-11");
  return { stunden: k.geleistet, erfasst: k.erfasst };
};
const stempeln = async (raum, rumpf) => anfrage("stempeln", { token: await sitzung(raum, "a1"), rumpf });
const korrigieren = async (raum, rumpf) => anfrage("stempel-korrektur", { token: await sitzung(raum, "l1"),
  rumpf: { personId: "a1", datum: TAG, grund: "Verlängerung geprüft", ...rumpf } });
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-v09-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  B = await import("../server/lib/bestand.mjs");
  vi.useFakeTimers({ toFake: ["Date"] });
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  await rm(wurzel, { recursive: true, force: true });
});

describe("Konto: eine bestätigte Verlängerung zählt genau einmal", { timeout: 120000 }, () => {
  it("Nachtrag: offen zählt er nicht; freigegeben einmal; zweite Freigabe, späte Stempel und Klärung ändern die Summe nicht", async () => {
    await raumAnlegen("v09-antrag");
    zeitAuf("2026-11-11T08:00:00Z");
    expect(await konto("v09-antrag")).toEqual({ stunden: 7.5, erfasst: 0 });
    const a = await anfrage("zeit-bestaetigen", { token: await sitzung("v09-antrag", "a1"),
      rumpf: { datum: TAG, start: "06:00", ende: "17:00", pause: 45, grund: "Ablösung fehlte" } });
    expect(a.status, a.fehler).toBe(200);
    expect(await konto("v09-antrag")).toEqual({ stunden: 7.5, erfasst: 0 });

    const rumpf = { personId: "a1", datum: TAG, antragId: a.antrag.id, entscheidung: "genehmigt" };
    const t = await sitzung("v09-antrag", "l1");
    expect((await anfrage("selbstauskunft-entscheiden", { token: t, rumpf })).status).toBe(200);
    expect((await anfrage("selbstauskunft-entscheiden", { token: t, rumpf })).status).toBe(409);
    const einmal = { stunden: 10.25, erfasst: 1 };
    expect(await konto("v09-antrag")).toEqual(einmal);

    zeitAuf("2026-11-11T09:00:00Z");
    for (const [art, am] of [["start", `${TAG}T05:00:00.000Z`], ["ende", `${TAG}T16:00:00.000Z`]])
      expect((await stempeln("v09-antrag", { art, offline: true, erfasstAm: am, gesendetAm: "2026-11-11T09:00:00.000Z" })).status).toBe(200);
    expect(await konto("v09-antrag")).toEqual(einmal);
    const k = await korrigieren("v09-antrag", { start: "06:00", ende: "17:00", pause: 45 });
    expect(k.status, k.fehler).toBe(200);
    expect(await konto("v09-antrag")).toEqual(einmal);
  });

  it("gestempelt verlängert: nicht automatisch bestätigt (Planzeit), nach der Prüfung einmal; Wiederholung zählt nicht doppelt", async () => {
    await raumAnlegen("v09-lang");
    zeitAuf(`${TAG}T05:00:00Z`);
    expect((await stempeln("v09-lang", { art: "start", clientEventId: id(1) })).status).toBe(200);
    zeitAuf(`${TAG}T16:00:00Z`);
    const e = await stempeln("v09-lang", { art: "ende", clientEventId: id(2) });
    expect(e.erfassung).toMatchObject({ bestaetigt: false });
    expect(await konto("v09-lang")).toEqual({ stunden: 7.5, erfasst: 0 });
    expect((await stempeln("v09-lang", { art: "ende", clientEventId: id(2) })).wiederholt).toBe(true);
    expect((await stempeln("v09-lang", { art: "ende", clientEventId: id(3) })).status).toBe(409);

    zeitAuf("2026-11-11T08:00:00Z");
    expect((await korrigieren("v09-lang", { start: "06:00", ende: "17:00", pause: 45 })).status).toBe(200);
    expect(await konto("v09-lang")).toEqual({ stunden: 10.25, erfasst: 1 });
    expect((await korrigieren("v09-lang", { start: "06:00", ende: "17:00", pause: 45 })).status).toBe(409);
    expect(await konto("v09-lang")).toEqual({ stunden: 10.25, erfasst: 1 });
  });
});

describe("Stempel nach einer Korrektur: nicht still unverbucht", { timeout: 120000 }, () => {
  /* Die Leitung trägt während des laufenden Dienstes das Planende ein; die Person arbeitet länger. */
  async function korrigiertDannAusgestempelt(raum, endeUtc) {
    await raumAnlegen(raum);
    zeitAuf(`${TAG}T05:00:00Z`);
    expect((await stempeln(raum, { art: "start", clientEventId: id(11) })).status).toBe(200);
    zeitAuf(`${TAG}T13:30:00Z`);
    const k = await korrigieren(raum, { start: "06:00", ende: "14:00" });
    expect(k.status, k.fehler).toBe(200);
    zeitAuf(endeUtc);
    const e = await stempeln(raum, { art: "ende", clientEventId: id(12) });
    expect(e.status, e.fehler).toBe(200);
    expect(e.erfassung).toBeNull();
  }

  it("späteres Ausstempeln: Konto bleibt, der Stempel steht zur Klärung; die Klärung bucht die Verlängerung einmal", async () => {
    await korrigiertDannAusgestempelt("v09-spaeter", `${TAG}T16:00:00Z`);
    expect(await konto("v09-spaeter")).toEqual({ stunden: 7.5, erfasst: 1 });
    let m = await mandant("v09-spaeter");
    expect(m.einstempeln[K]).toMatchObject({ ende: "17:00", konfliktGrund: IST_VORHANDEN, konfliktAb: 1 });
    expect(m.einstempeln[K].markierungen).toContain("KONFLIKT");
    expect(offenePunkte(m, "2026-11").offeneStempel).toBe(1);

    const k = await korrigieren("v09-spaeter", { start: "06:00", ende: "17:00", pause: 45 });
    expect(k.status, k.fehler).toBe(200);
    expect(await konto("v09-spaeter")).toEqual({ stunden: 10.25, erfasst: 1 });
    m = await mandant("v09-spaeter");
    expect(offenePunkte(m, "2026-11").offeneStempel).toBe(0);
  });

  it("früheres Ausstempeln: steht ebenfalls zur Klärung, das Konto ändert sich nicht von selbst", async () => {
    await korrigiertDannAusgestempelt("v09-frueher", `${TAG}T12:00:00Z`);
    expect(await konto("v09-frueher")).toEqual({ stunden: 7.5, erfasst: 1 });
    const m = await mandant("v09-frueher");
    expect(m.einstempeln[K]).toMatchObject({ ende: "13:00", konfliktGrund: IST_VORHANDEN });
    expect(offenePunkte(m, "2026-11").offeneStempel).toBe(1);
  });

  it("offline nachgereichtes späteres Ende: ebenso zur Klärung, nicht gebucht", async () => {
    await raumAnlegen("v09-offline");
    zeitAuf(`${TAG}T05:00:00Z`);
    expect((await stempeln("v09-offline", { art: "start", clientEventId: id(13) })).status).toBe(200);
    zeitAuf(`${TAG}T13:30:00Z`);
    expect((await korrigieren("v09-offline", { start: "06:00", ende: "14:00" })).status).toBe(200);
    zeitAuf("2026-11-11T09:00:00Z");
    const e = await stempeln("v09-offline", { art: "ende", offline: true, erfasstAm: `${TAG}T16:00:00.000Z`,
      gesendetAm: "2026-11-11T09:00:00.000Z" });
    expect(e.status, e.fehler).toBe(200);
    expect(await konto("v09-offline")).toEqual({ stunden: 7.5, erfasst: 1 });
    const m = await mandant("v09-offline");
    expect(m.einstempeln[K]).toMatchObject({ ende: "17:00", konfliktGrund: IST_VORHANDEN });
    expect(offenePunkte(m, "2026-11").offeneStempel).toBe(1);
  });

  it("Ausstempeln zur korrigierten Zeit: kein Klärungsfall", async () => {
    await korrigiertDannAusgestempelt("v09-gleich", `${TAG}T13:00:00Z`);
    const m = await mandant("v09-gleich");
    expect(m.einstempeln[K].konfliktGrund).toBeUndefined();
    expect(offenePunkte(m, "2026-11").offeneStempel).toBe(0);
  });
});

describe("Zweites Stempelpaar nach einer Korrektur: nicht still unverbucht", { timeout: 120000 }, () => {
  const geteilt = { pakete: ["klinik"], einstellungen: { ruhezeit: 11, branchenmodule: { geteilterdienst: { an: true } } },
    dienstarten: [{ id: "F", name: "Geteilt", start: "06:00", ende: "10:00", pause: 0, zweiterAbschnitt: { start: "15:00", ende: "19:00" } }] };
  const paar = async (raum, art, um, n) => {
    zeitAuf(`${TAG}T${um}:00Z`);
    const r = await stempeln(raum, { art, clientEventId: id(n) });
    expect(r.status, `${art} ${um} ${r.fehler}`).toBe(200);
    return r;
  };

  it("der korrigierte Tag bleibt; das zweite Paar steht zur Klärung und wird dort einmal gebucht", async () => {
    await raumAnlegen("v09-paar", geteilt);
    await paar("v09-paar", "start", "05:00", 21);
    await paar("v09-paar", "ende", "09:00", 22);
    expect((await korrigieren("v09-paar", { start: "06:00", ende: "10:30" })).status).toBe(200);
    await paar("v09-paar", "start", "14:00", 23);
    expect((await paar("v09-paar", "ende", "18:00", 24)).erfassung).toBeNull();
    expect(await konto("v09-paar")).toEqual({ stunden: 4.5, erfasst: 1 });
    let m = await mandant("v09-paar");
    expect(m.einstempeln[K]).toMatchObject({ konfliktGrund: IST_VORHANDEN, abschnitt2: { start: "15:00", ende: "19:00" } });
    expect(offenePunkte(m, "2026-11").offeneStempel).toBe(1);

    const k = await korrigieren("v09-paar", { start: "06:00", ende: "10:30", zweiterAbschnitt: { start: "15:00", ende: "19:00" } });
    expect(k.status, k.fehler).toBe(200);
    expect(await konto("v09-paar")).toEqual({ stunden: 8.5, erfasst: 1 });
    m = await mandant("v09-paar");
    expect(offenePunkte(m, "2026-11").offeneStempel).toBe(0);
  });

  it("zweiter Abschnitt schon eingetragen und gleich gestempelt: kein Klärungsfall, nicht doppelt", async () => {
    await raumAnlegen("v09-paar2", geteilt);
    await paar("v09-paar2", "start", "05:00", 31);
    await paar("v09-paar2", "ende", "09:00", 32);
    await paar("v09-paar2", "start", "14:00", 33);
    zeitAuf(`${TAG}T14:30:00Z`);
    expect((await korrigieren("v09-paar2", { start: "06:00", ende: "10:00", zweiterAbschnitt: { start: "15:00", ende: "19:00" } })).status).toBe(200);
    await paar("v09-paar2", "ende", "18:00", 34);
    expect(await konto("v09-paar2")).toEqual({ stunden: 8, erfasst: 1 });
    const m = await mandant("v09-paar2");
    expect(m.einstempeln[K].konfliktGrund).toBeUndefined();
    expect(offenePunkte(m, "2026-11").offeneStempel).toBe(0);
  });
});
