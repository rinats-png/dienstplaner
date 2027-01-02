/* ==========================================================================
   P27-W12 — SYNTHETISCHE BETREIBER-2FA-HTTP-E2E-SUITE
   ID 04.01 / 04.03 / 05.04 / 62 / 73

   Prüft die echten Handler direkt über `new Request(...)` mit isolierter
   Wegwerfablage (`CENTRIC_DATEN`, `CENTRIC_ZUSTAND`), synthetischen
   Betreiber-2FA-Sitzungen (`rolle: "betreiber", zweifaktor: true`) und
   echten TOTP-Codes (über `/api/anmelden` eingerichtet):

   1. Auth-Matrix & 2FA-Pflicht (fail-closed):
      - `/api/anmelden` unter `NODE_ENV=production` (403 einrichten -> TOTP
        einrichten -> Login ohne Code 401 -> falscher Code 401 -> gültiger
        Code 200 mit `zweifaktor: true` -> Replay 401).
      - Negativmatrix über alle Betreiber-Routen (unauth 401,
        `zweifaktor: false` 401 + Sitzung entfernt, Demo 403, MA 403,
        Leitung 403, fremde Herkunft 403) + `no-store` / `nosniff`.
   2. ID 04.01 / 04.03 — Mandanten, Selbststarts & Adressänderungen:
      - `daten.mjs`: `GET /api/bestand` (Betreiber-Sicht inkl.
        `adressAenderungen`-Weißliste, keine Personal-/Lohn-/Bankdaten),
        `PUT /api/bestand` (nur kaufmännische Felder), `POST /api/bestand-anlegen`,
        `GET /api/zugaenge-uebersicht`, `GET /api/raum-loeschen-vorschau`,
        `POST /api/raum-loeschen`, `POST /api/preisversion` (frisches TOTP).
      - `lage.mjs`: `GET /lage` (`selbststarts`, `meldungen`,
        `zugangsinventur`, `betreibercodes`, `tarifShadow`, 0 Klarnamen/PII).
   3. ID 62 — Einrichtungszugriff (`einrichtungszugriff.mjs`):
      - Vollständiger Ablauf Antrag -> Negativprüfungen -> Freigabe ->
        CSV-Upload (inkl. Formel-Entschärfung) -> Schichtplan -> Rollen ->
        Übergabe (sofortiger Zugriffsstopp 403) -> Bearbeitung -> atomare
        idempotente Übernahme (Replay 409) -> Widerruf (403) -> 4h-Ablauf
        (403) -> Mandantentrennung (404) -> Audit ohne Geheimnisse.
   4. ID 05.04 / 62 — Rabatte inkl. P1-Überberechnungs-/Doppelrabatt-Schutz:
      - `rabatte.mjs`: frisches TOTP + Replay-Sperre auf allen Schreibwegen;
        keine Kumulation von Standardrabatten (gleicher & überlappender Scope),
        Cross-Scope `ersetzen`, `basisKonditionen`-Spoofing (422),
        `freimonate`-Konflikt (422 & `doppelteVerguenstigungAbgelehnt`),
        `intelligence` unberührt, `aktionspaket` verdrängt nie
        Enterprise-Inklusivplatz, abgeschlossene Monate gesperrt,
        autoritative Preisversion, Mandanten-/Rollentrennung, KI-Guthaben
        nie negativ, idempotente Ablaufhinweise.
   5. ID 73 — Meldungen, Sicherungen, Datenschutz & Löschbuch:
      - `POST /lage`: `vorfall-anlegen`, `vorfall-stand` (inkl. 409),
        `quittieren`, `mail`, `push-anmelden`, unbekannte Aktion (400).
      - `daten.mjs`: `POST /api/sicherung` / `GET /api/sicherungen` /
        `POST /api/wiederherstellen` (Leitung 200; Betreiber & MA 403),
        `GET /api/auskunft` (Betreiber 403).
      - `ki-loeschkontrolle.mjs`: alle 5 Routen inkl. unbedingter
        2FA-Pflicht (auch ohne Pflichtschalter), CAS-Konflikt,
        `anfrage-dokumentieren` reicht nicht zur Wiederfreigabe (409),
        `nachweis-pruefen`, `wiederfreigabe`, Export JSON/CSV (Hash-Kette).
      - `supportzugriff.mjs`: Default 0 Zugriff (404), Leitungs-Grant mit
        2FA, streng lesende Betreiber-Einsicht (0 Geheimnisse, POST 405),
        sofortiger Widerruf (403), unbedingte 2FA-Pflicht (403).
      - Löschbuch (`CENTRIC_LOESCHBUCH="true"`): gültiges Buch -> 200,
        manipuliertes Siegel -> fail-closed 503 `LOESCHBUCH`.
   ========================================================================== */
// zeit-ok: feste Uhr (vi.setSystemTime) und explizite Kalendertage in Testdaten.

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 60_000 });

const WIRT = "127.0.0.1:3000";
const RAUM_A = "r-w12-alpha";
const RAUM_B = "r-w12-beta";
const RAUM_DEMO = "demo-w12-probe";
const PFEFFER = "pfeffer-p27-w12-synthetisch-0123456789abcdef";
const T0 = Date.UTC(2027, 1, 15, 10, 0, 15);
const TAG_MS = 86_400_000;
const BETRIEB_HASH = "a".repeat(32);
const RAUM_REF = "raum-ref-w12-01";

let wurzel, zustand, store, kiStore;
let daten, lage, ezMod, ezHandler, rabatteMod, kiHandler, supportHandler;
let B, K, C, ZF, S, SV, AH, KL, LB, schutz;
let jetzt = T0;
let nr = 0;

let btA; // Betreiber mit echtem TOTP und frischem Login
let ltA, ltB; // Leitungen mit echtem TOTP
let maToken, demoBtToken, demoKdToken;

const uhr = (ms) => {
  jetzt = ms;
  vi.setSystemTime(ms);
  if (ezMod) ezMod._uhrSetzen(() => ms);
  if (SV) SV._supportUhrSetzen(() => ms);
};

const totp = (b32, versatz = 0) => ZF.hotp(ZF.base32Dekodieren(b32), ZF.schrittZu(jetzt) + versatz);

