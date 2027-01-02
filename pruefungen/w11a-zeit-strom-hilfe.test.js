/* ==========================================================================
   W11-A — Verhaltensprüfungen für:
     1. zeitmodell-2 (`CENTRIC_ZEITMODELL=2` & `CENTRIC_ZEIT_PLAUSIBILITAET=true`)
        inkl. R-S2-Rückfall, TOCTOU unter Raumsperre, Bündel, Rechte/Sicht, UI
     2. bestand-strom (`CENTRIC_BESTAND_STROM=true`)
        inkl. großer Bestand am Antwortpuffer vorbei, echter HTTP-Strom,
        Fehler-/Abbruchbehandlung, Mandanten-/Rollentrennung
     3. hilfe (`Handbuch` & `Ablauf`, ohne `CENTRIC_HILFE_ASSISTENT=an`)
        inkl. Suche in `pruefen`, Fortschritt ≤ 100 %, Tastatur/ARIA,
        Server-Persistenz von `personen[].handbuch` je Rolle
     4. erstleitung-streng (lesender Check von `werkzeug/erkennung-gestrandete-betriebe.mjs`
        gegen einen rein synthetischen Testbestand)

   Keine echten Kundendaten, feste Uhr (Date), Wegwerfablage, Ephemer-Port.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, mkdir, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import http from "node:http";
import { Readable } from "node:stream";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fileURLToPath } from "node:url";

const sperrHaken = vi.hoisted(() => ({ vor: null }));
vi.mock("../server/lib/raumsperre.mjs", async (original) => {
  const orig = await original();
  return {
    ...orig,
    unterRaumsperre: async (raum, fn) => orig.unterRaumsperre(raum, async () => {
      if (typeof sperrHaken.vor === "function") {
        const cb = sperrHaken.vor;
        sperrHaken.vor = null;
        await cb(raum);
      }
      return fn();
    }),
  };
});

vi.setConfig({ testTimeout: 120000, hookTimeout: 120000 });

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";
const MIN = 60_000;
const ID = (n) => `${String(n).padStart(8, "0")}-0000-4000-8000-${String(n).padStart(12, "0")}`;

const ENV_SCHLUESSEL = ["CENTRIC_ZEITMODELL", "CENTRIC_ZEIT_PLAUSIBILITAET", "CENTRIC_BESTAND_STROM", "CENTRIC_HILFE_ASSISTENT", "CENTRIC_ERSTLEITUNG_STRENG", "TZ"];
let envSicherung = {};
const envMerken = () => {
  envSicherung = Object.fromEntries(ENV_SCHLUESSEL.map((k) => [k, process.env[k]]));
};
const envZurueck = () => {
  for (const k of ENV_SCHLUESSEL) {
    if (envSicherung[k] === undefined) delete process.env[k];
    else process.env[k] = envSicherung[k];
  }
};

let wurzel, laden, B, daten, sitzungAnlegen, ANTWORTPUFFER, offeneAntwortBytes, offeneRohBytes;
let nr = 0;

const kopf = (token, extra = {}) => {
  nr += 1;
  return {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.111.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
};

const anfrage = async (pfad, { methode = "GET", token, rumpf, extraKopf = {} } = {}) => {
  const hdrs = kopf(token, { ...(methode !== "GET" ? { "content-type": "application/json" } : {}), ...extraKopf });
  const a = await daten(new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: hdrs,
    ...(methode !== "GET" ? { body: JSON.stringify(rumpf ?? {}) } : {}),
  }), {});
  const strom = a.body instanceof ReadableStream;
  const roh = Buffer.from(await a.arrayBuffer());
  let json = {};
  try { json = JSON.parse(roh.toString("utf8")); } catch { /* leer */ }
  return { status: a.status, headers: a.headers, strom, roh, json };
};

const person = (id, rolle = "mitarbeiter", extra = {}) => ({
  id, vorname: `Vor${id}`, nachname: `Nach${id}`, rolle, bereich: "e1", status: "aktiv", austritt: null,
  personalnummer: `PN-${id}`, eintritt: "2020-01-01", wochenstunden: 38.5, urlaubsanspruch: 30, urlaubsuebertrag: 0,
  arbeitstageWoche: 5, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra,
});

