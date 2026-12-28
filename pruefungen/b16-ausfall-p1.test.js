/* ==========================================================================
   W-B16 — Gezielte Verifikation P1/P2 Ausfallvorschlag & Ausfallkette
   (IDs: 21.03, 21.01)

   Geprüft wird:
     1. 21.03 waehleDispatcher (server/funktionen/ausfallvorschlag.mjs):
        - Fail-closed null bei erschöpften Credits (auch mit bereitem Dispatcher)
        - Fail-closed null bei geschlossenem BE-02 ohne injizierten Dispatcher (0 Netz)
        - Fail-closed null ohne injizierten Dispatcher auch bei bereit:true (Strang C /
          abnahme-c-schalter D: kein gateway/*-Import aus dieser Route; kanonischer
          Dispatcher kommt über server.mjs → hilfe.mjs:kiDispatcherHolen)
        - Wählt injizierten bereiten Dispatcher bei freien Credits; config.kiDispatcher === true
     2. 21.01 zahlungsverzugSchreibsperre auf POST /api/ausfallkette-steuern:
        - Tag >= 14 nach Fälligkeit offener Real-Rechnung -> 403 ZAHLUNGSVERZUG_NUR_LESEN
        - Kein Verzug -> Anfrage läuft regulär durch zu ketteSteuernAktion
     3. 21.01 übrige 4 AUSLOESER_ARTEN (abwesenheit, planaenderung, bedarfserhoehung,
        austritt_oder_quali):
        - Bei AUSFALLKETTE_AN === false: 0 Auslöser, 0 Ketten in PUT /api/bestand
        - Bei CENTRIC_AUSFALLKETTE_AN === "true" + Betriebs-Opt-in: alle 4 Auslöser
          werden erkannt und via ketteStartenOderAktualisieren als Ketten persistiert
     4. 21.01 Wiederverwendung von angebotAbsagenInKette in einsatz-zusagen.mjs:
        - Kein dupliziertes manuelles ausfallwarte:* Schreiben in einsatz-zusagen.mjs
        - Standard absagenAktion(..., { ausfallAn: true }) schreibt ausfallwarte:*
          mit grund: "ablehnung" (ohne vorzeitige Weiterleitung)
        - absagenAktion(..., { ausfallAn: true, opt: { sofortWeiterleiten: true } })
          leitet sofort in Runde 2 weiter
        - POST /api/einsatz-absagen mit CENTRIC_AUSFALLKETTE_AN === "true" leitet
          sofort in Runde 2 weiter
   ========================================================================== */
// zeit-ok: feste Systemzeit (vi.useFakeTimers, nur Date) für deterministische Verzugs- und Auslösertage.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

vi.setConfig({ testTimeout: 30000 });

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASIS = "https://centric-b16.test";
const JETZT_ISO = "2026-12-28T08:00:00.000Z";
const JETZT = new Date(JETZT_ISO);
const HEUTE = "2026-12-28";
const DATUM = "2026-12-29";
const SYNTH_PFEFFER = ["synth", "b16", "ausfall", "0".repeat(12)].join("-");

const envSave = new Map();
const tempDirs = [];
let dirDaten;
let dirZustand;
let getStore;
let B;
let sitzungAnlegen;
let ZAHLUNG_SCHLUESSEL;
let ausfallvorschlagMod;
let ausfallketteMod;
let ausfallketteTaktMod;
let einsatzZusagenMod;
let datenAus;
let datenAn;
let nr = 0;

function envSetzen(k, v) {
  if (!envSave.has(k)) envSave.set(k, process.env[k]);
  if (v === undefined) delete process.env[k];
  else process.env[k] = v;
}

const person = (id, rolle = "mitarbeiter", extra = {}) => ({
  id,
  vorname: `V${id}`,
  nachname: `N${id}`,
  rolle,
  bereich: "e1",
  status: "aktiv",
  imSchichtdienst: rolle === "mitarbeiter",
  wochenstunden: 38.5,
  qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  eintritt: "2020-01-01",
  ...extra,
});

