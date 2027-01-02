// zeit-ok: Feste Uhr (vi.useFakeTimers nur für Date + vi.setSystemTime) entlang des gesamten Geschäftszyklus; alle Zeitstempel sind feste ISO-Literale.
/* ==========================================================================
   SURGE W12 — DURCHGEHENDER E2E-GESCHÄFTSZYKLUS ÜBER ECHTE SERVER- & FACHMODULE

   Sequentieller Integrationslauf ohne Mocks der Fach- oder Serverlogik
   (einziger Prüf-Stub: Download-Senke für CSV-Ausgabeaktionen der Oberfläche
   sowie eingefrorene Systemzeit entlang der Kalenderachse Oktober → Dezember):

     1. Mandanten-Einrichtung & Rollenzugänge
        (/einrichten → /api/anmelden → /api/bestand-anlegen → /api/zugaenge,
         zwei getrennte Mandantenräume zur durchgehenden Isolationsprüfung)
     2. Personal, Einladungen & Schichtmodelle
        (PUT /api/bestand → /api/einladung → /api/einladung/annehmen →
         Schichtmodell-Definition & -Zuordnung ab Planmonat)
     3. Monatsplanung 2026-11
        (Entwurf, Ruhezeit-Sperrprüfung durch Fachprüfung, Sichtschutz vor
         Veröffentlichung, Freigabe/Veröffentlichung durch Planung)
     4. Abwesenheits- & Genehmigungsprozess
        (Urlaubsantrag durch Beschäftigte, Schutz vor Selbstgenehmigung,
         Genehmigung + Einteilungsbereinigung, Krankmeldung über
         POST /api/krankmeldung inkl. vorläufiger & endgültiger Bestätigung
         sowie Art.-9-Sichtschutz je Rolle)
     5. Stempelungen & Ist-Zeiten im laufenden Monat 2026-11
        (POST /api/stempeln Ein/Aus mit Pause, Samstags-/Sonntagsdienst,
         POST /api/korrektur-antrag + /api/korrektur-entscheiden im Vier-Augen-Prinzip,
         POST /api/zeit-bestaetigen + /api/selbstauskunft-entscheiden,
         403 SELBSTKORREKTUR bei Eigenkorrektur)
     6. Monatsabschluss, Sperrwirkung, Wiederöffnung & Lohnexport-Bestätigung
        (POST /api/monatsabschluss: Prüffall-Abweisung 409 vor Klärung,
         Stempelkorrektur durch Leitung, regulärer Abschluss, Schreibsperre
         MONAT_ABGESCHLOSSEN auf allen Ist-Wegen, Wiederöffnung nur durch
         Leitung, Nachkorrektur mit Wiederöffnungsbezug, Neuabschluss Rev. 2,
         Lohnexport-Bestätigung und anschließende Wiederöffnungssperre)
     7. Export- & Berichtsprüfung auf dem abgeschlossenen Monatsstand
        (Lohnausgabe CSV/Blatt/Dateiname, Zeitnachweis Tag-für-Tag & CSV,
         Arbeitszeitkonten & Jahresübersicht Urlaub/Zeitkonto inkl. Rollensicht,
         HTTP-Berichtswege GET /api/auskunft, GET /api/vollausgabe,
         GET /api/br-auswertung sowie Mandantentrennung)
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { vollausgabeFreigabeEinrichten } from "./hilfen/vollausgabe-freigabe.mjs";

const geladeneDateien = [];
vi.mock("../src/lib/download.js", () => ({
  lade: (name, inhalt) => {
    geladeneDateien.push({ name, inhalt });
    return true;
  },
}));

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const WIRT = "127.0.0.1:3000";
const RAUM_NORD = "w12-zyklus-nord";
const RAUM_SUED = "w12-zyklus-sued";
const MK_NORD = "MKNORDW12X7";
const MK_SUED = "MKSUEDW12Q4";
const YM = "2026-11";
const ADMIN_SCHLUESSEL = `w12-verw-${randomUUID()}`;

const kopie = (x) => JSON.parse(JSON.stringify(x));
const ereignisId = (n) => `${String(n).padStart(8, "0")}-1212-4000-8000-${String(n).padStart(12, "0")}`;

let wurzel, laden;
let einrichtenHandler, einladungHandler, datenHandler;
let berlinZeitpunkt, mitTagesdatum, bestandFuerRolle;
let istStunden, sollStunden, stundenkonto;
let FL, ZN, ZK, JU, aktionenAusgaben;

const CODE = {};
const TOKEN = {};
let leitungPersonId = null;
let anfrageZaehler = 0;

const uhrSetzen = (iso) => vi.setSystemTime(new Date(iso));

async function http(handler, pfad, { methode = "GET", rumpf, token } = {}) {
  anfrageZaehler += 1;
  const kopf = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.112.${Math.floor(anfrageZaehler / 250) % 250}.${(anfrageZaehler % 250) + 1}`,
  };
  if (methode !== "GET" && rumpf !== undefined) kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const res = await handler(new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: kopf,
    ...(methode === "GET" || rumpf === undefined ? {} : { body: JSON.stringify(rumpf) }),
  }), {});
  const roh = await res.text();
  let daten = {};
  try { daten = JSON.parse(roh); } catch { /* kein JSON-Rumpf */ }
  return { ...daten, daten, status: res.status, roh, headers: res.headers };
}

const api = (pfad, opt) => http(datenHandler, `/api/${pfad.replace(/^\/+/, "")}`, opt);
const einrichten = (pfad = "", opt = {}) => http(einrichtenHandler, `/einrichten${pfad ? `/${pfad}` : ""}`, { methode: "POST", ...opt });
const einladen = (pfad = "", opt = {}) => http(einladungHandler, `/api/einladung${pfad ? `/${pfad}` : ""}`, { methode: "POST", ...opt });

async function anmelden(schluesselName) {
  const r = await api("anmelden", { methode: "POST", rumpf: { zugangscode: CODE[schluesselName] } });
  expect(r.status, `Anmeldung ${schluesselName}: ${r.fehler || r.roh}`).toBe(200);
  expect(typeof r.token).toBe("string");
  TOKEN[schluesselName] = r.token;
  return r.token;
}

async function alleNeuAnmelden(namen) {
  for (const name of namen) await anmelden(name);
}

const bestandLesen = (token) => api("bestand", { methode: "GET", token });

async function bestandSchreiben(token, mutieren, { etag } = {}) {
  const gelesen = await bestandLesen(token);
  expect(gelesen.status, gelesen.roh).toBe(200);
  const entwurf = kopie(gelesen.bestand);
  mutieren(entwurf.mandanten[0], entwurf);
  return api("bestand", {
    methode: "PUT",
    token,
    rumpf: { bestand: entwurf, etag: etag === undefined ? gelesen.etag : etag },
  });
}

function bauePerson(id, rolle, einheit, extra = {}) {
  const globalRolle = rolle === "planer" || rolle === "betriebsrat";
  return {
    id,
    vorname: `Vor${id.toUpperCase()}`,
    nachname: `${MK_NORD}-${id.toUpperCase()}`,
    personalnummer: `PN-${id.toUpperCase()}`,
    rolle,
    bereich: globalRolle ? "ALLE" : einheit,
    status: "aktiv",
    geburtstag: "1988-04-12",
    eintritt: "2022-01-01",
    austritt: null,
    wochenstunden: 40,
    stundenuebertrag: 0,
    urlaubsanspruch: 30,
    urlaubsuebertrag: 0,
    imSchichtdienst: false,
    arbeitszeitverteilung: [{ ab: "2022-01-01", tage: [0, 1, 2, 3, 4] }],
    zugehoerigkeit: [{ ab: "2022-01-01", einheitId: globalRolle ? "ALLE" : einheit }],
    qualifikationen: [],
    ...extra,
  };
}

