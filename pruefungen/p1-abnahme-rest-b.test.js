// zeit-ok: Echter server.mjs-Prozess mit realer Uhr (TOTP-Zeitschritte, Import-Fristen, P6-Wirkungsbeginn und Server-Start-Polling)
/* ==========================================================================
   W-OP-72 — Echtserver-Abnahmesuite Rest B (10.02, 12.03, 12.04, 21.03):
     1. 10.02 § 34a-Dienstarten & Bewachungsvorschriften (PUT /api/bestand + POST /api/leitstand-hinweise)
     2. 12.03 Planwirkung der Schichtmodelle je Person (P6, Schalter-Parität an vs. aus + Rollen-Guard)
     3. 12.04 Schichtzyklus-Import & Planmuster-Analyse (T11, /api/import/* + /api/schichtmodell-analyse)
     4. 21.03 Ausfall-Vorschlag (F3 deterministische Kandidatenliste, Fail-Closed & 0 PII-/Diagnose-Leak)

   Startet zwei echte `server.mjs`-Prozesse (0 Mocks!) gegen isolierte
   Temp-Stores mit ausschließlich synthetischen Testdaten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { zufallscode } from "../werkzeug/qa-abnahme/seed-qa.mjs";
import { VERSION as BESTAND_VERSION } from "../server/lib/leerbetrieb.mjs";
import { betriebstag, montagDerWoche } from "../server/lib/betriebszeit.mjs";
import { addDays } from "../src/regelwerk.js";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { qualifikationenFuer } from "../server/lib/branchen.mjs";
import { SCHICHTMODELL_WIRKUNG_FRUEHESTENS } from "../server/lib/schalter.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RAUM_AN = "qa-p1-rest-b-an";
const RAUM_AUS = "qa-p1-rest-b-aus";
const MANDANT_ID = "m-p1-rest-b";
const BUNDESLAND = "HE";

const JETZT_INIT = new Date();
const STICHTAG = betriebstag(JETZT_INIT);
const GESTERN = addDays(STICHTAG, -1);
const MORGEN = addDays(STICHTAG, 1);
function ersterSamstagAb(iso) {
  let d = iso;
  for (let i = 0; i < 7; i++) {
    if (new Date(`${d}T12:00:00Z`).getUTCDay() === 6) return d;
    d = addDays(d, 1);
  }
  return d;
}
function ersterDiOderMiAb(iso) {
  let d = iso;
  for (let i = 0; i < 7; i++) {
    const wt = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (wt === 2 || wt === 3) return d;
    d = addDays(d, 1);
  }
  return d;
}
const D_34A = ersterSamstagAb(addDays(STICHTAG, 10));
const D_F3 = ersterDiOderMiAb(addDays(STICHTAG, 4));
const D_F3_VOR = addDays(D_F3, -1);
const MONAT_GESTERN = GESTERN.slice(0, 7);
const ALT_ISO = new Date(JETZT_INIT.getTime() - 60 * 86400_000).toISOString();
const ANKER = montagDerWoche(JETZT_INIT);

function naechsterMonatErster(iso) {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
}

const NAECHSTER_ERSTER = naechsterMonatErster(STICHTAG);
const WIRKUNG_AB = NAECHSTER_ERSTER >= SCHICHTMODELL_WIRKUNG_FRUEHESTENS ? NAECHSTER_ERSTER : SCHICHTMODELL_WIRKUNG_FRUEHESTENS;
// Di oder Mi: Vortag (Mo/Di), Tag (Di/Mi) und Folgetag (Mi/Do) liegen alle auf Werktagen im Basiszyklus (Mo–Fr: d-vw).
const D_P6 = ersterDiOderMiAb(WIRKUNG_AB);
const D_P6_VOR = addDays(D_P6, -1);
const D_P6_FOLGE = addDays(D_P6, 1);
const D_IMPORT_VON = WIRKUNG_AB;
const D_IMPORT_BIS = addDays(WIRKUNG_AB, 13);

const warte = (ms) => new Promise((r) => setTimeout(r, ms));

function freierPort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

let xffZaehler = 1;
const naechsteIp = () => {
  const n = xffZaehler++;
  return `10.93.${Math.floor(n / 250) % 250}.${(n % 250) + 1}`;
};

async function api(basis, pfad, { methode = "GET", token = null, body = undefined, rawBody = undefined, headers = {} } = {}) {
  const res = await fetch(`${basis}${pfad}`, {
    method: methode,
    headers: {
      origin: basis,
      "x-forwarded-for": naechsteIp(),
      ...(rawBody === undefined && body !== undefined ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: rawBody !== undefined ? rawBody : (body !== undefined ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, ok: res.ok, headers: res.headers, text, data };
}

function naechsterTotp(konto) {
  const jetzt = schrittZu(Date.now());
  const boden = konto.letzterSchritt >= 0 ? jetzt : jetzt - 1;
  const s = Math.max(konto.letzterSchritt + 1, boden);
  konto.letzterSchritt = s;
  return hotp(base32Dekodieren(konto.geheimnis), s);
}

async function richte2FAEinUndMeldeAn(basis, konto) {
  const beg = await api(basis, "/api/anmelden", {
    methode: "POST",
    body: { zugangscode: konto.code, zweifaktorAktion: "beginnen" },
  });
  if (!beg.ok || !beg.data.geheimnis) {
    throw new Error(`2FA beginnen fehlgeschlagen: HTTP ${beg.status} ${beg.text}`);
  }
  konto.geheimnis = beg.data.geheimnis;
  /* Nicht in den letzten 6 s eines 30-s-TOTP-Fensters starten, sonst rutscht Schritt (jetzt - 1)
     während Bestätigen über die Fenstergrenze auf (jetzt - 2) -> HTTP 401 (RFC 6238 ±1). */
  const restMs = 30_000 - (Date.now() % 30_000);
  if (restMs < 6_000) {
    await new Promise((r) => setTimeout(r, restMs + 150));
  }
  konto.letzterSchritt = -1;

  const best = await api(basis, "/api/anmelden", {
    methode: "POST",
    body: { zugangscode: konto.code, zweifaktorAktion: "bestaetigen", zweifaktor: naechsterTotp(konto) },
  });
  if (!best.ok) {
    throw new Error(`2FA bestaetigen fehlgeschlagen: HTTP ${best.status} ${best.text}`);
  }

  const login = await api(basis, "/api/anmelden", {
    methode: "POST",
    body: { zugangscode: konto.code, zweifaktor: naechsterTotp(konto) },
  });
  if (!login.ok || !login.data.token) {
    throw new Error(`2FA login fehlgeschlagen: HTTP ${login.status} ${login.text}`);
  }
  konto.token = login.data.token;
  return konto;
}

async function anmelden(basis, code) {
  const r = await api(basis, "/api/anmelden", { methode: "POST", body: { zugangscode: code } });
  if (!r.ok || !r.data.token) {
    throw new Error(`Anmeldung fehlgeschlagen: HTTP ${r.status} ${r.text}`);
  }
  return r.data.token;
}

async function serverBeenden(proc) {
  if (!proc || proc.exitCode !== null) return;
  proc.kill("SIGTERM");
  await new Promise((res) => {
    const t = setTimeout(() => {
      try { proc.kill("SIGKILL"); } catch { /* weg */ }
      res();
    }, 4000);
    proc.once("exit", () => { clearTimeout(t); res(); });
  });
}

