/* ==========================================================================
   P08 E2E — BETREIBER, VERWALTER, TOTP 2FA, SUPPORT, LÖSCHUNG, WR-4 & WIDERRUFBUCH
   IDs: 04.01, 04.03, 04.04, 05.04, 68, 69, 73

   Prüft die echten HTTP-Handler und Bibliotheken auf einer isolierten
   temporären Dateiablage (CENTRIC_DATEN + separates CENTRIC_ZUSTAND) mit
   frisch im Test erzeugten RFC-6238-TOTP-Geheimnissen (kein Bypass, keine
   echten Zugangsdaten, kein Netz, kein externer Pentest BE-04):

   - ID 69 (Z8/Z9/Z22): 2FA-Pflicht, Einrichtung (beginnen/bestaetigen),
     10 Einmal-Wiederherstellungscodes, Same-Step-Replay-Sperre (Login +
     betreiberFaktorFrisch), Fenster-Grenze (-2 Schritte -> 401) sowie
     fail-closed Sperre gegen zweifaktor:false-Betreibersitzungen auf
     allen Betreiber-Routen inkl. raum-loeschen-vorschau / raum-loeschen /
     zugaenge-uebersicht / zugaenge.
   - ID 04.01 (Z15): Betreiberkonsole (GET /api/bestand Weißliste),
     Mandant anlegen, Zugänge-Übersicht, Zugänge anlegen mit frischem TOTP
     und 20-Minuten-Frischegrenze (FRISCH).
   - ID 04.03 (M22-NEW-S19): Support-Lesezugriff mit Leitungs-Grant (2FA),
     streng lesende Projektion (0 PII/Lohn/Gesundheit), 405 auf Schreibmethoden,
     sofortiger Widerruf -> 403.
   - ID 04.04 (S-9): Raumlöschung mit Vorschau-Bindung, KUNDENRAUM-Bestätigung,
     S-9-Vertragshinweis (keine automatische Löschung, vertrag:<raum>:* bleibt
     erhalten, keine vermerk-/PII-Leaks), loeschFrage()-Darstellung.
   - ID 05.04 (Verwalterschlüssel + /lage FB5-02): Verwalterschlüssel-Lebenszyklus
     (90-Tage-Deckel, TOTP-Pflicht auf /einrichten/verwalter), /lage-Audit inkl.
     FB5-02 (info:f7b.hochgeladen, ki:hilfe-gateway, Punkt-Filter, ohne
     lesen/auskunft und ohne Personenbezug).
   - ID 68 (WR-4 / BE-06): Aktivierungs-/Statuspfad (inaktiv -> ausstehend ->
     aktiv -> widerrufen/fehler), Vier-Augen-Prüfung, Verbot von E-Mail-Reset,
     vollständige TOTP-Zurücksetzung via betreiberZweifaktorZuruecksetzen +
     Einmal-Token-Replay-Sperre.
   - ID 73 (Widerrufbuch): Sperre eines Verwalterschlüssels ins externe
     Widerrufbuch, Rollback-Resistenz nach Wiederherstellung der alten Ablage,
     HMAC-Siegelprüfung und fail-closed Reaktion bei Manipulation.
   ========================================================================== */
// zeit-ok: feste Uhr (vi.setSystemTime) und explizite Kalendertage für TOTP-/Fristen-Tests.

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 60_000 });

const WIRT = "127.0.0.1:3000";
const BASIS = `http://${WIRT}`;
const T0 = Date.UTC(2027, 2, 10, 11, 0, 10);
const MIN_MS = 60_000;
const PFEFFER = "pfeffer-p08-betreiber-wr4-synthetisch-0123456789abcdef";
const ADMIN_START = "V-P08T-TEST-ADMN-9999";
const BT_CODE = "P08T-BTRB-1001";
const BT_CODE_ALT = "P08T-BTRB-1002";
const BT_RAUM = "op-p08-konsole";
const RAUM_KUNDE = "r-p08-kunde";
const RAUM_LOESCH = "r-p08-loesch";
const MANDANT_KUNDE = "m-p08-k1";
const MANDANT_LOESCH = "m-p08-l1";
const ENV_KEYS = [
  "CENTRIC_DATEN",
  "CENTRIC_ZUSTAND",
  "CENTRIC_ABLAGE",
  "CENTRIC_PFEFFER",
  "CENTRIC_ADMIN",
  "CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT",
  "CENTRIC_BETREIBER_WR4_FREIGABE",
  "NODE_ENV",
];

let savedEnv;
let wurzel;
let datenDir;
let zustandDir;
let store;
let daten;
let lage;
let einrichten;
let supportHandler;
let wr4StatusHandler;
let C;
let K;
let B;
let ZF;
let BZF;
let S;
let SV;
let V;
let WB;
let VS;
let VSA;
let WR4;
let loeschFrage;
let jetzt = T0;
let ipNr = 0;

function snapshotEnv() {
  const out = {};
  for (const k of ENV_KEYS) out[k] = process.env[k];
  return out;
}

function restoreEnv(snap) {
  for (const k of ENV_KEYS) {
    if (snap[k] === undefined) delete process.env[k];
    else process.env[k] = snap[k];
  }
}

function setzeUhr(ms) {
  jetzt = ms;
  vi.setSystemTime(ms);
  if (SV) SV._supportUhrSetzen(() => ms);
}

function schrittWeiter(sekunden = 31) {
  setzeUhr(jetzt + sekunden * 1000);
}

function totpCode(b32, schrittVersatz = 0) {
  return ZF.hotp(ZF.base32Dekodieren(b32), ZF.schrittZu(jetzt) + schrittVersatz);
}

async function aufruf(handler, pfad, { method = "GET", token = null, body = undefined, headers = {}, origin = BASIS } = {}) {
  ipNr += 1;
  const kopf = {
    host: WIRT,
    origin,
    "x-forwarded-for": `10.88.${Math.floor(ipNr / 250) % 250}.${(ipNr % 250) + 1}`,
    ...headers,
  };
  if (token) kopf.authorization = `Bearer ${token}`;
  if (body !== undefined) kopf["content-type"] = "application/json";
  const res = await handler(
    new Request(`${BASIS}${pfad}`, {
      method,
      headers: kopf,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }),
    {},
  );
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* kein JSON */ }
  return { status: res.status, headers: res.headers, text, json };
}

async function sitzungAktiv(token) {
  return !!(await S.sitzungLesen(new Request(`${BASIS}/api/bestand`, { headers: { authorization: `Bearer ${token}` } })));
}