async function http(handler, pfad, { method = "GET", token = null, body = undefined, origin = `http://${WIRT}` } = {}, extra = {}) {
  nr += 1;
  const headers = {
    host: WIRT,
    "x-forwarded-for": `10.120.${Math.floor(nr / 250) % 250}.${(nr % 250) + 1}`,
  };
  if (origin !== null) headers.origin = origin;
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const req = new Request(`http://${WIRT}${pfad}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const res = await handler(req, extra);
  const roh = await res.text();
  let json = {};
  try { json = JSON.parse(roh); } catch { /* CSV / leer */ }
  return { ...json, status: res.status, vorgangStatus: json.status, headers: res.headers, roh, json };
}

const rufeDaten = (pfad, opts) => http(daten, pfad, opts, {});
const rufeLage = (pfad, opts) => http(lage, pfad, opts, {});
const rufeEz = (pfad, opts) => http(ezHandler, pfad, opts, {});
const rufeRabatte = (pfad, opts) => http(
  (r, e) => rabatteMod.rabatteBehandeln(r, { store, jetztIso: new Date(jetzt).toISOString(), ...e }),
  pfad,
  opts,
  {},
);
const rufeKi = (pfad, opts) => http(kiHandler, pfad, opts, {});
const rufeSupport = (pfad, opts) => http(supportHandler, pfad, opts, {});

async function sitzungVorhanden(token) {
  return !!(await S.sitzungsSpeicher().get(S.sitzungsSchluessel(token), { type: "json" }));
}

async function kontoMit2FA(code, { bestand, rolle, person = null, betrieb = 0, mandantId = null, name = `Probe ${rolle}` }) {
  await K.kontoSchreiben(store, C.ablageSchluessel(code), {
    name,
    bestand,
    rolle,
    person,
    betrieb,
    mandantId,
    angelegt: "2026-06-01T00:00:00.000Z",
  });
  const beg = await rufeDaten("/api/anmelden", {
    method: "POST",
    body: { zugangscode: code, zweifaktorAktion: "beginnen" },
  });
  expect(beg.status, beg.roh).toBe(200);
  expect(beg.geheimnis).toBeTruthy();

  uhr(jetzt + 30_000);
  const best = await rufeDaten("/api/anmelden", {
    method: "POST",
    body: { zugangscode: code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(beg.geheimnis) },
  });
  expect(best.status, best.roh).toBe(200);
  expect(best.aktiv).toBe(true);

  uhr(jetzt + 30_000);
  const login = await rufeDaten("/api/anmelden", {
    method: "POST",
    body: { zugangscode: code, zweifaktor: totp(beg.geheimnis) },
  });
  expect(login.status, login.roh).toBe(200);
  expect(login.token).toBeTruthy();

  let letzterSchritt = ZF.schrittZu(jetzt);
  const frischerCode = () => {
    const akt = ZF.schrittZu(jetzt);
    const naechster = Math.max(letzterSchritt + 1, akt);
    if (naechster > akt) uhr(naechster * 30_000 + 15_000);
    letzterSchritt = naechster;
    return ZF.hotp(ZF.base32Dekodieren(beg.geheimnis), naechster);
  };
  const neuLogin = async () => {
    const c = frischerCode();
    const r = await rufeDaten("/api/anmelden", {
      method: "POST",
      body: { zugangscode: code, zweifaktor: c },
    });
    expect(r.status, r.roh).toBe(200);
    return r.token;
  };
  const abgelaufenerCode = () => ZF.hotp(ZF.base32Dekodieren(beg.geheimnis), ZF.schrittZu(jetzt) - 2);
  return { code, geheimnis: beg.geheimnis, token: login.token, frischerCode, abgelaufenerCode, neuLogin };
}

async function betreiberOhne2FAToken() {
  nr += 1;
  const s = await S.sitzungAnlegen({
    bestand: RAUM_A,
    name: "Betreiber Ohne2FA",
    rolle: "betreiber",
    person: null,
    betrieb: 0,
    mandantId: null,
    konto: C.ablageSchluessel(`W12-NO2FA-${nr}`),
    zweifaktor: false,
  }, 24 * 3600_000);
  return s.token;
}

async function betreiberStaleToken(benutzer, alterMs = 25 * 60_000) {
  const vorher = jetzt;
  uhr(vorher - alterMs);
  const s = await S.sitzungAnlegen({
    bestand: RAUM_A,
    name: "Betreiber Alt",
    rolle: "betreiber",
    person: null,
    betrieb: 0,
    mandantId: null,
    konto: C.ablageSchluessel(benutzer.code),
    zweifaktor: true,
  }, 24 * 3600_000);
  uhr(vorher);
  return s.token;
}

function mandantBasis(id, name, { tarif = "pro", preisversion = "2026-12-19", personen = [], extra = {} } = {}) {
  return {
    id,
    name,
    branche: "pflege",
    status: "aktiv",
    tarif,
    preisversion,
    preisversionZustimmungen: [],
    pakete: ["sicherheit"],
    standorte: [{ id: "s1", name: "Hauptstandort" }],
    einheiten: [{ id: "e1", name: "Station Nord", versatzTage: 0, standortId: "s1" }],
    dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
    zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] },
    anker: "2027-01-04",
    qualifikationen: [],
    personen,
    abweichungen: {},
    abwesenheiten: [],
    erfassung: {},
    einstempeln: {},
    notrufe: [],
    nachrichten: [],
    einspruenge: [],
    aenderungen: [],
    einstellungen: {
      ruhezeit: 11,
      maxFolge: 6,
      ausgleichGrenze: 40,
      geheimerWebhook: "https://geheim.example/hook-token",
      interneNotiz: "GEHEIME_BETRIEBSNOTIZ_W12",
    },
    anfragen: [],
    ...extra,
  };
}

function personBasis(id, rolle, vorname, nachname, extra = {}) {
  return {
    id,
    personalnummer: `PN-${id}`,
    vorname,
    nachname,
    rolle,
    bereich: rolle === "leitung" ? "ALLE" : "e1",
    status: "aktiv",
    eintritt: "2025-01-01",
    wochenstunden: 38.5,
    email: `${id}@example.invalid`,
    iban: "DE00000000000000000000",
    steuerId: "00000000000",
    lohn: 3900,
    notfallkontakt: "Notfallkontakt-Synthetisch",
    zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
    ...extra,
  };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p27-w12-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-p27-w12-z-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  process.env.CENTRIC_LOESCHBUCH = "false";

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  kiStore = getStore({ name: "centric-ki-lauf", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100_000 };
  }
  schutz.WEITERE.anmelden = { ziel: { versuche: 100_000, fenster: 300 }, gesamt: { versuche: 100_000, fenster: 300 } };
  schutz.NOTGRENZEN.anmelden = { versuche: 100_000, fenster: 300, gesamt: 100_000 };

  daten = (await import("../server/funktionen/daten.mjs")).default;
  lage = (await import("../server/funktionen/lage.mjs")).default;
  ezMod = await import("../server/funktionen/einrichtungszugriff.mjs");
  ezHandler = ezMod.default;
  rabatteMod = await import("../server/funktionen/rabatte.mjs");
  kiHandler = (await import("../server/funktionen/ki-loeschkontrolle.mjs")).default;
  supportHandler = (await import("../server/funktionen/supportzugriff.mjs")).default;

  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  C = await import("../server/lib/codes.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  S = await import("../server/lib/sitzungen.mjs");
  SV = await import("../server/lib/supportzugriff.mjs");
  AH = await import("../server/lib/alarm-historie.mjs");
  KL = await import("../server/lib/ki-loeschkontrolle.mjs");
  LB = await import("../server/lib/loeschbuch.mjs");

  uhr(T0);

  await B.bestandSchreiben(store, RAUM_A, {
    version: 9,
    stand: 1,
    session: null,
    selbststarts: [
      { id: "ss-seed-1", zeit: "2027-02-10T09:00:00.000Z", raum: RAUM_A, branche: "pflege" },
    ],
    mandanten: [
      mandantBasis("m-a", "Klinik Alpha Synthetisch", {
        tarif: "enterprise",
        preisversion: "2026-12-19",
        personen: [
          personBasis("lt-a", "leitung", "Ada", "AlphaLeitung"),
          personBasis("ma-a", "mitarbeiter", "Max", "AlphaKraft"),
        ],
        extra: {
          adressAenderungen: [
            {
              personId: "lt-a",
              zeit: "2027-02-12T11:30:00.000Z",
              von: "alt-lt@example.invalid",
              nach: "neu-lt@example.invalid",
              geheimnisFeld: "DARF_NICHT_ERSCHEINEN",
            },
          ],
        },
      }),
      mandantBasis("m-21", "Werk Beta 2027 Synthetisch", {
        tarif: "pro",
        preisversion: "2026-12-21",
        personen: [personBasis("lt-21", "leitung", "Bea", "BetaLeitung")],
      }),
    ],
  }, { durch: "W12-Setup" });

  await B.bestandSchreiben(store, RAUM_B, {
    version: 9,
    stand: 1,
    session: null,
    mandanten: [
      mandantBasis("m-b", "Haus Gamma Synthetisch", {
        tarif: "basis",
        preisversion: "2026-12-19",
        personen: [personBasis("lt-b", "leitung", "Clara", "GammaLeitung")],
      }),
    ],
  }, { durch: "W12-Setup" });

  await B.bestandSchreiben(store, RAUM_DEMO, {
    version: 9,
    stand: 1,
    session: null,
    mandanten: [
      mandantBasis("m-demo", "Demo Raum Synthetisch", {
        personen: [personBasis("lt-demo", "leitung", "Demo", "Leitung")],
      }),
    ],
  }, { durch: "W12-Setup" });

  await store.setJSON("selbststarts", [
    { id: "ss-lage-1", zeit: "2027-02-14T15:00:00.000Z", branche: "pflege" },
  ]);
  await AH.historieAendern(store, (h) => {
    h.ereignisse.push({
      id: "evt-w12-1",
      kennung: "ablage:test",
      stufe: "warnung",
      beginn: "2027-02-14T08:00:00.000Z",
      stufeSeit: "2027-02-14T08:00:00.000Z",
      zuletzt: "2027-02-15T09:00:00.000Z",
      ende: null,
      anzahl: 1,
      quittiert: null,
      eskaliert: 0,
      eskaliertUm: null,
    });
  });

  btA = await kontoMit2FA("W12B-ETRB-0001", { bestand: RAUM_A, rolle: "betreiber", name: "Betreiber W12" });
  ltA = await kontoMit2FA("W12L-EITA-0001", { bestand: RAUM_A, rolle: "leitung", person: "lt-a", betrieb: 0, mandantId: "m-a", name: "Ada AlphaLeitung" });
  ltB = await kontoMit2FA("W12L-EITB-0002", { bestand: RAUM_B, rolle: "leitung", person: "lt-b", betrieb: 0, mandantId: "m-b", name: "Clara GammaLeitung" });

  maToken = (await S.sitzungAnlegen({
    bestand: RAUM_A,
    name: "Max AlphaKraft",
    rolle: "mitarbeiter",
    person: "ma-a",
    betrieb: 0,
    mandantId: "m-a",
    konto: C.ablageSchluessel("W12M-AKRA-0001"),
  }, 24 * 3600_000)).token;

  demoBtToken = (await S.sitzungAnlegen({
    bestand: RAUM_DEMO,
    name: "Demo Betreiber",
    rolle: "betreiber",
    person: null,
    betrieb: 0,
    mandantId: null,
    demo: true,
    zweifaktor: true,
  }, 24 * 3600_000)).token;

  demoKdToken = (await S.sitzungAnlegen({
    bestand: RAUM_DEMO,
    name: "Demo Leitung",
    rolle: "leitung",
    person: "lt-demo",
    betrieb: 0,
    mandantId: "m-demo",
    demo: true,
  }, 24 * 3600_000)).token;
});

afterEach(() => {
  vi.unstubAllEnvs();
  process.env.CENTRIC_LOESCHBUCH = "false";
  LB.loeschbuchVergessen();
  ezMod._uhrSetzen(() => jetzt);
  SV._supportUhrSetzen(() => jetzt);
});

afterAll(async () => {
  ezMod._uhrSetzen(null);
  SV._supportUhrSetzen(() => Date.now());
  LB.loeschbuchVergessen();
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

describe("1. Auth-Matrix & Betreiber-2FA-Pflicht (fail-closed)", () => {
  it("erzwingt unter NODE_ENV=production TOTP-Einrichtung, lehnt fehlenden/falschen/wiederholten Code ab und setzt zweifaktor: true", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const code = "W12P-RODL-0001";
    await K.kontoSchreiben(store, C.ablageSchluessel(code), {
      name: "Prod Betreiber",
      bestand: RAUM_A,
      rolle: "betreiber",
      person: null,
      betrieb: 0,
      mandantId: null,
      angelegt: "2026-06-01T00:00:00.000Z",
    });

    const ohneEinrichtung = await rufeDaten("/api/anmelden", { method: "POST", body: { zugangscode: code } });
    expect(ohneEinrichtung.status).toBe(403);
    expect(ohneEinrichtung.zweifaktor).toBe("einrichten");
    expect(ohneEinrichtung.token).toBeUndefined();

    const beg = await rufeDaten("/api/anmelden", { method: "POST", body: { zugangscode: code, zweifaktorAktion: "beginnen" } });
    expect(beg.status).toBe(200);
    expect(beg.geheimnis).toBeTruthy();

    uhr(jetzt + 30_000);
    const best = await rufeDaten("/api/anmelden", {
      method: "POST",
      body: { zugangscode: code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(beg.geheimnis) },
    });
    expect(best.status).toBe(200);

    const ohneCode = await rufeDaten("/api/anmelden", { method: "POST", body: { zugangscode: code } });
    expect(ohneCode.status).toBe(401);
    expect(ohneCode.token).toBeUndefined();

    const falsch = await rufeDaten("/api/anmelden", { method: "POST", body: { zugangscode: code, zweifaktor: "000000" } });
    expect(falsch.status).toBe(401);
    expect(falsch.token).toBeUndefined();

    uhr(jetzt + 30_000);
    const gueltigerCode = totp(beg.geheimnis);
    const ok = await rufeDaten("/api/anmelden", { method: "POST", body: { zugangscode: code, zweifaktor: gueltigerCode } });
    expect(ok.status).toBe(200);
    expect(ok.token).toBeTruthy();
    const sitz = await S.sitzungLesen(new Request(`http://${WIRT}/x`, { headers: { authorization: `Bearer ${ok.token}` } }));
    expect(sitz).toBeTruthy();
    expect(sitz.zweifaktor).toBe(true);

    const replay = await rufeDaten("/api/anmelden", { method: "POST", body: { zugangscode: code, zweifaktor: gueltigerCode } });
    expect(replay.status).toBe(401);
    expect(replay.token).toBeUndefined();
  });

  it("weist unauth (401), zweifaktor: false (401 + Sitzung entfernt), Demo (403), MA (403), Leitung (403) und fremde Herkunft (403) über alle Betreiber-Routen ab", async () => {
    vi.stubEnv("CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT", "1");

    /* Wave-25D: FREMD-Guards (demo/nurSicherung/intelligence/platzhalter) an
       daten.mjs:1010,1170,1194,1264,1760 gehärtet -> demoBetreiber 403 aktiv geprüft.
       Bestehende unauth-Statuscodes (401/403) bleiben unverändert. */
    const routen = [
      ["lage-get", rufeLage, "/lage", "GET", undefined, true, 401],
      ["lage-post", rufeLage, "/lage", "POST", { aktion: "mail", adresse: "" }, true, 401],
      ["zugaenge-uebersicht", rufeDaten, `/api/zugaenge-uebersicht?bestand=${RAUM_A}`, "GET", undefined, true, 401],
      ["bestand-anlegen", rufeDaten, "/api/bestand-anlegen", "POST", { neu: true, vorlage: "leer", name: "Verboten" }, true, 403],
      ["raum-vorschau", rufeDaten, `/api/raum-loeschen-vorschau?bestand=${RAUM_B}`, "GET", undefined, true, 403],
      ["preisversion", rufeDaten, "/api/preisversion", "POST", { mandantId: "m-a", von: "Test" }, true, 401],
      ["ez-anfragen", rufeEz, "/api/einrichtungszugriff/anfragen", "POST", { raum: RAUM_A, mandantId: "m-a", grund: "Test" }, true, 401],
      ["rabatte-post", rufeRabatte, "/api/rabatte", "POST", { mandantId: "m-a", art: "prozentnachlass", prozent: 10, anwendungsbereich: "gesamt", begruendung: "Test" }, true, 401],
      ["rabatte-vorschau", rufeRabatte, "/api/rabatte/vorschau", "POST", { mandantId: "m-a", abrechnungsMonat: "2027-02", posten: [] }, true, 401],
      ["ki-lk-get", rufeKi, "/api/betreiber/ki-loeschkontrolle", "GET", undefined, true, 401],
      ["ki-lk-export", rufeKi, "/api/betreiber/ki-loeschkontrolle/export?format=json", "GET", undefined, true, 401],
      ["support-einsicht", rufeSupport, `/api/support-einsicht?raum=${RAUM_A}&mandantId=m-a&grantId=sg-000000000000000000000000`, "GET", undefined, true, 401],
    ];

    for (const [name, fn, pfad, method, body, pruefeDemoBetreiber, unauthStatus] of routen) {
      const unauth = await fn(pfad, { method, body });
      expect(unauth.status, `${name} unauth`).toBe(unauthStatus);

      const ohne2faToken = await betreiberOhne2FAToken();
      const ohne2fa = await fn(pfad, { method, token: ohne2faToken, body });
      expect(ohne2fa.status, `${name} ohne 2FA`).toBe(401);
      expect(await sitzungVorhanden(ohne2faToken), `${name} ohne 2FA Sitzung gelöscht`).toBe(false);

      if (pruefeDemoBetreiber) {
        const demoBt = await fn(pfad, { method, token: demoBtToken, body });
        expect(demoBt.status, `${name} demoBetreiber`).toBe(403);
      }

      const demoKd = await fn(pfad, { method, token: demoKdToken, body });
      expect(demoKd.status, `${name} demoKunde`).toBe(403);

      const ma = await fn(pfad, { method, token: maToken, body });
      expect(ma.status, `${name} MA`).toBe(403);

      const lt = await fn(pfad, { method, token: ltA.token, body });
      expect(lt.status, `${name} Leitung`).toBe(403);

      if (method === "POST") {
        const csrf = await fn(pfad, { method, token: btA.token, body, origin: "https://angreifer.example" });
        expect(csrf.status, `${name} fremde Herkunft`).toBe(403);
      }
    }
  });
});

