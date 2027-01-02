/* ==========================================================================
   W56 / D-2 (E6-8) — Stempeln je Abschnitt beim geteilten Dienst

   Befund: /api/stempeln kannte ein Stempelpaar je Person und Tag. Beim
   geteilten Dienst (06:00–10:00 und 15:00–19:00) blieb nur: ein Paar über die
   Lücke (die Lücke zählte als Arbeitszeit) oder nach dem ersten Ausstempeln
   409 „schon ausgestempelt“. Außerdem zählte eine bestätigte Ist-Zeit „wie
   geplant“ (Selbstauskunft, start/ende leer) nur den ersten Abschnitt.

   Soll (dunkel hinter dem Modulschalter geteilterdienst):
   - Wirkt das Modul und ist an dem Tag ein geteilter Dienst geplant, nimmt der
     Server nach dem ersten Paar ein zweites an (`abschnitt2` am Stempel). Das
     Ende des zweiten Paars schreibt `zweiterAbschnitt` an die Ist-Zeit; die
     Lücke zählt nicht. Ungültig (Überschneidung, über 20 Stunden, offline
     abweichend): zur Prüfung (GETEILT_PRUEFEN), nie still bestätigt.
   - Ohne Modul oder ohne geteilten Plandienst: unverändert 409.
   - Ein offener zweiter Beginn bleibt beendbar (auch über Mitternacht und nach
     dem Abschalten), zählt am Monatsabschluss als offener Stempel, und die
     Stempeluhr bietet die passenden Knöpfe an.
   - Ist-Rechnung: bestätigte Ist-Zeit mit `zweiterAbschnitt` zählt beide
     Abschnitte; „wie geplant“ übernimmt den zweiten Abschnitt der Dienstart.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { istZeitFuer, pruefZeitFuer, zurPruefung } from "../server/lib/istdaten.mjs";
import { zweitesPaar, erfassungZweiterAbschnitt, geteilterPlanDienst, offenerBeginn } from "../server/lib/modul-stempelabschnitt.mjs";
import { stempelZiel, ereignisFinden } from "../server/lib/zeiterfassung.mjs";
import { offenePunkte } from "../server/lib/monatsabschluss.mjs";
import { stempelVorgang } from "../src/stempelvorgang.js";
import { ERFASSUNG_GRUND_KENNUNGEN } from "../server/lib/planer-auftrag.mjs";

/* 06:00–10:00 und 15:00–19:00: acht Stunden Arbeit, fünf Stunden Lücke. */
const GET = { id: "G", name: "Geteilt", start: "06:00", ende: "10:00", zweiterAbschnitt: { start: "15:00", ende: "19:00" } };
const FRUEH = { id: "F", name: "Früh", start: "06:00", ende: "14:00" };
const TAG = "2026-11-03";                       // Dienstag, MEZ (UTC+1)
const person = (id) => ({ id, vorname: "V", nachname: id, rolle: "mitarbeiter", bereich: "e1",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const betrieb = ({ modul = true, dienst = "G", extra = {} } = {}) => ({ id: "m1", name: "Klinik", pakete: modul ? ["klinik"] : [],
  einheiten: [{ id: "e1", name: "Station 1" }], dienstarten: [GET, FRUEH], personen: [person("a1")],
  einstellungen: { ruhezeit: 11, ...(modul ? { branchenmodule: { geteilterdienst: { an: true } } } : {}) },
  abweichungen: { [`a1|${TAG}`]: dienst, [`a1|2026-11-04`]: dienst }, abwesenheiten: [], erfassung: {}, einstempeln: {}, ...extra });
const P = person("a1");

describe("D-2 Ist-Rechnung: beide Abschnitte, Lücke zählt nicht", () => {
  it("bestätigte Ist-Zeit mit zweitem Abschnitt: Summe der Abschnitte", () => {
    const m = { erfassung: { [`a1|${TAG}`]: { start: "06:00", ende: "10:05", zweiterAbschnitt: { start: "15:00", ende: "19:00" }, bestaetigt: true } } };
    const ist = istZeitFuer(m, P, TAG, GET);
    expect(ist.std).toBe(8.08);
    expect(ist.erfasst).toBe(true);
    expect(pruefZeitFuer(m, P, TAG, GET)).toMatchObject({ start: "06:00", ende: "10:05", zweiterAbschnitt: { start: "15:00", ende: "19:00" } });
  });
  it("„wie geplant“ bestätigt (start/ende leer): beide Abschnitte der Dienstart — vorher nur der erste", () => {
    const m = { erfassung: { [`a1|${TAG}`]: { start: null, ende: null, bestaetigt: true, grund: "" } } };
    expect(istZeitFuer(m, P, TAG, GET).std).toBe(8);
    expect(pruefZeitFuer(m, P, TAG, GET)).toMatchObject({ start: "06:00", ende: "10:00", zweiterAbschnitt: { start: "15:00", ende: "19:00" } });
  });
  it("ein einziges Paar über die Lücke bleibt, was gestempelt wurde (keine stille Kürzung)", () => {
    const m = { erfassung: { [`a1|${TAG}`]: { start: "06:00", ende: "19:00", bestaetigt: true } } };
    expect(istZeitFuer(m, P, TAG, GET).std).toBe(13);
  });
  it("Dienst ohne zweiten Abschnitt: unverändert", () => {
    const m = { erfassung: { [`a1|${TAG}`]: { start: null, ende: null, bestaetigt: true } } };
    expect(istZeitFuer(m, P, TAG, FRUEH).std).toBe(8);
    expect(pruefZeitFuer(m, P, TAG, FRUEH).zweiterAbschnitt).toBeUndefined();
  });
  it("GETEILT_PRUEFEN ist ein Prüffall und eine bekannte Grund-Kennung", () => {
    expect(zurPruefung({ bestaetigt: false, grund: "GETEILT_PRUEFEN: x" })).toBe(true);
    expect(ERFASSUNG_GRUND_KENNUNGEN).toContain("GETEILT_PRUEFEN");
  });
});

describe("D-2 Regel: wann ein zweites Paar gilt", () => {
  const voll = { start: "06:00", ende: "10:00", startAm: "2026-11-03T05:00:00Z", endeAm: "2026-11-03T09:00:00Z" };
  it("Modul an, geteilter Plandienst, erstes Paar fertig: zweiter Beginn", () => {
    expect(geteilterPlanDienst(betrieb(), P, TAG)).toMatchObject({ id: "G" });
    expect(zweitesPaar(betrieb(), P, TAG, voll, "start")).toBe("start");
  });
  it("Modul aus, nicht gebucht oder kein geteilter Dienst: kein zweites Paar", () => {
    expect(zweitesPaar(betrieb({ modul: false }), P, TAG, voll, "start")).toBeNull();
    expect(zweitesPaar(betrieb({ extra: { einstellungen: { branchenmodule: { geteilterdienst: { an: false } } } } }), P, TAG, voll, "start")).toBeNull();
    expect(zweitesPaar(betrieb({ dienst: "F" }), P, TAG, voll, "start")).toBeNull();
  });
  it("erstes Paar offen, mit Kennzeichen oder über Mitternacht beendet: kein zweites Paar", () => {
    expect(zweitesPaar(betrieb(), P, TAG, { start: "06:00" }, "start")).toBeNull();
    expect(zweitesPaar(betrieb(), P, TAG, { ...voll, markierungen: ["START_FEHLT"] }, "start")).toBeNull();
    expect(zweitesPaar(betrieb(), P, TAG, { ...voll, endeDatum: "2026-11-04" }, "start")).toBeNull();
  });
  it("zweites Paar schon begonnen: Ende (auch bei abgeschaltetem Modul); fertig: nichts mehr", () => {
    const offen = { ...voll, abschnitt2: { start: "15:00", startAm: "2026-11-03T14:00:00Z" } };
    expect(zweitesPaar(betrieb(), P, TAG, offen, "ende")).toBe("ende");
    expect(zweitesPaar(betrieb({ modul: false }), P, TAG, offen, "ende")).toBe("ende");
    expect(zweitesPaar(betrieb(), P, TAG, offen, "start")).toBeNull();
    const fertig = { ...voll, abschnitt2: { start: "15:00", ende: "19:00" } };
    expect(zweitesPaar(betrieb(), P, TAG, fertig, "start")).toBeNull();
    expect(zweitesPaar(betrieb(), P, TAG, fertig, "ende")).toBeNull();
  });
  it("offenerBeginn: erstes oder zweites Paar", () => {
    expect(offenerBeginn({ start: "06:00", startAm: "x" })).toEqual({ start: "06:00", startAm: "x", abschnitt: 1 });
    expect(offenerBeginn({ ...voll, abschnitt2: { start: "15:00", startAm: "y" } })).toEqual({ start: "15:00", startAm: "y", abschnitt: 2 });
    expect(offenerBeginn(voll)).toBeNull();
  });
  it("Ist-Zeit nach dem zweiten Ende: gültig bleibt bestätigt, überschneidend wird Prüffall, korrigiert bleibt unberührt", () => {
    const erf = { start: "06:00", ende: "10:00", bestaetigt: true, grund: "" };
    expect(erfassungZweiterAbschnitt(erf, voll, { start: "15:00", ende: "19:00" }))
      .toEqual({ ...erf, zweiterAbschnitt: { start: "15:00", ende: "19:00" } });
    const falsch = erfassungZweiterAbschnitt(erf, voll, { start: "09:00", ende: "12:00" });
    expect(falsch).toMatchObject({ bestaetigt: false, zweiterAbschnitt: { start: "09:00", ende: "12:00" } });
    expect(falsch.grund).toMatch(/^GETEILT_PRUEFEN/);
    expect(erfassungZweiterAbschnitt(erf, voll, { start: "15:00", ende: "19:00", markierungen: ["START_VERALTET"] }).bestaetigt).toBe(false);
    expect(erfassungZweiterAbschnitt({ ...erf, korrigiert: true }, voll, { start: "15:00", ende: "19:00" })).toBeNull();
    expect(erfassungZweiterAbschnitt(erf, { ...voll, korrekturen: [{}] }, { start: "15:00", ende: "19:00" })).toBeNull();
    expect(erfassungZweiterAbschnitt(undefined, voll, { start: "15:00", ende: "19:00" })).toBeNull();
    /* Schon ein Prüffall aus dem ersten Paar: Grund bleibt, der zweite Abschnitt kommt dazu. */
    const lang = { ...erf, bestaetigt: false, grund: "LANGER_DIENST: 11 Stunden" };
    expect(erfassungZweiterAbschnitt(lang, voll, { start: "15:00", ende: "19:00" })).toEqual({ ...lang, zweiterAbschnitt: { start: "15:00", ende: "19:00" } });
  });
  it("stempelZiel und ereignisFinden kennen das zweite Paar", () => {
    const ueber = betrieb({ extra: { einstempeln: { [`a1|${TAG}`]: { ...voll, abschnitt2: { start: "22:00", startAm: "2026-11-03T21:00:00Z", ereignisStart: "e2" } } } } });
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const ziel = stempelZiel(ueber, P, "ende", new Date("2026-11-04T01:00:00Z"));
      expect(ziel).toMatchObject({ datum: TAG, konfliktAm: null });
    } finally { vi.useRealTimers(); }
    expect(ereignisFinden(ueber, "a1", "e2", "2026-11-04")).toMatchObject({ schluessel: `a1|${TAG}`, art: "start", abschnitt: 2, eintrag: { start: "22:00" } });
  });
});

/* -------------------------------------------------------------------------- */
/* Durch den echten Handler                                                     */
/* -------------------------------------------------------------------------- */
const WIRT = "127.0.0.1:3000";
let wurzel, laden, daten, sitzungAnlegen, B;
let nr = 0;
const anfrage = async (pfad, { rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.9.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    "content-type": "application/json", authorization: `Bearer ${token}` };
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: "POST", headers: kopf, body: JSON.stringify(rumpf || {}) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
};
const zeitAuf = (iso) => vi.setSystemTime(new Date(iso));
const stempeln = async (raum, rumpf) => {
  const { token } = await sitzungAnlegen({ bestand: raum, name: "a1", rolle: "mitarbeiter", person: "a1", betrieb: 0, mandantId: "m1", einheit: null },
    24 * 60 * 60 * 1000);
  return anfrage("/api/stempeln", { token, rumpf });
};
const stand = async (raum) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
const raum = async (name, m) => B.bestandSchreiben(laden(), name, { version: 9, mandanten: [m] }, { durch: "Pruefung" });
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w56-d2-"));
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

describe("D-2 /api/stempeln: zwei Paare am geteilten Dienst", () => {
  it("06:00–10:00 und 15:00–19:00: acht Stunden bestätigt, Lücke nicht gezählt; Stempeluhr bietet je Abschnitt den Knopf", async () => {
    await raum("d2-ja", betrieb());
    zeitAuf("2026-11-03T05:00:00Z");
    expect((await stempeln("d2-ja", { art: "start", clientEventId: id(1) })).status).toBe(200);
    zeitAuf("2026-11-03T09:00:00Z");
    const e1 = await stempeln("d2-ja", { art: "ende", clientEventId: id(2) });
    expect(e1.status, JSON.stringify(e1)).toBe(200);
    expect(e1.erfassung).toMatchObject({ start: "06:00", ende: "10:00", bestaetigt: true });

    let m = await stand("d2-ja");
    zeitAuf("2026-11-03T13:30:00Z");
    expect(stempelVorgang(m, m.personen[0], TAG, new Date(), [])).toMatchObject({ datum: TAG, st: null, offen: false, abschnitt: 2 });

    zeitAuf("2026-11-03T14:00:00Z");
    const s2 = await stempeln("d2-ja", { art: "start", clientEventId: id(3) });
    expect(s2.status, JSON.stringify(s2)).toBe(200);
    expect(s2).toMatchObject({ abschnitt: 2, zeit: "15:00", datum: TAG });
    m = await stand("d2-ja");
    expect(m.einstempeln[`a1|${TAG}`]).toMatchObject({ start: "06:00", ende: "10:00", abschnitt2: { start: "15:00", ereignisStart: id(3) } });
    expect(offenePunkte(m, "2026-11").offeneStempel).toBe(1);           // offener zweiter Beginn ist nicht still
    expect(stempelVorgang(m, m.personen[0], TAG, new Date(), [])).toMatchObject({ datum: TAG, offen: true, abschnitt: 2, st: { start: "15:00" } });

    /* Wiederholung nach verlorener Antwort: kein zweiter Stempel, dieselbe Antwort. */
    const w = await stempeln("d2-ja", { art: "start", clientEventId: id(3) });
    expect(w).toMatchObject({ status: 200, wiederholt: true, art: "start", zeit: "15:00", abschnitt: 2 });

    zeitAuf("2026-11-03T18:00:00Z");
    const e2 = await stempeln("d2-ja", { art: "ende", clientEventId: id(4) });
    expect(e2.status, JSON.stringify(e2)).toBe(200);
    expect(e2).toMatchObject({ abschnitt: 2, zeit: "19:00" });
    expect(e2.erfassung).toEqual({ start: "06:00", ende: "10:00", bestaetigt: true, grund: "", pruefstand: "automatisch", zweiterAbschnitt: { start: "15:00", ende: "19:00" } });
    m = await stand("d2-ja");
    expect(m.einstempeln[`a1|${TAG}`].abschnitt2).toMatchObject({ start: "15:00", ende: "19:00", ereignisEnde: id(4) });
    expect(istZeitFuer(m, m.personen[0], TAG, GET)).toMatchObject({ std: 8, erfasst: true });
    expect(offenePunkte(m, "2026-11").offeneStempel).toBe(0);

    /* Ein drittes Paar gibt es nicht. */
    zeitAuf("2026-11-03T19:00:00Z");
    const s3 = await stempeln("d2-ja", { art: "start", clientEventId: id(5) });
    expect(s3).toMatchObject({ status: 409, code: "STEMPEL_SCHON_EINGESTEMPELT" });
    expect((await stand("d2-ja")).einstempeln[`a1|${TAG}`]).toEqual(m.einstempeln[`a1|${TAG}`]);
  });

  it("zweiter Abschnitt über Mitternacht: das Ende gehört zum Vortag", async () => {
    const NACHT = { ...GET, start: "08:00", ende: "12:00", zweiterAbschnitt: { start: "22:00", ende: "02:00" } };
    await raum("d2-nacht", { ...betrieb(), dienstarten: [NACHT, FRUEH] });
    zeitAuf("2026-11-03T07:00:00Z");
    await stempeln("d2-nacht", { art: "start", clientEventId: id(11) });
    zeitAuf("2026-11-03T11:00:00Z");
    await stempeln("d2-nacht", { art: "ende", clientEventId: id(12) });
    zeitAuf("2026-11-03T21:00:00Z");
    expect((await stempeln("d2-nacht", { art: "start", clientEventId: id(13) })).abschnitt).toBe(2);
    zeitAuf("2026-11-04T01:00:00Z");
    const e = await stempeln("d2-nacht", { art: "ende", clientEventId: id(14) });
    expect(e).toMatchObject({ status: 200, datum: TAG, abschnitt: 2, zeit: "02:00" });
    expect(e.erfassung.zweiterAbschnitt).toEqual({ start: "22:00", ende: "02:00" });
    const m = await stand("d2-nacht");
    expect(Object.keys(m.einstempeln)).toEqual([`a1|${TAG}`]);
    expect(m.einstempeln[`a1|${TAG}`].abschnitt2.endeDatum).toBe("2026-11-04");
    expect(istZeitFuer(m, m.personen[0], TAG, NACHT).std).toBe(8);
  });

  it("ohne Modul: nach dem Ausstempeln weiter 409, nichts geändert (dunkel)", async () => {
    await raum("d2-aus", betrieb({ modul: false }));
    zeitAuf("2026-11-03T05:00:00Z");
    await stempeln("d2-aus", { art: "start", clientEventId: id(21) });
    zeitAuf("2026-11-03T09:00:00Z");
    await stempeln("d2-aus", { art: "ende", clientEventId: id(22) });
    const vorher = await stand("d2-aus");
    zeitAuf("2026-11-03T14:00:00Z");
    expect(stempelVorgang(vorher, vorher.personen[0], TAG, new Date(), []).abschnitt).toBeUndefined();
    const s2 = await stempeln("d2-aus", { art: "start", clientEventId: id(23) });
    expect(s2).toMatchObject({ status: 409, code: "STEMPEL_SCHON_EINGESTEMPELT" });
    expect((await stand("d2-aus")).einstempeln).toEqual(vorher.einstempeln);
  });

  it("Modul an, aber Frühdienst geplant: weiter 409", async () => {
    await raum("d2-frueh", betrieb({ dienst: "F" }));
    zeitAuf("2026-11-03T05:00:00Z");
    await stempeln("d2-frueh", { art: "start", clientEventId: id(31) });
    zeitAuf("2026-11-03T09:00:00Z");
    await stempeln("d2-frueh", { art: "ende", clientEventId: id(32) });
    zeitAuf("2026-11-03T14:00:00Z");
    expect(await stempeln("d2-frueh", { art: "start", clientEventId: id(33) })).toMatchObject({ status: 409, code: "STEMPEL_SCHON_EINGESTEMPELT" });
  });

  it("zweites Paar zu anderen Zeiten als geplant, aber gültig hinter dem ersten: bestätigt mit den gestempelten Zeiten", async () => {
    await raum("d2-alt", betrieb());
    zeitAuf("2026-11-03T05:00:00Z");
    await stempeln("d2-alt", { art: "start", clientEventId: id(41) });
    zeitAuf("2026-11-03T09:00:00Z");
    await stempeln("d2-alt", { art: "ende", clientEventId: id(42) });
    zeitAuf("2026-11-03T10:00:00Z");
    await stempeln("d2-alt", { art: "start", clientEventId: id(43) });
    /* Nachtrag Review W56 Nr. 1: vorher 11:00–18:00 (11 h gesamt) — das liegt jetzt über Plan + 2 h (10 h) und ist ein
       Prüffall (eigener Fall unten). Hier bleibt der gültige, kürzere Fall: 11:00–16:00, 9 h gesamt. */
    zeitAuf("2026-11-03T15:00:00Z");
    const e = await stempeln("d2-alt", { art: "ende", clientEventId: id(44) });
    expect(e.status).toBe(200);
    /* 11:00–16:00 liegt gültig hinter dem ersten Paar: bestätigt. */
    expect(e.erfassung).toMatchObject({ bestaetigt: true, zweiterAbschnitt: { start: "11:00", ende: "16:00" } });
    const m = await stand("d2-alt");
    expect(istZeitFuer(m, m.personen[0], TAG, GET).std).toBe(9);
  });

  it("Review W56 Nr. 1: langes zweites Paar (06–10 + 10:30–05:30 = 23 h) wird nicht still bestätigt — LANGER_DIENST, Hinweise § 3", async () => {
    await raum("d2-lang", betrieb());
    zeitAuf("2026-11-03T05:00:00Z");
    await stempeln("d2-lang", { art: "start", clientEventId: id(51) });
    zeitAuf("2026-11-03T09:00:00Z");
    expect((await stempeln("d2-lang", { art: "ende", clientEventId: id(52) })).erfassung).toMatchObject({ bestaetigt: true });
    zeitAuf("2026-11-03T09:30:00Z");
    expect((await stempeln("d2-lang", { art: "start", clientEventId: id(53) })).abschnitt).toBe(2);
    zeitAuf("2026-11-04T04:30:00Z");
    const e = await stempeln("d2-lang", { art: "ende", clientEventId: id(54) });
    expect(e).toMatchObject({ status: 200, datum: TAG, abschnitt: 2, zeit: "05:30" });
    expect(e.erfassung).toMatchObject({ bestaetigt: false, zweiterAbschnitt: { start: "10:30", ende: "05:30" } });
    expect(e.erfassung.grund).toMatch(/^LANGER_DIENST: 23 Stunden/);
    expect(e.hinweise.map((x) => x.code)).toContain("TAGESGRENZE");
    const m = await stand("d2-lang");
    expect(m.einstempeln[`a1|${TAG}`].abschnitt2.markierungen).toContain("LANGER_DIENST");
    expect(zurPruefung(m.erfassung[`a1|${TAG}`])).toBe(true);
  });

  it("Review W56 Nr. 1: Ruhezeit-Hinweis beim zweiten Ende gegen den bestätigten Folgetag (§ 5 ab dem Ende des zweiten Abschnitts)", async () => {
    const SPAET = { ...GET, zweiterAbschnitt: { start: "17:00", ende: "22:00" } };
    await raum("d2-ruhe", { ...betrieb(), dienstarten: [SPAET, FRUEH],
      erfassung: { "a1|2026-11-04": { start: "07:00", ende: "15:00", bestaetigt: true } } });
    zeitAuf("2026-11-03T05:00:00Z");
    await stempeln("d2-ruhe", { art: "start", clientEventId: id(61) });
    zeitAuf("2026-11-03T09:00:00Z");
    await stempeln("d2-ruhe", { art: "ende", clientEventId: id(62) });
    zeitAuf("2026-11-03T16:00:00Z");
    await stempeln("d2-ruhe", { art: "start", clientEventId: id(63) });
    zeitAuf("2026-11-03T21:00:00Z");
    const e = await stempeln("d2-ruhe", { art: "ende", clientEventId: id(64) });
    expect(e.erfassung).toMatchObject({ bestaetigt: true, zweiterAbschnitt: { start: "17:00", ende: "22:00" } });
    expect(e.hinweise.map((x) => x.code)).toContain("RUHEZEIT");
  });

  it("W43: Offline-Ende am zweiten Abschnitt 2 min vor startAm wird auf abschnitt2.startAm geklemmt (kein START_VERALTET)", async () => {
    await raum("d2-offline-klemme", betrieb());
    zeitAuf("2026-11-03T05:00:00Z");
    await stempeln("d2-offline-klemme", { art: "start", clientEventId: id(81) });
    zeitAuf("2026-11-03T09:00:00Z");
    await stempeln("d2-offline-klemme", { art: "ende", clientEventId: id(82) });
    zeitAuf("2026-11-03T14:00:00Z");
    const s2 = await stempeln("d2-offline-klemme", { art: "start", clientEventId: id(83) });
    expect(s2).toMatchObject({ status: 200, abschnitt: 2, zeit: "15:00" });

    zeitAuf("2026-11-03T14:05:00Z");
    const e2 = await stempeln("d2-offline-klemme", {
      art: "ende", offline: true, clientEventId: id(84),
      erfasstAm: "2026-11-03T13:58:00.000Z", gesendetAm: "2026-11-03T14:05:00.000Z",
    });
    expect(e2.status, JSON.stringify(e2)).toBe(200);
    expect(e2).toMatchObject({ datum: TAG, abschnitt: 2, zeit: "15:00" });
    const a2 = (await stand("d2-offline-klemme")).einstempeln[`a1|${TAG}`].abschnitt2;
    expect(a2.startAm).toBe("2026-11-03T14:00:00.000Z");
    expect(a2.endeAm).toBe("2026-11-03T14:00:00.000Z");
    expect(a2.markierungen).toContain("DAUER_NULL");
    expect(a2.markierungen).not.toContain("START_VERALTET");
    expect(e2.erfassung.bestaetigt).toBe(false);
  });
});

/* Betreiberentscheidung 04.12.2026 11:00 Nr. 3: Ein einzelnes Stempelpaar über die Unterbrechung eines geteilten Dienstes wird
   Prüffall — Originaldaten unverändert, keine automatische Kürzung, keine erfundene Pause; geklärt über die Korrektur.
   Kurze Lücke (06–10 + 10:30–12:00), damit nicht schon LANGER_DIENST greift: 06:00–12:00 sind sechs Stunden. */
describe("Entscheidung 04.12. Nr. 3: ein Stempelpaar über die Unterbrechung ist ein Prüffall", () => {
  const KURZ = { ...GET, zweiterAbschnitt: { start: "10:30", ende: "12:00" } };
  const mitKurz = (o = {}) => ({ ...betrieb(o), dienstarten: [KURZ, FRUEH] });

  it("06:00–12:00 über die Lücke 10–10:30: Prüffall GETEILT_PRUEFEN, Stempel und Zeiten unverändert, kein zweites Paar", async () => {
    await raum("d2-ueber", mitKurz());
    zeitAuf("2026-11-03T05:00:00Z");
    await stempeln("d2-ueber", { art: "start", clientEventId: id(71) });
    zeitAuf("2026-11-03T11:00:00Z");
    const e = await stempeln("d2-ueber", { art: "ende", clientEventId: id(72) });
    expect(e.status, JSON.stringify(e)).toBe(200);
    expect(e.erfassung).toMatchObject({ start: "06:00", ende: "12:00", bestaetigt: false });
    expect(e.erfassung.grund).toMatch(/^GETEILT_PRUEFEN: .*Unterbrechung/);
    expect(e.erfassung).not.toHaveProperty("pause");
    expect(e.erfassung).not.toHaveProperty("zweiterAbschnitt");
    const m = await stand("d2-ueber");
    const st = m.einstempeln[`a1|${TAG}`];
    expect(st).toMatchObject({ start: "06:00", ende: "12:00", ereignisStart: id(71), ereignisEnde: id(72) });
    expect(st).not.toHaveProperty("abschnitt2");
    expect(zurPruefung(m.erfassung[`a1|${TAG}`])).toBe(true);
    /* Nicht automatisch gekürzt: bis zur Klärung zählt nichts Erfundenes; ein zweites Paar beginnt nicht. */
    zeitAuf("2026-11-03T11:30:00Z");
    expect(await stempeln("d2-ueber", { art: "start", clientEventId: id(73) })).toMatchObject({ status: 409, code: "STEMPEL_SCHON_EINGESTEMPELT" });
    expect((await stand("d2-ueber")).einstempeln[`a1|${TAG}`]).toEqual(st);
  });

  it("Klärung über die bestehende Korrektur: als zwei Abschnitte oder wie gestempelt; das Original bleibt", async () => {
    const { korrekturAnhaengen } = await import("../server/lib/stempelintegritaet.mjs");
    const m = await stand("d2-ueber");
    const LT = { personId: "l1", name: "Leitung", rolle: "leitung" };
    const zwei = korrekturAnhaengen(m, { personId: "a1", datum: TAG, start: "06:00", ende: "10:00", grund: "Unterbrechung mit der Person geklärt",
      zweiterAbschnitt: { start: "10:30", ende: "12:00" } }, LT, new Date("2026-11-04T08:00:00Z"), "k-u1");
    expect(zwei.erfassung).toMatchObject({ bestaetigt: true, korrigiert: true, zweiterAbschnitt: { start: "10:30", ende: "12:00" } });
    expect(istZeitFuer(zwei.mandant, P, TAG, KURZ).std).toBe(5.5);
    expect(zwei.eintrag).toMatchObject({ start: "06:00", ende: "12:00" });
    const durch = korrekturAnhaengen(m, { personId: "a1", datum: TAG, start: "06:00", ende: "12:00", grund: "Durchgearbeitet, mit der Person geklärt" },
      LT, new Date("2026-11-04T08:00:00Z"), "k-u2");
    expect(durch.erfassung).toMatchObject({ bestaetigt: true, start: "06:00", ende: "12:00" });
    expect(istZeitFuer(durch.mandant, P, TAG, KURZ).std).toBe(6);
  });

  it("nur innerhalb des ersten Abschnitts (06–10) oder etwas länger (06–10:15): kein Prüffall; Modul aus: wie bisher", async () => {
    for (const [name, ende, gruen] of [["d2-ue-a", "09:00:00Z", true], ["d2-ue-b", "09:15:00Z", true]]) {
      await raum(name, mitKurz());
      zeitAuf("2026-11-03T05:00:00Z");
      await stempeln(name, { art: "start", clientEventId: id(name === "d2-ue-a" ? 81 : 83) });
      zeitAuf(`2026-11-03T${ende}`);
      const e = await stempeln(name, { art: "ende", clientEventId: id(name === "d2-ue-a" ? 82 : 84) });
      expect(e.erfassung.bestaetigt, name).toBe(gruen);
    }
    await raum("d2-ue-aus", mitKurz({ modul: false }));
    zeitAuf("2026-11-03T05:00:00Z");
    await stempeln("d2-ue-aus", { art: "start", clientEventId: id(85) });
    zeitAuf("2026-11-03T11:00:00Z");
    const aus = await stempeln("d2-ue-aus", { art: "ende", clientEventId: id(86) });
    expect(String(aus.erfassung.grund || "")).not.toMatch(/^GETEILT_PRUEFEN/);
  });
});

describe("D-2 Stempelkorrektur der Leitung: der zweite Abschnitt geht nicht verloren", () => {
  const GRUND = "Zeiten mit der Person geklärt";
  const mitPrueffall = (z2 = { start: "09:00", ende: "12:00" }) => betrieb({ extra: {
    einstempeln: { [`a1|${TAG}`]: { start: "06:00", ende: "10:00", abschnitt2: { start: z2.start, ende: z2.ende } } },
    erfassung: { [`a1|${TAG}`]: { start: "06:00", ende: "10:00", bestaetigt: false, grund: "GETEILT_PRUEFEN: x", zweiterAbschnitt: z2 } } } });
  const LT = { personId: "l1", name: "Leitung", rolle: "leitung" };
  let korrekturAnhaengen;
  beforeAll(async () => { ({ korrekturAnhaengen } = await import("../server/lib/stempelintegritaet.mjs")); });

  it("ohne Angabe bleibt ein gültiger zweiter Abschnitt an der bestätigten Ist-Zeit (sonst zählte nur der erste)", () => {
    const r = korrekturAnhaengen(mitPrueffall({ start: "15:00", ende: "19:00" }), { personId: "a1", datum: TAG, start: "06:00", ende: "10:00", grund: GRUND },
      LT, new Date("2026-11-04T08:00:00Z"), "k-1");
    expect(r.erfassung).toMatchObject({ start: "06:00", ende: "10:00", bestaetigt: true, korrigiert: true, zweiterAbschnitt: { start: "15:00", ende: "19:00" } });
    expect(istZeitFuer(r.mandant, P, TAG, GET).std).toBe(8);
  });
  it("die Leitung gibt den zweiten Abschnitt an (berichtigt) oder entfernt ihn (null); das Ereignis nennt ihn", () => {
    const r = korrekturAnhaengen(mitPrueffall(), { personId: "a1", datum: TAG, start: "06:00", ende: "10:00", grund: GRUND,
      zweiterAbschnitt: { start: "15:00", ende: "18:30" } }, LT, new Date("2026-11-04T08:00:00Z"), "k-2");
    expect(r.erfassung.zweiterAbschnitt).toEqual({ start: "15:00", ende: "18:30" });
    expect(r.ereignis.nachher.zweiterAbschnitt).toEqual({ start: "15:00", ende: "18:30" });
    expect(r.ereignis.vorher.zweiterAbschnitt).toEqual({ start: "09:00", ende: "12:00" });
    const weg = korrekturAnhaengen(mitPrueffall(), { personId: "a1", datum: TAG, start: "06:00", ende: "10:00", grund: GRUND, zweiterAbschnitt: null },
      LT, new Date("2026-11-04T08:00:00Z"), "k-3");
    expect(weg.erfassung.zweiterAbschnitt).toBeUndefined();
  });
  it("ein zweiter Abschnitt, der nicht hinter den ersten passt: 422 mit Hinweis, nichts still verworfen", () => {
    const r = korrekturAnhaengen(mitPrueffall(), { personId: "a1", datum: TAG, start: "06:00", ende: "10:00", grund: GRUND },
      LT, new Date("2026-11-04T08:00:00Z"), "k-4");
    expect(r).toMatchObject({ status: 422 });
    expect(r.grund).toMatch(/zweite[nr]? Abschnitt/);
    expect(korrekturAnhaengen(mitPrueffall(), { personId: "a1", datum: TAG, start: "06:00", ende: "10:00", grund: GRUND,
      zweiterAbschnitt: { start: "x", ende: "19:00" } }, LT, new Date("2026-11-04T08:00:00Z"), "k-5")).toMatchObject({ status: 422 });
  });
});

describe("D-2 Oberfläche der Leitung: Prüffall und Korrektur mit zweitem Abschnitt", () => {
  const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  let h, render, K, KO, MARKIERUNG_TEXT;
  beforeAll(async () => {
    ({ createElement: h } = await import("react"));
    ({ renderToStaticMarkup: render } = await import("react-dom/server"));
    K = await import("../src/ansichten/korrekturen.jsx");
    KO = await import("../src/ansichten/korrekturoffene.jsx");
    ({ MARKIERUNG_TEXT } = await import("../src/stempelvorgang.js"));
  }, 120000);

  it("ZeitFormular: Felder für den zweiten Abschnitt nur mit `zweiter`; Auswertung leer → null, halb → Fehler", () => {
    const ohne = render(h(K.ZeitFormular, { start: "06:00", ende: "10:00", knopf: "Korrektur speichern", onSenden() {} }));
    expect(ohne).not.toContain("2. Abschnitt");
    const mit = render(h(K.ZeitFormular, { start: "06:00", ende: "10:00", zweiter: { start: "15:00", ende: "19:00" }, knopf: "Korrektur speichern", onSenden() {} }));
    expect(mit).toContain('aria-label="2. Abschnitt Beginn"');
    expect(mit).toContain('aria-label="2. Abschnitt Ende"');
    expect(mit).toContain('value="15:00"');
    expect(K.zweiterAusFormular({ z2start: "15:00", z2ende: "19:00" }, true)).toEqual({ start: "15:00", ende: "19:00" });
    expect(K.zweiterAusFormular({ z2start: "", z2ende: "" }, true)).toBeNull();
    expect(K.zweiterAusFormular({ z2start: "15:00", z2ende: "" }, true)).toMatchObject({ fehler: expect.stringMatching(/zweiten Abschnitt/) });
    expect(K.zweiterAusFormular({ z2start: "15:00", z2ende: "19:00" }, false)).toBeUndefined();
  });

  it("Prüffall GETEILT_PRUEFEN: eigener Hinweistext; KorrekturOffene listet ihn mit dem zweiten Paar", () => {
    expect(MARKIERUNG_TEXT.GETEILT_PRUEFEN).toMatch(/zweites Stempelpaar/);
    const m = { ...betrieb({ extra: {
      einstempeln: { [`a1|${TAG}`]: { start: "06:00", ende: "10:00", abschnitt2: { start: "09:00", ende: "12:00" } } },
      erfassung: { [`a1|${TAG}`]: { start: "06:00", ende: "10:00", bestaetigt: false, grund: "GETEILT_PRUEFEN: x", zweiterAbschnitt: { start: "09:00", ende: "12:00" } } } } }) };
    const sitz = { mandant: m, rolle: "leitung", session: { rolle: "leitung" }, person: { id: "l1" } };
    const t = text(render(h(KO.KorrekturOffene, { sitz, ym: "2026-11", akt: new Proxy({}, { get: () => () => {} }) })));
    expect(t).toContain("Stempel 06:00–10:00 · 09:00–12:00");
    expect(t).toContain(MARKIERUNG_TEXT.GETEILT_PRUEFEN);
  });

  it("speicher.stempelKorrektur schickt zweiterAbschnitt mit (auch null), sonst nicht", async () => {
    const S = await import("../src/speicher.js");
    const rumpfe = [];
    vi.stubGlobal("fetch", async (_u, o) => { rumpfe.push(JSON.parse(o.body)); return { ok: true, json: async () => ({}) }; });
    try {
      await S.stempelKorrektur("a1", TAG, "06:00", "10:00", "Grund mit Länge", undefined, { start: "15:00", ende: "19:00" });
      await S.stempelKorrektur("a1", TAG, "06:00", "10:00", "Grund mit Länge", undefined, null);
      await S.stempelKorrektur("a1", TAG, "06:00", "10:00", "Grund mit Länge");
    } finally { vi.unstubAllGlobals(); }
    expect(rumpfe[0].zweiterAbschnitt).toEqual({ start: "15:00", ende: "19:00" });
    expect(rumpfe[1]).toHaveProperty("zweiterAbschnitt", null);
    expect(rumpfe[2]).not.toHaveProperty("zweiterAbschnitt");
  });
});

describe("D-2 Sicht: die Schichtverantwortung sieht im Bereich den zweiten Abschnitt der Ist-Zeit (wie Beginn und Ende)", () => {
  it("bestandFuerRolle SV: zweiterAbschnitt bleibt, freier Grund nicht", async () => {
    const { bestandFuerRolle } = await import("../server/lib/rechte.mjs");
    const { branchenbestand, SITZUNGEN } = await import("./hilfen/branchenbetrieb.mjs");
    const g = branchenbestand();
    g.mandanten[0].erfassung = { [`a1|${TAG}`]: { start: "06:00", ende: "10:00", bestaetigt: true, grund: "frei",
      zweiterAbschnitt: { start: "15:00", ende: "19:00" } } };
    const e = bestandFuerRolle(g, SITZUNGEN.SV).mandanten[0].erfassung[`a1|${TAG}`];
    expect(e).toMatchObject({ start: "06:00", ende: "10:00", zweiterAbschnitt: { start: "15:00", ende: "19:00" } });
    expect(e.grund).toBeUndefined();
  });
});
