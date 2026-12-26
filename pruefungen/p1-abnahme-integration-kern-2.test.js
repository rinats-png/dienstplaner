// zeit-ok: Echter server.mjs-Prozess mit realer Uhr (NODE_ENV=production, TOTP-Zeitschritte, Sitzungsalter, Fristen und Server-Start-Polling)
/* ==========================================================================
   W-OP-77 — Phase-1 Echtserver-Integrationsprüfung Welle 2 (Zero-Mock, NODE_ENV=production):
     1. 03.07 Einladungen & Zugangscodes / Stapeleinladung
     2. 04.04 Datenraum löschen & Vertragsstatusverwaltung (LOESCHWIRKUNG_FREIGEGEBEN=false)
     3. 08.02 Bereichsbindung SV & BR-Geltungsbereich (CENTRIC_BR_GELTUNG_SERVER=true)
     4. 08.03 Serverseitige Tarif-/Paket-Funktionsdurchsetzung im protokoll-Modus
     5. 08.04 Einzelrecht Lohnfreigabe & Identitätsklärung (S7/R9)
     6. 11.03 Bereitschaftsdienst / Rufbereitschaft mit Anrechnung (M6)
     7. 13.02 Planfreigabe, Entwurfsmodell & verbindliche Veröffentlichung
     8. 15.02 Schichtübergabe (D3 / E-11 Unveränderlichkeit & Bereichstrennung)
     9. 16.01 Einheiten-/Bereichsübergreifende Planung & Bereichspool (M4)
    10. 16.02 Standort-/Einheiten-Rotationen (M9)
    11. 24.04 Urlaubskonto, Urlaubsfristen, Verfall & Resturlaub-Hinweise
    12. 25.01 Krankmeldung erfassen & Rückzug (P15-Meldung, keine Diagnose-/PII-Leaks)

   Alle Läufe nutzen Wegwerf-Ablagen, synthetische Schlüssel, unveränderte Gates,
   CENTRIC_TARIFDURCHSETZUNG="protokoll" und keinen LEGAL_RELEASE-Override.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { zufallscode } from "../werkzeug/qa-abnahme/seed-qa.mjs";
import { VERSION as BESTAND_VERSION } from "../server/lib/leerbetrieb.mjs";
import { betriebstag, montagDerWoche } from "../server/lib/betriebszeit.mjs";
import { addDays } from "../src/regelwerk.js";
import { hotp, base32Dekodieren, schrittZu, verschluesseln } from "../server/lib/zweifaktor.mjs";
import { rollenZweifaktorId } from "../server/lib/betreiber-zweifaktor.mjs";
import { PREISVERSION_2027 } from "../server/lib/preise.mjs";
import { LOESCHWIRKUNG_FREIGEGEBEN } from "../server/lib/regelregister.mjs";
import { VERTRAG_ANKER_DATEI } from "../server/lib/vertragsstatus-ablage.mjs";
import { bereitschaftAnrechnung } from "../server/lib/modul-bereitschaftsdienst.mjs";
import { ENTWURFSMODELL_AN } from "../server/lib/entwurfsmodell.mjs";
import { rotationWirksam, einheitAm as rotationEinheitAm } from "../server/lib/modul-rotation.mjs";
import { urlaubsfristen } from "../src/lib/fachlogik.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RAUM_A = "qa-p1-int2-a";
const RAUM_B = "qa-p1-int2-b";
const M_KERN = "m-kern";
const M_KLINIK = "m-klinik";
const M_FREMD = "m-fremd";
const BUNDESLAND = "HE";

const JETZT_INIT = new Date();
const STICHTAG = betriebstag(JETZT_INIT);
const GESTERN = addDays(STICHTAG, -1);
function ersterSamstagAb(iso) {
  let d = iso;
  for (let i = 0; i < 7; i++) {
    if (new Date(`${d}T12:00:00Z`).getUTCDay() === 6) return d;
    d = addDays(d, 1);
  }
  return d;
}
const D_PLAN_OK = ersterSamstagAb(addDays(STICHTAG, 10));
const D_BER = addDays(STICHTAG, 3);
const D_BER_SV = addDays(STICHTAG, 4);
const D_BD_ALT = GESTERN;
const D_BD = addDays(STICHTAG, 5);
const D_ROT_ALT = addDays(STICHTAG, -10);
const D_ROT_VON = addDays(STICHTAG, 6);
const D_ROT_BIS = addDays(STICHTAG, 20);
const D_KRANK = addDays(STICHTAG, 7);
const D_KRANK_2 = addDays(STICHTAG, 8);
const D_UEB_ALT = GESTERN;
const D_UEB_NEU = STICHTAG;
const ANKER = montagDerWoche(JETZT_INIT);
const LAUFENDES_JAHR = Number(STICHTAG.slice(0, 4));
const EINTRITT_ALT = `${LAUFENDES_JAHR - 2}-01-01`;
const ALT_ISO = new Date(JETZT_INIT.getTime() - 60 * 86400_000).toISOString();
const GESTERN_ISO = new Date(JETZT_INIT.getTime() - 86400_000).toISOString();

function naechsterMonat(iso) {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

const YM_FREI = naechsterMonat(STICHTAG);
function ersterFreitag(ym) {
  let d = `${ym}-01`;
  for (let i = 0; i < 7; i++) {
    if (new Date(`${d}T12:00:00Z`).getUTCDay() === 5) return d;
    d = addDays(d, 1);
  }
  return d;
}
const D_FREI = ersterFreitag(YM_FREI);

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
  return `10.97.${Math.floor(n / 250) % 250}.${(n % 250) + 1}`;
};

async function api(basis, pfad, { methode = "GET", token = null, body = undefined, headers = {} } = {}) {
  const res = await fetch(`${basis}${pfad}`, {
    method: methode,
    headers: {
      origin: basis,
      "x-forwarded-for": naechsteIp(),
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  /** @type {any} */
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

async function anmelden(basis, code, zweifaktor = undefined) {
  const r = await api(basis, "/api/anmelden", {
    methode: "POST",
    body: { zugangscode: code, ...(zweifaktor ? { zweifaktor } : {}) },
  });
  if (!r.ok || !r.data.token) {
    throw new Error(`Anmeldung fehlgeschlagen: HTTP ${r.status} ${r.text}`);
  }
  return r.data.token;
}

async function bestandLaden(basis, token, mandantId) {
  const r = await api(basis, "/api/bestand", { token });
  expect(r.status, r.text).toBe(200);
  const mandant = r.data.bestand.mandanten.find((m) => m.id === mandantId);
  expect(mandant, `Mandant ${mandantId} fehlt`).toBeTruthy();
  return { raw: r, bestand: r.data.bestand, etag: r.data.etag, mandant };
}

async function bestandSpeichern(basis, token, bestand, etag, durch = "W-OP-77") {
  return api(basis, "/api/bestand", {
    methode: "PUT",
    token,
    body: { bestand, etag, durch },
  });
}

function mitMandant(bestand, mandantId, mutator) {
  const kopie = structuredClone(bestand);
  const idx = kopie.mandanten.findIndex((m) => m.id === mandantId);
  kopie.mandanten[idx] = mutator(kopie.mandanten[idx]);
  return kopie;
}

function basisPerson(id, vorname, nachname, rolle, einheitId, extra = {}) {
  return {
    id,
    vorname,
    nachname,
    rolle,
    bereich: ["leitung", "planer", "betriebsrat"].includes(rolle) ? "ALLE" : einheitId,
    status: "aktiv",
    eintritt: EINTRITT_ALT,
    wochenstunden: 40,
    imSchichtdienst: rolle === "mitarbeiter",
    email: `${id}@example.invalid`,
    angelegtAm: ALT_ISO,
    zugehoerigkeit: [{ ab: EINTRITT_ALT, einheitId }],
    qualifikationen: [],
    qualNachweise: [],
    ...extra,
  };
}

function baueKernMandant() {
  const personen = [
    basisPerson("p-leit", "Clara", "Leitung", "leitung", "e-a", { personalnummer: "PNR-100", imSchichtdienst: false }),
    basisPerson("p-zweit", "Clara", "Zweit", "mitarbeiter", "e-a", { personalnummer: "pnr 100" }),
    basisPerson("p-plan-alt", "Petra", "Planung", "planer", "e-a", { personalnummer: "PNR-101", imSchichtdienst: false }),
    basisPerson("p-plan-jung", "Jana", "Jungplan", "planer", "e-a", { personalnummer: "PNR-102", angelegtAm: GESTERN_ISO, imSchichtdienst: false }),
    basisPerson("p-sv-a", "Sandro", "Alpha", "subplaner", "e-a", { personalnummer: "PNR-103", bereich: "e-a", imSchichtdienst: false }),
    basisPerson("p-sv-b", "Sabine", "Beta", "subplaner", "e-b", { personalnummer: "PNR-104", bereich: "e-b", imSchichtdienst: false }),
    basisPerson("p-br", "Beate", "Rat", "betriebsrat", "e-a", { personalnummer: "PNR-105", imSchichtdienst: false }),
    basisPerson("p-ma-a", "Mina", "Alpha", "mitarbeiter", "e-a", { personalnummer: "PNR-201", urlaubsuebertrag: 5 }),
    basisPerson("p-ma-b", "Moritz", "Beta", "mitarbeiter", "e-b", { personalnummer: "PNR-202" }),
    basisPerson("p-ma-pool", "Pia", "Pool", "mitarbeiter", "e-pool", { personalnummer: "PNR-203" }),
    basisPerson("p-einl-1", "Emil", "Einladung1", "mitarbeiter", "e-a", { personalnummer: "PNR-301" }),
    basisPerson("p-einl-2", "Eva", "Einladung2", "mitarbeiter", "e-a", { personalnummer: "PNR-302" }),
    basisPerson("p-einl-3", "Egon", "Einladung3", "mitarbeiter", "e-a", { personalnummer: "PNR-303" }),
  ];
  return {
    id: M_KERN,
    name: "Synthetischer Kernbetrieb W-OP-77",
    tarif: "basis",
    preisversion: PREISVERSION_2027,
    branche: "pflege",
    pakete: ["pflege"],
    bundesland: BUNDESLAND,
    aktiv: true,
    status: "aktiv",
    anker: ANKER,
    zyklus: { wochen: 1, tage: ["d-f", "d-f", "d-f", "d-f", "d-f", "-", "-"] },
    einstellungen: {
      zeitzone: "Europe/Berlin",
      wochenbeginn: "montag",
      ruhezeit: 11,
      ruhezeitStunden: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      urlaubsanspruch: 30,
      planFreigabePflicht: true,
      branchenmodule: { bereichsplan: { an: true } },
    },
    standorte: [{ id: "st-a", name: "Haus Alpha", bundesland: BUNDESLAND, lat: 50.1109, lon: 8.6821, radius: 200 }],
    einheiten: [
      { id: "e-a", name: "Wohnbereich Alpha", typ: "pflege", aktiv: true, standortId: "st-a", versatz: 0, mitglieder: ["p-leit", "p-zweit", "p-plan-alt", "p-plan-jung", "p-sv-a", "p-br", "p-ma-a", "p-einl-1", "p-einl-2", "p-einl-3"], bereiche: [{ id: "b-a1", name: "Nordflügel", soll: { "d-f": 1 } }] },
      { id: "e-b", name: "Wohnbereich Beta", typ: "pflege", aktiv: true, standortId: "st-a", versatz: 0, mitglieder: ["p-sv-b", "p-ma-b"], bereiche: [{ id: "b-b1", name: "Südflügel", soll: { "d-f": 1 } }] },
      { id: "e-pool", name: "Springpool", typ: "pflege", pool: true, aktiv: true, standortId: "st-a", versatz: 0, mitglieder: ["p-ma-pool"] },
    ],
    dienstarten: [
      { id: "d-f", kurz: "F", name: "Frühdienst", start: "06:00", ende: "14:00", pause: 30, aktiv: true, mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } },
      { id: "d-s", kurz: "S", name: "Spätdienst", start: "14:00", ende: "22:00", pause: 30, aktiv: true, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    ],
    uebergaben: [
      { id: "u-alt-a", datum: D_UEB_ALT, dienstId: "d-f", einheitId: "e-a", lage: "LAGE_ALPHA_GEHEIM", offen: "", vorkommnis: "", material: "", von: "Sandro Alpha", an: "Spätdienst", zeit: `${D_UEB_ALT}T13:55:00.000Z`, personen: ["p-ma-a"], ergaenzungen: [] },
      { id: "u-alt-b", datum: D_UEB_ALT, dienstId: "d-f", einheitId: "e-b", lage: "LAGE_BETA_GEHEIM", offen: "", vorkommnis: "", material: "", von: "Sabine Beta", an: "Spätdienst", zeit: `${D_UEB_ALT}T13:55:00.000Z`, personen: ["p-ma-b"], ergaenzungen: [] },
      { id: "u-alt-pool", datum: D_UEB_ALT, dienstId: "d-f", einheitId: "e-pool", lage: "LAGE_POOL_GEHEIM", offen: "", vorkommnis: "", material: "", von: "Clara Leitung", an: "Spätdienst", zeit: `${D_UEB_ALT}T13:55:00.000Z`, personen: ["p-ma-pool"], ergaenzungen: [] },
    ],
    bereichsPlan: {},
    betriebsmittel: [],
    dienstbuch: [],
    schichtmodelle: [],
    qualifikationen: [],
    personen,
    erfassung: {},
    krankmeldungen: [],
    abwesenheiten: [],
    abweichungen: {},
    anfragen: [],
    nachrichten: [],
    aenderungen: [],
    protokoll: [],
  };
}

