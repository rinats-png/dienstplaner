/* ==========================================================================
   B-07: FN:S5-Protokoll & E22-VLOHN-CPLUS / D-18 Opt C+
   Rein technische Verhaltensprüfungen (ohne echte Bank-/Lohndaten, ohne
   Erfindungen; feste Uhr, isolierte Wegwerfablage):
     1. FN:S5 segmentweiser Abschluss / ohne Sperre + Audit-Protokoll-Hygiene
     2. Fail-closed bei fehlender, entzogener oder umgangener Freigabe
        (inkl. Personalnummern-Normalisierung / frühere Nummern / Zweitidentität,
        Altbestand lohnexportiert: true, beschädigtes Widerrufbuch trotz gültiger Generation)
     3. GPS- und Offline-Grenzen (geoUrteil, stempelEreignis, offlineVerspaetet)
     4. Keine erfundenen DATEV-/Tarifvorgaben und keine Bank-/Entgeltfelder
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { abschlussSegmentweiseAn, abschlussOhneSperreAn } from "../server/lib/schalter.mjs";
import { jahrBisMonat, abschlussAuswahl, abschlussTeile, ABSCHLUSS_SEGMENT_AKTIONEN } from "../server/lib/abschluss-segmentweise.mjs";
import {
  abschlussSperre,
  abschliessen,
  wiederoeffnen,
  lohnexportFreigeben,
  lohnexportBestaetigen,
  korrekturBeginnen,
  korrekturFreigeben,
  datevZeilenAbdruck,
  exportZeilenFuer,
  istAbdruck,
  lohnexportVergleich,
  LOHNEXPORT_BEREITS_BESTAETIGT,
  KORREKTUR_ERFORDERLICH,
  KORREKTUR_BASIS_ABWEICHEND,
  ZWEITE_FREIGABE_FEHLT,
  ZWEITE_FREIGABE_SELBST,
  AUSNAHME_NUR_GESETZLICH,
  AUSNAHME_EIGENE_ZEILEN,
} from "../server/lib/monatsabschluss.mjs";
import { freezeStatus } from "../server/lib/isteinfrieren.mjs";
import { ablageSchluessel } from "../server/lib/codes.mjs";
import { selbeIdentitaet, betreiberFreigabeRumpf } from "../server/lib/lohnfreigabe-vergabe.mjs";
import { widerrufeSetzen, imBuch } from "../server/lib/lohnfreigabe-person.mjs";
import { vierAugenAendern, standardWiederherstellen, quittungAusstellen } from "../server/lib/lohn-standard.mjs";
import { STARTWERT_TEXT, lohnartenFehler, lohnartenSetzen, mehrarbeitFormDunkel } from "../server/lib/lohnarten.mjs";
import { zuschlagsbasisFehler } from "../server/lib/zuschlagsbasis.mjs";
import { klaerungsbericht, berichtPasst, GENEHMIGT_DURCH_ZEITABLAUF } from "../server/lib/klaerungsbericht.mjs";
import { geoUrteil, INNERHALB, AUSSERHALB, NICHT_BEWERTBAR } from "../server/lib/geo.mjs";
import { stempelEreignis, offlineVerspaetet, UHR_TOLERANZ_MS, OFFLINE_MAX_ALTER_MS, OFFLINE_SOFORT_MS } from "../server/lib/zeiterfassung.mjs";
import { lohnLayoutDatei, lohnDateiPruefung } from "../src/lib/lohn-layouts.js";

const WIRT = "127.0.0.1:3000";
const ORIGIN = `http://${WIRT}`;
const PFEFFER = "pfeffer-b07-s5-vlohn-0123456789abcdef";
const T0 = Date.UTC(2026, 10, 15, 9, 0, 0); // 2026-11-15T09:00:00Z
const JETZT = new Date("2026-11-15T09:00:00.000Z");
const HEUTE = "2026-11-15";

let wurzel;
let zustand;
let store;
let datenHandler;
let B;
let S;
let LZ;
let SCHUTZ;
let CODES;
let nr = 0;

const ip = () => { nr += 1; return `10.97.${Math.floor(nr / 250) % 250}.${(nr % 250) + 1}`; };

async function mitEnv(werte, fn) {
  const alt = new Map();
  for (const [k, v] of Object.entries(werte)) {
    alt.set(k, Object.prototype.hasOwnProperty.call(process.env, k) ? process.env[k] : undefined);
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try { return await fn(); }
  finally {
    for (const [k, v] of alt.entries()) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

async function mitEigenemZustand(fn) {
  const dir = await mkdtemp(path.join(tmpdir(), "centric-b07-wb-"));
  const alt = process.env.CENTRIC_ZUSTAND;
  process.env.CENTRIC_ZUSTAND = dir;
  LZ.widerrufbuchVergessen();
  widerrufeSetzen(null, null);
  try { return await fn(dir); }
  finally {
    LZ.widerrufbuchVergessen();
    widerrufeSetzen(null, null);
    if (alt === undefined) delete process.env.CENTRIC_ZUSTAND;
    else process.env.CENTRIC_ZUSTAND = alt;
    await rm(dir, { recursive: true, force: true });
  }
}

function istFreezeFuerMonat(mandant, monat) {
  return Object.fromEntries(
    Object.entries(mandant.istEingefroren || {}).filter(([k]) => k.endsWith(`|${monat}`)),
  );
}

async function http(pfad, { method = "GET", body, token } = {}) {
  const headers = { host: WIRT, origin: ORIGIN, "x-forwarded-for": ip() };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const req = new Request(`${ORIGIN}${pfad}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const res = await datenHandler(req, {});
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, text, json };
}

function basisMandant(id = "m1", extra = {}) {
  return {
    id,
    name: `Haus ${id}`,
    branche: "pflege",
    bundesland: "BE",
    status: "aktiv",
    einheiten: [{ id: "e1", name: "Station 1", versatzTage: 0, standortId: "s1" }],
    standorte: [{ id: "s1", name: "Zentrale", bundesland: "BE", lat: 52.52, lon: 13.405, radius: 200 }],
    einsatzorte: [
      { id: "eo1", name: "Objekt Nord", lat: 52.53, lon: 13.41, radius: 100, aktiv: true },
      { id: "eo2", name: "Objekt Inaktiv", lat: 52.53, lon: 13.41, radius: 100, aktiv: false },
    ],
    dienstarten: [
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, form: "regel", ortModus: "standort" },
      { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, form: "regel", ortModus: "standort" },
      { id: "EO", name: "Besuch", start: "08:00", ende: "12:00", pause: 0, form: "regel", ortModus: "einsatzort", einsatzortId: "eo1" },
      { id: "EOI", name: "Altbesuch", start: "08:00", ende: "12:00", pause: 0, form: "regel", ortModus: "einsatzort", einsatzortId: "eo2" },
      { id: "AD", name: "Tour", start: "08:00", ende: "12:00", pause: 0, form: "regel", ortModus: "aussendienst" },
    ],
    zyklus: ["N", "F", "-", "-", "-", "-", "-"],
    anker: "2026-09-28",
    einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4, geoPruefung: true, geoModus: "hinweis" },
    personen: [
      { id: "l1", vorname: "Lena", nachname: "Leitung", rolle: "leitung", personalnummer: "PN-1", eintritt: "2024-01-01", wochenstunden: 40, stundenuebertrag: 0, zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }] },
      { id: "l2", vorname: "Lukas", nachname: "Zweit", rolle: "leitung", personalnummer: "PN-2", eintritt: "2024-01-01", wochenstunden: 40, stundenuebertrag: 0, zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }] },
      { id: "p1", vorname: "Petra", nachname: "Plan", rolle: "planer", personalnummer: "PN-3", eintritt: "2024-01-01", wochenstunden: 40, stundenuebertrag: 0, zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }] },
      { id: "a1", vorname: "Anna", nachname: "Kraft", rolle: "mitarbeiter", personalnummer: "PN-4", eintritt: "2024-01-01", wochenstunden: 40, stundenuebertrag: 0, zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }] },
    ],
    abweichungen: { "a1|2026-10-05": "N", "l2|2026-10-05": "N" },
    abwesenheiten: [],
    anfragen: [],
    erfassung: {
      "a1|2026-10-05": { start: "22:00", ende: "06:00", pause: 30, bestaetigt: true },
      "l2|2026-10-05": { start: "22:00", ende: "06:00", pause: 30, bestaetigt: true },
    },
    einstempeln: {
      "a1|2026-10-05": { start: "22:00", ende: "06:00" },
      "l2|2026-10-05": { start: "22:00", ende: "06:00" },
    },
    protokoll: [],
    ...extra,
  };
}

function exportBasis(m, monat) {
  const e = m.monatsabschluss[monat];
  const zeilen = exportZeilenFuer(m, monat).zeilen;
  return { monat, abdruck: e.abdruck, stand: e.stand, revision: e.revision, zeilen: datevZeilenAbdruck(zeilen) };
}

function vollstaendigeLohnarten(mehrarbeitForm = "kontostand") {
  return {
    grund: { nr: "1000", text: "Gehalt", quelle: "Lohnbüro Schlüssel 2026" },
    nacht: { nr: "1400", text: "Nachtzuschlag", quelle: "Lohnbüro Schlüssel 2026" },
    sonntag: { nr: "1410", text: "Sonntagszuschlag", quelle: "Lohnbüro Schlüssel 2026" },
    feiertag: { nr: "1420", text: "Feiertagszuschlag", quelle: "Lohnbüro Schlüssel 2026" },
    samstag: { nr: "1430", text: "Samstagszuschlag", quelle: "Lohnbüro Schlüssel 2026" },
    bereitschaft: { nr: "1500", text: "Bereitschaftsdienst", quelle: "Lohnbüro Schlüssel 2026" },
    ruf: { nr: "1510", text: "Rufbereitschaft", quelle: "Lohnbüro Schlüssel 2026" },
    mehrarbeit: { nr: "1200", text: "Mehrarbeit", quelle: "Lohnbüro Schlüssel 2026", form: mehrarbeitForm },
  };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-b07-"));
  zustand = `${wurzel}-zustand`;
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  delete process.env.CENTRIC_ABSCHLUSS_SEGMENTWEISE;
  delete process.env.CENTRIC_ABSCHLUSS_OHNE_SPERRE;
  delete process.env.CENTRIC_TARIF_DURCHSETZUNG;
  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  SCHUTZ = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(SCHUTZ.GRENZEN)) {
    SCHUTZ.GRENZEN[art] = { ...SCHUTZ.GRENZEN[art], versuche: 100000 };
  }
  datenHandler = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  S = await import("../server/lib/sitzungen.mjs");
  LZ = await import("../server/lib/lohnfreigabe-zugang.mjs");
  CODES = await import("../server/lib/konten.mjs");
}, 60000);

afterAll(async () => {
  vi.useRealTimers();
  LZ.widerrufbuchVergessen();
  widerrufeSetzen(null, null);
  delete process.env.CENTRIC_PFEFFER;
  delete process.env.CENTRIC_DATEN;
  delete process.env.CENTRIC_ZUSTAND;
  delete process.env.CENTRIC_ABLAGE;
  await rm(wurzel, { recursive: true, force: true });
  await rm(zustand, { recursive: true, force: true });
});

describe("B-07 / 1: FN:S5 segmentweiser Abschluss, Rückfallpfade und S5-Protokoll", () => {
  it("Schalter-Gating, 2027-Rückfall, ungültige Betriebskennungen und Außenänderung fail-closed", async () => {
    expect(abschlussSegmentweiseAn()).toBe(false);
    expect(abschlussOhneSperreAn()).toBe(false);
    await mitEnv({ CENTRIC_ABSCHLUSS_SEGMENTWEISE: undefined, CENTRIC_ABSCHLUSS_OHNE_SPERRE: "true" }, () => {
      expect(abschlussOhneSperreAn()).toBe(false);
    });
    expect(ABSCHLUSS_SEGMENT_AKTIONEN).toEqual(["abschliessen", "wiederoeffnen", "lohnexport"]);
    expect(jahrBisMonat("2026-03")).toEqual(["2026-01", "2026-02", "2026-03"]);
    expect(jahrBisMonat("2026-13")).toEqual([]);

    const s = { rolle: "leitung", betrieb: 0, mandantId: "m1" };
    expect(abschlussAuswahl(s, "2026-03")({ mandanten: [{ id: "m1" }] })).toEqual(["m1::2026-01", "m1::2026-02", "m1::2026-03"]);
    expect(abschlussAuswahl(s, "2027-01")({ mandanten: [{ id: "m1" }] })).toBeNull();
    expect(abschlussAuswahl(s, "2026-03")({ mandanten: [{ id: "m1" }, { id: "m1" }] })).toBeNull();
    expect(abschlussAuswahl({ ...s, mandantId: "m:1" }, "2026-03")({ mandanten: [{ id: "m:1" }] })).toBeNull();

    const altM = { id: "m1", erfassung: { "a1|2026-09-01": { start: "06:00", ende: "14:00" } } };
    const aussenNeu = { ...altM, erfassung: { ...altM.erfassung, "a1|2026-09-02": { start: "06:00", ende: "14:00" } } };
    const innenNeu = { ...altM, erfassung: { ...altM.erfassung, "a1|2026-10-02": { start: "06:00", ende: "14:00" } } };
    expect(abschlussTeile({ mandanten: [altM] }, altM, aussenNeu, "2026-10")).toBeNull();
    expect(abschlussTeile({ mandanten: [altM] }, altM, innenNeu, "2026-10")).not.toBeNull();
  });

  it("HTTP-Parität AUS vs AN inkl. S5-Protokoll-Datensparsamkeit und fail-closed Rollen/Platzhalter", async () => {
    const raum = "b07-s5-http";
    await B.bestandSchreiben(store, raum, { version: 1, stand: 1, mandanten: [basisMandant("m1")] }, { von: "test" });
    const l1 = (await S.sitzungAnlegen({ bestand: raum, rolle: "leitung", person: "l1", mandantId: "m1", betrieb: 0 })).token;
    const p1 = (await S.sitzungAnlegen({ bestand: raum, rolle: "planer", person: "p1", mandantId: "m1", betrieb: 0 })).token;
    const a1 = (await S.sitzungAnlegen({ bestand: raum, rolle: "mitarbeiter", person: "a1", mandantId: "m1", betrieb: 0 })).token;
    const platzhalterCode = "B07P-PLAN-0001";
    const platzhalterSchluessel = ablageSchluessel(platzhalterCode);
    expect(typeof platzhalterSchluessel).toBe("string");
    expect(platzhalterSchluessel.length).toBeGreaterThan(0);
    await CODES.kontoSchreiben(store, platzhalterSchluessel, {
      bestand: raum, rolle: "planer", person: "p1", selbstAngelegt: true,
    });
    const ohnePerson = (await S.sitzungAnlegen({ bestand: raum, rolle: "leitung", person: null, mandantId: "m1", betrieb: 0 })).token;
    const platzhalter = (await S.sitzungAnlegen({ bestand: raum, rolle: "leitung", person: "l1", mandantId: "m1", betrieb: 0, platzhalter: true })).token;

    // Unauthentifiziert / unzureichende Rolle / fehlende Person / Platzhalter fail-closed
    expect((await http("/api/monatsabschluss", { method: "POST", body: { aktion: "abschliessen", monat: "2026-10" } })).status).toBe(401);
    expect((await http("/api/monatsabschluss", { method: "POST", token: a1, body: { aktion: "abschliessen", monat: "2026-10" } })).status).toBe(403);
    expect((await http("/api/monatsabschluss", { method: "POST", token: p1, body: { aktion: "lohnexport", monat: "2026-10" } })).status).toBe(403);
    expect((await http("/api/monatsabschluss", { method: "POST", token: ohnePerson, body: { aktion: "abschliessen", monat: "2026-10" } })).status).toBe(403);
    expect((await http("/api/monatsabschluss", { method: "POST", token: platzhalter, body: { aktion: "abschliessen", monat: "2026-10" } })).status).toBe(403);
    // Platzhalterzugang auch ohne Sitzungs-Flag fail-closed über den gespeicherten Zugang
    const platzhalterKonto = (await S.sitzungAnlegen({
      bestand: raum, rolle: "planer", person: "p1", mandantId: "m1", betrieb: 0,
      konto: platzhalterSchluessel,
    })).token;
    expect((await http("/api/monatsabschluss", { method: "POST", token: platzhalterKonto, body: { aktion: "abschliessen", monat: "2026-10" } })).status).toBe(403);

    const geheimGrund = "GEHEIMGRUND-NICHT-IN-SPUR-987654";

    // Vollweg (AUS): abschließen
    const voll = await http("/api/monatsabschluss", {
      method: "POST", token: l1, body: { aktion: "abschliessen", monat: "2026-10", trotzPrueffaellen: true, grund: geheimGrund },
    });
    expect(voll.status, voll.text).toBe(200);
    const nachVoll = (await B.bestandLesen(store, raum)).bestand.mandanten[0];
    const abschlussVoll = nachVoll.monatsabschluss["2026-10"];
    const ereignisVoll = abschlussVoll.verlauf.at(-1);
    const freezeVoll = istFreezeFuerMonat(nachVoll, "2026-10");

    // Segmentweg + ohne Sperre (AN): wiederöffnen, erneut abschließen und exportieren
    await mitEnv({ CENTRIC_ABSCHLUSS_SEGMENTWEISE: "true", CENTRIC_ABSCHLUSS_OHNE_SPERRE: "true" }, async () => {
      const wieder = await http("/api/monatsabschluss", {
        method: "POST", token: l1, body: { aktion: "wiederoeffnen", monat: "2026-10", grund: geheimGrund },
      });
      expect(wieder.status, wieder.text).toBe(200);

      const zu = await http("/api/monatsabschluss", {
        method: "POST", token: l1, body: { aktion: "abschliessen", monat: "2026-10", trotzPrueffaellen: true },
      });
      expect(zu.status, zu.text).toBe(200);
      const nachSeg = (await B.bestandLesen(store, raum)).bestand.mandanten[0];
      const abschlussSeg = nachSeg.monatsabschluss["2026-10"];
      const ereignisSeg = abschlussSeg.verlauf.at(-1);
      expect(abschlussSeg.abgeschlossen).toBe(true);
      expect(abschlussSeg.abdruck).toBe(abschlussVoll.abdruck);
      expect(abschlussSeg.wer).toEqual(abschlussVoll.wer);
      expect(abschlussSeg.schema).toBe(abschlussVoll.schema);
      expect(abschlussSeg.revision).toBe(abschlussVoll.revision);
      expect(abschlussSeg.kb).toEqual(abschlussVoll.kb);
      expect(ereignisSeg.art).toBe(ereignisVoll.art);
      expect(ereignisSeg.abdruck).toBe(ereignisVoll.abdruck);
      expect(ereignisSeg.wer).toEqual(ereignisVoll.wer);
      expect(ereignisSeg.offen).toEqual(ereignisVoll.offen);
      expect(ereignisSeg.selbstfreigaben).toEqual(ereignisVoll.selbstfreigaben);
      expect(istFreezeFuerMonat(nachSeg, "2026-10")).toEqual(freezeVoll);

      // Export ohne Stand-Prüfsummen fail-closed (409 EXPORTSTAND_FEHLT)
      const exOhne = await http("/api/monatsabschluss", {
        method: "POST", token: l1, body: { aktion: "lohnexport", monat: "2026-10" },
      });
      expect(exOhne.status).toBe(409);
      expect(exOhne.json.code).toBe("EXPORTSTAND_FEHLT");

      const ex = await http("/api/monatsabschluss", {
        method: "POST",
        token: l1,
        body: {
          aktion: "lohnexport",
          ...exportBasis(nachSeg, "2026-10"),
          trotzVormonat: true,
          vormonatKategorie: "vor_inbetriebnahme",
          vormonatGrund: geheimGrund,
        },
      });
      expect(ex.status, ex.text).toBe(200);
    });

    // Audit-Protokoll (S5-Protokoll) enthält Aktionen & Ergebnisse, aber keinen Freitextgrund und keine Klarnamen
    const zeilen = await SCHUTZ.spurLesen(2);
    const maZeilen = zeilen.filter((z) => typeof z.zusatz === "string" && z.zusatz.includes("Monatsabschluss"));
    expect(maZeilen.some((z) => z.ausgang === "erfolg" && z.zusatz.includes("abgeschlossen"))).toBe(true);
    expect(maZeilen.some((z) => z.ausgang === "erfolg" && z.zusatz.includes("wiedergeöffnet"))).toBe(true);
    expect(maZeilen.some((z) => z.ausgang === "erfolg" && z.zusatz.includes("Lohnexport bestätigt"))).toBe(true);
    expect(maZeilen.some((z) => z.ausgang === "abgewiesen")).toBe(true);
    for (const z of maZeilen) {
      expect(z.zusatz).not.toContain(geheimGrund);
      expect(z.zusatz).not.toContain("Anna");
      expect(z.zusatz).not.toContain("Kraft");
      expect(z.zusatz).not.toMatch(/DE\d{2}/);
    }
  });
});

describe("B-07 / 2: E22-VLOHN-CPLUS — fail-closed Freigaben, Identität & Widerrufbuch", () => {
  it("GAP 1: eigene Lohnzeilen werden trotz Groß-/Kleinschreibung, Leerzeichen, früherer Personalnummer oder Zweitidentität gesperrt", () => {
    const m0 = basisMandant("m-own");
    const closed = abschliessen(m0, { monat: "2026-10", trotzPrueffaellen: true }, { personId: "l1", rolle: "leitung" }, JETZT, "ma-1", HEUTE);
    expect("status" in closed).toBe(false);
    const mClosed = closed.mandant;
    expect(exportZeilenFuer(mClosed, "2026-10").zeilen.some((z) => z.personalnummer === "PN-2")).toBe(true);

    // 1a) lohnexportFreigeben (einzelrecht): Umbenennung / frühere Personalnummer + Leerzeichen/Case
    const mRenumbered = {
      ...mClosed,
      personen: mClosed.personen.map((p) => (p.id === "l2"
        ? { ...p, personalnummer: "PN-999", frueherePersonalnummern: [" pn-2 "] }
        : p)),
    };
    const basisRen = exportBasis(mRenumbered, "2026-10");
    const fgEigen = lohnexportFreigeben(mRenumbered, basisRen, { personId: "l2", rolle: "planer", einzelrecht: true }, JETZT, "ma-fg");
    expect(fgEigen.status).toBe(403);
    expect(fgEigen.code).toBe("FREIGABE_EIGENE_ZEILEN");

    // 1b) lohnexportFreigeben (einzelrecht): Person hatte beim Freeze noch keine Personalnummer (nm[0] === id)
    const mIdOnly = structuredClone(m0);
    mIdOnly.personen = mIdOnly.personen.map((p) => (p.id === "l2" ? { ...p, personalnummer: "" } : p));
    const closedId = abschliessen(mIdOnly, { monat: "2026-10", trotzPrueffaellen: true }, { personId: "l1", rolle: "leitung" }, JETZT, "ma-id", HEUTE);
    const mAssignedLater = {
      ...closedId.mandant,
      personen: closedId.mandant.personen.map((p) => (p.id === "l2" ? { ...p, personalnummer: "PN-2-NEU" } : p)),
    };
    const fgId = lohnexportFreigeben(mAssignedLater, exportBasis(mAssignedLater, "2026-10"), { personId: "l2", rolle: "planer", einzelrecht: true }, JETZT, "ma-fg-id");
    expect(fgId.status).toBe(403);
    expect(fgId.code).toBe("FREIGABE_EIGENE_ZEILEN");

    // 1c) korrekturFreigeben: frühere Personalnummer und Zweitidentität (opt.selbeIdentitaet)
    const ex = lohnexportBestaetigen(
      mClosed,
      { ...exportBasis(mClosed, "2026-10"), trotzVormonat: true, vormonatKategorie: "vor_inbetriebnahme", vormonatGrund: "Vormonate vor Inbetriebnahme" },
      { personId: "l1", rolle: "leitung" },
      JETZT,
      "ma-ex",
    );
    expect("status" in ex).toBe(false);
    const kb = korrekturBeginnen(ex.mandant, { monat: "2026-10", anlass: "gesetzlich", grund: "Gesetzliche Nachberechnung prüfen" }, { personId: "l1", rolle: "leitung" }, JETZT, "ma-kb", { freigabeBerechtigte: ["l2"] });
    expect("status" in kb).toBe(false);
    const mKor = structuredClone(kb.mandant);
    mKor.erfassung["l2|2026-10-05"] = { start: "23:30", ende: "06:00", pause: 30, bestaetigt: true };
    mKor.personen = mKor.personen.map((p) => (p.id === "l2"
      ? { ...p, personalnummer: "PN-999", frueherePersonalnummern: ["PN-2"] }
      : p));
    const kfAltNr = korrekturFreigeben(mKor, { monat: "2026-10" }, { personId: "l2", rolle: "leitung" }, JETZT, "ma-kf", HEUTE);
    expect(kfAltNr.status).toBe(403);
    expect(kfAltNr.code).toBe("KORREKTUR_ZWEITE_PERSON");

    // Zweitidentität: l2b teilt frühere Personalnummer mit l2
    const mDup = structuredClone(kb.mandant);
    mDup.erfassung["l2|2026-10-05"] = { start: "23:30", ende: "06:00", pause: 30, bestaetigt: true };
    mDup.personen.push({
      id: "l2b", vorname: "Lukas", nachname: "Zweitkonto", rolle: "leitung",
      personalnummer: "PN-888", frueherePersonalnummern: ["pn-2"],
      eintritt: "2024-01-01", wochenstunden: 40, stundenuebertrag: 0, zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }],
    });
    const kfDup = korrekturFreigeben(mDup, { monat: "2026-10" }, { personId: "l2b", rolle: "leitung" }, JETZT, "ma-kf-dup", HEUTE, { selbeIdentitaet });
    expect(kfDup.status).toBe(403);
    expect(kfDup.code).toBe("KORREKTUR_ZWEITE_PERSON");

    // 1d) abschliessen (ohneZweiteFreigabe / gesetzlich): eigene Zeile über frühere Nummer gesperrt
    const mExc = structuredClone(kb.mandant);
    mExc.erfassung["l2|2026-10-05"] = { start: "23:30", ende: "06:00", pause: 30, bestaetigt: true };
    mExc.personen = mExc.personen.map((p) => (p.id === "l2"
      ? { ...p, personalnummer: "PN-999", frueherePersonalnummern: [" pn-2 "] }
      : p));
    const exc = abschliessen(
      mExc,
      { monat: "2026-10", trotzPrueffaellen: true, ohneZweiteFreigabe: true, ohneZweiteFreigabeGrund: "Gesetzliche Nachberechnung ohne zweite Person" },
      { personId: "l2", rolle: "leitung" },
      JETZT,
      "ma-exc",
      HEUTE,
      { ausnahmeGesetzlich: { berechtigte: ["l2"] } },
    );
    expect(exc.status).toBe(409);
    expect(exc.code).toBe(AUSNAHME_EIGENE_ZEILEN);

    // 1e) Kein Fehlalarm wenn id einer Person ("1") zufällig die Personalnummer einer anderen ("1") ist
    const mColl = basisMandant("m-coll", {
      personen: [
        { id: "1", vorname: "Eins", nachname: "Leit", rolle: "leitung", personalnummer: "1001", eintritt: "2024-01-01", wochenstunden: 40, stundenuebertrag: 0, zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }] },
        { id: "2", vorname: "Zwei", nachname: "Mitarb", rolle: "mitarbeiter", personalnummer: "1", eintritt: "2024-01-01", wochenstunden: 40, stundenuebertrag: 0, zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }] },
      ],
      abweichungen: { "2|2026-10-05": "N" },
      erfassung: { "2|2026-10-05": { start: "22:00", ende: "06:00", pause: 30, bestaetigt: true } },
      einstempeln: { "2|2026-10-05": { start: "22:00", ende: "06:00" } },
    });
    const closedColl = abschliessen(mColl, { monat: "2026-10", trotzPrueffaellen: true }, { personId: "1", rolle: "leitung" }, JETZT, "ma-c", HEUTE);
    expect(exportZeilenFuer(closedColl.mandant, "2026-10").zeilen.some((z) => z.personalnummer === "1")).toBe(true);
    const fgColl = lohnexportFreigeben(closedColl.mandant, exportBasis(closedColl.mandant, "2026-10"), { personId: "1", rolle: "planer", einzelrecht: true }, JETZT, "ma-c-fg");
    expect("status" in fgColl).toBe(false);
  });

  /* Bewusster Fail-Closed-Altbestands-Deadlock:
     `lohnexportiert: true` ohne `lohnexport`-Objekt besitzt keinen bestätigten Export-Abdruck.
     Deshalb sind Wiederöffnen (KORREKTUR_ERFORDERLICH), erneutes Bestätigen/Freigeben
     (LOHNEXPORT_BEREITS_BESTAETIGT) und automatische Korrektur (KORREKTUR_BASIS_ABWEICHEND)
     bewusst alle gesperrt — Auflösung nur nach Betreiberklärung (keine eigenmächtige Öffnung). */
  it("GAP 2: Altbestand lohnexportiert: true ohne lohnexport-Objekt bleibt über alle Wege fail-closed gesperrt", () => {
    const m0 = basisMandant("m-legacy");
    const closed = abschliessen(m0, { monat: "2026-10", trotzPrueffaellen: true }, { personId: "l1", rolle: "leitung" }, JETZT, "ma-l", HEUTE);
    const basisOhneExport = exportBasis(closed.mandant, "2026-10");
    // Gegenprobe ohne Altbestands-Flag: identischer Monat meldet KORREKTUR_NICHT_NOETIG.
    const kbOhneFlag = korrekturBeginnen(closed.mandant, { monat: "2026-10", anlass: "fehler", grund: "Gegenprobe ohne Altbestands-Flag" }, { personId: "l1", rolle: "leitung" }, JETZT, "ma-k0");
    expect([kbOhneFlag.status, kbOhneFlag.code]).toEqual([409, "KORREKTUR_NICHT_NOETIG"]);

    const mLegacy = structuredClone(closed.mandant);
    mLegacy.monatsabschluss["2026-10"].lohnexportiert = true;
    const eintragLegacy = mLegacy.monatsabschluss["2026-10"];
    expect(eintragLegacy.lohnexport).toBeUndefined();
    expect(freezeStatus(mLegacy, "2026-10")?.reproduzierbar).toBe(true);
    expect(istAbdruck(mLegacy, "2026-10")).toBe(eintragLegacy.abdruck);
    expect(lohnexportVergleich(mLegacy, "2026-10")).toBeNull();
    const basis = exportBasis(mLegacy, "2026-10");
    expect(basis).toEqual(basisOhneExport);

    expect(abschlussSperre(mLegacy, "2026-10-05")?.lohnexportiert).toBe(true);

    const w = wiederoeffnen(mLegacy, { monat: "2026-10", grund: "Versuch Altbestand zu öffnen" }, { personId: "l1", rolle: "leitung" }, JETZT, "ma-w");
    expect([w.status, w.code]).toEqual([409, KORREKTUR_ERFORDERLICH]);

    const ex = lohnexportBestaetigen(mLegacy, basis, { personId: "l1", rolle: "leitung" }, JETZT, "ma-e2");
    expect([ex.status, ex.code]).toEqual([409, LOHNEXPORT_BEREITS_BESTAETIGT]);

    const fg = lohnexportFreigeben(mLegacy, basis, { personId: "l1", rolle: "leitung" }, JETZT, "ma-f2");
    expect([fg.status, fg.code]).toEqual([409, LOHNEXPORT_BEREITS_BESTAETIGT]);

    const kb = korrekturBeginnen(mLegacy, { monat: "2026-10", anlass: "fehler", grund: "Altbestand prüfen vor Korrektur" }, { personId: "l1", rolle: "leitung" }, JETZT, "ma-k2");
    expect([kb.status, kb.code]).toEqual([409, KORREKTUR_BASIS_ABWEICHEND]);
  });

  it("GAP 3: beschädigtes Widerrufbuch (ungültiges JSON, ungültige Generation, gemischte/ungültige Einträge) sperrt fail-closed", async () => {
    const gen = "g-0123456789abcdef";
    const gueltigerHash = "a".repeat(64);
    const beschaedigteFaelle = [
      // (a) ungültiges JSON
      "{ kaputt",
      // (b) ungültige bzw. fehlende Generation außerhalb echter Fassung 1 (undefined | 1)
      JSON.stringify({ fassung: 2, generation: "ungueltig", angelegt: "2026-11-01T00:00:00.000Z", eintraege: [gueltigerHash] }),
      JSON.stringify({ fassung: 2, generation: null, angelegt: "2026-11-01T00:00:00.000Z", eintraege: [gueltigerHash] }),
      JSON.stringify({ fassung: 2, generation: "", angelegt: "2026-11-01T00:00:00.000Z", eintraege: [gueltigerHash] }),
      JSON.stringify({ fassung: 2, angelegt: "2026-11-01T00:00:00.000Z", eintraege: [gueltigerHash] }),
      JSON.stringify({ fassung: 3, angelegt: "2026-11-01T00:00:00.000Z", eintraege: [gueltigerHash] }),
      JSON.stringify({ fassung: "2", angelegt: "2026-11-01T00:00:00.000Z", eintraege: [gueltigerHash] }),
      JSON.stringify({ fassung: null, angelegt: "2026-11-01T00:00:00.000Z", eintraege: [gueltigerHash] }),
      JSON.stringify({ fassung: 0, eintraege: [gueltigerHash] }),
      JSON.stringify({ fassung: true, eintraege: [gueltigerHash] }),
      JSON.stringify({ fassung: 1, generation: "g-xyz", eintraege: [gueltigerHash] }),
      // (c) gemischte gültige/ungültige Einträge
      JSON.stringify({ fassung: 2, generation: gen, angelegt: "2026-11-01T00:00:00.000Z", eintraege: [gueltigerHash, 123] }),
      JSON.stringify({ fassung: 2, generation: gen, angelegt: "2026-11-01T00:00:00.000Z", eintraege: [gueltigerHash, null] }),
      JSON.stringify({ fassung: 2, generation: gen, angelegt: "2026-11-01T00:00:00.000Z", eintraege: [gueltigerHash, { x: 1 }] }),
      // (d) gültige Generation mit fehlendem / nicht-Array-`eintraege`
      JSON.stringify({ fassung: 2, generation: gen, angelegt: "2026-11-01T00:00:00.000Z", eintraege: "kaputt" }),
      JSON.stringify({ fassung: 2, generation: gen, angelegt: "2026-11-01T00:00:00.000Z", eintraege: null }),
      JSON.stringify({ fassung: 2, generation: gen, angelegt: "2026-11-01T00:00:00.000Z" }),
    ];
    for (const inhalt of beschaedigteFaelle) {
      await mitEigenemZustand(async (dir) => {
        const buchPfad = path.join(dir, "lohnfreigabe-widerruf.json");
        await writeFile(buchPfad, inhalt, "utf8");
        LZ.widerrufbuchVergessen();
        await LZ.widerrufbuchLaden();
        expect(LZ.buchStand(), inhalt).toBeNull();
        expect(LZ.widerrufen(gueltigerHash), inhalt).toBe(true);
        expect(LZ.widerrufen("beliebig"), inhalt).toBe(true);
        expect(imBuch({}, { lohnfreigabe: { buch: gen, am: "2026-01-01T00:00:00.000Z" } }), inhalt).toBe(true);
        // Zweiter Aufruf ohne widerrufbuchVergessen() bleibt fail-closed (kein späteres Fail-open durch gesetztes buch).
        await LZ.widerrufbuchLaden();
        expect(LZ.buchStand(), `2. Aufruf: ${inhalt}`).toBeNull();
        expect(LZ.widerrufen("beliebig"), `2. Aufruf: ${inhalt}`).toBe(true);
        expect(imBuch({}, { lohnfreigabe: { buch: gen, am: "2026-01-01T00:00:00.000Z" } }), `2. Aufruf: ${inhalt}`).toBe(true);
        expect(await readFile(buchPfad, "utf8")).toBe(inhalt);
      });
    }

    // Fassung 1 ohne Generation: Migration behält Einträge und vergibt eine neue Generation (alte Rechte fail-closed).
    await mitEigenemZustand(async (dir) => {
      const buchPfad = path.join(dir, "lohnfreigabe-widerruf.json");
      await writeFile(buchPfad, JSON.stringify({ fassung: 1, eintraege: [gueltigerHash] }), "utf8");
      LZ.widerrufbuchVergessen();
      await LZ.widerrufbuchLaden();
      expect(LZ.buchStand()?.generation).toMatch(/^g-[0-9a-f]{16}$/);
      expect(LZ.widerrufen(gueltigerHash)).toBe(true);
      expect(LZ.widerrufen("nicht-widerrufen")).toBe(false);
      expect(imBuch({}, { lohnfreigabe: { buch: gen, am: "2026-01-01T00:00:00.000Z" } })).toBe(true);
    });
  });

  it("Standard-Freigabetore, Eigenkontakt-IBAN-Schutz und Quittungsprüfung fail-closed", async () => {
    const m0 = basisMandant("m-gate");
    const closed = abschliessen(m0, { monat: "2026-10", trotzPrueffaellen: true }, { personId: "l1", rolle: "leitung" }, JETZT, "ma-g", HEUTE, { freigabeBerechtigte: ["l1"] });
    const basis = exportBasis(closed.mandant, "2026-10");

    // Fehlende zweite Freigabe
    const ohne = lohnexportBestaetigen(closed.mandant, basis, { personId: "l1", rolle: "leitung" }, JETZT, "ma-o", { zweiteFreigabe: true });
    expect([ohne.status, ohne.code]).toEqual([409, ZWEITE_FREIGABE_FEHLT]);

    // Ausnahmeweg beim ersten Export immer gesperrt
    const ausn = lohnexportBestaetigen(
      closed.mandant,
      { ...basis, ohneZweiteFreigabe: true, ohneZweiteFreigabeGrund: "Versuch ohne zweite Freigabe beim Erstexport" },
      { personId: "l1", rolle: "leitung" },
      JETZT,
      "ma-ausn",
      { zweiteFreigabe: true },
    );
    expect([ausn.status, ausn.code]).toEqual([409, AUSNAHME_NUR_GESETZLICH]);

    // Selbstfreigabe & gleicher Zugang & entzogenes Einzelrecht
    const z1 = `z1:${"a".repeat(32)}`;
    const fg = lohnexportFreigeben(closed.mandant, basis, { personId: "l1", rolle: "leitung", zugang: z1, einzelrecht: true }, JETZT, "ma-fg");
    expect("status" in fg).toBe(false);
    const selbst = lohnexportBestaetigen(fg.mandant, basis, { personId: "l1", rolle: "leitung" }, JETZT, "ma-s", { zweiteFreigabe: true });
    expect([selbst.status, selbst.code]).toEqual([409, ZWEITE_FREIGABE_SELBST]);
    const gleichZugang = lohnexportBestaetigen(fg.mandant, basis, { personId: "l2", rolle: "leitung", zugang: z1 }, JETZT, "ma-z", { zweiteFreigabe: true });
    expect([gleichZugang.status, gleichZugang.code]).toEqual([409, ZWEITE_FREIGABE_SELBST]);
    const entzogen = lohnexportBestaetigen(fg.mandant, basis, { personId: "l2", rolle: "leitung" }, JETZT, "ma-r", {
      zweiteFreigabe: true,
      einzelrechtNoch: () => false,
    });
    expect([entzogen.status, entzogen.code]).toEqual([409, "FREIGABE_RECHT_ENTZOGEN"]);

    // IBAN-Muster mit Leerzeichen im Freigabenachweis abgelehnt
    const ibanRumpf = betreiberFreigabeRumpf({
      kennung: `lf-${"a".repeat(24)}`,
      entscheidung: "freigeben",
      nachweis: {
        art: "kontoadresse",
        bezug: "Telefon DE89 3704 0044 0532 0130 00",
        kontakt: `kw-${"b".repeat(24)}`,
        ausweis: { art: "ausweis", bezug: "Sichtprüfung am 15.11.2026" },
      },
    });
    expect(ibanRumpf?.status).toBe(422);

    // Manipulierte Quittung & jüngeres Widerrufbuch fail-closed (isolierter Zustand)
    await mitEigenemZustand(async (dir) => {
      const buchPfad = path.join(dir, "lohnfreigabe-widerruf.json");
      await writeFile(buchPfad, JSON.stringify({ fassung: 2, generation: "g-1111111111111111", angelegt: "2026-11-15T10:00:00.000Z", eintraege: [] }), "utf8");
      LZ.widerrufbuchVergessen();
      await LZ.widerrufbuchLaden();
      const ein = vierAugenAendern(m0, { aktiv: true, wirksam: "monat", ab: "2027-03" }, { personId: "l1", name: "L1" }, JETZT, HEUTE, { verfuegbar: 2 });
      expect("status" in ein).toBe(false);
      const q = quittungAusstellen({ mandantId: "m-gate", raum: "r1", ab: "2027-03", eingefuehrtAm: "2026-11-15T09:00:00.000Z" });
      expect(standardWiederherstellen(m0, { wiederherstellen: { ...q, ab: "2027-02" } }, "r1", JETZT, HEUTE).code).toBe("STANDARD_QUITTUNG");
      expect(standardWiederherstellen(m0, { wiederherstellen: q }, "r1", JETZT, HEUTE).code).toBe("STANDARD_BUCH_NEU");
    });
  });
});

