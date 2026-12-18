/* ==========================================================================
   WP-ZEIT, ZEIT-B Stufe 1, Schritt 3 — Fail-closed-Wächter in den Schreibwegen
   (docs/acc45/ZEIT-B-STUFE1-PLAN.md § 3.6, § 5 Schritt 3, § 10 N2/N3/N4; Review Schritt 2, A2)

   Geprüft, mit festen Erwartungen:
   - schreibwegPruefen (rein): Modell 1 ok; Modell 2 vollständig ok; vollständige Signatur mit zeitmodell 3 / "2" / null
     und Modell 2 mit Zone America/New_York → abgelehnt; N3 (Modell 2 ohne vollständige Signatur) NIE abgelehnt, auch
     nicht ab dem Stichtag; Rückfallregel (unbekanntes Modell ohne vollständige Signatur): ohne Stichtag und vor dem
     Stichtag nur Befund, ab dem Stichtag abgelehnt.
   - stempelLesenRueckfall: Kalendertage nach der Modell-1-Regel, Zone Berlin, nie aus startAm.
   - stichtagAusUmgebung: nur ein echter Kalendertag.
   - Handler (echter Server-Handler, feste Uhr): Ende, Korrektur, Antrag an einen Stempel mit unbekanntem Zeitmodell →
     409 ZEITMODELL_UNBEKANNT, Protokoll „abgewiesen“, Bestand unverändert (SHA-256); Selbstauskunft-Abgleich am Vortag;
     Rückfall: Altdatensatz mit einzelnem Kollisionsfeld → Ende wird als Modell 1 angehängt (kein 409).
   Prozesszonen: UTC, Europe/Berlin, Pacific/Kiritimati, America/Los_Angeles — Ergebnis überall gleich.

   zeit-ok: Alle Zeitpunkte sind feste ISO-Literale; die Uhr des Handlers ist mit vi.setSystemTime fest.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  schreibwegPruefen, stempelLesenRueckfall, stichtagAusUmgebung, kollisionsfelderVon, KOLLISIONSFELDER,
  ZEITMODELL_UNBEKANNT_CODE, BEFUND_KOLLISIONSFELD, BEFUND,
} from "../server/lib/zeitmodell.mjs";
import { stempelAbgleich } from "../server/lib/selbstauskunft.mjs";
import { korrekturAnhaengen } from "../server/lib/stempelintegritaet.mjs";
import { antragStellen } from "../server/lib/korrekturworkflow.mjs";

const ZONEN = ["UTC", "Europe/Berlin", "Pacific/Kiritimati", "America/Los_Angeles"];
const TZ_VORHER = process.env.TZ;
const SEIT_VORHER = process.env.CENTRIC_ZEITMODELL_SEIT;
const zurueck = (name, wert) => { if (wert === undefined) delete process.env[name]; else process.env[name] = wert; };
afterEach(() => { zurueck("TZ", TZ_VORHER); zurueck("CENTRIC_ZEITMODELL_SEIT", SEIT_VORHER); });

const SIG = { zeitmodell: 2, zeitzone: "Europe/Berlin", zeitzonenVersion: 1, startKalendertag: "2026-11-02",
  zeitStart: { quelle: "eingang", eingegangenAm: "2026-11-02T05:00:00.000Z" } };
const BASIS = { start: "06:00", startAm: "2026-11-02T05:00:00.000Z" };
const TAG = "2026-11-02";

describe("ZEIT-B Schritt 3: schreibwegPruefen (rein)", () => {
  for (const zone of ZONEN) {
    describe(`Prozesszone ${zone}`, () => {
      it("Modell 1 und Modell 2 vollständig: ok, Regel 1 bzw. 2", () => {
        process.env.TZ = zone;
        expect(schreibwegPruefen(BASIS, TAG, { stichtag: null })).toEqual({ ok: true, regel: 1, rueckfall: false, befunde: [] });
        expect(schreibwegPruefen({ ...BASIS, ...SIG }, TAG, { stichtag: null })).toEqual({ ok: true, regel: 2, rueckfall: false, befunde: [] });
      });
      it("vollständige Signatur mit unbekanntem Wert: abgelehnt, auch vor dem Stichtag", () => {
        process.env.TZ = zone;
        for (const wert of [3, "2", null, 1, 2.5, {}]) {
          const r = schreibwegPruefen({ ...BASIS, ...SIG, zeitmodell: wert }, TAG, { stichtag: "2027-01-01" });
          expect(r, String(JSON.stringify(wert))).toMatchObject({ ok: false, code: ZEITMODELL_UNBEKANNT_CODE, befunde: [BEFUND.ZEITMODELL_UNBEKANNT] });
        }
      });
      it("Modell 2 vollständig mit unerlaubter Zone: abgelehnt (ZONE_UNBEKANNT)", () => {
        process.env.TZ = zone;
        expect(schreibwegPruefen({ ...BASIS, ...SIG, zeitzone: "America/New_York" }, TAG, { stichtag: null }))
          .toMatchObject({ ok: false, code: ZEITMODELL_UNBEKANNT_CODE, befunde: [BEFUND.ZONE_UNBEKANNT] });
      });
      it("N3: Modell 2 ohne vollständige Signatur wird NIE abgelehnt, auch ab dem Stichtag nicht", () => {
        process.env.TZ = zone;
        const ohneStart = { ...BASIS, zeitmodell: 2, zeitzone: "America/New_York" };       // Zone wird gar nicht gelesen
        for (const st of [null, "2026-01-01", "2030-01-01"]) {
          expect(schreibwegPruefen(ohneStart, TAG, { stichtag: st }))
            .toEqual({ ok: true, regel: 1, rueckfall: false, befunde: [BEFUND.ZEITMODELL_SIGNATUR_UNVOLLSTAENDIG] });
        }
      });
      it("Rückfallregel: unbekanntes Modell ohne vollständige Signatur — ohne Stichtag und davor nur Befund, ab dem Stichtag abgelehnt", () => {
        process.env.TZ = zone;
        const kollision = { ...BASIS, zeitmodell: 3 };                                    // Signatur unvollständig
        expect(schreibwegPruefen(kollision, TAG, { stichtag: null }))
          .toEqual({ ok: true, regel: 1, rueckfall: true, befunde: [BEFUND_KOLLISIONSFELD] });
        expect(schreibwegPruefen(kollision, TAG, { stichtag: "2026-11-03" }).ok).toBe(true);        // Tag vor dem Stichtag
        expect(schreibwegPruefen(kollision, TAG, { stichtag: "2026-11-02" })).toMatchObject({ ok: false, code: ZEITMODELL_UNBEKANNT_CODE });  // gleicher Tag
        expect(schreibwegPruefen(kollision, TAG, { stichtag: "2026-10-01" }).ok).toBe(false);
        expect(schreibwegPruefen({ ...BASIS, zeitmodell: null }, TAG, { stichtag: null }).rueckfall).toBe(true);
        expect(schreibwegPruefen({ ...BASIS, zeitmodell: "2" }, TAG, { stichtag: null }).rueckfall).toBe(true);
      });
      it("kein Datensatz: Typfremdes ist unbekannt und wird nie still als Modell 1 durchgelassen, solange ein Stichtag gilt", () => {
        process.env.TZ = zone;
        for (const x of [null, "text", 5, []]) expect(schreibwegPruefen(x, TAG, { stichtag: "2026-01-01" }).ok, String(x)).toBe(false);
      });
    });
  }
  it("Stichtag aus der Umgebung: nur ein echter Kalendertag, sonst null (kein 2026-02-30, kein Leerraum-Müll)", () => {
    expect(stichtagAusUmgebung({})).toBeNull();
    expect(stichtagAusUmgebung({ CENTRIC_ZEITMODELL_SEIT: "2026-11-02" })).toBe("2026-11-02");
    expect(stichtagAusUmgebung({ CENTRIC_ZEITMODELL_SEIT: " 2026-11-02 " })).toBe("2026-11-02");
    for (const w of ["2026-02-30", "2026-13-01", "morgen", "", "2026-1-2"]) expect(stichtagAusUmgebung({ CENTRIC_ZEITMODELL_SEIT: w }), w).toBeNull();
  });
  it("Kollisionsfelder: Liste und Erkennung (eigene Felder, undefined zählt nicht)", () => {
    expect(KOLLISIONSFELDER).toEqual(["zeitmodell", "zeitzone", "zeitzonenVersion", "startKalendertag", "endeKalendertag", "zeitStart", "zeitEnde"]);
    expect(kollisionsfelderVon({ ...BASIS })).toEqual([]);
    expect(kollisionsfelderVon({ ...BASIS, zeitzone: "x", zeitEnde: undefined })).toEqual(["zeitzone"]);
    expect(kollisionsfelderVon(null)).toEqual([]);
  });
  it("Rückfall-Lesung: Modell-1-Regel (Beginn = Schlüsseltag, Ende = endeDatum ?? Schlüsseltag), nie aus startAm; null außerhalb des Rückfalls", () => {
    const kollision = { ...BASIS, zeitmodell: 3, ende: "05:00", endeAm: "2026-11-03T04:00:00.000Z", endeDatum: "2026-11-03", startKalendertag: "1999-01-01" };
    expect(stempelLesenRueckfall(kollision, TAG, { stichtag: null }))
      .toEqual({ zone: "Europe/Berlin", start: TAG, ende: "2026-11-03", befunde: [BEFUND_KOLLISIONSFELD] });
    /* Ende ohne endeDatum: gleicher Tag, auch wenn endeAm im UTC-Folgetag liegt. */
    expect(stempelLesenRueckfall({ ...BASIS, zeitmodell: 3, ende: "01:30", endeAm: "2026-11-03T00:30:00.000Z" }, TAG, { stichtag: null }).ende).toBe(TAG);
    expect(stempelLesenRueckfall({ ...BASIS, zeitmodell: 3 }, TAG, { stichtag: null }).ende).toBeNull();
    expect(stempelLesenRueckfall(kollision, TAG, { stichtag: "2026-01-01" })).toBeNull();                 // ab Stichtag: kein Rückfall
    expect(stempelLesenRueckfall({ ...BASIS, ...SIG, zeitmodell: 3 }, TAG, { stichtag: null })).toBeNull(); // vollständige Signatur
    expect(stempelLesenRueckfall({ ...BASIS, endeDatum: "2026-02-30", ende: "05:00" }, TAG, { stichtag: null })).toBeNull(); // unechter Tag
  });
});

