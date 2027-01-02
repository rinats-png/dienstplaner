/* ==========================================================================
   FACHLICHE ABNAHMEN #7–#12 (Synthetische automatisierte Abnahmesuite)
   § 13 Operativer Master-Nachtrag / Interne Abnahme-Matrix (#14–#23):
     #7  Veröffentlichung & Freigaben (Plan-Publish, Entwurfsfilter, Lohnfreigabe, Mitbestimmung BR/MAV)
     #8  Änderungen veröffentlichter Pläne, Änderungsverfolgung & Konflikte (Sofortweg, Nachtrag, Stand)
     #9  Mobile-/Offline-Logik, Stempelpuffer & Fehler-/Ausnahmebehandlung (FIFO, Idempotenz, Anti-Manipulation)
     #10 Wiederherstellung / Restore-Integrität & Nach-Restore-Löschkonsistenz (Sicherung, Löschbuch, WR-4)
     #11 Export / DATEV & Abrechnung (Freeze Schema 3, CSV-Injection-Schutz, Korrekturrevision, Rechnungsausgang, SEPA-Adapter)
     #12 Vertrags- / Tarifzuordnung, Preisparität & Durchsetzung (2027-Tarife, Rabatte, Tarifgate, Pakete, Vertragsstatus)
   Nur synthetische Daten, isolierte tmp-Ablage, feste Uhrzeit (vi.setSystemTime), kein Netz.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { entwurfZellenHash, aufgeloesterMonat, planInhaltHash, pruefeEntwurfsmodell } from "../server/lib/entwurfsmodell.mjs";
import { veroeffentlichenAktion, abbildSchluessel } from "../server/lib/plan-veroeffentlichen.mjs";
import { sofortAktion } from "../server/lib/plan-sofort.mjs";
import { entwurfVerbergenFuer, istEntwurfstag, BR_ENTWURF_VERBERGEN } from "../server/lib/planfreigabe.mjs";
import {
  einzelrechtStand,
  betreiberFreigabeNoetig,
  widerrufeSetzen,
  buchGeneration,
} from "../server/lib/lohnfreigabe-person.mjs";
import {
  CENTRIC_MITBESTIMMUNG_WORKFLOW,
  GENEHMIGT_DURCH_ZEITABLAUF,
  vorgangErstellen,
  workflowUebergang,
  auflageErfuellen,
  fristStatusPruefen,
  pruefeWorkflowVerlauf,
} from "../server/lib/mitbestimmung-workflow.mjs";
import {
  ABWEICHUNG_VERGANGEN,
  NACHTRAG_GRUND_MAX,
  planNachtragPruefen,
  nachtragsfeldSetzen,
} from "../server/lib/plan-nachtrag.mjs";
import { nachtragGruende, nachtragLage } from "../src/lib/plan-nachtrag.js";
import { standSchreiben, standLesen, standBereinigen } from "../server/lib/aenderungsstand.mjs";
import * as PUF from "../src/stempelpuffer.js";
import { stempelEreignis, ereignisFinden } from "../server/lib/zeiterfassung.mjs";
import { kuerze, satzBei503, satzDerZugangsabsage } from "../src/lib/fehlertext.js";
import { fehlerBereinigen, vermerkBereinigen } from "../server/lib/fehlertext.mjs";
import {
  betriebsSicherung,
  betriebWiederherstellen,
  datenrettungFreigeben,
  datenrettungGueltig,
} from "../server/lib/sicherungen.mjs";
import * as WR4 from "../server/lib/betreiber-wiederherstellung.mjs";
import { istEinfrieren, datevAusFreeze, datevHinweise } from "../server/lib/isteinfrieren.mjs";
import {
  abschliessen,
  lohnexportBestaetigen,
  korrekturBeginnen,
  korrekturFreigeben,
  exportZeilenFuer,
  datevZeilenAbdruck,
} from "../server/lib/monatsabschluss.mjs";
import { datevCSV, datevSaetze, lohnausgabeDateiname, preis } from "../src/lib/fachlogik.js";
import { rechnungenPruefen, RECHNUNG_CODE } from "../server/lib/rechnungsausgang.mjs";
import {
  LIVE_ZAHLUNG_FREIGEGEBEN,
  BUCHUNG_AKTIV,
  ADAPTER_FEHLERCODES,
  SEPA_VORANKUENDIGUNG_STANDARD_TAGE,
  produktiverZahlungsadapterHolen,
  erzeugeMockZahlungsadapter,
  ibanMaskieren,
  ruecklastschriftZuZahlungsstatus,
} from "../server/lib/zahlungsadapter.mjs";
import {
  AKTUELLE_PREISVERSION,
  PREISVERSION_2027,
  preisRechnen,
  tarifPutPruefen,
  tarifWechseln,
  inklusivPaketVon,
  TARIFWECHSEL_CODE,
} from "../server/lib/preise.mjs";
import { pruefeTarifZugriff, TARIF_FEHLERCODES } from "../server/lib/tarifzugriff.mjs";
import {
  paketZustand,
  paketBuchbar,
  SELBSTSTART_BUCHT_PAKET,
} from "../server/lib/paketstand.mjs";
import {
  LOESCHUNG_DURCH_VERTRAGSENDE,
  vertragAnlegen,
  statusWechseln,
  gruendungSetzen,
  vertragPruefen,
} from "../server/lib/vertragsstatus.mjs";

const HEUTE_ISO = "2026-12-23";
const JETZT_DATUM = new Date("2026-12-23T10:00:00Z");
const PFEFFER_TEST = "pfeffer-fachabnahme-7-12-0123456789abcdef";

let tmpWurzel;
let tmpZustand;
let store;
let bestandMod;
let loeschbuchMod;
let raumSeq = 0;

const envSicherung = {
  CENTRIC_DATEN: process.env.CENTRIC_DATEN,
  CENTRIC_ZUSTAND: process.env.CENTRIC_ZUSTAND,
  CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE,
  CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
  CENTRIC_LOESCHBUCH: process.env.CENTRIC_LOESCHBUCH,
  CENTRIC_TARIFDURCHSETZUNG: process.env.CENTRIC_TARIFDURCHSETZUNG,
};

const personBasis = (id, rolle = "mitarbeiter", mehr = {}) => ({
  id,
  vorname: `Vor_${id}`,
  nachname: `Nach_${id}`,
  personalnummer: `PN-${id}`,
  rolle,
  bereich: "e1",
  status: "aktiv",
  eintritt: "2024-01-01",
  austritt: null,
  wochenstunden: 40,
  imSchichtdienst: true,
  qualifikationen: [],
  qualNachweise: [],
  zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }],
  angelegtAm: "2024-01-01T08:00:00.000Z",
  ...mehr,
});

const entwurfZelle = (wert, basis, von = "p1") => ({
  wert,
  basis,
  herkunft: "mensch",
  am: "2026-12-20T08:00:00Z",
  von,
});

function planBetriebBasis(ym = "2027-01", { mitEntwurf = true, spaet = ["10:00", "18:00"] } = {}) {
  const m = {
    id: "m1",
    name: "Haus Synthetik",
    bundesland: "NW",
    status: "aktiv",
    einheiten: [
      { id: "e1", name: "Station A" },
      { id: "e2", name: "Station B" },
    ],
    dienstarten: [
      { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, form: "regel", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      { id: "S", name: "Spät", start: spaet[0], ende: spaet[1], pause: 30, form: "regel", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 0, form: "regel", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    ],
    zyklus: { tage: ["F", "F", "S", "-"] },
    anker: `${ym}-01`,
    qualifikationen: [],
    personen: [
      personBasis("a1", "mitarbeiter"),
      personBasis("b1", "mitarbeiter", { bereich: "e2", zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e2" }] }),
      personBasis("p1", "planer"),
      personBasis("l1", "leitung"),
      personBasis("l2", "leitung"),
      personBasis("br1", "betriebsrat"),
    ],
    abweichungen: {},
    abwesenheiten: [],
    anfragen: [],
    erfassung: {},
    einstempeln: {},
    aenderungen: [],
    nachrichten: [],
    protokoll: [],
    monatsabschluss: {},
    einstellungen: {
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      entwurfsmodell: { aktiv: true, am: "2026-12-01T08:00:00Z", von: "l1" },
      planFreigabePflicht: true,
    },
    freigaben: { [ym]: { stand: 1, zeit: "2026-12-15T08:00:00.000Z", durch: null } },
    entwurfAbweichungen: mitEntwurf
      ? {
          [`a1|${ym}-12`]: entwurfZelle("S", "-"),
          [`b1|${ym}-13`]: entwurfZelle("-", "F"),
        }
      : {},
  };
  const inhalt = planInhaltHash(aufgeloesterMonat(m, ym));
  m.veroeffentlichung = {
    [ym]: {
      version: 1,
      inhalt,
      am: "2026-12-15T08:00:00Z",
      von: "p1",
      rolle: "planer",
      art: "veroeffentlichung",
      dienstzeiten: { F: { start: "06:00", ende: "14:00" }, S: { start: spaet[0], ende: spaet[1] }, N: { start: "22:00", ende: "06:00" } },
      verlauf: [{ version: 1, art: "veroeffentlichung", am: "2026-12-15T08:00:00Z", von: "p1", inhalt, geaendert: 0 }],
    },
  };
  m.entwuerfe = mitEntwurf
    ? {
        [ym]: {
          status: "offen",
          basisVersion: 1,
          entwurf: entwurfZellenHash(m, ym),
          geaendertAm: "2026-12-20T08:00:00Z",
          zurPruefung: null,
        },
      }
    : {};
  return m;
}

async function neuerRaum(mandanten) {
  const raum = `fa-7-12-raum-${++raumSeq}`;
  await bestandMod.bestandSchreiben(store, raum, { version: 9, mandanten }, { durch: "Fachabnahme-Test" });
  return raum;
}

beforeAll(async () => {
  tmpWurzel = await mkdtemp(path.join(tmpdir(), "centric-fa-7-12-"));
  tmpZustand = `${tmpWurzel}-zustand`;
  process.env.CENTRIC_DATEN = tmpWurzel;
  process.env.CENTRIC_ZUSTAND = tmpZustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER_TEST;
  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  bestandMod = await import("../server/lib/bestand.mjs");
  loeschbuchMod = await import("../server/lib/loeschbuch.mjs");
}, 60000);

afterAll(async () => {
  widerrufeSetzen(null, null);
  if (loeschbuchMod) {
    loeschbuchMod.loeschbuchErfassungSetzen(undefined);
    loeschbuchMod.loeschbuchVergessen();
  }
  for (const [k, v] of Object.entries(envSicherung)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  await rm(tmpWurzel, { recursive: true, force: true });
  await rm(tmpZustand, { recursive: true, force: true });
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(JETZT_DATUM);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  widerrufeSetzen(null, null);
});

/* ==========================================================================
   #7 — VERÖFFENTLICHUNG & FREIGABEN (Matrix #14, BR/MAV & Lohnfreigabe)
   ========================================================================== */
