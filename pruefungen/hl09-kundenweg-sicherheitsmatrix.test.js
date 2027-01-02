/* ==========================================================================
   HL-W09-KUNDENWEG-ROLLEN — Kundenweg- & Sicherheitsmatrix (Stufe S-12)

   Prüft mit ausschließlich synthetischen Daten auf den echten Server-Handlern
   und App-/Domänenmodulen:
     1. Alle aktiven Sicherheitsschalter (Fail-Closed / Default-Sperren):
        buchungAktiv=false, SELBSTBUCHUNG_FREIGEGEBEN=false,
        FREIGEGEBENER_STAND=null, LOESCHWIRKUNG_FREIGEGEBEN=false,
        AUSFALLKETTE_AN default false.
     2. Alle 12 Schritte des Kundenwegs:
        01 Website -> 02 Registrierung -> 03 Zugang -> 04 Einrichtung ->
        05 Tarif -> 06 Paket -> 07 MA -> 08 Planung -> 09 Veröffentlichung ->
        10 Zeit -> 11 Abrechnung -> 12 Kündigung/Export/Löschung.
     3. Rollen- und Mandantentrennung (Cross-Tenant-Zugriff verweigert,
        unberechtigte Rollen 401/403).

   Keine Testabschwächung, keine Geheimnisse, nichts künstlich freigeschaltet.
   ========================================================================== */
// zeit-ok: Echte Server-Handler stempeln Sitzungen, Stempel und Protokolle mit der echten Uhr; Daten sind relativ zu heute.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { aufbauen, WIRT, EIGEN } from "./hilfen/szenario.mjs";
import { demobestand, baueRechnung } from "../src/lib/fachlogik.js";
import { AKTUELLE_PREISVERSION } from "../server/lib/preise.mjs";
import { paketZustand } from "../server/lib/paketstand.mjs";
import { rechnungenPruefen } from "../server/lib/rechnungsausgang.mjs";
import { vertragAnlegen, statusWechseln, vertragPruefen } from "../server/lib/vertragsstatus.mjs";
import { FREIGEGEBENER_STAND, rechtstextStand, freigegebenerStand, standFuerPruefungen } from "../server/lib/einwilligung.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN, selbstbuchungFreigegeben } from "../server/lib/selbstbuchung.mjs";
import { LOESCHWIRKUNG_FREIGEGEBEN } from "../server/lib/regelregister.mjs";
import { AUSFALLKETTE_AN } from "../server/lib/ausfallkette.mjs";
import { ENTWURFSMODELL_AN } from "../server/lib/entwurfsmodell.mjs";
import { vollausgabeFreigabeEinrichten } from "./hilfen/vollausgabe-freigabe.mjs";

const LIMIT = 60000;
const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tag = (n) => new Date(Date.now() + n * 86400000).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
const monatJetzt = () => tag(0).slice(0, 7);
const vormonat = () => {
  const [j, m] = monatJetzt().split("-").map(Number);
  return m === 1 ? `${j - 1}-12` : `${j}-${String(m - 1).padStart(2, "0")}`;
};

const RAUM_K = "r-hl09-kunde";
const RAUM_B = "r-hl09-fremd";
const RAUM_OP = "op-hl09-betreiber";
const MERK = (k) => `GEHEIM-${k}`;

const person = (t, id, rolle, einheit = "e1") => ({
  id,
  vorname: `${MERK(t)}-V-${id}`,
  nachname: `${MERK(t)}-N-${id}`,
  rolle,
  bereich: rolle === "leitung" || rolle === "planer" || rolle === "betriebsrat" ? "ALLE" : einheit,
  status: "aktiv",
  wochenstunden: 40,
  eintritt: "2026-01-01",
  email: `${id}.${t.toLowerCase()}@beispiel.invalid`,
  iban: `${MERK(t)}-IBAN-${id}`,
  zugehoerigkeit: [{ ab: "2026-01-01", einheitId: einheit }],
});

const betrieb = (t, id, extra = {}) => ({
  id,
  name: `${MERK(t)} Betrieb ${id}`,
  branche: "sicherheit",
  status: "aktiv",
  seit: "2026-01-01",
  kontakt: `kontakt.${id}@beispiel.invalid`,
  anschrift: "Musterstraße 1\n12345 Teststadt",
  tarif: "basis",
  preisversion: AKTUELLE_PREISVERSION,
  rabattGrund: 0,
  pakete: [],
  paketZustimmungen: [],
  paketGrundlage: [],
  preisgestaltung: {},
  standorte: [{ id: "s1", name: `${MERK(t)} Standort 1` }],
  einheiten: [
    { id: "e1", name: `${MERK(t)} Einheit 1`, standortId: "s1", versatzTage: 0 },
    { id: "e2", name: `${MERK(t)} Einheit 2`, standortId: "s1", versatzTage: 0 },
  ],
  dienstarten: [
    { id: "F", name: `${MERK(t)} Früh`, kurz: "F", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    { id: "S", name: `${MERK(t)} Spät`, kurz: "S", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
  ],
  qualifikationen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6, planFreigabePflicht: true },
  personen: [
    person(t, "lt", "leitung"),
    person(t, "pl", "planer"),
    person(t, "sv", "subplaner", "e1"),
    person(t, "ma", "mitarbeiter", "e1"),
    person(t, "br", "betriebsrat"),
    person(t, `u-${t.toLowerCase()}`, "mitarbeiter", "e2"),
  ],
  abweichungen: { [`ma|${tag(2)}`]: "F" },
  abwesenheiten: [],
  erfassung: {},
  einstempeln: {},
  anfragen: [],
  notrufe: [],
  nachrichten: [{ id: `n-${t.toLowerCase()}`, an: `u-${t.toLowerCase()}`, art: "info", titel: `${MERK(t)}-NACHR`, text: `${MERK(t)}-TEXT`, am: tag(0) }],
  bestaetigungen: [],
  protokoll: [{ text: `${MERK(t)}-PROTOKOLL` }],
  ...extra,
});

let Z, regHandler, startHandler, twHandler, zHandler, gkHandler, ablageSchluessel, reqNr = 0, codeNr = 0;
let savedEnv = {};

const ip = () => `10.99.${Math.floor(++reqNr / 250) % 250}.${(reqNr % 250) + 1}`;

async function call(handler, pfad, { methode = "GET", token = null, rumpf = null, origin = EIGEN, extra = {} } = {}) {
  const kopf = { host: WIRT, "x-forwarded-for": ip(), ...extra };
  if (origin !== null) kopf.origin = origin;
  if (token) kopf.authorization = `Bearer ${token}`;
  if (methode !== "GET" && methode !== "HEAD") kopf["content-type"] = "application/json";
  const req = new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: kopf,
    ...(methode === "GET" || methode === "HEAD" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
  });
  const res = await handler(req, { ip: kopf["x-forwarded-for"] });
  const text = await res.text();
  let daten = null;
  try { daten = JSON.parse(text); } catch { /* kein JSON */ }
  return { status: res.status, daten, text, headers: res.headers };
}

