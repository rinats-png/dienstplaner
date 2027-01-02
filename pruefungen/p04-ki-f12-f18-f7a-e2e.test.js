// zeit-ok: E2E-Prüfung mit echten HTTP-Handlern, fester Test-Uhr für Fachmodule und Session-Ablauf über Server-Zeit
/* ==========================================================================
   P04 — Synthetischer E2E-Nachweis: 54-F12, 54-F13, 54-F14, 54-F15,
         54-F16, 54-F17, 54-F18, 55-F7A + batch-nachtlauf + UB-03-Aktivierung

   Prüft strikt ohne echtes Netz, ohne echte Schlüssel, ohne Kundendaten:
     1. UB-03-Katalog (alle 8 IDs), geschlossene Standard-Gates
        (`ALTPLAN_UPLOAD_AN === false`, `CENTRIC_KI_ANBIETER_LIVE` aus,
        `CENTRIC_ALTPLAN_VORSCHAU` aus, `CENTRIC_LEITSTAND_HINWEISE` aus).
     2. 54-F12: `abschlussPruefliste` (`leitstand-hinweise.mjs`),
        `leitstandMitDispatcher` (inkl. neuem `rohMandant`-Abgleich &
        Pre-Call-Sperrlistenprüfung, 0 PII, ehrliche `nichtBewertet`),
        HTTP `POST/GET /api/leitstand-hinweise` (fail-closed) und
        `batch-nachtlauf.mjs` (inkl. Fix: Hauptbuch-Schreibfehler zählt als
        `offen`, nicht `fertig`).
     3. 54-F13: WP-I8/I9 (`konflikteAufteilen`, `vorgabeErfuellungJeMonat`,
        `variantenVergleich`), `planvorschlagMitDispatcher` (inkl. neuem
        `rohMandant`/`sperrliste`-PII-Schutz vor und nach Aufruf),
        HTTP `POST /api/planvorschlag-erklaerung` (deterministischer Rückfall,
        Mock-Dispatcher, PII-Leck blockiert).
     4. 54-F14: HTTP `POST /api/personalansatz` (`funktion: "F14"`) mit
        Deterministik, Mock-Dispatcher, 0 PII & RBAC/Gate-Sperren.
     5. 54-F15: `aenderungsuebersicht` (Mock-Dispatcher, PII-Leck blockiert,
        deterministischer Rückfall) und `meineAenderungen` (MA sieht nur
        eigene veröffentlichte Zeilen, 0 Modellaufrufe).
     6. 54-F16 & 54-F17: HTTP `POST /api/regel-uebersetzen` &
        `POST /api/regel-konflikte` (Gesundheitsbegriff abgelehnt mit 0
        Dispatcher-Aufrufen, konfliktfreier F17 mit 0 Aufrufen, Mock-HTTP-Pfad
        mit synthetischem Live-Gate, 0 PII, deterministischer Rückfall).
     7. 54-F18: HTTP `POST /api/gutachten` & `begutachten` (Deterministik,
        Mock-Dispatcher, PII-Leck & Sperrwörter blockiert, `rohMandant`-Mismatch
        fail-closed, 2FA-Nachprüfung in `frischFrei`).
     8. 55-F7A: `altplanZeilenAusTabelle` (Liste & Matrix, `jahr_fehlt`,
        `spalten_mehrdeutig`), `altplanTabelleMaskieren` + `f7aPaketPruefen`,
        HTTP `POST /api/altplan-vorschau` (UB-03-Aktivierungsschritte,
        `ALTPLAN_UPLOAD_AN === false`, Mock-Dispatcher, 0 Rohzellen/PII/
        Abwesenheitsgründe in Antwort & 2FA-Nachprüfung).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { GEMINI_ENV_NAMEN, GEMINI_FUNKTIONS_KATALOG_19 } from "../server/lib/intelligence/transport/gemini-status.mjs";
import { ALTPLAN_UPLOAD_AN } from "../server/funktionen/altplan-upload.mjs";
import { BERICHT_RANGFOLGE, AUSSAGE_VORSCHLAG } from "../server/lib/engine/erfuellungsbericht.mjs";
import { PLANERTEXT_AN } from "../server/lib/planer-erklaerung.mjs";
import { abschlussPruefliste, LEITSTAND_NICHT_BEWERTET } from "../server/lib/leitstand-hinweise.mjs";
import { leitstandMitDispatcher } from "../server/lib/intelligence/funktionen/leitstand-fakten.mjs";
import { erzeugeBatchNachtlauf, erzeugeNachtlaufSpeicher } from "../server/lib/intelligence/funktionen/batch-nachtlauf.mjs";
import { erzeugeBatchLauf } from "../server/lib/intelligence/funktionen/batch-lauf.mjs";
import { planvorschlagMitDispatcher } from "../server/lib/intelligence/funktionen/planvorschlag-fakten.mjs";
import { konflikteAufteilen, vorgabeErfuellungJeMonat, variantenVergleich } from "../src/lib/planer-bericht.js";
import { aenderungsstandErzeugen, aenderungsuebersicht, meineAenderungen } from "../server/lib/intelligence/funktionen/aenderungsuebersicht.mjs";
import { begutachten } from "../server/lib/intelligence/funktionen/gutachten.mjs";
import { altplanZeilenAusTabelle } from "../server/lib/intelligence/funktionen/altplan-tabelle.mjs";
import { altplanTabelleMaskieren, f7aPaketPruefen } from "../server/lib/intelligence/funktionen/altplan-maskierung.mjs";
import { satzUebersetzen } from "../server/lib/regel-satz.mjs";
import { sperrlisteBilden } from "../server/lib/intelligence/leckpruefung.mjs";

const WIRT = "127.0.0.1:3000";
const HEUTE = "2026-12-26";
const YM = "2099-03";
const AM = "2026-12-01T08:00:00.000Z";
const TEST_KEY = ["synth", "p04", "nur", "lokal", "0123456789abcdef"].join("-");
const SCHALTER_AN = Object.freeze({ prozess: () => "an", laufzeit: () => "an" });
const PII_NAME = "Klara-Geheimname";
const PII_NACHNAME = "Sonderfeldx9";
const PII_MAIL = "klara.sonderfeld@example.invalid";

const ENV_RESET = [
  "CENTRIC_LEITSTAND_HINWEISE",
  "CENTRIC_ALTPLAN_VORSCHAU",
  "CENTRIC_PERSONALANSATZ_AN",
  "CENTRIC_GUTACHTEN_AN",
  "CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT",
  "CENTRIC_KI_MODUS",
  "CENTRIC_KI_NOTSCHALTER",
  GEMINI_ENV_NAMEN.liveSchalter,
  GEMINI_ENV_NAMEN.schluessel,
  GEMINI_ENV_NAMEN.endpunkt,
  GEMINI_ENV_NAMEN.avvDatum,
  GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro,
  GEMINI_ENV_NAMEN.profil,
  GEMINI_ENV_NAMEN.globalFreigabe,
  GEMINI_ENV_NAMEN.verfuegbaresGuthabenEuro,
  GEMINI_ENV_NAMEN.entwicklungsReserveEuro,
  GEMINI_ENV_NAMEN.tagesbudgetGesamtEuro,
  GEMINI_ENV_NAMEN.projektObergrenzeEuro,
  GEMINI_ENV_NAMEN.fensterBudgetEuro,
];

const kiAlleAn = () => ({
  betrieb: { an: true, am: AM, vonRolle: "leitung" },
  betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
  funktionen: Object.fromEntries(
    ["F4", "F10", "F11", "F12", "F13", "F14", "F15", "F16", "F17", "F18", "F7A"].map((f) => [
      f,
      { an: true, am: AM, vonRolle: "leitung" },
    ]),
  ),
});

function synthBetrieb(id, extra = {}) {
  const { kiSteuerung = kiAlleAn(), vorgaben = [], tarif = "enterprise" } = extra;
  return {
    id,
    name: `Klinik ${id}`,
    status: "aktiv",
    bundesland: "HB",
    tarif,
    einheiten: [{ id: "e1", name: "Station Nord" }, { id: "e2", name: "Station Sued" }],
    standorte: [],
    zyklus: { wochen: 1, tage: ["F", "F", "F", "F", "F", "-", "-"] },
    dienstarten: [
      { id: "F", kurz: "F", name: "Fruehdienst", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 1, so: 1 } },
      { id: "N", kurz: "N", name: "Nachtdienst", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    ],
    qualifikationen: [{ id: "q-fk", name: "Fachkraft" }],
    vorgaben,
    personen: [
      { id: "lt", vorname: "Elfriede", nachname: "Leitungtest", personalnummer: "900001", rolle: "leitung", bereich: "ALLE", status: "aktiv", email: "leitung@example.invalid", eintritt: "2020-01-01", wochenstunden: 38.5, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "pl", vorname: "Dietmar", nachname: "Planertest", personalnummer: "900002", rolle: "planer", bereich: "ALLE", status: "aktiv", email: "", eintritt: "2020-01-01", wochenstunden: 38.5, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "ma", vorname: "Mira", nachname: "Teamtest", personalnummer: "100001", rolle: "mitarbeiter", bereich: "e1", status: "aktiv", email: "mira@example.invalid", eintritt: "2020-01-01", wochenstunden: 38.5, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "ma2", vorname: PII_NAME, nachname: PII_NACHNAME, personalnummer: "200002", rolle: "mitarbeiter", bereich: "e2", status: "aktiv", email: PII_MAIL, eintritt: "2020-01-01", wochenstunden: 38.5, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] },
      { id: "br", vorname: "Gundula", nachname: "Rattest", personalnummer: "900003", rolle: "betriebsrat", bereich: "e1", status: "aktiv", email: "", eintritt: "2020-01-01", wochenstunden: 38.5, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    ],
    abweichungen: { "ma|2099-03-03": "F" },
    abwesenheiten: [],
    erfassung: {},
    einstempeln: {},
    anfragen: [{ id: "a-1", typ: "tausch", status: "offen", von: "2026-12-20", personId: "ma" }],
    nachrichten: [],
    bestaetigungen: [],
    einstellungen: { ruhezeit: 11, maxFolge: 6, ...(kiSteuerung ? { kiSteuerung } : {}) },
  };
}

function baueBericht(opt = {}) {
  const ym = opt.ym || YM;
  const offen = opt.offen ?? 2;
  const voll = 20 - offen;
  const konflikte = Array.from({ length: opt.konfliktAnzahl ?? offen }, (_, i) => ({
    datum: `2099-03-${String(i + 1).padStart(2, "0")}`,
    dienstId: "F",
    art: "besetzung",
    fehlt: 1,
    qualFehlt: false,
    fehlendeQualifikationen: [],
    ursache: "direktMoeglich",
    regeln: [],
    wegeStatus: "keine",
    wege: [],
  }));
  const kat = (kategorie, extra) => ({ kategorie, rang: BERICHT_RANGFOLGE.indexOf(kategorie), ...extra });
  const np = (kategorie, status, extra = {}) => kat(kategorie, { umfang: "vorschlag", bestandGeprueft: false, geprueft: 12, verletzt: 0, status, ...extra });
  return {
    ok: true,
    ym,
    startwert: 1,
    massgeblich: { kategorie: offen ? "besetzung" : "soll", status: offen ? "offen" : "erfuellt" },
    erstesProblem: offen ? { kategorie: "besetzung", status: "offen" } : null,
    zusammenfassung: {
      eigeneEinteilungen: 12,
      stellen: { gesamt: 20, voll, offen, bedarfOffen: 0 },
      konflikte: { gesamt: konflikte.length, gelistet: konflikte.length, abgeschnitten: false, mitWegen: 0, wegeUnvollstaendig: 0, ursacheUnvollstaendig: 0 },
    },
    kategorien: [
      np("gesetz", "erfuellt", { aussage: AUSSAGE_VORSCHLAG }),
      kat("qualifikation", { stellen: 2, offen: 0, status: "erfuellt" }),
      kat("besetzung", { stellen: 20, voll, offen, bedarf: 20, fehlt: offen, bedarfOffen: 0, status: offen ? "offen" : "erfuellt" }),
      np("muss", "erfuellt", { vorgaben: 1, aussage: AUSSAGE_VORSCHLAG }),
      np("soll", "erfuellt", { verletzt: 0, vorgaben: 1, aussage: AUSSAGE_VORSCHLAG }),
      kat("verteilung", {
        nachgelagert: true,
        status: "erfuellt",
        erfuellt: 1,
        verletzt: 0,
        nichtBewertbar: 0,
        vorgaben: [{ vorgabeId: "vt-1", staerke: "soll", status: "erfuellt", spannweite: 2, maxAbweichung: 1, personen: 6 }],
      }),
      kat("wunsch", {
        status: "erfuellt",
        vorgaben: [{ vorgabeId: "wu-1", staerke: "wunsch", status: "erfuellt", erfuellt: 5, nichtErfuellt: 1, unbekannt: 0, personen: 6 }],
      }),
    ],
    konflikte,
  };
}

function mockDispatcher(text, extra = {}) {
  const ausfuehren = vi.fn(async () => ({
    ok: true,
    modus: "gemini_gateway",
    ergebnis: {
      status: "fertig",
      ergebnis: { text },
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true, ...extra.kennzeichnung },
    },
  }));
  return { status: () => ({ bereit: extra.bereit ?? true }), ausfuehren };
}

function liveGateEnvSetzen() {
  process.env[GEMINI_ENV_NAMEN.liveSchalter] = "ja";
  process.env[GEMINI_ENV_NAMEN.schluessel] = TEST_KEY;
  process.env[GEMINI_ENV_NAMEN.endpunkt] = "gemini_generate";
  process.env[GEMINI_ENV_NAMEN.avvDatum] = "2026-12-24";
  process.env[GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro] = "70";
  process.env[GEMINI_ENV_NAMEN.profil] = "qualitaet";
  process.env[GEMINI_ENV_NAMEN.globalFreigabe] = "ja";
  process.env[GEMINI_ENV_NAMEN.verfuegbaresGuthabenEuro] = "111.06";
  process.env[GEMINI_ENV_NAMEN.entwicklungsReserveEuro] = "41.06";
  process.env[GEMINI_ENV_NAMEN.tagesbudgetGesamtEuro] = "5";
  process.env[GEMINI_ENV_NAMEN.projektObergrenzeEuro] = "70";
  process.env[GEMINI_ENV_NAMEN.fensterBudgetEuro] = "2.5";
}

function mapStore() {
  const daten = new Map();
  return {
    daten,
    get: async (k) => (daten.has(k) ? structuredClone(daten.get(k)) : null),
    setJSON: async (k, v) => { daten.set(k, structuredClone(v)); },
    delete: async (k) => { daten.delete(k); },
    list: async ({ prefix = "" } = {}) => ({
      blobs: [...daten.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })),
    }),
  };
}

let wurzel, getStore, B, schutz, datenHandler, altplanHandler, f13Handler, f14Handler, f15Handler, regelHandler, gutachtenHandler;
let kontoSchreiben, ablageSchluessel, sitzungAnlegen, standSchreiben, origEnv = {}, origGrenzen = {}, nr = 0;
const T = {};
const KONFLIKTE = [
  { id: "z-min-n", name: "Min Nacht", status: "aktiv", regelart: "zaehlregel", parameter: { ereignis: "N", fenster: { art: "kalendermonat" }, richtung: "mindestens", grenze: 10 }, geltung: { art: "betrieb" }, staerke: "muss", prioritaet: 1, grundlage: { art: "hausregel" } },
  { id: "z-max-n", name: "Max Nacht", status: "aktiv", regelart: "zaehlregel", parameter: { ereignis: "N", fenster: { art: "kalendermonat" }, richtung: "hoechstens", grenze: 4 }, geltung: { art: "betrieb" }, staerke: "muss", prioritaet: 1, grundlage: { art: "hausregel" } },
];

async function httpAufruf(handler, pfad, { methode = "POST", rumpf, token, kontext = {} } = {}) {
  nr += 1;
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.44.${Math.floor(nr / 250)}.${nr % 250}`,
  };
  if (methode !== "GET") headers["content-type"] = "application/json";
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await handler(new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
  }), kontext);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, json, text };
}

async function tokenAnlegen(code, rolle, person, mandantId, raum = "p04r1", extra = {}) {
  await kontoSchreiben(getStore({ name: "centric", consistency: "strong" }), ablageSchluessel(code), {
    name: `${rolle}-${person}`,
    bestand: raum,
    rolle,
    person,
    betrieb: 0,
    mandantId,
    angelegt: "2026-01-01T00:00:00.000Z",
    ...extra,
  });
  const login = await httpAufruf(datenHandler, "/api/anmelden", { rumpf: { zugangscode: code } });
  expect(login.status, login.text).toBe(200);
  return login.json.token;
}

beforeAll(async () => {
  for (const k of [...ENV_RESET, "CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER"]) origEnv[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p04-e2e-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-p04-nur-zum-pruefen-0123456789";

  ({ getStore } = await import("../server/lib/ablage.mjs"));
  B = await import("../server/lib/bestand.mjs");
  schutz = await import("../server/lib/schutz.mjs");
  for (const k of ["altplanvorschau", "gutachten", "personalansatz", "planaenderungen"]) {
    if (schutz.GRENZEN[k]) {
      origGrenzen[k] = { ...schutz.GRENZEN[k] };
      schutz.GRENZEN[k] = { ...schutz.GRENZEN[k], versuche: 100000 };
    }
  }
  datenHandler = (await import("../server/funktionen/daten.mjs")).default;
  altplanHandler = (await import("../server/funktionen/altplan.mjs")).altplanBehandeln;
  f13Handler = (await import("../server/funktionen/planvorschlag-erklaerung.mjs")).planvorschlagErklaerungBehandeln;
  f14Handler = (await import("../server/funktionen/personalansatz.mjs")).personalansatzBehandeln;
  f15Handler = (await import("../server/funktionen/planaenderungen.mjs")).planaenderungenBehandeln;
  regelHandler = (await import("../server/funktionen/regel-erklaerer.mjs")).regelErklaererBehandeln;
  gutachtenHandler = (await import("../server/funktionen/gutachten.mjs")).gutachtenBehandeln;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  ({ standSchreiben } = await import("../server/lib/aenderungsstand.mjs"));

  const store = getStore({ name: "centric", consistency: "strong" });
  await B.bestandSchreiben(store, "p04r1", { version: 9, mandanten: [synthBetrieb("m-a", { vorgaben: KONFLIKTE })] }, { durch: "P04Test" });
  await B.bestandSchreiben(store, "p04r2", { version: 9, mandanten: [synthBetrieb("m-b", { kiSteuerung: null })] }, { durch: "P04Test" });

  T.lt = await tokenAnlegen("P04L-AAAA-0001", "leitung", "lt", "m-a");
  T.pl = await tokenAnlegen("P04P-AAAA-0002", "planer", "pl", "m-a");
  T.ma = await tokenAnlegen("P04M-AAAA-0003", "mitarbeiter", "ma", "m-a");
  T.ltOff = await tokenAnlegen("P04L-BBBB-0004", "leitung", "lt", "m-b", "p04r2");
}, 60000);

afterEach(() => {
  for (const k of ENV_RESET) {
    if (origEnv[k] === undefined) delete process.env[k];
    else process.env[k] = origEnv[k];
  }
  vi.restoreAllMocks();
});

afterAll(async () => {
  for (const [k, v] of Object.entries(origGrenzen)) schutz.GRENZEN[k] = v;
  for (const [k, v] of Object.entries(origEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  await rm(wurzel, { recursive: true, force: true });
});

describe("UB-03 Aktivierungspfad & Standard-Sperren", () => {
  it("führt alle 8 Funktions-IDs im GEMINI_FUNKTIONS_KATALOG_19 und hält ALTPLAN_UPLOAD_AN geschlossen", () => {
    const ids = new Set(GEMINI_FUNKTIONS_KATALOG_19.map((e) => e.id));
    for (const id of ["54-F12", "54-F13", "54-F14", "54-F15", "54-F16", "54-F17", "54-F18", "55-F7A"]) {
      expect(ids.has(id), id).toBe(true);
    }
    expect(ALTPLAN_UPLOAD_AN).toBe(false);
    expect(PLANERTEXT_AN).toBe(true);
    expect(process.env[GEMINI_ENV_NAMEN.liveSchalter]).toBeUndefined();
  });
});

describe("54-F12: Abschluss-Assistent, leitstand-hinweise, HTTP & batch-nachtlauf", () => {
  it("rechnet abschlussPruefliste deterministisch mit nichtBewertet und schützt leitstandMitDispatcher mit rohMandant vor Pre-Call- & Output-PII", async () => {
    const voll = synthBetrieb("m-a");
    const gefiltert = { ...voll, personen: voll.personen.filter((p) => p.id !== "ma2") };
    const liste = abschlussPruefliste(voll, "2026-12");
    expect(liste.ok).toBe(true);
    expect(liste.nichtBewertet).toEqual([...LEITSTAND_NICHT_BEWERTET.F12]);
    expect(liste.punkte.some((p) => p.art === "tausch_offen" && p.anzahl === 1)).toBe(true);
    expect(JSON.stringify(liste)).not.toContain(PII_NAME);

    // Mismatched rohMandant.id -> fail-closed, 0 dispatcher calls
    const spyMismatch = mockDispatcher("1 Tausch offen.");
    const rMismatch = await leitstandMitDispatcher({
      dispatcher: spyMismatch,
      sitzung: { rolle: "leitung", person: "lt", bestand: "p04r1", betrieb: 0 },
      funktion: "F12",
      sicht: gefiltert,
      rohMandant: synthBetrieb("m-anderer"),
      zeitraum: { von: "2026-12-01", bis: "2026-12-31" },
      heute: HEUTE,
    });
    expect(rMismatch.ok).toBe(true);
    expect(rMismatch.zusammenfassung).toBeNull();
    expect(spyMismatch.ausfuehren).not.toHaveBeenCalled();

    // Cross-unit PII only present in rohMandant -> blocked before returning
    const spyLeak = mockDispatcher(`Hinweis: 1 Tausch offen bei ${PII_NAME} ${PII_NACHNAME}.`);
    const rLeak = await leitstandMitDispatcher({
      dispatcher: spyLeak,
      sitzung: { rolle: "leitung", person: "lt", bestand: "p04r1", betrieb: 0 },
      funktion: "F12",
      sicht: gefiltert,
      rohMandant: voll,
      zeitraum: { von: "2026-12-01", bis: "2026-12-31" },
      heute: HEUTE,
    });
    expect(rLeak.zusammenfassung).toBeNull();
    expect(spyLeak.ausfuehren).toHaveBeenCalledTimes(1);

    // Invalid rohMandant IDs (empty string, whitespace, object, NaN) -> fail-closed, 0 dispatcher calls
    for (const badId of ["", "   ", {}, Number.NaN]) {
      const spyBad = mockDispatcher("1 Tausch offen.");
      const rBad = await leitstandMitDispatcher({
        dispatcher: spyBad,
        sitzung: { rolle: "leitung", person: "lt", bestand: "p04r1", betrieb: 0 },
        funktion: "F12",
        sicht: gefiltert,
        rohMandant: { ...voll, id: badId },
        zeitraum: { von: "2026-12-01", bis: "2026-12-31" },
        heute: HEUTE,
      });
      expect(rBad.zusammenfassung).toBeNull();
      expect(spyBad.ausfuehren).not.toHaveBeenCalled();
    }

    // Clean summary passes
    const spyOk = mockDispatcher("1 Tausch offen; Zuschlagszuordnung nicht bewertet.");
    const rOk = await leitstandMitDispatcher({
      dispatcher: spyOk,
      sitzung: { rolle: "leitung", person: "lt", bestand: "p04r1", betrieb: 0 },
      funktion: "F12",
      sicht: gefiltert,
      rohMandant: voll,
      zeitraum: { von: "2026-12-01", bis: "2026-12-31" },
      heute: HEUTE,
    });
    expect(rOk.zusammenfassung?.verfuegbar).toBe(true);
    expect(rOk.zusammenfassung?.kennzeichnung).toEqual({ kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true });
  });

  it("batch-nachtlauf läuft synthetisch über 2 Betriebe, isoliert Pausen und zählt fehlgeschlagenes Hauptbuch-fertig als offen", async () => {
    const store = mapStore();
    const sperrliste = sperrlisteBilden(synthBetrieb("m-a"), { raum: "p04r1" });
    const speicher = erzeugeNachtlaufSpeicher({ store, jetzt: () => Date.parse("2026-12-26T02:00:00Z"), sperrlisteFuer: () => sperrliste });
    const limits = {
      konfig: () => ({ tagesCredits: 100 }),
      stand: () => ({ credits: { rest: 50, verbraucht: 0 }, tagesRest: 50, budget: { restMikroEuro: 100_000 } }),
      gesamtStand: () => ({ creditsTag: 0 }),
    };
    const batch = erzeugeBatchLauf({
      dispatcher: {
        status: () => ({ bereit: true }),
        ausfuehren: async ({ funktion }) => ({
          ok: true,
          modus: "gemini_gateway",
          ergebnis: {
            status: "fertig",
            ergebnis: { text: `Entwurf ${funktion}: 1 Hinweis.` },
            kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
          },
        }),
      },
      limits,
      kostenMaxJeStufe: () => 1000,
      schalter: SCHALTER_AN,
      funktionenFreigegeben: ["F4", "F11", "F12"],
      jetzt: () => Date.parse("2026-12-26T02:00:00Z"),
    });

    const aktiv = synthBetrieb("m-a");
    const pausiert = synthBetrieb("m-b", { kiSteuerung: { ...kiAlleAn(), pause: { an: true, am: AM } } });
    const lauf = erzeugeBatchNachtlauf({
      batch,
      hauptbuch: speicher.hauptbuch,
      ablage: speicher.ablage,
      schalter: SCHALTER_AN,
      prozessSchalter: "an",
      funktionen: ["F12"],
      jetzt: () => Date.parse("2026-12-26T02:00:00Z"),
    });
    const r1 = await lauf.laufen({
      heute: HEUTE,
      betriebe: () => [
        { bestand: "p04r1", betrieb: 0, mandant: aktiv, sicht: aktiv },
        { bestand: "p04r2", betrieb: 0, mandant: pausiert, sicht: pausiert },
      ],
    });
    expect(r1).toMatchObject({ eingeplant: 1, fertig: 1, offen: 0, entfallen: 1, abbruch: null });
    expect(JSON.stringify([...store.daten.values()])).not.toContain(PII_NAME);

    // Ledger write failure on "fertig" must count as offen, not fertig
    const kaputtSchreiben = vi.fn(async (_e, eintrag) => {
      if (eintrag.status === "fertig") throw new Error("io");
    });
    const kaputtesBuch = {
      lesen: async () => null,
      schreiben: kaputtSchreiben,
    };
    const laufKaputt = erzeugeBatchNachtlauf({
      batch,
      hauptbuch: kaputtesBuch,
      ablage: { speichern: async () => {} },
      schalter: SCHALTER_AN,
      prozessSchalter: "an",
      funktionen: ["F12"],
      jetzt: () => Date.parse("2026-12-26T02:00:00Z"),
    });
    const rKaputt = await laufKaputt.laufen({
      heute: HEUTE,
      betriebe: () => [{ bestand: "p04r1", betrieb: 0, mandant: aktiv, sicht: aktiv }],
    });
    expect(rKaputt).toMatchObject({ eingeplant: 1, fertig: 0, offen: 1, abbruch: null });
    expect(kaputtSchreiben).toHaveBeenCalledWith(expect.any(String), { status: "fertig", versuche: 1 });
  });

  it("HTTP GET/POST /api/leitstand-hinweise bleibt ohne Schalter/Gate fail-closed", async () => {
    const aus = await httpAufruf(datenHandler, "/api/leitstand-hinweise?funktion=F12", { methode: "GET", token: T.lt });
    expect(aus.status).toBe(404);

    process.env.CENTRIC_LEITSTAND_HINWEISE = "true";
    const postOk = await httpAufruf(datenHandler, "/api/leitstand-hinweise", { token: T.lt, rumpf: { art: "abschluss", ym: "2026-12" } });
    expect(postOk.status).toBe(200);
    expect(postOk.json.ok).toBe(true);
    expect(postOk.text).not.toContain(PII_NAME);

    const getOhneModus = await httpAufruf(datenHandler, "/api/leitstand-hinweise?funktion=F12", { methode: "GET", token: T.lt });
    expect(getOhneModus.status).toBe(404);
  });
});

describe("54-F13: Planvorschlag WP-I8/I9, PII-Sperrliste & HTTP", () => {
  it("prüft WP-I8/I9-Konfliktaufteilung, Vorgaben je Monat und Variantenvergleich ohne Prozente", () => {
    const basis = baueBericht({ konfliktAnzahl: 6, offen: 6 });
    const geteilt = konflikteAufteilen(basis.konflikte);
    expect(geteilt.eingeklappt).toBe(true);
    expect(geteilt.sichtbar).toHaveLength(5);
    expect(geteilt.weitere).toHaveLength(1);
    const vm = vorgabeErfuellungJeMonat(basis, synthBetrieb("m-a"), YM);
    expect(vm.verfuegbar).toBe(true);
    const vg = variantenVergleich(
      [
        { schluessel: "ausgewogen", bericht: basis },
        { schluessel: "stabil", bericht: baueBericht({ offen: 1, konfliktAnzahl: 1 }) },
      ],
      synthBetrieb("m-a"),
      YM,
    );
    expect(vg.spalten).toHaveLength(2);
    expect(JSON.stringify(vg)).not.toMatch(/%|score/i);
  });

  it("planvorschlagMitDispatcher + HTTP /api/planvorschlag-erklaerung sperren PII aus rohMandant und fallen deterministisch zurück", async () => {
    const m = synthBetrieb("m-a");
    const bericht = baueBericht({ offen: 2, konfliktAnzahl: 2 });
    const dispLeak = mockDispatcher(`Vorschlag enthält 2 offene Stellen bei ${PII_NAME} ${PII_NACHNAME}.`);
    const rLeak = await planvorschlagMitDispatcher({
      sitzung: { rolle: "leitung", person: "lt", bestand: "p04r1", betrieb: 0 },
      bericht,
      freigegeben: true,
      planertextFreigegeben: true,
      kiSteuerung: m.einstellungen.kiSteuerung,
      dispatcher: dispLeak,
      rohMandant: m,
    });
    expect(rLeak.ok).toBe(true);
    expect(rLeak.zusammenfassung).toBeNull();
    expect(dispLeak.ausfuehren).toHaveBeenCalledTimes(1);

    // Missing both sperrliste & rohMandant, empty/mismatched rohMandant.id, or pre-call PII in bericht -> 0 calls
    const dispSpy = mockDispatcher("Es gibt 2 offene Stellen.");
    for (const opts of [
      {},
      { rohMandant: null },
      { rohMandant: { ...m, id: "" } },
      { rohMandant: m, sitzung: { rolle: "leitung", person: "lt", bestand: "p04r1", betrieb: 0, mandantId: "m-anderer" } },
      { rohMandant: m, bericht: { ...bericht, notiz: `${PII_NAME} ${PII_NACHNAME}` } },
    ]) {
      const rFail = await planvorschlagMitDispatcher({
        sitzung: { rolle: "leitung", person: "lt", bestand: "p04r1", betrieb: 0 },
        bericht,
        freigegeben: true,
        planertextFreigegeben: true,
        kiSteuerung: m.einstellungen.kiSteuerung,
        dispatcher: dispSpy,
        ...opts,
      });
      expect(rFail.zusammenfassung).toBeNull();
    }
    expect(dispSpy.ausfuehren).not.toHaveBeenCalled();

    // HTTP route blocks PII leak via frisch.mandant and preserves deterministic result
    const httpDispLeak = mockDispatcher(`Vorschlag enthält 2 offene Stellen bei ${PII_NAME} ${PII_NACHNAME}.`);
    const httpLeak = await httpAufruf(
      (req, ctx) => f13Handler(req, true, ctx),
      "/api/planvorschlag-erklaerung",
      { token: T.lt, rumpf: { bericht }, kontext: { dispatcher: httpDispLeak } },
    );
    expect(httpLeak.status).toBe(200);
    expect(httpLeak.json.ok).toBe(true);
    expect(httpLeak.json.zusammenfassung).toBeNull();
    expect(httpLeak.text).not.toContain(PII_NAME);
    expect(httpDispLeak.ausfuehren).toHaveBeenCalledTimes(1);

    // Clean mock HTTP response succeeds
    const httpOk = await httpAufruf(
      (req, ctx) => f13Handler(req, true, ctx),
      "/api/planvorschlag-erklaerung",
      { token: T.lt, rumpf: { bericht, ym: YM }, kontext: { dispatcher: dispSpy } },
    );
    expect(httpOk.status).toBe(200);
    expect(httpOk.json.zusammenfassung?.verfuegbar).toBe(true);
  });
});

describe("54-F14: Was-wäre-wenn HTTP", () => {
  it("liefert deterministische Simulation, blockiert PII im Mock-Dispatcher und sperrt MA/deaktivierte Betriebe", async () => {
    process.env.CENTRIC_PERSONALANSATZ_AN = "true";
    const rumpf = { funktion: "F14", von: "2027-01-04", tage: 7, parameter: { mindestbesetzung: 1 } };
    const f14Route = (req, ctx) => f14Handler(req, true, ctx);
    const det = await httpAufruf(f14Route, "/api/personalansatz", { token: T.lt, rumpf });
    expect(det.status, det.text).toBe(200);
    expect(det.json.ok).toBe(true);
    expect(det.json.kiGestuetzt).toBe(false);
    expect(det.text).not.toContain(PII_NAME);

    const maDenied = await httpAufruf(f14Route, "/api/personalansatz", { token: T.ma, rumpf });
    expect(maDenied.status).toBe(403);

    const offDenied = await httpAufruf(f14Route, "/api/personalansatz", { token: T.ltOff, rumpf });
    expect(offDenied.status).toBe(404);

    const leakDisp = mockDispatcher(`Mehrbedarf bei ${PII_NAME} ${PII_NACHNAME}.`);
    const mitLeak = await httpAufruf(f14Route, "/api/personalansatz", {
      token: T.lt,
      rumpf,
      kontext: { dispatcher: leakDisp },
    });
    expect(mitLeak.status, mitLeak.text).toBe(200);
    expect(mitLeak.json.kiGestuetzt).toBe(false);
    expect(mitLeak.text).not.toContain(PII_NAME);
    expect(leakDisp.ausfuehren).toHaveBeenCalledTimes(1);
  });
});

describe("54-F15: Änderungsübersicht & Mitarbeiter-Isolation", () => {
  it("vergleicht Änderungen mit PII-Filterung für Leitung und sperrt Modellaufrufe für Mitarbeitende", async () => {
    const vorher = synthBetrieb("m-a");
    vorher.abweichungen = {};
    const jetzt = synthBetrieb("m-a");
    const bestandJetzt = { version: 9, mandanten: [jetzt] };
    const bestandVorher = { version: 9, mandanten: [vorher] };

    const dispLeak = mockDispatcher(`Änderung am 03.03.2099 betrifft ${PII_NAME} ${PII_NACHNAME}.`);
    const rFull = await aenderungsuebersicht({
      sitzung: { rolle: "leitung", person: "lt", bestand: "p04r1", betrieb: 0 },
      anfrage: { zeitraum: { von: "2099-03-01", bis: "2099-03-07" } },
      heute: HEUTE,
      ladeBestand: async () => bestandJetzt,
      ladeVergleich: async () => bestandVorher,
      dispatcher: dispLeak,
      schalter: SCHALTER_AN,
      funktionenFreigegeben: ["F15"],
    });
    expect(rFull.status).toBe("ok");
    expect(rFull.ereignisse.length).toBeGreaterThan(0);
    expect(rFull.zusammenfassung.verfuegbar).toBe(false);
    expect(rFull.zusammenfassung.text).not.toContain(PII_NAME);
    expect(dispLeak.ausfuehren).toHaveBeenCalledTimes(1);

    const maVorher = synthBetrieb("m-a");
    maVorher.abweichungen = {};
    const maJetzt = synthBetrieb("m-a");
    maJetzt.abweichungen = { "ma|2099-03-03": "F", "ma2|2099-03-03": "N" };
    const maStand = await aenderungsstandErzeugen({
      sitzung: { rolle: "mitarbeiter", person: "ma", bestand: "p04r1", betrieb: 0 },
      anfrage: { zeitraum: { von: "2099-03-01", bis: "2099-03-07" } },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [maVorher] }),
      schalter: SCHALTER_AN,
      funktionenFreigegeben: ["F15"],
    });
    const dispSpy = mockDispatcher("Darf nicht gerufen werden.");
    const rMa = await meineAenderungen({
      sitzung: { rolle: "mitarbeiter", person: "ma", bestand: "p04r1", betrieb: 0 },
      anfrage: { zeitraum: { von: "2099-03-01", bis: "2099-03-07" } },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [maJetzt] }),
      ladeStand: async () => ({ zellen: maStand.zellen, am: "2026-12-20T08:00:00.000Z" }),
      dispatcher: dispSpy,
      schalter: SCHALTER_AN,
      funktionenFreigegeben: ["F15"],
    });
    expect(rMa.status).toBe("ok");
    expect(rMa.ereignisse.length).toBeGreaterThan(0);
    expect(rMa.ereignisse.every((e) => e.personId === "ma" && e.entwurf === false)).toBe(true);
    expect(JSON.stringify(rMa)).not.toContain(PII_NAME);
    expect(dispSpy.ausfuehren).not.toHaveBeenCalled();
  });
});

describe("54-F16 & 54-F17: Regel-Übersetzer & Regel-Konflikte HTTP", () => {
  it("lehnt Gesundheitsbegriffe mit 0 Aufrufen ab, erkennt Konflikte und blockiert PII im Mock-HTTP-Pfad", async () => {
    const spyHealth = mockDispatcher("Darf nicht gerufen werden.");
    const health = await httpAufruf(
      (req, ctx) => regelHandler(req, ctx),
      "/api/regel-uebersetzen",
      { token: T.lt, rumpf: { satz: "Wegen Depression keine Nachtschicht" }, kontext: { dispatcher: spyHealth } },
    );
    expect(health.status).toBe(200);
    expect(health.json.status).toBe("abgelehnt");
    expect(spyHealth.ausfuehren).not.toHaveBeenCalled();

    liveGateEnvSetzen();
    const dispLeak = mockDispatcher(`Hinweis: 1 Konflikt betrifft ${PII_NAME} ${PII_NACHNAME}.`);
    const f17Leak = await httpAufruf(
      (req, ctx) => regelHandler(req, ctx),
      "/api/regel-konflikte",
      { token: T.pl, rumpf: {}, kontext: { dispatcher: dispLeak } },
    );
    expect(f17Leak.status).toBe(200);
    expect(f17Leak.json.konflikte.length).toBeGreaterThan(0);
    expect(f17Leak.json.zusammenfassung).toBeUndefined();
    expect(f17Leak.text).not.toContain(PII_NAME);
    expect(dispLeak.ausfuehren).toHaveBeenCalledTimes(1);

    const dispOk = mockDispatcher("Es liegt 1 Konflikt zwischen mindestens 10 und höchstens 4 Nachtdiensten vor.");
    const f17Ok = await httpAufruf(
      (req, ctx) => regelHandler(req, ctx),
      "/api/regel-konflikte",
      { token: T.lt, rumpf: {}, kontext: { dispatcher: dispOk } },
    );
    expect(f17Ok.status).toBe(200);
    expect(f17Ok.json.zusammenfassung?.verfuegbar).toBe(true);
    expect(f17Ok.json.zusammenfassung?.kennzeichnung.entwurf).toBe(true);
  });

  it("lehnt alle 7 neuen Gesundheitsstämme (inkl. Verschleierung) ab und erlaubt normale/ähnliche Begriffe", () => {
    const m = synthBetrieb("m-a");
    const gesperrt = [
      "Wegen Depression keine Nachtschicht",
      "Wegen D\u200bepression keine Nachtschicht",
      "Wegen D e p r e s s i o n keine Nachtschicht",
      "Wegen Burnout keine Wochenenden",
      "Wegen Migräne kein Spätdienst",
      "Wegen Migrane kein Spätdienst",
      "Bei Diabetes nur Tagdienst",
      "Wegen Epilepsie kein Nachtdienst",
      "Bei Asthma keine Staubschicht",
      "Bei \u0430sthma keine Staubschicht",
      "Wegen Bandscheibenvorfall kein Heben",
    ];
    for (const satz of gesperrt) {
      expect(satzUebersetzen(satz, m, "vg-t").status, satz).toBe("abgelehnt");
    }
    for (const satz of ["Nach Migration keine Nachtschicht", "Nach Nachtdienst kein Frühdienst"]) {
      expect(satzUebersetzen(satz, m, "vg-t").status, satz).not.toBe("abgelehnt");
    }
  });
});

describe("54-F18: Plan-Gutachten HTTP & Kern", () => {
  it("erzeugt Gutachten mit Prüfbelegen, sperrt rohMandant-Mismatch, PII-Lecks & Sperrwörter und bleibt deterministisch", async () => {
    const m = synthBetrieb("m-a");
    const spyMismatch = mockDispatcher("Darf nicht laufen.");
    const rMismatch = await begutachten({
      sitzung: { rolle: "leitung", person: "lt", bestand: "p04r1", betrieb: 0 },
      anfrage: { ym: YM },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [m] }),
      freigegeben: true,
      dispatcher: spyMismatch,
      rohMandant: synthBetrieb("m-fremd"),
    });
    expect(rMismatch.funktion).toBe("F18");
    expect(rMismatch.zusammenfassung).toBeUndefined();
    expect(spyMismatch.ausfuehren).not.toHaveBeenCalled();

    const httpDet = await httpAufruf(
      (req, ctx) => gutachtenHandler(req, true, ctx),
      "/api/gutachten",
      { token: T.lt, rumpf: { ym: YM } },
    );
    expect(httpDet.status).toBe(200);
    expect(httpDet.json.funktion).toBe("F18");
    expect(httpDet.json.transparenz).toBeTruthy();
    expect(httpDet.text).not.toContain(PII_NAME);

    const dispLeak = mockDispatcher(`Zusammenfassung nennt ${PII_NAME} ${PII_NACHNAME}.`);
    const httpLeak = await httpAufruf(
      (req, ctx) => gutachtenHandler(req, true, ctx),
      "/api/gutachten",
      { token: T.lt, rumpf: { ym: YM }, kontext: { dispatcher: dispLeak } },
    );
    expect(httpLeak.status).toBe(200);
    expect(httpLeak.json.zusammenfassung).toBeUndefined();
    expect(httpLeak.text).not.toContain(PII_NAME);
    expect(dispLeak.ausfuehren).toHaveBeenCalledTimes(1);

    const dispBanned = mockDispatcher("Dieser Plan ist rechtssicher und erhält einen guten Score.");
    const httpBanned = await httpAufruf(
      (req, ctx) => gutachtenHandler(req, true, ctx),
      "/api/gutachten",
      { token: T.lt, rumpf: { ym: YM }, kontext: { dispatcher: dispBanned } },
    );
    expect(httpBanned.status).toBe(200);
    expect(httpBanned.json.zusammenfassung).toBeUndefined();
    expect(dispBanned.ausfuehren).toHaveBeenCalledTimes(1);
  });
});

describe("55-F7A: Altplan-Tabelle, Maskierung & UB-03-Aktivierungspfad", () => {
  it("parst Liste & Matrix deterministisch, maskiert streng gegen f7aPaketPruefen und wahrt Default-AUS über HTTP", async () => {
    const m = synthBetrieb("m-a");
    const sperrliste = sperrlisteBilden(m, { raum: "p04r1" });
    const liste = [
      ["Personalnummer", "Datum", "Dienst"],
      ["100001", "03.03.2099", "F"],
      ["100001", "04.03.2099", "krank"],
      ["100001", "05.03.2099", "ZEBRAKUERZEL"],
    ];
    const parsedListe = altplanZeilenAusTabelle(liste);
    expect(parsedListe.status).toBe("ok");
    expect(parsedListe.aufbau).toBe("liste");
    expect(parsedListe.zeilen).toHaveLength(3);

    const matrixOhneJahr = [["Personalnummer", "03.03.", "04.03."], ["100001", "F", "N"]];
    expect(altplanZeilenAusTabelle(matrixOhneJahr)).toEqual({ status: "nicht_erkannt", grund: "jahr_fehlt" });
    const matrixMitJahr = altplanZeilenAusTabelle(matrixOhneJahr, { jahr: 2099 });
    expect(matrixMitJahr.status).toBe("ok");
    expect(matrixMitJahr.aufbau).toBe("matrix");

    const mask = altplanTabelleMaskieren({ tabelle: liste, sperrliste, proben: 0 });
    expect(mask.ok).toBe(true);
    expect(mask.freischaltungGesperrt).toBe(true);
    expect(f7aPaketPruefen(JSON.stringify(mask.paket))).toBe(true);
    expect(JSON.stringify(mask.paket)).not.toContain("ZEBRAKUERZEL");
    expect(JSON.stringify(mask.paket)).not.toContain("krank");

    // Default AUS -> 404
    const aus = await httpAufruf(altplanHandler, "/api/altplan-vorschau", { token: T.lt, rumpf: { tabelle: liste } });
    expect(aus.status).toBe(404);

    // UB-03 activation path: CENTRIC_ALTPLAN_VORSCHAU=true + F7A opt-in + ALTPLAN_UPLOAD_AN stays false
    process.env.CENTRIC_ALTPLAN_VORSCHAU = "true";
    expect(ALTPLAN_UPLOAD_AN).toBe(false);
    const dispLeak = mockDispatcher(`Vorschau enthält ${PII_NAME} ${PII_NACHNAME} und krank.`);
    const resLeak = await httpAufruf(altplanHandler, "/api/altplan-vorschau", {
      token: T.lt,
      rumpf: { tabelle: liste },
      kontext: { dispatcher: dispLeak },
    });
    expect(resLeak.status).toBe(200);
    expect(resLeak.json.status).toBe("ok");
    expect(resLeak.json.vorschau.zusammenfassung.verfuegbar).toBe(false);
    expect(resLeak.text).not.toContain("ZEBRAKUERZEL");
    expect(resLeak.text).not.toContain("krank");
    expect(resLeak.text).not.toContain(PII_NAME);
    expect(dispLeak.ausfuehren).toHaveBeenCalledTimes(1);

    // Clean mock summary passes
    const dispOk = mockDispatcher("Altplan-Vorschau ohne Klarnamen aufbereitet.");
    const resOk = await httpAufruf(altplanHandler, "/api/altplan-vorschau", {
      token: T.lt,
      rumpf: { tabelle: liste },
      kontext: { dispatcher: dispOk },
    });
    expect(resOk.status).toBe(200);
    expect(resOk.json.vorschau.zusammenfassung.verfuegbar).toBe(true);
  });
});

describe("2FA-Nachprüfung nach asynchronen Lücken (CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1)", () => {
  const altListe = [
    ["Personalnummer", "Datum", "Dienst"],
    ["100001", "03.03.2099", "F"],
  ];

  const mit2faUmschalten = (text) => {
    const ausfuehren = vi.fn(async () => {
      process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
      return {
        ok: true,
        modus: "gemini_gateway",
        ergebnis: {
          status: "fertig",
          ergebnis: { text },
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
        },
      };
    });
    return { status: () => ({ bereit: true }), ausfuehren };
  };

  it.each([
    {
      name: "/api/gutachten",
      aufruf: (token, dispatcher) => httpAufruf((req, ctx) => gutachtenHandler(req, true, ctx), "/api/gutachten", {
        token,
        rumpf: { ym: YM },
        kontext: { dispatcher },
      }),
      text: "Plan-Gutachten als Entwurf erstellt.",
      vorbereiten: () => {},
    },
    {
      name: "/api/altplan-vorschau",
      aufruf: (token, dispatcher) => httpAufruf(altplanHandler, "/api/altplan-vorschau", {
        token,
        rumpf: { tabelle: altListe },
        kontext: { dispatcher },
      }),
      text: "Altplan-Vorschau ohne Klarnamen aufbereitet.",
      vorbereiten: () => { process.env.CENTRIC_ALTPLAN_VORSCHAU = "true"; },
    },
    {
      name: "/api/regel-konflikte",
      aufruf: (token, dispatcher) => httpAufruf((req, ctx) => regelHandler(req, ctx), "/api/regel-konflikte", {
        token,
        rumpf: {},
        kontext: { dispatcher },
      }),
      text: "Es liegt 1 Konflikt zwischen mindestens 10 und höchstens 4 Nachtdiensten vor.",
      vorbereiten: () => liveGateEnvSetzen(),
    },
    {
      name: "/api/regel-uebersetzen",
      aufruf: (token, dispatcher) => httpAufruf((req, ctx) => regelHandler(req, ctx), "/api/regel-uebersetzen", {
        token,
        rumpf: { satz: "Nach Nachtdienst kein Frühdienst" },
        kontext: { dispatcher },
      }),
      text: "Regelvorschlag als Entwurf formuliert.",
      vorbereiten: () => liveGateEnvSetzen(),
    },
    {
      name: "/api/planaenderungen",
      aufruf: (token, dispatcher) => httpAufruf((req, ctx) => f15Handler(req, true, ctx), "/api/planaenderungen", {
        token,
        rumpf: { zeitraum: { von: "2099-03-01", bis: "2099-03-07" } },
        kontext: { dispatcher },
      }),
      text: "Planänderung als Entwurf zusammengefasst.",
      vorbereiten: async () => {
        const vorher = synthBetrieb("m-a");
        vorher.abweichungen = {};
        const stand = await aenderungsstandErzeugen({
          sitzung: { rolle: "leitung", person: "lt", bestand: "p04r1", betrieb: 0 },
          anfrage: { zeitraum: { von: "2099-03-01", bis: "2099-03-07" } },
          heute: HEUTE,
          ladeBestand: async () => ({ version: 9, mandanten: [vorher] }),
          schalter: SCHALTER_AN,
          funktionenFreigegeben: ["F15"],
        });
        const ok = await standSchreiben(
          getStore({ name: "centric", consistency: "strong" }),
          { raum: "p04r1", person: "lt", betrieb: "m-a", art: "voll" },
          stand.zellen,
        );
        expect(ok).toBe(true);
      },
    },
    {
      name: "/api/personalansatz",
      aufruf: (token, dispatcher) => httpAufruf((req, ctx) => f14Handler(req, true, ctx), "/api/personalansatz", {
        token,
        rumpf: { funktion: "F14", von: "2027-01-04", tage: 7, parameter: { mindestbesetzung: 1 } },
        kontext: { dispatcher },
      }),
      text: "Szenario-Entwurf berechnet.",
      vorbereiten: () => { process.env.CENTRIC_PERSONALANSATZ_AN = "true"; },
    },
  ])("$name: beendet Sitzung ohne 2FA (401) nach Async-Lücke und erlaubt Sitzung mit zweifaktor:true (200)", async (fall) => {
    await fall.vorbereiten();
    const ohneFaktor = (await sitzungAnlegen({
      name: "lt-ohne-2fa",
      bestand: "p04r1",
      rolle: "leitung",
      person: "lt",
      betrieb: 0,
      mandantId: "m-a",
    }, 3600_000)).token;
    const dispFlip = mit2faUmschalten(fall.text);
    const res401 = await fall.aufruf(ohneFaktor, dispFlip);
    expect(res401.status, res401.text).toBe(401);
    expect(res401.json.zweifaktor).toBe("neu-anmelden");
    expect(dispFlip.ausfuehren).toHaveBeenCalledTimes(1);

    // Follow-up without 2FA enforcement confirms session was actually terminated
    delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
    const folge = await fall.aufruf(ohneFaktor, mockDispatcher(fall.text));
    expect(folge.status, folge.text).toBe(401);

    // With zweifaktor:true and Pflicht active from start -> 200
    process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
    const mitFaktor = (await sitzungAnlegen({
      name: "lt-mit-2fa",
      bestand: "p04r1",
      rolle: "leitung",
      person: "lt",
      betrieb: 0,
      mandantId: "m-a",
      zweifaktor: true,
    }, 3600_000)).token;
    const res200 = await fall.aufruf(mitFaktor, mockDispatcher(fall.text));
    expect(res200.status, res200.text).toBe(200);
  });

  it("beendet Sitzung ohne 2FA bereits vor dem Dispatcher-Aufruf (vorRolle) bei /api/personalansatz und /api/planaenderungen (0 Aufrufe)", async () => {
    process.env.CENTRIC_PERSONALANSATZ_AN = "true";
    for (const fall of [
      {
        name: "F14",
        pfad: "/api/personalansatz",
        rumpf: { funktion: "F14", von: "2027-01-04", tage: 7, parameter: { mindestbesetzung: 1 } },
        aufruf: (req, dispatcher) => f14Handler(req, true, { dispatcher }),
      },
      {
        name: "F15",
        pfad: "/api/planaenderungen",
        rumpf: { zeitraum: { von: "2099-03-01", bis: "2099-03-07" } },
        aufruf: (req, dispatcher) => f15Handler(req, true, { dispatcher }),
      },
    ]) {
      delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
      const token = (await sitzungAnlegen({
        name: `lt-vor-${fall.name}`,
        bestand: "p04r1",
        rolle: "leitung",
        person: "lt",
        betrieb: 0,
        mandantId: "m-a",
      }, 3600_000)).token;
      const spy = mockDispatcher("Darf nicht aufgerufen werden.");
      const req = new Request(`http://${WIRT}${fall.pfad}`, {
        method: "POST",
        headers: {
          host: WIRT,
          origin: `http://${WIRT}`,
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
          "x-forwarded-for": `10.45.0.${fall.name === "F14" ? 1 : 2}`,
        },
        body: JSON.stringify(fall.rumpf),
      });
      const origText = req.text.bind(req);
      const origJson = req.json.bind(req);
      req.text = async () => { process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1"; return origText(); };
      req.json = async () => { process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1"; return origJson(); };

      const res = await fall.aufruf(req, spy);
      expect(res.status, fall.name).toBe(401);
      expect((await res.json()).zweifaktor, fall.name).toBe("neu-anmelden");
      expect(spy.ausfuehren, fall.name).not.toHaveBeenCalled();

      delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
      const folge = await httpAufruf(
        fall.name === "F14" ? (r, ctx) => f14Handler(r, true, ctx) : (r, ctx) => f15Handler(r, true, ctx),
        fall.pfad,
        { token, rumpf: fall.rumpf, kontext: { dispatcher: spy } },
      );
      expect(folge.status, fall.name).toBe(401);
    }
  });
});
