/* ==========================================================================
   WP-ZEIT, ZEIT-B Stufe 1, Schritt 4 — Schreiber hinter dem Schalter CENTRIC_ZEITMODELL
   (docs/acc45/ZEIT-B-STUFE1-PLAN.md § 2.1, § 2.2, § 5 Schritt 4)

   Geprüft, mit festen Erwartungen:
   - Schalter: nur genau "2" schaltet Modell 2 für neue Beginne; unset, "1", "true", " 2", "2 " bleiben bei Modell 1.
   - zeitmodellFelder (rein): Felder und Kalendertage aus dem Zeitpunkt von startAm/endeAm (T-MN-1/2: Mitternacht Berlin;
     T-DST-F1/F2/H1/H2: Umstellungsnächte); R-S2 Ende folgt Beginn (Schalter AUS bleibt Modell 2, Schalter AN an
     Modell-1-Beginn bleibt Modell 1, T-LEG-3); Ende ohne Beginn bleibt Modell 1 (D7); fremder Zonenverlauf → keine Felder.
   - quelle je Zweig von stempelEreignis (Plan § 2.1): eingang, eingang_ersatz (zwei Wege), geraet_ungeprueft,
     geraet_berichtigt, geraet; aufBeginnBegrenzt.
   - Handler (echter Server-Handler, feste Uhr): T-INV-7 Parallelrechnung — derselbe Ablauf mit AUS und AN ergibt nach
     Abzug der neuen Felder bitgleiche Stempel, Erfassungen und Abschlussstruktur; T-ABS-1 geschlossener Monat (409,
     istAbdruck unverändert); T-IDEM-1 Wiederholung ohne Zusatzfeld; PUT gleiche Kopie ok, geändertes Feld 403;
     Sicht (Betriebsrat sieht fremde Zeitfelder nicht); I1/I5 (Kalendertage = betriebstag von startAm/endeAm,
     eingegangenAm ≥ startAm).
   Prozesszonen: UTC, Europe/Berlin, Pacific/Kiritimati, America/Los_Angeles — Ergebnis überall gleich.

   zeit-ok: Alle Zeitpunkte sind feste ISO-Literale; die Uhr des Handlers ist mit vi.setSystemTime fest.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { zeitmodellFelder, zeitmodellVon, signaturVollstaendig, stempelLesen, ZEITQUELLEN } from "../server/lib/zeitmodell.mjs";
import { stempelEreignis, UHR_TOLERANZ_MS } from "../server/lib/zeiterfassung.mjs";
import { zeitmodellZwei } from "../server/lib/schalter.mjs";
import { istAbdruck } from "../server/lib/monatsabschluss.mjs";
import { betriebstag } from "../server/lib/betriebszeit.mjs";

const ZONEN = ["UTC", "Europe/Berlin", "Pacific/Kiritimati", "America/Los_Angeles"];
const TZ_VORHER = process.env.TZ;
const SCHALTER_VORHER = process.env.CENTRIC_ZEITMODELL;
const zurueck = (name, wert) => { if (wert === undefined) delete process.env[name]; else process.env[name] = wert; };
afterEach(() => { zurueck("TZ", TZ_VORHER); zurueck("CENTRIC_ZEITMODELL", SCHALTER_VORHER); });

const D = (iso) => new Date(iso);
const ON = { quelle: "eingang", info: null };
const MODELL2_FELDER = ["zeitmodell", "zeitzone", "zeitzonenVersion", "startKalendertag", "endeKalendertag", "zeitStart", "zeitEnde"];
const ohneModell2 = (e) => Object.fromEntries(Object.entries(e).filter(([k]) => !MODELL2_FELDER.includes(k)));

describe("ZEIT-B Schritt 4: Schalter", () => {
  it("nur genau 2 schaltet Modell 2; alles andere bleibt Modell 1", () => {
    for (const [wert, soll] of [[undefined, false], ["", false], ["1", false], ["true", false], [" 2", false], ["2 ", false], ["02", false], ["3", false], ["2", true]]) {
      if (wert === undefined) delete process.env.CENTRIC_ZEITMODELL; else process.env.CENTRIC_ZEITMODELL = wert;
      expect(zeitmodellZwei(), String(wert)).toBe(soll);
    }
  });
});

describe("ZEIT-B Schritt 4: zeitmodellFelder (rein)", () => {
  const m = { id: "m1" };
  const beginn = (iso, extra = {}) => zeitmodellFelder({ m, alt: {}, art: "start", schalter: true, jetzt: D(iso), eingang: D(iso), ereignis: ON, ...extra });
  for (const zone of ZONEN) {
    describe(`Prozesszone ${zone}`, () => {
      it("Beginn bei Schalter AN: vollständige Signatur, Kalendertag = Berliner Tag von startAm; AUS: keine Felder", () => {
        process.env.TZ = zone;
        expect(beginn("2026-11-02T05:00:00.000Z")).toEqual({ ok: true, felder: {
          zeitmodell: 2, zeitzone: "Europe/Berlin", zeitzonenVersion: 1, startKalendertag: "2026-11-02",
          zeitStart: { quelle: "eingang", eingegangenAm: "2026-11-02T05:00:00.000Z" } } });
        expect(beginn("2026-11-02T05:00:00.000Z", { schalter: false })).toEqual({ ok: true, felder: {} });
        expect(signaturVollstaendig(beginn("2026-11-02T05:00:00.000Z").felder)).toBe(true);
      });
      it("T-MN-1/2: Mitternacht Berlin — UTC-Tag und Berliner Tag weichen ab", () => {
        process.env.TZ = zone;
        expect(beginn("2026-11-01T22:59:59.000Z").felder.startKalendertag).toBe("2026-11-01");   // 23:59:59 MEZ
        expect(beginn("2026-11-01T23:00:00.000Z").felder.startKalendertag).toBe("2026-11-02");   // 00:00:00 MEZ
        expect(beginn("2026-11-01T23:30:00.000Z").felder.startKalendertag).toBe("2026-11-02");   // UTC-Tag 1.11., Berliner Tag 2.11.
        expect(beginn("2026-06-30T22:00:00.000Z").felder.startKalendertag).toBe("2026-07-01");   // MESZ: 00:00 Berlin
      });
      it("T-DST: Umstellungsnächte, Jahres- und Monatswechsel", () => {
        process.env.TZ = zone;
        expect(beginn("2026-03-29T00:59:59.000Z").felder.startKalendertag).toBe("2026-03-29");   // 01:59:59 MEZ
        expect(beginn("2026-03-29T01:00:00.000Z").felder.startKalendertag).toBe("2026-03-29");   // 03:00 MESZ
        expect(beginn("2026-10-24T22:00:00.000Z").felder.startKalendertag).toBe("2026-10-25");   // 00:00 MESZ
        expect(beginn("2026-10-25T00:30:00.000Z").felder.startKalendertag).toBe("2026-10-25");   // 02:30 MESZ (erste)
        expect(beginn("2026-10-25T01:30:00.000Z").felder.startKalendertag).toBe("2026-10-25");   // 02:30 MEZ (zweite)
        expect(beginn("2026-12-31T22:59:59.000Z").felder.startKalendertag).toBe("2026-12-31");
        expect(beginn("2026-12-31T23:00:00.000Z").felder.startKalendertag).toBe("2027-01-01");   // Jahreswechsel
        expect(beginn("2026-10-31T23:00:00.000Z").felder.startKalendertag).toBe("2026-11-01");   // Monatswechsel (MEZ: 31.10. 23:00Z)
      });
      it("Ende an Modell-2-Beginn: endeKalendertag = D+1 über Mitternacht, gleicher Tag sonst; Beginn bleibt unberührt", () => {
        process.env.TZ = zone;
        const alt = { start: "22:00", startAm: "2026-11-01T21:00:00.000Z", ...beginn("2026-11-01T21:00:00.000Z").felder };
        const e = zeitmodellFelder({ m, alt, art: "ende", schalter: false, jetzt: D("2026-11-02T05:03:00.000Z"), eingang: D("2026-11-02T05:03:00.000Z"), ereignis: ON });
        expect(e).toEqual({ ok: true, felder: { endeKalendertag: "2026-11-02", zeitEnde: { quelle: "eingang", eingegangenAm: "2026-11-02T05:03:00.000Z" } } });
        const gleichTag = zeitmodellFelder({ m, alt, art: "ende", schalter: true, jetzt: D("2026-11-01T22:30:00.000Z"), eingang: D("2026-11-01T22:30:00.000Z"), ereignis: ON });
        expect(gleichTag.felder.endeKalendertag).toBe("2026-11-01");                             // 23:30 MEZ, noch am Schichttag
      });
      it("R-S2/T-LEG-3: Modell-1-Beginn bleibt bei Schalter AN Modell 1; Ende ohne Beginn bleibt Modell 1 (D7)", () => {
        process.env.TZ = zone;
        const alt1 = { start: "06:00", startAm: "2026-11-02T05:00:00.000Z" };
        expect(zeitmodellFelder({ m, alt: alt1, art: "ende", schalter: true, jetzt: D("2026-11-02T13:00:00.000Z"), eingang: D("2026-11-02T13:00:00.000Z"), ereignis: ON }))
          .toEqual({ ok: true, felder: {} });
        expect(zeitmodellFelder({ m, alt: {}, art: "ende", schalter: true, jetzt: D("2026-11-02T13:00:00.000Z"), eingang: D("2026-11-02T13:00:00.000Z"), ereignis: ON }))
          .toEqual({ ok: true, felder: {} });
        /* vagabundierende Felder ohne vollständige Signatur zählen nicht als Modell-2-Beginn (R-S2, N2/N3) */
        const vag = { ...alt1, zeitmodell: 2, zeitzone: "Europe/Berlin" };
        expect(zeitmodellFelder({ m, alt: vag, art: "ende", schalter: true, jetzt: D("2026-11-02T13:00:00.000Z"), eingang: D("2026-11-02T13:00:00.000Z"), ereignis: ON }).felder).toEqual({});
      });
      it("fremder Zonenverlauf (Daten eines späteren Bildes): Beginn wird nicht geschrieben (fail-closed)", () => {
        process.env.TZ = zone;
        const r = zeitmodellFelder({ m: { id: "m1", zeitzonenVerlauf: [{ version: 2 }] }, alt: {}, art: "start", schalter: true, jetzt: D("2026-11-02T05:00:00.000Z"), eingang: D("2026-11-02T05:00:00.000Z"), ereignis: ON });
        expect(r).toMatchObject({ ok: false, code: "ZEITMODELL_UNBEKANNT" });
      });
    });
  }
  it("kaputte Zeitpunkte sind ein Programmierfehler, kein stilles Modell 1", () => {
    expect(() => zeitmodellFelder({ m, alt: {}, art: "start", schalter: true, jetzt: new Date(NaN), eingang: D("2026-11-02T05:00:00Z"), ereignis: ON })).toThrow(RangeError);
  });
});