async function zugang(raum, rolle, personId, { mandantId = "m-a1", stelle = 0, demo = false, mit2fa = false } = {}) {
  const code = `HL09-${String(++codeNr).padStart(3, "0")}-${rolle.slice(0, 2).toUpperCase()}${codeNr}`;
  const kontoKey = ablageSchluessel(code);
  await Z.K.kontoSchreiben(Z.laden(), kontoKey, {
    name: `HL09 ${raum} ${rolle}`,
    bestand: raum,
    rolle,
    person: personId,
    betrieb: stelle,
    ...(mandantId ? { mandantId } : {}),
    demo,
    angelegt: new Date().toISOString(),
  });
  const a = await call(Z.daten, "/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
  expect(a.status, `Login ${raum}/${rolle}: ${a.text}`).toBe(200);
  expect(a.daten?.token).toBeTruthy();
  if (!mit2fa) return { code, token: a.daten.token, kontoKey };
  // Frische Sitzung mit zweitem Faktor nur für Schalter-Prüfung (z. B. Regelregister-Leseprüfung)
  const { token, gueltigBis } = await Z.S.sitzungAnlegen({
    name: `HL09 ${raum} ${rolle}`,
    bestand: raum,
    rolle,
    person: personId,
    betrieb: stelle,
    ...(mandantId ? { mandantId } : {}),
    konto: kontoKey,
    zweifaktor: true,
    demo,
  }, 1000 * 60 * 60);
  expect(gueltigBis).toBeGreaterThan(Date.now());
  return { code, token, kontoKey };
}

const schreibeBestand = async (raum, mandanten, extra = {}) => {
  const e = await Z.B.bestandSchreiben(Z.laden(), raum, { version: 9, stand: 1, mandanten, ...extra }, { durch: "HL09" });
  expect(e.ok, JSON.stringify(e)).toBe(true);
  return e;
};

beforeAll(async () => {
  savedEnv = {
    CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT: process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT,
    CENTRIC_VERTRAGSDATEN: process.env.CENTRIC_VERTRAGSDATEN,
    CENTRIC_TARIFWECHSEL_ZUSTIMMUNG: process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG,
    CENTRIC_REGELREGISTER_SCHREIBEN: process.env.CENTRIC_REGELREGISTER_SCHREIBEN,
    CENTRIC_PUBLIC_REGISTRATION: process.env.CENTRIC_PUBLIC_REGISTRATION,
    CENTRIC_SELBSTSTART: process.env.CENTRIC_SELBSTSTART,
    CENTRIC_DEMO_REGISTRIERUNG: process.env.CENTRIC_DEMO_REGISTRIERUNG,
    CENTRIC_AUSFALLKETTE_AN: process.env.CENTRIC_AUSFALLKETTE_AN,
    AUSFALLKETTE_AN: process.env.AUSFALLKETTE_AN,
  };
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  delete process.env.CENTRIC_DEMO_REGISTRIERUNG;
  delete process.env.CENTRIC_AUSFALLKETTE_AN;
  delete process.env.AUSFALLKETTE_AN;

  Z = await aufbauen("hl09");
  regHandler = (await import("../server/funktionen/registrierung.mjs")).default;
  startHandler = (await import("../server/funktionen/starten.mjs")).default;
  twHandler = (await import("../server/funktionen/tarifwechsel.mjs")).default;
  zHandler = (await import("../server/funktionen/zahlungsstatus.mjs")).default;
  gkHandler = (await import("../server/funktionen/grosskunden.mjs")).default;
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
}, LIMIT);

afterAll(async () => {
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  if (Z) await Z.abbauen();
});

/* ==========================================================================
   TEIL 1: Aktive Sicherheitsschalter (Fail-Closed / Default-Sperren)
   ========================================================================== */
describe("HL-W09 Teil 1: Aktive Sicherheitsschalter", () => {
  let tLeitung, tBetreiber2fa;

  beforeAll(async () => {
    await schreibeBestand(RAUM_K, [betrieb("A1", "m-a1"), betrieb("A2", "m-a2")]);
    await schreibeBestand(RAUM_B, [betrieb("B1", "m-b1")]);
    tLeitung = (await zugang(RAUM_K, "leitung", "lt", { mandantId: "m-a1" })).token;
    tBetreiber2fa = (await zugang(RAUM_OP, "betreiber", null, { mandantId: null, mit2fa: true })).token;
  }, LIMIT);

  it("buchungAktiv ist in website/tarife-vorschau.json und /api/grosskunden false", async () => {
    const vorschau = JSON.parse(readFileSync(path.join(WURZEL, "website/tarife-vorschau.json"), "utf8"));
    expect(vorschau.buchungAktiv).toBe(false);
    expect(vorschau.status).toBe("geplant");
    expect(vorschau.preisversion).toBe(AKTUELLE_PREISVERSION);

    const gk = await call(gkHandler, "/api/grosskunden", { token: tBetreiber2fa });
    expect(gk.status, gk.text).toBe(200);
    expect(gk.daten.buchungAktiv).toBe(false);
  }, LIMIT);

  it("SELBSTBUCHUNG_FREIGEGEBEN ist false; GET/POST /api/selbstbuchung liefern 404 selbst mit CENTRIC_VERTRAGSDATEN=true", async () => {
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(selbstbuchungFreigegeben()).toBe(false);

    const vorher = process.env.CENTRIC_VERTRAGSDATEN;
    process.env.CENTRIC_VERTRAGSDATEN = "true";
    try {
      const g = await call(Z.daten, "/api/selbstbuchung", { token: tLeitung });
      expect(g.status, g.text).toBe(404);
      const p = await call(Z.daten, "/api/selbstbuchung", {
        methode: "POST",
        token: tLeitung,
        rumpf: { bereich: "tarif", zu: "pro", gesamtpreis: 199, zugestimmt: true },
      });
      expect(p.status, p.text).toBe(404);
    } finally {
      if (vorher === undefined) delete process.env.CENTRIC_VERTRAGSDATEN;
      else process.env.CENTRIC_VERTRAGSDATEN = vorher;
    }
  }, LIMIT);

  it("FREIGEGEBENER_STAND ist null; öffentliche Registrierung und Selbststart bleiben fail-closed", async () => {
    expect(FREIGEGEBENER_STAND).toBeNull();

    // vite.config.js setupFiles (anlage-offen.mjs) setzt unter Vitest vorab "R3-test";
    // hier wird explizit der echte Produktionszustand (FREIGEGEBENER_STAND = null) geprüft.
    const vorherStand = freigegebenerStand();
    const prevReg = process.env.CENTRIC_PUBLIC_REGISTRATION;
    const prevStart = process.env.CENTRIC_SELBSTSTART;
    standFuerPruefungen(FREIGEGEBENER_STAND);
    process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
    process.env.CENTRIC_SELBSTSTART = "true";
    try {
      expect(rechtstextStand()).toBeNull();
      expect(freigegebenerStand()).toBeNull();

      const ang = await call(regHandler, "/api/registrierung/angebot");
      expect(ang.status, ang.text).toBe(404);
      expect(ang.daten.fehler).toBe("nicht-verfuegbar");

      const reg = await call(regHandler, "/api/registrierung", {
        methode: "POST",
        rumpf: {
          email: "neu.hl09@beispiel.invalid",
          vorname: "Test",
          nachname: "Kunde",
          betriebsname: "HL09 Test GmbH",
          einwilligung: { stand: "R1-TEST", texte: ["agb", "datenschutz"] },
        },
      });
      expect(reg.status, reg.text).toBe(404);

      const sm = await call(startHandler, "/starten/modus");
      expect(sm.status, sm.text).toBe(403);
    } finally {
      standFuerPruefungen(vorherStand);
      if (prevReg === undefined) delete process.env.CENTRIC_PUBLIC_REGISTRATION;
      else process.env.CENTRIC_PUBLIC_REGISTRATION = prevReg;
      if (prevStart === undefined) delete process.env.CENTRIC_SELBSTSTART;
      else process.env.CENTRIC_SELBSTSTART = prevStart;
    }
  }, LIMIT);

  it("LOESCHWIRKUNG_FREIGEGEBEN ist false; GET /api/regelregister bestätigt gesperrte Löschwirkung", async () => {
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);

    const prevRegel = process.env.CENTRIC_REGELREGISTER_SCHREIBEN;
    process.env.CENTRIC_REGELREGISTER_SCHREIBEN = "true";
    try {
      const r = await call(Z.daten, "/api/regelregister", { token: tBetreiber2fa });
      expect(r.status, r.text).toBe(200);
      expect(r.daten.loeschwirkung).toEqual({ freigegeben: false });
    } finally {
      if (prevRegel === undefined) delete process.env.CENTRIC_REGELREGISTER_SCHREIBEN;
      else process.env.CENTRIC_REGELREGISTER_SCHREIBEN = prevReg;
    }
  }, LIMIT);

  it("AUSFALLKETTE_AN ist per Default false; Status-/Steuer-Endpunkte liefern 404", async () => {
    expect(AUSFALLKETTE_AN).toBe(false);
    const gs = await call(Z.daten, "/api/ausfallkette-status", { token: tLeitung });
    expect(gs.status, gs.text).toBe(404);
    const ps = await call(Z.daten, "/api/ausfallkette-steuern", {
      methode: "POST",
      token: tLeitung,
      rumpf: { ketteId: "k1", aktion: "abbrechen" },
    });
    expect(ps.status, ps.text).toBe(404);
  }, LIMIT);
});

