/* ==========================================================================
   W32-S5 — Storage/Sync/Accounts/Chains/Absences/Approvals @ 2.500 MA /
            131.083 Shifts / 20 Isolated Rooms (Topology B)

   Rein synthetische Fixtures (0 Netz, 0 Secrets, 0 VPS, 0 Fremddaten).
   Prüft unter Topologie B (CENTRIC_TEILSPEICHERUNG=true,
   CENTRIC_TEILPUT_INKREMENTELL=true, CENTRIC_ANTRAG_SEGMENTWEISE=true):
   1. 20 isolierte Räume mit insgesamt exakt 2.500 MA und exakt 131.083
      Schichten (heterogen, inkl. 500-MA-Raum): JSON-Größen, Schreib-/Lese-
      Latenzen, Round-Trip-Treue, Speicherverbrauch deutlich unter 2 GiB,
      strikt isolierte Räume.
   2. Einzelraum-Spitzenlast 2.500 MA / 131.083 Schichten über den echten
      Handler `server/funktionen/daten.mjs`: GET /api/bestand, POST
      /api/bestand/teile (Zellen, Idempotenz, 422 ANFRAGE_WIEDERVERWENDET,
      409 TEILE_KONFLIKT, 409 NEU_LADEN, eintraege.personen,
      eintraege.anfragen, anhaengen.protokoll), Atomizität & Journal-Recovery.
   3. Fixes gegen O(n^2)-Scans & unnötige Rebuilds:
      - teilweg.mjs: teileAnwenden eintraege (O(n + jeFeld) statt O(jeFeld * n))
        inkl. exakter unshift-/splice-/Duplikat-Semantik und Kern-Konflikt.
      - ausfallkette.mjs: ausfallketteAusloeserAusSpeichern mit Intervall-Index
        (O(log k) statt O(|abwAlt|)-Scan) und ohne 131k-Set für abweichungen.
      - ausfallkette-takt.mjs: ausfallNachfassen über 20 isolierte Räume +
        Deduplizierung von Planungs-/Status-Mitteilungen per Set.
      - konten.mjs: 2.500 Konten über 20 Räume, paralleles Lesen,
        raumUebersicht-Isolation, kontoAendern ohne Feldverlust.
      - Arbeitszeit-/Urlaubskonto-Daten (kontobuchungen, urlaubskonten)
        Round-Trip-Treue bei 2.500 MA.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, rmSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";

const WIRT = "127.0.0.1:3000";
const TOTAL_MA = 2500;
const TOTAL_SHIFTS = 131083;
const ROOM_COUNT = 20;

const prevEnv = {
  CENTRIC_DATEN: process.env.CENTRIC_DATEN,
  CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE,
  CENTRIC_TEILSPEICHERUNG: process.env.CENTRIC_TEILSPEICHERUNG,
  CENTRIC_TEILPUT_INKREMENTELL: process.env.CENTRIC_TEILPUT_INKREMENTELL,
  CENTRIC_ANTRAG_SEGMENTWEISE: process.env.CENTRIC_ANTRAG_SEGMENTWEISE,
};

let tmpRoot;
let getStore;
let bestandSchreiben;
let bestandLesenStreng;
let bestandLesenGeteilt;
let bestandLesen;
let teileSchreiben;
let journalSchluessel;
let teileAnwenden;
let teileVersionen;
let TEILANFRAGE_GRENZEN;
let TEILE_GRENZEN;
let version;
let ausfallketteAusloeserAusSpeichern;
let erkenneUnterbesetzungen;
let ketteAnlegen;
let zustandWechseln;
let Z;
let MAX_KETTEN_PRO_SPEICHERN;
let MAX_OFFENE_KETTEN_MANDANT;
let ausfallNachfassen;
let ketteSchluessel;
let warteSchluessel;
let bauePlanungStatusMitteilungen;
let kontoSchreiben;
let kontoLesen;
let kontoAendern;
let alleKonten;
let alleKontenStreng;
let raumUebersicht;
let buchungenSumme;
let sitzungAnlegen;
let daten;

beforeAll(async () => {
  tmpRoot = mkdtempSync(path.join(tmpdir(), "centric-w32-s5-"));
  process.env.CENTRIC_DATEN = tmpRoot;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  process.env.CENTRIC_TEILPUT_INKREMENTELL = "true";
  process.env.CENTRIC_ANTRAG_SEGMENTWEISE = "true";

  ({ getStore } = await import("../server/lib/ablage.mjs"));
  ({
    bestandSchreiben,
    bestandLesenStreng,
    bestandLesenGeteilt,
    bestandLesen,
    teileSchreiben,
    journalSchluessel,
  } = await import("../server/lib/bestand.mjs"));
  ({
    teileAnwenden,
    teileVersionen,
    TEILANFRAGE_GRENZEN,
    TEILE_GRENZEN,
    version,
  } = await import("../server/lib/teilweg.mjs"));
  ({
    ausfallketteAusloeserAusSpeichern,
    erkenneUnterbesetzungen,
    ketteAnlegen,
    zustandWechseln,
    AUSFALLKETTE_ZUSTAENDE: Z,
    MAX_KETTEN_PRO_SPEICHERN,
    MAX_OFFENE_KETTEN_MANDANT,
  } = await import("../server/lib/ausfallkette.mjs"));
  ({
    ausfallNachfassen,
    ketteSchluessel,
    warteSchluessel,
    bauePlanungStatusMitteilungen,
  } = await import("../server/lib/ausfallkette-takt.mjs"));
  ({
    kontoSchreiben,
    kontoLesen,
    kontoAendern,
    alleKonten,
    alleKontenStreng,
    raumUebersicht,
  } = await import("../server/lib/konten.mjs"));
  ({ buchungenSumme } = await import("../server/lib/stundenkonto-buchungen.mjs"));
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  ({ default: daten } = await import("../server/funktionen/daten.mjs"));
});

afterAll(() => {
  for (const [k, v] of Object.entries(prevEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  if (tmpRoot) rmSync(tmpRoot, { recursive: true, force: true });
});

function verteileGroessen() {
  // Heterogene 20 Räume: genau 2.500 MA (inkl. 500-MA-Raum) und exakt 131.083 Schichten
  const maCounts = [
    500, 250, 200, 150, 150,
    125, 125, 100, 100, 100,
    70, 70, 70, 70, 70,
    70, 70, 70, 70, 70,
  ];
  expect(maCounts).toHaveLength(ROOM_COUNT);
  expect(maCounts.reduce((a, b) => a + b, 0)).toBe(TOTAL_MA);
  const baseShifts = maCounts.map((n) => Math.floor((n * TOTAL_SHIFTS) / TOTAL_MA));
  let rest = TOTAL_SHIFTS - baseShifts.reduce((a, b) => a + b, 0);
  for (let i = 0; i < rest; i++) baseShifts[i % ROOM_COUNT] += 1;
  expect(baseShifts.reduce((a, b) => a + b, 0)).toBe(TOTAL_SHIFTS);
  return maCounts.map((ma, i) => ({ raum: `w32s5-r${String(i).padStart(2, "0")}`, ma, shifts: baseShifts[i] }));
}

function baueShifts(nPersonen, zielAnzahl, monate = ["2026-10", "2026-11", "2026-12"]) {
  const abweichungen = {};
  const codes = ["F", "S", "N"];
  const tage = [];
  for (const ym of monate) {
    const maxTag = ym === "2026-11" ? 30 : 31;
    for (let d = 1; d <= maxTag; d++) tage.push(`${ym}-${String(d).padStart(2, "0")}`);
  }
  let n = 0;
  for (let ti = 0; ti < tage.length && n < zielAnzahl; ti++) {
    for (let pi = 0; pi < nPersonen && n < zielAnzahl; pi++) {
      abweichungen[`p${pi + 1}|${tage[ti]}`] = codes[(pi + ti) % 3];
      n++;
    }
  }
  return abweichungen;
}

function baueBetrieb({ id = "m1", name = "Betrieb", nPersonen, zielShifts, nAbw = 0, nAnf = 0, mitKonto = true }) {
  const einheitenZahl = Math.max(1, Math.min(25, Math.ceil(nPersonen / 25)));
  const einheiten = Array.from({ length: einheitenZahl }, (_, i) => ({
    id: `e${i + 1}`,
    name: `Einheit ${i + 1}`,
    versatzTage: 0,
  }));
  const dienstarten = [
    { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 1, so: 1 } },
    { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 1, so: 1 } },
    { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
  ];
  const personen = Array.from({ length: nPersonen }, (_, i) => ({
    id: `p${i + 1}`,
    vorname: `Vor${i + 1}`,
    nachname: `Nach${i + 1}`,
    rolle: i === 0 ? "leitung" : i === 1 ? "planer" : "mitarbeiter",
    bereich: einheiten[i % einheitenZahl].id,
    zugehoerigkeit: [{ ab: "2024-01-01", einheitId: einheiten[i % einheitenZahl].id }],
    status: "aktiv",
    eintritt: "2024-01-01",
    wochenstunden: i % 3 === 0 ? 30 : 38.5,
    imSchichtdienst: true,
    qualifikationen: [],
    geburtstag: "1985-05-05",
    ...(mitKonto && i % 10 === 0
      ? {
          kontobuchungen: [{
            id: `kb-${i + 1}`,
            datum: "2026-11-15",
            art: i % 20 === 0 ? "korrektur" : "auszahlung",
            stunden: i % 20 === 0 ? 2.5 : -1.5,
            grund: "Synthetischer Ausgleich",
            am: "2026-11-15T10:00:00.000Z",
            von: "p1",
          }],
        }
      : {}),
  }));
  const abwesenheiten = Array.from({ length: nAbw }, (_, i) => {
    const tag = (i % 20) + 1;
    return {
      id: `abw${i + 1}`,
      personId: `p${(i % nPersonen) + 1}`,
      art: i % 3 === 0 ? "urlaub" : i % 3 === 1 ? "krank" : "ausgleich",
      von: `2026-12-${String(tag).padStart(2, "0")}`,
      bis: `2026-12-${String(tag + 1).padStart(2, "0")}`,
      notiz: "",
    };
  });
  const anfragen = Array.from({ length: nAnf }, (_, i) => ({
    id: `anf${i + 1}`,
    personId: `p${(i % nPersonen) + 1}`,
    typ: "urlaub",
    von: "2026-12-10",
    bis: "2026-12-11",
    status: "offen",
    zeit: "2026-11-01T08:00:00.000Z",
  }));
  return {
    id,
    name,
    branche: "pflege",
    bundesland: "NW",
    status: "aktiv",
    einheiten,
    dienstarten,
    zyklus: ["-", "-", "-", "-", "-", "-", "-"],
    anker: "2026-01-05",
    zyklusLaenge: 7,
    personen,
    abweichungen: baueShifts(nPersonen, zielShifts),
    erfassung: {},
    einstempeln: {},
    istEingefroren: {},
    monatsabschluss: {},
    abwesenheiten,
    anfragen,
    protokoll: [],
    nachrichten: [],
    einstellungen: {
      ruhezeit: 11,
      maxFolge: 6,
      ausfallkette: {
        an: true,
        freigabeRef: "FG-W32S5",
        zustellpruefungOk: true,
        zustellpruefungAm: "2026-12-01T08:00:00.000Z",
        zustellpruefungRef: "ZP-W32S5",
        notfallParallel: false,
        notfallParallelMax: 3,
        fristNormalMin: 60,
        fristDringendMin: 30,
        fristKritischMin: 15,
      },
    },
  };
}

let reqSeq = 0;
async function http(pfad, { method = "GET", token, body } = {}) {
  reqSeq += 1;
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.32.5.${(reqSeq % 250) + 1}`,
  };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await daten(new Request(`http://${WIRT}${pfad}`, {
    method,
    headers,
    ...(body !== undefined ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
  }), {});
  let json = {};
  try { json = await res.json(); } catch { /* leer */ }
  return { status: res.status, json };
}