const betrieb = (id, personen, extra = {}) => ({
  id, name: `Testbetrieb ${id}`, bundesland: "BY", status: "aktiv", pakete: [],
  einheiten: [{ id: "e1", name: "Bereich 1", versatz: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
  einstellungen: { ruhezeit: 11, sollWochenstunden: 38.5 },
  zyklus: { tage: [] },
  standorte: [{ id: "s1", name: "Hauptsitz", bundesland: "BY" }],
  personen, abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], freigaben: {}, ...extra,
});

const tok = async (raum, pId, rolle = "mitarbeiter", mandantId = "m1", betriebIdx = 0, einheit = "e1") =>
  (await sitzungAnlegen({ bestand: raum, name: `S-${pId}`, rolle, person: pId, betrieb: betriebIdx, mandantId, einheit }, 24 * 60 * 60 * 1000)).token;

beforeAll(async () => {
  envMerken();
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w11a-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-fuer-w11a-pruefung-0123456789";
  process.env.TZ = "Europe/Berlin";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  ({ ANTWORTPUFFER, offeneAntwortBytes, offeneRohBytes } = await import("../server/lib/antwortpuffer.mjs"));
  daten = (await import("../server/funktionen/daten.mjs")).default;
  vi.useFakeTimers({ toFake: ["Date"] });
});

beforeEach(() => {
  sperrHaken.vor = null;
  vi.setSystemTime(new Date("2026-11-05T05:00:00.000Z"));
  process.env.TZ = "Europe/Berlin";
});

afterEach(() => {
  sperrHaken.vor = null;
  envZurueck();
});

afterAll(async () => {
  vi.useRealTimers();
  envZurueck();
  if (wurzel) {
    await rm(wurzel, { recursive: true, force: true });
    await rm(`${wurzel}-zustand`, { recursive: true, force: true });
  }
});

/* --------------------------------------------------------------------------
   1. zeitmodell-2 & zeit-plausibilitaet
   -------------------------------------------------------------------------- */
describe("W11-A / zeitmodell-2 & zeit-plausibilitaet", () => {
  const raumAnlegen = async (raum) => {
    const b = betrieb("m1", [person("l1", "leitung"), person("b1", "betriebsrat"), person("p1"), person("p2"), person("p3")], {
      abweichungen: { "p1|2026-11-05": "F", "p2|2026-11-05": "F", "p3|2026-11-05": "F" },
    });
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [b] }, { durch: "W11-A" });
  };

  it("GET /api/bestand meldet zeitPlausibilitaet nur bei exakt 2 + true und nicht für betreiber", async () => {
    const raum = "w11a-zm-flag";
    await raumAnlegen(raum);
    const tMa = await tok(raum, "p1", "mitarbeiter");
    const tBt = (await sitzungAnlegen({ bestand: raum, name: "Betr", rolle: "betreiber", person: null, betrieb: 0, mandantId: "m1" }, 3600_000)).token;

    process.env.CENTRIC_ZEITMODELL = "2";
    process.env.CENTRIC_ZEIT_PLAUSIBILITAET = "true";
    expect((await anfrage("/api/bestand", { token: tMa })).json.zeitPlausibilitaet).toBe(true);
    expect((await anfrage("/api/bestand", { token: tBt })).json.zeitPlausibilitaet).toBeUndefined();

    for (const [zm, zp] of [["1", "true"], ["2", "TRUE"], ["2", "1"], [" 2", "true"], [undefined, "true"]]) {
      if (zm === undefined) delete process.env.CENTRIC_ZEITMODELL; else process.env.CENTRIC_ZEITMODELL = zm;
      process.env.CENTRIC_ZEIT_PLAUSIBILITAET = zp;
      expect((await anfrage("/api/bestand", { token: tMa })).json.zeitPlausibilitaet).toBeUndefined();
    }
  });

  it("Online-VERSATZ (ohne Marke), Offline-VOR_KONTAKT (mit Marke, unbestätigt), REIHENFOLGE und R-S2-Rückfall", async () => {
    const raum = "w11a-zm-stempel";
    await raumAnlegen(raum);
    const t1 = await tok(raum, "p1");
    const t2 = await tok(raum, "p2");
    const t3 = await tok(raum, "p3");

    /* Vortagsstempel für p3 erzeugt REIHENFOLGE bei Rückwärts-Uhr */
    const bestand0 = (await B.bestandLesen(laden(), raum)).bestand;
    bestand0.mandanten[0].einstempeln["p3|2026-11-04"] = {
      start: "06:00", startAm: "2026-11-04T05:00:00.000Z",
      ende: "14:00", endeAm: "2026-11-05T06:00:00.000Z",
    };
    await B.bestandSchreiben(laden(), raum, bestand0, { durch: "W11-A" });

    process.env.CENTRIC_ZEITMODELL = "2";
    process.env.CENTRIC_ZEIT_PLAUSIBILITAET = "true";
    vi.setSystemTime(new Date("2026-11-05T05:00:00.000Z"));

    /* p1: Online mit Gerätezeit 10 min hinter Server -> VERSATZ, keine Marke */
    const r1 = await anfrage("/api/stempeln", { methode: "POST", token: t1,
      rumpf: { art: "start", clientEventId: ID(101), erfasstAm: "2026-11-05T04:50:00.000Z", gesendetAm: "2026-11-05T04:50:00.000Z" } });
    expect(r1.status).toBe(200);

    /* p2: Offline, Ereignis vor letztem Kontakt -> VOR_KONTAKT + GERAETEZEIT_PRUEFEN */
    const r2 = await anfrage("/api/stempeln", { methode: "POST", token: t2,
      rumpf: { art: "start", offline: true, clientEventId: ID(102),
        erfasstAm: "2026-11-05T04:45:00.000Z", gesendetAm: "2026-11-05T04:59:59.000Z",
        letzterKontaktAm: "2026-11-05T04:52:00.000Z" } });
    expect(r2.status).toBe(200);

    /* p3: Online vor dem Vortags-endeAm -> REIHENFOLGE + GERAETEZEIT_PRUEFEN */
    const r3 = await anfrage("/api/stempeln", { methode: "POST", token: t3, rumpf: { art: "start", clientEventId: ID(103) } });
    expect(r3.status).toBe(200);

    /* R-S2: Schalter CENTRIC_ZEITMODELL ausschalten -> Ende von p1/p2/p3 folgt trotzdem Modell 2 (frische Sitzungen nach 8 h Ruhe) */
    delete process.env.CENTRIC_ZEITMODELL;
    vi.setSystemTime(new Date("2026-11-05T13:00:00.000Z"));
    expect((await anfrage("/api/stempeln", { methode: "POST", token: await tok(raum, "p1"), rumpf: { art: "ende", clientEventId: ID(111), pause: 30 } })).status).toBe(200);
    expect((await anfrage("/api/stempeln", { methode: "POST", token: await tok(raum, "p2"), rumpf: { art: "ende", clientEventId: ID(112), pause: 30 } })).status).toBe(200);
    expect((await anfrage("/api/stempeln", { methode: "POST", token: await tok(raum, "p3"), rumpf: { art: "ende", clientEventId: ID(113), pause: 30 } })).status).toBe(200);

    const m = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    const e1 = m.einstempeln["p1|2026-11-05"];
    expect(e1.zeitmodell).toBe(2);
    expect(e1.zeitStart.plaus).toEqual({ gruende: ["VERSATZ"], deltaMs: 10 * MIN });
    expect(e1.markierungen || []).not.toContain("GERAETEZEIT_PRUEFEN");
    expect(e1.endeKalendertag).toBe("2026-11-05");
    expect(e1.zeitEnde.quelle).toBe("eingang");
    expect(m.erfassung["p1|2026-11-05"].bestaetigt).toBe(true);

    const e2 = m.einstempeln["p2|2026-11-05"];
    /* 04:45 vs. 05:00 = exakt 15 min (OFFLINE_SOFORT_MS) → SPAET und VOR_KONTAKT (erster Grund bestimmt deltaMs) */
    expect(e2.zeitStart.plaus).toEqual({ gruende: ["SPAET", "VOR_KONTAKT"], deltaMs: 15 * MIN });
    expect(e2.markierungen).toContain("GERAETEZEIT_PRUEFEN");
    expect(e2.endeKalendertag).toBe("2026-11-05");
    expect(m.erfassung["p2|2026-11-05"].bestaetigt).toBe(false);
    expect(m.erfassung["p2|2026-11-05"].grund).toMatch(/^OFFLINE_PRUEFEN/);

    const e3 = m.einstempeln["p3|2026-11-05"];
    expect(e3.zeitStart.plaus).toEqual({ gruende: ["REIHENFOLGE"], deltaMs: -60 * MIN });
    expect(e3.markierungen).toContain("GERAETEZEIT_PRUEFEN");
    expect(m.erfassung["p3|2026-11-05"].bestaetigt).toBe(false);

    /* Datenschutz: Betriebsrat und fremde Beschäftigte sehen kein plaus (frische Sitzung für p1 nach 8 h) */
    const brAntw = await anfrage("/api/bestand", { token: await tok(raum, "b1", "betriebsrat") });
    expect(brAntw.status).toBe(200);
    expect(JSON.stringify(brAntw.json.bestand)).not.toMatch(/VOR_KONTAKT|REIHENFOLGE|GERAETEZEIT_PRUEFEN/);
    const p1Antw = await anfrage("/api/bestand", { token: await tok(raum, "p1") });
    expect(p1Antw.status).toBe(200);
    const p1Sicht = JSON.stringify(p1Antw.json.bestand);
    expect(p1Sicht).toContain("VERSATZ");
    expect(p1Sicht).not.toContain("VOR_KONTAKT");
  });

  it("TOCTOU unter Raumsperre: konkurrierende Änderung vor Sperreintritt wird frisch geprüft (409 statt Überschreiben)", async () => {
    const raum = "w11a-zm-toctou";
    await raumAnlegen(raum);
    process.env.CENTRIC_ZEITMODELL = "2";
    process.env.CENTRIC_ZEIT_PLAUSIBILITAET = "true";
    const t1 = await tok(raum, "p1");
    const t2 = await tok(raum, "p2");

    /* Fall A: zwischen Anfrageeingang und Raumsperre entsteht bereits ein Start für p1 */
    sperrHaken.vor = async (r) => {
      const alt = await B.bestandLesen(laden(), r);
      alt.bestand.mandanten[0].einstempeln["p1|2026-11-05"] = {
        start: "05:55", startAm: "2026-11-05T04:55:00.000Z", zeitmodell: 2, zeitzone: "Europe/Berlin",
        zeitzonenVersion: 1, startKalendertag: "2026-11-05", zeitStart: { quelle: "eingang", eingegangenAm: "2026-11-05T04:55:00.000Z" },
      };
      await B.bestandSchreiben(laden(), r, alt.bestand, { erwarteterStand: alt.stand, durch: "Konkurrent" });
    };
    const rA = await anfrage("/api/stempeln", { methode: "POST", token: t1, rumpf: { art: "start", clientEventId: ID(201) } });
    expect(rA.status).toBe(409);
    expect(rA.json.code).toBe("STEMPEL_SCHON_EINGESTEMPELT");

    /* Fall B: vor dem Ausstempeln von p2 wird ein unbekanntes Zeitmodell mit vollständiger Signatur geschrieben -> 409 ZEITMODELL_UNBEKANNT */
    sperrHaken.vor = async (r) => {
      const alt = await B.bestandLesen(laden(), r);
      alt.bestand.mandanten[0].einstempeln["p2|2026-11-05"] = {
        start: "05:50", startAm: "2026-11-05T04:50:00.000Z", zeitmodell: 99, zeitzone: "Europe/Berlin",
        zeitzonenVersion: 1, startKalendertag: "2026-11-05", zeitStart: { quelle: "eingang", eingegangenAm: "2026-11-05T04:50:00.000Z" },
      };
      await B.bestandSchreiben(laden(), r, alt.bestand, { erwarteterStand: alt.stand, durch: "Fremdbild" });
    };
    const rB = await anfrage("/api/stempeln", { methode: "POST", token: t2, rumpf: { art: "ende", clientEventId: ID(202) } });
    expect(rB.status).toBe(409);
    expect(rB.json.code).toBe("ZEITMODELL_UNBEKANNT");
    expect((await B.bestandLesen(laden(), raum)).bestand.mandanten[0].einstempeln["p2|2026-11-05"].zeitmodell).toBe(99);
  });

  it("UI-Hinweise: StempelPuffer & StempelBefunde zeigen Plausibilität nur bei Meldung + Recht und neutraler Wortwahl", async () => {
    const ZH = await import("../src/lib/zeit-hinweise.js");
    const { StempelPuffer } = await import("../src/ansichten/stempelpuffer.jsx");
    const { StempelBefunde } = await import("../src/ansichten/korrekturen.jsx");
    const { PLAUS_TEXT_LEITUNG } = await import("../server/lib/zeitplausibilitaet.mjs");

    const zeilen = ZH.plausZeilen({
      zeitStart: { plaus: { gruende: ["VOR_KONTAKT", "UNBEKANNT"], deltaMs: -5 * MIN } },
      abschnitt2: { zeitEnde: { plaus: { gruende: ["UHRSPRUNG"], deltaMs: -120_000 } } },
    });
    expect(zeilen.map((z) => z.phase)).toEqual(["Beginn", "Ende (2. Abschnitt)"]);
    expect(zeilen[0].text).toContain("VOR_KONTAKT");
    expect(zeilen[0].text).not.toContain("UNBEKANNT");

    ZH.zeitHinweiseZuruecksetzen();
    expect(renderToStaticMarkup(h(StempelPuffer, { akt: {} }))).toBe("");
    ZH.zeitPlausibilitaetSetzen(true);
    expect(renderToStaticMarkup(h(StempelPuffer, { akt: {} }))).toContain(ZH.PLAUS_INFO_TITEL);

    const m = betrieb("m1", [person("l1", "leitung"), person("p1")], {
      einstempeln: { "p1|2026-11-05": { start: "06:00", ende: "14:00", zeitmodell: 2,
        zeitStart: { quelle: "eingang", eingegangenAm: "2026-11-05T05:00:00Z", plaus: { gruende: ["VOR_KONTAKT"], deltaMs: -5 * MIN } } } },
    });
    const htmlLeitung = renderToStaticMarkup(h(StempelBefunde, { sitz: { rolle: "kunde", mandant: m, person: m.personen[0] }, ym: "2026-11", akt: null }));
    expect(htmlLeitung).toContain(PLAUS_TEXT_LEITUNG);
    ZH.zeitPlausibilitaetSetzen(false);
    const htmlAus = renderToStaticMarkup(h(StempelBefunde, { sitz: { rolle: "kunde", mandant: m, person: m.personen[0] }, ym: "2026-11", akt: null }));
    expect(htmlAus).not.toContain(PLAUS_TEXT_LEITUNG);
    ZH.zeitHinweiseZuruecksetzen();
  });
});

