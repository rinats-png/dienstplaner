// zeit-ok: Echter server.mjs-Prozess mit realer Uhr (NODE_ENV=production, TOTP-Zeitschritte, Scheduler-Takt, Ausfallkette-Takt und Server-Start-Polling)
/* ==========================================================================
   W-OP-75 — Phase-1 Echtserver-Integrationsprüfung (Zero-Mock, NODE_ENV=production):
     1. Branchenmodule Cross-Roundtrip:
        - 09.04: Pflegequal + PeBeM § 113c (vollstationaer vs. ambulant, wert: null unangetastet)
        - 10.03: Funktionsdienste (M8) fail-closed FB3-18 (Paket Klinik, Schalter, Rollen-/Mandantentrennung, 409)
        - 16.03: Objektposten / Objektbericht / Anlagenbindung (M1/M3/M10) fail-closed FB3-11/19
        - 12.05: Kontischichtmodelle (M12) fail-closed FB3-09 + P0-B Dienstmodellanalyse HTTP-Roundtrip
     2. Autonome Planung, Schichtzyklus-Import & Ausfallkette:
        - 18.01: P0-A Planungsreife → Erstentwurf → Persistenz (maxFolge/maxNachtFolge fail-closed)
        - 21.01 + 25.02: Krankmeldung → Ausfallkette (REQ-049) Parität AN vs. AUS
        - 12.04: Schichtzyklus-Import (T11) lesende Erkennung + fail-closed Planwirkung vor 2027-01-01 & ohne Freigabeliste
     3. Pilot & Kontowiederherstellung:
        - 63: W-OP-43 pilotD07 Abrechnungs-Parität über echten Server-/Engine-Pfad (buchung_aktiv=false)
        - 68: W-OP-38 EpochenFehler / Vier-Augen fail-closed bei CENTRIC_BETREIBER_WR4_FREIGABE=0

   Alle Läufe nutzen Wegwerf-Ablagen, synthetische Schlüssel und unveränderte Gates.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { baueReferenz75Mandant, zufallscode } from "../werkzeug/qa-abnahme/seed-qa.mjs";
import { VERSION as BESTAND_VERSION } from "../server/lib/leerbetrieb.mjs";
import { betriebstag, montagDerWoche } from "../server/lib/betriebszeit.mjs";
import { addDays, dim_ } from "../src/regelwerk.js";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { PEBEM_STANDARD_VERSIONEN, bewertePebemEinheit } from "../server/lib/modul-pebem.mjs";
import { PebemHinweis } from "../src/module/pebem-hinweis.js";
import { modulAktiv } from "../server/lib/branchenmodule.mjs";
import { OBJEKTBERICHT_HINWEIS_KLEINE_ZAHL } from "../server/lib/modul-objektbericht.mjs";
import { ausgleichsZeitraum, kontiKennzahlen, kontiZeitraumStunden, jahresabgleich } from "../server/lib/modul-kontimodelle.mjs";
import { planungsreife } from "../server/lib/engine/planungsreife.mjs";
import { AUSFALLKETTE_ZUSTAENDE as Z } from "../server/lib/ausfallkette.mjs";
import { ketteSchluessel } from "../server/lib/ausfallkette-takt.mjs";
import { SCHICHTMODELL_WIRKUNG_FRUEHESTENS, schichtmodellWirkungAb, schichtmodellWirkungWirksam } from "../server/lib/schalter.mjs";
import { PREISVERSION_2027, prioritySupportStatus } from "../server/lib/preise.mjs";
import { BETREIBER_LEER, baueRechnung } from "../src/lib/fachlogik.js";
import { vorschauRumpfFuer } from "../src/lib/vorschau-rumpf.js";
import { rechnungenPruefen, RECHNUNG_CODE } from "../server/lib/rechnungsausgang.mjs";
import { EpochenFehler, zustandsVerzeichnis } from "../server/lib/schluesselepoche.mjs";
import {
  wr4SchalterAn,
  wr4BuchLesen,
  wr4VertrauenspersonHinterlegen,
  wr4FreigabePruefenUndVormerken,
} from "../server/lib/betreiber-wiederherstellung.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RAUM_A = "qa-p1-int-a";
const RAUM_B = "qa-p1-int-b";
const BUNDESLAND = "HE";

const JETZT_INIT = new Date();
const STICHTAG = betriebstag(JETZT_INIT);
const GESTERN = addDays(STICHTAG, -1);
const MORGEN = addDays(STICHTAG, 1);
const D_AUSFALL = addDays(STICHTAG, 2);
const D_MOD = addDays(STICHTAG, 3);
const D_OB_OK = GESTERN;
const D_OB_OFFEN = addDays(STICHTAG, -2);
const D_ABW = addDays(STICHTAG, 14);
const ANKER = montagDerWoche(JETZT_INIT);
const ALT_JAHR = Number(STICHTAG.slice(0, 4)) - 2;
const EINTRITT_ALT = `${ALT_JAHR}-01-01`;

function naechsterMonat(iso) {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

const YM_AUTO = naechsterMonat(STICHTAG);
const YM_AUTO_ERSTER = `${YM_AUTO}-01`;
const YM_AUTO_LETZTER = `${YM_AUTO}-${String(dim_(Number(YM_AUTO.slice(0, 4)), Number(YM_AUTO.slice(5, 7)) - 1)).padStart(2, "0")}`;
const DIENST_AUSFALL = "F9";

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
  return `10.95.${Math.floor(n / 250) % 250}.${(n % 250) + 1}`;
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

async function anmelden(basis, code) {
  const r = await api(basis, "/api/anmelden", { methode: "POST", body: { zugangscode: code } });
  if (!r.ok || !r.data.token) {
    throw new Error(`Anmeldung fehlgeschlagen: HTTP ${r.status} ${r.text}`);
  }
  return r.data.token;
}

function sammleTexte(wert, pfad = "$", aus = []) {
  if (wert === null || wert === undefined) return aus;
  if (typeof wert === "string" || typeof wert === "number" || typeof wert === "boolean") {
    aus.push({ pfad, text: String(wert) });
    return aus;
  }
  if (Array.isArray(wert)) {
    wert.forEach((v, i) => sammleTexte(v, `${pfad}[${i}]`, aus));
    return aus;
  }
  if (typeof wert === "object") {
    for (const [k, v] of Object.entries(wert)) {
      aus.push({ pfad: `${pfad}.${k}`, text: k });
      sammleTexte(v, `${pfad}.${k}`, aus);
    }
  }
  return aus;
}

async function bestandLaden(basis, token, mandantId) {
  const r = await api(basis, "/api/bestand", { token });
  expect(r.status, r.text).toBe(200);
  const mandant = r.data.bestand.mandanten.find((m) => m.id === mandantId);
  expect(mandant, `Mandant ${mandantId} fehlt`).toBeTruthy();
  return { bestand: r.data.bestand, etag: r.data.etag, mandant };
}

async function bestandSpeichern(basis, token, bestand, etag) {
  return api(basis, "/api/bestand", {
    methode: "PUT",
    token,
    body: { bestand, etag, durch: "W-OP-75" },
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
    zugehoerigkeit: [{ ab: EINTRITT_ALT, einheitId }],
    qualifikationen: [],
    qualNachweise: [],
    ...extra,
  };
}

function bauePflegeMandant() {
  const personen = [
    basisPerson("pf-leit", "Paula", "Leitung", "leitung", "e-pf-voll"),
    basisPerson("pf-ma", "Mina", "Pflege", "mitarbeiter", "e-pf-voll", {
      qualifikationen: ["q-fk", "q-ass"],
      qualNachweise: [
        { qualId: "q-fk", ablauf: null, vorhanden: true },
        { qualId: "q-ass", ablauf: null, vorhanden: true },
      ],
    }),
  ];
  return {
    id: "m-pflege",
    name: "Synthetischer Pflegebetrieb W-OP-75",
    tarif: "pro",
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
      branchenmodule: { pflegequal: { an: true } },
    },
    standorte: [{ id: "st-pf", name: "Haus Nord", bundesland: BUNDESLAND, lat: 50.1109, lon: 8.6821, radius: 200 }],
    einheiten: [
      { id: "e-pf-voll", name: "Wohnbereich Vollstationaer", typ: "pflege", aktiv: true, standortId: "st-pf", versatz: 0, mitglieder: ["pf-leit", "pf-ma"] },
      { id: "e-pf-amb", name: "Tourenteam Ambulant", typ: "pflege", aktiv: true, standortId: "st-pf", versatz: 0, mitglieder: [] },
    ],
    dienstarten: [
      { id: "d-f", kurz: "F", name: "Frühdienst", start: "06:00", ende: "14:00", pause: 30, aktiv: true, mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } },
    ],
    qualifikationen: [
      { id: "q-fk", name: "Pflegefachkraft", kurz: "PFK", fachkraft: true },
      { id: "q-ass", name: "Pflegeassistenz", kurz: "PA", fachkraft: false },
      { id: "q-betr", name: "Betreuungskraft § 43b SGB XI", kurz: "43B", fachkraft: false, grundlage: "§ 43b SGB XI", merkmal: "betreuung" },
    ],
    pflegeNiveaus: [],
    schichtmodelle: [],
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

function baueKlinikMandant(id, pakete, funktionsAn) {
  const personen = [
    basisPerson(`${id}-leit`, "Klara", "Klinik", "leitung", "e-kl-1"),
    basisPerson(`${id}-sub`, "Sven", "Bereich", "subplaner", "e-kl-1", { bereich: "e-kl-1" }),
    basisPerson(`${id}-ma`, "Max", "KlinikMa", "mitarbeiter", "e-kl-1"),
  ];
  return {
    id,
    name: `Synthetische Klinik ${id}`,
    tarif: "pro",
    preisversion: PREISVERSION_2027,
    branche: "klinik",
    pakete,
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
      branchenmodule: { funktionsdienst: { an: funktionsAn } },
    },
    standorte: [{ id: "st-kl", name: "Klinikum", bundesland: BUNDESLAND, lat: 50.1109, lon: 8.6821, radius: 200 }],
    einheiten: [{ id: "e-kl-1", name: "Station A", typ: "klinik", aktiv: true, standortId: "st-kl", versatz: 0, mitglieder: personen.map((p) => p.id) }],
    dienstarten: [{ id: "d-f", kurz: "F", name: "Tagdienst", start: "07:00", ende: "15:00", pause: 30, aktiv: true, mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } }],
    qualifikationen: [{ id: "q-op", name: "OP-Fachpflege", kurz: "OP", fachkraft: true }],
    funktionsbereiche: [],
    funktionsPlan: {},
    schichtmodelle: [],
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

function baueSicherheitMandant() {
  const personen = [
    basisPerson("si-leit", "Sina", "Leitung", "leitung", "e-si-1"),
    basisPerson("si-sub", "Sandro", "Schicht", "subplaner", "e-si-1", { bereich: "e-si-1" }),
    basisPerson("si-br", "Beate", "Rat", "betriebsrat", "e-si-1"),
    basisPerson("si-ma", "Lukas", "Wache", "mitarbeiter", "e-si-1"),
  ];
  return {
    id: "m-sich",
    name: "Synthetischer Sicherheitsbetrieb W-OP-75",
    tarif: "pro",
    preisversion: PREISVERSION_2027,
    branche: "sicherheit",
    pakete: ["sicherheit"],
    bundesland: BUNDESLAND,
    aktiv: true,
    status: "aktiv",
    anker: ANKER,
    zyklus: { wochen: 1, tage: ["d-w", "d-w", "d-w", "d-w", "d-w", "-", "-"] },
    einstellungen: {
      zeitzone: "Europe/Berlin",
      wochenbeginn: "montag",
      ruhezeit: 11,
      ruhezeitStunden: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      urlaubsanspruch: 30,
      branchenmodule: {
        posten: { an: true },
        objektbericht: { an: false },
      },
    },
    standorte: [{ id: "st-si", name: "Zentrale", bundesland: BUNDESLAND, lat: 50.1109, lon: 8.6821, radius: 200 }],
    einheiten: [{ id: "e-si-1", name: "Objektteam", typ: "sicherheit", aktiv: true, standortId: "st-si", versatz: 0, mitglieder: personen.map((p) => p.id) }],
    dienstarten: [{ id: "d-w", kurz: "W", name: "Wachdienst", start: "06:00", ende: "14:00", pause: 30, aktiv: true, mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } }],
    objekte: [
      {
        id: "obj-nord",
        name: "Objekt Nord",
        standortId: "st-si",
        einheitId: "e-si-1",
        posten: [{ id: "po-tor", name: "Tor 1", soll: { "d-w": 2 }, qualifikationen: [] }],
      },
    ],
    postenPlan: {
      [`si-ma|${D_OB_OK}`]: "po-tor",
      [`si-ma|${D_OB_OFFEN}`]: "po-tor",
    },
    erfassung: {
      [`si-ma|${D_OB_OK}`]: { start: "06:00", ende: "14:00", pause: 30, bestaetigt: true },
    },
    wachbuch: {
      [`wb-1|${D_OB_OK}`]: { id: "wb-1", objektId: "obj-nord", datum: D_OB_OK, uhrzeit: "08:15", art: "kontrollgang", text: "GEHEIMTEXT_FREITEXT_WACHBUCH", von: "si-ma", erstellt: `${D_OB_OK}T08:15:00.000Z` },
    },
    qualifikationen: [],
    schichtmodelle: [],
    personen,
    krankmeldungen: [],
    abwesenheiten: [],
    abweichungen: {
      [`si-ma|${D_OB_OK}`]: "d-w",
      [`si-ma|${D_OB_OFFEN}`]: "d-w",
    },
    anfragen: [],
    nachrichten: [],
    aenderungen: [],
    protokoll: [],
  };
}

function baueIndustrieMandant() {
  const personen = [
    basisPerson("in-leit", "Ingo", "Industrie", "leitung", "e-in-1"),
    basisPerson("in-plan", "Petra", "Plan", "planer", "e-in-1"),
    basisPerson("in-ma", "Lars", "Anlage", "mitarbeiter", "e-in-1"),
  ];
  return {
    id: "m-ind",
    name: "Synthetischer Industriebetrieb W-OP-75",
    tarif: "pro",
    preisversion: PREISVERSION_2027,
    branche: "industrie",
    pakete: ["industrie"],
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
      branchenmodule: {
        anlagen: { an: false },
        kontimodelle: { an: true, parameter: { sollWochenstunden: 40, stundenJeFreischicht: 8 } },
      },
    },
    standorte: [{ id: "st-in", name: "Werk Ost", bundesland: BUNDESLAND, lat: 50.1109, lon: 8.6821, radius: 200 }],
    einheiten: [{ id: "e-in-1", name: "Linie 1", typ: "industrie", aktiv: true, standortId: "st-in", versatz: 0, mitglieder: personen.map((p) => p.id) }],
    dienstarten: [
      { id: "d-f", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, aktiv: true, mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } },
      { id: "d-s", kurz: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30, aktiv: true, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      { id: "d-n", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, aktiv: true, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      { id: "F9", kurz: "F9", name: "Früh 9,75", start: "06:00", ende: "16:15", pause: 30, aktiv: true, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      { id: "S9", kurz: "S9", name: "Spät 9,75", start: "14:00", ende: "00:15", pause: 30, aktiv: true, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      { id: "N9", kurz: "N9", name: "Nacht 9,75", start: "21:45", ende: "08:00", pause: 30, aktiv: true, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    ],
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

function baueAutoMandant() {
  const personen = [
    basisPerson("au-leit", "Anna", "Auto", "leitung", "e-au-1", { imSchichtdienst: false }),
    basisPerson("au-ma1", "Bernd", "Plan", "mitarbeiter", "e-au-1"),
    basisPerson("au-ma2", "Cora", "Plan", "mitarbeiter", "e-au-1"),
    basisPerson("au-ma3", "Dirk", "Plan", "mitarbeiter", "e-au-1"),
    basisPerson("au-ma4", "Eva", "Plan", "mitarbeiter", "e-au-1"),
  ];
  return {
    id: "m-auto",
    name: "Synthetischer Automatikbetrieb W-OP-75",
    tarif: "pro",
    preisversion: PREISVERSION_2027,
    branche: "pflege",
    pakete: ["pflege"],
    bundesland: BUNDESLAND,
    aktiv: true,
    status: "aktiv",
    anker: ANKER,
    zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
    // Bewusst OHNE maxFolge / maxNachtFolge -> Planungsreife fail-closed!
    // kiSteuerung wird im Test über PUT /api/bestand durch die Leitung gesetzt (Server stempelt am/vonRolle).
    // planFreigabePflicht: true stellt sicher, dass Entwürfe nicht vor Freigabe für Beschäftigte sichtbar sind.
    einstellungen: {
      zeitzone: "Europe/Berlin",
      wochenbeginn: "montag",
      ruhezeit: 11,
      urlaubsanspruch: 30,
      planFreigabePflicht: true,
    },
    standorte: [{ id: "st-au", name: "Haus Auto", bundesland: BUNDESLAND, lat: 50.1109, lon: 8.6821, radius: 200 }],
    einheiten: [{ id: "e-au-1", name: "Team Auto", typ: "pflege", aktiv: true, standortId: "st-au", versatz: 0, mitglieder: personen.map((p) => p.id) }],
    dienstarten: [
      { id: "d-au-f", kurz: "F", name: "Frühdienst", start: "06:00", ende: "14:00", pause: 30, aktiv: true, mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } },
    ],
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

function bauePilotMandant() {
  const personen = [
    basisPerson("pi-l1", "Lena", "Pilot", "leitung", "e-pi-1"),
    basisPerson("pi-l2", "Leo", "Pilot", "leitung", "e-pi-1"),
    basisPerson("pi-pl1", "Pia", "Plan", "planer", "e-pi-1"),
    basisPerson("pi-pl2", "Paul", "Plan", "planer", "e-pi-1"),
    basisPerson("pi-pl3", "Pina", "Plan", "planer", "e-pi-1"),
  ];
  return {
    id: "m-pilot",
    name: "Pilotbetrieb D-07 GmbH",
    tarif: "basis",
    preisversion: PREISVERSION_2027,
    branche: "pflege",
    pakete: ["pflege"],
    paketZustimmungen: [{ paket: "pflege", datum: "2027-01-05", preis: 49, intervall: "monatlich", von: "Leitung" }],
    seit: "2027-01-01",
    bundesland: BUNDESLAND,
    aktiv: true,
    status: "aktiv",
    anker: ANKER,
    zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
    preisgestaltung: {
      pilot: { seit: "2027-01-01", von: "Betreiber", grund: "Pilotprogramm D-07" },
      jahresvorauszahlung: { ab: "2027-01-01" },
      addons: ["branding"],
      support: "premium",
      intelligence: {
        tarif: "assist",
        ab: "2027-03",
        zustimmung: { von: "Leitung", datum: "2027-02-20" },
        nachbuchungen: [{ monat: "2027-03", paketId: "nach_500", anzahl: 1, zustimmung: { von: "Leitung", datum: "2027-03-02" } }],
      },
      einmalig: [{ art: "einrichtung", id: "setup", text: "Einrichtung Basis", betrag: 199, monat: "2027-03" }],
    },
    einstellungen: {
      zeitzone: "Europe/Berlin",
      wochenbeginn: "montag",
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      urlaubsanspruch: 30,
    },
    standorte: [
      { id: "st-pi-1", name: "Standort 1", bundesland: BUNDESLAND, lat: 50.1109, lon: 8.6821, radius: 200 },
      { id: "st-pi-2", name: "Standort 2", bundesland: BUNDESLAND, lat: 50.1209, lon: 8.6921, radius: 200 },
    ],
    einheiten: [
      { id: "e-pi-1", name: "Einheit 1", typ: "pflege", aktiv: true, standortId: "st-pi-1", versatz: 0, mitglieder: personen.map((p) => p.id) },
      { id: "e-pi-2", name: "Einheit 2", typ: "pflege", aktiv: true, standortId: "st-pi-2", versatz: 0, mitglieder: [] },
    ],
    dienstarten: [{ id: "d-pi-f", kurz: "F", name: "Tag", start: "08:00", ende: "16:00", pause: 30, aktiv: true, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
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

function baueAusfallMandant({ ausfallketteAktiv = true } = {}) {
  const m = baueReferenz75Mandant({ stichtag: STICHTAG });
  const qualById = new Map((m.qualifikationen || []).map((q) => [q.id, q]));
  if (!qualById.has("zuv")) qualById.set("zuv", { id: "zuv", name: "Zuverlässigkeit geprüft", kurz: "ZUV", s34a: "zuverlaessigkeit", nachweisPflicht: true });
  if (!qualById.has("sk")) qualById.set("sk", { id: "sk", name: "Sachkundeprüfung § 34a GewO", kurz: "SK", s34a: "sachkunde", nachweisPflicht: true });
  m.qualifikationen = [...qualById.values()];

  const ablaufDatum = addDays(STICHTAG, 730);
  m.personen = m.personen.map((p) => {
    const nachweise = new Map((p.qualNachweise || []).map((q) => [q.qualId, { ...q, ablauf: ablaufDatum }]));
    nachweise.set("zuv", { qualId: "zuv", vorhanden: true, ablauf: ablaufDatum });
    nachweise.set("sk", { qualId: "sk", vorhanden: true, ablauf: ablaufDatum });
    return {
      ...p,
      qualifikationen: [...new Set([...(p.qualifikationen || []), "zuv", "sk"])],
      qualNachweise: [...nachweise.values()],
    };
  });

  delete m.einstellungen.stundenlohn;
  delete m.einstellungen.zuschlagsregeln;
  delete m.bereitschaftStufen;
  m.einstellungen = { ...m.einstellungen, maxFolge: 6, maxNachtFolge: 4 };

  const schichtTeam = [
    "r-p010",
    "r-p016", "r-p019", "r-p022",
    "r-p020", "r-p021", "r-p023", "r-p024", "r-p025", "r-p026",
  ];
  m.abweichungen = { [`r-p010|${D_ABW}`]: DIENST_AUSFALL };
  for (const pid of schichtTeam) m.abweichungen[`${pid}|${D_AUSFALL}`] = DIENST_AUSFALL;
  m.abwesenheiten = [
    { id: "abw-keep-1", person: "r-p011", typ: "urlaub", von: D_ABW, bis: D_ABW, status: "genehmigt" },
  ];

  if (ausfallketteAktiv) {
    m.einstellungen.ausfallkette = {
      an: true,
      freigabeRef: "FG-QA-WOP75",
      zustellpruefungOk: true,
      zustellpruefungAm: `${STICHTAG}T09:00:00.000Z`,
      zustellpruefungRef: "ZP-QA-WOP75",
      notfallParallel: false,
      fristNormalMin: 60,
      fristDringendMin: 30,
      fristKritischMin: 15,
    };
  }
  return m;
}

async function starteInstanz({ prefix, raum, mandanten, kontenListe, extraEnv }) {
  const workDir = mkdtempSync(path.join(tmpdir(), prefix));
  const datenDir = path.join(workDir, "data");
  const zustandDir = path.join(workDir, "zustand");
  const statikDir = path.join(workDir, "statik");
  mkdirSync(datenDir, { recursive: true, mode: 0o700 });
  mkdirSync(zustandDir, { recursive: true, mode: 0o700 });
  mkdirSync(statikDir, { recursive: true, mode: 0o700 });
  writeFileSync(path.join(statikDir, "index.html"), "<!doctype html><title>p1-int-kern</title>", "utf8");

  const pfeffer = randomBytes(32).toString("base64");
  const admin = randomBytes(24).toString("hex");
  /** @type {Record<string, any>} */
  const konten = {};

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
    await bestandSchreiben(store, raum, { version: BESTAND_VERSION, mandanten, rechnungen: [] }, { durch: "W-OP-75 Seed" });

    for (const def of kontenListe) {
      const code = zufallscode();
      const schluessel = ablageSchluessel(code);
      konten[def.alias] = { ...def, code, schluessel, geheimnis: "", letzterSchritt: -1, token: "" };
      await kontoSchreiben(store, schluessel, {
        name: `QA ${def.alias}`,
        bestand: raum,
        rolle: def.rolle,
        person: def.person,
        betrieb: def.betrieb ?? 0,
        mandantId: def.mandantId,
        demo: false,
        angelegt: `${GESTERN}T06:00:00.000Z`,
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
      CENTRIC_BETREIBER_WR4_FREIGABE: "0",
      ...extraEnv,
    };
    delete env.LEGAL_RELEASE;
    delete env.AUSFALLKETTE_AN;
    delete env.AUSFALLKETTE_TAKT_MS;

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

  const mitStore = async (fn) => {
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
      return await fn(getStore({ name: "centric", consistency: "strong" }));
    } finally {
      if (aD === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = aD;
      if (aA === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = aA;
      if (aP === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = aP;
      if (aZ === undefined) delete process.env.CENTRIC_ZUSTAND; else process.env.CENTRIC_ZUSTAND = aZ;
    }
  };

  const aufraeumen = async () => {
    await stoppen();
    try { rmSync(workDir, { recursive: true, force: true }); } catch { /* weg */ }
  };

  return { workDir, datenDir, zustandDir, pfeffer, basis, konten, mitStore, stoppen, aufraeumen };
}

describe("W-OP-75 Echtserver-Integration (Instanz A: NODE_ENV=production, AUSFALLKETTE=false, Planwirkung<2027-01-01)", () => {
  /** @type {Awaited<ReturnType<typeof starteInstanz>> | null} */
  let srvA = null;
  let basis = "";
  let k = {};
  let ausfallId = "";

  beforeAll(async () => {
    const mAusfall = baueAusfallMandant({ ausfallketteAktiv: true });
    ausfallId = mAusfall.id;
    const mPilotJetztSeed = {
      ...bauePilotMandant(),
      id: "m-pilot-jetzt",
      name: "Pilotbetrieb D-07 Aktuell GmbH",
      seit: "2026-12-21",
      preisgestaltung: {
        pilot: { seit: "2026-12-21", von: "Betreiber", grund: "Pilotprogramm D-07 aktuell" },
        addons: ["branding"],
        support: "premium",
        intelligence: {
          tarif: "assist",
          ab: STICHTAG.slice(0, 7),
          zustimmung: { von: "Leitung", datum: "2026-12-21" },
        },
        einmalig: [{ art: "einrichtung", id: "setup-jetzt", text: "Einrichtung Basis", betrag: 199, monat: STICHTAG.slice(0, 7) }],
      },
    };
    const mandanten = [
      bauePflegeMandant(),                      // betrieb 0: m-pflege
      baueKlinikMandant("m-klinik-ohne", [], true),     // betrieb 1: m-klinik-ohne
      baueKlinikMandant("m-klinik-mit", ["klinik"], false), // betrieb 2: m-klinik-mit
      baueSicherheitMandant(),                  // betrieb 3: m-sich
      baueIndustrieMandant(),                   // betrieb 4: m-ind
      baueAutoMandant(),                        // betrieb 5: m-auto
      bauePilotMandant(),                       // betrieb 6: m-pilot
      mAusfall,                                 // betrieb 7: ausfallId
      mPilotJetztSeed,                          // betrieb 8: m-pilot-jetzt
    ];

    const kontenListe = [
      { alias: "betreiber", rolle: "betreiber", person: null, mandantId: null, betrieb: 0 },
      { alias: "pfLeit", rolle: "leitung", person: "pf-leit", mandantId: "m-pflege", betrieb: 0 },
      { alias: "pfMa", rolle: "mitarbeiter", person: "pf-ma", mandantId: "m-pflege", betrieb: 0 },
      { alias: "klOhneLeit", rolle: "leitung", person: "m-klinik-ohne-leit", mandantId: "m-klinik-ohne", betrieb: 1 },
      { alias: "klMitLeit", rolle: "leitung", person: "m-klinik-mit-leit", mandantId: "m-klinik-mit", betrieb: 2 },
      { alias: "klMitSub", rolle: "subplaner", person: "m-klinik-mit-sub", mandantId: "m-klinik-mit", betrieb: 2 },
      { alias: "klMitMa", rolle: "mitarbeiter", person: "m-klinik-mit-ma", mandantId: "m-klinik-mit", betrieb: 2 },
      { alias: "siLeit", rolle: "leitung", person: "si-leit", mandantId: "m-sich", betrieb: 3 },
      { alias: "siSub", rolle: "subplaner", person: "si-sub", mandantId: "m-sich", betrieb: 3 },
      { alias: "siBr", rolle: "betriebsrat", person: "si-br", mandantId: "m-sich", betrieb: 3 },
      { alias: "siMa", rolle: "mitarbeiter", person: "si-ma", mandantId: "m-sich", betrieb: 3 },
      { alias: "inLeit", rolle: "leitung", person: "in-leit", mandantId: "m-ind", betrieb: 4 },
      { alias: "inPlan", rolle: "planer", person: "in-plan", mandantId: "m-ind", betrieb: 4 },
      { alias: "inMa", rolle: "mitarbeiter", person: "in-ma", mandantId: "m-ind", betrieb: 4 },
      { alias: "auLeit", rolle: "leitung", person: "au-leit", mandantId: "m-auto", betrieb: 5 },
      { alias: "auMa", rolle: "mitarbeiter", person: "au-ma1", mandantId: "m-auto", betrieb: 5 },
      { alias: "afLeit", rolle: "leitung", person: "r-p001", mandantId: ausfallId, betrieb: 7 },
      { alias: "afPlan", rolle: "planer", person: "r-p002", mandantId: ausfallId, betrieb: 7 },
      { alias: "afAusfall", rolle: "mitarbeiter", person: "r-p010", mandantId: ausfallId, betrieb: 7 },
    ];

    srvA = await starteInstanz({
      prefix: "centric-p1-int-a-",
      raum: RAUM_A,
      mandanten,
      kontenListe,
      extraEnv: {
        CENTRIC_AUSFALLKETTE_AN: "false",
        CENTRIC_IMPORT_AKTIV: "true",
        CENTRIC_IMPORT_PLANMUSTER: "true",
        CENTRIC_SCHICHTMODELL_PFLEGE: "true",
        // 12.04: bewusst VOR 2027-01-01 und OHNE Freigabeliste -> Planwirkung fail-closed AUS!
        CENTRIC_SCHICHTMODELL_WIRKUNG: "an",
        CENTRIC_SCHICHTMODELL_WIRKUNG_AB: "2026-12-01",
        CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE: "",
        // 18.01: schneller Scheduler-Takt für echten Durchstich im Test
        CENTRIC_PLANER_AUTO_SCHEDULER: "an",
        CENTRIC_PLANER_AUTO_DEBOUNCE_MS: "0",
        CENTRIC_PLANER_AUTO_TAKT_MS: "250",
        CENTRIC_PLANER_AUTO_SWEEP_MS: "60000",
      },
    });
    basis = srvA.basis;
    k = srvA.konten;

    await richte2FAEinUndMeldeAn(basis, k.betreiber);
    for (const alias of Object.keys(k)) {
      if (alias === "betreiber") continue;
      k[alias].token = await anmelden(basis, k[alias].code);
    }
  }, 90000);

  afterAll(async () => {
    if (srvA) await srvA.aufraeumen();
    srvA = null;
  });

  it("1. 09.04 Pflegequal + PeBeM § 113c: Serverdaten-Trennung vollstationaer vs. ambulant, § 43b-Sperre & wert: null unangetastet", async () => {
    const start = await bestandLaden(basis, k.pfLeit.token, "m-pflege");
    expect(modulAktiv(start.mandant, "pflegequal")).toBe(true);

    // § 43b Betreuungsqualifikation in Gruppe "fachkraft" oder "assistenz" -> fail-closed 403
    const fehlMisch = await bestandSpeichern(
      basis,
      k.pfLeit.token,
      mitMandant(start.bestand, "m-pflege", (m) => ({
        ...m,
        pflegeNiveaus: [{ id: "niv-bad", name: "Falsch", gruppe: "assistenz", versorgung: "vollstationaer", qualifikationen: ["q-betr"] }],
      })),
      start.etag,
    );
    expect(fehlMisch.status, fehlMisch.text).toBe(403);
    expect(fehlMisch.text).toContain("43b");

    // Saubere Trennung vollstationaer vs. ambulant vs. betreuung über echten Server-Roundtrip
    const okPut = await bestandSpeichern(
      basis,
      k.pfLeit.token,
      mitMandant(start.bestand, "m-pflege", (m) => ({
        ...m,
        pflegeNiveaus: [
          { id: "niv-fk-voll", name: "Fachkraft vollstationär", gruppe: "fachkraft", versorgung: "vollstationaer", qualifikationen: ["q-fk"] },
          { id: "niv-ass-amb", name: "Assistenz ambulant", gruppe: "assistenz", versorgung: "ambulant", qualifikationen: ["q-ass"] },
          { id: "niv-betr", name: "Betreuung § 43b", gruppe: "betreuung", versorgung: "vollstationaer", qualifikationen: ["q-betr"] },
        ],
      })),
      start.etag,
    );
    expect(okPut.status, okPut.text).toBe(200);

    const nach = await bestandLaden(basis, k.pfLeit.token, "m-pflege");
    expect(nach.mandant.pflegeNiveaus).toHaveLength(3);

    // PeBeM-Standardgerüst enthält keinerlei erfundene Richtwerte / Zielanteile
    const fassung = PEBEM_STANDARD_VERSIONEN[0];
    expect(fassung.anhaltswerte).toBeNull();
    expect(fassung.fachkraftAnteilZiel).toBeNull();
    expect(fassung.pruefstatus).toBe("vorlaeufig");

    const vollEinheit = {
      id: "e-pf-voll",
      versorgungsform: "vollstationaer",
      bewohnerNachPflegegrad: { pg1: 2, pg2: 4, pg3: 6, pg4: 3, pg5: 1 },
      fachkraefte: 4,
      pflegekraefte: 8,
      assistenten: 4,
      betreuung: 2,
      qualifikationenInZaehlung: ["q-fk", "q-ass"],
    };
    const ambEinheit = {
      id: "e-pf-amb",
      versorgungsform: "ambulant",
      bewohnerNachPflegegrad: { pg2: 5 },
      fachkraefte: 2,
      pflegekraefte: 4,
    };

    const ergVoll = bewertePebemEinheit(vollEinheit, {
      fassung,
      qualifikationen: nach.mandant.qualifikationen,
      pflegeNiveaus: nach.mandant.pflegeNiveaus.filter((n) => n.versorgung === "vollstationaer"),
      heute: STICHTAG,
    });
    expect(ergVoll.ok).toBe(true);
    expect(ergVoll.zustand).toBe("vorlaeufig");
    expect(ergVoll.sperrt).toBe(false);
    expect(ergVoll.kennzahlen.bewohnerGesamt).toBe(16);
    expect(ergVoll.kennzahlen.betreuungGetrennt).toBe(2);
    expect(ergVoll.kennzahlen.anhaltswerte).toBeNull();
    expect(ergVoll.kennzahlen.fachkraftAnteilZiel).toBeNull();
    expect(ergVoll.kennzahlen.zielErreicht).toBeNull();

    const ergAmb = bewertePebemEinheit(ambEinheit, {
      fassung,
      qualifikationen: nach.mandant.qualifikationen,
      heute: STICHTAG,
    });
    expect(ergAmb.ok).toBe(true);
    expect(ergAmb.zustand).toBe("nicht_anwendbar");
    expect(ergAmb.sperrt).toBe(false);
    expect(ergAmb.kennzahlen).toBeNull();
    expect(ergAmb.grund).toContain("Landesrahmenvertrag");

    // Betreuungskraft § 43b in Zählung → fail-closed "ungueltig"
    const ergBetr = bewertePebemEinheit({ ...vollEinheit, qualifikationenInZaehlung: ["q-betr"] }, {
      fassung,
      qualifikationen: nach.mandant.qualifikationen,
      heute: STICHTAG,
    });
    expect(ergBetr.ok).toBe(false);
    expect(ergBetr.zustand).toBe("ungueltig");

    // UI-Hinweis ohne JSX (src/module/pebem-hinweis.js) gegen reale Serverdaten
    const htmlVoll = renderToStaticMarkup(h(PebemHinweis, { m: nach.mandant, einheit: vollEinheit, fassung, heute: STICHTAG }));
    expect(htmlVoll).toContain("rein hinweisgebend");
    expect(htmlVoll).toContain("vorläufig");
    expect(htmlVoll).toContain("Kein Fachkraft-Zielanteil hinterlegt (noch zu pflegen)");
    expect(htmlVoll).not.toContain("Hinterlegter Zielanteil");
    expect(htmlVoll).toContain("FN-12");
    const htmlAmb = renderToStaticMarkup(h(PebemHinweis, { m: nach.mandant, einheit: ambEinheit, fassung, heute: STICHTAG }));
    expect(htmlAmb).toContain("Nicht anwendbar");
    expect(htmlAmb).toContain("Landesrahmenvertrag");
  }, 60000);

  it("2. 10.03 Funktionsdienste (M8) fail-closed FB3-18: Paket Klinik, Schalter, Rollen-/Mandantentrennung & 409-Konflikt", async () => {
    // 1. Ohne Paket Klinik -> fail-closed 403
    const ohne = await bestandLaden(basis, k.klOhneLeit.token, "m-klinik-ohne");
    expect(modulAktiv(ohne.mandant, "funktionsdienst")).toBe(false);
    const putOhnePaket = await bestandSpeichern(
      basis,
      k.klOhneLeit.token,
      mitMandant(ohne.bestand, "m-klinik-ohne", (m) => ({
        ...m,
        funktionsbereiche: [{ id: "fb-op", name: "OP-Saal 1", soll: { "d-f": 1 }, qualifikationen: ["q-op"] }],
      })),
      ohne.etag,
    );
    expect(putOhnePaket.status, putOhnePaket.text).toBe(403);

    // 2. Mit Paket Klinik, aber Schalter AUS -> fail-closed 403
    const mitAus = await bestandLaden(basis, k.klMitLeit.token, "m-klinik-mit");
    expect(modulAktiv(mitAus.mandant, "funktionsdienst")).toBe(false);
    const putAus = await bestandSpeichern(
      basis,
      k.klMitLeit.token,
      mitMandant(mitAus.bestand, "m-klinik-mit", (m) => ({
        ...m,
        funktionsbereiche: [{ id: "fb-op", name: "OP-Saal 1", soll: { "d-f": 1 }, qualifikationen: ["q-op"] }],
      })),
      mitAus.etag,
    );
    expect(putAus.status, putAus.text).toBe(403);

    // 3. Leitung schaltet M8 ein und speichert Bereich + Plan
    const schaltAn = await bestandSpeichern(
      basis,
      k.klMitLeit.token,
      mitMandant(mitAus.bestand, "m-klinik-mit", (m) => ({
        ...m,
        einstellungen: { ...m.einstellungen, branchenmodule: { funktionsdienst: { an: true } } },
        funktionsbereiche: [{ id: "fb-op", name: "OP-Saal 1", soll: { "d-f": 1 }, qualifikationen: ["q-op"] }],
        funktionsPlan: { [`m-klinik-mit-ma|${D_MOD}`]: "fb-op" },
      })),
      mitAus.etag,
    );
    expect(schaltAn.status, schaltAn.text).toBe(200);

    const nachAn = await bestandLaden(basis, k.klMitLeit.token, "m-klinik-mit");
    expect(modulAktiv(nachAn.mandant, "funktionsdienst")).toBe(true);
    expect(nachAn.mandant.funktionsbereiche.map((b) => b.id)).toEqual(["fb-op"]);
    expect(nachAn.mandant.funktionsPlan[`m-klinik-mit-ma|${D_MOD}`]).toBe("fb-op");

    // 4. Rollen- & Mandantentrennung: MA/Subplaner dürfen Sachfeld funktionsbereiche nicht ändern; fremder Mandant sieht m-klinik-mit nicht
    const maVersuch = await bestandLaden(basis, k.klMitMa.token, "m-klinik-mit");
    await bestandSpeichern(
      basis,
      k.klMitMa.token,
      mitMandant(maVersuch.bestand, "m-klinik-mit", (m) => ({ ...m, funktionsbereiche: [] })),
      maVersuch.etag,
    );
    const subVersuch = await bestandLaden(basis, k.klMitSub.token, "m-klinik-mit");
    await bestandSpeichern(
      basis,
      k.klMitSub.token,
      mitMandant(subVersuch.bestand, "m-klinik-mit", (m) => ({ ...m, funktionsbereiche: [{ id: "fb-evil", name: "Evil", soll: {} }] })),
      subVersuch.etag,
    );
    const pflegeSicht = await api(basis, "/api/bestand", { token: k.pfLeit.token });
    expect(pflegeSicht.data.bestand.mandanten.map((m) => m.id)).toEqual(["m-pflege"]);

    // 5. FB3-18: Waisenschutz (403) & veralteter ETag-Konflikt (409) schützen gespeicherten Stand
    const aktuell = await bestandLaden(basis, k.klMitLeit.token, "m-klinik-mit");
    expect(aktuell.mandant.funktionsbereiche.map((b) => b.id)).toEqual(["fb-op"]);
    const waise = await bestandSpeichern(
      basis,
      k.klMitLeit.token,
      mitMandant(aktuell.bestand, "m-klinik-mit", (m) => ({ ...m, funktionsbereiche: [] })),
      aktuell.etag,
    );
    expect(waise.status, waise.text).toBe(403);

    const konflikt = await bestandSpeichern(
      basis,
      k.klMitLeit.token,
      mitMandant(aktuell.bestand, "m-klinik-mit", (m) => ({ ...m, name: "Stale Update" })),
      mitAus.etag,
    );
    expect(konflikt.status, konflikt.text).toBe(409);

    const pruef = await bestandLaden(basis, k.klMitLeit.token, "m-klinik-mit");
    expect(pruef.mandant.name).toBe("Synthetische Klinik m-klinik-mit");
    expect(pruef.mandant.funktionsbereiche.map((b) => b.id)).toEqual(["fb-op"]);
  }, 60000);

  it("3. 16.03 Objektposten / Objektbericht / Anlagenbindung (M1/M3/M10) fail-closed FB3-11/19", async () => {
    // M3 Objektbericht: unauth 401, Rollen ohne vollen Zugriff 403, Modul aus 403
    const obPfad = `/api/objektbericht?objekt=obj-nord&von=${D_OB_OFFEN}&bis=${D_OB_OK}`;
    expect((await api(basis, obPfad)).status).toBe(401);
    for (const [label, tok] of [["subplaner", k.siSub.token], ["betriebsrat", k.siBr.token], ["mitarbeiter", k.siMa.token]]) {
      const r = await api(basis, obPfad, { token: tok });
      expect(r.status, label).toBe(403);
      expect(r.data.code).toBe("OBJEKTBERICHT_ROLLE");
    }
    const aus = await api(basis, obPfad, { token: k.siLeit.token });
    expect(aus.status, aus.text).toBe(403);
    expect(aus.data.code).toBe("OBJEKTBERICHT_MODUL_WIRKT_NICHT");

    // Mandantentrennung: Pflege-Leitung darf keinen Sicherheits-Objektbericht abrufen
    const fremd = await api(basis, obPfad, { token: k.pfLeit.token });
    expect(fremd.status, fremd.text).toBe(403);
    expect(fremd.data.code).toBe("OBJEKTBERICHT_MODUL_WIRKT_NICHT");

    // Ohne Mitbestimmungsbestätigung bleibt M3 fail-closed
    const siStart = await bestandLaden(basis, k.siLeit.token, "m-sich");
    const ohneMb = await bestandSpeichern(
      basis,
      k.siLeit.token,
      mitMandant(siStart.bestand, "m-sich", (m) => ({
        ...m,
        einstellungen: {
          ...m.einstellungen,
          branchenmodule: { ...m.einstellungen.branchenmodule, objektbericht: { an: true } },
        },
      })),
      siStart.etag,
    );
    expect(ohneMb.status, ohneMb.text).toBe(403);

    // Mit bestätigter Mitbestimmung -> M3 aktiv
    const mitMb = await bestandSpeichern(
      basis,
      k.siLeit.token,
      mitMandant(siStart.bestand, "m-sich", (m) => ({
        ...m,
        einstellungen: {
          ...m.einstellungen,
          branchenmodule: {
            ...m.einstellungen.branchenmodule,
            objektbericht: { an: true, mitbestimmung: { bestaetigt: true, grundlage: "BV Objektbericht 2026" } },
          },
        },
      })),
      siStart.etag,
    );
    expect(mitMb.status, mitMb.text).toBe(200);

    // FB3-11: Ungültige Abfragen -> 400 fail-closed
    expect((await api(basis, `/api/objektbericht?objekt=obj-nord&von=2026-02-31&bis=${D_OB_OK}`, { token: k.siLeit.token })).status).toBe(400);
    expect((await api(basis, `${obPfad}&extra=1`, { token: k.siLeit.token })).status).toBe(400);
    expect((await api(basis, `/api/objektbericht?objekt=unbekannt&von=${D_OB_OFFEN}&bis=${D_OB_OK}`, { token: k.siLeit.token })).status).toBe(404);

    // JSON- & CSV-Roundtrip: bestätigter Tag ok, unbestätigter Tag "ungeklärt" (nie 0), keine PII/Freitexte
    const jsonRes = await api(basis, obPfad, { token: k.siLeit.token });
    expect(jsonRes.status, jsonRes.text).toBe(200);
    expect(jsonRes.data.verdichtung.kleineZahl).toBe(true);
    expect(jsonRes.data.verdichtung.hinweise).toContain(OBJEKTBERICHT_HINWEIS_KLEINE_ZAHL);
    const zOk = jsonRes.data.bericht.tage.find((t) => t.datum === D_OB_OK).zeilen[0];
    const zOffen = jsonRes.data.bericht.tage.find((t) => t.datum === D_OB_OFFEN).zeilen[0];
    expect(zOk).toMatchObject({ posten: "po-tor", soll: 2, ist: 1, fehlt: 1, status: "ok" });
    expect(zOffen).toMatchObject({ posten: "po-tor", soll: 2, ist: null, fehlt: null, status: "ungeklärt" });
    for (const verboten of ["si-ma", "Lukas", "Wache", "GEHEIMTEXT_FREITEXT_WACHBUCH"]) {
      expect(jsonRes.text, `Leak ${verboten}`).not.toContain(verboten);
    }

    const csvRes = await api(basis, `${obPfad}&format=csv`, { token: k.siLeit.token });
    expect(csvRes.status, csvRes.text).toBe(200);
    expect(csvRes.data.csv.inhalt).toContain("ungeklärt");
    expect(csvRes.data.csv.inhalt).not.toContain("si-ma");
    expect(csvRes.data.csv.inhalt).not.toContain("GEHEIMTEXT_FREITEXT_WACHBUCH");

    // M10 Anlagenbindung: Sicherheitsbetrieb (ohne Paket Industrie) -> 403
    const siNach = await bestandLaden(basis, k.siLeit.token, "m-sich");
    const anlOhnePaket = await bestandSpeichern(
      basis,
      k.siLeit.token,
      mitMandant(siNach.bestand, "m-sich", (m) => ({
        ...m,
        betriebsmittel: [{ id: "an-1", name: "Presse 1", art: "anlage", mindestBesetzung: { "d-w": 1 } }],
      })),
      siNach.etag,
    );
    expect(anlOhnePaket.status, anlOhnePaket.text).toBe(403);

    // M10 auf Industriebetrieb: Schalter AUS -> 403; Schalter AN + 2026-02-31 (FB3-19) -> 403; gültige Anlage -> 200
    const indStart = await bestandLaden(basis, k.inLeit.token, "m-ind");
    const anlAus = await bestandSpeichern(
      basis,
      k.inLeit.token,
      mitMandant(indStart.bestand, "m-ind", (m) => ({
        ...m,
        betriebsmittel: [{ id: "an-1", name: "Presse 1", art: "anlage", mindestBesetzung: { "d-f": 1 } }],
      })),
      indStart.etag,
    );
    expect(anlAus.status, anlAus.text).toBe(403);

    const anlBadDatum = await bestandSpeichern(
      basis,
      k.inLeit.token,
      mitMandant(indStart.bestand, "m-ind", (m) => ({
        ...m,
        einstellungen: { ...m.einstellungen, branchenmodule: { ...m.einstellungen.branchenmodule, anlagen: { an: true } } },
        betriebsmittel: [{
          id: "an-1",
          name: "Presse 1",
          art: "anlage",
          mindestBesetzung: { "d-f": 1 },
          grundlage: "GB-2026-01",
          laufzeit: { wochentage: [true, true, true, true, true, false, false], ausnahmen: [{ datum: "2026-02-31", laeuft: true }] },
        }],
      })),
      indStart.etag,
    );
    expect(anlBadDatum.status, anlBadDatum.text).toBe(403);

    const anlOk = await bestandSpeichern(
      basis,
      k.inLeit.token,
      mitMandant(indStart.bestand, "m-ind", (m) => ({
        ...m,
        einstellungen: { ...m.einstellungen, branchenmodule: { ...m.einstellungen.branchenmodule, anlagen: { an: true } } },
        betriebsmittel: [{
          id: "an-1",
          name: "Presse 1",
          art: "anlage",
          mindestBesetzung: { "d-f": 1 },
          grundlage: "GB-2026-01",
          laufzeit: { wochentage: [true, true, true, true, true, false, false], ausnahmen: [{ datum: "2026-12-25", laeuft: false }] },
        }],
      })),
      indStart.etag,
    );
    expect(anlOk.status, anlOk.text).toBe(200);
    const indNach = await bestandLaden(basis, k.inLeit.token, "m-ind");
    expect(indNach.mandant.betriebsmittel.map((x) => x.id)).toEqual(["an-1"]);
  }, 60000);

  it("4. 12.05 Kontischichtmodelle (M12) fail-closed FB3-09 + P0-B Dienstmodellanalyse HTTP-Roundtrip", async () => {
    // M12 Paketgrenze: Pflegebetrieb ohne Paket Industrie darf kontimodelle nicht aktivieren
    const pf = await bestandLaden(basis, k.pfLeit.token, "m-pflege");
    const pfKonti = await bestandSpeichern(
      basis,
      k.pfLeit.token,
      mitMandant(pf.bestand, "m-pflege", (m) => ({
        ...m,
        einstellungen: { ...m.einstellungen, branchenmodule: { ...m.einstellungen.branchenmodule, kontimodelle: { an: true } } },
      })),
      pf.etag,
    );
    expect(pfKonti.status, pfKonti.text).toBe(403);
    expect(modulAktiv(pf.mandant, "kontimodelle")).toBe(false);

    // Ungültiger M12-Parameter -> fail-closed 403
    const ind = await bestandLaden(basis, k.inLeit.token, "m-ind");
    expect(modulAktiv(ind.mandant, "kontimodelle")).toBe(true);
    const badPar = await bestandSpeichern(
      basis,
      k.inLeit.token,
      mitMandant(ind.bestand, "m-ind", (m) => ({
        ...m,
        einstellungen: {
          ...m.einstellungen,
          branchenmodule: { ...m.einstellungen.branchenmodule, kontimodelle: { an: true, parameter: { sollWochenstunden: -5 } } },
        },
      })),
      ind.etag,
    );
    expect(badPar.status, badPar.text).toBe(403);

    // FB3-09 Rechenkern mit DST & echtem Ausgleichszeitraum gegen Server-Dienstarten
    // Nachtdienst N (22:00–06:00) kreuzt Europe/Berlin-Zeitumstellung mit Start am 28.03. (-1 h) bzw. 24.10. (+1 h).
    const da = Object.fromEntries(ind.mandant.dienstarten.map((d) => [d.kurz, { start: d.start, ende: d.ende }]));
    const modell = { tage: ["N"], gruppen: 1, versatzTage: 0, vollkonti: true, dienste: ["N"] };
    expect(ausgleichsZeitraum({ stichtag: "2026-02-31", monate: 6 })).toHaveProperty("fehler");
    expect(kontiZeitraumStunden(modell, da, { von: "2026-03-28", bis: "2026-03-28" })).toMatchObject({ istStunden: 7, dstVersatzStunden: -1 });
    expect(kontiZeitraumStunden(modell, da, { von: "2026-10-24", bis: "2026-10-24" })).toMatchObject({ istStunden: 9, dstVersatzStunden: 1 });
    expect(jahresabgleich(kontiKennzahlen(modell, da, { stichtag: "2026-03-28" }), null, 8, { jahr: 2026, modell, dienstzeiten: da }).offen).toBe(true);

    // P0-B HTTP-Roundtrip auf m-ind (vergleichen -> vorschau -> uebernehmen)
    expect((await api(basis, "/api/dienstmodell/vergleichen", { methode: "POST", token: k.inMa.token, body: {} })).status).toBe(403);
    expect((await api(basis, "/api/dienstmodell/vergleichen", { methode: "POST", token: k.inLeit.token, body: { mandantId: "m-pflege" } })).status).toBe(403);
    expect((await api(basis, "/api/dienstmodell/uebernehmen-vorschau", { methode: "POST", token: k.inPlan.token, body: { modellId: "fuenf-schicht", abDatum: MORGEN } })).status).toBe(403);
    expect((await api(basis, "/api/dienstmodell/uebernehmen-vorschau", { methode: "POST", token: k.inLeit.token, body: { modellId: "fuenf-schicht", abDatum: "2027-02-29" } })).status).toBe(422);

    const vBody = { kandidatIds: ["bestand", "fuenf-schicht"], horizont: "monat", seed: 20261224, stichtag: MORGEN };
    const v1 = await api(basis, "/api/dienstmodell/vergleichen", { methode: "POST", token: k.inLeit.token, body: vBody });
    const v2 = await api(basis, "/api/dienstmodell/vergleichen", { methode: "POST", token: k.inPlan.token, body: vBody });
    expect(v1.status, v1.text).toBe(200);
    expect(v2.status, v2.text).toBe(200);
    expect(v1.data.rangfolge).toEqual(v2.data.rangfolge);
    expect(v1.data.rangfolge[0].kategorien.kostenindikation.status).toBe("nicht_bewertbar");

    const vor = await api(basis, "/api/dienstmodell/uebernehmen-vorschau", {
      methode: "POST",
      token: k.inLeit.token,
      body: { modellId: "fuenf-schicht", abDatum: MORGEN, horizont: "monat", seed: 20261224 },
    });
    expect(vor.status, vor.text).toBe(200);
    const vHash = vor.data.vorschau.vorschauHash;
    expect((await api(basis, "/api/dienstmodell/uebernehmen", {
      methode: "POST",
      token: k.inLeit.token,
      body: { modellId: "fuenf-schicht", abDatum: MORGEN, horizont: "monat", seed: 20261224, checklisteBestaetigt: true, vorschauHash: "falsch" },
    })).status).toBe(422);

    const ueb = await api(basis, "/api/dienstmodell/uebernehmen", {
      methode: "POST",
      token: k.inLeit.token,
      body: { modellId: "fuenf-schicht", abDatum: MORGEN, horizont: "monat", seed: 20261224, checklisteBestaetigt: true, vorschauHash: vHash },
    });
    expect(ueb.status, ueb.text).toBe(200);
    const indNach = await bestandLaden(basis, k.inLeit.token, "m-ind");
    expect(indNach.mandant.schichtmodelle.some((x) => x.id === ueb.data.uebernommen.id)).toBe(true);
  }, 60000);

  it("5. 18.01 P0-A Planungsreife → Erstentwurf → Persistenz: maxFolge/maxNachtFolge fail-closed & Reload-Konsistenz", async () => {
    // Rollen-Fail-Closed
    expect((await api(basis, `/api/planer-auto-status?ym=${YM_AUTO}`, { token: k.auMa.token })).status).toBe(403);
    expect((await api(basis, "/api/planer-auto-ausloesen", { methode: "POST", token: k.auMa.token, body: { ym: YM_AUTO } })).status).toBe(403);

    // Leitung aktiviert KI-Steuerung + Planer + Modus "automatisch" über echten PUT /api/bestand
    const auInit = await bestandLaden(basis, k.auLeit.token, "m-auto");
    const aktPut = await bestandSpeichern(
      basis,
      k.auLeit.token,
      mitMandant(auInit.bestand, "m-auto", (m) => ({
        ...m,
        einstellungen: {
          ...m.einstellungen,
          kiSteuerung: {
            betriebsratFrage: { antwort: "nein" },
            betrieb: { an: true },
            planerSchalter: { an: true },
            planerModus: { modus: "automatisch" },
          },
        },
      })),
      auInit.etag,
    );
    expect(aktPut.status, aktPut.text).toBe(200);

    // Ohne maxFolge/maxNachtFolge -> fail-closed nicht bereit (keine stillen 6/4-Standardwerte!)
    const unreif = await api(basis, `/api/planer-auto-status?ym=${YM_AUTO}`, { token: k.auLeit.token });
    expect(unreif.status, unreif.text).toBe(200);
    expect(unreif.data.modus).toBe("automatisch");
    expect(unreif.data.reife.bereit).toBe(false);
    const lueckenText = JSON.stringify(unreif.data.reife.luecken);
    expect(lueckenText).toContain("maxFolge");
    expect(lueckenText).toContain("maxNachtFolge");

    // NaN / 0 / -1 / null in planungsreife() bleiben strikt fail-closed
    const auStart = await bestandLaden(basis, k.auLeit.token, "m-auto");
    for (const bad of [undefined, null, Number.NaN, 0, -1]) {
      const rBad = planungsreife(
        { ...auStart.mandant, einstellungen: { ...auStart.mandant.einstellungen, maxFolge: bad, maxNachtFolge: bad } },
        { von: YM_AUTO_ERSTER, bis: YM_AUTO_LETZTER, heute: STICHTAG },
      );
      expect(rBad.bereit, `bad=${String(bad)}`).toBe(false);
    }

    // Auslösen ohne Planungsgrenzen führt über echten Scheduler zu "nicht_bereit" (nie "entwurf_bereit")
    const auslUnreif = await api(basis, "/api/planer-auto-ausloesen", { methode: "POST", token: k.auLeit.token, body: { ym: YM_AUTO } });
    expect(auslUnreif.status, auslUnreif.text).toBe(202);
    let stUnreif = null;
    for (let i = 0; i < 40; i++) {
      const r = await api(basis, `/api/planer-auto-status?ym=${YM_AUTO}`, { token: k.auLeit.token });
      if (r.data.aufgabe && ["nicht_bereit", "fehler", "entwurf_bereit"].includes(r.data.aufgabe.zustand)) {
        stUnreif = r.data;
        break;
      }
      await warte(250);
    }
    expect(stUnreif?.aufgabe?.zustand).toBe("nicht_bereit");
    expect(stUnreif?.entwurf).toBeNull();

    // Jetzt gültige Grenzen setzen -> bereit -> Erstentwurf -> Dry-Run -> Übernahme -> Reload
    const fixPut = await bestandSpeichern(
      basis,
      k.auLeit.token,
      mitMandant(auStart.bestand, "m-auto", (m) => ({
        ...m,
        einstellungen: { ...m.einstellungen, maxFolge: 6, maxNachtFolge: 4 },
      })),
      auStart.etag,
    );
    expect(fixPut.status, fixPut.text).toBe(200);

    const reif = await api(basis, `/api/planer-auto-status?ym=${YM_AUTO}`, { token: k.auLeit.token });
    expect(reif.status, reif.text).toBe(200);
    expect(reif.data.reife.bereit).toBe(true);

    const ausl = await api(basis, "/api/planer-auto-ausloesen", { methode: "POST", token: k.auLeit.token, body: { ym: YM_AUTO } });
    expect(ausl.status, ausl.text).toBe(202);

    let fertig = null;
    for (let i = 0; i < 80; i++) {
      const r = await api(basis, `/api/planer-auto-status?ym=${YM_AUTO}`, { token: k.auLeit.token });
      if (r.data.aufgabe && r.data.aufgabe.zustand === "entwurf_bereit" && r.data.entwurf) {
        fertig = r.data;
        break;
      }
      if (r.data.aufgabe && r.data.aufgabe.zustand === "fehler") {
        throw new Error(`planer-auto fehler: ${JSON.stringify(r.data.aufgabe)}`);
      }
      await warte(250);
    }
    expect(fertig, "Kein Auto-Entwurf im Zeitfenster erstellt").toBeTruthy();
    expect(fertig.entwurf.herkunft).toBe("centric-auto-entwurf");
    expect(fertig.entwurf.uebernommen).toBe(false);
    expect(fertig.entwurf.veroeffentlicht).toBe(false);
    expect(fertig.entwurf.aktuell).toBe(true);
    expect(fertig.entwurf.gesetzt.length).toBeGreaterThan(0);

    const dry = await api(basis, "/api/planer-auto-uebernehmen", {
      methode: "POST",
      token: k.auLeit.token,
      body: {
        ym: YM_AUTO,
        aufgabeId: fertig.aufgabe.aufgabeId,
        basis: fertig.entwurf.basis,
        entwurfHash: fertig.entwurf.entwurfHash ?? null,
        bestaetigt: false,
      },
    });
    expect(dry.status, dry.text).toBe(200);
    expect(dry.data.geschrieben).toBe(false);

    const commit = await api(basis, "/api/planer-auto-uebernehmen", {
      methode: "POST",
      token: k.auLeit.token,
      body: {
        ym: YM_AUTO,
        aufgabeId: fertig.aufgabe.aufgabeId,
        basis: fertig.entwurf.basis,
        entwurfHash: fertig.entwurf.entwurfHash ?? null,
        bestaetigt: true,
      },
    });
    expect(commit.status, commit.text).toBe(200);
    expect(commit.data.geschrieben).toBe(true);
    expect(commit.data.anzahl).toBe(fertig.entwurf.gesetzt.length);

    // Reload-Konsistenz über frischen GET /api/bestand (Leitung sieht Entwurf, Mitarbeiter noch nicht)
    const reloaded = await bestandLaden(basis, k.auLeit.token, "m-auto");
    const beispiel = fertig.entwurf.gesetzt[0];
    expect(reloaded.mandant.abweichungen[`${beispiel.personId}|${beispiel.datum}`]).toBe(beispiel.dienstId);
    const maSicht = await bestandLaden(basis, k.auMa.token, "m-auto");
    expect(maSicht.mandant.abweichungen[`${beispiel.personId}|${beispiel.datum}`]).toBeUndefined();
  }, 60000);

  it("6. 12.04 Schichtzyklus-Import (T11): lesende Erkennung & fail-closed Planwirkung vor 2027-01-01 / ohne Freigabeliste", async () => {
    expect(SCHICHTMODELL_WIRKUNG_FRUEHESTENS).toBe("2027-01-01");
    // Umgebungsprufung auf den exakt selben Schaltern wie srvA
    const altAb = process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB;
    const altBe = process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE;
    const altWi = process.env.CENTRIC_SCHICHTMODELL_WIRKUNG;
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "an";
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = "2026-12-01";
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = "";
    try {
      expect(schichtmodellWirkungAb()).toBeNull();
      expect(schichtmodellWirkungWirksam()).toBe(false);
    } finally {
      if (altAb === undefined) delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB; else process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = altAb;
      if (altBe === undefined) delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE; else process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = altBe;
      if (altWi === undefined) delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG; else process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = altWi;
    }

    // Live-Server bestätigt: Planwirkung AUS (weder schichtmodellWirkung noch schichtfolgeServer)
    const gLeit = await api(basis, "/api/bestand", { token: k.inLeit.token });
    expect(gLeit.status).toBe(200);
    expect(gLeit.data.schichtmodellWirkung).toBeUndefined();
    const gMa = await api(basis, "/api/bestand", { token: k.inMa.token });
    expect(gMa.status).toBe(200);
    expect(gMa.data.schichtfolgeServer).toBeUndefined();

    // T11 rein lesende Erkennung: schichtzyklus upload -> analyse (nurVorschau: true, kein Klartext-Modellname)
    const zyklusCsv = [
      "Modell;Tag;Dienst",
      "GeheimZyklus26;1;F",
      "GeheimZyklus26;2;F",
      "GeheimZyklus26;3;S",
      "GeheimZyklus26;4;S",
      "GeheimZyklus26;5;-",
      "GeheimZyklus26;6;-",
      "GeheimZyklus26;7;-",
    ].join("\n");
    const up = await api(basis, "/api/import/upload?art=schichtzyklus", {
      methode: "POST",
      token: k.inLeit.token,
      rawBody: Buffer.from(zyklusCsv, "utf8"),
      headers: { "content-type": "application/octet-stream", "x-dateiname": encodeURIComponent("zyklus.csv") },
    });
    expect(up.status, up.text).toBe(201);
    const ana = await api(basis, "/api/import/analyse", { methode: "POST", token: k.inLeit.token, body: { vorgang: up.data.vorgang } });
    expect(ana.status, ana.text).toBe(200);
    expect(ana.data.unterstuetzt).toBe(true);
    expect(ana.data.nurVorschau).toBe(true);
    expect(ana.text).not.toContain("GeheimZyklus26");

    // planhistorie: rein lesend, Übernahme fail-closed 422 NUR_ANALYSE
    const hist = ["Personalnummer;Datum;Dienst"];
    const muster = ["F", "F", "S", "S", "-", "-", "-"];
    for (let i = 14; i >= 1; i--) hist.push(`PNR-X;${addDays(STICHTAG, -i)};${muster[(14 - i) % 7]}`);
    const upH = await api(basis, "/api/import/upload?art=planhistorie", {
      methode: "POST",
      token: k.inLeit.token,
      rawBody: Buffer.from(hist.join("\n"), "utf8"),
      headers: { "content-type": "application/octet-stream", "x-dateiname": encodeURIComponent("hist.csv") },
    });
    expect(upH.status, upH.text).toBe(201);
    const anaH = await api(basis, "/api/import/analyse", { methode: "POST", token: k.inLeit.token, body: { vorgang: upH.data.vorgang } });
    expect(anaH.status, anaH.text).toBe(200);
    expect(anaH.data.nurAnalyse).toBe(true);
    const uebH = await api(basis, "/api/import/uebernahme", { methode: "POST", token: k.inLeit.token, body: { vorgang: upH.data.vorgang } });
    expect(uebH.status, uebH.text).toBe(422);
    expect(uebH.data.code).toBe("NUR_ANALYSE");
  }, 60000);

  it("7a. 21.01 + 25.02 Krankmeldung → Ausfallkette (REQ-049) Schalter AUS: 404 & 0 Ketten", async () => {
    expect((await api(basis, "/api/ausfallkette-status", { token: k.afLeit.token })).status).toBe(404);
    expect((await api(basis, "/api/ausfallkette-steuern", {
      methode: "POST",
      token: k.afLeit.token,
      body: { ketteId: "ak-dummy", aktion: "pause" },
    })).status).toBe(404);

    const melden = await api(basis, "/api/krankmeldung", {
      methode: "POST",
      token: k.afAusfall.token,
      body: { aktion: "melden", von: D_AUSFALL, bis: D_AUSFALL, notiz: "Ausfall-Aus-Probe" },
    });
    expect(melden.status, melden.text).toBe(200);
    const best = await api(basis, "/api/krankmeldung", {
      methode: "POST",
      token: k.afPlan.token,
      body: { aktion: "endgueltig", id: melden.data.fall.id },
    });
    expect(best.status, best.text).toBe(200);

    const ketten = await srvA.mitStore(async (s) => {
      const l = await s.list({ prefix: ketteSchluessel(RAUM_A, ausfallId, "") });
      return Array.isArray(l) ? l : (l && l.blobs) || [];
    });
    expect(ketten).toHaveLength(0);
  }, 60000);

  it("8. 63 (W-OP-43) pilotD07 Abrechnungs-Parität über echten Server-/Engine-Pfad & buchung_aktiv=false", async () => {
    // Priority-Support-Gate bleibt hart geschlossen
    const prio = prioritySupportStatus(PREISVERSION_2027);
    expect(prio).toBeTruthy();
    expect(prio.aktiv).toBe(false);
    expect(prio.buchung_aktiv).toBe(false);

    const bGet = await api(basis, "/api/bestand", { token: k.betreiber.token });
    expect(bGet.status, bGet.text).toBe(200);
    const mPilot = bGet.data.bestand.mandanten.find((m) => m.id === "m-pilot");
    expect(mPilot).toBeTruthy();

    const dbSnap = {
      ...bGet.data.bestand,
      betreiber: {
        ...BETREIBER_LEER,
        firma: "CENTRIC Prüfbetreiber GmbH",
        anschrift: "Teststraße 1\n12345 Prüfstadt",
        ustId: "DE123456789",
        iban: "DE89370400440532013000",
        steuersatz: 19,
        zahlungsziel: 14,
      },
      tarife: [],
      protokoll: [],
    };
    // 1) Voller künftiger Monat (2027-03): exakte Cent-Parität über realen HTTP-Pfad POST /api/rabatte/vorschau
    const monatVoll = "2027-03";
    const rumpfVoll = vorschauRumpfFuer(dbSnap, mPilot, monatVoll);
    expect(rumpfVoll.posten.map((p) => p.art).sort()).toEqual(["addon", "creditNachbuchung", "einrichtung", "support"]);

    const rabRes = await api(basis, "/api/rabatte/vorschau", {
      methode: "POST",
      token: k.betreiber.token,
      body: { ...rumpfVoll, mandantId: "m-pilot", abrechnungsMonat: monatVoll },
    });
    expect(rabRes.status, rabRes.text).toBe(200);
    expect(rabRes.data.ok).toBe(true);

    const rgVoll = baueRechnung(dbSnap, mPilot, monatVoll, { rabattErgebnis: rabRes.data });
    // Branding (49) + Premium (149) = 198 -> 10 % Jahresrabatt = 19.80 -> 178.20 + Nachbuchung (15) + Einrichtung (199) = 392.20
    expect(rgVoll.netto).toBe(392.2);
    expect(rgVoll.rabattBetrag).toBe(19.8);
    expect(rgVoll.steuer).toBe(74.52);
    expect(rgVoll.brutto).toBe(466.72);
    expect("fehler" in rechnungenPruefen([rgVoll], [], { mandanten: [mPilot], heute: "2027-03-10", jetzt: "2027-03-10T10:00:00.000Z" })).toBe(false);

    // 2) Laufender Monat (STICHTAG-Monat, <= heute): echte Server-Persistenz (PUT /api/bestand -> rechnungenPruefen)
    const monatJetzt = STICHTAG.slice(0, 7);
    const mPilotJetzt = dbSnap.mandanten.find((x) => x.id === "m-pilot-jetzt");
    expect(mPilotJetzt).toBeTruthy();
    const rumpfJetzt = vorschauRumpfFuer(dbSnap, mPilotJetzt, monatJetzt);
    expect(rumpfJetzt.posten.map((p) => p.art).sort()).toEqual(["addon", "einrichtung", "support"]);
    const rabJetzt = await api(basis, "/api/rabatte/vorschau", {
      methode: "POST",
      token: k.betreiber.token,
      body: { ...rumpfJetzt, mandantId: "m-pilot-jetzt", abrechnungsMonat: monatJetzt },
    });
    expect(rabJetzt.status, rabJetzt.text).toBe(200);
    const rgJetzt = baueRechnung(dbSnap, mPilotJetzt, monatJetzt, { rabattErgebnis: rabJetzt.data });

    const saveOk = await bestandSpeichern(
      basis,
      k.betreiber.token,
      { ...bGet.data.bestand, rechnungen: [rgJetzt] },
      bGet.data.etag,
    );
    expect(saveOk.status, saveOk.text).toBe(200);

    // Manipulierte Pilot-Rechnung mit berechnetem Grundtarif -> fail-closed HTTP 422 (RECHNUNG_PAKET)
    const nachOk = await api(basis, "/api/bestand", { token: k.betreiber.token });
    const rgBad = structuredClone(rgJetzt);
    rgBad.nummer = `${rgJetzt.nummer}-BAD`;
    delete rgBad.lfd;
    delete rgBad.erstellt;
    const musterMenge = rgJetzt.positionen[0]?.menge ?? 1;
    rgBad.positionen = [
      { text: "Grundgebühr Basis", menge: musterMenge, einzel: "89,00\u00a0€", betrag: "89,00\u00a0€" },
      ...rgJetzt.positionen,
    ];
    rgBad.netto = Math.round((rgJetzt.netto + 89) * 100) / 100;
    rgBad.steuer = Math.round(rgBad.netto * rgBad.steuersatz) / 100;
    rgBad.brutto = Math.round((rgBad.netto + rgBad.steuer) * 100) / 100;
    const saveBad = await bestandSpeichern(
      basis,
      k.betreiber.token,
      { ...nachOk.data.bestand, rechnungen: [...nachOk.data.bestand.rechnungen, rgBad] },
      nachOk.data.etag,
    );
    expect(saveBad.status, saveBad.text).toBe(422);
    expect(saveBad.data.code).toBe(RECHNUNG_CODE.PAKET);

    // Gegenprobe: Zurückdatieren von pilot.seit auf m-pilot wird serverseitig verworfen (pilotNachServerregel)
    const backdate = await bestandSpeichern(
      basis,
      k.betreiber.token,
      mitMandant(nachOk.data.bestand, "m-pilot", (m) => ({
        ...m,
        preisgestaltung: { ...m.preisgestaltung, pilot: { ...m.preisgestaltung.pilot, seit: "2026-12-01" } },
      })),
      nachOk.data.etag,
    );
    expect(backdate.status, backdate.text).toBe(200);
    const pilotStand = backdate.data.vertragsstand.find((x) => x.id === "m-pilot");
    expect(pilotStand.preisgestaltung.pilot.seit).toBe("2027-01-01");
  }, 60000);

  it("9. 68 (W-OP-38) EpochenFehler / Vier-Augen fail-closed bei CENTRIC_BETREIBER_WR4_FREIGABE=0", async () => {
    const envAus = { CENTRIC_BETREIBER_WR4_FREIGABE: "0" };
    expect(wr4SchalterAn(envAus)).toBe(false);

    // Kein HTTP-Bypass für Betreiber-2FA-Zurücksetzen
    expect((await api(basis, "/api/betreiber-2fa-zuruecksetzen", { methode: "POST", token: k.betreiber.token, body: {} })).status).toBe(404);
    const reEnroll = await api(basis, "/api/anmelden", {
      methode: "POST",
      body: { zugangscode: k.betreiber.code, zweifaktorAktion: "beginnen" },
    });
    expect(reEnroll.ok).toBe(false);

    // WR-4 API-Aufrufe verweigern bei CENTRIC_BETREIBER_WR4_FREIGABE=0 strikt fail-closed
    await srvA.mitStore(async (store) => {
      const vp = await wr4VertrauenspersonHinterlegen({
        store,
        personId: "vp-test-1",
        zugangKennung: "zugang-vp-1",
        faktorId: "faktor-vp-1",
        verifikationsArt: "persoenlich",
        hinterlegtVon: "admin-test",
        env: envAus,
      });
      expect(vp.ok).toBe(false);
      expect(vp.grund).toContain("CENTRIC_BETREIBER_WR4_FREIGABE");

      const pruef = await wr4FreigabePruefenUndVormerken({
        store,
        fallId: "W-AAAAAAAAAAAAAAAA",
        token: "dummy-token",
        traeger: { personId: "betreiber", zugangKennung: k.betreiber.schluessel, faktorKennung: "fk-1" },
        env: envAus,
      });
      expect(pruef.ok).toBe(false);
      expect(pruef.grund).toContain("CENTRIC_BETREIBER_WR4_FREIGABE");

      // EpochenFehler: überlappendes CENTRIC_ZUSTAND innerhalb CENTRIC_DATEN wird fail-closed abgewiesen
      const altZ = process.env.CENTRIC_ZUSTAND;
      process.env.CENTRIC_ZUSTAND = path.join(srvA.datenDir, "zustand-innen");
      try {
        expect(() => zustandsVerzeichnis()).toThrow(EpochenFehler);
        const buch = await wr4BuchLesen();
        expect(buch.ok).toBe(false);
        expect(buch.grund).toContain("CENTRIC_ZUSTAND");
      } finally {
        if (altZ === undefined) delete process.env.CENTRIC_ZUSTAND; else process.env.CENTRIC_ZUSTAND = altZ;
      }
    });

    // Offline-CLI-Werkzeug gegen isolierte Wegwerf-Ablage mit CENTRIC_BETREIBER_WR4_FREIGABE=0 -> Exit != 0
    const cliWork = mkdtempSync(path.join(tmpdir(), "centric-wr4-cli-"));
    try {
      const cliDaten = path.join(cliWork, "data");
      const cliZustand = path.join(cliWork, "zustand");
      mkdirSync(cliDaten, { recursive: true, mode: 0o700 });
      mkdirSync(cliZustand, { recursive: true, mode: 0o700 });
      const res = spawnSync(
        process.execPath,
        ["werkzeug/betreiber-2fa-zuruecksetzen.mjs", "--ja", "--fall", "W-AAAAAAAAAAAAAAAA"],
        {
          cwd: WURZEL,
          input: `${k.betreiber.code}\ndummy-wr4-token\n`,
          encoding: "utf8",
          env: {
            ...process.env,
            CENTRIC_DATEN: cliDaten,
            CENTRIC_ZUSTAND: cliZustand,
            CENTRIC_ABLAGE: "dateien",
            CENTRIC_PFEFFER: srvA.pfeffer,
            CENTRIC_BETREIBER_WR4_FREIGABE: "0",
          },
        },
      );
      expect(res.status).not.toBe(0);
      expect(res.stderr).toMatch(/CENTRIC_BETREIBER_WR4_FREIGABE|WR-4|Faktor/i);
    } finally {
      try { rmSync(cliWork, { recursive: true, force: true }); } catch { /* weg */ }
    }
  }, 60000);
});

describe("W-OP-75 Echtserver-Integration (Instanz B: NODE_ENV=production, CENTRIC_AUSFALLKETTE_AN=true)", () => {
  /** @type {Awaited<ReturnType<typeof starteInstanz>> | null} */
  let srvB = null;
  let basis = "";
  let ausfallId = "";
  let k = {};

  beforeAll(async () => {
    const mAusfall = baueAusfallMandant({ ausfallketteAktiv: true });
    ausfallId = mAusfall.id;
    srvB = await starteInstanz({
      prefix: "centric-p1-int-b-",
      raum: RAUM_B,
      mandanten: [mAusfall],
      kontenListe: [
        { alias: "leit", rolle: "leitung", person: "r-p001", mandantId: ausfallId, betrieb: 0 },
        { alias: "plan", rolle: "planer", person: "r-p002", mandantId: ausfallId, betrieb: 0 },
        { alias: "br", rolle: "betriebsrat", person: "r-p005", mandantId: ausfallId, betrieb: 0 },
        { alias: "ma", rolle: "mitarbeiter", person: "r-p006", mandantId: ausfallId, betrieb: 0 },
        { alias: "ausfall", rolle: "mitarbeiter", person: "r-p010", mandantId: ausfallId, betrieb: 0 },
      ],
      extraEnv: {
        CENTRIC_AUSFALLKETTE_AN: "true",
        CENTRIC_QA_MODUS: "1",
        CENTRIC_AUSFALLKETTE_TAKT_MS: "250",
        CENTRIC_PLANER_AUTO_SCHEDULER: "aus",
      },
    });
    basis = srvB.basis;
    k = srvB.konten;
    for (const alias of Object.keys(k)) {
      k[alias].token = await anmelden(basis, k[alias].code);
    }
  }, 60000);

  afterAll(async () => {
    if (srvB) await srvB.aufraeumen();
    srvB = null;
  });

  it("7b. 21.01 + 25.02 Krankmeldung → Ausfallkette (REQ-049) Schalter AN: Trigger, Zustandswechsel, Abbruch & leere offeneAnfragen", async () => {
    expect((await api(basis, "/api/ausfallkette-status", { token: k.ma.token })).status).toBe(403);
    expect((await api(basis, "/api/ausfallkette-steuern", {
      methode: "POST",
      token: k.br.token,
      body: { ketteId: "ak-dummy", aktion: "pause" },
    })).status).toBe(403);

    // melden allein startet keine Kette
    const melden = await api(basis, "/api/krankmeldung", {
      methode: "POST",
      token: k.ausfall.token,
      body: { aktion: "melden", von: D_AUSFALL, bis: D_AUSFALL, notiz: "REQ049-Probe" },
    });
    expect(melden.status, melden.text).toBe(200);
    expect((await api(basis, "/api/ausfallkette-status", { token: k.leit.token })).data.ketten).toHaveLength(0);

    // endgueltig triggert Kette automatisch
    const best = await api(basis, "/api/krankmeldung", {
      methode: "POST",
      token: k.plan.token,
      body: { aktion: "endgueltig", id: melden.data.fall.id },
    });
    expect(best.status, best.text).toBe(200);

    const status = await api(basis, "/api/ausfallkette-status", { token: k.leit.token });
    expect(status.status, status.text).toBe(200);
    const kette = status.data.ketten.find((x) => x.datum === D_AUSFALL && x.dienstId === DIENST_AUSFALL);
    expect(kette).toBeTruthy();
    expect(kette.status).toBe(Z.WARTET_ANTWORT);
    expect(kette.offeneAnfragen).toHaveLength(1);
    for (const { pfad, text } of sammleTexte(status.data)) {
      expect(text.toLowerCase(), pfad).not.toContain("krank");
      expect(text.toLowerCase(), pfad).not.toContain("diagnose");
      expect(pfad, pfad).not.toContain("ausfallPersonId");
    }

    expect((await api(basis, "/api/ausfallkette-steuern", {
      methode: "POST",
      token: k.leit.token,
      body: { ketteId: kette.id, aktion: "pause" },
    })).data.status).toBe(Z.PAUSIERT);
    expect((await api(basis, "/api/ausfallkette-steuern", {
      methode: "POST",
      token: k.leit.token,
      body: { ketteId: kette.id, aktion: "fortsetzen" },
    })).data.status).toBe(Z.WARTET_ANTWORT);

    const abbr = await api(basis, "/api/ausfallkette-steuern", {
      methode: "POST",
      token: k.leit.token,
      body: { ketteId: kette.id, aktion: "abbrechen" },
    });
    expect(abbr.status, abbr.text).toBe(200);
    expect(abbr.data.status).toBe(Z.ABGEBROCHEN);

    const nachAbbr = await api(basis, "/api/ausfallkette-status", { token: k.leit.token });
    const ketteNach = nachAbbr.data.ketten.find((x) => x.id === kette.id);
    expect(ketteNach.status).toBe(Z.ABGEBROCHEN);
    expect(ketteNach.offeneAnfragen).toEqual([]);

    const bestandNach = await bestandLaden(basis, k.leit.token, ausfallId);
    const akAnf = bestandNach.mandant.anfragen.filter((a) => a.ketteId === kette.id);
    expect(akAnf.length).toBeGreaterThanOrEqual(1);
    expect(akAnf.every((a) => a.status === "abgelehnt" && a.antwort === "Plan geändert")).toBe(true);

    expect((await api(basis, "/api/ausfallkette-steuern", {
      methode: "POST",
      token: k.leit.token,
      body: { ketteId: kette.id, aktion: "abbrechen" },
    })).status).toBe(409);
  }, 60000);
});