describe("Fachabnahme #7 — Veröffentlichung & Freigaben", () => {
  it("Plan-Veröffentlichung: Prüfmodus rein, Schreiben atomar (Abbild + Entwurf geleert + Verlauf), Idempotenz-409 & RB-3-Sperre", async () => {
    const ym = "2027-01";
    const m0 = planBetriebBasis(ym);
    const raum = await neuerRaum([m0]);
    const sitzPlaner = { rolle: "planer", person: "p1", bestand: raum, betrieb: 0, mandantId: "m1" };
    const entwurfHash = m0.entwuerfe[ym].entwurf;

    /* RB-3: Altrolle kunde ohne Personenzuordnung und Demo-Sitzung werden fail-closed abgewiesen (403). */
    const absageKunde = await veroeffentlichenAktion({
      store,
      sitzung: { rolle: "kunde", bestand: raum, betrieb: 0, mandantId: "m1" },
      rumpf: { ym, basisVersion: 1, entwurf: entwurfHash, bestaetigt: true },
      jetzt: JETZT_DATUM,
    }, true);
    expect(absageKunde.status).toBe(403);
    expect(absageKunde.daten.code).toBe("keine-berechtigung");

    const absageDemo = await veroeffentlichenAktion({
      store,
      sitzung: { ...sitzPlaner, demo: true },
      rumpf: { ym, basisVersion: 1, entwurf: entwurfHash, bestaetigt: true },
      jetzt: JETZT_DATUM,
    }, true);
    expect(absageDemo.status).toBe(403);

    /* Prüfmodus (bestaetigt: false) verändert den Bestand nicht. */
    const vorPruef = await bestandMod.bestandLesen(store, raum);
    const pruef = await veroeffentlichenAktion({
      store,
      sitzung: sitzPlaner,
      rumpf: { ym, basisVersion: 1, entwurf: entwurfHash, bestaetigt: false },
      jetzt: JETZT_DATUM,
    }, true);
    expect(pruef.status).toBe(200);
    expect(pruef.daten.ok).toBe(true);
    expect(pruef.daten.aenderungen).toBe(2);
    expect(pruef.daten.betroffene).toBe(2);
    expect(pruef.daten.konflikte).toBe(0);
    expect(pruef.daten.befunde.sperrend).toBe(0);
    const nachPruef = await bestandMod.bestandLesen(store, raum);
    expect(nachPruef.stand).toBe(vorPruef.stand);

    /* Schreiben (bestaetigt: true) erstellt Abbild, Version 2, räumt Entwurf, spiegelt freigaben[ym]. */
    const pub = await veroeffentlichenAktion({
      store,
      sitzung: sitzPlaner,
      rumpf: { ym, basisVersion: 1, entwurf: entwurfHash, bestaetigt: true },
      jetzt: JETZT_DATUM,
    }, true);
    expect(pub.status).toBe(200);
    expect(pub.daten.geschrieben).toBe(true);
    expect(pub.daten.version).toBe(2);
    expect(pub.daten.mitteilungen).toBe(2);

    const nachPub = await bestandMod.bestandLesen(store, raum);
    const mNach = nachPub.bestand.mandanten[0];
    expect(mNach.veroeffentlichung[ym].version).toBe(2);
    expect(mNach.veroeffentlichung[ym].art).toBe("veroeffentlichung");
    expect(mNach.entwuerfe[ym]).toBeUndefined();
    expect(Object.keys(mNach.entwurfAbweichungen)).toHaveLength(0);
    expect(mNach.abweichungen[`a1|${ym}-12`]).toBe("S");
    expect(mNach.abweichungen[`b1|${ym}-13`]).toBe("-");
    expect(mNach.freigaben[ym].stand).toBe(2);
    expect(pruefeEntwurfsmodell(mNach)).toBeNull();

    const abbildKey = abbildSchluessel(raum, "m1", ym, mNach.veroeffentlichung[ym].inhalt);
    const abbild = await store.get(abbildKey, { type: "json" });
    expect(abbild.version).toBe(2);
    expect(abbild.plan[`a1|${ym}-12`]).toBe("S");

    /* Idempotente Wiederholung nach Erfolg: 409 bereits-veroeffentlicht mit neuer Version. */
    const replay = await veroeffentlichenAktion({
      store,
      sitzung: sitzPlaner,
      rumpf: { ym, basisVersion: 1, entwurf: entwurfHash, bestaetigt: true },
      jetzt: JETZT_DATUM,
    }, true);
    expect(replay.status).toBe(409);
    expect(replay.daten.code).toBe("bereits-veroeffentlicht");
    expect(replay.daten.version).toBe(2);
  });

  it("Entwurfssicht, Lohnfreigabe-Einzelrecht (Karenz + Betreiberfreigabe) & Mitbestimmungs-Workflow (fail-closed)", () => {
    /* Entwurfsfilter: Mitarbeiter sieht unfreigegebene Zukunft nicht; BR erst mit Opt-in. */
    expect(BR_ENTWURF_VERBERGEN).toBe(false);
    const mSicht = {
      einstellungen: { planFreigabePflicht: true, brEntwurfVerbergen: true },
      freigaben: { "2027-01": { stand: 1 } },
    };
    expect(entwurfVerbergenFuer(mSicht, "mitarbeiter")).toBe(true);
    expect(entwurfVerbergenFuer(mSicht, "betriebsrat")).toBe(true);
    expect(entwurfVerbergenFuer(mSicht, "planer")).toBe(false);
    expect(istEntwurfstag(mSicht, "2027-02-01", HEUTE_ISO)).toBe(true);
    expect(istEntwurfstag(mSicht, "2027-01-10", HEUTE_ISO)).toBe(false);
    expect(istEntwurfstag(mSicht, "2026-12-23", HEUTE_ISO)).toBe(false);

    /* Lohnfreigabe-Einzelrecht: ohne Widerrufbuch (null) fail-closed -> fehlt. */
    widerrufeSetzen(null, null);
    const mLohn = {
      id: "m1",
      personen: [
        personBasis("l1", "leitung"),
        personBasis("p1", "planer", {
          lohnfreigabe: {
            kennung: "lf-0123456789abcdef01234567",
            rolle: "planer",
            am: "2026-12-01T08:00:00Z",
            buch: "gen-1",
            betreiberFreigabe: { status: "ausstehend", seit: "2026-12-15" },
          },
        }),
      ],
    };
    expect(betreiberFreigabeNoetig(mLohn, HEUTE_ISO)).toBe(true);
    expect(einzelrechtStand(mLohn, "p1", HEUTE_ISO)).toBe("fehlt");

    widerrufeSetzen(new Set(), "gen-1");
    expect(buchGeneration()).toBe("gen-1");
    expect(einzelrechtStand(mLohn, "p1", HEUTE_ISO)).toBe("wartet");
    /* 30 Tage ohne Betreiberfreigabe -> verfallen. */
    expect(einzelrechtStand(mLohn, "p1", "2027-01-20")).toBe("verfallen");
    /* Nach Betreiberfreigabe: erst 14 Tage Karenz, danach ok. */
    mLohn.personen[1].lohnfreigabe.betreiberFreigabe = { status: "freigegeben", am: "2026-12-15T08:00:00Z" };
    expect(einzelrechtStand(mLohn, "p1", "2026-12-23")).toBe("karenz");
    expect(einzelrechtStand(mLohn, "p1", "2026-12-29")).toBe("ok");

    /* Mitbestimmung-Workflow: Standard aus, keine Genehmigungsfiktion, strikte Rollentrennung & Auflagenpflicht. */
    expect(CENTRIC_MITBESTIMMUNG_WORKFLOW).toBe(false);
    expect(GENEHMIGT_DURCH_ZEITABLAUF).toBe(false);

    const akteurLeitung = { rolle: "leitung", person: "l1", einheit: "ALLE", rechte: ["org.edit", "plan.publish"] };
    const akteurBR = { rolle: "betriebsrat", person: "br1", einheit: "einheit:e1", rechte: ["br.read"] };
    const akteurBRFremd = { rolle: "betriebsrat", person: "br2", einheit: "einheit:e2" };
    const snap = { monat: "2027-01", zellen: { "a1|2027-01-12": "S" } };

    const g0 = vorgangErstellen({
      id: "mb-1",
      gegenstand: "monatsplan",
      titel: "Januar Station A",
      geltungsbereich: "einheit:e1",
      snapshot: snap,
      fristBis: "2026-12-20",
      am: "2026-12-18T10:00:00Z",
      akteur: akteurLeitung,
    }, { aktiviert: true });
    expect(g0.ok).toBe(true);

    const g1 = workflowUebergang(g0.vorgang, {
      zielStatus: "vorgelegt",
      am: "2026-12-18T11:00:00Z",
      akteur: akteurLeitung,
      aktuellerSnapshotHash: g0.vorgang.snapshotHash,
    }, { aktiviert: true });
    expect(g1.ok).toBe(true);
    expect(fristStatusPruefen(g1.vorgang, { heute: HEUTE_ISO }).fristUeberschritten).toBe(true);
    expect(fristStatusPruefen(g1.vorgang, { heute: HEUTE_ISO }).genehmigtDurchZeitablauf).toBe(false);

    /* Leitung darf nie selbst BR-Stellungnahme setzen; fremde Einheit e2 wird fail-closed abgewiesen. */
    const falschRolle = workflowUebergang(g1.vorgang, {
      zielStatus: "stellungnahme",
      am: "2026-12-23T10:00:00Z",
      akteur: akteurLeitung,
      aktuellerSnapshotHash: g0.vorgang.snapshotHash,
    }, { aktiviert: true });
    expect(falschRolle.ok).toBe(false);
    expect(falschRolle.code).toBe("ROLLENTRENNUNG");

    const falschEinheit = workflowUebergang(g1.vorgang, {
      zielStatus: "stellungnahme",
      am: "2026-12-23T10:00:00Z",
      akteur: akteurBRFremd,
      aktuellerSnapshotHash: g0.vorgang.snapshotHash,
    }, { aktiviert: true });
    expect(falschEinheit.ok).toBe(false);
    expect(falschEinheit.code).toBe("GELTUNGSBEREICH_FREMD");

    /* Mit Auflagen -> wirksam erst nach Erfüllung aller Auflagen. */
    const g2 = workflowUebergang(g1.vorgang, {
      zielStatus: "stellungnahme",
      am: "2026-12-23T10:05:00Z",
      akteur: akteurBR,
      aktuellerSnapshotHash: g0.vorgang.snapshotHash,
    }, { aktiviert: true });
    const g3 = workflowUebergang(g2.vorgang, {
      zielStatus: "mit_auflagen",
      am: "2026-12-23T10:10:00Z",
      akteur: akteurBR,
      aktuellerSnapshotHash: g0.vorgang.snapshotHash,
      auflagen: [{ id: "A1", text: "Pause dokumentieren" }],
    }, { aktiviert: true });
    expect(g3.ok).toBe(true);
    const verfrueht = workflowUebergang(g3.vorgang, {
      zielStatus: "wirksam",
      am: "2026-12-23T10:11:00Z",
      akteur: akteurBR,
      aktuellerSnapshotHash: g0.vorgang.snapshotHash,
    }, { aktiviert: true });
    expect(verfrueht.ok).toBe(false);
    expect(verfrueht.code).toBe("AUFLAGEN_OFFEN");

    const g4 = auflageErfuellen(g3.vorgang, {
      auflageId: "A1",
      nachweis: "Protokoll #12",
      am: "2026-12-23T10:12:00Z",
      akteur: akteurLeitung,
      aktuellerSnapshotHash: g0.vorgang.snapshotHash,
    }, { aktiviert: true });
    expect(g4.ok).toBe(true);
    const g5 = workflowUebergang(g4.vorgang, {
      zielStatus: "wirksam",
      am: "2026-12-23T10:13:00Z",
      akteur: akteurBR,
      aktuellerSnapshotHash: g0.vorgang.snapshotHash,
    }, { aktiviert: true });
    expect(g5.ok).toBe(true);
    expect(pruefeWorkflowVerlauf(g5.vorgang).ok).toBe(true);
  });
});

