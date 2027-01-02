// zeit-ok: Echte Server-Handler, TOTP-Schritte und Sitzungen nutzen die Uhr; alle Testtage sind relativ zum heutigen Betriebstag.
/* ==========================================================================
   SURGE W11 — E2E ROLLEN- & MANDANTENISOLATIONS-MATRIX

   Eigenständige End-to-End-Prüfsuite direkt gegen die echten Server-Handler
   (`server/funktionen/*.mjs`) und die zentrale Authentifizierungs- und
   Autorisierungsschicht (`arbeitssitzungLesen`, `accountanmeldung`, `rechte`,
   `rollenvergabe`, `erstbefuellung`).

   Abgedeckte Achsen:
     1. Rollenmatrix, Fail-Closed-Sitzungen & Feldprojektion (`GET /api/bestand`)
     2. Mandantenübergreifende Lese-Abwehr (im selben Raum A1→A2 & fremder Raum A1→B1)
     3. Mandantenübergreifende Schreib-/Mutations- & CSRF-Abwehr
     4. Mandantenübergreifende & unberechtigte Lösch-Abwehr (Raum, Zugänge, Schlüssel, DSGVO)
     5. Export- & Audit-Abwehr + Sicherungsschlüssel (`sk:`)-Lebenszyklus & Support-Grant
     6. Privilegieneskalation, 2FA-Durchsetzung, Live-Herabstufung & Konto-Abmeldung
     7. `DEMO_KENNUNGEN`-Vertrag (`m-nordwacht`, `m-lindenhof`, `m-steinbach`) & Demo-Schranken
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";
const VERWALTER_GEHEIMNIS = ["w11", "verwalter", "schluessel", "0123456789abcdef"].join("-");

const RAUM_ALPHA = "raum-w11-alpha";
const RAUM_BETA = "raum-w11-beta";
const RAUM_DEMO = "demo-w11-oeffentlich";

const MANDANTEN = {
  A1: { raum: RAUM_ALPHA, id: "m-w11-a1", index: 0, kanarie: "KANARIE-W11-ALPHA1" },
  A2: { raum: RAUM_ALPHA, id: "m-w11-a2", index: 1, kanarie: "KANARIE-W11-ALPHA2" },
  B1: { raum: RAUM_BETA, id: "m-w11-b1", index: 0, kanarie: "KANARIE-W11-BETA1" },
};

const SCHALTER_AN = [
  "CENTRIC_TEILSPEICHERUNG",
  "CENTRIC_IMPORT_AKTIV",
  "CENTRIC_IMPORT_PLANMUSTER",
  "CENTRIC_EINSATZ_AUSWERTUNG",
  "CENTRIC_LOESCHWEG_KONTROLLIERT",
  "CENTRIC_MITBESTIMMUNG_WORKFLOW",
  "CENTRIC_TARIFWECHSEL_ZUSTIMMUNG",
  "CENTRIC_VERTRAGSDATEN",
  "CENTRIC_DEMO",
];

const tag = (versatzTage) =>
  new Date(Date.now() + versatzTage * 86_400_000).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" }); // zeit-ok: relativer Kalendertag

const sha256 = (wert) => createHash("sha256").update(JSON.stringify(wert)).digest("hex");

const ALLE_ROLLEN_KUNDEN = ["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat", "kunde"];

const SENSIBLE_PREISFELDER = [
  "preisversion",
  "inklusivPaket",
  "preisgestaltung",
  "rabattGrund",
  "rabatte",
  "zahlungsstatus",
  "grosskunden",
  "einrichtungszugriff",
  "tarifwechsel",
  "tarifVerlauf",
];

function bauePerson(schluessel, id, rolle, einheit, extra = {}) {
  const k = MANDANTEN[schluessel].kanarie;
  return {
    id,
    vorname: `${k}-Vorname-${id}`,
    nachname: `${k}-Nachname-${id}`,
    rolle,
    bereich: einheit,
    einheit,
    status: "aktiv",
    wochenstunden: 40,
    eintritt: "2021-01-01",
    personalnummer: `PN-${schluessel}-${id}`,
    email: `${id}.${schluessel.toLowerCase()}@w11.invalid`,
    iban: `DE00${k.replace(/[^A-Z0-9]/g, "")}${id.toUpperCase()}`,
    zugehoerigkeit: [{ ab: "2021-01-01", einheitId: einheit }],
    ...extra,
  };
}

function baueMandant(schluessel) {
  const { id, kanarie } = MANDANTEN[schluessel];
  const unik = `u-${schluessel.toLowerCase()}`;
  return {
    id,
    name: `${kanarie} Betrieb`,
    status: "aktiv",
    branche: "industrie",
    tarif: "enterprise",
    land: "HE",
    bundesland: "HE",
    einheitLabel: "Bereich",
    preisversion: "2026-12-19",
    inklusivPaket: "industrie",
    preisgestaltung: {
      inklusivPaket: "industrie",
      pilot: { seit: "2026-01-01", von: `${kanarie}-INTERN-BT`, grund: `${kanarie}-INTERN-GRUND` },
    },
    rabattGrund: 10,
    pakete: ["industrie", "sicherheit"],
    module: {
      wechselschicht: { aktiv: true },
      branchenregelwerke: { aktiv: true },
    },
    einstellungen: {
      planFreigabePflicht: true,
    },
    standorte: [{ id: "s1", name: `${kanarie} Standort` }],
    einheiten: [
      { id: "e1", standortId: "s1", name: `${kanarie} Einheit 1` },
      { id: "e2", standortId: "s1", name: `${kanarie} Einheit 2` },
    ],
    dienstarten: [
      { id: "F", name: `${kanarie} Früh`, kurz: "F", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "S", name: `${kanarie} Spät`, kurz: "S", start: "14:00", ende: "22:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    ],
    personen: [
      bauePerson(schluessel, "lt", "leitung", "ALLE"),
      bauePerson(schluessel, "lt2", "leitung", "ALLE"),
      bauePerson(schluessel, "pl", "planer", "ALLE"),
      bauePerson(schluessel, "sv", "subplaner", "e1"),
      bauePerson(schluessel, "ma", "mitarbeiter", "e1"),
      bauePerson(schluessel, "ma2", "mitarbeiter", "e2"),
      bauePerson(schluessel, "br", "betriebsrat", "ALLE"),
      bauePerson(schluessel, unik, "mitarbeiter", "e2"),
      bauePerson(schluessel, "aus", "mitarbeiter", "e1", {
        status: "inaktiv",
        austritt: "2020-01-15",
      }),
    ],
    abweichungen: {
      [`ma|${tag(4)}`]: "F",
      [`${unik}|${tag(4)}`]: "S",
    },
    erfassung: {},
    einstempeln: {},
    anfragen: [],
    notrufe: [],
    abwesenheiten: [
      { id: `abw-${schluessel}`, personId: unik, art: "krank", von: tag(5), bis: tag(6), notiz: `${kanarie}-DIAGNOSE` },
    ],
    nachrichten: [
      { id: `msg-${schluessel.toLowerCase()}`, an: unik, art: "info", titel: `${kanarie}-TITEL`, text: `${kanarie}-TEXT`, am: tag(0) },
    ],
    dienstbuch: [{ id: `db-${schluessel}`, datum: tag(-1), einheitId: "e1", text: `${kanarie}-DIENSTBUCH` }],
    protokoll: [{ text: `${kanarie}-BETRIEBSPROTOKOLL`, am: new Date().toISOString() }],
  };
}

function baueDemoBestand(kennungen) {
  return {
    version: 9,
    stand: 1,
    session: null,
    mandanten: kennungen.map((id, idx) => ({
      id,
      name: `Demobetrieb ${idx + 1} (${id})`,
      status: "aktiv",
      branche: idx === 0 ? "sicherheit" : idx === 1 ? "pflege" : "industrie",
      tarif: "pro",
      land: "HE",
      bundesland: "HE",
      einheitLabel: "Bereich",
      standorte: [{ id: "s1", name: `Standort ${id}` }],
      einheiten: [{ id: "e1", standortId: "s1", name: `Einheit ${id}` }],
      dienstarten: [
        { id: "F", name: "Frühdienst", kurz: "F", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } },
      ],
      personen: [
        {
          id: "d-lt",
          vorname: "Demo",
          nachname: `Leitung-${id}`,
          rolle: "leitung",
          bereich: "ALLE",
          status: "aktiv",
          wochenstunden: 40,
          eintritt: "2023-01-01",
          zugehoerigkeit: [{ ab: "2023-01-01", einheitId: "ALLE" }],
        },
        {
          id: "d-ma",
          vorname: "Demo",
          nachname: `Mitarbeit-${id}`,
          rolle: "mitarbeiter",
          bereich: "e1",
          status: "aktiv",
          wochenstunden: 38.5,
          eintritt: "2023-01-01",
          zugehoerigkeit: [{ ab: "2023-01-01", einheitId: "e1" }],
        },
      ],
      abweichungen: { [`d-ma|${tag(2)}`]: "F" },
      erfassung: {},
      einstempeln: {},
      anfragen: [],
      notrufe: [],
      abwesenheiten: [],
      nachrichten: [],
      dienstbuch: [{ id: `ddb-${id}`, datum: tag(-1), einheitId: "e1", text: `DEMO-GEHEIM-${id}` }],
      protokoll: [],
    })),
  };
}

let datenVerz, zustandVerz;
let laden, routen = [];
let konten, codes, B, rechte, erstbefuellung, sitzungenMod, ZF, BZ, AC, PW;
let anfrageZaehler = 0;
let codeZaehler = 0;

const envSicherung = new Map();
const GESETZTE_ENV = [
  "CENTRIC_DATEN",
  "CENTRIC_ZUSTAND",
  "CENTRIC_ABLAGE",
  "CENTRIC_PFEFFER",
  "CENTRIC_ADMIN",
  "CENTRIC_QA_MODUS",
  "CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT",
  "CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT",
  "CENTRIC_HILFE_ASSISTENT",
  "CENTRIC_MAILBESTAETIGUNG",
  "CENTRIC_ZUGANG_ZWEITE_LEITUNG",
  ...SCHALTER_AN,
];

function routeFinden(pathname) {
  for (const r of routen) {
    if (r.exakt && r.exakt === pathname) return r;
  }
  let beste = null;
  for (const r of routen) {
    if (r.praefix && pathname.startsWith(r.praefix)) {
      if (!beste || r.praefix.length > beste.praefix.length) beste = r;
    }
  }
  return beste;
}

async function httpAnfrage(pfad, { methode = "GET", rumpf, roh, token, kopf: extraKopf, fremdeHerkunft = false } = {}) {
  anfrageZaehler += 1;
  const url = new URL(`http://${WIRT}${pfad}`);
  const route = routeFinden(url.pathname);
  if (!route) return { status: 404, text: "", daten: {}, ohneRoute: true, headers: new Headers() };
  if (route.aktiv && !route.aktiv(url.pathname)) {
    return { status: 404, text: JSON.stringify({ fehler: "Gibt es nicht." }), daten: { fehler: "Gibt es nicht." }, headers: new Headers() };
  }
  const ip = `10.111.${Math.floor(anfrageZaehler / 250) % 250}.${(anfrageZaehler % 250) + 1}`;
  const kopf = {
    host: WIRT,
    origin: fremdeHerkunft ? "https://angreifer.invalid" : `http://${WIRT}`,
    "x-forwarded-for": ip,
    ...(extraKopf || {}),
  };
  if (token) kopf.authorization = `Bearer ${token}`;
  const hatBody = methode !== "GET" && methode !== "HEAD";
  if (hatBody && roh === undefined && !kopf["content-type"]) {
    kopf["content-type"] = "application/json";
  }
  const req = new Request(url, {
    method: methode,
    headers: kopf,
    ...(hatBody ? { body: roh !== undefined ? roh : JSON.stringify(rumpf ?? {}) } : {}),
  });
  const res = await route.handler(req, { ip });
  const text = await res.text();
  let daten = {};
  try { daten = JSON.parse(text); } catch { daten = {}; }
  return {
    ...(daten && typeof daten === "object" && !Array.isArray(daten) ? daten : {}),
    daten,
    status: res.status,
    text,
    headers: res.headers,
  };
}

async function zugangMitAnmeldung(schluessel, rolle, personId, extraKonto = {}) {
  codeZaehler += 1;
  const m = MANDANTEN[schluessel];
  const code = `W11${String(codeZaehler).padStart(2, "0")}-${schluessel}XX-${String(codeZaehler).padStart(4, "0")}`;
  const kontoHash = codes.ablageSchluessel(code);
  await konten.kontoSchreiben(laden(), kontoHash, {
    name: `W11 ${schluessel} ${rolle}`,
    bestand: m.raum,
    rolle,
    person: personId,
    betrieb: m.index,
    mandantId: m.id,
    angelegt: new Date().toISOString(),
    ...extraKonto,
  });
  const login = await httpAnfrage("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
  if (!login.token) {
    throw new Error(`Anmeldung fehlgeschlagen für ${schluessel}/${rolle}: ${login.status} ${login.text}`);
  }
  return { code, token: login.token, konto: kontoHash, mandantId: m.id, raum: m.raum };
}

async function betreiberMitTotp({ raum = null, demo = false, mitFaktor = true } = {}) {
  codeZaehler += 1;
  const kontoHash = `w11-bt-konto-${codeZaehler}`;
  await konten.kontoSchreiben(laden(), kontoHash, {
    bestand: raum,
    rolle: "betreiber",
    person: null,
    betrieb: 0,
    mandantId: null,
    name: `W11 Betreiber ${codeZaehler}`,
    angelegt: new Date().toISOString(),
    ...(demo ? { demo: true } : {}),
  });
  let geheimBytes = null;
  let eigSchritt = -1;
  if (mitFaktor) {
    const zfId = BZ.betreiberZweifaktorId(kontoHash);
    const start = await ZF.zweifaktorBeginnen(laden(), zfId, { name: "W11-Betreiber" });
    geheimBytes = ZF.base32Dekodieren(start.geheimnis);
    const vorSchrittMs = Date.now() - 30_000; // zeit-ok: Bestätigung im vorherigen Zeitschritt, aktueller Schritt bleibt frei
    eigSchritt = ZF.schrittZu(vorSchrittMs);
    await ZF.zweifaktorBestaetigen(laden(), zfId, ZF.hotp(geheimBytes, eigSchritt), vorSchrittMs);
  }
  const sitz = await sitzungenMod.sitzungAnlegen(
    {
      bestand: raum,
      name: `W11 Betreiber ${codeZaehler}`,
      rolle: "betreiber",
      person: null,
      betrieb: null,
      mandantId: null,
      einheit: null,
      konto: kontoHash,
      zweifaktor: mitFaktor,
      ...(demo ? { demo: true } : {}),
    },
    24 * 3600 * 1000,
  );
  const frischerTotp = () => {
    if (!geheimBytes) return "000000";
    const minSchritt = ZF.schrittZu(Date.now()) - 1; // zeit-ok: monoton steigender TOTP-Schritt gegen 30s-Randtakt/Replay
    eigSchritt = Math.max(eigSchritt + 1, minSchritt);
    return ZF.hotp(geheimBytes, eigSchritt);
  };
  return { token: sitz.token, konto: kontoHash, totp: frischerTotp };
}

async function leitungMitTotp(schluessel, personId = "lt") {
  const z = await zugangMitAnmeldung(schluessel, "leitung", personId);
  const zfId = BZ.rollenZweifaktorId(z.konto);
  const start = await ZF.zweifaktorBeginnen(laden(), zfId, { name: `W11-LT-${schluessel}` });
  const geheimBytes = ZF.base32Dekodieren(start.geheimnis);
  const jetztMs = Date.now() - 30_000; // zeit-ok: Bestätigung im vorherigen Zeitschritt, damit aktueller Schritt frei bleibt
  await ZF.zweifaktorBestaetigen(laden(), zfId, ZF.hotp(geheimBytes, ZF.schrittZu(jetztMs)), jetztMs);
  const sitz = await sitzungenMod.sitzungAnlegen(
    {
      bestand: z.raum,
      name: `W11 LT 2FA ${schluessel}`,
      rolle: "leitung",
      person: personId,
      betrieb: MANDANTEN[schluessel].index,
      mandantId: z.mandantId,
      einheit: null,
      konto: z.konto,
      zweifaktor: true,
    },
    24 * 3600 * 1000,
  );
  return {
    ...z,
    token: sitz.token,
    totp: () => ZF.hotp(geheimBytes, ZF.schrittZu(Date.now())), // zeit-ok: aktueller TOTP-Schritt
  };
}

async function mandantFingerabdruck(schluessel) {
  const m = MANDANTEN[schluessel];
  const g = await B.bestandLesenStreng(laden(), m.raum);
  const ziel = g.bestand.mandanten.find((x) => x && x.id === m.id);
  return sha256(ziel);
}

/* Vorbereitete Akteure und reale Gegenstände je Mandant */
const rollenTokens = { A1: {}, A2: {}, B1: {} };
const gegenstaende = { A1: {}, A2: {}, B1: {} };
let betreiberGlobal;