describe("2. ID 04.01 / 04.03 — Mandanten, Selbststarts & Adressänderungen", () => {
  it("liefert über GET /api/bestand nur die Betreiber-Weißliste inkl. adressAenderungen ohne PII/Lohn/Bankdaten", async () => {
    vi.stubEnv("CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT", "1");
    const r = await rufeDaten("/api/bestand", { token: btA.token });
    expect(r.status, r.roh).toBe(200);
    expect(r.headers.get("cache-control")).toContain("no-store");
    expect(r.rolle).toBe("betreiber");
    expect(r.bestand.session).toBeNull();
    expect(Array.isArray(r.bestand.selbststarts)).toBe(true);
    expect(r.bestand.selbststarts[0].id).toBe("ss-seed-1");

    const mA = r.bestand.mandanten.find((m) => m.id === "m-a");
    expect(mA).toBeTruthy();
    expect(mA.adressAenderungen).toEqual([
      {
        personId: "lt-a",
        zeit: "2027-02-12T11:30:00.000Z",
        von: "alt-lt@example.invalid",
        nach: "neu-lt@example.invalid",
      },
    ]);

    for (const verboten of [
      "DARF_NICHT_ERSCHEINEN",
      "AlphaLeitung",
      "AlphaKraft",
      "DE00000000000000000000",
      "00000000000",
      "Notfallkontakt-Synthetisch",
      "GEHEIME_BETRIEBSNOTIZ_W12",
      "hook-token",
    ]) {
      expect(r.roh).not.toContain(verboten);
    }
  });

  it("PUT /api/bestand als Betreiber-2FA ändert nur kaufmännische Felder und lässt Personaldaten unverändert", async () => {
    vi.stubEnv("CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT", "1");
    const get = await rufeDaten("/api/bestand", { token: btA.token });
    expect(get.status).toBe(200);
    const kaufm = structuredClone(get.bestand);
    const mA = kaufm.mandanten.find((m) => m.id === "m-a");
    mA.rabattGrund = "W12-Synthetisch";
    mA.personen[0].vorname = "Manipulation";
    mA.personen[0].lohn = 99999;

    const put = await rufeDaten("/api/bestand", {
      method: "PUT",
      token: btA.token,
      body: { bestand: kaufm, etag: get.etag },
    });
    expect(put.status, put.roh).toBe(200);

    const roh = (await B.bestandLesen(store, RAUM_A)).bestand.mandanten.find((m) => m.id === "m-a");
    expect(roh.rabattGrund).toBe("W12-Synthetisch");
    expect(roh.personen[0].vorname).toBe("Ada");
    expect(roh.personen[0].lohn).toBe(3900);
  });

  it("legt einen neuen Mandantenraum an, inspiziert Zugänge und löscht ihn nur mit Vorschau + Bestätigung", async () => {
    vi.stubEnv("CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT", "1");
    const btFrisch = await btA.neuLogin();

    const anlage = await rufeDaten("/api/bestand-anlegen", {
      method: "POST",
      token: btFrisch,
      body: { neu: true, vorlage: "leer", name: "Neuer W12 Mandant", branche: "pflege" },
    });
    expect(anlage.status, anlage.roh).toBe(200);
    expect(anlage.bestand).toMatch(/^r-/);
    const neuerRaum = anlage.bestand;

    const zugaenge = await rufeDaten(`/api/zugaenge-uebersicht?bestand=${neuerRaum}`, { token: btFrisch });
    expect(zugaenge.status, zugaenge.roh).toBe(200);
    expect(zugaenge.roh).not.toContain("W12B-ETRB-0001");

    const eigen = await rufeDaten(`/api/raum-loeschen-vorschau?bestand=${RAUM_A}`, { token: btFrisch });
    expect(eigen.status).toBe(400);

    const ohneVorschau = await rufeDaten("/api/raum-loeschen", {
      method: "POST",
      token: btFrisch,
      body: { bestand: neuerRaum, bestaetigung: neuerRaum },
    });
    expect(ohneVorschau.status).toBe(409);

    const vorschau = await rufeDaten(`/api/raum-loeschen-vorschau?bestand=${neuerRaum}`, { token: btFrisch });
    expect(vorschau.status, vorschau.roh).toBe(200);
    expect(vorschau.stand).toBeTruthy();
    expect(vorschau.bestaetigung).toBeTruthy();

    const falschBest = await rufeDaten("/api/raum-loeschen", {
      method: "POST",
      token: btFrisch,
      body: { bestand: neuerRaum, vorschau: vorschau.stand, bestaetigung: "FALSCH" },
    });
    expect(falschBest.status).toBe(400);

    const geloescht = await rufeDaten("/api/raum-loeschen", {
      method: "POST",
      token: btFrisch,
      body: { bestand: neuerRaum, vorschau: vorschau.stand, bestaetigung: vorschau.bestaetigung },
    });
    expect(geloescht.status, geloescht.roh).toBe(200);
    expect(geloescht.ok).toBe(true);
  });

  it("wechselt die Preisversion nur mit frischem Betreiber-TOTP und weist fehlenden/falschen/replayed Code ab", async () => {
    vi.stubEnv("CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT", "1");
    const btFrisch = await btA.neuLogin();

    expect((await rufeDaten("/api/preisversion", {
      method: "POST",
      token: btFrisch,
      body: { mandantId: "m-a", von: "Ada Leitung" },
    })).status).toBe(401);

    expect((await rufeDaten("/api/preisversion", {
      method: "POST",
      token: btFrisch,
      body: { mandantId: "m-a", von: "Ada Leitung", zweifaktor: "000000" },
    })).status).toBe(401);

    const code = btA.frischerCode();
    const ok = await rufeDaten("/api/preisversion", {
      method: "POST",
      token: btFrisch,
      body: { mandantId: "m-a", von: "Ada Leitung", zweifaktor: code },
    });
    expect(ok.status, ok.roh).toBe(200);
    expect(ok.preisversion).toBeTruthy();
    expect(ok.preisversionZustimmungen.length).toBeGreaterThanOrEqual(1);

    const replay = await rufeDaten("/api/preisversion", {
      method: "POST",
      token: btFrisch,
      body: { mandantId: "m-a", von: "Ada Leitung", zweifaktor: code },
    });
    expect(replay.status).toBe(401);
  });

  it("GET /lage liefert Selbststarts, Meldungen, Zugangsinventur und Betreibercode-Lage ohne Klarnamen", async () => {
    vi.stubEnv("CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT", "1");
    const r = await rufeLage("/lage?tage=7", { token: btA.token });
    expect(r.status, r.roh).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.selbststarts).toHaveLength(1);
    expect(r.selbststarts[0].id).toBe("ss-lage-1");
    expect(r.meldungen).toBeTruthy();
    expect(Array.isArray(r.meldungen.ereignisse)).toBe(true);
    expect(Array.isArray(r.meldungen.vorfaelle)).toBe(true);
    expect(r.meldungen.betrieb).toBeTruthy();
    expect(r.zugangsinventur).toBeTruthy();
    expect(r.betreibercodes).toBeTruthy();
    expect(r.tarifShadow).toBeTruthy();
    expect(r.roh).not.toContain("AlphaLeitung");
    expect(r.roh).not.toContain("W12B-ETRB-0001");
  });
});