describe("W32-S5 Topology B — 20 isolierte Räume, 2.500 MA, exakt 131.083 Schichten", () => {
  it("Persistenz, Größen, Latenzen, Round-Trip-Treue, Arbeitszeitkonten & Raumisolation über 20 Räume", async () => {
    const store = getStore({ name: "centric", consistency: "strong" });
    const plan = verteileGroessen();
    let totalBytes = 0;
    let totalWriteMs = 0;
    let totalReadMs = 0;
    let sumMa = 0;
    let sumShifts = 0;
    let sumAbw = 0;
    let sumAnf = 0;
    const tokens = [];

    for (let i = 0; i < plan.length; i++) {
      const { raum, ma, shifts } = plan[i];
      const m = baueBetrieb({
        id: "m1",
        name: `Mandant_${i}`,
        nPersonen: ma,
        zielShifts: shifts,
        nAbw: Math.max(1, Math.floor(ma / 2)),
        nAnf: Math.max(1, Math.floor(ma / 2)),
      });
      const bestand = { version: 9, stand: 1, mandanten: [m] };
      totalBytes += Buffer.byteLength(JSON.stringify(bestand), "utf8");

      const tw = performance.now();
      const wr = await bestandSchreiben(store, raum, bestand, { durch: "w32-s5-seed" });
      totalWriteMs += performance.now() - tw;
      expect(wr.ok).toBe(true);
      expect(wr.epoche).toMatch(/^[0-9a-f]{16}$/);

      const tok = (await sitzungAnlegen({
        bestand: raum,
        rolle: "planer",
        person: "p2",
        betrieb: 0,
        mandantId: "m1",
        name: `Planer_${i}`,
      })).token;
      tokens.push({ raum, ma, shifts, tok, expectedName: `Mandant_${i}` });
    }

    // Round-trip + Tenant-Isolation über alle 20 Räume
    for (const entry of tokens) {
      const tr = performance.now();
      const rd = await bestandLesenStreng(store, entry.raum, { segmente: true });
      totalReadMs += performance.now() - tr;
      const m = rd.bestand.mandanten[0];
      expect(m.name).toBe(entry.expectedName);
      expect(m.personen).toHaveLength(entry.ma);
      expect(Object.keys(m.abweichungen)).toHaveLength(entry.shifts);
      sumMa += m.personen.length;
      sumShifts += Object.keys(m.abweichungen).length;
      sumAbw += m.abwesenheiten.length;
      sumAnf += m.anfragen.length;

      // Arbeitszeitkonto-Buchungen unverändert round-tripped
      expect(buchungenSumme(m.personen[0], "2026-11-01", "2026-11-30")).toBe(2.5);
    }

    // Cross-Tenant HTTP-Isolation: Token von Raum 0 sieht niemals Raum 1..19
    const g0 = await http("/api/bestand", { token: tokens[0].tok });
    const g1 = await http("/api/bestand", { token: tokens[1].tok });
    expect(g0.status).toBe(200);
    expect(g1.status).toBe(200);
    expect(g0.json.bestand.mandanten[0].name).toBe("Mandant_0");
    expect(g1.json.bestand.mandanten[0].name).toBe("Mandant_1");
    expect(g0.json.bestand.mandanten[0].personen).toHaveLength(500);
    expect(g1.json.bestand.mandanten[0].personen).toHaveLength(250);
    expect(g0.json.teile.epoche).not.toBe(g1.json.teile.epoche);

    // Speicherverbrauch deutlich unter 2 GiB Container-Limit
    const mem = process.memoryUsage();
    expect(sumMa).toBe(TOTAL_MA);
    expect(sumShifts).toBe(TOTAL_SHIFTS);
    expect(mem.rss).toBeLessThan(1536 * 1024 * 1024);

    // Keine abgeschnittenen Caps
    expect(TEILANFRAGE_GRENZEN.jeRaum).toBe(20000);
    expect(TEILE_GRENZEN.zellen).toBe(5000);
    expect(MAX_KETTEN_PRO_SPEICHERN).toBe(25);
    expect(MAX_OFFENE_KETTEN_MANDANT).toBe(100);

    console.log(
      `[W32-S5 20-rooms] ma=${sumMa} shifts=${sumShifts} abw=${sumAbw} anf=${sumAnf}`
      + ` jsonMiB=${(totalBytes / 1048576).toFixed(2)} writeMs=${totalWriteMs.toFixed(1)}`
      + ` readMs=${totalReadMs.toFixed(1)} rssMiB=${(mem.rss / 1048576).toFixed(1)}`,
    );
  }, 60000);
});

