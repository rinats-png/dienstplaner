// zeit-ok: Feste synthetische Uhr (vi.useFakeTimers nur Date) für deterministische E2E-Tages- und Jahreswechselprüfung 2026-12-31 → 2027-01-01.
/* ==========================================================================
   PROD-13 — Cross-Module Business Process E2E & Data Integrity Verification

   Verifiziert die vollständige, vernetzte Geschäftskette über Rollen und
   Module gegen einen lokalen Wegwerf-HTTP-Server (http.createServer +
   server/funktionen/daten.mjs, CENTRIC_ABLAGE=dateien, 100 % synthetische
   Daten, 0 Produktivzugriff):

     1. Tenant creation & multi-tenant isolation (m-a vs m-b & m-b2:
        0 Cross-Tenant-Bleed bei Reads, Writes, Exports, BR-Auswertungen,
        Benachrichtigungen)
     2. Monatsplan (Entwurfsmodell aktivieren → Entwurf schreiben →
        Veröffentlichen → Vorher unsichtbar für MA, Nachher sichtbar,
        Direkt-PUT gesperrt)
     3. Abwesenheit / Krankmeldung (RB-2 zweistufig: MA melden → RB-4
        neutrale Mitteilungen → SV vorläufig → PL endgültig) & Ersatzsuche
        (ersatzVorschlaege → markiertes Angebot → POST /api/einsatz-zusagen)
     4. Stempeln (Regeldienst, geteilter Dienst, Sonntagsdienst, Nachtdienst
        über Mitternacht & Jahreswechsel 2026-12-31 → 2027-01-01 inkl.
        Neujahr-Feiertag, geteilter Dienst über Jahreswechsel 2026-12-31 →
        2027-01-01, Bereitschaftsdienst)
     5. Monatsabschluss 2026-12 & Frozen-Snapshot-Integrität (Schema 3,
        Rechenstand 5, 409/403 auf Ist-Mutationen, Immunität des Freezes
        gegen nachträgliche Plan-/Dienstart-/Stammdatenänderungen)
     6. Lohnvorbereitung & DATEV/CSV-Export (alle 4 Layouts standard/ansi/
        punkt/breit, Formel-Injection-Schutz =,+,-,@,\t,\r, exakte Summen,
        prüfsummengebundene Lohnexport-Bestätigung + Sperre gegen einfaches
        Wiederöffnen)
     7. Überstunden-/Stundenkonto-Übertrag 2026 → 2027 (ERSTES_UEBERTRAG_JAHR
        2027, voll + begrenzt) & Urlaubsübertrag 2026 → 2027 (urlaubskonto
        einstellung/aufteilung/jahreswechsel + urlaubsfristenRechnen)
     8. BR-Auswertung (GET /api/br-auswertung: 0 PII, 0 rohe Personen-IDs,
        k-Anonymität <5 für kleine Einheit & Zweitsperre, echte Aggregate
        für Einheit ≥ 5 nach RUECKBLICK_TAGE)
     9. SV-Bereichsgrenze (e1 ja, e2 strikt 403 / verborgen)
    10. MA-Eigenbereich (nur eigene Schichten/Ist/Urlaub/Nachrichten,
        0 fremde Ist-Daten, Schreibschutz)
    11. Rechenintegrität: Rundung & NaN/Infinity fail-closed (Regression
        für summeAusTagen, datevAusFreeze, datevSaetze, lohnLayoutDatei)

   Aufruf: npx vitest run pruefungen/prod13-cross-module-e2e.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { VERSION } from "../src/migration.js";
import { csvText } from "../src/csvfeld.js";
import { LOHNARTEN_STD, RECHEN_STAND, gewertet } from "../server/lib/lohnrechnung.mjs";
import { FREEZE_SCHEMA, datevAusFreeze, istEinfrieren } from "../server/lib/isteinfrieren.mjs";
import { datevZeilenAbdruck } from "../server/lib/monatsabschluss.mjs";
import { regelAnwenden } from "../server/lib/stundenkonto-uebertrag.mjs";
import { urlaubsfristenRechnen, einstellungVon } from "../server/lib/urlaubsfristen.mjs";
import { ersatzVorschlaege } from "../server/lib/engine/einsatz.mjs";
import { auswertungenVergessen } from "../server/lib/br-auswertung.mjs";

const RAUM_GEM = "r-prod13-gem";
const RAUM_BETA = "r-prod13-beta";
const MERK_A = "SYNTH-ALPHA-9142";
const MERK_B = "SYNTH-BETA-7381";
const MERK_B2 = "SYNTH-GAMMA-5529";

const SCHALTER = [
  "CENTRIC_LOHNARTEN_EDITOR",
  "CENTRIC_LOHN_ZUSCHLAGSBASIS",
  "CENTRIC_LOHN_MEHRARBEIT_WAHL",
];

let tmpDir;
let httpServer;
let baseUrl;
let laden;
let daten;
let B;
let sitzungAnlegen;
let fach;
let lohnLayouts;
let reqNr = 0;

/** Setzt die synthetische Serveruhr (nur Date, echte Timer & HTTP laufen normal). */
const uhrAuf = (iso) => vi.setSystemTime(new Date(iso));