describe("3. ID 62 — Einrichtungszugriff End-to-End", () => {
  it("durchläuft Antrag -> Sperren -> Freigabe -> CSV-Formelschutz -> Übergabe-Stopp -> Übernahme (idempotent) -> Audit", async () => {
    vi.stubEnv("CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT", "1");

    const antrag = await rufeEz("/api/einrichtungszugriff/anfragen", {
      method: "POST",
      token: btA.token,
      body: { raum: RAUM_A, mandantId: "m-a", grund: "W12 Ersteinrichtung", umfang: "Personal, Schichtplan, Rollen", zweifaktor: btA.frischerCode() },
    });
    expect(antrag.status, antrag.roh).toBe(201);
    const id = antrag.vorgang.id;
    expect(antrag.vorgang.status).toBe("beantragt");
    expect(antrag.vorgang.zugriffAktiv).toBe(false);

    // Vor Freigabe darf Betreiber nicht hochladen
    const vorFreigabe = await rufeEz("/api/einrichtungszugriff/personal", {
      method: "POST",
      token: btA.token,
      body: { id, format: "csv", dateiname: "p.csv", inhalt: "personalnummer;vorname;nachname;email;einheit;rolle\n9001;Eva;Eins;eva@example.invalid;Station Nord;mitarbeiter" },
    });
    expect(vorFreigabe.status).toBe(403);

    // Mandanten- und Rollentrennung
    expect((await rufeEz(`/api/einrichtungszugriff/detail?id=${id}`, { token: ltB.token })).status).toBe(404);
    expect((await rufeEz("/api/einrichtungszugriff/entscheiden", { method: "POST", token: ltB.token, body: { id, zustimmen: true } })).status).toBe(404);
    expect((await rufeEz("/api/einrichtungszugriff/entscheiden", { method: "POST", token: maToken, body: { id, zustimmen: true } })).status).toBe(403);
    expect((await rufeEz("/api/einrichtungszugriff/entscheiden", { method: "POST", token: btA.token, body: { id, zustimmen: true } })).status).toBe(403);

    // Leitung A genehmigt
    const frei = await rufeEz("/api/einrichtungszugriff/entscheiden", {
      method: "POST",
      token: ltA.token,
      body: { id, zustimmen: true },
    });
    expect(frei.status, frei.roh).toBe(200);
    expect(frei.vorgang.status).toBe("aktiv");
    expect(frei.vorgang.zugriffAktiv).toBe(true);

    // Personal-CSV inkl. Formel-Injektion -> muss neutralisiert werden
    const pers = await rufeEz("/api/einrichtungszugriff/personal", {
      method: "POST",
      token: btA.token,
      body: {
        id,
        format: "csv",
        dateiname: "personal.csv",
        inhalt: "personalnummer;vorname;nachname;email;einheit;rolle\n9001;=SUM(A1);Test;eva@example.invalid;Station Nord;mitarbeiter",
        zweifaktor: btA.frischerCode(),
      },
    });
    expect(pers.status, pers.roh).toBe(200);
    expect(pers.vorgang.personal).toHaveLength(1);
    expect(pers.vorgang.personal[0].vorname).toBe("'=SUM(A1)");

    const sp = await rufeEz("/api/einrichtungszugriff/schichtplan", {
      method: "POST",
      token: btA.token,
      body: {
        id,
        format: "csv",
        dateiname: "plan.csv",
        inhalt: "personalnummer;datum;dienst\n9001;2027-03-01;F",
        zweifaktor: btA.frischerCode(),
      },
    });
    expect(sp.status, sp.roh).toBe(200);
    expect(sp.vorgang.schichtplan).toHaveLength(1);

    const pKey = pers.vorgang.personal[0].key;
    const rollen = await rufeEz("/api/einrichtungszugriff/rollen", {
      method: "POST",
      token: btA.token,
      body: { id, rollen: { [pKey]: "planer" }, zweifaktor: btA.frischerCode() },
    });
    expect(rollen.status, rollen.roh).toBe(200);

    // Übergabe -> sofortiger atomarer Zugriffsstopp
    const ueb = await rufeEz("/api/einrichtungszugriff/uebergeben", {
      method: "POST",
      token: btA.token,
      body: { id, zweifaktor: btA.frischerCode() },
    });
    expect(ueb.status, ueb.roh).toBe(200);
    expect(ueb.vorgang.status).toBe("uebergeben");
    expect(ueb.vorgang.zugriffAktiv).toBe(false);

    const nachUebergabe = await rufeEz("/api/einrichtungszugriff/rollen", {
      method: "POST",
      token: btA.token,
      body: { id, rollen: { [pKey]: "leitung" } },
    });
    expect(nachUebergabe.status).toBe(403);

    // Kunde korrigiert Formel-Zelle und übernimmt atomar
    const bearb = await rufeEz("/api/einrichtungszugriff/bearbeiten", {
      method: "POST",
      token: ltA.token,
      body: { id, personalAenderungen: [{ key: pKey, vorname: "Eva", rolle: "mitarbeiter" }] },
    });
    expect(bearb.status, bearb.roh).toBe(200);

    const preise = await rufeEz(`/api/einrichtungszugriff/preise?id=${id}`, { token: ltA.token });
    expect(preise.status, preise.roh).toBe(200);
    expect(preise.entwurfsHash).toBeTruthy();
    expect(preise.vorschauHash).toBeTruthy();

    const ueber = await rufeEz("/api/einrichtungszugriff/uebernehmen", {
      method: "POST",
      token: ltA.token,
      body: { id, entwurfsHash: preise.entwurfsHash, vorschauHash: preise.vorschauHash },
    });
    expect(ueber.status, ueber.roh).toBe(200);
    expect(ueber.vorgang.status).toBe("uebernommen");
    expect(ueber.vorgang.uebernahmeErgebnis.personenAngelegt).toBe(1);

    // Zweite Übernahme -> 409 idempotent, keine Dubletten
    const replay = await rufeEz("/api/einrichtungszugriff/uebernehmen", {
      method: "POST",
      token: ltA.token,
      body: { id, entwurfsHash: preise.entwurfsHash, vorschauHash: preise.vorschauHash },
    });
    expect(replay.status).toBe(409);

    const audit = await rufeEz(`/api/einrichtungszugriff/audit?id=${id}`, { token: btA.token });
    expect(audit.status, audit.roh).toBe(200);
    expect(audit.audit.length).toBeGreaterThanOrEqual(7);
    expect(audit.roh).not.toContain("W12B-ETRB-0001");
    expect((await rufeEz(`/api/einrichtungszugriff/audit?id=${id}`, { token: ltB.token })).status).toBe(404);
  });

  it("stoppt Betreiberzugriff sofort bei Kundenwiderruf und nach Ablauf der 4-Stunden-Frist", async () => {
    vi.stubEnv("CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT", "1");

    const a1 = await rufeEz("/api/einrichtungszugriff/anfragen", {
      method: "POST",
      token: btA.token,
      body: { raum: RAUM_A, mandantId: "m-a", grund: "Widerrufstest", zweifaktor: btA.frischerCode() },
    });
    const id1 = a1.vorgang.id;
    expect((await rufeEz("/api/einrichtungszugriff/entscheiden", { method: "POST", token: ltA.token, body: { id: id1, zustimmen: true } })).status).toBe(200);
    expect((await rufeEz("/api/einrichtungszugriff/widerrufen", { method: "POST", token: ltA.token, body: { id: id1, grund: "Sofortstopp" } })).status).toBe(200);
    expect((await rufeEz("/api/einrichtungszugriff/rollen", { method: "POST", token: btA.token, body: { id: id1, rollen: {} } })).status).toBe(403);

    const a2 = await rufeEz("/api/einrichtungszugriff/anfragen", {
      method: "POST",
      token: btA.token,
      body: { raum: RAUM_A, mandantId: "m-a", grund: "Ablauftest", zweifaktor: btA.frischerCode() },
    });
    const id2 = a2.vorgang.id;
    expect((await rufeEz("/api/einrichtungszugriff/entscheiden", { method: "POST", token: ltA.token, body: { id: id2, zustimmen: true } })).status).toBe(200);

    // 4 Stunden + 1 Minute vorspulen
    const vorher = jetzt;
    ezMod._uhrSetzen(() => vorher + 4 * 3600_000 + 60_000);
    const nachAblauf = await rufeEz("/api/einrichtungszugriff/rollen", {
      method: "POST",
      token: btA.token,
      body: { id: id2, rollen: {} },
    });
    expect(nachAblauf.status).toBe(403);
  });
});

