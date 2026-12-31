/* ==========================================================================
   P29-W04 (08.03) — Vollständige Tarifzugriff-Matrix (protokoll → strikt)

   Prüft:
     1. Reine Matrix über pruefeTarifZugriff():
        - 39 relevante Funktionsschlüssel × 5 Tarife (basis, pro/Business,
          enterprise, corporate, individual) × 9 Paketstände (ohne + alle
          8 Z5-Pakete) × 5 Rollen (leitung, planer, subplaner, mitarbeiter,
          betriebsrat) × 2 Modi (protokoll, strikt) = 17.550 Kombinationen.
        - 0 False Positives im strikt-Modus, 0 False Negatives, exakte
          Fehlercodes (NICHT_ENTHALTEN, PAKET_NICHT_GEBUCHT, PAKET_GEKUENDIGT,
          INTELLIGENCE_NICHT_GEBUCHT).
        - Gemeinsame Module der 4 neuen Z5-Pakete (werk_objektschutz ↔ M1–M3,
          ambulante_pflege ↔ M5/M7/fachkraftquote, logistik ↔ M10–M12,
          komplexe_wechselschicht ↔ M6/M9/M12) ohne Vermischung von K1–K4.
        - Kündigung, Mehrfachpaket-Fallback, Alias-Parität (pflege ↔
          pflegeeinrichtungen, klinik ↔ krankenhaus), Altvertrags-Bestandsschutz,
          kundenOverride, Pilot, aus-/entfernen-Modus, Priority-Support-Sperre,
          Ablehnung des rohen Aliases "business" (fail-closed).
     2. HTTP-Routen-Matrix (Default protokoll inkl. Header
        `x-centric-tarif-pruefung: waere-blockiert` vs. strikt 403 neutral):
        - daten.mjs: PUT /api/bestand (T6/R15 + echtes Entfernen/Pause),
          GET /api/br-auswertung (R6), POST /api/wachbuch (M2),
          GET /api/objektbericht (M3), POST /api/lohnarten (S6),
          POST /api/zuschlagsbasis (S6), POST /api/zuschlagsregeln (S6),
          POST /api/monatsabschluss (S4), POST /api/lohnfreigabe-recht (S6),
          POST /api/planer-vorschlag & /api/planer-rueckgaengig (R12),
          POST /api/planer-verbessern & /api/planer-verbessern-rueckgaengig-liste (R13),
          POST /api/planer-auto-ausloesen & /api/planer-auto-uebernehmen (R12),
          POST /api/vorgaben-probelauf (R14), POST /api/leitstand-hinweise (R4).
        - Feature-Routen: GET /api/einsatzauswertung (+?nachweise=1, S11),
          POST /api/dienstmodell/vergleichen (F8),
          POST /api/schichtmodell-analyse (F8, immer strikt 403),
          POST /api/regel-uebersetzen & /api/regel-konflikte (R16),
          GET/POST /api/ausfallvorschlag, /api/erklaerer, /api/fragendaten,
          /api/gutachten, /api/nachrichtenwerkstatt, /api/planaenderungen (R16),
          POST /api/altplan-vorschau (R16, inkl. 200 nicht_erkannt Header),
          GET/POST /api/hilfe/* (R16 deterministischer Rückfall),
          GET /api/governance (ohne Tarif-Sperre für leitung/planer/betriebsrat).
     3. Shadow-Telemetrie & tarifDurchsetzungBereitschaft() (0 Befunde → bereit,
        offene waere-blockiert-Befunde → blockiert; keine PII/Mandantendaten).
   ========================================================================== */
// zeit-ok: feste Systemzeit (fake timers, nur Date) für deterministische Stichtage.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { einsatzOptInEinstellungen } from "./hilfen/einsatzauswertung-optin.mjs";
import {
  PREISVERSION_1219,
  PREISVERSION_2027,
  TARIF_RANG_VOLL,
  preisCacheInvalidieren,
} from "../server/lib/preise.mjs";
import {
  PAKET_FREIGABEN,
  PAKET_MERKMALE,
  paketZustand,
} from "../server/lib/paketstand.mjs";
import {
  TARIF_FEHLERCODES,
  pruefeTarifZugriff,
  tarifDurchsetzungModus,
  tarifShadowEreignis,
} from "../server/lib/tarifzugriff.mjs";
import {
  tarifDurchsetzungBereitschaft,
  tarifShadowAuswertung,
  tarifShadowZaehler,
  tarifShadowZuruecksetzen,
  tarifStriktZaehler,
} from "../server/lib/tarif-weg.mjs";
import { LOHNARTEN_STD } from "../server/lib/lohnrechnung.mjs";
import { BETREIBER_LEER } from "../src/lib/fachlogik.js";
import { VERSION } from "../src/migration.js";

const HEUTE = "2027-01-15";
const JETZT_ISO = "2027-01-15T09:00:00.000Z";
const AM = "2026-12-10T09:00:00.000Z";

const TARIFE = Object.freeze(["basis", "pro", "enterprise", "corporate", "individual"]);
const Z5_PAKETE = Object.freeze([
  "industrie",
  "pflege",
  "sicherheit",
  "klinik",
  "ambulante_pflege",
  "logistik",
  "werk_objektschutz",
  "komplexe_wechselschicht",
]);
const ROLLEN = Object.freeze(["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"]);

const PAKET_ZU_FUNKTIONEN = Object.freeze({
  M1: ["sicherheit", "werk_objektschutz"],
  M2: ["sicherheit", "werk_objektschutz"],
  M3: ["sicherheit", "werk_objektschutz"],
  K1: ["sicherheit"],
  M4: ["pflege", "klinik"],
  M5: ["pflege", "klinik", "ambulante_pflege"],
  K2: ["pflege", "klinik"],
  tourenplan: ["ambulante_pflege"],
  lagerwellen: ["logistik"],
  revierkontrolle: ["werk_objektschutz"],
  wechselschicht: ["komplexe_wechselschicht"],
  M6: ["klinik", "komplexe_wechselschicht"],
  M7: ["klinik", "ambulante_pflege"],
  M8: ["klinik"],
  M9: ["klinik", "komplexe_wechselschicht"],
  K3: ["klinik"],
  M10: ["industrie", "logistik"],
  M11: ["industrie", "logistik"],
  M12: ["industrie", "logistik", "komplexe_wechselschicht"],
  K4: ["industrie"],
});

const PRO_ODER_PAKET = new Set(["qualifikationsmanagement", "qualifikation_ablauf", "fachkraftquote"]);
const PFLEGE_FAMILIE = new Set(["pflege", "klinik", "ambulante_pflege"]);
const PFLICHT_FUNKTIONEN = new Set(["arbzg", "dsgvo", "R7", "R8"]);
const PRO_FUNKTIONEN = new Set(["T6", "R4", "R6", "R12", "R13", "S4", "S5", "S6"]);
const ENT_FUNKTIONEN = new Set(["R14", "S11", "F8"]);
const INTEL_FUNKTIONEN = new Set(["R15", "R16"]);
const BR_FREI = new Set(["governance", "br-auswertung", "R6", "R15", "intelligence-steuerung"]);