/** Echter HTTP-Aufruf gegen den lokalen Wegwerf-Server. */
async function api(pfad, { methode = "GET", rumpf, token } = {}) {
  reqNr += 1;
  const headers = {
    origin: baseUrl,
    "x-forwarded-for": `10.91.${Math.floor(reqNr / 250) % 250}.${reqNr % 250}`,
  };
  if (methode !== "GET" && methode !== "HEAD") headers["content-type"] = "application/json";
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}/api/${pfad}`, {
    method: methode,
    headers,
    ...(methode === "GET" || methode === "HEAD" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
  });
  const text = await res.text();
  let json = {};
  try {
    json = JSON.parse(text);
  } catch {
    /* Rohantwort ohne JSON */
  }
  return { ...(json && typeof json === "object" ? json : {}), status: res.status, roh: text, json };
}

/** Frische Sitzung für beliebige Rolle/Mandant im Wegwerf-Store (mit 2FA für Leitung). */
async function sitzung({ raum = RAUM_GEM, mandantId = "m-a", betrieb = 0, rolle, person, name, zweifaktor = false }) {
  const s = await sitzungAnlegen({
    bestand: raum,
    name: name || `${rolle.toUpperCase()} ${person || ""}`.trim(),
    rolle,
    person: person ?? null,
    betrieb,
    mandantId,
    einheit: null,
    zweifaktor,
  }, 24 * 3600 * 1000);
  return s.token;
}

const leseMandant = async (raum, mid) => {
  const r = await B.bestandLesen(laden(), raum);
  return (r && r.bestand && r.bestand.mandanten || []).find((x) => x && x.id === mid) || null;
};

/** Rekursiv alle Text- und Schlüsselwerte eines Objekts sammeln (PII-/Bleed-Scan). */
function alleWerte(x, out = []) {
  if (x === null || x === undefined) return out;
  if (typeof x === "string" || typeof x === "number" || typeof x === "boolean") {
    out.push(String(x));
    return out;
  }
  if (Array.isArray(x)) {
    for (const v of x) alleWerte(v, out);
    return out;
  }
  if (typeof x === "object") {
    for (const [k, v] of Object.entries(x)) {
      out.push(k);
      alleWerte(v, out);
    }
  }
  return out;
}

const mkPerson = (id, rolle, einheit, nr, extra = {}) => ({
  id,
  vorname: extra.vorname ?? `Vor${id}`,
  nachname: extra.nachname ?? `Nach${id}`,
  personalnummer: extra.personalnummer ?? String(1000 + nr),
  rolle,
  bereich: einheit,
  status: "aktiv",
  eintritt: "2025-01-01",
  geburtstag: "1988-05-12",
  wochenstunden: 40,
  urlaubsanspruch: 30,
  imSchichtdienst: rolle === "betriebsrat" ? false : true,
  qualifikationen: [],
  email: `${id}@synthetisch.invalid`,
  iban: `${extra.merk || MERK_A}-IBAN-${id}`,
  notiz: `${extra.merk || MERK_A}-NOTIZ-${id}`,
  zugehoerigkeit: [{ ab: "2025-01-01", einheitId: einheit }],
  ...extra,
});

function baueMandantAlpha() {
  return {
    id: "m-a",
    name: `Haus Alpha ${MERK_A}`,
    status: "aktiv",
    tarif: "enterprise",
    pakete: ["ambulante_pflege"],
    bundesland: "BY",
    land: "BY",
    einheitLabel: "Bereich",
    standorte: [{ id: "s1", name: "Standort Nord", bundesland: "BY" }],
    einheiten: [
      { id: "e1", name: "Station Eins", standortId: "s1" },
      { id: "e2", name: "Station Zwei", standortId: "s1" },
    ],
    dienstarten: [
      { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel",
        mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 }, mindestQual: {} },
      { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 30, form: "regel",
        mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 }, mindestQual: {} },
      { id: "GD", name: "Geteilt Tag", kurz: "GD", start: "06:00", ende: "10:00", pause: 0, form: "geteilt",
        zweiterAbschnitt: { start: "15:00", ende: "19:00" },
        mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} },
      { id: "GDN", name: "Geteilt Nacht", kurz: "GDN", start: "20:00", ende: "23:00", pause: 0, form: "geteilt",
        zweiterAbschnitt: { start: "01:00", ende: "05:00" },
        mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} },
      { id: "BD", name: "Bereitschaft", kurz: "BD", start: "18:00", ende: "22:00", pause: 0, form: "bereitschaft", faktor: 0.6,
        mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} },
    ],
    zuschlaege: [
      { id: "z-n", art: "nacht", name: "Nacht", prozent: 25, aktiv: true },
      { id: "z-so", art: "sonntag", name: "Sonntag", prozent: 50, aktiv: true },
      { id: "z-ft", art: "feiertag", name: "Feiertag", prozent: 100, aktiv: true },
      { id: "z-sa", art: "samstag", name: "Samstag", prozent: 20, aktiv: true },
    ],
    einstellungen: {
      nachtVon: "23:00",
      nachtBis: "06:00",
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      kontobeginn: "2026-12-01",
      branchenmodule: {
        geteilterdienst: {
          an: true,
          mitbestimmung: { bestaetigt: true, grundlage: "BV-GD-2026", bestaetigtAm: "2026-01-10T09:00:00.000Z", bestaetigtVon: "lt1" },
        },
      },
    },
    personen: [
      mkPerson("lt1", "leitung", "ALLE", 1, { imSchichtdienst: false }),
      mkPerson("lt2", "leitung", "ALLE", 2, { imSchichtdienst: false }),
      mkPerson("pl1", "planer", "ALLE", 3, { imSchichtdienst: false }),
      mkPerson("sv1", "subplaner", "e1", 4, { imSchichtdienst: false }),
      mkPerson("br1", "betriebsrat", "ALLE", 5, { imSchichtdienst: false }),
      mkPerson("a1", "mitarbeiter", "e1", 11, {
        arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [0, 1, 2, 3, 4] }],
      }),
      mkPerson("a2", "mitarbeiter", "e1", 12),
      mkPerson("a3", "mitarbeiter", "e1", 13, {
        arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [0, 1, 2, 3, 4] }],
      }),
      mkPerson("a4", "mitarbeiter", "e1", 14),
      mkPerson("a5", "mitarbeiter", "e1", 15),
      /* Formel-Injection-Testperson in e1 (für CSV-Exportprüfung). */
      mkPerson("a6", "mitarbeiter", "e1", 16, {
        vorname: "+SUM(1,2)",
        nachname: "=CMD|' /C calc'!A0",
        personalnummer: "@1016",
      }),
      /* Kleine Einheit e2 (< k=5 für BR-Kleingruppenschutz & SV-Bereichsgrenze). */
      mkPerson("b1", "mitarbeiter", "e2", 21),
      mkPerson("b2", "mitarbeiter", "e2", 22),
    ],
    abweichungen: {},
    erfassung: {},
    einstempeln: {},
    abwesenheiten: [],
    krankmeldungen: [],
    anfragen: [],
    nachrichten: [],
    bestaetigungen: [],
    monatsabschluss: {},
  };
}

function baueMandantBeta(id, merk) {
  return {
    id,
    name: `Haus Beta ${merk}`,
    status: "aktiv",
    tarif: "pro",
    bundesland: "HE",
    land: "HE",
    einheitLabel: "Bereich",
    standorte: [{ id: "sb1", name: `Standort ${merk}`, bundesland: "HE" }],
    einheiten: [{ id: "eb1", name: `Einheit ${merk}`, standortId: "sb1" }],
    dienstarten: [
      { id: "F", name: `Früh ${merk}`, kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel",
        mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 }, mindestQual: {} },
    ],
    zuschlaege: [{ id: "z-so-b", art: "sonntag", name: "Sonntag", prozent: 50, aktiv: true }],
    einstellungen: { nachtVon: "23:00", nachtBis: "06:00", ruhezeit: 11, kontobeginn: "2026-12-01" },
    personen: [
      mkPerson("lt1", "leitung", "ALLE", 101, { merk, vorname: `${merk}-LT`, nachname: "Beta", imSchichtdienst: false }),
      mkPerson("br1", "betriebsrat", "ALLE", 102, { merk, vorname: `${merk}-BR`, nachname: "Beta", imSchichtdienst: false }),
      mkPerson("u1", "mitarbeiter", "eb1", 103, { merk, vorname: `${merk}-U1`, nachname: "Beta" }),
      mkPerson("u2", "mitarbeiter", "eb1", 104, { merk, vorname: `${merk}-U2`, nachname: "Beta" }),
      mkPerson("u3", "mitarbeiter", "eb1", 105, { merk, vorname: `${merk}-U3`, nachname: "Beta" }),
      mkPerson("u4", "mitarbeiter", "eb1", 106, { merk, vorname: `${merk}-U4`, nachname: "Beta" }),
      mkPerson("u5", "mitarbeiter", "eb1", 107, { merk, vorname: `${merk}-U5`, nachname: "Beta" }),
    ],
    abweichungen: {
      "u1|2026-12-15": "F",
      "u2|2026-12-15": "F",
      "u3|2026-12-15": "F",
      "u4|2026-12-15": "F",
      "u5|2026-12-15": "F",
    },
    erfassung: {
      "u1|2026-12-15": { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" },
      "u2|2026-12-15": { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" },
      "u3|2026-12-15": { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" },
      "u4|2026-12-15": { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" },
      "u5|2026-12-15": { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" },
    },
    einstempeln: {},
    abwesenheiten: [{ id: `abw-${id}`, personId: "u1", art: "krank", von: "2026-12-16", bis: "2026-12-16", notiz: `${merk}-KRANK` }],
    krankmeldungen: [],
    anfragen: [{
      id: `anf-${id}-1`,
      typ: "einsatz",
      status: "offen",
      personId: "u2",
      von: "2026-12-22",
      bis: "2026-12-22",
      dienstId: "F",
      angebotVon: "lt1",
    }],
    nachrichten: [{ id: `n-${id}-1`, personId: "u1", art: "info", titel: `${merk}-TITEL`, text: `${merk}-TEXT` }],
    bestaetigungen: [],
    monatsabschluss: {},
  };
}

beforeAll(async () => {
  tmpDir = await mkdtemp(path.join(tmpdir(), "centric-prod13-e2e-"));
  process.env.CENTRIC_DATEN = tmpDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "prod13-test-pfeffer-0123456789abcdef";
  process.env.CENTRIC_LOHNARTEN_EDITOR = "true";
  process.env.CENTRIC_LOHN_ZUSCHLAGSBASIS = "true";
  process.env.CENTRIC_LOHN_MEHRARBEIT_WAHL = "true";

  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  fach = await import("../src/lib/fachlogik.js");
  lohnLayouts = await import("../src/lib/lohn-layouts.js");

  vi.useFakeTimers({ toFake: ["Date"] });
  uhrAuf("2026-12-10T09:00:00.000Z");

  /* Wegwerf-HTTP-Server auf 127.0.0.1:0 mit echtem Request/Response-Durchstich zu server/funktionen/daten.mjs. */
  httpServer = createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const bodyBuf = Buffer.concat(chunks);
      const url = `http://${req.headers.host}${req.url}`;
      const hdrs = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (v !== undefined) hdrs.set(k, Array.isArray(v) ? v.join(", ") : String(v));
      }
      const webReq = new Request(url, {
        method: req.method,
        headers: hdrs,
        ...(req.method !== "GET" && req.method !== "HEAD" && bodyBuf.length ? { body: bodyBuf } : {}),
      });
      const resp = await daten(webReq, { ip: String(req.headers["x-forwarded-for"] || "127.0.0.1") });
      res.statusCode = resp.status;
      resp.headers.forEach((v, k) => res.setHeader(k, v));
      res.end(Buffer.from(await resp.arrayBuffer()));
    } catch (err) {
      res.statusCode = 500;
      res.end(JSON.stringify({ fehler: String(err && err.message || err) }));
    }
  });

  await new Promise((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  const addr = httpServer.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;

  /* Gemeinsamer Raum mit m-a + m-b (Same-Room Multi-Tenant) sowie separater Raum r-prod13-beta mit m-b2. */
  await B.bestandSchreiben(
    laden(),
    RAUM_GEM,
    { version: VERSION, mandanten: [baueMandantAlpha(), baueMandantBeta("m-b", MERK_B)] },
    { durch: "prod13-seed" },
  );
  await B.bestandSchreiben(
    laden(),
    RAUM_BETA,
    { version: VERSION, mandanten: [baueMandantBeta("m-b2", MERK_B2)] },
    { durch: "prod13-seed" },
  );
}, 120000);

afterAll(async () => {
  auswertungenVergessen();
  for (const k of SCHALTER) delete process.env[k];
  vi.useRealTimers();
  if (httpServer) await new Promise((resolve) => httpServer.close(resolve));
  if (tmpDir) await rm(tmpDir, { recursive: true, force: true });
});

