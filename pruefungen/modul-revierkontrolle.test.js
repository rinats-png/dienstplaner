/* ==========================================================================
   MODUL REVIERKONTROLLE — Werk- & Objektschutz (Track C, BE-12 P0.2)

   Vollständige POSITIV- + NEGATIV-Prüfung (BE-12 § 9):
     - Vertrag, Compliance-Flags (mitbestimmung: true, bewachvFrist: true),
       Registerregeln (provisional, höchstens Hinweis, keine festen Rechtszahlen)
     - Reviere + Kontrollpunkte + Intervall (15–1440) + Sollbesetzung (>= 1)
       + Pflichtqualifikationen anlegen/speichern/neuladen
     - revierPlan: Einzelkennung & überschneidungsfreie Kontrollgang-Abschnitte
     - Befunde: Soll erfüllt vs. unterdeckt, Qualifikation OK vs. fehlend/abgelaufen,
       Pflicht-Kontrollpunkte abgedeckt vs. fehlend, Intervall OK vs. überschritten,
       Überschneidungen (Tag + Mitternacht), Wachbuch-Synergie
     - Negativ: Mitbestimmung fehlt → fail-closed inaktiv/404, 401, 403, 404
       fremder Mandant / inaktives Modul, 422 unbekannte Felder / Intervall /
       Waisen-Revier / Doppelbelegung, Art.-16-Wertschema negativ
     - Crystal-1.5-UI: 0 Hex-Literale, Tokens, responsiv, barrierefrei, Formular-Gate
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  REVIERKONTROLLE_MODUL_VERTRAG,
  REVIERKONTROLLE_REGELN,
  REVIERKONTROLLE_GRENZEN,
  REVIERKONTROLLE_MODULE_LISTE,
  revierkontrolleAktiv,
  bekanntesRevier,
  bekanntesRevierOderAbschnitt,
  pruefeReviere,
  pruefeRevierPlan,
  revierkontrolleZusammen,
  revierkontrolleBefunde,
} from "../server/lib/modul-revierkontrolle.mjs";
import { pruefeModulRegistry, pruefeModulStatus } from "../server/lib/branchenmodule.mjs";
import { pruefeBranchenkatalog } from "../server/lib/branchenkatalog.mjs";
import { RevierkontrolleAnsicht } from "../src/module/RevierkontrolleAnsicht.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";
const PFAD = "/api/revierkontrolle";
const TAG = "2026-12-24";
const AM = "2026-12-24T06:00:00.000Z";

const REVIER_NORD = (extra = {}) => ({
  id: "rev-nord",
  bezeichnung: "Werk Nord Tor 1",
  kontrollintervallMinuten: 60,
  sollbesetzung: 1,
  kontrollpunkte: [
    { id: "kp-tor1", bezeichnung: "Haupttor Nord", pflicht: true },
    { id: "kp-zaun", bezeichnung: "Außenzaun West", pflicht: false },
  ],
  qualifikationen: ["sachkunde_34a", "brandschutzhelfer"],
  objektId: "o1",
  ...extra,
});

const EINSTELLUNG_AKTIV = {
  branchenmodule: {
    revierkontrolle: {
      an: true,
      geaendertAm: AM,
      eingeschaltetAm: AM,
      mitbestimmung: {
        grundlage: "BV Revierkontrolle 2026-12-01",
        bestaetigtAm: AM,
        bestaetigtVon: "lt",
      },
    },
  },
};

const EINSTELLUNG_OHNE_MB = {
  branchenmodule: {
    revierkontrolle: {
      an: true,
      geaendertAm: AM,
      eingeschaltetAm: AM,
    },
  },
};

function basisMandant(extra = {}) {
  return {
    id: "werk-1",
    name: "Werk Nord GmbH",
    bundesland: "NW",
    tarif: "pro",
    pakete: ["werk_objektschutz"],
    einstellungen: structuredClone(EINSTELLUNG_AKTIV),
    einheiten: [{ id: "e1", name: "Werkschutz" }],
    qualifikationen: [
      { id: "sachkunde_34a", name: "Sachkunde § 34a GewO", gueltigMonate: 0 },
      { id: "brandschutzhelfer", name: "Brandschutzhelfer", gueltigMonate: 36 },
      { id: "werkschutz_ihk", name: "Werkschutz (IHK)", gueltigMonate: 0 },
      { id: "ersthelfer", name: "Ersthelfer", gueltigMonate: 24 },
    ],
    personen: [
      {
        id: "lt",
        vorname: "Lukas",
        nachname: "LeiterGeheimName",
        rolle: "leitung",
        bereich: "e1",
        wochenstunden: 40,
        qualifikationen: ["sachkunde_34a", "brandschutzhelfer"],
        qualNachweise: [{ qualId: "brandschutzhelfer", ablauf: "2028-01-01" }],
      },
      {
        id: "pl",
        vorname: "Petra",
        nachname: "PlanerGeheimName",
        rolle: "planer",
        bereich: "e1",
        wochenstunden: 40,
        qualifikationen: ["sachkunde_34a"],
      },
      {
        id: "ma1",
        vorname: "Mira",
        nachname: "WachtGeheimName",
        rolle: "mitarbeiter",
        bereich: "e1",
        wochenstunden: 40,
        qualifikationen: ["sachkunde_34a", "brandschutzhelfer"],
        qualNachweise: [{ qualId: "brandschutzhelfer", ablauf: "2028-06-30" }],
      },
      {
        id: "ma2",
        vorname: "Mark",
        nachname: "OhneQualName",
        rolle: "mitarbeiter",
        bereich: "e1",
        wochenstunden: 40,
        qualifikationen: ["sachkunde_34a", "brandschutzhelfer"],
        qualNachweise: [{ qualId: "brandschutzhelfer", ablauf: "2025-01-01" }], // abgelaufen
      },
      {
        id: "br",
        vorname: "Bernd",
        nachname: "RatGeheimName",
        rolle: "betriebsrat",
        bereich: "e1",
        wochenstunden: 40,
        qualifikationen: [],
      },
    ],
    dienstarten: [],
    abweichungen: {},
    abwesenheiten: [],
    reviere: [REVIER_NORD()],
    revierPlan: {},
    ...extra,
  };
}

/* ==========================================================================
   1. VERTRAG, COMPLIANCE-FLAGS UND REGISTERREGELN
   ========================================================================== */