/* --------------------------------------------------------------------------
   2. bestand-strom (`CENTRIC_BESTAND_STROM=true`)
   -------------------------------------------------------------------------- */
describe("W11-A / bestand-strom", () => {
  const raumGross = "w11a-strom-gross";
  beforeAll(async () => {
    const personen1 = Array.from({ length: 30 }, (_, i) => person(`a${i}`, i === 0 ? "leitung" : i === 1 ? "betriebsrat" : "mitarbeiter"));
    const personen2 = [person("b0", "leitung"), person("b1", "mitarbeiter")];
    /* Genug Notizen/Einträge, damit die Ablage > ANTWORTPUFFER.abBytes (1 MB) ist */
    const notizen = {};
    for (let i = 0; i < 1200; i++) notizen[`a0|2026-11-${String((i % 28) + 1).padStart(2, "0")}|${i}`] = [{ id: `n${i}`, text: "Synthetischer Eintrag für den Stromtest. ".repeat(25) }];
    const b1 = betrieb("m1", personen1, { notizen });
    const b2 = betrieb("m2", personen2);
    await B.bestandSchreiben(laden(), raumGross, { version: 9, mandanten: [b1, b2] }, { durch: "W11-A" });
  });

  it("Großer Bestand (>1 MB) streamt am Antwortpuffer vorbei und bleibt je Rolle/Mandant byte-gleich & getrennt", async () => {
    const faelle = [
      ["m1-leitung", await tok(raumGross, "a0", "leitung", "m1", 0, null)],
      ["m1-ma", await tok(raumGross, "a2", "mitarbeiter", "m1", 0, "e1")],
      ["m1-br", await tok(raumGross, "a1", "betriebsrat", "m1", 0, null)],
      ["m2-leitung", await tok(raumGross, "b0", "leitung", "m2", 1, null)],
    ];
    for (const [label, token] of faelle) {
      delete process.env.CENTRIC_BESTAND_STROM;
      const alt = await anfrage("/api/bestand", { token });
      expect(alt.status, label).toBe(200);
      if (label === "m1-leitung") expect(alt.roh.byteLength).toBeGreaterThan(ANTWORTPUFFER.abBytes);

      process.env.CENTRIC_BESTAND_STROM = "true";
      const vorAntwort = offeneAntwortBytes();
      const vorRoh = offeneRohBytes();
      const neu = await anfrage("/api/bestand", { token });
      expect(neu.status, label).toBe(200);
      expect(neu.strom, label).toBe(true);
      expect(neu.headers.get("content-length"), label).toBeNull();
      expect(offeneAntwortBytes(), label).toBe(vorAntwort);
      expect(offeneRohBytes(), label).toBe(vorRoh);
      expect(neu.roh.equals(alt.roh), `${label} byte-gleich`).toBe(true);

      const ids = (neu.json.bestand?.mandanten || []).map((x) => x.id);
      if (label.startsWith("m1")) expect(ids, label).toEqual(["m1"]);
      else expect(ids, label).toEqual(["m2"]);
    }

    /* Schalter nur bei exakt "true" (Node-Response.body ist auch bei JSON.stringify ein ReadableStream; daher Prüfung über bestandStromAn) */
    const { bestandStromAn } = await import("../server/lib/schalter.mjs");
    for (const falsch of [undefined, "", "1", "TRUE", "yes", " true"]) {
      if (falsch === undefined) delete process.env.CENTRIC_BESTAND_STROM; else process.env.CENTRIC_BESTAND_STROM = falsch;
      expect(bestandStromAn(), String(falsch)).toBe(false);
    }
    process.env.CENTRIC_BESTAND_STROM = "true";
    expect(bestandStromAn()).toBe(true);
  });

  it("Echter HTTP-Strom: chunked ohne content-length, Abbruch bei Lesefehler zerstört Antwort, Client-Abbruch stoppt Erzeuger", async () => {
    const { jsonStrom } = await import("../server/lib/nachgeben.mjs");
    const { mitSendefristSenden } = await import("../server/lib/sendefrist.mjs");
    let erzeugtBeiAbbruch = 0;
    let modus = "ok";
    const srv = http.createServer(async (req, res) => {
      try {
        if (modus === "ok") {
          const strom = jsonStrom({ hallo: "welt", liste: Array.from({ length: 500 }, (_, i) => i) }, { stueckZeichen: 256 });
          res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
          await mitSendefristSenden(Readable.fromWeb(strom), res);
        } else if (modus === "fehler") {
          const kaputt = { a: "x".repeat(2000), get b() { throw new Error("Lesefehler"); } };
          res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
          await mitSendefristSenden(Readable.fromWeb(jsonStrom(kaputt, { stueckZeichen: 256 })), res);
        } else {
          erzeugtBeiAbbruch = 0;
          const gross = { l: Array.from({ length: 10000 }, (_, i) => ({ get x() { erzeugtBeiAbbruch += 1; return `eintrag-${i}-`.repeat(20); } })) };
          res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
          await mitSendefristSenden(Readable.fromWeb(jsonStrom(gross, { stueckZeichen: 256 })), res);
        }
      } catch {
        if (!res.headersSent) res.writeHead(500).end();
        else res.destroy();
      }
    });
    await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
    const port = srv.address().port;
    const holen = (opts) => new Promise((ok, nein) => {
      const req = http.request({ host: "127.0.0.1", port, path: "/strom", method: "GET" }, (res) => {
        const teile = [];
        if (opts && opts.nachErstemAbbruch) {
          res.once("data", () => { req.destroy(); ok({ headers: res.headers, abgebrochen: true }); });
          return;
        }
        res.on("data", (c) => teile.push(c));
        res.on("end", () => ok({ status: res.statusCode, headers: res.headers, text: Buffer.concat(teile).toString("utf8") }));
        res.on("error", nein);
      });
      req.on("error", nein);
      req.end();
    });
    try {
      modus = "ok";
      const rOk = await holen();
      expect(rOk.status).toBe(200);
      expect(rOk.headers["content-length"]).toBeUndefined();
      expect(rOk.headers["transfer-encoding"]).toBe("chunked");
      expect(JSON.parse(rOk.text).hallo).toBe("welt");

      modus = "fehler";
      await expect(holen()).rejects.toThrow();

      /* Server lebt nach Stromfehler weiter */
      modus = "ok";
      const rNach = await holen();
      expect(JSON.parse(rNach.text).liste).toHaveLength(500);

      modus = "abbruch";
      const rAb = await holen({ nachErstemAbbruch: true });
      expect(rAb.abgebrochen).toBe(true);
      await new Promise((ok) => setTimeout(ok, 25));
      expect(erzeugtBeiAbbruch).toBeGreaterThan(0);
      expect(erzeugtBeiAbbruch).toBeLessThan(10000);
    } finally {
      srv.close();
    }
  });
});