async function richteCodeTotpEin(code, etikett) {
  const beg = await aufruf(daten, "/api/anmelden", {
    method: "POST",
    body: { zugangscode: code, zweifaktorAktion: "beginnen" },
  });
  expect(beg.status, `${etikett} beginnen: ${beg.text}`).toBe(200);
  expect(beg.json.geheimnis).toMatch(/^[A-Z2-7]+$/);
  expect(beg.json.otpauth).toMatch(/^otpauth:\/\/totp\//);

  const ersterCode = totpCode(beg.json.geheimnis);
  const best = await aufruf(daten, "/api/anmelden", {
    method: "POST",
    body: { zugangscode: code, zweifaktorAktion: "bestaetigen", zweifaktor: ersterCode },
  });
  expect(best.status, `${etikett} bestaetigen: ${best.text}`).toBe(200);
  expect(best.json.aktiv).toBe(true);
  expect(best.json.wiederherstellung).toHaveLength(10);

  return {
    code,
    geheimnis: beg.json.geheimnis,
    bestaetigungsCode: ersterCode,
    wiederherstellung: best.json.wiederherstellung,
  };
}

async function meldeAnMitTotp(code, geheimnis) {
  schrittWeiter(31);
  const c = totpCode(geheimnis);
  const r = await aufruf(daten, "/api/anmelden", {
    method: "POST",
    body: { zugangscode: code, zweifaktor: c },
  });
  expect(r.status, `login: ${r.text}`).toBe(200);
  expect(typeof r.json.token).toBe("string");
  return { token: r.json.token, totp: c };
}

function musterBetrieb(id, name, extra = {}) {
  return {
    id,
    name,
    status: "aktiv",
    einheiten: [{ id: "e1", name: "Station Nord" }],
    personen: [
      {
        id: "p1",
        vorname: "Erika",
        nachname: "Mustergeheim",
        rolle: "leitung",
        bereich: "ALLE",
        zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }],
      },
      {
        id: "p2",
        vorname: "Hans",
        nachname: "Personalgeheim",
        rolle: "mitarbeiter",
        bereich: "e1",
        iban: "DE00000000000000000000",
        notfallkontakt: "Geheim-Notfall",
        zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }],
      },
    ],
    einstellungen: { zeitzone: "Europe/Berlin", wochenbeginn: 1, ruhezeitStunden: 11 },
    nachrichten: [{ id: "n1", text: "VERTRAULICHE_BETRIEBSNOTIZ" }],
    notrufe: [],
    anfragen: [],
    ...extra,
  };
}

beforeAll(async () => {
  savedEnv = snapshotEnv();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);

  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p08-e2e-"));
  datenDir = path.join(wurzel, "daten");
  zustandDir = path.join(wurzel, "zustand");

  process.env.CENTRIC_DATEN = datenDir;
  process.env.CENTRIC_ZUSTAND = zustandDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  process.env.CENTRIC_ADMIN = ADMIN_START;
  process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = "1";
  delete process.env.CENTRIC_BETREIBER_WR4_FREIGABE;
  process.env.NODE_ENV = "test";

  const ablageMod = await import("../server/lib/ablage.mjs");
  store = ablageMod.getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  lage = (await import("../server/funktionen/lage.mjs")).default;
  einrichten = (await import("../server/funktionen/einrichten.mjs")).default;
  supportHandler = (await import("../server/funktionen/supportzugriff.mjs")).default;
  wr4StatusHandler = (await import("../server/funktionen/betreiber-wr4-status.mjs")).default;
  C = await import("../server/lib/codes.mjs");
  K = await import("../server/lib/konten.mjs");
  B = await import("../server/lib/bestand.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZF = await import("../server/lib/betreiber-zweifaktor.mjs");
  S = await import("../server/lib/sitzungen.mjs");
  SV = await import("../server/lib/supportzugriff.mjs");
  V = await import("../server/lib/verwalter.mjs");
  WB = await import("../server/lib/widerrufbuch.mjs");
  VS = await import("../server/lib/vertragsstatus.mjs");
  VSA = await import("../server/lib/vertragsstatus-ablage.mjs");
  WR4 = await import("../server/lib/betreiber-wiederherstellung.mjs");
  ({ loeschFrage } = await import("../src/lib/raumloeschfrage.js"));

  SV._supportUhrSetzen(() => jetzt);

  await K.kontoSchreiben(store, C.ablageSchluessel(BT_CODE), {
    name: "P08 Betreiber",
    bestand: BT_RAUM,
    rolle: "betreiber",
    person: null,
    betrieb: 0,
    demo: false,
  });
  await K.kontoSchreiben(store, C.ablageSchluessel(BT_CODE_ALT), {
    name: "P08 Betreiber Zweit",
    bestand: BT_RAUM,
    rolle: "betreiber",
    person: null,
    betrieb: 0,
    demo: false,
  });
});

beforeEach(() => {
  process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = "1";
  process.env.NODE_ENV = "test";
  delete process.env.CENTRIC_BETREIBER_WR4_FREIGABE;
});