function baueQuals() {
  return qualifikationenFuer("sicherheit").map((q, i) => ({ ...q, id: q.s34a ? `q-${q.s34a}` : `q-extra-${i + 1}` }));
}

function mitQual(p, marken, { datei = null, vorhanden = true } = {}) {
  const qualifikationen = marken.map((m) => `q-${m}`);
  const qualNachweise = marken.map((m) => ({ qualId: `q-${m}`, ablauf: null, datei, vorhanden }));
  return { ...p, qualifikationen, qualNachweise };
}

function baueSynthetischenMandanten({ mitS34aAktiv = false, mitEigenemModell = false, mitAlt34aVerstoss = false } = {}) {
  const startJahr = Number(STICHTAG.slice(0, 4)) - 2;
  const eintrittAlt = `${startJahr}-01-01`;
  const quals = baueQuals();
  const basePerson = (id, vorname, nachname, rolle, pnr, extra = {}) => ({
    id,
    vorname,
    nachname,
    rolle,
    bereich: rolle === "leitung" || rolle === "planer" || rolle === "betriebsrat" ? "ALLE" : "e-1",
    status: "aktiv",
    personalnummer: pnr,
    eintritt: eintrittAlt,
    wochenstunden: 40,
    imSchichtdienst: rolle === "mitarbeiter",
    email: `${id}@example.invalid`,
    angelegtAm: ALT_ISO,
    zugehoerigkeit: [{ ab: eintrittAlt, einheitId: "e-1" }],
    qualifikationen: [],
    qualNachweise: [],
    ...extra,
  });

  const personen = [
    basePerson("p-leit", "Erika", "Leitung", "leitung", "PNR-100"),
    basePerson("p-plan", "Petra", "Planung", "planer", "PNR-101"),
    basePerson("p-sub", "Sven", "Schichtleiter", "subplaner", "PNR-102", { bereich: "e-1" }),
    basePerson("p-br", "Bea", "Betriebsrat", "betriebsrat", "PNR-103"),
    basePerson("p-ohne34a", "Otto", "OhneNachweis", "mitarbeiter", "PNR-200"),
    mitQual(basePerson("p-nur-unt", "Uta", "Unterrichtung", "mitarbeiter", "PNR-201"), ["zuverlaessigkeit", "unterrichtung"]),
    mitQual(basePerson("p-voll", "Volker", "Vollqual", "mitarbeiter", "PNR-202"), ["zuverlaessigkeit", "unterrichtung", "sachkunde"]),
    {
      ...basePerson("p-gleich-ohne", "Gabi", "GleichOhne", "mitarbeiter", "PNR-203"),
      qualifikationen: ["q-zuverlaessigkeit", "q-gleichUnterrichtung"],
      qualNachweise: [
        { qualId: "q-zuverlaessigkeit", ablauf: null, datei: null, vorhanden: true },
        { qualId: "q-gleichUnterrichtung", ablauf: null, datei: null, vorhanden: false },
      ],
    },
    mitQual(basePerson("p-p6", "Paul", "Modelltest", "mitarbeiter", "PNR-300", {
      ...(mitEigenemModell
        ? {
            schichtmodellZuordnungen: [
              { id: "z-p6-alt", modellId: "betrieb", gueltigAb: null, gueltigBis: D_P6_VOR },
              { id: "z-p6-1", modellId: "sm-spaet", gueltigAb: D_P6, gueltigBis: null, versatz: 0 },
            ],
          }
        : {}),
    }), ["zuverlaessigkeit", "unterrichtung"]),
    mitQual(basePerson("p-ausfall", "Alex", "Ausfallperson", "mitarbeiter", "PNR-400"), ["zuverlaessigkeit", "unterrichtung"]),
    mitQual(basePerson("p-k-frei", "Klara", "Freikandidat", "mitarbeiter", "PNR-401"), ["zuverlaessigkeit", "unterrichtung"]),
    mitQual(basePerson("p-k-zwei", "Zora", "Zweitkandidat", "mitarbeiter", "PNR-402"), ["zuverlaessigkeit", "unterrichtung"]),
    mitQual(basePerson("p-k-ruhe", "Ralf", "Ruhezeitnah", "mitarbeiter", "PNR-403"), ["zuverlaessigkeit", "unterrichtung", "sachkunde"]),
    mitQual(basePerson("p-k-krank", "Karin", "Krankabw", "mitarbeiter", "PNR-404"), ["zuverlaessigkeit", "unterrichtung"]),
    mitQual(basePerson("p-k-offen", "Olaf", "Offenmeldung", "mitarbeiter", "PNR-405"), ["zuverlaessigkeit", "unterrichtung"]),
  ];

  const abweichungen = {
    [`p-ausfall|${D_F3}`]: "d-bew",
    [`p-k-frei|${D_F3_VOR}`]: "-",
    [`p-k-frei|${D_F3}`]: "-",
    [`p-k-zwei|${D_F3_VOR}`]: "-",
    [`p-k-zwei|${D_F3}`]: "-",
    [`p-k-ruhe|${D_F3_VOR}`]: "d-sk",
    [`p-k-ruhe|${D_F3}`]: "-",
    [`p-k-krank|${D_F3}`]: "-",
    [`p-k-offen|${D_F3}`]: "-",
    ...(mitAlt34aVerstoss ? { [`p-ohne34a|${MORGEN}`]: "d-bew" } : {}),
  };

  return {
    id: MANDANT_ID,
    name: "Synthetischer Sicherheitsbetrieb Rest B",
    tarif: "enterprise",
    branche: "sicherheit",
    bundesland: BUNDESLAND,
    aktiv: true,
    anker: ANKER,
    zyklus: { wochen: 1, tage: ["d-vw", "d-vw", "d-vw", "d-vw", "d-vw", "-", "-"] },
    einstellungen: {
      zeitzone: "Europe/Berlin",
      wochenbeginn: "montag",
      ruhezeit: 11,
      ruhezeitStunden: 11,
      maxFolge: 6,
      urlaubsanspruch: 30,
      ...(mitS34aAktiv ? { s34a: { aktiv: true, seit: GESTERN, von: "p-leit", bestaetigt: true } } : {}),
      kiSteuerung: {
        betrieb: { an: true, am: ALT_ISO, vonRolle: "leitung" },
        funktionen: {
          F3: { an: true, am: ALT_ISO, vonRolle: "leitung" },
          F8: { an: true, am: ALT_ISO, vonRolle: "leitung" },
        },
        betriebsratFrage: { antwort: "nein", am: ALT_ISO, vonRolle: "leitung" },
      },
    },
    module: { klinik: { aktiv: false }, pflege: { aktiv: false }, sicherheit: { aktiv: true } },
    standorte: [
      { id: "st-1", name: "Objekt Nord", bundesland: BUNDESLAND, lat: 50.1109, lon: 8.6821, radius: 200 },
    ],
    einheiten: [
      {
        id: "e-1",
        name: "Wachgruppe Eins",
        typ: "sicherheit",
        aktiv: true,
        standortId: "st-1",
        versatz: 0,
        mitglieder: personen.map((p) => p.id),
      },
    ],
    dienstarten: [
      { id: "d-bew", kurz: "B", name: "Objektschutz", start: "06:00", ende: "14:00", pause: 30, aktiv: true, s34a: "bewachung", mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } },
      { id: "d-sk", kurz: "K", name: "Kontrollgang", start: "14:00", ende: "22:00", pause: 30, aktiv: true, s34a: "sachkunde", mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } },
      { id: "d-vw", kurz: "V", name: "Verwaltung", start: "08:00", ende: "16:00", pause: 30, aktiv: true, s34a: "keine", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      { id: "d-offen", kurz: "O", name: "Ohne Einordnung", start: "06:00", ende: "14:00", pause: 30, aktiv: true, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      { id: "d-sp", kurz: "S", name: "Spaetbetrieb", start: "14:00", ende: "22:00", pause: 30, aktiv: true, s34a: "keine", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      { id: "d-fr", kurz: "F", name: "Fruehbetrieb", start: "07:00", ende: "15:00", pause: 30, aktiv: true, s34a: "keine", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    ],
    schichtmodelle: mitEigenemModell
      ? [{ id: "sm-spaet", name: "Spaetmodell", tage: ["d-sp", "d-sp", "d-sp", "d-sp", "d-sp", "d-sp", "d-sp"] }]
      : [],
    qualifikationen: quals,
    personen,
    erfassung: {},
    krankmeldungen: [
      { id: "km-f3", personId: "p-k-offen", von: D_F3, bis: D_F3, status: "eingegangen", verlauf: [], notiz: "NOTIZ_MAGENDARM_SECRET" },
    ],
    abwesenheiten: [
      { id: "ab-f3", personId: "p-k-krank", von: D_F3, bis: D_F3, art: "krank", grund: "GEHEIMGRUND_ABW", anmerkung: "DIAGNOSE_J11_SECRET" },
    ],
    abweichungen,
    anfragen: [],
    nachrichten: [],
    aenderungen: [],
    protokoll: [],
  };
}

async function baueInstanz(prefix, raum, mandantOpts, extraEnv) {
  const workDir = mkdtempSync(path.join(tmpdir(), prefix));
  const datenDir = path.join(workDir, "data");
  const zustandDir = path.join(workDir, "zustand");
  const statikDir = path.join(workDir, "statik");
  mkdirSync(datenDir, { recursive: true, mode: 0o700 });
  mkdirSync(zustandDir, { recursive: true, mode: 0o700 });
  mkdirSync(statikDir, { recursive: true, mode: 0o700 });
  writeFileSync(path.join(statikDir, "index.html"), "<!doctype html><title>p1-rest-b</title>", "utf8");

  const pfeffer = randomBytes(32).toString("base64");
  const admin = randomBytes(24).toString("hex");
  const mandant = baueSynthetischenMandanten(mandantOpts);
  const konten = {
    leitung: { code: zufallscode(), rolle: "leitung", person: "p-leit", mandantId: MANDANT_ID, geheimnis: "", letzterSchritt: -1, token: "" },
    planer: { code: zufallscode(), rolle: "planer", person: "p-plan", mandantId: MANDANT_ID, token: "" },
    subplaner: { code: zufallscode(), rolle: "subplaner", person: "p-sub", mandantId: MANDANT_ID, token: "" },
    betriebsrat: { code: zufallscode(), rolle: "betriebsrat", person: "p-br", mandantId: MANDANT_ID, token: "" },
    ma: { code: zufallscode(), rolle: "mitarbeiter", person: "p-p6", mandantId: MANDANT_ID, token: "" },
    betreiber: { code: zufallscode(), rolle: "betreiber", person: null, mandantId: null, geheimnis: "", letzterSchritt: -1, token: "" },
  };

  const altD = process.env.CENTRIC_DATEN;
  const altA = process.env.CENTRIC_ABLAGE;
  const altP = process.env.CENTRIC_PFEFFER;
  const altZ = process.env.CENTRIC_ZUSTAND;
  process.env.CENTRIC_DATEN = datenDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = pfeffer;
  process.env.CENTRIC_ZUSTAND = zustandDir;
  try {
    const { getStore } = await import("../server/lib/ablage.mjs");
    const { bestandSchreiben } = await import("../server/lib/bestand.mjs");
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");

    const store = getStore({ name: "centric", consistency: "strong" });
    await bestandSchreiben(store, raum, { version: BESTAND_VERSION, mandanten: [mandant] }, { durch: "W-OP-72 Seed" });

    for (const k of Object.values(konten)) {
      await kontoSchreiben(store, ablageSchluessel(k.code), {
        name: `QA ${k.rolle} ${k.person || "betreiber"}`,
        bestand: raum,
        rolle: k.rolle,
        person: k.person,
        betrieb: 0,
        mandantId: k.mandantId,
        demo: false,
        angelegt: `${GESTERN}T06:00:00.000Z`,
      });
    }
  } finally {
    if (altD === undefined) delete process.env.CENTRIC_DATEN;
    else process.env.CENTRIC_DATEN = altD;
    if (altA === undefined) delete process.env.CENTRIC_ABLAGE;
    else process.env.CENTRIC_ABLAGE = altA;
    if (altP === undefined) delete process.env.CENTRIC_PFEFFER;
    else process.env.CENTRIC_PFEFFER = altP;
    if (altZ === undefined) delete process.env.CENTRIC_ZUSTAND;
    else process.env.CENTRIC_ZUSTAND = altZ;
  }

  const port = await freierPort();
  const basis = `http://127.0.0.1:${port}`;
  const env = {
    ...process.env,
    NODE_ENV: "development",
    CENTRIC_LAUSCHADRESSE: "127.0.0.1",
    PORT: String(port),
    CENTRIC_STATIK: statikDir,
    CENTRIC_DATEN: datenDir,
    CENTRIC_ZUSTAND: zustandDir,
    CENTRIC_ABLAGE: "dateien",
    CENTRIC_ADMIN: admin,
    CENTRIC_PFEFFER: pfeffer,
    CENTRIC_BASIS: basis,
    CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1",
    CENTRIC_TESTRAUM_MAIL: "nein",
    ...extraEnv,
  };

  const logs = [];
  const proc = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, env, stdio: ["ignore", "pipe", "pipe"] });
  proc.stdout.on("data", (d) => logs.push(String(d)));
  proc.stderr.on("data", (d) => logs.push(String(d)));

  let gesund = false;
  for (let i = 0; i < 100 && !gesund; i++) {
    try { gesund = (await fetch(`${basis}/gesund`)).ok; } catch { /* warten */ }
    if (!gesund) await warte(150);
  }
  if (!gesund) {
    await serverBeenden(proc);
    rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    throw new Error(`server.mjs startet nicht auf ${basis}. Logs:\n${logs.join("").slice(-1500)}`);
  }

  await richte2FAEinUndMeldeAn(basis, konten.leitung);
  await richte2FAEinUndMeldeAn(basis, konten.betreiber);
  konten.planer.token = await anmelden(basis, konten.planer.code);
  konten.subplaner.token = await anmelden(basis, konten.subplaner.code);
  konten.betriebsrat.token = await anmelden(basis, konten.betriebsrat.code);
  konten.ma.token = await anmelden(basis, konten.ma.code);

  return { workDir, proc, basis, konten };
}

