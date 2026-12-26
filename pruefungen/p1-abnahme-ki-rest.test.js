// zeit-ok: Echte server.mjs-Prozesse (NODE_ENV=production) mit realer Uhr (Server-Start-Polling, HTTP-Sitzungen, Tarif-/Stichtagsprüfung)
/* ==========================================================================
   W-OP-76 — Zero-Mock-Echtserver-Integrationssuite für die restlichen
   11 deterministischen Intelligence-Funktionen (kein LLM, keine Secrets/Kundendaten):
     1.  54-F1   Plan-Erklärer (GET /api/erklaerer/status, POST /api/erklaerer art=zelle)
     2.  54-F2   Regel-/Verstoß-Erklärer (POST /api/erklaerer art=befund)
     3.  54-F4   Leitungsbriefing/Wochenbriefing (POST /api/leitstand-hinweise art=briefing)
     4.  54-F5   Nachrichten-Werkstatt (GET /api/nachrichtenwerkstatt/status, POST /api/nachrichtenwerkstatt)
     5.  54-F6   Fragen an Daten (GET /api/fragendaten/status, POST /api/fragendaten)
     6.  54-F9   Hilfe-Assistent Modus „suche“ (GET /api/hilfe/status, POST /api/hilfe/frage)
     7.  54-F10  Personalansatz-Analyse (GET /api/bestand sichtPersonalansatz + personalansatz.mjs + personalansatz-fakten.mjs)
     8.  54-F11  Frühwarnungen (POST /api/leitstand-hinweise art=fruehwarnungen)
     9.  54-F14  Was-wäre-wenn (szenarioParameter / szenarioVergleich + personalansatz-fakten.mjs + Personalansatz UI)
     10. 54-F15  Änderungsübersicht (GET /api/planaenderungen/status, POST /api/planaenderungen, POST /api/planaenderungen/gesehen)
     11. 54-F18  Plan-Gutachten (GET /api/gutachten/status, POST /api/gutachten)

   Startet 3 isolierte `node server.mjs`-Prozesse mit `NODE_ENV=production`
   gegen Wegwerf-Ablagen und synthetische Schlüssel.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { zufallscode } from "../werkzeug/qa-abnahme/seed-qa.mjs";
import { VERSION as BESTAND_VERSION } from "../server/lib/leerbetrieb.mjs";
import { betriebstag } from "../server/lib/betriebszeit.mjs";
import { addDays } from "../src/regelwerk.js";
import { PREISVERSION_2027 } from "../server/lib/preise.mjs";
import { FREISCHALTUNG_GESPERRT } from "../server/lib/intelligence/positivliste.mjs";
import { KI_GESPERRT } from "../server/lib/ki-steuerung.mjs";
import { KI_PORT_AUS } from "../server/lib/import/ki-schnittstelle.mjs";
import { hilfeGateway } from "../server/lib/intelligence/hilfe/gateway.mjs";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { ERKLAERER_TEXT } from "../server/lib/intelligence/funktionen/erklaerer.mjs";
import { GUTACHTEN_HINWEIS } from "../server/lib/intelligence/funktionen/gutachten.mjs";
import { F15_ZUSAMMENFASSUNG_TEXT } from "../server/lib/intelligence/funktionen/aenderungsuebersicht.mjs";
import { F5_TEXT_NICHT_VERFUEGBAR } from "../server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs";
import { F6_TEXT_NICHT_VERFUEGBAR } from "../server/lib/intelligence/funktionen/fragen-an-daten.mjs";
import { personalansatz, szenarioParameter, szenarioVergleich } from "../server/lib/personalansatz.mjs";
import { personalansatzFaktenquelle, personalansatzGegenrechnung } from "../server/lib/intelligence/funktionen/personalansatz-fakten.mjs";
import { deepFreeze } from "../server/lib/intelligence/felder.mjs";
import { Personalansatz, HINWEIS_PERSONALANSATZ, HINWEIS_SZENARIO } from "../src/ansichten/personalansatz.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RAUM_A = "qa-wop76-a";
const MANDANT_A = "m-wop76-a";
const MANDANT_B = "m-wop76-b";
const MANDANT_C = "m-wop76-c";
const STICHTAG = betriebstag(new Date());
const AM = `${STICHTAG}T06:00:00.000Z`;
const MONAT_AKT = STICHTAG.slice(0, 7);
const MONAT_FOLGE = addDays(`${MONAT_AKT}-01`, 32).slice(0, 7);
const MONAT_FOLGE2 = addDays(`${MONAT_FOLGE}-01`, 32).slice(0, 7);
const MONAT_ENTWURF = addDays(`${MONAT_AKT}-01`, 125).slice(0, 7);

const D_PUB = addDays(STICHTAG, 2);
const D_RUHE = addDays(STICHTAG, 3);
const D_UNTER = addDays(STICHTAG, 4);
const D_ABW = addDays(STICHTAG, 5);
const D_ABLAUF = addDays(STICHTAG, 4);
const D_ENTWURF = `${MONAT_ENTWURF}-10`;
const MONAT_RUHE = D_RUHE.slice(0, 7);
const MONAT_RUHE_ENDE = addDays(`${addDays(`${MONAT_RUHE}-01`, 32).slice(0, 7)}-01`, -1);
const deDatum = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

const GEHEIM_DIAGNOSE = "GeheimdiagnoseXYZ";
const KI_AN_REST = {
  betrieb: { an: true, am: AM },
  betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
  funktionen: {
    F1: { an: true, am: AM },
    F2: { an: true, am: AM },
    F5: { an: true, am: AM },
    F6: { an: true, am: AM },
    F15: { an: true, am: AM },
    F18: { an: true, am: AM },
  },
};

const INTEL_AKTIV = {
  intelligence: {
    tarif: "assist",
    ab: "2020-01",
    zustimmung: { von: "Synthetische Leitung", datum: "2020-01-01" },
  },
};

const LEITSTAND_ENV_ALLE = [
  "CENTRIC_LEITSTAND_HINWEISE",
  "CENTRIC_HILFE_ASSISTENT",
  "CENTRIC_KI_NOTSCHALTER",
  "CENTRIC_KI_BR_PAUSE",
  "CENTRIC_GUTACHTEN_AN",
];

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
  return `10.76.${Math.floor(n / 250) % 250}.${(n % 250) + 1}`;
};

async function api(basis, pfad, { methode = "GET", token = null, body = undefined, origin = basis } = {}) {
  const headers = {
    "x-forwarded-for": naechsteIp(),
    ...(origin !== null ? { origin } : {}),
    ...(body !== undefined ? { "content-type": "application/json" } : {}),
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
  const res = await fetch(`${basis}${pfad}`, {
    method: methode,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  /** @type {any} */
  let data = {};
  try { data = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, ok: res.ok, headers: res.headers, text, data };
}

async function anmelden(basis, code) {
  const r = await api(basis, "/api/anmelden", { methode: "POST", body: { zugangscode: code } });
  if (!r.ok || !r.data.token) throw new Error(`Anmeldung fehlgeschlagen: HTTP ${r.status} ${r.text}`);
  return r.data.token;
}

async function bestandLaden(basis, token, mandantId) {
  const r = await api(basis, "/api/bestand", { token });
  expect(r.status, r.text).toBe(200);
  const mandant = r.data.bestand.mandanten.find((m) => m.id === mandantId);
  expect(mandant).toBeTruthy();
  return { bestand: r.data.bestand, etag: r.data.etag, mandant };
}

async function bestandSpeichern(basis, token, bestand, etag) {
  return api(basis, "/api/bestand", {
    methode: "PUT",
    token,
    body: { bestand, etag, durch: "W-OP-76" },
  });
}

function mitMandant(bestand, mandantId, mutator) {
  const kopie = structuredClone(bestand);
  const idx = kopie.mandanten.findIndex((m) => m.id === mandantId);
  kopie.mandanten[idx] = mutator(kopie.mandanten[idx]);
  return kopie;
}

const person = (id, vorname, nachname, extra = {}) => ({
  id,
  vorname,
  nachname,
  rolle: "mitarbeiter",
  bereich: "e-main",
  status: "aktiv",
  eintritt: "2020-01-01",
  wochenstunden: 38,
  imSchichtdienst: false,
  qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e-main" }],
  ...extra,
});