afterAll(async () => {
  if (SV) SV._supportUhrSetzen(null);
  vi.useRealTimers();
  restoreEnv(savedEnv);
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("P08 E2E — Betreiber, Verwalter, 2FA, Support, S-9, WR-4 & Widerrufbuch", () => {
  let btTotp;
  let btLogin;
  let ltCode;
  let ltTotp;

  it("ID 69 (Z8/Z9/Z22): erzwingt Betreiber-2FA-Pflicht, RFC-6238-Einrichtung, Same-Step-Replay-Sperre und 0-Bypass", async () => {
    process.env.NODE_ENV = "production";
    const ohneEinrichtung = await aufruf(daten, "/api/anmelden", {
      method: "POST",
      body: { zugangscode: BT_CODE },
    });
    expect(ohneEinrichtung.status).toBe(403);
    expect(ohneEinrichtung.json.zweifaktor).toBe("einrichten");

    btTotp = await richteCodeTotpEin(BT_CODE, "Betreiber");

    // Same-Step-Replay direkt nach Bestätigung abweisen
    const replayBest = await aufruf(daten, "/api/anmelden", {
      method: "POST",
      body: { zugangscode: BT_CODE, zweifaktor: btTotp.bestaetigungsCode },
    });
    expect(replayBest.status).toBe(401);
    expect(replayBest.json.token).toBeUndefined();

    // Fehlender und falscher Code sowie abgelaufener Schritt (-2) -> 401
    schrittWeiter(31);
    expect((await aufruf(daten, "/api/anmelden", {
      method: "POST",
      body: { zugangscode: BT_CODE },
    })).status).toBe(401);
    expect((await aufruf(daten, "/api/anmelden", {
      method: "POST",
      body: { zugangscode: BT_CODE, zweifaktor: "000000" },
    })).status).toBe(401);
    expect((await aufruf(daten, "/api/anmelden", {
      method: "POST",
      body: { zugangscode: BT_CODE, zweifaktor: totpCode(btTotp.geheimnis, -2) },
    })).status).toBe(401);

    // Gültiger TOTP-Login -> 200 mit zweifaktor: true, zweiter Versuch mit demselben Code -> 401
    const gueltig = totpCode(btTotp.geheimnis);
    const ok = await aufruf(daten, "/api/anmelden", {
      method: "POST",
      body: { zugangscode: BT_CODE, zweifaktor: gueltig },
    });
    expect(ok.status, ok.text).toBe(200);
    const sitzObj = await S.sitzungLesen(new Request(`${BASIS}/api/bestand`, {
      headers: { authorization: `Bearer ${ok.json.token}` },
    }));
    expect(sitzObj).toBeTruthy();
    expect(sitzObj.zweifaktor).toBe(true);
    btLogin = { token: ok.json.token, totp: gueltig };

    const sameStepReplay = await aufruf(daten, "/api/anmelden", {
      method: "POST",
      body: { zugangscode: BT_CODE, zweifaktor: gueltig },
    });
    expect(sameStepReplay.status).toBe(401);
    expect(sameStepReplay.json.token).toBeUndefined();

    // Echte Betreibersitzung mit zweifaktor: false wird unter Pflicht auf allen geschützten Routen beendet und abgewiesen (401)
    const pfadMatrix = [
      [lage, "/lage", "GET", undefined, 401],
      [wr4StatusHandler, "/api/betreiber/wr4/status", "GET", undefined, 401],
      [daten, `/api/raum-loeschen-vorschau?bestand=${RAUM_KUNDE}`, "GET", undefined, 401],
      [daten, "/api/raum-loeschen", "POST", { bestand: RAUM_KUNDE, bestaetigung: RAUM_KUNDE, vorschau: "x" }, 401],
      [daten, `/api/zugaenge-uebersicht?bestand=${BT_RAUM}`, "GET", undefined, 401],
      [daten, "/api/zugaenge", "POST", { bestand: RAUM_KUNDE, eintraege: [{ rolle: "leitung" }] }, 401],
      [supportHandler, `/api/support-einsicht?raum=${RAUM_KUNDE}&mandantId=${MANDANT_KUNDE}&grantId=sg-000000000000000000000000`, "GET", undefined, 401],
    ];
    for (const [fn, pfad, method, body, erwartet] of pfadMatrix) {
      const ohne2fa = await S.sitzungAnlegen({
        bestand: BT_RAUM,
        name: "Bypass-Probe",
        rolle: "betreiber",
        person: null,
        betrieb: 0,
        mandantId: null,
        konto: C.ablageSchluessel(BT_CODE),
        zweifaktor: false,
      }, 60 * MIN_MS);
      const res = await aufruf(fn, pfad, { method, token: ohne2fa.token, body });
      expect(res.status, `${method} ${pfad}: ${res.text}`).toBe(erwartet);
      expect(await sitzungAktiv(ohne2fa.token), `Sitzung beendet: ${pfad}`).toBe(false);
    }
  });

  it("ID 04.01 (Z15): Betreiberkonsole, Mandantenanlage, Zugänge mit TOTP-Replay-Sperre und 20-Min-Frischegrenze", async () => {
    btLogin = await meldeAnMitTotp(BT_CODE, btTotp.geheimnis);

    const konsole = await aufruf(daten, "/api/bestand", { token: btLogin.token });
    expect(konsole.status, konsole.text).toBe(200);
    expect(konsole.headers.get("cache-control")).toContain("no-store");
    expect(konsole.json.rolle).toBe("betreiber");

    const anlage = await aufruf(daten, "/api/bestand-anlegen", {
      method: "POST",
      token: btLogin.token,
      body: {
        bestand: RAUM_KUNDE,
        inhalt: { version: 9, mandanten: [musterBetrieb(MANDANT_KUNDE, "Klinik Nord")] },
      },
    });
    expect(anlage.status, anlage.text).toBe(200);

    // Betreiber darf über /api/zugaenge keine Betreiber-Codes prägen
    schrittWeiter(31);
    const verbotenRolle = await aufruf(daten, "/api/zugaenge", {
      method: "POST",
      token: btLogin.token,
      body: {
        bestand: RAUM_KUNDE,
        eintraege: [{ rolle: "betreiber" }],
        zweifaktor: totpCode(btTotp.geheimnis),
      },
    });
    expect(verbotenRolle.status).toBe(400);

    // Neuen Leitungszugang mit frischem TOTP erzeugen; gleicher TOTP-Code als Replay -> 401
    const frischCode = totpCode(btTotp.geheimnis);
    const zug = await aufruf(daten, "/api/zugaenge", {
      method: "POST",
      token: btLogin.token,
      body: {
        bestand: RAUM_KUNDE,
        eintraege: [{ rolle: "leitung", personId: "p1", name: "Leitung Nord" }],
        zweifaktor: frischCode,
      },
    });
    expect(zug.status, zug.text).toBe(200);
    expect(zug.json.zugaenge).toHaveLength(1);
    ltCode = zug.json.zugaenge[0].code;

    const zugReplay = await aufruf(daten, "/api/zugaenge", {
      method: "POST",
      token: btLogin.token,
      body: {
        bestand: RAUM_KUNDE,
        eintraege: [{ rolle: "planer", personId: "p1", name: "Replay" }],
        zweifaktor: frischCode,
      },
    });
    expect(zugReplay.status).toBe(401);

    const uebersicht = await aufruf(daten, `/api/zugaenge-uebersicht?bestand=${RAUM_KUNDE}`, {
      token: btLogin.token,
    });
    expect(uebersicht.status, uebersicht.text).toBe(200);
    expect(uebersicht.text).not.toContain(ltCode);
    expect(uebersicht.text).not.toContain(C.ablageSchluessel(ltCode));

    // 20-Minuten-Frischegrenze (FRISCH = 20 * 60 * 1000): nach +21 min -> 403 neuAnmelden
    const alteSitzung = btLogin.token;
    setzeUhr(jetzt + 21 * MIN_MS);
    const staleVorschau = await aufruf(daten, `/api/raum-loeschen-vorschau?bestand=${RAUM_KUNDE}`, {
      token: alteSitzung,
    });
    expect(staleVorschau.status).toBe(403);
    expect(staleVorschau.json.neuAnmelden).toBe(true);
    const staleLoesch = await aufruf(daten, "/api/raum-loeschen", {
      method: "POST",
      token: alteSitzung,
      body: { bestand: RAUM_KUNDE, bestaetigung: `KUNDENRAUM ${RAUM_KUNDE}`, vorschau: "egal" },
    });
    expect(staleLoesch.status).toBe(403);
    expect(staleLoesch.json.neuAnmelden).toBe(true);
    const staleZug = await aufruf(daten, "/api/zugaenge", {
      method: "POST",
      token: alteSitzung,
      body: {
        bestand: RAUM_KUNDE,
        eintraege: [{ rolle: "planer", personId: "p1" }],
        zweifaktor: totpCode(btTotp.geheimnis),
      },
    });
    expect(staleZug.status).toBe(403);
    expect(staleZug.json.neuAnmelden).toBe(true);

    // Nach frischem TOTP-Login geht die Vorschau sofort wieder
    btLogin = await meldeAnMitTotp(BT_CODE, btTotp.geheimnis);
    const frischVorschau = await aufruf(daten, `/api/raum-loeschen-vorschau?bestand=${RAUM_KUNDE}`, {
      token: btLogin.token,
    });
    expect(frischVorschau.status, frischVorschau.text).toBe(200);
  });

  it("ID 04.03 (M22-NEW-S19): erzwingt Support-Grant durch Leitung, streng lesende Einsicht und sofortigen Widerruf", async () => {
    ltTotp = await richteCodeTotpEin(ltCode, "Leitung");
    const ltLogin = await meldeAnMitTotp(ltCode, ltTotp.geheimnis);

    // Default: 0 Zugriff ohne Grant
    const ohneGrant = await aufruf(
      supportHandler,
      `/api/support-einsicht?raum=${RAUM_KUNDE}&mandantId=${MANDANT_KUNDE}&grantId=sg-000000000000000000000000`,
      { token: btLogin.token },
    );
    expect(ohneGrant.status).toBe(404);

    // Unzulässiger Bereich (gesundheit/lohn) wird abgewiesen
    schrittWeiter(31);
    const verbotenUmfang = await aufruf(supportHandler, "/api/support-freigabe", {
      method: "POST",
      token: ltLogin.token,
      body: {
        supportfallId: "SUP-P08-BAD",
        berechtigung: C.ablageSchluessel(BT_CODE),
        zweck: "Pruefung der Schichtplanstruktur",
        umfang: ["gesundheit"],
        dauerMinuten: 30,
        zweifaktor: totpCode(ltTotp.geheimnis),
      },
    });
    expect(verbotenUmfang.status).toBe(422);

    // Regulärer zeitbegrenzter Grant mit frischem TOTP
    schrittWeiter(31);
    const grantRes = await aufruf(supportHandler, "/api/support-freigabe", {
      method: "POST",
      token: ltLogin.token,
      body: {
        supportfallId: "SUP-P08-001",
        berechtigung: C.ablageSchluessel(BT_CODE),
        zweck: "Pruefung der Schichtplanstruktur nach Rueckfrage",
        umfang: ["konfiguration", "planstruktur", "protokoll_meta"],
        dauerMinuten: 60,
        zweifaktor: totpCode(ltTotp.geheimnis),
      },
    });
    expect(grantRes.status, grantRes.text).toBe(201);
    const grantId = grantRes.json.grant.id;

    // Nur-Lesen-Durchsetzung: alle Schreibmethoden auf /api/support-einsicht -> 405
    for (const method of ["POST", "PUT", "DELETE", "PATCH"]) {
      const w = await aufruf(
        supportHandler,
        `/api/support-einsicht?raum=${RAUM_KUNDE}&mandantId=${MANDANT_KUNDE}&grantId=${grantId}`,
        { method, token: btLogin.token, ...(method !== "DELETE" ? { body: {} } : {}) },
      );
      expect(w.status, method).toBe(405);
    }

    // Lesende Einsicht enthält nur projizierte Strukturdaten (0 PII / Bank / Notfall / Notizen)
    const einsicht = await aufruf(
      supportHandler,
      `/api/support-einsicht?raum=${RAUM_KUNDE}&mandantId=${MANDANT_KUNDE}&grantId=${grantId}`,
      { token: btLogin.token },
    );
    expect(einsicht.status, einsicht.text).toBe(200);
    for (const geheim of ["Mustergeheim", "Personalgeheim", "DE00000000000000000000", "Geheim-Notfall", "VERTRAULICHE_BETRIEBSNOTIZ"]) {
      expect(einsicht.text).not.toContain(geheim);
    }

    // Sofortiger Widerruf durch Leitung -> Betreiber erhält sofort 403
    const wid = await aufruf(supportHandler, "/api/support-freigabe/widerrufen", {
      method: "POST",
      token: ltLogin.token,
      body: { grantId },
    });
    expect(wid.status, wid.text).toBe(200);
    const nachWid = await aufruf(
      supportHandler,
      `/api/support-einsicht?raum=${RAUM_KUNDE}&mandantId=${MANDANT_KUNDE}&grantId=${grantId}`,
      { token: btLogin.token },
    );
    expect(nachWid.status).toBe(403);
  });

  it("ID 04.04 (S-9): zeigt S-9-Vertragshinweis ohne Auto-Löschung, bindet Vorschau & Bestätigung und schützt Vertragseintrag", async () => {
    await B.bestandSchreiben(
      store,
      RAUM_LOESCH,
      { version: 9, mandanten: [musterBetrieb(MANDANT_LOESCH, "S9 Pflege GmbH")] },
      { durch: "p08-test" },
    );

    const v0 = VS.vertragAnlegen({
      raum: RAUM_LOESCH,
      mandantId: MANDANT_LOESCH,
      heute: "2026-01-10",
      durch: "p08-test",
      kaufmaennischeRef: "REF-GEHEIM-S9",
      startStatus: "testbetrieb",
    });
    expect(v0.ok).toBe(true);
    const v1 = VS.statusWechseln(v0.vertrag, { nach: "aktiv", am: "2026-01-15", heute: "2026-01-15", durch: "p08-test", vertragsbeginn: "2026-01-15", vermerk: "Vertragsstart S9 Test" });
    const v2 = VS.statusWechseln(v1.vertrag, { nach: "gekuendigt", am: "2026-10-01", heute: "2026-10-01", durch: "p08-test", vertragsendeAm: "2026-12-31", vermerk: "Kuendigung zum Jahresende" });
    const v3 = VS.statusWechseln(v2.vertrag, { nach: "vertragsende", am: "2026-12-31", heute: "2027-01-02", durch: "p08-test", vermerk: "Geheimer Vertragshinweis S9" });
    expect(v3.ok).toBe(true);
    await VSA.vertragSchreiben(store, v3.vertrag, { mitAnker: true });

    // Vertragsende löst ausdrücklich keine automatische Löschung aus
    expect(VS.folge(v3.vertrag)).toEqual({ loeschung: false, hinweis: VS.FRIST_S9_HINWEIS });
    expect(await store.get(`kern:${RAUM_LOESCH}`, { type: "json" })).toBeTruthy();

    btLogin = await meldeAnMitTotp(BT_CODE, btTotp.geheimnis);
    const vorschauRes = await aufruf(daten, `/api/raum-loeschen-vorschau?bestand=${RAUM_LOESCH}`, {
      token: btLogin.token,
    });
    expect(vorschauRes.status, vorschauRes.text).toBe(200);
    const v = vorschauRes.json;
    expect(v).toMatchObject({
      raum: RAUM_LOESCH,
      art: "kunde",
      echterKundenraum: true,
      bestaetigung: `KUNDENRAUM ${RAUM_LOESCH}`,
      s9Hinweis: {
        loeschungDurchVertragsende: false,
        hinweis: VS.FRIST_S9_HINWEIS,
        vertraege: [{ mandantId: MANDANT_LOESCH, status: "vertragsende", vertragsendeAm: "2026-12-31" }],
        nichtLesbar: 0,
      },
    });
    expect(vorschauRes.text).not.toContain("REF-GEHEIM-S9");
    expect(vorschauRes.text).not.toContain("Geheimer Vertragshinweis S9");
    expect(loeschFrage(v, "S9 Pflege GmbH")).toContain(VS.FRIST_S9_HINWEIS);
    expect(loeschFrage(v, "S9 Pflege GmbH")).toContain(`Vertrag ${MANDANT_LOESCH}: vertragsende (Ende: 2026-12-31)`);

    // Ohne Vorschau -> 409; falscher Text -> 400; veraltete Vorschau -> 409
    expect((await aufruf(daten, "/api/raum-loeschen", {
      method: "POST",
      token: btLogin.token,
      body: { bestand: RAUM_LOESCH, bestaetigung: v.bestaetigung },
    })).status).toBe(409);
    expect((await aufruf(daten, "/api/raum-loeschen", {
      method: "POST",
      token: btLogin.token,
      body: { bestand: RAUM_LOESCH, bestaetigung: RAUM_LOESCH, vorschau: v.stand },
    })).status).toBe(400);

    await store.setJSON(`sicherung:${RAUM_LOESCH}:s1`, { x: 1 });
    const veraltet = await aufruf(daten, "/api/raum-loeschen", {
      method: "POST",
      token: btLogin.token,
      body: { bestand: RAUM_LOESCH, bestaetigung: v.bestaetigung, vorschau: v.stand },
    });
    expect([veraltet.status, veraltet.json.code]).toEqual([409, "vorschau_veraltet"]);
    expect(await store.get(`kern:${RAUM_LOESCH}`, { type: "json" })).toBeTruthy();

    // Frische Vorschau + exakte KUNDENRAUM-Bestätigung löscht den Raum, Vertragssatz bleibt erhalten
    const neuVorschau = (await aufruf(daten, `/api/raum-loeschen-vorschau?bestand=${RAUM_LOESCH}`, {
      token: btLogin.token,
    })).json;
    const weg = await aufruf(daten, "/api/raum-loeschen", {
      method: "POST",
      token: btLogin.token,
      body: { bestand: RAUM_LOESCH, bestaetigung: neuVorschau.bestaetigung, vorschau: neuVorschau.stand },
    });
    expect([weg.status, weg.json.ok]).toEqual([200, true]);
    expect(await store.get(`kern:${RAUM_LOESCH}`, { type: "json" })).toBeNull();
    expect(await store.get(VSA.vertragSchluessel(RAUM_LOESCH, MANDANT_LOESCH), { type: "json" })).toBeTruthy();

    // Korrupte / manipulierte / abweichende Vertragseinträge -> fail-closed art: "kunde", nichtLesbar >= 1
    const kaputtRaum = "demo-p08-kaputt";
    await B.bestandSchreiben(
      store,
      kaputtRaum,
      { version: 9, mandanten: [musterBetrieb("m-kaputt", "Demo Kaputt", { status: "test" })] },
      { durch: "p08-test" },
    );
    await K.kontoSchreiben(store, C.ablageSchluessel("P08K-DEMO-1111"), {
      name: "Demo",
      bestand: kaputtRaum,
      rolle: "leitung",
      person: "p1",
      betrieb: 0,
      mandantId: "m-kaputt",
      demo: true,
    });
    await store.setJSON(`vertrag:${kaputtRaum}:m-manipuliert`, { ...v3.vertrag, raum: kaputtRaum, mandantId: "m-manipuliert", status: "aktiv" });
    await store.setJSON(`vertrag:${kaputtRaum}:m-fremd`, { ...v3.vertrag });
    await store.setJSON(`vertrag:${kaputtRaum}:..`, { x: 1 });
    await store.setJSON(`vertrag:${kaputtRaum}:m-datum`, {
      ...v3.vertrag,
      raum: kaputtRaum,
      mandantId: "m-datum",
      vertragsendeAm: "2026-02-30",
    });
    const { loeschVorschau } = await import("../server/lib/loeschvorschau.mjs");
    const kaputtV = await loeschVorschau(store, kaputtRaum);
    expect(kaputtV.art).toBe("kunde");
    expect(kaputtV.echterKundenraum).toBe(true);
    expect(kaputtV.s9Hinweis.nichtLesbar).toBe(4);
    expect(kaputtV.nichtLesbar).toBeGreaterThanOrEqual(4);
    expect(kaputtV.s9Hinweis.vertraege).toEqual([]);

    // loeschFrage()-Kürzung ab >5 Verträgen, defensiver Filter (null) und Filterung ungültiger Kalenderdaten
    const siebenVertraege = [
      null,
      ...Array.from({ length: 7 }, (_, i) => ({
        mandantId: `m-k${i + 1}`,
        status: "vertragsende",
        vertragsendeAm: i === 0 ? "2026-02-30" : "2026-12-31",
      })),
    ];
    const kurzText = loeschFrage({
      ...v,
      s9Hinweis: { ...v.s9Hinweis, vertraege: siebenVertraege },
    }, "Sammelbetrieb");
    expect(kurzText).toContain("· Vertrag m-k1: vertragsende");
    expect(kurzText).not.toContain("2026-02-30");
    expect(kurzText).toContain("· und 2 weitere Vertragsstände");
  });

  it("ID 05.04 (Verwalterschlüssel + /lage FB5-02): 90-Tage-Deckel, Verwalter-TOTP und FB5-02-Punktfilter ohne PII", async () => {
    const neuVw = await aufruf(einrichten, "/einrichten/verwalter", {
      method: "POST",
      headers: { authorization: `Bearer ${ADMIN_START}` },
      body: { neuerName: "Verwalter P08", email: "vw@example.invalid", tage: 365 },
    });
    expect(neuVw.status, neuVw.text).toBe(200);
    const restTage = Math.round((Date.parse(neuVw.json.laeuftAb) - jetzt) / 86_400_000);
    expect(restTage).toBeLessThanOrEqual(90);
    const vwSchluessel = neuVw.json.schluessel;

    // TOTP für Verwalterschlüssel einrichten; danach erfordert /einrichten/verwalter einen Code
    const vwBeg = await aufruf(einrichten, "/einrichten/zweifaktor", {
      method: "POST",
      headers: { authorization: `Bearer ${vwSchluessel}` },
      body: { aktion: "beginnen" },
    });
    expect(vwBeg.status, vwBeg.text).toBe(200);
    const vwBest = await aufruf(einrichten, "/einrichten/zweifaktor", {
      method: "POST",
      headers: { authorization: `Bearer ${vwSchluessel}` },
      body: { aktion: "bestaetigen", zweifaktor: totpCode(vwBeg.json.geheimnis) },
    });
    expect(vwBest.status, vwBest.text).toBe(200);
    expect(vwBest.json.aktiv).toBe(true);

    expect((await aufruf(einrichten, "/einrichten/verwalter", {
      method: "GET",
      headers: { authorization: `Bearer ${vwSchluessel}` },
    })).status).toBe(401);

    schrittWeiter(31);
    const vwListe = await aufruf(einrichten, "/einrichten/verwalter", {
      method: "GET",
      headers: {
        authorization: `Bearer ${vwSchluessel}`,
        "x-centric-zweifaktor": totpCode(vwBeg.json.geheimnis),
      },
    });
    expect(vwListe.status, vwListe.text).toBe(200);
    expect(vwListe.json.verwalter.some((x) => x.kennung === neuVw.json.kennung && x.zweifaktor === true)).toBe(true);

    // FB5-02-Ereignisse (inkl. Punkt im Ausgang) schreiben + lesen/auskunft bleiben ausgeschlossen
    const { protokoll } = await import("../server/lib/schutz.mjs");
    await protokoll("info", "0123456789abcdef", "f7b.hochgeladen", "neu pdf ok", { rolle: "leitung", person: "p-geheim", tag: "2025-07-14" });
    await protokoll("info", "0123456789abcdef", "f7b.verworfen", "abgebrochen", { rolle: "leitung", person: "p-geheim" });
    await protokoll("ki", "system", "hilfe-gateway", JSON.stringify({ art: "ki.start", funktion: "F1" }), { rolle: "leitung", person: "p-geheim" });
    await protokoll("lesen", "0123456789abcdef", "abgewiesen", "darf nicht in lage", { rolle: "leitung", person: "p-geheim" });
    await protokoll("auskunft", "0123456789abcdef", "erfolg", "darf nicht in lage", { rolle: "mitarbeiter", person: "p-geheim" });

    const lageVoll = await aufruf(lage, "/lage?tage=1&zeilen=200", { token: btLogin.token });
    expect(lageVoll.status, lageVoll.text).toBe(200);
    expect(lageVoll.json.verwalterablauf.aktiv).toBeGreaterThanOrEqual(1);
    expect(lageVoll.json.betreibercodes.aktiv).toBeGreaterThanOrEqual(2);
    expect(lageVoll.json.zaehl["info:f7b.hochgeladen"]).toBeGreaterThanOrEqual(1);
    expect(lageVoll.json.zaehl["ki:hilfe-gateway"]).toBeGreaterThanOrEqual(1);
    expect(lageVoll.json.zaehl["verwalter:angelegt"]).toBeGreaterThanOrEqual(1);
    expect(lageVoll.json.zaehl["loeschen:erfolg"]).toBeGreaterThanOrEqual(1);
    expect(lageVoll.json.zaehl["zweifaktor:erfolg"]).toBeGreaterThanOrEqual(1);
    expect(lageVoll.json.zaehl["lesen:abgewiesen"]).toBeUndefined();
    expect(lageVoll.json.zaehl["auskunft:erfolg"]).toBeUndefined();
    expect(JSON.stringify(lageVoll.json.protokoll)).not.toMatch(/p-geheim|"person"|"tag"|2025-07-14|darf nicht in lage/);

    // FB5-02 Punkt-Filter: f7b.hochgeladen filtert präzise (schließt f7b.verworfen aus); ../x bleibt ignoriert
    const lageFilter = await aufruf(lage, "/lage?tage=1&art=info&ausgang=f7b.hochgeladen", { token: btLogin.token });
    expect(lageFilter.status).toBe(200);
    expect(lageFilter.json.protokoll.treffer).toBe(1);
    expect(lageFilter.json.protokoll.zeilen[0]).toMatchObject({ art: "info", ausgang: "f7b.hochgeladen" });

    const lageTraversal = await aufruf(lage, "/lage?tage=1&art=info&ausgang=..%2Fx", { token: btLogin.token });
    expect(lageTraversal.status).toBe(200);
    expect(lageTraversal.json.protokoll.treffer).toBeGreaterThanOrEqual(2);

    // filterWert()-Randfälle für Punkt-Segmente und Längenlimit (30)
    const { filterWert } = await import("../server/lib/betrieb-lage.mjs");
    expect(filterWert("f7b.hochgeladen")).toBe("f7b.hochgeladen");
    for (const ungueltig of ["..", ".a", "a.", "a..b", "a".repeat(31)]) {
      expect(filterWert(ungueltig), `filterWert(${ungueltig})`).toBeNull();
    }
    const lageDoppelpunkt = await aufruf(lage, "/lage?tage=1&art=info&ausgang=a..b", { token: btLogin.token });
    expect(lageDoppelpunkt.status).toBe(200);
    expect(lageDoppelpunkt.json.protokoll.treffer).toBeGreaterThanOrEqual(2);
  });

  it("ID 68 (WR-4 / BE-06): Aktivierungs-/Statuspfad, Vier-Augen, Reset via Einmal-Token und Replay-Sperre", async () => {
    const leer = await aufruf(wr4StatusHandler, "/api/betreiber/wr4/status", { token: btLogin.token });
    expect(leer.status).toBe(200);
    expect(leer.json).toMatchObject({ ok: true, aktiv: false, schalterAn: false, stand: "inaktiv", vertrauenspersonen: 0 });

    process.env.CENTRIC_BETREIBER_WR4_FREIGABE = "1";
    const ausstehend = await aufruf(wr4StatusHandler, "/api/betreiber/wr4/status", { token: btLogin.token });
    expect(ausstehend.status).toBe(200);
    expect(ausstehend.json).toMatchObject({ ok: true, aktiv: false, schalterAn: true, stand: "ausstehend", vertrauenspersonen: 0 });

    const neuS = C.ablageSchluessel(BT_CODE_ALT);
    const btAltTotp = await richteCodeTotpEin(BT_CODE_ALT, "Betreiber-WR4-Ziel");
    const btAltLogin = await meldeAnMitTotp(BT_CODE_ALT, btAltTotp.geheimnis);
    const faktorId = BZF.betreiberZweifaktorId(neuS);
    const stVor = await ZF.zweifaktorStand(store, faktorId);
    const traeger = {
      id: faktorId,
      personId: `betreiber:${neuS}`,
      zugangKennung: neuS,
      faktorKennung: stVor.faktorKennung,
    };

    // Verbotenes E-Mail-Verfahren & Selbstbenennung werden abgewiesen
    const emailVerboten = await WR4.wr4VertrauenspersonHinterlegen({
      store,
      personId: "vp-p08-email",
      zugangKennung: "vp-z-email",
      faktorId: "vp-f-email",
      verifikationsArt: "email",
      hinterlegtVon: "admin-benennend-p08",
      traeger,
      ms: jetzt,
      env: process.env,
      verz: zustandDir,
    });
    expect(emailVerboten.ok).toBe(false);

    const selbst = await WR4.wr4VertrauenspersonHinterlegen({
      store,
      personId: traeger.personId,
      zugangKennung: "vp-z-selbst",
      faktorId: "vp-f-selbst",
      verifikationsArt: "persoenlich",
      hinterlegtVon: "admin-benennend-p08",
      traeger,
      ms: jetzt,
      env: process.env,
      verz: zustandDir,
    });
    expect(selbst.ok).toBe(false);

    // Reguläre unabhängige Vertrauensperson hinterlegen -> Status wird aktiv
    const vp = await WR4.wr4VertrauenspersonHinterlegen({
      store,
      personId: "vp-person-p08-01",
      zugangKennung: "vp-zugang-p08-01",
      faktorId: "vp-faktor-p08-01",
      verifikationsArt: "persoenlich",
      hinterlegtVon: "admin-benennend-p08",
      traeger,
      ms: jetzt,
      env: process.env,
      verz: zustandDir,
    });
    expect(vp.ok).toBe(true);

    const aktiv = await aufruf(wr4StatusHandler, "/api/betreiber/wr4/status", { token: btLogin.token });
    expect(aktiv.status).toBe(200);
    expect(aktiv.json).toMatchObject({ ok: true, aktiv: true, schalterAn: true, stand: "aktiv", vertrauenspersonen: 1, buchOk: true });
    expect(aktiv.text).not.toContain(vp.id);
    expect(aktiv.text).not.toContain("vp-person-p08-01");

    // Fall eröffnen & durch VP freigeben -> Status zeigt 1 freigegebenen Fall
    setzeUhr(jetzt + 1000);
    const fall = await WR4.wr4FallEroeffnen({ store, traeger, ms: jetzt, env: process.env, verz: zustandDir });
    expect(fall.ok).toBe(true);

    setzeUhr(jetzt + 1000);
    const frei = await WR4.wr4FallFreigeben({
      store,
      fallId: fall.fallId,
      vpId: vp.id,
      bestaetigung: {
        personId: "vp-person-p08-01",
        zugangKennung: "vp-zugang-p08-01",
        faktorId: "vp-faktor-p08-01",
        verfahren: "persoenlich",
        aktenzeichen: "AZ-P08-001",
      },
      ms: jetzt,
      env: process.env,
      verz: zustandDir,
    });
    expect(frei.ok).toBe(true);

    const mitFall = await aufruf(wr4StatusHandler, "/api/betreiber/wr4/status", { token: btLogin.token });
    expect(mitFall.json.freigegebeneFaelle).toBe(1);
    expect(mitFall.text).not.toContain(fall.fallId);
    expect(mitFall.text).not.toContain(frei.token);

    // Offline-Zurücksetzung via WR-4 Einmal-Token beendet alte Sitzungen und liefert neues TOTP-Geheimnis
    setzeUhr(jetzt + 1000);
    const reset = await BZF.betreiberZweifaktorZuruecksetzen({
      store,
      code: BT_CODE_ALT,
      wiederherstellungFallId: fall.fallId,
      wiederherstellungToken: frei.token,
      jetztMs: jetzt,
      env: process.env,
      verz: zustandDir,
    });
    expect(reset.ok).toBe(true);
    expect(reset.geheimnis).toMatch(/^[A-Z2-7]+$/);
    expect(reset.geheimnis).not.toBe(btAltTotp.geheimnis);
    expect(await sitzungAktiv(btAltLogin.token)).toBe(false);

    // Replay desselben Einmal-Tokens muss fail-closed scheitern
    const replayReset = await BZF.betreiberZweifaktorZuruecksetzen({
      store,
      code: BT_CODE_ALT,
      wiederherstellungFallId: fall.fallId,
      wiederherstellungToken: frei.token,
      jetztMs: jetzt,
      env: process.env,
      verz: zustandDir,
    });
    expect(replayReset.ok).toBe(false);

    // Widerruf der Vertrauensperson -> Status fällt sofort zurück auf ausstehend / aktiv: false
    const widVp = await WR4.wr4VertrauenspersonWiderrufen({
      store,
      vpId: vp.id,
      widerrufenVon: "admin-benennend-p08",
      grund: "P08-Testwiderruf",
      ms: jetzt + 2000,
      verz: zustandDir,
    });
    expect(widVp.ok).toBe(true);
    const nachWid = await aufruf(wr4StatusHandler, "/api/betreiber/wr4/status", { token: btLogin.token });
    expect(nachWid.status).toBe(200);
    expect(nachWid.json).toMatchObject({
      ok: true,
      aktiv: false,
      schalterAn: true,
      stand: "ausstehend",
      vertrauenspersonen: 0,
      vertrauenspersonenGesamt: 1,
      buchOk: true,
    });

    // Beschädigtes WR-4-Vorgangsbuch -> fail-closed stand: "fehler", buchOk: false, ohne Pfad-/Secret-Leak
    const wr4BuchPfad = path.join(zustandDir, WR4.WR4_VORGANGSBUCH);
    const wr4Original = await readFile(wr4BuchPfad, "utf8");
    await writeFile(wr4BuchPfad, `${wr4Original}{"v":1,"nr":999,"hmac":"manipuliert"}\n`, "utf8");
    const kaputtWr4 = await aufruf(wr4StatusHandler, "/api/betreiber/wr4/status", { token: btLogin.token });
    expect(kaputtWr4.status).toBe(200);
    expect(kaputtWr4.json).toMatchObject({
      ok: false,
      aktiv: false,
      schalterAn: true,
      stand: "fehler",
      vertrauenspersonen: 0,
      buchOk: false,
    });
    expect(kaputtWr4.text).not.toContain(zustandDir);
    expect(kaputtWr4.text).not.toContain(WR4.WR4_VORGANGSBUCH);
    await writeFile(wr4BuchPfad, wr4Original, "utf8");
  });

  it("ID 73 (Widerrufbuch): verhindert Verwalter-Rollback nach Sperre und schließt bei Manipulation fail-closed", async () => {
    const angelegt = await V.verwalterAnlegen(store, {
      name: "Rollback-Test",
      email: "rb@example.invalid",
      tage: 30,
      durch: "p08-test",
    });
    const blobKey = V.verwalterSchluessel(angelegt.schluessel);
    const sicherungVorSperre = await store.get(blobKey, { type: "json" });
    expect(sicherungVorSperre.gesperrt).toBe(false);

    // Sperre schreibt in die Ablage UND ins externe Widerrufbuch
    expect(await V.verwalterSperren(store, angelegt.kennung)).toBe(1);
    expect(await V.verwalterPruefen(store, angelegt.schluessel)).toBeNull();

    // Backup-Rollback simulieren (ungesperrten Blob zurückschreiben): externes Buch blockiert trotzdem!
    await store.setJSON(blobKey, sicherungVorSperre);
    expect(await V.verwalterPruefen(store, angelegt.schluessel)).toBeNull();

    // Integritätsprüfung des Siegels besteht auf sauberem Buch
    const buchPfad = path.join(zustandDir, WB.BUCH_DATEI);
    const originalBuch = await readFile(buchPfad, "utf8");
    const gelesen = await WB.buchLesen(zustandDir, { pfeffer: PFEFFER });
    expect(gelesen).toBeTruthy();

    // Manipulation des HMAC-Siegels -> buchLesen wirft, verwalterPruefen -> null, Anmeldung -> 503
    const manipuliert = JSON.parse(originalBuch);
    manipuliert.siegel = "0".repeat(64);
    await writeFile(buchPfad, JSON.stringify(manipuliert), "utf8");
    await expect(WB.buchLesen(zustandDir, { pfeffer: PFEFFER })).rejects.toThrow();
    expect(await V.verwalterPruefen(store, angelegt.schluessel)).toBeNull();

    schrittWeiter(31);
    const kaputtLogin = await aufruf(daten, "/api/anmelden", {
      method: "POST",
      body: { zugangscode: BT_CODE, zweifaktor: totpCode(btTotp.geheimnis) },
    });
    expect(kaputtLogin.status).toBe(503);

    // Originalbuch wiederherstellen -> Siegelprüfung wieder grün
    await writeFile(buchPfad, originalBuch, "utf8");
    expect(await WB.buchLesen(zustandDir, { pfeffer: PFEFFER })).toBeTruthy();
  });

  it("ID 69 (Defense-in-Depth): die 4 neuen Guards in daten.mjs beenden zweifaktor:false-Sitzungen und melden fehlgeschlagenes Sitzungsende", async () => {
    const { protokoll } = await import("../server/lib/schutz.mjs");
    void protokoll;
    let beendenErgebnis = true;
    const fakeSitzung = {
      bestand: BT_RAUM,
      name: "Mock-Ohne-2FA",
      rolle: "betreiber",
      person: null,
      betrieb: 0,
      mandantId: null,
      konto: C.ablageSchluessel(BT_CODE),
      zweifaktor: false,
      seit: jetzt,
    };
    const beendetAufrufe = [];
    vi.resetModules();
    vi.doMock("../server/lib/arbeitssitzung.mjs", () => ({
      arbeitssitzungLesen: async () => ({ sitzung: fakeSitzung, abgewiesen: false, mitMerkmal: true, grund: null }),
      arbeitssitzungenBeenden: async () => ({ beendet: 0, fehler: 0 }),
    }));
    vi.doMock("../server/lib/sitzungen.mjs", async () => {
      const echt = await vi.importActual("../server/lib/sitzungen.mjs");
      return {
        ...echt,
        sitzungBeenden: async (tok) => {
          beendetAufrufe.push(tok);
          return beendenErgebnis;
        },
      };
    });
    try {
      const datenMock = (await import("../server/funktionen/daten.mjs")).default;
      const ziele = [
        ["POST", "/api/zugaenge", { bestand: RAUM_KUNDE, eintraege: [{ rolle: "leitung" }] }],
        ["GET", `/api/raum-loeschen-vorschau?bestand=${RAUM_KUNDE}`, undefined],
        ["POST", "/api/raum-loeschen", { bestand: RAUM_KUNDE, bestaetigung: RAUM_KUNDE, vorschau: "x" }],
        ["GET", `/api/zugaenge-uebersicht?bestand=${BT_RAUM}`, undefined],
      ];
      for (const [method, pfad, body] of ziele) {
        const res = await aufruf(datenMock, pfad, { method, token: "synth-token-did-ok", body });
        expect(res.status, `${method} ${pfad}`).toBe(401);
        expect(res.json.zweifaktor, `${method} ${pfad}`).toBe("neu-anmelden");
      }
      expect(beendetAufrufe).toHaveLength(4);

      beendenErgebnis = false;
      const warnRes = await aufruf(datenMock, `/api/zugaenge-uebersicht?bestand=${BT_RAUM}`, { token: "synth-token-did-warn" });
      expect(warnRes.status).toBe(401);
      expect(warnRes.json.zweifaktor).toBe("neu-anmelden");

      const lageWarn = await aufruf(lage, "/lage?tage=1&art=zweifaktor&ausgang=warnung", { token: btLogin.token });
      expect(lageWarn.status).toBe(200);
      expect(lageWarn.json.protokoll.zeilen.some((z) => String(z.zusatz).includes("Sitzung nicht beendet"))).toBe(true);
    } finally {
      vi.doUnmock("../server/lib/arbeitssitzung.mjs");
      vi.doUnmock("../server/lib/sitzungen.mjs");
      vi.resetModules();
    }
  });
});