describe("W-OP-72 Echtserver-Abnahme Rest B (10.02, 12.03, 12.04, 21.03)", () => {
  let srvAn = null;
  let srvAus = null;

  beforeAll(async () => {
    srvAn = await baueInstanz("centric-p1-rest-b-an-", RAUM_AN, {}, {
      CENTRIC_LEITSTAND_HINWEISE: "true",
      CENTRIC_IMPORT_AKTIV: "true",
      CENTRIC_IMPORT_PLANMUSTER: "true",
      CENTRIC_SCHICHTMODELL_PFLEGE: "true",
      CENTRIC_SCHICHTMODELL_WIRKUNG: "an",
      CENTRIC_SCHICHTMODELL_WIRKUNG_AB: WIRKUNG_AB,
      CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE: `${RAUM_AN}/${MANDANT_ID}=${WIRKUNG_AB}`,
    });
    srvAus = await baueInstanz("centric-p1-rest-b-aus-", RAUM_AUS, {
      mitS34aAktiv: true,
      mitEigenemModell: true,
      mitAlt34aVerstoss: true,
    }, {
      CENTRIC_LEITSTAND_HINWEISE: "true",
      CENTRIC_SCHICHTMODELL_PFLEGE: "true",
      CENTRIC_SCHICHTMODELL_WIRKUNG: "aus",
      CENTRIC_KI_NOTSCHALTER: `${RAUM_AUS}/${MANDANT_ID}`,
    });
  }, 90000);

  afterAll(async () => {
    await serverBeenden(srvAn && srvAn.proc);
    await serverBeenden(srvAus && srvAus.proc);
    if (srvAn && srvAn.workDir) try { rmSync(srvAn.workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* weg */ }
    if (srvAus && srvAus.workDir) try { rmSync(srvAus.workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* weg */ }
  });

  async function ladeUndPut(srv, token, mutate) {
    const g = await api(srv.basis, "/api/bestand", { token });
    expect(g.status, g.text).toBe(200);
    const kopie = structuredClone(g.data.bestand);
    const m = kopie.mandanten.find((x) => x.id === MANDANT_ID);
    expect(m).toBeTruthy();
    mutate(m, g.data);
    const put = await api(srv.basis, "/api/bestand", {
      methode: "PUT",
      token,
      body: { bestand: kopie, etag: g.data.etag, durch: "W-OP-72 Test" },
    });
    return { get: g, put };
  }

  it("1. 10.02 § 34a-Dienstarten & Bewachungsvorschriften: Aktivierung, Schreibrechte, Durchsetzung & Leitstand-Hinweise", async () => {
    const { konten } = srvAn;

    // Planer darf § 34a nicht aktivieren (403)
    const planAkt = await ladeUndPut(srvAn, konten.planer.token, (m) => {
      m.einstellungen.s34a = { aktiv: true, bestaetigt: true };
    });
    expect(planAkt.put.status, planAkt.put.text).toBe(403);

    // Leitung ohne ausdrückliche Bestätigung -> fail-closed 403
    const leitOhneBest = await ladeUndPut(srvAn, konten.leitung.token, (m) => {
      m.einstellungen.s34a = { aktiv: true };
    });
    expect(leitOhneBest.put.status, leitOhneBest.put.text).toBe(403);

    // Leitung aktiviert § 34a ausdrücklich -> 200; Server stempelt seit (aktueller Europe/Berlin-Tag) + von
    const s34aTagVor = betriebstag(new Date());
    const leitAkt = await ladeUndPut(srvAn, konten.leitung.token, (m) => {
      m.einstellungen.s34a = { aktiv: true, bestaetigt: true };
    });
    const s34aTagNach = betriebstag(new Date());
    expect(leitAkt.put.status, leitAkt.put.text).toBe(200);
    const nachAkt = await api(srvAn.basis, "/api/bestand", { token: konten.leitung.token });
    const mAkt = nachAkt.data.bestand.mandanten.find((x) => x.id === MANDANT_ID);
    expect(mAkt.einstellungen.s34a).toMatchObject({ aktiv: true, von: "p-leit", bestaetigt: true });
    expect([s34aTagVor, s34aTagNach]).toContain(mAkt.einstellungen.s34a.seit);

    // Abschalten durch Leitung ist gesperrt (403)
    const abschalten = await ladeUndPut(srvAn, konten.leitung.token, (m) => {
      m.einstellungen.s34a = { aktiv: false };
    });
    expect(abschalten.put.status, abschalten.put.text).toBe(403);

    // Planer darf weder bestehende § 34a-Einordnung ändern noch neue Dienstart als "keine" anlegen noch § 34a-Nachweis vergeben
    const planDaAendern = await ladeUndPut(srvAn, konten.planer.token, (m) => {
      const da = m.dienstarten.find((d) => d.id === "d-bew");
      da.s34a = "keine";
    });
    expect(planDaAendern.put.status, planDaAendern.put.text).toBe(403);

    const planNeuKeine = await ladeUndPut(srvAn, konten.planer.token, (m) => {
      m.dienstarten.push({ id: "d-neu", kurz: "N", name: "Neu", start: "08:00", ende: "16:00", pause: 30, aktiv: true, s34a: "keine" });
    });
    expect(planNeuKeine.put.status, planNeuKeine.put.text).toBe(403);

    const planNachweis = await ladeUndPut(srvAn, konten.planer.token, (m) => {
      const p = m.personen.find((x) => x.id === "p-ohne34a");
      p.qualifikationen = ["q-zuverlaessigkeit", "q-unterrichtung"];
      p.qualNachweise = [
        { qualId: "q-zuverlaessigkeit", ablauf: null, datei: null, vorhanden: true },
        { qualId: "q-unterrichtung", ablauf: null, datei: null, vorhanden: true },
      ];
    });
    expect(planNachweis.put.status, planNachweis.put.text).toBe(403);

    // Durchsetzung auf neuen Einteilungen am Tag D_34A
    const ohneAufBew = await ladeUndPut(srvAn, konten.leitung.token, (m) => {
      m.abweichungen[`p-ohne34a|${D_34A}`] = "d-bew";
    });
    expect(ohneAufBew.put.status, ohneAufBew.put.text).toBe(403);
    expect(ohneAufBew.put.text).toContain("§ 34a");

    // Nicht eingeordnete Dienstart (d-offen) gilt konservativ als Bewachungsaufgabe -> 403
    const ohneAufOffen = await ladeUndPut(srvAn, konten.leitung.token, (m) => {
      m.abweichungen[`p-ohne34a|${D_34A}`] = "d-offen";
    });
    expect(ohneAufOffen.put.status, ohneAufOffen.put.text).toBe(403);
    expect(ohneAufOffen.put.text).toContain("§ 34a");

    // Gleichwertiger Nachweis ohne Fundstelle -> 403
    const gleichOhne = await ladeUndPut(srvAn, konten.leitung.token, (m) => {
      m.abweichungen[`p-gleich-ohne|${D_34A}`] = "d-bew";
    });
    expect(gleichOhne.put.status, gleichOhne.put.text).toBe(403);
    expect(gleichOhne.put.text).toContain("§ 34a");

    // Nur Unterrichtung reicht nicht für Sachkunde-Tätigkeit -> 403
    const untAufSk = await ladeUndPut(srvAn, konten.leitung.token, (m) => {
      m.abweichungen[`p-nur-unt|${D_34A}`] = "d-sk";
    });
    expect(untAufSk.put.status, untAufSk.put.text).toBe(403);
    expect(untAufSk.put.text).toContain("§ 34a");

    // Zulässige Einteilungen: Unterrichtung auf Bewachung, Sachkunde auf Kontrollgang, ohne Nachweis auf Verwaltung -> 200
    const zulaessig = await ladeUndPut(srvAn, konten.leitung.token, (m) => {
      m.abweichungen[`p-nur-unt|${D_34A}`] = "d-bew";
      m.abweichungen[`p-voll|${D_34A}`] = "d-sk";
      m.abweichungen[`p-ohne34a|${D_34A}`] = "d-vw";
    });
    expect(zulaessig.put.status, zulaessig.put.text).toBe(200);

    // POST /api/leitstand-hinweise: gültige Aufrufe & fail-closed Validierung / Rollen-Guard
    const fw = await api(srvAn.basis, "/api/leitstand-hinweise", { methode: "POST", token: konten.leitung.token, body: { art: "fruehwarnungen" } });
    expect(fw.status, fw.text).toBe(200);
    expect(fw.data).toMatchObject({ ok: true, art: "fruehwarnungen" });

    const briefing = await api(srvAn.basis, "/api/leitstand-hinweise", { methode: "POST", token: konten.leitung.token, body: { art: "briefing" } });
    expect(briefing.status, briefing.text).toBe(200);
    expect(briefing.data).toMatchObject({ ok: true, art: "briefing" });

    const abschluss = await api(srvAn.basis, "/api/leitstand-hinweise", { methode: "POST", token: konten.leitung.token, body: { art: "abschluss", ym: MONAT_GESTERN } });
    expect(abschluss.status, abschluss.text).toBe(200);
    expect(abschluss.data).toMatchObject({ ok: true, art: "abschluss" });

    expect((await api(srvAn.basis, "/api/leitstand-hinweise", { methode: "POST", token: konten.leitung.token, body: { art: "unbekannt" } })).status).toBe(422);
    expect((await api(srvAn.basis, "/api/leitstand-hinweise", { methode: "POST", token: konten.leitung.token, body: { art: "fruehwarnungen", extra: 1 } })).status).toBe(422);
    expect((await api(srvAn.basis, "/api/leitstand-hinweise", { methode: "POST", token: konten.leitung.token, body: { art: "abschluss", ym: "2026-13" } })).status).toBe(422);
    expect((await api(srvAn.basis, "/api/leitstand-hinweise", { methode: "POST", token: konten.planer.token, body: { art: "briefing" } })).status).toBe(403);
    expect((await api(srvAn.basis, "/api/leitstand-hinweise", { methode: "POST", token: konten.ma.token, body: { art: "fruehwarnungen" } })).status).toBe(403);

    // Bestandsverstoß (§ 34a, auf srvAus vorbefüllt): Wochenbriefing meldet art="verstoss" ohne Personennamen
    const brAlt = await api(srvAus.basis, "/api/leitstand-hinweise", { methode: "POST", token: srvAus.konten.leitung.token, body: { art: "briefing" } });
    expect(brAlt.status, brAlt.text).toBe(200);
    expect(brAlt.data.punkte.some((p) => p.art === "verstoss")).toBe(true);
    expect(brAlt.text).not.toContain("OhneNachweis");
    expect(brAlt.text).not.toContain("p-ohne34a");
  }, 60000);

  it("2. 12.03 Planwirkung der Schichtmodelle je Person (P6): Zuweisung, Schalter-Parität an vs. aus & Rollen-Guard", async () => {
    const { konten } = srvAn;

    // P6=AN: GET /api/bestand zeigt schichtmodellPflege, schichtmodellWirkung & schichtmodellWirkungAb
    const getLeitAn = await api(srvAn.basis, "/api/bestand", { token: konten.leitung.token });
    expect(getLeitAn.status, getLeitAn.text).toBe(200);
    expect(getLeitAn.data.schichtmodellPflege).toBe(true);
    expect(getLeitAn.data.schichtmodellWirkung).toBe(true);
    expect(getLeitAn.data.schichtmodellWirkungAb).toBe(WIRKUNG_AB);

    // Fail-closed: rückwirkende Zuordnung (heute) und Überschneidung -> 403 SCHICHTMODELL_*
    const rueckw = await ladeUndPut(srvAn, konten.leitung.token, (m) => {
      m.schichtmodelle = [{ id: "sm-spaet", name: "Spaetmodell", tage: ["d-sp", "d-sp", "d-sp", "d-sp", "d-sp", "d-sp", "d-sp"] }];
      const p = m.personen.find((x) => x.id === "p-p6");
      p.schichtmodellZuordnungen = [
        { id: "z-rueck-alt", modellId: "betrieb", gueltigAb: null, gueltigBis: GESTERN },
        { id: "z-rueck", modellId: "sm-spaet", gueltigAb: STICHTAG, gueltigBis: null, versatz: 0 },
      ];
    });
    expect(rueckw.put.status, rueckw.put.text).toBe(403);
    expect(rueckw.put.data.code).toBe("SCHICHTMODELL_RUECKWIRKEND");

    const ueberl = await ladeUndPut(srvAn, konten.leitung.token, (m) => {
      m.schichtmodelle = [{ id: "sm-spaet", name: "Spaetmodell", tage: ["d-sp", "d-sp", "d-sp", "d-sp", "d-sp", "d-sp", "d-sp"] }];
      const p = m.personen.find((x) => x.id === "p-p6");
      p.schichtmodellZuordnungen = [
        { id: "z-a", modellId: "sm-spaet", gueltigAb: D_P6, gueltigBis: addDays(D_P6, 5), versatz: 0 },
        { id: "z-b", modellId: "sm-spaet", gueltigAb: addDays(D_P6, 3), gueltigBis: null, versatz: 0 },
      ];
    });
    expect(ueberl.put.status, ueberl.put.text).toBe(403);
    expect(ueberl.put.data.code).toBe("SCHICHTMODELL_UEBERSCHNEIDUNG");

    // Gültige Anlage + Zuordnung für p-p6 (bisheriges Betriebsmodell bis D_P6_VOR, eigenes Modell ab D_P6) -> 200 mit Serverstempeln
    const okPut = await ladeUndPut(srvAn, konten.leitung.token, (m) => {
      m.schichtmodelle = [{ id: "sm-spaet", name: "Spaetmodell", tage: ["d-sp", "d-sp", "d-sp", "d-sp", "d-sp", "d-sp", "d-sp"] }];
      const p = m.personen.find((x) => x.id === "p-p6");
      p.schichtmodellZuordnungen = [
        { id: "z-p6-alt", modellId: "betrieb", gueltigAb: null, gueltigBis: D_P6_VOR },
        { id: "z-p6-1", modellId: "sm-spaet", gueltigAb: D_P6, gueltigBis: null, versatz: 0 },
      ];
    });
    expect(okPut.put.status, okPut.put.text).toBe(200);

    const nachPut = await api(srvAn.basis, "/api/bestand", { token: konten.leitung.token });
    const mNach = nachPut.data.bestand.mandanten.find((x) => x.id === MANDANT_ID);
    expect(mNach.schichtmodelle[0]).toMatchObject({ id: "sm-spaet", geaendertVon: "p-leit", version: 1 });
    const p6Nach = mNach.personen.find((x) => x.id === "p-p6");
    expect(p6Nach.schichtmodellZuordnungen.find((z) => z.id === "z-p6-1")).toMatchObject({ id: "z-p6-1", modellId: "sm-spaet", gueltigAb: D_P6, versatz: 0, geaendertVon: "p-leit", version: 1 });

    // Teilrolle (p-p6) sieht servergerechneten Dienst (schichtfolgeServer) sowie nach IMP-6 Q4 nur das eigene Modell ohne Stempel; Betriebsrat sieht nichts
    const getMaAn = await api(srvAn.basis, "/api/bestand", { token: konten.ma.token });
    expect(getMaAn.status, getMaAn.text).toBe(200);
    expect(getMaAn.data.schichtfolgeServer).toBeTruthy();
    const folge = getMaAn.data.schichtfolgeServer;
    const idxTag = (tag) => Math.round((Date.parse(`${tag}T00:00:00Z`) - Date.parse(`${folge.von}T00:00:00Z`)) / 86400_000);
    expect(folge.personen["p-p6"][idxTag(D_P6_VOR)]).toBe("d-vw");
    expect(folge.personen["p-p6"][idxTag(D_P6)]).toBe("d-sp");
    const mMaAn = getMaAn.data.bestand.mandanten.find((x) => x.id === MANDANT_ID);
    expect(mMaAn.schichtmodelle).toEqual([{ id: "sm-spaet", name: "Spaetmodell", tage: ["d-sp", "d-sp", "d-sp", "d-sp", "d-sp", "d-sp", "d-sp"] }]);
    expect(mMaAn.schichtmodelle[0].geaendertVon).toBeUndefined();
    expect(mMaAn.schichtmodelle[0].version).toBeUndefined();
    const getBrAn = await api(srvAn.basis, "/api/bestand", { token: konten.betriebsrat.token });
    expect(getBrAn.status, getBrAn.text).toBe(200);
    expect(getBrAn.text).not.toContain("Spaetmodell");
    expect(getBrAn.text).not.toContain("schichtmodellZuordnungen");

    // Deterministische Planwirkung (Ruhezeit): d-sp (14–22 Uhr) am D_P6 -> d-fr (07–15 Uhr) am D_P6_FOLGE = 9 h Ruhezeit -> 403
    const ruheAn = await ladeUndPut(srvAn, konten.leitung.token, (m) => {
      m.abweichungen[`p-p6|${D_P6_FOLGE}`] = "d-fr";
    });
    expect(ruheAn.put.status, ruheAn.put.text).toBe(403);
    expect(ruheAn.put.text).toMatch(/ruhezeit|Ruhezeit/i);

    // Fail-closed Rollen-Guard: weder Mitarbeiter noch Schichtleitung dürfen Schichtmodelle oder Zuordnungen verändern
    // (schichtzuordnungZusammen verwirft Änderungen ohne Recht still, gespeicherter Stand bleibt unverändert — kein 403, vgl. schichtzuordnung.mjs:322)
    const maVersuch = await ladeUndPut(srvAn, konten.ma.token, (m) => {
      m.schichtmodelle = [{ id: "sm-evil", name: "Evil", tage: ["d-vw"] }];
      const p = m.personen.find((x) => x.id === "p-p6");
      p.schichtmodellZuordnungen = [];
    });
    expect([200, 403]).toContain(maVersuch.put.status);
    const pruefNachMa = await api(srvAn.basis, "/api/bestand", { token: konten.leitung.token });
    const mAfterMa = pruefNachMa.data.bestand.mandanten.find((x) => x.id === MANDANT_ID);
    expect(mAfterMa.schichtmodelle.map((x) => x.id)).toEqual(["sm-spaet"]);
    expect(mAfterMa.personen.find((x) => x.id === "p-p6").schichtmodellZuordnungen.find((z) => z.id === "z-p6-1").modellId).toBe("sm-spaet");

    const subVersuch = await ladeUndPut(srvAn, konten.subplaner.token, (m) => {
      m.schichtmodelle = [{ id: "sm-evil", name: "Evil", tage: ["d-vw"] }];
      const p = m.personen.find((x) => x.id === "p-p6");
      p.schichtmodellZuordnungen = [];
    });
    expect([200, 403]).toContain(subVersuch.put.status);
    const pruefNachSub = await api(srvAn.basis, "/api/bestand", { token: konten.leitung.token });
    const mSub = pruefNachSub.data.bestand.mandanten.find((x) => x.id === MANDANT_ID);
    expect(mSub.schichtmodelle.map((x) => x.id)).toEqual(["sm-spaet"]);
    expect(mSub.personen.find((x) => x.id === "p-p6").schichtmodellZuordnungen.find((z) => z.id === "z-p6-1").modellId).toBe("sm-spaet");

    // Zweite server.mjs-Instanz (P6=AUS): gleiche Daten, aber keine Wirkung -> kein schichtmodellWirkung, kein schichtfolgeServer, d-fr erlaubt (15 h Ruhezeit nach d-vw)
    const getLeitAus = await api(srvAus.basis, "/api/bestand", { token: srvAus.konten.leitung.token });
    expect(getLeitAus.status).toBe(200);
    expect(getLeitAus.data.schichtmodellWirkung).toBeUndefined();

    const getMaAus = await api(srvAus.basis, "/api/bestand", { token: srvAus.konten.ma.token });
    expect(getMaAus.status).toBe(200);
    expect(getMaAus.data.schichtfolgeServer).toBeUndefined();
    expect(getMaAus.data.sollServer).toBeUndefined();

    const ruheAus = await ladeUndPut(srvAus, srvAus.konten.leitung.token, (m) => {
      m.abweichungen[`p-p6|${D_P6_FOLGE}`] = "d-fr";
    });
    expect(ruheAus.put.status, ruheAus.put.text).toBe(200);
  }, 60000);

  it("3. 12.04 Schichtzyklus-Import & Planmuster-Analyse (T11): Roundtrip, Rollen-403 & Fail-Closed", async () => {
    const { konten } = srvAn;

    const uploadCsv = (token, art, csv, dateiname = "daten.csv") =>
      api(srvAn.basis, `/api/import/upload?art=${art}`, {
        methode: "POST",
        token,
        rawBody: Buffer.from(csv, "utf8"),
        headers: {
          "content-type": "application/octet-stream",
          "x-dateiname": encodeURIComponent(dateiname),
        },
      });

    // Unangemeldet 401, Rollen ohne Importrecht 403, unbekannte Art 400, falsches Content-Type 415
    const zyklusCsv = [
      "Modell;Tag;Dienst",
      "ImportZyklus;1;V",
      "ImportZyklus;2;V",
      "ImportZyklus;3;-",
      "ImportZyklus;4;-",
      "ImportZyklus;5;F",
      "ImportZyklus;6;-",
      "ImportZyklus;7;-",
    ].join("\n");

    expect((await uploadCsv(null, "schichtzyklus", zyklusCsv)).status).toBe(401);
    expect((await uploadCsv(konten.ma.token, "schichtzyklus", zyklusCsv)).status).toBe(403);
    expect((await uploadCsv(konten.subplaner.token, "schichtzyklus", zyklusCsv)).status).toBe(403);
    expect((await uploadCsv(konten.betriebsrat.token, "schichtzyklus", zyklusCsv)).status).toBe(403);
    expect((await uploadCsv(konten.leitung.token, "unbekannt", zyklusCsv)).status).toBe(400);
    expect((await api(srvAn.basis, "/api/import/upload?art=schichtzyklus", {
      methode: "POST",
      token: konten.leitung.token,
      body: { roh: zyklusCsv },
    })).status).toBe(415);

    // Echter Roundtrip: Schichtzyklus upload -> analyse -> vorschau (ohne/mit Zeitraum) -> falsche Bestätigung 409 -> uebernahme 200 -> Replay 409
    const up = await uploadCsv(konten.leitung.token, "schichtzyklus", zyklusCsv, "zyklus.csv");
    expect(up.status, up.text).toBe(201);
    const vid = up.data.vorgang;

    const ana = await api(srvAn.basis, "/api/import/analyse", { methode: "POST", token: konten.leitung.token, body: { vorgang: vid } });
    expect(ana.status, ana.text).toBe(200);
    expect(ana.data.unterstuetzt).toBe(true);
    expect(ana.data.nurVorschau).toBe(true);
    expect(ana.text).not.toContain("ImportZyklus");

    const vorOhne = await api(srvAn.basis, "/api/import/vorschau", { methode: "POST", token: konten.leitung.token, body: { vorgang: vid } });
    expect(vorOhne.status, vorOhne.text).toBe(200);
    expect(vorOhne.data.bereit).toBe(false);

    // Fehlerhafter Zeitraum (bis < von) -> fail-closed 422
    const vorBad = await api(srvAn.basis, "/api/import/vorschau", {
      methode: "POST",
      token: konten.leitung.token,
      body: { vorgang: vid, von: D_IMPORT_BIS, bis: D_IMPORT_VON },
    });
    expect(vorBad.status, vorBad.text).toBe(422);
    expect(vorBad.data.code).toBe("ZEITRAUM_UNGUELTIG");

    // Mit Zeitraum und Warnbefund (z. B. sonntagsfrei): Vorgabe "klaeren" (fail-closed), erst ausdrückliche Wahl schaltet Übernahme frei
    const vorKlaeren = await api(srvAn.basis, "/api/import/vorschau", {
      methode: "POST",
      token: konten.leitung.token,
      body: { vorgang: vid, von: D_IMPORT_VON, bis: D_IMPORT_BIS },
    });
    expect(vorKlaeren.status, vorKlaeren.text).toBe(200);
    if (vorKlaeren.data.vorschau.pruefung.modelle[0].vorgabe === "klaeren") {
      expect(vorKlaeren.data.bereit).toBe(false);
    }

    const vor = await api(srvAn.basis, "/api/import/vorschau", {
      methode: "POST",
      token: konten.leitung.token,
      body: { vorgang: vid, von: D_IMPORT_VON, bis: D_IMPORT_BIS, modelle: { "1": "uebernehmen" } },
    });
    expect(vor.status, vor.text).toBe(200);
    expect(vor.data.bereit, vor.text).toBe(true);
    expect(typeof vor.data.bestaetigung).toBe("string");

    const falschBest = await api(srvAn.basis, "/api/import/uebernahme", {
      methode: "POST",
      token: konten.leitung.token,
      body: { vorgang: vid, bestaetigung: "0000000000000000" },
    });
    expect(falschBest.status).toBe(409);
    expect(falschBest.data.code).toBe("VORSCHAU_VERALTET");

    const ueb = await api(srvAn.basis, "/api/import/uebernahme", {
      methode: "POST",
      token: konten.leitung.token,
      body: { vorgang: vid, bestaetigung: vor.data.bestaetigung },
    });
    expect(ueb.status, ueb.text).toBe(200);
    expect(ueb.data.ok).toBe(true);
    expect(ueb.data.zaehler.modelleNeu).toBe(1);

    const replay = await api(srvAn.basis, "/api/import/uebernahme", {
      methode: "POST",
      token: konten.leitung.token,
      body: { vorgang: vid, bestaetigung: vor.data.bestaetigung },
    });
    expect(replay.status).toBe(409);
    expect(replay.data.code).toBe("BEREITS_UEBERNOMMEN");

    const nachImport = await api(srvAn.basis, "/api/bestand", { token: konten.leitung.token });
    const importiert = nachImport.data.bestand.mandanten.find((x) => x.id === MANDANT_ID).schichtmodelle;
    expect(importiert.some((m) => m.name === "ImportZyklus" && m.tage.length === 7)).toBe(true);

    // Fehlerhafte Schichtzyklus-Datei (Tag-Lücke 1 & 3) -> pruefbar: 0, kein Übernehmen, anschließend verwerfen
    const kaputtCsv = "Modell;Tag;Dienst\nLuecke;1;B\nLuecke;3;B\n";
    const upKap = await uploadCsv(konten.leitung.token, "schichtzyklus", kaputtCsv, "kaputt.csv");
    expect(upKap.status).toBe(201);
    const anaKap = await api(srvAn.basis, "/api/import/analyse", { methode: "POST", token: konten.leitung.token, body: { vorgang: upKap.data.vorgang } });
    expect(anaKap.status).toBe(200);
    expect(anaKap.data.zaehler.pruefbar).toBe(0);
    const verw = await api(srvAn.basis, "/api/import/verwerfen", { methode: "POST", token: konten.leitung.token, body: { vorgang: upKap.data.vorgang } });
    expect(verw.status).toBe(200);
    expect((await api(srvAn.basis, "/api/import/analyse", { methode: "POST", token: konten.leitung.token, body: { vorgang: upKap.data.vorgang } })).status).toBe(404);

    // Planmuster-Analyse (IMP-7, art=planhistorie): 21 Vergangenheitstage (exakter 7-Tage-Zyklus) + 1 Zukunftstag + unbekanntes Kürzel
    const muster = ["B", "B", "V", "V", "-", "-", "-"];
    const zeilen = ["Personalnummer;Datum;Dienst"];
    for (let i = 21; i >= 1; i--) {
      zeilen.push(`PNR-300;${addDays(STICHTAG, -i)};${muster[(21 - i) % 7]}`);
    }
    zeilen.push(`PNR-300;${addDays(STICHTAG, 2)};B`);
    zeilen.push(`PNR-999;${addDays(STICHTAG, -3)};GEHEIMDIENST`);

    const upPm = await uploadCsv(konten.leitung.token, "planhistorie", zeilen.join("\n"), "historie.csv");
    expect(upPm.status, upPm.text).toBe(201);
    const anaPm = await api(srvAn.basis, "/api/import/analyse", { methode: "POST", token: konten.leitung.token, body: { vorgang: upPm.data.vorgang } });
    expect(anaPm.status, anaPm.text).toBe(200);
    expect(anaPm.data.nurAnalyse).toBe(true);
    expect(anaPm.data.zaehler.mitMuster).toBe(1);
    expect(anaPm.data.zaehler.zukunft).toBe(1);
    expect(anaPm.data.zaehler.dienstUnbekannt).toBe(1);
    expect(anaPm.data.unbekannteDienste).toBe(1);
    expect(anaPm.data.gruppen[0].laenge).toBe(7);
    expect(anaPm.text).not.toContain("GEHEIMDIENST");
    expect(anaPm.text).not.toContain("PNR-300");
    expect(anaPm.text).not.toContain("PNR-999");

    const vorPm = await api(srvAn.basis, "/api/import/vorschau", { methode: "POST", token: konten.leitung.token, body: { vorgang: upPm.data.vorgang } });
    expect(vorPm.status, vorPm.text).toBe(200);
    expect(vorPm.data.bereit).toBe(false);

    const vorPmBad = await api(srvAn.basis, "/api/import/vorschau", {
      methode: "POST",
      token: konten.leitung.token,
      body: { vorgang: upPm.data.vorgang, von: D_IMPORT_BIS, bis: D_IMPORT_VON },
    });
    expect(vorPmBad.status).toBe(422);
    expect(vorPmBad.data.code).toBe("ZEITRAUM_UNGUELTIG");

    const uebPm = await api(srvAn.basis, "/api/import/uebernahme", {
      methode: "POST",
      token: konten.leitung.token,
      body: { vorgang: upPm.data.vorgang },
    });
    expect(uebPm.status).toBe(422);
    expect(uebPm.data.code).toBe("NUR_ANALYSE");

    // Deterministische Schichtmodell-Analyse (F8): Leitung 200 deterministisch, Planer/MA 403, ungültiger Stichtag 400, Notschalter 404
    const f8A = await api(srvAn.basis, "/api/schichtmodell-analyse", { methode: "POST", token: konten.leitung.token, body: { stichtag: STICHTAG } });
    const f8B = await api(srvAn.basis, "/api/schichtmodell-analyse", { methode: "POST", token: konten.leitung.token, body: { stichtag: STICHTAG } });
    expect(f8A.status, f8A.text).toBe(200);
    expect(f8A.text).toBe(f8B.text);
    expect(f8A.data.ok).toBe(true);
    expect((await api(srvAn.basis, "/api/schichtmodell-analyse", { methode: "POST", token: konten.planer.token, body: { stichtag: STICHTAG } })).status).toBe(403);
    expect((await api(srvAn.basis, "/api/schichtmodell-analyse", { methode: "POST", token: konten.ma.token, body: { stichtag: STICHTAG } })).status).toBe(403);
    expect((await api(srvAn.basis, "/api/schichtmodell-analyse", { methode: "POST", token: konten.leitung.token, body: { stichtag: "2026-02-30" } })).status).toBe(400);
    expect((await api(srvAus.basis, "/api/schichtmodell-analyse", { methode: "POST", token: srvAus.konten.leitung.token, body: { stichtag: STICHTAG } })).status).toBe(404);
  }, 60000);

  it("4. 21.03 Ausfall-Vorschlag (F3): deterministisches Ranking, Auth-/Rollen-/Betriebssteuerungs-Fail-Closed & 0 PII-/Diagnose-Leak", async () => {
    const { konten } = srvAn;

    // Status-Endpunkt: Leitung & Planer true; übrige Rollen 403; unangemeldet 401
    expect((await api(srvAn.basis, "/api/ausfallvorschlag/status")).status).toBe(401);
    expect((await api(srvAn.basis, "/api/ausfallvorschlag/status", { token: konten.ma.token })).status).toBe(403);
    expect((await api(srvAn.basis, "/api/ausfallvorschlag/status", { token: konten.subplaner.token })).status).toBe(403);
    expect((await api(srvAn.basis, "/api/ausfallvorschlag/status", { token: konten.betriebsrat.token })).status).toBe(403);
    expect((await api(srvAn.basis, "/api/ausfallvorschlag/status", { token: konten.betreiber.token })).status).toBe(403);
    expect((await api(srvAn.basis, "/api/ausfallvorschlag/status", { token: konten.leitung.token })).data).toEqual({ verfuegbar: true });
    expect((await api(srvAn.basis, "/api/ausfallvorschlag/status", { token: konten.planer.token })).data).toEqual({ verfuegbar: true });

    // POST-Fail-Closed: Methode, Auth, Rollen, ungültige Rumpfformen
    expect((await api(srvAn.basis, "/api/ausfallvorschlag", { methode: "GET", token: konten.leitung.token })).status).toBe(405);
    expect((await api(srvAn.basis, "/api/ausfallvorschlag", { methode: "POST", body: { ausfaelle: [{ personId: "p-ausfall", von: D_F3 }] } })).status).toBe(401);
    expect((await api(srvAn.basis, "/api/ausfallvorschlag", { methode: "POST", token: konten.ma.token, body: { ausfaelle: [{ personId: "p-ausfall", von: D_F3 }] } })).status).toBe(403);
    expect((await api(srvAn.basis, "/api/ausfallvorschlag", { methode: "POST", token: konten.subplaner.token, body: { ausfaelle: [{ personId: "p-ausfall", von: D_F3 }] } })).status).toBe(403);
    expect((await api(srvAn.basis, "/api/ausfallvorschlag", { methode: "POST", token: konten.betriebsrat.token, body: { ausfaelle: [{ personId: "p-ausfall", von: D_F3 }] } })).status).toBe(403);
    expect((await api(srvAn.basis, "/api/ausfallvorschlag", { methode: "POST", token: konten.leitung.token, body: { ausfaelle: [] } })).status).toBe(400);
    expect((await api(srvAn.basis, "/api/ausfallvorschlag", { methode: "POST", token: konten.leitung.token, body: { ausfaelle: [{ personId: "p-ausfall", von: D_F3 }], rolle: "leitung" } })).status).toBe(400);
    expect((await api(srvAn.basis, "/api/ausfallvorschlag", { methode: "POST", token: konten.leitung.token, body: { ausfaelle: [{ personId: "p-ausfall", von: D_F3, bis: D_F3_VOR }] } })).status).toBe(400);

    // Deterministisches Ranking (zwei identische Aufrufe müssen byte-identisch sein)
    const anfrage = { ausfaelle: [{ personId: "p-ausfall", von: D_F3 }] };
    const r1 = await api(srvAn.basis, "/api/ausfallvorschlag", { methode: "POST", token: konten.leitung.token, body: anfrage });
    const r2 = await api(srvAn.basis, "/api/ausfallvorschlag", { methode: "POST", token: konten.planer.token, body: anfrage });
    expect(r1.status, r1.text).toBe(200);
    expect(r2.status, r2.text).toBe(200);
    expect(r1.text).toBe(r2.text);
    expect(r1.data.funktion).toBe("F3");
    expect(r1.data.quelle).toBe("berechnet");
    expect(r1.data.zusammenfassung.verfuegbar).toBe(false);

    const erg = r1.data.ergebnisse[0];
    expect(erg.status).toBe("ok");
    expect(erg.dienst.id).toBe("d-bew");
    const direktIds = erg.direkt.map((c) => c.personId);
    const naheIds = erg.nahe.map((c) => c.personId);
    expect(direktIds).toContain("p-k-frei");
    expect(direktIds).toContain("p-k-zwei");
    expect(direktIds).not.toContain("p-ausfall");
    expect(direktIds).not.toContain("p-k-ruhe");
    expect(direktIds).not.toContain("p-k-krank");
    expect(direktIds).not.toContain("p-k-offen");
    expect(direktIds).not.toContain("p-ohne34a");
    expect(naheIds).toContain("p-k-ruhe");
    const ruheEintrag = erg.nahe.find((c) => c.personId === "p-k-ruhe");
    expect(typeof ruheEintrag.hinderung).toBe("string");
    expect(typeof ruheEintrag.ruheIstMin).toBe("number");

    // 0 PII-/Diagnose-/Fall-Leak
    for (const geheim of [
      "GEHEIMGRUND_ABW",
      "DIAGNOSE_J11_SECRET",
      "NOTIZ_MAGENDARM_SECRET",
      "Magen-Darm",
      "eingegangen",
      "krank",
      "ab-f3",
      "km-f3",
      "Krankabw",
      "Offenmeldung",
    ]) {
      expect(r1.text).not.toContain(geheim);
    }

    // Betriebssteuerungs-Fail-Closed (CENTRIC_KI_NOTSCHALTER auf srvAus): status false, POST 404
    const statusAus = await api(srvAus.basis, "/api/ausfallvorschlag/status", { token: srvAus.konten.leitung.token });
    expect(statusAus.status).toBe(200);
    expect(statusAus.data).toEqual({ verfuegbar: false });
    const postAus = await api(srvAus.basis, "/api/ausfallvorschlag", { methode: "POST", token: srvAus.konten.leitung.token, body: anfrage });
    expect(postAus.status).toBe(404);
  }, 60000);
});