function baueKlinikMandant() {
  const personen = [
    basisPerson("kl-leit", "Klara", "Klinik", "leitung", "e-kl-1", { imSchichtdienst: false }),
    basisPerson("kl-plan", "Paul", "Klinikplan", "planer", "e-kl-1", { imSchichtdienst: false }),
    basisPerson("kl-ma1", "Max", "Bereitschaft", "mitarbeiter", "e-kl-1"),
    basisPerson("kl-ma2", "Maja", "Rotation", "mitarbeiter", "e-kl-1"),
  ];
  return {
    id: M_KLINIK,
    name: "Synthetische Klinik W-OP-77",
    tarif: "pro",
    preisversion: PREISVERSION_2027,
    branche: "klinik",
    pakete: ["klinik"],
    bundesland: BUNDESLAND,
    aktiv: true,
    status: "aktiv",
    anker: ANKER,
    zyklus: { wochen: 1, tage: ["d-kl-f", "d-kl-f", "d-kl-f", "d-kl-f", "d-kl-f", "-", "-"] },
    einstellungen: {
      zeitzone: "Europe/Berlin",
      wochenbeginn: "montag",
      ruhezeit: 11,
      ruhezeitStunden: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      urlaubsanspruch: 30,
      branchenmodule: {
        bereitschaftsdienst: { an: true },
        rotation: { an: true },
      },
    },
    standorte: [{ id: "st-kl", name: "Klinikum West", bundesland: BUNDESLAND, lat: 50.1109, lon: 8.6821, radius: 200 }],
    einheiten: [
      { id: "e-kl-1", name: "Station 1", typ: "klinik", aktiv: true, standortId: "st-kl", versatz: 0, mitglieder: personen.map((p) => p.id) },
      { id: "e-kl-2", name: "Station 2", typ: "klinik", aktiv: true, standortId: "st-kl", versatz: 0, mitglieder: [] },
    ],
    dienstarten: [
      { id: "d-kl-f", kurz: "F", name: "Tagdienst", start: "07:00", ende: "15:00", pause: 30, aktiv: true, mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } },
    ],
    bereitschaftStufen: [
      { id: "st-alt", name: "Altstufe BD", art: "bereitschaft", faktor: 0.6, quelle: "TV-Alt 2025" },
    ],
    bereitschaft: {
      [`kl-ma1|${D_BD_ALT}`]: { stufe: "st-alt", beginn: "22:00", ende: "06:00", inanspruchnahmen: [] },
    },
    rotationen: {},
    betriebsmittel: [],
    schichtmodelle: [],
    qualifikationen: [],
    personen,
    erfassung: {},
    krankmeldungen: [],
    abwesenheiten: [],
    abweichungen: {},
    anfragen: [],
    nachrichten: [],
    aenderungen: [],
    protokoll: [],
  };
}

function baueFremdMandant() {
  const personen = [
    basisPerson("fr-leit", "Frieda", "Fremd", "leitung", "e-fr-1", { imSchichtdienst: false }),
    basisPerson("fr-ma", "Frank", "Fremdma", "mitarbeiter", "e-fr-1"),
  ];
  return {
    id: M_FREMD,
    name: "Fremdbetrieb W-OP-77",
    tarif: "basis",
    preisversion: PREISVERSION_2027,
    branche: "pflege",
    pakete: ["pflege"],
    bundesland: BUNDESLAND,
    aktiv: true,
    status: "aktiv",
    anker: ANKER,
    zyklus: { wochen: 1, tage: ["d-fr-f", "d-fr-f", "d-fr-f", "d-fr-f", "d-fr-f", "-", "-"] },
    einstellungen: {
      zeitzone: "Europe/Berlin",
      wochenbeginn: "montag",
      ruhezeit: 11,
      ruhezeitStunden: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      urlaubsanspruch: 30,
    },
    standorte: [{ id: "st-fr", name: "Fremdhaus", bundesland: BUNDESLAND, lat: 50.1109, lon: 8.6821, radius: 200 }],
    einheiten: [{ id: "e-fr-1", name: "Fremdstation", typ: "pflege", aktiv: true, standortId: "st-fr", versatz: 0, mitglieder: personen.map((p) => p.id) }],
    dienstarten: [{ id: "d-fr-f", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, aktiv: true, mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } }],
    schichtmodelle: [],
    qualifikationen: [],
    personen,
    erfassung: {},
    krankmeldungen: [],
    abwesenheiten: [],
    abweichungen: {},
    anfragen: [],
    nachrichten: [],
    aenderungen: [],
    protokoll: [],
  };
}