const origEnv = {
  NODE_ENV: process.env.NODE_ENV,
  CENTRIC_DATEN: process.env.CENTRIC_DATEN,
  CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE,
  CENTRIC_ADMIN: process.env.CENTRIC_ADMIN,
  CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-surge-w12-"));
  process.env.NODE_ENV = "test";
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_ADMIN = ADMIN_SCHLUESSEL;
  process.env.CENTRIC_PFEFFER = `pfeffer-nur-zum-pruefen-${randomUUID()}`;

  vi.useFakeTimers({ toFake: ["Date"] });
  uhrSetzen("2026-10-15T09:00:00.000Z");

  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100_000 };
  }

  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  einrichtenHandler = (await import("../server/funktionen/einrichten.mjs")).default;
  einladungHandler = (await import("../server/funktionen/einladung.mjs")).default;
  datenHandler = (await import("../server/funktionen/daten.mjs")).default;
  ({ berlinZeitpunkt } = await import("../server/lib/zeiterfassung.mjs"));
  ({ mitTagesdatum } = await import("../server/lib/engine/zeit.mjs"));
  ({ bestandFuerRolle } = await import("../server/lib/rechte.mjs"));
  ({ istStunden, sollStunden, stundenkonto } = await import("../server/lib/engine/plan.mjs"));
  FL = await import("../src/lib/fachlogik.js");
  ZN = await import("../src/lib/zeitnachweis.js");
  ZK = await import("../src/lib/zeitkonten.js");
  JU = await import("../src/lib/jahresuebersicht.js");
  ({ aktionenAusgaben } = await import("../src/app/aktionen/ausgaben.js"));
});