function baueMandantA() {
  const personen = [
    person("p-lt", "Clara", "Leitung", { rolle: "leitung", bereich: "ALLE" }),
    person("p-pl", "Petra", "Planung", { rolle: "planer", bereich: "ALLE" }),
    person("p-sv", "Sven", "Aufsicht", { rolle: "subplaner", bereich: "e-main" }),
    person("p-br", "Bernd", "Ratgeber", { rolle: "betriebsrat", bereich: "ALLE" }),
    person("p-ku", "Klara", "Gastrolle", { rolle: "kunde", bereich: "ALLE" }),
    // 5 aktive Schichtkräfte in e-main (>= KLEINGRUPPE_K = 5)
    person("p-ma1", "Mira", "Eins", { imSchichtdienst: true, personalnummer: "300001" }),
    person("p-ma2", "Anton", "Zwei", { imSchichtdienst: true, personalnummer: "300002" }),
    person("p-ma3", "Nora", "Drei", { imSchichtdienst: true, personalnummer: "300003" }),
    person("p-ma4", "Cesar", "Vier", {
      imSchichtdienst: true,
      personalnummer: "300004",
      qualifikationen: ["q-pflicht"],
      qualNachweise: [{ qualId: "q-pflicht", ablauf: D_ABLAUF }],
    }),
    person("p-ma5", "Dora", "Fuenf", { imSchichtdienst: true, personalnummer: "300005" }),
  ];

  const abweichungen = {
    [`p-ma1|${D_PUB}`]: "F",
    [`p-ma2|${D_PUB}`]: "N",
    [`p-ma4|${D_PUB}`]: "F",
    [`p-ma5|${D_PUB}`]: "S",
    // Ruhezeitverstoß: N auf D_PUB -> F auf D_RUHE (0h Pause < 11h)
    [`p-ma2|${D_RUHE}`]: "F",
    [`p-ma1|${D_RUHE}`]: "S",
    [`p-ma5|${D_RUHE}`]: "N",
    // Unterdeckung auf D_UNTER: F hat nur 1 von 2 Sollstellen
    [`p-ma4|${D_UNTER}`]: "F",
  };

  return {
    id: MANDANT_A,
    name: "Synthetisches Haus Alpha",
    tarif: "enterprise",
    preisversion: PREISVERSION_2027,
    branche: "pflege",
    bundesland: "HB",
    status: "aktiv",
    aktiv: true,
    anker: addDays(STICHTAG, -7),
    zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
    standorte: [{ id: "st-1", name: "Nord" }],
    einheiten: [{ id: "e-main", name: "Station Nord", standortId: "st-1", versatz: 0, aktiv: true }],
    qualifikationen: [{ id: "q-pflicht", kurz: "QP", name: "Pflichtschulung", gueltigMonate: 12 }],
    dienstarten: [
      { id: "F", kurz: "F", name: "Frühdienst", start: "06:00", ende: "14:00", pause: 30, aktiv: true, mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } },
      { id: "S", kurz: "S", name: "Spätdienst", start: "14:00", ende: "22:00", pause: 30, aktiv: true, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "N", kurz: "N", name: "Nachtdienst", start: "22:00", ende: "06:00", pause: 30, aktiv: true, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    ],
    personen,
    vorgaben: [],
    abweichungen,
    abwesenheiten: [
      { id: "abw-geheim", personId: "p-ma3", art: "krank", von: D_ABW, bis: D_ABW, notiz: GEHEIM_DIAGNOSE },
    ],
    krankmeldungen: [
      { id: "km-rb5-1", personId: "p-ma3", von: D_PUB, bis: D_RUHE, status: "eingegangen", verlauf: [], notiz: GEHEIM_DIAGNOSE },
    ],
    anfragen: [
      { id: "aq-urlaub-1", personId: "p-ma1", typ: "urlaub", status: "offen", von: addDays(STICHTAG, 12), bis: addDays(STICHTAG, 13) },
    ],
    freigaben: {
      [MONAT_AKT]: true,
      [MONAT_FOLGE]: true,
      [MONAT_FOLGE2]: true,
    },
    nachrichten: [],
    aenderungen: [],
    protokoll: [],
    erfassung: {},
    einstellungen: {
      zeitzone: "Europe/Berlin",
      wochenbeginn: "montag",
      ruhezeit: 11,
      maxFolge: 6,
      planFreigabePflicht: true,
      kiSteuerung: structuredClone(KI_AN_REST),
    },
    preisgestaltung: structuredClone(INTEL_AKTIV),
  };
}