/* ==========================================================================
   #8 — ÄNDERUNGEN VERÖFFENTLICHTER PLÄNE, VERFOLGUNG & KONFLIKTE
   ========================================================================== */
describe("Fachabnahme #8 — Änderungen veröffentlichter Pläne & Konflikte", () => {
  it("Sofortänderung erzeugt sofortaenderung-Version, Tauschhistorie, verfällt Einsatzangebote und löst beim Entwurf 409 entwurf-konflikt aus", async () => {
    const ym = "2027-01";
    const m0 = planBetriebBasis(ym, { mitEntwurf: true });
    m0.abweichungen[`a1|${ym}-09`] = "N";
    const inhaltNeu = planInhaltHash(aufgeloesterMonat(m0, ym));
    m0.veroeffentlichung[ym].inhalt = inhaltNeu;
    m0.veroeffentlichung[ym].verlauf[0].inhalt = inhaltNeu;
    m0.anfragen = [{ id: "ang1", typ: "einsatz", status: "offen", personId: "a1", von: `${ym}-12`, bis: `${ym}-12`, dienstId: "S" }];
    m0.einsatzbereiche = { [`a1|${ym}-13`]: "e1" };
    const entwurfHash = m0.entwuerfe[ym].entwurf;
    const raum = await neuerRaum([m0]);
    const sitzPlaner = { rolle: "planer", person: "p1", bestand: raum, betrieb: 0, mandantId: "m1" };

    /* Vergangener Tag (ohne laufende Nacht) wird im Sofortweg abgewiesen (409 vergangen). */
    const vergangen = await sofortAktion({
      store,
      sitzung: sitzPlaner,
      rumpf: { ym, basisVersion: 1, zellen: [{ person: "a1", tag: `${ym}-01`, wert: "S" }] },
      jetzt: new Date("2027-01-10T10:00:00Z"),
    }, true);
    expect(vergangen.status).toBe(409);
    expect(vergangen.daten.code).toBe("vergangen");

    /* Laufende Nachtschicht von gestern (2027-01-09 22:00-06:00) ist um 04:00 Uhr Berliner Zeit am 10.01. noch änderbar! */
    const nachtLaufend = await sofortAktion({
      store,
      sitzung: sitzPlaner,
      rumpf: { ym, basisVersion: 1, zellen: [{ person: "a1", tag: `${ym}-09`, wert: "-" }] },
      jetzt: new Date("2027-01-10T03:00:00Z"), // 04:00 CET in Berlin
    }, true);
    expect(nachtLaufend.status).toBe(200);
    expect(nachtLaufend.daten.version).toBe(2);

    /* Über-Kreuz-Tausch mit tausch: true auf a1|2027-01-12 und b1|2027-01-12 (beide hatten im Zyklus tag 12 = "-"? Setze erst a1=S, b1=F -> hier prüfen wir tausch-Historie & Konflikt mit Entwurf auf a1|12). */
    const sofort2 = await sofortAktion({
      store,
      sitzung: sitzPlaner,
      rumpf: {
        ym,
        basisVersion: 2,
        tausch: true,
        zellen: [
          { person: "a1", tag: `${ym}-12`, wert: "F" },
          { person: "b1", tag: `${ym}-12`, wert: "S" },
        ],
      },
      jetzt: new Date("2027-01-10T10:00:00Z"),
    }, true);
    expect(sofort2.status).toBe(200);
    expect(sofort2.daten.version).toBe(3);

    const nachSofort = (await bestandMod.bestandLesen(store, raum)).bestand.mandanten[0];
    expect(nachSofort.veroeffentlichung[ym].art).toBe("sofortaenderung");
    expect(nachSofort.aenderungen.length).toBeGreaterThanOrEqual(2);
    expect(nachSofort.anfragen[0].status).toBe("abgelehnt");
    expect(nachSofort.anfragen[0].antwort).toBe("Plan geändert");

    /* Veraltete Basisversion wird mit 409 veroeffentlichung-geaendert abgewiesen. */
    const veraltet = await sofortAktion({
      store,
      sitzung: sitzPlaner,
      rumpf: { ym, basisVersion: 1, zellen: [{ person: "a1", tag: `${ym}-15`, wert: "F" }] },
      jetzt: new Date("2027-01-10T10:00:00Z"),
    }, true);
    expect(veraltet.status).toBe(409);
    expect(veraltet.daten.code).toBe("veroeffentlichung-geaendert");

    /* Veröffentlichen des alten Entwurfs (a1|2027-01-12: wert="S", basis="-") trifft jetzt fremden Stand "F" -> 409 entwurf-konflikt! */
    const pubKonflikt = await veroeffentlichenAktion({
      store,
      sitzung: sitzPlaner,
      rumpf: { ym, basisVersion: 3, entwurf: entwurfHash, bestaetigt: true },
      jetzt: new Date("2027-01-10T10:00:00Z"),
    }, true);
    expect(pubKonflikt.status).toBe(409);
    expect(pubKonflikt.daten.code).toBe("entwurf-konflikt");
    expect(pubKonflikt.daten.konflikte).toBe(1);
  });

  it("Plan-Nachtrag (vergangene Tage offen vs. abgeschlossen) & Änderungsstand-Integrität", async () => {
    const altM = {
      id: "m1",
      abweichungen: { "a1|2026-12-10": "F" },
      monatsabschluss: { "2026-11": { abgeschlossen: true } },
    };
    const neuM = {
      id: "m1",
      abweichungen: { "a1|2026-12-10": "S", "a1|2026-12-22": "S" }, // 22.12. ist gestern -> kein Nachtrag
    };
    const ohneGrund = planNachtragPruefen(altM, neuM, { heute: HEUTE_ISO });
    expect("absage" in ohneGrund).toBe(true);
    if ("absage" in ohneGrund) {
      expect(ohneGrund.absage.status).toBe(409);
      expect(ohneGrund.absage.code).toBe(ABWEICHUNG_VERGANGEN);
      expect(ohneGrund.absage.zellen).toEqual(["a1|2026-12-10"]);
      const lage = nachtragLage(ohneGrund.absage);
      expect(lage.art).toBe("nachtrag");
      expect(lage.zellen).toEqual(["a1|2026-12-10"]);
    }

    const gruende = nachtragGruende(["a1|2026-12-10"], { "a1|2026-12-10": "  Krankheitsvertretung nachgetragen  " });
    expect(gruende).toEqual({ "a1|2026-12-10": "Krankheitsvertretung nachgetragen" });
    const mitGrund = planNachtragPruefen(altM, neuM, { heute: HEUTE_ISO, nachtrag: gruende, von: "l1", am: "2026-12-23T10:00:00Z" });
    expect("eintraege" in mitGrund).toBe(true);
    if ("eintraege" in mitGrund) {
      expect(mitGrund.eintraege).toHaveLength(1);
      expect(mitGrund.eintraege[0].grund.length).toBeLessThanOrEqual(NACHTRAG_GRUND_MAX);
      const gesetzt = nachtragsfeldSetzen(altM, neuM, mitGrund.eintraege);
      expect(gesetzt.planNachtraege).toHaveLength(1);
    }

    /* Abgeschlossener Monat (2026-11): auch mit Grund gesperrt -> verweist auf Korrekturrevision ohne zellen. */
    const abgeschlossen = planNachtragPruefen(
      altM,
      { id: "m1", abweichungen: { "a1|2026-11-10": "F" } },
      { heute: HEUTE_ISO, nachtrag: { "a1|2026-11-10": "Versuch" } },
    );
    expect("absage" in abgeschlossen).toBe(true);
    if ("absage" in abgeschlossen) {
      expect(abgeschlossen.absage.monat).toBe("2026-11");
      expect(abgeschlossen.absage.zellen).toBeUndefined();
    }

    /* Änderungsstand (aenderungsstand.mjs): Speichern, Lesen, Bereinigen & Zukunftsmanipulation abweisen. */
    const raumStand = "fa-stand-raum";
    const keyStand = { raum: raumStand, person: "a1", betrieb: "m1", art: "eigen" };
    const zellenStand = {
      version: "aenderungen-0.1",
      von: "2026-12-23",
      bis: "2026-12-23",
      personen: ["a1"],
      zellen: { a1: ["F"] },
      dienste: { F: { kurz: "F", beginn: "06:00", ende: "14:00" } },
    };
    const geschrieben = await standSchreiben(store, keyStand, zellenStand, JETZT_DATUM.getTime());
    expect(geschrieben).toBe(true);
    const gelesen = await standLesen(store, keyStand, JETZT_DATUM.getTime());
    expect(gelesen).toEqual({ am: JETZT_DATUM.toISOString(), zellen: zellenStand });
    const abgelaufen = await standBereinigen(store, raumStand, JETZT_DATUM.getTime() + 65 * 86400000);
    expect(abgelaufen).toEqual({ geprueft: 1, geloescht: 1, fehler: 0 });
  });
});