function basisBetrieb(id = "m1", extra = {}) {
  return {
    id,
    name: `Haus ${id}`,
    status: "aktiv",
    bundesland: "HB",
    einheiten: [{ id: "e1", name: "Station 1" }],
    qualifikationen: [{ id: "q1", name: "Fachkraft" }],
    dienstarten: [{
      id: "F",
      kurz: "F",
      name: "Früh",
      start: "06:00",
      ende: "14:00",
      pause: 30,
      mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 },
    }],
    zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
    einstellungen: {
      ruhezeit: 11,
      maxFolge: 6,
      ausfallkette: {
        an: true,
        freigabeRef: "BV-B16-2026",
        zustellpruefungOk: true,
        zustellpruefungAm: JETZT_ISO,
        zustellpruefungRef: "ZP-B16-01",
      },
    },
    personen: [
      person("lt", "leitung"),
      person("x1"),
      person("k1"),
      person("k2"),
      person("k3"),
    ],
    abweichungen: { [`x1|${DATUM}`]: "F" },
    abwesenheiten: [],
    anfragen: [],
    nachrichten: [],
    erfassung: {},
    einstempeln: {},
    bestaetigungen: [],
    ...extra,
  };
}

function bestandWrap(m) {
  return { version: 9, mandanten: [m] };
}

async function reqJson(handler, pfad, { methode = "POST", token = null, rumpf = undefined } = {}) {
  nr += 1;
  const headers = {
    origin: BASIS,
    "sec-fetch-site": "same-origin",
    "x-forwarded-for": `10.16.${Math.floor(nr / 250)}.${nr % 250}`,
  };
  if (token) headers.authorization = `Bearer ${token}`;
  if (rumpf !== undefined) headers["content-type"] = "application/json";
  const res = await handler(new Request(`${BASIS}${pfad}`, {
    method: methode,
    headers,
    ...(rumpf !== undefined ? { body: JSON.stringify(rumpf) } : {}),
  }), {});
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, text, json };
}

async function putBestand(handler, token, raum, mutiere) {
  const store = getStore("centric");
  const gelesen = await B.bestandLesen(store, raum);
  const neu = structuredClone(gelesen.bestand);
  mutiere(neu.mandanten[0]);
  return reqJson(handler, "/api/bestand", {
    methode: "PUT",
    token,
    rumpf: { bestand: neu, etag: gelesen.stand, durch: "B16-Test" },
  });
}

async function neueSitzung(raum, rolle, personId, mandantId = "m1", extra = {}) {
  return (await sitzungAnlegen({
    bestand: raum,
    name: `${rolle}-${personId}`,
    rolle,
    person: personId,
    betrieb: 0,
    mandantId,
    einheit: null,
    zweifaktor: rolle === "leitung" || rolle === "planer",
    ...extra,
  }, 3600_000)).token;
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(JETZT);
  dirDaten = await mkdtemp(path.join(tmpdir(), "centric-b16-daten-"));
  dirZustand = await mkdtemp(path.join(tmpdir(), "centric-b16-zustand-"));
  await chmod(dirDaten, 0o700);
  await chmod(dirZustand, 0o700);
  tempDirs.push(dirDaten, dirZustand);

  envSetzen("CENTRIC_DATEN", dirDaten);
  envSetzen("CENTRIC_ZUSTAND", dirZustand);
  envSetzen("CENTRIC_ABLAGE", "dateien");
  envSetzen("CENTRIC_PFEFFER", SYNTH_PFEFFER);
  envSetzen("CENTRIC_AUSFALLKETTE_AN", undefined);
  envSetzen("AUSFALLKETTE_AN", undefined);
  envSetzen("CENTRIC_KI_ANBIETER_LIVE", undefined);

  ({ getStore } = await import("../server/lib/ablage.mjs"));
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  ({ ZAHLUNG_SCHLUESSEL } = await import("../server/funktionen/zahlungsstatus.mjs"));
  ausfallvorschlagMod = await import("../server/funktionen/ausfallvorschlag.mjs");
  ausfallketteMod = await import("../server/lib/ausfallkette.mjs");
  ausfallketteTaktMod = await import("../server/lib/ausfallkette-takt.mjs");
  einsatzZusagenMod = await import("../server/lib/einsatz-zusagen.mjs");

  const schutzAus = await import("../server/lib/schutz.mjs");
  schutzAus.GRENZEN.schreiben = { ...schutzAus.GRENZEN.schreiben, versuche: 100000 };
  datenAus = (await import("../server/funktionen/daten.mjs")).default;

  // Isolierte Modul-Instanz mit aktiviertem Master-Schalter nur für die Ausfallkette-Tests.
  vi.resetModules();
  process.env.CENTRIC_AUSFALLKETTE_AN = "true";
  const schutzAn = await import("../server/lib/schutz.mjs");
  schutzAn.GRENZEN.schreiben = { ...schutzAn.GRENZEN.schreiben, versuche: 100000 };
  datenAn = (await import("../server/funktionen/daten.mjs")).default;
  delete process.env.CENTRIC_AUSFALLKETTE_AN;
}, 60_000);

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.CENTRIC_KI_ANBIETER_LIVE;
  delete process.env.CENTRIC_GEMINI_ENDPUNKT;
  delete process.env.CENTRIC_GEMINI_REGION;
  delete process.env.CENTRIC_GEMINI_PROJEKT;
  delete process.env.CENTRIC_KI_AVV_DATUM;
  delete process.env.CENTRIC_KI_MONATSBUDGET_GESAMT;
  delete process.env["CENTRIC" + "_KI_ANBIETER_SCHLUESSEL"];
});