describe("Vertrag, Compliance-Flags und Registerregeln", () => {
  it("erfüllt Registry- und Statusvertrag inklusive mitbestimmung & bewachvFrist", () => {
    expect(REVIERKONTROLLE_MODUL_VERTRAG).toMatchObject({
      id: "revierkontrolle",
      merkmal: "revierkontrolle",
      pakete: ["werk_objektschutz"],
      status: "vorlaeufig",
      mitbestimmung: true,
      bewachvFrist: true,
      datenfelder: ["reviere", "revierPlan"],
      personenfelder: ["revierPlan"],
      sachfelder: ["reviere"],
      regelIds: ["REVIER-BESETZUNG-01", "REVIER-QUAL-01", "REVIER-INTERVALL-01"],
      ausnahmeUi: true,
    });
    expect(typeof REVIERKONTROLLE_MODUL_VERTRAG.berichtigungsWerte.revierPlan).toBe("function");
    expect(pruefeModulRegistry(REVIERKONTROLLE_MODULE_LISTE, { regelIds: REVIERKONTROLLE_REGELN.map((r) => r.id) })).toEqual([]);
    expect(pruefeModulStatus(REVIERKONTROLLE_MODULE_LISTE)).toEqual([]);
  });

  it("alle Registerregeln sind vorläufig, höchstens Hinweis und ohne erfundene Rechtszahlen", () => {
    /* Vor Bundle-S ist das Modul noch nicht in BRANCHENMODULE eingetragen; keine weiteren Katalogbefunde zulässig. */
    const befunde = pruefeBranchenkatalog(REVIERKONTROLLE_REGELN);
    expect(befunde.every((msg) => /Modul „revierkontrolle" unbekannt/.test(msg))).toBe(true);
    for (const r of REVIERKONTROLLE_REGELN) {
      expect(r.pruefstatus).toBe("provisional");
      expect(r.hoechsteStufe).toBe("hinweis");
      expect(r.ebene).toBe("betrieb");
      expect(r.regelstand).toBeNull();
      expect(r.laufzeit).toBeUndefined();
      expect(r.art).toBeNull();
      expect(r.pruefhinweis).toBeTruthy();
      expect(r.scope.branche).toEqual(["werk_objektschutz", "sicherheit"]);
    }
    const qualRegel = REVIERKONTROLLE_REGELN.find((r) => r.id === "REVIER-QUAL-01");
    expect(qualRegel?.pruefhinweis).toMatch(/34a GewO/);
    expect(qualRegel?.pruefhinweis).toMatch(/Einzelfall/);
  });

  it("Mitbestimmung fail-closed: aktiv nur mit Paket, an:true UND bestätigter Mitbestimmungsgrundlage", () => {
    expect(revierkontrolleAktiv(basisMandant())).toBe(true);
    expect(revierkontrolleAktiv(basisMandant({ einstellungen: EINSTELLUNG_OHNE_MB }))).toBe(false);
    expect(revierkontrolleAktiv(basisMandant({ pakete: ["sicherheit"] }))).toBe(false);
    expect(revierkontrolleAktiv(basisMandant({
      einstellungen: { branchenmodule: { revierkontrolle: { an: false } } },
    }))).toBe(false);
  });
});

/* ==========================================================================
   2. REINE FACHLOGIK — POSITIV & NEGATIV
   ========================================================================== */
describe("Sachfeld reviere, revierPlan und Art.-16-Wertschema", () => {
  it("Positiv: legt Revier + Kontrollpunkte + Intervall an, speichert und liest sauber", () => {
    const alt = basisMandant({ reviere: [], revierPlan: {} });
    const neu = { ...alt, reviere: [REVIER_NORD()] };
    const r = revierkontrolleZusammen(alt, neu, "leitung");
    expect(r.grund).toBeUndefined();
    expect(r.mandant.reviere).toHaveLength(1);
    expect(bekanntesRevier("rev-nord", r.mandant)).toBe(true);

    const planNeu = {
      ...r.mandant,
      revierPlan: {
        [`ma1|${TAG}`]: [
          { revier: "rev-nord", von: "06:00", bis: "06:30", kontrollpunkte: ["kp-tor1"] },
          { revier: "rev-nord", von: "07:00", bis: "07:30", kontrollpunkte: ["kp-zaun"] },
        ],
      },
    };
    const r2 = revierkontrolleZusammen(r.mandant, planNeu, "planer");
    expect(r2.grund).toBeUndefined();
    expect(bekanntesRevierOderAbschnitt(planNeu.revierPlan[`ma1|${TAG}`], r2.mandant)).toBe(true);
    expect(bekanntesRevierOderAbschnitt("rev-nord", r2.mandant)).toBe(true);
  });

  it("Positiv: aneinandergrenzende Abschnitte und Nachtabschnitt ohne Überlappung erlaubt", () => {
    const m = basisMandant();
    expect(bekanntesRevierOderAbschnitt([
      { revier: "rev-nord", von: "06:00", bis: "07:00", kontrollpunkte: ["kp-tor1"] },
      { revier: "rev-nord", von: "07:00", bis: "08:00", kontrollpunkte: ["kp-zaun"] },
    ], m)).toBe(true);
    expect(bekanntesRevierOderAbschnitt([
      { revier: "rev-nord", von: "23:00", bis: "01:00", kontrollpunkte: ["kp-tor1"] },
    ], m)).toBe(true);
  });

  it("Negativ: Intervall außerhalb 15..1440 und Sollbesetzung < 1 werden abgewiesen", () => {
    for (const bad of [0, 14, 1441, -30, 60.5, "60", null]) {
      expect(pruefeReviere([REVIER_NORD({ kontrollintervallMinuten: bad })]), String(bad)).toMatch(/Kontrollintervall/);
    }
    expect(pruefeReviere([REVIER_NORD({ kontrollintervallMinuten: REVIERKONTROLLE_GRENZEN.intervallMin })])).toBeNull();
    expect(pruefeReviere([REVIER_NORD({ kontrollintervallMinuten: REVIERKONTROLLE_GRENZEN.intervallMax })])).toBeNull();

    for (const badSoll of [0, -1, 100, 1.5, "1"]) {
      expect(pruefeReviere([REVIER_NORD({ sollbesetzung: badSoll })]), String(badSoll)).toMatch(/Sollbesetzung/);
    }
  });

  it("Negativ: unbekannte Felder an Revier, Kontrollpunkt und Abschnitt werden abgewiesen", () => {
    expect(pruefeReviere([{ ...REVIER_NORD(), geheim: true }])).toMatch(/unbekannte Felder/);
    expect(pruefeReviere([REVIER_NORD({ kontrollpunkte: [{ id: "k1", bezeichnung: "Tor", pflicht: true, extra: 1 }] })]))
      .toMatch(/unbekannte Felder/);
    const m = basisMandant();
    expect(pruefeRevierPlan({
      [`ma1|${TAG}`]: [{ revier: "rev-nord", von: "06:00", bis: "06:30", kontrollpunkte: [], extra: 1 }],
    }, null, null)).toMatch(/unbekannte Felder/);
    expect(bekanntesRevierOderAbschnitt([{ revier: "rev-nord", von: "06:00", bis: "06:30", kontrollpunkte: [], extra: 1 }], m))
      .toBe(false);
  });

  it("Negativ: Doppelbelegung/Überschneidung (Tag + Mitternacht) und ungültige Zeiten", () => {
    const m = basisMandant();
    expect(revierkontrolleZusammen(m, {
      ...m,
      revierPlan: {
        [`ma1|${TAG}`]: [
          { revier: "rev-nord", von: "06:00", bis: "07:00", kontrollpunkte: ["kp-tor1"] },
          { revier: "rev-nord", von: "06:45", bis: "07:30", kontrollpunkte: ["kp-zaun"] },
        ],
      },
    }, "planer").grund).toMatch(/überschneiden/);

    expect(bekanntesRevierOderAbschnitt([
      { revier: "rev-nord", von: "23:00", bis: "01:00", kontrollpunkte: ["kp-tor1"] },
      { revier: "rev-nord", von: "00:30", bis: "01:30", kontrollpunkte: ["kp-zaun"] },
    ], m)).toBe(false);

    expect(bekanntesRevierOderAbschnitt([
      { revier: "rev-nord", von: "08:00", bis: "08:00", kontrollpunkte: [] },
    ], m)).toBe(false);
  });

  it("Negativ: Waisenschutz verhindert Entfernen belegter Reviere und Kontrollpunkte", () => {
    const m = basisMandant({
      revierPlan: {
        [`ma1|${TAG}`]: [{ revier: "rev-nord", von: "06:00", bis: "06:30", kontrollpunkte: ["kp-tor1"] }],
      },
    });
    expect(revierkontrolleZusammen(m, { ...m, reviere: [] }, "leitung").code).toBe("WAISEN_REVIER");
    expect(revierkontrolleZusammen(m, {
      ...m,
      reviere: [REVIER_NORD({ kontrollpunkte: [{ id: "kp-zaun", bezeichnung: "Zaun", pflicht: false }] })],
    }, "leitung").code).toBe("WAISEN_KONTROLLPUNKT");
  });

  it("Negativ: Mitbestimmungs-Guard und Rollenprüfung in revierkontrolleZusammen", () => {
    const ohneMb = basisMandant({ einstellungen: EINSTELLUNG_OHNE_MB });
    expect(revierkontrolleZusammen(ohneMb, { ...ohneMb, reviere: [] }, "leitung").code).toBe("MITBESTIMMUNG_FEHLT");

    const aktiv = basisMandant();
    expect(revierkontrolleZusammen(aktiv, { ...aktiv, reviere: [] }, "planer").code).toBe("BERECHTIGUNG");
    expect(revierkontrolleZusammen(aktiv, { ...aktiv, revierPlan: { [`ma1|${TAG}`]: "rev-nord" } }, "mitarbeiter").code).toBe("BERECHTIGUNG");
    expect(revierkontrolleZusammen(aktiv, { ...aktiv, revierPlan: { [`ma1|${TAG}`]: "rev-nord" } }, { rolle: "leitung", demo: true }).code).toBe("BERECHTIGUNG");
  });

  it("Negativ: Art.-16-Wertschema lehnt unbekanntes Revier, fremden Kontrollpunkt und falsche Typen ab", () => {
    const m = basisMandant();
    expect(bekanntesRevier("gibts-nicht", m)).toBe(false);
    expect(bekanntesRevier(123, m)).toBe(false);
    expect(bekanntesRevierOderAbschnitt("gibts-nicht", m)).toBe(false);
    expect(bekanntesRevierOderAbschnitt([], m)).toBe(false);
    expect(bekanntesRevierOderAbschnitt(null, m)).toBe(false);
    expect(bekanntesRevierOderAbschnitt([{ revier: "rev-nord", von: "06:00", bis: "06:30", kontrollpunkte: ["kp-fremd"] }], m))
      .toBe(false);
  });

  it("Negativ: ungültiger Kalendertag und fremde Person im Revierplan", () => {
    const m = basisMandant();
    expect(revierkontrolleZusammen(m, { ...m, revierPlan: { "ma1|2026-02-30": "rev-nord" } }, "planer").code).toBe("REVIERPLAN_FORM");
    expect(revierkontrolleZusammen(m, { ...m, revierPlan: { [`fremd|${TAG}`]: "rev-nord" } }, "planer").code).toBe("REVIERPLAN_FORM");
  });
});

describe("Befunde (vorläufig, sperren nie)", () => {
  it("Positiv: Soll erfüllt, Qualifikation OK, Pflicht-Kontrollpunkt abgedeckt, Intervall OK → keine Befunde", () => {
    const m = basisMandant({
      revierPlan: {
        [`ma1|${TAG}`]: [
          { revier: "rev-nord", von: "06:00", bis: "06:30", kontrollpunkte: ["kp-tor1"] },
          { revier: "rev-nord", von: "07:15", bis: "07:45", kontrollpunkte: ["kp-zaun"] },
        ],
      },
    });
    expect(revierkontrolleBefunde(m, TAG)).toEqual([]);
  });

  it("Positiv/Negativ: Soll unterdeckt, Qualifikation abgelaufen, Pflichtpunkt fehlt, Intervall überschritten", () => {
    const m = basisMandant({
      reviere: [REVIER_NORD({ sollbesetzung: 2, kontrollintervallMinuten: 60 })],
      revierPlan: {
        [`ma2|${TAG}`]: [
          { revier: "rev-nord", von: "06:00", bis: "06:20", kontrollpunkte: ["kp-zaun"] },
          { revier: "rev-nord", von: "08:00", bis: "08:20", kontrollpunkte: ["kp-zaun"] },
        ],
      },
    });
    const befunde = revierkontrolleBefunde(m, TAG);
    expect(befunde.every((b) => b.art === "branche" && b.stufe === "hinweis" && b.regel === "branche")).toBe(true);
    expect(befunde.some((b) => b.regelId === "REVIER-BESETZUNG-01" && /1 von 2/.test(b.text))).toBe(true);
    expect(befunde.some((b) => b.regelId === "REVIER-QUAL-01" && /Brandschutzhelfer/.test(b.text))).toBe(true);
    expect(befunde.some((b) => b.regelId === "REVIER-INTERVALL-01" && /Pflicht-Kontrollpunkt/.test(b.text))).toBe(true);
    expect(befunde.some((b) => b.regelId === "REVIER-INTERVALL-01" && /100 Min\./.test(b.text))).toBe(true);
    expect(JSON.stringify(befunde)).not.toMatch(/OhneQualName|WachtGeheimName/);
  });

  it("Synergie mit Wachbuch: Kontrollgang-Lücken über Wachbuch-Einträge erkannt", () => {
    const m = basisMandant({
      revierPlan: { [`ma1|${TAG}`]: "rev-nord" },
      wachbuch: {
        "w1|2026-12-24": { id: "w1", datum: TAG, uhrzeit: "06:00", objektId: "o1", art: "kontrollgang", text: "OK" },
        "w2|2026-12-24": { id: "w2", datum: TAG, uhrzeit: "08:30", objektId: "o1", art: "kontrollgang", text: "OK" },
      },
    });
    const befunde = revierkontrolleBefunde(m, TAG);
    expect(befunde.some((b) => b.regelId === "REVIER-INTERVALL-01" && /150 Min\./.test(b.text))).toBe(true);
  });

  it("Altbestand-Überschneidung im Revierplan wird gemeldet; ohne Mitbestimmung bleiben Befunde leer", () => {
    const m = basisMandant({
      revierPlan: {
        [`ma1|${TAG}`]: [
          { revier: "rev-nord", von: "06:00", bis: "07:00", kontrollpunkte: ["kp-tor1"] },
          { revier: "rev-nord", von: "06:30", bis: "07:30", kontrollpunkte: ["kp-tor1"] },
        ],
      },
    });
    expect(revierkontrolleBefunde(m, TAG).some((b) => /Überschneidung/.test(b.text))).toBe(true);
    expect(revierkontrolleBefunde({ ...m, einstellungen: EINSTELLUNG_OHNE_MB }, TAG)).toEqual([]);
  });
});

/* ==========================================================================
   3. HTTP-HANDLER — GET & POST /api/revierkontrolle
   ========================================================================== */
describe("HTTP-Handler GET/POST /api/revierkontrolle", () => {
  let wurzel, laden, daten, handlerMod, kontoSchreiben, ablageSchluessel, B, schutz, zweifaktor, betriebstagFn, grenzeLesen, grenzeSchreiben;
  let heuteTag, entwurfTag;
  let nr = 0;
  /** @type {Record<string, string>} */
  const T = {};

  async function anfrage(handler, pfad, { methode = "GET", rumpf, token, herkunft = true } = {}) {
    nr += 1;
    /** @type {Record<string, string>} */
    const kopf = { host: WIRT, "x-forwarded-for": `10.55.${Math.floor(nr / 250)}.${nr % 250}` };
    if (herkunft) kopf.origin = typeof herkunft === "string" ? herkunft : `http://${WIRT}`;
    if (methode !== "GET" && methode !== "HEAD") kopf["content-type"] = "application/json";
    if (token) kopf.authorization = `Bearer ${token}`;
    const init = { method: methode, headers: kopf };
    if (methode !== "GET" && methode !== "HEAD" && rumpf !== undefined) {
      init.body = typeof rumpf === "string" ? rumpf : JSON.stringify(rumpf);
    }
    const res = await handler(new Request(`http://${WIRT}${pfad}`, init), {});
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text); } catch { /* leer */ }
    return { status: res.status, text, json };
  }

  async function sitzung(code, rolle, person, mandantId, raum, extra = {}) {
    await kontoSchreiben(laden(), ablageSchluessel(code), {
      name: `${rolle} ${person}`,
      bestand: raum,
      rolle,
      person,
      betrieb: 0,
      mandantId,
      angelegt: "2026-01-01T00:00:00.000Z",
      ...extra,
    });
    const a = await anfrage(daten, "/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
    expect(a.json.token, a.text).toBeTruthy();
    return a.json.token;
  }

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-revier-route-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-revier-nur-test-0123456789";
    delete process.env.CENTRIC_LOESCHBUCH;
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    schutz = await import("../server/lib/schutz.mjs");
    grenzeLesen = { ...schutz.GRENZEN.lesen };
    grenzeSchreiben = { ...schutz.GRENZEN.schreiben };
    schutz.GRENZEN.lesen = { ...grenzeLesen, versuche: 100000 };
    schutz.GRENZEN.schreiben = { ...grenzeSchreiben, versuche: 100000 };
    daten = (await import("../server/funktionen/daten.mjs")).default;
    handlerMod = await import("../server/funktionen/revierkontrolle.mjs");
    ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
    B = await import("../server/lib/bestand.mjs");
    zweifaktor = await import("../server/lib/betreiber-zweifaktor.mjs");
    ({ betriebstag: betriebstagFn } = await import("../server/lib/betriebszeit.mjs"));

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-24T10:00:00Z"));
    heuteTag = betriebstagFn(new Date());
    entwurfTag = betriebstagFn(new Date(Date.now() + 45 * 86400000));
    const entwurfMandant = basisMandant({
      id: "werk-entwurf",
      einstellungen: { ...structuredClone(EINSTELLUNG_AKTIV), planFreigabePflicht: true },
      freigaben: {},
      personen: [
        ...basisMandant().personen,
        {
          id: "sv",
          vorname: "Sven",
          nachname: "SchichtGeheimName",
          rolle: "subplaner",
          bereich: "e1",
          wochenstunden: 40,
          qualifikationen: [],
        },
      ],
      revierPlan: {
        [`ma1|${heuteTag}`]: "rev-nord",
        [`ma1|${entwurfTag}`]: "rev-nord",
        [`ma2|${heuteTag}`]: "rev-nord",
      },
    });

    await B.bestandSchreiben(laden(), "werk-aktiv", { version: 9, mandanten: [basisMandant()] }, { durch: "Test" });
    await B.bestandSchreiben(laden(), "werk-entwurf", { version: 9, mandanten: [entwurfMandant] }, { durch: "Test" });
    await B.bestandSchreiben(laden(), "werk-ohne-mb", {
      version: 9,
      mandanten: [basisMandant({ id: "werk-2", einstellungen: EINSTELLUNG_OHNE_MB })],
    }, { durch: "Test" });
    await B.bestandSchreiben(laden(), "werk-ohne-paket", {
      version: 9,
      mandanten: [basisMandant({ id: "werk-3", pakete: ["sicherheit"] })],
    }, { durch: "Test" });

    T.lt = await sitzung("REV1-LT01-AAAA", "leitung", "lt", "werk-1", "werk-aktiv", { zweifaktorGeprueft: true });
    T.lt2fa = await sitzung("REV4-LT02-HHHH", "leitung", "lt", "werk-1", "werk-aktiv", { zweifaktorGeprueft: true });
    T.pl = await sitzung("REV1-PL01-BBBB", "planer", "pl", "werk-1", "werk-aktiv");
    T.ma = await sitzung("REV1-MA01-CCCC", "mitarbeiter", "ma1", "werk-1", "werk-aktiv");
    T.br = await sitzung("REV1-BR01-DDDD", "betriebsrat", "br", "werk-1", "werk-aktiv");
    T.demo = await sitzung("REV1-DM01-EEEE", "leitung", "lt", "werk-1", "werk-aktiv", { demo: true });
    T.maEntwurf = await sitzung("REV5-MA02-JJJJ", "mitarbeiter", "ma1", "werk-entwurf", "werk-entwurf");
    T.svEntwurf = await sitzung("REV5-SV01-KKKK", "subplaner", "sv", "werk-entwurf", "werk-entwurf");
    T.ltOhneMb = await sitzung("REV2-LT01-FFFF", "leitung", "lt", "werk-2", "werk-ohne-mb", { zweifaktorGeprueft: true });
    T.ltOhnePaket = await sitzung("REV3-LT01-GGGG", "leitung", "lt", "werk-3", "werk-ohne-paket", { zweifaktorGeprueft: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    if (schutz) {
      schutz.GRENZEN.lesen = grenzeLesen;
      schutz.GRENZEN.schreiben = grenzeSchreiben;
    }
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
    vi.useRealTimers();
  });

  it("Positiv: POST speichert Revier & Plan, GET lädt neu; Mitarbeiter sieht nur eigene Einträge", async () => {
    const postRev = await anfrage(handlerMod.default, PFAD, {
      methode: "POST",
      token: T.lt,
      rumpf: {
        tag: TAG,
        reviere: [REVIER_NORD(), REVIER_NORD({ id: "rev-sued", bezeichnung: "Werk Süd Tor 2", kontrollintervallMinuten: 45 })],
      },
    });
    expect(postRev.status, postRev.text).toBe(200);
    expect(postRev.json.reviere).toHaveLength(2);

    const postPlan = await anfrage(handlerMod.default, PFAD, {
      methode: "POST",
      token: T.pl,
      rumpf: {
        tag: TAG,
        revierPlan: {
          [`ma1|${TAG}`]: [{ revier: "rev-nord", von: "06:00", bis: "06:30", kontrollpunkte: ["kp-tor1"] }],
          [`ma2|${TAG}`]: "rev-sued",
        },
      },
    });
    expect(postPlan.status, postPlan.text).toBe(200);
    expect(Object.keys(postPlan.json.revierPlan)).toHaveLength(2);

    const getLt = await anfrage(handlerMod.default, `${PFAD}?tag=${TAG}`, { token: T.lt });
    expect(getLt.status).toBe(200);
    expect(getLt.json.reviere).toHaveLength(2);
    expect(Object.keys(getLt.json.revierPlan)).toHaveLength(2);

    const getMa = await anfrage(handlerMod.default, `${PFAD}?tag=${TAG}`, { token: T.ma });
    expect(getMa.status).toBe(200);
    expect(getMa.json.reviere).toEqual([]);
    expect(Object.keys(getMa.json.revierPlan)).toEqual([`ma1|${TAG}`]);
    expect(getMa.json.befunde).toEqual([]);

    /* P2-4: subplaner und mitarbeiter erhalten keine reviere; mitarbeiter keine Entwurfsmonate. */
    const getSv = await anfrage(handlerMod.default, `${PFAD}?tag=${heuteTag}`, { token: T.svEntwurf });
    expect(getSv.status).toBe(200);
    expect(getSv.json.reviere).toEqual([]);
    expect(getSv.json.revierPlan).toEqual({});

    const getMaEntwurf = await anfrage(handlerMod.default, `${PFAD}?tag=${heuteTag}`, { token: T.maEntwurf });
    expect(getMaEntwurf.status).toBe(200);
    expect(getMaEntwurf.json.reviere).toEqual([]);
    expect(Object.keys(getMaEntwurf.json.revierPlan)).toEqual([`ma1|${heuteTag}`]);
  });

  it("P2-1: POST prüft 2FA erneut unter Raumsperre und beendet die Sitzung bei fehlendem Faktor (401)", async () => {
    vi.spyOn(zweifaktor, "rollenSitzungOhneFaktor")
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    const res = await anfrage(handlerMod.default, PFAD, {
      methode: "POST",
      token: T.lt2fa,
      rumpf: { tag: TAG, revierPlan: {} },
    });
    expect(res.status).toBe(401);
    expect(res.json.zweifaktor).toBe("neu-anmelden");
    expect((await anfrage(handlerMod.default, `${PFAD}?tag=${TAG}`, { token: T.lt2fa })).status).toBe(401);
  });

  it("Negativ: 401 unauth, 403 falsche Rolle/Demo/CSRF, 405 falsche Methode", async () => {
    expect((await anfrage(handlerMod.default, PFAD)).status).toBe(401);
    expect((await anfrage(handlerMod.default, PFAD, { token: "ungueltig" })).status).toBe(401);
    expect((await anfrage(handlerMod.default, PFAD, { token: T.br })).status).toBe(403);
    expect((await anfrage(handlerMod.default, PFAD, { methode: "POST", token: T.ma, rumpf: { revierPlan: {} } })).status).toBe(403);
    expect((await anfrage(handlerMod.default, PFAD, { methode: "POST", token: T.demo, rumpf: { revierPlan: {} } })).status).toBe(403);
    expect((await anfrage(handlerMod.default, PFAD, { methode: "POST", token: T.lt, herkunft: "https://angreifer.example", rumpf: { revierPlan: {} } })).status).toBe(403);
    expect((await anfrage(handlerMod.default, PFAD, { methode: "POST", token: T.pl, rumpf: { reviere: [] } })).status).toBe(403);
    expect((await anfrage(handlerMod.default, PFAD, { methode: "DELETE", token: T.lt })).status).toBe(405);
  });

  it("Negativ: 404 bei fehlender Mitbestimmung, fehlendem Paket oder fremdem Mandanten", async () => {
    expect((await anfrage(handlerMod.default, PFAD, { token: T.ltOhneMb })).status).toBe(404);
    expect((await anfrage(handlerMod.default, PFAD, { methode: "POST", token: T.ltOhneMb, rumpf: { reviere: [] } })).status).toBe(404);
    expect((await anfrage(handlerMod.default, PFAD, { token: T.ltOhnePaket })).status).toBe(404);
    expect((await anfrage(handlerMod.default, `${PFAD}?mandantId=werk-999`, { token: T.lt })).status).toBe(404);
  });

  it("Negativ: 422 bei unbekannten Feldern, Intervallfehler, Waisen-Revier und Doppelbelegung; 0 PII/Pfade", async () => {
    const unbekannt = await anfrage(handlerMod.default, PFAD, {
      methode: "POST",
      token: T.lt,
      rumpf: { reviere: [REVIER_NORD()], geheim: "x" },
    });
    expect(unbekannt.status).toBe(422);

    const intervallBad = await anfrage(handlerMod.default, PFAD, {
      methode: "POST",
      token: T.lt,
      rumpf: { reviere: [REVIER_NORD({ kontrollintervallMinuten: 10 })] },
    });
    expect(intervallBad.status).toBe(422);

    const waise = await anfrage(handlerMod.default, PFAD, {
      methode: "POST",
      token: T.lt,
      rumpf: { reviere: [] },
    });
    expect(waise.status).toBe(422);

    const doppelt = await anfrage(handlerMod.default, PFAD, {
      methode: "POST",
      token: T.pl,
      rumpf: {
        revierPlan: {
          [`ma1|${TAG}`]: [
            { revier: "rev-nord", von: "06:00", bis: "07:00", kontrollpunkte: ["kp-tor1"] },
            { revier: "rev-nord", von: "06:30", bis: "07:30", kontrollpunkte: ["kp-zaun"] },
          ],
        },
      },
    });
    expect(doppelt.status).toBe(422);

    const badTag = await anfrage(handlerMod.default, `${PFAD}?tag=2026-02-30`, { token: T.lt });
    expect(badTag.status).toBe(422);

    for (const r of [unbekannt, intervallBad, waise, doppelt, badTag]) {
      expect(r.text).not.toMatch(/GeheimName|OhneQualName|\/home\/|\/tmp\/|server\/|stack/i);
    }
  });
});

/* ==========================================================================
   4. CRYSTAL-1.5-UI — RevierkontrolleAnsicht.jsx
   ========================================================================== */
describe("Crystal-1.5-UI RevierkontrolleAnsicht", () => {
  it("enthält 0 Hex-Literale und 0 rgb()/hsl()-Literale", () => {
    const quelle = readFileSync(path.join(WURZEL, "src/module/RevierkontrolleAnsicht.jsx"), "utf8");
    expect(quelle).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(quelle).not.toMatch(/\b(?:rgba?|hsla?)\s*\(/i);
    expect(quelle).toMatch(/var\(--v4-/);
  });

  it("zeigt Mitbestimmung (§ 87), BewachV-Frist, Crystal-1.5-Klassen und Formular nur bei Schreibrecht", () => {
    const m = basisMandant({
      revierPlan: { [`ma2|${TAG}`]: "rev-nord" },
    });
    const ohneForm = renderToStaticMarkup(h(RevierkontrolleAnsicht, { m, datum: TAG, kannSchreiben: false }));
    expect(ohneForm).toMatch(/§ 87 Abs\. 1 Nr\. 6 BetrVG/);
    expect(ohneForm).toMatch(/BewachV/);
    expect(ohneForm).toMatch(/c15-glas/);
    expect(ohneForm).toMatch(/c15-titel/);
    expect(ohneForm).toMatch(/c15-zahl/);
    expect(ohneForm).toMatch(/Werk Nord Tor 1/);
    expect(ohneForm).not.toMatch(/<form\b/);
    expect(ohneForm).not.toMatch(/width:\s*\d{3,}px/);

    const mitForm = renderToStaticMarkup(h(RevierkontrolleAnsicht, { m, datum: TAG, kannSchreiben: true }));
    expect(mitForm).toMatch(/<form\b/);
    expect(mitForm).toMatch(/c15-knopf/);
    expect(mitForm).toMatch(/Revier speichern/);
  });

  it("stellt inaktiven Zustand ohne Mitbestimmung fail-closed dar", () => {
    const m = basisMandant({ einstellungen: EINSTELLUNG_OHNE_MB });
    const html = renderToStaticMarkup(h(RevierkontrolleAnsicht, { m, datum: TAG, kannSchreiben: true }));
    expect(html).toMatch(/Inaktiv/);
    expect(html).toMatch(/disabled=""/);
  });
});