afterAll(async () => {
  vi.useRealTimers();
  for (const [k, v] of Object.entries(origEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  if (wurzel) await rm(wurzel, { recursive: true, force: true }).catch(() => {});
});

describe("W12 Geschäftszyklus E2E: Einrichtung → Personal & Modell → Monatsplan → Urlaub/Krank → Stempel/Ist → Abschluss → Exporte", { concurrent: false }, () => {
  /* ========================================================================
     1. MANDANTEN-EINRICHTUNG & ROLLENZUGÄNGE (2026-10-15)
     ======================================================================== */
  it("1.1 Betreiber richtet sich ein, legt zwei getrennte Betriebe an und stellt Erstleitungs-Zugänge aus", async () => {
    uhrSetzen("2026-10-15T09:00:00.000Z");

    const bEinr = await einrichten("", {
      rumpf: {
        verwaltung: ADMIN_SCHLUESSEL,
        name: "Betreiber W12",
        bestand: "w12-betreiber-raum",
        rolle: "betreiber",
        person: null,
        betrieb: 0,
      },
    });
    expect(bEinr.status, bEinr.roh).toBe(200);
    CODE.betreiber = bEinr.zugangscode;
    await anmelden("betreiber");

    for (const [raum, name] of [
      [RAUM_NORD, `Klinik Nord ${MK_NORD}`],
      [RAUM_SUED, `Klinik Süd ${MK_SUED}`],
    ]) {
      const anl = await api("bestand-anlegen", {
        methode: "POST",
        token: TOKEN.betreiber,
        rumpf: { bestand: raum, vorlage: "leer", name },
      });
      expect(anl.status, anl.roh).toBe(200);
      expect(anl.mandanten).toEqual([raum]);
    }

    const doppelt = await api("bestand-anlegen", {
      methode: "POST",
      token: TOKEN.betreiber,
      rumpf: { bestand: RAUM_NORD, vorlage: "leer", name: "Überschreibungsversuch" },
    });
    expect(doppelt.status).toBe(409);

    for (const [raum, schluessel] of [
      [RAUM_NORD, "leitung"],
      [RAUM_SUED, "leitungSued"],
    ]) {
      const z = await api("zugaenge", {
        methode: "POST",
        token: TOKEN.betreiber,
        rumpf: { bestand: raum, eintraege: [{ rolle: "leitung", personId: null, name: `Leitung ${raum}` }] },
      });
      expect(z.status, z.roh).toBe(200);
      CODE[schluessel] = z.zugaenge[0].code;
    }

    /* Unzulässige Direktvergaben durch Betreiber werden abgewiesen. */
    const verbotenBetreiber = await api("zugaenge", {
      methode: "POST",
      token: TOKEN.betreiber,
      rumpf: { bestand: RAUM_NORD, eintraege: [{ rolle: "betreiber", personId: null }] },
    });
    expect(verbotenBetreiber.status).toBe(400);

    await anmelden("leitung");
    await anmelden("leitungSued");
  });

  it("1.2 Erstanmeldung der Leitung bindet ihre Person; Leitung konfiguriert Einheiten, Dienstarten, Zuschläge und Kontobeginn", async () => {
    const startStand = await bestandLesen(TOKEN.leitung);
    expect(startStand.status).toBe(200);
    expect(startStand.rolle).toBe("leitung");
    const m0 = startStand.bestand.mandanten[0];
    expect(m0.id).toBe(RAUM_NORD);
    expect(m0.personen).toHaveLength(1);
    expect(m0.personen[0].rolle).toBe("leitung");
    leitungPersonId = m0.personen[0].id;
    expect(startStand.person).toBe(leitungPersonId);

    const konfig = await bestandSchreiben(TOKEN.leitung, (m) => {
      m.name = `Klinik Nord ${MK_NORD}`;
      m.branche = "pflege";
      m.bundesland = "BE";
      m.einheiten = [
        { id: "e1", name: "Station 1", versatzTage: 0 },
        { id: "e2", name: "Station 2", versatzTage: 0 },
      ];
      m.dienstarten = [
        { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
        { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30, form: "regel", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
        { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 30, form: "regel", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      ];
      m.zyklus = ["-"];
      m.zuschlaege = [
        { id: "z-sa", art: "samstag", name: "Samstag", prozent: 20, aktiv: true },
        { id: "z-so", art: "sonntag", name: "Sonntag", prozent: 25, aktiv: true },
        { id: "z-na", art: "nacht", name: "Nacht", prozent: 25, aktiv: true },
      ];
      m.einstellungen = {
        ...(m.einstellungen || {}),
        planFreigabePflicht: true,
        ruhezeit: 11,
        maxFolge: 6,
        bundesland: "BE",
        kontobeginn: `${YM}-01`,
        ausgleichGrenze: 40,
      };
      m.personen[0] = {
        ...m.personen[0],
        personalnummer: "PN-L1",
        eintritt: "2020-01-01",
        wochenstunden: 40,
        urlaubsanspruch: 30,
        urlaubsuebertrag: 0,
        arbeitszeitverteilung: [{ ab: "2020-01-01", tage: [0, 1, 2, 3, 4] }],
      };
    });
    expect(konfig.status, konfig.roh).toBe(200);

    const nachher = (await bestandLesen(TOKEN.leitung)).bestand.mandanten[0];
    expect(nachher.einheiten.map((e) => e.id)).toEqual(["e1", "e2"]);
    expect(nachher.dienstarten.map((d) => d.id)).toEqual(["F", "S", "N"]);
    expect(nachher.einstellungen.kontobeginn).toBe("2026-11-01");
    expect(nachher.einstellungen.planFreigabePflicht).toBe(true);
  });

  /* ========================================================================
     2. PERSONAL, EINLADUNGEN & SCHICHTMODELLE (2026-10-15)
     ======================================================================== */
  it("2.1 Leitung legt Personal über alle Rollen an und lädt es ein; Einlösung bindet jeden Zugang an seine Person", async () => {
    const anlage = await bestandSchreiben(TOKEN.leitung, (m) => {
      m.personen = [
        ...m.personen,
        bauePerson("p1", "planer", "ALLE"),
        bauePerson("s1", "subplaner", "e1"),
        bauePerson("a1", "mitarbeiter", "e1", { wochenstunden: 40, urlaubsanspruch: 30 }),
        bauePerson("a2", "mitarbeiter", "e1", { wochenstunden: 40, urlaubsanspruch: 30 }),
        bauePerson("b1", "mitarbeiter", "e2", {
          wochenstunden: 24,
          urlaubsanspruch: 18,
          arbeitszeitverteilung: [{ ab: "2022-01-01", tage: [0, 1, 2] }],
        }),
        bauePerson("r1", "betriebsrat", "ALLE"),
      ];
    });
    expect(anlage.status, anlage.roh).toBe(200);

    /* Kundenraumschutz: Betreiber darf in den bereits eingerichteten Kundenraum keinen Zugang mehr nachschieben. */
    const gesperrt = await api("zugaenge", {
      methode: "POST",
      token: TOKEN.betreiber,
      rumpf: { bestand: RAUM_NORD, eintraege: [{ rolle: "planer", personId: "p1" }] },
    });
    expect(gesperrt.status).toBe(409);
    expect(gesperrt.grund).toBe("kundenraum_gesperrt");

    for (const [pid, rolle] of [
      ["p1", "planer"],
      ["s1", "subplaner"],
      ["a1", "mitarbeiter"],
      ["a2", "mitarbeiter"],
      ["b1", "mitarbeiter"],
      ["r1", "betriebsrat"],
    ]) {
      const aus = await einladen("", {
        token: TOKEN.leitung,
        rumpf: { personId: pid, rolle, bestaetigung: { zugangscode: CODE.leitung } },
      });
      expect(aus.status, `${pid}: ${aus.roh}`).toBe(200);
      expect(aus.rolle).toBe(rolle);

      const ann = await einladen("annehmen", { rumpf: { einladung: aus.einladung } });
      expect(ann.status, `${pid} annehmen: ${ann.roh}`).toBe(200);
      expect(ann.rolle).toBe(rolle);
      CODE[pid] = ann.zugangscode;

      /* Einmal eingelöste Einladung lässt sich nicht ein zweites Mal einlösen. */
      const nochmal = await einladen("annehmen", { rumpf: { einladung: aus.einladung } });
      expect(nochmal.status).toBeGreaterThanOrEqual(400);

      await anmelden(pid);
      const sicht = await bestandLesen(TOKEN[pid]);
      expect(sicht.status).toBe(200);
      expect(sicht.rolle).toBe(rolle);
      expect(sicht.person).toBe(pid);
    }

    /* Beschäftigte dürfen keine Einladungen ausstellen. */
    const unbefugt = await einladen("", {
      token: TOKEN.a1,
      rumpf: { personId: "a2", bestaetigung: { zugangscode: CODE.a1 } },
    });
    expect(unbefugt.status).toBe(403);
  });

  it("2.2 Schichtmodell anlegen und ab Planmonat zuordnen; Server setzt Herkunft und weist Rückwirkung ab", async () => {
    const zuordnung = (id, versatz) => [
      { id: `${id}-vor`, modellId: "betrieb", gueltigAb: null, gueltigBis: "2026-10-31" },
      { id, modellId: "sm-rotation-w12", gueltigAb: `${YM}-01`, gueltigBis: null, versatz },
    ];

    const okL = await bestandSchreiben(TOKEN.leitung, (m) => {
      m.schichtmodelle = [
        { id: "sm-rotation-w12", name: "Früh-Spät-Folge", tage: ["F", "F", "S", "S", "-", "-", "-"], geaendertVon: "manipuliert", version: 77 },
      ];
      m.personen.find((p) => p.id === "a1").schichtmodellZuordnungen = zuordnung("z-a1", 0);
    });
    expect(okL.status, okL.roh).toBe(200);

    const okP = await bestandSchreiben(TOKEN.p1, (m) => {
      m.personen.find((p) => p.id === "a2").schichtmodellZuordnungen = zuordnung("z-a2", 2);
    });
    expect(okP.status, okP.roh).toBe(200);

    const mPruef = (await bestandLesen(TOKEN.leitung)).bestand.mandanten[0];
    expect(mPruef.schichtmodelle[0]).toMatchObject({ id: "sm-rotation-w12", version: 1 });
    expect(mPruef.schichtmodelle[0].geaendertVon).not.toBe("manipuliert");
    expect(mPruef.personen.find((p) => p.id === "a1").schichtmodellZuordnungen[1]).toMatchObject({
      modellId: "sm-rotation-w12",
      gueltigAb: "2026-11-01",
      versatz: 0,
    });

    /* Rückwirkende Zuordnung (vor heute 2026-10-15) wird vom Server abgewiesen. */
    const rueckwirkend = await bestandSchreiben(TOKEN.leitung, (m) => {
      m.personen.find((p) => p.id === "a1").schichtmodellZuordnungen = [
        { id: "z-alt", modellId: "sm-rotation-w12", gueltigAb: "2026-10-10", gueltigBis: null, versatz: 0 },
      ];
    });
    expect(rueckwirkend.status).toBeGreaterThanOrEqual(400);
  });

  /* ========================================================================
     3. MONATSPLANUNG 2026-11: ENTWURF, FACHPRÜFUNG & VERÖFFENTLICHUNG
     ======================================================================== */
  it("3.1 Planung erstellt den Entwurf für 2026-11; Fachprüfung weist Ruhezeitverstoß (Spät → Früh, 8 h < 11 h) ab; Entwurf bleibt vor Freigabe unsichtbar", async () => {
    uhrSetzen("2026-10-20T10:00:00.000Z");
    await alleNeuAnmelden(["leitung", "p1", "s1", "a1", "a2", "b1", "r1"]);

    /* Spätdienst bis 22:00 am 03.11. und Frühdienst ab 06:00 am 04.11. = 8 h Ruhezeit (< 11 h Mindestens) ⇒ Server-Sperre. */
    const ruheVerstoss = await bestandSchreiben(TOKEN.p1, (m) => {
      m.abweichungen = {
        ...m.abweichungen,
        "a2|2026-11-03": "S",
        "a2|2026-11-04": "F",
      };
    });
    expect(ruheVerstoss.status).toBeGreaterThanOrEqual(400);

    /* Regelkonformer Monatsplan 2026-11 (inkl. Samstag 07.11. für a1 und Sonntag 08.11. für a2). */
    const entwurf = await bestandSchreiben(TOKEN.p1, (m) => {
      m.abweichungen = {
        ...m.abweichungen,
        "a1|2026-11-02": "F",
        "a1|2026-11-03": "F",
        "a1|2026-11-04": "F",
        "a1|2026-11-05": "F",
        "a1|2026-11-06": "F",
        "a1|2026-11-07": "F",
        "a2|2026-11-02": "S",
        "a2|2026-11-03": "S",
        "a2|2026-11-04": "S",
        "a2|2026-11-08": "F",
        "b1|2026-11-02": "F",
        "b1|2026-11-03": "F",
      };
    });
    expect(entwurf.status, entwurf.roh).toBe(200);

    /* Vor der Veröffentlichung sehen Beschäftigte wegen planFreigabePflicht keinen Entwurf. */
    for (const wer of ["a1", "a2", "b1"]) {
      const maSicht = (await bestandLesen(TOKEN[wer])).bestand.mandanten[0];
      expect((maSicht.abweichungen || {})[`${wer}|2026-11-02`]).toBeUndefined();
    }
  });

  it("3.2 Unberechtigte Rollen können nicht veröffentlichen; nach Freigabe durch Planung sehen Beschäftigte ihren Monatsplan", async () => {
    for (const wer of ["s1", "a1", "r1"]) {
      const versuch = await bestandSchreiben(TOKEN[wer], (m) => {
        m.freigaben = { ...(m.freigaben || {}), [YM]: { stand: 1, zeit: "unbefugt", durch: wer } };
        m.planstaende = { ...(m.planstaende || {}), [YM]: { "a1|2026-11-02": "F" } };
      });
      if (wer === "s1" || wer === "r1") expect(versuch.status).toBe(403);
      expect(((await bestandLesen(TOKEN.p1)).bestand.mandanten[0].freigaben || {})[YM]).toBeUndefined();
    }

    const freigabe = await bestandSchreiben(TOKEN.p1, (m) => {
      const abbild = Object.fromEntries(Object.entries(m.abweichungen).filter(([k]) => k.split("|")[1].startsWith(YM)));
      m.freigaben = { ...(m.freigaben || {}), [YM]: { stand: 1, zeit: "20.10.2026, 12:00", durch: "Planung" } };
      m.planstaende = { ...(m.planstaende || {}), [YM]: abbild };
    });
    expect(freigabe.status, freigabe.roh).toBe(200);

    const sichtA1 = (await bestandLesen(TOKEN.a1)).bestand.mandanten[0];
    expect(sichtA1.freigaben[YM].stand).toBe(1);
    expect(sichtA1.abweichungen["a1|2026-11-02"]).toBe("F");
    expect(sichtA1.abweichungen["a1|2026-11-07"]).toBe("F");
  });

  /* ========================================================================
     4. URLAUBSANTRAG, GENEHMIGUNG & KRANKMELDUNG (2026-10-22)
     ======================================================================== */
  it("4.1 Beschäftigte a1 stellt Urlaubsantrag (05.–06.11.); Server verhindert Selbstgenehmigung und direktes Urlaubseintragen", async () => {
    uhrSetzen("2026-10-22T10:00:00.000Z");
    await alleNeuAnmelden(["leitung", "p1", "s1", "a1", "a2", "b1", "r1"]);

    const antragSchreiben = await bestandSchreiben(TOKEN.a1, (m) => {
      m.anfragen = [
        ...(m.anfragen || []),
        {
          id: "antrag-urlaub-a1",
          typ: "abwesenheit",
          art: "urlaub",
          personId: "a1",
          von: "2026-11-05",
          bis: "2026-11-06",
          text: "Herbsturlaub Donnerstag/Freitag",
          status: "genehmigt", /* Manipulationsversuch: muss serverseitig zu "offen" werden */
        },
      ];
      /* Unzulässiger Direktversuch einer Urlaubsabwesenheit durch Beschäftigte: wird serverseitig verworfen. */
      m.abwesenheiten = [
        ...(m.abwesenheiten || []),
        { id: "direkt-urlaub-a1", personId: "a1", art: "urlaub", von: "2026-11-05", bis: "2026-11-06", notiz: "Eigenmächtig" },
      ];
    });
    expect(antragSchreiben.status, antragSchreiben.roh).toBe(200);

    const mPlan = (await bestandLesen(TOKEN.p1)).bestand.mandanten[0];
    const gespeichert = mPlan.anfragen.find((a) => a.id === "antrag-urlaub-a1");
    expect(gespeichert).toMatchObject({
      id: "antrag-urlaub-a1",
      personId: "a1",
      art: "urlaub",
      von: "2026-11-05",
      bis: "2026-11-06",
      status: "offen",
    });
    expect(mPlan.abwesenheiten.find((a) => a.id === "direkt-urlaub-a1")).toBeUndefined();
  });

  it("4.2 Schichtverantwortung s1 genehmigt den Urlaub im eigenen Bereich; Planung räumt überlagerte Dienste und aktualisiert die Freigabe", async () => {
    const genehmigt = await bestandSchreiben(TOKEN.s1, (m) => {
      m.anfragen = m.anfragen.map((a) => (a.id === "antrag-urlaub-a1"
        ? { ...a, status: "genehmigt", antwort: "Station 1 besetzt, Urlaub genehmigt", freigaben: [...(a.freigaben || []), { von: "s1", zeit: "jetzt" }] }
        : a));
      m.abwesenheiten = [
        ...m.abwesenheiten,
        { id: "abw-urlaub-a1", personId: "a1", art: "urlaub", von: "2026-11-05", bis: "2026-11-06", notiz: "Genehmigter Erholungsurlaub" },
      ];
    });
    expect(genehmigt.status, genehmigt.roh).toBe(200);

    /* Planung bereinigt die ausdrücklichen Einteilungen an den beiden Urlaubstagen und gibt Stand 2 frei. */
    const planBereinigt = await bestandSchreiben(TOKEN.p1, (m) => {
      delete m.abweichungen["a1|2026-11-05"];
      delete m.abweichungen["a1|2026-11-06"];
      const abbild = Object.fromEntries(Object.entries(m.abweichungen).filter(([k]) => k.split("|")[1].startsWith(YM)));
      m.freigaben = { ...m.freigaben, [YM]: { stand: 2, zeit: "22.10.2026, 12:15", durch: "Planung" } };
      m.planstaende = { ...m.planstaende, [YM]: abbild };
    });
    expect(planBereinigt.status, planBereinigt.roh).toBe(200);

    const mAktuell = (await bestandLesen(TOKEN.leitung)).bestand.mandanten[0];
    expect(mAktuell.anfragen.find((a) => a.id === "antrag-urlaub-a1").status).toBe("genehmigt");
    expect(mAktuell.abwesenheiten.find((a) => a.id === "abw-urlaub-a1")).toMatchObject({
      personId: "a1",
      art: "urlaub",
      von: "2026-11-05",
      bis: "2026-11-06",
    });
    expect(mAktuell.abweichungen["a1|2026-11-05"]).toBeUndefined();
    expect(mAktuell.abweichungen["a1|2026-11-06"]).toBeUndefined();

    const pA1 = mAktuell.personen.find((p) => p.id === "a1");
    const uk = FL.urlaubskonto(mAktuell, pA1, 2026);
    expect(uk).toMatchObject({ anspruch: 30, genommen: 2, rest: 28 });
  });

  it("4.3 Krankmeldung von a2 (04.11.): Eingang → vorläufige Bestätigung durch SV → endgültige Bestätigung durch Planung + Art.-9-Sichtschutz", async () => {
    const melden = await api("krankmeldung", {
      methode: "POST",
      token: TOKEN.a2,
      rumpf: { aktion: "melden", personId: "a2", von: "2026-11-04", bis: "2026-11-04", notiz: "Akuter Infekt mit Fieber" },
    });
    expect(melden.status, melden.roh).toBe(200);
    const fallId = melden.fall.id;
    expect(melden.fall.status).toBe("eingegangen");

    /* Vor der endgültigen Bestätigung existiert noch keine wirksame Abwesenheit. */
    const vorEndgueltig = (await bestandLesen(TOKEN.p1)).bestand.mandanten[0];
    expect(vorEndgueltig.abwesenheiten.find((a) => a.id === `a-${fallId}`)).toBeUndefined();

    /* Vorläufige Bestätigung durch Schichtverantwortung s1 im eigenen Bereich e1. */
    const vorlaeufig = await api("krankmeldung", {
      methode: "POST",
      token: TOKEN.s1,
      rumpf: { aktion: "vorlaeufig", id: fallId },
    });
    expect(vorlaeufig.status, vorlaeufig.roh).toBe(200);
    expect(vorlaeufig.fall.status).toBe("vorlaeufig_bestaetigt");

    /* SV darf nicht endgültig bestätigen (403); Planung bestätigt endgültig. */
    const svEndgueltig = await api("krankmeldung", {
      methode: "POST",
      token: TOKEN.s1,
      rumpf: { aktion: "endgueltig", id: fallId },
    });
    expect(svEndgueltig.status).toBe(403);

    const endgueltig = await api("krankmeldung", {
      methode: "POST",
      token: TOKEN.p1,
      rumpf: { aktion: "endgueltig", id: fallId },
    });
    expect(endgueltig.status, endgueltig.roh).toBe(200);
    expect(endgueltig.fall.status).toBe("endgueltig_bestaetigt");

    /* Planung räumt die Schicht von a2 am Krankheitstag 04.11. frei. */
    const frei = await bestandSchreiben(TOKEN.p1, (m) => {
      delete m.abweichungen["a2|2026-11-04"];
      const abbild = Object.fromEntries(Object.entries(m.abweichungen).filter(([k]) => k.split("|")[1].startsWith(YM)));
      m.freigaben = { ...m.freigaben, [YM]: { stand: 3, zeit: "22.10.2026, 13:00", durch: "Planung" } };
      m.planstaende = { ...m.planstaende, [YM]: abbild };
    });
    expect(frei.status, frei.roh).toBe(200);

    /* Datenschutz / Art. 9: Kollegin a1 und Betriebsrat r1 sehen nur "abwesend" ohne Notiz; SV s1 sieht "krank" ohne Notiz. */
    for (const rolleWer of ["a1", "r1"]) {
      const fremdSicht = (await bestandLesen(TOKEN[rolleWer])).bestand.mandanten[0];
      expect(fremdSicht.abwesenheiten.find((a) => a.id === `a-${fallId}`)).toEqual({
        id: `a-${fallId}`,
        personId: "a2",
        von: "2026-11-04",
        bis: "2026-11-04",
        art: "abwesend",
      });
      expect(JSON.stringify(fremdSicht)).not.toContain("Akuter Infekt mit Fieber");
    }
    const svSicht = (await bestandLesen(TOKEN.s1)).bestand.mandanten[0];
    expect(svSicht.abwesenheiten.find((a) => a.id === `a-${fallId}`)).toEqual({
      id: `a-${fallId}`,
      personId: "a2",
      von: "2026-11-04",
      bis: "2026-11-04",
      art: "krank",
    });
    expect(JSON.stringify(svSicht)).not.toContain("Akuter Infekt mit Fieber");
  });

  /* ========================================================================
     5. STEMPELUNGEN & IST-ZEITEN IM LAUFENDEN MONAT (2026-11)
     ======================================================================== */
  it("5.1 Echte Stempelungen (Ein/Aus mit Pause) über den Monatsverlauf inkl. Samstags- & Sonntagsdienst und einem offenen Prüffall", async () => {
    let evNr = 1;
    const stempelTag = async (wer, tag, vonUhr, bisUhr, pauseMin = 30) => {
      uhrSetzen(berlinZeitpunkt(tag, vonUhr));
      await anmelden(wer);
      const ein = await api("stempeln", {
        methode: "POST",
        token: TOKEN[wer],
        rumpf: { art: "start", clientEventId: ereignisId(evNr++) },
      });
      expect(ein.status, `${wer} start ${tag}: ${ein.roh}`).toBe(200);

      if (bisUhr !== null) {
        uhrSetzen(berlinZeitpunkt(tag, bisUhr));
        /* Nach 8 h Schichtdauer ist die 30-Minuten-Untätigkeitsgrenze der Sitzung abgelaufen → frische Anmeldung am Terminal. */
        await anmelden(wer);
        const aus = await api("stempeln", {
          methode: "POST",
          token: TOKEN[wer],
          rumpf: { art: "ende", pause: pauseMin, clientEventId: ereignisId(evNr++) },
        });
        expect(aus.status, `${wer} ende ${tag}: ${aus.roh}`).toBe(200);
      }
    };

    /* Mo 02.11.: a1 Früh (06:00–14:00, 30 min Pause = 7,5 h), a2 Spät (14:00–22:00, 30 min = 7,5 h) */
    await stempelTag("a1", "2026-11-02", "06:00", "14:00", 30);
    await stempelTag("a2", "2026-11-02", "14:00", "22:00", 30);

    /* Di 03.11.: a1 Früh regulär; a2 vergisst das Ausstempeln ⇒ offener Stempel (Prüffall für Schritt 6.1) */
    await stempelTag("a1", "2026-11-03", "06:00", "14:00", 30);
    await stempelTag("a2", "2026-11-03", "14:00", null);

    /* Mi 04.11.: a1 Früh (06:00–14:00; später per Korrekturantrag auf 14:30 verlängert) */
    await stempelTag("a1", "2026-11-04", "06:00", "14:00", 30);

    /* Sa 07.11.: a1 Samstags-Frühdienst (06:00–14:00, 30 min Pause = 7,5 h + Samstagszuschlag) */
    await stempelTag("a1", "2026-11-07", "06:00", "14:00", 30);

    /* So 08.11.: a2 Sonntags-Frühdienst (06:00–14:00, 30 min Pause = 7,5 h + Sonntagszuschlag) */
    await stempelTag("a2", "2026-11-08", "06:00", "14:00", 30);

    await anmelden("leitung");
    const mStand = (await bestandLesen(TOKEN.leitung)).bestand.mandanten[0];
    expect(mStand.erfassung["a1|2026-11-02"]).toMatchObject({ start: "06:00", ende: "14:00", pause: 30, bestaetigt: true });
    expect(mStand.einstempeln["a2|2026-11-03"].start).toBe("14:00");
    expect(mStand.einstempeln["a2|2026-11-03"].ende).toBeUndefined();
  });

  it("5.2 Korrekturantrag am Stempel (a1 am 04.11. bis 14:30) und Selbstauskunft (b1 am 02./03.11.) im Vier-Augen-Prinzip", async () => {
    uhrSetzen(berlinZeitpunkt("2026-11-09", "10:00"));
    await alleNeuAnmelden(["leitung", "p1", "a1", "b1"]);

    /* a1 stellt Korrekturantrag für den gestempelten Frühdienst am 04.11. (Übergabe dauerte 30 min länger → 8,0 h netto). */
    const ka = await api("korrektur-antrag", {
      methode: "POST",
      token: TOKEN.a1,
      rumpf: { datum: "2026-11-04", start: "06:00", ende: "14:30", pause: 30, grund: "Notfallübergabe auf Station 1 dauerte dreißig Minuten länger" },
    });
    expect(ka.status, ka.roh).toBe(200);
    expect(ka.antrag.status).toBe("offen");

    /* Leitung genehmigt den Korrekturantrag → Ist-Zeit wird 06:00–14:30 (8,0 h netto), Originalstempel bleibt erhalten. */
    const kaEnt = await api("korrektur-entscheiden", {
      methode: "POST",
      token: TOKEN.leitung,
      rumpf: {
        personId: "a1",
        datum: "2026-11-04",
        antragId: ka.antrag.id,
        entscheidung: "genehmigt",
        begruendung: "Laut Stationsbuch bestätigt",
      },
    });
    expect(kaEnt.status, kaEnt.roh).toBe(200);
    expect(kaEnt.erfassung).toMatchObject({ start: "06:00", ende: "14:30", pause: 30, bestaetigt: true });

    /* b1 hat am 02.11. und 03.11. keinen Stempel → stellt Selbstauskunft (02.11. wie geplant, 03.11. abweichend bis 14:30). */
    const saPlan = await api("zeit-bestaetigen", {
      methode: "POST",
      token: TOKEN.b1,
      rumpf: { datum: "2026-11-02", start: null, ende: null },
    });
    expect(saPlan.status, saPlan.roh).toBe(200);
    expect(saPlan.antrag.abweichung.abweichend).toBe(false);
    expect(saPlan.eintrag.bestaetigt).toBe(false);

    const saAbw = await api("zeit-bestaetigen", {
      methode: "POST",
      token: TOKEN.b1,
      rumpf: { datum: "2026-11-03", start: "06:00", ende: "14:30", pause: 30, grund: "Arztvisite auf Station 2 begleitet" },
    });
    expect(saAbw.status, saAbw.roh).toBe(200);
    expect(saAbw.antrag.abweichung.abweichend).toBe(true);

    /* Vier-Augen-Prinzip: b1 darf eigene Selbstauskunft nicht selbst genehmigen (403); Planung p1 gibt beide frei. */
    const eigenFreigabe = await api("selbstauskunft-entscheiden", {
      methode: "POST",
      token: TOKEN.b1,
      rumpf: { personId: "b1", datum: "2026-11-02", antragId: saPlan.antrag.id, entscheidung: "genehmigt" },
    });
    expect(eigenFreigabe.status).toBe(403);

    for (const [tag, antragId] of [
      ["2026-11-02", saPlan.antrag.id],
      ["2026-11-03", saAbw.antrag.id],
    ]) {
      const frei = await api("selbstauskunft-entscheiden", {
        methode: "POST",
        token: TOKEN.p1,
        rumpf: { personId: "b1", datum: tag, antragId, entscheidung: "genehmigt" },
      });
      expect(frei.status, `${tag}: ${frei.roh}`).toBe(200);
      expect(frei.eintrag.bestaetigt).toBe(true);
    }

    /* Eigenkorrektur-Sperre (W78 F4): Planung darf eigene Zeit nicht per stempel-korrektur ohne zweite Person schreiben. */
    const selbstKorr = await api("stempel-korrektur", {
      methode: "POST",
      token: TOKEN.p1,
      rumpf: { personId: "p1", datum: "2026-11-02", start: "08:00", ende: "16:00", pause: 30, grund: "Eigene Zeit nachtragen" },
    });
    expect(selbstKorr.status).toBe(403);
    expect(selbstKorr.code).toBe("SELBSTKORREKTUR");
  });

  /* ========================================================================
     6. MONATSABSCHLUSS, SPERRWIRKUNG, WIEDERÖFFNUNG & LOHNEXPORT (2026-12-02)
     ======================================================================== */
  it("6.1 Monatsabschluss meldet den offenen Stempel von a2 (03.11.) als Prüffall (409); nach Klärung schließt der Monat regulär ab", async () => {
    uhrSetzen(berlinZeitpunkt("2026-12-02", "09:30"));
    await alleNeuAnmelden(["leitung", "p1", "s1", "a1", "a2", "b1", "r1", "leitungSued"]);

    /* Ohne Überstimmung blockiert der unvollständige Stempel a2|2026-11-03 den Abschluss fail-closed mit 409. */
    const vorKlaerung = await api("monatsabschluss", {
      methode: "POST",
      token: TOKEN.leitung,
      rumpf: { aktion: "abschliessen", monat: YM },
    });
    expect(vorKlaerung.status, vorKlaerung.roh).toBe(409);
    expect(vorKlaerung.offen.offeneStempel).toBe(1);

    /* Leitung klärt den vergessenen Ausstempel von a2 am 03.11. per Stempelkorrektur (14:00–22:00, 30 min Pause). */
    const klaerung = await api("stempel-korrektur", {
      methode: "POST",
      token: TOKEN.leitung,
      rumpf: {
        personId: "a2",
        datum: "2026-11-03",
        start: "14:00",
        ende: "22:00",
        pause: 30,
        grund: "Ausstempeln vergessen, Dienstende laut Übergabeprotokoll 22:00 Uhr",
      },
    });
    expect(klaerung.status, klaerung.roh).toBe(200);

    /* Jetzt schließt der Monat ohne trotzPrueffaellen sauber mit Revision 1 und Prüfsumme ab. */
    const abschluss1 = await api("monatsabschluss", {
      methode: "POST",
      token: TOKEN.leitung,
      rumpf: { aktion: "abschliessen", monat: YM },
    });
    expect(abschluss1.status, abschluss1.roh).toBe(200);
    expect(abschluss1.eintrag.abgeschlossen).toBe(true);
    expect(abschluss1.eintrag.revision).toBe(1);
    expect(typeof abschluss1.eintrag.abdruck).toBe("string");
    expect(abschluss1.eintrag.abdruck.length).toBeGreaterThanOrEqual(16);
  });

  it("6.2 Abgeschlossener Monat sperrt sämtliche Ist-Schreibwege (Stempeln, Selbstauskunft, Korrektur, Antrag, PUT /api/bestand)", async () => {
    const offlineStempel = await api("stempeln", {
      methode: "POST",
      token: TOKEN.a1,
      rumpf: {
        art: "start",
        clientEventId: ereignisId(901),
        offline: true,
        erfasstAm: "2026-11-28T05:00:00.000Z",
        gesendetAm: new Date().toISOString(),
      },
    });
    expect(offlineStempel.status).toBe(409);
    expect(offlineStempel.code).toBe("MONAT_ABGESCHLOSSEN");

    const saGesperrt = await api("zeit-bestaetigen", {
      methode: "POST",
      token: TOKEN.a1,
      rumpf: { datum: "2026-11-02", start: "06:00", ende: "14:15", pause: 30, grund: "Verspäteter Nachtrag nach Abschluss" },
    });
    expect(saGesperrt.status).toBe(409);
    expect(saGesperrt.code).toBe("MONAT_ABGESCHLOSSEN");

    const korrGesperrt = await api("stempel-korrektur", {
      methode: "POST",
      token: TOKEN.leitung,
      rumpf: { personId: "a1", datum: "2026-11-02", start: "06:00", ende: "14:30", pause: 30, grund: "Änderung im gesperrten Monat" },
    });
    expect(korrGesperrt.status).toBe(409);
    expect(korrGesperrt.code).toBe("MONAT_ABGESCHLOSSEN");

    const antragGesperrt = await api("korrektur-antrag", {
      methode: "POST",
      token: TOKEN.a1,
      rumpf: { datum: "2026-11-02", start: "05:50", ende: "14:00", pause: 30, grund: "Zehn Minuten früher begonnen" },
    });
    expect(antragGesperrt.status).toBe(409);
    expect(antragGesperrt.code).toBe("MONAT_ABGESCHLOSSEN");

    const putStempelGesperrt = await bestandSchreiben(TOKEN.leitung, (m) => {
      m.erfassung["a1|2026-11-02"] = { ...m.erfassung["a1|2026-11-02"], ende: "15:00" };
    });
    expect(putStempelGesperrt.status).toBe(403);
    expect(putStempelGesperrt.code).toBe("STEMPEL_UNVERAENDERLICH");

    const putAbschlussGesperrt = await bestandSchreiben(TOKEN.leitung, (m) => {
      m.erfassung["b1|2026-11-02"] = { ...m.erfassung["b1|2026-11-02"], ende: "15:00" };
    });
    expect(putAbschlussGesperrt.status).toBe(403);
    expect(putAbschlussGesperrt.code).toBe("MONAT_ABGESCHLOSSEN");
  });

  it("6.3 Wiederöffnen (nur Leitung), protokollierte Nachkorrektur, Neuabschluss mit neuem Stand/Abdruck und Lohnexport-Bestätigung", async () => {
    const vorWiederoeffnen = (await bestandLesen(TOKEN.leitung)).bestand.mandanten[0].monatsabschluss[YM];

    /* Planung darf abgeschlossenen Monat nicht wiederöffnen (403). */
    const planerOeffnen = await api("monatsabschluss", {
      methode: "POST",
      token: TOKEN.p1,
      rumpf: { aktion: "wiederoeffnen", monat: YM, grund: "Planung versucht Wiederöffnung" },
    });
    expect(planerOeffnen.status).toBe(403);

    const wieder = await api("monatsabschluss", {
      methode: "POST",
      token: TOKEN.leitung,
      rumpf: { aktion: "wiederoeffnen", monat: YM, grund: "Nachgemeldete Übergabezeit am 03.11. für a1 eintragen" },
    });
    expect(wieder.status, wieder.roh).toBe(200);
    expect(wieder.eintrag.abgeschlossen).toBe(false);
    const wiederoeffnungsId = wieder.ereignis.id;

    /* Im wiedergeöffneten Monat greift die Stempelkorrektur wieder und vermerkt die Kennung der Wiederöffnung. */
    const nachKorr = await api("stempel-korrektur", {
      methode: "POST",
      token: TOKEN.leitung,
      rumpf: {
        personId: "a1",
        datum: "2026-11-03",
        start: "06:00",
        ende: "14:30",
        pause: 30,
        grund: "Nachgemeldete Übergabe am 03.11. um 30 Minuten",
      },
    });
    expect(nachKorr.status, nachKorr.roh).toBe(200);
    expect(nachKorr.ereignis.nachWiederoeffnung).toBe(wiederoeffnungsId);

    /* Erneuter Abschluss vor dem Lohnexport bleibt Revision 1, erzeugt aber neuen Stand + geänderten Abdruck. */
    const abschluss2 = await api("monatsabschluss", {
      methode: "POST",
      token: TOKEN.leitung,
      rumpf: { aktion: "abschliessen", monat: YM },
    });
    expect(abschluss2.status, abschluss2.roh).toBe(200);
    expect(abschluss2.eintrag.abgeschlossen).toBe(true);
    expect(abschluss2.eintrag.revision).toBe(1);
    expect(abschluss2.eintrag.stand).not.toBe(vorWiederoeffnen.stand);
    expect(abschluss2.eintrag.abdruck).not.toBe(vorWiederoeffnen.abdruck);

    /* Planung darf Lohnexport nicht bestätigen (403); Leitung bestätigt den Lohnexport. */
    const mVorExport = (await bestandLesen(TOKEN.leitung)).bestand.mandanten[0];
    const exportStand = FL.lohnexportStand(mVorExport, YM);
    expect(exportStand).toMatchObject({ monat: YM, revision: 1, abdruck: abschluss2.eintrag.abdruck });

    const planerExport = await api("monatsabschluss", {
      methode: "POST",
      token: TOKEN.p1,
      rumpf: { aktion: "lohnexport", ...exportStand },
    });
    expect(planerExport.status).toBe(403);

    const lohnBestaetigt = await api("monatsabschluss", {
      methode: "POST",
      token: TOKEN.leitung,
      rumpf: { aktion: "lohnexport", ...exportStand },
    });
    expect(lohnBestaetigt.status, lohnBestaetigt.roh).toBe(200);
    expect(lohnBestaetigt.eintrag.lohnexport).toBeTruthy();

    /* Nach bestätigtem Lohnexport ist einfaches Wiederöffnen gesperrt (409 KORREKTUR_ERFORDERLICH). */
    const nachExportOeffnen = await api("monatsabschluss", {
      methode: "POST",
      token: TOKEN.leitung,
      rumpf: { aktion: "wiederoeffnen", monat: YM, grund: "Nachträgliches Öffnen nach Lohnlauf" },
    });
    expect(nachExportOeffnen.status).toBe(409);
    expect(nachExportOeffnen.code).toBe("KORREKTUR_ERFORDERLICH");
  });

  /* ========================================================================
     7. EXPORT- & BERICHTSPRÜFUNG AUF DEM EINGEFRORENEN MONATSSTAND
     ======================================================================== */
  it("7.1 Lohnausgabe (CSV, Gegenleseblatt & Dateiname): eingefrorene Stunden, Samstags-/Sonntags-/Nachtzuschläge und Prüfsumme", async () => {
    const m = (await bestandLesen(TOKEN.leitung)).bestand.mandanten[0];
    const stand = FL.lohnexportStand(m, YM);
    expect(stand.revision).toBe(1);

    const dateiname = FL.lohnausgabeDateiname(m, YM, "csv");
    expect(dateiname).toContain(`_${YM}_r1_${String(stand.abdruck).slice(0, 12)}.csv`);

    const csv = FL.datevCSV(m, YM);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const zeilen = csv.slice(1).split("\r\n");
    expect(zeilen[0]).toBe("Personalnummer;Nachname;Vorname;Lohnart;Bezeichnung;Stunden;Monat;Jahr");

    /* a1:
       - Mo 02.11. Früh 06:00–14:00 (30m) = 7,50 h
       - Di 03.11. Früh 06:00–14:30 (30m, nach Wiederöffnung korrigiert) = 8,00 h
       - Mi 04.11. Spät 14:00–22:30 (30m, Korrekturantrag genehmigt) = 8,00 h (davon 22:00–22:30 evtl. nach Nachtschwelle; Standard 23:00 → 0 Nacht)
       - Do 05.11. + Fr 06.11. bezahlter Urlaub (40 h / 5 = 2 × 8,00 h Gutschrift = 16,00 h)
       - Sa 07.11. Früh 06:00–14:00 (30m) = 7,50 h (+ Samstagszuschlag!)
       Gesamt Ist a1 = 7,5 + 8,0 + 8,0 + 16,0 + 7,5 = 47,00 h. */
    const pA1 = m.personen.find((p) => p.id === "a1");
    const pA2 = m.personen.find((p) => p.id === "a2");
    const pB1 = m.personen.find((p) => p.id === "b1");

    mitTagesdatum("2026-12-02", () => {
      expect(istStunden(m, pA1, YM).gesamt).toBe(47);
      /* a2: 02.11. 7,5 h + 03.11. 7,5 h + 04.11. Krank 8,0 h + 08.11. So 7,5 h = 30,5 h */
      expect(istStunden(m, pA2, YM).gesamt).toBe(30.5);
      /* b1: 02.11. 7,5 h + 03.11. 8,0 h = 15,5 h */
      expect(istStunden(m, pB1, YM).gesamt).toBe(15.5);
    });

    /* Samstagszuschlag (1430, 8,00 h Anwesenheit) für PN-A1 (07.11.) und Sonntagszuschlag (1410, 8,00 h) für PN-A2 (08.11.). */
    expect(zeilen.some((z) => z.startsWith("PN-A1;") && z.includes(";1430;Samstagszuschlag;8,00;11;2026"))).toBe(true);
    expect(zeilen.some((z) => z.startsWith("PN-A2;") && z.includes(";1410;Sonntagszuschlag steuerfrei;8,00;11;2026"))).toBe(true);

    const blatt = FL.lohnausgabeText(m, YM);
    expect(blatt).toContain(`Lohnausgabe Klinik Nord ${MK_NORD}`);
    expect(blatt).toContain("Abschluss: Revision 1");
    expect(blatt).toContain(stand.abdruck);
    expect(blatt).toContain("1410");
    expect(blatt).toContain("1430");
    expect(blatt).toContain("2 Lohnartensätze für 2 Personen.");

    /* Begleitdatei für ungeprüft aus Stempeln übernommene Tage (02.11., 07.11., 08.11. — die korrigierten 03./04.11. gelten als personengeprüft!). */
    const begleit = FL.lohnBegleitdatei(m, YM, dateiname, FL.datevSaetze(m, YM));
    expect(begleit).toBeTruthy();
    expect(begleit.anzahl).toBe(4);
    expect(begleit.inhalt).toContain("PN-A1");
    expect(begleit.inhalt).toContain("PN-A2");
    expect(begleit.inhalt).not.toContain("2026-11-03");
    expect(begleit.inhalt).not.toContain("2026-11-04");
  });

  it("7.2 Zeitnachweis, Arbeitszeitkonten & Jahresübersicht: Tagessummen = Engine-Summen, Kontobeginn & Rollensicht eingehalten", async () => {
    const rohBestand = (await bestandLesen(TOKEN.leitung)).bestand;
    const mLeitung = rohBestand.mandanten[0];
    const pA1 = mLeitung.personen.find((p) => p.id === "a1");

    mitTagesdatum("2026-12-02", () => {
      /* 1. Zeitnachweis Tag für Tag für a1 im abgeschlossenen November 2026 */
      const { zeilen } = ZN.zeitnachweisZeilen(mLeitung, pA1, YM);
      expect(zeilen.map((z) => z.datum)).toEqual([
        "2026-11-02",
        "2026-11-03",
        "2026-11-04",
        "2026-11-05",
        "2026-11-06",
        "2026-11-07",
      ]);
      const summeZaehlt = Math.round(zeilen.reduce((acc, z) => acc + (z.zaehlt || 0), 0) * 100) / 100;
      expect(summeZaehlt).toBe(47);
      expect(summeZaehlt).toBe(Math.round(istStunden(mLeitung, pA1, YM).gesamt * 100) / 100);

      const urlaubZeile = zeilen.find((z) => z.datum === "2026-11-05");
      expect(urlaubZeile).toMatchObject({ art: "abwesenheit", bezeichnung: "Urlaub", zaehlt: 8, status: "Gutschrift" });

      const nachweisCsv = ZN.zeitnachweisCSV(pA1, zeilen);
      expect(nachweisCsv.startsWith("\uFEFF")).toBe(true);
      expect(nachweisCsv.slice(1).split("\r\n")[0]).toBe(ZN.NACHWEIS_KOPF.join(";"));

      /* Ausgabeaktion der Oberfläche: Mitarbeitende a1 darf nur eigenen Nachweis exportieren, fremden (a2) nicht. */
      const mMaSicht = bestandFuerRolle(rohBestand, { rolle: "mitarbeiter", person: "a1", betrieb: 0 }).mandanten[0];
      const meldungen = [];
      geladeneDateien.length = 0;
      const aktMa = aktionenAusgaben({
        sitz: { rolle: "kunde", mandant: mMaSicht, person: mMaSicht.personen.find((p) => p.id === "a1"), zugangRolle: "mitarbeiter" },
        ref: { current: { mandanten: [mMaSicht], session: { mandantId: mMaSicht.id, personId: "a1" } } },
        melde: (t) => meldungen.push(t),
        setAusgabe: () => {},
        ym: YM,
      });
      aktMa.exportZeitnachweis("a2", YM);
      expect(geladeneDateien).toHaveLength(0);
      aktMa.exportZeitnachweis("a1", YM);
      expect(geladeneDateien).toHaveLength(1);
      expect(geladeneDateien[0].name).toContain("2026-11.csv");

      /* 2. Kontoverlauf & Zeitkonten-Übersicht: Oktober liegt vor Kontobeginn (2026-11-01) → leer mit Hinweis */
      const verlauf = ZK.kontoVerlaufZeilen(mLeitung, pA1, YM, 2);
      expect(verlauf.map((z) => z.ym)).toEqual(["2026-10", "2026-11"]);
      expect(verlauf[0].konto).toBeNull();
      expect(verlauf[0].hinweis).toContain("vor Kontobeginn");
      expect(verlauf[1].ist).toBe(47);
      expect(verlauf[1].soll).toBe(ZK.rund2(sollStunden(mLeitung, pA1, YM)));
      expect(verlauf[1].konto).toBe(ZK.rund1(stundenkonto(mLeitung, pA1, YM)));

      /* Schichtverantwortung s1 (Station 1) sieht in den Zeitkonten nur e1 (inkl. dort zugeordneter Erstleitung), nicht Station 2 (b1). */
      const mSvSicht = bestandFuerRolle(rohBestand, { rolle: "subplaner", person: "s1", betrieb: 0 }).mandanten[0];
      const sitzSv = { rolle: "kunde", mandant: mSvSicht, person: mSvSicht.personen.find((p) => p.id === "s1"), zugangRolle: "subplaner" };
      const kontenSv = ZK.zeitkontenZeilen(sitzSv, mSvSicht, YM);
      expect(kontenSv.map((z) => z.id).sort()).toEqual(["a1", "a2", leitungPersonId, "s1"].sort());
      expect(kontenSv.some((z) => z.id === "b1")).toBe(false);

      const kontenCsv = ZK.zeitkontenCSV(kontenSv, YM, 40);
      expect(kontenCsv.startsWith("\uFEFF")).toBe(true);
      expect(kontenCsv).not.toContain("PN-B1");

      /* 3. Jahresübersicht 2026 (Urlaub + Stundenkonto) je Einheit durch die Leitung */
      const sitzLeitung = {
        rolle: "kunde",
        mandant: mLeitung,
        person: mLeitung.personen.find((p) => p.id === leitungPersonId),
        zugangRolle: "leitung",
      };
      const jahrZeilenE1 = JU.jahresuebersichtZeilen(sitzLeitung, mLeitung, 2026, "e1");
      const jahrA1 = jahrZeilenE1.find((z) => z.id === "a1");
      expect(jahrA1).toMatchObject({ anspruch: 30, genommen: 2, rest: 28 });
      const jahrZeilenE2 = JU.jahresuebersichtZeilen(sitzLeitung, mLeitung, 2026, "e2");
      expect(jahrZeilenE2.map((z) => z.id)).toEqual(["b1"]);
      expect(JU.jahresuebersichtZeilen(sitzSv, mSvSicht, 2026, "e2")).toEqual([]);
      const jahrCsv = JU.jahresuebersichtCSV(jahrZeilenE1, 2026, 40);
      expect(jahrCsv.startsWith("\uFEFF")).toBe(true);
      expect(jahrCsv.slice(1).split("\r\n")[0]).toBe(JU.JAHR_KOPF.join(";"));
    });
  });

  it("7.3 Server-Berichts- & Export-Endpunkte: GET /api/auskunft, GET /api/vollausgabe, GET /api/br-auswertung & Mandantentrennung", async () => {
    /* Frische Anmeldung der Leitung (< 20 min) für GET /api/vollausgabe. */
    uhrSetzen(berlinZeitpunkt("2026-12-02", "10:00"));
    await alleNeuAnmelden(["leitung", "p1", "a1", "r1", "leitungSued"]);

    /* 1. DSGVO-/Zeit-Selbstauskunft (GET /api/auskunft): a1 für sich selbst erlaubt, für a2 verboten (403); Leitung darf ?person=a1 */
    const auskunftSelbst = await api("auskunft", { methode: "GET", token: TOKEN.a1 });
    expect(auskunftSelbst.status, auskunftSelbst.roh).toBe(200);
    expect(auskunftSelbst.headers.get("content-disposition")).toContain("attachment; filename=\"auskunft-a1-");
    expect(JSON.stringify(auskunftSelbst)).toContain(`${MK_NORD}-A1`);
    expect(JSON.stringify(auskunftSelbst)).not.toContain(`${MK_NORD}-A2`);
    expect(JSON.stringify(auskunftSelbst)).not.toContain(MK_SUED);

    const auskunftFremd = await api("auskunft?person=a2", { methode: "GET", token: TOKEN.a1 });
    expect(auskunftFremd.status).toBe(403);

    const auskunftLeitung = await api("auskunft?person=a1", { methode: "GET", token: TOKEN.leitung });
    expect(auskunftLeitung.status, auskunftLeitung.roh).toBe(200);

    /* 2. Vollausgabe (GET /api/vollausgabe): nur frische Leitung (200), andere Rollen 403, keine Daten aus Süd */
    for (const wer of ["p1", "a1", "r1"]) {
      const verboten = await api("vollausgabe", { methode: "GET", token: TOKEN[wer] });
      expect(verboten.status, wer).toBe(403);
    }

    const { qs: vaQs } = await vollausgabeFreigabeEinrichten(laden(), { raum: RAUM_NORD, mandantId: RAUM_NORD });
    const voll = await api(`vollausgabe?${vaQs}`, { methode: "GET", token: TOKEN.leitung });
    expect(voll.status, voll.roh).toBe(200);
    expect(voll.centric).toBe("vollausgabe");
    expect(voll.fassung).toBe(2);
    expect(voll.mandantId).toBe(RAUM_NORD);
    expect(voll.bestand.mandanten).toHaveLength(1);
    expect(voll.bestand.mandanten[0].monatsabschluss[YM]).toMatchObject({ abgeschlossen: true, revision: 1 });
    expect(voll.bestand.mandanten[0].monatsabschluss[YM].lohnexport).toBeTruthy();
    expect(voll.roh).not.toContain(MK_SUED);

    /* 3. Betriebsrats-Auswertung (GET /api/br-auswertung): nur Betriebsrat r1 berechtigt, Leitung & Beschäftigte 403 */
    for (const wer of ["leitung", "a1"]) {
      const brVerboten = await api("br-auswertung", { methode: "GET", token: TOKEN[wer] });
      expect(brVerboten.status, wer).toBe(403);
    }
    let br = await api("br-auswertung", { methode: "GET", token: TOKEN.r1 });
    if (br.status === 202) {
      for (let i = 0; i < 20 && br.status === 202; i += 1) {
        await new Promise((r) => setTimeout(r, 50));
        br = await api("br-auswertung", { methode: "GET", token: TOKEN.r1 });
      }
    }
    expect([200, 202]).toContain(br.status);
    if (br.status === 200) {
      expect(br.daten.status).toBe("fertig");
      expect(br.auswertung).toBeTruthy();
    }
    expect(br.roh).not.toContain(MK_SUED);

    /* 4. Gegenprobe Süd-Mandant: völlig unberührt vom gesamten Nord-Geschäftszyklus */
    const suedStand = await bestandLesen(TOKEN.leitungSued);
    expect(suedStand.status).toBe(200);
    expect(suedStand.bestand.mandanten.map((m) => m.id)).toEqual([RAUM_SUED]);
    expect(suedStand.roh).not.toContain(MK_NORD);
  });
});