describe("B-07 / 3: GPS- und Offline-Grenzen", () => {
  it("geoUrteil bewertet fail-closed, speichert nie Rohkoordinaten und fällt bei inaktivem Einsatzort nicht zurück", () => {
    const m = basisMandant("m-geo");
    const p = m.personen[3];

    // Prüfung aus -> pruefung_aus
    const aus = geoUrteil({ m: { ...m, einstellungen: { geoPruefung: false } }, person: p, datum: "2026-10-05", dienstId: "F", messung: { lat: 52.52, lon: 13.405, accuracy: 10 } });
    expect(aus.geo.status).toBe(NICHT_BEWERTBAR);
    expect(aus.geo.grund).toBe("pruefung_aus");
    expect("lat" in aus.geo).toBe(false);

    // Außendienst -> nie verglichen oder gespeichert
    const ad = geoUrteil({ m, person: p, datum: "2026-10-05", dienstId: "AD", messung: { lat: 52.52, lon: 13.405, accuracy: 10 } });
    expect(ad.geo.status).toBe(NICHT_BEWERTBAR);
    expect(ad.geo.grund).toBe("aussendienst");

    // Ungültige Koordinaten & Genauigkeiten
    expect(geoUrteil({ m, person: p, datum: "2026-10-05", dienstId: "F", messung: { lat: 95, lon: 13.405, accuracy: 10 } }).geo.grund).toBe("ungueltige_koordinate");
    expect(geoUrteil({ m, person: p, datum: "2026-10-05", dienstId: "F", messung: { lat: 52.52, lon: null, accuracy: 10 } }).geo.grund).toBe("ungueltige_koordinate");
    expect(geoUrteil({ m, person: p, datum: "2026-10-05", dienstId: "F", messung: { lat: 52.52, lon: 13.405, accuracy: 0 } }).geo.grund).toBe("ungueltige_genauigkeit");
    expect(geoUrteil({ m, person: p, datum: "2026-10-05", dienstId: "F", messung: { lat: 52.52, lon: 13.405, accuracy: 100001 } }).geo.grund).toBe("ungueltige_genauigkeit");

    // Genauigkeitswarnung (>100 m) und harte Grenze (>1000 m)
    const warn = geoUrteil({ m, person: p, datum: "2026-10-05", dienstId: "F", messung: { lat: 52.52, lon: 13.405, accuracy: 120 } });
    expect(warn.geo.status).toBe(INNERHALB);
    expect(warn.geo.genauigkeitWarnung).toBe(true);
    const schlecht = geoUrteil({ m, person: p, datum: "2026-10-05", dienstId: "F", messung: { lat: 52.52, lon: 13.405, accuracy: 1001 } });
    expect(schlecht.geo.status).toBe(NICHT_BEWERTBAR);
    expect(schlecht.geo.grund).toBe("genauigkeit_zu_schlecht");

    // Überlappung am Radius: d - a <= r < d + a -> NICHT_BEWERTBAR
    const grenze = geoUrteil({ m, person: p, datum: "2026-10-05", dienstId: "F", messung: { lat: 52.5218, lon: 13.405, accuracy: 50 } });
    expect(grenze.geo.status).toBe(NICHT_BEWERTBAR);
    expect(grenze.geo.grund).toBe("genauigkeit_zu_schlecht");

    // Weit außerhalb
    const aussen = geoUrteil({ m, person: p, datum: "2026-10-05", dienstId: "F", messung: { lat: 52.54, lon: 13.405, accuracy: 20 } });
    expect(aussen.geo.status).toBe(AUSSERHALB);

    // Einsatzort: keine gerundete Entfernung (nur Klasse); inaktiver Einsatzort ohne Rückfall
    const eo = geoUrteil({ m, person: p, datum: "2026-10-05", dienstId: "EO", messung: { lat: 52.53, lon: 13.41, accuracy: 15 } });
    expect(eo.geo.status).toBe(INNERHALB);
    expect(eo.geo.entfernungGerundet).toBeNull();
    expect(eo.geo.abstandsklasse).toBe("innerhalb");
    const eoi = geoUrteil({ m, person: p, datum: "2026-10-05", dienstId: "EOI", messung: { lat: 52.52, lon: 13.405, accuracy: 10 } });
    expect(eoi.geo.status).toBe(NICHT_BEWERTBAR);
    expect(eoi.geo.grund).toBe("einsatzort_ungueltig");
  });

  it("stempelEreignis & offlineVerspaetet decken Zukunft, Uhrversatz, fehlendes gesendetAm und >48h ab", () => {
    const ein = new Date("2026-11-15T12:00:00.000Z");

    expect("fehler" in stempelEreignis({ clientEventId: "keine-uuid" }, ein)).toBe(true);

    // Zukunft > UHR_TOLERANZ_MS -> auf Eingang geklemmt + GERAETEZEIT_ABWEICHEND
    const zukunft = stempelEreignis({
      offline: true,
      erfasstAm: new Date(ein.getTime() + UHR_TOLERANZ_MS + 60_000).toISOString(),
      gesendetAm: ein.toISOString(),
    }, ein);
    expect(zukunft.quelle).toBe("eingang_ersatz");
    expect(zukunft.zeitpunkt.getTime()).toBe(ein.getTime());
    expect(zukunft.markierungen).toContain("GERAETEZEIT_ABWEICHEND");

    // Fehlende Sendezeit -> geraet_ungeprueft + GERAETEZEIT_ABWEICHEND
    const ohneSend = stempelEreignis({
      offline: true,
      erfasstAm: new Date(ein.getTime() - 20 * 60_000).toISOString(),
    }, ein);
    expect(ohneSend.quelle).toBe("geraet_ungeprueft");
    expect(ohneSend.markierungen).toContain("GERAETEZEIT_ABWEICHEND");

    // Uhrversatz > 5 min -> berichtigt + GERAETEZEIT_ABWEICHEND
    const versatz = stempelEreignis({
      offline: true,
      erfasstAm: new Date(ein.getTime() - 30 * 60_000).toISOString(),
      gesendetAm: new Date(ein.getTime() - 10 * 60_000).toISOString(),
    }, ein);
    expect(versatz.quelle).toBe("geraet_berichtigt");
    expect(versatz.markierungen).toContain("GERAETEZEIT_ABWEICHEND");

    // Älter als 48 h -> OFFLINE_ALT, aber nicht still verworfen
    const alt = stempelEreignis({
      offline: true,
      erfasstAm: new Date(ein.getTime() - OFFLINE_MAX_ALTER_MS - 60_000).toISOString(),
      gesendetAm: ein.toISOString(),
    }, ein);
    expect(alt.markierungen).toContain("OFFLINE_ALT");
    expect(alt.offline).toBe(true);

    // offlineVerspaetet Grenze bei 15 min & ungültige Angaben fail-closed
    expect(offlineVerspaetet({ offline: true, eingangAm: ein.toISOString(), zeitAm: new Date(ein.getTime() - OFFLINE_SOFORT_MS).toISOString() })).toBe(true);
    expect(offlineVerspaetet({ offline: true, eingangAm: ein.toISOString(), zeitAm: new Date(ein.getTime() - OFFLINE_SOFORT_MS + 1000).toISOString() })).toBe(false);
    expect(offlineVerspaetet({ offline: true, eingangAm: "ungueltig", zeitAm: ein.toISOString() })).toBe(true);
  });
});