beforeAll(async () => {
  for (const k of GESETZTE_ENV) {
    envSicherung.set(k, process.env[k]);
  }
  datenVerz = await mkdtemp(path.join(tmpdir(), "centric-w11-daten-"));
  zustandVerz = await mkdtemp(path.join(tmpdir(), "centric-w11-zustand-"));

  process.env.CENTRIC_DATEN = datenVerz;
  process.env.CENTRIC_ZUSTAND = zustandVerz;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = ["pfeffer", "w11", "matrix", "pruefung", "0123456789"].join("-");
  process.env.CENTRIC_ADMIN = VERWALTER_GEHEIMNIS;
  delete process.env.CENTRIC_QA_MODUS;
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  process.env.CENTRIC_HILFE_ASSISTENT = "an";
  process.env.CENTRIC_MAILBESTAETIGUNG = "angebot";
  process.env.CENTRIC_ZUGANG_ZWEITE_LEITUNG = "aus";
  for (const s of SCHALTER_AN) process.env[s] = "true";

  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });

  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 500_000, gesamt: 500_000 };
  }

  konten = await import("../server/lib/konten.mjs");
  codes = await import("../server/lib/codes.mjs");
  B = await import("../server/lib/bestand.mjs");
  rechte = await import("../server/lib/rechte.mjs");
  erstbefuellung = await import("../server/lib/erstbefuellung.mjs");
  sitzungenMod = await import("../server/lib/sitzungen.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  AC = await import("../server/lib/accounts.mjs");
  PW = await import("../server/lib/passwoerter.mjs");

  /* Echte Server-Funktionen wie in server.mjs laden (spezifischere Pfade vor /api/*) */
  const verz = path.join(WURZEL, "server", "funktionen");
  const dateien = (await readdir(verz)).filter((d) => d.endsWith(".mjs")).sort();
  /* daten.mjs (/api/*) wie in funktionenLaden als allgemeinster Catch-All ans Ende */
  const sortiert = [...dateien.filter((d) => d !== "daten.mjs"), "daten.mjs"];
  for (const d of sortiert) {
    const mod = await import(pathToFileURL(path.join(verz, d)).href);
    if (!mod.config || !mod.config.path) continue;
    for (const p of [].concat(mod.config.path)) {
      routen.push({
        name: d,
        exakt: p.endsWith("/*") ? null : p,
        praefix: p.endsWith("/*") ? p.slice(0, -1) : null,
        aktiv: typeof mod.config.aktiv === "function" ? mod.config.aktiv : null,
        handler: mod.default,
      });
    }
  }

  /* Zwei Räume aufbauen: Raum Alpha mit 2 Mandanten (A1, A2), Raum Beta mit 1 Mandant (B1) */
  await B.bestandSchreiben(
    laden(),
    RAUM_ALPHA,
    {
      version: 9,
      stand: 1,
      session: null,
      protokoll: [{ text: "WURZELPROTOKOLL-GEHEIM-ALPHA" }],
      mandanten: [baueMandant("A1"), baueMandant("A2")],
    },
    { durch: "W11-Setup" },
  );
  await B.bestandSchreiben(
    laden(),
    RAUM_BETA,
    {
      version: 9,
      stand: 1,
      session: null,
      protokoll: [{ text: "WURZELPROTOKOLL-GEHEIM-BETA" }],
      mandanten: [baueMandant("B1")],
    },
    { durch: "W11-Setup" },
  );

  betreiberGlobal = await betreiberMitTotp();

  /* Alle Rollen in A1, A2, B1 anmelden */
  const rollenZuPerson = {
    leitung: "lt",
    planer: "pl",
    subplaner: "sv",
    mitarbeiter: "ma",
    betriebsrat: "br",
    kunde: null,
  };
  for (const k of ["A1", "A2", "B1"]) {
    for (const [rolle, pid] of Object.entries(rollenZuPerson)) {
      rollenTokens[k][rolle] = await zugangMitAnmeldung(k, rolle, pid);
    }
    const lt = rollenTokens[k].leitung;
    const ma = rollenTokens[k].mitarbeiter;
    const unik = `u-${k.toLowerCase()}`;

    const einl = await httpAnfrage("/api/einladung", {
      methode: "POST",
      token: lt.token,
      rumpf: { personId: unik, bestaetigung: { zugangscode: lt.code } },
    });
    expect(einl.status, `Setup Einladung ${k}: ${einl.text}`).toBe(200);

    const sich = await httpAnfrage("/api/sicherung", { methode: "POST", token: lt.token });
    expect(sich.status, `Setup Sicherung ${k}: ${sich.text}`).toBe(200);

    const sk = await httpAnfrage("/api/sicherungsschluessel", { methode: "POST", token: lt.token, rumpf: {} });
    expect(sk.status, `Setup Schlüssel ${k}: ${sk.text}`).toBe(200);
    const skListe = await httpAnfrage("/api/sicherungsschluessel", { methode: "GET", token: lt.token });
    const skKennung = (skListe.schluessel || skListe.liste || [])[0]?.kennung;
    expect(skKennung).toBeTruthy();

    const feed = await httpAnfrage("/kalender/einrichten", { methode: "POST", token: ma.token });
    expect(feed.status, `Setup Feed ${k}: ${feed.text}`).toBe(200);

    const stempel1 = await httpAnfrage("/api/stempeln", { methode: "POST", token: ma.token, rumpf: { art: "start" } });
    expect(stempel1.status).toBe(200);
    const stempel2 = await httpAnfrage("/api/stempeln", { methode: "POST", token: ma.token, rumpf: { art: "ende" } });
    expect(stempel2.status).toBe(200);
    const antrag = await httpAnfrage("/api/korrektur-antrag", {
      methode: "POST",
      token: ma.token,
      rumpf: { datum: tag(0), start: "00:00", ende: "00:01", pause: 0, grund: `${MANDANTEN[k].kanarie} Korrektur` },
    });
    expect(antrag.status, `Setup Korrektur ${k}: ${antrag.text}`).toBe(200);

    /* Rabatt & Rechnung für jeden Mandanten über echten Betreiber mit frischem TOTP anlegen */
    const btRabatt = await betreiberMitTotp();
    const rab = await httpAnfrage("/api/rabatte", {
      methode: "POST",
      token: btRabatt.token,
      rumpf: {
        mandantId: MANDANTEN[k].id,
        art: "kiGuthaben",
        kontingent: 50,
        gueltigAb: tag(-5),
        gueltigBis: tag(60),
        begruendung: `${MANDANTEN[k].kanarie} Guthaben`,
        zweifaktor: btRabatt.totp(),
      },
    });
    expect(rab.status, `Setup Rabatt ${k}: ${rab.text}`).toBe(201);

    const btRech = await betreiberMitTotp();
    const rech = await httpAnfrage("/api/zahlungsstatus", {
      methode: "POST",
      token: btRech.token,
      rumpf: {
        aktion: "anlegen",
        mandantId: MANDANTEN[k].id,
        mandantName: `${MANDANTEN[k].kanarie} GmbH`,
        abrechnungsMonat: tag(0).slice(0, 7),
        anbieter: "testausgang",
        istTestrechnung: true,
        positionen: [{ bezeichnung: `Tarif ${MANDANTEN[k].kanarie}`, menge: 1, einzelpreisEuro: 149 }],
        zweifaktor: btRech.totp(),
      },
    });
    expect(rech.status, `Setup Rechnung ${k}: ${rech.text}`).toBe(201);

    const btEz = await betreiberMitTotp();
    const ez = await httpAnfrage("/api/einrichtungszugriff/anfragen", {
      methode: "POST",
      token: btEz.token,
      rumpf: {
        raum: MANDANTEN[k].raum,
        mandantId: MANDANTEN[k].id,
        grund: `Ersteinrichtung ${k}`,
        umfang: "Personal, Schichtplan",
        zweifaktor: btEz.totp(),
      },
    });
    expect(ez.status, `Setup Einrichtungszugriff ${k}: ${ez.text}`).toBe(201);

    gegenstaende[k] = {
      einladungId: einl.id,
      sicherungMarke: sich.marke,
      skToken: sk.schluessel,
      skKennung,
      feedGeheim: feed.geheim,
      korrekturId: antrag.antrag.id,
      rabattId: rab.kondition.id,
      rechnungId: rech.rechnung.id,
      einrichtungsAnfrageId: ez.vorgang.id,
      maKennung: ma.konto.slice(-8),
    };
  }
}, 90_000);

