/* ==========================================================================
   W15 — GEMINI F1–F8 WIRING (IDs: 54-F1..F6, 54-F8, 55-F7A) + IMP-9 IMPORT-PORT

   Prüft alle 8 Funktionen über das echte `erzeugeGeminiFunktionsDispatcher()`
   (inkl. `geminiLaufzeitFuerServer` / `http-transport` / `gateway` / `pruefer`)
   und über die echten HTTP-Handler (rein synthetisch, 0 echte Netzaufrufe):
     - Gate geschlossen → strikt fail-closed, deterministisch, 0 Netzaufrufe
     - Gate offen + injizierter Dispatcher/fetchFn → echter Aufruf & Kennzeichnung
     - Fehlender Betriebs-Opt-in / erschöpfte Credits / RBAC / RB-5 → abgelehnt
     - 54-F8 Spezifikationslücke S1: Schichtmodell-Vergleich & -Erklärung
     - IMP-9: KI_PORT_AUS bleibt fail-closed; erzeugeGeminiImportPort nutzt Dispatcher
   ========================================================================== */

import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { erzeugeGeminiFunktionsDispatcher } from "../server/lib/intelligence/transport/gemini-dispatcher.mjs";
import { GEMINI_ENV_NAMEN } from "../server/lib/intelligence/transport/gemini-status.mjs";
import { LIVE_SCHLUESSEL_NAME } from "../server/lib/intelligence/gateway/anbieter-live.mjs";
import { erzeugeSchluesselbund, SCHLUESSEL_NAMEN } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { NAMENSPOLITIK_WERTE } from "../server/lib/intelligence/gateway/namenspolitik.mjs";
import { sperrlisteBilden } from "../server/lib/intelligence/leckpruefung.mjs";
import { offenePersonenAm } from "../server/lib/klaerung.mjs";

import { erklaeren, ERKLAERER_TEXT, ERKLAERER_HINWEIS } from "../server/lib/intelligence/funktionen/erklaerer.mjs";
import { ausfallVorschlag, F3_TEXT } from "../server/lib/intelligence/funktionen/ausfallvorschlag.mjs";
import { leitstandFaktenquelle } from "../server/lib/intelligence/funktionen/leitstand-fakten.mjs";
import { nachrichtenEntwurf } from "../server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs";
import { frageAnDaten } from "../server/lib/intelligence/funktionen/fragen-an-daten.mjs";
import { altplanVorschau, F7A_TEXT } from "../server/lib/intelligence/funktionen/altplan.mjs";
import { altplanTabelleMaskieren } from "../server/lib/intelligence/funktionen/altplan-maskierung.mjs";
import {
  schichtmodellFaktenquelle,
  schichtmodellVergleich,
  schichtmodellErklaeren,
  F8_ERKLAERUNG_NICHT_VERFUEGBAR,
} from "../server/lib/intelligence/funktionen/schichtmodell-fakten.mjs";
import {
  KI_PORT_AUS,
  erzeugeGeminiImportPort,
  kiVorschlagEinholen,
} from "../server/lib/import/ki-schnittstelle.mjs";
import { analysieren } from "../server/lib/import/personen.mjs";

vi.setConfig({ testTimeout: 30000 });

const WIRT = "127.0.0.1:3000";
const AM = "2026-12-01T08:00:00.000Z";
const HEUTE = "2026-12-25";
const TAG = "2026-12-28";
const VORTAG = "2026-12-27";
const TEST_KEY = ["dummy", "test", "w15", "0".repeat(16)].join("-");
const TEST_PROJEKT = "synth-w15-gcp-proj-42";
const NAMENSPOLITIK = { version: "np-1", ...NAMENSPOLITIK_WERTE };
const SCHALTER_AN = { prozess: () => "an", laufzeit: () => "an" };

const BUND_ENV = {
  [SCHLUESSEL_NAMEN.alias]: randomBytes(32).toString("hex"),
  [SCHLUESSEL_NAMEN.mac]: randomBytes(32).toString("hex"),
};