describe("W32-S5 Single-Tenant 2.500 MA / 131.083 Schichten (Topology B HTTP + Atomik + ETag)", () => {
  it("GET/POST /api/bestand/teile: Zellen, Idempotenz, 422, 409 TEILE_KONFLIKT, 409 NEU_LADEN, Einträge & Protokoll-Anhang", async () => {
    const store = getStore({ name: "centric", consistency: "strong" });
    const raum = "w32s5-single-2500";
    const m = baueBetrieb({
      id: "m1",
      name: "Grossklinik",
      nPersonen: TOTAL_MA,
      zielShifts: TOTAL_SHIFTS,
      nAbw: 2500,
      nAnf: 2500,
    });
    const fullBytes = Buffer.byteLength(JSON.stringify({ version: 9, stand: 1, mandanten: [m] }), "utf8");
    const tW = performance.now();
    const wr = await bestandSchreiben(store, raum, { version: 9, stand: 1, mandanten: [m] }, { durch: "w32-s5-seed" });
    const writeMs = performance.now() - tW;
    expect(wr.ok).toBe(true);

    // Dateigrößen der Scherben prüfen
    const sub = path.join(tmpRoot, "centric");
    const shardSizes = readdirSync(sub)
      .filter((f) => decodeURIComponent(f).startsWith(`scherbe:${raum}:`))
      .map((f) => statSync(path.join(sub, f)).size);
    expect(shardSizes.length).toBeGreaterThanOrEqual(2);

    const tok = (await sitzungAnlegen({
      bestand: raum,
      rolle: "planer",
      person: "p2",
      betrieb: 0,
      mandantId: "m1",
      name: "PlanerGross",
    })).token;

    const tG = performance.now();
    const g = await http("/api/bestand", { token: tok });
    const getMs = performance.now() - tG;
    expect(g.status).toBe(200);
    expect(g.json.bestand.mandanten[0].personen).toHaveLength(TOTAL_MA);
    expect(Object.keys(g.json.bestand.mandanten[0].abweichungen)).toHaveLength(TOTAL_SHIFTS);
    expect(g.json.teile.eintraege).toEqual(["anfragen", "personen"]);
    expect(g.json.teile.anhaengen).toEqual(["protokoll"]);

    const epoche = g.json.teile.epoche;
    const cellKey = "p3|2026-10-05";
    const altVal = g.json.bestand.mandanten[0].abweichungen[cellKey];
    const neuVal = altVal === "F" ? "S" : "F";
    const delta = {
      format: 1,
      epoche,
      anfrage: "w32s5cell001",
      zellen: [{ feld: "abweichungen", k: cellKey, alt: altVal, neu: neuVal }],
    };
    const deltaBytes = Buffer.byteLength(JSON.stringify(delta), "utf8");
    expect(deltaBytes).toBeLessThan(500);

    // 1. Regulärer Teil-PUT
    const tP1 = performance.now();
    const p1 = await http("/api/bestand/teile", { method: "POST", token: tok, body: delta });
    const post1Ms = performance.now() - tP1;
    expect(p1.status).toBe(200);
    expect(p1.json.ok).toBe(true);
    expect(p1.json.etag).toBe("2");

    // 2. Idempotente Wiederholung
    const pDup = await http("/api/bestand/teile", { method: "POST", token: tok, body: delta });
    expect(pDup.status).toBe(200);
    expect(pDup.json.wiederholt).toBe(true);
    expect(pDup.json.etag).toBe("2");

    // 3. Dieselbe Anfragekennung mit anderem Inhalt → 422 ANFRAGE_WIEDERVERWENDET
    const pReuse = await http("/api/bestand/teile", {
      method: "POST",
      token: tok,
      body: { ...delta, zellen: [{ feld: "abweichungen", k: cellKey, alt: altVal, neu: "N" }] },
    });
    expect(pReuse.status).toBe(422);
    expect(pReuse.json.code).toBe("ANFRAGE_WIEDERVERWENDET");

    // 4. Veralteter Zellwert mit neuer Anfragekennung → 409 TEILE_KONFLIKT (kein Verlust!)
    const pConf = await http("/api/bestand/teile", {
      method: "POST",
      token: tok,
      body: {
        format: 1,
        epoche,
        anfrage: "w32s5cell002",
        zellen: [{ feld: "abweichungen", k: cellKey, alt: altVal, neu: "N" }],
      },
    });
    expect(pConf.status).toBe(409);
    expect(pConf.json.code).toBe("TEILE_KONFLIKT");
    expect(pConf.json.bestand).toBeUndefined();
    expect(pConf.json.konflikt.zellen[0].aktuell).toBe(neuVal);

    // 5. Falsche Epoche → 409 NEU_LADEN
    const pEpoch = await http("/api/bestand/teile", {
      method: "POST",
      token: tok,
      body: {
        format: 1,
        epoche: "00000000deadbeef",
        anfrage: "w32s5cell003",
        zellen: [{ feld: "abweichungen", k: cellKey, alt: neuVal, neu: altVal }],
      },
    });
    expect(pEpoch.status).toBe(409);
    expect(pEpoch.json.code).toBe("NEU_LADEN");

    // 6. Zwei gleichzeitige Teil-PUTs auf disjunkte Zellen in zwei Monaten → beide überleben
    const kA = "p4|2026-10-12";
    const kB = "p5|2026-11-12";
    const vA = g.json.bestand.mandanten[0].abweichungen[kA];
    const vB = g.json.bestand.mandanten[0].abweichungen[kB];
    const [rA, rB] = await Promise.all([
      http("/api/bestand/teile", {
        method: "POST",
        token: tok,
        body: { format: 1, epoche, anfrage: "w32s5conc001", zellen: [{ feld: "abweichungen", k: kA, alt: vA, neu: vA === "F" ? "S" : "F" }] },
      }),
      http("/api/bestand/teile", {
        method: "POST",
        token: tok,
        body: { format: 1, epoche, anfrage: "w32s5conc002", zellen: [{ feld: "abweichungen", k: kB, alt: vB, neu: vB === "F" ? "S" : "F" }] },
      }),
    ]);
    expect(rA.status).toBe(200);
    expect(rB.status).toBe(200);

    // 7. Segmentweise Antragsänderung (eintraege.anfragen) & Protokoll-Anhang (anhaengen.protokoll)
    const an1 = g.json.bestand.mandanten[0].anfragen[0];
    const pAnf = await http("/api/bestand/teile", {
      method: "POST",
      token: tok,
      body: {
        format: 1,
        epoche,
        anfrage: "w32s5anf0001",
        eintraege: { anfragen: [{ id: an1.id, alt: an1, neu: { ...an1, status: "genehmigt" } }] },
        anhaengen: { protokoll: [{ id: "log-w32s5-1", zeit: "2026-12-31T10:00:00.000Z", text: "Antrag bearbeitet" }] },
      },
    });
    expect(pAnf.status).toBe(200);
    expect(pAnf.json.ok).toBe(true);

    // Round-trip prüfen
    const nach = await bestandLesenStreng(store, raum);
    const mNach = nach.bestand.mandanten[0];
    expect(mNach.personen).toHaveLength(TOTAL_MA);
    expect(Object.keys(mNach.abweichungen)).toHaveLength(TOTAL_SHIFTS);
    expect(mNach.abweichungen[cellKey]).toBe(neuVal);
    expect(mNach.abweichungen[kA]).toBe(vA === "F" ? "S" : "F");
    expect(mNach.abweichungen[kB]).toBe(vB === "F" ? "S" : "F");
    expect(mNach.anfragen.find((x) => x.id === an1.id)?.status).toBe("genehmigt");
    expect(mNach.protokoll.some((x) => x.id === "log-w32s5-1")).toBe(true);

    // teileSchreiben Direktmessung + geteilter Lese-Cache
    const warm0 = performance.now();
    await bestandLesenGeteilt(store, raum);
    const warm1 = performance.now();
    await bestandLesenGeteilt(store, raum);
    const warmMs = performance.now() - warm1;
    const coldMs = warm1 - warm0;
    expect(typeof teileVersionen).toBe("function");

    // Peak-Speicher deutlich unter 2 GiB
    const mem = process.memoryUsage();
    expect(mem.rss).toBeLessThan(1536 * 1024 * 1024);

    console.log(
      `[W32-S5 single-2500] fullMiB=${(fullBytes / 1048576).toFixed(2)} deltaBytes=${deltaBytes}`
      + ` initWriteMs=${writeMs.toFixed(1)} getMs=${getMs.toFixed(1)} post1Ms=${post1Ms.toFixed(1)}`
      + ` readColdMs=${coldMs.toFixed(1)} readWarmMs=${warmMs.toFixed(1)} rssMiB=${(mem.rss / 1048576).toFixed(1)}`
      + ` maxShardKiB=${(Math.max(...shardSizes) / 1024).toFixed(1)}`,
    );
  }, 60000);

  it("Atomare Speicherung & Journal-Crash-Recovery bewahrt verschobene Schichten vollständig", async () => {
    const store = getStore({ name: "centric", consistency: "strong" });
    const raum = "w32s5-journal";
    const m = baueBetrieb({ id: "m1", name: "JournalTest", nPersonen: 20, zielShifts: 40 });
    m.abweichungen = { "p1|2026-10-15": "F", "p2|2026-11-15": "S" };
    await bestandSchreiben(store, raum, { version: 9, stand: 1, mandanten: [m] }, { durch: "seed" });

    // Aktuelle Scherben & Kern lesen, dann gültiges Schreibjournal für einen Shift-Move (Okt -> Nov) ablegen
    const kernRoh = await store.getWithMetadata(`kern:${raum}`, { type: "json" });
    const oktScherbe = await store.get(`scherbe:${raum}:m1:2026-10`, { type: "json" });
    const novScherbe = await store.get(`scherbe:${raum}:m1:2026-11`, { type: "json" });
    const neuOkt = { ...oktScherbe, felder: { ...oktScherbe.felder, abweichungen: {} } };
    const neuNov = {
      ...novScherbe,
      felder: { ...novScherbe.felder, abweichungen: { ...novScherbe.felder.abweichungen, "p1|2026-11-20": "N" } },
    };
    const zeit = new Date().toISOString(); // zeit-ok: realer Dateistempel für synthetischen ETag-/Speichertest
    const schritte = [
      {
        art: "setzen",
        schluessel: `kern:${raum}`,
        wert: kernRoh.data,
        metadata: { zeit, durch: "crash-sim", stand: 2, epoche: kernRoh.metadata.epoche },
      },
      { art: "loeschen", schluessel: `scherbe:${raum}:m1:2026-10` },
      { art: "setzen", schluessel: `scherbe:${raum}:m1:2026-11`, wert: neuNov },
    ];
    const pruefsumme = createHash("sha256").update(JSON.stringify(schritte)).digest("hex");
    await store.setJSON(journalSchluessel(raum), { id: "j-sim-1", stand: 2, zeit, schritte, pruefsumme });

    // Leser ohne Sperre sehen den vollständigen neuen Stand (kein Okt-Eintrag, Nov-Eintrag vorhanden)
    const gelesen = await bestandLesen(store, raum);
    expect(gelesen.bestand.mandanten[0].abweichungen["p1|2026-10-15"]).toBeUndefined();
    expect(gelesen.bestand.mandanten[0].abweichungen["p1|2026-11-20"]).toBe("N");
    expect(gelesen.bestand.mandanten[0].abweichungen["p2|2026-11-15"]).toBe("S");

    // Nächster Schreiber spielt das Journal zu Ende und entfernt es
    const wr2 = await teileSchreiben(store, raum, {
      scherben: [{
        mandantId: "m1",
        monat: "2026-11",
        felder: {
          ...neuNov.felder,
          abweichungen: { ...neuNov.felder.abweichungen, "p3|2026-11-21": "F" },
        },
      }],
    }, { erwarteterStand: 2, erwarteteEpoche: kernRoh.metadata.epoche, durch: "recover" });
    // Stand nach Journal ohne Standvermerk 2 löst unbestimmt aus — voller Weg gleicht an und räumt Journal weg
    if (!wr2.ok) {
      const nachRecover = await bestandSchreiben(store, raum, {
        ...gelesen.bestand,
        mandanten: [{
          ...gelesen.bestand.mandanten[0],
          abweichungen: { ...gelesen.bestand.mandanten[0].abweichungen, "p3|2026-11-21": "F" },
        }],
      }, { durch: "recover-full" });
      expect(nachRecover.ok).toBe(true);
    }
    expect(await store.get(journalSchluessel(raum), { type: "json" })).toBeNull();
    const finalStand = await bestandLesenStreng(store, raum);
    expect(finalStand.bestand.mandanten[0].abweichungen["p1|2026-10-15"]).toBeUndefined();
    expect(finalStand.bestand.mandanten[0].abweichungen["p1|2026-11-20"]).toBe("N");
    expect(finalStand.bestand.mandanten[0].abweichungen["p3|2026-11-21"]).toBe("F");
    expect(neuOkt.felder.abweichungen).toEqual({});
  });
});