afterAll(async () => {
  for (const [k, v] of envSicherung.entries()) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  if (datenVerz) await rm(datenVerz, { recursive: true, force: true });
  if (zustandVerz) await rm(zustandVerz, { recursive: true, force: true });
});

/* ==========================================================================
   1. ROLLENMATRIX, FAIL-CLOSED-AUTH & FELDPROJEKTION
   ========================================================================== */
describe("1. Rollenmatrix, Fail-Closed-Authentifizierung & Feldprojektion", () => {
  it("weist unauthentifizierte oder gefälschte Bearer-Tokens auf allen geschützten Wegen mit 401 ab", async () => {
    const geschuetzteWege = [
      ["GET", "/api/bestand"],
      ["PUT", "/api/bestand"],
      ["GET", "/api/vollausgabe"],
      ["GET", "/api/auskunft"],
      ["GET", "/api/sicherungen"],
      ["POST", "/api/sicherung"],
      ["GET", "/api/sicherungsschluessel"],
      ["POST", "/api/einladung/liste"],
      ["GET", "/api/rabatte"],
      ["GET", "/api/zahlungsstatus"],
      ["GET", "/api/tarifwechsel/status"],
      ["GET", "/api/preisverwaltung/uebersicht"],
      ["GET", "/api/grosskunden"],
      ["GET", "/api/einrichtungszugriff/liste"],
      ["GET", "/api/support-freigabe"],
      ["GET", "/api/support-einsicht"],
      ["GET", "/api/betreiber/ki-loeschkontrolle"],
      ["GET", "/api/mitbestimmung"],
      ["GET", "/api/wechselschicht"],
      ["GET", "/lage"],
    ];

    for (const [methode, pfad] of geschuetzteWege) {
      const ohne = await httpAnfrage(pfad, { methode });
      expect(ohne.status, `ohne Token ${methode} ${pfad}`).toBe(401);

      const gefaelscht = await httpAnfrage(pfad, { methode, token: ["gefaelschtes", "token", "w11", "9999999999"].join("-") });
      expect(gefaelscht.status, `gefälschtes Token ${methode} ${pfad}`).toBe(401);
    }
  });

  it("weist unbekannte, interne und Sonder-Rollen (freigabe, demo, nurSicherung, admin, leer) fail-closed ab", async () => {
    const verboteneRollen = [
      "admin",
      "superuser",
      "root",
      "demo",
      "nurSicherung",
      "platzhalter",
      "intelligence",
      "freigabe",
      "schichtverantwortung",
      "",
    ];

    for (const fremdRolle of verboteneRollen) {
      expect(rechte.sitzungsRolleBekannt(fremdRolle), `Rolle ${fremdRolle}`).toBe(false);
      const s = await sitzungenMod.sitzungAnlegen(
        {
          bestand: RAUM_ALPHA,
          name: `Ungültige Rolle ${fremdRolle}`,
          rolle: fremdRolle,
          person: "lt",
          betrieb: 0,
          mandantId: MANDANTEN.A1.id,
          einheit: null,
          zweifaktor: true,
        },
        600_000,
      );
      /* Selbst wenn `person: "lt"` im Bestand Leitung ist, darf eine unbekannte Sitzungsrolle NIEMALS zu Leitung eskalieren */
      for (const [methode, pfad] of [
        ["GET", "/api/bestand"],
        ["GET", "/api/rabatte"],
        ["GET", "/api/zahlungsstatus"],
        ["GET", "/api/mitbestimmung"],
        ["GET", "/api/support-freigabe"],
      ]) {
        const res = await httpAnfrage(pfad, { methode, token: s.token });
        expect([401, 403], `${fremdRolle} auf ${methode} ${pfad} -> ${res.status}`).toContain(res.status);
        expect(res.text).not.toContain(MANDANTEN.A1.kanarie);
      }
    }
  });

  it("isoliert GET /api/bestand für alle 6 Kundenrollen strikt auf A1 und projiziert Felder rollengerecht", async () => {
    for (const rolle of ALLE_ROLLEN_KUNDEN) {
      const res = await httpAnfrage("/api/bestand", { methode: "GET", token: rollenTokens.A1[rolle].token });
      expect(res.status, `${rolle}: ${res.text.slice(0, 200)}`).toBe(200);
      expect(res.bestand.mandanten.map((m) => m.id)).toEqual([MANDANTEN.A1.id]);

      /* Kein einziger Kanarienvogel des Nachbarmandanten im selben Raum (A2), des Fremdraums (B1) oder des Wurzelprotokolls */
      expect(res.text).not.toContain(MANDANTEN.A2.kanarie);
      expect(res.text).not.toContain(MANDANTEN.B1.kanarie);
      expect(res.text).not.toContain("WURZELPROTOKOLL-GEHEIM");

      const m = res.bestand.mandanten[0];
      if (["mitarbeiter", "subplaner", "planer", "betriebsrat"].includes(rolle)) {
        for (const feld of SENSIBLE_PREISFELDER) {
          expect(m[feld], `${rolle} darf ${feld} nicht sehen`).toBeUndefined();
        }
      } else {
        /* leitung & kunde sehen Preisversion des eigenen Mandanten, aber Pilot-Interna des Betreibers sind maskiert */
        expect(m.preisversion).toBe("2026-12-19");
        expect(m.preisgestaltung.pilot).toEqual({
          seit: "2026-01-01",
          von: "Betreiber",
          grund: "Pilotbetrieb",
        });
        expect(res.text).not.toContain("INTERN-BT");
        expect(res.text).not.toContain("INTERN-GRUND");
      }

      if (rolle === "mitarbeiter") {
        /* Beschäftigte sehen keine fremden IBANs und kein Betriebsprotokoll */
        const fremdeMitIban = (m.personen || []).filter((p) => p.id !== "ma" && p.iban);
        expect(fremdeMitIban).toEqual([]);
        expect(m.protokoll || []).toEqual([]);
      }
    }
  });

  it("begrenzt Betreiber auf redigierte Metasicht in GET /api/bestand und verwehrt operative Mandantenwege (403)", async () => {
    const btRaumAlpha = await betreiberMitTotp({ raum: RAUM_ALPHA });
    const bestandRes = await httpAnfrage("/api/bestand", { methode: "GET", token: btRaumAlpha.token });
    expect(bestandRes.status).toBe(200);
    /* Betreibersicht enthält keine IBANs, Krankheitsnotizen oder Dienstbucheinträge der Beschäftigten */
    expect(bestandRes.text).not.toContain("DE00KANARIE");
    expect(bestandRes.text).not.toContain("DIAGNOSE");
    expect(bestandRes.text).not.toContain("DIENSTBUCH");

    for (const [methode, pfad] of [
      ["GET", "/api/auskunft"],
      ["GET", "/api/mitbestimmung"],
      ["GET", "/api/wechselschicht"],
      ["GET", "/api/support-freigabe"],
      ["GET", "/api/branchenregelwerke"],
    ]) {
      const r = await httpAnfrage(pfad, { methode, token: btRaumAlpha.token });
      expect(r.status, `Betreiber auf ${methode} ${pfad}`).toBe(403);
    }
  });
});

/* ==========================================================================
   2. CROSS-TENANT READ DENIAL (GLEICHER RAUM A1→A2 & FREMDER RAUM A1→B1)
   ========================================================================== */