describe("W-OP-77 Echtserver-Integration Welle 2 (NODE_ENV=production, protokoll-Modus, 12 Kern-Workflows)", () => {
  let workDir = "";
  let datenDir = "";
  let zustandDir = "";
  let pfeffer = "";
  let admin = "";
  /** @type {import("node:child_process").ChildProcess | null} */
  let proc = null;
  let logs = [];
  let basis = "";
  /** @type {Record<string, any>} */
  let k = {};

  async function mitStore(name, fn) {
    const aD = process.env.CENTRIC_DATEN;
    const aA = process.env.CENTRIC_ABLAGE;
    const aP = process.env.CENTRIC_PFEFFER;
    const aZ = process.env.CENTRIC_ZUSTAND;
    process.env.CENTRIC_DATEN = datenDir;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = pfeffer;
    process.env.CENTRIC_ZUSTAND = zustandDir;
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      return await fn(getStore({ name, consistency: "strong" }));
    } finally {
      if (aD === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = aD;
      if (aA === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = aA;
      if (aP === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = aP;
      if (aZ === undefined) delete process.env.CENTRIC_ZUSTAND; else process.env.CENTRIC_ZUSTAND = aZ;
    }
  }

  beforeAll(async () => {
    workDir = mkdtempSync(path.join(tmpdir(), "centric-p1-int2-"));
    datenDir = path.join(workDir, "data");
    zustandDir = path.join(workDir, "zustand");
    const statikDir = path.join(workDir, "statik");
    mkdirSync(datenDir, { recursive: true, mode: 0o700 });
    mkdirSync(zustandDir, { recursive: true, mode: 0o700 });
    mkdirSync(statikDir, { recursive: true, mode: 0o700 });
    writeFileSync(path.join(statikDir, "index.html"), "<!doctype html><title>p1-int-kern-2</title>", "utf8");

    pfeffer = randomBytes(32).toString("base64");
    admin = randomBytes(24).toString("hex");

    const kontenListe = [
      { alias: "leit", raum: RAUM_A, betrieb: 0, mandantId: M_KERN, rolle: "leitung", person: "p-leit", zweifaktor: true },
      { alias: "planerAlt", raum: RAUM_A, betrieb: 0, mandantId: M_KERN, rolle: "planer", person: "p-plan-alt", angelegt: ALT_ISO },
      { alias: "planerJung", raum: RAUM_A, betrieb: 0, mandantId: M_KERN, rolle: "planer", person: "p-plan-jung" },
      { alias: "svA", raum: RAUM_A, betrieb: 0, mandantId: M_KERN, rolle: "subplaner", person: "p-sv-a" },
      { alias: "svB", raum: RAUM_A, betrieb: 0, mandantId: M_KERN, rolle: "subplaner", person: "p-sv-b" },
      { alias: "br", raum: RAUM_A, betrieb: 0, mandantId: M_KERN, rolle: "betriebsrat", person: "p-br" },
      { alias: "brOhne", raum: RAUM_A, betrieb: 0, mandantId: M_KERN, rolle: "betriebsrat", person: null, einheit: null, gruppe: null },
      { alias: "maA", raum: RAUM_A, betrieb: 0, mandantId: M_KERN, rolle: "mitarbeiter", person: "p-ma-a" },
      { alias: "maB", raum: RAUM_A, betrieb: 0, mandantId: M_KERN, rolle: "mitarbeiter", person: "p-ma-b" },
      { alias: "klLeit", raum: RAUM_A, betrieb: 1, mandantId: M_KLINIK, rolle: "leitung", person: "kl-leit", zweifaktor: true },
      { alias: "klPlan", raum: RAUM_A, betrieb: 1, mandantId: M_KLINIK, rolle: "planer", person: "kl-plan" },
      { alias: "klMa1", raum: RAUM_A, betrieb: 1, mandantId: M_KLINIK, rolle: "mitarbeiter", person: "kl-ma1" },
      { alias: "frLeit", raum: RAUM_B, betrieb: 0, mandantId: M_FREMD, rolle: "leitung", person: "fr-leit", zweifaktor: true },
      { alias: "betreiber1", raum: RAUM_A, betrieb: 0, mandantId: null, rolle: "betreiber", person: null, zweifaktor: true },
      { alias: "betreiber2", raum: RAUM_A, betrieb: 0, mandantId: null, rolle: "betreiber", person: null, zweifaktor: true },
      { alias: "betreiber3", raum: RAUM_A, betrieb: 0, mandantId: null, rolle: "betreiber", person: null, zweifaktor: true },
      { alias: "betreiber4", raum: RAUM_A, betrieb: 0, mandantId: null, rolle: "betreiber", person: null, zweifaktor: true },
      { alias: "betreiber5", raum: RAUM_A, betrieb: 0, mandantId: null, rolle: "betreiber", person: null, zweifaktor: true },
    ];

    await mitStore("centric", async (store) => {
      const { bestandSchreiben } = await import("../server/lib/bestand.mjs");
      const { kontoSchreiben } = await import("../server/lib/konten.mjs");
      const { ablageSchluessel } = await import("../server/lib/codes.mjs");

      await bestandSchreiben(store, RAUM_A, { version: BESTAND_VERSION, mandanten: [baueKernMandant(), baueKlinikMandant()], rechnungen: [] }, { durch: "W-OP-77 Seed A" });
      await bestandSchreiben(store, RAUM_B, { version: BESTAND_VERSION, mandanten: [baueFremdMandant()], rechnungen: [] }, { durch: "W-OP-77 Seed B" });

      for (const def of kontenListe) {
        const code = zufallscode();
        const schluessel = ablageSchluessel(code);
        k[def.alias] = { ...def, code, schluessel, geheimnis: "", letzterSchritt: -1, token: "" };
        await kontoSchreiben(store, schluessel, {
          name: `QA ${def.alias}`,
          bestand: def.raum,
          rolle: def.rolle,
          person: def.person,
          betrieb: def.betrieb,
          mandantId: def.mandantId,
          demo: false,
          ...(def.alias === "brOhne" ? { einheit: null, gruppe: null } : {}),
          angelegt: def.angelegt || `${GESTERN}T06:00:00.000Z`,
        });
      }

      // Für p-plan-alt (08.04): Zweiter Faktor seit >= 30 Tagen aktiv.
      const fid = rollenZweifaktorId(k.planerAlt.schluessel);
      await store.setJSON(`zweifaktor:${fid}`, {
        stand: "aktiv",
        geheimnis: verschluesseln(Buffer.from(`qa-secret-${fid.slice(0, 12)}`), fid),
        generation: 1,
        aktiviert: ALT_ISO,
      });
    });

    const stoppen = async () => {
      if (!proc) return;
      const p = proc;
      proc = null;
      if (p.exitCode === null) {
        p.kill("SIGTERM");
        await new Promise((res) => {
          const t = setTimeout(() => {
            try { p.kill("SIGKILL"); } catch { /* weg */ }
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
        CENTRIC_TARIFDURCHSETZUNG: "protokoll",
        CENTRIC_BR_GELTUNG_SERVER: "true",
        CENTRIC_EINLADUNG_STAPEL: "true",
        CENTRIC_VERTRAGSDATEN: "true",
        CENTRIC_REGELREGISTER_SCHREIBEN: "true",
        CENTRIC_LOHN_FREIGABE_PERSON: "true",
      };
      delete env.LEGAL_RELEASE;

      logs = [];
      const child = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, env, stdio: ["ignore", "pipe", "pipe"] });
      proc = child;
      child.stdout.on("data", (d) => logs.push(String(d)));
      child.stderr.on("data", (d) => logs.push(String(d)));

      let gesund = false;
      for (let i = 0; i < 120 && !gesund; i++) {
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
      throw new Error(`server.mjs (production) startet nicht auf ${url}. Logs:\n${logText.slice(-1800)}`);
    }

    for (const alias of ["leit", "klLeit", "frLeit", "betreiber1", "betreiber2", "betreiber3", "betreiber4", "betreiber5"]) {
      await richte2FAEinUndMeldeAn(basis, k[alias]);
    }
    for (const alias of ["svA", "svB", "br", "brOhne", "maA", "maB", "planerJung", "klPlan", "klMa1"]) {
      k[alias].token = await anmelden(basis, k[alias].code);
    }
  }, 90000);

  afterAll(async () => {
    if (proc && proc.exitCode === null) {
      const p = proc;
      p.kill("SIGTERM");
      await new Promise((res) => {
        const t = setTimeout(() => {
          try { p.kill("SIGKILL"); } catch { /* weg */ }
          res(undefined);
        }, 4000);
        p.once("exit", () => { clearTimeout(t); res(undefined); });
      });
    }
    proc = null;
    if (workDir) {
      try { rmSync(workDir, { recursive: true, force: true }); } catch { /* weg */ }
    }
  });

  it("1. 03.07 Einladungen & Zugangscodes / Stapeleinladung: Roundtrip, Einmaligkeit, Widerruf & Mandantentrennung", async () => {
    // Unauth & Rollen-403
    expect((await api(basis, "/api/einladung", { methode: "POST", body: { personId: "p-einl-1" } })).status).toBe(401);
    for (const tok of [k.maA.token, k.svA.token, k.br.token]) {
      expect((await api(basis, "/api/einladung", { methode: "POST", token: tok, body: { personId: "p-einl-1" } })).status).toBe(403);
      expect((await api(basis, "/api/einladung/liste", { methode: "POST", token: tok, body: {} })).status).toBe(403);
      expect((await api(basis, "/api/einladung/stapel", { methode: "POST", token: tok, body: { aktion: "vorschau" } })).status).toBe(403);
    }

    // Mandantentrennung: fremde Person nicht einladbar
    const fremdVersuch = await api(basis, "/api/einladung", {
      methode: "POST",
      token: k.leit.token,
      body: { personId: "fr-ma", bestaetigung: {} },
    });
    expect(fremdVersuch.status, fremdVersuch.text).toBe(404);

    // Einladung 1 ausstellen (frische 2FA-Anmeldung genügt als frischeBestaetigung)
    const e1 = await api(basis, "/api/einladung", {
      methode: "POST",
      token: k.leit.token,
      body: { personId: "p-einl-1", bestaetigung: {} },
    });
    expect(e1.status, e1.text).toBe(200);
    expect(e1.data.ok).toBe(true);
    expect(typeof e1.data.einladung).toBe("string");
    expect(e1.data.rolle).toBe("mitarbeiter");

    // Liste & Zugangsliste zeigen nur Metadaten (nie das Token), Mandant B sieht nichts
    const listeA = await api(basis, "/api/einladung/liste", { methode: "POST", token: k.leit.token, body: {} });
    expect(listeA.status, listeA.text).toBe(200);
    expect(listeA.text).not.toContain(e1.data.einladung);
    expect(listeA.data.einladungen.some((x) => x.id === e1.data.id && x.status === "offen")).toBe(true);

    const zugaengeA = await api(basis, "/api/einladung/zugaenge", { methode: "POST", token: k.leit.token, body: {} });
    expect(zugaengeA.status, zugaengeA.text).toBe(200);
    expect(zugaengeA.text).not.toContain(e1.data.einladung);
    expect(zugaengeA.text).not.toContain(k.maA.code);

    const listeB = await api(basis, "/api/einladung/liste", { methode: "POST", token: k.frLeit.token, body: {} });
    expect(listeB.status, listeB.text).toBe(200);
    expect(listeB.data.einladungen).toEqual([]);
    const fremdWid = await api(basis, "/api/einladung/widerrufen", {
      methode: "POST",
      token: k.frLeit.token,
      body: { id: e1.data.id },
    });
    expect(fremdWid.status).toBeGreaterThanOrEqual(403);

    // Einlösen: genau einmal, danach 410
    const an1 = await api(basis, "/api/einladung/annehmen", {
      methode: "POST",
      body: { einladung: e1.data.einladung },
    });
    expect(an1.status, an1.text).toBe(200);
    expect(an1.data.ok).toBe(true);
    expect(an1.data.rolle).toBe("mitarbeiter");
    expect(typeof an1.data.zugangscode).toBe("string");

    const replay = await api(basis, "/api/einladung/annehmen", {
      methode: "POST",
      body: { einladung: e1.data.einladung },
    });
    expect(replay.status, replay.text).toBe(410);

    // Neuer Zugangscode funktioniert nur im eigenen Mandanten
    const tokNeu = await anmelden(basis, an1.data.zugangscode);
    const bNeu = await bestandLaden(basis, tokNeu, M_KERN);
    expect(bNeu.bestand.mandanten.map((m) => m.id)).toEqual([M_KERN]);

    // Einladung 2 ausstellen & widerrufen -> danach 410
    const e2 = await api(basis, "/api/einladung", {
      methode: "POST",
      token: k.leit.token,
      body: { personId: "p-einl-2", bestaetigung: {} },
    });
    expect(e2.status, e2.text).toBe(200);
    const wid = await api(basis, "/api/einladung/widerrufen", {
      methode: "POST",
      token: k.leit.token,
      body: { id: e2.data.id },
    });
    expect(wid.status, wid.text).toBe(200);
    expect(wid.data.widerrufen).toBe(true);

    const an2 = await api(basis, "/api/einladung/annehmen", {
      methode: "POST",
      body: { einladung: e2.data.einladung },
    });
    expect(an2.status, an2.text).toBe(410);

    // Stapeleinladung (CENTRIC_EINLADUNG_STAPEL=true): Vorschau, Start (Vorschaumodus ohne SMTP), Status & Abbruch
    const stVor = await api(basis, "/api/einladung/stapel", {
      methode: "POST",
      token: k.leit.token,
      body: { aktion: "vorschau" },
    });
    expect(stVor.status, stVor.text).toBe(200);
    expect(stVor.data.ok).toBe(true);
    expect(stVor.data.personen.some((p) => p.id === "p-einl-3")).toBe(true);

    const stStart = await api(basis, "/api/einladung/stapel", {
      methode: "POST",
      token: k.leit.token,
      body: { aktion: "start", personIds: ["p-einl-3"], bestaetigung: {} },
    });
    expect(stStart.status, stStart.text).toBe(200);
    expect(stStart.data.ok).toBe(true);

    const stStatus = await api(basis, "/api/einladung/stapel", {
      methode: "POST",
      token: k.leit.token,
      body: { aktion: "status" },
    });
    expect(stStatus.status, stStatus.text).toBe(200);
    expect(stStatus.data.stapel).toBeTruthy();

    const stAbb = await api(basis, "/api/einladung/stapel", {
      methode: "POST",
      token: k.leit.token,
      body: { aktion: "abbrechen" },
    });
    expect(stAbb.status, stAbb.text).toBe(200);
    expect(stAbb.data.ok).toBe(true);
  }, 60000);

  it("2. 04.04 Datenraum löschen & Vertragsstatusverwaltung (production): 2FA-Betreiber, fail-closed Schutz & Mandantentrennung", async () => {
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);

    // Unauth & Nicht-Betreiber fail-closed
    expect((await api(basis, "/api/vertraege")).status).toBe(401);
    expect((await api(basis, "/api/regelregister")).status).toBe(401);
    expect((await api(basis, `/api/raum-loeschen-vorschau?bestand=${RAUM_B}`)).status).toBe(403);
    expect((await api(basis, "/api/raum-loeschen", { methode: "POST", body: { bestand: RAUM_B } })).status).toBe(403);
    for (const tok of [k.leit.token, k.maA.token, k.br.token]) {
      expect((await api(basis, "/api/vertraege", { token: tok })).status).toBe(403);
      expect((await api(basis, "/api/vertrag-aendern", { methode: "POST", token: tok, body: { aktion: "anlegen", raum: RAUM_A, mandantId: M_KERN } })).status).toBe(403);
      expect((await api(basis, "/api/regelregister", { token: tok })).status).toBe(403);
      expect((await api(basis, `/api/raum-loeschen-vorschau?bestand=${RAUM_B}`, { token: tok })).status).toBe(403);
      expect((await api(basis, "/api/raum-loeschen", { methode: "POST", token: tok, body: { bestand: RAUM_B, bestaetigung: `KUNDENRAUM ${RAUM_B}` } })).status).toBe(403);
    }

    const reg = await api(basis, "/api/regelregister", { token: k.betreiber1.token });
    expect(reg.status, reg.text).toBe(200);
    expect(reg.data.loeschwirkung).toEqual({ freigegeben: false });

    // Falscher TOTP -> 401
    expect((await api(basis, "/api/vertrag-aendern", {
      methode: "POST",
      token: k.betreiber1.token,
      body: { aktion: "anlegen", raum: RAUM_A, mandantId: M_KERN, zweifaktor: "000000" },
    })).status).toBe(401);

    // Lebenszyklus anlegen -> aktiv -> gekuendigt -> vertragsende (ohne Löschung)
    const anl = await api(basis, "/api/vertrag-aendern", {
      methode: "POST",
      token: k.betreiber1.token,
      body: { aktion: "anlegen", raum: RAUM_A, mandantId: M_KERN, zweifaktor: naechsterTotp(k.betreiber1) },
    });
    expect(anl.status, anl.text).toBe(200);
    expect(anl.data.vertrag.status).toBe("testbetrieb");
    expect(anl.data.folge.loeschung).toBe(false);
    expect(existsSync(path.join(zustandDir, VERTRAG_ANKER_DATEI))).toBe(true);

    const dup = await api(basis, "/api/vertrag-aendern", {
      methode: "POST",
      token: k.betreiber2.token,
      body: { aktion: "anlegen", raum: RAUM_A, mandantId: M_KERN, zweifaktor: "000000" },
    });
    expect(dup.status).toBe(409);
    expect(dup.data.code).toBe("VERTRAG_VORHANDEN");

    const unerlaubt = await api(basis, "/api/vertrag-aendern", {
      methode: "POST",
      token: k.betreiber2.token,
      body: { aktion: "wechseln", raum: RAUM_A, mandantId: M_KERN, nach: "abgeschlossen", am: STICHTAG, vermerk: "Direktsprung", zweifaktor: "000000" },
    });
    expect(unerlaubt.status).toBe(409);
    expect(unerlaubt.data.code).toBe("UEBERGANG");

    expect((await api(basis, "/api/vertrag-aendern", {
      methode: "POST",
      token: k.betreiber2.token,
      body: { aktion: "wechseln", raum: RAUM_A, mandantId: M_KERN, nach: "aktiv", am: STICHTAG, vertragsbeginn: STICHTAG, vermerk: "Aktivierung W-OP-77", zweifaktor: naechsterTotp(k.betreiber2) },
    })).status).toBe(200);
    expect((await api(basis, "/api/vertrag-aendern", {
      methode: "POST",
      token: k.betreiber3.token,
      body: { aktion: "wechseln", raum: RAUM_A, mandantId: M_KERN, nach: "gekuendigt", am: STICHTAG, vertragsendeAm: STICHTAG, vermerk: "Kündigung W-OP-77", zweifaktor: naechsterTotp(k.betreiber3) },
    })).status).toBe(200);
    const ende = await api(basis, "/api/vertrag-aendern", {
      methode: "POST",
      token: k.betreiber4.token,
      body: { aktion: "wechseln", raum: RAUM_A, mandantId: M_KERN, nach: "vertragsende", am: STICHTAG, vermerk: "Vertragsende ohne Löschung", zweifaktor: naechsterTotp(k.betreiber4) },
    });
    expect(ende.status, ende.text).toBe(200);
    expect(ende.data.folge.loeschung).toBe(false);

    // Mandantentrennung: RAUM_B unberührt, RAUM_A weiter lesbar
    const listeV = await api(basis, "/api/vertraege", { token: k.betreiber1.token });
    expect(listeV.status).toBe(200);
    expect(listeV.data.vertraege).toContainEqual({ raum: RAUM_A, mandantId: M_KERN, status: "vertragsende" });
    expect(listeV.data.vertraege.some((v) => v.raum === RAUM_B)).toBe(false);
    expect((await api(basis, "/api/bestand", { token: k.leit.token })).status).toBe(200);

    // Eigener Raum gesperrt; Wegwerfraum mit Vorschau-Hash & exakter Bestätigung löschbar
    expect((await api(basis, `/api/raum-loeschen-vorschau?bestand=${RAUM_A}`, { token: k.betreiber1.token })).status).toBe(400);
    const weg = await api(basis, "/api/bestand-anlegen", {
      methode: "POST",
      token: k.betreiber1.token,
      body: { vorlage: "leer", neu: true, name: "Wegwerfraum W-OP-77", branche: "pflege" },
    });
    expect(weg.status, weg.text).toBe(200);
    const wegRaum = weg.data.bestand;
    const vor = await api(basis, `/api/raum-loeschen-vorschau?bestand=${wegRaum}`, { token: k.betreiber1.token });
    expect(vor.status, vor.text).toBe(200);
    expect((await api(basis, "/api/raum-loeschen", { methode: "POST", token: k.betreiber1.token, body: { bestand: wegRaum, bestaetigung: vor.data.bestaetigung } })).data.code).toBe("vorschau_noetig");
    expect((await api(basis, "/api/raum-loeschen", { methode: "POST", token: k.betreiber1.token, body: { bestand: wegRaum, bestaetigung: wegRaum, vorschau: vor.data.stand } })).status).toBe(400);
    expect((await api(basis, "/api/raum-loeschen", { methode: "POST", token: k.betreiber1.token, body: { bestand: wegRaum, bestaetigung: vor.data.bestaetigung, vorschau: "0".repeat(64) } })).data.code).toBe("vorschau_veraltet");
    const del = await api(basis, "/api/raum-loeschen", { methode: "POST", token: k.betreiber1.token, body: { bestand: wegRaum, bestaetigung: vor.data.bestaetigung, vorschau: vor.data.stand } });
    expect(del.status, del.text).toBe(200);
    const nach = await api(basis, `/api/raum-loeschen-vorschau?bestand=${wegRaum}`, { token: k.betreiber1.token });
    expect(nach.data.umfang.betriebe).toBe(0);
    expect((await api(basis, "/api/bestand", { token: k.frLeit.token })).status).toBe(200);
  }, 60000);

  it("3. 08.02 Bereichsbindung SV & BR-Geltungsbereich: Bereichsfilter, Schreibschutz & BR nur lesend ohne PII-Leaks", async () => {
    // SV Alpha sieht Arbeitsdaten nur für eigene Einheit e-a (fremde Personen höchstens minimal ohne PII/Daten, kein RAUM_B)
    const svSicht = await bestandLaden(basis, k.svA.token, M_KERN);
    const svIds = svSicht.mandant.personen.map((p) => p.id);
    expect(svIds).toContain("p-ma-a");
    expect(svIds).not.toContain("fr-ma");
    const svPmaB = svSicht.mandant.personen.find((p) => p.id === "p-ma-b");
    if (svPmaB) {
      expect(svPmaB.email).toBeUndefined();
      expect(svPmaB.personalnummer).toBeUndefined();
    }
    expect(svSicht.raw.text).not.toContain("ma.b@example.invalid");
    expect(svSicht.raw.text).not.toContain("PNR-202");
    expect(svSicht.raw.text).not.toContain("LAGE_BETA_GEHEIM");
    expect(svSicht.raw.text).not.toContain("LAGE_POOL_GEHEIM");

    // SV Alpha plant im eigenen Bereich -> 200
    const svOk = await bestandSpeichern(basis, k.svA.token, mitMandant(svSicht.bestand, M_KERN, (m) => ({
      ...m,
      abweichungen: { ...m.abweichungen, [`p-ma-a|${D_PLAN_OK}`]: "d-s" },
    })), svSicht.etag);
    expect(svOk.status, svOk.text).toBe(200);

    // SV Alpha versucht fremde Einheit e-b zu schreiben -> abgelehnt oder wirkungslos
    const svNeu = await bestandLaden(basis, k.svA.token, M_KERN);
    const svFremd = await bestandSpeichern(basis, k.svA.token, mitMandant(svNeu.bestand, M_KERN, (m) => ({
      ...m,
      abweichungen: { ...m.abweichungen, [`p-ma-b|${D_PLAN_OK}`]: "d-s" },
    })), svNeu.etag);
    expect([200, 403]).toContain(svFremd.status);
    const leitPruef = await bestandLaden(basis, k.leit.token, M_KERN);
    expect(leitPruef.mandant.abweichungen[`p-ma-a|${D_PLAN_OK}`]).toBe("d-s");
    expect(leitPruef.mandant.abweichungen[`p-ma-b|${D_PLAN_OK}`]).toBeUndefined();

    // Persönlicher BR: nur lesend, keine unbefugten Personenfelder
    const brSicht = await bestandLaden(basis, k.br.token, M_KERN);
    expect(brSicht.raw.text).not.toContain("ma.a@example.invalid");
    expect(brSicht.raw.text).not.toContain("PNR-201");
    expect(brSicht.raw.text).not.toContain("LAGE_ALPHA_GEHEIM");
    const brWrite = await bestandSpeichern(basis, k.br.token, mitMandant(brSicht.bestand, M_KERN, (m) => ({
      ...m,
      name: "BR darf nicht schreiben",
    })), brSicht.etag);
    expect(brWrite.status).toBe(403);

    // BR ohne Person mit CENTRIC_BR_GELTUNG_SERVER=true: ohne Einräumung keine Einzelpersonendaten
    const brOhneVor = await bestandLaden(basis, k.brOhne.token, M_KERN);
    expect(brOhneVor.raw.data.brGeltungServer).toBe(true);
    expect(Object.keys(brOhneVor.mandant.abweichungen || {})).toEqual([]);
    expect(brOhneVor.raw.text).not.toContain("ma.a@example.invalid");

    // Leitung setzt Geltungsbereich für brOhne auf e-a (Nicht-Leitung 403, ungültige Einheit 400)
    const kurzBr = k.brOhne.schluessel.slice(-8);
    expect((await api(basis, "/api/zugang-br-einheit", { methode: "POST", token: k.svA.token, body: { kennung: kurzBr, einheit: "e-a" } })).status).toBe(403);
    const brBad = await api(basis, "/api/zugang-br-einheit", { methode: "POST", token: k.leit.token, body: { kennung: kurzBr, einheit: "e-gibts-nicht" } });
    expect(brBad.status).toBe(400);
    expect(brBad.data.code).toBe("BR_EINHEIT_UNGUELTIG");

    const brSet = await api(basis, "/api/zugang-br-einheit", { methode: "POST", token: k.leit.token, body: { kennung: kurzBr, einheit: "e-a" } });
    expect(brSet.status, brSet.text).toBe(200);
    expect(brSet.data).toMatchObject({ ok: true, einheit: "e-a" });
    expect(brSet.data.beendet).toBeGreaterThanOrEqual(1);

    // Alte Sitzung beendet (401), neue Sitzung sieht e-a, aber nicht e-b
    expect((await api(basis, "/api/bestand", { token: k.brOhne.token })).status).toBe(401);
    const brNeuTok = await anmelden(basis, k.brOhne.code);
    const brNach = await bestandLaden(basis, brNeuTok, M_KERN);
    const brNachIds = brNach.mandant.personen.map((p) => p.id);
    expect(brNachIds).toContain("p-ma-a");
    expect(brNachIds).not.toContain("p-ma-b");
    expect(brNach.raw.text).not.toContain("ma.a@example.invalid");
    expect(brNach.raw.text).not.toContain("LAGE_ALPHA_GEHEIM");

    // BR-Auswertung nur für BR (200/202), nicht für MA/SV
    const brAus = await api(basis, "/api/br-auswertung", { token: k.br.token });
    expect([200, 202]).toContain(brAus.status);
    expect((await api(basis, "/api/br-auswertung", { token: k.maA.token })).status).toBe(403);
    expect((await api(basis, "/api/br-auswertung", { token: k.svA.token })).status).toBe(403);
  }, 60000);

  it("4. 08.03 Serverseitige Tarif-/Paket-Durchsetzung (protokoll): keine Blockade, Shadow-Header & PII-freie Telemetrie", async () => {
    // m-kern ist Tarif "basis" (PREISVERSION_2027); T6 (betriebsmittel) benötigt "pro".
    const vor = await bestandLaden(basis, k.leit.token, M_KERN);
    const putBasis = await bestandSpeichern(basis, k.leit.token, mitMandant(vor.bestand, M_KERN, (m) => ({
      ...m,
      betriebsmittel: [{ id: "bm-1", name: "Messgerät 1", art: "geraet" }],
    })), vor.etag);
    // Im protokoll-Modus: keine harte Blockade (HTTP 200), aber Kennzeichnung im Header!
    expect(putBasis.status, putBasis.text).toBe(200);
    expect(putBasis.headers.get("x-centric-tarif-pruefung")).toBe("waere-blockiert");

    // Persistenz prüfen
    const nach = await bestandLaden(basis, k.leit.token, M_KERN);
    expect(nach.mandant.betriebsmittel.map((b) => b.id)).toEqual(["bm-1"]);

    // PII-/Mandanten-freie Shadow-Telemetrie in centric-spur prüfen
    const tagUtc = new Date().toISOString().slice(0, 10);
    const shadowZeilen = await mitStore("centric-spur", async (spurStore) => {
      const liste = await spurStore.list({ prefix: `${tagUtc}/schreiben/` });
      const treffer = [];
      for (const blob of liste.blobs || []) {
        const z = await spurStore.get(blob.key, { type: "json" });
        if (z && z.kennung === "tarif-shadow") treffer.push(z);
      }
      return treffer;
    });
    expect(shadowZeilen.length).toBeGreaterThanOrEqual(1);
    const zT6 = shadowZeilen.find((z) => String(z.zusatz || "").includes("T6"));
    expect(zT6).toBeTruthy();
    expect(zT6.ausgang).toBe("waere-blockiert");
    expect(zT6.zusatz).toContain("TARIF_FUNKTION_NICHT_ENTHALTEN");
    expect(zT6.person).toBeUndefined();
    expect(zT6.mandantId).toBeUndefined();
    expect(JSON.stringify(zT6)).not.toContain(M_KERN);
    expect(JSON.stringify(zT6)).not.toContain("p-leit");

    // Entfernen (modus: "entfernen") ist stets erlaubt und erzeugt keinen Shadow-Hinweis
    const putEntf = await bestandSpeichern(basis, k.leit.token, mitMandant(nach.bestand, M_KERN, (m) => ({
      ...m,
      betriebsmittel: [],
    })), nach.etag);
    expect(putEntf.status, putEntf.text).toBe(200);
    expect(putEntf.headers.get("x-centric-tarif-pruefung")).toBeNull();

    // Vergleich: m-klinik ist Tarif "pro" -> kein Shadow-Hinweis für T6
    const klVor = await bestandLaden(basis, k.klLeit.token, M_KLINIK);
    const klPut = await bestandSpeichern(basis, k.klLeit.token, mitMandant(klVor.bestand, M_KLINIK, (m) => ({
      ...m,
      betriebsmittel: [{ id: "bm-kl-1", name: "Monitor 1", art: "geraet" }],
    })), klVor.etag);
    expect(klPut.status, klPut.text).toBe(200);
    expect(klPut.headers.get("x-centric-tarif-pruefung")).toBeNull();
  }, 60000);

  it("5. 08.04 Einzelrecht Lohnfreigabe & Identitätsklärung (production): Rollen-403, Selbst-/Zweitidentitäts-Sperre & Betreiberansicht", async () => {
    // Fehlende Rechte -> 403 (inkl. planerJung ohne org.edit; planerAlt ist mit 2FA >= 30d hinterlegt)
    for (const tok of [k.maA.token, k.svA.token, k.br.token, k.planerJung.token]) {
      expect((await api(basis, "/api/lohnfreigabe-recht", { methode: "POST", token: tok, body: { personId: "p-plan-alt", erteilen: true } })).status).toBe(403);
    }
    expect((await api(basis, "/api/lohnfreigabe-wartend", { token: k.leit.token })).status).toBe(403);
    expect((await api(basis, "/api/identitaetsklaerungen", { token: k.leit.token })).status).toBe(403);

    // Mandantentrennung: fremde Leitung kann p-plan-alt nicht erreichen
    expect((await api(basis, "/api/lohnfreigabe-recht", { methode: "POST", token: k.frLeit.token, body: { personId: "p-plan-alt", erteilen: true } })).status).toBe(404);

    // Selbstfreigabe, Zweitidentität & zu junges Konto -> 409
    expect((await api(basis, "/api/lohnfreigabe-recht", { methode: "POST", token: k.leit.token, body: { personId: "p-leit", erteilen: true } })).data.code).toBe("EINZELRECHT_ZIEL");
    expect((await api(basis, "/api/lohnfreigabe-recht", { methode: "POST", token: k.leit.token, body: { personId: "p-zweit", erteilen: true } })).data.code).toBe("EINZELRECHT_ZIEL");
    expect((await api(basis, "/api/lohnfreigabe-recht", { methode: "POST", token: k.leit.token, body: { personId: "p-plan-jung", erteilen: true } })).data.code).toBe("EINZELRECHT_ZU_FRUEH");

    // Berechtigte Erteilung -> wartet auf Betreiberfreigabe (nur 1 Leitung)
    const ert = await api(basis, "/api/lohnfreigabe-recht", { methode: "POST", token: k.leit.token, body: { personId: "p-plan-alt", erteilen: true } });
    expect(ert.status, ert.text).toBe(200);
    expect(ert.data.ereignis.betreiberFreigabe).toBe("ausstehend");
    const kennung = ert.data.ereignis.kennung;
    expect(kennung).toMatch(/^lf-[0-9a-f]{24}$/);

    // Betreiber sieht nur Kennung, keine Namen/Personen-IDs
    const wart = await api(basis, "/api/lohnfreigabe-wartend", { token: k.betreiber5.token });
    expect(wart.status, wart.text).toBe(200);
    expect(wart.data.vergaben.some((v) => v.kennung === kennung && v.stand === "wartet")).toBe(true);
    expect(wart.text).not.toContain("Petra");
    expect(wart.text).not.toContain("p-plan-alt");

    // Freigabeansicht: Nicht-Betreiber 403, falscher TOTP 401, richtiger TOTP 200
    expect((await api(basis, "/api/lohnfreigabe-freigabeansicht", { methode: "POST", token: k.leit.token, body: { mandantId: M_KERN, kennung, zweifaktor: "000000" } })).status).toBe(403);
    expect((await api(basis, "/api/lohnfreigabe-freigabeansicht", { methode: "POST", token: k.betreiber5.token, body: { mandantId: M_KERN, kennung, zweifaktor: "000000" } })).status).toBe(401);
    const ans = await api(basis, "/api/lohnfreigabe-freigabeansicht", {
      methode: "POST",
      token: k.betreiber5.token,
      body: { mandantId: M_KERN, kennung, zweifaktor: naechsterTotp(k.betreiber5) },
    });
    expect(ans.status, ans.text).toBe(200);
    expect(ans.data.person.name).toBe("Petra Planung");

    const kl = await api(basis, "/api/identitaetsklaerungen", { token: k.betreiber5.token });
    expect(kl.status, kl.text).toBe(200);
    expect(Array.isArray(kl.data.betriebe)).toBe(true);

    // Entzug -> aus Warteliste verschwunden
    const ent = await api(basis, "/api/lohnfreigabe-recht", { methode: "POST", token: k.leit.token, body: { personId: "p-plan-alt", erteilen: false } });
    expect(ent.status, ent.text).toBe(200);
    const wartNach = await api(basis, "/api/lohnfreigabe-wartend", { token: k.betreiber5.token });
    expect(wartNach.data.vergaben.some((v) => v.kennung === kennung)).toBe(false);
  }, 60000);

  it("6. 11.03 Bereitschaftsdienst / Rufbereitschaft mit Anrechnung: PUT/GET-Roundtrip, Rollen-/Validierungs-/Bindungsschutz", async () => {
    // Paket-/Modulgrenze: m-kern hat kein Paket "klinik" -> Abweisung
    const kernVor = await bestandLaden(basis, k.leit.token, M_KERN);
    const kernBd = await bestandSpeichern(basis, k.leit.token, mitMandant(kernVor.bestand, M_KERN, (m) => ({
      ...m,
      bereitschaftStufen: [{ id: "st-x", name: "Test", art: "bereitschaft", faktor: 0.5 }],
    })), kernVor.etag);
    expect(kernBd.status).toBeGreaterThanOrEqual(400);

    // Rollen: Planer/MA dürfen keine bereitschaftStufen ändern
    const klPlanVor = await bestandLaden(basis, k.klPlan.token, M_KLINIK);
    expect((await bestandSpeichern(basis, k.klPlan.token, mitMandant(klPlanVor.bestand, M_KLINIK, (m) => ({
      ...m,
      bereitschaftStufen: [...(m.bereitschaftStufen || []), { id: "st-p", name: "Unerlaubt", art: "bereitschaft", faktor: 0.5 }],
    })), klPlanVor.etag)).status).toBe(403);

    const klMaVor = await bestandLaden(basis, k.klMa1.token, M_KLINIK);
    const klMaBd = await bestandSpeichern(basis, k.klMa1.token, mitMandant(klMaVor.bestand, M_KLINIK, (m) => ({
      ...m,
      bereitschaft: { ...(m.bereitschaft || {}), [`kl-ma1|${D_BD}`]: { stufe: "st-alt", beginn: "22:00", ende: "06:00", inanspruchnahmen: [] } },
    })), klMaVor.etag);
    // Mitarbeiter-PUT verwirft bereitschaft still (200) oder weist ab (403) — gespeichert darf nichts sein.
    expect([200, 403]).toContain(klMaBd.status);
    const klNachMa = await bestandLaden(basis, k.klLeit.token, M_KLINIK);
    expect(klNachMa.mandant.bereitschaft?.[`kl-ma1|${D_BD}`]).toBeUndefined();

    // Validierung: Faktor > 1 & Inanspruchnahme außerhalb Fenster
    const klVor = await bestandLaden(basis, k.klLeit.token, M_KLINIK);
    expect((await bestandSpeichern(basis, k.klLeit.token, mitMandant(klVor.bestand, M_KLINIK, (m) => ({
      ...m,
      bereitschaftStufen: [...m.bereitschaftStufen, { id: "st-bad", name: "Kaputt", art: "bereitschaft", faktor: 1.5 }],
    })), klVor.etag)).status).toBeGreaterThanOrEqual(400);

    // Unveränderlichkeit einer bereits an einen vergangenen Dienst gebundenen Stufe (st-alt auf GESTERN)
    expect((await bestandSpeichern(basis, k.klLeit.token, mitMandant(klVor.bestand, M_KLINIK, (m) => ({
      ...m,
      bereitschaftStufen: m.bereitschaftStufen.map((s) => (s.id === "st-alt" ? { ...s, faktor: 0.9 } : s)),
    })), klVor.etag)).status).toBeGreaterThanOrEqual(400);

    // Gültiger Roundtrip: Bereitschaft (0.75) + Rufbereitschaft (0.125) mit überlappenden Inanspruchnahmen
    const stBd = { id: "st-bd", name: "BD Stufe 1", art: "bereitschaft", faktor: 0.75, quelle: "TV-QA 2026" };
    const stRb = { id: "st-rb", name: "Rufbereitschaft 1", art: "rufbereitschaft", faktor: 0.125, quelle: "TV-QA 2026" };
    const eBd = { stufe: "st-bd", beginn: "22:00", ende: "06:00", inanspruchnahmen: [] };
    const eRb = { stufe: "st-rb", beginn: "18:00", ende: "06:00", inanspruchnahmen: [{ von: "20:00", bis: "22:00" }, { von: "21:00", bis: "23:00" }] };

    const badInan = await bestandSpeichern(basis, k.klLeit.token, mitMandant(klVor.bestand, M_KLINIK, (m) => ({
      ...m,
      bereitschaftStufen: [...m.bereitschaftStufen, stRb],
      bereitschaft: { ...m.bereitschaft, [`kl-ma2|${D_BD}`]: { stufe: "st-rb", beginn: "18:00", ende: "06:00", inanspruchnahmen: [{ von: "12:00", bis: "13:00" }] } },
    })), klVor.etag);
    expect(badInan.status).toBeGreaterThanOrEqual(400);

    const okPut = await bestandSpeichern(basis, k.klLeit.token, mitMandant(klVor.bestand, M_KLINIK, (m) => ({
      ...m,
      bereitschaftStufen: [...m.bereitschaftStufen, stBd, stRb],
      bereitschaft: { ...m.bereitschaft, [`kl-ma1|${D_BD}`]: eBd, [`kl-ma2|${D_BD}`]: eRb },
    })), klVor.etag);
    expect(okPut.status, okPut.text).toBe(200);

    // Reload-Konsistenz & Anrechnung (Vereinigung überlappender Inanspruchnahmen: 20–23 Uhr = 180 min)
    const klNach = await bestandLaden(basis, k.klLeit.token, M_KLINIK);
    expect(klNach.mandant.bereitschaft[`kl-ma1|${D_BD}`]).toEqual(eBd);
    expect(klNach.mandant.bereitschaft[`kl-ma2|${D_BD}`]).toEqual(eRb);
    expect(bereitschaftAnrechnung(klNach.mandant.bereitschaft[`kl-ma1|${D_BD}`], stBd)).toEqual({
      dauerMinuten: 480, arbeitszeitMinuten: 480, verguetungsMinuten: 360, status: "ok",
    });
    expect(bereitschaftAnrechnung(klNach.mandant.bereitschaft[`kl-ma2|${D_BD}`], stRb)).toEqual({
      dauerMinuten: 720, arbeitszeitMinuten: 180, verguetungsMinuten: 90, status: "ok",
    });
  }, 60000);

  it("7. 13.02 Planfreigabe, Entwurfsmodell & verbindliche Veröffentlichung: Entwurf verborgen bis Freigabe", async () => {
    expect(ENTWURFSMODELL_AN).toBe(true);
    // Ohne Aktivierung/Mitbestimmungsnachweis ist /api/plan-veroeffentlichen fail-closed
    expect((await api(basis, "/api/plan-veroeffentlichen", {
      methode: "POST",
      token: k.maA.token,
      body: { ym: YM_FREI, basisVersion: 0, entwurf: null },
    })).status).toBe(403);
    const pvAus = await api(basis, "/api/plan-veroeffentlichen", {
      methode: "POST",
      token: k.leit.token,
      body: { ym: YM_FREI, basisVersion: 0, entwurf: null },
    });
    expect(pvAus.status).toBe(409);
    expect(pvAus.data.code).toBe("entwurfsmodell-aus");

    // Entwurf im noch nicht freigegebenen Folgemonat YM_FREI
    const vor = await bestandLaden(basis, k.leit.token, M_KERN);
    const putEntwurf = await bestandSpeichern(basis, k.leit.token, mitMandant(vor.bestand, M_KERN, (m) => ({
      ...m,
      abweichungen: { ...m.abweichungen, [`p-ma-a|${D_FREI}`]: "d-s" },
    })), vor.etag);
    expect(putEntwurf.status, putEntwurf.text).toBe(200);

    // Leitung & SV sehen Entwurf, MA sieht ihn NICHT
    const svSicht = await bestandLaden(basis, k.svA.token, M_KERN);
    expect(svSicht.mandant.abweichungen[`p-ma-a|${D_FREI}`]).toBe("d-s");
    const maVor = await bestandLaden(basis, k.maA.token, M_KERN);
    expect(maVor.mandant.abweichungen[`p-ma-a|${D_FREI}`]).toBeUndefined();

    // MA darf Plan nicht freigeben
    const maFrei = await bestandSpeichern(basis, k.maA.token, mitMandant(maVor.bestand, M_KERN, (m) => ({
      ...m,
      freigaben: { ...(m.freigaben || {}), [YM_FREI]: { am: new Date().toISOString(), von: "p-ma-a" } },
    })), maVor.etag);
    expect([200, 403]).toContain(maFrei.status);
    const pruefNachMa = await bestandLaden(basis, k.leit.token, M_KERN);
    expect(pruefNachMa.mandant.freigaben?.[YM_FREI]).toBeUndefined();

    // Leitung gibt YM_FREI verbindlich frei -> MA sieht den Dienst
    const putFrei = await bestandSpeichern(basis, k.leit.token, mitMandant(pruefNachMa.bestand, M_KERN, (m) => ({
      ...m,
      freigaben: { ...(m.freigaben || {}), [YM_FREI]: { am: new Date().toISOString(), von: "p-leit" } },
    })), pruefNachMa.etag);
    expect(putFrei.status, putFrei.text).toBe(200);

    const maNach = await bestandLaden(basis, k.maA.token, M_KERN);
    expect(maNach.mandant.abweichungen[`p-ma-a|${D_FREI}`]).toBe("d-s");
  }, 60000);

  it("8. 15.02 Schichtübergabe (D3 / E-11): Anlegen, Ergänzen, Unveränderlichkeit & Bereichs-/Mandantentrennung", async () => {
    // Sichtprüfung: SV Alpha sieht nur u-alt-a; MA/BR/Fremd sehen nichts
    const svAVor = await bestandLaden(basis, k.svA.token, M_KERN);
    expect(svAVor.mandant.uebergaben.map((u) => u.id)).toEqual(["u-alt-a"]);
    const maVor = await bestandLaden(basis, k.maA.token, M_KERN);
    expect(maVor.mandant.uebergaben || []).toEqual([]);
    const frVor = await bestandLaden(basis, k.frLeit.token, M_FREMD);
    expect(frVor.mandant.uebergaben || []).toEqual([]);

    // Neue Übergabe anlegen: Server stempelt einheitId, von, an (folgende Schicht) & leere ergaenzungen
    const neu = {
      id: "u-neu-a", datum: D_UEB_NEU, dienstId: "d-s", einheitId: "e-b",
      lage: "Ruhiger Spätdienst W-OP-77", offen: "Kontrolle", vorkommnis: "", material: "",
      von: "Spoof", an: "Quatsch", zeit: "x", personen: ["p-ma-a"], ergaenzungen: [{ text: "vorab" }],
    };
    const putNeu = await bestandSpeichern(basis, k.svA.token, mitMandant(svAVor.bestand, M_KERN, (m) => ({
      ...m,
      uebergaben: [neu, ...m.uebergaben],
    })), svAVor.etag);
    expect(putNeu.status, putNeu.text).toBe(200);

    const svANach = await bestandLaden(basis, k.svA.token, M_KERN);
    const gespeichert = svANach.mandant.uebergaben.find((u) => u.id === "u-neu-a");
    expect(gespeichert).toMatchObject({ einheitId: "e-a", von: "Sandro Alpha", an: "Frühdienst", ergaenzungen: [] });

    // Doppelte Übergabe am selben Tag/Dienst/Einheit -> abgelehnt
    expect((await bestandSpeichern(basis, k.svA.token, mitMandant(svANach.bestand, M_KERN, (m) => ({
      ...m,
      uebergaben: [{ ...neu, id: "u-dup-a" }, ...m.uebergaben],
    })), svANach.etag)).status).toBe(403);

    // E-11 Unveränderlichkeit: Inhalt ändern oder löschen -> abgelehnt
    expect((await bestandSpeichern(basis, k.svA.token, mitMandant(svANach.bestand, M_KERN, (m) => ({
      ...m,
      uebergaben: m.uebergaben.map((u) => (u.id === "u-alt-a" ? { ...u, lage: "veraendert" } : u)),
    })), svANach.etag)).status).toBe(403);
    expect((await bestandSpeichern(basis, k.svA.token, mitMandant(svANach.bestand, M_KERN, (m) => ({
      ...m,
      uebergaben: m.uebergaben.filter((u) => u.id !== "u-alt-a"),
    })), svANach.etag)).status).toBe(403);

    // Append-only Ergänzung -> 200 mit Serverstempel
    const putErg = await bestandSpeichern(basis, k.svA.token, mitMandant(svANach.bestand, M_KERN, (m) => ({
      ...m,
      uebergaben: m.uebergaben.map((u) => (u.id === "u-neu-a"
        ? { ...u, ergaenzungen: [{ text: "Nachtrag W-OP-77", von: "Spoof", zeit: "x" }] } : u)),
    })), svANach.etag);
    expect(putErg.status, putErg.text).toBe(200);
    const leitCheck = await bestandLaden(basis, k.leit.token, M_KERN);
    const ergNach = leitCheck.mandant.uebergaben.find((u) => u.id === "u-neu-a").ergaenzungen;
    expect(ergNach).toHaveLength(1);
    expect(ergNach[0].text).toBe("Nachtrag W-OP-77");
    expect(ergNach[0].von).toBe("Sandro Alpha");
    expect(ergNach[0].zeit).not.toBe("x");

    // Bereichstrennung: SV Beta sieht weder u-alt-a noch u-neu-a
    const svBSicht = await bestandLaden(basis, k.svB.token, M_KERN);
    expect(svBSicht.mandant.uebergaben.map((u) => u.id)).toEqual(["u-alt-b"]);
    expect(svBSicht.raw.text).not.toContain("LAGE_ALPHA_GEHEIM");
    expect(svBSicht.raw.text).not.toContain("LAGE_POOL_GEHEIM");
    expect(svBSicht.raw.text).not.toContain("Nachtrag W-OP-77");
  }, 60000);

  it("9. 16.01 Einheiten-/Bereichsübergreifende Planung & Bereichspool: Cross-Unit-Roundtrip & Isolation", async () => {
    // Leitung plant über beide Einheiten hinweg (b-a1 und b-b1)
    const vor = await bestandLaden(basis, k.leit.token, M_KERN);
    const putLeit = await bestandSpeichern(basis, k.leit.token, mitMandant(vor.bestand, M_KERN, (m) => ({
      ...m,
      bereichsPlan: {
        ...(m.bereichsPlan || {}),
        [`p-ma-a|${D_BER}`]: "b-a1",
        [`p-ma-b|${D_BER}`]: "b-b1",
      },
    })), vor.etag);
    expect(putLeit.status, putLeit.text).toBe(200);

    // Reload durch Leitung bestätigt beide Zuordnungen
    const nachLeit = await bestandLaden(basis, k.leit.token, M_KERN);
    expect(nachLeit.mandant.bereichsPlan[`p-ma-a|${D_BER}`]).toBe("b-a1");
    expect(nachLeit.mandant.bereichsPlan[`p-ma-b|${D_BER}`]).toBe("b-b1");

    // SV Alpha plant im eigenen Bereich b-a1 -> 200; fremde Person/Bereich/Pool isoliert
    const svVor = await bestandLaden(basis, k.svA.token, M_KERN);
    expect(svVor.mandant.bereichsPlan[`p-ma-b|${D_BER}`]).toBeUndefined();
    const putSvOk = await bestandSpeichern(basis, k.svA.token, mitMandant(svVor.bestand, M_KERN, (m) => ({
      ...m,
      bereichsPlan: { ...(m.bereichsPlan || {}), [`p-ma-a|${D_BER_SV}`]: "b-a1" },
    })), svVor.etag);
    expect(putSvOk.status, putSvOk.text).toBe(200);

    const svReload = await bestandLaden(basis, k.svA.token, M_KERN);
    const putSvBad = await bestandSpeichern(basis, k.svA.token, mitMandant(svReload.bestand, M_KERN, (m) => ({
      ...m,
      bereichsPlan: { ...(m.bereichsPlan || {}), [`p-ma-a|${D_BER}`]: "b-b1" },
    })), svReload.etag);
    expect([400, 403]).toContain(putSvBad.status);

    const putSvPool = await bestandSpeichern(basis, k.svA.token, mitMandant(svReload.bestand, M_KERN, (m) => ({
      ...m,
      bereichsPlan: { ...(m.bereichsPlan || {}), [`p-ma-pool|${D_BER}`]: "b-a1" },
    })), svReload.etag);
    expect([200, 400, 403]).toContain(putSvPool.status);

    const finalCheck = await bestandLaden(basis, k.leit.token, M_KERN);
    expect(finalCheck.mandant.bereichsPlan[`p-ma-a|${D_BER}`]).toBe("b-a1");
    expect(finalCheck.mandant.bereichsPlan[`p-ma-a|${D_BER_SV}`]).toBe("b-a1");
    expect(finalCheck.mandant.bereichsPlan[`p-ma-b|${D_BER}`]).toBe("b-b1");
    expect(finalCheck.mandant.bereichsPlan[`p-ma-pool|${D_BER}`]).toBeUndefined();
    const frCheck = await bestandLaden(basis, k.frLeit.token, M_FREMD);
    expect(frCheck.mandant.bereichsPlan || {}).toEqual({});
  }, 60000);

  it("10. 16.02 Standort-/Einheiten-Rotationen (M9): Roundtrip, Validierung, Einheiten-Löschschutz & Paketgrenze", async () => {
    // Paketgrenze: m-kern (pflege, kein klinik) lehnt rotationen ab
    const kernVor = await bestandLaden(basis, k.leit.token, M_KERN);
    expect((await bestandSpeichern(basis, k.leit.token, mitMandant(kernVor.bestand, M_KERN, (m) => ({
      ...m,
      rotationen: { [`r-bad|${D_ROT_VON}`]: { id: "r-bad", personId: "p-ma-a", art: "einsatz", einheitId: "e-b", von: D_ROT_VON, bis: D_ROT_BIS } },
    })), kernVor.etag)).status).toBeGreaterThanOrEqual(400);

    // Rollen: Planer/MA dürfen rotationen nicht ändern (org.edit)
    const klPlanVor = await bestandLaden(basis, k.klPlan.token, M_KLINIK);
    expect((await bestandSpeichern(basis, k.klPlan.token, mitMandant(klPlanVor.bestand, M_KLINIK, (m) => ({
      ...m,
      rotationen: { [`r-pl|${D_ROT_VON}`]: { id: "r-pl", personId: "kl-ma1", art: "einsatz", einheitId: "e-kl-2", von: D_ROT_VON, bis: D_ROT_BIS } },
    })), klPlanVor.etag)).status).toBe(403);

    // Validierung: Einsatz ohne Ende & Bestätigung ohne Vermerk -> abgewiesen (403 aus modul-wege)
    const klVor = await bestandLaden(basis, k.klLeit.token, M_KLINIK);
    expect((await bestandSpeichern(basis, k.klLeit.token, mitMandant(klVor.bestand, M_KLINIK, (m) => ({
      ...m,
      rotationen: { [`r-1|${D_ROT_VON}`]: { id: "r-1", personId: "kl-ma1", art: "einsatz", einheitId: "e-kl-2", von: D_ROT_VON } },
    })), klVor.etag)).status).toBe(403);
    expect((await bestandSpeichern(basis, k.klLeit.token, mitMandant(klVor.bestand, M_KLINIK, (m) => ({
      ...m,
      rotationen: { [`r-2|${D_ROT_VON}`]: { id: "r-2", personId: "kl-ma2", art: "zugehoerigkeit", einheitId: "e-kl-2", von: D_ROT_VON, bestaetigt: STICHTAG } },
    })), klVor.etag)).status).toBe(403);

    // Gültiger Roundtrip: Einsatz, unbestätigte Zugehörigkeit, bestätigte Zugehörigkeit, Ziel
    const rotationen = {
      [`rot-1|${D_ROT_VON}`]: { id: "rot-1", personId: "kl-ma1", art: "einsatz", einheitId: "e-kl-2", von: D_ROT_VON, bis: D_ROT_BIS },
      [`rot-2|${D_ROT_VON}`]: { id: "rot-2", personId: "kl-ma2", art: "zugehoerigkeit", einheitId: "e-kl-2", von: D_ROT_VON },
      [`rot-3|${D_ROT_ALT}`]: { id: "rot-3", personId: "kl-ma2", art: "zugehoerigkeit", einheitId: "e-kl-2", von: D_ROT_ALT, bestaetigt: STICHTAG, vermerk: "Leitungsbeschluss QA" },
      [`rot-4|${D_ROT_VON}`]: { id: "rot-4", personId: "kl-ma1", art: "ziel", einheitId: "e-kl-2", von: D_ROT_VON, pflicht: true },
    };
    const putOk = await bestandSpeichern(basis, k.klLeit.token, mitMandant(klVor.bestand, M_KLINIK, (m) => ({
      ...m,
      rotationen,
    })), klVor.etag);
    expect(putOk.status, putOk.text).toBe(200);

    const klNach = await bestandLaden(basis, k.klLeit.token, M_KLINIK);
    expect(klNach.mandant.rotationen).toEqual(rotationen);
    expect(rotationWirksam(klNach.mandant.rotationen[`rot-1|${D_ROT_VON}`])).toBe(true);
    expect(rotationWirksam(klNach.mandant.rotationen[`rot-2|${D_ROT_VON}`])).toBe(false);
    expect(rotationWirksam(klNach.mandant.rotationen[`rot-3|${D_ROT_ALT}`])).toBe(true);
    expect(rotationWirksam(klNach.mandant.rotationen[`rot-4|${D_ROT_VON}`])).toBe(false);
    expect(rotationEinheitAm(klNach.mandant.rotationen, "kl-ma1", D_ROT_VON)).toBe("e-kl-2");

    // Einheiten-Löschschutz: e-kl-2 darf nicht gelöscht werden, solange Rotationen darauf verweisen
    const delEinh = await bestandSpeichern(basis, k.klLeit.token, mitMandant(klNach.bestand, M_KLINIK, (m) => ({
      ...m,
      einheiten: m.einheiten.filter((e) => e.id !== "e-kl-2"),
    })), klNach.etag);
    expect(delEinh.status).toBeGreaterThanOrEqual(400);
    expect(delEinh.text).toMatch(/Rotationseintrag|Rotationseinträge/);
  }, 60000);

  it("11. 24.04 Urlaubskonto, Urlaubsfristen, Verfall & Resturlaub-Hinweise: Echtserver-Roundtrip, Determinismus & Rollen-/Mandantentrennung", async () => {
    // Vor Aktivierung: Ereignis -> 409; MA darf nicht einrichten -> 403
    expect((await api(basis, "/api/urlaubskonto", {
      methode: "POST",
      token: k.maA.token,
      body: { aktion: "einstellung", einstellung: { ab: LAUFENDES_JAHR } },
    })).status).toBe(403);
    expect((await api(basis, "/api/urlaubskonto", {
      methode: "POST",
      token: k.leit.token,
      body: { aktion: "ereignis", personId: "p-ma-a", ereignis: { typ: "pruefvermerk", jahr: LAUFENDES_JAHR, text: "Test" } },
    })).status).toBe(409);

    // Einstellung durch Leitung
    const einst = await api(basis, "/api/urlaubskonto", {
      methode: "POST",
      token: k.leit.token,
      body: { aktion: "einstellung", einstellung: { ab: LAUFENDES_JAHR } },
    });
    expect(einst.status, einst.text).toBe(200);

    // PUT /api/bestand darf urlaubskonten / urlaubsuebertrag nicht fälschen
    const vorPut = await bestandLaden(basis, k.leit.token, M_KERN);
    const putForge = await bestandSpeichern(basis, k.leit.token, mitMandant(vorPut.bestand, M_KERN, (m) => ({
      ...m,
      urlaubskonten: { "p-ma-a": { ereignisse: [{ id: "fake", typ: "korrektur", jahr: LAUFENDES_JAHR, art: "mindest", tage: 99, grund: "Fake" }] } },
      personen: m.personen.map((p) => (p.id === "p-ma-a" ? { ...p, urlaubsuebertrag: 99 } : p)),
    })), vorPut.etag);
    expect(putForge.status, putForge.text).toBe(200);
    const nachForge = await bestandLaden(basis, k.leit.token, M_KERN);
    expect(nachForge.mandant.urlaubskonten?.["p-ma-a"]?.ereignisse || []).toEqual([]);
    expect(nachForge.mandant.personen.find((p) => p.id === "p-ma-a").urlaubsuebertrag).toBe(5);

    // Aufteilung & Hinweis durch Leitung
    expect((await api(basis, "/api/urlaubskonto", {
      methode: "POST",
      token: k.leit.token,
      body: { aktion: "ereignis", personId: "p-ma-a", ereignis: { typ: "aufteilung", jahr: LAUFENDES_JAHR, tage: { mindest: 20, vertrag: 10 } } },
    })).status).toBe(200);
    const fristZukunft = `${LAUFENDES_JAHR + 1}-03-31`;
    const hinw = await api(basis, "/api/urlaubskonto", {
      methode: "POST",
      token: k.leit.token,
      body: {
        aktion: "ereignis",
        personId: "p-ma-a",
        ereignis: {
          typ: "hinweis",
          posten: [{ jahr: LAUFENDES_JAHR, art: "mindest", tage: 20, fristEnde: fristZukunft }],
          aufforderung: true,
          belehrung: true,
          kanal: "app",
          text: "Bitte Resturlaub planen.",
        },
      },
    });
    expect(hinw.status, hinw.text).toBe(200);
    const hinweisId = hinw.data.ereignisse[0].id;

    // Fremder MA / Fremdmandant dürfen nicht bestätigen bzw. zugreifen (kein Existenzorakel: 409 ohne Fristen, 404 mit)
    expect((await api(basis, "/api/urlaubskonto", {
      methode: "POST",
      token: k.maB.token,
      body: { aktion: "ereignis", personId: "p-ma-a", ereignis: { typ: "kenntnisnahme", hinweisId, weg: "app" } },
    })).status).toBe(403);
    expect((await api(basis, "/api/urlaubskonto", {
      methode: "POST",
      token: k.frLeit.token,
      body: { aktion: "ereignis", personId: "p-ma-a", ereignis: { typ: "pruefvermerk", jahr: LAUFENDES_JAHR, text: "Fremd" } },
    })).status).toBe(409);
    expect((await api(basis, "/api/urlaubskonto", {
      methode: "POST",
      token: k.frLeit.token,
      body: { aktion: "einstellung", einstellung: { ab: LAUFENDES_JAHR } },
    })).status).toBe(200);
    expect((await api(basis, "/api/urlaubskonto", {
      methode: "POST",
      token: k.frLeit.token,
      body: { aktion: "ereignis", personId: "p-ma-a", ereignis: { typ: "pruefvermerk", jahr: LAUFENDES_JAHR, text: "Fremd" } },
    })).status).toBe(404);

    // Eigene Kenntnisnahme (idempotent)
    const ken1 = await api(basis, "/api/urlaubskonto", {
      methode: "POST",
      token: k.maA.token,
      body: { aktion: "ereignis", personId: "p-ma-a", ereignis: { typ: "kenntnisnahme", hinweisId, weg: "app" } },
    });
    expect(ken1.status, ken1.text).toBe(200);
    const ken2 = await api(basis, "/api/urlaubskonto", {
      methode: "POST",
      token: k.maA.token,
      body: { aktion: "ereignis", personId: "p-ma-a", ereignis: { typ: "kenntnisnahme", hinweisId, weg: "app" } },
    });
    expect(ken2.status, ken2.text).toBe(200);
    expect(ken2.data.ereignisse).toEqual([]);

    // Verfall vor Fristablauf -> fail-closed 409 ("Der Anspruch bleibt erhalten.")
    const verfall = await api(basis, "/api/urlaubskonto", {
      methode: "POST",
      token: k.leit.token,
      body: {
        aktion: "ereignis",
        personId: "p-ma-a",
        ereignis: { typ: "verfall", jahr: LAUFENDES_JAHR, art: "mindest", fristEnde: fristZukunft, tage: 1, begruendung: "Vorzeitiger Test" },
      },
    });
    expect(verfall.status, verfall.text).toBe(409);
    expect(verfall.text).toContain("Der Anspruch bleibt erhalten.");

    // Sichtbarkeit & Determinismus
    const leitStand = await bestandLaden(basis, k.leit.token, M_KERN);
    const maStand = await bestandLaden(basis, k.maA.token, M_KERN);
    const brStand = await bestandLaden(basis, k.br.token, M_KERN);
    expect(maStand.mandant.urlaubskonten?.["p-ma-a"]?.ereignisse?.length).toBeGreaterThanOrEqual(2);
    expect(maStand.mandant.urlaubskonten?.["p-ma-b"]).toBeUndefined();
    expect(Object.keys(brStand.mandant.urlaubskonten || {})).toEqual([]);

    const pMaA = leitStand.mandant.personen.find((p) => p.id === "p-ma-a");
    const r1 = urlaubsfristen(leitStand.mandant, pMaA, STICHTAG);
    const r2 = urlaubsfristen(leitStand.mandant, pMaA, STICHTAG);
    expect(r1).toEqual(r2);
    expect(r1.jahre[LAUFENDES_JAHR]).toBeTruthy();
  }, 60000);

  it("12. 25.01 Krankmeldung erfassen & Rückzug (P15-Meldung): keine Fremdmeldung, Rückzug & 0 Diagnose-/PII-Leaks", async () => {
    const GEHEIM_NOTIZ = "DIAGNOSE_J11_SECRET_WOP77";
    // BR darf nicht melden; MA darf keine Fremdmeldung abgeben
    expect((await api(basis, "/api/krankmeldung", {
      methode: "POST",
      token: k.br.token,
      body: { aktion: "melden", von: D_KRANK, bis: D_KRANK },
    })).status).toBe(403);
    expect((await api(basis, "/api/krankmeldung", {
      methode: "POST",
      token: k.maA.token,
      body: { aktion: "melden", personId: "p-ma-b", von: D_KRANK, bis: D_KRANK },
    })).status).toBe(403);

    // MA A meldet eigene Krankheit (idempotent per clientEventId)
    const m1 = await api(basis, "/api/krankmeldung", {
      methode: "POST",
      token: k.maA.token,
      body: { aktion: "melden", von: D_KRANK, bis: D_KRANK, notiz: GEHEIM_NOTIZ, clientEventId: "ev-wop77-1" },
    });
    expect(m1.status, m1.text).toBe(200);
    expect(m1.data.fall.status).toBe("eingegangen");
    const fallId = m1.data.fall.id;

    const m1Dup = await api(basis, "/api/krankmeldung", {
      methode: "POST",
      token: k.maA.token,
      body: { aktion: "melden", von: D_KRANK, bis: D_KRANK, notiz: GEHEIM_NOTIZ, clientEventId: "ev-wop77-1" },
    });
    expect(m1Dup.status, m1Dup.text).toBe(200);
    expect(m1Dup.data.wiederholt).toBe(true);
    expect(m1Dup.data.fall.id).toBe(fallId);

    // Noch NICHT in abwesenheiten wirksam; keine Diagnose-/PII-Leaks an Fremdrollen oder Fremdmandant
    for (const [tok, mid] of [[k.maB.token, M_KERN], [k.br.token, M_KERN], [k.frLeit.token, M_FREMD]]) {
      const s = await bestandLaden(basis, tok, mid);
      expect(s.raw.text).not.toContain(GEHEIM_NOTIZ);
      expect(s.raw.text).not.toContain(fallId);
    }
    const leitMid = await bestandLaden(basis, k.leit.token, M_KERN);
    expect((leitMid.mandant.abwesenheiten || []).some((a) => a.personId === "p-ma-a" && a.von === D_KRANK)).toBe(false);

    // Fremder MA kann nicht zurückziehen (404 ohne Existenzorakel); MA A kann nicht selbst endgültig bestätigen (403)
    expect((await api(basis, "/api/krankmeldung", {
      methode: "POST",
      token: k.maB.token,
      body: { aktion: "zurueckziehen", id: fallId },
    })).status).toBe(404);
    expect((await api(basis, "/api/krankmeldung", {
      methode: "POST",
      token: k.maA.token,
      body: { aktion: "endgueltig", id: fallId },
    })).status).toBe(403);

    // Rückzug durch meldende Person -> Endzustand, keine Abwesenheit, erneute Aktion 409
    const z1 = await api(basis, "/api/krankmeldung", {
      methode: "POST",
      token: k.maA.token,
      body: { aktion: "zurueckziehen", id: fallId },
    });
    expect(z1.status, z1.text).toBe(200);
    expect(z1.data.fall.status).toBe("zurueckgezogen");

    const zDup = await api(basis, "/api/krankmeldung", {
      methode: "POST",
      token: k.maA.token,
      body: { aktion: "zurueckziehen", id: fallId },
    });
    expect(zDup.status).toBe(409);
    expect(zDup.data.code).toBe("SCHRITT_BEREITS");

    const nachZ = await bestandLaden(basis, k.leit.token, M_KERN);
    expect((nachZ.mandant.abwesenheiten || []).some((a) => a.personId === "p-ma-a" && a.von === D_KRANK)).toBe(false);
    expect(nachZ.mandant.krankmeldungen.find((f) => f.id === fallId).status).toBe("zurueckgezogen");

    // Zweiter Fall: SV Alpha bestätigt vorläufig (SV Beta 404), Leitung bestätigt endgültig -> Abwesenheit angelegt
    const m2 = await api(basis, "/api/krankmeldung", {
      methode: "POST",
      token: k.maA.token,
      body: { aktion: "melden", von: D_KRANK_2, bis: D_KRANK_2, clientEventId: "ev-wop77-2" },
    });
    expect(m2.status, m2.text).toBe(200);
    const id2 = m2.data.fall.id;

    expect((await api(basis, "/api/krankmeldung", {
      methode: "POST",
      token: k.svB.token,
      body: { aktion: "vorlaeufig", id: id2 },
    })).status).toBe(404);
    expect((await api(basis, "/api/krankmeldung", {
      methode: "POST",
      token: k.svA.token,
      body: { aktion: "vorlaeufig", id: id2 },
    })).status).toBe(200);
    const endg = await api(basis, "/api/krankmeldung", {
      methode: "POST",
      token: k.leit.token,
      body: { aktion: "endgueltig", id: id2 },
    });
    expect(endg.status, endg.text).toBe(200);
    expect(endg.data.fall.status).toBe("endgueltig_bestaetigt");

    const nachEndg = await bestandLaden(basis, k.leit.token, M_KERN);
    expect((nachEndg.mandant.abwesenheiten || []).some((a) => a.personId === "p-ma-a" && a.von === D_KRANK_2 && a.art === "krank")).toBe(true);
  }, 60000);
});