describe("ZEIT-B Schritt 3: Bibliotheks-Schreibwege", () => {
  const person = { id: "a1", rolle: "mitarbeiter", status: "aktiv", bereich: "ALLE", vorname: "V", nachname: "N" };
  const m = (stempel) => ({ id: "m1", personen: [person], dienstarten: [], abweichungen: {}, erfassung: {}, einstempeln: { [`a1|${TAG}`]: stempel } });
  const WER = { personId: "l1", name: "L", rolle: "leitung" };
  const FEST = new Date("2026-11-03T08:00:00Z");
  it("korrekturAnhaengen: 409 mit Code, kein Mandant", () => {
    const e = { ...BASIS, ende: "14:00", endeAm: "2026-11-02T13:00:00.000Z", ...SIG, zeitmodell: 3 };
    const r = korrekturAnhaengen(m(e), { personId: "a1", datum: TAG, start: "06:00", ende: "14:05", grund: "Dienstbuch zeigt 14:05" }, WER, FEST, "k-1");
    expect(r).toMatchObject({ status: 409, code: ZEITMODELL_UNBEKANNT_CODE });
    expect("mandant" in r).toBe(false);
  });
  it("korrekturAnhaengen: ohne Kollision unverändertes Verhalten (Modell 1 und Modell 2 vollständig kommen durch)", () => {
    for (const e of [{ ...BASIS, ende: "14:00", endeAm: "2026-11-02T13:00:00.000Z" }, { ...BASIS, ...SIG, ende: "14:00", endeAm: "2026-11-02T13:00:00.000Z" }]) {
      const r = korrekturAnhaengen(m(e), { personId: "a1", datum: TAG, start: "06:00", ende: "14:05", grund: "Dienstbuch zeigt 14:05" }, WER, FEST, "k-1");
      expect("status" in r, JSON.stringify(r).slice(0, 120)).toBe(false);
    }
  });
  it("antragStellen: 409 mit Code und art", () => {
    const e = { ...BASIS, ende: "14:00", endeAm: "2026-11-02T13:00:00.000Z", ...SIG, zeitzone: "America/New_York" };
    const r = antragStellen(m(e), { personId: "a1", name: "V N", rolle: "mitarbeiter" },
      { datum: TAG, start: "06:00", ende: "14:20", grund: "Übergabe dauerte länger" }, FEST, "ka-1", "2026-11-03");
    expect(r).toMatchObject({ status: 409, code: ZEITMODELL_UNBEKANNT_CODE, art: ZEITMODELL_UNBEKANNT_CODE });
  });
  it("stempelAbgleich: ein Vortag mit unbekanntem Zeitmodell lässt sich nicht beurteilen (fail-closed)", () => {
    const vor = { ...BASIS, ...SIG, zeitmodell: 3 };
    const mm = { einstempeln: { "a1|2026-11-01": vor } };
    expect(stempelAbgleich(mm, "a1", TAG)).toMatchObject({ ok: false, art: ZEITMODELL_UNBEKANNT_CODE });
    const ok = { einstempeln: { "a1|2026-11-01": { ...BASIS, ...SIG, ende: "05:00", endeAm: "2026-11-02T04:00:00Z" } } };
    expect(stempelAbgleich(ok, "a1", TAG).ok).toBe(true);          // Modell 2 ohne Folgetag-Ende reicht nicht hinein
  });
});