/* ==========================================================================
   TEIL 2: Alle 12 Schritte des Kundenwegs (synthetische Daten, echte Handler)
   ========================================================================== */
describe("HL-W09 Teil 2: 12-Schritte-Kundenweg", () => {
  const RAUM_J = "r-hl09-journey";
  const RAUM_N = "r-hl09-nachbar";
  const ZIEL_TAG = tag(3);
  const ZIEL_MONAT = ZIEL_TAG.slice(0, 7);
  const ABSCHLUSS_MONAT = vormonat();

  let tOp, tLt, tMa, etag;

  beforeAll(async () => {
    tOp = (await zugang(RAUM_OP, "betreiber", null, { mandantId: null })).token;
    await schreibeBestand(RAUM_N, [betrieb("N1", "m-n1")]);
  }, LIMIT);

  it("Schritt 01 (Website): Tarifvorschau und Preisversion konsistent, Online-Buchung deaktiviert", () => {
    const vorschau = JSON.parse(readFileSync(path.join(WURZEL, "website/tarife-vorschau.json"), "utf8"));
    const preise = JSON.parse(readFileSync(path.join(WURZEL, "website/preise.json"), "utf8"));
    expect(vorschau.buchungAktiv).toBe(false);
    expect(vorschau.preisversion).toBe(AKTUELLE_PREISVERSION);
    expect(vorschau.tarife.map((t) => t.id)).toEqual(["basis", "pro", "enterprise", "corporate"]);
    expect(vorschau.individual.abPreis).toBe(1299);
    expect(preise).toBeTruthy();
  });

  it("Schritt 02 (Registrierung): Geschlossener Rechtsstand 404 (fail-closed vor jedem Lesen); fremde Herkunft an /starten 403", async () => {
    const vorherStand = freigegebenerStand();
    const prevReg = process.env.CENTRIC_PUBLIC_REGISTRATION;
    standFuerPruefungen(FREIGEGEBENER_STAND);
    process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
    try {
      const fremdReg = await call(regHandler, "/api/registrierung", {
        methode: "POST",
        origin: "https://angreifer.example.invalid",
        rumpf: { email: "test@beispiel.invalid" },
      });
      expect(fremdReg.status, fremdReg.text).toBe(404);

      const fremdStart = await call(startHandler, "/starten", {
        methode: "POST",
        origin: "https://angreifer.example.invalid",
        rumpf: { name: "Test" },
      });
      expect(fremdStart.status, fremdStart.text).toBe(403);

      const geschlossen = await call(regHandler, "/api/registrierung", {
        methode: "POST",
        rumpf: {
          email: "kunde02@beispiel.invalid",
          vorname: "Erika",
          nachname: "Muster",
          betriebsname: "Musterwache GmbH",
          einwilligung: { stand: null, texte: [] },
        },
      });
      expect(geschlossen.status, geschlossen.text).toBe(404);
    } finally {
      standFuerPruefungen(vorherStand);
      if (prevReg === undefined) delete process.env.CENTRIC_PUBLIC_REGISTRATION;
      else process.env.CENTRIC_PUBLIC_REGISTRATION = prevReg;
    }
  }, LIMIT);

  it("Schritt 03 (Zugang): Falscher Code 401; gültiger Leitungszugang meldet sich an", async () => {
    const falsch = await call(Z.daten, "/api/anmelden", {
      methode: "POST",
      rumpf: { zugangscode: "UNGUELTIG-0000-CODE" },
    });
    expect(falsch.status, falsch.text).toBe(401);

    await schreibeBestand(RAUM_J, [betrieb("J1", "m-j1")]);
    tLt = (await zugang(RAUM_J, "leitung", "lt", { mandantId: "m-j1" })).token;
    const lesen = await call(Z.daten, "/api/bestand", { token: tLt });
    expect(lesen.status, lesen.text).toBe(200);
    expect(lesen.daten.bestand.mandanten.map((m) => m.id)).toEqual(["m-j1"]);
    etag = lesen.daten.etag;
    expect(etag).toBeTruthy();
  }, LIMIT);

  it("Schritt 04 (Einrichtung): Leitung richtet Betrieb/Standort/Einheiten ein; veralteter ETag -> 409", async () => {
    const vor = await call(Z.daten, "/api/bestand", { token: tLt });
    const bestand = vor.daten.bestand;
    const neu = structuredClone(bestand);
    neu.mandanten[0].name = "HL09 Einrichtung GmbH";
    neu.mandanten[0].einheiten.push({ id: "e3", name: "Leitstelle", standortId: "s1", versatzTage: 0 });

    const veraltet = await call(Z.daten, "/api/bestand", {
      methode: "PUT",
      token: tLt,
      rumpf: { bestand: neu, etag: "veraltet-etag-000" },
    });
    expect(veraltet.status, veraltet.text).toBe(409);

    const ok = await call(Z.daten, "/api/bestand", {
      methode: "PUT",
      token: tLt,
      rumpf: { bestand: neu, etag: vor.daten.etag },
    });
    expect(ok.status, ok.text).toBe(200);
    etag = ok.daten.etag;

    const nach = await call(Z.daten, "/api/bestand", { token: tLt });
    expect(nach.daten.bestand.mandanten[0].name).toBe("HL09 Einrichtung GmbH");
    expect(nach.daten.bestand.mandanten[0].einheiten.some((e) => e.id === "e3")).toBe(true);
  }, LIMIT);

  it("Schritt 05 (Tarif): Vorschau über echten Handler; verbindlicher Wechsel für Leitung gesperrt", async () => {
    const prevTw = process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG;
    process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG = "true";
    try {
      const v = await call(twHandler, "/api/tarifwechsel/vorschau", {
        methode: "POST",
        token: tLt,
        rumpf: {
          mandantId: "m-j1",
          tarif: "basis",
          stichtag: tag(0),
          kennzahlen: { aktiveMitarbeiter: 120, standorte: 2, planer: 2 },
        },
      });
      expect(v.status, v.text).toBe(200);
      expect(v.daten.ok).toBe(true);

      const status = await call(twHandler, "/api/tarifwechsel/status", { token: tLt });
      expect(status.status, status.text).toBe(200);
      expect(status.daten.ok).toBe(true);

      const verboten = await call(Z.daten, "/api/tarifwechsel", {
        methode: "POST",
        token: tLt,
        rumpf: { mandantId: "m-j1", ziel: "pro", ab: tag(40).slice(0, 7) },
      });
      expect(verboten.status, verboten.text).toBe(403);
    } finally {
      if (prevTw === undefined) delete process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG;
      else process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG = prevTw;
    }
  }, LIMIT);

  it("Schritt 06 (Paket): 4 Branchenpakete auf Zustand 5; Selbstbuchung bleibt 404 (gesperrt)", async () => {
    for (const id of ["sicherheit", "pflege", "klinik", "industrie"]) {
      expect(paketZustand(id), id).toBe(5);
    }
    const prev = process.env.CENTRIC_VERTRAGSDATEN;
    process.env.CENTRIC_VERTRAGSDATEN = "true";
    try {
      const sb = await call(Z.daten, "/api/selbstbuchung", {
        methode: "POST",
        token: tLt,
        rumpf: { bereich: "paket", zu: "sicherheit", aktion: "buchen", gesamtpreis: 79, zugestimmt: true },
      });
      expect(sb.status, sb.text).toBe(404);
    } finally {
      if (prev === undefined) delete process.env.CENTRIC_VERTRAGSDATEN;
      else process.env.CENTRIC_VERTRAGSDATEN = prev;
    }
  }, LIMIT);

  it("Schritt 07 (MA): Leitung legt MA an; MA meldet sich an und sieht keine fremde IBAN", async () => {
    const vor = await call(Z.daten, "/api/bestand", { token: tLt });
    const neu = structuredClone(vor.daten.bestand);
    neu.mandanten[0].personen.push(person("J1", "ma-neu", "mitarbeiter", "e1"));

    const sp = await call(Z.daten, "/api/bestand", {
      methode: "PUT",
      token: tLt,
      rumpf: { bestand: neu, etag: vor.daten.etag },
    });
    expect(sp.status, sp.text).toBe(200);

    tMa = (await zugang(RAUM_J, "mitarbeiter", "ma-neu", { mandantId: "m-j1" })).token;
    const sichtMa = await call(Z.daten, "/api/bestand", { token: tMa });
    expect(sichtMa.status, sichtMa.text).toBe(200);
    // Keine fremde IBAN in der Mitarbeitersicht
    expect(sichtMa.text).not.toContain("GEHEIM-J1-IBAN-lt");
    expect(sichtMa.text).not.toContain("GEHEIM-J1-IBAN-u-j1");
  }, LIMIT);

  it("Schritt 08 (Planung): Leitung plant Schicht; MA sieht sie, darf Plan nicht eigenmächtig überschreiben", async () => {
    const vor = await call(Z.daten, "/api/bestand", { token: tLt });
    const neu = structuredClone(vor.daten.bestand);
    neu.mandanten[0].abweichungen[`ma-neu|${ZIEL_TAG}`] = "F";

    const sp = await call(Z.daten, "/api/bestand", {
      methode: "PUT",
      token: tLt,
      rumpf: { bestand: neu, etag: vor.daten.etag },
    });
    expect(sp.status, sp.text).toBe(200);

    const maVor = await call(Z.daten, "/api/bestand", { token: tMa });
    expect(maVor.status, maVor.text).toBe(200);

    const manipuliert = structuredClone(maVor.daten.bestand);
    manipuliert.mandanten[0].abweichungen[`ma-neu|${ZIEL_TAG}`] = "S";
    await call(Z.daten, "/api/bestand", {
      methode: "PUT",
      token: tMa,
      rumpf: { bestand: manipuliert, etag: maVor.daten.etag },
    });

    const nach = await call(Z.daten, "/api/bestand", { token: tLt });
    expect(nach.daten.bestand.mandanten[0].abweichungen[`ma-neu|${ZIEL_TAG}`]).toBe("F");
  }, LIMIT);

  it("Schritt 09 (Veröffentlichung): Entwurf verborgen, erst m.freigaben[monat] macht Schicht sichtbar; Entwurfsmodell bleibt je Betrieb Opt-in", async () => {
    // Vor Freigabe ist der Entwurfstag für Beschäftigte unsichtbar (planFreigabePflicht=true)
    const maVorFreigabe = await call(Z.daten, "/api/bestand", { token: tMa });
    expect(maVorFreigabe.status, maVorFreigabe.text).toBe(200);
    expect(maVorFreigabe.daten.bestand.mandanten[0].abweichungen[`ma-neu|${ZIEL_TAG}`]).toBeUndefined();

    const vor = await call(Z.daten, "/api/bestand", { token: tLt });
    const neu = structuredClone(vor.daten.bestand);
    neu.mandanten[0].freigaben = { ...(neu.mandanten[0].freigaben || {}), [ZIEL_MONAT]: { am: new Date().toISOString(), von: "lt" } };

    const sp = await call(Z.daten, "/api/bestand", {
      methode: "PUT",
      token: tLt,
      rumpf: { bestand: neu, etag: vor.daten.etag },
    });
    expect(sp.status, sp.text).toBe(200);

    const maSicht = await call(Z.daten, "/api/bestand", { token: tMa });
    expect(maSicht.status, maSicht.text).toBe(200);
    expect(maSicht.daten.bestand.mandanten[0].abweichungen[`ma-neu|${ZIEL_TAG}`]).toBe("F");

    // ENTWURFSMODELL_AN ist seit 17.12.2026 global true, aber je Betrieb ohne Aktivierung/Mitbestimmungsnachweis gesperrt (409 entwurfsmodell-aus)
    expect(ENTWURFSMODELL_AN).toBe(true);
    const entwurf = await call(Z.daten, "/api/plan-veroeffentlichen", {
      methode: "POST",
      token: tLt,
      rumpf: { ym: ZIEL_MONAT, basisVersion: 0, entwurf: null },
    });
    expect(entwurf.status, entwurf.text).toBe(409);
    expect(entwurf.daten.code).toBe("entwurfsmodell-aus");
  }, LIMIT);

  it("Schritt 10 (Zeit): MA stempelt start/ende; ungültige Art 400; fremder Inhaber abgewiesen", async () => {
    const ungueltig = await call(Z.daten, "/api/stempeln", {
      methode: "POST",
      token: tMa,
      rumpf: { art: "pause" },
    });
    expect(ungueltig.status, ungueltig.text).toBe(400);

    const start = await call(Z.daten, "/api/stempeln", {
      methode: "POST",
      token: tMa,
      rumpf: { art: "start" },
    });
    expect(start.status, start.text).toBe(200);

    const ende = await call(Z.daten, "/api/stempeln", {
      methode: "POST",
      token: tMa,
      rumpf: { art: "ende" },
    });
    expect(ende.status, ende.text).toBe(200);

    const fremdInhaber = await call(Z.daten, "/api/stempeln", {
      methode: "POST",
      token: tMa,
      rumpf: { art: "start", inhaber: "fremd-inhaber-000" },
    });
    expect([400, 403, 409]).toContain(fremdInhaber.status);
  }, LIMIT);

  it("Schritt 11 (Abrechnung): Monatsabschluss + Rechnungsregel + Zahlungsstatus ohne Online-Zahlung", async () => {
    const maAbschluss = await call(Z.daten, "/api/monatsabschluss", {
      methode: "POST",
      token: tMa,
      rumpf: { aktion: "abschliessen", monat: ABSCHLUSS_MONAT },
    });
    expect(maAbschluss.status, maAbschluss.text).toBe(403);

    const ltAbschluss = await call(Z.daten, "/api/monatsabschluss", {
      methode: "POST",
      token: tLt,
      rumpf: { aktion: "abschliessen", monat: ABSCHLUSS_MONAT, trotzPrueffaellen: true, grund: "HL09 Testabschluss" },
    });
    expect([200, 409], ltAbschluss.text).toContain(ltAbschluss.status);

    // App-Kontext -> Server-Prüfregel (identische Abrechnungsparität)
    const db = demobestand();
    const m = db.mandanten[0];
    const rechnung = baueRechnung(db, m, ABSCHLUSS_MONAT);
    const pruef = rechnungenPruefen(JSON.parse(JSON.stringify([rechnung])), [], {
      mandanten: db.mandanten,
      heute: tag(0),
      jetzt: new Date().toISOString(),
    });
    expect("fehler" in pruef ? pruef.fehler : "ok").toBe("ok");
    expect(pruef.neu).toBe(1);

    // Idempotenz
    const nochmal = rechnungenPruefen(JSON.parse(JSON.stringify(pruef.rechnungen)), pruef.rechnungen, {
      mandanten: db.mandanten,
      heute: tag(0),
      jetzt: new Date().toISOString(),
    });
    expect(nochmal).toMatchObject({ neu: 0, geaendert: false });

    // Echter Zahlungsstatus-Handler
    const zs = await call(zHandler, "/api/zahlungsstatus", { token: tLt });
    expect(zs.status, zs.text).toBe(200);
    expect(zs.daten.mandantId).toBe("m-j1");
    expect(Array.isArray(zs.daten.rechnungen)).toBe(true);
  }, LIMIT);

  it("Schritt 12 (Kündigung/Export/Löschung): Export, Vertragsstatus, Raumlöschung lässt Nachbarraum intakt", async () => {
    const { qs: vaQsJ } = await vollausgabeFreigabeEinrichten(Z.laden(), { raum: RAUM_J, mandantId: "m-j1" });
    const expLt = await call(Z.daten, `/api/vollausgabe?${vaQsJ}`, { token: tLt });
    expect(expLt.status, expLt.text).toBe(200);
    expect(expLt.daten.bestand.mandanten.map((m) => m.id)).toEqual(["m-j1"]);

    const auskMa = await call(Z.daten, "/api/auskunft", { token: tMa });
    expect(auskMa.status, auskMa.text).toBe(200);

    // Vertragsstatus-Übergänge
    const heute = tag(0);
    const v0 = vertragAnlegen({ raum: RAUM_J, mandantId: "m-j1", heute, durch: "betreiber-hl09" }).vertrag;
    const vAktiv = statusWechseln(v0, { nach: "aktiv", am: heute, heute, durch: "betreiber-hl09", vertragsbeginn: "2026-01-01", vermerk: "Aktivierung" });
    expect(vAktiv.ok).toBe(true);
    const verboten = statusWechseln(vAktiv.vertrag, { nach: "abgeschlossen", am: heute, heute, durch: "betreiber-hl09", vermerk: "Sprung" });
    expect(verboten.ok).toBe(false);
    expect(verboten.code).toBe("UEBERGANG");
    const vGek = statusWechseln(vAktiv.vertrag, { nach: "gekuendigt", am: heute, heute, durch: "betreiber-hl09", vertragsendeAm: heute, vermerk: "Kündigung" });
    expect(vGek.ok).toBe(true);
    expect(vertragPruefen(vGek.vertrag)).toEqual({ ok: true });

    // Leitung darf keinen Raum löschen
    const ltV = await call(Z.daten, `/api/raum-loeschen-vorschau?bestand=${RAUM_J}`, { token: tLt });
    expect(ltV.status, ltV.text).toBe(403);

    // Betreiber: Vorschau + falsche Bestätigung + echte Löschung
    const vorschau = await call(Z.daten, `/api/raum-loeschen-vorschau?bestand=${RAUM_J}`, { token: tOp });
    expect(vorschau.status, vorschau.text).toBe(200);

    const ohneBest = await call(Z.daten, "/api/raum-loeschen", {
      methode: "POST",
      token: tOp,
      rumpf: { bestand: RAUM_J, vorschau: vorschau.daten.stand, bestaetigung: "FALSCH" },
    });
    expect(ohneBest.status, ohneBest.text).toBe(400);

    const loesch = await call(Z.daten, "/api/raum-loeschen", {
      methode: "POST",
      token: tOp,
      rumpf: {
        bestand: RAUM_J,
        vorschau: vorschau.daten.stand,
        bestaetigung: vorschau.daten.bestaetigung,
        pilotFreigabeJeMandant: {
          "m-j1": {
            mandantId: "m-j1",
            berechtigtePersonId: "del-m-j1",
            primaerKanal: "email",
            bestaetigungsKanal: "telefon",
            bestaetigungsRef: "call-del-m-j1",
            zweiterKontaktwegBestaetigt: true,
          },
        },
      },
    });
    expect(loesch.status, loesch.text).toBe(200);
    expect(loesch.daten.ok).toBe(true);

    // Nachbarraum bleibt unversehrt
    const tN = (await zugang(RAUM_N, "leitung", "lt", { mandantId: "m-n1" })).token;
    const nachbar = await call(Z.daten, "/api/bestand", { token: tN });
    expect(nachbar.status, nachbar.text).toBe(200);
    expect(nachbar.daten.bestand.mandanten.map((m) => m.id)).toEqual(["m-n1"]);
  }, LIMIT);
});

