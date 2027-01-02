/* ==========================================================================
   WAVE 32 — 54-F13 (`planvorschlagMitDispatcher` HTTP-Verdrahtung)
   POST /api/planvorschlag-erklaerung

   Prüft strikt ohne echtes Netz, ohne echte Schlüssel, ohne PII:
     1. Gate-Konstante (`PLANERTEXT_AN === true` für geschützten deterministischen
        Pfad, `config.aktiv() === true`); `an = false` / `"true"` liefert
        weiterhin 404 mit 0 Dispatcher-Aufrufen — auch bei Live-Env-Variablen;
        `default()` ohne Dispatcher liefert deterministisch 200 (`zusammenfassung: null`).
     2. Methode/Pfad/Origin, 401 (ohne Sitzung), 403 (RBAC, Demo, Sicherung,
        Intelligence, Platzhalter, Betreiber, Rollen-Rückstufung), 404
        (F13 im Betrieb aus, Pause, Notschalter), `leitung` & `planer` erlaubt.
     3. Gate an (`an = true`) mit Mock-Dispatcher: deterministischer Bericht +
        Variantenvergleich + gegengerechneter KI-Entwurf, Pflichtkennzeichnung,
        Monatsgrenzen & `creditsFreigabe`-Durchreichung; ohne Dispatcher null.
     4. Mandantentrennung & Eingabevalidierung: fremde `mandantId`/`betrieb`/
        `bestand`/`raum` → 403; fremde `dienstId` in Bericht/Variante → 400;
        Sitzungs-Mandant-Mismatch → 403; fremde Felder (`planertextFreigegeben`,
        `freigegeben`, `notschalter`, `kiSteuerung`), PII-Feld, ungültige
        `creditsFreigabe`, falscher Monat, doppelte Varianten, Tiefendeckel → 400.
     5. Budget-/Fehlerpfade (fail-closed): erschöpfte/kaputte Credits → 0
        Dispatcher-Aufrufe; `status().bereit=false` / Exception / `ok: false` /
        Sperrwort / erfundene Zahl → `zusammenfassung: null` ohne Fehler-Leak;
        Notschalter während des Aufrufs → 404 (KI-Antwort verworfen).
     6. Modulhygiene: `PLANERTEXT_AN` bleibt `true` (deterministischer Pfad),
        keine Gateway-Imports, keine Veränderung an Live-/Global-Freigabe-Schaltern.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { BERICHT_RANGFOLGE, AUSSAGE_VORSCHLAG } from "../server/lib/engine/erfuellungsbericht.mjs";
import { PLANERTEXT_AN } from "../server/lib/planer-erklaerung.mjs";
import { F13_TRANSPARENZ } from "../server/lib/intelligence/funktionen/planvorschlag-fakten.mjs";
import { laufenderKiDispatcher } from "../server/lib/intelligence/hilfe/gateway.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const PFAD = "/api/planvorschlag-erklaerung";
const WIRT = "127.0.0.1:3000";
const YM = "2099-03";
const AM = "2026-12-01T08:00:00.000Z";

const ENV_KEYS = [
  "CENTRIC_DATEN",
  "CENTRIC_ABLAGE",
  "CENTRIC_PFEFFER",
  "CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT",
  "CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT",
  "CENTRIC_KI_NOTSCHALTER",
  "CENTRIC_KI_ANBIETER_LIVE",
  "CENTRIC_GEMINI_GLOBAL_FREIGABE",
];

const kat = (name, extra) => ({ kategorie: name, rang: BERICHT_RANGFOLGE.indexOf(name), ...extra });
const np = (name, status, extra = {}) => kat(name, { umfang: "vorschlag", bestandGeprueft: false, geprueft: 12, verletzt: 0, status, ...extra });

function baueBericht(opt = {}) {
  const ym = opt.ym || YM;
  const offen = opt.offen ?? 2;
  const voll = 20 - offen;
  const dienstId = opt.dienstId || "F";
  const vtVerletzt = opt.vtVerletzt ?? 1;
  return {
    ok: true,
    ym,
    startwert: 1,
    massgeblich: { kategorie: offen ? "besetzung" : "soll", status: offen ? "offen" : "erfuellt" },
    erstesProblem: offen ? { kategorie: "besetzung", status: "offen" } : null,
    zusammenfassung: {
      eigeneEinteilungen: opt.eigeneEinteilungen ?? 12,
      stellen: { gesamt: 20, voll, offen, bedarfOffen: 0 },
      konflikte: { gesamt: offen, gelistet: offen, abgeschnitten: false, mitWegen: 0, wegeUnvollstaendig: 0, ursacheUnvollstaendig: 0 },
    },
    kategorien: [
      np("gesetz", "erfuellt", { aussage: AUSSAGE_VORSCHLAG }),
      kat("qualifikation", { stellen: 2, offen: 0, status: "erfuellt" }),
      kat("besetzung", { stellen: 20, voll, offen, bedarf: 20, fehlt: offen, bedarfOffen: 0, status: offen ? "offen" : "erfuellt" }),
      np("muss", "erfuellt", { vorgaben: 2, aussage: AUSSAGE_VORSCHLAG }),
      np("soll", "erfuellt", { verletzt: 0, vorgaben: 1, aussage: AUSSAGE_VORSCHLAG }),
      kat("verteilung", {
        nachgelagert: true,
        status: vtVerletzt ? "verletzt" : "erfuellt",
        erfuellt: vtVerletzt ? 0 : 1,
        verletzt: vtVerletzt,
        nichtBewertbar: 0,
        vorgaben: [{
          vorgabeId: "vt-nacht",
          staerke: "soll",
          status: vtVerletzt ? "verletzt" : "erfuellt",
          kleineGruppe: false,
          spannweite: vtVerletzt ? 4 : 1,
          maxAbweichung: 2,
          ueberschreitung: vtVerletzt ? 2 : 0,
          personen: 6,
        }],
      }),
      kat("wunsch", {
        status: "erfuellt",
        vorgaben: [{
          vorgabeId: "wu-we",
          staerke: "wunsch",
          status: "erfuellt",
          kleineGruppe: false,
          erfuellt: 5,
          nichtErfuellt: 0,
          unbekannt: 0,
          personen: 6,
        }],
      }),
    ],
    konflikte: Array.from({ length: offen }, (_, i) => ({
      datum: `${ym}-0${i + 1}`,
      dienstId,
      art: "besetzung",
      fehlt: 1,
      qualFehlt: false,
      fehlendeQualifikationen: [],
      ursache: "direktMoeglich",
      regeln: [],
      wegeStatus: "keine",
      wege: [],
    })),
  };
}

function baueBetrieb(id, dienste, extra = {}) {
  const kiSteuerung = extra.kiSteuerung !== undefined ? extra.kiSteuerung : {
    betrieb: { an: true, am: AM, vonRolle: "leitung" },
    betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
    funktionen: { F13: { an: true, am: AM, vonRolle: "leitung" } },
  };
  return {
    id,
    name: `Pilotbetrieb ${id}`,
    preisversion: "2026-12-24",
    einheiten: [{ id: "e1", name: "Station Nord" }],
    dienstarten: dienste.map((d) => ({
      id: d,
      kurz: d,
      name: `Dienst ${d}`,
      start: "06:00",
      ende: "14:00",
      mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 },
    })),
    personen: [
      { id: "lt", vorname: "Leitung", nachname: "Nord", rolle: "leitung", bereich: "ALLE", wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "pl", vorname: "Planer", nachname: "Nord", rolle: "planer", bereich: "ALLE", wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "sp", vorname: "Sub", nachname: "Nord", rolle: "subplaner", bereich: "e1", wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "ma", vorname: "Mitarbeit", nachname: "Nord", rolle: "mitarbeiter", bereich: "e1", wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "br", vorname: "Rat", nachname: "Nord", rolle: "betriebsrat", bereich: "ALLE", wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "kd", vorname: "Kunde", nachname: "Nord", rolle: "kunde", bereich: "ALLE", wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "down", vorname: "Ex", nachname: "Leitung", rolle: "mitarbeiter", bereich: "e1", wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    ],
    abweichungen: {},
    abwesenheiten: [],
    anfragen: [],
    nachrichten: [],
    notrufe: [],
    einstellungen: {
      kiSteuerung,
    },
    ...(extra.intelligenceBuchung !== undefined ? { intelligenceBuchung: extra.intelligenceBuchung } : {}),
  };
}

let wurzel, modul, fetchGuard, nr = 0;
const envVorher = {};
const T = {};

function reqFuer(rumpf, { pfad = PFAD, methode = "POST", token = null, origin = `http://${WIRT}` } = {}) {
  nr += 1;
  const headers = {
    host: WIRT,
    "x-forwarded-for": `10.32.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    "content-type": "application/json",
  };
  if (origin !== null) headers.origin = origin;
  if (token) headers.authorization = `Bearer ${token}`;
  return new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers,
    ...(methode === "GET" || methode === "HEAD" ? {} : { body: typeof rumpf === "string" ? rumpf : JSON.stringify(rumpf) }),
  });
}

async function anfrageJson(res) {
  let daten = {};
  try {
    daten = await res.json();
  } catch {
    daten = {};
  }
  return { status: res.status, headers: res.headers, daten };
}

beforeAll(async () => {
  for (const k of ENV_KEYS) envVorher[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w32-ki-f13-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w32-ki-f13-nur-lokal-0123456789";
  process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = "0";
  process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "0";
  delete process.env.CENTRIC_KI_NOTSCHALTER;

  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 1000000 };

  const { getStore } = await import("../server/lib/ablage.mjs");
  const B = await import("../server/lib/bestand.mjs");
  const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
  const store = getStore({ name: "centric", consistency: "strong" });

  await B.bestandSchreiben(store, "f13-a", { version: 9, mandanten: [baueBetrieb("m-a", ["F", "S"])] }, { durch: "w32" });
  await B.bestandSchreiben(store, "f13-b", { version: 9, mandanten: [baueBetrieb("m-b", ["NB"])] }, { durch: "w32" });
  await B.bestandSchreiben(store, "f13-aus", {
    version: 9,
    mandanten: [baueBetrieb("m-aus", ["F"], {
      kiSteuerung: {
        betrieb: { an: true, am: AM, vonRolle: "leitung" },
        betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
        funktionen: { F13: { an: false, am: AM, vonRolle: "leitung" } },
      },
    })],
  }, { durch: "w32" });
  await B.bestandSchreiben(store, "f13-pause", {
    version: 9,
    mandanten: [baueBetrieb("m-pause", ["F"], {
      kiSteuerung: {
        betrieb: { an: true, am: AM, vonRolle: "leitung" },
        betriebsratFrage: { antwort: "ja", am: AM, vonRolle: "leitung" },
        pause: { an: true, am: AM, vonRolle: "leitung" },
        funktionen: { F13: { an: true, am: AM, vonRolle: "leitung" } },
      },
    })],
  }, { durch: "w32" });
  await B.bestandSchreiben(store, "f13-ersch", {
    version: 9,
    mandanten: [baueBetrieb("m-ersch", ["F"], {
      intelligenceBuchung: { tarif: "intelligence", zusatzpakete: 0, verbrauchCredits: 1000 },
    })],
  }, { durch: "w32" });
  await B.bestandSchreiben(store, "f13-kaputt", {
    version: 9,
    mandanten: [baueBetrieb("m-kaputt", ["F"], {
      intelligenceBuchung: { tarif: "intelligence", zusatzpakete: "2", verbrauchCredits: -1 },
    })],
  }, { durch: "w32" });

  const make = async (bestand, mandantId, person, rolle, extra = {}) =>
    (await sitzungAnlegen({ bestand, mandantId, betrieb: 0, name: `Test ${person}`, person, rolle, ...extra }, 30 * 24 * 3600 * 1000)).token;

  T.lt = await make("f13-a", "m-a", "lt", "leitung");
  T.pl = await make("f13-a", "m-a", "pl", "planer");
  T.sp = await make("f13-a", "m-a", "sp", "subplaner");
  T.ma = await make("f13-a", "m-a", "ma", "mitarbeiter");
  T.br = await make("f13-a", "m-a", "br", "betriebsrat");
  T.kd = await make("f13-a", "m-a", "kd", "kunde");
  T.bt = await make("f13-a", "m-a", "lt", "betreiber");
  T.demo = await make("f13-a", "m-a", "lt", "leitung", { demo: true });
  T.sich = await make("f13-a", "m-a", "lt", "leitung", { nurSicherung: true });
  T.intel = await make("f13-a", "m-a", "lt", "leitung", { intelligence: true });
  T.platz = await make("f13-a", "m-a", "lt", "leitung", { platzhalter: true });
  T.down = await make("f13-a", "m-a", "down", "leitung");
  T.ltB = await make("f13-b", "m-b", "lt", "leitung");
  T.mismatch = await make("f13-a", "m-b", "lt", "leitung");
  T.aus = await make("f13-aus", "m-aus", "lt", "leitung");
  T.pause = await make("f13-pause", "m-pause", "lt", "leitung");
  T.ersch = await make("f13-ersch", "m-ersch", "lt", "leitung");
  T.kaputt = await make("f13-kaputt", "m-kaputt", "lt", "leitung");

  modul = await import("../server/funktionen/planvorschlag-erklaerung.mjs");
}, 120000);

afterAll(async () => {
  for (const k of ENV_KEYS) {
    if (envVorher[k] === undefined) delete process.env[k];
    else process.env[k] = envVorher[k];
  }
  if (wurzel && wurzel.startsWith(tmpdir())) await rm(wurzel, { recursive: true, force: true });
});

beforeEach(() => {
  delete process.env.CENTRIC_KI_NOTSCHALTER;
  delete process.env.CENTRIC_KI_ANBIETER_LIVE;
  delete process.env.CENTRIC_GEMINI_GLOBAL_FREIGABE;
  fetchGuard = vi.fn(() => {
    throw new Error("Unerlaubter globalThis.fetch-Aufruf in wave32-ki-f13!");
  });
  vi.stubGlobal("fetch", fetchGuard);
});

afterEach(() => {
  delete process.env.CENTRIC_KI_NOTSCHALTER;
  delete process.env.CENTRIC_KI_ANBIETER_LIVE;
  delete process.env.CENTRIC_GEMINI_GLOBAL_FREIGABE;
  expect(fetchGuard).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

describe("Wave-32 54-F13: Gate-Konstante (PLANERTEXT_AN=true deterministisch, an!=true fail-closed)", () => {
  it("hält PLANERTEXT_AN=true, config.aktiv()=true und config.kiDispatcher=true", () => {
    expect(PLANERTEXT_AN).toBe(true);
    expect(F13_TRANSPARENZ.planertextGateOffen).toBe(true);
    expect(modul.config.path).toBe(PFAD);
    expect(modul.config.aktiv()).toBe(true);
    expect(modul.config.lesegrenze).toBe(true);
    expect(modul.config.kiDispatcher).toBe(true);
  });

  it("liefert 404 mit 0 Dispatcher-Aufrufen bei explizit geschlossenem `an` (auch mit Live-Schaltern) und 200 deterministisch via default() bei unvollständiger Live-Env (laufenderKiDispatcher() === null)", async () => {
    process.env.CENTRIC_KI_ANBIETER_LIVE = "ja";
    process.env.CENTRIC_GEMINI_GLOBAL_FREIGABE = "ja";
    expect(modul.config.aktiv()).toBe(true);

    const spy = { status: vi.fn(() => ({ bereit: true })), ausfuehren: vi.fn() };
    const rumpf = { bericht: baueBericht(), creditsFreigabe: 8 };

    for (const call of [
      () => modul.planvorschlagErklaerungBehandeln(reqFuer(rumpf, { token: T.lt }), false, { dispatcher: spy }),
      () => modul.planvorschlagErklaerungBehandeln(reqFuer(rumpf, { token: T.lt }), /** @type {any} */ ("true"), { dispatcher: spy }),
      () => modul.planvorschlagErklaerungBehandeln(reqFuer(rumpf, { token: T.lt }), /** @type {any} */ (null), { dispatcher: spy }),
    ]) {
      const r = await anfrageJson(await call());
      expect(r.status).toBe(404);
      expect(r.daten.zusammenfassung).toBeUndefined();
    }
    expect(spy.status).not.toHaveBeenCalled();
    expect(spy.ausfuehren).not.toHaveBeenCalled();

    /* Unvollständige Live-Env (ohne Schlüssel/AVV/Budget) → fail-closed null, 0 Netzaufrufe, rein deterministisch. */
    const liveDisp = laufenderKiDispatcher();
    expect(liveDisp).toBeNull();
    const det = await anfrageJson(await modul.default(reqFuer(rumpf, { token: T.lt }), { dispatcher: liveDisp }));
    expect(det.status).toBe(200);
    expect(det.daten.ok).toBe(true);
    expect(det.daten.quelle).toBe("berechnet");
    expect(det.daten.zusammenfassung).toBeNull();
  });
});