/* ==========================================================================
   #9 — MOBILE-/OFFLINE-LOGIK, STEMPELPUFFER & FEHLERBEHANDLUNG
   ========================================================================== */
describe("Fachabnahme #9 — Mobile-/Offline-Logik & Fehlerbehandlung", () => {
  it("Stempelpuffer: strikte FIFO-Folge, 429/503 bleibt online vs. Netz=offline, 401=halt, 422 blockiert Folgeereignis nicht", async () => {
    const lsMap = new Map();
    const fakeLS = {
      get length() { return lsMap.size; },
      key: (i) => [...lsMap.keys()][i] ?? null,
      getItem: (k) => lsMap.get(k) ?? null,
      setItem: (k, v) => lsMap.set(k, v),
      removeItem: (k) => lsMap.delete(k),
    };
    fakeLS.setItem("centric:stempelpuffer:korrupt", "{kaputt");
    const speicher = PUF.speicherLokal(fakeLS);

    const e1 = await PUF.erfassen(speicher, {
      art: "start",
      inhaber: "r1:m1:a1",
      koord: { lat: 52.52, lon: 13.4, accuracy: 12 },
      jetzt: new Date("2026-12-23T06:00:00Z"),
      kennung: () => "11111111-1111-4111-8111-111111111111",
    });
    const e2 = await PUF.erfassen(speicher, {
      art: "ende",
      pause: 30,
      inhaber: "r1:m1:a1",
      jetzt: new Date("2026-12-23T14:00:00Z"),
      kennung: () => "22222222-2222-4222-8222-222222222222",
    });
    expect(e1.reihe).toBe(1);
    expect(e2.reihe).toBe(2);

    /* 503 SPEICHERN_BELEGT hält Warteschlange an, setzt offline NICHT auf true. */
    const lauf1 = await PUF.abarbeiten(speicher, "r1:m1:a1", async () => ({
      status: 503,
      daten: { code: "SPEICHERN_BELEGT" },
      warteMs: 5000,
    }), { jetzt: () => JETZT_DATUM.getTime(), zufall: () => 0 });
    expect(lauf1.angehalten).toBe("voruebergehend");
    expect(lauf1.ergebnisse[e1.id].art).toBe("wartet");
    expect(lauf1.ergebnisse[e2.id].art).toBe("wartet");
    const nach503 = await PUF.ereignisseVon(speicher, "r1:m1:a1");
    expect(nach503[0].offline).toBe(false);
    expect(nach503[0].versuche).toBe(1);

    /* 401 während laufender Session -> halt ohne Versuchserhöhung. */
    const lauf401 = await PUF.abarbeiten(speicher, "r1:m1:a1", async () => ({ status: 401, daten: null }),
      { jetzt: () => JETZT_DATUM.getTime() + 10000 });
    expect(lauf401.angehalten).toBe("abgemeldet");
    expect((await PUF.ereignisseVon(speicher, "r1:m1:a1"))[0].versuche).toBe(1);

    /* Endgültige Ablehnung von e1 (422) blockiert e2 nicht, koord wird gelöscht; e2 geht per Netz-OK durch. */
    const lauf2 = await PUF.abarbeiten(speicher, "r1:m1:a1", async (ev) => (
      ev.id === e1.id
        ? { status: 422, daten: { code: "UNGUELTIG", text: "Beginn verworfen" } }
        : { status: 200, daten: { ok: true, datum: "2026-12-23", zeit: "14:00", offline: true } }
    ), { jetzt: () => JETZT_DATUM.getTime() + 20000 });
    expect(lauf2.ergebnisse[e1.id].art).toBe("abgelehnt");
    expect(lauf2.ergebnisse[e2.id].art).toBe("ok");

    /* Abmelden räumt bestätigte auf, behält abgelehnte und entfernt Standortdaten. */
    const rest = await PUF.abmeldenAufraeumen(speicher, "r1:m1:a1");
    expect(rest).toBe(0);
    const nachAbmelden = await PUF.ereignisseVon(speicher, "r1:m1:a1");
    expect(nachAbmelden).toHaveLength(1);
    expect(nachAbmelden[0].zustand).toBe("abgelehnt");
    expect(nachAbmelden[0].koord).toBeNull();
  });

  it("Zeiterfassung Offline-Plausibilisierung (Zukunftsuhr-Klemmung, Idempotenz) & Fehlertext-Bereinigung", () => {
    const eingang = new Date("2026-12-23T12:00:00Z");
    /* Manipulierte Geräteuhr in der Zukunft -> serverseitig auf Eingang geklemmt & markiert. */
    const zukunft = stempelEreignis({
      clientEventId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      offline: true,
      erfasstAm: "2026-12-23T15:00:00Z",
      gesendetAm: "2026-12-23T12:00:00Z",
    }, eingang);
    expect("fehler" in zukunft).toBe(false);
    if (!("fehler" in zukunft)) {
      expect(zukunft.zeitpunkt.toISOString()).toBe(eingang.toISOString());
      expect(zukunft.quelle).toBe("eingang_ersatz");
      expect(zukunft.markierungen).toContain("OFFLINE_ERFASST");
      expect(zukunft.markierungen).toContain("GERAETEZEIT_ABWEICHEND");
    }

    /* Über 14 Tage alt -> OFFLINE_ALT markiert. */
    const alt = stempelEreignis({
      clientEventId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      offline: true,
      erfasstAm: "2026-12-01T08:00:00Z",
      gesendetAm: "2026-12-23T11:59:50Z",
    }, eingang);
    if (!("fehler" in alt)) {
      expect(alt.markierungen).toContain("OFFLINE_ALT");
    }

    /* Idempotenz über ereignisFinden (inkl. Abschnitt 2 am geteilten Dienst). */
    const mStempel = {
      einstempeln: {
        "a1|2026-12-23": {
          start: "06:00",
          ende: "10:00",
          ereignisStart: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          abschnitt2: { start: "16:00", ereignisStart: "dddddddd-dddd-4ddd-8ddd-dddddddddddd" },
        },
      },
    };
    const treffer2 = ereignisFinden(mStempel, "a1", "dddddddd-dddd-4ddd-8ddd-dddddddddddd", "2026-12-23");
    expect(treffer2?.abschnitt).toBe(2);
    expect(treffer2?.art).toBe("start");

    /* Fehlertext-Helfer: 503-Hinweis & JSON-Ausschnittsbereinigung ohne Nutzdaten. */
    expect(kuerze("Erster Satz. Zweiter sehr langer Satz.", 20)).toBe("Erster Satz.");
    expect(satzBei503(503, { code: "SPEICHERN_BELEGT", fehler: "Server ausgelastet.", text: "Raum kurz belegt." })).toContain("Raum kurz belegt.");
    expect(satzDerZugangsabsage(403, { fehler: "Zu viele Versuche.", text: "Bitte 60 Sekunden warten." })).toContain("60");
    expect(satzDerZugangsabsage(429, { fehler: "Zu viele Versuche." })).toBe("Zu viele Versuche.");
    expect(fehlerBereinigen('Unexpected token \'Z\', "Name Geheimes" is not valid JSON')).toBe("JSON ungültig (Inhalt nicht ausgegeben)");
    expect(vermerkBereinigen({ fehler: [{ grund: 'Unexpected token \'X\', "Geheimes" is not valid JSON' }] }).fehler[0].grund)
      .toBe("JSON ungültig (Inhalt nicht ausgegeben)");
  });
});