/* ==========================================================================
   TEIL 3: Rollen- und Mandantentrennung (Cross-Tenant & 401/403 Matrix)
   ========================================================================== */
describe("HL-W09 Teil 3: Rollen- und Mandantentrennung", () => {
  const R_A = "r-hl09-mt-a";
  const R_B = "r-hl09-mt-b";
  const T = {};

  beforeAll(async () => {
    await schreibeBestand(R_A, [betrieb("M1", "m-a1"), betrieb("M2", "m-a2")]);
    await schreibeBestand(R_B, [betrieb("B1", "m-b1")]);
    T.leitung = (await zugang(R_A, "leitung", "lt", { mandantId: "m-a1" })).token;
    T.planer = (await zugang(R_A, "planer", "pl", { mandantId: "m-a1" })).token;
    T.subplaner = (await zugang(R_A, "subplaner", "sv", { mandantId: "m-a1" })).token;
    T.mitarbeiter = (await zugang(R_A, "mitarbeiter", "ma", { mandantId: "m-a1" })).token;
    T.betriebsrat = (await zugang(R_A, "betriebsrat", "br", { mandantId: "m-a1" })).token;
    T.betreiber = (await zugang(RAUM_OP, "betreiber", null, { mandantId: null })).token;
    T.leitungB = (await zugang(R_B, "leitung", "lt", { mandantId: "m-b1" })).token;
  }, LIMIT);

  it("Ohne Token liefern geschützte Endpunkte 401", async () => {
    const endpunkte = [
      ["GET", "/api/bestand", Z.daten],
      ["GET", "/api/vollausgabe", Z.daten],
      ["GET", "/api/auskunft", Z.daten],
      ["POST", "/api/stempeln", Z.daten],
      ["POST", "/api/monatsabschluss", Z.daten],
      ["GET", "/api/tarifwechsel/status", twHandler],
      ["GET", "/api/zahlungsstatus", zHandler],
      ["GET", "/api/grosskunden", gkHandler],
    ];
    for (const [methode, pfad, handler] of endpunkte) {
      const r = await call(handler, pfad, { methode });
      expect(r.status, `${methode} ${pfad}`).toBe(401);
    }
  }, LIMIT);

  it("Cross-Tenant-Zugriff (gleicher Raum A2 und fremder Raum B1) wird abgewiesen ohne Geheimnis-Leak", async () => {
    // Bestand & Vollausgabe enthalten weder GEHEIM-M2 noch GEHEIM-B1
    const { qs: vaQsA } = await vollausgabeFreigabeEinrichten(Z.laden(), { raum: R_A, mandantId: "m-a1" });
    for (const pfad of ["/api/bestand", `/api/vollausgabe?${vaQsA}`]) {
      const r = await call(Z.daten, pfad, { token: T.leitung });
      expect(r.status, pfad).toBe(200);
      expect(r.text, `${pfad} vs M2`).not.toContain("GEHEIM-M2");
      expect(r.text, `${pfad} vs B1`).not.toContain("GEHEIM-B1");
    }

    // Auskunft über fremde Person aus anderem Betrieb
    for (const pid of ["u-m2", "u-b1"]) {
      const a = await call(Z.daten, `/api/auskunft?person=${pid}`, { token: T.leitung });
      expect([403, 404], `auskunft ${pid}`).toContain(a.status);
      expect(a.text).not.toContain("GEHEIM-M2");
      expect(a.text).not.toContain("GEHEIM-B1");
    }

    // Tarifwechsel Cross-Tenant -> 403
    for (const [pfad, methode, rumpf] of [
      ["/api/tarifwechsel/status?mandantId=m-a2", "GET", null],
      [`/api/tarifwechsel/status?bestand=${R_B}`, "GET", null],
      ["/api/tarifwechsel/vorschau", "POST", { mandantId: "m-a2", tarif: "basis", stichtag: tag(0), kennzahlen: { aktiveMa: 10, standorte: 1, planer: 1 } }],
      ["/api/tarifwechsel/vormerken", "POST", { mandantId: "m-b1", bestand: R_B, tarif: "basis", stichtag: tag(0), kennzahlen: { aktiveMa: 200, standorte: 2, planer: 2 } }],
    ]) {
      const r = await call(twHandler, pfad, { methode, token: T.leitung, rumpf });
      expect(r.status, `${methode} ${pfad}`).toBe(403);
    }

    // Zahlungsstatus Cross-Tenant -> 403
    const zs = await call(zHandler, "/api/zahlungsstatus?mandantId=m-a2", { token: T.leitung });
    expect(zs.status, zs.text).toBe(403);
    const zsB = await call(zHandler, "/api/zahlungsstatus?mandantId=m-b1", { token: T.leitung });
    expect(zsB.status, zsB.text).toBe(403);
  }, LIMIT);

  it("Unberechtigte Rollen erhalten 403 auf geschützten Admin-, Export-, Abrechnungs- und Tarif-Endpunkten", async () => {
    const matrix = [
      // Vollausgabe & fremde Auskunft: nur Leitung (Betreiber ebenfalls 403!)
      ...["planer", "subplaner", "mitarbeiter", "betriebsrat", "betreiber"].flatMap((r) => [
        [r, Z.daten, "GET", "/api/vollausgabe", null],
        [r, Z.daten, "GET", "/api/auskunft?person=lt", null],
      ]),
      // Monatsabschluss abschliessen: nicht für mitarbeiter, betriebsrat, subplaner
      ...["mitarbeiter", "betriebsrat", "subplaner"].map((r) => [
        r, Z.daten, "POST", "/api/monatsabschluss", { aktion: "abschliessen", monat: vormonat() },
      ]),
      // Monatsabschluss wiederoeffnen / lohnexport: nicht für planer, subplaner, mitarbeiter, betriebsrat
      ...["planer", "subplaner", "mitarbeiter", "betriebsrat"].flatMap((r) => [
        [r, Z.daten, "POST", "/api/monatsabschluss", { aktion: "wiederoeffnen", monat: vormonat() }],
        [r, Z.daten, "POST", "/api/monatsabschluss", { aktion: "lohnexport", monat: vormonat() }],
      ]),
      // Tarifwechsel & Zahlungsstatus: nicht für planer, subplaner, mitarbeiter, betriebsrat
      ...["planer", "subplaner", "mitarbeiter", "betriebsrat"].flatMap((r) => [
        [r, twHandler, "GET", "/api/tarifwechsel/status", null],
        [r, zHandler, "GET", "/api/zahlungsstatus", null],
      ]),
      // Betreiber-Endpunkte: nicht für Kundenrollen inkl. Leitung
      ...["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"].flatMap((r) => [
        [r, gkHandler, "GET", "/api/grosskunden", null],
        [r, Z.daten, "GET", `/api/raum-loeschen-vorschau?bestand=${R_B}`, null],
      ]),
    ];

    for (const [rolle, handler, methode, pfad, rumpf] of matrix) {
      const res = await call(handler, pfad, { methode, token: T[rolle], rumpf });
      expect(res.status, `${rolle} -> ${methode} ${pfad}: ${res.text}`).toBe(403);
      expect(res.text, `${rolle} leak M2`).not.toContain("GEHEIM-M2");
      expect(res.text, `${rolle} leak B1`).not.toContain("GEHEIM-B1");
    }

    // Auch mit gesetzten Betreiber-Schaltern: Kundenleitung darf weder /api/vertraege noch /api/regelregister lesen
    const prevV = process.env.CENTRIC_VERTRAGSDATEN;
    const prevR = process.env.CENTRIC_REGELREGISTER_SCHREIBEN;
    process.env.CENTRIC_VERTRAGSDATEN = "true";
    process.env.CENTRIC_REGELREGISTER_SCHREIBEN = "true";
    try {
      for (const pfad of ["/api/vertraege", "/api/regelregister"]) {
        const res = await call(Z.daten, pfad, { token: T.leitung });
        expect(res.status, `leitung -> GET ${pfad}: ${res.text}`).toBe(403);
      }
    } finally {
      if (prevV === undefined) delete process.env.CENTRIC_VERTRAGSDATEN;
      else process.env.CENTRIC_VERTRAGSDATEN = prevV;
      if (prevR === undefined) delete process.env.CENTRIC_REGELREGISTER_SCHREIBEN;
      else process.env.CENTRIC_REGELREGISTER_SCHREIBEN = prevR;
    }
  }, LIMIT);
});