function offenesEnv() {
  return {
    [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
    [LIVE_SCHLUESSEL_NAME]: TEST_KEY,
    [GEMINI_ENV_NAMEN.endpunkt]: "vertex_gemini",
    [GEMINI_ENV_NAMEN.projekt]: TEST_PROJEKT,
    [GEMINI_ENV_NAMEN.region]: "europe-west3",
    [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-20",
    [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "200",
    [GEMINI_ENV_NAMEN.eurJeUsd]: "1.0",
  };
}

function geschlossenesEnv() {
  return {
    ...offenesEnv(),
    [GEMINI_ENV_NAMEN.liveSchalter]: "aus",
  };
}

function geminiAntwort(text) {
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    text: async () => JSON.stringify({
      candidates: [{
        content: { parts: [{ text: JSON.stringify({ text }) }] },
        finishReason: "STOP",
      }],
      usageMetadata: { promptTokenCount: 90, candidatesTokenCount: 30 },
    }),
  };
}

function erzeugeTestDispatcher({ env = offenesEnv(), bestandObj, fetchFn, funktionenFreigegeben, tarifFuer = () => "intelligence", betriebAktiv = () => true, faktenquelle } = {}) {
  const f = fetchFn || vi.fn(async () => geminiAntwort("Die gepruefte Uebersicht liegt vor."));
  const dispatcher = erzeugeGeminiFunktionsDispatcher({
    env,
    ladeBestand: async () => bestandObj,
    schluesselbund: erzeugeSchluesselbund({ env: BUND_ENV }),
    audit: { pflicht: async () => true, melden: async () => true },
    versionen: { engine: "1.0", regelstand: "1.0", tarifstand: "2026-12" },
    tarifFuer,
    senke: async () => {},
    startStand: { betriebe: {}, gesamt: { tag: HEUTE, credits: 0, kostenTag: 0 } },
    jetzt: () => Date.parse("2026-12-25T10:00:00.000Z"),
    schalter: SCHALTER_AN,
    betriebAktiv,
    funktionenFreigegeben: funktionenFreigegeben || ["F1", "F2", "F3", "F4", "F5", "F6", "F7A", "F8"],
    namenspolitik: NAMENSPOLITIK,
    faktenquelle,
    fetchFn: f,
  });
  return { dispatcher, fetchFn: f };
}

function kiSteuerungAn(funktionen, extra = {}) {
  return {
    betrieb: { an: true, am: AM },
    betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
    funktionen: Object.fromEntries(funktionen.map((id) => [id, { an: true, am: AM }])),
    ...extra,
  };
}

const person = (id, vn, nn, rolle = "mitarbeiter", extra = {}) => ({
  id, vorname: vn, nachname: nn, rolle, bereich: "e1", wochenstunden: 38,
  imSchichtdienst: rolle === "mitarbeiter", qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  ...extra,
});

function synthBetrieb({ id = "m1", tarif = "enterprise", kiFunktionen = ["F1", "F2", "F3", "F4", "F5", "F6", "F7A", "F8"], je = 6, folge = ["F", "F", "S", "S", "-", "-", "-"], extra = {} } = {}) {
  const einheiten = ["e1", "e2", "e3"].map((eid, i) => ({ id: eid, name: `Wohnbereich ${i + 1}`, versatzTage: i * 2 }));
  const team = einheiten.flatMap((e, ei) => Array.from({ length: je }, (_, i) =>
    person(`${e.id}p${i}`, `Mitarb${ei}${i}`, `Nachname${ei}${i}`, "mitarbeiter", {
      bereich: e.id,
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e.id }],
      personalnummer: `${1000 + ei * 100 + i}`,
    })));
  return {
    id,
    name: "Synthetik Haus",
    bundesland: "HB",
    tarif,
    anker: "2026-01-05",
    zyklus: { tage: folge },
    einheiten,
    qualifikationen: [],
    dienstarten: [
      { id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } },
      { id: "S", kurz: "S", name: "Spaet", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } },
      { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    ],
    personen: [
      person("lt", "Lena", "Leitung", "leitung", { personalnummer: "9001" }),
      person("pl", "Paul", "Planer", "planer", { personalnummer: "9002" }),
      person("sv", "Sven", "Nordwald", "subplaner", { personalnummer: "9003" }),
      person("br", "Bea", "Rat", "betriebsrat", { personalnummer: "9004" }),
      person("ma", "Mara", "Aktiv", "mitarbeiter", { personalnummer: "9005" }),
      person("x1", "Xenia", "Bergmann", "mitarbeiter", { personalnummer: "9006" }),
      person("k1", "Karin", "Direkt", "mitarbeiter", { personalnummer: "9007" }),
      person("k2", "Kurt", "Nahe", "mitarbeiter", { personalnummer: "9008" }),
      person("k3", "Klara", "Abwesend", "mitarbeiter", { personalnummer: "9009" }),
      person("k4", "Karl", "Offen", "mitarbeiter", { personalnummer: "9010" }),
      ...team,
    ],
    abweichungen: { [`x1|${TAG}`]: "F", [`k2|${VORTAG}`]: "S", [`k2|${TAG}`]: "F" },
    abwesenheiten: [{ id: "ab1", personId: "k3", von: TAG, bis: "2026-12-29", art: "krank", grund: "Grippe", anmerkung: "Diagnose J11" }],
    krankmeldungen: [{ id: "km1", personId: "k4", von: TAG, bis: TAG, status: "eingegangen", verlauf: [], notiz: "Magen-Darm" }],
    nachrichten: [],
    notrufe: [],
    anfragen: [],
    einstellungen: { ruhezeit: 11, maxFolge: 6, ...(kiFunktionen.length ? { kiSteuerung: kiSteuerungAn(kiFunktionen) } : {}) },
    ...extra,
  };
}

const bestandVon = (m) => ({ version: 9, mandanten: [m] });
const SITZUNG_LT = { rolle: "leitung", person: "lt", bestand: "w15-raum", betrieb: 0, mandantId: "m1" };
const SITZUNG_PL = { rolle: "planer", person: "pl", bestand: "w15-raum", betrieb: 0, mandantId: "m1" };