/* ---- Handler ------------------------------------------------------------------------------------------------------- */
const WIRT = "127.0.0.1:3000";
let wurzel, laden, daten, sitzungAnlegen, B;
let nr = 0;
const anfrage = async (pfad, { rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.8.${Math.floor(nr / 250) % 250}.${nr % 250}`, "content-type": "application/json" };
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: "POST", headers: kopf, body: JSON.stringify(rumpf || {}) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
};
const person = (id, rolle = "mitarbeiter") => ({ id, vorname: "V", nachname: id, rolle, bereich: "e1", personalnummer: `P-${id}`,
  eintritt: "2020-01-01", wochenstunden: 20, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const ROLLE = { l1: "leitung" };
let raumNr = 0;
async function raumMit(einstempeln) {
  raumNr += 1;
  const raum = `zmschreib${raumNr}`;
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [{ id: "m1", name: "Haus", bundesland: "BY",
    einheiten: [{ id: "e1", name: "WB 1" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
    personen: ["a1", "l1"].map((id) => person(id, ROLLE[id])), abweichungen: { "a1|2026-11-02": "F" }, abwesenheiten: [],
    erfassung: {}, einstempeln }] }, { durch: "Pruefung" });
  return raum;
}
const token = async (raum, id) => (await sitzungAnlegen({ bestand: raum, name: id, rolle: ROLLE[id] || "mitarbeiter",
  person: id, betrieb: 0, mandantId: "m1", einheit: null }, 24 * 60 * 60 * 1000)).token;
const mandant = async (raum) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
const sha = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
const zeitAuf = (iso) => vi.setSystemTime(new Date(iso));

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-zeit-b-schreibwege-"));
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
  if (wurzel) { await rm(wurzel, { recursive: true, force: true }); await rm(`${wurzel}-zustand`, { recursive: true, force: true }); }
});

describe("ZEIT-B Schritt 3: Handler (echter Server-Handler, feste Uhr)", () => {
  for (const zone of ZONEN) {
    describe(`Prozesszone ${zone}`, () => {
      it("Ende, Korrektur und Antrag an einen Stempel mit unbekanntem Zeitmodell: 409, Bestand unverändert", async () => {
        process.env.TZ = zone;
        delete process.env.CENTRIC_ZEITMODELL_SEIT;
        const fremd = { ...BASIS, ...SIG, zeitmodell: 3 };
        const raum = await raumMit({ [`a1|${TAG}`]: fremd });
        const vorher = sha((await mandant(raum)).einstempeln);
        zeitAuf("2026-11-02T13:07:00Z");
        const a = await anfrage("/api/stempeln", { rumpf: { art: "ende" }, token: await token(raum, "a1") });
        expect(a).toMatchObject({ status: 409, code: ZEITMODELL_UNBEKANNT_CODE });
        zeitAuf("2026-11-03T08:00:00Z");
        const k = await anfrage("/api/stempel-korrektur", { rumpf: { personId: "a1", datum: TAG, start: "06:00", ende: "14:05", grund: "Laut Dienstbuch (Schritt 3)" },
          token: await token(raum, "l1") });
        expect(k).toMatchObject({ status: 409, code: ZEITMODELL_UNBEKANNT_CODE });
        const an = await anfrage("/api/korrektur-antrag", { rumpf: { datum: TAG, start: "05:55", ende: "14:20", grund: "Übergabe dauerte länger (Schritt 3)" },
          token: await token(raum, "a1") });
        expect(an.status).toBe(409);
        expect((await mandant(raum)).einstempeln).toEqual({ [`a1|${TAG}`]: fremd });
        expect(sha((await mandant(raum)).einstempeln)).toBe(vorher);
      });
      it("Modell 2 vollständig mit Zone America/New_York: Ende abgelehnt, Bestand unverändert", async () => {
        process.env.TZ = zone;
        const fremd = { ...BASIS, ...SIG, zeitzone: "America/New_York" };
        const raum = await raumMit({ [`a1|${TAG}`]: fremd });
        zeitAuf("2026-11-02T13:07:00Z");
        const a = await anfrage("/api/stempeln", { rumpf: { art: "ende" }, token: await token(raum, "a1") });
        expect(a).toMatchObject({ status: 409, code: ZEITMODELL_UNBEKANNT_CODE });
        expect((await mandant(raum)).einstempeln).toEqual({ [`a1|${TAG}`]: fremd });
      });
      it("Rückfallregel: Altdatensatz mit einzelnem Kollisionsfeld — Ende wird als Modell 1 angehängt (kein 409), Feld bleibt unberührt", async () => {
        process.env.TZ = zone;
        delete process.env.CENTRIC_ZEITMODELL_SEIT;
        const alt = { ...BASIS, zeitmodell: 3 };                                         // Altbestand mit zufälligem Feld
        const raum = await raumMit({ [`a1|${TAG}`]: alt });
        zeitAuf("2026-11-02T13:07:00Z");
        const a = await anfrage("/api/stempeln", { rumpf: { art: "ende" }, token: await token(raum, "a1") });
        expect(a.status).toBe(200);
        const e = (await mandant(raum)).einstempeln[`a1|${TAG}`];
        expect(e).toMatchObject({ start: "06:00", ende: "14:07", zeitmodell: 3 });
        expect(e.endeAm).toBe("2026-11-02T13:07:00.000Z");
        expect("endeKalendertag" in e).toBe(false);                                      // nie ein Modell-2-Feld nachgetragen (R-S1)
      });
      it("Stichtag: ab dem Stichtag wird derselbe Altdatensatz abgelehnt, davor angenommen", async () => {
        process.env.TZ = zone;
        const alt = { ...BASIS, zeitmodell: 3 };
        process.env.CENTRIC_ZEITMODELL_SEIT = "2026-11-02";
        const r1 = await raumMit({ [`a1|${TAG}`]: alt });
        zeitAuf("2026-11-02T13:07:00Z");
        expect(await anfrage("/api/stempeln", { rumpf: { art: "ende" }, token: await token(r1, "a1") })).toMatchObject({ status: 409, code: ZEITMODELL_UNBEKANNT_CODE });
        expect((await mandant(r1)).einstempeln).toEqual({ [`a1|${TAG}`]: alt });
        process.env.CENTRIC_ZEITMODELL_SEIT = "2026-11-03";
        const r2 = await raumMit({ [`a1|${TAG}`]: alt });
        expect((await anfrage("/api/stempeln", { rumpf: { art: "ende" }, token: await token(r2, "a1") })).status).toBe(200);
      });
    });
  }
});