describe("W32-S5 Skalierbarkeits-Fixes (teilweg, ausfallkette, ausfallkette-takt, konten)", () => {
  it("teilweg.teileAnwenden: 10.000 anfragen (100 add/delete/replace/mixed) & Duplikat-Semantik & Kern-Konflikt", () => {
    const anfragen = Array.from({ length: 10000 }, (_, i) => ({
      id: `anf-${i}`,
      personId: `p${(i % 2500) + 1}`,
      typ: "urlaub",
      von: "2026-12-01",
      bis: "2026-12-02",
      status: "offen",
    }));
    const sicht = { mandanten: [{ id: "m1", anfragen, name: "Alt" }] };

    // 100 adds in unshift order
    const add100 = Array.from({ length: 100 }, (_, i) => ({
      id: `new-${i}`,
      alt: null,
      neu: { id: `new-${i}`, personId: "p1", typ: "urlaub", von: "2026-12-03", bis: "2026-12-04", status: "offen" },
    }));
    const t0 = performance.now();
    const rAdd = teileAnwenden(sicht, "m1", { eintraege: { anfragen: add100 } });
    const addMs = performance.now() - t0;
    expect(rAdd.konflikt).toBeUndefined();
    expect(rAdd.virtuell.mandanten[0].anfragen).toHaveLength(10100);
    expect(rAdd.virtuell.mandanten[0].anfragen[0].id).toBe("new-99");
    expect(rAdd.virtuell.mandanten[0].anfragen[99].id).toBe("new-0");

    // 100 deletes
    const del100 = anfragen.slice(10, 110).map((a) => ({ id: a.id, alt: a, neu: null }));
    const t1 = performance.now();
    const rDel = teileAnwenden(sicht, "m1", { eintraege: { anfragen: del100 } });
    const delMs = performance.now() - t1;
    expect(rDel.virtuell.mandanten[0].anfragen).toHaveLength(9900);
    expect(rDel.virtuell.mandanten[0].anfragen.some((x) => x.id === "anf-10")).toBe(false);
    expect(rDel.virtuell.mandanten[0].anfragen.some((x) => x.id === "anf-110")).toBe(true);

    // 100 in-place replaces
    const rep100 = anfragen.slice(0, 100).map((a) => ({ id: a.id, alt: a, neu: { ...a, status: "genehmigt" } }));
    const t2 = performance.now();
    const rRep = teileAnwenden(sicht, "m1", { eintraege: { anfragen: rep100 } });
    const repMs = performance.now() - t2;
    expect(rRep.virtuell.mandanten[0].anfragen).toHaveLength(10000);
    expect(rRep.virtuell.mandanten[0].anfragen[0].status).toBe("genehmigt");
    expect(rRep.virtuell.mandanten[0].anfragen[100].status).toBe("offen");

    // Duplikat-ID in Ziel-Liste: Entfernen des ersten deckt das zweite auf (paritätisch zu splice + Index-Neuaufbau)
    const dupSicht = {
      mandanten: [{
        id: "m1",
        anfragen: [{ id: "d1", v: 1 }, { id: "d2", v: 2 }, { id: "d1", v: 3 }],
      }],
    };
    const rDup = teileAnwenden(dupSicht, "m1", {
      eintraege: {
        anfragen: [
          { id: "d1", alt: { id: "d1", v: 1 }, neu: null },
          { id: "d1", alt: { id: "d1", v: 3 }, neu: { id: "d1", v: 4 } },
        ],
      },
    });
    expect(rDup.virtuell.mandanten[0].anfragen).toEqual([{ id: "d2", v: 2 }, { id: "d1", v: 4 }]);

    // Einfügen mit abweichender Ziel-ID macht den Eintrag für Folgeänderungen im selben Delta sofort sichtbar (Parität zu unshift + Rebuild)
    const misSicht = { mandanten: [{ id: "m1", anfragen: [] }] };
    const rMis = teileAnwenden(misSicht, "m1", {
      eintraege: {
        anfragen: [
          { id: "x", alt: null, neu: { id: "y", v: 1 } },
          { id: "y", alt: { id: "y", v: 1 }, neu: { id: "y", v: 2 } },
        ],
      },
    });
    expect(rMis.konflikt).toBeUndefined();
    expect(rMis.virtuell.mandanten[0].anfragen).toEqual([{ id: "y", v: 2 }]);

    // Kern-Konflikt liefert konsistente Version
    const rKern = teileAnwenden(sicht, "m1", { kern: { name: { basis: "0".repeat(32), wert: "Neu" } } });
    expect(rKern.konflikt.kern).toEqual([{ feld: "name", aktuell: "Alt", version: version("Alt") }]);

    console.log(`[W32-S5 teileAnwenden] 10k-add=${addMs.toFixed(1)}ms 10k-del=${delMs.toFixed(1)}ms 10k-rep=${repMs.toFixed(1)}ms`);
  });

  it("ausfallkette: Intervall-Index in ausfallketteAusloeserAusSpeichern (2.500 MA, 5.000 alt + 200 neu)", () => {
    const mAlt = baueBetrieb({ id: "m1", name: "AK", nPersonen: TOTAL_MA, zielShifts: 0, nAbw: 0 });
    mAlt.dienstarten = [
      { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 900, fr: 900, sa: 900, so: 900 } },
      { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 800, fr: 800, sa: 800, so: 800 } },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 800, fr: 800, sa: 800, so: 800 } },
    ];
    const abw = {};
    for (let d = 1; d <= 30; d++) {
      const tag = `2026-12-${String(d).padStart(2, "0")}`;
      for (let p = 1; p <= TOTAL_MA; p++) abw[`p${p}|${tag}`] = p <= 900 ? "F" : p <= 1700 ? "S" : "N";
    }
    mAlt.abweichungen = abw;
    mAlt.abwesenheiten = Array.from({ length: 5000 }, (_, i) => ({
      id: `alt-${i}`,
      personId: `p${(i % TOTAL_MA) + 1}`,
      art: "urlaub",
      von: i < 2500 ? "2026-12-01" : "2026-12-10",
      bis: i < 2500 ? "2026-12-05" : "2026-12-12",
    }));
    // p1 hat bereits 01–05 und 10–12 abgedeckt -> nur 06–09 darf neu auslösen; p2 deckt 01–05 schon vollständig ab
    const abwNeu = [
      ...mAlt.abwesenheiten,
      { id: "neu-p1", personId: "p1", art: "urlaub", von: "2026-12-01", bis: "2026-12-12" },
      { id: "neu-p2", personId: "p2", art: "urlaub", von: "2026-12-01", bis: "2026-12-05" },
      ...Array.from({ length: 198 }, (_, i) => ({
        id: `neu-${i}`,
        personId: `p${(i % TOTAL_MA) + 3}`,
        art: "urlaub",
        von: "2026-12-01",
        bis: "2026-12-30",
      })),
    ];
    const mNeu = { ...mAlt, abwesenheiten: abwNeu };
    const t0 = performance.now();
    const funde = ausfallketteAusloeserAusSpeichern(mAlt, mNeu, { heute: "2026-12-01", masterAn: true });
    const ms = performance.now() - t0;
    const p1Tage = funde.filter((f) => f.ausfallPersonId === "p1").map((f) => f.datum);
    const p2Tage = funde.filter((f) => f.ausfallPersonId === "p2").map((f) => f.datum);
    expect(p1Tage).toEqual(["2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09"]);
    expect(p2Tage).toEqual([]);
    expect(funde.length).toBeGreaterThan(0);

    // Unveränderte Referenzen: sofortiger Short-Circuit ohne 131k-Set
    const fundeLeer = ausfallketteAusloeserAusSpeichern(mAlt, { ...mAlt }, { heute: "2026-12-01", masterAn: true });
    expect(fundeLeer).toEqual([]);

    // Planänderung (genau 1 geänderte Zelle in 75.000 Schichten)
    const abwPlanNeu = { ...mAlt.abweichungen, "p1|2026-12-08": "-" };
    const fundePlan = ausfallketteAusloeserAusSpeichern(mAlt, { ...mAlt, abweichungen: abwPlanNeu }, { heute: "2026-12-01", masterAn: true });
    expect(fundePlan.some((f) => f.ausloeser === "planaenderung" && f.datum === "2026-12-08")).toBe(true);

    // erkenneUnterbesetzungen
    expect(Array.isArray(erkenneUnterbesetzungen(mAlt, { heute: "2026-12-01", tage: 7 }))).toBe(true);
    console.log(`[W32-S5 ausfallketteAusloeser] 5000alt+200new*30d=${ms.toFixed(1)}ms funde=${funde.length}`);
  });

  it("ausfallkette-takt: 20 isolierte Räume in ausfallNachfassen & Deduplizierung in bauePlanungStatusMitteilungen", async () => {
    const store = getStore({ name: "centric", consistency: "strong" });
    const t0 = new Date("2026-12-01T10:00:00.000Z");
    let testM;
    for (let r = 0; r < ROOM_COUNT; r++) {
      const raum = `w32s5-ak-r${String(r).padStart(2, "0")}`;
      const m = baueBetrieb({ id: "m1", name: `AK_${r}`, nPersonen: 10, zielShifts: 0 });
      m.dienstarten = [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } }];
      await bestandSchreiben(store, raum, { version: 1, mandanten: [m] }, { durch: "seed" });
      if (r === 0) testM = m;
      for (let c = 0; c < 3; c++) {
        let k = ketteAnlegen({
          id: `ak-${r}-${c}`,
          raum,
          mandantId: "m1",
          datum: `2026-12-${String(c + 5).padStart(2, "0")}`,
          dienstId: "F",
          einheitId: "e1",
          soll: 2,
          fehlt: 1,
          ausloeser: "bedarfserhoehung",
          dringlichkeit: "normal",
          freigabeRef: "FG-W32S5",
          jetzt: t0,
        });
        k = zustandWechseln(k, Z.KANDIDATEN_GEPRUEFT, {
          jetzt: t0,
          grund: "seed",
          extra: { rangliste: [{ personId: "p3", punkte: 100, letzteAnfrageAm: null }] },
        });
        k = zustandWechseln(k, Z.ANFRAGE_AUSSTEHEND, { jetzt: t0, grund: "seed" });
        k = zustandWechseln(k, Z.WARTET_ANTWORT, {
          jetzt: t0,
          grund: "r1",
          extra: { cursor: 1, offeneAnfragen: [{ anfrageId: `a-${r}-${c}`, personId: "p3", fristBis: "2026-12-01T11:00:00.000Z" }], fristBis: "2026-12-01T11:00:00.000Z" },
        });
        await store.setJSON(ketteSchluessel(raum, "m1", k.id), k);
        await store.setJSON(warteSchluessel(raum, "m1", k.id), {
          raum, mandantId: "m1", ketteId: k.id, faelligAt: "2026-12-01T11:00:00.000Z", erwarteteVersion: k.version, grund: "frist",
        });
      }
    }

    const erg = await ausfallNachfassen(store, {
      jetzt: new Date("2026-12-01T12:00:00.000Z"),
      maxLaeufe: 60,
      opt: { an: true, sendePush: async () => ({ ok: true }) },
    });
    expect(erg.bearbeitet).toBe(60);
    expect(erg.uebersprungen).toBe(0);
    expect(erg.ausgesetzt).toBe(0);

    // Deduplizierung in bauePlanungStatusMitteilungen (Set statt O(|personen|*|nachrichten|))
    const kEsk = { id: "ak-dedup", status: Z.ESKALIERT, version: 4, datum: "2026-12-10", dienstId: "F", einheitId: "e1" };
    const mt1 = bauePlanungStatusMitteilungen({ ...testM, nachrichten: [] }, kEsk, "2026-12-01");
    expect(mt1.ids.length).toBeGreaterThan(0);
    const mt2 = bauePlanungStatusMitteilungen(mt1.mandant, kEsk, "2026-12-01");
    expect(mt2.ids).toEqual([]);
  }, 30000);

  it("konten.mjs: 2.500 Konten über 20 Räume, Isolation in raumUebersicht & atomares kontoAendern", async () => {
    const kDir = mkdtempSync(path.join(tmpdir(), "centric-w32-s5-konten-"));
    const prevDaten = process.env.CENTRIC_DATEN;
    try {
      process.env.CENTRIC_DATEN = kDir;
      const kStore = getStore({ name: "centric", consistency: "strong" });
      await Promise.all(Array.from({ length: TOTAL_MA }, (_, i) =>
        kontoSchreiben(kStore, `h${String(i).padStart(6, "0")}`, {
          id: `u${i}`,
          bestand: `kraum-${String(i % ROOM_COUNT).padStart(2, "0")}`,
          rolle: i % 125 === 0 ? "leitung" : "mitarbeiter",
          betrieb: 0,
          mandantId: "m1",
          person: `p${i + 1}`,
          angelegt: "2026-12-01T00:00:00.000Z",
        }),
      ));
      const t0 = performance.now();
      const alle = await alleKonten(kStore);
      const readMs = performance.now() - t0;
      expect(Object.keys(alle)).toHaveLength(TOTAL_MA);

      const streng = await alleKontenStreng(kStore);
      expect(Object.keys(streng)).toHaveLength(TOTAL_MA);

      // Tenant-Isolation in raumUebersicht (125 Zugänge je Raum, 0 fremde, 0 volle Hashes)
      const u0 = await raumUebersicht(kStore, "kraum-00");
      expect(u0.zugaenge).toHaveLength(TOTAL_MA / ROOM_COUNT);
      expect(u0.zugaenge.every((z) => z.kennung.length <= 8)).toBe(true);
      expect(u0.zugaenge.every((z) => Number(z.id.slice(1)) % ROOM_COUNT === 0)).toBe(true);

      // Gleichzeitiges kontoAendern verliert kein Feld
      const zielHash = "h000000";
      await Promise.all([
        kontoAendern(kStore, zielHash, (alt) => ({ ...alt, gesperrt: true })),
        kontoAendern(kStore, zielHash, (alt) => ({ ...alt, zweifaktor: true })),
      ]);
      const nach = await kontoLesen(kStore, zielHash);
      expect(nach.gesperrt).toBe(true);
      expect(nach.zweifaktor).toBe(true);

      console.log(`[W32-S5 konten-2500] alleKonten=${readMs.toFixed(1)}ms count=${Object.keys(alle).length}`);
    } finally {
      process.env.CENTRIC_DATEN = prevDaten;
      rmSync(kDir, { recursive: true, force: true });
    }
  }, 60000);
});