function baueMandantB() {
  const bPerson = (id, vn, nn, extra = {}) => person(id, vn, nn, {
    bereich: "e-b1",
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e-b1" }],
    ...extra,
  });
  return {
    id: MANDANT_B,
    name: "Synthetisches Haus Beta",
    tarif: "enterprise",
    preisversion: PREISVERSION_2027,
    branche: "pflege",
    bundesland: "HE",
    status: "aktiv",
    aktiv: true,
    anker: addDays(STICHTAG, -7),
    zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
    standorte: [{ id: "st-b1", name: "Beta-Nord" }],
    einheiten: [{ id: "e-b1", name: "Beta-Station", standortId: "st-b1", versatz: 0, aktiv: true }],
    qualifikationen: [],
    dienstarten: [
      { id: "BF", kurz: "BF", name: "Betafrüh", start: "07:00", ende: "15:00", pause: 30, aktiv: true, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "BN", kurz: "BN", name: "Betanacht", start: "22:00", ende: "06:00", pause: 30, aktiv: true, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    ],
    // 3 aktive Schichtkräfte (< KLEINGRUPPE_K = 5) -> F10/F14 unterdrückt Stunden!
    personen: [
      bPerson("p-b-lt", "Bina", "BetaLeit", { rolle: "leitung", bereich: "ALLE" }),
      bPerson("p-b-pl", "Bodo", "BetaPlan", { rolle: "planer", bereich: "ALLE" }),
      bPerson("p-b-br", "Bruno", "BetaRat", { rolle: "betriebsrat", bereich: "ALLE" }),
      bPerson("p-b-ma1", "Beate", "BetaEins", { imSchichtdienst: true, personalnummer: "400001" }),
      bPerson("p-b-ma2", "Boris", "BetaZwei", { imSchichtdienst: true, personalnummer: "400002" }),
      bPerson("p-b-ma3", "Bianca", "BetaDrei", { imSchichtdienst: true, personalnummer: "400003" }),
    ],
    vorgaben: [],
    abweichungen: {
      [`p-b-ma1|${D_PUB}`]: "BF",
      [`p-b-ma2|${D_PUB}`]: "BN",
      [`p-b-ma2|${D_RUHE}`]: "BF",
    },
    abwesenheiten: [],
    krankmeldungen: [],
    anfragen: [],
    freigaben: {
      [MONAT_AKT]: true,
      [MONAT_FOLGE]: true,
      [MONAT_FOLGE2]: true,
    },
    nachrichten: [],
    aenderungen: [],
    protokoll: [],
    erfassung: {},
    einstellungen: {
      zeitzone: "Europe/Berlin",
      wochenbeginn: "montag",
      ruhezeit: 11,
      maxFolge: 6,
      planFreigabePflicht: true,
      kiSteuerung: structuredClone(KI_AN_REST),
    },
    preisgestaltung: structuredClone(INTEL_AKTIV),
  };
}

function baueMandantC() {
  return {
    id: MANDANT_C,
    name: "Synthetisches Haus Gamma Basis",
    tarif: "basis",
    preisversion: PREISVERSION_2027,
    branche: "pflege",
    bundesland: "NW",
    status: "aktiv",
    aktiv: true,
    anker: addDays(STICHTAG, -7),
    zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
    standorte: [{ id: "st-c1", name: "Gamma-Nord" }],
    einheiten: [{ id: "e-c1", name: "Gamma-Station", standortId: "st-c1", versatz: 0, aktiv: true }],
    qualifikationen: [],
    dienstarten: [
      { id: "GF", kurz: "GF", name: "Gammafrüh", start: "06:00", ende: "14:00", pause: 30, aktiv: true, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    ],
    personen: [
      person("p-c-lt", "Gina", "GammaLeit", {
        rolle: "leitung",
        bereich: "ALLE",
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e-c1" }],
      }),
    ],
    vorgaben: [],
    abweichungen: {},
    abwesenheiten: [],
    krankmeldungen: [],
    anfragen: [],
    freigaben: { [MONAT_AKT]: true },
    nachrichten: [],
    aenderungen: [],
    protokoll: [],
    erfassung: {},
    einstellungen: {
      zeitzone: "Europe/Berlin",
      wochenbeginn: "montag",
      ruhezeit: 11,
      maxFolge: 6,
      planFreigabePflicht: true,
    },
  };
}

async function starteServer({ prefix, extraEnv = {} }) {
  const workDir = mkdtempSync(path.join(tmpdir(), prefix));
  const datenDir = path.join(workDir, "data");
  const zustandDir = path.join(workDir, "zustand");
  const statikDir = path.join(workDir, "statik");
  mkdirSync(datenDir, { recursive: true, mode: 0o700 });
  mkdirSync(zustandDir, { recursive: true, mode: 0o700 });
  mkdirSync(statikDir, { recursive: true, mode: 0o700 });
  writeFileSync(path.join(statikDir, "index.html"), "<!doctype html><title>wop76</title>", "utf8");

  const pfeffer = randomBytes(32).toString("base64");
  const admin = randomBytes(24).toString("hex");
  const mandantA = baueMandantA();
  const mandantB = baueMandantB();
  const mandantC = baueMandantC();
  const codes = {};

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
    await bestandSchreiben(
      store,
      RAUM_A,
      { version: BESTAND_VERSION, mandanten: [mandantA, mandantB, mandantC] },
      { durch: "W-OP-76 Seed" },
    );

    const seedKonten = [
      ["lt", "leitung", "p-lt", 0, MANDANT_A],
      ["pl", "planer", "p-pl", 0, MANDANT_A],
      ["sv", "subplaner", "p-sv", 0, MANDANT_A],
      ["br", "betriebsrat", "p-br", 0, MANDANT_A],
      ["ma", "mitarbeiter", "p-ma1", 0, MANDANT_A],
      ["ku", "kunde", "p-ku", 0, MANDANT_A],
      ["ltB", "leitung", "p-b-lt", 1, MANDANT_B],
      ["plB", "planer", "p-b-pl", 1, MANDANT_B],
      ["brB", "betriebsrat", "p-b-br", 1, MANDANT_B],
      ["maB", "mitarbeiter", "p-b-ma1", 1, MANDANT_B],
      ["ltC", "leitung", "p-c-lt", 2, MANDANT_C],
    ];
    for (const [key, rolle, pid, betrieb, mid] of seedKonten) {
      const code = zufallscode();
      codes[key] = code;
      await kontoSchreiben(store, ablageSchluessel(code), {
        name: `QA ${key}`,
        bestand: RAUM_A,
        rolle,
        person: pid,
        betrieb,
        mandantId: mid,
        demo: false,
        angelegt: AM,
      });
    }
  } finally {
    if (altD === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = altD;
    if (altA === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = altA;
    if (altP === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = altP;
    if (altZ === undefined) delete process.env.CENTRIC_ZUSTAND; else process.env.CENTRIC_ZUSTAND = altZ;
  }

  /** @type {import("node:child_process").ChildProcess | null} */
  let proc = null;
  let logs = [];
  let basis = "";

  const stoppen = async () => {
    if (!proc) return;
    const p = proc;
    proc = null;
    if (p.exitCode === null) {
      p.kill("SIGTERM");
      await new Promise((res) => {
        const t = setTimeout(() => {
          try { p.kill("SIGKILL"); } catch { /* bereits beendet */ }
          res(undefined);
        }, 4000);
        p.once("exit", () => { clearTimeout(t); res(undefined); });
      });
    }
  };

  for (let versuch = 1; versuch <= 5; versuch++) {
    const port = await freierPort();
    const url = `http://127.0.0.1:${port}`;
    const env = {
      ...process.env,
      NODE_ENV: "production",
      CENTRIC_LAUSCHADRESSE: "127.0.0.1",
      PORT: String(port),
      CENTRIC_STATIK: statikDir,
      CENTRIC_DATEN: datenDir,
      CENTRIC_ZUSTAND: zustandDir,
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_ADMIN: admin,
      CENTRIC_PFEFFER: pfeffer,
      CENTRIC_BASIS: url,
      CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1",
      CENTRIC_TESTRAUM_MAIL: "nein",
      CENTRIC_AUFRAEUMEN: "aus",
      CENTRIC_ZUSTELL_TAKT: "aus",
      CENTRIC_UEBERWACHUNG: "aus",
      ...extraEnv,
    };
    for (const k of LEITSTAND_ENV_ALLE) {
      delete env[k];
      if (Object.hasOwn(extraEnv, k)) env[k] = extraEnv[k];
    }

    logs = [];
    const child = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, env, stdio: ["ignore", "pipe", "pipe"] });
    proc = child;
    child.stdout.on("data", (d) => logs.push(String(d)));
    child.stderr.on("data", (d) => logs.push(String(d)));

    let gesund = false;
    for (let i = 0; i < 100 && !gesund; i++) {
      if (child.exitCode !== null) break;
      try { gesund = (await fetch(`${url}/gesund`)).ok; } catch { /* warten */ }
      if (!gesund) await warte(150);
    }
    if (gesund) {
      basis = url;
      break;
    }
    const logText = logs.join("");
    await stoppen();
    if (versuch < 5 && logText.includes("EADDRINUSE")) {
      await warte(100);
      continue;
    }
    throw new Error(`server.mjs startet nicht auf ${url}. Logs:\n${logText.slice(-1500)}`);
  }

  const tokens = {};
  for (const k of Object.keys(codes)) tokens[k] = await anmelden(basis, codes[k]);

  const aufraeumen = async () => {
    await stoppen();
    try { rmSync(workDir, { recursive: true, force: true }); } catch { /* bereits entfernt */ }
  };

  return { basis, tokens, mandantA, mandantB, mandantC, aufraeumen };
}

const gutachtenKern = (d) => ({ ...d, verbesserung: null });

describe("W-OP-76 Zero-Mock-Echtserver-Integration: 11 restliche deterministische KI-Funktionen", () => {
  /** @type {Awaited<ReturnType<typeof starteServer>>} */
  let srvA;
  /** @type {Awaited<ReturnType<typeof starteServer>>} */
  let srvB;
  /** @type {Awaited<ReturnType<typeof starteServer>>} */
  let srvC;

  beforeAll(async () => {
    // Sequenziell seeden/starten, da die Seed-Module `process.env.CENTRIC_DATEN`/`CENTRIC_PFEFFER` lesen.
    srvA = await starteServer({
      prefix: "centric-wop76-a-",
      extraEnv: {
        CENTRIC_LEITSTAND_HINWEISE: "true",
        CENTRIC_HILFE_ASSISTENT: "suche",
        CENTRIC_KI_BR_PAUSE: "an",
        CENTRIC_GUTACHTEN_AN: "an",
      },
    });
    srvB = await starteServer({
      prefix: "centric-wop76-b-",
      extraEnv: {
        CENTRIC_LEITSTAND_HINWEISE: "true",
        CENTRIC_HILFE_ASSISTENT: "suche",
        CENTRIC_KI_NOTSCHALTER: `${RAUM_A}/${MANDANT_A}`,
        CENTRIC_KI_BR_PAUSE: "aus",
        CENTRIC_GUTACHTEN_AN: "aus",
      },
    });
    srvC = await starteServer({
      prefix: "centric-wop76-c-",
      extraEnv: {
        CENTRIC_HILFE_ASSISTENT: "aus",
        CENTRIC_KI_NOTSCHALTER: "true",
        CENTRIC_GUTACHTEN_AN: "an",
      },
    });
  }, 90000);

  afterAll(async () => {
    await Promise.all([srvA?.aufraeumen(), srvB?.aufraeumen(), srvC?.aufraeumen()]);
  });

  it("0. Externe Sperren bleiben geschlossen (kein Gateway, Import-Port aus); F7A nur lokal/maskiert", () => {
    expect(FREISCHALTUNG_GESPERRT.F7A).toBeUndefined();
    expect(KI_GESPERRT.F7A).toBeUndefined();
    expect(KI_PORT_AUS).toBeTruthy();
    expect(hilfeGateway()).toBeNull();
  });

  it("1. 54-F1 (Plan-Erklärer) & 2. 54-F2 (Regel-/Verstoß-Erklärer): Auth, Rollen, Mandanten, Determinismus & Zero-Leak", async () => {
    const { basis, tokens, mandantA, mandantB } = srvA;
    const zelleBody = { art: "zelle", personId: "p-ma2", datum: D_RUHE };
    const abwBody = { art: "zelle", personId: "p-ma3", datum: D_ABW };

    const ruheA = mitTagesdatum(STICHTAG, () => pruefen(mandantA, `${MONAT_RUHE}-01`, MONAT_RUHE_ENDE))
      .find((b) => b.art === "ruhezeit" && b.datum === D_RUHE);
    const ruheB = mitTagesdatum(STICHTAG, () => pruefen(mandantB, `${MONAT_RUHE}-01`, MONAT_RUHE_ENDE))
      .find((b) => b.art === "ruhezeit" && b.datum === D_RUHE);
    expect(ruheA?.id).toBeTruthy();
    expect(ruheB?.id).toBeTruthy();
    const befundBody = { art: "befund", befundId: ruheA.id, datum: D_RUHE };

    // Auth (401)
    expect((await api(basis, "/api/erklaerer/status")).status).toBe(401);
    expect((await api(basis, "/api/erklaerer", { methode: "POST", body: zelleBody })).status).toBe(401);
    expect((await api(basis, "/api/erklaerer", { methode: "POST", body: befundBody })).status).toBe(401);

    // Rollenmatrix (200 für lt/pl; 403 für sv/br/ma/ku)
    for (const r of ["lt", "pl"]) {
      const st = await api(basis, "/api/erklaerer/status", { token: tokens[r] });
      expect(st.status, r).toBe(200);
      expect(st.data).toEqual({ verfuegbar: true, funktionen: ["F1", "F2"] });
    }
    for (const r of ["sv", "br", "ma", "ku"]) {
      expect((await api(basis, "/api/erklaerer/status", { token: tokens[r] })).status, `status ${r}`).toBe(403);
      expect((await api(basis, "/api/erklaerer", { methode: "POST", token: tokens[r], body: zelleBody })).status, `F1 ${r}`).toBe(403);
      expect((await api(basis, "/api/erklaerer", { methode: "POST", token: tokens[r], body: befundBody })).status, `F2 ${r}`).toBe(403);
    }

    // Strenge Rumpfvalidierung
    expect((await api(basis, "/api/erklaerer", { methode: "POST", token: tokens.lt, body: { ...zelleBody, mandantId: MANDANT_B } })).status).toBe(400);

    // 54-F1 Determinismus (2x identisch, lt === pl), kein Modell
    const f1Lt = await api(basis, "/api/erklaerer", { methode: "POST", token: tokens.lt, body: zelleBody });
    const f1Pl = await api(basis, "/api/erklaerer", { methode: "POST", token: tokens.pl, body: zelleBody });
    expect(f1Lt.status, f1Lt.text).toBe(200);
    expect(f1Lt.headers.get("cache-control")).toBe("no-store");
    expect(f1Lt.text).toBe(f1Pl.text);
    expect(f1Lt.data.funktion).toBe("F1");
    expect(f1Lt.data.quelle).toBe("berechnet");
    expect(f1Lt.data.zusammenfassung).toEqual({ verfuegbar: false, text: ERKLAERER_TEXT });
    expect(f1Lt.data.saetze.join(" ")).toContain("Frühdienst");
    expect(f1Lt.data.befunde.some((b) => b.art === "ruhezeit" && b.soll?.includes("11 Stunden"))).toBe(true);
    expect(f1Lt.text).not.toMatch(new RegExp(`${GEHEIM_DIAGNOSE}|eingegangen|krank`, "i"));

    // 54-F1 Abwesenheit ohne Grund-/Diagnose-Leak
    const f1Abw = await api(basis, "/api/erklaerer", { methode: "POST", token: tokens.lt, body: abwBody });
    expect(f1Abw.status, f1Abw.text).toBe(200);
    expect(f1Abw.data.saetze[0]).toContain("Abwesenheit");
    expect(f1Abw.text).not.toMatch(new RegExp(`${GEHEIM_DIAGNOSE}|krank|eingegangen`, "i"));

    // 54-F1 Mandantentrennung
    expect((await api(basis, "/api/erklaerer", {
      methode: "POST",
      token: tokens.lt,
      body: { art: "zelle", personId: "p-b-ma1", datum: D_PUB },
    })).status).toBe(404);

    // 54-F2 Determinismus (2x identisch, lt === pl), kein Modell
    const f2Lt = await api(basis, "/api/erklaerer", { methode: "POST", token: tokens.lt, body: befundBody });
    const f2Pl = await api(basis, "/api/erklaerer", { methode: "POST", token: tokens.pl, body: befundBody });
    expect(f2Lt.status, f2Lt.text).toBe(200);
    expect(f2Lt.headers.get("cache-control")).toBe("no-store");
    expect(f2Lt.text).toBe(f2Pl.text);
    expect(f2Lt.data.funktion).toBe("F2");
    expect(f2Lt.data.quelle).toBe("berechnet");
    expect(f2Lt.data.zusammenfassung).toEqual({ verfuegbar: false, text: ERKLAERER_TEXT });
    expect(f2Lt.data.befunde).toHaveLength(1);
    expect(f2Lt.data.befunde[0].art).toBe("ruhezeit");
    expect(f2Lt.data.befunde[0].soll).toContain("11 Stunden");
    expect(f2Lt.text).not.toMatch(new RegExp(`${GEHEIM_DIAGNOSE}|eingegangen|krank`, "i"));

    // 54-F2 Mandantentrennung: Befund aus m-b ist in m-a unbekannt
    expect((await api(basis, "/api/erklaerer", {
      methode: "POST",
      token: tokens.lt,
      body: { art: "befund", befundId: ruheB.id, datum: D_RUHE },
    })).status).toBe(404);
  }, 60000);

  it("3. 54-F4 (Leitungsbriefing) & 8. 54-F11 (Frühwarnungen): Auth, Rollen, Mandanten, Determinismus & Zero-Leak", async () => {
    const { basis, tokens } = srvA;

    // Auth (401)
    expect((await api(basis, "/api/leitstand-hinweise", { methode: "POST", body: { art: "briefing" } })).status).toBe(401);
    expect((await api(basis, "/api/leitstand-hinweise", { methode: "POST", body: { art: "fruehwarnungen" } })).status).toBe(401);

    // Rollenmatrix: F4 strikt leitung (auch planer 403); F11 leitung + planer
    for (const r of ["pl", "sv", "br", "ma", "ku"]) {
      expect((await api(basis, "/api/leitstand-hinweise", { methode: "POST", token: tokens[r], body: { art: "briefing" } })).status, `F4 ${r}`).toBe(403);
    }
    for (const r of ["sv", "br", "ma", "ku"]) {
      expect((await api(basis, "/api/leitstand-hinweise", { methode: "POST", token: tokens[r], body: { art: "fruehwarnungen" } })).status, `F11 ${r}`).toBe(403);
    }

    // Strenge Rumpfvalidierung
    expect((await api(basis, "/api/leitstand-hinweise", { methode: "POST", token: tokens.lt, body: { art: "briefing", mandantId: MANDANT_B } })).status).toBe(422);
    expect((await api(basis, "/api/leitstand-hinweise", { methode: "POST", token: tokens.lt, body: { art: "fruehwarnungen", mandantId: MANDANT_B } })).status).toBe(422);

    // 54-F4 Determinismus, Inhalte & Zero-PII/Secret-Leak
    const b1 = await api(basis, "/api/leitstand-hinweise", { methode: "POST", token: tokens.lt, body: { art: "briefing" } });
    const b2 = await api(basis, "/api/leitstand-hinweise", { methode: "POST", token: tokens.lt, body: { art: "briefing" } });
    const bB = await api(basis, "/api/leitstand-hinweise", { methode: "POST", token: tokens.ltB, body: { art: "briefing" } });
    expect(b1.status, b1.text).toBe(200);
    expect(b1.headers.get("cache-control")).toBe("no-store");
    expect(b1.text).toBe(b2.text);
    expect(b1.data.art).toBe("briefing");
    const artenB = new Set(b1.data.punkte.map((p) => p.art));
    expect(artenB.has("verstoss")).toBe(true);
    expect(artenB.has("luecke")).toBe(true);
    expect(artenB.has("frist")).toBe(true);
    expect(artenB.has("vorgang")).toBe(true);
    expect(b1.text).not.toMatch(new RegExp(`Mira|Anton|Nora|Cesar|Dora|p-ma1|p-ma2|p-ma3|p-ma4|${GEHEIM_DIAGNOSE}|krank|eingegangen`, "i"));
    expect(bB.status, bB.text).toBe(200);
    expect(bB.text).not.toBe(b1.text);
    expect(bB.data.punkte.some((p) => p.art === "vorgang")).toBe(false);
    expect(bB.data.punkte.some((p) => p.art === "frist")).toBe(false);

    // 54-F11 Determinismus (lt === pl), Inhalte & Zero-PII/Secret-Leak
    const fwLt = await api(basis, "/api/leitstand-hinweise", { methode: "POST", token: tokens.lt, body: { art: "fruehwarnungen" } });
    const fwPl = await api(basis, "/api/leitstand-hinweise", { methode: "POST", token: tokens.pl, body: { art: "fruehwarnungen" } });
    const fwB = await api(basis, "/api/leitstand-hinweise", { methode: "POST", token: tokens.ltB, body: { art: "fruehwarnungen" } });
    expect(fwLt.status, fwLt.text).toBe(200);
    expect(fwLt.text).toBe(fwPl.text);
    expect(fwLt.data.art).toBe("fruehwarnungen");
    expect(fwLt.data.nichtBewertet).toEqual(["ueberstundengrenze"]);
    const artenFw = new Set(fwLt.data.ereignisse.map((e) => e.art));
    expect(artenFw.has("unterdeckung")).toBe(true);
    expect(artenFw.has("ruhezeit")).toBe(true);
    expect(artenFw.has("nachweisablauf")).toBe(true);
    expect(fwLt.text).not.toMatch(new RegExp(`Mira|Anton|Nora|Cesar|Dora|p-ma1|p-ma2|p-ma3|p-ma4|${GEHEIM_DIAGNOSE}|krank|eingegangen`, "i"));
    expect(fwB.status, fwB.text).toBe(200);
    expect(fwB.text).not.toBe(fwLt.text);
    expect(fwB.data.ereignisse.some((e) => e.art === "nachweisablauf")).toBe(false);
    expect(fwB.text).not.toContain("Frühdienst");
  }, 60000);

  it("4. 54-F5 (Nachrichten-Werkstatt): Auth, Rollen, Entwurfs-/Gesundheitssperre, Mandanten & Determinismus", async () => {
    const { basis, tokens } = srvA;
    const entwurfBody = { vorlage: "schichtwechsel", datum: D_PUB, dienstart: "F", einheit: "e-main" };

    // Auth (401) & Rollen (403 für sv/br/ma/ku)
    expect((await api(basis, "/api/nachrichtenwerkstatt/status")).status).toBe(401);
    expect((await api(basis, "/api/nachrichtenwerkstatt", { methode: "POST", body: entwurfBody })).status).toBe(401);
    for (const r of ["lt", "pl"]) {
      const st = await api(basis, "/api/nachrichtenwerkstatt/status", { token: tokens[r] });
      expect(st.status, r).toBe(200);
      expect(st.data.verfuegbar).toBe(true);
    }
    for (const r of ["sv", "br", "ma", "ku"]) {
      expect((await api(basis, "/api/nachrichtenwerkstatt/status", { token: tokens[r] })).status, `status ${r}`).toBe(403);
      expect((await api(basis, "/api/nachrichtenwerkstatt", { methode: "POST", token: tokens[r], body: entwurfBody })).status, `post ${r}`).toBe(403);
    }

    // Strenge Rumpfvalidierung
    expect((await api(basis, "/api/nachrichtenwerkstatt", { methode: "POST", token: tokens.lt, body: { ...entwurfBody, mandantId: MANDANT_B } })).status).toBe(400);

    // Determinismus (2x identisch), Empfängerliste, kein Versand, kein Modell
    const n1 = await api(basis, "/api/nachrichtenwerkstatt", { methode: "POST", token: tokens.lt, body: entwurfBody });
    const n2 = await api(basis, "/api/nachrichtenwerkstatt", { methode: "POST", token: tokens.pl, body: entwurfBody });
    expect(n1.status, n1.text).toBe(200);
    expect(n1.headers.get("cache-control")).toBe("no-store");
    expect(n1.text).toBe(n2.text);
    expect(n1.data.status).toBe("ok");
    expect(n1.data.funktion).toBe("F5");
    expect(n1.data.gesendet).toBe(false);
    expect(n1.data.modell).toEqual({ status: "nicht_verfuegbar", text: F5_TEXT_NICHT_VERFUEGBAR });
    expect(n1.data.herkunft).toBeTruthy();
    const empIds = n1.data.empfaenger.map((e) => e.personId);
    expect(empIds).toContain("p-ma1");
    expect(empIds).toContain("p-sv");
    expect(empIds).not.toContain("p-lt");
    expect(empIds).not.toContain("p-pl");
    expect(empIds).not.toContain("p-br");
    expect(empIds).not.toContain("p-ku");
    expect(empIds).not.toContain("p-b-ma1");
    expect(n1.text).not.toMatch(new RegExp(`${GEHEIM_DIAGNOSE}|krank|eingegangen`, "i"));

    // Entwurf wird abgelehnt
    const draft = await api(basis, "/api/nachrichtenwerkstatt", {
      methode: "POST",
      token: tokens.lt,
      body: { vorlage: "dienstplan_veroeffentlicht", monat: MONAT_ENTWURF },
    });
    expect(draft.status, draft.text).toBe(200);
    expect(draft.data).toMatchObject({ status: "abgelehnt", grund: "entwurf" });

    // Gesundheitsbegriff in Stichworten wird abgelehnt und nicht wiederholt
    const gesund = await api(basis, "/api/nachrichtenwerkstatt", {
      methode: "POST",
      token: tokens.lt,
      body: { vorlage: "freitext", stichworte: "K r a n k am Montag" },
    });
    expect(gesund.status, gesund.text).toBe(200);
    expect(gesund.data).toMatchObject({ status: "abgelehnt", grund: "eingabe_gesperrt" });
    expect(gesund.text).not.toContain("K r a n k");

    // Mandantentrennung: fremde Einheit/Dienstart wird abgewiesen
    expect((await api(basis, "/api/nachrichtenwerkstatt", {
      methode: "POST",
      token: tokens.lt,
      body: { vorlage: "schichtwechsel", datum: D_PUB, dienstart: "BF", einheit: "e-b1" },
    })).status).toBe(400);
  }, 60000);

  it("5. 54-F6 (Fragen an Daten): Auth, Rollen, RB-5, Gesundheitsablehnung, Mandanten & Determinismus", async () => {
    const { basis, tokens } = srvA;
    const besFrage = { frage: `Wie ist die Besetzung am ${deDatum(D_PUB)}?` };
    const freiFrage = { frage: `Wer ist am ${deDatum(D_PUB)} frei?` };

    // Auth (401) & Rollen (403 für sv/br/ma/ku)
    expect((await api(basis, "/api/fragendaten/status")).status).toBe(401);
    expect((await api(basis, "/api/fragendaten", { methode: "POST", body: besFrage })).status).toBe(401);
    for (const r of ["lt", "pl"]) {
      const st = await api(basis, "/api/fragendaten/status", { token: tokens[r] });
      expect(st.status, r).toBe(200);
      expect(st.data.verfuegbar).toBe(true);
    }
    for (const r of ["sv", "br", "ma", "ku"]) {
      expect((await api(basis, "/api/fragendaten/status", { token: tokens[r] })).status, `status ${r}`).toBe(403);
      expect((await api(basis, "/api/fragendaten", { methode: "POST", token: tokens[r], body: besFrage })).status, `post ${r}`).toBe(403);
    }

    // Strenge Rumpfvalidierung
    expect((await api(basis, "/api/fragendaten", { methode: "POST", token: tokens.lt, body: { ...besFrage, mandantId: MANDANT_B } })).status).toBe(400);

    // Determinismus (lt === pl), kein Modell
    const q1 = await api(basis, "/api/fragendaten", { methode: "POST", token: tokens.lt, body: besFrage });
    const q2 = await api(basis, "/api/fragendaten", { methode: "POST", token: tokens.pl, body: besFrage });
    expect(q1.status, q1.text).toBe(200);
    expect(q1.headers.get("cache-control")).toBe("no-store");
    expect(q1.text).toBe(q2.text);
    expect(q1.data.status).toBe("ok");
    expect(q1.data.funktion).toBe("F6");
    expect(q1.data.abfrage?.id).toBe("besetzung_tag");
    expect(q1.data.modell).toEqual({ status: "nicht_verfuegbar", text: F6_TEXT_NICHT_VERFUEGBAR });
    expect(q1.data.herkunft?.antwort?.herkunft).toBe("systemgestuetzt");
    expect(q1.text).not.toMatch(new RegExp(`${GEHEIM_DIAGNOSE}|krank|eingegangen`, "i"));

    // RB-5: offener Krankmeldungsfall p-ma3 erscheint nicht in frei_am_tag
    const qFrei = await api(basis, "/api/fragendaten", { methode: "POST", token: tokens.lt, body: freiFrage });
    expect(qFrei.status, qFrei.text).toBe(200);
    expect(qFrei.data.status).toBe("ok");
    expect(qFrei.text).not.toMatch(new RegExp(`p-ma3|Nora|${GEHEIM_DIAGNOSE}|krank|eingegangen`, "i"));

    // Gesundheitsfrage wird abgelehnt und nicht wiederholt
    const qGesund = await api(basis, "/api/fragendaten", {
      methode: "POST",
      token: tokens.lt,
      body: { frage: `Wer ist heute krank mit ${GEHEIM_DIAGNOSE}?` },
    });
    expect(qGesund.status, qGesund.text).toBe(200);
    expect(qGesund.data.status).toBe("abgelehnt");
    expect(qGesund.text).not.toMatch(new RegExp(`${GEHEIM_DIAGNOSE}|krank`, "i"));

    // Mandantentrennung
    const qB = await api(basis, "/api/fragendaten", { methode: "POST", token: tokens.ltB, body: besFrage });
    expect(qB.status, qB.text).toBe(200);
    expect(qB.text).toContain("BF");
    expect(qB.text).not.toContain("Frühdienst");
    expect(qB.text).not.toContain("p-ma1");
  }, 60000);

  it("6. 54-F9 (Hilfe-Assistent CENTRIC_HILFE_ASSISTENT=suche): Auth, Korpus-Rollenfilter, lokal ohne LLM & Zero-Leak", async () => {
    const { basis, tokens } = srvA;
    const tauschFrage = { frage: "Wie kann ich einen Dienst tauschen?" };
    const freigabeFrage = { frage: "Wie gebe ich den Monatsplan frei?" };

    // Auth (401) & Status: lokal regelbasiert ohne Modell
    expect((await api(basis, "/api/hilfe/status")).status).toBe(401);
    expect((await api(basis, "/api/hilfe/frage", { methode: "POST", body: tauschFrage })).status).toBe(401);
    const st = await api(basis, "/api/hilfe/status", { token: tokens.ma });
    expect(st.status, st.text).toBe(200);
    expect(st.data).toEqual({ modus: "suche", modell: false, art: "regelbasiert" });

    // Strenge Rumpfvalidierung
    expect((await api(basis, "/api/hilfe/frage", { methode: "POST", token: tokens.lt, body: { ...tauschFrage, mandantId: MANDANT_B } })).status).toBe(400);

    // Determinismus (2x identisch), kein LLM, keine Betriebsdaten (Mandant A === Mandant B)
    const h1 = await api(basis, "/api/hilfe/frage", { methode: "POST", token: tokens.ma, body: tauschFrage });
    const h2 = await api(basis, "/api/hilfe/frage", { methode: "POST", token: tokens.ma, body: tauschFrage });
    const hLtA = await api(basis, "/api/hilfe/frage", { methode: "POST", token: tokens.lt, body: tauschFrage });
    const hLtB = await api(basis, "/api/hilfe/frage", { methode: "POST", token: tokens.ltB, body: tauschFrage });
    expect(h1.status, h1.text).toBe(200);
    expect(h1.headers.get("cache-control")).toBe("no-store");
    expect(h1.text).toBe(h2.text);
    expect(hLtA.text).toBe(hLtB.text);
    expect(h1.data).toMatchObject({ ok: true, art: "regelbasiert", keinTreffer: false, modell: { status: "aus" } });
    expect(h1.data.passagen.some((p) => p.id === "h-tausch")).toBe(true);
    expect(h1.text).not.toMatch(new RegExp(`Mira|${GEHEIM_DIAGNOSE}|Station Nord|Synthetisches Haus`, "i"));

    // Rollenfilter im Hilfekorpus: plan.publish-Text nur für Leitung/Planung, nie für ma/br
    const fLt = await api(basis, "/api/hilfe/frage", { methode: "POST", token: tokens.lt, body: freigabeFrage });
    const fMa = await api(basis, "/api/hilfe/frage", { methode: "POST", token: tokens.ma, body: freigabeFrage });
    const fBr = await api(basis, "/api/hilfe/frage", { methode: "POST", token: tokens.br, body: freigabeFrage });
    expect(fLt.data.passagen.some((p) => p.id === "h-plan-freigeben")).toBe(true);
    expect(fMa.data.passagen.some((p) => p.id === "h-plan-freigeben")).toBe(false);
    expect(fBr.data.passagen.some((p) => p.id === "h-plan-freigeben")).toBe(false);

    // Kontaktdaten / Geheimtext werden nicht zurückgegeben
    const fPii = await api(basis, "/api/hilfe/frage", {
      methode: "POST",
      token: tokens.ma,
      body: { frage: `Dienst tauschen bitte an test@example.invalid ${GEHEIM_DIAGNOSE}` },
    });
    expect(fPii.status, fPii.text).toBe(200);
    expect(fPii.text).not.toMatch(new RegExp(`test@example\\.invalid|${GEHEIM_DIAGNOSE}`, "i"));
  }, 60000);

  it("7. 54-F10 (Personalansatz) & 9. 54-F14 (Was-wäre-wenn): Echtserver-Sicht, Tarif-/Rollengate, Gegenrechnung & UI", async () => {
    const { basis, tokens } = srvA;

    // Auth (401)
    expect((await api(basis, "/api/bestand")).status).toBe(401);

    // Enterprise: nur leitung erhält sichtPersonalansatz === true
    const ladLtA = await bestandLaden(basis, tokens.lt, MANDANT_A);
    expect(ladLtA.mandant.sichtPersonalansatz).toBe(true);
    for (const r of ["pl", "sv", "br", "ma", "ku"]) {
      const ladR = await bestandLaden(basis, tokens[r], MANDANT_A);
      expect(ladR.mandant.sichtPersonalansatz, r).toBeUndefined();
    }
    // Basis-Tarif (Mandant C): auch leitung erhält kein sichtPersonalansatz
    const ladLtC = await bestandLaden(basis, tokens.ltC, MANDANT_C);
    expect(ladLtC.mandant.sichtPersonalansatz).toBeUndefined();

    // Schmieden von sichtPersonalansatz über PUT /api/bestand wirkt nicht
    const forge = await bestandSpeichern(
      basis,
      tokens.ltC,
      mitMandant(ladLtC.bestand, MANDANT_C, (m) => ({ ...m, sichtPersonalansatz: true })),
      ladLtC.etag,
    );
    expect(forge.status, forge.text).toBe(200);
    expect((await bestandLaden(basis, tokens.ltC, MANDANT_C)).mandant.sichtPersonalansatz).toBeUndefined();

    // Mandant B (Enterprise, 3 Schichtkräfte < KLEINGRUPPE_K = 5)
    const ladLtB = await bestandLaden(basis, tokens.ltB, MANDANT_B);
    expect(ladLtB.mandant.sichtPersonalansatz).toBe(true);

    // 54-F10 Determinismus, Mandantentrennung, Kleingruppenschutz & Zero-Leak
    const f10A1 = mitTagesdatum(STICHTAG, () => personalansatz(deepFreeze(structuredClone(ladLtA.mandant)), { von: STICHTAG, tage: 14 }));
    const f10A2 = mitTagesdatum(STICHTAG, () => personalansatz(ladLtA.mandant, { von: STICHTAG, tage: 14 }));
    const f10B = mitTagesdatum(STICHTAG, () => personalansatz(ladLtB.mandant, { von: STICHTAG, tage: 14 }));
    expect(f10A1.ok).toBe(true);
    expect(JSON.stringify(f10A1)).toBe(JSON.stringify(f10A2));
    expect(f10A1.gesamt.kapazitaetStunden).toBeGreaterThan(0);
    expect(f10A1.gesamt.bedarfStunden).toBeGreaterThan(0);
    expect(JSON.stringify(f10A1)).not.toMatch(new RegExp(`Mira|Anton|Nora|Cesar|Dora|p-ma1|p-ma2|p-ma3|${GEHEIM_DIAGNOSE}|krank|eingegangen`, "i"));
    expect(f10B.ok).toBe(true);
    expect(f10B.gesamt.kapazitaetStunden).toBeNull();
    expect(JSON.stringify(f10B)).not.toBe(JSON.stringify(f10A1));

    // 54-F14 Parameterprüfung, Symmetrie (+1 / -1), Immutability, Determinismus & Zero-Leak
    expect(szenarioParameter({ personalansatz: 4 })).toBeNull();
    expect(szenarioParameter({ unbekannt: 1 })).toBeNull();
    const vorSnapshot = JSON.stringify(ladLtA.mandant);
    const f14Plus1 = mitTagesdatum(STICHTAG, () => szenarioVergleich(ladLtA.mandant, { personalansatz: 1 }, { von: STICHTAG, tage: 14 }));
    const f14Plus2 = mitTagesdatum(STICHTAG, () => szenarioVergleich(ladLtA.mandant, { personalansatz: 1 }, { von: STICHTAG, tage: 14 }));
    const f14Minus = mitTagesdatum(STICHTAG, () => szenarioVergleich(ladLtA.mandant, { personalansatz: -1 }, { von: STICHTAG, tage: 14 }));
    expect(JSON.stringify(ladLtA.mandant)).toBe(vorSnapshot);
    expect(f14Plus1.ok).toBe(true);
    expect(JSON.stringify(f14Plus1)).toBe(JSON.stringify(f14Plus2));
    const diffPlus = f14Plus1.unterschiede.find((u) => u.kennzahl === "kapazitaetStunden")?.differenz;
    const diffMinus = f14Minus.unterschiede.find((u) => u.kennzahl === "kapazitaetStunden")?.differenz;
    expect(diffPlus).toBeGreaterThan(0);
    expect(diffMinus).toBe(-diffPlus);
    expect(JSON.stringify(f14Plus1)).not.toMatch(new RegExp(`Mira|Anton|Nora|Cesar|Dora|p-ma1|p-ma2|p-ma3|${GEHEIM_DIAGNOSE}|krank|eingegangen`, "i"));

    // Faktenquelle & Gegenrechnung (Tarif-Sperre, Sperrwörter, erfundene Zahlen)
    const zeitraum = { von: STICHTAG, bis: addDays(STICHTAG, 13) };
    expect(personalansatzFaktenquelle(() => STICHTAG, { imTarif: false })({ funktion: "F10", sicht: ladLtA.mandant, zeitraum })).toEqual([]);
    const f10Fakten = personalansatzFaktenquelle(() => STICHTAG, { imTarif: true })({ funktion: "F10", sicht: ladLtA.mandant, zeitraum });
    const f14Fakten = personalansatzFaktenquelle(() => STICHTAG, { imTarif: true, parameter: { personalansatz: 1 } })({ funktion: "F14", sicht: ladLtA.mandant, zeitraum });
    expect(f10Fakten.length).toBeGreaterThan(0);
    expect(f14Fakten.length).toBeGreaterThan(0);
    expect(personalansatzGegenrechnung({
      paket: { funktion: "F10", fakten: f10Fakten },
      ausgabe: { text: `Kapazität ${f10A1.gesamt.kapazitaetStunden} Stunden.` },
    })).toEqual({ ok: true });
    expect(personalansatzGegenrechnung({
      paket: { funktion: "F10", fakten: f10Fakten },
      ausgabe: { text: "Es gibt zu viel Personal und hohe Euro Kosten." },
    })).toEqual({ ok: false });
    expect(personalansatzGegenrechnung({
      paket: { funktion: "F14", fakten: f14Fakten },
      ausgabe: { text: `Differenz ${diffPlus} Stunden.` },
    })).toEqual({ ok: true });
    expect(personalansatzGegenrechnung({
      paket: { funktion: "F14", fakten: f14Fakten },
      ausgabe: { text: "Differenz 99999 Stunden." },
    })).toEqual({ ok: false });

    // SSR-Rendering der Personalansatz-UI mit realer Server-Antwort
    const html = renderToStaticMarkup(h(Personalansatz, { sitz: { mandant: ladLtA.mandant, person: { id: "p-lt", rolle: "leitung" } } }));
    expect(html).toContain("Personalansatz: Bedarf gegen Besetzung");
    expect(html).toContain("Was wäre, wenn?");
    expect(html).toContain(HINWEIS_PERSONALANSATZ);
    expect(html).toContain(HINWEIS_SZENARIO);
    expect(html).not.toMatch(new RegExp(`Mira|${GEHEIM_DIAGNOSE}|krank`, "i"));
  }, 60000);

  it("10. 54-F15 (Änderungsübersicht): Auth, Rollen (planung/eigene), CAS gesehen, Entwurfsfilter, Mandanten & Determinismus", async () => {
    const { basis, tokens } = srvA;
    const pubZr = { zeitraum: { von: STICHTAG, bis: addDays(STICHTAG, 10) } };
    const entwurfZr = { zeitraum: { von: addDays(D_ENTWURF, -1), bis: addDays(D_ENTWURF, 1) } };

    // Auth (401) & Rollen (403 für sv/br/ku; 200 für lt/pl/ma)
    expect((await api(basis, "/api/planaenderungen/status")).status).toBe(401);
    expect((await api(basis, "/api/planaenderungen", { methode: "POST", body: pubZr })).status).toBe(401);
    expect((await api(basis, "/api/planaenderungen/gesehen", { methode: "POST", body: { ...pubZr, stand: "0".repeat(32) } })).status).toBe(401);
    expect((await api(basis, "/api/planaenderungen/status", { token: tokens.lt })).data).toEqual({ verfuegbar: true, art: "planung" });
    expect((await api(basis, "/api/planaenderungen/status", { token: tokens.pl })).data).toEqual({ verfuegbar: true, art: "planung" });
    expect((await api(basis, "/api/planaenderungen/status", { token: tokens.ma })).data).toEqual({ verfuegbar: true, art: "eigene" });
    for (const r of ["sv", "br", "ku"]) {
      expect((await api(basis, "/api/planaenderungen/status", { token: tokens[r] })).status, `status ${r}`).toBe(403);
      expect((await api(basis, "/api/planaenderungen", { methode: "POST", token: tokens[r], body: pubZr })).status, `list ${r}`).toBe(403);
    }

    // Strenge Rumpfvalidierung
    expect((await api(basis, "/api/planaenderungen", { methode: "POST", token: tokens.lt, body: { ...pubZr, mandantId: MANDANT_B } })).status).toBe(400);

    // Erstaufruf ohne gespeicherten Stand -> kein_vergleich
    const initLt = await api(basis, "/api/planaenderungen", { methode: "POST", token: tokens.lt, body: pubZr });
    const initMa = await api(basis, "/api/planaenderungen", { methode: "POST", token: tokens.ma, body: pubZr });
    expect(initLt.status, initLt.text).toBe(200);
    expect(initLt.data.status).toBe("kein_vergleich");
    expect(initLt.data.zusammenfassung).toEqual({ verfuegbar: false, text: F15_ZUSAMMENFASSUNG_TEXT });
    expect(initLt.data.stand).toMatch(/^[0-9a-f]{32}$/);
    expect(initMa.data.status).toBe("kein_vergleich");

    // Falsches CAS-stand -> 409; echtes stand -> 200
    expect((await api(basis, "/api/planaenderungen/gesehen", {
      methode: "POST",
      token: tokens.lt,
      body: { ...pubZr, stand: "f".repeat(32) },
    })).status).toBe(409);
    expect((await api(basis, "/api/planaenderungen/gesehen", {
      methode: "POST",
      token: tokens.lt,
      body: { ...pubZr, stand: initLt.data.stand },
    })).status).toBe(200);
    expect((await api(basis, "/api/planaenderungen/gesehen", {
      methode: "POST",
      token: tokens.ma,
      body: { ...pubZr, stand: initMa.data.stand },
    })).status).toBe(200);

    // Plan ändern: p-ma1 und p-ma2 auf veröffentlichtem Tag (addDays(STICHTAG, 6), bisher frei → keine Unterschreitung)
    const dAend = addDays(STICHTAG, 6);
    const lad = await bestandLaden(basis, tokens.lt, MANDANT_A);
    const speich = await bestandSpeichern(
      basis,
      tokens.lt,
      mitMandant(lad.bestand, MANDANT_A, (m) => ({
        ...m,
        abweichungen: {
          ...m.abweichungen,
          [`p-ma1|${dAend}`]: "S",
          [`p-ma2|${dAend}`]: "F",
        },
      })),
      lad.etag,
    );
    expect(speich.status, speich.text).toBe(200);

    // Leitung/Planung sehen beide Änderungen (2x identisch); ma sieht nur p-ma1; ltB bleibt isoliert
    const chLt1 = await api(basis, "/api/planaenderungen", { methode: "POST", token: tokens.lt, body: pubZr });
    const chLt2 = await api(basis, "/api/planaenderungen", { methode: "POST", token: tokens.lt, body: pubZr });
    const chMa = await api(basis, "/api/planaenderungen", { methode: "POST", token: tokens.ma, body: pubZr });
    const chB = await api(basis, "/api/planaenderungen", { methode: "POST", token: tokens.ltB, body: pubZr });
    expect(chLt1.status, chLt1.text).toBe(200);
    expect(chLt1.text).toBe(chLt2.text);
    expect(chLt1.data.status).toBe("ok");
    expect(chLt1.data.ereignisse.map((e) => e.personId).sort()).toEqual(["p-ma1", "p-ma2"]);
    expect(chLt1.text).not.toMatch(new RegExp(`${GEHEIM_DIAGNOSE}|krank|eingegangen`, "i"));
    expect(chMa.status, chMa.text).toBe(200);
    expect(chMa.data.status).toBe("ok");
    expect(chMa.data.ereignisse.map((e) => e.personId)).toEqual(["p-ma1"]);
    expect(chB.data.status).toBe("kein_vergleich");

    // Entwurfstag bleibt für Beschäftigte unsichtbar
    const entMaInit = await api(basis, "/api/planaenderungen", { methode: "POST", token: tokens.ma, body: entwurfZr });
    expect((await api(basis, "/api/planaenderungen/gesehen", {
      methode: "POST",
      token: tokens.ma,
      body: { ...entwurfZr, stand: entMaInit.data.stand },
    })).status).toBe(200);
    const lad2 = await bestandLaden(basis, tokens.lt, MANDANT_A);
    const speich2 = await bestandSpeichern(
      basis,
      tokens.lt,
      mitMandant(lad2.bestand, MANDANT_A, (m) => ({
        ...m,
        abweichungen: { ...m.abweichungen, [`p-ma1|${D_ENTWURF}`]: "F" },
      })),
      lad2.etag,
    );
    expect(speich2.status, speich2.text).toBe(200);
    const entMaNach = await api(basis, "/api/planaenderungen", { methode: "POST", token: tokens.ma, body: entwurfZr });
    expect(entMaNach.status, entMaNach.text).toBe(200);
    expect(entMaNach.data.ereignisse).toEqual([]);
  }, 60000);

  it("11. 54-F18 (Plan-Gutachten): Auth, Rollen, Mandanten, Determinismus & Zero-Leak", async () => {
    const { basis, tokens } = srvA;
    const body = { ym: MONAT_RUHE };

    // Auth (401) & Rollen (200 für lt/pl; 403 für sv/br/ma/ku)
    expect((await api(basis, "/api/gutachten/status")).status).toBe(401);
    expect((await api(basis, "/api/gutachten", { methode: "POST", body })).status).toBe(401);
    for (const r of ["lt", "pl"]) {
      const st = await api(basis, "/api/gutachten/status", { token: tokens[r] });
      expect(st.status, r).toBe(200);
      expect(st.data).toEqual({ verfuegbar: true });
    }
    for (const r of ["sv", "br", "ma", "ku"]) {
      expect((await api(basis, "/api/gutachten/status", { token: tokens[r] })).status, `status ${r}`).toBe(403);
      expect((await api(basis, "/api/gutachten", { methode: "POST", token: tokens[r], body })).status, `post ${r}`).toBe(403);
    }

    // Strenge Rumpfvalidierung
    expect((await api(basis, "/api/gutachten", { methode: "POST", token: tokens.lt, body: { ...body, mandantId: MANDANT_B } })).status).toBe(400);

    // Determinismus (lt === pl im Rechenkern), Mandantentrennung & Zero-PII/Secret-Leak
    const gLt = await api(basis, "/api/gutachten", { methode: "POST", token: tokens.lt, body });
    const gPl = await api(basis, "/api/gutachten", { methode: "POST", token: tokens.pl, body });
    const gB = await api(basis, "/api/gutachten", { methode: "POST", token: tokens.ltB, body });
    expect(gLt.status, gLt.text).toBe(200);
    expect(gLt.headers.get("cache-control")).toBe("no-store");
    expect(gPl.status, gPl.text).toBe(200);
    expect(gutachtenKern(gLt.data)).toEqual(gutachtenKern(gPl.data));
    expect(gLt.data.funktion).toBe("F18");
    expect(gLt.data.quelle).toBe("berechnet");
    expect(gLt.data.hinweis).toBe(GUTACHTEN_HINWEIS);
    expect(gLt.data.konflikte.some((k) => k.art === "ruhezeit")).toBe(true);
    expect(gLt.data.eng.length).toBeGreaterThan(0);
    expect(gLt.text).not.toMatch(new RegExp(`Mira|Anton|Nora|Cesar|Dora|p-ma1|p-ma2|p-ma3|p-ma4|${GEHEIM_DIAGNOSE}|krank|eingegangen`, "i"));
    expect(gB.status, gB.text).toBe(200);
    expect(gutachtenKern(gB.data)).not.toEqual(gutachtenKern(gLt.data));
  }, 60000);

  it("12. CENTRIC_KI_BR_PAUSE (Instanz A: an → BR pausiert KI-gesteuerte Wege; F9-Suche bleibt lokal; Leitung hebt auf)", async () => {
    const { basis, tokens } = srvA;
    const brVor = await bestandLaden(basis, tokens.br, MANDANT_A);
    expect(brVor.mandant.einstellungen.kiSteuerung.brPauseWirkt).toBe(true);
    const brSetz = await bestandSpeichern(
      basis,
      tokens.br,
      mitMandant(brVor.bestand, MANDANT_A, (m) => ({
        ...m,
        einstellungen: { ...m.einstellungen, kiSteuerung: { ...m.einstellungen.kiSteuerung, pause: { aktiv: true } } },
      })),
      brVor.etag,
    );
    expect(brSetz.status, brSetz.text).toBe(200);

    // Während BR-Pause: F1, F2, F5, F6, F15, F18 → 404 / verfuegbar: false
    expect((await api(basis, "/api/erklaerer/status", { token: tokens.lt })).data).toEqual({ verfuegbar: false, funktionen: [] });
    expect((await api(basis, "/api/erklaerer", { methode: "POST", token: tokens.lt, body: { art: "zelle", personId: "p-ma2", datum: D_RUHE } })).status).toBe(404);
    expect((await api(basis, "/api/nachrichtenwerkstatt/status", { token: tokens.lt })).data).toEqual({ verfuegbar: false });
    expect((await api(basis, "/api/nachrichtenwerkstatt", { methode: "POST", token: tokens.lt, body: { vorlage: "schichtwechsel", datum: D_PUB, dienstart: "F", einheit: "e-main" } })).status).toBe(404);
    expect((await api(basis, "/api/fragendaten/status", { token: tokens.lt })).data).toEqual({ verfuegbar: false });
    expect((await api(basis, "/api/fragendaten", { methode: "POST", token: tokens.lt, body: { frage: `Wie ist die Besetzung am ${deDatum(D_PUB)}?` } })).status).toBe(404);
    expect((await api(basis, "/api/planaenderungen/status", { token: tokens.lt })).data).toEqual({ verfuegbar: false, art: null });
    expect((await api(basis, "/api/planaenderungen", { methode: "POST", token: tokens.lt, body: { zeitraum: { von: STICHTAG, bis: D_PUB } } })).status).toBe(404);
    expect((await api(basis, "/api/gutachten/status", { token: tokens.lt })).data).toEqual({ verfuegbar: false });
    expect((await api(basis, "/api/gutachten", { methode: "POST", token: tokens.lt, body: { ym: MONAT_RUHE } })).status).toBe(404);

    // F9 Modus „suche“ bleibt rein lokal verfügbar (kein Modell)
    const hilfePause = await api(basis, "/api/hilfe/frage", { methode: "POST", token: tokens.ma, body: { frage: "Wie kann ich einen Dienst tauschen?" } });
    expect(hilfePause.status, hilfePause.text).toBe(200);
    expect(hilfePause.data.modell).toEqual({ status: "aus" });

    // Leitung hebt BR-Pause per exaktem CAS (am, nr) auf → alle 6 wieder 200
    const ltVor = await bestandLaden(basis, tokens.lt, MANDANT_A);
    const brP = ltVor.mandant.einstellungen.kiSteuerung.pause;
    expect(brP.aktiv).toBe(true);
    const auf = await bestandSpeichern(
      basis,
      tokens.lt,
      mitMandant(ltVor.bestand, MANDANT_A, (m) => ({
        ...m,
        einstellungen: { ...m.einstellungen, kiSteuerung: { ...m.einstellungen.kiSteuerung, pause: { aktiv: false, am: brP.am, nr: brP.nr } } },
      })),
      ltVor.etag,
    );
    expect(auf.status, auf.text).toBe(200);
    expect((await api(basis, "/api/erklaerer/status", { token: tokens.lt })).data).toEqual({ verfuegbar: true, funktionen: ["F1", "F2"] });
    expect((await api(basis, "/api/nachrichtenwerkstatt/status", { token: tokens.lt })).data.verfuegbar).toBe(true);
    expect((await api(basis, "/api/fragendaten/status", { token: tokens.lt })).data.verfuegbar).toBe(true);
    expect((await api(basis, "/api/planaenderungen/status", { token: tokens.lt })).data).toEqual({ verfuegbar: true, art: "planung" });
    expect((await api(basis, "/api/gutachten/status", { token: tokens.lt })).data).toEqual({ verfuegbar: true });
  }, 60000);

  it("13. CENTRIC_KI_NOTSCHALTER (Instanz B betriebsbezogen + Instanz C global), CENTRIC_GUTACHTEN_AN=aus & CENTRIC_HILFE_ASSISTENT=aus", async () => {
    const pubZr = { zeitraum: { von: STICHTAG, bis: D_PUB } };

    // Instanz B: Notschalter sperrt m-a, lässt m-b frei (außer F18: CENTRIC_GUTACHTEN_AN=aus sperrt global)
    expect((await api(srvB.basis, "/api/erklaerer/status", { token: srvB.tokens.lt })).data).toEqual({ verfuegbar: false, funktionen: [] });
    expect((await api(srvB.basis, "/api/erklaerer", { methode: "POST", token: srvB.tokens.lt, body: { art: "zelle", personId: "p-ma2", datum: D_RUHE } })).status).toBe(404);
    expect((await api(srvB.basis, "/api/nachrichtenwerkstatt", { methode: "POST", token: srvB.tokens.lt, body: { vorlage: "schichtwechsel", datum: D_PUB, dienstart: "F", einheit: "e-main" } })).status).toBe(404);
    expect((await api(srvB.basis, "/api/fragendaten", { methode: "POST", token: srvB.tokens.lt, body: { frage: `Wie ist die Besetzung am ${deDatum(D_PUB)}?` } })).status).toBe(404);
    expect((await api(srvB.basis, "/api/planaenderungen", { methode: "POST", token: srvB.tokens.lt, body: pubZr })).status).toBe(404);
    expect((await api(srvB.basis, "/api/gutachten/status", { token: srvB.tokens.lt })).status).toBe(404);
    expect((await api(srvB.basis, "/api/gutachten", { methode: "POST", token: srvB.tokens.lt, body: { ym: MONAT_RUHE } })).status).toBe(404);

    // m-b bleibt für F1/F2/F5/F6/F15 nutzbar; F18 bleibt durch CENTRIC_GUTACHTEN_AN=aus 404
    expect((await api(srvB.basis, "/api/erklaerer/status", { token: srvB.tokens.ltB })).data).toEqual({ verfuegbar: true, funktionen: ["F1", "F2"] });
    expect((await api(srvB.basis, "/api/nachrichtenwerkstatt/status", { token: srvB.tokens.ltB })).data.verfuegbar).toBe(true);
    expect((await api(srvB.basis, "/api/fragendaten/status", { token: srvB.tokens.ltB })).data.verfuegbar).toBe(true);
    expect((await api(srvB.basis, "/api/planaenderungen/status", { token: srvB.tokens.ltB })).data).toEqual({ verfuegbar: true, art: "planung" });
    expect((await api(srvB.basis, "/api/gutachten/status", { token: srvB.tokens.ltB })).status).toBe(404);

    // F4/F11 (Leitstand-Hinweise) und F9 (Hilfe-Suche) bleiben unter KI-Notschalter lokal verfügbar
    expect((await api(srvB.basis, "/api/leitstand-hinweise", { methode: "POST", token: srvB.tokens.lt, body: { art: "briefing" } })).status).toBe(200);
    expect((await api(srvB.basis, "/api/leitstand-hinweise", { methode: "POST", token: srvB.tokens.lt, body: { art: "fruehwarnungen" } })).status).toBe(200);
    const f9Not = await api(srvB.basis, "/api/hilfe/frage", { methode: "POST", token: srvB.tokens.ma, body: { frage: "Wie kann ich einen Dienst tauschen?" } });
    expect(f9Not.status, f9Not.text).toBe(200);
    expect(f9Not.data.modell).toEqual({ status: "aus" });

    // CENTRIC_KI_BR_PAUSE=aus: Betriebsrat darf keine Pause setzen (403)
    const brB = await bestandLaden(srvB.basis, srvB.tokens.brB, MANDANT_B);
    expect(brB.mandant.einstellungen.kiSteuerung.brPauseWirkt).toBe(false);
    expect((await bestandSpeichern(
      srvB.basis,
      srvB.tokens.brB,
      mitMandant(brB.bestand, MANDANT_B, (m) => ({
        ...m,
        einstellungen: { ...m.einstellungen, kiSteuerung: { ...m.einstellungen.kiSteuerung, pause: { aktiv: true } } },
      })),
      brB.etag,
    )).status).toBe(403);

    // Instanz C: globaler Notschalter + CENTRIC_HILFE_ASSISTENT=aus + CENTRIC_LEITSTAND_HINWEISE Standard AUS
    expect((await api(srvC.basis, "/api/erklaerer/status", { token: srvC.tokens.lt })).data).toEqual({ verfuegbar: false, funktionen: [] });
    expect((await api(srvC.basis, "/api/nachrichtenwerkstatt/status", { token: srvC.tokens.lt })).data).toEqual({ verfuegbar: false });
    expect((await api(srvC.basis, "/api/fragendaten/status", { token: srvC.tokens.lt })).data).toEqual({ verfuegbar: false });
    expect((await api(srvC.basis, "/api/planaenderungen/status", { token: srvC.tokens.lt })).data).toEqual({ verfuegbar: false, art: null });
    expect((await api(srvC.basis, "/api/gutachten/status", { token: srvC.tokens.lt })).data).toEqual({ verfuegbar: false });
    expect((await api(srvC.basis, "/api/leitstand-hinweise", { methode: "POST", token: srvC.tokens.lt, body: { art: "briefing" } })).status).toBe(404);
    expect((await api(srvC.basis, "/api/leitstand-hinweise", { methode: "POST", token: srvC.tokens.lt, body: { art: "fruehwarnungen" } })).status).toBe(404);
    expect((await api(srvC.basis, "/api/hilfe/status", { token: srvC.tokens.ma })).data).toEqual({ modus: "aus", modell: false, art: "regelbasiert" });
    expect((await api(srvC.basis, "/api/hilfe/frage", { methode: "POST", token: srvC.tokens.ma, body: { frage: "Wie kann ich einen Dienst tauschen?" } })).status).toBe(404);
  }, 60000);
});
