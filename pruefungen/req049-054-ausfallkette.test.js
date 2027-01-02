// zeit-ok: Deterministische feste JETZT/DATUM-Uhren für Frist-, DST-, Claim- und Grenzprüfungen (REQ-049..054)
/* ==========================================================================
   W-OP-61 — Vollständige REQ-049..054-Testabdeckung (P0-C Ausfallkette)

   Testet `server/lib/ausfallkette.mjs` und `server/lib/ausfallkette-takt.mjs`
   direkt gegen die echte Datei-Ablage (`setJSONWennNeu`, `unterRaumsperre`,
   `bestandLesenStreng`, `bestandSchreiben`) — 0 Fach-Mocks:

   - REQ-049: Master-/Betriebs-Opt-in, Fail-Closed-Konfiguration (undefined, null,
              NaN, negative Fristen, Prototyp-Schlüssel), DST-Fristen, Datenschutz
              ohne Secret-/Klartext-Token-/PII-Leaks in Push, In-App, API & Protokoll
   - REQ-050: ArbZG-Ruhezeit (auch bei ungültiger Betriebseinstellung), Höchst-
              arbeitszeit/Folge/Wochengrenze, Qualifikationsabgleich, Live-Nach-
              prüfung (RB-5, Eigendienst, folgeHinderung) & nebenläufige Annahme
              (Race: genau 1 Gewinner, kein Doppel-Zuschlag, fehlt > 1)
   - REQ-051: Eskalationszeitpunkte, Ablehnung, Idempotenz, parallele Absage-Race
              (erwarteteVersion & Schutz vor Überschreiben von zustellung-Warte),
              Zustellfehler, Stopp nach BESETZT/UEBERNOMMEN/GELOEST_EXTERN/ABGEBROCHEN
   - REQ-052: Fairness (keine Abwertung nach Krankheit/Ablehnung/Notiz), Array-
              Order-unabhängiges FIFO-Tie-Breaking, Einheiten-/Pool-/Springer-Filter
   - REQ-053: Exakt 13 Zustände, strenge Übergangstabelle, mehrfacher Takt-Aufruf
              (idempotent), fail-closed ohne setJSONWennNeu, Active-/Stale-Claim-
              Recovery, Claim-Bereinigung, Pause/Fortsetzen mit Restfrist
   - REQ-054: Notfall-Parallelausschreibung nur mit expliziter Freigabe, Rollen-/
              Unit-Scoping, Fail-Closed bei deaktiviertem Betriebsschalter oder
              opt.an === false (kein 500 bei fortsetzen/notfall_oeffnen)
   ========================================================================== */
import { describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  AUSFALLKETTE_AN,
  AUSFALLKETTE_ZUSTAENDE as Z,
  ENDZUSTAENDE,
  ERLAUBTE_UEBERGAENGE,
  DRINGLICHKEIT_VORGABEN,
  SYSTEM_AKTEUR_VON,
  ausfallketteMasterAn,
  ausfallketteTaktMs,
  ausfallketteKonfig,
  ausfallketteSicht,
  istAusfallketteAktiv,
  systemAkteurFuer,
  zustandWechseln,
  bestimmeDringlichkeit,
  berechneFristBis,
  waehleRundenGroesse,
  kandidatPasstZurEinheit,
  erkenneUnterbesetzungen,
  berechneKandidatenRangliste,
  baueNeutraleAnfrageMitteilung,
  ketteAnlegen,
  sichtbareKetteFuerApi,
} from "../server/lib/ausfallkette.mjs";
import {
  AUSFALL_CLAIM_FRIST_MS,
  ketteSchluessel,
  warteSchluessel,
  claimSchluessel,
  bereinigeAusfallClaims,
  bauePlanungStatusMitteilungen,
  ketteStartenOderAktualisieren,
  ketteWeiterleiten,
  angebotZusagenInKette,
  angebotAbsagenInKette,
  aufZustellfehlerReagieren,
  ketteSteuernAktion,
  ausfallNachfassen,
} from "../server/lib/ausfallkette-takt.mjs";
import { besetzung } from "../server/lib/engine/plan.mjs";

const DATUM = "2099-09-15";
const VOR_DATUM = "2099-09-14";
const JETZT = new Date("2099-09-10T08:00:00.000Z");

const ZP = {
  zustellpruefungOk: true,
  zustellpruefungAm: "2099-09-01T09:00:00.000Z",
  zustellpruefungRef: "ZP-REQ-01",
};
const AK_AKTIV = { an: true, freigabeRef: "FG-REQ-SECRET-99", ...ZP };

let tmpDir;
let laden;
let B;
let raumNr = 0;

const person = (id, einheitId = "e1", rolle = "mitarbeiter", extra = {}) => ({
  id,
  vorname: `Vor${id}`,
  nachname: `Nach${id}`,
  rolle,
  bereich: einheitId,
  qualifikationen: [],
  eintritt: "2020-01-01",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId }],
  ...extra,
});

function basisBetrieb({
  personen,
  dienstarten,
  einheiten,
  standorte,
  qualifikationen = [],
  abweichungen = {},
  abwesenheiten = [],
  krankmeldungen = [],
  anfragen = [],
  monatsabschluss = undefined,
  akKonfig = AK_AKTIV,
  einstellungenExtra = {},
} = {}) {
  const einstellungen = {
    ruhezeit: 11,
    maxFolge: 6,
    maxNachtFolge: 4,
    ...einstellungenExtra,
    ...(akKonfig !== undefined ? { ausfallkette: akKonfig } : {}),
  };
  return {
    id: "m1",
    name: "REQ049-054 Testbetrieb",
    bundesland: "NW",
    standorte: standorte || [
      { id: "st1", name: "Standort Nord", bundesland: "NW" },
      { id: "st2", name: "Standort Süd", bundesland: "NW" },
    ],
    einheiten: einheiten || [
      { id: "e1", name: "Einheit Nord", standortId: "st1", pool: false },
      { id: "e1b", name: "Einheit Nord B", standortId: "st1", pool: false },
      { id: "e2", name: "Einheit Süd", standortId: "st2", pool: false },
      { id: "p0", name: "Springerpool Nord", standortId: "st1", pool: true },
    ],
    dienstarten: dienstarten || [
      { id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "S", name: "Spät", start: "14:00", ende: "22:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", nacht: true },
    ],
    qualifikationen,
    zyklus: { tage: ["-"] },
    anker: "2099-09-01",
    personen,
    abweichungen,
    abwesenheiten,
    krankmeldungen,
    erfassung: {},
    einstempeln: {},
    aenderungen: [],
    nachrichten: [],
    einspruenge: [],
    anfragen,
    freigaben: {},
    einstellungen,
    ...(monatsabschluss ? { monatsabschluss } : {}),
  };
}