/* --------------------------------------------------------------------------
   3. hilfe (Handbuch & Ablauf; ohne CENTRIC_HILFE_ASSISTENT=an)
   -------------------------------------------------------------------------- */
describe("W11-A / hilfe: Handbuch & Ablauf", () => {
  it("CENTRIC_HILFE_ASSISTENT Vorgabe suche (§ 6.7) und explizites aus; Handbuch-Suche, Fortschritt, ARIA & Listenmodus-Quelltext", async () => {
    const { hilfeModus } = await import("../server/lib/schalter.mjs");
    const envVorher = process.env.CENTRIC_HILFE_ASSISTENT;
    try {
      delete process.env.CENTRIC_HILFE_ASSISTENT;
      expect(hilfeModus()).toBe("suche");
      process.env.CENTRIC_HILFE_ASSISTENT = "aus";
      expect(hilfeModus()).toBe("aus");
    } finally {
      if (envVorher === undefined) delete process.env.CENTRIC_HILFE_ASSISTENT;
      else process.env.CENTRIC_HILFE_ASSISTENT = envVorher;
    }

    const { HANDBUCH } = await import("../src/handbuch-inhalt.js");
    const { handbuchAbschnitte } = await import("../src/lib/handbuch.js");
    const m = betrieb("m1", [person("l1", "leitung")]);
    const sichtbar = handbuchAbschnitte(HANDBUCH, m);
    expect(sichtbar.length).toBeGreaterThan(10);

    /* Begriff „Bundeslandes“ steht nur in a.pruefen (betrieb:Standorte anlegen) */
    const q = await readFile(path.join(WURZEL, "src/ansichten/handbuch.jsx"), "utf8");
    expect(q).toContain("${a.pruefen || \"\"}");
    expect(q).toContain("const erledigtSichtbar = kapitel.reduce(");
    expect(q).toContain("aria-pressed={ok}");
    expect(q).toContain('aria-label={`${ok ? "Als ungelesen markieren" : "Als erledigt markieren"}: ${a.titel}`}');
    expect(q).toContain("const an = k && x.id === k.id;");
    expect(q).toContain('<button type="button" key={x.id} aria-current={an ? "true" : undefined}');
    expect(q).toContain("key={`${a.kapitelId}:${a.titel}`}");

    /* Suche über das korrigierte Suchfeld findet „Bundeslandes“ */
    const treffer = sichtbar.filter((a) =>
      `${a.titel} ${a.text} ${(a.schritte || []).join(" ")} ${a.pruefen || ""} ${a.merke || ""} ${a.kapitel}`.toLowerCase().includes("bundeslandes"));
    expect(treffer.map((a) => a.titel)).toContain("Standorte anlegen");

    /* Veraltete Haken aus deaktivierten Modulen dürfen den Fortschritt nicht über 100 % treiben */
    const { handbuchKapitel } = await import("../src/lib/handbuch.js");
    const kap = handbuchKapitel(HANDBUCH, m);
    const gelesen = [...kap.flatMap((k) => k.abschnitte.map((a) => `${k.id}:${a.titel}`)), "pflege:Fachkraftquote", "sicherheit:Außenposten"];
    const erledigtSichtbar = kap.reduce((a, x) => a + x.abschnitte.filter((ab) => gelesen.includes(`${x.id}:${ab.titel}`)).length, 0);
    const gesamt = kap.reduce((a, x) => a + x.abschnitte.length, 0);
    expect(gelesen.length).toBeGreaterThan(gesamt);
    expect(Math.round((erledigtSichtbar / Math.max(1, gesamt)) * 100)).toBe(100);
  });

  it("Handbuch-Haken werden je Rolle serverseitig nur an der eigenen Person persistiert (mitarbeiter, betriebsrat)", async () => {
    const raum = "w11a-handbuch-persist";
    const b = betrieb("m1", [person("l1", "leitung"), person("p1", "mitarbeiter"), person("b1", "betriebsrat")]);
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [b] }, { durch: "W11-A" });

    for (const [id, rolle] of [["p1", "mitarbeiter"], ["b1", "betriebsrat"]]) {
      const t = await tok(raum, id, rolle);
      const get1 = await anfrage("/api/bestand", { token: t });
      expect(get1.status).toBe(200);
      const kopie = structuredClone(get1.json.bestand);
      const eigene = kopie.mandanten[0].personen.find((p) => p.id === id);
      eigene.handbuch = ["start:Was du brauchst"];
      const put = await anfrage("/api/bestand", {
        methode: "PUT", token: t, rumpf: { bestand: kopie, etag: get1.json.etag },
      });
      expect(put.status, rolle).toBe(200);
      const nach = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0].personen.find((p) => p.id === id);
      expect(nach.handbuch, rolle).toEqual(["start:Was du brauchst"]);
    }

    /* Fremder Handbuch-Eintrag durch Beschäftigte darf nicht übernommen werden */
    const tMa = await tok(raum, "p1", "mitarbeiter");
    const get2 = await anfrage("/api/bestand", { token: tMa });
    const manip = structuredClone(get2.json.bestand);
    const fremd = manip.mandanten[0].personen.find((p) => p.id === "l1");
    if (fremd) fremd.handbuch = ["manipulation:x"];
    else manip.mandanten[0].personen.push({ id: "l1", handbuch: ["manipulation:x"] });
    await anfrage("/api/bestand", { methode: "PUT", token: tMa, rumpf: { bestand: manip, etag: get2.json.etag } });
    const l1 = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0].personen.find((p) => p.id === "l1");
    expect(l1.handbuch).toBeUndefined();
  });

  it("Ablauf: Tastaturzugänglichkeit (role=button, tabIndex=0, aria-expanded) und Rollen-Zuordnung", async () => {
    const { Ablaufdiagramm, meineStation, ABLAUF } = await import("../src/ansichten/ablauf.jsx");
    const { HilfeWege } = await import("../src/komponenten/uebersichten-3.jsx");
    const m = betrieb("m1", [person("l1", "leitung"), person("p1", "mitarbeiter"), person("b1", "betriebsrat")]);
    const html = renderToStaticMarkup(h(Ablaufdiagramm, { sitz: { rolle: "kunde", mandant: m, person: m.personen[0] }, gehZu: () => {} }));
    expect(html.match(/role="button"/g)).toHaveLength(ABLAUF.length);
    expect(html.match(/tabindex="0"/g)).toHaveLength(ABLAUF.length);
    expect(html.match(/aria-expanded="false"/g)).toHaveLength(ABLAUF.length);
    expect(meineStation({ rolle: "kunde", mandant: m, person: m.personen[0] }, ABLAUF[0])).toBe(true);
    expect(meineStation({ rolle: "kunde", mandant: m, person: m.personen[1] }, ABLAUF[0])).toBe(false);
    expect(meineStation({ rolle: "kunde", mandant: m, person: m.personen[1] }, ABLAUF[5])).toBe(true);

    const hw = renderToStaticMarkup(h(HilfeWege, { gehZu: () => {} }));
    for (const ziel of ["Handbuch", "Ablauf", "Rechtliches"]) expect(hw).toContain(ziel);
  });
});