describe("4. ID 05.04 / 62 — Rabatte & P1-Überberechnungs-/Doppelrabatt-Schutz", () => {
  it("erzwingt frisches TOTP und Replay-Schutz auf allen Schreibwegen; verweigert veraltete Sitzung und falsche Rollen", async () => {
    vi.stubEnv("CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT", "1");
    const btFrisch = await btA.neuLogin();
    const stale = await betreiberStaleToken(btA, 25 * 60_000);

    const basisRabatt = {
      mandantId: "m-a",
      art: "prozentnachlass",
      prozent: 20,
      anwendungsbereich: "grundtarif",
      gueltigAb: "2027-02-01",
      gueltigBis: "2027-06-30",
      begruendung: "W12 Pilotnachlass",
    };

    expect((await rufeRabatte("/api/rabatte", { method: "POST", token: stale, body: { ...basisRabatt, zweifaktor: btA.frischerCode() } })).status).toBe(401);
    expect((await rufeRabatte("/api/rabatte", { method: "POST", token: btFrisch, body: basisRabatt })).status).toBe(401);
    expect((await rufeRabatte("/api/rabatte", { method: "POST", token: btFrisch, body: { ...basisRabatt, zweifaktor: btA.abgelaufenerCode() } })).status).toBe(401);

    const totp1 = btA.frischerCode();
    const angelegt = await rufeRabatte("/api/rabatte", {
      method: "POST",
      token: btFrisch,
      body: { ...basisRabatt, zweifaktor: totp1 },
    });
    expect(angelegt.status, angelegt.roh).toBe(201);
    expect(angelegt.kondition.zweifaktor).toBeUndefined();
    const rid = angelegt.kondition.id;

    // Replay desselben Codes -> 401
    expect((await rufeRabatte("/api/rabatte", { method: "POST", token: btFrisch, body: { ...basisRabatt, zweifaktor: totp1 } })).status).toBe(401);

    // PATCH, ablauf-pruefen, beenden mit frischem TOTP
    const patch = await rufeRabatte("/api/rabatte", {
      method: "PATCH",
      token: btFrisch,
      body: { id: rid, prozent: 15, zweifaktor: btA.frischerCode() },
    });
    expect(patch.status, patch.roh).toBe(200);
    expect(patch.kondition.prozent).toBe(15);

    const ablauf = await rufeRabatte("/api/rabatte/ablauf-pruefen", {
      method: "POST",
      token: btFrisch,
      body: { jetztIso: "2027-06-23T12:00:00.000Z", zweifaktor: btA.frischerCode() },
    });
    expect(ablauf.status, ablauf.roh).toBe(200);

    const ende = await rufeRabatte("/api/rabatte/beenden", {
      method: "POST",
      token: btFrisch,
      body: { id: rid, begruendung: "Testabschluss", zweifaktor: btA.frischerCode() },
    });
    expect(ende.status, ende.roh).toBe(200);
    expect(ende.kondition.status).toBe("beendet");

    // Mandantentrennung beim Lesen
    expect((await rufeRabatte("/api/rabatte?mandantId=m-b", { token: ltA.token })).status).toBe(403);
    const kundenListe = await rufeRabatte("/api/rabatte", { token: ltA.token });
    expect(kundenListe.status).toBe(200);
    expect(kundenListe.mandantId).toBe("m-a");
    expect((await rufeRabatte("/api/rabatte", { token: maToken })).status).toBe(403);
  });

  it("verhindert Doppelrabattierung, Cross-Scope-Kumulation, Spoofing, Freimonate-Konflikte und Inklusivplatz-Verdrängung (P1)", async () => {
    vi.stubEnv("CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT", "1");
    const btFrisch = await btA.neuLogin();

    // 1. Standard-Rabatte kumulieren weder im selben noch über überlappende Scopes
    const vStd = rabatteMod.rabatteAufPostenAnwenden(
      [
        { text: "Grundtarif", art: "grundtarif", betragEuro: 100 },
        { text: "Paket Sicherheit", art: "paket", paketId: "sicherheit", betragEuro: 100 },
        { text: "Intelligence", art: "intelligence", betragEuro: 39 },
      ],
      [
        { id: "rk_pilot", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "grundtarif", gueltigAb: "2027-01-01", gueltigBis: "2027-06-30" },
        { id: "rk_jahr", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "gesamt", gueltigAb: "2027-01-01", gueltigBis: "2027-12-31" },
      ],
      "2027-02",
    );
    expect(vStd.posten[0].endbetragEuro).toBe(80);
    expect(vStd.posten[1].endbetragEuro).toBe(90);
    expect(vStd.posten[2].endbetragEuro).toBe(39);
    expect(vStd.endsummeEuro).toBe(209);

    // 2. Cross-Scope "ersetzen" auf "gesamt" verdrängt Teilbereichs-Standardrabatt (nie 72 €)
    const vErs = rabatteMod.rabatteAufPostenAnwenden(
      [
        { text: "Grundtarif", art: "grundtarif", betragEuro: 100 },
        { text: "Planer", art: "planer", betragEuro: 100 },
      ],
      [
        { id: "rk_std_g", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "grundtarif", gueltigAb: "2027-01-01", gueltigBis: "2027-12-31" },
        { id: "rk_ers_all", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "gesamt", individuell: true, kombinationsModus: "ersetzen", gueltigAb: "2027-01-01", gueltigBis: "2027-03-31" },
      ],
      "2027-02",
    );
    expect(vErs.posten[0].endbetragEuro).toBe(90);
    expect(vErs.posten[1].endbetragEuro).toBe(90);
    expect(vErs.endsummeEuro).toBe(180);

    // 3. HTTP-Vorschau: basisKonditionen Anti-Spoofing (individuell / ersetzen / freimonate -> 422)
    for (const badBasis of [
      [{ id: "preismodell:x", art: "prozentnachlass", prozent: 10, anwendungsbereich: "gesamt", individuell: true }],
      [{ id: "preismodell:y", art: "prozentnachlass", prozent: 10, anwendungsbereich: "gesamt", kombinationsModus: "ersetzen" }],
      [{ id: "preismodell:z", art: "freimonate", anzahlMonate: 1, startMonat: "2027-02" }],
    ]) {
      const spoof = await rufeRabatte("/api/rabatte/vorschau", {
        method: "POST",
        token: btFrisch,
        body: { mandantId: "m-a", abrechnungsMonat: "2027-02", posten: [], basisKonditionen: badBasis },
      });
      expect(spoof.status).toBe(422);
    }

    // 4. Unbekannte Preisversion -> 422
    expect((await rufeRabatte("/api/rabatte/vorschau", {
      method: "POST",
      token: btFrisch,
      body: { mandantId: "m-a", abrechnungsMonat: "2027-02", preisversion: "1999-01-01", posten: [] },
    })).status).toBe(422);

    // 5. Freimonate: konfliktbehaftete Variante wird bei Anlage abgewiesen (422), Intelligence bleibt unberührt
    const fm1 = await rufeRabatte("/api/rabatte", {
      method: "POST",
      token: btFrisch,
      body: {
        mandantId: "m-21",
        art: "freimonate",
        anzahlMonate: 1,
        startMonat: "2027-03",
        freimonateVariante: "preisreduzierung",
        begruendung: "Start-Freimonat",
        zweifaktor: btA.frischerCode(),
      },
    });
    expect(fm1.status, fm1.roh).toBe(201);

    const fmKonflikt = await rufeRabatte("/api/rabatte", {
      method: "POST",
      token: btFrisch,
      body: {
        mandantId: "m-21",
        art: "freimonate",
        anzahlMonate: 1,
        startMonat: "2027-03",
        freimonateVariante: "laufzeitverlaengerung",
        begruendung: "Widerspruch",
        zweifaktor: btA.frischerCode(),
      },
    });
    expect(fmKonflikt.status).toBe(422);

    const fmVorschau = await rufeRabatte("/api/rabatte/vorschau", {
      method: "POST",
      token: btFrisch,
      body: {
        mandantId: "m-21",
        abrechnungsMonat: "2027-03",
        posten: [
          { text: "Pro", art: "grundtarif", betragEuro: 159 },
          { text: "Intelligence", art: "intelligence", betragEuro: 39 },
        ],
      },
    });
    expect(fmVorschau.status, fmVorschau.roh).toBe(200);
    expect(fmVorschau.rabattBetragEuro).toBe(159);
    expect(fmVorschau.endsummeEuro).toBe(39);

    const fmDoppel = await rufeRabatte("/api/rabatte/vorschau", {
      method: "POST",
      token: btFrisch,
      body: {
        mandantId: "m-21",
        abrechnungsMonat: "2027-03",
        laufzeitVerlaengert: true,
        posten: [{ text: "Pro", art: "grundtarif", betragEuro: 159 }],
      },
    });
    expect(fmDoppel.status).toBe(200);
    expect(fmDoppel.doppelteVerguenstigungAbgelehnt).toBe(true);
    expect(fmDoppel.endsummeEuro).toBe(159);

    // 6. Abgeschlossener Monat wird niemals rückwirkend rabattiert
    const altMonat = await rufeRabatte("/api/rabatte/vorschau", {
      method: "POST",
      token: btFrisch,
      body: {
        mandantId: "m-21",
        abrechnungsMonat: "2027-03",
        abgeschlosseneMonate: ["2027-03"],
        posten: [{ text: "Pro", art: "grundtarif", betragEuro: 159 }],
      },
    });
    expect(altMonat.rueckwirkendGesperrt).toBe(true);
    expect(altMonat.rabattBetragEuro).toBe(0);
    expect(altMonat.endsummeEuro).toBe(159);

    // 7. Aktionspaket erzwingt verdrängtInklusivplatz: false
    const akt = await rufeRabatte("/api/rabatte", {
      method: "POST",
      token: btFrisch,
      body: {
        mandantId: "m-a",
        art: "aktionspaket",
        paketId: "sicherheit",
        gueltigAb: "2027-02-01",
        gueltigBis: "2027-05-31",
        verdrängtInklusivplatz: true,
        begruendung: "Aktion ohne Verdrängung",
        zweifaktor: btA.frischerCode(),
      },
    });
    expect(akt.status, akt.roh).toBe(201);
    expect(akt.kondition["verdrängtInklusivplatz"]).toBe(false);

    // 8. KI-Guthaben: atomarer Verbrauch, niemals < 0
    const ki = await rufeRabatte("/api/rabatte", {
      method: "POST",
      token: btFrisch,
      body: {
        mandantId: "m-a",
        art: "kiGuthaben",
        kontingent: 50,
        gueltigAb: "2027-02-01",
        gueltigBis: "2027-08-31",
        begruendung: "Startguthaben",
        zweifaktor: btA.frischerCode(),
      },
    });
    expect(ki.status, ki.roh).toBe(201);
    const vOk = await rufeRabatte("/api/rabatte/ki-verbrauch", {
      method: "POST",
      token: btFrisch,
      body: { mandantId: "m-a", konditionId: ki.kondition.id, einheiten: 30, zweifaktor: btA.frischerCode() },
    });
    expect(vOk.status, vOk.roh).toBe(200);
    const vZuViel = await rufeRabatte("/api/rabatte/ki-verbrauch", {
      method: "POST",
      token: btFrisch,
      body: { mandantId: "m-a", konditionId: ki.kondition.id, einheiten: 25, zweifaktor: btA.frischerCode() },
    });
    expect(vZuViel.status).toBe(409);
  });
});