describe("Wave-32 54-F13: Auth, RBAC, Betriebsschalter & Methoden-Guards (an=true)", () => {
  it("weist falschen Pfad (404), falsche Methode (405), fremde Herkunft (403) und fehlende Sitzung (401) ab", async () => {
    const spy = { status: vi.fn(() => ({ bereit: true })), ausfuehren: vi.fn() };
    expect((await modul.planvorschlagErklaerungBehandeln(reqFuer({}, { pfad: "/api/anderer", token: T.lt }), true, { dispatcher: spy })).status).toBe(404);
    const getRes = await modul.planvorschlagErklaerungBehandeln(reqFuer({}, { methode: "GET", token: T.lt }), true, { dispatcher: spy });
    expect(getRes.status).toBe(405);
    expect(getRes.headers.get("allow")).toBe("POST");
    expect((await modul.planvorschlagErklaerungBehandeln(reqFuer({ bericht: baueBericht() }, { token: T.lt, origin: "https://evil.example" }), true, { dispatcher: spy })).status).toBe(403);
    expect((await modul.planvorschlagErklaerungBehandeln(reqFuer({ bericht: baueBericht() }, { token: null }), true, { dispatcher: spy })).status).toBe(401);
    expect(spy.ausfuehren).not.toHaveBeenCalled();
  });

  it("sperrt unberechtigte Rollen, Fremdsitzungen und herabgestufte Personen ohne Dispatcher-Aufruf", async () => {
    const spy = { status: vi.fn(() => ({ bereit: true })), ausfuehren: vi.fn() };
    for (const key of ["sp", "ma", "br", "kd", "bt", "demo", "intel", "platz", "down"]) {
      const r = await modul.planvorschlagErklaerungBehandeln(reqFuer({ bericht: baueBericht() }, { token: T[key] }), true, { dispatcher: spy });
      expect(r.status, key).toBe(403);
    }
    expect((await modul.planvorschlagErklaerungBehandeln(reqFuer({ bericht: baueBericht() }, { token: T.sich }), true, { dispatcher: spy })).status).toBe(401);
    expect(spy.ausfuehren).not.toHaveBeenCalled();
  });

  it("liefert 404 bei deaktiviertem F13, Pause oder Notschalter ohne Dispatcher-Aufruf", async () => {
    const spy = { status: vi.fn(() => ({ bereit: true })), ausfuehren: vi.fn() };
    expect((await modul.planvorschlagErklaerungBehandeln(reqFuer({ bericht: baueBericht() }, { token: T.aus }), true, { dispatcher: spy })).status).toBe(404);
    expect((await modul.planvorschlagErklaerungBehandeln(reqFuer({ bericht: baueBericht() }, { token: T.pause }), true, { dispatcher: spy })).status).toBe(404);

    process.env.CENTRIC_KI_NOTSCHALTER = "f13-a/m-a";
    expect((await modul.planvorschlagErklaerungBehandeln(reqFuer({ bericht: baueBericht() }, { token: T.lt }), true, { dispatcher: spy })).status).toBe(404);
    expect(spy.ausfuehren).not.toHaveBeenCalled();
    expect((await modul.planvorschlagErklaerungBehandeln(reqFuer({ bericht: baueBericht({ dienstId: "NB" }) }, { token: T.ltB }), true)).status).toBe(200);
  });
});