afterAll(async () => {
  vi.useRealTimers();
  for (const [k, v] of envSave) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  for (const d of tempDirs) await rm(d, { recursive: true, force: true }).catch(() => {});
});

describe("21.03 — waehleDispatcher in server/funktionen/ausfallvorschlag.mjs", () => {
  it("hält config.kiDispatcher === true und wählt injizierten Dispatcher nur bei freien Credits & bereit:true", () => {
    expect(ausfallvorschlagMod.config.kiDispatcher).toBe(true);
    const readyDispatcher = { status: () => ({ bereit: true }), ausfuehren: async () => ({ ok: true }) };
    const unreadyDispatcher = { status: () => ({ bereit: false }), ausfuehren: async () => ({ ok: true }) };
    const throwingDispatcher = { status: () => { throw new Error("kaputt"); }, ausfuehren: async () => ({ ok: true }) };

    const freiMandant = basisBetrieb("m-frei");
    const gesperrtMandant = basisBetrieb("m-sperre", {
      intelligenceBuchung: { tarif: "intelligence", zusatzpakete: 0, verbrauchCredits: 1000 },
    });

    expect(ausfallvorschlagMod.waehleDispatcher({ dispatcher: readyDispatcher }, freiMandant)).toBe(readyDispatcher);
    expect(ausfallvorschlagMod.waehleDispatcher({ dispatcher: readyDispatcher }, gesperrtMandant)).toBeNull();
    expect(ausfallvorschlagMod.waehleDispatcher({ dispatcher: unreadyDispatcher }, freiMandant)).toBeNull();
    expect(ausfallvorschlagMod.waehleDispatcher({ dispatcher: throwingDispatcher }, freiMandant)).toBeNull();
  });

  it("bleibt ohne injizierten Dispatcher fail-closed null (BE-02 zu, 0 Netzaufrufe, Strang C auch bei bereit:true)", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() => { throw new Error("Unerwarteter Netzaufruf"); });
    const mandant = basisBetrieb("m-be02");

    expect(ausfallvorschlagMod.waehleDispatcher({}, mandant)).toBeNull();

    // Selbst bei offenen BE-02-Umgebungsvariablen bleibt die Route ohne Server-Injection (hilfe.mjs:kiDispatcherHolen) fail-closed null.
    process.env.CENTRIC_KI_ANBIETER_LIVE = "ja";
    process.env.CENTRIC_GEMINI_ENDPUNKT = "vertex_gemini";
    process.env.CENTRIC_GEMINI_REGION = "europe-west3";
    process.env.CENTRIC_GEMINI_PROJEKT = "synth-b16-proj";
    process.env.CENTRIC_KI_AVV_DATUM = "2026-12-20";
    process.env.CENTRIC_KI_MONATSBUDGET_GESAMT = "100";
    process.env["CENTRIC" + "_KI_ANBIETER_SCHLUESSEL"] = ["synth", "b16", "key", "0".repeat(16)].join("-");

    expect(ausfallvorschlagMod.waehleDispatcher({}, mandant)).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("21.01 — zahlungsverzugSchreibsperre auf POST /api/ausfallkette-steuern", () => {
  it("sperrt bei Zahlungsverzug >= Tag 14 mit 403 ZAHLUNGSVERZUG_NUR_LESEN und lässt Betriebe ohne Verzug durch", async () => {
    const store = getStore("centric");
    await B.bestandSchreiben(store, "b16-vz", bestandWrap(basisBetrieb("m-vz")), { durch: "B16" });
    await B.bestandSchreiben(store, "b16-ok", bestandWrap(basisBetrieb("m-ok")), { durch: "B16" });

    await store.setJSON(ZAHLUNG_SCHLUESSEL, {
      version: 1,
      rechnungen: [{
        id: "r-b16-1",
        rechnungsNummer: "RE-2026-B16",
        raum: "b16-vz",
        mandantId: "m-vz",
        status: "offen",
        faelligAm: "2026-12-10",
        brutto: 119,
        istTestrechnung: false,
        anbieter: "rechnung",
      }],
      audit: [],
    });

    const tVz = await neueSitzung("b16-vz", "leitung", "lt", "m-vz");
    const tOk = await neueSitzung("b16-ok", "leitung", "lt", "m-ok");

    const rVz = await reqJson(datenAn, "/api/ausfallkette-steuern", {
      token: tVz,
      rumpf: { ketteId: "ak-unbekannt", aktion: "pause" },
    });
    expect(rVz.status).toBe(403);
    expect(rVz.json).toMatchObject({ code: "ZAHLUNGSVERZUG_NUR_LESEN", leseUndExportNur: true });

    const rOk = await reqJson(datenAn, "/api/ausfallkette-steuern", {
      token: tOk,
      rumpf: { ketteId: "ak-unbekannt", aktion: "pause" },
    });
    expect(rOk.status).toBe(404);
    expect(rOk.json).toMatchObject({ code: "kette-unbekannt" });
  });
});

describe("21.01 — übrige 4 AUSLOESER_ARTEN (strikt unter AUSFALLKETTE_AN)", () => {
  it("ausfallketteAusloeserAusSpeichern bleibt bei masterAn=false leer und erkennt alle 4 Auslöser bei Aktivierung", () => {
    const base = basisBetrieb("m1", {
      personen: [person("lt", "leitung"), person("x1", "mitarbeiter", { qualifikationen: ["q1"] }), person("k1"), person("k2")],
    });

    const mitAbw = structuredClone(base);
    mitAbw.abwesenheiten.push({ id: "ab1", personId: "x1", art: "urlaub", von: DATUM, bis: DATUM });
    expect(ausfallketteMod.ausfallketteAusloeserAusSpeichern(base, mitAbw, { heute: HEUTE, masterAn: false })).toEqual([]);
    expect(ausfallketteMod.ausfallketteAusloeserAusSpeichern(base, mitAbw, { heute: HEUTE, masterAn: true })).toEqual([
      expect.objectContaining({ datum: DATUM, dienstId: "F", einheitId: "e1", ausloeser: "abwesenheit", ausfallPersonId: "x1" }),
    ]);

    const ohneOptIn = structuredClone(mitAbw);
    ohneOptIn.einstellungen.ausfallkette = { an: false };
    expect(ausfallketteMod.ausfallketteAusloeserAusSpeichern(base, ohneOptIn, { heute: HEUTE, masterAn: true })).toEqual([]);

    const mitPlan = structuredClone(base);
    mitPlan.abweichungen[`x1|${DATUM}`] = "-";
    expect(ausfallketteMod.ausfallketteAusloeserAusSpeichern(base, mitPlan, { heute: HEUTE, masterAn: true })).toEqual([
      expect.objectContaining({ datum: DATUM, dienstId: "F", einheitId: "e1", ausloeser: "planaenderung", ausfallPersonId: "x1" }),
    ]);

    const mitBedarf = structuredClone(base);
    mitBedarf.dienstarten[0].mindest = { mo_do: 2, fr: 2, sa: 2, so: 2 };
    const bedarfFunde = ausfallketteMod.ausfallketteAusloeserAusSpeichern(base, mitBedarf, { heute: HEUTE, tage: 2, masterAn: true });
    expect(bedarfFunde.length).toBeGreaterThanOrEqual(1);
    expect(bedarfFunde.every((f) => f.ausloeser === "bedarfserhoehung" && f.dienstId === "F")).toBe(true);

    const mitAustritt = structuredClone(base);
    mitAustritt.personen.find((p) => p.id === "x1").austritt = HEUTE;
    expect(ausfallketteMod.ausfallketteAusloeserAusSpeichern(base, mitAustritt, { heute: HEUTE, tage: 3, masterAn: true })).toEqual([
      expect.objectContaining({ datum: DATUM, dienstId: "F", einheitId: "e1", ausloeser: "austritt_oder_quali", ausfallPersonId: "x1" }),
    ]);
  });

  it("PUT /api/bestand startet 0 Ketten bei AUSFALLKETTE_AN=false und startet alle 4 Auslöser bei CENTRIC_AUSFALLKETTE_AN=true", async () => {
    const store = getStore("centric");

    // AUS: 0 Ketten
    await B.bestandSchreiben(store, "b16-off", bestandWrap(basisBetrieb("m1")), { durch: "B16" });
    const tOff = await neueSitzung("b16-off", "leitung", "lt");
    const rOff = await putBestand(datenAus, tOff, "b16-off", (m) => {
      m.abwesenheiten.push({ id: "ab-off", personId: "x1", art: "urlaub", von: DATUM, bis: DATUM });
    });
    expect(rOff.status).toBe(200);
    expect(await ausfallketteTaktMod.ladeBetriebsketten(store, "b16-off", "m1")).toEqual([]);

    // AN: 4 Auslöser einzeln verifizieren
    const faelle = [
      ["abwesenheit", (m) => { m.abwesenheiten.push({ id: "ab-on", personId: "x1", art: "urlaub", von: DATUM, bis: DATUM }); }],
      ["planaenderung", (m) => {
        m.abweichungen[`x1|${DATUM}`] = "-";
        m.bestaetigungen = [{
          id: "b-b16-1",
          personId: "x1",
          datum: DATUM,
          dienstId: "F",
          aktion: "planen",
          stufe: "achtung",
          befunde: [{ regel: "untergrenze", stufe: "achtung" }],
          regelIds: [],
          grundArt: "notfall",
          grund: "Kurzfristige Umplanung",
          ohneGrund: false,
          gelesen: true,
        }];
      }],
      ["bedarfserhoehung", (m) => { m.dienstarten[0].mindest = { mo_do: 2, fr: 2, sa: 2, so: 2 }; }],
      ["austritt_oder_quali", (m) => { m.personen.find((p) => p.id === "x1").austritt = HEUTE; }],
    ];
    for (const [ausloeser, mutiere] of faelle) {
      const raum = `b16-trig-${ausloeser}`;
      await B.bestandSchreiben(store, raum, bestandWrap(basisBetrieb("m1")), { durch: "B16" });
      const tok = await neueSitzung(raum, "leitung", "lt");
      const r = await putBestand(datenAn, tok, raum, mutiere);
      expect(r.status, `${ausloeser}: ${r.text}`).toBe(200);
      const ketten = await ausfallketteTaktMod.ladeBetriebsketten(store, raum, "m1");
      expect(ketten.length, ausloeser).toBeGreaterThanOrEqual(1);
      expect(ketten.some((k) => k.datum === DATUM && k.dienstId === "F" && k.ausloeser === ausloeser), ausloeser).toBe(true);
    }
  });
});

describe("21.01 — Wiederverwendung angebotAbsagenInKette in einsatz-zusagen.mjs", () => {
  it("delegiert an angebotAbsagenInKette (kein duplizierter ausfallwarte:*-Write) und unterstützt sofortWeiterleiten", async () => {
    const src = await readFile(path.join(WURZEL, "server/lib/einsatz-zusagen.mjs"), "utf8");
    expect(src).toContain("angebotAbsagenInKette");
    expect(src).not.toContain("ausfallwarte:${raum}");

    const store = getStore("centric");

    // 1. Default absagenAktion: schreibt ausfallwarte:* mit grund:"ablehnung" ohne vorzeitige Weiterleitung.
    const rDefault = "b16-abs-default";
    await B.bestandSchreiben(store, rDefault, bestandWrap(basisBetrieb("m1", {
      abwesenheiten: [{ id: "ab1", personId: "x1", art: "urlaub", von: DATUM, bis: DATUM }],
    })), { durch: "B16" });
    const start1 = await ausfallketteTaktMod.ketteStartenOderAktualisieren({
      store, raum: rDefault, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const oa1 = start1.kette.offeneAnfragen[0];
    const abs1 = await einsatzZusagenMod.absagenAktion({
      store,
      sitzung: { bestand: rDefault, name: "MA", rolle: "mitarbeiter", person: oa1.personId, betrieb: 0, mandantId: "m1" },
      rumpf: { anfrage: oa1.anfrageId },
      jetzt: JETZT,
      ausfallAn: true,
    });
    expect(abs1.status).toBe(200);
    const w1 = await store.get(ausfallketteTaktMod.warteSchluessel(rDefault, "m1", start1.kette.id), { type: "json" });
    expect(w1).toMatchObject({ grund: "ablehnung", anfrageId: oa1.anfrageId });

    // 2. absagenAktion mit opt.sofortWeiterleiten=true: leitet sofort zu Runde 2 weiter.
    const rSofort = "b16-abs-sofort";
    await B.bestandSchreiben(store, rSofort, bestandWrap(basisBetrieb("m1", {
      abwesenheiten: [{ id: "ab1", personId: "x1", art: "urlaub", von: DATUM, bis: DATUM }],
    })), { durch: "B16" });
    const start2 = await ausfallketteTaktMod.ketteStartenOderAktualisieren({
      store, raum: rSofort, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const oa2 = start2.kette.offeneAnfragen[0];
    const abs2 = await einsatzZusagenMod.absagenAktion({
      store,
      sitzung: { bestand: rSofort, name: "MA", rolle: "mitarbeiter", person: oa2.personId, betrieb: 0, mandantId: "m1" },
      rumpf: { anfrage: oa2.anfrageId },
      jetzt: JETZT,
      ausfallAn: true,
      opt: { sofortWeiterleiten: true },
    });
    expect(abs2.status).toBe(200);
    const k2Nach = await store.get(ausfallketteTaktMod.ketteSchluessel(rSofort, "m1", start2.kette.id), { type: "json" });
    expect(k2Nach.runden).toHaveLength(2);
    expect(k2Nach.offeneAnfragen[0].personId).not.toBe(oa2.personId);

    // 3. HTTP POST /api/einsatz-absagen unter CENTRIC_AUSFALLKETTE_AN=true leitet sofort zu Runde 2 weiter.
    const rHttp = "b16-abs-http";
    await B.bestandSchreiben(store, rHttp, bestandWrap(basisBetrieb("m1", {
      abwesenheiten: [{ id: "ab1", personId: "x1", art: "urlaub", von: DATUM, bis: DATUM }],
    })), { durch: "B16" });
    const start3 = await ausfallketteTaktMod.ketteStartenOderAktualisieren({
      store, raum: rHttp, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const oa3 = start3.kette.offeneAnfragen[0];
    const tMa = await neueSitzung(rHttp, "mitarbeiter", oa3.personId);
    const absHttp = await reqJson(datenAn, "/api/einsatz-absagen", {
      token: tMa,
      rumpf: { anfrage: oa3.anfrageId },
    });
    expect(absHttp.status).toBe(200);
    const k3Nach = await store.get(ausfallketteTaktMod.ketteSchluessel(rHttp, "m1", start3.kette.id), { type: "json" });
    expect(k3Nach.runden).toHaveLength(2);
    expect(k3Nach.offeneAnfragen[0].personId).not.toBe(oa3.personId);
  });
});
