/* ==========================================================================
   P32-W03 — KI-Route POST /api/personalansatz (F10/F14) & Nachtlauf-Takt (F4/F11/F12)

   Prüft:
   - /api/personalansatz: Schalter fail-closed (404), Methoden-Guard (405),
     CSRF/Origin (403), unauth (401), Rollen (nur leitung, andere 403),
     Demo/Fremdzugänge (403), Cross-Tenant-Schutz (403), Betriebssteuerung
     (F10/F14, Pause, Notschalter → 404), Enterprise-Tarif (403), Rumpfvalidierung
     (JSON, Größe, Tiefe, fremde Felder, Grenzen, nicht-bildbar → 422),
     Rate-Limit (429), deterministische F10/F14-Antwort (kiGestuetzt: false,
     zusammenfassung: null, 0 externe/LLM-Aufrufe), keine PII-Lecks und
     Kleingruppenunterdrückung.
   - batch-nachtlauf-takt.mjs: Standard inaktiv, striktes === "1"-Opt-in,
     Gateway-/Live-Gate-Prüfung (0 Betriebslisten-/LLM-Aufrufe wenn zu),
     Überlappungssperre, Max-Laufzeit-Schutz (inkl. gehaltener Sperre bis
     zum echten Ende), Tages-Idempotenz, Wiederaufnahme bei offenen Einheiten,
     sauberes Start/Stop-Handling und fehlende Geheimnisse im Status/Protokoll.
   ========================================================================== */
// zeit-ok: Session-Ablauf und aktuelle Betriebstag-Prüfung der HTTP-Route gegen echte Server-Zeit
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  KI_NACHTLAUF_SCHALTER_NAME,
  KI_NACHTLAUF_FUNKTIONEN,
  kiNachtlaufSchalterAn,
  erzeugeBatchNachtlaufTakt,
  batchNachtlaufTaktStarten,
  batchNachtlaufTaktStoppen,
} from "../server/lib/intelligence/transport/batch-nachtlauf-takt.mjs";
import { erzeugeBatchNachtlauf } from "../server/lib/intelligence/funktionen/batch-nachtlauf.mjs";
import { erzeugeBatchLauf } from "../server/lib/intelligence/funktionen/batch-lauf.mjs";
import { leitstandFaktenquelle } from "../server/lib/intelligence/funktionen/leitstand-fakten.mjs";
import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import { erzeugeAttrappe } from "../server/lib/intelligence/gateway/attrappe.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { TARIF_FEHLERCODES } from "../server/lib/tarifzugriff.mjs";
import { VERSIONEN, schluesselbundTest, registryTest, KOSTEN_TEST, testLimits } from "./intelligence-gateway-fixture.mjs";

const WIRT = "127.0.0.1:3000";
const PFAD = "/api/personalansatz";
const SCHALTER = "CENTRIC_PERSONALANSATZ_AN";
const AM = "2026-12-01T08:00:00.000Z";
const VON = "2026-11-16";
const synth = (...teile) => teile.join("-");
const KI_BEIDE_AN = {
  betrieb: { an: true, am: AM },
  funktionen: { F10: { an: true, am: AM }, F14: { an: true, am: AM } },
  betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
};

let wurzel, laden, daten, modul, kontoSchreiben, ablageSchluessel, sitzungAnlegen, B, schutz, grenze;
let nr = 0;
let seq = 0;
const nextCode = (prefix) => synth("p32", prefix, String(++seq).padStart(4, "0"), "test");
/** @type {Record<string, string>} */
const T = {};