describe("Wave-32 54-F13: Gate an mit Mock-Dispatcher, Mandantentrennung & Fehlerpfaden", () => {
  it("liefert mit Mock-Dispatcher für leitung und planer Bericht, Variantenvergleich und geprüften KI-Entwurf", async () => {
    const basis = baueBericht({ offen: 2, vtVerletzt: 1 });
    const stabil = baueBericht({ offen: 1, vtVerletzt: 0 });
    const ausfuehren = vi.fn(async () => ({
      ok: true,
      modus: "gemini_gateway",
      ergebnis: {
        status: "fertig",
        ergebnis: { text: "Anzahl der Varianten im Vergleich: 2. Neue Einteilungen: 12. Offene Konflikte: 2." },
        kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
      },
    }));
    const dispatcher = { status: vi.fn(() => ({ bereit: true })), ausfuehren };

    const rLt = await anfrageJson(await modul.planvorschlagErklaerungBehandeln(
      reqFuer({ bericht: basis, varianten: [{ schluessel: "stabil", bericht: stabil }], ym: YM, creditsFreigabe: 8 }, { token: T.lt }),
      true,
      { dispatcher },
    ));
    expect(rLt.status).toBe(200);
    expect(rLt.daten.ok).toBe(true);
    expect(rLt.daten.funktion).toBe("F13");
    expect(rLt.daten.ym).toBe(YM);
    expect(rLt.daten.e17Gesperrt).toBe(false);
    expect(rLt.daten.vorgabenMonat.verfuegbar).toBe(true);
    expect(rLt.daten.variantenVergleich.vergleichbar).toBe(true);
    expect(rLt.daten.zusammenfassung).toEqual({
      verfuegbar: true,
      quelle: "gemini",
      text: "Anzahl der Varianten im Vergleich: 2. Neue Einteilungen: 12. Offene Konflikte: 2.",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });
    expect(ausfuehren).toHaveBeenCalledTimes(1);
    const arg = ausfuehren.mock.calls[0][0];
    expect(arg.funktion).toBe("F13");
    expect(arg.sitzung.mandantId).toBe("m-a");
    expect(arg.sitzung.bestand).toBe("f13-a");
    expect(arg.sitzung.rolle).toBe("leitung");
    expect(arg.anfrage).toEqual({
      funktion: "F13",
      eingabe: { zeitraum: { von: `${YM}-01`, bis: `${YM}-31` } },
      creditsFreigabe: 8,
    });

    // Auch `planer` darf F13 nutzen; ohne Dispatcher bleibt es deterministisch (`zusammenfassung: null`).
    const rPl = await anfrageJson(await modul.planvorschlagErklaerungBehandeln(
      reqFuer({ bericht: basis }, { token: T.pl }),
      true,
    ));
    expect(rPl.status).toBe(200);
    expect(rPl.daten.ok).toBe(true);
    expect(rPl.daten.zusammenfassung).toBeNull();
    expect(rPl.daten.vorgabenMonat.verfuegbar).toBe(true);
  });

  it("erzwingt Mandantentrennung (403/400) und weist manipulierte Felder ohne Dispatcher-Aufruf ab", async () => {
    const spy = { status: vi.fn(() => ({ bereit: true })), ausfuehren: vi.fn() };
    const basis = baueBericht();

    // Fremde Mandanten-/Raumverweise im Rumpf -> 403
    for (const extra of [
      { mandantId: "m-b" },
      { betrieb: 1 },
      { bestand: "f13-b" },
      { raum: "f13-b" },
    ]) {
      const r = await modul.planvorschlagErklaerungBehandeln(reqFuer({ bericht: basis, ...extra }, { token: T.lt }), true, { dispatcher: spy });
      expect(r.status, JSON.stringify(extra)).toBe(403);
    }

    // Inkonsistente Sitzung (Mandant m-b auf Raum f13-a) -> 401 (arbeitssitzungLesen fail-closed)
    expect((await modul.planvorschlagErklaerungBehandeln(reqFuer({ bericht: basis }, { token: T.mismatch }), true, { dispatcher: spy })).status).toBe(401);

    // Fremde Dienstkennung (aus Mandant B) in Bericht oder Variante -> 400
    expect((await modul.planvorschlagErklaerungBehandeln(reqFuer({ bericht: baueBericht({ dienstId: "NB" }) }, { token: T.lt }), true, { dispatcher: spy })).status).toBe(400);
    expect((await modul.planvorschlagErklaerungBehandeln(reqFuer({
      bericht: basis,
      varianten: [{ schluessel: "stabil", bericht: baueBericht({ dienstId: "NB" }) }],
    }, { token: T.lt }), true, { dispatcher: spy })).status).toBe(400);

    // Ungültige / unzulässige Felder und Formen -> 400
    const piiBericht = { ...basis, personName: "Erika Mustermann" };
    let tief = { ok: true };
    for (let i = 0; i < 40; i++) tief = { kind: tief };
    for (const body of [
      "",
      "{kein-json",
      [],
      {},
      { bericht: basis, planertextFreigegeben: true },
      { bericht: basis, freigegeben: true },
      { bericht: basis, notschalter: false },
      { bericht: basis, kiSteuerung: {} },
      { bericht: basis, rolle: "leitung" },
      { bericht: basis, ym: "2099-04" },
      { bericht: basis, ym: "2099-13" },
      { bericht: basis, creditsFreigabe: 41 },
      { bericht: basis, creditsFreigabe: -1 },
      { bericht: basis, creditsFreigabe: "8" },
      { bericht: basis, creditsFreigabe: 1.5 },
      { bericht: piiBericht },
      { bericht: basis, varianten: [{ schluessel: "ausgewogen", bericht: basis }] },
      { bericht: basis, varianten: [{ schluessel: "stabil", bericht: basis }, { schluessel: "stabil", bericht: basis }] },
      { bericht: tief },
    ]) {
      const r = await modul.planvorschlagErklaerungBehandeln(reqFuer(body, { token: T.lt }), true, { dispatcher: spy });
      expect(r.status, typeof body === "string" ? body : JSON.stringify(body).slice(0, 120)).toBe(400);
    }

    expect(spy.ausfuehren).not.toHaveBeenCalled();
  });

  it("behandelt Credit-Sperre, Dispatcher-Fehler, Sperrwörter, falsche Zahlen und Notschalter im Flug fail-closed", async () => {
    const basis = baueBericht({ offen: 2 });

    // Erschöpfte & fehlgeformte Credits -> 0 Dispatcher-Aufrufe, deterministische Antwort
    const blockedDisp = { status: vi.fn(() => ({ bereit: true })), ausfuehren: vi.fn() };
    for (const token of [T.ersch, T.kaputt]) {
      const r = await anfrageJson(await modul.planvorschlagErklaerungBehandeln(reqFuer({ bericht: basis, creditsFreigabe: 8 }, { token }), true, { dispatcher: blockedDisp }));
      expect(r.status).toBe(200);
      expect(r.daten.zusammenfassung).toBeNull();
    }
    expect(blockedDisp.ausfuehren).not.toHaveBeenCalled();

    // status().bereit === false & status() wirft -> 0 ausfuehren-Aufrufe
    const notReady = { status: vi.fn(() => ({ bereit: false })), ausfuehren: vi.fn() };
    const statusThrows = { status: vi.fn(() => { throw new Error("geheim-status"); }), ausfuehren: vi.fn() };
    for (const d of [notReady, statusThrows]) {
      const r = await anfrageJson(await modul.planvorschlagErklaerungBehandeln(reqFuer({ bericht: basis, creditsFreigabe: 8 }, { token: T.lt }), true, { dispatcher: d }));
      expect(r.status).toBe(200);
      expect(r.daten.zusammenfassung).toBeNull();
      expect(JSON.stringify(r.daten)).not.toContain("geheim-status");
      expect(d.ausfuehren).not.toHaveBeenCalled();
    }

    // ausfuehren wirft, meldet Fehler, Sperrwort oder erfundene Zahl -> deterministisch, sammenfassung: null
    const badDispatchers = [
      { status: () => ({ bereit: true }), ausfuehren: async () => { throw new Error("geheim-fehler"); } },
      { status: () => ({ bereit: true }), ausfuehren: async () => ({ ok: false, grund: "KI_BUDGET", ergebnis: null }) },
      {
        status: () => ({ bereit: true }),
        ausfuehren: async () => ({
          ok: true,
          modus: "gemini_gateway",
          ergebnis: { status: "fertig", ergebnis: { text: "Der Plan ist 95% rechtssicher." }, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } },
        }),
      },
      {
        status: () => ({ bereit: true }),
        ausfuehren: async () => ({
          ok: true,
          modus: "gemini_gateway",
          ergebnis: { status: "fertig", ergebnis: { text: "Es gibt 999 offene Konflikte." }, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } },
        }),
      },
    ];
    for (const d of badDispatchers) {
      const r = await anfrageJson(await modul.planvorschlagErklaerungBehandeln(reqFuer({ bericht: basis, creditsFreigabe: 8 }, { token: T.lt }), true, { dispatcher: d }));
      expect(r.status).toBe(200);
      expect(r.daten.ok).toBe(true);
      expect(r.daten.zusammenfassung).toBeNull();
      expect(JSON.stringify(r.daten)).not.toContain("geheim-fehler");
    }

    // Notschalter kippt während des KI-Aufrufs -> 404, KI-Ausgabe verworfen
    const midFlight = {
      status: () => ({ bereit: true }),
      ausfuehren: async () => {
        process.env.CENTRIC_KI_NOTSCHALTER = "f13-a/m-a";
        return {
          ok: true,
          modus: "gemini_gateway",
          ergebnis: {
            status: "fertig",
            ergebnis: { text: "Offene Konflikte: 2." },
            kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
          },
        };
      },
    };
    const rFlip = await anfrageJson(await modul.planvorschlagErklaerungBehandeln(reqFuer({ bericht: basis, creditsFreigabe: 8 }, { token: T.lt }), true, { dispatcher: midFlight }));
    expect(rFlip.status).toBe(404);
    expect(rFlip.daten.zusammenfassung).toBeUndefined();
  });

  it("wahrt Modulhygiene ohne Gateway-Importe und ohne Live-Schalter-Mutationen", () => {
    const src = readFileSync(path.join(WURZEL, "server/funktionen/planvorschlag-erklaerung.mjs"), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    expect(src).not.toMatch(/intelligence\/gateway|hilfe\/gateway|fetch\(|process\.env|CENTRIC_KI_ANBIETER_LIVE|CENTRIC_GEMINI_GLOBAL_FREIGABE/);
    expect(src).toContain("PLANERTEXT_AN");
  });
});