/* ==========================================================================
   #10 — WIEDERHERSTELLUNG / RESTORE-INTEGRITÄT & LÖSCHKONSISTENZ
   ========================================================================== */
describe("Fachabnahme #10 — Wiederherstellung & Restore-Integrität", () => {
  it("In-App-Restore schützt Anonymisierung, Ist-Zeiten, Serverfelder & Betreiberstamm; Datenrettung dreht Ist zurück; fehlender Pfeffer -> 503", async () => {
    const mAlt = {
      id: "m1",
      name: "Haus Heute",
      tarif: "pro",
      pakete: ["sicherheit"],
      personen: [
        personBasis("l1", "leitung"),
        personBasis("a1", "mitarbeiter", { personalnummer: "PN-NEU", frueherePersonalnummern: ["pn-alt"] }),
        { id: "a2", vorname: "Anonymisiert", nachname: "Person", rolle: "mitarbeiter", anonym: true, anonymSeit: "2026-12-10" },
      ],
      erfassung: {
        "a1|2026-12-19": { start: "06:00", ende: "14:00", pause: 30, bestaetigt: true },
        "a1|2026-12-20": { start: "06:00", ende: "14:00", pause: 30, bestaetigt: true },
      },
      einstempeln: { "a1|2026-12-20": { start: "06:00", ende: "14:00" } },
      uebergaben: [{ id: "u1", text: "Heutige Übergabe" }],
      dienstbuch: [{ id: "d1", text: "Heutiger Eintrag" }],
      protokoll: [{ id: "p-alt", zeit: "20.12.2026", text: "Vorher" }],
      einstellungen: {
        planFreigabePflicht: true,
        branchenmodule: { wachbuch: { an: true, mitbestimmung: { grundlage: "BV 2026", bestaetigtAm: "2026-12-01", bestaetigtVon: "l1" } } },
      },
    };
    const sicherungStand = {
      ...mAlt,
      tarif: "basis",
      personen: [personBasis("l1", "leitung"), personBasis("a1", "mitarbeiter", { personalnummer: "PN-URALT" }), personBasis("a2", "mitarbeiter")],
      erfassung: {
        "a1|2026-12-19": { start: "07:00", ende: "15:00", pause: 30, bestaetigt: true },
        "a1|2026-12-20": { start: "07:00", ende: "15:00", pause: 30, bestaetigt: true },
      },
      einstempeln: {},
      uebergaben: [],
      dienstbuch: [],
      einstellungen: { planFreigabePflicht: false },
    };
    const sicherung = betriebsSicherung(
      { version: 9, mandanten: [sicherungStand] },
      { betrieb: sicherungStand, index: 0 },
      { durch: "l1", jetzt: new Date("2026-12-05T08:00:00Z") },
    );

    /* Fremder Mandant -> 404. */
    const fremd = betriebWiederherstellen(
      { version: 9, mandanten: [mAlt] },
      { ...sicherung, mandantId: "m-fremd" },
      { rolle: "leitung", person: "l1", mandantId: "m1" },
      { marke: "2026-12-05-08-00-00-0001", heute: JETZT_DATUM, datenschutz: "vorschau" },
    );
    expect(fremd.status).toBe(404);

    /* Normale Wiederherstellung: a2 bleibt anonym, erfassung/tarif/uebergaben/dienstbuch/planFreigabePflicht bleiben aktuell! */
    const normal = betriebWiederherstellen(
      { version: 9, mandanten: [mAlt] },
      sicherung,
      { rolle: "leitung", person: "l1", mandantId: "m1" },
      { marke: "2026-12-05-08-00-00-0001", heute: JETZT_DATUM, datenschutz: "vorschau" },
    );
    expect(normal.verweigert).toBeUndefined();
    const mRes = normal.bestand.mandanten[0];
    expect(mRes.tarif).toBe("pro");
    expect(mRes.personen.find((p) => p.id === "a2").anonym).toBe(true);
    expect(mRes.personen.find((p) => p.id === "a1").frueherePersonalnummern).toContain("pn-neu");
    expect(mRes.erfassung["a1|2026-12-19"].start).toBe("06:00");
    expect(mRes.erfassung["a1|2026-12-20"].start).toBe("06:00");
    expect(mRes.uebergaben).toHaveLength(1);
    expect(mRes.dienstbuch).toHaveLength(1);
    expect(mRes.einstellungen.planFreigabePflicht).toBe(true);

    /* Autorisierte Datenrettung dreht erfassung zurück; ohne gültige Freigabe fail-closed null. */
    await datenrettungFreigeben(store, {
      raum: "r-rettung",
      betrieb: "m1",
      marke: "2026-12-05-08-00-00-0001",
      grund: "Korrekte Datenrettung für Testbetrieb",
      durch: "verwalter",
      jetzt: JETZT_DATUM,
    });
    const gueltig = await datenrettungGueltig(store, "r-rettung", {
      betrieb: "m1",
      marke: "2026-12-05-08-00-00-0001",
      jetzt: JETZT_DATUM,
    });
    expect(gueltig).not.toBeNull();
    const falschMarke = await datenrettungGueltig(store, "r-rettung", {
      betrieb: "m1",
      marke: "2026-12-05-08-00-00-9999",
      jetzt: JETZT_DATUM,
    });
    expect(falschMarke).toBeNull();

    const rettung = betriebWiederherstellen(
      { version: 9, mandanten: [mAlt] },
      sicherung,
      { rolle: "leitung", person: "l1", mandantId: "m1" },
      { marke: "2026-12-05-08-00-00-0001", heute: JETZT_DATUM, datenschutz: "vorschau", istAusSicherung: true },
    );
    expect(rettung.bestand.mandanten[0].erfassung["a1|2026-12-19"].start).toBe("07:00");
    expect(rettung.bestand.mandanten[0].erfassung["a1|2026-12-20"].start).toBe("06:00");

    /* Löschvermerk mit unbekanntem Pfeffer -> 503 fail-closed. */
    const mMitVermerk = {
      ...mAlt,
      einstellungen: {
        ...mAlt.einstellungen,
        moduldatenLoeschvermerke: [{ h: `k1:deadbeef:${"0".repeat(32)}`, art: "loeschung", am: "2026-12-12T08:00:00Z" }],
      },
    };
    const pfefferAlt = process.env.CENTRIC_PFEFFER;
    delete process.env.CENTRIC_PFEFFER;
    try {
      const blockiert = betriebWiederherstellen(
        { version: 9, mandanten: [mMitVermerk] },
        sicherung,
        { rolle: "leitung", person: "l1", mandantId: "m1" },
        { marke: "2026-12-05-08-00-00-0001", heute: JETZT_DATUM, datenschutz: "vorschau" },
      );
      expect(blockiert.status).toBe(503);
    } finally {
      process.env.CENTRIC_PFEFFER = pfefferAlt;
    }
  });

  it("Löschbuch nach Restore & WR-4 Betreiber-Wiederherstellung (Vier-Augen-Prinzip fail-closed)", async () => {
    /* Löschbuch-Nachweis: anonymisierte Person in Alt-Sicherung wird vor Freigabe bereinigt. */
    process.env.CENTRIC_LOESCHBUCH = "true";
    loeschbuchMod.loeschbuchVergessen();
    loeschbuchMod.loeschbuchErfassungSetzen(true);
    try {
      const b = loeschbuchMod.loeschbuchNeu();
      const angehaengt = loeschbuchMod.eintragAnhaengen(
        b,
        { art: "person", raum: "r-lb-1", mandantId: "m1", personId: "a2" },
        HEUTE_ISO,
        PFEFFER_TEST,
      );
      expect(angehaengt).toBe(true);
      await loeschbuchMod.loeschbuchSchreiben(tmpZustand, b, { pfeffer: PFEFFER_TEST });
      const vorRestore = {
        version: 9,
        mandanten: [{
          id: "m1",
          name: "Haus LB",
          personen: [personBasis("l1", "leitung"), personBasis("a2", "mitarbeiter")],
          abweichungen: {},
          abwesenheiten: [],
          anfragen: [],
          erfassung: {},
          einstempeln: {},
        }],
      };
      const bereinigt = await loeschbuchMod.bestandVorFreigabe(store, "r-lb-1", vorRestore, { ms: JETZT_DATUM.getTime() });
      expect(bereinigt.ok).toBe(true);
      expect(bereinigt.angewandt).toBeGreaterThanOrEqual(1);
      expect(bereinigt.bestand.mandanten[0].personen.find((p) => p.id === "a2").anonym).toBe(true);
    } finally {
      delete process.env.CENTRIC_LOESCHBUCH;
      loeschbuchMod.loeschbuchErfassungSetzen(undefined);
      loeschbuchMod.loeschbuchVergessen();
    }

    /* WR-4: Default AUS; aktiviert erfordert VP != Träger (Vier-Augen). */
    expect(WR4.wr4SchalterAn({})).toBe(false);
    const envWr4 = { ...process.env, CENTRIC_BETREIBER_WR4_FREIGABE: "1" };
    const traeger = { id: "tr1", personId: "betr-1", zugangKennung: "b-code-1", faktorKennung: "totp-1" };
    const leer = await WR4.wr4FallEroeffnen({ store, traeger, ms: JETZT_DATUM.getTime(), env: envWr4, verz: tmpZustand });
    expect(leer.ok).toBe(false);

    const vp = await WR4.wr4VertrauenspersonHinterlegen({
      store,
      personId: "vp-1",
      zugangKennung: "vp-code-1",
      faktorId: "vp-totp-1",
      verifikationsArt: "hardware_token",
      hinterlegtVon: "admin",
      ms: JETZT_DATUM.getTime(),
      env: envWr4,
      verz: tmpZustand,
    });
    expect(vp.ok).toBe(true);

    const fall = await WR4.wr4FallEroeffnen({ store, traeger, ms: JETZT_DATUM.getTime() + 1000, env: envWr4, verz: tmpZustand });
    expect(fall.ok).toBe(true);
    /* Träger darf sich nicht selbst über gleiche Person/Faktor freigeben. */
    const selbst = await WR4.wr4FallFreigeben({
      store,
      fallId: fall.fallId,
      vpId: vp.id,
      bestaetigung: { verfahren: "hardware_token", aktenzeichen: "AZ-2026-01", zugangKennung: "b-code-1", faktorId: "totp-1" },
      ms: JETZT_DATUM.getTime() + 2000,
      env: envWr4,
      verz: tmpZustand,
    });
    expect(selbst.ok).toBe(false);

    const frei = await WR4.wr4FallFreigeben({
      store,
      fallId: fall.fallId,
      vpId: vp.id,
      bestaetigung: { verfahren: "hardware_token", aktenzeichen: "AZ-2026-01", zugangKennung: "vp-code-1", faktorId: "vp-totp-1" },
      ms: JETZT_DATUM.getTime() + 2000,
      env: envWr4,
      verz: tmpZustand,
    });
    expect(frei.ok).toBe(true);
    expect(typeof frei.token).toBe("string");
    const fallStand = await store.get(`betreiber-wr4:fall:${fall.fallId}`, { type: "json" });
    expect(WR4.wr4WirksamerStand(fallStand, JETZT_DATUM.getTime() + 3000)).toBe("freigegeben");
  });
});