describe("ZEIT-B Schritt 4: quelle je Zweig von stempelEreignis", () => {
  const EIN = D("2026-11-04T05:00:00.000Z");
  const e = (rumpf) => stempelEreignis({ offline: true, ...rumpf }, EIN);
  const T = (ms) => new Date(EIN.getTime() + ms).toISOString();
  it("alle Zweige (Plan § 2.1) und der Eingang als Rückfall", () => {
    expect(stempelEreignis({}, EIN).quelle).toBe("eingang");                                               // online
    expect(e({}).quelle).toBe("eingang_ersatz");                                                           // erfasstAm unlesbar
    expect(e({ erfasstAm: T(-600000) }).quelle).toBe("geraet_ungeprueft");                                 // gesendetAm fehlt
    expect(e({ erfasstAm: T(3000000), gesendetAm: T(3600000) }).quelle).toBe("geraet_berichtigt");         // Gerät 1 h vor
    expect(e({ erfasstAm: T(-600000), gesendetAm: T(-3600000) }).quelle).toBe("eingang_ersatz");           // Gerät 1 h hinten: berichtigt läge nach dem Eingang
    expect(e({ erfasstAm: T(-600000), gesendetAm: T(-1000) }).quelle).toBe("geraet");                      // innerhalb Toleranz
    expect(e({ erfasstAm: T(UHR_TOLERANZ_MS + 1000 - 600000), gesendetAm: T(UHR_TOLERANZ_MS + 1000) }).quelle).toBe("geraet_berichtigt");
    expect(e({ erfasstAm: T(UHR_TOLERANZ_MS - 1000 - 600000), gesendetAm: T(UHR_TOLERANZ_MS - 1000) }).quelle).toBe("geraet");
    expect(e({ erfasstAm: T(3600000), gesendetAm: T(-1000) }).quelle).toBe("eingang_ersatz");              // Zukunft → Eingang
    expect(e({ erfasstAm: T(60000), gesendetAm: T(-1000) }).quelle).toBe("eingang_ersatz");                // geklemmt auf den Eingang
    for (const r of [{}, { erfasstAm: T(-600000) }, { erfasstAm: T(-600000), gesendetAm: T(-1000) }]) expect(ZEITQUELLEN).toContain(e(r).quelle);
  });
  it("info und Zeitpunkt sind von der Zusatzangabe unberührt; zeitX kopiert geraetAm/gesendetAm/versatzMs", () => {
    const ev = e({ erfasstAm: T(-600000), gesendetAm: T(-1000), clientEventId: "00000001-0000-4000-8000-000000000001" });
    expect(Object.keys(ev.info).sort()).toEqual(["eingangAm", "geraetAm", "gesendetAm", "offline", "versatzMs", "zeitAm"]);
    const f = zeitmodellFelder({ m: {}, alt: {}, art: "start", schalter: true, jetzt: ev.zeitpunkt, eingang: EIN, ereignis: ev });
    expect(f.felder.zeitStart).toEqual({ quelle: "geraet", eingegangenAm: EIN.toISOString(), geraetAm: ev.info.geraetAm, gesendetAm: ev.info.gesendetAm, versatzMs: ev.info.versatzMs });
    expect(f.felder.zeitStart.eingegangenAm >= f.felder.startKalendertag).toBe(true);
  });
  it("aufBeginnBegrenzt steht nur am Ende und nur bei Begrenzung", () => {
    const alt = { start: "07:00", startAm: "2026-11-04T06:00:00.000Z", ...zeitmodellFelder({ m: {}, alt: {}, art: "start", schalter: true, jetzt: D("2026-11-04T06:00:00.000Z"), eingang: D("2026-11-04T06:00:00.000Z"), ereignis: ON }).felder };
    const mit = zeitmodellFelder({ m: {}, alt, art: "ende", schalter: false, jetzt: D("2026-11-04T06:00:00.000Z"), eingang: D("2026-11-04T06:10:00.000Z"), ereignis: ON, begrenzt: true });
    expect(mit.felder.zeitEnde).toEqual({ quelle: "eingang", eingegangenAm: "2026-11-04T06:10:00.000Z", aufBeginnBegrenzt: true });
    const ohne = zeitmodellFelder({ m: {}, alt, art: "ende", schalter: false, jetzt: D("2026-11-04T06:10:00.000Z"), eingang: D("2026-11-04T06:10:00.000Z"), ereignis: ON });
    expect("aufBeginnBegrenzt" in ohne.felder.zeitEnde).toBe(false);
    expect("aufBeginnBegrenzt" in zeitmodellFelder({ m: {}, alt: {}, art: "start", schalter: true, jetzt: D("2026-11-04T06:00:00.000Z"), eingang: D("2026-11-04T06:00:00.000Z"), ereignis: ON, begrenzt: true }).felder.zeitStart).toBe(false);
  });
});