const ALLE_MATRIX_FUNKTIONEN = Object.freeze([
  "arbzg", "dsgvo", "R7", "R8",
  "T6", "R4", "R6", "R12", "R13", "S4", "S5", "S6",
  "R14", "S11", "F8",
  "R15", "R16",
  "governance", "br-auswertung", "intelligence-steuerung",
  "qualifikationsmanagement", "qualifikation_ablauf", "fachkraftquote",
  ...Object.keys(PAKET_ZU_FUNKTIONEN),
]);

function erwartungMatrix(fn, tarif, paket, rolle) {
  const rang = TARIF_RANG_VOLL.indexOf(tarif);
  if (PFLICHT_FUNKTIONEN.has(fn)) return { erlaubt: true, code: null };
  if (rolle === "betriebsrat" && BR_FREI.has(fn)) return { erlaubt: true, code: null };
  if (fn === "governance" || fn === "br-auswertung" || PRO_FUNKTIONEN.has(fn)) {
    return rang >= 1
      ? { erlaubt: true, code: null }
      : { erlaubt: false, code: TARIF_FEHLERCODES.NICHT_ENTHALTEN };
  }
  if (ENT_FUNKTIONEN.has(fn)) {
    return rang >= 2
      ? { erlaubt: true, code: null }
      : { erlaubt: false, code: TARIF_FEHLERCODES.NICHT_ENTHALTEN };
  }
  if (fn === "intelligence-steuerung" || INTEL_FUNKTIONEN.has(fn)) {
    return { erlaubt: false, code: TARIF_FEHLERCODES.INTELLIGENCE_NICHT_GEBUCHT };
  }
  if (PRO_ODER_PAKET.has(fn)) {
    const ok = rang >= 1 || (paket !== null && PFLEGE_FAMILIE.has(paket));
    return ok
      ? { erlaubt: true, code: null }
      : { erlaubt: false, code: TARIF_FEHLERCODES.NICHT_ENTHALTEN };
  }
  if (Object.hasOwn(PAKET_ZU_FUNKTIONEN, fn)) {
    const erlaubt = paket !== null && PAKET_ZU_FUNKTIONEN[fn].includes(paket);
    return erlaubt
      ? { erlaubt: true, code: null }
      : { erlaubt: false, code: TARIF_FEHLERCODES.PAKET_NICHT_GEBUCHT };
  }
  throw new Error(`Unbekannte Testfunktion: ${fn}`);
}

const betreiber = {
  ...BETREIBER_LEER,
  firma: "Synth Tarifmatrix GmbH",
  anschrift: "Musterstraße 1\n00000 Prüfstadt",
  ustId: "DE000000000",
  iban: "DE00000000000000000000",
  steuersatz: 19,
  zahlungsziel: 14,
};

const person = (id, rolle = "mitarbeiter", einheitId = "e1") => ({
  id,
  vorname: "V",
  nachname: `N${id}`,
  rolle,
  bereich: "ALLE",
  status: "aktiv",
  geburtstag: "1985-01-01",
  qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId }],
});

const kiAllesAn = (funktionen = ["F1", "F2", "F3", "F5", "F6", "F8", "F13", "F15", "F16", "F17", "F18"]) => ({
  betrieb: { an: true, am: AM, vonRolle: "leitung", vonPerson: "l1" },
  betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung", vonPerson: "l1" },
  funktionen: Object.fromEntries(funktionen.map((f) => [f, { an: true, am: AM, vonRolle: "leitung", vonPerson: "l1" }])),
  planerSchalter: { an: true, am: AM, vonRolle: "leitung", vonPerson: "l1" },
  planerModus: { modus: "automatisch", am: AM, vonRolle: "leitung", vonPerson: "l1" },
});