/* ==========================================================================
   #11 — EXPORT / DATEV & ABRECHNUNG (Lohnvorbereitung, Rechnung, SEPA)
   ========================================================================== */
describe("Fachabnahme #11 — Export / DATEV & Abrechnung", () => {
  it("DATEV Schema-3-Freeze, Feiertags-Vorrang (Allerheiligen NW), Austritt vor 28., CSV-Formelschutz & 4-Augen-Korrekturrevision", () => {
    const ym = "2026-11";
    const mLohn = {
      id: "m-lohn",
      name: "Lohn Test GmbH",
      bundesland: "NW",
      einheiten: [{ id: "e1", name: "Station" }],
      dienstarten: [
        { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 0, form: "regel" },
        { id: "BD", name: "Bereitschaft", start: "08:00", ende: "16:00", pause: 0, form: "bereitschaft" },
      ],
      zyklus: { tage: ["-"] },
      anker: "2026-11-01",
      personen: [
        personBasis("l1", "leitung", { personalnummer: "1001" }),
        personBasis("l2", "leitung", { personalnummer: "1002" }),
        personBasis("p1", "mitarbeiter", { personalnummer: "2001", nachname: "=CMD()", vorname: "Anna", wochenstunden: 0 }),
        personBasis("pAus", "mitarbeiter", { personalnummer: "2002", austritt: "2026-11-15", wochenstunden: 0 }),
      ],
      abweichungen: {
        "p1|2026-11-01": "N", // 2h am 01.11. (Allerheiligen NW = Sonntag -> Feiertag verdrängt Sonntag!) + 6h am 02.11.
        "p1|2026-11-02": "BD", // 8h Bereitschaft (1500 ungekürzt, 4.8h im Konto bei Faktor 0.6)
        "pAus|2026-11-02": "N",
      },
      erfassung: {
        "p1|2026-11-01": { start: "22:00", ende: "06:00", pause: 0, bestaetigt: true },
        "p1|2026-11-02": { start: "08:00", ende: "16:00", pause: 0, bestaetigt: true },
        "pAus|2026-11-02": { start: "22:00", ende: "06:00", pause: 0, bestaetigt: true },
      },
      einstempeln: {},
      abwesenheiten: [],
      einstellungen: { kontobeginn: "2026-11-01", nachtVon: "22:00", nachtBis: "06:00" },
      monatsabschluss: {},
    };

    const ab1 = abschliessen(mLohn, { monat: ym, trotzPrueffaellen: true }, { personId: "l1", name: "L1" }, new Date("2026-12-02T08:00:00Z"), "abs-1", "2026-12-02");
    expect("status" in ab1).toBe(false);
    const mAb1 = ab1.mandant;

    /* Feiertag (2h) verdrängt Sonntag (0h); Nacht = 8h; Bereitschaft 1500 = 8h; pAus (Austritt 15.11.) erhält unter P05/A-5 Variante A Lohnzeilen bis zum Austritt + Hinweis. */
    const zeilen = datevAusFreeze(mAb1, ym);
    expect(zeilen.find((z) => z.personalnummer === "2001" && z.lohnart === "1400")?.stunden).toBe(8);
    expect(zeilen.find((z) => z.personalnummer === "2001" && z.lohnart === "1420")?.stunden).toBe(2);
    expect(zeilen.find((z) => z.personalnummer === "2001" && z.lohnart === "1410")).toBeUndefined();
    expect(zeilen.find((z) => z.personalnummer === "2001" && z.lohnart === "1500")?.stunden).toBe(8);
    expect(zeilen.find((z) => z.personalnummer === "2002" && z.lohnart === "1400")?.stunden).toBe(8);

    const hinweise = datevHinweise(mAb1, ym);
    /* P05/A-5 Variante A: datevHinweise.ausgetreten meldet nur historische Alt-Freezes mit i=0; neue Freezes setzen i=1. */
    expect(hinweise.ausgetreten.map((x) => x.personalnummer)).toEqual([]);

    /* CSV-Export: UTF-8 BOM, CRLF, 8 Spalten, Neutralisierung von Formelzeichen (=CMD()). */
    const csv = datevCSV(mAb1, ym);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv.includes("\r\n")).toBe(true);
    const csvZeilen = csv.slice(1).split("\r\n");
    expect(csvZeilen[0]).toBe("Personalnummer;Nachname;Vorname;Lohnart;Bezeichnung;Stunden;Monat;Jahr");
    expect(csvZeilen.some((z) => z.includes("'=CMD()"))).toBe(true);
    expect(lohnausgabeDateiname(mAb1, ym, "csv")).toContain("_r1_");

    /* Lohnexport bestätigen -> Korrektur durch l1 -> neue Stunde -> l1 darf NICHT freigeben -> l2 gibt mit Differenz-Hash frei. */
    const exp = lohnexportBestaetigen(mAb1, { monat: ym, abdruck: ab1.eintrag.abdruck, stand: ab1.eintrag.stand, zeilen: datevZeilenAbdruck(zeilen) },
      { personId: "l1", name: "L1" }, new Date("2026-12-03T08:00:00Z"), "exp-1");
    expect("status" in exp).toBe(false);

    const kor = korrekturBeginnen(exp.mandant, { monat: ym, grund: "Nachtdienst 03.11. nacherfasst", anlass: "nachtrag" },
      { personId: "l1", name: "L1" }, new Date("2026-12-04T08:00:00Z"), "kor-1");
    expect("status" in kor).toBe(false);
    const mKor = {
      ...kor.mandant,
      abweichungen: { ...kor.mandant.abweichungen, "p1|2026-11-03": "N" },
      erfassung: { ...kor.mandant.erfassung, "p1|2026-11-03": { start: "22:00", ende: "06:00", pause: 0, bestaetigt: true } },
    };

    const selbstFrei = korrekturFreigeben(mKor, { monat: ym }, { personId: "l1", name: "L1" }, new Date("2026-12-05T08:00:00Z"), "kf-1", "2026-12-05");
    expect(selbstFrei.status).toBe(403);
    expect(selbstFrei.code).toBe("KORREKTUR_ZWEITE_PERSON");

    const vorschau = korrekturFreigeben(mKor, { monat: ym }, { personId: "l2", name: "L2" }, new Date("2026-12-05T08:00:00Z"), "kf-2", "2026-12-05");
    expect(vorschau.status).toBe(409);
    expect(vorschau.code).toBe("KORREKTUR_DIFFERENZ_FEHLT");

    const frei = korrekturFreigeben(mKor, { monat: ym, differenz: vorschau.differenz.abdruck },
      { personId: "l2", name: "L2" }, new Date("2026-12-05T08:05:00Z"), "kf-3", "2026-12-05");
    expect("status" in frei).toBe(false);

    const ab2 = abschliessen(frei.mandant, { monat: ym, trotzPrueffaellen: true }, { personId: "l1", name: "L1" }, new Date("2026-12-05T09:00:00Z"), "abs-2", "2026-12-05");
    expect("status" in ab2).toBe(false);
    const ex2 = exportZeilenFuer(ab2.mandant, ym);
    expect(ex2.revision).toBe(2);
    expect(ex2.korrekturZu).toBe(1);
    expect(ex2.zeilen.find((z) => z.lohnart === "1400")?.stunden).toBe(8); // Differenz R2 zu R1
    expect(datevAusFreeze(ab2.mandant, ym).find((z) => z.lohnart === "1400")?.stunden).toBe(16);
  });

  it("Rechnungsausgang (Unveränderlichkeit, Storno, Klinik enthält Pflege, Pilot) & SEPA-Adapter (fail-closed)", async () => {
    const mandantRegulaer = {
      id: "m1",
      tarif: "pro",
      preisversion: PREISVERSION_2027,
      pakete: ["klinik", "pflege"],
      paketZustimmungen: [{ paket: "klinik", datum: "2026-11-20", preis: 149, intervall: "monatlich", von: "GF" }],
    };
    const rBasis = {
      nummer: "RE-2026-001",
      datum: "2026-12-23",
      faellig: "2027-01-06",
      monat: "2026-12",
      mandantId: "m1",
      mandant: "Haus Synthetik",
      positionen: [
        { text: "Grundtarif Business", menge: "1", einzel: "249,00 €", betrag: "249,00 €" },
        { text: "Branchenpaket Klinik", menge: "1", einzel: "149,00 €", betrag: "149,00 €", paketId: "klinik" },
      ],
      netto: 398,
      steuersatz: 19,
      steuer: 75.62,
      brutto: 473.62,
    };

    const ok1 = rechnungenPruefen([rBasis], [], { mandanten: [mandantRegulaer], heute: HEUTE_ISO, jetzt: JETZT_DATUM.toISOString() });
    expect(ok1.fehler).toBeUndefined();
    expect(ok1.neu).toBe(1);
    expect(ok1.rechnungen[0].lfd).toBe(1);

    /* Manipulation bestehender Rechnung -> RECHNUNG_UNVERAENDERLICH. */
    const manipuliert = rechnungenPruefen(
      [{ ...ok1.rechnungen[0], netto: 1 }],
      ok1.rechnungen,
      { mandanten: [mandantRegulaer], heute: HEUTE_ISO, jetzt: JETZT_DATUM.toISOString() },
    );
    expect(manipuliert.fehler.code).toBe(RECHNUNG_CODE.UNVERAENDERLICH);

    /* Klinik enthält Pflege: zusätzliche Pflege-Position wird abgewiesen (RECHNUNG_PAKET). */
    const doppelPflege = rechnungenPruefen(
      [
        ...ok1.rechnungen,
        {
          ...rBasis,
          nummer: "RE-2026-002",
          positionen: [{ text: "Branchenpaket Pflege", menge: "1", einzel: "49,00 €", betrag: "49,00 €", paketId: "pflege" }],
          netto: 49,
          steuer: 9.31,
          brutto: 58.31,
        },
      ],
      ok1.rechnungen,
      { mandanten: [mandantRegulaer], heute: HEUTE_ISO, jetzt: JETZT_DATUM.toISOString() },
    );
    expect(doppelPflege.fehler.code).toBe(RECHNUNG_CODE.PAKET);

    /* Storno mit Abweichung wird abgewiesen; exakter Gegenbetrag akzeptiert. */
    const stornoFalsch = rechnungenPruefen(
      [...ok1.rechnungen, { ...rBasis, nummer: "ST-2026-001", art: "storno", bezug: "RE-2026-001", netto: -100, steuer: -19, brutto: -119 }],
      ok1.rechnungen,
      { mandanten: [mandantRegulaer], heute: HEUTE_ISO, jetzt: JETZT_DATUM.toISOString() },
    );
    expect(stornoFalsch.fehler.code).toBe(RECHNUNG_CODE.STORNO);

    /* SEPA-Adapter: LIVE_ZAHLUNG_FREIGEGEBEN=false, produktiver Adapter fail-closed, Mock erzwingt Vorankündigung & IBAN-Maskierung. */
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_VORANKUENDIGUNG_STANDARD_TAGE).toBe(14);
    const prodAdapter = produktiverZahlungsadapterHolen();
    expect(prodAdapter.ok).toBe(false);
    expect(prodAdapter.aktiv).toBe(false);
    expect(prodAdapter.adapter).toBeNull();
    expect(prodAdapter.code).toBe(ADAPTER_FEHLERCODES.LIVE_GESPERRT);

    const adapter = erzeugeMockZahlungsadapter();
    const mRes = await adapter.mandatErstellen({
      mandantId: "m1",
      mandatReferenz: "MANDAT-M1",
      kontoinhaber: "Haus Synthetik GmbH",
      iban: "DE89370400440532013000",
      schema: "CORE",
      zeichnungsDatum: "2026-12-20",
      jetztIso: JETZT_DATUM.toISOString(),
    });
    expect(mRes.ok).toBe(true);
    expect(JSON.stringify(mRes.mandat)).not.toContain("DE89370400440532013000");
    expect(mRes.mandat.ibanMaskiert).toBe(ibanMaskieren("DE89370400440532013000"));
    const mAkt = await adapter.mandatAktivieren({
      mandatReferenz: "MANDAT-M1",
      mandantId: "m1",
      pruefungBestaetigt: true,
      jetztIso: JETZT_DATUM.toISOString(),
    });
    expect(mAkt.ok).toBe(true);

    /* Einzug ohne Vorankündigung scheitert fail-closed. */
    const ohnePre = await adapter.einzugAnstossen({
      mandantId: "m1",
      mandatReferenz: "MANDAT-M1",
      rechnungsNummer: "RE-2026-001",
      endeZuEndeId: "E2E-RE-2026-001",
      betragCent: 47362,
      faelligkeitsDatum: "2027-01-10",
      einreichungsDatum: "2027-01-08",
      idempotenzSchluessel: "einzug-synthetik-1",
      jetztIso: JETZT_DATUM.toISOString(),
    });
    expect(ohnePre.ok).toBe(false);
    expect(ohnePre.code).toBe(ADAPTER_FEHLERCODES.VORANKUENDIGUNG_FEHLT);

    const rl = ruecklastschriftZuZahlungsstatus({ typ: "ruecklastschrift", datum: HEUTE_ISO, grundcode: "AM04" });
    expect(rl.ok).toBe(true);
    expect(rl.payload.rTransaktionscode).toBe("AM04");
    expect(rl.payload.mahnstatus).toBe("hinweis_entwurf");
  });
});