/* --------------------------------------------------------------------------
   4. erstleitung-streng (lesender Diagnosecheck auf synthetischem Bestand)
   -------------------------------------------------------------------------- */
describe("W11-A / erstleitung-streng Diagnosewerkzeug", () => {
  it("Schalter nur bei exakt 'true'; Erkennungsskript klassifiziert synthetischen Bestand nur lesend", async () => {
    const { erstleitungStrengAn } = await import("../server/lib/erstleitung.mjs");
    for (const [w, soll] of [[undefined, false], ["", false], ["1", false], ["TRUE", false], ["true", true]]) {
      if (w === undefined) delete process.env.CENTRIC_ERSTLEITUNG_STRENG; else process.env.CENTRIC_ERSTLEITUNG_STRENG = w;
      expect(erstleitungStrengAn(), String(w)).toBe(soll);
    }
    delete process.env.CENTRIC_ERSTLEITUNG_STRENG;

    const dir = await mkdtemp(path.join(tmpdir(), "centric-w11a-erg-"));
    try {
      const kopie = path.join(dir, "daten-kopie");
      await mkdir(kopie, { recursive: true });
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { ablageSchluessel } = await import("../server/lib/codes.mjs");
      const { kontoSchreiben } = await import("../server/lib/konten.mjs");
      const { erstleitungRegimeVermerken } = await import("../server/lib/erstleitung.mjs");

      const vorherDaten = process.env.CENTRIC_DATEN;
      process.env.CENTRIC_DATEN = kopie;
      const store = getStore({ name: "centric", consistency: "strong" });
      await B.bestandSchreiben(store, "synth-alt-raum", { version: 9, mandanten: [betrieb("synth-m-alt", [person("p1", "leitung")])] }, { durch: "Test" });
      await kontoSchreiben(store, ablageSchluessel("SYNTHW11AALT0001"), { bestand: "synth-alt-raum", betrieb: 0, mandantId: "synth-m-alt", rolle: "leitung", person: null, name: "AltLtg", angelegt: "2026-03-05T08:00:00.000Z" });
      await erstleitungRegimeVermerken(store, "synth-neu-raum", "synth-m-neu", { durch: "Test" });
      await B.bestandSchreiben(store, "synth-neu-raum", { version: 9, mandanten: [betrieb("synth-m-neu", [person("p2", "leitung")])] }, { durch: "Test" });
      await kontoSchreiben(store, ablageSchluessel("SYNTHW11ANEU0002"), { bestand: "synth-neu-raum", betrieb: 0, mandantId: "synth-m-neu", rolle: "leitung", person: "p2", name: "NeuLtg", angelegt: "2026-12-01T08:00:00.000Z" });
      process.env.CENTRIC_DATEN = vorherDaten;

      const hashOrdner = async (ordner) => {
        const out = {};
        const lauf = async (d, rel) => {
          for (const e of (await readdir(d, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
            const p = path.join(d, e.name), r = rel ? `${rel}/${e.name}` : e.name;
            if (e.isDirectory()) await lauf(p, r);
            else out[r] = createHash("sha256").update(await readFile(p)).digest("hex");
          }
        };
        await lauf(ordner, "");
        return out;
      };
      const vor = await hashOrdner(kopie);
      const env = { ...process.env };
      delete env.CENTRIC_DATEN;
      const r = spawnSync(process.execPath, [path.join(WURZEL, "werkzeug", "erkennung-gestrandete-betriebe.mjs"),
        "--daten", kopie, "--kopie", "--json", "--stichtag", "2026-12-18"], { env, encoding: "utf8" });
      expect(r.status).toBe(2);
      const nach = await hashOrdner(kopie);
      expect(nach).toEqual(vor);
      const erg = JSON.parse(r.stdout);
      expect(erg.summen.M2).toBe(1);
      expect(erg.summen.M5).toBe(1);
      expect(erg.schalter.betriebeAusgesperrt).toBe(1);
      expect(erg.schalter.leitungscodesOhnePerson).toBe(1);
      expect(erg.schalter.betriebeBereitsStreng).toBe(1);
      expect(erg.schalter.einschaltbar).toBe(false);
      for (const geheim of ["synth-alt-raum", "synth-m-alt", "SYNTHW11AALT0001", "Vorname", "Nachp1"]) {
        expect(r.stdout).not.toContain(geheim);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
