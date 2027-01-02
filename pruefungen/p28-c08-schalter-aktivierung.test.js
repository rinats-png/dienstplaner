/* ==========================================================================
   P28-C08 — Schalter-Aktivierung Mitbestimmung & Ausfallkette

   Prüft:
   - CENTRIC_MITBESTIMMUNG_WORKFLOW:
     * Exportierte Konstante CENTRIC_MITBESTIMMUNG_WORKFLOW bleibt false
       (blockiert die dynamische Laufzeit-Aktivierung per process.env nirgends).
     * Nur exakt "true" schaltet Fachkern, Weg (mitbestimmungAktion) und
       Handler-Gate (config.aktiv()) ein; sonst fail-closed 404 / WORKFLOW_DEAKTIVIERT.
   - CENTRIC_AUSFALLKETTE_AN / AUSFALLKETTE_AN / istAusfallketteAktiv:
     * Default beim Laden ohne Env bleibt strikt false (fail-closed).
     * Frischimport mit CENTRIC_AUSFALLKETTE_AN="true" (wie .env beim Serverstart)
       aktiviert AUSFALLKETTE_AN sauber, bewahrt aber das betriebsspezifische Opt-in
       (0 Ketten, 0 Angebote, 0 Versand, 404 ohne vollständiges Opt-in).
     * Explizites CENTRIC_AUSFALLKETTE_AN="false" überschreibt Alt-Fallback
       AUSFALLKETTE_AN="true"; Alt-Fallback greift nur bei ungesetztem
       CENTRIC_AUSFALLKETTE_AN und wahrt ebenfalls das Betriebs-Opt-in.
     * Nicht-exakte Werte aktivieren niemals.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  CENTRIC_MITBESTIMMUNG_WORKFLOW,
  GENEHMIGT_DURCH_ZEITABLAUF,
  mitbestimmungWorkflowAktiv,
  gegenstandSnapshotHash,
  vorgangErstellen,
  workflowUebergang,
  auflageErfuellen,
  pruefeWorkflowVerlauf,
} from "../server/lib/mitbestimmung-workflow.mjs";
import { akteurAusSitzung, mitbestimmungAktion } from "../server/lib/mitbestimmung-weg.mjs";
import { mitbestimmungWorkflowSchalterAn } from "../server/lib/schalter.mjs";
import {
  AUSFALLKETTE_AN as DEFAULT_AUSFALLKETTE_AN,
  ausfallketteMasterAn,
  ausfallketteKonfig,
  ausfallketteBereitschaft,
  istAusfallketteAktiv,
} from "../server/lib/ausfallkette.mjs";

const DATUM = "2099-05-15";
const JETZT = new Date("2099-05-10T08:00:00Z");
const SNAP = { regel: "Ruhezeit 11 h", fassung: 1 };
const SNAP_HASH = gegenstandSnapshotHash(SNAP);
const LEITUNG = akteurAusSitzung({ rolle: "leitung", person: "l1", einheit: null });
const BR = akteurAusSitzung({ rolle: "betriebsrat", person: null, einheit: "ALLE" });
const ZP_VOLL = {
  zustellpruefungOk: true,
  zustellpruefungAm: "2099-05-01T09:00:00.000Z",
  zustellpruefungRef: "ZP-2099-C08",
};
const AK_VOLL = { an: true, freigabeRef: "FG-2099-C08", ...ZP_VOLL };
const NICHT_EXAKT = [undefined, "", "false", "TRUE", "True", " true", "true ", "1", "0", "ja", "an", "yes"];

const ENV_KEYS = [
  "CENTRIC_MITBESTIMMUNG_WORKFLOW",
  "CENTRIC_AUSFALLKETTE_AN",
  "AUSFALLKETTE_AN",
  "CENTRIC_DATEN",
  "CENTRIC_ZUSTAND",
  "CENTRIC_ABLAGE",
  "CENTRIC_PFEFFER",
];
const ENV_BACKUP = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

const person = (id, rolle = "mitarbeiter") => ({
  id,
  vorname: `Vor${id}`,
  nachname: `Nach${id}`,
  rolle,
  bereich: "e1",
  qualifikationen: [],
  eintritt: "2020-01-01",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
});

function basisBetrieb(akKonfig) {
  return {
    id: "m1",
    name: "Musterbetrieb",
    bundesland: "NW",
    einheiten: [{ id: "e1", name: "Einheit 1" }],
    dienstarten: [
      { id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    ],
    zyklus: { tage: ["-"] },
    anker: "2099-05-01",
    personen: [person("x1"), person("k1"), person("p1", "planer")],
    abweichungen: { [`x1|${DATUM}`]: "F" },
    abwesenheiten: [],
    krankmeldungen: [],
    erfassung: {},
    einstempeln: {},
    aenderungen: [],
    nachrichten: [],
    einspruenge: [],
    anfragen: [],
    freigaben: {},
    einstellungen: akKonfig
      ? { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4, ausfallkette: akKonfig }
      : { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 },
  };
}

let wurzel;
let zustand;
let raumNr = 0;

function setEnv(key, wert) {
  if (wert === undefined) delete process.env[key];
  else process.env[key] = wert;
}

async function ladeAusfallketteMitEnv(envMap) {
  vi.resetModules();
  setEnv("CENTRIC_AUSFALLKETTE_AN", envMap.CENTRIC_AUSFALLKETTE_AN);
  setEnv("AUSFALLKETTE_AN", envMap.AUSFALLKETTE_AN);
  const { getStore } = await import("../server/lib/ablage.mjs");
  const B = await import("../server/lib/bestand.mjs");
  const ausfall = await import("../server/lib/ausfallkette.mjs");
  const takt = await import("../server/lib/ausfallkette-takt.mjs");
  const store = getStore({ name: "centric", consistency: "strong" });
  return { store, B, ausfall, takt };
}

async function neuerRaum(B, store, mandant) {
  const raum = `p28c08-${++raumNr}`;
  await B.bestandSchreiben(store, raum, { version: 9, mandanten: [mandant] }, { durch: "Pruefung" });
  return raum;
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p28c08-"));
  zustand = `${wurzel}-zustand`;
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = ["pfeffer", "nur", "zum", "pruefen", "0123456789"].join("-");
});

afterEach(() => {
  delete process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW;
  delete process.env.CENTRIC_AUSFALLKETTE_AN;
  delete process.env.AUSFALLKETTE_AN;
});

afterAll(async () => {
  for (const k of ENV_KEYS) setEnv(k, ENV_BACKUP[k]);
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

describe("P28-C08: Mitbestimmungs-Workflow (CENTRIC_MITBESTIMMUNG_WORKFLOW)", () => {
  it("lässt Export-Konstanten dunkel (false), blockiert aber die Laufzeit-Aktivierung per process.env nicht", async () => {
    expect(CENTRIC_MITBESTIMMUNG_WORKFLOW).toBe(false);
    expect(GENEHMIGT_DURCH_ZEITABLAUF).toBe(false);
    const mod = await import("../server/funktionen/mitbestimmung.mjs");

    for (const wert of NICHT_EXAKT) {
      setEnv("CENTRIC_MITBESTIMMUNG_WORKFLOW", wert);
      expect(mitbestimmungWorkflowAktiv(), String(wert)).toBe(false);
      expect(mitbestimmungWorkflowSchalterAn(), String(wert)).toBe(false);
      expect(mod.config.aktiv(), String(wert)).toBe(false);
      const aus = mitbestimmungAktion([], {
        aktion: "anlegen",
        gegenstand: "regelwerk",
        titel: "Testregel",
        geltungsbereich: "ALLE",
        snapshot: SNAP,
      }, { akteur: LEITUNG, jetzt: JETZT, id: "mb-aus-1" });
      expect(aus, String(wert)).toMatchObject({ ok: false, status: 404, code: "WORKFLOW_DEAKTIVIERT" });
    }

    process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW = "true";
    expect(CENTRIC_MITBESTIMMUNG_WORKFLOW).toBe(false);
    expect(mitbestimmungWorkflowAktiv()).toBe(true);
    expect(mitbestimmungWorkflowSchalterAn()).toBe(true);
    expect(mod.config.aktiv()).toBe(true);

    const erstellt = vorgangErstellen({
      id: "mb-kern-1",
      gegenstand: "regelwerk",
      titel: "Kernregel",
      geltungsbereich: "ALLE",
      snapshot: SNAP,
      fristBis: "2099-05-30",
      am: JETZT.toISOString(),
      akteur: LEITUNG,
    });
    expect(erstellt.ok).toBe(true);
    const vorgelegt = workflowUebergang(erstellt.vorgang, {
      zielStatus: "vorgelegt",
      am: JETZT.toISOString(),
      akteur: LEITUNG,
    });
    expect(vorgelegt.ok).toBe(true);
    const stell = workflowUebergang(vorgelegt.vorgang, {
      zielStatus: "stellungnahme",
      am: JETZT.toISOString(),
      akteur: BR,
      aktuellerSnapshotHash: SNAP_HASH,
    });
    expect(stell.ok).toBe(true);
    const mitAufl = workflowUebergang(stell.vorgang, {
      zielStatus: "mit_auflagen",
      am: JETZT.toISOString(),
      akteur: BR,
      aktuellerSnapshotHash: SNAP_HASH,
      auflagen: [{ id: "A1", text: "Aushang 14 Tage vorher" }],
    });
    expect(mitAufl.ok).toBe(true);
    const erfuellt = auflageErfuellen(mitAufl.vorgang, {
      auflageId: "A1",
      nachweis: "Aushang dokumentiert",
      am: JETZT.toISOString(),
      akteur: LEITUNG,
      aktuellerSnapshotHash: SNAP_HASH,
    });
    expect(erfuellt.ok).toBe(true);
    const wirksam = workflowUebergang(erfuellt.vorgang, {
      zielStatus: "wirksam",
      am: JETZT.toISOString(),
      akteur: BR,
      aktuellerSnapshotHash: SNAP_HASH,
    });
    expect(wirksam.ok).toBe(true);
    expect(pruefeWorkflowVerlauf(wirksam.vorgang).ok).toBe(true);

    const viaWeg = mitbestimmungAktion([], {
      aktion: "anlegen",
      gegenstand: "regelwerk",
      titel: "Wegregel",
      geltungsbereich: "ALLE",
      snapshot: SNAP,
    }, { akteur: LEITUNG, jetzt: JETZT, id: "mb-weg-1" });
    expect(viaWeg.ok).toBe(true);
    expect(viaWeg.vorgang.status).toBe("entwurf");
  });

  it("lässt nach Deaktivieren über process.env sofort wieder 404 / WORKFLOW_DEAKTIVIERT greifen", () => {
    process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW = "true";
    expect(mitbestimmungWorkflowAktiv()).toBe(true);
    process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW = "false";
    expect(mitbestimmungWorkflowAktiv()).toBe(false);
    const r = vorgangErstellen({
      id: "mb-aus-2",
      gegenstand: "regelwerk",
      titel: "Gesperrt",
      geltungsbereich: "ALLE",
      snapshot: SNAP,
      am: JETZT.toISOString(),
      akteur: LEITUNG,
    });
    expect(r).toMatchObject({ ok: false, code: "WORKFLOW_DEAKTIVIERT" });
  });
});

describe("P28-C08: Ausfallkette (CENTRIC_AUSFALLKETTE_AN / AUSFALLKETTE_AN / istAusfallketteAktiv)", () => {
  it("bleibt ohne Env beim Default-Import fail-closed false, auch bei vollem Betriebs-Opt-in", () => {
    expect(DEFAULT_AUSFALLKETTE_AN).toBe(false);
    expect(ausfallketteMasterAn({})).toBe(false);
    expect(istAusfallketteAktiv(basisBetrieb(AK_VOLL))).toBe(false);
  });

  it("aktiviert bei CENTRIC_AUSFALLKETTE_AN=true sauber und bewahrt striktes Betriebs-Opt-in (0 Wirkung ohne Opt-in)", async () => {
    const { store, B, ausfall, takt } = await ladeAusfallketteMitEnv({ CENTRIC_AUSFALLKETTE_AN: "true" });
    expect(ausfall.AUSFALLKETTE_AN).toBe(true);

    const unvollstaendigeKonfigs = [
      null,
      { an: false, freigabeRef: "FG-1", ...ZP_VOLL },
      { an: true, ...ZP_VOLL },
      { an: true, freigabeRef: "   ", ...ZP_VOLL },
      { an: true, freigabeRef: "FG-1", zustellpruefungOk: false, zustellpruefungAm: ZP_VOLL.zustellpruefungAm, zustellpruefungRef: "ZP-1" },
      { an: true, freigabeRef: "FG-1", zustellpruefungOk: true, zustellpruefungAm: "2099-02-30", zustellpruefungRef: "ZP-1" },
      { an: true, freigabeRef: "FG-1", zustellpruefungOk: true, zustellpruefungAm: ZP_VOLL.zustellpruefungAm, zustellpruefungRef: "" },
    ];

    for (const konf of unvollstaendigeKonfigs) {
      const m = basisBetrieb(konf);
      expect(ausfall.ausfallketteKonfig(m).an).toBe(false);
      expect(ausfall.istAusfallketteAktiv(m)).toBe(false);
      const bereit = ausfall.ausfallketteBereitschaft(m, { env: { CENTRIC_AUSFALLKETTE_AN: "true" } });
      expect(bereit.masterAn).toBe(true);
      expect(bereit.aktiv).toBe(false);
      expect(bereit.bereit).toBe(false);
      expect(bereit.schalterQuelle).toBe("CENTRIC_AUSFALLKETTE_AN");
    }

    const mOhne = basisBetrieb(null);
    const raumOhne = await neuerRaum(B, store, mOhne);
    expect(await takt.ketteStartenOderAktualisieren({
      store, raum: raumOhne, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "abwesenheit", ausfallPersonId: "x1", jetzt: JETZT,
    })).toBeNull();
    expect(await takt.ladeBetriebsketten(store, raumOhne, "m1")).toEqual([]);
    expect(await takt.ausfallStatusPlanungBenachrichtigen(store, {
      raum: raumOhne, mandantId: "m1", kette: { id: "ak-test", status: "ESKALIERT", datum: DATUM, dienstId: "F" }, jetzt: JETZT,
    })).toEqual({ ids: [] });
    expect(await takt.ausfallUeberVersandZustellen(store, {
      raum: raumOhne, mandantId: "m1", anfrageId: "ak-test", jetzt: JETZT,
    })).toEqual({ ok: true, uebersprungen: true });
    expect((await takt.angebotZusagenInKette({
      store, sitzung: { rolle: "mitarbeiter", person: "k1", bestand: raumOhne, betrieb: 0, mandantId: "m1" },
      ketteId: "ak-test", anfrageId: "ak-test", jetzt: JETZT,
    })).status).toBe(404);
    expect((await takt.angebotAbsagenInKette({
      store, sitzung: { rolle: "mitarbeiter", person: "k1", bestand: raumOhne, betrieb: 0, mandantId: "m1" },
      ketteId: "ak-test", anfrageId: "ak-test", jetzt: JETZT,
    })).status).toBe(404);

    const mMit = basisBetrieb(AK_VOLL);
    expect(ausfall.istAusfallketteAktiv(mMit)).toBe(true);
    const bereitVoll = ausfall.ausfallketteBereitschaft(mMit, { env: { CENTRIC_AUSFALLKETTE_AN: "true" } });
    expect(bereitVoll).toMatchObject({
      bereit: true,
      aktiv: true,
      masterAn: true,
      betriebOptIn: true,
      zustellpruefungVollstaendig: true,
      schalterQuelle: "CENTRIC_AUSFALLKETTE_AN",
      fehlend: [],
    });
    expect(JSON.stringify(bereitVoll)).not.toContain("FG-2099-C08");
    expect(JSON.stringify(bereitVoll)).not.toContain("ZP-2099-C08");

    const raumMit = await neuerRaum(B, store, {
      ...mMit,
      abwesenheiten: [{ id: "ab1", personId: "x1", art: "krank", von: DATUM, bis: DATUM }],
    });
    const start = await takt.ketteStartenOderAktualisieren({
      store, raum: raumMit, mandantId: "m1", datum: DATUM, dienstId: "F",
      ausloeser: "krankmeldung_endgueltig", ausfallPersonId: "x1", jetzt: JETZT,
    });
    expect(start).not.toBeNull();
    expect(start.neu).toBe(true);
    expect(start.kette.status).toBe(ausfall.AUSFALLKETTE_ZUSTAENDE.WARTET_ANTWORT);
    expect(start.pushNachrichten).toHaveLength(1);

    const ausWeiter = await takt.ketteWeiterleiten({
      store, raum: raumMit, mandantId: "m1", ketteId: start.kette.id,
      grund: "frist", jetzt: JETZT, opt: { an: false },
    });
    expect(ausWeiter).toMatchObject({ uebersprungen: true, schalterAus: true });
  });

  it("lässt explizites CENTRIC_AUSFALLKETTE_AN=false den Alt-Fallback AUSFALLKETTE_AN=true übersteuern", async () => {
    const { ausfall } = await ladeAusfallketteMitEnv({
      CENTRIC_AUSFALLKETTE_AN: "false",
      AUSFALLKETTE_AN: "true",
    });
    expect(ausfall.AUSFALLKETTE_AN).toBe(false);
    expect(ausfall.istAusfallketteAktiv(basisBetrieb(AK_VOLL))).toBe(false);
  });

  it("aktiviert Alt-Fallback AUSFALLKETTE_AN=true nur bei ungesetztem CENTRIC_AUSFALLKETTE_AN und weiter nur mit Opt-in", async () => {
    const { ausfall } = await ladeAusfallketteMitEnv({
      CENTRIC_AUSFALLKETTE_AN: undefined,
      AUSFALLKETTE_AN: "true",
    });
    expect(ausfall.AUSFALLKETTE_AN).toBe(true);
    expect(ausfall.istAusfallketteAktiv(basisBetrieb(null))).toBe(false);
    expect(ausfall.istAusfallketteAktiv(basisBetrieb(AK_VOLL))).toBe(true);
    expect(ausfall.ausfallketteBereitschaft(basisBetrieb(AK_VOLL), { env: { AUSFALLKETTE_AN: "true" } }).schalterQuelle)
      .toBe("AUSFALLKETTE_AN");
  });

  it("lehnt nicht-exakte CENTRIC_AUSFALLKETTE_AN-Werte fail-closed ab", async () => {
    for (const wert of ["", "TRUE", "True", " true", "true ", "1", "0", "ja", "an", "yes"]) {
      const { ausfall } = await ladeAusfallketteMitEnv({ CENTRIC_AUSFALLKETTE_AN: wert });
      expect(ausfall.AUSFALLKETTE_AN, JSON.stringify(wert)).toBe(false);
      expect(ausfall.istAusfallketteAktiv(basisBetrieb(AK_VOLL)), JSON.stringify(wert)).toBe(false);
      expect(ausfallketteKonfig(basisBetrieb(AK_VOLL)).an, JSON.stringify(wert)).toBe(true);
    }
  });
});