/* ==========================================================================
   #12 — VERTRAGS- / TARIFZUORDNUNG, PREISPARITÄT & DURCHSETZUNG
   ========================================================================== */
describe("Fachabnahme #12 — Vertrags-/Tarifzuordnung & Durchsetzung", () => {
  it("2027-Tarife, nicht-kumulative Rabatte, Priority-Sperre, Client-/Server-Preisparität & PUT-Tarifsperre", () => {
    /* Nicht-kumulative Rabatte: Pilot 20% schlägt Jahresvorauszahlung 10%, nicht auf Intelligence; Priority nie bepreist. */
    const r = preisRechnen(PREISVERSION_2027, {
      tarif: "enterprise",
      planer: 6,
      betriebsleiter: 1,
      standorte: 4,
      pakete: ["klinik", "pflege", "sicherheit"],
      inklusivPakete: ["klinik", "sicherheit"],
      addons: ["branding"],
      support: "priority", // aktiv: false -> darf nicht berechnet werden!
      intelligence: "smart",
      creditNachbuchungen: [{ id: "nach_500", menge: 1 }],
      zahlweise: "jahr",
      pilotrabatt: { seit: "2026-12-01", nummer: 1 },
      stichtag: "2027-01-15",
    });
    /* Enterprise 599 + (Klinik 149 - 99 inkl.Anrechnung = 50) + (Sicherheit 99 frei) + Pflege (in Klinik frei) + Addon 49 = 698 € rabattfähig;
       20% Pilotrabatt = 139.60 € -> 558.40 € + fest (Smart 49 + Nachbuchung 15 = 64 €) = 622.40 €; Priority = 0 €. */
    expect(r.posten.some((p) => p.art === "support")).toBe(false);
    expect(r.rabatt.art).toBe("pilot");
    expect(r.rabatt.prozent).toBe(20);
    expect(r.rabatt.betrag).toBe(139.6);
    expect(r.festbetrag).toBe(64);
    expect(r.gesamt).toBe(622.4);

    /* Parität zwischen Client fachlogik.preis() und Server preisRechnen(). */
    const mandant2027 = {
      id: "m-2027",
      name: "Parität GmbH",
      status: "aktiv",
      tarif: "enterprise",
      preisversion: PREISVERSION_2027,
      pakete: ["klinik", "pflege", "sicherheit"],
      paketZustimmungen: [
        { paket: "klinik", datum: "2026-12-20", preis: 149, intervall: "monatlich", von: "GF" },
        { paket: "sicherheit", datum: "2026-12-20", preis: 99, intervall: "monatlich", von: "GF" },
      ],
      preisgestaltung: {
        inklusivPakete: ["klinik", "sicherheit"],
        jahresvorauszahlung: { ab: "2026-12-01" },
        pilotrabatt: { seit: "2026-12-01", nummer: 1 },
        intelligence: {
          tarif: "smart",
          ab: "2026-12",
          zustimmung: { von: "GF", datum: "2026-12-01" },
          nachbuchungen: [{ monat: "2027-01", paketId: "nach_500", anzahl: 1, zustimmung: { von: "GF", datum: "2026-12-01" } }],
        },
      },
      einheiten: [{ id: "e1", name: "E1" }],
      standorte: [{ id: "s1", name: "S1" }, { id: "s2", name: "S2" }, { id: "s3", name: "S3" }, { id: "s4", name: "S4" }],
      personen: [
        ...Array.from({ length: 6 }, (_, i) => personBasis(`pl-${i}`, "planer")),
        personBasis("bl-1", "leitung"),
      ],
      dienstarten: [],
      abwesenheiten: [],
      abweichungen: {},
      erfassung: {},
      protokoll: [],
    };
    const pClient = preis({ mandanten: [mandant2027] }, mandant2027, "2027-01", {
      addons: ["branding"],
      support: "priority",
    });
    expect(inklusivPaketVon({ preisgestaltung: { inklusivPaket: "klinik" }, inklusivPaket: "pflege" })).toBe("klinik");
    expect(pClient.rechnung.gesamt).toBe(r.gesamt);
    expect(pClient.gesamt).toBe(r.gesamt);

    /* PUT /api/bestand darf Tarif eines bestehenden Vertrags nicht still umschalten (TARIFWECHSEL_EIGENER_WEG). */
    const putSperre = tarifPutPruefen({ tarif: "enterprise" }, { tarif: "basis" });
    expect(putSperre.code).toBe(TARIFWECHSEL_CODE.EIGENER_WEG);

    const wechsel = tarifWechseln(
      { id: "m1", tarif: "basis", preisversion: AKTUELLE_PREISVERSION },
      { zu: "pro", zustimmung: "Kundenfreigabe schriftlich" },
      { heute: HEUTE_ISO, von: "betreiber-1" },
    );
    expect(wechsel.ok).toBe(true);
    if (wechsel.ok) {
      expect(wechsel.eintrag.ab).toBe("2027-01");
      expect(wechsel.eintrag.zweiterFaktor).toBe(true);
    }
  });

  it("Tarifgate (tarifzugriff.mjs), Paketstände (4× Z5 vs. Z1) & Vertragsstatus (Hashkette + keine Löschung)", () => {
    const mBasis = {
      id: "m-basis",
      tarif: "basis",
      preisversion: PREISVERSION_2027,
      pakete: ["pflege"],
      preisgestaltung: {
        paketKuendigungen: { pflege: { bis: "2026-12", zum: "2027-01", von: "betreiber", datum: "2026-12-10" } },
      },
    };
    /* Shadow-Mode (protokoll) lässt durch, meldet waereBlockiert: true; strikt blockiert 403. */
    const proto = pruefeTarifZugriff({ betrieb: mBasis, funktionsNr: "T6", stichtag: "2027-01-15", durchsetzung: "protokoll" });
    expect(proto.erlaubt).toBe(true);
    expect(proto.waereBlockiert).toBe(true);
    expect(proto.pruefStatus).toBe(403);

    const striktT6 = pruefeTarifZugriff({ betrieb: mBasis, funktionsNr: "T6", stichtag: "2027-01-15", durchsetzung: "strikt" });
    expect(striktT6.blockiert).toBe(true);
    expect(striktT6.code).toBe(TARIF_FEHLERCODES.NICHT_ENTHALTEN);

    /* Gekündigtes Paket ab Folgetag nach Kündigungsdatum blockiert mit PAKET_GEKUENDIGT. */
    const striktPaket = pruefeTarifZugriff({ betrieb: mBasis, funktionsNr: "fachkraftquote", stichtag: "2027-01-01", durchsetzung: "strikt" });
    expect(striktPaket.blockiert).toBe(true);
    expect(striktPaket.code).toBe(TARIF_FEHLERCODES.PAKET_GEKUENDIGT);

    /* Gesetzliche Pflichtfunktionen & DSGVO bleiben in jedem Tarif frei; Alt-Basis behält Bestandsschutz für R7/R8. */
    expect(pruefeTarifZugriff({ betrieb: mBasis, funktionsNr: "arbzg", stichtag: "2027-01-15", durchsetzung: "strikt" }).erlaubt).toBe(true);
    expect(pruefeTarifZugriff({ betrieb: mBasis, funktionsNr: "governance", rolle: "betriebsrat", stichtag: "2027-01-15", durchsetzung: "strikt" }).erlaubt).toBe(true);
    expect(pruefeTarifZugriff({
      betrieb: { id: "alt", tarif: "basis", preisversion: "2026-12-11" },
      funktionsNr: "R7",
      stichtag: "2027-01-15",
      durchsetzung: "strikt",
    }).erlaubt).toBe(true);

    /* NEU-3A/§6: alle 8 aktiven Pakete Z5 buchbar, gastronomie bleibt Z1 geplant. */
    for (const pid of ["sicherheit", "pflege", "klinik", "industrie", "pflegeeinrichtungen", "krankenhaus", "ambulante_pflege", "logistik", "werk_objektschutz", "komplexe_wechselschicht"]) {
      expect(paketZustand(pid), pid).toBe(5);
      expect(paketBuchbar(pid), pid).toBe(true);
    }
    expect(paketZustand("gastronomie")).toBe(1);
    expect(SELBSTSTART_BUCHT_PAKET).toBe(false);

    /* Vertragsstatus: LOESCHUNG_DURCH_VERTRAGSENDE = false, Hashkette erkennt Manipulation, Gründung in Vorbereitung. */
    expect(LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
    const v0 = vertragAnlegen({
      raum: "r-v1",
      mandantId: "m1",
      startStatus: "testbetrieb",
      am: HEUTE_ISO,
      heute: HEUTE_ISO,
      durch: "betreiber-1",
      kaufmaennischeRef: "K-1001",
    });
    expect(v0.ok).toBe(true);
    const v1 = gruendungSetzen(v0.vertrag, {
      gruendungInVorbereitung: true,
      am: HEUTE_ISO,
      heute: HEUTE_ISO,
      durch: "betreiber-1",
      vermerk: "Notartermin angefragt",
    });
    expect(v1.ok).toBe(true);
    const vBlock = statusWechseln(v1.vertrag, {
      nach: "aktiv",
      am: HEUTE_ISO,
      heute: HEUTE_ISO,
      durch: "betreiber-1",
      vertragsbeginn: "2027-01-01",
      vermerk: "Vertrag aktiv gesetzt",
    });
    expect(vBlock.ok).toBe(false);
    expect(vBlock.code).toBe("GRUENDUNG_IN_VORBEREITUNG");
    const v1b = gruendungSetzen(v1.vertrag, {
      gruendungInVorbereitung: false,
      am: HEUTE_ISO,
      heute: HEUTE_ISO,
      durch: "betreiber-1",
      vermerk: "Handelsregister eingetragen",
    });
    expect(v1b.ok).toBe(true);
    const v2 = statusWechseln(v1b.vertrag, {
      nach: "aktiv",
      am: HEUTE_ISO,
      heute: HEUTE_ISO,
      durch: "betreiber-1",
      vertragsbeginn: "2027-01-01",
      vermerk: "Vertrag aktiv gesetzt",
    });
    expect(v2.ok).toBe(true);
    expect(vertragPruefen(v2.vertrag).ok).toBe(true);

    const manipuliert = { ...v2.vertrag, status: "abgeschlossen" };
    expect(vertragPruefen(manipuliert).ok).toBe(false);
  });
});