const md = (n) => ({ mo_do: n, fr: n, sa: n, so: n });
function betrieb(id, { je = 6, tarif = "enterprise", kiSteuerung = KI_BEIDE_AN, extra = {} } = {}) {
  const personen = [
    { id: "lt", vorname: "LeitVorname", nachname: "LeitNachname", rolle: "leitung", bereich: "e1", wochenstunden: 35, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "ltlim", vorname: "LimitVorname", nachname: "LimitNachname", rolle: "leitung", bereich: "e1", wochenstunden: 35, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "pl", vorname: "PlanVorname", nachname: "PlanNachname", rolle: "planer", bereich: "e1", wochenstunden: 35, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "sv", vorname: "SubVorname", nachname: "SubNachname", rolle: "subplaner", bereich: "e1", wochenstunden: 35, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "br", vorname: "BratVorname", nachname: "BratNachname", rolle: "betriebsrat", bereich: "e1", wochenstunden: 35, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "ku", vorname: "KundeVorname", nachname: "KundeNachname", rolle: "kunde", bereich: "e1", wochenstunden: 35, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "ma", vorname: "MitarbVorname", nachname: "MitarbNachname", rolle: "mitarbeiter", bereich: "e1", wochenstunden: 35, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    ...Array.from({ length: je }, (_, i) => ({
      id: `p${String(i + 1).padStart(2, "0")}`,
      vorname: `GeheimVorname${id}${i}`,
      nachname: `GeheimNachname${id}${i}`,
      bereich: "e1",
      wochenstunden: 35,
      rolle: "mitarbeiter",
      qualifikationen: [],
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    })),
  ];
  const einstellungen = { ruhezeit: 11, maxFolge: 40, ...(kiSteuerung ? { kiSteuerung: structuredClone(kiSteuerung) } : {}) };
  return {
    id,
    name: `Haus ${id}`,
    bundesland: "HB",
    ...(tarif !== null ? { tarif } : {}),
    einheiten: [{ id: "e1", name: "Station Linde", bedarf: { F: md(2) } }, { id: "e2", name: "Station Ahorn" }],
    dienstarten: [{ id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", pause: 0, mindest: md(2) }],
    personen,
    qualifikationen: [],
    zyklus: { tage: ["F"] },
    anker: VON,
    abweichungen: {},
    abwesenheiten: [{ id: "ab1", personId: "p01", art: "krank", von: VON, bis: VON, notiz: "GeheimDiagnose" }],
    anfragen: [],
    nachrichten: [],
    einstellungen,
    ...extra,
  };
}

const schreiben = (raum, mandanten) => B.bestandSchreiben(laden(), raum, { version: 9, mandanten }, { durch: "Pruefung" });

async function anfrage(handler, pfad, { methode = "POST", rumpf, token, herkunft = true, extraKopf = {} } = {}) {
  nr += 1;
  /** @type {Record<string, string>} */
  const kopf = { host: WIRT, "x-forwarded-for": `10.32.${Math.floor(nr / 250)}.${nr % 250}`, ...extraKopf };
  if (herkunft) kopf.origin = typeof herkunft === "string" ? herkunft : `http://${WIRT}`;
  if (methode !== "GET" && methode !== "HEAD") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const init = { method: methode, headers: kopf };
  if (methode !== "GET" && methode !== "HEAD" && rumpf !== undefined) {
    init.body = typeof rumpf === "string" ? rumpf : JSON.stringify(rumpf);
  }
  const res = await handler(new Request(`http://${WIRT}${pfad}`, init), {});
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, headers: res.headers, text, json };
}

const aufruf = (token, rumpf = { funktion: "F10", von: VON, tage: 7 }, extra = {}) =>
  anfrage(modul.default, PFAD, { token, rumpf, ...extra });

async function sitzung(rolle, person, mandantId, raum = "p32-ent", betriebIdx = 0, extra = {}) {
  const code = nextCode(rolle);
  await kontoSchreiben(laden(), ablageSchluessel(code), {
    name: `${rolle} ${person}`,
    bestand: raum,
    rolle,
    person,
    betrieb: betriebIdx,
    mandantId,
    angelegt: "2026-01-01T00:00:00.000Z",
    ...extra,
  });
  const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
  expect(a.json.token, a.text).toBeTruthy();
  return a.json.token;
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p32-w03-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = synth("p32", "pfeffer", "nur", "pruefung", "0123456789");
  delete process.env[SCHALTER];
  delete process.env[KI_NACHTLAUF_SCHALTER_NAME];
  delete process.env.CENTRIC_KI_NOTSCHALTER;
  delete process.env.CENTRIC_LOESCHBUCH;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  grenze = { ...schutz.GRENZEN.gutachten };
  schutz.GRENZEN.gutachten = { ...grenze, versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  modul = await import("../server/funktionen/personalansatz.mjs");
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  B = await import("../server/lib/bestand.mjs");

  await schreiben("p32-ent", [betrieb("m1"), betrieb("m2")]);
  await schreiben("p32-pro", [betrieb("mpro", { tarif: "pro" })]);
  await schreiben("p32-aus", [betrieb("maus", { kiSteuerung: { ...KI_BEIDE_AN, funktionen: { F10: { an: false, am: AM }, F14: { an: true, am: AM } } } })]);
  await schreiben("p32-pause", [betrieb("mpause", { kiSteuerung: { ...KI_BEIDE_AN, leitungPause: { aktiv: true, am: AM } } })]);
  await schreiben("p32-klein", [betrieb("mklein", { je: 2 })]);

  T.lt = await sitzung("leitung", "lt", "m1", "p32-ent", 0);
  T.ltlim = await sitzung("leitung", "ltlim", "m1", "p32-ent", 0);
  T.pl = await sitzung("planer", "pl", "m1", "p32-ent", 0);
  T.sv = await sitzung("subplaner", "sv", "m1", "p32-ent", 0);
  T.br = await sitzung("betriebsrat", "br", "m1", "p32-ent", 0);
  T.ku = await sitzung("kunde", "ku", "m1", "p32-ent", 0);
  T.ma = await sitzung("mitarbeiter", "ma", "m1", "p32-ent", 0);
  T.pro = await sitzung("leitung", "lt", "mpro", "p32-pro", 0);
  T.aus = await sitzung("leitung", "lt", "maus", "p32-aus", 0);
  T.pause = await sitzung("leitung", "lt", "mpause", "p32-pause", 0);
  T.klein = await sitzung("leitung", "lt", "mklein", "p32-klein", 0);
  T.demo = await sitzung("leitung", "lt", "m1", "p32-ent", 0, { demo: true });
  T.betr = await sitzung("betreiber", null, null, "p32-ent", 0);
  T.herab = await sitzung("leitung", "ma", "m1", "p32-ent", 0);
  T.ohnePerson = await sitzung("leitung", null, "m1", "p32-ent", 0);
  T.sicherung = (await sitzungAnlegen({ bestand: "p32-ent", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m1", nurSicherung: true }, 600_000)).token;
  T.intel = (await sitzungAnlegen({ bestand: "p32-ent", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m1", intelligence: true }, 600_000)).token;
  T.platzhalter = (await sitzungAnlegen({ bestand: "p32-ent", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m1", platzhalter: true }, 600_000)).token;
  T.cross = (await sitzungAnlegen({ bestand: "p32-ent", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m2" }, 600_000)).token;
});

afterEach(() => {
  delete process.env[SCHALTER];
  delete process.env[KI_NACHTLAUF_SCHALTER_NAME];
  delete process.env.CENTRIC_KI_NOTSCHALTER;
  schutz.GRENZEN.gutachten = { ...grenze, versuche: 100000 };
  batchNachtlaufTaktStoppen();
  vi.restoreAllMocks();
});

afterAll(async () => {
  schutz.GRENZEN.gutachten = grenze;
  batchNachtlaufTaktStoppen();
  await rm(wurzel, { recursive: true, force: true });
});

describe("POST /api/personalansatz (F10/F14, fail-closed)", () => {
  it("Schalter aus (Vorgabe) oder nicht exakt 'true': immer 404, config.aktiv === false", async () => {
    expect(modul.config).toMatchObject({ path: PFAD, lesegrenze: true });
    expect(modul.config.aktiv()).toBe(false);
    for (const wert of [undefined, "", "1", "yes", "TRUE", "true ", " true"]) {
      if (wert === undefined) delete process.env[SCHALTER];
      else process.env[SCHALTER] = wert;
      expect(modul.personalansatzSchalterAn(), String(wert)).toBe(false);
      expect((await aufruf(T.lt)).status, String(wert)).toBe(404);
    }
    expect((await modul.personalansatzBehandeln(new Request(`http://${WIRT}${PFAD}`, { method: "POST" }), false)).status).toBe(404);
  });

  it("Pfad, Methode, CSRF/Origin und Authentifizierung", async () => {
    process.env[SCHALTER] = "true";
    expect((await anfrage(modul.default, "/api/anderer", { token: T.lt })).status).toBe(404);
    const getRes = await anfrage(modul.default, PFAD, { methode: "GET", token: T.lt });
    expect(getRes.status).toBe(405);
    expect(getRes.headers.get("allow")).toBe("POST");
    expect((await aufruf(T.lt, { funktion: "F10" }, { herkunft: "https://fremd.example" })).status).toBe(403);
    expect((await aufruf(T.lt, { funktion: "F10" }, { herkunft: "kein-url" })).status).toBe(403);
    expect((await aufruf(undefined)).status).toBe(401);
  });

  it("Rollen, Demo-, Fremd- und Cross-Tenant-Sitzungen → 403 (Sicherungsschlüssel / inkonsistente Sitzung → 401)", async () => {
    process.env[SCHALTER] = "true";
    for (const name of ["pl", "sv", "br", "ku", "ma", "betr", "herab", "ohnePerson", "demo", "intel", "platzhalter"]) {
      const r = await aufruf(T[name]);
      expect(r.status, name).toBe(403);
    }
    expect((await aufruf(T.sicherung)).status).toBe(401);
    expect((await aufruf(T.cross)).status).toBe(401);
    const bodyCross = await aufruf(T.lt, { funktion: "F10", mandantId: "m2" });
    expect(bodyCross.status).toBe(403);
    const bodyBetriebCross = await aufruf(T.lt, { funktion: "F10", betrieb: 1 });
    expect(bodyBetriebCross.status).toBe(403);
    const bodyRaumCross = await aufruf(T.lt, { funktion: "F10", bestand: "p32-pro" });
    expect(bodyRaumCross.status).toBe(403);
  });

  it("Betriebssteuerung (F10 aus, Pause, Notschalter) → 404; Tarif < enterprise → 403", async () => {
    process.env[SCHALTER] = "true";
    expect((await aufruf(T.aus, { funktion: "F10", von: VON, tage: 7 })).status).toBe(404);
    expect((await aufruf(T.aus, { funktion: "F14", von: VON, tage: 7, parameter: { personalansatz: 1 } })).status).toBe(200);
    expect((await aufruf(T.pause)).status).toBe(404);
    process.env.CENTRIC_KI_NOTSCHALTER = "p32-ent/m1";
    expect((await aufruf(T.lt)).status).toBe(404);
    delete process.env.CENTRIC_KI_NOTSCHALTER;

    const pro = await aufruf(T.pro);
    expect(pro.status).toBe(403);
    expect(pro.json.code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
  });

  it("deterministische F10- und F14-Antworten ohne LLM-/Netzaufrufe und ohne PII-Lecks", async () => {
    process.env[SCHALTER] = "true";
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const f10 = await aufruf(T.lt, { funktion: "F10", von: VON, tage: 7 });
    expect(f10.status).toBe(200);
    expect(f10.headers.get("cache-control")).toBe("no-store");
    expect(f10.headers.get("x-content-type-options")).toBe("nosniff");
    expect(f10.json).toMatchObject({ ok: true, funktion: "F10", kiGestuetzt: false, zusammenfassung: null, von: VON, tage: 7 });
    expect(f10.json.gesamt).toMatchObject({ deckungsgrad: 100, bedarfStunden: 112 });
    expect(f10.text).not.toMatch(/GeheimVorname|GeheimNachname|GeheimDiagnose|LeitVorname|p01|krank|urlaub/);

    const f14 = await aufruf(T.lt, { funktion: "F14", von: VON, tage: 7, parameter: { personalansatz: -1, abwesenheitsquote: 20 } });
    expect(f14.status).toBe(200);
    expect(f14.json).toMatchObject({ ok: true, funktion: "F14", kiGestuetzt: false, zusammenfassung: null, von: VON, tage: 7 });
    expect(Array.isArray(f14.json.unterschiede)).toBe(true);
    expect(f14.text).not.toMatch(/GeheimVorname|GeheimNachname|GeheimDiagnose|LeitVorname|p01|krank|urlaub/);

    const klein = await aufruf(T.klein, { funktion: "F10", von: VON, tage: 7 });
    expect(klein.status).toBe(200);
    expect(klein.json.gesamt.kapazitaetStunden).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("Rumpfvalidierung (JSON, Größe, Tiefe, Schlüssel, Grenzen, nicht-bildbar → 422) & Rate-Limit (429)", async () => {
    process.env[SCHALTER] = "true";
    expect((await aufruf(T.lt, "")).status).toBe(400);
    expect((await aufruf(T.lt, "{kaputt")).status).toBe(400);
    expect((await aufruf(T.lt, [])).status).toBe(400);
    expect((await aufruf(T.lt, "x".repeat(5000))).status).toBe(413);
    expect((await aufruf(T.lt, { funktion: "F10", extra: 1 })).status).toBe(400);
    expect((await aufruf(T.lt, { funktion: "F9" })).status).toBe(400);
    expect((await aufruf(T.lt, { funktion: "F10", parameter: { personalansatz: 1 } })).status).toBe(400);
    expect((await aufruf(T.lt, { funktion: "F10", von: "2026-02-30" })).status).toBe(400);
    expect((await aufruf(T.lt, { funktion: "F10", von: "2010-01-01" })).status).toBe(400);
    expect((await aufruf(T.lt, { funktion: "F10", tage: 57 })).status).toBe(400);
    expect((await aufruf(T.lt, { funktion: "F14" })).status).toBe(400);
    expect((await aufruf(T.lt, { funktion: "F14", parameter: { euro: 1 } })).status).toBe(400);
    expect((await aufruf(T.lt, { funktion: "F14", parameter: { personalansatz: 4 } })).status).toBe(400);
    expect((await aufruf(T.lt, { funktion: "F14", parameter: { dienstartId: {} } })).status).toBe(400);
    expect((await aufruf(T.lt, { funktion: "F14", von: VON, tage: 7, parameter: { dienstartId: "X", schichtlaenge: 30 } })).status).toBe(422);

    schutz.GRENZEN.gutachten = { ...grenze, versuche: 2, fenster: 60, sperre: 60 };
    expect((await aufruf(T.ltlim)).status).toBe(200);
    expect((await aufruf(T.ltlim)).status).toBe(200);
    expect((await aufruf(T.ltlim)).status).toBe(429);
  });
});

describe("batch-nachtlauf-takt.mjs (F4/F11/F12, opt-in & überlappungsgesperrt)", () => {
  const am = { am: "2026-11-01T00:00:00Z" };
  const steuerung = {
    kiSteuerung: {
      betrieb: { an: true, ...am },
      betriebsratFrage: { antwort: "nein", ...am },
      funktionen: Object.fromEntries(KI_NACHTLAUF_FUNKTIONEN.map((f) => [f, { an: true, ...am }])),
    },
  };
  const envSchluessel = ["CENTRIC", "KI", "MODUS"].join("_");
  const envAn = () => ({ [KI_NACHTLAUF_SCHALTER_NAME]: "1", [envSchluessel]: "an" });

  function bauNachtlaufTest(skript) {
    const uhr = { t: Date.UTC(2026, 10, 16, 3, 0, 0) };
    const m = betrieb("m1", { kiSteuerung: steuerung.kiSteuerung });
    m.dienstarten[0].mindest = md(8);
    m.anfragen = [{ id: "a1", personId: "p01", typ: "tausch", status: "offen", datum: VON }];
    const betriebe = [{ bestand: "raum-a", betrieb: 0, mandant: m, sicht: m }];
    const anbieter = erzeugeAttrappe(skript ? { modus: "skript", skript } : { modus: "ok" });
    const limits = testLimits({
      jetzt: () => uhr.t,
      tarifFuer: () => "intelligence",
      gesamtTagesCredits: 1000,
      gesamtHartTagesCredits: 2000,
      personJeStunde: { leitung: 500 },
      personJeTag: { leitung: 500 },
      parallelJeBetrieb: 2,
    });
    let z = 0;
    const gw = erzeugeGateway({
      ...KOSTEN_TEST,
      anbieter,
      ladeBestand: () => ({ version: 9, mandanten: [m] }),
      schluesselbund: schluesselbundTest(),
      registry: registryTest(),
      versionen: VERSIONEN,
      limits,
      audit: erzeugeAudit({ senke: () => {}, jetzt: () => uhr.t }),
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      betriebAktiv: () => true,
      funktionenFreigegeben: KI_NACHTLAUF_FUNKTIONEN,
      faktenquelle: leitstandFaktenquelle(() => VON),
      zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 0, minRestMs: 0 },
      schlafen: () => Promise.resolve(),
      zufallId: () => `TaktAuftrag${String(++z).padStart(5, "0")}`,
    });
    const batch = erzeugeBatchLauf({
      gateway: gw,
      limits,
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      funktionenFreigegeben: KI_NACHTLAUF_FUNKTIONEN,
      jetzt: () => uhr.t,
      kostenMaxJeStufe: () => 0,
      zufallId: () => `taktb${String(++z).padStart(5, "0")}`,
    });
    const buch = new Map();
    const erg = new Map();
    const nachtlauf = erzeugeBatchNachtlauf({
      batch,
      hauptbuch: { lesen: (k) => buch.get(k) || null, schreiben: (k, v) => { buch.set(k, { ...v }); } },
      ablage: { speichern: (k, d) => { erg.set(k, d); } },
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      prozessSchalter: "an",
    });
    return { nachtlauf, betriebe, anbieter, buch, erg, uhr };
  }

  it("Schalter ist nur bei exakt '1' aktiv; inaktiv startet keinen Timer und liest keine Betriebe", async () => {
    for (const wert of [undefined, "", "0", "true", "ja", "an", " 1", "1 ", 1]) {
      expect(kiNachtlaufSchalterAn({ [KI_NACHTLAUF_SCHALTER_NAME]: wert }), String(wert)).toBe(false);
    }
    expect(kiNachtlaufSchalterAn({ [KI_NACHTLAUF_SCHALTER_NAME]: "1" })).toBe(true);

    const betriebeSpy = vi.fn(() => []);
    const erzeugeSpy = vi.fn();
    const takt = erzeugeBatchNachtlaufTakt({
      env: { [KI_NACHTLAUF_SCHALTER_NAME]: "true" },
      betriebe: betriebeSpy,
      erzeugeNachtlaufFn: erzeugeSpy,
    });
    expect(takt.starten()).toBe(false);
    expect(takt.status().gestartet).toBe(false);
    expect(await takt.einmal()).toMatchObject({ ok: true, ausgefuehrt: false, uebersprungen: true, grund: "schalter_aus" });
    expect(betriebeSpy).not.toHaveBeenCalled();
    expect(erzeugeSpy).not.toHaveBeenCalled();
    expect(batchNachtlaufTaktStarten({ env: {} })).toBe(false);
  });

  it("überspringt sauber bei geschlossenem Gateway oder geschlossenem Live-Gate (0 Aufrufe)", async () => {
    const betriebeSpy = vi.fn(() => []);
    const nlSpy = { laufen: vi.fn() };

    const ohneModus = erzeugeBatchNachtlaufTakt({
      env: { [KI_NACHTLAUF_SCHALTER_NAME]: "1" },
      nachtlauf: nlSpy,
      betriebe: betriebeSpy,
      gatePruefenFn: () => ({ offen: true }),
    });
    expect(await ohneModus.einmal()).toMatchObject({ ok: true, uebersprungen: true, grund: "gateway_aus" });

    const gateZu = erzeugeBatchNachtlaufTakt({
      env: envAn(),
      nachtlauf: nlSpy,
      betriebe: betriebeSpy,
    });
    expect(await gateZu.einmal()).toMatchObject({ ok: true, uebersprungen: true, grund: "live_gate_geschlossen" });
    expect(betriebeSpy).not.toHaveBeenCalled();
    expect(nlSpy.laufen).not.toHaveBeenCalled();
  });

  it("führt bei offenem Gate einmal je Tag idempotent aus (Wrapper um batch-nachtlauf.mjs)", async () => {
    const t = bauNachtlaufTest();
    let tag = new Date("2026-11-16T03:00:00Z");
    const logger = { log: vi.fn(), error: vi.fn() };
    const takt = erzeugeBatchNachtlaufTakt({
      env: envAn(),
      nachtlauf: t.nachtlauf,
      betriebe: () => t.betriebe,
      gatePruefenFn: () => ({ offen: true }),
      jetztFn: () => tag,
      logger,
    });

    const r1 = await takt.einmal();
    expect(r1).toMatchObject({ ok: true, ausgefuehrt: true, uebersprungen: false, grund: null, zeitUeberschritten: false });
    expect(r1.bericht).toMatchObject({ eingeplant: 3, fertig: 3, offen: 0, abbruch: null });
    expect(t.anbieter.aufrufe).toHaveLength(3);
    expect(t.erg.size).toBe(3);

    const r2 = await takt.einmal();
    expect(r2).toMatchObject({ ok: true, ausgefuehrt: false, uebersprungen: true, grund: "bereits_gelaufen" });
    expect(t.anbieter.aufrufe).toHaveLength(3);

    tag = new Date("2026-11-17T03:00:00Z");
    const r3 = await takt.einmal();
    expect(r3).toMatchObject({ ok: true, ausgefuehrt: true, grund: null });
    expect(t.anbieter.aufrufe).toHaveLength(6);
    expect(JSON.stringify([r1, r2, r3, logger.log.mock.calls, logger.error.mock.calls])).not.toMatch(/GeheimVorname|GeheimNachname|Haus m1/);
  });

  it("hält Überlappungssperre auch nach Max-Laufzeit-Guard bis zum echten Ende", async () => {
    let aufloesen;
    const laufen = vi.fn()
      .mockImplementationOnce(() => new Promise((resolve) => { aufloesen = resolve; }))
      .mockResolvedValueOnce({ eingeplant: 1, uebersprungen: 0, fertig: 1, offen: 0, aufgegeben: 0, entfallen: 0, abbruch: null });
    const logger = { log: vi.fn(), error: vi.fn() };
    const takt = erzeugeBatchNachtlaufTakt({
      env: envAn(),
      nachtlauf: { laufen },
      betriebe: () => [],
      gatePruefenFn: () => ({ offen: true }),
      maxLaufzeitMs: 60,
      logger,
    });

    const lauf1 = takt.einmal();
    await new Promise((r) => setTimeout(r, 10));
    expect(await takt.einmal()).toMatchObject({ ok: true, uebersprungen: true, grund: "laeuft_bereits" });
    expect(await lauf1).toMatchObject({ ok: false, ausgefuehrt: true, grund: "max_laufzeit", zeitUeberschritten: true });
    expect(takt.status().laeuft).toBe(true);
    expect(await takt.einmal()).toMatchObject({ ok: true, uebersprungen: true, grund: "laeuft_bereits" });
    expect(laufen).toHaveBeenCalledTimes(1);

    aufloesen({ eingeplant: 1, uebersprungen: 0, fertig: 1, offen: 0, aufgegeben: 0, entfallen: 0, abbruch: null });
    await new Promise((r) => setTimeout(r, 20));
    expect(takt.status().laeuft).toBe(false);
    expect(await takt.einmal()).toMatchObject({ ok: true, ausgefuehrt: true, grund: null });
    expect(laufen).toHaveBeenCalledTimes(2);
  });

  it("Wiederaufnahme bei teilweise offenen Einheiten & idempotentes starten()/stoppen()", async () => {
    let schlecht = true;
    const t = bauNachtlaufTest(() => {
      if (schlecht) throw new Error("Netz weg");
      return { text: "Aus den Fakten." };
    });
    const takt = erzeugeBatchNachtlaufTakt({
      env: envAn(),
      nachtlauf: t.nachtlauf,
      betriebe: () => t.betriebe,
      gatePruefenFn: () => ({ offen: true }),
      jetztFn: () => new Date("2026-11-16T03:00:00Z"),
      startMs: 60_000,
      taktMs: 60_000,
      logger: { log: () => {}, error: () => {} },
    });

    const r1 = await takt.einmal();
    expect(r1).toMatchObject({ ok: false, ausgefuehrt: true, grund: "teilweise_offen" });
    expect(r1.bericht.offen).toBe(3);

    schlecht = false;
    const r2 = await takt.einmal();
    expect(r2).toMatchObject({ ok: true, ausgefuehrt: true, grund: null });
    expect(r2.bericht).toMatchObject({ fertig: 3, offen: 0 });

    expect(takt.starten()).toBe(true);
    expect(takt.starten()).toBe(false);
    expect(takt.status().gestartet).toBe(true);
    takt.stoppen();
    takt.stoppen();
    expect(takt.status().gestartet).toBe(false);
    expect(await takt.einmal()).toMatchObject({ ok: true, uebersprungen: true, grund: "gestoppt" });
  });

  it("P33-W01: server.mjs verdrahtet batchNachtlaufTaktStarten/Stoppen fail-closed vor AUSFALL_START_TIMER und in beenden()", () => {
    const server = readFileSync(new URL("../server.mjs", import.meta.url), "utf8");
    expect(server).not.toMatch(/import\s*\{[^}]*\}\s*from\s*"\.\/server\/lib\/intelligence\//);
    expect(server).toMatch(
      /import\(pathToFileURL\(path\.join\(WURZEL,\s*"server\/lib\/intelligence\/transport\/batch-nachtlauf-takt\.mjs"\)\)\.href\)/,
    );
    expect(server).not.toMatch(/intelligence\/gateway/);
    expect(server).not.toMatch(/CENTRIC_KI_MODUS/);

    const startIdx = server.indexOf("m.batchNachtlaufTaktStarten(");
    const ausfallIdx = server.indexOf("let AUSFALL_START_TIMER = null;");
    const tarifStartIdx = server.indexOf("tarifRabattTaktStarten(");
    expect(tarifStartIdx).toBeGreaterThan(-1);
    expect(startIdx).toBeGreaterThan(tarifStartIdx);
    expect(ausfallIdx).toBeGreaterThan(startIdx);

    const blockStart = server.indexOf('if (process.env.CENTRIC_KI_NACHTLAUF_AN === "1")');
    expect(blockStart).toBeGreaterThan(tarifStartIdx);
    expect(startIdx).toBeGreaterThan(blockStart);
    const block = server.slice(blockStart, ausfallIdx);
    expect(block).toMatch(/if\s*\(\s*beendet\s*\)\s*return;/);
    expect(block).toMatch(
      /if\s*\(\s*m\.kiNachtlaufGateOffen\(process\.env\)\s*\)\s*\{\s*batchNachtlaufTaktStoppen\s*=\s*m\.batchNachtlaufTaktStoppen;\s*m\.batchNachtlaufTaktStarten\(\{\s*env:\s*process\.env\s*\}\);/,
    );

    const beendenStart = server.indexOf("function beenden(");
    const beendenEnde = server.indexOf('process.on("SIGTERM"', beendenStart);
    expect(beendenStart).toBeGreaterThan(-1);
    expect(beendenEnde).toBeGreaterThan(beendenStart);
    const beendenBlock = server.slice(beendenStart, beendenEnde);
    const tarifStopIdx = beendenBlock.indexOf("tarifRabattTaktStoppen()");
    const nachtStopIdx = beendenBlock.indexOf("if (batchNachtlaufTaktStoppen) batchNachtlaufTaktStoppen()");
    expect(tarifStopIdx).toBeGreaterThan(-1);
    expect(nachtStopIdx).toBeGreaterThan(tarifStopIdx);
  });

  it("P33-W01: Start/Stopp fail-closed bei ausgeschaltetem Schalter oder geschlossenem Gate (0 Netzaufrufe)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const betriebeSpy = vi.fn(() => []);
    const logger = { log: vi.fn(), error: vi.fn() };

    for (const env of [
      {},
      { [KI_NACHTLAUF_SCHALTER_NAME]: "0", [envSchluessel]: "an" },
      { [KI_NACHTLAUF_SCHALTER_NAME]: "true", [envSchluessel]: "an" },
      { [KI_NACHTLAUF_SCHALTER_NAME]: " 1", [envSchluessel]: "an" },
    ]) {
      expect(batchNachtlaufTaktStarten({ env, betriebe: betriebeSpy, logger })).toBe(false);
    }

    const ohneModus = erzeugeBatchNachtlaufTakt({
      env: { [KI_NACHTLAUF_SCHALTER_NAME]: "1" },
      betriebe: betriebeSpy,
      startMs: 60_000,
      taktMs: 60_000,
      logger,
    });
    expect(await ohneModus.einmal()).toMatchObject({ ok: true, ausgefuehrt: false, uebersprungen: true, grund: "gateway_aus" });
    ohneModus.stoppen();

    const gateZu = erzeugeBatchNachtlaufTakt({
      env: envAn(),
      betriebe: betriebeSpy,
      startMs: 60_000,
      taktMs: 60_000,
      logger,
    });
    expect(await gateZu.einmal()).toMatchObject({ ok: true, ausgefuehrt: false, uebersprungen: true, grund: "live_gate_geschlossen" });
    gateZu.stoppen();

    batchNachtlaufTaktStoppen();
    batchNachtlaufTaktStoppen();
    expect(betriebeSpy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(logger.log).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });
});
