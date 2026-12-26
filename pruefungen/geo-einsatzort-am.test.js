/* ==========================================================================
   GEO P2 — EINSATZORTE JE TAG / DIENST / ZUORDNUNG (einsatzortAm, ISSUE:12)

   Prüft:
   1. Priorität & Fallback: einsatzortAm > Dienstart > Standort der Einheit
      (inkl. dienstId-Abgleich, Fail-closed bei ungültigen/inaktiven/fehlenden
      Zuordnungen — nie Rückfall auf Dienstart oder Betriebsstandort).
   2. Server-Validierung: Kalenderdatum, Person, Dienstart, Einsatzort,
      unbekannte Felder (inkl. lat/lon/radius), Löschen referenzierter Orte,
      Altbestand-Verträglichkeit, Angleichen.
   3. Datenschutz, Aufbewahrung, Wiederherstellung, Anlage, Auskunft & Rollen-
      /Sicht-Schutz (Leitung/Planung voll, Beschäftigte/SV nur eigen + neutral
      ohne Koordinaten/Audit, Betriebsrat/Betreiber nichts).
   4. Echter HTTP-Handler: /api/bestand (422/403/Wann+Wer) und /api/stempeln
      (Pflichtmodus, ORT_PRUEFEN, nie Ablehnung, keine Rohkoordinate).
   5. Crystal-1.5-UI & Aktionen: Einsatzorte, Tagesdetail, DienstKarte,
      stammdaten.js, keine nativen Dialoge, kein Alt-Petrol.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  einsatzortAm, einsatzortAmSchluessel, einsatzortAmVerwendet,
  einsatzortAmFehler, bestandEinsatzortAmFehler, einsatzortAmAngleichen,
  referenzOrt, geoUrteil, INNERHALB, AUSSERHALB, NICHT_BEWERTBAR,
} from "../server/lib/geo.mjs";
import { vorschau, raeumen, PLAN_FELDER } from "../server/lib/aufbewahrung.mjs";
import { FRIST_KERNFELDER } from "../server/lib/plandaten-frist.mjs";
import { serverfelderBeiAnlage } from "../server/lib/anlage-felder.mjs";
import { betriebWiederherstellen } from "../server/lib/sicherungen.mjs";
import { auskunftBauen } from "../server/lib/auskunft.mjs";
import { NUR_SERVER } from "../server/lib/teilweg.mjs";
import { bestandSicht } from "../server/lib/sicht.mjs";
import { einsatzortAnzeige, geoAnzeige } from "../src/stempelvorgang.js";
import { aktionenStammdaten } from "../src/app/aktionen/stammdaten.js";
import { Einsatzorte } from "../src/ansichten/einsatzorte.jsx";
import { Tagesdetail } from "../src/ansichten/tagesdetail.jsx";
import { DienstKarte } from "../src/ansichten/dienstkarte.jsx";
import { leererMandant } from "../src/lib/mandant-anlage.js";
import { heute } from "../src/lib/datum.js";

const ZENTRALE = { lat: 50, lon: 8 };
const KUNDE_A = { lat: 51, lon: 9 };
const KUNDE_B = { lat: 52, lon: 10 };
const M_JE_GRAD = (2 * Math.PI * 6371000) / 360;
const nord = (p, meter) => ({ lat: p.lat + meter / M_JE_GRAD, lon: p.lon });
const TAG = "2026-10-30";
const PERSON = { id: "a1", vorname: "Anna", nachname: "Test", rolle: "mitarbeiter", status: "aktiv",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] };

const basisBetrieb = (extra = {}) => ({
  id: "m-a",
  name: "Pflege A",
  status: "aktiv",
  einstellungen: { geoPruefung: true, ...(extra.einstellungen || {}) },
  einheiten: [{ id: "e1", name: "Station 1", standortId: "st1" }],
  standorte: [{ id: "st1", name: "Zentrale", bundesland: "HE", ...ZENTRALE, radius: 200 }],
  einsatzorte: [
    { id: "eo1", name: "Kunde Nord", art: "kunde", aktiv: true, ...KUNDE_A, radius: 100 },
    { id: "eo2", name: "Objekt West", art: "objekt", aktiv: true, ...KUNDE_B },
    { id: "eo-inaktiv", name: "Inaktiv Ort", art: "baustelle", aktiv: false, ...KUNDE_B, radius: 100 },
    { id: "eo-ohne-koord", name: "Ohne Koord", art: "sonstiger", aktiv: true },
    { id: "eo-bad-rad", name: "Ungültiger Radius", art: "objekt", aktiv: true, ...KUNDE_B, radius: 5 },
  ],
  dienstarten: [
    { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, farbe: "#4c7c74", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    { id: "E", name: "Kundentermin", kurz: "E", start: "08:00", ende: "16:00", pause: 30, farbe: "#687fa0",
      ortModus: "einsatzort", einsatzortId: "eo1", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    { id: "A", name: "Außendienst", kurz: "A", start: "08:00", ende: "16:00", pause: 0, farbe: "#90816a",
      ortModus: "aussendienst", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
  ],
  personen: [PERSON],
  abweichungen: { [`a1|${TAG}`]: "F" },
  einsatzortAm: {},
  einstempeln: {},
  erfassung: {},
  anfragen: [],
  abwesenheiten: [],
  qualifikationen: [],
  ...extra,
});

describe("einsatzortAm — Auflösung, Priorität, Fallback & Fail-closed", () => {
  it("einsatzortAmSchluessel prüft Form und echtes Kalenderdatum", () => {
    expect(einsatzortAmSchluessel("a1|2026-10-30")).toEqual({ pid: "a1", tag: "2026-10-30" });
    expect(einsatzortAmSchluessel("p-1|x|2024-02-29")).toEqual({ pid: "p-1|x", tag: "2024-02-29" });
    for (const falsch of ["", "ohnepipe", "|2026-10-30", "a1|2026-02-30", "a1|2026-2-3", "a1|30.10.2026", `${"x".repeat(121)}|2026-10-30`, null]) {
      expect(einsatzortAmSchluessel(falsch), String(falsch)).toBeNull();
    }
  });

  it("Tageszuordnung überschreibt Dienstart-Standort auf Einsatzort (Vorgabe-Radius 100 m, nur Abstandsklasse)", () => {
    const m = basisBetrieb({ einsatzortAm: { [`a1|${TAG}`]: { ortModus: "einsatzort", einsatzortId: "eo2", dienstId: "F" } } });
    expect(referenzOrt(m, PERSON, TAG, m.dienstarten[0])).toMatchObject({ id: "eo2" });
    const innen = geoUrteil({ m, person: PERSON, datum: TAG, messung: { ...nord(KUNDE_B, 70), accuracy: 10 } });
    expect(innen.geo).toMatchObject({
      status: INNERHALB,
      entfernungGerundet: null,
      abstandsklasse: "innerhalb",
      referenz: { art: "einsatzort", id: "eo2", name: "Objekt West", quelle: "zuordnung" },
    });
    const aussen = geoUrteil({ m, person: PERSON, datum: TAG, messung: { ...nord(KUNDE_B, 140), accuracy: 10 } });
    expect(aussen.geo).toMatchObject({ status: AUSSERHALB, entfernungGerundet: null, abstandsklasse: "bis_1km" });
    expect(geoAnzeige({ start: "06:00", geoStart: innen.geo }, "Start").referenzQuelle).toBe("zuordnung");
  });

  it("sauberer Fallback auf Dienstart, wenn keine Zuordnung vorliegt oder dienstId nicht passt", () => {
    const m = basisBetrieb({
      abweichungen: { [`a1|${TAG}`]: "E" },
      einsatzortAm: { [`a1|${TAG}`]: { ortModus: "einsatzort", einsatzortId: "eo2", dienstId: "F" } },
    });
    expect(einsatzortAm(m, PERSON, TAG, "E")).toBeNull();
    const u = geoUrteil({ m, person: PERSON, datum: TAG, messung: { ...nord(KUNDE_A, 30), accuracy: 10 } });
    expect(u.geo).toMatchObject({ status: INNERHALB, referenz: { art: "einsatzort", id: "eo1", name: "Kunde Nord" } });
    expect(u.geo.referenz).not.toHaveProperty("quelle");
  });

  it("Tageszuordnung ohne dienstId gilt für den gesamten Tag unabhängig vom Dienst", () => {
    const m = basisBetrieb({
      abweichungen: { [`a1|${TAG}`]: "E" },
      einsatzortAm: { [`a1|${TAG}`]: { ortModus: "einsatzort", einsatzortId: "eo2" } },
    });
    const u = geoUrteil({ m, person: PERSON, datum: TAG, messung: { ...nord(KUNDE_B, 30), accuracy: 10 } });
    expect(u.geo).toMatchObject({ status: INNERHALB, referenz: { art: "einsatzort", id: "eo2", quelle: "zuordnung" } });
  });

  it("Überschreibung auf standort und aussendienst wirkt in beiden Richtungen", () => {
    const mStandort = basisBetrieb({
      abweichungen: { [`a1|${TAG}`]: "E" },
      einsatzortAm: { [`a1|${TAG}`]: { ortModus: "standort", dienstId: "E" } },
    });
    const uSt = geoUrteil({ m: mStandort, person: PERSON, datum: TAG, messung: { ...nord(ZENTRALE, 40), accuracy: 10 } });
    expect(uSt.geo).toMatchObject({ status: INNERHALB, entfernungGerundet: "50", referenz: { art: "standort", id: "st1", quelle: "zuordnung" } });

    const mAussen = basisBetrieb({
      einstellungen: { geoPruefung: true, geoModus: "pflicht" },
      einsatzortAm: { [`a1|${TAG}`]: { ortModus: "aussendienst", dienstId: "F" } },
    });
    const uA = geoUrteil({ m: mAussen, person: PERSON, datum: TAG, messung: { lat: 12.34567, lon: 23.45678, accuracy: 5 } });
    expect(uA.geo).toMatchObject({ status: NICHT_BEWERTBAR, grund: "aussendienst", referenz: { art: "aussendienst", quelle: "zuordnung" } });
    expect(uA.markierungen).toEqual([]);
    expect(JSON.stringify(uA)).not.toContain("12.34567");
  });

  it("Fail-closed: ungültige, fehlende, inaktive, koordinatenlose oder radius-ungültige Zuordnung fällt NIE zurück", () => {
    const pflicht = { geoPruefung: true, geoModus: "pflicht" };
    const faelle = [
      [{ ortModus: "kaputt" }, "einsatzort_ungueltig"],
      ["kein-objekt", "einsatzort_ungueltig"],
      [{ ortModus: "einsatzort" }, "einsatzort_ungueltig"],
      [{ ortModus: "einsatzort", einsatzortId: "gibts-nicht" }, "kein_referenzort"],
      [{ ortModus: "einsatzort", einsatzortId: "eo-inaktiv" }, "einsatzort_ungueltig"],
      [{ ortModus: "einsatzort", einsatzortId: "eo-ohne-koord" }, "keine_koordinate_am_referenzort"],
      [{ ortModus: "einsatzort", einsatzortId: "eo-bad-rad" }, "radius_ungueltig"],
    ];
    for (const [eintrag, grund] of faelle) {
      const m = basisBetrieb({
        einstellungen: pflicht,
        abweichungen: { [`a1|${TAG}`]: "F" },
        einsatzortAm: { [`a1|${TAG}`]: eintrag },
      });
      const u = geoUrteil({ m, person: PERSON, datum: TAG, messung: { ...nord(ZENTRALE, 5), accuracy: 10 } });
      expect([u.geo.status, u.geo.grund, u.markierungen], JSON.stringify(eintrag)).toEqual([NICHT_BEWERTBAR, grund, ["ORT_PRUEFEN"]]);
    }
  });

  it("geoPruefung aus: auch mit einsatzortAm wird nichts geprüft und nichts markiert", () => {
    const m = basisBetrieb({
      einstellungen: { geoPruefung: false, geoModus: "pflicht" },
      einsatzortAm: { [`a1|${TAG}`]: { ortModus: "einsatzort", einsatzortId: "eo1" } },
    });
    const u = geoUrteil({ m, person: PERSON, datum: TAG, messung: { ...nord(KUNDE_A, 5), accuracy: 10 } });
    expect([u.geo.status, u.geo.grund, u.markierungen]).toEqual([NICHT_BEWERTBAR, "pruefung_aus", []]);
  });
});

describe("einsatzortAm — Validierung, Angleichen & Lebenszyklus", () => {
  it("einsatzortAmFehler weist ungültige Schlüssel, Daten, Felder (inkl. lat/lon/radius), Personen, Dienste und inaktive Ziele ab", () => {
    const alt = basisBetrieb();
    const pruefe = (ea) => einsatzortAmFehler(alt, { ...alt, einsatzortAm: ea });
    expect(pruefe({ [`a1|${TAG}`]: { ortModus: "einsatzort", einsatzortId: "eo1", dienstId: "F" } })).toBeNull();
    expect(pruefe({ [`a1|${TAG}`]: { ortModus: "standort" } })).toBeNull();
    expect(pruefe({ [`a1|${TAG}`]: { ortModus: "aussendienst" } })).toBeNull();
    for (const falsch of [
      null,
      [],
      "text",
      { "a1|2026-02-30": { ortModus: "standort" } },
      { "a1|2026-2-3": { ortModus: "standort" } },
      { [`fremd|${TAG}`]: { ortModus: "standort" } },
      { [`a1|${TAG}`]: null },
      { [`a1|${TAG}`]: { ortModus: "ueberall" } },
      { [`a1|${TAG}`]: { ortModus: "einsatzort" } },
      { [`a1|${TAG}`]: { ortModus: "einsatzort", einsatzortId: "fehlt" } },
      { [`a1|${TAG}`]: { ortModus: "einsatzort", einsatzortId: "eo-inaktiv" } },
      { [`a1|${TAG}`]: { ortModus: "standort", einsatzortId: "eo1" } },
      { [`a1|${TAG}`]: { ortModus: "einsatzort", einsatzortId: "eo1", dienstId: "UNBEKANNT" } },
      { [`a1|${TAG}`]: { ortModus: "einsatzort", einsatzortId: "eo1", lat: 51 } },
      { [`a1|${TAG}`]: { ortModus: "einsatzort", einsatzortId: "eo1", lon: 9 } },
      { [`a1|${TAG}`]: { ortModus: "einsatzort", einsatzortId: "eo1", radius: 100 } },
    ]) {
      expect(pruefe(falsch), JSON.stringify(falsch)).toBeTruthy();
    }
  });

  it("Löschen eines noch in einsatzortAm referenzierten Einsatzorts wird abgewiesen; Deaktivieren danach erlaubt", () => {
    const alt = basisBetrieb({ einsatzortAm: { [`a1|${TAG}`]: { ortModus: "einsatzort", einsatzortId: "eo2" } } });
    expect(einsatzortAmVerwendet(alt, "eo2")).toBe(1);
    expect(einsatzortAmFehler(alt, { ...alt, einsatzorte: alt.einsatzorte.filter((o) => o.id !== "eo2") })).toMatch(/verwendet/);
    expect(einsatzortAmFehler(alt, { ...alt, einsatzorte: alt.einsatzorte.map((o) => (o.id === "eo2" ? { ...o, aktiv: false } : o)) })).toBeNull();
    expect(bestandEinsatzortAmFehler({ mandanten: [alt] }, { mandanten: [{ ...alt, einsatzorte: alt.einsatzorte.filter((o) => o.id !== "eo2") }] })).toMatch(/verwendet/);
  });

  it("einsatzortAmAngleichen erhält gespeicherten Stand bei fehlendem Feld, lässt explizites null zum 422 durch", () => {
    const vorher = { mandanten: [basisBetrieb({ einsatzortAm: { [`a1|${TAG}`]: { ortModus: "einsatzort", einsatzortId: "eo2" } } })] };
    const ohneFeld = { mandanten: [{ ...basisBetrieb() }] };
    delete ohneFeld.mandanten[0].einsatzortAm;
    einsatzortAmAngleichen(ohneFeld, vorher);
    expect(ohneFeld.mandanten[0].einsatzortAm).toEqual(vorher.mandanten[0].einsatzortAm);

    const mitNull = { mandanten: [{ ...basisBetrieb(), einsatzortAm: null }] };
    einsatzortAmAngleichen(mitNull, vorher);
    expect(mitNull.mandanten[0].einsatzortAm).toBeNull();

    const nurBekannt = { mandanten: [{ ...basisBetrieb({ einsatzorte: [{ id: "eo1", name: "Nord", ...KUNDE_A }] }) }] };
    delete nurBekannt.mandanten[0].einsatzortAm;
    einsatzortAmAngleichen(nurBekannt, vorher, { nurBekannte: true });
    expect(nurBekannt.mandanten[0].einsatzortAm).toEqual({});
  });

  it("Aufbewahrung, Fristschutz, Anlage, Sicherung, Auskunft und Teilweg", () => {
    expect(PLAN_FELDER).toContain("einsatzortAm");
    expect(FRIST_KERNFELDER).toContain("einsatzortAm");
    expect(NUR_SERVER).toContain("eigeneEinsatzorte");

    const alt = basisBetrieb({
      einsatzortAm: {
        "a1|2024-01-10": { ortModus: "einsatzort", einsatzortId: "eo1", geaendertAm: "2024-01-01T00:00:00Z", geaendertVon: "l1" },
        "a1|2026-10-10": { ortModus: "aussendienst", geaendertAm: "2026-10-01T00:00:00Z", geaendertVon: "l1" },
        "p2|2026-10-11": { ortModus: "standort", geaendertAm: "2026-10-01T00:00:00Z", geaendertVon: "l1" },
      },
    });
    expect(vorschau(alt, "2026-11-03").plandaten.einsatzortAm).toBe(1);
    const { mandant: geraeumt } = raeumen(alt, "2026-11-03");
    expect(geraeumt.einsatzortAm["a1|2024-01-10"]).toBeUndefined();
    expect(geraeumt.einsatzortAm["a1|2026-10-10"]).toBeDefined();

    const angelegt = serverfelderBeiAnlage(alt, { heute: "2026-11-03" });
    expect(angelegt.einsatzortAm["a1|2026-10-10"]).not.toHaveProperty("geaendertAm");
    expect(angelegt.einsatzortAm["a1|2026-10-10"]).not.toHaveProperty("geaendertVon");

    const mitLeitung = [PERSON, { id: "l1", vorname: "L", nachname: "1", rolle: "leitung", bereich: "ALLE", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] }];
    const sicherungOhneVermerk = { umfang: "betrieb", mandantId: "m-a",
      mandant: basisBetrieb({ personen: mitLeitung, einsatzortAm: { [`a1|${TAG}`]: { ortModus: "einsatzort", einsatzortId: "eo2" } } }),
      erzeugt: "2026-10-10T08:00:00Z" };
    const restErg = betriebWiederherstellen(
      { version: 9, stand: 1, session: null, protokoll: [], mandanten: [basisBetrieb({ personen: mitLeitung })] },
      sicherungOhneVermerk,
      { rolle: "leitung", person: "l1", betrieb: 0 },
      { marke: "2026-10-10-08-00-00-0001", sicherungsZeit: "2026-10-10T08:00:00Z", heute: new Date("2026-11-03T10:00:00Z") },
    );
    expect(restErg.verweigert).toBeUndefined();
    const rest = restErg.bestand.mandanten[0];
    expect(rest.einsatzortAm[`a1|${TAG}`]).toMatchObject({ geaendertAm: "2026-11-03T10:00:00.000Z", geaendertVon: "l1" });

    const ausk = auskunftBauen(alt, PERSON, { raum: "r", erstellt: "2026-11-03T10:00:00.000Z", umfang: "selbst" });
    expect(ausk.einsatzortAm).toEqual([
      { datum: "2024-01-10", ortModus: "einsatzort", einsatzortId: "eo1" },
      { datum: "2026-10-10", ortModus: "aussendienst" },
    ]);
    expect(JSON.stringify(ausk.einsatzortAm)).not.toContain("geaendert");
  });

  it("sicht.mjs: Betriebsrat sieht nichts; Mitarbeiter/SV nur eigene ohne Audit + neutrale eigeneEinsatzorte ohne Koordinaten", () => {
    const m = basisBetrieb({
      einsatzortAm: {
        [`a1|${TAG}`]: { ortModus: "einsatzort", einsatzortId: "eo2", dienstId: "F", geaendertAm: "2026-10-01T00:00:00Z", geaendertVon: "l1" },
        [`b1|${TAG}`]: { ortModus: "einsatzort", einsatzortId: "eo1", geaendertAm: "2026-10-01T00:00:00Z", geaendertVon: "l1" },
      },
    });
    const bestand = { version: 9, mandanten: [m] };
    const br = bestandSicht(bestand, { rolle: "betriebsrat", person: null, mandantId: "m-a" }, m).mandanten[0];
    expect(br.einsatzortAm).toBeUndefined();
    expect(br.eigeneEinsatzorte).toBeUndefined();
    expect(JSON.stringify(br)).not.toContain("Objekt West");

    const ma = bestandSicht(bestand, { rolle: "mitarbeiter", person: "a1", mandantId: "m-a" }, m).mandanten[0];
    expect(Object.keys(ma.einsatzortAm)).toEqual([`a1|${TAG}`]);
    expect(ma.einsatzortAm[`a1|${TAG}`]).toEqual({ ortModus: "einsatzort", einsatzortId: "eo2", dienstId: "F" });
    expect(ma.eigeneEinsatzorte.eo2).toEqual({ id: "eo2", name: "Objekt West", art: "objekt" });
    expect(JSON.stringify(ma.eigeneEinsatzorte)).not.toMatch(/lat|lon|radius|52|51/);
  });
});

describe("HTTP-Handler: Validierung, Rollen-/Sichtschutz & Stempeln (Pflichtmodus)", () => {
  const WIRT = "127.0.0.1:3000";
  const RAUM = "geo12raum";
  let wurzel, laden, daten, kontoSchreiben, ablageSchluessel, B, HEUTE;
  let nr = 0;
  const T = {};

  const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
    nr += 1;
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.12.${Math.floor(nr / 250)}.${nr % 250}` };
    if (methode !== "GET") kopf["content-type"] = "application/json";
    if (token) kopf.authorization = `Bearer ${token}`;
    const res = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
    const text = await res.text();
    let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
    return { status: res.status, roh: text, ...d };
  };
  const lies = (t) => anfrage("/api/bestand", { methode: "GET", token: t });
  const schreibe = async (t, fn) => {
    const r = await lies(t);
    const b = JSON.parse(JSON.stringify(r.bestand));
    fn(b.mandanten[0]);
    return anfrage("/api/bestand", { methode: "PUT", token: t, rumpf: { bestand: b, etag: r.etag, durch: "Test" } });
  };
  const gespeichert = async () => (await B.bestandLesen(laden(), RAUM)).bestand.mandanten[0];
  const p = (id, rolle, extra = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv",
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [], ...extra });

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-geo12-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    daten = (await import("../server/funktionen/daten.mjs")).default;
    ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
    B = await import("../server/lib/bestand.mjs");
    const Z = await import("../server/lib/zeiterfassung.mjs");
    HEUTE = Z.heuteBerlin();
    const ma = ["a1", "a2", "a3", "a4", "a5"];
    await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [{
      id: "m-a", name: "Geo12", status: "aktiv",
      einstellungen: { geoPruefung: true, geoModus: "pflicht" },
      einheiten: [{ id: "e1", name: "Station 1", standortId: "st1" }],
      standorte: [{ id: "st1", name: "Zentrale", bundesland: "HE", ...ZENTRALE, radius: 200 }],
      einsatzorte: [
        { id: "eo1", name: "Kunde Nord", art: "kunde", aktiv: true, ...KUNDE_A, radius: 100 },
        { id: "eo2", name: "Objekt West", art: "objekt", aktiv: true, ...KUNDE_B, radius: 120 },
        { id: "eo-aus", name: "Stillgelegt", art: "baustelle", aktiv: false, ...KUNDE_B, radius: 100 },
      ],
      dienstarten: [
        { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
        { id: "E", name: "Kundentermin", kurz: "E", start: "08:00", ende: "16:00", ortModus: "einsatzort", einsatzortId: "eo1", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      ],
      personen: [
        p("l1", "leitung", { bereich: "ALLE" }),
        p("p1", "planer", { bereich: "ALLE" }),
        p("s1", "subplaner"),
        p("r1", "betriebsrat", { bereich: "ALLE" }),
        ...ma.map((id) => p(id, "mitarbeiter")),
      ],
      abweichungen: {
        [`a1|${HEUTE}`]: "F", [`a2|${HEUTE}`]: "F", [`a3|${HEUTE}`]: "F",
        [`a4|${HEUTE}`]: "E", [`a5|${HEUTE}`]: "F",
      },
      einsatzortAm: {
        [`a1|${HEUTE}`]: { ortModus: "einsatzort", einsatzortId: "eo2", dienstId: "F" },
        [`a2|${HEUTE}`]: { ortModus: "einsatzort", einsatzortId: "eo2", dienstId: "F" },
        [`a3|${HEUTE}`]: { ortModus: "aussendienst", dienstId: "F" },
        [`a4|${HEUTE}`]: { ortModus: "standort", dienstId: "E" },
        [`a5|${HEUTE}`]: { ortModus: "einsatzort", einsatzortId: "eo-aus", dienstId: "F" },
      },
      einstempeln: {}, erfassung: {}, anfragen: [], notrufe: [], nachrichten: [], abwesenheiten: [], qualifikationen: [],
    }] }, { durch: "Pruefung" });
    let c = 0;
    for (const [id, rolle] of [["l1", "leitung"], ["p1", "planer"], ["s1", "subplaner"], ["r1", "betriebsrat"], ...ma.map((i) => [i, "mitarbeiter"])]) {
      c += 1;
      const code = `G12-${c}-AAAA-${String(c).padStart(4, "0")}`;
      await kontoSchreiben(laden(), ablageSchluessel(code), { name: id, bestand: RAUM, rolle, person: id, betrieb: 0, mandantId: "m-a",
        angelegt: "2026-01-01T00:00:00.000Z" });
      T[id] = (await anfrage("/api/anmelden", { rumpf: { zugangscode: code } })).token;
      expect(T[id], id).toBeTruthy();
    }
  }, 120000);
  afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

  it("Schreiben: 422 bei ungültigen Daten, geschmuggelten Koordinaten, inaktivem Ziel, null und Löschen eines verwendeten Orts", async () => {
    const faelle = [
      (m) => { m.einsatzortAm = null; },
      (m) => { m.einsatzortAm["a1|2026-02-30"] = { ortModus: "standort" }; },
      (m) => { m.einsatzortAm[`a1|${HEUTE}`] = { ortModus: "einsatzort", einsatzortId: "eo2", lat: 52.1 }; },
      (m) => { m.einsatzortAm[`a1|${HEUTE}`] = { ortModus: "einsatzort", einsatzortId: "eo-aus" }; },
      (m) => { m.einsatzorte = m.einsatzorte.filter((o) => o.id !== "eo2"); },
    ];
    for (const fn of faelle) {
      const w = await schreibe(T.l1, fn);
      expect(w.status, w.roh).toBe(422);
    }
    expect((await gespeichert()).einsatzortAm[`a1|${HEUTE}`].einsatzortId).toBe("eo2");
  });

  it("Rollen- & Sichtschutz: Planung setzt mit Server-Wann/Wer; SV 403; Mitarbeiter nur eigen + neutral; BR nichts", async () => {
    const wPlan = await schreibe(T.p1, (m) => {
      m.einsatzortAm[`a1|2027-01-15`] = {
        ortModus: "einsatzort", einsatzortId: "eo1", dienstId: "F",
        geaendertAm: "1999-01-01T00:00:00.000Z", geaendertVon: "l1",
      };
    });
    expect(wPlan.status, wPlan.roh).toBe(200);
    const e = (await gespeichert()).einsatzortAm["a1|2027-01-15"];
    expect(e.geaendertVon).toBe("p1");
    // zeit-ok: Server-Zeitstempel-Plausibilität gegen reale HTTP-Laufzeit im echten Handler
    expect(Math.abs(Date.parse(e.geaendertAm) - Date.now())).toBeLessThan(60_000);

    const wSv = await schreibe(T.s1, (m) => {
      m.einsatzortAm = { [`a1|${HEUTE}`]: { ortModus: "aussendienst" } };
    });
    expect(wSv.status, wSv.roh).toBe(403);

    await schreibe(T.a1, (m) => {
      m.einsatzortAm = { [`a2|${HEUTE}`]: { ortModus: "aussendienst" } };
    });
    expect((await gespeichert()).einsatzortAm[`a2|${HEUTE}`].ortModus).toBe("einsatzort");

    const ma = await lies(T.a1);
    expect(Object.keys(ma.bestand.mandanten[0].einsatzortAm)).toEqual([`a1|${HEUTE}`, "a1|2027-01-15"]);
    expect(ma.roh).not.toContain("geaendertVon");
    expect(ma.roh).not.toContain('"lat":52');
    expect(ma.roh).not.toContain('"lon":10');
    expect(ma.roh).not.toContain('"radius"');
    expect(ma.bestand.mandanten[0].eigeneEinsatzorte.eo2).toEqual({ id: "eo2", name: "Objekt West", art: "objekt" });

    const br = await lies(T.r1);
    expect(br.bestand.mandanten[0].einsatzortAm).toBeUndefined();
    expect(br.bestand.mandanten[0].eigeneEinsatzorte).toBeUndefined();
    expect(br.roh).not.toContain("Objekt West");
  });

  it("Stempeln im Pflichtmodus nutzt einsatzortAm (innen, außen, aussendienst, standort, inaktiv) ohne Rohkoordinaten", async () => {
    const s1 = await anfrage("/api/stempeln", { token: T.a1, rumpf: { datum: HEUTE, art: "start", lat: nord(KUNDE_B, 25).lat, lon: KUNDE_B.lon, accuracy: 10 } });
    expect(s1.status, s1.roh).toBe(200);
    expect(s1.eintrag.geoStart).toMatchObject({ status: INNERHALB, entfernungGerundet: null, abstandsklasse: "innerhalb",
      referenz: { art: "einsatzort", id: "eo2", name: "Objekt West", quelle: "zuordnung" } });
    expect(s1.markierungen).toEqual([]);

    const s2 = await anfrage("/api/stempeln", { token: T.a2, rumpf: { datum: HEUTE, art: "start", lat: ZENTRALE.lat, lon: ZENTRALE.lon, accuracy: 10 } });
    expect(s2.status, s2.roh).toBe(200);
    expect(s2.eintrag.geoStart.status).toBe(AUSSERHALB);
    expect(s2.markierungen).toContain("ORT_PRUEFEN");

    const s3 = await anfrage("/api/stempeln", { token: T.a3, rumpf: { datum: HEUTE, art: "start", lat: 51.999999, lon: 10.111111, accuracy: 8 } });
    expect(s3.status, s3.roh).toBe(200);
    expect(s3.eintrag.geoStart).toMatchObject({ status: NICHT_BEWERTBAR, grund: "aussendienst", referenz: { art: "aussendienst", quelle: "zuordnung" } });
    expect(s3.markierungen).not.toContain("ORT_PRUEFEN");

    const s4 = await anfrage("/api/stempeln", { token: T.a4, rumpf: { datum: HEUTE, art: "start", lat: nord(ZENTRALE, 40).lat, lon: ZENTRALE.lon, accuracy: 10 } });
    expect(s4.status, s4.roh).toBe(200);
    expect(s4.eintrag.geoStart).toMatchObject({ status: INNERHALB, entfernungGerundet: "50", referenz: { art: "standort", id: "st1", quelle: "zuordnung" } });
    expect(s4.markierungen).toEqual([]);

    const s5 = await anfrage("/api/stempeln", { token: T.a5, rumpf: { datum: HEUTE, art: "start", lat: KUNDE_B.lat, lon: KUNDE_B.lon, accuracy: 10 } });
    expect(s5.status, s5.roh).toBe(200);
    expect(s5.eintrag.geoStart).toMatchObject({ status: NICHT_BEWERTBAR, grund: "einsatzort_ungueltig" });
    expect(s5.markierungen).toContain("ORT_PRUEFEN");

    const gesamtRoh = [s1.roh, s2.roh, s3.roh, s4.roh, s5.roh, JSON.stringify(await gespeichert())].join(" ");
    expect(gesamtRoh).not.toContain("51.999999");
    expect(gesamtRoh).not.toContain("10.111111");
  });
});

describe("Crystal-1.5-UI & Aktionen für einsatzortAm", () => {
  const mkSitz = (rolle, m) => ({
    rolle: "kunde",
    db: { mandanten: [m] },
    mandant: m,
    person: m.personen.find((x) => x.rolle === rolle) || m.personen[0],
  });
  const aufnahme = () => { const log = []; return { log, akt: new Proxy({}, { get: (_, n) => (...a) => { log.push([n, a]); } }) }; };
  const baumVon = (komp, props) => { let aus; renderToStaticMarkup(h(() => { aus = komp(props); return null; })); return aus; };
  const selects = (baum) => {
    const out = [];
    const walk = (n) => {
      if (!n || typeof n !== "object") return;
      if (Array.isArray(n)) return n.forEach(walk);
      if (n.props && n.props["aria-label"] && typeof n.props.onChange === "function" && String(n.props["aria-label"]).startsWith("Einsatzort für ")) out.push(n);
      if (n.props) walk(n.props.children);
    };
    walk(baum);
    return out;
  };
  const uiBetrieb = () => {
    const m = leererMandant("Geo-UI", "pflege");
    m.einheiten = [{ id: "e1", name: "Station 1", standortId: m.standorte[0].id }];
    m.einsatzorte = [{ id: "eo1", name: "Kunde Nord", art: "kunde", aktiv: true, ...KUNDE_A, radius: 100 }];
    m.dienstarten = [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 0, farbe: "#4c7c74", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }];
    m.personen = [
      { id: "l1", vorname: "Lea", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] },
      { id: "s1", vorname: "Sven", nachname: "Schicht", rolle: "subplaner", bereich: "e1", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] },
      { id: "a1", vorname: "Anna", nachname: "Team", rolle: "mitarbeiter", bereich: "e1", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] },
    ];
    m.abweichungen = { [`a1|${TAG}`]: "F" };
    m.einsatzortAm = { [`a1|${TAG}`]: { ortModus: "einsatzort", einsatzortId: "eo1", dienstId: "F" } };
    return m;
  };

  it("Einsatzorte sperrt Entfernen bei Tageszuordnung und zeigt die Anzahl", () => {
    const m = uiBetrieb();
    const html = renderToStaticMarkup(h(Einsatzorte, { sitz: mkSitz("leitung", m), akt: aufnahme().akt }));
    expect(html).toContain("1 Tageszuordnung");
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Entfernen<\/button>/);
  });

  it("Tagesdetail zeigt Badge und <Sel> nur für Planung/Leitung; onChange ruft akt.setzeEinsatzortAm", () => {
    const m = uiBetrieb();
    const { log, akt } = aufnahme();
    const baumL = baumVon(Tagesdetail, { sitz: mkSitz("leitung", m), datum: TAG, onClose: () => {}, akt });
    const sels = selects(baumL);
    expect(sels).toHaveLength(1);
    sels[0].props.onChange({ target: { value: "aussendienst" } });
    sels[0].props.onChange({ target: { value: "standort" } });
    sels[0].props.onChange({ target: { value: "eo:eo1" } });
    sels[0].props.onChange({ target: { value: "" } });
    expect(log).toEqual([
      ["setzeEinsatzortAm", ["a1", TAG, { ortModus: "aussendienst", dienstId: "F" }]],
      ["setzeEinsatzortAm", ["a1", TAG, { ortModus: "standort", dienstId: "F" }]],
      ["setzeEinsatzortAm", ["a1", TAG, { ortModus: "einsatzort", einsatzortId: "eo1", dienstId: "F" }]],
      ["setzeEinsatzortAm", ["a1", TAG, null]],
    ]);

    const baumSv = baumVon(Tagesdetail, { sitz: mkSitz("subplaner", m), datum: TAG, onClose: () => {}, akt: aufnahme().akt });
    expect(selects(baumSv)).toHaveLength(0);
    const html = renderToStaticMarkup(h(Tagesdetail, { sitz: mkSitz("leitung", m), datum: TAG, onClose: () => {}, akt }));
    expect(html).toContain("Ort: Kunde Nord (Tag)");
  });

  it("DienstKarte zeigt neutralen Einsatzort aus eigeneEinsatzorte (ohne Koordinaten)", () => {
    const m = uiBetrieb();
    const heuteTag = heute();
    const maSicht = {
      ...m,
      einsatzorte: undefined,
      einsatzortAm: { [`a1|${heuteTag}`]: { ortModus: "einsatzort", einsatzortId: "eo1", dienstId: "F" } },
      eigeneEinsatzorte: { eo1: { id: "eo1", name: "Kunde Nord", art: "kunde" } },
    };
    expect(einsatzortAnzeige(maSicht, maSicht.personen[2], heuteTag, maSicht.dienstarten[0]))
      .toEqual({ art: "einsatzort", quelle: "zuordnung", label: "Kunde Nord", ungueltig: false });
    const html = renderToStaticMarkup(h(DienstKarte, { sitz: mkSitz("mitarbeiter", maSicht), akt: aufnahme().akt, vorgang: null, meineDa: maSicht.dienstarten[0] }));
    expect(html).toContain("Einsatzort: Kunde Nord (heute)");
  });

  it("stammdaten.js: setzeEinsatzortAm setzt/entfernt, loescheEinsatzort blockiert referenzierten Ort", () => {
    let state = uiBetrieb();
    const meldungen = [];
    const k = {
      mUpd: (fn) => { state = fn(state); },
      melde: (t) => meldungen.push(t),
      sitz: mkSitz("leitung", state),
    };
    const akt = aktionenStammdaten(k);
    akt.loescheEinsatzort("eo1");
    expect(state.einsatzorte).toHaveLength(1);
    expect(meldungen[0]).toMatch(/Tageszuordnung/);
    akt.setzeEinsatzortAm("a1", TAG, { ortModus: "aussendienst", dienstId: "F" });
    expect(state.einsatzortAm[`a1|${TAG}`]).toEqual({ ortModus: "aussendienst", dienstId: "F" });
    akt.setzeEinsatzortAm("a1", TAG, null);
    expect(state.einsatzortAm[`a1|${TAG}`]).toBeUndefined();
    akt.loescheEinsatzort("eo1");
    expect(state.einsatzorte).toHaveLength(0);
  });

  it("keine nativen Dialoge und kein Alt-Petrol in den bearbeiteten Geo-UI-Dateien", async () => {
    const wurzel = path.resolve(import.meta.dirname, "..");
    for (const rel of ["src/ansichten/einsatzorte.jsx", "src/ansichten/tagesdetail.jsx", "src/ansichten/dienstkarte.jsx", "src/ansichten/geo-schalter.jsx"]) {
      const txt = await readFile(path.join(wurzel, rel), "utf8");
      expect(txt, rel).not.toMatch(/\b(alert|confirm|prompt)\s*\(/);
      expect(txt, rel).not.toMatch(/#(?:0f4|0c5|0b5|0d5|0a4|0e5)/i);
    }
  });
});