describe("PROD-13 — Vernetzte E2E-Geschäftskette über alle Rollen & Module", { timeout: 120000 }, () => {
  let entwurfHashDez = null;
  let krankFallId = null;
  let freezeDezAbdruck = null;
  let freezeDezStand = null;
  let dezDatevZeilenHash = null;
  let dezDatevSnapshot = null;
  let dezKontoA1 = null;

  it("1. Tenant creation (POST /api/bestand-anlegen) & strikte Mandantentrennung (m-a vs m-b & m-b2)", async () => {
    uhrAuf("2026-12-10T09:00:00.000Z");

    /* 1a. Neuen isolierten Mandantenraum über den echten Betreiber-Endpunkt anlegen. */
    const tBetreiber = await sitzung({ raum: "r-prod13-neu", mandantId: null, betrieb: 0, rolle: "betreiber", person: null, zweifaktor: true });
    const angelegt = await api("bestand-anlegen", {
      methode: "POST",
      token: tBetreiber,
      rumpf: { neu: true, vorlage: "leer", name: "Neuer Wegwerfbetrieb", branche: "pflege" },
    });
    expect(angelegt.status, angelegt.roh).toBe(200);
    expect(typeof angelegt.bestand).toBe("string");
    expect(angelegt.bestand.startsWith("r-")).toBe(true);

    /* 1b. Read-Isolation: m-a darf keinerlei Merktexte aus m-b oder m-b2 erhalten und umgekehrt. */
    const tLtA = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "leitung", person: "lt1", zweifaktor: true });
    const tLtB = await sitzung({ raum: RAUM_GEM, mandantId: "m-b", betrieb: 1, rolle: "leitung", person: "lt1", zweifaktor: true });
    const tLtB2 = await sitzung({ raum: RAUM_BETA, mandantId: "m-b2", betrieb: 0, rolle: "leitung", person: "lt1", zweifaktor: true });

    const rA = await api("bestand", { methode: "GET", token: tLtA });
    const rB = await api("bestand", { methode: "GET", token: tLtB });
    const rB2 = await api("bestand", { methode: "GET", token: tLtB2 });
    expect(rA.status).toBe(200);
    expect(rB.status).toBe(200);
    expect(rB2.status).toBe(200);
    expect(rA.bestand.mandanten).toHaveLength(1);
    expect(rA.bestand.mandanten[0].id).toBe("m-a");
    expect(rA.roh).not.toContain(MERK_B);
    expect(rA.roh).not.toContain(MERK_B2);
    expect(rB.bestand.mandanten[0].id).toBe("m-b");
    expect(rB.roh).not.toContain(MERK_A);
    expect(rB.roh).not.toContain(MERK_B2);
    expect(rB2.bestand.mandanten[0].id).toBe("m-b2");
    expect(rB2.roh).not.toContain(MERK_A);
    expect(rB2.roh).not.toContain(MERK_B);

    /* 1c. Write-Isolation: m-a kann m-b nicht über PUT, einsatz-zusagen oder krankmeldung verändern. */
    const mBVorher = JSON.stringify(await leseMandant(RAUM_GEM, "m-b"));
    const mB2Vorher = JSON.stringify(await leseMandant(RAUM_BETA, "m-b2"));

    /* Fremde Angebots-ID aus m-b durch MA von m-a → 404 angebot-unbekannt. */
    const tMaA = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "mitarbeiter", person: "a1" });
    const fremdZusage = await api("einsatz-zusagen", { methode: "POST", token: tMaA, rumpf: { anfrage: "anf-m-b-1" } });
    expect(fremdZusage.status).toBe(404);
    expect(fremdZusage.code).toBe("angebot-unbekannt");

    /* Fremde mandanten-Liste im PUT von m-a unterschieben: m-b bleibt byte-gleich. */
    const putPayload = structuredClone(rA.bestand);
    putPayload.mandanten.push({ ...structuredClone(rB.bestand.mandanten[0]), name: "MANIPULIERT" });
    await api("bestand", { methode: "PUT", token: tLtA, rumpf: { bestand: putPayload, etag: rA.etag } });
    expect(JSON.stringify(await leseMandant(RAUM_GEM, "m-b"))).toBe(mBVorher);
    expect(JSON.stringify(await leseMandant(RAUM_BETA, "m-b2"))).toBe(mB2Vorher);
  });

  it("2. Monatsplan (Draft → Publish): Aktivierung, Entwurf unsichtbar für MA, Direkt-PUT gesperrt, Veröffentlichung & Mitteilungen", async () => {
    uhrAuf("2026-12-10T09:00:00.000Z");
    const tLt = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "leitung", person: "lt1", zweifaktor: true });
    const tPl = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "planer", person: "pl1" });
    const tMa1 = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "mitarbeiter", person: "a1" });

    /* 2a. Mitbestimmungsnachweis + Entwurfsmodell-Aktivierung + Migration auf Version 1. */
    const nw = await api("mitbestimmungsnachweis", {
      methode: "POST",
      token: tLt,
      rumpf: {
        vertretung: "betriebsrat",
        hinweisGelesen: true,
        vereinbarungen: [{
          art: "betriebsvereinbarung",
          bezeichnung: "BV Dienstplan-Entwurf 2026",
          abgeschlossenAm: "2026-11-15",
          gegenstand: "Trennung von Entwurf und veröffentlichtem Dienstplan",
          fundstelle: "Intranet / BV-2026-04",
        }],
      },
    });
    expect(nw.status, nw.roh).toBe(200);
    expect(nw.stand).toBe(1);

    const akt = await api("entwurfsmodell-aktivierung", {
      methode: "POST",
      token: tLt,
      rumpf: {
        aktion: "aktivieren",
        nachweisStand: 1,
        rechtsgrundlage: "BV Dienstplan-Entwurf 2026 nach § 87 Abs. 1 Nr. 2 BetrVG",
      },
    });
    expect(akt.status, akt.roh).toBe(200);

    const migDry = await api("entwurfsmodell-migration", { methode: "POST", token: tLt, rumpf: { bis: "2027-02" } });
    expect(migDry.status, migDry.roh).toBe(200);
    const migMonate = migDry.monate.map((x) => x.ym);
    expect(migMonate).toContain("2026-12");
    expect(migMonate).toContain("2027-01");
    expect(migMonate).toContain("2027-02");

    const migGo = await api("entwurfsmodell-migration", {
      methode: "POST",
      token: tLt,
      rumpf: { bis: "2027-02", bestaetigt: true, monate: migMonate, ...(migDry.hinweis ? { jenseits: migDry.hinweis.monate } : {}) },
    });
    expect(migGo.status, migGo.roh).toBe(200);

    /* 2b. Entwurfszellen für 2026-12 über POST /api/plan-entwurf anlegen:
           - 2026-12-14: a1=F (später krank → Ersatzsuche a2)
           - 2026-12-15: a1..a6=F (6 Personen in e1 → BR ≥ 5), b1=F (1 Person in e2 → BR <5)
           - 2026-12-16: a1=GD (geteilter Dienst 06-10 + 15-19)
           - 2026-12-18: a5=BD (Bereitschaft 18-22)
           - 2026-12-20: a1=F (Sonntag → Sonntagszuschlag)
           - 2026-12-31: a2=N (Nacht über Jahreswechsel → 7h Nacht + 6h Neujahr-Feiertag),
                         a4=GDN (geteilter Dienst über Jahreswechsel 20-23 + 01-05 → 4h Nacht + 4h Neujahr-Feiertag) */
    const zellenDez = [
      { person: "a1", tag: "2026-12-14", wert: "F" },
      { person: "a1", tag: "2026-12-15", wert: "F" },
      { person: "a2", tag: "2026-12-15", wert: "F" },
      { person: "a3", tag: "2026-12-15", wert: "F" },
      { person: "a4", tag: "2026-12-15", wert: "F" },
      { person: "a5", tag: "2026-12-15", wert: "F" },
      { person: "a6", tag: "2026-12-15", wert: "F" },
      { person: "b1", tag: "2026-12-15", wert: "F" },
      { person: "a1", tag: "2026-12-16", wert: "GD" },
      { person: "a5", tag: "2026-12-18", wert: "BD" },
      { person: "a1", tag: "2026-12-20", wert: "F" },
      { person: "a2", tag: "2026-12-31", wert: "N" },
      { person: "a4", tag: "2026-12-31", wert: "GDN" },
    ];
    const entw = await api("plan-entwurf", {
      methode: "POST",
      token: tPl,
      rumpf: { ym: "2026-12", basisVersion: 1, marke: null, zellen: zellenDez },
    });
    expect(entw.status, entw.roh).toBe(200);
    expect(entw.zellen).toBe(zellenDez.length);

    /* Vor Veröffentlichung: MA sieht den Entwurf NICHT. */
    const vorPublishMa = await api("bestand", { methode: "GET", token: tMa1 });
    expect(vorPublishMa.status).toBe(200);
    expect(vorPublishMa.bestand.mandanten[0].abweichungen["a1|2026-12-15"]).toBeUndefined();
    expect(vorPublishMa.bestand.mandanten[0].entwurfAbweichungen).toBeUndefined();

    /* Direkt-PUT auf abweichungen für künftigen Tag im versionierten Monat ist gesperrt. */
    const getPl = await api("bestand", { methode: "GET", token: tPl });
    const bypass = structuredClone(getPl.bestand);
    bypass.mandanten[0].abweichungen["a1|2026-12-19"] = "F";
    const putBypass = await api("bestand", { methode: "PUT", token: tPl, rumpf: { bestand: bypass, etag: getPl.etag } });
    expect(putBypass.status).toBe(409);

    /* Prüfmodus (bestaetigt: false) liefert Kennzahlen, mutiert aber nichts. */
    const mVorPub = await leseMandant(RAUM_GEM, "m-a");
    entwurfHashDez = mVorPub.entwuerfe["2026-12"].entwurf;
    const pruefPub = await api("plan-veroeffentlichen", {
      methode: "POST",
      token: tPl,
      rumpf: { ym: "2026-12", basisVersion: 1, entwurf: entwurfHashDez, bestaetigt: false },
    });
    expect(pruefPub.status, pruefPub.roh).toBe(200);
    expect(pruefPub.aenderungen).toBe(zellenDez.length);
    expect(pruefPub.betroffene).toBe(7); // a1..a6 + b1
    expect((await leseMandant(RAUM_GEM, "m-a")).abweichungen["a1|2026-12-15"]).toBeUndefined();

    /* Echte Veröffentlichung (bestaetigt: true). */
    const mBVorPub = JSON.stringify(await leseMandant(RAUM_GEM, "m-b"));
    const pub = await api("plan-veroeffentlichen", {
      methode: "POST",
      token: tPl,
      rumpf: { ym: "2026-12", basisVersion: 1, entwurf: entwurfHashDez, bestaetigt: true },
    });
    expect(pub.status, pub.roh).toBe(200);
    expect(pub.version).toBe(2);

    /* Wiederholung nach Erfolg → 409 bereits-veroeffentlicht. */
    const pubWdh = await api("plan-veroeffentlichen", {
      methode: "POST",
      token: tPl,
      rumpf: { ym: "2026-12", basisVersion: 1, entwurf: entwurfHashDez, bestaetigt: true },
    });
    expect(pubWdh.status).toBe(409);
    expect(pubWdh.code).toBe("bereits-veroeffentlicht");

    /* Nach Veröffentlichung sieht MA die veröffentlichten Schichten; Mitteilungen entstanden nur in m-a. */
    const nachPublishMa = await api("bestand", { methode: "GET", token: tMa1 });
    expect(nachPublishMa.bestand.mandanten[0].abweichungen["a1|2026-12-15"]).toBe("F");
    expect(nachPublishMa.bestand.mandanten[0].nachrichten.length).toBeGreaterThan(0);
    expect(JSON.stringify(await leseMandant(RAUM_GEM, "m-b"))).toBe(mBVorPub);

    /* Zusätzlich 2027-01 entwerfen & veröffentlichen (für Jahreswechsel-Konto-Übertrag). */
    const zellenJan = [
      { person: "a1", tag: "2027-01-04", wert: "F" },
      { person: "a1", tag: "2027-01-05", wert: "F" },
    ];
    const entwJan = await api("plan-entwurf", {
      methode: "POST",
      token: tPl,
      rumpf: { ym: "2027-01", basisVersion: 1, marke: null, zellen: zellenJan },
    });
    expect(entwJan.status, entwJan.roh).toBe(200);
    const hJan = (await leseMandant(RAUM_GEM, "m-a")).entwuerfe["2027-01"].entwurf;
    const pubJan = await api("plan-veroeffentlichen", {
      methode: "POST",
      token: tPl,
      rumpf: { ym: "2027-01", basisVersion: 1, entwurf: hJan, bestaetigt: true },
    });
    expect(pubJan.status, pubJan.roh).toBe(200);
  });

  it("3. Krankmeldung (2-stufig RB-2), bezahlter Urlaub & Ersatzsuche (ersatzVorschlaege → POST /api/einsatz-zusagen)", async () => {
    uhrAuf("2026-12-12T08:00:00.000Z");
    const tMa1 = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "mitarbeiter", person: "a1" });
    const tMa2 = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "mitarbeiter", person: "a2" });
    const tMa3 = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "mitarbeiter", person: "a3" });
    const tSv1 = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "subplaner", person: "sv1" });
    const tPl1 = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "planer", person: "pl1" });

    /* 3a. a1 meldet sich für 2026-12-14 krank → Status eingegangen, noch KEINE wirksame Abwesenheit. */
    const mel = await api("krankmeldung", {
      methode: "POST",
      token: tMa1,
      rumpf: { aktion: "melden", von: "2026-12-14", bis: "2026-12-14", notiz: "Kann Frühdienst nicht antreten" },
    });
    expect(mel.status, mel.roh).toBe(200);
    expect(mel.fall.status).toBe("eingegangen");
    krankFallId = mel.fall.id;

    let m = await leseMandant(RAUM_GEM, "m-a");
    expect(m.abwesenheiten.some((a) => a.personId === "a1" && a.von === "2026-12-14")).toBe(false);
    /* RB-4: neutrale Mitteilungen an pl1, lt1, lt2, sv1 (nicht an br1/a2/m-b; ohne Diagnose/Namen/Wort „krank“). */
    const kmNachrichten = m.nachrichten.filter((n) => n.art === "krankmeldungEingegangen");
    expect(kmNachrichten.map((n) => n.personId).sort()).toEqual(["lt1", "lt2", "pl1", "sv1"]);
    for (const n of kmNachrichten) {
      expect(n.titel).not.toMatch(/krank|a1|Vor|Nach|2026-12-14/i);
      expect(n.text).not.toMatch(/krank|a1|Vor|Nach|2026-12-14/i);
    }

    /* 3b. SV (e1) bestätigt vorläufig; endgültig ist für SV gesperrt (403). */
    const vorl = await api("krankmeldung", { methode: "POST", token: tSv1, rumpf: { aktion: "vorlaeufig", id: krankFallId } });
    expect(vorl.status, vorl.roh).toBe(200);
    expect(vorl.fall.status).toBe("vorlaeufig_bestaetigt");
    const svEndg = await api("krankmeldung", { methode: "POST", token: tSv1, rumpf: { aktion: "endgueltig", id: krankFallId } });
    expect(svEndg.status).toBe(403);
    expect((await leseMandant(RAUM_GEM, "m-a")).abwesenheiten).toHaveLength(0);

    /* 3c. Planung bestätigt endgültig → wirksame Abwesenheit entsteht. */
    const endg = await api("krankmeldung", { methode: "POST", token: tPl1, rumpf: { aktion: "endgueltig", id: krankFallId } });
    expect(endg.status, endg.roh).toBe(200);
    expect(endg.fall.status).toBe("endgueltig_bestaetigt");
    m = await leseMandant(RAUM_GEM, "m-a");
    expect(m.abwesenheiten.some((a) => a.personId === "a1" && a.art === "krank" && a.von === "2026-12-14")).toBe(true);

    /* 3d. Ersatzsuche findet a2 als möglich, während a1 wegen Krankheit ausgeschlossen ist (moeglich: false). */
    const vorschlaege = ersatzVorschlaege(m, "2026-12-14", "F");
    const vA1 = vorschlaege.find((v) => v.person.id === "a1");
    expect(vA1 && vA1.moeglich).toBe(false);
    const vA2 = vorschlaege.find((v) => v.person.id === "a2");
    expect(vA2 && vA2.moeglich).toBe(true);

    const getPl = await api("bestand", { methode: "GET", token: tPl1 });
    const dPl = structuredClone(getPl.bestand);
    dPl.mandanten[0].anfragen.push({
      id: "anf-ersatz-1",
      typ: "einsatz",
      status: "offen",
      personId: "a2",
      von: "2026-12-14",
      bis: "2026-12-14",
      dienstId: "F",
    });
    dPl.mandanten[0].abwesenheiten.push({
      id: "abw-urlaub-a3",
      personId: "a3",
      art: "urlaub",
      von: "2026-12-16",
      bis: "2026-12-17",
      notiz: "",
    });
    const putAnf = await api("bestand", { methode: "PUT", token: tPl1, rumpf: { bestand: dPl, etag: getPl.etag } });
    expect(putAnf.status, putAnf.roh).toBe(200);

    /* Falsche Person (a3) bekommt 404 angebot-unbekannt (kein Existenzorakel). */
    const falsch = await api("einsatz-zusagen", { methode: "POST", token: tMa3, rumpf: { anfrage: "anf-ersatz-1" } });
    expect(falsch.status).toBe(404);
    expect(falsch.code).toBe("angebot-unbekannt");

    /* a2 sagt zu → sofort wirksam im Dienstplan (Version 3), Einsprung & Mitteilung an pl1. */
    const zus = await api("einsatz-zusagen", { methode: "POST", token: tMa2, rumpf: { anfrage: "anf-ersatz-1" } });
    expect(zus.status, zus.roh).toBe(200);
    m = await leseMandant(RAUM_GEM, "m-a");
    expect(m.abweichungen["a2|2026-12-14"]).toBe("F");
    expect(m.veroeffentlichung["2026-12"].version).toBe(3);
    expect(m.anfragen.find((x) => x.id === "anf-ersatz-1").status).toBe("genehmigt");
    expect(m.nachrichten.some((n) => n.id === "n-einsatz-anf-ersatz-1" && n.personId === "pl1")).toBe(true);
  });

  it("4. Stempeln: Regeldienst, Ersatzschicht, Split-Shift, Sonntag, Nacht & Split-Shift über Jahreswechsel 2026-12-31 → 2027-01-01", async () => {
    const stempel = async (person, isoUtc, art) => {
      uhrAuf(isoUtc);
      const tok = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "mitarbeiter", person });
      const r = await api("stempeln", { methode: "POST", token: tok, rumpf: { art } });
      expect(r.status, `${person} ${art} @ ${isoUtc}: ${r.roh}`).toBe(200);
      return r;
    };

    /* 4a. Ersatzschicht a2 am 2026-12-14 (06:00–14:00 Berlin = 05:00Z–13:00Z, Pause 30 → 7,5 h). */
    await stempel("a2", "2026-12-14T05:00:00.000Z", "start");
    await stempel("a2", "2026-12-14T13:00:00.000Z", "ende");

    /* 4b. Regelschichten am 2026-12-15: alle 6 MA in e1 (a1..a6) + b1 in e2. */
    for (const pid of ["a1", "a2", "a3", "a4", "a5", "a6", "b1"]) {
      await stempel(pid, "2026-12-15T05:00:00.000Z", "start");
      await stempel(pid, "2026-12-15T13:00:00.000Z", "ende");
    }

    /* 4c. Geteilter Dienst GD am 2026-12-16 für a1: Abschnitt 1 (06:00–10:00), Abschnitt 2 (15:00–19:00) → 8,0 h (Lücke 5 h ungezählt). */
    await stempel("a1", "2026-12-16T05:00:00.000Z", "start");
    await stempel("a1", "2026-12-16T09:00:00.000Z", "ende");
    const gd2Start = await stempel("a1", "2026-12-16T14:00:00.000Z", "start");
    expect(gd2Start.abschnitt).toBe(2);
    const gd2Ende = await stempel("a1", "2026-12-16T18:00:00.000Z", "ende");
    expect(gd2Ende.abschnitt).toBe(2);

    /* 4d. Bereitschaft BD am 2026-12-18 für a5 (18:00–22:00 → 4,0 h roh, Faktor 0,6 → 2,4 h gewertet). */
    await stempel("a5", "2026-12-18T17:00:00.000Z", "start");
    await stempel("a5", "2026-12-18T21:00:00.000Z", "ende");

    /* 4e. Sonntagsdienst F am 2026-12-20 für a1 (06:00–14:00 → 7,5 h Ist, 8,0 h Sonntagszuschlag). */
    await stempel("a1", "2026-12-20T05:00:00.000Z", "start");
    await stempel("a1", "2026-12-20T13:00:00.000Z", "ende");

    /* 4f. Nachtdienst N über Mitternacht & Jahreswechsel 2026-12-31 22:00 → 2027-01-01 06:00 für a2:
           → 7,5 h Ist, 7,0 h Nachtzuschlag (23-06), 6,0 h Feiertagszuschlag (Neujahr 2027-01-01 00-06). */
    const nStart = await stempel("a2", "2026-12-31T21:00:00.000Z", "start");
    expect(nStart.datum).toBe("2026-12-31");
    const nEnde = await stempel("a2", "2027-01-01T05:00:00.000Z", "ende");
    expect(nEnde.datum).toBe("2026-12-31");

    /* 4g. Geteilter Dienst GDN über Mitternacht & Jahreswechsel 2026-12-31 20:00–23:00 + 2027-01-01 01:00–05:00 für a4:
           → 7,0 h Ist (3+4 h), 4,0 h Nachtzuschlag (01-05), 4,0 h Feiertagszuschlag (Neujahr 2027-01-01 01-05). */
    await stempel("a4", "2026-12-31T19:00:00.000Z", "start");
    await stempel("a4", "2026-12-31T22:00:00.000Z", "ende");
    const gdn2Start = await stempel("a4", "2027-01-01T00:00:00.000Z", "start");
    expect(gdn2Start.datum).toBe("2026-12-31");
    expect(gdn2Start.abschnitt).toBe(2);
    const gdn2Ende = await stempel("a4", "2027-01-01T04:00:00.000Z", "ende");
    expect(gdn2Ende.datum).toBe("2026-12-31");
    expect(gdn2Ende.abschnitt).toBe(2);

    const m = await leseMandant(RAUM_GEM, "m-a");
    expect(m.erfassung["a1|2026-12-16"]).toMatchObject({
      start: "06:00", ende: "10:00", bestaetigt: true, zweiterAbschnitt: { start: "15:00", ende: "19:00" },
    });
    expect(m.einstempeln["a2|2026-12-31"]).toMatchObject({ start: "22:00", ende: "06:00", endeDatum: "2027-01-01" });
    expect(m.erfassung["a2|2026-12-31"]).toMatchObject({ start: "22:00", ende: "06:00", bestaetigt: true });
    expect(m.einstempeln["a4|2026-12-31"].abschnitt2).toMatchObject({ start: "01:00", ende: "05:00", endeDatum: "2027-01-01" });
    expect(m.erfassung["a4|2026-12-31"]).toMatchObject({
      start: "20:00", ende: "23:00", bestaetigt: true, zweiterAbschnitt: { start: "01:00", ende: "05:00" },
    });
  });

  it("5. Monatsabschluss 2026-12 & Frozen-Snapshot-Integrität (exakte Zahlen, 409/403 Ist-Sperre, Immunität nach Plan-/Stammdatenmutation)", async () => {
    uhrAuf("2027-01-05T09:00:00.000Z");
    const tLt = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "leitung", person: "lt1", zweifaktor: true });
    const tMa = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "mitarbeiter", person: "a1" });
    const tSv = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "subplaner", person: "sv1" });
    const tBr = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "betriebsrat", person: "br1" });

    /* Unberechtigte Rollen dürfen nicht abschließen. */
    for (const tok of [tMa, tSv, tBr]) {
      const nein = await api("monatsabschluss", { methode: "POST", token: tok, rumpf: { aktion: "abschliessen", monat: "2026-12" } });
      expect(nein.status).toBe(403);
    }

    /* Live-DATEV vor Abschluss zum Paritätsvergleich sichern. */
    const mVorAbschluss = await leseMandant(RAUM_GEM, "m-a");
    const liveDatevVor = fach.datevSaetze(mVorAbschluss, "2026-12");

    /* Leitung schließt 2026-12 ab. */
    const ab = await api("monatsabschluss", {
      methode: "POST",
      token: tLt,
      rumpf: { aktion: "abschliessen", monat: "2026-12", grund: "Lohnlauf Dezember 2026" },
    });
    expect(ab.status, ab.roh).toBe(200);
    expect(ab.eintrag.abgeschlossen).toBe(true);
    expect(ab.eintrag.schema).toBe(FREEZE_SCHEMA);
    freezeDezAbdruck = ab.eintrag.abdruck;
    freezeDezStand = ab.eintrag.stand;

    const m = await leseMandant(RAUM_GEM, "m-a");
    expect(m.istEingefroren["*|2026-12"].v).toBe(FREEZE_SCHEMA);
    expect(m.istEingefroren["*|2026-12"].rv).toBe(RECHEN_STAND);

    /* Exakte Zahlenprüfung im Freeze:
       - Dez 2026 in BY: 23 Mo–Fr-Werktage minus 1 Werktag-Feiertag (25.12. Fr; 26.12. ist Sa) = 22 Werktage × 8 h = 176 h Soll!
       - a1 (Mo–Fr AZV): 14.12. krank (+8 h Gutschrift), 15.12. F (7,5 h), 16.12. GD (8,0 h), 20.12. So-F (7,5 h) → g=23,0 h, gg=8,0 h, ig=31,0 h, z=[0, 8, 0, 0]
       - a2: 14.12. Ersatz-F (7,5 h), 15.12. F (7,5 h), 31.12. Nacht-N (7,5 h) → g=22,5 h, z=[7, 0, 6, 0] (7h Nacht 23-06 + 6h Neujahr-Feiertag 00-06!)
       - a3 (Mo–Fr AZV): 15.12. F (7,5 h), 16.–17.12. Urlaub (+16 h Gutschrift) → g=7,5 h, gg=16,0 h, ig=23,5 h
       - a4: 15.12. F (7,5 h), 31.12. GDN (7,0 h) → g=14,5 h, z=[4, 0, 4, 0] (4h Nacht 01-05 + 4h Neujahr-Feiertag 01-05!)
       - a5: 15.12. F (7,5 h), 18.12. BD (2,4 h gewertet, 4,0 h roh) → g=9,9 h, br=[4, 0] */
    expect(m.istEingefroren["a1|2026-12"]).toMatchObject({ s: 176, g: 23, gg: 8, ig: 31, z: [0, 8, 0, 0] });
    expect(m.istEingefroren["a2|2026-12"]).toMatchObject({ s: 176, g: 22.5, ig: 22.5, z: [7, 0, 6, 0] });
    expect(m.istEingefroren["a3|2026-12"]).toMatchObject({ s: 176, g: 7.5, gg: 16, ig: 23.5 });
    expect(m.istEingefroren["a4|2026-12"]).toMatchObject({ s: 176, g: 14.5, ig: 14.5, z: [4, 0, 4, 0] });
    expect(m.istEingefroren["a5|2026-12"]).toMatchObject({ s: 176, g: 9.9, ig: 9.9, br: [4, 0] });
    dezKontoA1 = m.istEingefroren["a1|2026-12"].k;
    expect(dezKontoA1).toBe(-145); // 31 - 176 = -145,0 h (inkl. 8 h bezahlte Krankheitsgutschrift)

    /* Live-DATEV vor Abschluss === Freeze-DATEV nach Abschluss (100 % Parität). */
    const freezeDatev = datevAusFreeze(m, "2026-12");
    expect(datevZeilenAbdruck(freezeDatev)).toBe(datevZeilenAbdruck(liveDatevVor));
    dezDatevSnapshot = freezeDatev;
    dezDatevZeilenHash = datevZeilenAbdruck(freezeDatev);

    /* Sperre 1: Offline-Stempel in den abgeschlossenen Monat → 409 MONAT_ABGESCHLOSSEN. */
    const off = await api("stempeln", {
      methode: "POST",
      token: tMa,
      rumpf: {
        art: "start",
        offline: true,
        clientEventId: "11111111-1111-4111-8111-111111111111",
        erfasstAm: "2026-12-28T05:00:00.000Z",
        gesendetAm: "2027-01-05T09:00:00.000Z",
      },
    });
    expect(off.status).toBe(409);
    expect(off.code).toBe("MONAT_ABGESCHLOSSEN");

    /* Sperre 2: PUT auf gestempelte Ist-Zeit → 403 STEMPEL_UNVERAENDERLICH; PUT auf ungestempelten Tag im abgeschlossenen Monat → 403 MONAT_ABGESCHLOSSEN. */
    const getLt = await api("bestand", { methode: "GET", token: tLt });
    const mutStempelIst = structuredClone(getLt.bestand);
    mutStempelIst.mandanten[0].erfassung["a1|2026-12-15"] = { start: "06:00", ende: "18:00", bestaetigt: true, grund: "Manipuliert" };
    const putStempelIst = await api("bestand", { methode: "PUT", token: tLt, rumpf: { bestand: mutStempelIst, etag: getLt.etag } });
    expect(putStempelIst.status).toBe(403);
    expect(putStempelIst.code).toBe("STEMPEL_UNVERAENDERLICH");

    const mutIst = structuredClone(getLt.bestand);
    mutIst.mandanten[0].erfassung["a1|2026-12-19"] = { start: "06:00", ende: "14:00", bestaetigt: true, grund: "Nachtrag" };
    const putIst = await api("bestand", { methode: "PUT", token: tLt, rumpf: { bestand: mutIst, etag: getLt.etag } });
    expect(putIst.status).toBe(403);
    expect(putIst.code).toBe("MONAT_ABGESCHLOSSEN");

    /* Immunität: Nachträgliche Dienstart- & Namensänderung nach Monatsabschluss verändert den Freeze NICHT! */
    const mutStamm = structuredClone(getLt.bestand);
    mutStamm.mandanten[0].dienstarten.find((d) => d.id === "N").pause = 90;
    mutStamm.mandanten[0].personen.find((p) => p.id === "a1").nachname = "NachnameGeaendert";
    const putStamm = await api("bestand", { methode: "PUT", token: tLt, rumpf: { bestand: mutStamm, etag: getLt.etag } });
    expect(putStamm.status, putStamm.roh).toBe(200);

    const mNachMut = await leseMandant(RAUM_GEM, "m-a");
    expect(datevZeilenAbdruck(datevAusFreeze(mNachMut, "2026-12"))).toBe(dezDatevZeilenHash);
    expect(datevZeilenAbdruck(fach.datevSaetze(mNachMut, "2026-12"))).toBe(dezDatevZeilenHash);
    expect(mNachMut.istEingefroren["a1|2026-12"].nm[1]).toBe("Nacha1");
    /* Dienstart N für spätere Tests sauber auf pause 30 zurücksetzen. */
    const getReset = await api("bestand", { methode: "GET", token: tLt });
    const resetStamm = structuredClone(getReset.bestand);
    resetStamm.mandanten[0].dienstarten.find((d) => d.id === "N").pause = 30;
    resetStamm.mandanten[0].personen.find((p) => p.id === "a1").nachname = "Nacha1";
    await api("bestand", { methode: "PUT", token: tLt, rumpf: { bestand: resetStamm, etag: getReset.etag } });
  });

  it("6. Lohnvorbereitung & DATEV/CSV-Export (4 Layouts, Formel-Injection-Schutz, exakte Summen, Hash-gebundene Lohnexport-Bestätigung)", async () => {
    uhrAuf("2027-01-05T10:00:00.000Z");
    const tLt = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "leitung", person: "lt1", zweifaktor: true });

    /* 6a. Eigene Lohnarten & Zuschlagsbasis für künftige Monate setzen (ändert abgeschlossenen 2026-12 nicht). */
    const customLa = Object.fromEntries(Object.entries(LOHNARTEN_STD).map(([k, v]) => [k, {
      nr: v.nr,
      text: k === "nacht" ? "=HYPERLINK(\"http://bad.invalid\")" : v.text,
      quelle: "Lohnbüro Schlüssel 2027",
    }]));
    const laRes = await api("lohnarten", { methode: "POST", token: tLt, rumpf: { lohnarten: customLa } });
    expect(laRes.status, laRes.roh).toBe(200);
    const zbRes = await api("zuschlagsbasis", {
      methode: "POST",
      token: tLt,
      rumpf: { zuschlagsbasis: { nacht: { basis: "arbeitszeit" } } },
    });
    expect(zbRes.status, zbRes.roh).toBe(200);

    const m = await leseMandant(RAUM_GEM, "m-a");
    /* Eingefrorener 2026-12 bleibt völlig unberührt von den neuen 2027-Lohneinstellungen. */
    expect(datevZeilenAbdruck(datevAusFreeze(m, "2026-12"))).toBe(dezDatevZeilenHash);

    /* 6b. DATEV/CSV-Export in allen 4 Layouts + Formel-Injection-Schutz + exakte Summen. */
    const sollSumme = Math.round(dezDatevSnapshot.reduce((a, z) => a + z.stunden, 0) * 100) / 100;
    expect(sollSumme).toBe(33); // a1: 8 (So) + a2: 7 (Nacht) + 6 (FT) + a4: 4 (Nacht) + 4 (FT) + a5: 4 (BD) = 33,00 h

    for (const layoutId of ["standard", "ansi", "punkt", "breit"]) {
      const datei = lohnLayouts.lohnLayoutDatei(m, "2026-12", layoutId);
      expect(datei.zeilen).toBe(dezDatevSnapshot.length);
      const zeilen = datei.text.replace(/^\uFEFF/, "").split("\r\n");
      expect(zeilen.length).toBeGreaterThan(1);

      /* Keine Zeile darf ein ungeschütztes Formelzeichen (=, +, -, @) am Spaltenanfang tragen. */
      for (const z of zeilen.slice(1)) {
        const spalten = z.split(";");
        for (const sp of spalten) {
          const roh = sp.replace(/^"(.*)"$/, "$1");
          expect(roh, `Layout ${layoutId}: Formel-Injection in Zelle ${sp}`).not.toMatch(/^[=+@]/);
        }
      }

      /* Exakte Stundensummen aus CSV zurückrechnen. */
      let csvSumme = 0;
      if (layoutId !== "breit") {
        for (const z of zeilen.slice(1)) {
          const stdText = z.split(";")[5].replace(",", ".");
          csvSumme += Number(stdText);
        }
      } else {
        for (const z of zeilen.slice(1)) {
          const sp = z.split(";");
          for (let i = 5; i < sp.length - 1; i++) {
            if (sp[i]) csvSumme += Number(sp[i].replace(",", "."));
          }
        }
      }
      expect(Math.round(csvSumme * 100) / 100, `Layout ${layoutId}`).toBe(sollSumme);
    }

    /* Explizite Formel-Injection-Sonden inkl. Person a6 (=CMD, +SUM, @1016) & alle gefährlichen Präfixe. */
    for (const angriff of ["=CMD|' /C calc'!A0", "+SUM(A1:A2)", "-1+1", "@SUM(1+1)", "\t=1+1", "\r=1+1", "  =HYPERLINK(1)"]) {
      const geschuetzt = csvText(angriff);
      expect(geschuetzt.replace(/^"/, "").startsWith("'"), `csvText(${JSON.stringify(angriff)})`).toBe(true);
    }
    /* Person a6 über sonntags-Zuschlag in einem synthetischen Satz in CSV prüfen. */
    const mMitA6 = structuredClone(m);
    mMitA6.istEingefroren["a6|2026-12"].z = [0, 4, 0, 0];
    const csvA6 = fach.datevCSV(mMitA6, "2026-12");
    expect(csvA6).toContain("'@1016");
    expect(csvA6).toContain("'=CMD|' /C calc'!A0");
    expect(csvA6).toContain("\"'+" + "SUM(1,2)\"");

    /* 6c. Lohnexport bestätigen: falscher Zeilen-Hash → 409; korrekter Stand → 200; einfaches Wiederöffnen danach → 409 KORREKTUR_ERFORDERLICH. */
    const falschHash = await api("monatsabschluss", {
      methode: "POST",
      token: tLt,
      rumpf: {
        aktion: "lohnexport",
        monat: "2026-12",
        abdruck: freezeDezAbdruck,
        stand: freezeDezStand,
        revision: 1,
        zeilen: "00000000000000000000000000000000",
      },
    });
    expect(falschHash.status).toBe(409);
    expect(falschHash.code).toBe("EXPORTSTAND_ABWEICHEND");

    const expOk = await api("monatsabschluss", {
      methode: "POST",
      token: tLt,
      rumpf: {
        aktion: "lohnexport",
        monat: "2026-12",
        abdruck: freezeDezAbdruck,
        stand: freezeDezStand,
        revision: 1,
        zeilen: dezDatevZeilenHash,
      },
    });
    expect(expOk.status, expOk.roh).toBe(200);

    const wo = await api("monatsabschluss", {
      methode: "POST",
      token: tLt,
      rumpf: { aktion: "wiederoeffnen", monat: "2026-12", grund: "Versuch nach bestätigtem Lohnexport" },
    });
    expect(wo.status).toBe(409);
    expect(wo.code).toBe("KORREKTUR_ERFORDERLICH");
  });

  it("7. Überstunden-/Stundenkonto-Übertrag 2026 → 2027 & Urlaubsübertrag 2026 → 2027", async () => {
    /* 7a. Urlaubsfristen einrichten, 2026 aufteilen und Jahresstand 2026 → 2027 festhalten. */
    uhrAuf("2027-01-05T11:00:00.000Z");
    const tLt = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "leitung", person: "lt1", zweifaktor: true });
    const tPl = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "planer", person: "pl1" });

    const uEinst = await api("urlaubskonto", {
      methode: "POST",
      token: tLt,
      rumpf: { aktion: "einstellung", einstellung: { ab: 2026 } },
    });
    expect(uEinst.status, uEinst.roh).toBe(200);

    const uAuft = await api("urlaubskonto", {
      methode: "POST",
      token: tLt,
      rumpf: { aktion: "ereignis", personId: "a3", ereignis: { typ: "aufteilung", jahr: 2026, tage: { mindest: 20, tarif: 10 } } },
    });
    expect(uAuft.status, uAuft.roh).toBe(200);

    /* Jahreswechsel 2026 → 2027 festhalten (a3 hatte 30 Tage Anspruch − 2 Tage Urlaub 16.–17.12.2026 = 28 Tage Rest). */
    const uJw = await api("urlaubskonto", { methode: "POST", token: tPl, rumpf: { aktion: "jahreswechsel", jahr: 2026 } });
    expect(uJw.status, uJw.roh).toBe(200);
    /* Idempotenz: zweiter Aufruf legt keine doppelten Jahresstände an. */
    const uJw2 = await api("urlaubskonto", { methode: "POST", token: tPl, rumpf: { aktion: "jahreswechsel", jahr: 2026 } });
    expect(uJw2.status).toBe(200);
    expect(uJw2.ereignisse).toHaveLength(0);

    const mUrlaub = await leseMandant(RAUM_GEM, "m-a");
    const a3Konto = mUrlaub.urlaubskonten.a3.ereignisse;
    const jwA3 = a3Konto.find((e) => e.typ === "jahresstand" && e.jahr === 2026);
    expect(jwA3).toBeTruthy();
    expect(jwA3.rest).toBe(28);

    /* Übertrag in 2027 ohne Arbeitgeber-Hinweis: 28 Rest 2026 + 30 Anspruch 2027 = 58 Tage (kein stilles Verfallen, keine Doppelgutschrift). */
    const frist2027 = urlaubsfristenRechnen({
      einstellung: einstellungVon(mUrlaub),
      stichtag: "2027-01-15",
      bisJahr: 2027,
      ansprueche: { 2026: 30, 2027: 30 },
      verbrauch: [{ datum: "2026-12-16", tage: 1 }, { datum: "2026-12-17", tage: 1 }],
      eintritt: "2025-01-01",
      ereignisse: a3Konto,
    });
    expect(frist2027.rest).toBe(58);
    expect(frist2027.jahre[2026].rest).toBe(28);
    expect(frist2027.jahre[2027].uebertrag).toBe(28);
    expect(frist2027.jahre[2027].anspruch).toBe(30);
    expect(frist2027.jahre[2027].rest).toBe(58);

    /* 7b. Stundenkonto-Übertrag 2026 → 2027: zwei Dienste in 2027-01 stempeln & 2027-01 am 2027-02-02 abschließen. */
    for (const tag of ["2027-01-04", "2027-01-05"]) {
      uhrAuf(`${tag}T05:00:00.000Z`);
      const tA1 = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "mitarbeiter", person: "a1" });
      expect((await api("stempeln", { methode: "POST", token: tA1, rumpf: { art: "start" } })).status).toBe(200);
      uhrAuf(`${tag}T13:00:00.000Z`);
      const tA1e = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "mitarbeiter", person: "a1" });
      expect((await api("stempeln", { methode: "POST", token: tA1e, rumpf: { art: "ende" } })).status).toBe(200);
    }

    uhrAuf("2027-02-02T09:00:00.000Z");
    const tLtFeb = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "leitung", person: "lt1", zweifaktor: true });
    const abJan = await api("monatsabschluss", {
      methode: "POST",
      token: tLtFeb,
      rumpf: { aktion: "abschliessen", monat: "2027-01", grund: "Lohnlauf Januar 2027" },
    });
    expect(abJan.status, abJan.roh).toBe(200);

    const mJan = await leseMandant(RAUM_GEM, "m-a");
    const fJanA1 = mJan.istEingefroren["a1|2027-01"];
    expect(fJanA1.ue).toBe(dezKontoA1); // Exakter Übertrag aus 2026-12 Endsaldo (-153)
    expect(fJanA1.uj).toMatchObject({ v: dezKontoA1, n: 0, r: "voll" });
    expect(fJanA1.g).toBe(15); // 2 × 7,5 h
    /* Jan 2027 in BY: 21 Mo–Fr-Werktage minus 2 Feiertage (01.01. Fr Neujahr, 06.01. Mi Heilige Drei Könige) = 19 × 8 = 152 h Soll! */
    expect(fJanA1.s).toBe(152);
    expect(fJanA1.k).toBe(Math.round((dezKontoA1 + (15 - 152)) * 10) / 10); // -290,0
    expect(mJan.istEingefroren["*|2027-01"].vs["2026-12"]).toBe(freezeDezStand);

    /* Begrenzte Übertragsregel (grenzen +20/-10) exakt ohne Rundungsdrift. */
    expect(regelAnwenden(35.35, { art: "grenzen", plus: 20, minus: 10 })).toEqual({ anfang: 20, nichtUebertragen: 15.4 });
    expect(regelAnwenden(-25.2, { art: "grenzen", plus: 20, minus: 10 })).toEqual({ anfang: -10, nichtUebertragen: -15.2 });
  });

  it("8. BR-Auswertung (GET /api/br-auswertung): 0 PII, 0 rohe Personen-IDs, k-Anonymität <5 & Zweitsperre, Mandantentrennung", async () => {
    /* Am 2027-01-20 ist 2026-12-31 + RUECKBLICK_TAGE (14) verstrichen → Ist für 2026-12 freigegeben. */
    uhrAuf("2027-01-20T09:00:00.000Z");
    auswertungenVergessen();

    const tLt = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "leitung", person: "lt1", zweifaktor: true });
    const tSv = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "subplaner", person: "sv1" });
    const tMa = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "mitarbeiter", person: "a1" });
    const tBrA = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "betriebsrat", person: "br1" });
    const tBrB = await sitzung({ raum: RAUM_GEM, mandantId: "m-b", betrieb: 1, rolle: "betriebsrat", person: "br1" });

    /* Nicht-BR-Rollen erhalten hart 403. */
    for (const tok of [tLt, tSv, tMa]) {
      expect((await api("br-auswertung", { methode: "GET", token: tok })).status).toBe(403);
    }

    const holeBr = async (tok) => {
      let letzter = null;
      for (let i = 0; i < 60; i++) {
        const r = await api("br-auswertung", { methode: "GET", token: tok });
        letzter = r;
        if (r.status === 200 && r.json.status === "fertig") return r;
        await new Promise((res) => setTimeout(res, 25)); // zeit-ok: kurze echte Wartezeit für asynchronen Platten-Freeze der BR-Auswertung
      }
      throw new Error(`BR-Auswertung wurde nicht fertig: ${letzter && letzter.status} ${letzter && letzter.roh}`);
    };

    const brA = await holeBr(tBrA);
    const brB = await holeBr(tBrB);
    expect(brA.auswertung.mindestgruppe).toBe(5);

    const dezE1 = brA.auswertung.zeilen.find((z) => z.monat === "2026-12" && z.einheitId === "e1");
    const dezE2 = brA.auswertung.zeilen.find((z) => z.monat === "2026-12" && z.einheitId === "e2");
    const dezGes = brA.auswertung.zeilen.find((z) => z.monat === "2026-12" && z.einheitId === null);

    /* Einheit e1: 6 Personen ≥ k=5 → echte ArbZG-Aggregate aus dem Freeze (23 + 22,5 + 7,5 + 14,5 + 11,5 + 7,5 = 86,5 h, 12 Dienste). */
    expect(dezE1).toBeTruthy();
    expect(dezE1.gesperrt).toBe(false);
    expect(dezE1.personen).toBe(6);
    expect(dezE1.istStunden).toBe(86.5);
    expect(dezE1.istErfasst).toBe(12);

    /* Einheit e2: < 5 Personen → k-Anonymität gesperrt (<5), und Gesamtzeile durch Zweitsperre ebenfalls gesperrt! */
    expect(dezE2).toMatchObject({ gesperrt: true, personen: "<5" });
    expect(dezE2.istStunden).toBeUndefined();
    expect(dezGes).toMatchObject({ gesperrt: true, personen: "<5" });

    /* 0 PII, 0 rohe Personen-IDs, 0 Cross-Tenant-Bleed in GET /api/br-auswertung. */
    const mA = await leseMandant(RAUM_GEM, "m-a");
    const texteBrA = alleWerte(brA.auswertung);
    const verboten = [
      MERK_A, MERK_B, MERK_B2,
      ...mA.personen.flatMap((p) => [p.id, p.vorname, p.nachname, p.personalnummer, p.email, p.iban, p.notiz].filter(Boolean)),
    ];
    for (const v of verboten) {
      expect(texteBrA.some((t) => t === v || (v.length >= 4 && t.includes(v))), `PII/ID-Leck in BR-Auswertung: ${v}`).toBe(false);
    }

    /* BR von m-b bekommt eigene Zahlen (5 Personen in eb1 = 37,5 h), 0 Bleed von m-a. */
    const dezEb1 = brB.auswertung.zeilen.find((z) => z.monat === "2026-12" && z.einheitId === "eb1");
    expect(dezEb1).toMatchObject({ gesperrt: false, personen: 5, istStunden: 37.5, istErfasst: 5 });
    expect(brB.roh).not.toContain(MERK_A);
    expect(brB.roh).not.toContain("e1"); // kollision-ok: fester Testwert ohne Zufalls-ID

    /* BR GET /api/bestand: keine Ist-Daten, keine Krankmeldungen, keine Urlaubskonten, kein Schreibrecht. */
    const brBestand = await api("bestand", { methode: "GET", token: tBrA });
    expect(brBestand.status).toBe(200);
    const mBr = brBestand.bestand.mandanten[0];
    expect(mBr.erfassung).toEqual({});
    expect(mBr.einstempeln).toEqual({});
    expect(mBr.istEingefroren || {}).toEqual({});
    expect(mBr.krankmeldungen || []).toEqual([]);
    expect(mBr.urlaubskonten || {}).toEqual({});
    const brMut = structuredClone(brBestand.bestand);
    brMut.mandanten[0].abweichungen["a1|2027-01-12"] = "F";
    expect((await api("bestand", { methode: "PUT", token: tBrA, rumpf: { bestand: brMut, etag: brBestand.etag } })).status).toBe(403);
  });

  it("9. SV-Bereichsgrenze (e1 erlaubt, e2 strikt verborgen & 403 auf Schreibwege)", async () => {
    uhrAuf("2027-01-20T10:00:00.000Z");
    const tSv = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "subplaner", person: "sv1" });
    const svGet = await api("bestand", { methode: "GET", token: tSv });
    expect(svGet.status).toBe(200);
    const mSv = svGet.bestand.mandanten[0];

    /* Sicht: e1 sichtbar, e2 (b1, b2) vollständig aus Ist/Stempel/Freeze/Krankmeldungen herausgefiltert. */
    expect(mSv.sichtIstDaten.umfang).toBe("personen");
    expect(mSv.sichtIstDaten.personen).toContain("a1");
    expect(mSv.sichtIstDaten.personen).not.toContain("b1"); // kollision-ok: Array von festen Personen-IDs
    expect(mSv.sichtIstDaten.personen).not.toContain("b2"); // kollision-ok: Array von festen Personen-IDs
    expect(Object.keys(mSv.erfassung).some((k) => k.startsWith("b1|") || k.startsWith("b2|"))).toBe(false);
    expect(Object.keys(mSv.einstempeln).some((k) => k.startsWith("b1|") || k.startsWith("b2|"))).toBe(false);
    expect(Object.keys(mSv.istEingefroren || {}).some((k) => k.startsWith("b1|") || k.startsWith("b2|"))).toBe(false);
    expect(Object.keys(mSv.erfassung)).toContain("a1|2026-12-15");

    /* Schreibsperre für e2 im offenen versionierten Monat 2027-02: plan-entwurf, krankmeldung, PUT alle 403; eigener Bereich e1 erlaubt (200). */
    const svEntwFremd = await api("plan-entwurf", {
      methode: "POST",
      token: tSv,
      rumpf: { ym: "2027-02", basisVersion: 1, marke: null, zellen: [{ person: "b1", tag: "2027-02-15", wert: "F" }] },
    });
    expect(svEntwFremd.status, svEntwFremd.roh).toBe(403);
    expect(svEntwFremd.code).toBe("keine-berechtigung");

    const svEntwEigen = await api("plan-entwurf", {
      methode: "POST",
      token: tSv,
      rumpf: { ym: "2027-02", basisVersion: 1, marke: null, zellen: [{ person: "a1", tag: "2027-02-15", wert: "F" }] },
    });
    expect(svEntwEigen.status, svEntwEigen.roh).toBe(200);

    const svKm = await api("krankmeldung", {
      methode: "POST",
      token: tSv,
      rumpf: { aktion: "melden", personId: "b1", von: "2027-01-25", bis: "2027-01-25" },
    });
    expect(svKm.status).toBe(403);

    const svPutPayload = structuredClone(svGet.bestand);
    svPutPayload.mandanten[0].abwesenheiten.push({ id: "abw-fremd-sv", personId: "b1", art: "urlaub", von: "2027-02-10", bis: "2027-02-10" });
    const svPut = await api("bestand", { methode: "PUT", token: tSv, rumpf: { bestand: svPutPayload, etag: svGet.etag } });
    expect(svPut.status, svPut.roh).toBe(403);
  });

  it("10. MA-Eigenbereich (nur eigene Ist-/Stempel-/Freeze-/Urlaubs-/Nachrichtendaten, 0 fremde Sensitivdaten, Schreibschutz)", async () => {
    uhrAuf("2027-01-20T10:30:00.000Z");
    const tMa1 = await sitzung({ raum: RAUM_GEM, mandantId: "m-a", betrieb: 0, rolle: "mitarbeiter", person: "a1" });
    const maGet = await api("bestand", { methode: "GET", token: tMa1 });
    expect(maGet.status).toBe(200);
    const mMa = maGet.bestand.mandanten[0];

    expect(mMa.sichtIstDaten).toEqual({ umfang: "eigene", person: "a1" });
    /* Nur eigene Schlüssel in erfassung, einstempeln, istEingefroren (außer *| Verzeichnis ohne la), urlaubskonten, nachrichten. */
    for (const feld of ["erfassung", "einstempeln"]) {
      const fremd = Object.keys(mMa[feld] || {}).filter((k) => !k.startsWith("a1|"));
      expect(fremd, `Fremde Schlüssel in MA.${feld}`).toEqual([]);
    }
    const fremdFreeze = Object.keys(mMa.istEingefroren || {}).filter((k) => !k.startsWith("a1|") && !k.startsWith("*|"));
    expect(fremdFreeze).toEqual([]);
    expect(mMa.istEingefroren["*|2026-12"].la).toBeUndefined();
    expect(mMa.lohnarten).toBeUndefined();
    expect(Object.keys(mMa.urlaubskonten || {}).filter((k) => k !== "a1")).toEqual([]);
    expect((mMa.nachrichten || []).every((n) => String(n.personId) === "a1")).toBe(true);
    expect(mMa.bestaetigungen || []).toEqual([]);

    /* Fremde Personen-Sensitivfelder (IBAN, Personalnummer, Notiz) vollständig entfernt. */
    const a2Sicht = mMa.personen.find((p) => p.id === "a2");
    expect(a2Sicht.iban).toBeUndefined();
    expect(a2Sicht.personalnummer).toBeUndefined();
    expect(a2Sicht.notiz).toBeUndefined();

    /* MA kann keine fremden Schichten mutieren und keine Führungs-/BR-Endpunkte aufrufen. */
    const a2Vorher = (await leseMandant(RAUM_GEM, "m-a")).abweichungen["a2|2026-12-15"];
    const maPut = structuredClone(maGet.bestand);
    maPut.mandanten[0].abweichungen["a2|2026-12-15"] = "-";
    await api("bestand", { methode: "PUT", token: tMa1, rumpf: { bestand: maPut, etag: maGet.etag } });
    expect((await leseMandant(RAUM_GEM, "m-a")).abweichungen["a2|2026-12-15"]).toBe(a2Vorher);

    expect((await api("plan-entwurf", { methode: "POST", token: tMa1, rumpf: { ym: "2027-01", basisVersion: 2, marke: null, zellen: [{ person: "a1", tag: "2027-01-25", wert: "F" }] } })).status).toBe(403);
    expect((await api("plan-veroeffentlichen", { methode: "POST", token: tMa1, rumpf: { ym: "2027-01", basisVersion: 2, entwurf: null, bestaetigt: false } })).status).toBe(403);
    expect((await api("krankmeldung", { methode: "POST", token: tMa1, rumpf: { aktion: "melden", personId: "a2", von: "2027-01-25", bis: "2027-01-25" } })).status).toBe(403);
    expect((await api("lohnarten", { methode: "POST", token: tMa1, rumpf: { lohnarten: {} } })).status).toBe(403);
  });

  it("11. Rundung & NaN/Infinity Fail-Closed (Regression für summeAusTagen, datevAusFreeze, datevSaetze, lohnLayoutDatei)", () => {
    /* 11a. Korrupte Pause (NaN/-5) auf einer Bereitschafts-Dienstart darf gültige Tage NICHT mit NaN vergiften. */
    const mDefekt = {
      id: "m-nan",
      name: "Fail-Closed Test",
      bundesland: "BY",
      einheiten: [{ id: "e1", name: "E1" }],
      dienstarten: [
        { id: "BD_OK", name: "BD Ok", start: "18:00", ende: "22:00", pause: 0, form: "bereitschaft", faktor: 0.6 },
        { id: "BD_BAD", name: "BD Defekt", start: "18:00", ende: "22:00", pause: -5, form: "bereitschaft", faktor: 0.6 },
      ],
      einstellungen: { nachtVon: "23:00", nachtBis: "06:00", ruhezeit: 11, kontobeginn: "2026-12-01" },
      zuschlaege: [],
      personen: [mkPerson("p1", "mitarbeiter", "e1", 1, { imSchichtdienst: false })],
      abweichungen: { "p1|2026-12-10": "BD_OK", "p1|2026-12-11": "BD_BAD" },
      erfassung: {},
      einstempeln: {},
      abwesenheiten: [],
      monatsabschluss: {},
    };

    const freeze = istEinfrieren(mDefekt, "2026-12");
    expect(freeze["p1|2026-12"].g).toBe(2.4);
    expect(freeze["p1|2026-12"].br).toEqual([4, 0]);
    expect(Number.isFinite(freeze["p1|2026-12"].br[0])).toBe(true);

    const offenZeilen = fach.datevSaetze(mDefekt, "2026-12");
    expect(offenZeilen).toEqual([
      expect.objectContaining({ personalnummer: "1001", lohnart: "1500", stunden: 4 }),
    ]);

    /* 11b. Nicht-endliche Werte (NaN, Infinity, -Infinity) im Freeze gelangen niemals in DATEV-Zeilen oder CSV-Ausgaben. */
    const mInf = {
      ...mDefekt,
      monatsabschluss: { "2026-12": { abgeschlossen: true, schema: 3, abdruck: "a".repeat(32), stand: 1 } },
      istEingefroren: {
        "*|2026-12": {
          v: 3,
          da: {},
          la: LOHNARTEN_STD,
          zs: [],
          rv: RECHEN_STAND,
        },
        "p1|2026-12": {
          s: 176,
          z: [Infinity, NaN, -Infinity, 2.345],
          br: [NaN, Infinity],
          nn: 0,
          i: 1,
          u: "e1",
          g: 10,
          gg: 0,
          ig: 10,
          k: Infinity,
          nm: ["1001", "Nachp1", "Vorp1"],
        },
      },
    };
    const safeFreeze = datevAusFreeze(mInf, "2026-12");
    expect(safeFreeze).toHaveLength(1);
    expect(safeFreeze[0]).toMatchObject({ lohnart: "1430", stunden: 2.35 });
    for (const layoutId of ["standard", "ansi", "punkt", "breit"]) {
      const out = lohnLayouts.lohnLayoutDatei(mInf, "2026-12", layoutId);
      expect(out.text).not.toMatch(/NaN|Infinity/i);
    }

    /* 11c. gewertet() fail-closed für nicht-endliche Werte. */
    expect(gewertet({ form: "bereitschaft", faktor: 0.6 }, NaN)).toBe(0);
    expect(gewertet({ form: "bereitschaft", faktor: 0.6 }, Infinity)).toBe(0);
    expect(gewertet({ form: "bereitschaft", faktor: 0.6 }, 4)).toBe(2.4);
  });
});