describe("W15 Kern-Wiring: F1, F2, F3, F4, F5, F6, F7A, F8", () => {
  it("54-F1 & 54-F2 (Erklärer): Gate zu → deterministisch & 0 Netz; Gate offen → echter Gemini-Dispatcher-Aufruf", async () => {
    const b = bestandVon(synthBetrieb());
    const closed = erzeugeTestDispatcher({ env: geschlossenesEnv(), bestandObj: b });
    const f1Zu = await erklaeren({
      sitzung: SITZUNG_LT, anfrage: { art: "zelle", personId: "x1", datum: TAG }, heute: HEUTE,
      ladeBestand: async () => b, schalter: SCHALTER_AN, funktionenFreigegeben: ["F1", "F2"],
      dispatcher: closed.dispatcher,
    });
    expect(f1Zu.funktion).toBe("F1");
    expect(f1Zu.zusammenfassung).toEqual({ verfuegbar: false, text: ERKLAERER_TEXT });
    expect(closed.fetchFn).not.toHaveBeenCalled();

    const open1 = erzeugeTestDispatcher({
      bestandObj: b,
      fetchFn: vi.fn(async () => geminiAntwort("Die geplante Schicht entspricht den hinterlegten Regeln.")),
    });
    const f1Auf = await erklaeren({
      sitzung: SITZUNG_LT, anfrage: { art: "zelle", personId: "x1", datum: TAG }, heute: HEUTE,
      ladeBestand: async () => b, schalter: SCHALTER_AN, funktionenFreigegeben: ["F1", "F2"],
      dispatcher: open1.dispatcher,
    });
    expect(open1.fetchFn).toHaveBeenCalledTimes(1);
    expect(f1Auf.zusammenfassung).toMatchObject({
      verfuegbar: true,
      quelle: "gemini",
      text: "Die geplante Schicht entspricht den hinterlegten Regeln.",
      hinweis: ERKLAERER_HINWEIS,
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });

    const open2 = erzeugeTestDispatcher({
      bestandObj: b,
      fetchFn: vi.fn(async () => geminiAntwort("Der Hinweis betrifft die gepruefte Ruhezeit.")),
    });
    const f2Auf = await erklaeren({
      sitzung: SITZUNG_PL, anfrage: { art: "befund", befundId: `ruhezeit|${TAG}|k2`, datum: TAG }, heute: HEUTE,
      ladeBestand: async () => b, schalter: SCHALTER_AN, funktionenFreigegeben: ["F1", "F2"],
      dispatcher: open2.dispatcher,
    });
    expect(open2.fetchFn).toHaveBeenCalledTimes(1);
    expect(f2Auf.funktion).toBe("F2");
    expect(f2Auf.zusammenfassung).toMatchObject({
      verfuegbar: true,
      quelle: "gemini",
      text: "Der Hinweis betrifft die gepruefte Ruhezeit.",
    });
  });

  it("54-F3 (Ausfall-Vorschlag): Gate zu → 0 Netz; ohne creditsFreigabe fail-closed; mit creditsFreigabe=8 → echter Aufruf & RB-5 bleibt aktiv", async () => {
    const b = bestandVon(synthBetrieb());
    const closed = erzeugeTestDispatcher({ env: geschlossenesEnv(), bestandObj: b });
    const f3Zu = await ausfallVorschlag({
      sitzung: SITZUNG_LT, anfrage: { ausfaelle: [{ personId: "x1", von: TAG }] }, heute: HEUTE,
      ladeBestand: async () => b, ausgeschlossenAm: offenePersonenAm,
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F3"], dispatcher: closed.dispatcher,
      creditsFreigabe: 8,
    });
    expect(f3Zu.zusammenfassung).toEqual({ verfuegbar: false, text: F3_TEXT });
    expect(closed.fetchFn).not.toHaveBeenCalled();

    const ohneFreigabe = erzeugeTestDispatcher({ bestandObj: b });
    const f3Ohne = await ausfallVorschlag({
      sitzung: SITZUNG_LT, anfrage: { ausfaelle: [{ personId: "x1", von: TAG }] }, heute: HEUTE,
      ladeBestand: async () => b, ausgeschlossenAm: offenePersonenAm,
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F3"], dispatcher: ohneFreigabe.dispatcher,
    });
    expect(f3Ohne.zusammenfassung).toEqual({ verfuegbar: false, text: F3_TEXT });
    expect(ohneFreigabe.fetchFn).not.toHaveBeenCalled();

    const open = erzeugeTestDispatcher({
      bestandObj: b,
      fetchFn: vi.fn(async () => geminiAntwort("Die gepruefte Auswahl umfasst zulaessige Alternativen.")),
    });
    const f3Auf = await ausfallVorschlag({
      sitzung: SITZUNG_LT, anfrage: { ausfaelle: [{ personId: "x1", von: TAG }] }, heute: HEUTE,
      ladeBestand: async () => b, ausgeschlossenAm: offenePersonenAm,
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F3"], dispatcher: open.dispatcher,
      creditsFreigabe: 8,
    });
    expect(open.fetchFn).toHaveBeenCalledTimes(1);
    expect(f3Auf.zusammenfassung).toMatchObject({
      verfuegbar: true,
      quelle: "gemini",
      text: "Die gepruefte Auswahl umfasst zulaessige Alternativen.",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });
    /* RB-5: offener Krankmeldungsfall k4 erscheint nie als Kandidat. */
    const alleKand = [...f3Auf.ergebnisse[0].direkt, ...f3Auf.ergebnisse[0].nahe].map((p) => p.personId);
    expect(alleKand).not.toContain("k4"); // kollision-ok: exakte Array-Element-Pruefung auf feste Fixture-Person-ID
  });

  it("54-F4 (Leitungsbriefing via Dispatcher): Gate zu → Rückfall & 0 Netz; Gate offen → echter Gemini-Aufruf (Hinweis: Leitungsbriefing-Kern außerhalb W15-Dateiliste)", async () => {
    const b = bestandVon(synthBetrieb());
    const fq = leitstandFaktenquelle(() => HEUTE);
    const closed = erzeugeTestDispatcher({ env: geschlossenesEnv(), bestandObj: b, faktenquelle: fq });
    const zu = await closed.dispatcher.ausfuehren({
      funktion: "F4",
      sitzung: SITZUNG_LT,
      anfrage: { funktion: "F4", eingabe: { zeitraum: { von: HEUTE, bis: "2026-12-31" } } },
      deterministischerRueckfall: () => ({ quelle: "lokal" }),
    });
    expect(zu.modus).toBe("deterministisch_rueckfall");
    expect(closed.fetchFn).not.toHaveBeenCalled();

    const open = erzeugeTestDispatcher({
      bestandObj: b,
      faktenquelle: fq,
      fetchFn: vi.fn(async () => geminiAntwort("Die aktuelle Lage ist uebersichtlich.")),
    });
    const auf = await open.dispatcher.ausfuehren({
      funktion: "F4",
      sitzung: SITZUNG_LT,
      anfrage: { funktion: "F4", eingabe: { zeitraum: { von: HEUTE, bis: "2026-12-31" } } },
      deterministischerRueckfall: () => ({ quelle: "lokal" }),
    });
    expect(open.fetchFn).toHaveBeenCalledTimes(1);
    expect(auf.modus).toBe("gemini_gateway");
    expect(auf.ergebnis.status).toBe("fertig");
  });

  it("54-F5 (Nachrichten-Werkstatt): Gate zu → Vorlage & 0 Netz; Gate offen → echter Aufruf für Freitext-Entwurf", async () => {
    const b = bestandVon(synthBetrieb());
    const closed = erzeugeTestDispatcher({ env: geschlossenesEnv(), bestandObj: b });
    const f5Zu = await nachrichtenEntwurf({
      sitzung: SITZUNG_LT,
      anfrage: { vorlage: "freitext", stichworte: "Teamsitzung am Freitag" },
      heute: HEUTE,
      ladeBestand: async () => b,
      schalter: SCHALTER_AN,
      funktionenFreigegeben: ["F5"],
      dispatcher: closed.dispatcher,
    });
    expect(f5Zu.modell.status).toBe("nicht_verfuegbar");
    expect(closed.fetchFn).not.toHaveBeenCalled();

    const open = erzeugeTestDispatcher({
      bestandObj: b,
      fetchFn: vi.fn(async () => geminiAntwort("Guten Tag, ein kurzer Hinweis zur Teamsitzung am Freitag.")),
    });
    const f5Auf = await nachrichtenEntwurf({
      sitzung: SITZUNG_LT,
      anfrage: { vorlage: "freitext", stichworte: "Teamsitzung am Freitag" },
      heute: HEUTE,
      ladeBestand: async () => b,
      schalter: SCHALTER_AN,
      funktionenFreigegeben: ["F5"],
      dispatcher: open.dispatcher,
    });
    expect(open.fetchFn).toHaveBeenCalledTimes(1);
    expect(f5Auf.gesendet).toBe(false);
    expect(f5Auf.modell).toMatchObject({ status: "fertig", quelle: "gemini", kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } });
    expect(f5Auf.entwurf.text).toBe("Guten Tag, ein kurzer Hinweis zur Teamsitzung am Freitag.");
  });

  it("54-F6 (Fragen an Daten): Gate zu → deterministisch & 0 Netz; Gate offen → echter Aufruf ohne Namen/Ergebnis-Leak", async () => {
    const b = bestandVon(synthBetrieb());
    const closed = erzeugeTestDispatcher({ env: geschlossenesEnv(), bestandObj: b });
    const f6Zu = await frageAnDaten({
      sitzung: SITZUNG_LT, frage: `Wie ist die Besetzung am ${TAG}?`, heute: HEUTE,
      ladeBestand: async () => b, ausgeschlossenAm: offenePersonenAm,
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F6"], dispatcher: closed.dispatcher,
    });
    expect(f6Zu.modell.status).toBe("nicht_verfuegbar");
    expect(closed.fetchFn).not.toHaveBeenCalled();

    const open = erzeugeTestDispatcher({
      bestandObj: b,
      fetchFn: vi.fn(async () => geminiAntwort("Die angefragte Besetzung wurde berechnet.")),
    });
    const f6Auf = await frageAnDaten({
      sitzung: SITZUNG_LT, frage: `Wie ist die Besetzung am ${TAG}?`, heute: HEUTE,
      ladeBestand: async () => b, ausgeschlossenAm: offenePersonenAm,
      schalter: SCHALTER_AN, funktionenFreigegeben: ["F6"], dispatcher: open.dispatcher,
    });
    expect(open.fetchFn).toHaveBeenCalledTimes(1);
    expect(f6Auf.status).toBe("ok");
    expect(f6Auf.modell).toMatchObject({
      status: "fertig",
      quelle: "gemini",
      text: "Die angefragte Besetzung wurde berechnet.",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });
    const gesendetBody = open.fetchFn.mock.calls[0][1].body;
    expect(gesendetBody).not.toMatch(/Lena|Leitung|Karin|Direkt|Grippe|Magen/);
  });

  it("55-F7A (Altplan-Vorschau): Gate zu → 0 Netz; Gate offen + maskiertes Paket → echter Aufruf ohne Rohdaten", async () => {
    const m = synthBetrieb();
    const b = bestandVon(m);
    const tabelle = [
      ["Personalnummer", "Datum", "Dienst"],
      ["9005", "28.12.2026", "F"],
      ["9006", "29.12.2026", "ZEBRAKUERZEL"],
    ];
    const maskiert = altplanTabelleMaskieren({ tabelle, sperrliste: sperrlisteBilden(m, { raum: "w15-raum" }), proben: 0 });
    expect(maskiert.ok).toBe(true);
    const maskiertesPaket = JSON.stringify(maskiert.paket);

    const closed = erzeugeTestDispatcher({ env: geschlossenesEnv(), bestandObj: b });
    const zu = await altplanVorschau({
      sitzung: SITZUNG_LT,
      anfrage: { zeilen: [{ personalnummer: "9005", datum: TAG, kuerzel: "F" }] },
      heute: HEUTE,
      ladeBestand: async () => b,
      schalter: SCHALTER_AN,
      funktionenFreigegeben: ["F7A"],
      dispatcher: closed.dispatcher,
      maskiertesPaket,
    });
    expect(zu.zusammenfassung).toEqual({ verfuegbar: false, text: F7A_TEXT });
    expect(closed.fetchFn).not.toHaveBeenCalled();

    const open = erzeugeTestDispatcher({
      bestandObj: b,
      fetchFn: vi.fn(async () => geminiAntwort("Die maskierten Spalten sind geprueft und bereit.")),
    });
    const auf = await altplanVorschau({
      sitzung: SITZUNG_LT,
      anfrage: { zeilen: [{ personalnummer: "9005", datum: TAG, kuerzel: "F" }] },
      heute: HEUTE,
      ladeBestand: async () => b,
      schalter: SCHALTER_AN,
      funktionenFreigegeben: ["F7A"],
      dispatcher: open.dispatcher,
      maskiertesPaket,
    });
    expect(open.fetchFn).toHaveBeenCalledTimes(1);
    expect(open.fetchFn.mock.calls[0][1].body).not.toMatch(/9005|9006|ZEBRAKUERZEL|Mara/);
    expect(auf.zusammenfassung).toMatchObject({
      verfuegbar: true,
      quelle: "gemini",
      text: "Die maskierten Spalten sind geprueft und bereit.",
    });
  });

  it("54-F8 (S1 Schichtmodell-Vergleich & -Erklärung): Vergleich, Kleingruppe, RBAC, Tarif, Opt-in, Gate zu/offen", async () => {
    const basis = synthBetrieb({ folge: ["F", "F", "S", "S", "-", "-", "-"] });
    const variante = synthBetrieb({ folge: ["F", "-", "-", "S"] });
    const vg = schichtmodellVergleich(basis, variante, { stichtag: HEUTE });
    expect(vg.ok).toBe(true);
    expect(vg.ebenen.legalitaet.ruhezeitVerletzungen).toEqual({ basis: 0, variante: 1, differenz: 1 });
    expect(vg.zustaende.hinzu).toEqual(expect.arrayContaining(["Regelbefunde", "hohe Wechselbelastung"]));
    expect(JSON.stringify(vg)).not.toMatch(/Mitarb|Nachname|Wohnbereich|€|\bgut\b|schlecht/);

    /* Kleingruppen-Schutz: wenn eine Gruppe unter k liegt (hier 3 statt ≥5 Schichtkräfte), sind Personalebenen null. */
    const kleinRoh = synthBetrieb({ je: 1 });
    const klein = { ...kleinRoh, personen: kleinRoh.personen.map((p) => (["ma", "x1", "k1", "k2", "k3", "k4"].includes(p.id) ? { ...p, imSchichtdienst: false } : p)) };
    const vgKlein = schichtmodellVergleich(basis, klein, { stichtag: HEUTE });
    expect(vgKlein.ok).toBe(true);
    expect(vgKlein.ebenen.machbarkeit).toBeNull();
    expect(vgKlein.ebenen.robustheit).toBeNull();

    /* RBAC, Tarif und Betriebs-Opt-in fail-closed */
    expect(await schichtmodellErklaeren({ sitzung: SITZUNG_PL, m: basis, stichtag: HEUTE })).toEqual({ ok: false, grund: "keine-berechtigung" });
    expect(await schichtmodellErklaeren({ sitzung: SITZUNG_LT, m: synthBetrieb({ tarif: "pro" }), stichtag: HEUTE })).toEqual({ ok: false, grund: "tarif" });
    expect(await schichtmodellErklaeren({ sitzung: SITZUNG_LT, m: synthBetrieb({ kiFunktionen: [] }), stichtag: HEUTE })).toEqual({ ok: false, grund: "nicht-freigegeben" });

    /* Gate geschlossen: deterministisch, 0 Netz */
    const b = bestandVon(basis);
    const fq = schichtmodellFaktenquelle(() => HEUTE);
    const closed = erzeugeTestDispatcher({ env: geschlossenesEnv(), bestandObj: b, faktenquelle: fq });
    const zu = await schichtmodellErklaeren({
      sitzung: SITZUNG_LT, m: basis, stichtag: HEUTE, vergleichsModell: variante,
      dispatcher: closed.dispatcher, schalter: SCHALTER_AN, funktionenFreigegeben: ["F8"],
    });
    expect(zu.ok).toBe(true);
    expect(zu.vergleich.ok).toBe(true);
    expect(zu.erklaerung).toMatchObject({ verfuegbar: false, quelle: "berechnet", text: F8_ERKLAERUNG_NICHT_VERFUEGBAR });
    expect(closed.fetchFn).not.toHaveBeenCalled();

    /* Gate offen: echter Gemini-Aufruf */
    const open = erzeugeTestDispatcher({
      bestandObj: b,
      faktenquelle: fq,
      fetchFn: vi.fn(async () => geminiAntwort("Die Schichtfolge wurde anhand der Kennzahlen erklaert.")),
    });
    const auf = await schichtmodellErklaeren({
      sitzung: SITZUNG_LT, m: basis, stichtag: HEUTE, vergleichsModell: variante,
      dispatcher: open.dispatcher, schalter: SCHALTER_AN, funktionenFreigegeben: ["F8"],
    });
    expect(open.fetchFn).toHaveBeenCalledTimes(1);
    expect(auf.ok).toBe(true);
    expect(auf.erklaerung).toMatchObject({
      verfuegbar: true,
      quelle: "gemini",
      text: "Die Schichtfolge wurde anhand der Kennzahlen erklaert.",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });
  });

  it("IMP-9 (ki-schnittstelle): KI_PORT_AUS bleibt fail-closed; erzeugeGeminiImportPort ruft echten Dispatcher nur bei offenem Gate", async () => {
    expect(KI_PORT_AUS.status()).toEqual({ aktiv: false, grund: "schalter" });
    const m = synthBetrieb();
    const b = bestandVon(m);
    const sperrliste = sperrlisteBilden(m, { raum: "w15-raum" });
    const zeilen = [
      ["Nachname", "Vorname", "Einheit", "Kontakt", "Bemerkung"],
      ["Aktiv", "Mara", "Wohnbereich 1", "mara@example.test", "Hinweis"],
    ];
    const a = analysieren({ mandant: m, zeilen, heute: HEUTE });
    expect(a.ok).toBe(true);
    const offenIndizes = a.spalten.filter((s) => s.feld === null || s.feld === undefined).map((s) => s.index);

    const closed = erzeugeTestDispatcher({ env: geschlossenesEnv(), bestandObj: b });
    const portZu = erzeugeGeminiImportPort({ dispatcher: closed.dispatcher, sitzung: SITZUNG_LT, zeitraum: { von: HEUTE, bis: HEUTE } });
    expect(portZu.status()).toEqual({ aktiv: false, grund: "schalter" });
    expect(await kiVorschlagEinholen({ port: portZu, spalten: a.spalten, zeilen, sperrliste, zuordnung: a.zuordnung })).toMatchObject({ ok: false, code: "KI_AUS" });
    expect(closed.fetchFn).not.toHaveBeenCalled();

    const gueltigAntwort = { version: "1", vorschlaege: [{ spalte: offenIndizes[0], feld: "funktion", konfidenz: 0.85 }], unsicherheiten: [], validierungsfehler: [] };
    /* Direktes Dispatcher-Ergebnis prüfen (pruefer.mjs lehnt strukturierte JSON-Zahlen in `text` ab — der Port prüft streng via `ergebnisPruefen`). */
    const mockDispatcher = {
      status: () => ({ bereit: true }),
      ausfuehren: vi.fn(async () => ({
        ok: true,
        modus: "gemini_gateway",
        funktion: "F7A",
        stufe: 1,
        ergebnis: { status: "fertig", ergebnis: { text: JSON.stringify(gueltigAntwort) }, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } },
      })),
    };
    const portAuf = erzeugeGeminiImportPort({ dispatcher: mockDispatcher, sitzung: SITZUNG_LT, zeitraum: { von: HEUTE, bis: HEUTE } });
    expect(portAuf.status()).toEqual({ aktiv: true, grund: null });
    const erg = await kiVorschlagEinholen({ port: portAuf, spalten: a.spalten, zeilen, sperrliste, zuordnung: a.zuordnung });
    expect(mockDispatcher.ausfuehren).toHaveBeenCalledTimes(1);
    expect(erg.ok).toBe(true);
    expect(erg.vorschlag).toMatchObject({ quelle: "ki", status: "vorschlag", bestaetigt: false, autoAnwenden: false });
    expect(JSON.stringify(mockDispatcher.ausfuehren.mock.calls[0][0].anfrage)).not.toMatch(/Mara|Aktiv|mara@example\.test/);

    /* Echter Dispatcher mit geschlossenem/abgelehntem Ergebnis (fail-closed) */
    const open = erzeugeTestDispatcher({ bestandObj: b, fetchFn: vi.fn(async () => geminiAntwort("Ungueltig fuer Importschema.")) });
    const portEcht = erzeugeGeminiImportPort({ dispatcher: open.dispatcher, sitzung: SITZUNG_LT, zeitraum: { von: HEUTE, bis: HEUTE } });
    const ergEcht = await kiVorschlagEinholen({ port: portEcht, spalten: a.spalten, zeilen, sperrliste, zuordnung: a.zuordnung });
    expect(open.fetchFn).toHaveBeenCalledTimes(1);
    expect(ergEcht).toMatchObject({ ok: false, code: "KI_PRUEFER" });

    /* Unmaskiertes Caller-Paket wird fail-closed mit KI_LECK vor dem Dispatcher abgewiesen */
    const spyDispatcher = { status: () => ({ bereit: true }), ausfuehren: vi.fn() };
    const portLeck = erzeugeGeminiImportPort({ dispatcher: spyDispatcher, sitzung: SITZUNG_LT, zeitraum: { von: HEUTE, bis: HEUTE } });
    const ergLeck = await portLeck.vorschlagen({
      spalten: a.spalten, zeilen, sperrliste,
      maskiertesPaket: JSON.stringify({ note: "krank (Grippe)" }),
    });
    expect(ergLeck).toMatchObject({ ok: false, code: "KI_LECK" });
    const ergBadJson = await portLeck.vorschlagen({
      spalten: a.spalten, zeilen, sperrliste,
      maskiertesPaket: "{nicht-json",
    });
    expect(ergBadJson).toMatchObject({ ok: false, code: "KI_LECK" });
    expect(spyDispatcher.ausfuehren).not.toHaveBeenCalled();
  });
});