/* ---- Handler ------------------------------------------------------------------------------------------------------- */
const WIRT = "127.0.0.1:3000";
let wurzel, laden, daten, sitzungAnlegen, B;
let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.7.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf, ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
};
const person = (id, rolle = "mitarbeiter") => ({ id, vorname: "V", nachname: id, rolle, bereich: "e1", personalnummer: `P-${id}`,
  eintritt: "2020-01-01", wochenstunden: 20, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const ROLLE = { l1: "leitung", b1: "betriebsrat" };
async function raumAnlegen(raum, ids, abweichungen = {}) {
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [{ id: "m1", name: "Haus", bundesland: "BY",
    einheiten: [{ id: "e1", name: "WB 1" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }, { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 }],
    personen: [...ids, "l1", "b1"].map((id) => person(id, ROLLE[id])), abweichungen, abwesenheiten: [], erfassung: {}, einstempeln: {} }] },
  { durch: "Pruefung" });
}
const sitzung = async (raum, id) => (await sitzungAnlegen({ bestand: raum, name: id, rolle: ROLLE[id] || "mitarbeiter",
  person: id, betrieb: 0, mandantId: "m1", einheit: null }, 24 * 60 * 60 * 1000)).token;
const zeitAuf = (iso) => vi.setSystemTime(new Date(iso));
const mandant = async (raum) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
const ID = (n) => `${String(n).padStart(8, "0")}-0000-4000-8000-${String(n).padStart(12, "0")}`;