const mandantBauen = (id, extra = {}) => ({
  id,
  name: `Matrix ${id}`,
  branche: "sicherheit",
  status: "aktiv",
  seit: "2026-10-01",
  kontakt: "kontakt@example.invalid",
  anschrift: "Testweg 1\n00000 Prüfstadt",
  tarif: "basis",
  preisversion: PREISVERSION_2027,
  preisversionZustimmungen: [],
  rabattGrund: 0,
  pakete: [],
  paketZustimmungen: [],
  paketGrundlage: [],
  preisgestaltung: {},
  standorte: [{ id: "s1", name: "Hauptsitz" }],
  einheiten: [{ id: "e1", name: "Team 1", standortId: "s1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
  qualifikationen: [],
  zyklus: { tage: ["F", "-", "-", "-", "-", "-", "-"] },
  anker: "2026-01-05",
  einstellungen: {
    ruhezeit: 11,
    maxFolge: 6,
    kiSteuerung: kiAllesAn(),
    ...einsatzOptInEinstellungen(),
  },
  personen: [
    person("l1", "leitung"),
    person("pl1", "planer"),
    person("sp1", "subplaner"),
    person("ma1", "mitarbeiter"),
    person("br1", "betriebsrat"),
  ],
  betriebsmittel: [{ id: "bm1", name: "Funk", art: "geraet", kennung: "F-1" }],
  abweichungen: {},
  abwesenheiten: [],
  erfassung: {},
  einstempeln: {},
  anfragen: [],
  nachrichten: [],
  bestaetigungen: [],
  protokoll: [],
  ...extra,
});

const dbMit = (m) => ({ version: VERSION, stand: 1, betreiber, tarife: [], protokoll: [], rechnungen: [], mandanten: [m] });

const lohnartenBeispiel = () => Object.fromEntries(Object.entries(LOHNARTEN_STD).map(([k, v]) => [
  k,
  { nr: k === "grund" ? "2000" : v.nr, text: v.text, quelle: "Tarifmatrix-Test" },
]));

describe("P29-W04 / 08.03: Vollständige reine Tarifzugriff-Matrix (5 Tarife × 8 Z5-Pakete × 5 Rollen)", () => {
  it("bestätigt alle 8 Z5-Pakete und TARIF_RANG_VOLL als Basis", () => {
    expect(TARIF_RANG_VOLL).toEqual(TARIFE);
    expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual([...Z5_PAKETE].sort());
    for (const pid of Z5_PAKETE) {
      expect(paketZustand(pid), pid).toBe(5);
      expect(Object.hasOwn(PAKET_MERKMALE, pid), pid).toBe(true);
    }
    expect(tarifDurchsetzungModus({})).toBe("protokoll");
  });

  it("liefert 0 False Positives & 0 False Negatives über alle 17.550 Matrix-Zellen (protokoll & strikt)", () => {
    const paketStaende = [null, ...Z5_PAKETE];
    let geprueft = 0;
    for (const fn of ALLE_MATRIX_FUNKTIONEN) {
      for (const tarif of TARIFE) {
        for (const paket of paketStaende) {
          const betrieb = {
            id: "m-mat",
            tarif,
            preisversion: PREISVERSION_2027,
            pakete: paket ? [paket] : [],
          };
          for (const rolle of ROLLEN) {
            const soll = erwartungMatrix(fn, tarif, paket, rolle);
            const label = `${fn}|${tarif}|${paket || "ohne"}|${rolle}`;

            const pErg = pruefeTarifZugriff({
              betrieb,
              funktionsNr: fn,
              stichtag: HEUTE,
              rolle,
              durchsetzung: "protokoll",
            });
            expect(pErg.erlaubt, `protokoll erlaubt ${label}`).toBe(true);
            expect(pErg.blockiert, `protokoll blockiert ${label}`).toBe(false);
            expect(pErg.status, `protokoll status ${label}`).toBe(200);
            expect(pErg.waereBlockiert, `protokoll waereBlockiert ${label}`).toBe(!soll.erlaubt);
            const ev = tarifShadowEreignis(pErg, { pfad: "/api/matrix", rolle });
            if (soll.erlaubt) {
              expect(ev, `protokoll shadow null ${label}`).toBeNull();
            } else {
              expect(pErg.pruefStatus, `protokoll pruefStatus ${label}`).toBe(403);
              expect(pErg.code, `protokoll code ${label}`).toBe(soll.code);
              expect(ev, `protokoll shadow obj ${label}`).toMatchObject({
                ereignis: "tarif-shadow-waere-blockiert",
                funktionsNr: fn,
                code: soll.code,
                tarif,
                durchsetzung: "protokoll",
                rolle,
              });
            }

            const sErg = pruefeTarifZugriff({
              betrieb,
              funktionsNr: fn,
              stichtag: HEUTE,
              rolle,
              durchsetzung: "strikt",
            });
            expect(sErg.erlaubt, `strikt erlaubt ${label}`).toBe(soll.erlaubt);
            expect(sErg.blockiert, `strikt blockiert ${label}`).toBe(!soll.erlaubt);
            expect(sErg.status, `strikt status ${label}`).toBe(soll.erlaubt ? 200 : 403);
            expect(sErg.code, `strikt code ${label}`).toBe(soll.code);
            geprueft += 1;
          }
        }
      }
    }
    expect(geprueft).toBe(ALLE_MATRIX_FUNKTIONEN.length * TARIFE.length * paketStaende.length * ROLLEN.length);
  });

  it("deckt Randfälle ab: Kündigung, Mehrfachpaket, Alias-Parität, Bestandsschutz, Pilot, Override, Priority-Sperre & business-Alias", () => {
    // Gemeinsames Modul mit gekündigtem Erstpaket und aktivem Zweitpaket bleibt erlaubt.
    const doppelt = {
      id: "m-dup",
      tarif: "basis",
      preisversion: PREISVERSION_2027,
      pakete: ["sicherheit", "werk_objektschutz"],
      preisgestaltung: {
        paketKuendigungen: { sicherheit: { bis: "2026-12", zum: "2027-01", von: "Betreiber", datum: "2026-12-10" } },
      },
    };
    expect(pruefeTarifZugriff({ betrieb: doppelt, funktionsNr: "M2", stichtag: HEUTE, durchsetzung: "strikt" }).erlaubt).toBe(true);
    expect(pruefeTarifZugriff({ betrieb: doppelt, funktionsNr: "K1", stichtag: HEUTE, durchsetzung: "strikt" }).code).toBe(TARIF_FEHLERCODES.PAKET_GEKUENDIGT);

    // Gekündigtes werk_objektschutz sperrt M2/M3/revierkontrolle ab zum-Monat, vorher erlaubt.
    const werkGek = {
      id: "m-wk",
      tarif: "basis",
      preisversion: PREISVERSION_2027,
      pakete: ["werk_objektschutz"],
      preisgestaltung: {
        paketKuendigungen: { werk_objektschutz: { bis: "2026-12", zum: "2027-01", von: "Betreiber", datum: "2026-12-10" } },
      },
    };
    expect(pruefeTarifZugriff({ betrieb: werkGek, funktionsNr: "M2", stichtag: "2026-12-31", durchsetzung: "strikt" }).erlaubt).toBe(true);
    expect(pruefeTarifZugriff({ betrieb: werkGek, funktionsNr: "M2", stichtag: HEUTE, durchsetzung: "strikt" }).code).toBe(TARIF_FEHLERCODES.PAKET_GEKUENDIGT);
    expect(pruefeTarifZugriff({ betrieb: werkGek, funktionsNr: "revierkontrolle", stichtag: HEUTE, durchsetzung: "strikt" }).code).toBe(TARIF_FEHLERCODES.PAKET_GEKUENDIGT);

    // Alias-Parität: pflegeeinrichtungen ↔ pflege, krankenhaus ↔ klinik.
    for (const [alias, fn] of [
      ["pflegeeinrichtungen", "M4"],
      ["pflegeeinrichtungen", "M5"],
      ["pflegeeinrichtungen", "fachkraftquote"],
      ["krankenhaus", "M4"],
      ["krankenhaus", "M5"],
      ["krankenhaus", "M6"],
      ["krankenhaus", "K2"],
    ]) {
      const r = pruefeTarifZugriff({
        betrieb: { id: "m-al", tarif: "basis", preisversion: PREISVERSION_2027, pakete: [alias] },
        funktionsNr: fn,
        stichtag: HEUTE,
        durchsetzung: "strikt",
      });
      expect(r.erlaubt, `${alias} -> ${fn}`).toBe(true);
    }

    // Bestandsschutz < 2026-12-21 erlaubt T6/S4 auf Alt-basis, aber neue Z5-Pakete gelten erst ab 2026-12-21.
    const alt = { id: "m-alt", tarif: "basis", preisversion: PREISVERSION_1219, pakete: ["werk_objektschutz"] };
    expect(pruefeTarifZugriff({ betrieb: alt, funktionsNr: "T6", stichtag: HEUTE, durchsetzung: "strikt" }).grund).toBe("bestandsschutz");
    expect(pruefeTarifZugriff({ betrieb: alt, funktionsNr: "M2", stichtag: HEUTE, durchsetzung: "strikt" }).code).toBe(TARIF_FEHLERCODES.PAKET_NICHT_GEBUCHT);

    // Pilot schaltet Intelligence und aktive gebuchte Pakete (inkl. werk_objektschutz -> M2) frei.
    const pilot = {
      id: "m-pil",
      tarif: "basis",
      preisversion: PREISVERSION_2027,
      pakete: ["werk_objektschutz"],
      preisgestaltung: { pilot: { seit: "2027-01-01", von: "Betreiber", grund: "Testbetrieb" } },
    };
    expect(pruefeTarifZugriff({ betrieb: pilot, funktionsNr: "R16", stichtag: HEUTE, durchsetzung: "strikt" }).grund).toBe("pilot-intelligence");
    expect(pruefeTarifZugriff({ betrieb: pilot, funktionsNr: "M2", stichtag: HEUTE, durchsetzung: "strikt" }).grund).toBe("pilot-paket");
    expect(pruefeTarifZugriff({ betrieb: pilot, funktionsNr: "S4", stichtag: HEUTE, durchsetzung: "strikt" }).erlaubt).toBe(false);

    // kundenOverride false gewinnt über gebuchtes Paket; aus & entfernen erlauben immer; Priority-Support gesperrt.
    const ovAus = { gueltigAb: "2027-01-01", gueltigBis: "2027-12-31", funktionsumfang: { M2: false } };
    expect(pruefeTarifZugriff({
      betrieb: { id: "m-ov", tarif: "basis", preisversion: PREISVERSION_2027, pakete: ["werk_objektschutz"] },
      funktionsNr: "M2",
      stichtag: HEUTE,
      kundenOverride: ovAus,
      durchsetzung: "strikt",
    }).erlaubt).toBe(false);
    expect(pruefeTarifZugriff({ betrieb: null, funktionsNr: "S4", stichtag: HEUTE, durchsetzung: "aus" }).erlaubt).toBe(true);
    expect(pruefeTarifZugriff({ betrieb: null, funktionsNr: "S4", stichtag: HEUTE, modus: "entfernen", durchsetzung: "strikt" }).erlaubt).toBe(true);
    expect(pruefeTarifZugriff({
      betrieb: { id: "m-pr", tarif: "individual", preisversion: PREISVERSION_2027, pakete: [] },
      funktionsNr: "support:priority",
      stichtag: HEUTE,
      rolle: "betriebsrat",
      kundenOverride: { gueltigAb: "2027-01-01", funktionsumfang: { "support:priority": true } },
      durchsetzung: "strikt",
    }).erlaubt).toBe(false);

    // Roher Tarifname "business" wird fail-closed abgewiesen (kanonische ID ist "pro").
    expect(pruefeTarifZugriff({
      betrieb: { id: "m-bus", tarif: "business", preisversion: PREISVERSION_2027, pakete: [] },
      funktionsNr: "S4",
      stichtag: HEUTE,
      durchsetzung: "strikt",
    }).erlaubt).toBe(false);
  });
});

describe("P29-W04 / 08.03: HTTP-Routen-Matrix (protokoll Header vs. strikt 403 & 0 False Positives)", () => {
  const WIRT = "127.0.0.1:3000";
  const ENV_KEYS = [
    "CENTRIC_TARIFDURCHSETZUNG",
    "CENTRIC_LOHNARTEN_EDITOR",
    "CENTRIC_LOHN_ZUSCHLAGSBASIS",
    "CENTRIC_LOHN_FREIGABE_PERSON",
    "CENTRIC_EINSATZ_AUSWERTUNG",
    "CENTRIC_ALTPLAN_VORSCHAU",
    "CENTRIC_VORGABEN_PROBELAUF",
    "CENTRIC_LEITSTAND_HINWEISE",
    "CENTRIC_KI_NOTSCHALTER",
  ];
  const envBackup = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

  let wurzel;
  let laden;
  let B;
  let daten;
  let kontoSchreiben;
  let ablageSchluessel;
  let sitzungAnlegen;
  let handlers;
  let nr = 0;
  /** @type {Record<string, { raum: string, mandantId: string, tokens: Record<string, string>, token2fa: string }>} */
  const ctx = {};

  const reqAuf = async (handler, pfad, { methode = "POST", rumpf, token, extra = {} } = {}) => {
    nr += 1;
    const kopf = {
      host: WIRT,
      origin: `http://${WIRT}`,
      "x-forwarded-for": `10.88.${Math.floor(nr / 250)}.${nr % 250}`,
      ...extra,
    };
    if (methode !== "GET") kopf["content-type"] = "application/json";
    if (token) kopf.authorization = `Bearer ${token}`;
    const res = await handler(new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers: kopf,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
    }), {});
    const roh = await res.text();
    let json = {};
    try { json = JSON.parse(roh); } catch { /* leer */ }
    return { status: res.status, headers: res.headers, json, roh };
  };

  async function raumAnlegen(key, mandantExtra) {
    const raum = `p29-w04-${key}`;
    const mandantId = `m-${key}`;
    await B.bestandSchreiben(laden(), raum, dbMit(mandantBauen(mandantId, mandantExtra)), { durch: "Pruefung" });
    const tokens = {};
    for (const [rolle, pid] of [
      ["leitung", "l1"],
      ["planer", "pl1"],
      ["subplaner", "sp1"],
      ["mitarbeiter", "ma1"],
      ["betriebsrat", "br1"],
    ]) {
      const code = `P29W-${key.slice(0, 4).toUpperCase().padEnd(4, "X")}-${rolle.slice(0, 2).toUpperCase()}01`;
      await kontoSchreiben(laden(), ablageSchluessel(code), {
        name: `${rolle}-${key}`,
        bestand: raum,
        rolle,
        person: pid,
        betrieb: 0,
        mandantId,
        angelegt: "2026-01-01T00:00:00.000Z",
      });
      const login = await reqAuf(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
      expect(login.status, `${key}/${rolle}: ${login.roh}`).toBe(200);
      tokens[rolle] = login.json.token;
    }
    const { token: token2fa } = await sitzungAnlegen({
      bestand: raum,
      name: `leitung2fa-${key}`,
      rolle: "leitung",
      person: "l1",
      betrieb: 0,
      mandantId,
      zweifaktor: true,
    }, 60 * 60 * 1000);
    ctx[key] = { raum, mandantId, tokens, token2fa };
  }

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-p29-w04-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = ["pfeffer", "p29", "w04", "nur", "zum", "pruefen", "0123456789"].join("-");
    process.env.CENTRIC_LOHNARTEN_EDITOR = "true";
    process.env.CENTRIC_LOHN_ZUSCHLAGSBASIS = "true";
    process.env.CENTRIC_LOHN_FREIGABE_PERSON = "true";
    process.env.CENTRIC_EINSATZ_AUSWERTUNG = "true";
    process.env.CENTRIC_ALTPLAN_VORSCHAU = "true";
    process.env.CENTRIC_VORGABEN_PROBELAUF = "true";
    process.env.CENTRIC_LEITSTAND_HINWEISE = "true";
    delete process.env.CENTRIC_TARIFDURCHSETZUNG;
    delete process.env.CENTRIC_KI_NOTSCHALTER;

    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) {
      schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    }
    B = await import("../server/lib/bestand.mjs");
    daten = (await import("../server/funktionen/daten.mjs")).default;
    ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));

    handlers = {
      einsatzauswertung: (await import("../server/funktionen/einsatzauswertung.mjs")).default,
      dienstmodell: (await import("../server/funktionen/dienstmodell.mjs")).dienstmodellBehandeln,
      schichtmodell: (await import("../server/funktionen/schichtmodell-analyse.mjs")).default,
      regelErklaerer: (await import("../server/funktionen/regel-erklaerer.mjs")).default,
      ausfallvorschlag: (await import("../server/funktionen/ausfallvorschlag.mjs")).default,
      erklaerer: (await import("../server/funktionen/erklaerer.mjs")).default,
      fragendaten: (await import("../server/funktionen/fragendaten.mjs")).default,
      gutachten: (await import("../server/funktionen/gutachten.mjs")).default,
      nachrichtenwerkstatt: (await import("../server/funktionen/nachrichtenwerkstatt.mjs")).default,
      planaenderungen: (await import("../server/funktionen/planaenderungen.mjs")).default,
      altplan: (await import("../server/funktionen/altplan.mjs")).altplanBehandeln,
      hilfe: (await import("../server/funktionen/hilfe.mjs")).default,
      governance: (await import("../server/funktionen/governance.mjs")).default,
    };

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(JETZT_ISO));

    for (const tarif of TARIFE) {
      await raumAnlegen(`t-${tarif}`, { tarif });
    }
    await raumAnlegen("p-sich", { tarif: "basis", pakete: ["sicherheit"] });
    await raumAnlegen("p-werk", { tarif: "basis", pakete: ["werk_objektschutz"] });
    await raumAnlegen("p-werk-gek", {
      tarif: "basis",
      pakete: ["werk_objektschutz"],
      preisgestaltung: {
        paketKuendigungen: { werk_objektschutz: { bis: "2026-12", zum: "2027-01", von: "Betreiber", datum: "2026-12-10" } },
      },
    });
    await raumAnlegen("intel", {
      tarif: "basis",
      preisgestaltung: {
        intelligence: {
          tarif: "assist",
          ab: "2027-01",
          zustimmung: { von: "Leitung", datum: "2026-12-22" },
        },
      },
    });
  }, 180000);

  afterEach(() => {
    delete process.env.CENTRIC_TARIFDURCHSETZUNG;
    tarifShadowZuruecksetzen();
  });

  afterAll(async () => {
    vi.useRealTimers();
    for (const k of ENV_KEYS) {
      if (envBackup[k] === undefined) delete process.env[k];
      else process.env[k] = envBackup[k];
    }
    preisCacheInvalidieren();
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("daten.mjs: Pro-Routen (S4/S6/R4/R12/R13), Enterprise-Route (R14) & BR-Route (R6) über alle 5 Tarife", async () => {
    const routen = [
      ["lohnarten", "/api/lohnarten", { lohnarten: lohnartenBeispiel() }, 1],
      ["zuschlagsbasis", "/api/zuschlagsbasis", { zuschlagsbasis: { nacht: "grundlohn" } }, 1],
      ["zuschlagsregeln", "/api/zuschlagsregeln", { zuschlaege: [] }, 1],
      ["monatsabschluss", "/api/monatsabschluss", { aktion: "abschliessen", monat: "2026-12" }, 1],
      ["planer-vorschlag", "/api/planer-vorschlag", { ym: "2027-02" }, 1],
      ["planer-verbessern", "/api/planer-verbessern", { ym: "2027-02" }, 1],
      ["planer-auto-ausloesen", "/api/planer-auto-ausloesen", { ym: "2027-02" }, 1],
      ["leitstand-hinweise", "/api/leitstand-hinweise", { art: "abschluss", monat: "2026-12" }, 1],
      ["vorgaben-probelauf", "/api/vorgaben-probelauf", { ym: "2027-02" }, 2],
    ];

    for (const [name, pfad, body, minRang] of routen) {
      for (const tarif of TARIFE) {
        const erlaubt = TARIF_RANG_VOLL.indexOf(tarif) >= minRang;
        const token = ctx[`t-${tarif}`].tokens.leitung;

        delete process.env.CENTRIC_TARIFDURCHSETZUNG;
        const rProt = await reqAuf(daten, pfad, { token, rumpf: body });
        if (erlaubt) {
          expect(rProt.headers.get("x-centric-tarif-pruefung"), `${name}/${tarif} protokoll kein False-Positive`).toBeNull();
          expect(rProt.json.code, `${name}/${tarif} protokoll code`).not.toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
        } else {
          expect(rProt.status, `${name}/${tarif} protokoll nicht blockiert`).not.toBe(403);
          if (rProt.status < 400) {
            expect(rProt.headers.get("x-centric-tarif-pruefung"), `${name}/${tarif} protokoll header`).toBe("waere-blockiert");
          }
        }

        process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
        const rStrikt = await reqAuf(daten, pfad, { token, rumpf: body });
        if (erlaubt) {
          expect(rStrikt.json.code, `${name}/${tarif} strikt erlaubt`).not.toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
        } else {
          expect(rStrikt.status, `${name}/${tarif} strikt 403`).toBe(403);
          expect(rStrikt.json.code, `${name}/${tarif} strikt code`).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
          expect(rStrikt.json.ok, `${name}/${tarif} strikt ok`).toBe(false);
        }
      }
      // Betriebsrat hat R6 frei über alle 5 Tarife im strikt-Modus.
      process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
      const rBR = await reqAuf(daten, "/api/br-auswertung", { methode: "GET", token: ctx["t-basis"].tokens.betriebsrat });
      expect([200, 202]).toContain(rBR.status);
    }

    // entfernen-/Rückgängig-Wege bleiben auf basis im strikt-Modus frei (lohnfreigabe-recht, planer-rueckgaengig, planer-verbessern-rueckgaengig-liste).
    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
    expect((await reqAuf(daten, "/api/lohnfreigabe-recht", { token: ctx["t-basis"].token2fa, rumpf: { personId: "pl1", erteilen: true } })).status).toBe(403);
    expect((await reqAuf(daten, "/api/lohnfreigabe-recht", { token: ctx["t-basis"].token2fa, rumpf: { personId: "pl1", erteilen: false } })).json.code).not.toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
    expect((await reqAuf(daten, "/api/planer-rueckgaengig", { token: ctx["t-basis"].tokens.leitung, rumpf: { id: "fehlt" } })).json.code).not.toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
    expect((await reqAuf(daten, "/api/planer-verbessern-rueckgaengig-liste", { token: ctx["t-basis"].tokens.leitung, rumpf: { ym: "2027-02" } })).json.code).not.toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
  }, 15000);

  it("PUT /api/bestand (T6/R15): basis Header/403, pro+ frei, leitungPause/betriebsrat frei", async () => {
    for (const tarif of ["basis", "pro", "enterprise", "corporate", "individual"]) {
      const token = ctx[`t-${tarif}`].tokens.leitung;
      const g = await reqAuf(daten, "/api/bestand", { methode: "GET", token });
      const b = structuredClone(g.json.bestand);
      b.mandanten[0].betriebsmittel.push({ id: `bm-${tarif}`, name: "Gerät", art: "geraet", kennung: `K-${tarif}` });

      delete process.env.CENTRIC_TARIFDURCHSETZUNG;
      const rProt = await reqAuf(daten, "/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.json.etag, durch: "Test" } });
      expect(rProt.status, `PUT T6 ${tarif} protokoll`).toBe(200);
      if (tarif === "basis") {
        expect(rProt.headers.get("x-centric-tarif-pruefung")).toBe("waere-blockiert");
      } else {
        expect(rProt.headers.get("x-centric-tarif-pruefung")).toBeNull();
      }

      process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
      const g2 = await reqAuf(daten, "/api/bestand", { methode: "GET", token });
      const b2 = structuredClone(g2.json.bestand);
      b2.mandanten[0].betriebsmittel.push({ id: `bm2-${tarif}`, name: "Gerät2", art: "geraet", kennung: `K2-${tarif}` });
      const rStrikt = await reqAuf(daten, "/api/bestand", { methode: "PUT", token, rumpf: { bestand: b2, etag: g2.json.etag, durch: "Test" } });
      if (tarif === "basis") {
        expect(rStrikt.status).toBe(403);
        expect(rStrikt.json.code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
      } else {
        expect(rStrikt.status, `PUT T6 ${tarif} strikt`).toBe(200);
      }
    }

    // Pause setzen auf basis bleibt erlaubt (0 False Positives), danach Zustand sauber zurücksetzen.
    const basisRaum = ctx["t-basis"].raum;
    const basisSicherung = structuredClone((await B.bestandLesen(laden(), basisRaum)).bestand);
    try {
      process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
      const gP = await reqAuf(daten, "/api/bestand", { methode: "GET", token: ctx["t-basis"].tokens.leitung });
      const bP = structuredClone(gP.json.bestand);
      bP.mandanten[0].einstellungen.kiSteuerung.leitungPause = { aktiv: true, nr: 1, am: JETZT_ISO, vonRolle: "leitung", vonPerson: "l1" };
      const rPause = await reqAuf(daten, "/api/bestand", { methode: "PUT", token: ctx["t-basis"].tokens.leitung, rumpf: { bestand: bP, etag: gP.json.etag, durch: "Test" } });
      expect(rPause.status, rPause.roh).toBe(200);
    } finally {
      const cur = await B.bestandLesen(laden(), basisRaum);
      await B.bestandSchreiben(laden(), basisRaum, basisSicherung, { durch: "Test", erwarteterStand: cur.stand });
    }
  });

  it("M2/M3 (/api/wachbuch & /api/objektbericht): werk_objektschutz & sicherheit 0 False Positives, ohne/gekündigt blockiert", async () => {
    const faelle = [
      ["t-basis", "none", TARIF_FEHLERCODES.PAKET_NICHT_GEBUCHT],
      ["p-sich", "ok", null],
      ["p-werk", "ok", null],
      ["p-werk-gek", "gek", TARIF_FEHLERCODES.PAKET_GEKUENDIGT],
    ];
    for (const [key, typ, code] of faelle) {
      for (const rolle of ["leitung", "planer"]) {
        const token = ctx[key].tokens[rolle];
        delete process.env.CENTRIC_TARIFDURCHSETZUNG;
        const wbP = await reqAuf(daten, "/api/wachbuch", {
          token,
          rumpf: { datum: HEUTE, uhrzeit: "08:00", objektId: "o1", art: "kontrollgang", text: "Test" },
        });
        const obP = await reqAuf(daten, "/api/objektbericht?objekt=o1&von=2027-01-01&bis=2027-01-02", { methode: "GET", token });
        if (typ === "ok") {
          expect(wbP.headers.get("x-centric-tarif-pruefung"), `wb ${key}/${rolle} protokoll`).toBeNull();
          expect(obP.headers.get("x-centric-tarif-pruefung"), `ob ${key}/${rolle} protokoll`).toBeNull();
        } else {
          expect(wbP.headers.get("x-centric-tarif-pruefung"), `wb ${key}/${rolle} protokoll`).toBe("waere-blockiert");
          expect(obP.headers.get("x-centric-tarif-pruefung"), `ob ${key}/${rolle} protokoll`).toBe("waere-blockiert");
        }

        process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
        const wbS = await reqAuf(daten, "/api/wachbuch", {
          token,
          rumpf: { datum: HEUTE, uhrzeit: "08:00", objektId: "o1", art: "kontrollgang", text: "Test" },
        });
        const obS = await reqAuf(daten, "/api/objektbericht?objekt=o1&von=2027-01-01&bis=2027-01-02", { methode: "GET", token });
        if (typ === "ok") {
          expect(wbS.json.code, `wb ${key}/${rolle} strikt kein Tarifcode`).not.toBe(TARIF_FEHLERCODES.PAKET_NICHT_GEBUCHT);
          expect(wbS.json.code, `wb ${key}/${rolle} strikt kein Kündigungscode`).not.toBe(TARIF_FEHLERCODES.PAKET_GEKUENDIGT);
          expect(obS.json.code, `ob ${key}/${rolle} strikt kein Tarifcode`).not.toBe(TARIF_FEHLERCODES.PAKET_NICHT_GEBUCHT);
          expect(obS.json.code, `ob ${key}/${rolle} strikt kein Kündigungscode`).not.toBe(TARIF_FEHLERCODES.PAKET_GEKUENDIGT);
        } else {
          expect([wbS.status, wbS.json.code], `wb ${key}/${rolle} strikt`).toEqual([403, code]);
          expect([obS.status, obS.json.code], `ob ${key}/${rolle} strikt`).toEqual([403, code]);
        }
      }
    }
  });

  it("Enterprise-Routen (S11 /api/einsatzauswertung, F8 /api/dienstmodell/vergleichen & /api/schichtmodell-analyse)", async () => {
    for (const tarif of TARIFE) {
      const erlaubt = TARIF_RANG_VOLL.indexOf(tarif) >= 2;

      // S11 über alle erlaubten Rollen (leitung, planer, subplaner, mitarbeiter via ?nachweise=1)
      for (const rolle of ["leitung", "planer", "subplaner", "mitarbeiter"]) {
        const token = ctx[`t-${tarif}`].tokens[rolle];
        delete process.env.CENTRIC_TARIFDURCHSETZUNG;
        const eaP = await reqAuf(handlers.einsatzauswertung, "/api/einsatzauswertung?nachweise=1", { methode: "GET", token });
        expect(eaP.status, `EA ${tarif}/${rolle} protokoll`).toBe(200);
        expect(eaP.headers.get("x-centric-tarif-pruefung"), `EA ${tarif}/${rolle} header`).toBe(erlaubt ? null : "waere-blockiert");

        process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
        const eaS = await reqAuf(handlers.einsatzauswertung, "/api/einsatzauswertung?nachweise=1", { methode: "GET", token });
        expect(eaS.status, `EA ${tarif}/${rolle} strikt`).toBe(erlaubt ? 200 : 403);
        if (!erlaubt) expect(eaS.json.code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
      }

      // F8 /api/dienstmodell/vergleichen (leitung & planer)
      for (const rolle of ["leitung", "planer"]) {
        const token = ctx[`t-${tarif}`].tokens[rolle];
        delete process.env.CENTRIC_TARIFDURCHSETZUNG;
        const dmP = await reqAuf(handlers.dienstmodell, "/api/dienstmodell/vergleichen", { token, rumpf: { horizont: "vollzyklus" } });
        expect(dmP.status, `DM ${tarif}/${rolle} protokoll`).toBe(200);
        expect(dmP.headers.get("x-centric-tarif-pruefung"), `DM ${tarif}/${rolle} header`).toBe(erlaubt ? null : "waere-blockiert");

        process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
        const dmS = await reqAuf(handlers.dienstmodell, "/api/dienstmodell/vergleichen", { token, rumpf: { horizont: "vollzyklus" } });
        expect(dmS.status, `DM ${tarif}/${rolle} strikt`).toBe(erlaubt ? 200 : 403);
        if (!erlaubt) expect(dmS.json.code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
      }

      // F8 /api/schichtmodell-analyse (immer strikt 403 ohne Enterprise, auch bei Default protokoll)
      delete process.env.CENTRIC_TARIFDURCHSETZUNG;
      const f8 = await reqAuf(handlers.schichtmodell, "/api/schichtmodell-analyse", { token: ctx[`t-${tarif}`].tokens.leitung, rumpf: {} });
      expect(f8.status, `F8 ${tarif}`).toBe(erlaubt ? 200 : 403);
      if (!erlaubt) expect(f8.json.code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);
    }
  });

  it("R16 Intelligence-Routen (inkl. altplan 200 nicht_erkannt Header, mitarbeiter planaenderungen, hilfe & governance)", async () => {
    const kiRouten = [
      ["ausfallvorschlag", handlers.ausfallvorschlag, "/api/ausfallvorschlag", "/api/ausfallvorschlag/status", { ausfaelle: [] }, ["leitung", "planer"]],
      ["erklaerer", handlers.erklaerer, "/api/erklaerer", "/api/erklaerer/status", {}, ["leitung", "planer"]],
      ["fragendaten", handlers.fragendaten, "/api/fragendaten", "/api/fragendaten/status", { frage: "Besetzung heute?" }, ["leitung", "planer"]],
      ["gutachten", handlers.gutachten, "/api/gutachten", "/api/gutachten/status", { ym: "2027-02" }, ["leitung", "planer"]],
      ["nachrichtenwerkstatt", handlers.nachrichtenwerkstatt, "/api/nachrichtenwerkstatt", "/api/nachrichtenwerkstatt/status", {}, ["leitung", "planer"]],
      ["planaenderungen", handlers.planaenderungen, "/api/planaenderungen", "/api/planaenderungen/status", { zeitraum: { von: "2027-01-01", bis: "2027-01-07" } }, ["leitung", "planer", "mitarbeiter"]],
    ];

    for (const [name, fn, postPfad, statusPfad, body, rollen] of kiRouten) {
      for (const rolle of rollen) {
        // Ohne Intelligence-Abo: protokoll setzt Header, strikt blockiert mit INTELLIGENCE_NICHT_GEBUCHT.
        delete process.env.CENTRIC_TARIFDURCHSETZUNG;
        const stP = await reqAuf(fn, statusPfad, { methode: "GET", token: ctx["t-basis"].tokens[rolle] });
        expect(stP.status, `${name}/${rolle} status prot`).toBe(200);
        expect(stP.headers.get("x-centric-tarif-pruefung"), `${name}/${rolle} status header`).toBe("waere-blockiert");
        expect(stP.json.verfuegbar).toBe(true);

        process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
        const poS = await reqAuf(fn, postPfad, { token: ctx["t-basis"].tokens[rolle], rumpf: body });
        expect([poS.status, poS.json.code], `${name}/${rolle} post strikt`).toEqual([403, TARIF_FEHLERCODES.INTELLIGENCE_NICHT_GEBUCHT]);
        const stS = await reqAuf(fn, statusPfad, { methode: "GET", token: ctx["t-basis"].tokens[rolle] });
        expect(stS.status).toBe(200);
        expect(stS.json.verfuegbar).toBe(false);

        // Mit aktivem Intelligence-Abo: 0 False Positives in protokoll und strikt.
        delete process.env.CENTRIC_TARIFDURCHSETZUNG;
        const stOkP = await reqAuf(fn, statusPfad, { methode: "GET", token: ctx.intel.tokens[rolle] });
        expect(stOkP.status).toBe(200);
        expect(stOkP.headers.get("x-centric-tarif-pruefung"), `${name}/${rolle} intel header`).toBeNull();
        expect(stOkP.json.verfuegbar).toBe(true);

        process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
        const stOkS = await reqAuf(fn, statusPfad, { methode: "GET", token: ctx.intel.tokens[rolle] });
        expect(stOkS.status).toBe(200);
        expect(stOkS.json.verfuegbar).toBe(true);
      }
    }

    // F16/F17 Regel-Erklärer
    for (const [pfad, body] of [
      ["/api/regel-uebersetzen", { satz: "Maximal 5 Tage am Stück arbeiten." }],
      ["/api/regel-konflikte", {}],
    ]) {
      delete process.env.CENTRIC_TARIFDURCHSETZUNG;
      const pNo = await reqAuf(handlers.regelErklaerer, pfad, { token: ctx["t-basis"].tokens.leitung, rumpf: body });
      expect(pNo.status).toBe(200);
      expect(pNo.headers.get("x-centric-tarif-pruefung")).toBe("waere-blockiert");

      const pOk = await reqAuf(handlers.regelErklaerer, pfad, { token: ctx.intel.tokens.leitung, rumpf: body });
      expect(pOk.status).toBe(200);
      expect(pOk.headers.get("x-centric-tarif-pruefung")).toBeNull();

      process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
      const sNo = await reqAuf(handlers.regelErklaerer, pfad, { token: ctx["t-basis"].tokens.leitung, rumpf: body });
      expect([sNo.status, sNo.json.code]).toEqual([403, TARIF_FEHLERCODES.INTELLIGENCE_NICHT_GEBUCHT]);
      expect((await reqAuf(handlers.regelErklaerer, pfad, { token: ctx.intel.tokens.leitung, rumpf: body })).status).toBe(200);
    }

    // Altplan-Vorschau: auch 200 { status: "nicht_erkannt" } trägt waere-blockiert im protokoll-Modus.
    delete process.env.CENTRIC_TARIFDURCHSETZUNG;
    const apP = await reqAuf(handlers.altplan, "/api/altplan-vorschau", { token: ctx["t-basis"].tokens.leitung, rumpf: { tabelle: [["Spalte"]] } });
    expect(apP.status).toBe(200);
    expect(apP.json.status).toBe("nicht_erkannt");
    expect(apP.headers.get("x-centric-tarif-pruefung")).toBe("waere-blockiert");
    const apOk = await reqAuf(handlers.altplan, "/api/altplan-vorschau", { token: ctx.intel.tokens.leitung, rumpf: { tabelle: [["Spalte"]] } });
    expect(apOk.status).toBe(200);
    expect(apOk.headers.get("x-centric-tarif-pruefung")).toBeNull();
    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
    const apS = await reqAuf(handlers.altplan, "/api/altplan-vorschau", { token: ctx["t-basis"].tokens.leitung, rumpf: { tabelle: [["Spalte"]] } });
    expect([apS.status, apS.json.code]).toEqual([403, TARIF_FEHLERCODES.INTELLIGENCE_NICHT_GEBUCHT]);

    // Hilfe (deterministische Suche) und Governance bleiben für berechtigte Rollen im strikt-Modus auf basis frei.
    for (const rolle of ROLLEN) {
      const h = await reqAuf(handlers.hilfe, "/api/hilfe/frage", { token: ctx["t-basis"].tokens[rolle], rumpf: { frage: "Wie plane ich?" } });
      expect(h.status, `hilfe ${rolle}`).toBe(200);
    }
    for (const rolle of ["leitung", "planer", "betriebsrat"]) {
      const g = await reqAuf(handlers.governance, "/api/governance", { methode: "GET", token: ctx["t-basis"].tokens[rolle] });
      expect(g.status, `governance ${rolle}`).toBe(200);
      expect(g.headers.get("x-centric-tarif-pruefung")).toBeNull();
    }
  });

  it("Shadow-Telemetrie & Bereitschaftsprüfung: 0 False Positives bei erlaubten Zugriffen, PII-freie Zählung bei Verstößen", async () => {
    tarifShadowZuruecksetzen();
    delete process.env.CENTRIC_TARIFDURCHSETZUNG;

    // Erlaubter Zugriff (enterprise auf dienstmodell) -> 0 Shadow-Befunde -> bereit === true.
    const okRes = await reqAuf(handlers.dienstmodell, "/api/dienstmodell/vergleichen", {
      token: ctx["t-enterprise"].tokens.leitung,
      rumpf: { horizont: "vollzyklus" },
    });
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("x-centric-tarif-pruefung")).toBeNull();
    expect(tarifShadowZaehler()).toEqual({});
    expect(tarifDurchsetzungBereitschaft([], {
      zaehler: tarifShadowZaehler(),
      durchsetzung: "protokoll",
      beobachtungsTage: 14,
      betreiberFreigabe: true,
    }).bereit).toBe(true);

    // Nicht erlaubter Zugriff (basis auf dienstmodell) -> 1 Shadow-Befund -> bereit === false, keine Mandanten-/Personendaten.
    const badRes = await reqAuf(handlers.dienstmodell, "/api/dienstmodell/vergleichen", {
      token: ctx["t-basis"].tokens.leitung,
      rumpf: { horizont: "vollzyklus" },
    });
    expect(badRes.status).toBe(200);
    expect(badRes.headers.get("x-centric-tarif-pruefung")).toBe("waere-blockiert");
    const zaehler = tarifShadowZaehler();
    expect(zaehler["F8|TARIF_FUNKTION_NICHT_ENTHALTEN|basis"]).toBe(1);
    const ausw = tarifShadowAuswertung([], { zaehler, durchsetzung: "protokoll" });
    expect(ausw.befundeImFenster).toBe(true);
    expect(JSON.stringify(ausw)).not.toMatch(/m-t-basis|"l1"|"person"|"mandantId"/);
    expect(tarifDurchsetzungBereitschaft([], {
      zaehler,
      durchsetzung: "protokoll",
      beobachtungsTage: 14,
      betreiberFreigabe: true,
    }).fehlend).toContain("SHADOW_BEFUNDE_OFFEN");
  });

  it("W9-A5: Strikt-Abweisungen (403) erscheinen additiv in striktAbgewiesen ohne PII und ohne shadow-Befunde zu verfaelschen", async () => {
    const vorher = process.env.CENTRIC_TARIFDURCHSETZUNG;
    tarifShadowZuruecksetzen();
    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
    try {
      const blockedRes = await reqAuf(handlers.dienstmodell, "/api/dienstmodell/vergleichen", {
        token: ctx["t-basis"].tokens.leitung,
        rumpf: { horizont: "vollzyklus" },
      });
      expect(blockedRes.status).toBe(403);
      expect(tarifShadowZaehler()).toEqual({});
      const strikt = tarifStriktZaehler();
      expect(strikt["F8|TARIF_FUNKTION_NICHT_ENTHALTEN|basis"]).toBe(1);
      const spur = [
        {
          zeit: "2027-01-15T10:00:00Z",
          ausgang: "abgewiesen",
          weg: "/api/dienstmodell/vergleichen",
          rolle: "leitung",
          zusatz: "Tarifzugriff F8 (TARIF_FUNKTION_NICHT_ENTHALTEN)",
        },
        {
          zeit: "2027-01-15T10:01:00Z",
          ausgang: "abgewiesen",
          weg: "/api/dienstmodell/vergleichen",
          rolle: "leitung",
          zusatz: "Tarifzugriff F8 (TARIFPRUEFUNG_NICHT_VERFUEGBAR)",
        },
      ];
      const ausw = tarifShadowAuswertung(spur, {
        zaehler: tarifShadowZaehler(),
        striktZaehler: strikt,
        durchsetzung: "strikt",
      });
      expect(ausw.befundeImFenster).toBe(false);
      expect(ausw.gesamt).toBe(0);
      expect(ausw.striktAbgewiesen.gesamt).toBe(1);
      expect(ausw.striktAbgewiesen.prozessZaehler.gesamt).toBe(1);
      expect(ausw.striktAbgewiesen.nachFunktion).toEqual([{ funktionsNr: "F8", anzahl: 1 }]);
      expect(ausw.striktAbgewiesen.prozessZaehler.nachTarif).toEqual([{ tarif: "basis", anzahl: 1 }]);
      expect(JSON.stringify(ausw)).not.toMatch(/m-t-basis|"l1"|"person"|"mandantId"/);
    } finally {
      if (vorher === undefined) delete process.env.CENTRIC_TARIFDURCHSETZUNG;
      else process.env.CENTRIC_TARIFDURCHSETZUNG = vorher;
      tarifShadowZuruecksetzen();
    }
  });
});