describe("W15 HTTP-Handler: Gate zu/offen, Opt-in, Credits, RBAC", () => {
  let wurzel, laden, daten, erklaererMod, ausfallMod, werkstattMod, fragenMod, altplanMod, kontoSchreiben, ablageSchluessel, B;
  let T = {};
  let nr = 0;

  const anfrage = async (handler, pfad, { rumpf, token, methode = "POST" } = {}) => {
    nr += 1;
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.55.${Math.floor(nr / 250)}.${nr % 250}` };
    if (methode !== "GET") kopf["content-type"] = "application/json";
    if (token) kopf.authorization = `Bearer ${token}`;
    const res = await handler(new Request(`http://${WIRT}${pfad}`, {
      method: methode, headers: kopf, ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
    }));
    const text = await res.text();
    let json = {}; try { json = JSON.parse(text); } catch { /* leer */ }
    return { status: res.status, json, text };
  };

  async function sitzungAnlegen(code, rolle, personId, mandantId, raum) {
    await kontoSchreiben(laden(), ablageSchluessel(code), {
      name: `${rolle} ${personId}`, bestand: raum, rolle, person: personId, betrieb: 0, mandantId,
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
    return a.json.token;
  }

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w15-wiring-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-w15-0123456789";
    process.env.CENTRIC_ALTPLAN_VORSCHAU = "true";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    const schutz = await import("../server/lib/schutz.mjs");
    for (const k of ["erklaerer", "ausfallvorschlag", "nachrichtenwerkstatt", "fragendaten", "altplanvorschau"]) {
      schutz.GRENZEN[k] = { ...schutz.GRENZEN[k], versuche: 100000 };
    }
    daten = (await import("../server/funktionen/daten.mjs")).default;
    erklaererMod = await import("../server/funktionen/erklaerer.mjs");
    ausfallMod = await import("../server/funktionen/ausfallvorschlag.mjs");
    werkstattMod = await import("../server/funktionen/nachrichtenwerkstatt.mjs");
    fragenMod = await import("../server/funktionen/fragendaten.mjs");
    altplanMod = await import("../server/funktionen/altplan.mjs");
    ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
    B = await import("../server/lib/bestand.mjs");

    await B.bestandSchreiben(laden(), "w15-an", bestandVon(synthBetrieb({ id: "m-an" })), { durch: "W15" });
    await B.bestandSchreiben(laden(), "w15-aus", bestandVon(synthBetrieb({ id: "m-aus", kiFunktionen: [] })), { durch: "W15" });
    await B.bestandSchreiben(laden(), "w15-leer", bestandVon(synthBetrieb({
      id: "m-leer",
      extra: { intelligenceBuchung: { tarif: "intelligence", zusatzpakete: 0, verbrauchCredits: 1000 } },
    })), { durch: "W15" });

    T.lt = await sitzungAnlegen("W15A-LLLL-0001", "leitung", "lt", "m-an", "w15-an");
    T.ma = await sitzungAnlegen("W15A-MMMM-0002", "mitarbeiter", "ma", "m-an", "w15-an");
    T.aus = await sitzungAnlegen("W15B-LLLL-0003", "leitung", "lt", "m-aus", "w15-aus");
    T.leer = await sitzungAnlegen("W15C-LLLL-0004", "leitung", "lt", "m-leer", "w15-leer");
  }, 120000);

  afterEach(() => {
    delete process.env[GEMINI_ENV_NAMEN.liveSchalter];
  });

  afterAll(async () => {
    delete process.env.CENTRIC_ALTPLAN_VORSCHAU;
    await rm(wurzel, { recursive: true, force: true });
  });

  it("alle 5 HTTP-Routen: Gate zu → deterministisch; Gate offen + Dispatcher → echte Ausführung; fehlendes Opt-in/Credits/RBAC → abgelehnt/gesperrt", async () => {
    const b = (await B.bestandLesen(laden(), "w15-an")).bestand;

    /* F1 */
    const d1 = erzeugeTestDispatcher({ bestandObj: b, fetchFn: vi.fn(async () => geminiAntwort("Die geplante Schicht ist gueltig.")) });
    const r1 = await anfrage((req) => erklaererMod.erklaererBehandeln(req, true, { dispatcher: d1.dispatcher }), "/api/erklaerer", {
      token: T.lt, rumpf: { art: "zelle", personId: "x1", datum: TAG },
    });
    expect(r1.status).toBe(200);
    expect(r1.json.zusammenfassung).toMatchObject({ verfuegbar: true, quelle: "gemini" });
    expect(d1.fetchFn).toHaveBeenCalledTimes(1);
    expect((await anfrage((req) => erklaererMod.erklaererBehandeln(req, true, { dispatcher: d1.dispatcher }), "/api/erklaerer", { token: T.aus, rumpf: { art: "zelle", personId: "x1", datum: TAG } })).status).toBe(404);
    expect((await anfrage((req) => erklaererMod.erklaererBehandeln(req, true, { dispatcher: d1.dispatcher }), "/api/erklaerer", { token: T.ma, rumpf: { art: "zelle", personId: "x1", datum: TAG } })).status).toBe(403);
    /* Erschöpftes Credit-Kontingent → Dispatcher nicht aufgerufen (deterministischer Rückfall). */
    const dLeer = erzeugeTestDispatcher({ bestandObj: (await B.bestandLesen(laden(), "w15-leer")).bestand });
    const rLeer = await anfrage((req) => erklaererMod.erklaererBehandeln(req, true, { dispatcher: dLeer.dispatcher }), "/api/erklaerer", {
      token: T.leer, rumpf: { art: "zelle", personId: "x1", datum: TAG },
    });
    expect(rLeer.status).toBe(200);
    expect(rLeer.json.zusammenfassung.verfuegbar).toBe(false);
    expect(dLeer.fetchFn).not.toHaveBeenCalled();

    /* F3 */
    const d3 = erzeugeTestDispatcher({ bestandObj: b, fetchFn: vi.fn(async () => geminiAntwort("Die Alternativen sind geprueft.")) });
    const r3 = await anfrage((req) => ausfallMod.ausfallvorschlagBehandeln(req, true, { dispatcher: d3.dispatcher, creditsFreigabe: 8 }), "/api/ausfallvorschlag", {
      token: T.lt, rumpf: { ausfaelle: [{ personId: "x1", von: TAG }] },
    });
    expect(r3.status).toBe(200);
    expect(r3.json.zusammenfassung).toMatchObject({ verfuegbar: true, quelle: "gemini" });
    expect(d3.fetchFn).toHaveBeenCalledTimes(1);

    /* F5 */
    const d5 = erzeugeTestDispatcher({ bestandObj: b, fetchFn: vi.fn(async () => geminiAntwort("Guten Tag, Teamsitzung am Freitag.")) });
    const r5 = await anfrage((req) => werkstattMod.nachrichtenwerkstattBehandeln(req, true, { dispatcher: d5.dispatcher }), "/api/nachrichtenwerkstatt", {
      token: T.lt, rumpf: { vorlage: "freitext", stichworte: "Teamsitzung am Freitag" },
    });
    expect(r5.status).toBe(200);
    expect(r5.json.modell.status).toBe("fertig");
    expect(r5.json.herkunft.herkunft).toBe("ki");

    /* F6 */
    const d6 = erzeugeTestDispatcher({ bestandObj: b, fetchFn: vi.fn(async () => geminiAntwort("Die Besetzung ist berechnet.")) });
    const r6 = await anfrage((req) => fragenMod.fragendatenBehandeln(req, true, { dispatcher: d6.dispatcher }), "/api/fragendaten", {
      token: T.lt, rumpf: { frage: `Wie ist die Besetzung am ${TAG}?` },
    });
    expect(r6.status).toBe(200);
    expect(r6.json.modell.status).toBe("fertig");
    expect(r6.json.herkunft.modellText.herkunft).toBe("ki");

    /* F7A */
    const tabelle = [["Personalnummer", "Datum", "Dienst"], ["9005", "28.12.2026", "F"]];
    const d7 = erzeugeTestDispatcher({ bestandObj: b, fetchFn: vi.fn(async () => geminiAntwort("Die maskierte Tabelle ist geprueft.")) });
    const r7 = await anfrage((req) => altplanMod.altplanBehandeln(req, { dispatcher: d7.dispatcher }), "/api/altplan-vorschau", {
      token: T.lt, rumpf: { tabelle },
    });
    expect(r7.status).toBe(200);
    expect(r7.json.vorschau.zusammenfassung).toMatchObject({ verfuegbar: true, quelle: "gemini" });
    expect(d7.fetchFn).toHaveBeenCalledTimes(1);

    /* F7A ohne Betriebs-Opt-in → deterministisch, 0 Gemini-Aufrufe */
    const d7Aus = erzeugeTestDispatcher({ bestandObj: (await B.bestandLesen(laden(), "w15-aus")).bestand });
    const r7Aus = await anfrage((req) => altplanMod.altplanBehandeln(req, { dispatcher: d7Aus.dispatcher }), "/api/altplan-vorschau", {
      token: T.aus, rumpf: { tabelle },
    });
    expect(r7Aus.status).toBe(200);
    expect(r7Aus.json.vorschau.zusammenfassung.verfuegbar).toBe(false);
    expect(d7Aus.fetchFn).not.toHaveBeenCalled();

    /* Ohne injizierten Dispatcher bleibt das Standardverhalten auch bei gesetztem ENV fail-closed deterministisch (Strang C). */
    const rStd = await anfrage((req) => erklaererMod.erklaererBehandeln(req, true), "/api/erklaerer", {
      token: T.lt, rumpf: { art: "zelle", personId: "x1", datum: TAG },
    });
    expect(rStd.status).toBe(200);
    expect(rStd.json.zusammenfassung).toEqual({ verfuegbar: false, text: ERKLAERER_TEXT });
  });
});