describe("B-07 / 4: Keine echten Bank-/Lohndaten, keine Erfindungen", () => {
  it("Lohnarten, Zuschlagsbasis, Export-Layout und Klärungsbericht erzwingen Quellen und bleiben entgelt-/bankfrei", () => {
    expect(STARTWERT_TEXT).toMatch(/keine Vorgabe/i);
    expect(STARTWERT_TEXT).toMatch(/DATEV/i);

    const ohneQuelle = vollstaendigeLohnarten();
    ohneQuelle.nacht.quelle = "";
    expect(lohnartenFehler(ohneQuelle)).toMatch(/Quelle/i);

    const zuwachs = lohnartenSetzen(basisMandant("m-la"), { lohnarten: vollstaendigeLohnarten("zuwachs") }, { personId: "l1", rolle: "leitung" }, JETZT, { mehrarbeitWahl: false });
    expect(zuwachs.status).toBe(422);
    const gedunkelt = mehrarbeitFormDunkel({ lohnarten: vollstaendigeLohnarten("zuwachs") });
    expect(gedunkelt.lohnarten.mehrarbeit.form).toBeUndefined();

    expect(zuschlagsbasisFehler({ nacht: { basis: "tarif" } })).toMatch(/Quelle/i);
    expect(zuschlagsbasisFehler({ nacht: { basis: "tarif", quelle: "TV Test", fundstelle: "", rechnet: "arbeitszeit" } })).toMatch(/Fundstelle/i);
    expect(zuschlagsbasisFehler({ nacht: { basis: "tarif", quelle: "TV Test", fundstelle: "§ 1", rechnet: "falsch" } })).toMatch(/Anwesenheit oder Arbeitszeit/i);

    const m0 = basisMandant("m-exp");
    const closed = abschliessen(m0, { monat: "2026-10", trotzPrueffaellen: true }, { personId: "l1", rolle: "leitung" }, JETZT, "ma-exp", HEUTE);
    const datei = lohnLayoutDatei(closed.mandant, "2026-10", "standard");
    const kopf = datei.text.replace(/^\uFEFF/, "").split("\r\n")[0];
    expect(kopf).toBe("Personalnummer;Nachname;Vorname;Lohnart;Bezeichnung;Stunden;Monat;Jahr");
    expect(kopf).not.toMatch(/IBAN|BIC|Bank|Brutto|Netto|Steuer|Stundensatz/i);
    const pruefung = lohnDateiPruefung(closed.mandant, "2026-10", "breit");
    expect(pruefung.datei.layout.form).toBe("breit");

    expect(GENEHMIGT_DURCH_ZEITABLAUF).toBe(false);
    const unvoll = klaerungsbericht(closed.mandant, "2026-10", { klaerungsfrist: false });
    expect(unvoll.vollstaendig).toBe(false);
    expect(berichtPasst(unvoll)).toBe(true);
    expect(berichtPasst({ ...unvoll, summe: { offen: 99, abgelaufen: 0 } })).toBe(false);
  });
});