async function neuerRaum(mandant) {
  const raum = `req049-054-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [mandant] }, { durch: "Pruefung-REQ049-054" });
  return raum;
}

const lies = (key) => laden().get(key, { type: "json" });
const MA = (raum, id, extra = {}) => ({ rolle: "mitarbeiter", person: id, bestand: raum, betrieb: 0, mandantId: "m1", ...extra });
const PL = (raum, id = "p1", extra = {}) => ({ rolle: "planer", person: id, bestand: raum, betrieb: 0, mandantId: "m1", ...extra });
const SV = (raum, id, extra = {}) => ({ rolle: "subplaner", person: id, bestand: raum, betrieb: 0, mandantId: "m1", ...extra });

beforeAll(async () => {
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-req049-054-test-0123456789abcdef";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
}, 60000);

beforeEach(async () => {
  tmpDir = await mkdtemp(path.join(tmpdir(), "centric-req049-054-"));
  process.env.CENTRIC_DATEN = tmpDir;
});

afterEach(async () => {
  if (tmpDir) await rm(tmpDir, { recursive: true, force: true });
  tmpDir = "";
});

describe("REQ-049 — Opt-in, Fail-Closed-Konfiguration, Fristen & Datenschutz/Audit-Spur", () => {
  it("erzwingt Master-Schalter default false sowie strikte env-Auswertung", () => {
    expect(AUSFALLKETTE_AN).toBe(false);
    expect(ausfallketteMasterAn({})).toBe(false);
    expect(ausfallketteMasterAn(null)).toBe(false);
    expect(ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: "TRUE" })).toBe(false);
    expect(ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: "1" })).toBe(false);
    expect(ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: true })).toBe(false);
    expect(ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: "false", AUSFALLKETTE_AN: "true" })).toBe(false);
    expect(ausfallketteMasterAn({ AUSFALLKETTE_AN: "true" })).toBe(true);
    expect(ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: "true" })).toBe(true);

    expect(ausfallketteTaktMs({})).toBe(30_000);
    expect(ausfallketteTaktMs({ CENTRIC_QA_MODUS: "1" })).toBe(500);
    expect(ausfallketteTaktMs({ CENTRIC_QA_MODUS: "1", CENTRIC_AUSFALLKETTE_TAKT_MS: "NaN" })).toBe(500);
    expect(ausfallketteTaktMs({ CENTRIC_QA_MODUS: "1", CENTRIC_AUSFALLKETTE_TAKT_MS: null })).toBe(500);
    expect(ausfallketteTaktMs({ CENTRIC_QA_MODUS: "1", CENTRIC_AUSFALLKETTE_TAKT_MS: "-50" })).toBe(200);
    expect(ausfallketteTaktMs({ CENTRIC_QA_MODUS: "1", CENTRIC_AUSFALLKETTE_TAKT_MS: "999999" })).toBe(30_000);
    expect(ausfallketteTaktMs({ CENTRIC_QA_MODUS: "1", CENTRIC_AUSFALLKETTE_TAKT_MS: "1200", AUSFALLKETTE_TAKT_MS: "2500" })).toBe(1200);
  });

  it("behandelt undefined, null, NaN, negative und unvollständige Konfigurationswerte fail-closed", () => {
    for (const wert of [undefined, null, {}, { an: true }, { an: true, freigabeRef: "   ", ...ZP }]) {
      const k = ausfallketteKonfig({ einstellungen: { ausfallkette: wert } });
      expect(k.an).toBe(false);
      expect(k.freigabeRef).toBeNull();
      expect(k.fristenMin).toEqual({
        normal: DRINGLICHKEIT_VORGABEN.normal.fristMin,
        dringend: DRINGLICHKEIT_VORGABEN.dringend.fristMin,
        kritisch: DRINGLICHKEIT_VORGABEN.kritisch.fristMin,
      });
    }
    const rand = ausfallketteKonfig({
      einstellungen: {
        ausfallkette: {
          an: true,
          freigabeRef: "FG-1",
          ...ZP,
          fristNormalMin: -30,
          fristDringendMin: Number.NaN,
          fristKritischMin: "15",
          notfallParallel: "true",
          notfallParallelMax: 1,
        },
      },
    });
    expect(rand.an).toBe(true);
    expect(rand.notfallParallel).toBe(false);
    expect(rand.notfallParallelMax).toBe(3);
    expect(rand.fristenMin).toEqual({ normal: 240, dringend: 60, kritisch: 15 });

    expect(ausfallketteKonfig({ einstellungen: { ausfallkette: { ...AK_AKTIV, notfallParallelMax: 11 } } }).notfallParallelMax).toBe(3);
    expect(ausfallketteKonfig({ einstellungen: { ausfallkette: { ...AK_AKTIV, notfallParallelMax: 2.5 } } }).notfallParallelMax).toBe(3);
    expect(ausfallketteKonfig({ einstellungen: { ausfallkette: { ...AK_AKTIV, notfallParallelMax: 5 } } }).notfallParallelMax).toBe(5);
    expect(istAusfallketteAktiv(basisBetrieb(), false)).toBe(false);
    expect(istAusfallketteAktiv(basisBetrieb({ akKonfig: { ...AK_AKTIV, zustellpruefungOk: false } }), true)).toBe(false);
    expect(istAusfallketteAktiv(basisBetrieb(), true)).toBe(true);

    expect(() => systemAkteurFuer("", "m1", "FG-1")).toThrow();
    expect(() => systemAkteurFuer("r1", "", "FG-1")).toThrow();
    expect(() => systemAkteurFuer("r1", "m1", "   ")).toThrow();
    expect(systemAkteurFuer("r1", "m1", " FG-1 ").von).toBe(SYSTEM_AKTEUR_VON);
  });

  it("sichert berechneFristBis & ketteAnlegen gegen negative, nicht-finite Fristen und Prototyp-Schlüssel ab", () => {
    const da = { start: "06:00", ende: "14:00" };
    const basisNormalIso = new Date(JETZT.getTime() + 240 * 60_000).toISOString();

    for (const ungueltig of [-60, 0, 4, 10081, Number.NaN, Number.POSITIVE_INFINITY, "abc", null, undefined]) {
      const ergebnis = berechneFristBis(DATUM, da, "normal", { fristenMin: { normal: ungueltig } }, JETZT);
      expect(ergebnis).toBe(basisNormalIso);
    }
    expect(berechneFristBis(DATUM, da, "toString", {}, JETZT)).toBe(basisNormalIso);
    expect(berechneFristBis(DATUM, da, "__proto__", { fristenMin: {} }, JETZT)).toBe(basisNormalIso);

    const kette = ketteAnlegen({
      id: "k-proto", raum: "r1", mandantId: "m1", datum: DATUM, dienstId: "F",
      soll: 1, fehlt: 1, ausloeser: "unbekannt", dringlichkeit: "toString", freigabeRef: "FG-1", jetzt: JETZT,
    });
    expect(kette.dringlichkeit).toBe("normal");
    expect(kette.ausloeser).toBe("planaenderung");

    // Dringlichkeitsgrenzen (< 12 h kritisch, 12..48 h dringend, > 48 h normal)
    const beginn = new Date("2099-09-15T04:00:00.000Z"); // 06:00 CEST
    expect(bestimmeDringlichkeit(DATUM, da, new Date(beginn.getTime() - 11 * 3600_000))).toBe("kritisch");
    expect(bestimmeDringlichkeit(DATUM, da, new Date(beginn.getTime() - 12 * 3600_000))).toBe("dringend");
    expect(bestimmeDringlichkeit(DATUM, da, new Date(beginn.getTime() - 48 * 3600_000))).toBe("dringend");
    expect(bestimmeDringlichkeit(DATUM, da, new Date(beginn.getTime() - 49 * 3600_000))).toBe("normal");

    // Deckelung vor Dienstbeginn (minRestVorBeginnMin = 10 min bei kritisch)
    const nah = new Date(beginn.getTime() - 15 * 60_000);
    expect(berechneFristBis(DATUM, da, "kritisch", { fristenMin: { kritisch: 30 } }, nah))
      .toBe(new Date(beginn.getTime() - 10 * 60_000).toISOString());

    // DST-Sommerzeit (CEST +02:00): 06:00 lokal = 04:00 UTC
    const dstCheck = new Date("2099-07-15T03:30:00.000Z");
    expect(berechneFristBis("2099-07-15", da, "kritisch", { fristenMin: { kritisch: 60 } }, dstCheck))
      .toBe("2099-07-15T03:50:00.000Z");
  });

  it("erkennt nur bestätigte, offene Unterbesetzungen und leakt weder PII noch Geheimnisse", async () => {
    const m = basisBetrieb({
      personen: [
        person("x1", "e1", "mitarbeiter", { vorname: "Erika", nachname: "Ausfallname" }),
        person("k1", "e1"),
        person("p1", "e1", "planer", { imSchichtdienst: false }),
        person("s1", "e1", "subplaner", { imSchichtdienst: false }),
      ],
      abweichungen: { [`x1|${DATUM}`]: "F" },
      krankmeldungen: [{ id: "km1", personId: "x1", von: DATUM, bis: DATUM, status: "eingegangen" }],
    });
    // RB-5: unbestätigte Krankmeldung erzeugt keine Lücke für die betroffene Person
    expect(erkenneUnterbesetzungen(m, { heute: "2099-09-10", tage: 10, personId: "x1" })).toEqual([]);
    expect(erkenneUnterbesetzungen(m, { heute: "2026-02-31", tage: 5 })).toEqual([]);

    const mBestaetigt = {
      ...m,
      abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
    };
    const mZu = { ...mBestaetigt, monatsabschluss: { "2099-09": { abgeschlossen: true } } };
    expect(erkenneUnterbesetzungen(mZu, { heute: "2099-09-10", tage: 10, personId: "x1" })).toEqual([]);

    const funde = erkenneUnterbesetzungen(mBestaetigt, { heute: "2099-09-10", tage: 10, personId: "x1", ausloeser: "krankmeldung_endgueltig" });
    expect(funde).toHaveLength(1);
    expect(funde[0]).toMatchObject({ datum: DATUM, dienstId: "F", einheitId: "e1", fehlt: 1 });

    // Start + Push-/In-App-/Protokoll-/API-Sicht frei von PII, Krankheitsbegriffen & Secrets
    const raum = await neuerRaum(mBestaetigt);
    const protokollZeilen = [];
    const pushEvents = [];
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "krankmeldung_endgueltig", ausfallPersonId: "x1", jetzt: JETZT,
      opt: {
        an: true,
        protokoll: (z) => protokollZeilen.push(z),
        sendePush: async (p) => { pushEvents.push(p); return { ok: true }; },
      },
    });
    expect(start.kette.status).toBe(Z.WARTET_ANTWORT);
    const mNach = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    const inApp = mNach.nachrichten.filter((n) => n.id.startsWith("n-ausfall-"));
    expect(inApp).toHaveLength(1);
    expect(pushEvents).toHaveLength(1);
    expect(protokollZeilen.length).toBeGreaterThanOrEqual(2);

    for (const quelle of [JSON.stringify(inApp), JSON.stringify(pushEvents), JSON.stringify(protokollZeilen)]) {
      expect(quelle.toLowerCase()).not.toContain("krank");
      expect(quelle).not.toContain("Erika");
      expect(quelle).not.toContain("Ausfallname");
      expect(quelle).not.toContain("FG-REQ-SECRET-99");
      expect(quelle).not.toContain("\"x1\"");
    }

    const mitteilungDirekt = baueNeutraleAnfrageMitteilung({
      kette: start.kette,
      personId: "k1",
      da: m.dienstarten[0],
      fristBis: start.kette.fristBis,
      anfrageId: "ak-test1",
    });
    expect(JSON.stringify(mitteilungDirekt.push).toLowerCase()).not.toContain("früh");
    expect(JSON.stringify(mitteilungDirekt.nachricht)).toContain("Uhr");

    const apiSicht = sichtbareKetteFuerApi(start.kette, { voll: true });
    expect(apiSicht.ausfallPersonId).toBeUndefined();
    expect(apiSicht.ausloeser).toBe("abwesenheit");
    expect(apiSicht.verlauf.every((e) => !String(e.grund || "").toLowerCase().includes("krank"))).toBe(true);

    const statusMsgs = bauePlanungStatusMitteilungen(mBestaetigt, { ...start.kette, status: Z.ESKALIERT }, "2099-09-10");
    expect(statusMsgs.ids.length).toBeGreaterThan(0);
    expect(JSON.stringify(statusMsgs.mandant.nachrichten).toLowerCase()).not.toContain("krank");
    expect(JSON.stringify(statusMsgs.mandant.nachrichten)).not.toContain("Erika");

    // Rollenfilter für einstellungen.ausfallkette
    const einstellung = { ruhezeit: 11, ausfallkette: AK_AKTIV };
    expect(ausfallketteSicht(einstellung, "mitarbeiter").ausfallkette).toBeUndefined();
    expect(ausfallketteSicht(einstellung, "betriebsrat").ausfallkette).toBeUndefined();
    expect(ausfallketteSicht(einstellung, "subplaner").ausfallkette).toEqual({ an: true, notfallParallel: false });
    expect(ausfallketteSicht(einstellung, "planer").ausfallkette.freigabeRef).toBe("FG-REQ-SECRET-99");
  });
});

describe("REQ-050 — ArbZG-Ruhezeit, Höchstarbeitszeit, Qualifikation & Nebenläufigkeit", () => {
  it("schließt Kandidaten mit Ruhezeitbruch (< 11 h), fehlender Qualifikation, Eigendienst, RB-5 und zu hoher Wochenlast aus", () => {
    const dienstarten = [
      { id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 }, mindestQual: { qSan: 1 } },
      { id: "S", name: "Spät", start: "14:00", ende: "22:00" },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", nacht: true },
    ];
    const personen = [
      person("x1", "e1", "mitarbeiter", { qualifikationen: ["qSan"] }),
      person("kRuhe", "e1", "mitarbeiter", { qualifikationen: ["qSan"] }),
      person("kOhneQual", "e1", "mitarbeiter", { qualifikationen: [] }),
      person("kEigen", "e1", "mitarbeiter", { qualifikationen: ["qSan"] }),
      person("kKrankOffen", "e1", "mitarbeiter", { qualifikationen: ["qSan"] }),
      person("kWoche", "e1", "mitarbeiter", { qualifikationen: ["qSan"] }),
      person("kOk", "e1", "mitarbeiter", { qualifikationen: ["qSan"] }),
    ];
    const m = basisBetrieb({
      dienstarten,
      personen,
      qualifikationen: [{ id: "qSan", name: "Sanitäter", harteSperre: true, ebene: "bund", bezug: "person" }],
      einstellungenExtra: { ruhezeit: -5, maxFolge: 3 },
      abweichungen: {
        [`x1|${DATUM}`]: "F",
        [`kRuhe|${VOR_DATUM}`]: "N", // endet 06:00 am DATUM -> 0 h Ruhe vor F
        [`kEigen|${DATUM}`]: "S",
        [`kWoche|2099-09-12`]: "F",
        [`kWoche|2099-09-13`]: "F",
        [`kWoche|2099-09-14`]: "F", // bereits 3 Tage in Folge -> maxFolge = 3
      },
      abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
      krankmeldungen: [{ id: "km-offen", personId: "kKrankOffen", von: DATUM, bis: DATUM, status: "eingegangen" }],
    });
    const liste = berechneKandidatenRangliste(m, DATUM, "F", {
      heute: "2099-09-10",
      ausfallPersonId: "x1",
      einheitId: "e1",
    });
    expect(liste.map((k) => k.personId)).toEqual(["kOk"]);
  });

  it("blockiert Zusage live bei zwischenzeitlicher offener Krankmeldung (RB-5) oder Eigendienst", async () => {
    const m = basisBetrieb({
      personen: [
        person("x1", "e1"),
        person("k1", "e1"),
        person("k2", "e1"),
        person("p1", "e1", "planer", { imSchichtdienst: false }),
      ],
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
    });
    const raum = await neuerRaum(m);
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const oa = start.kette.offeneAnfragen[0];

    // Zwischen Anfrage und Zusage tritt RB-5 offene Krankmeldung auf
    const mit = await B.bestandLesen(laden(), raum);
    const m0 = mit.bestand.mandanten[0];
    await B.bestandSchreiben(laden(), raum, {
      ...mit.bestand,
      mandanten: [{ ...m0, krankmeldungen: [{ id: "km-neu", personId: oa.personId, von: DATUM, bis: DATUM, status: "eingegangen" }] }],
    }, { erwarteterStand: mit.stand, durch: "Pruefung" });

    const r = await angebotZusagenInKette({
      store: laden(), sitzung: MA(raum, oa.personId), ketteId: start.kette.id, anfrageId: oa.anfrageId, jetzt: JETZT, opt: { an: true },
    });
    expect(r.status).toBe(409);
    expect(r.daten.code).toBe("befund-sperrt");
    expect(r.daten.regel).toBe("abwesenheit_offen");
    expect(r.kette.offeneAnfragen).toHaveLength(1);
    expect(r.kette.offeneAnfragen[0].personId).not.toBe(oa.personId);
  });

  it("lässt bei gleichzeitiger Annahme in notfall_parallel genau einen Kandidaten gewinnen (kein Doppel-Zuschlag)", async () => {
    const personen = [
      person("x1", "e1"),
      person("k1", "e1"),
      person("k2", "e1"),
      person("k3", "e1"),
      person("k4", "e1"),
      person("k5", "e1"),
      person("p1", "e1", "planer", { imSchichtdienst: false }),
    ];
    const m = basisBetrieb({
      personen,
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
      akKonfig: { ...AK_AKTIV, notfallParallel: true, notfallParallelMax: 5 },
    });
    const raum = await neuerRaum(m);
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true, notfallParallel: true },
    });
    expect(start.kette.offeneAnfragen).toHaveLength(5);

    const antworten = await Promise.all(start.kette.offeneAnfragen.map((oa) =>
      angebotZusagenInKette({
        store: laden(),
        sitzung: MA(raum, oa.personId),
        ketteId: start.kette.id,
        anfrageId: oa.anfrageId,
        jetzt: JETZT,
        opt: { an: true },
      })));
    const erfolge = antworten.filter((r) => r.status === 200);
    const absagen = antworten.filter((r) => r.status === 409);
    expect(erfolge).toHaveLength(1);
    expect(absagen).toHaveLength(4);
    expect(erfolge[0].kette.status).toBe(Z.BESETZT);
    expect(erfolge[0].kette.offeneAnfragen).toEqual([]);

    const mNach = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    expect(besetzung(mNach, DATUM).F.anzahl).toBe(1);
    expect(mNach.anfragen.filter((a) => a.status === "genehmigt")).toHaveLength(1);
    expect(mNach.anfragen.filter((a) => a.status === "abgelehnt")).toHaveLength(4);
    expect(mNach.einspruenge).toHaveLength(1);

    // Doppelte Zusage derselben Gewinnerperson liefert 409
    const gewinner = start.kette.offeneAnfragen.find((oa) => oa.personId === erfolge[0].kette.besetztDurch);
    const nochmal = await angebotZusagenInKette({
      store: laden(), sitzung: MA(raum, gewinner.personId), ketteId: start.kette.id, anfrageId: gewinner.anfrageId, jetzt: JETZT, opt: { an: true },
    });
    expect(nochmal.status).toBe(409);
  });

  it("hält Kette bei fehlt = 2 bis zur zweiten Zusage offen und führt besetztDurchListe", async () => {
    const m = basisBetrieb({
      personen: [
        person("x1", "e1"),
        person("x2", "e1"),
        person("k1", "e1"),
        person("k2", "e1"),
        person("k3", "e1"),
        person("p1", "e1", "planer", { imSchichtdienst: false }),
      ],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } }],
      abweichungen: { [`x1|${DATUM}`]: "F", [`x2|${DATUM}`]: "F" },
      abwesenheiten: [
        { id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM },
        { id: "ab2", personId: "x2", art: "krank", von: DATUM, bis: DATUM },
      ],
      akKonfig: { ...AK_AKTIV, notfallParallel: true, notfallParallelMax: 3 },
    });
    const raum = await neuerRaum(m);
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true, notfallParallel: true },
    });
    const [oa1, oa2] = start.kette.offeneAnfragen;
    const z1 = await angebotZusagenInKette({
      store: laden(), sitzung: MA(raum, oa1.personId), ketteId: start.kette.id, anfrageId: oa1.anfrageId, jetzt: JETZT, opt: { an: true },
    });
    expect(z1.status).toBe(200);
    expect(z1.kette.status).toBe(Z.WARTET_ANTWORT);
    expect(z1.kette.fehlt).toBe(1);

    const z2 = await angebotZusagenInKette({
      store: laden(), sitzung: MA(raum, oa2.personId), ketteId: start.kette.id, anfrageId: oa2.anfrageId, jetzt: JETZT, opt: { an: true },
    });
    expect(z2.status).toBe(200);
    expect(z2.kette.status).toBe(Z.BESETZT);
    expect(z2.kette.fehlt).toBe(0);
    expect(z2.kette.besetztDurchListe).toEqual([oa1.personId, oa2.personId]);
  });
});

describe("REQ-051 — Eskalation, Ablehnung, Idempotenz, parallele Absage-Race & Stopp-Bedingungen", () => {
  it("behandelt doppelte Ablehnung idempotent und eskaliert nach Erschöpfung mit neutralen Alternativen", async () => {
    const m = basisBetrieb({
      personen: [
        person("x1", "e1"),
        person("k1", "e1"),
        person("k2", "e1"),
        person("p1", "e1", "planer", { imSchichtdienst: false }),
      ],
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
    });
    const raum = await neuerRaum(m);
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const oa1 = start.kette.offeneAnfragen[0];
    const abs1 = await angebotAbsagenInKette({
      store: laden(), sitzung: MA(raum, oa1.personId), ketteId: start.kette.id, anfrageId: oa1.anfrageId, jetzt: JETZT, opt: { an: true },
    });
    expect(abs1.status).toBe(200);
    const abs2 = await angebotAbsagenInKette({
      store: laden(), sitzung: MA(raum, oa1.personId), ketteId: start.kette.id, anfrageId: oa1.anfrageId, jetzt: JETZT, opt: { an: true },
    });
    expect(abs2.status).toBe(404);

    // Kette wartet exakt bei k2 (nicht doppelt weitergesprungen)
    const kMid = await lies(ketteSchluessel(raum, "m1", start.kette.id));
    expect(kMid.status).toBe(Z.WARTET_ANTWORT);
    expect(kMid.runden).toHaveLength(2);
    const oa2 = kMid.offeneAnfragen[0];
    expect(oa2.personId).not.toBe(oa1.personId);

    // Endgültiger Zustellfehler an k2 eskaliert
    const esk = await aufZustellfehlerReagieren({
      store: laden(), raum, mandantId: "m1", ketteId: start.kette.id, anfrageId: oa2.anfrageId,
      jetzt: new Date(JETZT.getTime() + 1000), opt: { an: true },
    });
    expect(esk.kette.status).toBe(Z.ESKALIERT);
    expect(esk.kette.eskalation.alternativen.optionen).toContain("offene_schicht_ausschreiben");
    expect(await lies(warteSchluessel(raum, "m1", start.kette.id))).toBeNull();
  });

  it("schützt bei paralleler Ablehnung in notfall_parallel Folgerunde und zustellung-Warteauftrag (erwarteteVersion & Idempotenz)", async () => {
    const personen = [
      person("x1", "e1"),
      person("k1", "e1"),
      person("k2", "e1"),
      person("k3", "e1"),
      person("p1", "e1", "planer", { imSchichtdienst: false }),
    ];
    const m = basisBetrieb({
      personen,
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
      akKonfig: { ...AK_AKTIV, notfallParallel: true, notfallParallelMax: 2 },
    });
    const raum = await neuerRaum(m);
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true, notfallParallel: true },
    });
    const [oa1, oa2] = start.kette.offeneAnfragen;

    // Runde 2 (k3) meldet sofortigen endgültigen Zustellfehler
    const sendePush = async (p) => (p.personId === "k3"
      ? { ok: false, endgueltig: true, fehler: "unzustellbar" }
      : { ok: true });

    await Promise.all([
      angebotAbsagenInKette({
        store: laden(), sitzung: MA(raum, oa1.personId), ketteId: start.kette.id, anfrageId: oa1.anfrageId,
        jetzt: JETZT, opt: { an: true, sendePush },
      }),
      angebotAbsagenInKette({
        store: laden(), sitzung: MA(raum, oa2.personId), ketteId: start.kette.id, anfrageId: oa2.anfrageId,
        jetzt: JETZT, opt: { an: true, sendePush },
      }),
    ]);

    const kRunde2 = await lies(ketteSchluessel(raum, "m1", start.kette.id));
    const wRunde2 = await lies(warteSchluessel(raum, "m1", start.kette.id));
    expect(kRunde2.runden).toHaveLength(2);
    expect(kRunde2.offeneAnfragen[0].personId).toBe("k3");
    expect(wRunde2.grund).toBe("zustellung");
    expect(wRunde2.erwarteteVersion).toBe(kRunde2.version);

    // Auch ein direkter veralteter Aufruf ohne erwarteteVersion darf weder version erhöhen noch zustellung überschreiben
    const dup = await ketteWeiterleiten({
      store: laden(), raum, mandantId: "m1", ketteId: start.kette.id,
      grund: "ablehnung", anfrageId: oa1.anfrageId, jetzt: JETZT, opt: { an: true },
    });
    expect(dup.wartetAufRest).toBe(true);
    expect(dup.kette.version).toBe(kRunde2.version);
    const wNach = await lies(warteSchluessel(raum, "m1", start.kette.id));
    expect(wNach).toMatchObject({ grund: "zustellung", erwarteteVersion: kRunde2.version });

    const dupZust = await ketteWeiterleiten({
      store: laden(), raum, mandantId: "m1", ketteId: start.kette.id,
      grund: "zustellung", anfrageId: oa1.anfrageId, jetzt: JETZT, opt: { an: true },
    });
    expect(dupZust.wartetAufRest).toBe(true);
    expect(dupZust.kette.version).toBe(kRunde2.version);
    expect((await lies(warteSchluessel(raum, "m1", start.kette.id))).grund).toBe("zustellung");
  });

  it("R61-1: stellt Frist-Timer bei Race-Absage bereits entfernter Parallel-Anfrage wieder her und eskaliert bei Fristablauf", async () => {
    const m = basisBetrieb({
      personen: [
        person("x1", "e1"),
        person("k1", "e1"),
        person("k2", "e1"),
        person("p1", "e1", "planer", { imSchichtdienst: false }),
      ],
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
      akKonfig: { ...AK_AKTIV, notfallParallel: true, notfallParallelMax: 2 },
    });
    const raum = await neuerRaum(m);
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true, notfallParallel: true },
    });
    const kStand = await lies(ketteSchluessel(raum, "m1", start.kette.id));
    expect(kStand.offeneAnfragen).toHaveLength(2);

    // Simuliert Race: "ablehnung"-Warteauftrag hat den einzigen Frist-Timer überschrieben,
    // obwohl die anfrageId nicht mehr in offeneAnfragen steht (bereits entfernt).
    await laden().setJSON(warteSchluessel(raum, "m1", start.kette.id), {
      raum, mandantId: "m1", ketteId: start.kette.id,
      grund: "ablehnung", erwarteteVersion: kStand.version,
      faelligAt: JETZT.toISOString(), anfrageId: "ak-bereits-entfernt",
    });

    const raceErg = await ketteWeiterleiten({
      store: laden(), raum, mandantId: "m1", ketteId: start.kette.id,
      grund: "ablehnung", anfrageId: "ak-bereits-entfernt", jetzt: JETZT, opt: { an: true },
    });
    expect(raceErg.wartetAufRest).toBe(true);
    expect(raceErg.kette.version).toBe(kStand.version);
    const wRestored = await lies(warteSchluessel(raum, "m1", start.kette.id));
    expect(wRestored).toMatchObject({ grund: "frist", faelligAt: kStand.fristBis, erwarteteVersion: kStand.version });

    // Nach Fristablauf läuft die Kette über ausfallNachfassen sauber weiter (kein dauerhaftes Hängen / C-01).
    const nachFrist = new Date(Date.parse(kStand.fristBis) + 1000);
    const nf = await ausfallNachfassen(laden(), { jetzt: nachFrist, opt: { an: true } });
    expect(nf.bearbeitet).toBe(1);
    const kEnde = await lies(ketteSchluessel(raum, "m1", start.kette.id));
    expect(kEnde.status).toBe(Z.ESKALIERT);
  });

  it("stoppt Weiterleitung nach Besetzung, Abbruch, externer Lösung sowie Tageswechsel/Monatsabschluss", async () => {
    const m = basisBetrieb({
      personen: [person("x1", "e1"), person("k1", "e1"), person("k2", "e1"), person("p1", "e1", "planer", { imSchichtdienst: false })],
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
    });
    // Abbruch
    const rAbb = await neuerRaum(m);
    const sAbb = await ketteStartenOderAktualisieren({
      store: laden(), raum: rAbb, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    expect((await ketteSteuernAktion({ store: laden(), sitzung: PL(rAbb), ketteId: sAbb.kette.id, aktion: "abbrechen", jetzt: JETZT })).status).toBe(200);
    const wAbb = await ketteWeiterleiten({ store: laden(), raum: rAbb, mandantId: "m1", ketteId: sAbb.kette.id, grund: "frist", jetzt: new Date("2099-09-12T08:00:00Z"), opt: { an: true } });
    expect(wAbb.uebersprungen).toBe(true);
    expect(wAbb.kette.status).toBe(Z.ABGEBROCHEN);

    // Externe Lösung (Abwesenheit zurückgenommen)
    const rExt = await neuerRaum(m);
    const sExt = await ketteStartenOderAktualisieren({
      store: laden(), raum: rExt, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const mitExt = await B.bestandLesen(laden(), rExt);
    await B.bestandSchreiben(laden(), rExt, {
      ...mitExt.bestand,
      mandanten: [{ ...mitExt.bestand.mandanten[0], abwesenheiten: [] }],
    }, { erwarteterStand: mitExt.stand, durch: "Pruefung" });
    const wExt = await ketteWeiterleiten({ store: laden(), raum: rExt, mandantId: "m1", ketteId: sExt.kette.id, grund: "frist", jetzt: new Date("2099-09-12T08:00:00Z"), opt: { an: true } });
    expect(wExt.kette.status).toBe(Z.GELOEST_EXTERN);

    // Tageswechsel (datum < heute) bricht mit ABGEBROCHEN / vergangen ab
    const rTag = await neuerRaum(m);
    const sTag = await ketteStartenOderAktualisieren({
      store: laden(), raum: rTag, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const wTag = await ketteWeiterleiten({
      store: laden(), raum: rTag, mandantId: "m1", ketteId: sTag.kette.id,
      grund: "frist", jetzt: new Date("2099-09-16T08:00:00.000Z"), opt: { an: true },
    });
    expect(wTag.kette.status).toBe(Z.ABGEBROCHEN);
  });
});

describe("REQ-052 — Fairness, FIFO-Rotation & Einheiten-/Pool-Abgleich", () => {
  it("benachteiligt niemanden wegen Krankheit, Ablehnung oder Notiz und sortiert deterministisch per FIFO", () => {
    const personen = [
      person("x1", "e1"),
      person("kA", "e1", "mitarbeiter", { notiz: "hat oft abgesagt" }),
      person("kB", "e1"),
      person("kC", "e1"),
      person("kFremd", "e2"),
      person("kPool", "p0"),
      person("kSpringer", "e1b", "mitarbeiter", { springer: true }),
      person("kSpringerSued", "e2", "mitarbeiter", { springer: true }),
    ];
    const m = basisBetrieb({
      personen,
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [
        { id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM },
        { id: "abAlt", personId: "kA", art: "krank", von: "2099-08-01", bis: "2099-08-05" },
      ],
      anfragen: [
        { id: "alt-abg", personId: "kA", typ: "einsatz", status: "abgelehnt", von: "2099-08-10", bis: "2099-08-10", dienstId: "F" },
      ],
    });
    const rotation = new Map([
      ["kB", "2099-09-05T08:00:00.000Z"],
      ["kC", "2099-09-02T08:00:00.000Z"],
    ]);
    const r1 = berechneKandidatenRangliste(m, DATUM, "F", {
      heute: "2099-09-10", ausfallPersonId: "x1", letzteAnfrageJePerson: rotation, einheitId: "e1",
    }).map((k) => k.personId);
    const mGedreht = { ...m, personen: [...personen].reverse() };
    const r2 = berechneKandidatenRangliste(mGedreht, DATUM, "F", {
      heute: "2099-09-10", ausfallPersonId: "x1", letzteAnfrageJePerson: rotation, einheitId: "e1",
    }).map((k) => k.personId);

    expect(r1).toEqual(r2);
    expect(r1).not.toContain("x1"); // kollision-ok: feste Test-Personen-ID x1 aus dem lokalen Fixture
    expect(r1).not.toContain("kFremd");
    expect(r1).not.toContain("kSpringerSued");
    expect(r1).toContain("kPool");
    expect(r1).toContain("kSpringer");
    // kA wurde noch nie angefragt -> vor kC (02.09.) -> vor kB (05.09.)
    expect(r1.indexOf("kA")).toBeLessThan(r1.indexOf("kC"));
    expect(r1.indexOf("kC")).toBeLessThan(r1.indexOf("kB"));
    expect(kandidatPasstZurEinheit(m, personen.find((p) => p.id === "kFremd"), DATUM, "e1")).toBe(false);
    expect(kandidatPasstZurEinheit(m, personen.find((p) => p.id === "kPool"), DATUM, "e1")).toBe(true);
  });
});

describe("REQ-053 — 13 Zustände, Idempotenz bei mehrfachem Takt-Aufruf & Claim-Recovery", () => {
  it("erzwingt exakt 13 Zustände und fail-closed Übergangstabelle", () => {
    expect(Object.keys(Z)).toHaveLength(13);
    for (const end of ENDZUSTAENDE) {
      expect(ERLAUBTE_UEBERGAENGE[end]).toEqual([]);
      expect(() => zustandWechseln({ status: end, version: 1, verlauf: [] }, Z.WARTET_ANTWORT, { jetzt: JETZT })).toThrow();
    }
    expect(() => zustandWechseln({ status: "toString", version: 1, verlauf: [] }, Z.ERKANNT, { jetzt: JETZT })).toThrow();
    expect(() => zustandWechseln(null, Z.ERKANNT, { jetzt: JETZT })).toThrow();
  });

  it("ist bei mehrfachem ausfallNachfassen idempotent, fail-closed ohne setJSONWennNeu und recycelt Stale-Claims", async () => {
    const m = basisBetrieb({
      personen: [person("x1", "e1"), person("k1", "e1"), person("k2", "e1"), person("p1", "e1", "planer", { imSchichtdienst: false })],
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
    });
    const raum = await neuerRaum(m);
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    const k0 = start.kette;

    // Vor Fristablauf: 0 Änderungen
    const frueh = await ausfallNachfassen(laden(), { jetzt: new Date(Date.parse(k0.fristBis) - 1000), opt: { an: true } });
    expect(frueh.bearbeitet).toBe(0);

    // Ohne atomares setJSONWennNeu: fail-closed
    const basisStore = laden();
    const ohneAtom = {
      get: (k, o) => basisStore.get(k, o),
      setJSON: (k, v) => basisStore.setJSON(k, v),
      delete: (k) => basisStore.delete(k),
      list: (o) => basisStore.list(o),
    };
    const nachFrist = new Date(Date.parse(k0.fristBis) + 1000);
    const fc = await ausfallNachfassen(ohneAtom, { jetzt: nachFrist, opt: { an: true } });
    expect(fc.bearbeitet).toBe(0);
    expect(fc.uebersprungen).toBe(1);

    // Aktiver Claim blockiert doppelte Ausführung
    const cKey = claimSchluessel(raum, "m1", k0.id, k0.version);
    await laden().setJSON(cKey, { claimedAt: nachFrist.toISOString(), grund: "frist" });
    const aktiv = await ausfallNachfassen(laden(), { jetzt: new Date(nachFrist.getTime() + 10_000), opt: { an: true } });
    expect(aktiv.bearbeitet).toBe(0);

    // Stale-Claim wird nach AUSFALL_CLAIM_FRIST_MS atomar übernommen; zweiter Takt unmittelbar danach tut nichts mehr
    const staleJetzt = new Date(nachFrist.getTime() + AUSFALL_CLAIM_FRIST_MS + 1000);
    const rec1 = await ausfallNachfassen(laden(), { jetzt: staleJetzt, opt: { an: true } });
    expect(rec1.bearbeitet).toBe(1);
    const rec2 = await ausfallNachfassen(laden(), { jetzt: staleJetzt, opt: { an: true } });
    expect(rec2.bearbeitet).toBe(0);

    const kNach = await lies(ketteSchluessel(raum, "m1", k0.id));
    expect(kNach.runden).toHaveLength(2);
    expect(await lies(cKey)).toBeNull();

    // Verwaiste Claims werden bereinigt
    const verwaist = claimSchluessel(raum, "m1", "nicht-existent", 1);
    await laden().setJSON(verwaist, { claimedAt: "2090-01-01T00:00:00.000Z" });
    expect(await bereinigeAusfallClaims(laden(), { jetzt: staleJetzt })).toBeGreaterThanOrEqual(1);
    expect(await lies(verwaist)).toBeNull();
  });
});

describe("REQ-054 — Notfall-Parallelausschreibung & Fail-Closed-Steuerung bei deaktiviertem Betrieb", () => {
  it("erlaubt Parallelmodus nur bei expliziter Freigabe und respektiert notfallParallelMax", () => {
    expect(waehleRundenGroesse({ modus: "notfall_parallel" }, { notfallParallel: false, notfallParallelMax: 5 })).toBe(1);
    expect(waehleRundenGroesse({ modus: "sequenziell" }, { notfallParallel: true, notfallParallelMax: 5 })).toBe(1);
    expect(waehleRundenGroesse({ modus: "notfall_parallel" }, { notfallParallel: true, notfallParallelMax: 4 })).toBe(4);
  });

  it("blockiert fortsetzen und notfall_oeffnen fail-closed (409 statt 500), wenn Betriebsschalter aus oder opt.an === false ist", async () => {
    const m = basisBetrieb({
      personen: [person("x1", "e1"), person("k1", "e1"), person("k2", "e1"), person("p1", "e1", "planer", { imSchichtdienst: false }), person("sv2", "e2", "subplaner", { imSchichtdienst: false })],
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
      akKonfig: { ...AK_AKTIV, notfallParallel: true, notfallParallelMax: 3 },
    });
    const raum = await neuerRaum(m);
    const start = await ketteStartenOderAktualisieren({
      store: laden(), raum, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });

    // Rollen- & Unit-Scoping
    expect((await ketteSteuernAktion({ store: laden(), sitzung: MA(raum, "k1"), ketteId: start.kette.id, aktion: "notfall_oeffnen", jetzt: JETZT })).status).toBe(403);
    expect((await ketteSteuernAktion({ store: laden(), sitzung: SV(raum, "sv2"), ketteId: start.kette.id, aktion: "pause", jetzt: JETZT })).status).toBe(403);

    // Pause während Betrieb aktiv ist
    expect((await ketteSteuernAktion({ store: laden(), sitzung: PL(raum), ketteId: start.kette.id, aktion: "pause", jetzt: JETZT })).status).toBe(200);

    // Explizites opt.an === false blockiert fortsetzen & notfall_oeffnen
    const fortMasterAus = await ketteSteuernAktion({
      store: laden(), sitzung: PL(raum), ketteId: start.kette.id, aktion: "fortsetzen", jetzt: JETZT, opt: { an: false },
    });
    expect(fortMasterAus.status).toBe(409);
    expect(fortMasterAus.daten.code).toBe("ausfallkette-inaktiv");

    // Betrieb schaltet aus (an: false, freigabeRef entfernt) -> kein 500/Throw, sondern 409 ausfallkette-inaktiv
    const mit = await B.bestandLesen(laden(), raum);
    const m0 = mit.bestand.mandanten[0];
    await B.bestandSchreiben(laden(), raum, {
      ...mit.bestand,
      mandanten: [{ ...m0, einstellungen: { ...m0.einstellungen, ausfallkette: { an: false, notfallParallel: true } } }],
    }, { erwarteterStand: mit.stand, durch: "Pruefung" });

    const fortAus = await ketteSteuernAktion({
      store: laden(), sitzung: PL(raum), ketteId: start.kette.id, aktion: "fortsetzen", jetzt: JETZT,
    });
    expect(fortAus.status).toBe(409);
    expect(fortAus.daten.code).toBe("ausfallkette-inaktiv");

    const nfAus = await ketteSteuernAktion({
      store: laden(), sitzung: PL(raum), ketteId: start.kette.id, aktion: "notfall_oeffnen", jetzt: JETZT,
    });
    expect(nfAus.status).toBe(409);
    expect(nfAus.daten.code).toBe("ausfallkette-inaktiv");

    // Stoppen/Abbrechen bleibt trotz deaktiviertem Betriebsschalter möglich (200)
    const abbAus = await ketteSteuernAktion({
      store: laden(), sitzung: PL(raum), ketteId: start.kette.id, aktion: "abbrechen", jetzt: JETZT,
    });
    expect(abbAus.status).toBe(200);
    expect(abbAus.kette.status).toBe(Z.ABGEBROCHEN);

    // Auch Pause aus ESKALIERT -> Betrieb aus -> fortsetzen gibt 409 statt Throw in systemAkteurFuer
    const mEsk = basisBetrieb({
      personen: [person("x1", "e1"), person("p1", "e1", "planer", { imSchichtdienst: false })],
      abweichungen: { [`x1|${DATUM}`]: "F" },
      abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
    });
    const rEsk = await neuerRaum(mEsk);
    const sEsk = await ketteStartenOderAktualisieren({
      store: laden(), raum: rEsk, mandantId: "m1", datum: DATUM, dienstId: "F", einheitId: "e1",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT, opt: { an: true },
    });
    expect(sEsk.kette.status).toBe(Z.ESKALIERT);
    expect((await ketteSteuernAktion({ store: laden(), sitzung: PL(rEsk), ketteId: sEsk.kette.id, aktion: "pause", jetzt: JETZT })).status).toBe(200);
    const mitEsk = await B.bestandLesen(laden(), rEsk);
    const mEsk0 = mitEsk.bestand.mandanten[0];
    await B.bestandSchreiben(laden(), rEsk, {
      ...mitEsk.bestand,
      mandanten: [{ ...mEsk0, einstellungen: { ...mEsk0.einstellungen, ausfallkette: { an: false } } }],
    }, { erwarteterStand: mitEsk.stand, durch: "Pruefung" });
    const eskFort = await ketteSteuernAktion({
      store: laden(), sitzung: PL(rEsk), ketteId: sEsk.kette.id, aktion: "fortsetzen", jetzt: JETZT,
    });
    expect(eskFort.status).toBe(409);
    expect(eskFort.daten.code).toBe("ausfallkette-inaktiv");
  });
});