const ABLAEUFE = {
  async tagdienst(raum, a) {
    await raumAnlegen(raum, ["a1"], { "a1|2026-11-02": "F" });
    zeitAuf("2026-11-02T04:55:00Z"); await a("a1", "/api/stempeln", { art: "start" });
    zeitAuf("2026-11-02T13:07:00Z"); await a("a1", "/api/stempeln", { art: "ende", pause: 30 });
  },
  async nacht(raum, a) {
    await raumAnlegen(raum, ["a1"], { "a1|2026-11-01": "N" });
    zeitAuf("2026-11-01T20:58:00Z"); await a("a1", "/api/stempeln", { art: "start", datum: "2026-11-01" });
    zeitAuf("2026-11-02T05:03:00Z"); await a("a1", "/api/stempeln", { art: "ende", datum: "2026-11-02" });
  },
  async mitternacht(raum, a) {
    await raumAnlegen(raum, ["a1", "a2"]);
    zeitAuf("2026-11-01T22:59:30Z"); await a("a1", "/api/stempeln", { art: "start" });                    // 23:59:30 MEZ: Schichttag 1.11.
    zeitAuf("2026-11-01T23:00:30Z"); await a("a2", "/api/stempeln", { art: "start" });                    // 00:00:30 MEZ: Schichttag 2.11.
    zeitAuf("2026-11-02T07:00:00Z"); await a("a1", "/api/stempeln", { art: "ende" }); await a("a2", "/api/stempeln", { art: "ende" });
  },
  async grenze20h(raum, a) {
    await raumAnlegen(raum, ["a1", "a2"]);
    zeitAuf("2026-11-01T10:00:00Z"); await a("a1", "/api/stempeln", { art: "start" });
    zeitAuf("2026-11-01T05:00:00Z"); await a("a2", "/api/stempeln", { art: "start" });
    zeitAuf("2026-11-02T05:30:00Z"); await a("a1", "/api/stempeln", { art: "ende" });                     // 19,5 h → angehängt
    zeitAuf("2026-11-02T04:00:00Z"); await a("a2", "/api/stempeln", { art: "ende" });                     // 23 h → B6.3 Konflikt, Ende ohne Beginn
  },
  async f1(raum, a) {
    await raumAnlegen(raum, ["a1"], { "a1|2026-11-01": "N" });
    zeitAuf("2026-11-02T05:05:00Z"); await a("a1", "/api/stempeln", { art: "ende" });
  },
  async offline(raum, a) {
    await raumAnlegen(raum, ["o1", "o2", "o3", "o4", "o5", "o6"]);
    zeitAuf("2026-11-04T05:00:00Z");
    await a("o1", "/api/stempeln", { art: "start", offline: true, clientEventId: ID(1), erfasstAm: "2026-11-04T04:10:00.000Z", gesendetAm: "2026-11-04T04:59:00.000Z" });
    await a("o2", "/api/stempeln", { art: "start", offline: true, clientEventId: ID(2), erfasstAm: "2026-11-04T04:10:00.000Z", gesendetAm: "2026-11-04T04:40:00.000Z" });
    await a("o3", "/api/stempeln", { art: "start", offline: true, clientEventId: ID(3), erfasstAm: "2026-11-04T05:20:00.000Z", gesendetAm: "2026-11-04T04:59:30.000Z" });
    await a("o4", "/api/stempeln", { art: "start", offline: true, clientEventId: ID(4), erfasstAm: "2026-11-04T04:20:00.000Z" });
    await a("o5", "/api/stempeln", { art: "start", offline: true, clientEventId: ID(5), erfasstAm: "2026-11-01T05:00:00.000Z", gesendetAm: "2026-11-04T04:59:30.000Z" });
    zeitAuf("2026-11-04T06:00:00Z"); await a("o6", "/api/stempeln", { art: "start", clientEventId: ID(6) });
    zeitAuf("2026-11-04T06:10:00Z");
    await a("o6", "/api/stempeln", { art: "ende", offline: true, clientEventId: ID(7), erfasstAm: "2026-11-04T05:58:00.000Z", gesendetAm: "2026-11-04T06:10:00.000Z" });
    zeitAuf("2026-11-04T13:00:00Z");
    await a("o1", "/api/stempeln", { art: "ende", clientEventId: ID(8) });
    await a("o2", "/api/stempeln", { art: "ende", offline: true, clientEventId: ID(9), erfasstAm: "2026-11-04T12:40:00.000Z", gesendetAm: "2026-11-04T12:59:00.000Z" });
  },
  async fruehjahr(raum, a) {
    await raumAnlegen(raum, ["a1"], { "a1|2026-03-28": "N" });
    zeitAuf("2026-03-28T21:00:00Z"); await a("a1", "/api/stempeln", { art: "start" });
    zeitAuf("2026-03-29T04:00:00Z"); await a("a1", "/api/stempeln", { art: "ende" });
  },
  async herbst(raum, a) {
    await raumAnlegen(raum, ["a1"], { "a1|2026-10-24": "N" });
    zeitAuf("2026-10-24T20:00:00Z"); await a("a1", "/api/stempeln", { art: "start" });
    zeitAuf("2026-10-25T05:00:00Z"); await a("a1", "/api/stempeln", { art: "ende" });
  },
  async jahreswechsel(raum, a) {
    await raumAnlegen(raum, ["a1"], { "a1|2026-12-31": "N" });
    zeitAuf("2026-12-31T21:00:00Z"); await a("a1", "/api/stempeln", { art: "start" });
    zeitAuf("2027-01-01T05:00:00Z"); await a("a1", "/api/stempeln", { art: "ende" });
  },
  async wiederholung(raum, a) {
    await raumAnlegen(raum, ["w1"]);
    zeitAuf("2026-11-05T07:00:00Z"); await a("w1", "/api/stempeln", { art: "start", clientEventId: ID(30) });
    zeitAuf("2026-11-05T07:00:20Z"); await a("w1", "/api/stempeln", { art: "start", clientEventId: ID(30) });
    zeitAuf("2026-11-05T15:00:00Z"); await a("w1", "/api/stempeln", { art: "ende", clientEventId: ID(31) });
    zeitAuf("2026-11-05T15:00:30Z"); await a("w1", "/api/stempeln", { art: "ende", clientEventId: ID(31) });
  },
};