describe("5. ID 73 — Meldungen, Sicherungen, Datenschutz, KI-Löschkontrolle, Supportzugriff & Löschbuch", () => {
  it("verwaltet Meldungen und DSGVO-Vorfälle über POST /lage mit Zustandsübergängen", async () => {
    vi.stubEnv("CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT", "1");

    const vorfall = await rufeLage("/lage", {
      method: "POST",
      token: btA.token,
      body: { aktion: "vorfall-anlegen", kenntnis: "2027-02-15T09:00:00.000Z", zweifaktor: btA.frischerCode() },
    });
    expect(vorfall.status, vorfall.roh).toBe(200);
    expect(vorfall.id).toBeTruthy();

    // Ungültiger Sprung erfasst -> abgeschlossen -> 409
    expect((await rufeLage("/lage", {
      method: "POST",
      token: btA.token,
      body: { aktion: "vorfall-stand", id: vorfall.id, status: "abgeschlossen", zweifaktor: btA.frischerCode() },
    })).status).toBe(409);

    for (const st of ["bewertet", "gemeldet", "abgeschlossen"]) {
      expect((await rufeLage("/lage", {
        method: "POST",
        token: btA.token,
        body: { aktion: "vorfall-stand", id: vorfall.id, status: st, zweifaktor: btA.frischerCode() },
      })).status).toBe(200);
    }

    expect((await rufeLage("/lage", { method: "POST", token: btA.token, body: { aktion: "quittieren", id: "evt-w12-1", zweifaktor: btA.frischerCode() } })).status).toBe(200);
    expect((await rufeLage("/lage", { method: "POST", token: btA.token, body: { aktion: "quittieren", id: "unbekannt", zweifaktor: btA.frischerCode() } })).status).toBe(404);
    expect((await rufeLage("/lage", { method: "POST", token: btA.token, body: { aktion: "mail", adresse: "ungueltig", zweifaktor: btA.frischerCode() } })).status).toBe(422);
    expect((await rufeLage("/lage", { method: "POST", token: btA.token, body: { aktion: "mail", adresse: "alarm@example.invalid", zweifaktor: btA.frischerCode() } })).status).toBe(200);
    expect((await rufeLage("/lage", { method: "POST", token: btA.token, body: { aktion: "push-anmelden", anmeldung: { endpoint: "http://unsicher.example/push" }, zweifaktor: btA.frischerCode() } })).status).toBe(422);
    expect((await rufeLage("/lage", { method: "POST", token: btA.token, body: { aktion: "unbekannt" } })).status).toBe(400);
  });

  it("wahrt Rollentrennung bei Sicherungen/Wiederherstellung und Art.-15-Auskunft", async () => {
    vi.stubEnv("CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT", "1");

    const angelegt = await rufeDaten("/api/sicherung", { method: "POST", token: ltA.token, body: {} });
    expect(angelegt.status, angelegt.roh).toBe(200);
    expect(angelegt.marke).toBeTruthy();

    const liste = await rufeDaten("/api/sicherungen", { token: ltA.token });
    expect(liste.status, liste.roh).toBe(200);
    expect(liste.sicherungen.some((x) => x.marke === angelegt.marke)).toBe(true);

    // Betreiber und MA dürfen keine mandantenbezogenen Sicherungs-/Restore- oder Auskunftswege ziehen
    expect((await rufeDaten("/api/sicherung", { method: "POST", token: btA.token, body: {} })).status).toBe(403);
    expect((await rufeDaten("/api/sicherungen", { token: btA.token })).status).toBe(403);
    expect((await rufeDaten("/api/wiederherstellen", { method: "POST", token: btA.token, body: { marke: angelegt.marke } })).status).toBe(403);
    expect((await rufeDaten("/api/sicherung", { method: "POST", token: maToken, body: {} })).status).toBe(403);
    expect((await rufeDaten("/api/sicherungen", { token: maToken })).status).toBe(403);
    expect((await rufeDaten("/api/auskunft", { token: btA.token })).status).toBe(403);
  });

  it("KI-Löschkontrolle: alle 5 Routen mit unbedingter 2FA-Pflicht, CAS-Wiederfreigabe und Hashketten-Export", async () => {
    const startMs = jetzt;
    const lkDienst = KL.erzeugeKiLoeschkontrolle({
      store: kiStore,
      jetzt: () => jetzt,
      zufallId: () => "lk-w12-0001",
    });
    const vorgang = await lkDienst.erfasseUebermittlung({
      anbieter: "extern-a",
      modell: "modell-1",
      betriebHash: BETRIEB_HASH,
      raumRef: RAUM_REF,
      vorgangsRef: "vg-w12-0001",
      enthaeltKlarnamen: true,
      fristTage: 7,
    });
    try {
      uhr(startMs + 7 * TAG_MS + 1000);
      await lkDienst.pruefeFristen();
      const btKi = await btA.neuLogin();

      // Unbedingte 2FA-Pflicht auch ohne Pflichtschalter (NODE_ENV=test)
      const ohne2fa = await betreiberOhne2FAToken();
      const rOhne2fa = await rufeKi("/api/betreiber/ki-loeschkontrolle", { token: ohne2fa });
      expect(rOhne2fa.status).toBe(401);
      expect(rOhne2fa.zweifaktor).toBe("neu-anmelden");
      expect(await sitzungVorhanden(ohne2fa)).toBe(false);

      const ov = await rufeKi("/api/betreiber/ki-loeschkontrolle?filter=tag7_ueberfaellig", { token: btKi });
      expect(ov.status, ov.roh).toBe(200);
      expect(ov.headers.get("cache-control")).toBe("no-store");
      expect(ov.headers.get("x-content-type-options")).toBe("nosniff");
      expect(ov.vorgaenge).toHaveLength(1);
      expect(ov.sperren).toHaveLength(1);

      // Rollen-Spoofing im Rumpf -> 400
      expect((await rufeKi("/api/betreiber/ki-loeschkontrolle/anfrage-dokumentieren", {
        method: "POST",
        token: btKi,
        body: { vorgangId: vorgang.id, erwarteteNr: ov.vorgaenge[0].nr, rolle: "leitung", zweifaktor: btA.frischerCode() },
      })).status).toBe(400);

      const anf = await rufeKi("/api/betreiber/ki-loeschkontrolle/anfrage-dokumentieren", {
        method: "POST",
        token: btKi,
        body: { vorgangId: vorgang.id, erwarteteNr: ov.vorgaenge[0].nr, zweifaktor: btA.frischerCode() },
      });
      expect(anf.status, anf.roh).toBe(200);
      expect(anf.loeschStatus).toBe("angefragt");

      // „angefragt“ reicht nicht zur Wiederfreigabe -> 409
      const zuFrueh = await rufeKi("/api/betreiber/ki-loeschkontrolle/wiederfreigabe", {
        method: "POST",
        token: btKi,
        body: { scopeHash: ov.sperren[0].scopeHash, erwarteteNr: ov.sperren[0].nr, nachweisRef: "wf-w12-0001", bestaetigt: true, zweifaktor: btA.frischerCode() },
      });
      expect(zuFrueh.status).toBe(409);

      const nw = await rufeKi("/api/betreiber/ki-loeschkontrolle/nachweis-pruefen", {
        method: "POST",
        token: btKi,
        body: { vorgangId: vorgang.id, erwarteteNr: anf.nr, ergebnis: "geprueft_ok", nachweisRef: "nw-w12-0001", zweifaktor: btA.frischerCode() },
      });
      expect(nw.status, nw.roh).toBe(200);
      expect(nw.loeschStatus).toBe("bestaetigt");

      // Falscher CAS-Zähler -> 409
      expect((await rufeKi("/api/betreiber/ki-loeschkontrolle/wiederfreigabe", {
        method: "POST",
        token: btKi,
        body: { scopeHash: ov.sperren[0].scopeHash, erwarteteNr: ov.sperren[0].nr + 9, nachweisRef: "wf-w12-0001", bestaetigt: true, zweifaktor: btA.frischerCode() },
      })).status).toBe(409);

      const frei = await rufeKi("/api/betreiber/ki-loeschkontrolle/wiederfreigabe", {
        method: "POST",
        token: btKi,
        body: { scopeHash: ov.sperren[0].scopeHash, erwarteteNr: ov.sperren[0].nr, nachweisRef: "wf-w12-0001", bestaetigt: true, zweifaktor: btA.frischerCode() },
      });
      expect(frei.status, frei.roh).toBe(200);
      expect(frei.klarnamenPausiert).toBe(false);

      const expJson = await rufeKi("/api/betreiber/ki-loeschkontrolle/export?format=json", { token: btKi });
      expect(expJson.status, expJson.roh).toBe(200);
      expect(expJson.hashKette).toBe(true);
      expect(expJson.ketteOk).toBe(true);
      expect(expJson.roh).not.toMatch(/vorname|nachname|prompt|email|personId|freitext/i);

      const expCsv = await rufeKi("/api/betreiber/ki-loeschkontrolle/export?format=csv", { token: btKi });
      expect(expCsv.status).toBe(200);
      expect(expCsv.headers.get("content-type")).toContain("text/csv");
      expect(expCsv.headers.get("content-disposition")).toContain("attachment");
    } finally {
      uhr(startMs);
    }
  });

  it("Supportzugriff (§ 19): Default 0 Zugriff, Leitungs-Grant, streng lesende Betreiber-Einsicht, Widerruf und unbedingte 2FA-Pflicht", async () => {
    const btSupport = await btA.neuLogin();
    const leer = await rufeSupport(`/api/support-einsicht?raum=${RAUM_A}&mandantId=m-a&grantId=sg-000000000000000000000000`, {
      token: btSupport,
    });
    expect(leer.status).toBe(404);

    // Unbedingte 2FA-Pflicht auch ohne Pflichtschalter (NODE_ENV=test)
    const ohne2fa = await betreiberOhne2FAToken();
    const rOhne2fa = await rufeSupport(`/api/support-einsicht?raum=${RAUM_A}&mandantId=m-a&grantId=sg-000000000000000000000000`, {
      token: ohne2fa,
    });
    expect(rOhne2fa.status).toBe(403);
    expect(rOhne2fa.code).toBe("ZWEIFAKTOR_PFLICHT");

    const ltFrisch = await ltA.neuLogin();
    const grantRes = await rufeSupport("/api/support-freigabe", {
      method: "POST",
      token: ltFrisch,
      body: {
        supportfallId: "SUP-W12-001",
        berechtigung: C.ablageSchluessel(btA.code),
        zweck: "Pruefung der Schichtplanstruktur nach Rueckfrage",
        umfang: ["konfiguration", "planstruktur", "protokoll_meta"],
        dauerMinuten: 60,
        zweifaktor: ltA.frischerCode(),
      },
    });
    expect(grantRes.status, grantRes.roh).toBe(201);
    const grantId = grantRes.grant.id;

    // Betreiber darf weder Grants anlegen noch schreibend auf support-einsicht zugreifen
    expect((await rufeSupport("/api/support-freigabe", { method: "POST", token: btSupport, body: {} })).status).toBe(403);
    expect((await rufeSupport(`/api/support-einsicht?raum=${RAUM_A}&mandantId=m-a&grantId=${grantId}`, { method: "POST", token: btSupport, body: {} })).status).toBe(405);

    const einsicht = await rufeSupport(`/api/support-einsicht?raum=${RAUM_A}&mandantId=m-a&grantId=${grantId}`, {
      token: btSupport,
    });
    expect(einsicht.status, einsicht.roh).toBe(200);
    for (const verboten of [
      "AlphaLeitung",
      "DE00000000000000000000",
      "00000000000",
      "Notfallkontakt-Synthetisch",
      "GEHEIME_BETRIEBSNOTIZ_W12",
      "hook-token",
    ]) {
      expect(einsicht.roh).not.toContain(verboten);
    }

    // Mandant B darf Grant von A nicht widerrufen / einsehen
    const ltBFrisch = await ltB.neuLogin();
    expect((await rufeSupport("/api/support-freigabe/widerrufen", { method: "POST", token: ltBFrisch, body: { grantId } })).status).toBe(404);

    // Leitung A widerruft -> Betreiberzugriff sofort 403
    expect((await rufeSupport("/api/support-freigabe/widerrufen", { method: "POST", token: ltFrisch, body: { grantId } })).status).toBe(200);
    expect((await rufeSupport(`/api/support-einsicht?raum=${RAUM_A}&mandantId=m-a&grantId=${grantId}`, { token: btSupport })).status).toBe(403);
  });

  it("Löschbuch (CENTRIC_LOESCHBUCH=true): erlaubt gültiges Buch (200) und sperrt fail-closed bei manipuliertem Siegel (503)", async () => {
    vi.stubEnv("CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT", "1");
    vi.stubEnv("CENTRIC_LOESCHBUCH", "true");
    LB.loeschbuchVergessen();
    const btLb = await btA.neuLogin();
    const ltLb = await ltA.neuLogin();

    const ok = await rufeDaten("/api/bestand", { token: btLb });
    expect(ok.status, ok.roh).toBe(200);

    const buchPfad = path.join(zustand, LB.LOESCHBUCH_DATEI);
    const original = await readFile(buchPfad, "utf8");
    const kaputt = JSON.parse(original);
    kaputt.siegel = "0".repeat(64);
    await writeFile(buchPfad, JSON.stringify(kaputt), "utf8");
    LB.loeschbuchVergessen();

    try {
      const btSperre = await rufeDaten("/api/bestand", { token: btLb });
      expect(btSperre.status).toBe(503);
      expect(btSperre.code).toBe("LOESCHBUCH");

      const ltSperre = await rufeDaten("/api/bestand", { token: ltLb });
      expect(ltSperre.status).toBe(503);
      expect(ltSperre.code).toBe("LOESCHBUCH");
    } finally {
      await writeFile(buchPfad, original, "utf8");
      LB.loeschbuchVergessen();
    }

    const wiederOk = await rufeDaten("/api/bestand", { token: btLb });
    expect(wiederOk.status, wiederOk.roh).toBe(200);
  });
});