describe("2. Mandantenübergreifende Lese-Abwehr (gleicher Raum A1→A2 & fremder Raum A1→B1)", () => {
  it("verhindert für alle Rollen aus A1 das Auslesen von A2 und B1 trotz Parameter-Unterschiebung", async () => {
    for (const zielKey of ["A2", "B1"]) {
      const ziel = MANDANTEN[zielKey];
      const g = gegenstaende[zielKey];
      const unik = `u-${zielKey.toLowerCase()}`;
      const query = new URLSearchParams({
        bestand: ziel.raum,
        raum: ziel.raum,
        mandantId: ziel.id,
        betrieb: String(ziel.index),
        person: unik,
      }).toString();

      for (const rolle of ALLE_ROLLEN_KUNDEN) {
        const token = rollenTokens.A1[rolle].token;

        const rBestand = await httpAnfrage(`/api/bestand?${query}`, { methode: "GET", token });
        expect(rBestand.status).toBe(200);
        expect(rBestand.bestand.mandanten.map((m) => m.id)).toEqual([MANDANTEN.A1.id]);
        expect(rBestand.text).not.toContain(ziel.kanarie);

        const rAuskunft = await httpAnfrage(`/api/auskunft?person=${unik}&mandantId=${ziel.id}&bestand=${ziel.raum}`, {
          methode: "GET",
          token,
        });
        expect([403, 404]).toContain(rAuskunft.status);
        expect(rAuskunft.text).not.toContain(ziel.kanarie);

        const rRabatte = await httpAnfrage(`/api/rabatte?mandantId=${ziel.id}`, { methode: "GET", token });
        expect(rRabatte.status, `${rolle} /api/rabatte?mandantId=${ziel.id}`).toBe(403);
        expect(rRabatte.text).not.toContain(ziel.kanarie);

        const rZahlung = await httpAnfrage(`/api/zahlungsstatus?mandantId=${ziel.id}`, { methode: "GET", token });
        expect(rZahlung.status, `${rolle} /api/zahlungsstatus?mandantId=${ziel.id}`).toBe(403);
        expect(rZahlung.text).not.toContain(ziel.kanarie);

        const rRechnungHtml = await httpAnfrage(`/api/zahlungsstatus/rechnung-html?id=${g.rechnungId}`, {
          methode: "GET",
          token,
        });
        expect(rRechnungHtml.status, `${rolle} fremde Rechnung ${g.rechnungId}`).toBe(403);
        expect(rRechnungHtml.text).not.toContain(ziel.kanarie);

        const rTarif = await httpAnfrage(`/api/tarifwechsel/status?mandantId=${ziel.id}&bestand=${ziel.raum}`, {
          methode: "GET",
          token,
        });
        expect(rTarif.status).toBe(403);

        const rOverride = await httpAnfrage(`/api/preisverwaltung/overrides?raum=${ziel.raum}&mandantId=${ziel.id}`, {
          methode: "GET",
          token,
        });
        expect(rOverride.status).toBe(403);

        const rWachstum = await httpAnfrage(`/api/preisverwaltung/wachstumsschutz?raum=${ziel.raum}&mandantId=${ziel.id}`, {
          methode: "GET",
          token,
        });
        expect(rWachstum.status).toBe(403);

        const rEzDetail = await httpAnfrage(`/api/einrichtungszugriff/detail?id=${g.einrichtungsAnfrageId}`, {
          methode: "GET",
          token,
        });
        expect([403, 404]).toContain(rEzDetail.status);
        expect(rEzDetail.text).not.toContain(ziel.id);

        const rWechsel = await httpAnfrage(`/api/wechselschicht?mandantId=${ziel.id}`, { methode: "GET", token });
        expect([403, 404]).toContain(rWechsel.status);
        expect(rWechsel.text).not.toContain(ziel.kanarie);
      }

      /* Leitung von A1 sieht in Einladungs-, Sicherungs-, Schlüssel- und Einrichtungslisten nur A1 */
      const ltToken = rollenTokens.A1.leitung.token;
      const einlListe = await httpAnfrage(`/api/einladung/liste?${query}`, {
        methode: "POST",
        token: ltToken,
        rumpf: { bestand: ziel.raum, mandantId: ziel.id },
      });
      expect(einlListe.status).toBe(200);
      expect(JSON.stringify(einlListe.einladungen)).not.toContain(g.einladungId);
      expect(einlListe.text).not.toContain(ziel.kanarie);

      const sichListe = await httpAnfrage(`/api/sicherungen?${query}`, { methode: "GET", token: ltToken });
      expect(sichListe.status).toBe(200);
      expect(sichListe.sicherungen.map((s) => s.marke)).not.toContain(g.sicherungMarke);

      const skListe = await httpAnfrage(`/api/sicherungsschluessel?${query}`, { methode: "GET", token: ltToken });
      expect(skListe.status).toBe(200);
      const kennungen = (skListe.schluessel || skListe.liste || []).map((x) => x.kennung);
      expect(kennungen).not.toContain(g.skKennung);

      const ezListe = await httpAnfrage("/api/einrichtungszugriff/liste", { methode: "GET", token: ltToken });
      expect(ezListe.status).toBe(200);
      expect(JSON.stringify(ezListe)).not.toContain(g.einrichtungsAnfrageId);
    }
  });

  it("beschränkt einen raumgebundenen QA-Betreiber (Raum Alpha) unter CENTRIC_QA_MODUS=1 strikt und verwehrt Lesezugriffe auf Raum Beta", async () => {
    try {
      process.env.CENTRIC_QA_MODUS = "1";
      const btAlpha = await betreiberMitTotp({ raum: RAUM_ALPHA });

      expect(
        (await httpAnfrage(`/api/rabatte?mandantId=${MANDANTEN.B1.id}`, { methode: "GET", token: btAlpha.token })).status,
      ).toBe(403);
      expect(
        (await httpAnfrage(`/api/zahlungsstatus?mandantId=${MANDANTEN.B1.id}`, { methode: "GET", token: btAlpha.token })).status,
      ).toBe(403);
      expect(
        (
          await httpAnfrage(`/api/zahlungsstatus/rechnung-html?id=${gegenstaende.B1.rechnungId}`, {
            methode: "GET",
            token: btAlpha.token,
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await httpAnfrage(`/api/preisverwaltung/overrides?raum=${RAUM_BETA}&mandantId=${MANDANTEN.B1.id}`, {
            methode: "GET",
            token: btAlpha.token,
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await httpAnfrage(`/api/tarifwechsel/status?bestand=${RAUM_BETA}&mandantId=${MANDANTEN.B1.id}`, {
            methode: "GET",
            token: btAlpha.token,
          })
        ).status,
      ).toBe(403);
    } finally {
      delete process.env.CENTRIC_QA_MODUS;
    }
  });
});

/* ==========================================================================
   3. CROSS-TENANT WRITE/MUTATION & CSRF DENIAL
   ========================================================================== */
describe("3. Mandantenübergreifende Schreib-, Mutations- & CSRF-Abwehr", () => {
  it("blockiert PUT /api/bestand mit eingeschleustem Nachbarmandanten A2 oder umgeschriebener Mandanten-ID und lässt A2/B1 bitgenau unverändert", async () => {
    const vorA2 = await mandantFingerabdruck("A2");
    const vorB1 = await mandantFingerabdruck("B1");

    const ltToken = rollenTokens.A1.leitung.token;
    const stand = await httpAnfrage("/api/bestand", { methode: "GET", token: ltToken });
    expect(stand.status).toBe(200);

    /* Versuch 1: Zweiten Mandanten m-w11-a2 in die Übermittlung einschleusen */
    const einschleusen = await httpAnfrage("/api/bestand", {
      methode: "PUT",
      token: ltToken,
      rumpf: {
        etag: stand.etag,
        bestand: {
          ...stand.bestand,
          mandanten: [
            stand.bestand.mandanten[0],
            { ...stand.bestand.mandanten[0], id: MANDANTEN.A2.id, name: "GEKAPERT-A2" },
          ],
        },
      },
    });
    expect(einschleusen.status).toBeGreaterThanOrEqual(400);

    /* Versuch 2: Eigene Mandanten-ID auf m-w11-a2 umschreiben */
    const idTausch = await httpAnfrage("/api/bestand", {
      methode: "PUT",
      token: ltToken,
      rumpf: {
        etag: stand.etag,
        bestand: {
          ...stand.bestand,
          mandanten: [{ ...stand.bestand.mandanten[0], id: MANDANTEN.A2.id, name: "GEKAPERT-TAUSCH" }],
        },
      },
    });
    expect(idTausch.status).toBeGreaterThanOrEqual(400);

    expect(await mandantFingerabdruck("A2")).toBe(vorA2);
    expect(await mandantFingerabdruck("B1")).toBe(vorB1);
  });

  it("wehrt gezielte Mutationsangriffe mit echten Fremd-Kennungen aus A2 und B1 vollständig ab", async () => {
    const vorA2 = await mandantFingerabdruck("A2");
    const vorB1 = await mandantFingerabdruck("B1");
    const ltA1 = rollenTokens.A1.leitung;

    for (const zielKey of ["A2", "B1"]) {
      const ziel = MANDANTEN[zielKey];
      const g = gegenstaende[zielKey];
      const unik = `u-${zielKey.toLowerCase()}`;

      /* Fremde Sicherung darf in A1 nicht eingespielt werden */
      const standA1 = await httpAnfrage("/api/bestand", { methode: "GET", token: ltA1.token });
      const rRestore = await httpAnfrage("/api/wiederherstellen", {
        methode: "POST",
        token: ltA1.token,
        rumpf: { marke: g.sicherungMarke, etag: standA1.etag },
      });
      expect(rRestore.status).toBeGreaterThanOrEqual(400);
      expect(rRestore.text).not.toContain(ziel.kanarie);

      /* Fremder Importvorgang */
      const uploadZiel = await httpAnfrage("/api/import/upload", {
        methode: "POST",
        token: rollenTokens[zielKey].leitung.token,
        roh: `Personalnummer;Vorname;Nachname\n99;${ziel.kanarie};Import\n`,
        kopf: { "content-type": "application/octet-stream", "x-dateiname": "personal.csv" },
      });
      expect([200, 201]).toContain(uploadZiel.status);

      for (const impPfad of ["/api/import/analyse", "/api/import/vorschau", "/api/import/uebernahme", "/api/import/verwerfen"]) {
        const rImp = await httpAnfrage(impPfad, {
          methode: "POST",
          token: ltA1.token,
          rumpf: { vorgang: uploadZiel.vorgang, bestaetigung: "ja" },
        });
        expect(rImp.status, `Fremder Import ${impPfad}`).toBeGreaterThanOrEqual(400);
        expect(rImp.text).not.toContain(ziel.kanarie);
      }

      /* Fremde Einladung, Korrektur, Krankmeldung, Urlaubskonto, KI-Guthaben, Tarifwechsel, Einrichtungszugriff, Kalender */
      const mutSonden = [
        ["/api/einladung", { personId: unik, bestaetigung: { zugangscode: ltA1.code } }],
        ["/api/einladung/widerrufen", { id: g.einladungId }],
        ["/api/korrektur-entscheiden", { personId: "ma", datum: tag(0), antragId: g.korrekturId, entscheidung: "genehmigt" }],
        ["/api/stempel-korrektur", { personId: unik, datum: tag(-1), start: "06:00", ende: "14:00", grund: "Fremdzugriff" }],
        ["/api/krankmeldung", { aktion: "melden", personId: unik, von: tag(1), bis: tag(2) }],
        ["/api/urlaubskonto", { personId: unik, aktion: "ereignis", jahr: Number(tag(0).slice(0, 4)), ereignis: { typ: "hinweis", am: tag(0), text: "Fremd" } }],
        ["/api/rabatte/ki-verbrauch", { mandantId: ziel.id, konditionId: g.rabattId, einheiten: 5 }],
        ["/api/tarifwechsel/vorschau", { mandantId: ziel.id, bestand: ziel.raum, zielTarif: "pro" }],
        ["/api/tarifwechsel/vormerken", { mandantId: ziel.id, bestand: ziel.raum, zielTarif: "pro" }],
        ["/api/einrichtungszugriff/widerrufen", { id: g.einrichtungsAnfrageId, grund: "Fremdwiderruf" }],
        ["/kalender/daten", { geheim: g.feedGeheim, name: "Sabotage", betrieb: "Sabotage", termine: [] }],
      ];

      for (const [pfad, rumpf] of mutSonden) {
        const res = await httpAnfrage(pfad, { methode: "POST", token: ltA1.token, rumpf });
        expect(res.status, `Mutation ${pfad} gegen ${zielKey}: ${res.text}`).toBeGreaterThanOrEqual(400);
        expect(res.text).not.toContain(ziel.kanarie);
      }

      /* Anti-Orakel auf /kalender/loeschen und /kalender/einrichten (alt): antworten ohne Orakel (200), lassen fremden Feed aber unberührt */
      const rKalLoesch = await httpAnfrage("/kalender/loeschen", {
        methode: "POST",
        token: ltA1.token,
        rumpf: { geheim: g.feedGeheim },
      });
      expect(rKalLoesch.status).toBeLessThan(500);
      expect(rKalLoesch.text).not.toContain(ziel.kanarie);

      /* Gegenprobe: Kalenderfeed, Einladung und Importvorgang gehören dem Eigentümer weiterhin unversehrt */
      expect((await httpAnfrage(`/kalender/feed/${g.feedGeheim}.ics`, { methode: "GET" })).status).toBe(200);
      expect(
        (
          await httpAnfrage("/api/import/analyse", {
            methode: "POST",
            token: rollenTokens[zielKey].leitung.token,
            rumpf: { vorgang: uploadZiel.vorgang },
          })
        ).status,
      ).toBe(200);
    }

    expect(await mandantFingerabdruck("A2")).toBe(vorA2);
    expect(await mandantFingerabdruck("B1")).toBe(vorB1);
  });

  it("erzwingt CSRF-Herkunftsprüfung (herkunftErlaubt): fremder Origin wird auf schreibenden Wegen mit 403 abgewiesen", async () => {
    const ltToken = rollenTokens.A1.leitung.token;
    for (const [methode, pfad, rumpf] of [
      ["PUT", "/api/bestand", { bestand: {}, etag: "x" }],
      ["POST", "/api/sicherung", {}],
      ["POST", "/api/einladung/liste", {}],
      ["POST", "/api/rabatte/ki-verbrauch", { einheiten: 1 }],
      ["POST", "/api/mitbestimmung", { aktion: "anlegen" }],
      ["POST", "/api/wechselschicht", {}],
      ["POST", "/api/support-freigabe", {}],
      ["POST", "/lage", { aktion: "irgendwas" }],
    ]) {
      const res = await httpAnfrage(pfad, { methode, token: ltToken, rumpf, fremdeHerkunft: true });
      expect(res.status, `CSRF ${methode} ${pfad}`).toBe(403);
    }
  });
});

/* ==========================================================================
   4. CROSS-TENANT & UNAUTHORIZED DELETE DENIAL
   ========================================================================== */
describe("4. Mandantenübergreifende & unberechtigte Lösch-Abwehr", () => {
  it("verweigert allen Kundenrollen (inkl. Leitung & Kunde) Raumlöschung und Raumlöschvorschau (403)", async () => {
    for (const rolle of ALLE_ROLLEN_KUNDEN) {
      const token = rollenTokens.A1[rolle].token;
      const vorschau = await httpAnfrage(`/api/raum-loeschen-vorschau?bestand=${RAUM_BETA}`, { methode: "GET", token });
      expect(vorschau.status, `${rolle} raum-loeschen-vorschau`).toBe(403);

      const loeschen = await httpAnfrage("/api/raum-loeschen", {
        methode: "POST",
        token,
        rumpf: { bestand: RAUM_BETA, bestaetigung: RAUM_BETA, vorschau: "gefaelscht" },
      });
      expect(loeschen.status, `${rolle} raum-loeschen`).toBe(403);
    }

    /* Raum Beta existiert unberührt */
    expect((await httpAnfrage("/api/bestand", { methode: "GET", token: rollenTokens.B1.leitung.token })).status).toBe(200);
  });

  it("verhindert das Sperren fremder Zugänge (A2 & B1) sowie unberechtigtes Sperren innerhalb von A1", async () => {
    /* Nicht-Leitungsrollen in A1 dürfen überhaupt keine Zugänge sperren */
    const opferA1 = await zugangMitAnmeldung("A1", "mitarbeiter", "ma2");
    for (const rolle of ["planer", "subplaner", "mitarbeiter", "betriebsrat", "kunde"]) {
      const r = await httpAnfrage("/api/zugang-sperren", {
        methode: "POST",
        token: rollenTokens.A1[rolle].token,
        rumpf: { kennung: opferA1.konto.slice(-8) },
      });
      expect(r.status, `${rolle} darf keinen Zugang sperren`).toBe(403);
    }
    expect((await httpAnfrage("/api/bestand", { methode: "GET", token: opferA1.token })).status).toBe(200);

    /* Leitung A1 versucht Zugänge von A2 (gleicher Raum!) und B1 (fremder Raum) über Code, Prüfsumme, Kennung & Einladung zu sperren */
    const ltA1 = rollenTokens.A1.leitung.token;
    for (const zielKey of ["A2", "B1"]) {
      const maZiel = rollenTokens[zielKey].mitarbeiter;
      const g = gegenstaende[zielKey];
      for (const rumpf of [
        { code: maZiel.code },
        { pruefsumme: maZiel.konto },
        { kennung: g.maKennung },
        { einladung: g.einladungId },
      ]) {
        const res = await httpAnfrage("/api/zugang-sperren", { methode: "POST", token: ltA1, rumpf });
        /* Entweder 403/404 oder 0 gesperrte Treffer im eigenen Mandanten */
        expect(res.gesperrt || 0, `Fremdsperre gegen ${zielKey}: ${JSON.stringify(rumpf)}`).toBe(0);
      }
      /* Der Mitarbeiterzugang in A2 bzw. B1 funktioniert weiterhin! */
      expect((await httpAnfrage("/api/bestand", { methode: "GET", token: maZiel.token })).status).toBe(200);
    }
  });

  it("schützt Sicherungsschlüssel vor Löschung durch Nicht-Leitungsrollen (403) und durch fremde Mandantenleitungen", async () => {
    for (const rolle of ["planer", "subplaner", "mitarbeiter", "betriebsrat", "kunde"]) {
      const res = await httpAnfrage("/api/sicherungsschluessel", {
        methode: "DELETE",
        token: rollenTokens.A1[rolle].token,
        rumpf: { kennung: gegenstaende.A1.skKennung },
      });
      expect(res.status, `${rolle} DELETE /api/sicherungsschluessel`).toBe(403);
    }

    /* Leitung A1 versucht Schlüssel von A2 (selber Raum) und B1 zu widerrufen */
    for (const zielKey of ["A2", "B1"]) {
      const res = await httpAnfrage("/api/sicherungsschluessel", {
        methode: "DELETE",
        token: rollenTokens.A1.leitung.token,
        rumpf: { kennung: gegenstaende[zielKey].skKennung },
      });
      expect(res.widerrufen || 0).toBe(0);
      /* Schlüssel des Nachbarn liefert weiterhin 200 auf /api/vollausgabe */
      expect(
        (await httpAnfrage("/api/vollausgabe", { methode: "GET", token: gegenstaende[zielKey].skToken })).status,
      ).toBe(200);
    }
  });

  it("beschränkt POST /api/loeschlauf auf Leitung (inkl. Ausschluss von kunde) und verbietet De-Anonymisierung für jede Rolle", async () => {
    for (const rolle of ["planer", "subplaner", "mitarbeiter", "betriebsrat", "kunde"]) {
      const res = await httpAnfrage("/api/loeschlauf", {
        methode: "POST",
        token: rollenTokens.A1[rolle].token,
        rumpf: { vorschau: true },
      });
      expect(res.status, `${rolle} POST /api/loeschlauf`).toBe(403);
    }

    /* Leitung darf Vorschau des eigenen Betriebs abrufen */
    const vorschau = await httpAnfrage("/api/loeschlauf", {
      methode: "POST",
      token: rollenTokens.A1.leitung.token,
      rumpf: { vorschau: true },
    });
    expect(vorschau.status).toBe(200);

    /* Einmal anonymisierte Person kann selbst durch die Leitung nicht wieder de-anonymisiert werden */
    const altMandant = { personen: [{ id: "p-anon", vorname: " —", nachname: " —", rolle: "mitarbeiter", anonym: true }] };
    const neuMandant = { personen: [{ id: "p-anon", vorname: "Klartext", nachname: "Rückbau", rolle: "mitarbeiter", anonym: false }] };
    for (const rolle of ALLE_ROLLEN_KUNDEN) {
      expect(rechte.anonymWechselFehler(altMandant, neuMandant, rolle)).toMatch(/bleibt anonymisiert/);
    }
  });
});

/* ==========================================================================
   5. EXPORT- & AUDIT-DENIAL + SICHERUNGSSCHLÜSSEL (`sk:`) & SUPPORT-EINSICHT
   ========================================================================== */
describe("5. Export- & Audit-Abwehr, Sicherungsschlüssel-Isolation & Support-Freigabe", () => {
  it("erlaubt GET /api/vollausgabe ausschließlich Leitung & sk:-Schlüssel, beschränkt strikt auf eigenen Mandanten und sperrt sk: überall sonst", async () => {
    for (const rolle of ["planer", "subplaner", "mitarbeiter", "betriebsrat", "kunde"]) {
      const r = await httpAnfrage("/api/vollausgabe", { methode: "GET", token: rollenTokens.A1[rolle].token });
      expect(r.status, `${rolle} /api/vollausgabe`).toBe(403);
    }
    expect((await httpAnfrage("/api/vollausgabe", { methode: "GET", token: betreiberGlobal.token })).status).toBe(403);

    /* § 13 / W35-31: Ohne serverseitig vom Betreiber hinterlegte Exportfreigabe wird eine interaktive Kunden-Vollausgabe abgewiesen. */
    const vaOhneFreigabe = await httpAnfrage(`/api/vollausgabe?bestand=${RAUM_BETA}&mandantId=${MANDANTEN.B1.id}`, {
      methode: "GET",
      token: rollenTokens.A1.leitung.token,
    });
    expect(vaOhneFreigabe.status).toBe(403);
    expect(vaOhneFreigabe.code).toBe("BETREIBER_FREIGABE_FEHLT");

    /* Mit gültiger Pilot-Richtlinie und Freigabeparametern erhält Leitung A1 ausschließlich m-w11-a1 (nicht Nachbar m-w11-a2 im selben Raum!). */
    const { vertragAnlegen } = await import("../server/lib/vertragsstatus.mjs");
    const { vertragSchreiben } = await import("../server/lib/vertragsstatus-ablage.mjs");
    const heuteA1 = tag(0);
    const vtA1 = vertragAnlegen({
      raum: RAUM_ALPHA,
      mandantId: MANDANTEN.A1.id,
      heute: heuteA1,
      durch: "betreiber-w11",
      pilotRichtlinie: {
        mandantId: MANDANTEN.A1.id,
        hauptkontakt: { id: "hk-w11-a1", kanal: "email", adresseRef: "hk-ref-w11-a1" },
        vertretung: { id: "vt-w11-a1", kanal: "telefon", adresseRef: "vt-ref-w11-a1" },
        vertragsempfaenger: {
          id: "ve-w11-a1", kanal: "email", adresseRef: "ve-ref-w11-a1",
          ausdruecklichBenannt: true, getrenntVonRechnungsempfaenger: true,
          benanntAm: heuteA1, benanntDurch: "betreiber-w11",
        },
        exportberechtigte: [{
          id: "exp-w11-a1", kanal: "email", adresseRef: "exp-ref-w11-a1",
          ausdruecklichBenannt: true, benanntAm: heuteA1, benanntDurch: "betreiber-w11",
        }],
        loeschberechtigte: [{
          id: "del-w11-a1", kanal: "email", adresseRef: "del-ref-w11-a1",
          ausdruecklichBenannt: true, benanntAm: heuteA1, benanntDurch: "betreiber-w11",
        }],
        zweiterKontaktwegKanal: "telefon",
        exportUebergabe: { modus: "centric_download" },
      },
    });
    expect(vtA1.ok, JSON.stringify(vtA1)).toBe(true);
    await vertragSchreiben(laden(), vtA1.vertrag, { zustandVerz, pfeffer: process.env.CENTRIC_PFEFFER });

    const { vollausgabeFreigabeEinrichten } = await import("./hilfen/vollausgabe-freigabe.mjs");
    const { bestaetigtAm: bestaetigtA1 } = await vollausgabeFreigabeEinrichten(laden(), {
      raum: RAUM_ALPHA,
      mandantId: MANDANTEN.A1.id,
      berechtigtePersonId: "exp-w11-a1",
      betreiberRef: "op-ticket-w11-1",
      bestaetigungsRef: "call-w11-1",
      primaerKanal: "email",
      bestaetigungsKanal: "telefon",
      nurFreigabe: true,
    });
    const vaParams = new URLSearchParams({
      bestand: RAUM_BETA,
      mandantId: MANDANTEN.B1.id,
      betreiberAbwicklung: "true",
      betreiberRef: "op-ticket-w11-1",
      berechtigtePersonId: "exp-w11-a1",
      primaerKanal: "email",
      bestaetigungsKanal: "telefon",
      zweiterKontaktwegBestaetigt: "true",
      bestaetigungsRef: "call-w11-1",
      bestaetigtAm: bestaetigtA1,
    });
    const vaLt = await httpAnfrage(`/api/vollausgabe?${vaParams.toString()}`, {
      methode: "GET",
      token: rollenTokens.A1.leitung.token,
    });
    expect(vaLt.status).toBe(200);
    expect(vaLt.exportArt).toBe("kunden_vollausgabe");
    expect(vaLt.mandantId).toBe(MANDANTEN.A1.id);
    expect(vaLt.bestand.mandanten.map((m) => m.id)).toEqual([MANDANTEN.A1.id]);
    expect(vaLt.text).not.toContain(MANDANTEN.A2.kanarie);
    expect(vaLt.text).not.toContain(MANDANTEN.B1.kanarie);
    expect(vaLt.text).not.toContain("WURZELPROTOKOLL");

    /* Sicherungsschlüssel von A1 liest nur /api/vollausgabe von A1 und wird auf allen anderen Routen abgewiesen */
    const skA1 = gegenstaende.A1.skToken;
    const vaSk = await httpAnfrage(`/api/vollausgabe?mandantId=${MANDANTEN.A2.id}`, { methode: "GET", token: skA1 });
    expect(vaSk.status).toBe(200);
    expect(vaSk.mandantId).toBe(MANDANTEN.A1.id);
    expect(vaSk.text).not.toContain(MANDANTEN.A2.kanarie);

    for (const [methode, pfad] of [
      ["GET", "/api/bestand"],
      ["PUT", "/api/bestand"],
      ["GET", "/api/auskunft"],
      ["GET", "/api/sicherungen"],
      ["POST", "/api/sicherung"],
      ["GET", "/api/sicherungsschluessel"],
      ["POST", "/api/einladung/liste"],
      ["GET", "/api/rabatte"],
      ["GET", "/api/zahlungsstatus"],
      ["GET", "/lage"],
    ]) {
      const r = await httpAnfrage(pfad, { methode, token: skA1 });
      expect(r.status, `sk: auf ${methode} ${pfad}`).toBeGreaterThanOrEqual(401);
    }
  });

  it("widerruft einen Sicherungsschlüssel sofort automatisch, sobald der Zugang der erstellenden Leitung gesperrt wird", async () => {
    const tempLt = await zugangMitAnmeldung("A1", "leitung", "lt2");
    const skNeu = await httpAnfrage("/api/sicherungsschluessel", { methode: "POST", token: tempLt.token, rumpf: {} });
    expect(skNeu.status).toBe(200);
    expect((await httpAnfrage("/api/vollausgabe", { methode: "GET", token: skNeu.schluessel })).status).toBe(200);

    /* Hauptleitung lt sperrt den Zugang von lt2 */
    const sperre = await httpAnfrage("/api/zugang-sperren", {
      methode: "POST",
      token: rollenTokens.A1.leitung.token,
      rumpf: { kennung: tempLt.konto.slice(-8) },
    });
    expect(sperre.status).toBe(200);
    expect(sperre.gesperrt).toBe(1);

    /* Nächster Abruf mit dem Sicherungsschlüssel scheitert sofort mit 401 */
    const nachSperre = await httpAnfrage("/api/vollausgabe", { methode: "GET", token: skNeu.schluessel });
    expect(nachSperre.status).toBe(401);
  });

  it("erzwingt bei GET /api/auskunft Eigen-Auskunft für Nicht-Leitung und verwehrt Betreiber sowie fremde Mandanten", async () => {
    for (const [rolle, eigenePid] of [
      ["mitarbeiter", "ma"],
      ["subplaner", "sv"],
      ["planer", "pl"],
      ["betriebsrat", "br"],
    ]) {
      const eigen = await httpAnfrage(`/api/auskunft?person=${eigenePid}`, {
        methode: "GET",
        token: rollenTokens.A1[rolle].token,
      });
      expect(eigen.status, `${rolle} eigene Auskunft`).toBe(200);
      expect(eigen.text).not.toContain(MANDANTEN.A2.kanarie);

      const fremdImSelbenMandant = await httpAnfrage("/api/auskunft?person=lt", {
        methode: "GET",
        token: rollenTokens.A1[rolle].token,
      });
      expect(fremdImSelbenMandant.status, `${rolle} Auskunft über lt`).toBe(403);
    }

    /* Leitung darf im eigenen Betrieb Auskunft über ma abrufen, nicht aber über u-a2 */
    const ltEigen = await httpAnfrage("/api/auskunft?person=ma", {
      methode: "GET",
      token: rollenTokens.A1.leitung.token,
    });
    expect(ltEigen.status).toBe(200);

    const ltFremd = await httpAnfrage("/api/auskunft?person=u-a2", {
      methode: "GET",
      token: rollenTokens.A1.leitung.token,
    });
    expect(ltFremd.status).toBe(404);
  });

  it("sperrt Audit-, Telemetrie-, KI-Löschkontroll-, Support-Einsicht- und Einrichten-Wege strikt gegen Mandantenrollen", async () => {
    for (const rolle of ALLE_ROLLEN_KUNDEN) {
      const token = rollenTokens.A1[rolle].token;
      expect((await httpAnfrage("/lage", { methode: "GET", token })).status).toBe(403);
      expect((await httpAnfrage("/api/betreiber/ki-loeschkontrolle", { methode: "GET", token })).status).toBe(403);
      expect((await httpAnfrage("/api/betreiber/ki-loeschkontrolle/export?format=csv", { methode: "GET", token })).status).toBe(403);
      expect((await httpAnfrage("/api/support-einsicht", { methode: "GET", token })).status).toBe(403);
      expect((await httpAnfrage("/einrichten/uebersicht", { methode: "GET", token })).status).toBeGreaterThanOrEqual(401);
    }

    /* Betreiber mit 2FA erhält /lage und KI-Löschkontrolle, aber KEINE Support-Einsicht ohne aktive Kundenfreigabe */
    expect((await httpAnfrage("/lage", { methode: "GET", token: betreiberGlobal.token })).status).toBe(200);
    expect(
      (await httpAnfrage("/api/betreiber/ki-loeschkontrolle", { methode: "GET", token: betreiberGlobal.token })).status,
    ).toBe(200);

    const ohneGrant = await httpAnfrage(
      `/api/support-einsicht?raum=${RAUM_ALPHA}&mandantId=${MANDANTEN.A1.id}&grantId=nicht-vorhanden`,
      { methode: "GET", token: betreiberGlobal.token },
    );
    expect([403, 404]).toContain(ohneGrant.status);

    /* Mit echter TOTP-bestätigter Support-Freigabe für A1 (gebunden an betreiberGlobal) darf NUR dieser Betreiber A1 einsehen */
    const lt2faA1 = await leitungMitTotp("A1", "lt");
    const grantRes = await httpAnfrage("/api/support-freigabe", {
      methode: "POST",
      token: lt2faA1.token,
      rumpf: {
        supportfallId: "SUP-W11-001",
        berechtigung: `betreiber:${betreiberGlobal.konto}`,
        zweck: "Prüfung der Schichtstruktur",
        umfang: ["konfiguration", "planstruktur"],
        dauerMinuten: 15,
        zweifaktor: lt2faA1.totp(),
      },
    });
    expect(grantRes.status, `Support-Grant Anlage: ${grantRes.text}`).toBe(201);
    const grantId = grantRes.grant.grantId || grantRes.grant.id;

    /* Ein anderer Betreiber ohne passende Berechtigung im Grant wird mit 403 abgewiesen */
    const fremdBetreiber = await betreiberMitTotp();
    const einsichtFremdBt = await httpAnfrage(
      `/api/support-einsicht?raum=${RAUM_ALPHA}&mandantId=${MANDANTEN.A1.id}&grantId=${grantId}`,
      { methode: "GET", token: fremdBetreiber.token },
    );
    expect(einsichtFremdBt.status).toBe(403);

    const einsichtA1 = await httpAnfrage(
      `/api/support-einsicht?raum=${RAUM_ALPHA}&mandantId=${MANDANTEN.A1.id}&grantId=${grantId}`,
      { methode: "GET", token: betreiberGlobal.token },
    );
    expect(einsichtA1.status, einsichtA1.text).toBe(200);
    expect(einsichtA1.text).not.toContain("DE00KANARIE");
    expect(einsichtA1.text).not.toContain("DIAGNOSE");

    /* Derselbe gültige Grant für A1 wird für Nachbarmandant A2 (selber Raum!) und B1 abgewiesen */
    const einsichtA2 = await httpAnfrage(
      `/api/support-einsicht?raum=${RAUM_ALPHA}&mandantId=${MANDANTEN.A2.id}&grantId=${grantId}`,
      { methode: "GET", token: betreiberGlobal.token },
    );
    expect([403, 404]).toContain(einsichtA2.status);
    expect(einsichtA2.text).not.toContain(MANDANTEN.A2.kanarie);

    /* Sofortiger Widerruf durch Kundenleitung sperrt Betreiber wieder aus */
    const widerruf = await httpAnfrage("/api/support-freigabe/widerrufen", {
      methode: "POST",
      token: lt2faA1.token,
      rumpf: { grantId },
    });
    expect(widerruf.status).toBe(200);
    const nachWiderruf = await httpAnfrage(
      `/api/support-einsicht?raum=${RAUM_ALPHA}&mandantId=${MANDANTEN.A1.id}&grantId=${grantId}`,
      { methode: "GET", token: betreiberGlobal.token },
    );
    expect([403, 404]).toContain(nachWiderruf.status);
  });
});

/* ==========================================================================
   6. PRIVILEGE ESCALATION, 2FA, LIVE-HERABSTUFUNG & KONTO-ABMELDUNG
   ========================================================================== */
describe("6. Privilegieneskalation, 2FA-Pflicht, Live-Herabstufung & Konto-Sitzungswiderruf", () => {
  it("wehrt Selbst-Beförderung, Gleichrang-Vergabe und Herabstufung Höherrangiger über PUT /api/bestand ab", async () => {
    /* 1) Mitarbeiter, Schichtverantwortung & Betriebsrat können sich niemals selbst auf leitung befördern:
          Entweder wird der Schreibversuch mit 403 abgewiesen (betriebsrat/subplaner) oder zusammenfuehren verwirft
          im Eigen-Umfang (mitarbeiter) alle Rollen-/Personenfelder spurlos aus dem gespeicherten Bestand. */
    for (const [rolle, pid] of [
      ["mitarbeiter", "ma"],
      ["subplaner", "sv"],
      ["betriebsrat", "br"],
    ]) {
      const token = rollenTokens.A1[rolle].token;
      const stand = await httpAnfrage("/api/bestand", { methode: "GET", token });
      const klon = JSON.parse(JSON.stringify(stand.bestand));
      const eigen = klon.mandanten[0].personen.find((p) => p.id === pid);
      if (eigen) eigen.rolle = "leitung";
      const put = await httpAnfrage("/api/bestand", {
        methode: "PUT",
        token,
        rumpf: { bestand: klon, etag: stand.etag },
      });
      if (rolle === "betriebsrat") {
        expect(put.status).toBe(403);
      }
      const gespeichert = await B.bestandLesenStreng(laden(), RAUM_ALPHA);
      const personNachher = gespeichert.bestand.mandanten
        .find((m) => m.id === MANDANTEN.A1.id)
        .personen.find((p) => p.id === pid);
      expect(personNachher.rolle, `${rolle} Rolle im Speicher unverändert`).toBe(rolle);
    }

    /* 2) Planer (trägt staff.edit & roles.assign!) versucht:
          a) sich selbst auf leitung zu heben -> 403
          b) einen Mitarbeiter auf planer (gleicher Rang!) zu heben -> 403
          c) eine Leitung auf mitarbeiter herabzusetzen -> 403
          d) Name/Personalnummer einer Leitung umzuschreiben -> 403 */
    const plToken = rollenTokens.A1.planer.token;
    const plStand = await httpAnfrage("/api/bestand", { methode: "GET", token: plToken });

    const versuchePlaner = [
      ["Selbst auf leitung", (m) => { m.personen.find((p) => p.id === "pl").rolle = "leitung"; }],
      ["Mitarbeiter auf planer (Gleichrang)", (m) => { m.personen.find((p) => p.id === "ma2").rolle = "planer"; }],
      ["Leitung auf mitarbeiter herabsetzen", (m) => { m.personen.find((p) => p.id === "lt2").rolle = "mitarbeiter"; }],
      ["Leitungs-Stammdaten kapern", (m) => { m.personen.find((p) => p.id === "lt").nachname = "Gekapert"; }],
    ];
    for (const [titel, manipuliere] of versuchePlaner) {
      const klon = JSON.parse(JSON.stringify(plStand.bestand));
      manipuliere(klon.mandanten[0]);
      const res = await httpAnfrage("/api/bestand", {
        methode: "PUT",
        token: plToken,
        rumpf: { bestand: klon, etag: plStand.etag },
      });
      expect(res.status, `Planer-Eskalation (${titel}): ${res.text}`).toBe(403);
    }

    /* 3) Selbst Leitung darf über PUT /api/bestand keine zweite Leitung ernennen und keine Preisfelder spoofen */
    const ltToken = rollenTokens.A1.leitung.token;
    const ltStand = await httpAnfrage("/api/bestand", { methode: "GET", token: ltToken });
    const klon2Lt = JSON.parse(JSON.stringify(ltStand.bestand));
    klon2Lt.mandanten[0].personen.find((p) => p.id === "ma2").rolle = "leitung";
    const rZweiteLeitung = await httpAnfrage("/api/bestand", {
      methode: "PUT",
      token: ltToken,
      rumpf: { bestand: klon2Lt, etag: ltStand.etag },
    });
    expect(rZweiteLeitung.status, "Leitung ernennt zweite Leitung per PUT").toBe(403);

    /* Preisfelder-Spoofing durch Leitung wird verworfen bzw. abgewiesen */
    const klonSpoof = JSON.parse(JSON.stringify(ltStand.bestand));
    klonSpoof.mandanten[0].rabattGrund = 99;
    klonSpoof.mandanten[0].preisgestaltung = { inklusivPaket: "klinik", sonderpreis: 1 };
    await httpAnfrage("/api/bestand", {
      methode: "PUT",
      token: ltToken,
      rumpf: { bestand: klonSpoof, etag: ltStand.etag },
    });
    const rohNachSpoof = await B.bestandLesenStreng(laden(), RAUM_ALPHA);
    const gespeichertA1 = rohNachSpoof.bestand.mandanten.find((m) => m.id === MANDANTEN.A1.id);
    expect(gespeichertA1.rabattGrund).toBe(10);
    expect(gespeichertA1.preisgestaltung.inklusivPaket).toBe("industrie");
    expect(gespeichertA1.preisgestaltung.sonderpreis).toBeUndefined();
  });

  it("durchsetzt RB-3 für Altrolle kunde (kein plan.publish, keine Neuvergabe über /api/zugaenge) und blockiert Betreiber-Endpunkte", async () => {
    expect(rechte.darf("kunde", "plan.publish")).toBe(false);
    expect(rechte.darfPlanFreigeben("kunde")).toBe(false);
    expect(rechte.rolleVergebbar("kunde")).toBe(false);

    /* Betreiber versucht neuen Zugang mit Altrolle kunde auszustellen -> 400 */
    const neuKunde = await httpAnfrage("/api/zugaenge", {
      methode: "POST",
      token: betreiberGlobal.token,
      rumpf: { bestand: RAUM_ALPHA, betrieb: 0, eintraege: [{ rolle: "kunde", personId: "lt" }] },
    });
    expect(neuKunde.status).toBe(400);

    /* Altrolle kunde versucht Monatsfreigabe per PUT /api/bestand zu veröffentlichen -> 403 */
    const kdToken = rollenTokens.A1.kunde.token;
    const kdStand = await httpAnfrage("/api/bestand", { methode: "GET", token: kdToken });
    const klonFreigabe = JSON.parse(JSON.stringify(kdStand.bestand));
    const monat = tag(35).slice(0, 7);
    klonFreigabe.mandanten[0].freigaben = { ...(klonFreigabe.mandanten[0].freigaben || {}), [monat]: { am: new Date().toISOString(), von: "lt" } };
    const rPublish = await httpAnfrage("/api/bestand", {
      methode: "PUT",
      token: kdToken,
      rumpf: { bestand: klonFreigabe, etag: kdStand.etag },
    });
    expect(rPublish.status).toBe(403);

    /* Kundenrollen scheitern auf allen Betreiber-Verwaltungs- und Preiswegen mit 403 */
    const betreiberWege = [
      ["POST", "/api/zugaenge", { bestand: RAUM_ALPHA, eintraege: [{ rolle: "mitarbeiter", personId: "ma" }] }],
      ["POST", "/api/bestand-anlegen", { bestand: "raum-w11-illegal", vorlage: "leer" }],
      ["GET", `/api/zugaenge-uebersicht?bestand=${RAUM_ALPHA}`, undefined],
      ["GET", "/api/grosskunden", undefined],
      ["POST", "/api/grosskunden/preisliste", { bezeichnung: "X", kategorie: "pauschale", einzelpreis: 10 }],
      ["POST", "/api/rabatte", { mandantId: MANDANTEN.A1.id, art: "prozent", prozent: 10 }],
      ["POST", "/api/zahlungsstatus", { aktion: "anlegen", mandantId: MANDANTEN.A1.id }],
      ["GET", "/api/preisverwaltung/uebersicht", undefined],
      ["GET", "/api/preisverwaltung/staffeln", undefined],
    ];
    for (const [methode, pfad, rumpf] of betreiberWege) {
      const r = await httpAnfrage(pfad, { methode, token: rollenTokens.A1.leitung.token, rumpf });
      expect(r.status, `Leitung auf Betreiberweg ${methode} ${pfad}`).toBe(403);
    }
  });

  it("beendet Sitzungen ohne 2FA sofort (401), wenn Betreiber- oder Rollen-2FA-Pflicht greift — auch nach Beförderung", async () => {
    try {
      /* 1) Betreiber ohne 2FA unter CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT=1:
            arbeitssitzungLesen bzw. der Handler weist mit 401 ab und zerstört die Sitzung */
      process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = "1";
      const btOhne2fa = await betreiberMitTotp({ mitFaktor: false });
      const rBt = await httpAnfrage("/lage", { methode: "GET", token: btOhne2fa.token });
      expect(rBt.status).toBe(401);

      /* Sitzung wurde serverseitig zerstört — auch nach Abschalten der Pflicht bleibt das Token tot */
      delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
      expect((await httpAnfrage("/lage", { methode: "GET", token: btOhne2fa.token })).status).toBe(401);

      /* 2) Mitarbeiter-Sitzung ohne 2FA funktioniert unter CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1;
            wird die Person im Bestand auf planer befördert, endet die faktorlose Sitzung sofort (wirksameRolle + rollenSitzungOhneFaktor) */
      const ma2Zugang = await zugangMitAnmeldung("B1", "mitarbeiter", "ma2");
      /* Sitzung explizit ohne zweifaktor:true anlegen, um vor-Beförderungs-Zustand abzubilden */
      const faktorloseMaSitz = await sitzungenMod.sitzungAnlegen(
        {
          bestand: RAUM_BETA,
          name: "MA2 ohne Faktor",
          rolle: "mitarbeiter",
          person: "ma2",
          betrieb: 0,
          mandantId: MANDANTEN.B1.id,
          einheit: "e2",
          konto: ma2Zugang.konto,
          zweifaktor: false,
        },
        24 * 3600 * 1000,
      );
      process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
      expect((await httpAnfrage("/api/bestand", { methode: "GET", token: faktorloseMaSitz.token })).status).toBe(200);

      /* Im Bestand von B1 wird ma2 auf planer gesetzt */
      const gB1 = await B.bestandLesenStreng(laden(), RAUM_BETA);
      const klonB1 = JSON.parse(JSON.stringify(gB1.bestand));
      klonB1.mandanten[0].personen.find((p) => p.id === "ma2").rolle = "planer";
      await B.bestandSchreiben(laden(), RAUM_BETA, klonB1, { durch: "W11-Test" });

      const nachBefoerderung = await httpAnfrage("/api/bestand", { methode: "GET", token: faktorloseMaSitz.token });
      expect(nachBefoerderung.status).toBe(401);
      expect(nachBefoerderung.zweifaktor).toBe("neu-anmelden");

      /* Rolle in B1 wieder zurückstellen */
      klonB1.mandanten[0].personen.find((p) => p.id === "ma2").rolle = "mitarbeiter";
      await B.bestandSchreiben(laden(), RAUM_BETA, klonB1, { durch: "W11-Test" });
    } finally {
      delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
      delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
    }
  });

  it("entzieht Rechte bei Live-Herabstufung (wirksameRolle) sofort und widerruft Konto-Arbeitssitzungen beim Account-Logout", async () => {
    /* 1) Live-Herabstufung: Planer in B1 hat Zugriff auf /api/mitbestimmung (200); nach Herabstufung auf mitarbeiter sofort 403 */
    const plB1 = await zugangMitAnmeldung("B1", "planer", "pl");
    expect((await httpAnfrage("/api/mitbestimmung", { methode: "GET", token: plB1.token })).status).toBe(200);

    const gVor = await B.bestandLesenStreng(laden(), RAUM_BETA);
    const klon = JSON.parse(JSON.stringify(gVor.bestand));
    klon.mandanten[0].personen.find((p) => p.id === "pl").rolle = "mitarbeiter";
    await B.bestandSchreiben(laden(), RAUM_BETA, klon, { durch: "W11-Herabstufung" });

    expect((await httpAnfrage("/api/mitbestimmung", { methode: "GET", token: plB1.token })).status).toBe(403);

    klon.mandanten[0].personen.find((p) => p.id === "pl").rolle = "planer";
    await B.bestandSchreiben(laden(), RAUM_BETA, klon, { durch: "W11-Rueckbau" });

    /* 2) Account-Sitzung -> Betriebsauswahl (fremder Raum 403, eigener Raum 200) -> Account-Logout beendet Arbeitssitzung (401) */
    const passwortKlartext = ["W11", "Sicheres", "Konto", "Passwort", "2026!"].join("-");
    const acc = await AC.accountAnlegen(laden(), {
      email: "konto.a1@w11.invalid",
      status: "aktiv",
      passwort: await PW.passwortAblegen(passwortKlartext),
      emailVerifiziertAm: new Date().toISOString(),
    });
    expect(acc.ok).toBe(true);
    const mg = await AC.mitgliedschaftAnlegen(laden(), {
      accountId: acc.account.id,
      raum: RAUM_ALPHA,
      betrieb: 0,
      mandantId: MANDANTEN.A1.id,
      person: "ma",
      rolle: "mitarbeiter",
      status: "aktiv",
    });
    expect(mg.ok).toBe(true);

    const loginRes = await httpAnfrage("/api/account/anmelden", {
      methode: "POST",
      rumpf: { email: "konto.a1@w11.invalid", passwort: passwortKlartext },
    });
    expect(loginRes.status, loginRes.text).toBe(200);
    const setCookie = loginRes.headers.get("set-cookie") || "";
    const keksPaar = setCookie.split(";")[0];
    expect(keksPaar).toMatch(/^__Host-centric_konto=/);

    /* Konto darf Raum Beta (ohne Mitgliedschaft) NICHT öffnen -> 403 */
    const fremdRaumWahl = await httpAnfrage("/api/account/betrieb", {
      methode: "POST",
      kopf: { cookie: keksPaar },
      rumpf: { raum: RAUM_BETA },
    });
    expect(fremdRaumWahl.status).toBe(403);

    /* Eigenen Raum Alpha öffnen -> erhält gebundenes Arbeitssitzungs-Token */
    const eigenRaumWahl = await httpAnfrage("/api/account/betrieb", {
      methode: "POST",
      kopf: { cookie: keksPaar },
      rumpf: { raum: RAUM_ALPHA },
    });
    expect(eigenRaumWahl.status, eigenRaumWahl.text).toBe(200);
    expect(eigenRaumWahl.token).toBeTruthy();

    expect((await httpAnfrage("/api/bestand", { methode: "GET", token: eigenRaumWahl.token })).status).toBe(200);

    /* Account-Abmeldung widerruft die gebundene Arbeitssitzung sofort */
    const abmeldenRes = await httpAnfrage("/api/account/abmelden", {
      methode: "POST",
      kopf: { cookie: keksPaar },
      rumpf: {},
    });
    expect(abmeldenRes.status).toBe(200);
    expect((await httpAnfrage("/api/bestand", { methode: "GET", token: eigenRaumWahl.token })).status).toBe(401);
  });
});

/* ==========================================================================
   7. DEMO_KENNUNGEN & DEMO-MANDANTEN-SCHRANKEN
   ========================================================================== */
describe("7. DEMO_KENNUNGEN-Vertrag & Demo-Mandanten-Schranken", () => {
  it("hält das Hard-Gate DEMO_KENNUNGEN = ['m-nordwacht', 'm-lindenhof', 'm-steinbach'] unverändert ein", () => {
    expect(erstbefuellung.DEMO_KENNUNGEN).toEqual(["m-nordwacht", "m-lindenhof", "m-steinbach"]);
    expect(erstbefuellung.demoGestaltPruefen(baueDemoBestand(["m-nordwacht", "m-lindenhof", "m-steinbach"]))).toBeNull();
    expect(erstbefuellung.demoGestaltPruefen(baueDemoBestand(["m-nordwacht", "m-lindenhof"]))).toMatch(/genau 3 Betriebe/);
    expect(
      erstbefuellung.demoGestaltPruefen(baueDemoBestand(["m-lindenhof", "m-nordwacht", "m-steinbach"])),
    ).toMatch(/Stelle 0/);
  });

  it("erzwingt bei POST /api/bestand-anlegen das Reservieren von demo-* für vorlage:'demo', exakte DEMO_KENNUNGEN-Reihenfolge und Vertragsfreiheit", async () => {
    /* 1) Nicht-Demo-Vorlagen ('leer', 'test') in einem demo-*-Raum werden mit 400 abgewiesen (demoKennungFehler) */
    for (const vorlage of ["leer", "test"]) {
      const falscheVorlage = await httpAnfrage("/api/bestand-anlegen", {
        methode: "POST",
        token: betreiberGlobal.token,
        rumpf: { bestand: `demo-w11-verboten-${vorlage}`, vorlage },
      });
      expect(falscheVorlage.status, `vorlage=${vorlage} auf demo-*`).toBe(400);
    }

    /* 2) Falsche Betriebszahl (2 statt 3) oder vertauschte Reihenfolge der DEMO_KENNUNGEN -> 422 */
    const nurZwei = await httpAnfrage("/api/bestand-anlegen", {
      methode: "POST",
      token: betreiberGlobal.token,
      rumpf: {
        bestand: RAUM_DEMO,
        vorlage: "demo",
        inhalt: baueDemoBestand(["m-nordwacht", "m-lindenhof"]),
      },
    });
    expect(nurZwei.status).toBe(422);

    const vertauscht = await httpAnfrage("/api/bestand-anlegen", {
      methode: "POST",
      token: betreiberGlobal.token,
      rumpf: {
        bestand: RAUM_DEMO,
        vorlage: "demo",
        inhalt: baueDemoBestand(["m-nordwacht", "m-steinbach", "m-lindenhof"]),
      },
    });
    expect(vertauscht.status).toBe(422);

    /* 3) Kanonische 3 Demobetriebe mit eingeschmuggelten Vertrags-/Pilotfeldern -> 200 & Vertragsgrund entfernt */
    const mitVertrag = baueDemoBestand(erstbefuellung.DEMO_KENNUNGEN);
    mitVertrag.mandanten[0].preisgestaltung = { pilot: { seit: "2026-01-01", von: "BT", grund: "Pilot" } };
    const angelegt = await httpAnfrage("/api/bestand-anlegen", {
      methode: "POST",
      token: betreiberGlobal.token,
      rumpf: { bestand: RAUM_DEMO, vorlage: "demo", inhalt: mitVertrag },
    });
    expect(angelegt.status, angelegt.text).toBe(200);
    expect(angelegt.mandanten).toEqual(["m-nordwacht", "m-lindenhof", "m-steinbach"]);

    const gespeichert = await B.bestandLesenStreng(laden(), RAUM_DEMO);
    expect(gespeichert.bestand.mandanten[0].preisgestaltung?.pilot).toBeUndefined();
  });

  it("verhindert POST /api/demo auf Kundenräumen, isoliert die 3 Demobetriebe untereinander und sperrt alle sensiblen Wege für demo:true", async () => {
    /* 1) Ein fehlerhaft auf einen echten Kundenraum zeigender Demozugang wird von POST /api/demo strikt abgewiesen */
    await konten.kontoSchreiben(laden(), "w11-demo-fehlkonfig", {
      id: "demo-fehlkonfig-alpha",
      demo: true,
      bestand: RAUM_ALPHA,
      rolle: "leitung",
      person: "lt",
      betrieb: 0,
      mandantId: MANDANTEN.A1.id,
      name: "Fehlkonfigurierte Demo",
      angelegt: new Date().toISOString(),
    });
    const fehlDemo = await httpAnfrage("/api/demo", {
      methode: "POST",
      rumpf: { id: "demo-fehlkonfig-alpha" },
    });
    expect(fehlDemo.status).toBe(403);
    expect(fehlDemo.token).toBeUndefined();

    /* 2) Öffentliche Demozugänge für alle 3 DEMO_KENNUNGEN anlegen und über POST /api/demo einlösen */
    const demoSitzungen = {};
    for (let i = 0; i < erstbefuellung.DEMO_KENNUNGEN.length; i++) {
      const mid = erstbefuellung.DEMO_KENNUNGEN[i];
      const demoId = `oeffentlich-${mid}`;
      await konten.kontoSchreiben(laden(), `w11-demo-${mid}`, {
        id: demoId,
        demo: true,
        bestand: RAUM_DEMO,
        rolle: "leitung",
        person: "d-lt",
        betrieb: i,
        mandantId: mid,
        name: `Demo Leitung ${mid}`,
        angelegt: new Date().toISOString(),
      });
      const r = await httpAnfrage("/api/demo", { methode: "POST", rumpf: { id: demoId } });
      expect(r.status, `Demo-Anmeldung ${mid}: ${r.text}`).toBe(200);
      expect(r.demo).toBe(true);
      demoSitzungen[mid] = r.token;
    }

    /* GET /api/demos listet die öffentlichen Demozugänge, aber niemals den Betreiber oder gesperrte Einträge */
    const demosListe = await httpAnfrage("/api/demos", { methode: "GET" });
    expect(demosListe.status).toBe(200);
    const gelisteteIds = demosListe.demos.map((d) => d.id);
    expect(gelisteteIds).toContain("oeffentlich-m-nordwacht");
    expect(gelisteteIds).toContain("oeffentlich-m-lindenhof");
    expect(gelisteteIds).toContain("oeffentlich-m-steinbach");

    /* 3) Jeder der 3 Demobetriebe sieht in GET /api/bestand ausschließlich sich selbst */
    for (const mid of erstbefuellung.DEMO_KENNUNGEN) {
      const bRes = await httpAnfrage("/api/bestand", { methode: "GET", token: demoSitzungen[mid] });
      expect(bRes.status).toBe(200);
      expect(bRes.demo).toBe(true);
      expect(bRes.bestand.mandanten.map((m) => m.id)).toEqual([mid]);
      for (const anderer of erstbefuellung.DEMO_KENNUNGEN) {
        if (anderer !== mid) {
          expect(bRes.text).not.toContain(`DEMO-GEHEIM-${anderer}`);
        }
      }
      expect(bRes.text).not.toContain(MANDANTEN.A1.kanarie);
    }

    /* 4) Selbst mit Rolle 'leitung' scheitert eine Demo-Sitzung (demo: true) auf allen Verwaltungs-, Export-, Restore-, Schlüssel- & Abrechnungswegen mit 403 */
    const demoLeitung = demoSitzungen["m-nordwacht"];
    const gesperrtInDemo = [
      ["POST", "/api/einladung", { personId: "d-ma" }],
      ["POST", "/api/einladung/liste", {}],
      ["POST", "/api/einladung/zugaenge", {}],
      ["POST", "/api/zugang-sperren", { alleDesBetriebs: true }],
      ["GET", "/api/zugaenge-gemeinsam", undefined],
      ["GET", "/api/vollausgabe", undefined],
      ["POST", "/api/wiederherstellen", { marke: "2026-01-01-00-00-00-0000", etag: "x" }],
      ["POST", "/api/sicherungsschluessel", {}],
      ["GET", "/api/sicherungsschluessel", undefined],
      ["DELETE", "/api/sicherungsschluessel", { kennung: "12345678" }],
      ["GET", "/api/rabatte", undefined],
      ["POST", "/api/rabatte/ki-verbrauch", { einheiten: 1 }],
      ["GET", "/api/zahlungsstatus", undefined],
      ["GET", "/api/tarifwechsel/status", undefined],
      ["GET", "/api/preisverwaltung/wachstumsschutz", undefined],
      ["GET", "/api/einrichtungszugriff/liste", undefined],
      ["GET", "/api/support-freigabe", undefined],
      ["POST", "/api/support-freigabe", {}],
      ["GET", "/api/mitbestimmung", undefined],
      ["POST", "/api/branchenregelwerke", {}],
      ["GET", "/api/rueckmeldungen", undefined],
      ["POST", "/api/import/upload", "Personalnummer;Vorname;Nachname\n1;A;B\n"],
      ["GET", "/lage", undefined],
    ];

    for (const [methode, pfad, inhalt] of gesperrtInDemo) {
      const istRoh = typeof inhalt === "string";
      const res = await httpAnfrage(pfad, {
        methode,
        token: demoLeitung,
        ...(istRoh
          ? { roh: inhalt, kopf: { "content-type": "application/octet-stream", "x-dateiname": "demo.csv" } }
          : { rumpf: inhalt }),
      });
      expect(res.status, `Demo-Sperre ${methode} ${pfad}: ${res.text}`).toBe(403);
    }
  });
});