async function ablauf(name, praefix, schalter) {
  const raum = `${praefix}-${name}`;
  if (schalter === undefined) delete process.env.CENTRIC_ZEITMODELL; else process.env.CENTRIC_ZEITMODELL = schalter;
  const antworten = [];
  const a = async (wer, pfad, rumpf) => {
    const r = await anfrage(pfad, { token: await sitzung(raum, wer), rumpf });
    antworten.push({ pfad: pfad.slice(5), status: r.status, code: r.code || null, wiederholt: r.wiederholt === true,
      eintragSchluessel: r.eintrag ? Object.keys(r.eintrag).sort() : null });
    return r;
  };
  await ABLAEUFE[name](raum, a);
  return { raum, antworten, m: await mandant(raum) };
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-zeit-b-schreiber-"));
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

describe("ZEIT-B Schritt 4: Handler — Parallelrechnung AUS gegen AN (T-INV-7)", () => {
  for (const zone of ZONEN) {
    for (const name of Object.keys(ABLAEUFE)) {
      it(`${zone}: ${name} — Modell-1-Felder bitgleich, Erfassung und Antworten gleich, neue Felder nach I1/I2/I5`, async () => {
        process.env.TZ = zone;
        const aus = await ablauf(name, `s4aus-${zone.replace(/\W/g, "")}`, undefined);
        const an = await ablauf(name, `s4an-${zone.replace(/\W/g, "")}`, "2");
        /* gleiche Antwortcodes und Wiederholungsverhalten; die Antwort eines Erfolgs trägt bei AN die neuen Schlüssel zusätzlich */
        expect(an.antworten.map((x) => [x.pfad, x.status, x.code, x.wiederholt])).toEqual(aus.antworten.map((x) => [x.pfad, x.status, x.code, x.wiederholt]));
        /* Modell-1-Felder bitgleich: alles außer den neuen Feldern */
        const stripped = Object.fromEntries(Object.entries(an.m.einstempeln).map(([k, e]) => [k, ohneModell2(e)]));
        expect(stripped).toEqual(aus.m.einstempeln);
        expect(an.m.erfassung).toEqual(aus.m.erfassung);
        expect(an.m.monatsabschluss || {}).toEqual(aus.m.monatsabschluss || {});
        /* AUS schreibt nie ein neues Feld */
        for (const e of Object.values(aus.m.einstempeln)) for (const f of MODELL2_FELDER) expect(f in e).toBe(false);
        /* AN: neue Felder nach den Invarianten */
        for (const [k, e] of Object.entries(an.m.einstempeln)) {
          const tag = k.split("|")[1];
          if (e.start && e.zeitmodell !== undefined) {
            expect(zeitmodellVon(e)).toBe(2);
            expect(signaturVollstaendig(e)).toBe(true);
            expect(e.zeitzone).toBe("Europe/Berlin");
            expect(e.zeitzonenVersion).toBe(1);
            if (e.startAm) expect(e.startKalendertag).toBe(betriebstag(new Date(e.startAm)));          // I1
            expect(e.zeitStart.eingegangenAm >= (e.startAm || "")).toBe(true);                          // I5
            if (e.ende) {
              expect(e.endeKalendertag).toBe(betriebstag(new Date(e.endeAm)));
              expect(e.zeitEnde.eingegangenAm >= e.endeAm).toBe(true);
              expect(e.endeKalendertag).toBe(e.endeDatum ?? tag);                                       // I2: deckt sich mit dem bisherigen endeDatum
            }
            const l = stempelLesen(e, tag);
            expect(l.lesbar).toBe(true);
            expect(l.regel).toBe(2);
            expect(l.befunde).toEqual([]);                                                              // keine gemischten Datensätze
          } else {
            /* Modell-1-Datensatz bei AN: Ende ohne Beginn (START_FEHLT) bleibt Modell 1 (D7) */
            for (const f of MODELL2_FELDER) expect(f in e, `${k} ${f}`).toBe(false);
          }
        }
      });
    }
  }
});

describe("ZEIT-B Schritt 4: Handler — Einzelfälle", () => {
  it("R-S2: Beginn unter AN, Ende nach Abschalten (AUS) bleibt Modell 2; Beginn unter AUS, Ende unter AN bleibt Modell 1 (T-LEG-3)", async () => {
    process.env.TZ = "Europe/Berlin";
    await raumAnlegen("rs2", ["a1", "a2"]);
    process.env.CENTRIC_ZEITMODELL = "2";
    zeitAuf("2026-11-02T05:00:00Z"); await anfrage("/api/stempeln", { token: await sitzung("rs2", "a1"), rumpf: { art: "start" } });
    delete process.env.CENTRIC_ZEITMODELL;
    await anfrage("/api/stempeln", { token: await sitzung("rs2", "a2"), rumpf: { art: "start" } });
    zeitAuf("2026-11-02T13:00:00Z");
    delete process.env.CENTRIC_ZEITMODELL;
    expect((await anfrage("/api/stempeln", { token: await sitzung("rs2", "a1"), rumpf: { art: "ende" } })).status).toBe(200);
    process.env.CENTRIC_ZEITMODELL = "2";
    expect((await anfrage("/api/stempeln", { token: await sitzung("rs2", "a2"), rumpf: { art: "ende" } })).status).toBe(200);
    const m = await mandant("rs2");
    const e1 = m.einstempeln["a1|2026-11-02"], e2 = m.einstempeln["a2|2026-11-02"];
    expect(zeitmodellVon(e1)).toBe(2); expect(e1.endeKalendertag).toBe("2026-11-02"); expect(e1.zeitEnde.quelle).toBe("eingang");
    expect(stempelLesen(e1, "2026-11-02").befunde).toEqual([]);
    for (const f of MODELL2_FELDER) expect(f in e2).toBe(false);
  });
  it("aufBeginnBegrenzt am geklemmten Offline-Ende; quelle je Zweig im gespeicherten Stempel", async () => {
    process.env.TZ = "Europe/Berlin";
    process.env.CENTRIC_ZEITMODELL = "2";
    const { m } = await ablauf("offline", "s4q", "2");
    const q = (id, art) => m.einstempeln[`${id}|2026-11-04`][art === "start" ? "zeitStart" : "zeitEnde"];
    expect(q("o1", "start").quelle).toBe("geraet");                       // Versatz 1 min
    expect(q("o2", "start").quelle).toBe("geraet_berichtigt");            // Versatz 20 min
    expect(q("o3", "start").quelle).toBe("eingang_ersatz");               // Zukunft → Eingang
    expect(q("o4", "start").quelle).toBe("geraet_ungeprueft");            // ohne gesendetAm
    expect(q("o6", "start").quelle).toBe("eingang");                      // online
    expect(q("o6", "ende").aufBeginnBegrenzt).toBe(true);
    expect(m.einstempeln["o6|2026-11-04"].endeAm).toBe(m.einstempeln["o6|2026-11-04"].startAm);
    for (const id of ["o1", "o2", "o3", "o4"]) {
      const s = m.einstempeln[`${id}|2026-11-04`];
      expect(s.zeitStart.geraetAm).toBe(s.offlineStart.geraetAm);          // Kopie, Gleichheit ist Invariante
      expect(s.zeitStart.gesendetAm).toBe(s.offlineStart.gesendetAm);
      expect(s.zeitStart.versatzMs).toBe(s.offlineStart.versatzMs);
      expect(s.zeitStart.eingegangenAm).toBe(s.offlineStart.eingangAm);
    }
  });
  it("T-ABS-1: Stempel in einen geschlossenen Monat bei AN — 409, istAbdruck und Vermerk wie bei AUS", async () => {
    process.env.TZ = "Europe/Berlin";
    const lauf = async (praefix, schalter) => {
      if (schalter === undefined) delete process.env.CENTRIC_ZEITMODELL; else process.env.CENTRIC_ZEITMODELL = schalter;
      const raum = `${praefix}-geschlossen`;
      await raumAnlegen(raum, ["g1", "g2"], { "g1|2026-10-30": "F", "g2|2026-10-31": "N" });
      const a = async (wer, pfad, rumpf) => anfrage(pfad, { token: await sitzung(raum, wer), rumpf });
      zeitAuf("2026-10-30T05:00:00Z"); await a("g1", "/api/stempeln", { art: "start" });
      zeitAuf("2026-10-30T13:00:00Z"); await a("g1", "/api/stempeln", { art: "ende" });
      zeitAuf("2026-10-31T21:00:00Z"); await a("g2", "/api/stempeln", { art: "start" });
      zeitAuf("2026-11-01T04:00:00Z");
      await a("l1", "/api/monatsabschluss", { aktion: "abschliessen", monat: "2026-10", trotzPrueffaellen: true, grund: "Schreiber Schritt 4" });
      const vorher = JSON.stringify((await mandant(raum)).einstempeln);
      zeitAuf("2026-11-01T05:00:00Z");
      const r = await a("g2", "/api/stempeln", { art: "ende", clientEventId: ID(20) });
      const m = await mandant(raum);
      return { r, m, vorher, nachher: JSON.stringify(m.einstempeln) };
    };
    const aus = await lauf("s4a-aus", undefined);
    const an = await lauf("s4a-an", "2");
    expect(aus.r.status).toBe(409); expect(an.r.status).toBe(409);
    expect(an.r.code).toBe(aus.r.code);
    expect(an.nachher).toBe(an.vorher);                                         // nichts in den Monat geschrieben
    expect(an.m.monatsabschluss["2026-10"].abgewiesen).toEqual(aus.m.monatsabschluss["2026-10"].abgewiesen);
    const normal = (m) => ({ einstempeln: Object.fromEntries(Object.entries(m.einstempeln).map(([k, e]) => [k, ohneModell2(e)])), erfassung: m.erfassung, istEingefroren: m.istEingefroren || {}, monatsabschluss: m.monatsabschluss || {} });
    /* Der Abdruck der Ist-Daten des Oktobers über die Modell-1-Felder ist gleich; die Modell-2-Stempel des Oktobers
       entstanden VOR dem Abschluss und sind im Abdruck enthalten (jedes Feld eines Monatsstempels zählt). */
    expect(istAbdruck(normal(an.m), "2026-10")).toBe(istAbdruck(normal(aus.m), "2026-10"));
  });
  it("T-IDEM-1: Wiederholung mit derselben Kennung liefert den ersten Stempel, kein zweites Feld, keine zweite Zeile", async () => {
    process.env.TZ = "Europe/Berlin";
    const { m, antworten } = await ablauf("wiederholung", "s4i", "2");
    expect(antworten.map((x) => x.wiederholt)).toEqual([false, true, false, true]);
    const e = m.einstempeln["w1|2026-11-05"];
    expect(e.zeitStart.eingegangenAm).toBe("2026-11-05T07:00:00.000Z");     // der erste Eingang, nicht der der Wiederholung
    expect(e.zeitEnde.eingegangenAm).toBe("2026-11-05T15:00:00.000Z");
    expect(Object.keys(m.einstempeln)).toEqual(["w1|2026-11-05"]);
  });
  it("PUT: gleiche Kopie eines Modell-2-Stempels wird nicht abgewiesen; ein geändertes Zeitfeld oder ein nachgetragenes Feld → 403", async () => {
    process.env.TZ = "Europe/Berlin";
    await ablauf("tagdienst", "s4p", "2");
    const raum = "s4p-tagdienst";
    const tok = await sitzung(raum, "l1");
    const g = await anfrage("/api/bestand", { methode: "GET", token: tok });
    expect(g.status).toBe(200);
    const k = "a1|2026-11-02";
    const kopie = () => JSON.parse(JSON.stringify(g.bestand));
    const m0 = (b) => b.mandanten.find((x) => x && x.id === "m1") || b.mandanten[0];
    const gleich = await anfrage("/api/bestand", { methode: "PUT", token: tok, rumpf: { bestand: kopie(), etag: g.etag, durch: "Test" } });
    expect(gleich.status, JSON.stringify(gleich).slice(0, 200)).toBe(200);
    const g2 = await anfrage("/api/bestand", { methode: "GET", token: tok });
    for (const [name, eingriff] of Object.entries({
      "endeKalendertag ändern": (st) => ({ ...st, endeKalendertag: "2026-11-03" }),
      "zeitStart.quelle ändern": (st) => ({ ...st, zeitStart: { ...st.zeitStart, quelle: "geraet" } }),
      "zeitzone ändern": (st) => ({ ...st, zeitzone: "UTC" }),
      "Feld löschen": (st) => { const { zeitEnde, ...rest } = st; return rest; },
      "Modell-2-Feld an Modell-1-Stempel erfinden": (st) => ({ ...st, zeitzonenVersion: 2 }),
    })) {
      const b = JSON.parse(JSON.stringify(g2.bestand));
      const mm = m0(b);
      mm.einstempeln = { ...mm.einstempeln, [k]: eingriff(mm.einstempeln[k]) };
      const w = await anfrage("/api/bestand", { methode: "PUT", token: tok, rumpf: { bestand: b, etag: g2.etag, durch: "Test" } });
      expect(w.status, name).toBe(403);
    }
    expect(JSON.stringify((await mandant(raum)).einstempeln[k])).toBe(JSON.stringify(m0(g2.bestand).einstempeln[k]));
  });
  it("Sicht: Betriebsrat sieht fremde Stempel samt Zeitfeldern nicht; die eigene Person sieht ihre", async () => {
    process.env.TZ = "Europe/Berlin";
    await ablauf("tagdienst", "s4s", "2");
    const raum = "s4s-tagdienst";
    const br = await anfrage("/api/bestand", { methode: "GET", token: await sitzung(raum, "b1") });
    expect(br.status).toBe(200);
    expect(JSON.stringify(br.bestand)).not.toMatch(/zeitStart|zeitEnde|startKalendertag|endeKalendertag|zeitzonenVersion/);
    const ich = await anfrage("/api/bestand", { methode: "GET", token: await sitzung(raum, "a1") });
    expect(JSON.stringify(ich.bestand)).toMatch(/zeitStart/);
  });
});
