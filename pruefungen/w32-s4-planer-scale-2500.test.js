/* ==========================================================================
   W32-S4 Scale Benchmark & Correctness: 2.500 MA / 94 sites / 447 teams /
   320 multi-site employees (auto-planning, optimize, apply, revert,
   multi-site conflict prevention, worker pool memory under 192/24 MB).

   Only synthetic data; measures wall time (ms) and RSS delta (MB).
   Call: npx vitest run --maxWorkers=2 pruefungen/w32-s4-planer-scale-2500.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { performance } from "node:perf_hooks";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { planeVorschlag, PLANER_EINTEILUNGEN_HOECHST } from "../server/lib/engine/planer.mjs";
import { erfuellungsbericht } from "../server/lib/engine/erfuellungsbericht.mjs";
import {
  vorschlagBasis, uebernahmePruefen, uebernahmeAnwenden, patchAnwenden,
  rueckgaengigPruefen, rueckgaengigAnwenden,
  ersetzenAnwenden, ersetzenRueckgaengigPruefen, ersetzenRueckgaengigAnwenden,
  UEBERNAHME_GRENZE,
} from "../server/lib/engine/planer-uebernahme.mjs";
import {
  planVerbessern, verbesserungNachrechnen, VERBESSERN_AUFWAND_GESAMT,
} from "../server/lib/engine/planer-verbessern.mjs";
import { projektionFuerFaden, SPEICHER_BUDGET, planerPoolKonfiguration } from "../server/lib/planer-auftrag.mjs";
import { ergebnisGroesse } from "../server/lib/planer-rechenpool.mjs";
import { nachweiseErgaenzen, NACHWEISE_MAX } from "../server/lib/einsatz-nachweis.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";

const execFileAsync = promisify(execFile);
const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HEUTE = "2026-12-22";
const YM = "2027-01";
const JETZT = "2026-12-22T09:00:00.000Z";
const KONTEXT = { rolle: "leitung", demo: false, jetzt: JETZT, freigabe: true, bestaetigt: true };
const SITES = 94;
const TEAMS = 447;
const MA = 2500;
const MULTI = 320;

vi.setConfig({ testTimeout: 180000 });
beforeAll(() => { vi.useFakeTimers({ now: new Date(JETZT), toFake: ["Date"] }); });
afterAll(() => { vi.useRealTimers(); });

const rssMb = () => +(process.memoryUsage().rss / 1048576).toFixed(1);
function messen(label, fn) {
  const r0 = rssMb();
  const t0 = performance.now();
  const res = fn();
  const ms = +(performance.now() - t0).toFixed(1);
  const r1 = rssMb();
  console.log(`[W32-S4] ${label}: ${ms} ms | rss ${r0}->${r1} MB (delta=${(r1 - r0).toFixed(1)} MB)`);
  return { res, ms, r0, r1, delta: +(r1 - r0).toFixed(1) };
}

/**
 * Deterministic synthetic tenant: 2.500 MA / 94 sites / 447 teams / 320 multi-site.
 * @param {{ multiSiteMode?: "history" | "einsatzbereiche", forOptimize?: boolean, conflicts?: number }} [opt]
 */
function baueBetrieb2500({ multiSiteMode = "history", forOptimize = false, conflicts = 0 } = {}) {
  const m = baueLeerenBetrieb({
    name: "W32-S4-Scale-2500",
    branche: "pflege",
    email: "w32-s4@example.invalid",
    land: "HE",
    raum: "w32-s4",
  }).mandanten[0];
  m.id = "w32-s4-m";
  m.status = "aktiv";
  m.pakete = ["pflege"];
  const q = Object.fromEntries(m.qualifikationen.map((x) => [x.kurz, x.id]));
  const laender = ["HE", "NW", "BY", "BW", "BE", "NI", "SN", "HH", "RP", "SH"];
  m.standorte = Array.from({ length: SITES }, (_, i) => ({
    id: `st-${String(i + 1).padStart(2, "0")}`,
    name: `Standort ${i + 1}`,
    land: laender[i % laender.length],
  }));
  const einhBedarf = forOptimize
    ? { F: { mo_do: 0, fr: 0, sa: 0, so: 0 }, S: { mo_do: 0, fr: 0, sa: 0, so: 0 }, N: { mo_do: 0, fr: 0, sa: 0, so: 0 } }
    : { F: { mo_do: 1, fr: 1, sa: 1, so: 1 }, S: { mo_do: 1, fr: 1, sa: 1, so: 1 }, N: { mo_do: 1, fr: 1, sa: 1, so: 1 } };
  m.einheiten = Array.from({ length: TEAMS }, (_, i) => ({
    id: `T${String(i + 1).padStart(3, "0")}`,
    name: `Team ${i + 1}`,
    farbe: "#1D4ED8",
    versatz: i % 5,
    pool: false,
    standortId: m.standorte[i % SITES].id,
    bedarf: structuredClone(einhBedarf),
  }));
  const ges = forOptimize ? 0 : TEAMS;
  m.dienstarten = [
    { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, farbe: "#3C7C8C", ort: "", faktor: 1, posten: false, quelle: null, ruhezeitNeutral: false, rufbereitschaft: false, mindest: { mo_do: ges, fr: ges, sa: ges, so: ges }, ...(forOptimize ? {} : { fachkraftQuote: 0.5, mindestQual: { [q.PFK]: Math.floor(TEAMS * 0.5) } }) },
    { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30, farbe: "#A8621B", ort: "", faktor: 1, posten: false, quelle: null, ruhezeitNeutral: false, rufbereitschaft: false, mindest: { mo_do: ges, fr: ges, sa: ges, so: ges }, ...(forOptimize ? {} : { fachkraftQuote: 0.5, mindestQual: { [q.PFK]: Math.floor(TEAMS * 0.5) } }) },
    { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 45, farbe: "#43507E", ort: "", faktor: 1, posten: false, quelle: null, ruhezeitNeutral: false, rufbereitschaft: false, mindest: { mo_do: ges, fr: ges, sa: ges, so: ges }, ...(forOptimize ? {} : { fachkraftQuote: 0.5, mindestQual: { [q.PFK]: Math.floor(TEAMS * 0.5) } }) },
  ];
  const beginn = "2026-11-01";
  m.seit = beginn;
  m.anker = beginn;
  m.zyklus = { wochen: 3, tage: new Array(21).fill("-"), vorlage: null };
  const T0 = "2026-11-01T10:00:00.000Z";
  Object.assign(m.einstellungen, {
    ruhezeit: 11,
    maxFolge: 5,
    maxNachtFolge: 3,
    quote: { tag: 0.5, nacht: 0.5 },
    maxUrlaubJeEinheit: 2,
    planFreigabePflicht: true,
    kontobeginn: beginn,
    kiSteuerung: {
      betrieb: { an: true, am: T0, vonRolle: "leitung" },
      betriebsratFrage: { antwort: "nein", am: T0, vonRolle: "leitung" },
      planerSchalter: { an: true, am: T0, vonRolle: "leitung" },
      planerModus: { modus: "automatisch", am: T0, vonRolle: "leitung" },
      funktionen: { F3: { an: true, am: T0 } },
    },
  });
  const stunden = [39, 39, 39, 30, 30, 25, 20];
  m.personen = Array.from({ length: MA }, (_, i) => {
    const id = `MIT${String(i + 1).padStart(4, "0")}`;
    const art = i % 2 === 0 ? q.PFK : q.PA;
    const teamIdx = i % TEAMS;
    const eid = m.einheiten[teamIdx].id;
    const isMulti = i < MULTI;
    const zugehoerigkeit = isMulti && multiSiteMode === "history"
      ? [{ ab: "2026-06-01", einheitId: m.einheiten[(teamIdx + 47) % TEAMS].id }, { ab: beginn, einheitId: eid }]
      : [{ ab: beginn, einheitId: eid }];
    return {
      id,
      vorname: "Synth",
      nachname: `MA${i + 1}`,
      funktion: art === q.PFK ? "Pflegefachkraft" : "Pflegeassistenz",
      email: `${id.toLowerCase()}@example.invalid`,
      zugehoerigkeit,
      eintritt: beginn,
      austritt: null,
      wochenstunden: stunden[i % stunden.length],
      qualifikationen: [art, q.HYG],
      qualNachweise: [{ qualId: art, ablauf: null, datei: null }, { qualId: q.HYG, ablauf: "2027-09-30", datei: null }],
      einschraenkungen: { keineNacht: i % 23 === 0, keinAlleindienst: false, maxDiensteWoche: null, wiedereingliederung: null },
      teilzeit: null,
      geburtstag: "1986-04-12",
      springer: false,
      rolle: "mitarbeiter",
      bereich: eid,
      verfuegbarkeit: { aktiv: false, raster: Array(21).fill(true) },
      nachweise: [],
      imSchichtdienst: true,
      status: "aktiv",
    };
  });
  m.abweichungen = {};
  m.einsatzbereiche = {};
  m.abwesenheiten = [];
  m.wuensche = [];
  m.freigaben = {};
  if (multiSiteMode === "einsatzbereiche") {
    for (let i = 0; i < MULTI; i++) {
      const p = m.personen[i];
      const otherTeamIdx = ((i % TEAMS) + 47) % TEAMS;
      m.einsatzbereiche[`${p.id}|2027-01-10`] = m.einheiten[otherTeamIdx].id;
      m.einsatzbereiche[`${p.id}|2027-01-11`] = m.einheiten[otherTeamIdx].id;
    }
  }
  if (conflicts > 0) {
    for (let c = 0; c < conflicts; c++) {
      const p = m.personen[c % TEAMS];
      const tag = `2027-01-${String(12 + (c % 15)).padStart(2, "0")}`;
      const vortag = `2027-01-${String(11 + (c % 15)).padStart(2, "0")}`;
      m.abweichungen[`${p.id}|${vortag}`] = "S";
      m.abweichungen[`${p.id}|${tag}`] = "F";
    }
  }
  return m;
}

describe("W32-S4: 2.500 MA / 94 Standorte / 447 Teams / 320 standortübergreifend", () => {
  it("T1: Projektion, vorschlagBasis (Determinismus) und ergebnisGroesse bei 2.500 MA", () => {
    const m = baueBetrieb2500({ multiSiteMode: "einsatzbereiche" });
    expect(m.personen).toHaveLength(MA);
    expect(m.standorte).toHaveLength(SITES);
    expect(m.einheiten).toHaveLength(TEAMS);
    expect(Object.keys(m.einsatzbereiche)).toHaveLength(MULTI * 2);

    const g = messen("ergebnisGroesse(2500)", () => ergebnisGroesse(m, 32 * 1048576));
    expect(g.res).toBeLessThan(32 * 1048576);
    const pr = messen("projektionFuerFaden(2500)", () => projektionFuerFaden(m));
    expect(pr.res.personen).toHaveLength(MA);
    const b1 = messen("vorschlagBasis(2500) #1", () => vorschlagBasis(m, YM));
    const b2 = messen("vorschlagBasis(2500) #2", () => vorschlagBasis(pr.res, YM));
    expect(b1.res).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(b2.res).toBe(b1.res);
    expect(b1.r1).toBeLessThan(1024);
  });

  it("T2: Auto-Planung, Erfüllungsbericht, Übernahme und Rücknahme (2.500 MA / 447 Teams, Abschnitt <= 2.000)", () => {
    const m = baueBetrieb2500({ multiSiteMode: "history" });
    const basis = vorschlagBasis(m, YM);
    const p = messen("planeVorschlag(2500 clean)", () =>
      mitTagesdatum(HEUTE, () => planeVorschlag(m, YM, {
        freigabe: true,
        sollOrientiert: true,
        maxEinteilungen: PLANER_EINTEILUNGEN_HOECHST,
        heuteTag: HEUTE,
      })),
    );
    expect(p.res.status).toBe("ok");
    expect(p.res.partition).toMatchObject({ art: "einheiten", teile: TEAMS, personen: MA, gekappt: true });
    expect(p.res.teilvorschlag).toBe(true);
    expect(p.res.fortsetzungMoeglich).toBe(true);
    expect(p.res.gesetzt.length).toBeGreaterThan(0);
    expect(p.res.gesetzt.length).toBeLessThanOrEqual(UEBERNAHME_GRENZE.eintraege);
    /* Keine Doppelbelegung (personId|datum eindeutig) */
    const schl = new Set(p.res.gesetzt.map((g) => `${g.personId}|${g.datum}`));
    expect(schl.size).toBe(p.res.gesetzt.length);
    expect(p.r1).toBeLessThan(1024);

    const ber = messen("erfuellungsbericht(2500 clean)", () => mitTagesdatum(HEUTE, () => erfuellungsbericht(m, p.res)));
    expect(ber.res.ok).toBe(true);

    const vorschlag = { status: "ok", ym: YM, gesetzt: p.res.gesetzt, basis };
    const auswahl = p.res.gesetzt.map((g) => ({ personId: g.personId, datum: g.datum, dienstId: g.dienstId }));
    const up = messen("uebernahmePruefen(2500 clean)", () => uebernahmePruefen(m, YM, vorschlag, auswahl, KONTEXT));
    expect(up.res.ok).toBe(true);
    const ua = messen("uebernahmeAnwenden(2500 clean)", () => uebernahmeAnwenden(m, YM, vorschlag, auswahl, KONTEXT));
    expect(ua.res.ok).toBe(true);
    const pa = messen("patchAnwenden(2500 clean)", () => patchAnwenden(m, ua.res.patch));
    expect(pa.res.ok).toBe(true);
    expect(Object.keys(pa.res.mandant.abweichungen)).toHaveLength(p.res.gesetzt.length);

    const rp = messen("rueckgaengigPruefen(2500 clean)", () => rueckgaengigPruefen(pa.res.mandant, YM, ua.res.rueckgaengig, KONTEXT));
    expect(rp.res.ok).toBe(true);
    const ra = messen("rueckgaengigAnwenden(2500 clean)", () => rueckgaengigAnwenden(pa.res.mandant, YM, ua.res.rueckgaengig, KONTEXT));
    expect(ra.res.ok).toBe(true);
    expect(ra.ms).toBeLessThan(500);
    const restored = patchAnwenden(pa.res.mandant, ra.res.patch);
    expect(restored.ok).toBe(true);
    expect(Object.keys(restored.mandant.abweichungen)).toHaveLength(0);
  });

  it("T3: 320 standortübergreifende MA (einsatzbereiche) — Zusammenhangskomponenten-Partitionierung, 0 Doppelbelegungen, Übernahme + Rücknahme", () => {
    const m = baueBetrieb2500({ multiSiteMode: "einsatzbereiche" });
    const basis = vorschlagBasis(m, YM);
    const p = messen("planeVorschlag(2500 + 320 multi-site)", () =>
      mitTagesdatum(HEUTE, () => planeVorschlag(m, YM, {
        freigabe: true,
        sollOrientiert: true,
        maxEinteilungen: PLANER_EINTEILUNGEN_HOECHST,
        heuteTag: HEUTE,
      })),
    );
    expect(p.res.status).toBe("ok");
    expect(p.res.partition).toMatchObject({ art: "einheiten", personen: MA });
    expect(p.res.partition.teile).toBeGreaterThan(1);
    expect(p.res.partition.teile).toBeLessThan(TEAMS);
    /* Vorher: monolithischer Rückfall mit nur ~59 Schichten; jetzt voller Abschnitt */
    expect(p.res.gesetzt.length).toBeGreaterThan(1000);
    expect(p.res.gesetzt.length).toBeLessThanOrEqual(UEBERNAHME_GRENZE.eintraege);
    const schl = new Set(p.res.gesetzt.map((g) => `${g.personId}|${g.datum}`));
    expect(schl.size).toBe(p.res.gesetzt.length);
    expect(p.r1).toBeLessThan(1024);

    const vorschlag = { status: "ok", ym: YM, gesetzt: p.res.gesetzt, basis };
    const auswahl = p.res.gesetzt.map((g) => ({ personId: g.personId, datum: g.datum, dienstId: g.dienstId }));
    const ua = messen("uebernahmeAnwenden(320 multi-site)", () => uebernahmeAnwenden(m, YM, vorschlag, auswahl, KONTEXT));
    expect(ua.res.ok).toBe(true);
    const pa = patchAnwenden(m, ua.res.patch);
    expect(pa.ok).toBe(true);
    const ra = rueckgaengigAnwenden(pa.mandant, YM, ua.res.rueckgaengig, KONTEXT);
    expect(ra.ok).toBe(true);
    const restored = patchAnwenden(pa.mandant, ra.patch);
    expect(restored.ok).toBe(true);
    expect(Object.keys(restored.mandant.abweichungen)).toHaveLength(0);
  });

  it("T4: Optimieren (planVerbessern), Nachrechnen, Anwenden & Rückgängig bei 2.500 MA / 447 Teams (+ 320 multi-site)", () => {
    for (const multiSiteMode of /** @type {const} */ (["history", "einsatzbereiche"])) {
      const m = baueBetrieb2500({ multiSiteMode, forOptimize: true, conflicts: 20 });
      const basis = vorschlagBasis(m, YM);
      const opt = messen(`planVerbessern(2500 ${multiSiteMode}, 20 conflicts)`, () => planVerbessern(m, YM, { heute: HEUTE }));
      expect(opt.res.ok).toBe(true);
      expect(opt.res.partition).toMatchObject({ art: "einheiten", personen: MA });
      expect(opt.res.konflikte).toBe(20);
      expect(opt.res.aenderungen).toHaveLength(20);
      expect(opt.res.ungeprueft).toBe(0);
      expect(opt.res.aufwand.verbraucht).toBeLessThanOrEqual(VERBESSERN_AUFWAND_GESAMT);

      const ohneWirkung = opt.res.aenderungen.map(({ wirkung, ...x }) => x);
      const nr = messen(`verbesserungNachrechnen(2500 ${multiSiteMode})`, () => verbesserungNachrechnen(m, YM, ohneWirkung, { heute: HEUTE }));
      expect(nr.res.ok).toBe(true);
      expect(nr.res.wirkung.vorher.gesetz).toBe(20);
      expect(nr.res.wirkung.nachher.gesetz).toBe(0);

      /* Komponentenübergreifender Ersatz wird fail-closed abgelehnt */
      const fremd = { ...ohneWirkung[0], nachPersonId: m.personen[446].id };
      expect(verbesserungNachrechnen(m, YM, [fremd], { heute: HEUTE })).toEqual({
        ok: false,
        grund: "ergebnis_passt_nicht",
        pruefung: "bestand",
      });

      const ea = messen(`ersetzenAnwenden(2500 ${multiSiteMode})`, () =>
        ersetzenAnwenden(m, YM, ohneWirkung, KONTEXT, { benutzer: "MIT0001", basis, variante: "standard" }),
      );
      expect(ea.res.ok).toBe(true);
      const pa = patchAnwenden(m, ea.res.patch);
      expect(pa.ok).toBe(true);
      const rp = ersetzenRueckgaengigPruefen(pa.mandant, YM, ea.res.rueckgaengig, KONTEXT);
      expect(rp.ok).toBe(true);
      const ra = messen(`ersetzenRueckgaengigAnwenden(2500 ${multiSiteMode})`, () =>
        ersetzenRueckgaengigAnwenden(pa.mandant, YM, ea.res.rueckgaengig, KONTEXT, { benutzer: "MIT0001", variante: "standard" }),
      );
      expect(ra.res.ok).toBe(true);
      const restored = patchAnwenden(pa.mandant, ra.res.patch);
      expect(restored.ok).toBe(true);
      expect(restored.mandant.abweichungen).toEqual(m.abweichungen);
    }
  });

  it("T5: Worker-Pool unter realen 192/24 MB Heap-Limits (2.500 MA / 447 Teams) und SPEICHER_BUDGET-Nachweis", async () => {
    const k = planerPoolKonfiguration({});
    expect(k.bedarfMb).toBe(1882);
    expect(k.bedarfMb).toBeLessThanOrEqual(SPEICHER_BUDGET.containerMb);
    expect(k.bedarfMitPruefFadenMb).toBe(2090);
    expect(k.pruefFadenDefizitMb).toBe(42);

    const childCode = `
      import { rechenpoolErzeugen, ergebnisGroesse } from "./server/lib/planer-rechenpool.mjs";
      import { projektionFuerFaden } from "./server/lib/planer-auftrag.mjs";
      const f = JSON.parse(await new Promise((res, rej) => {
        const chunks = [];
        process.stdin.on("data", (c) => chunks.push(c));
        process.stdin.on("end", () => res(Buffer.concat(chunks).toString("utf8")));
        process.stdin.on("error", rej);
      }));
      const pool = rechenpoolErzeugen({
        grenzen: { worker: 1, speicherMb: 192, jungMb: 24, ergebnisMb: 8, laufzeitMs: 120000 },
      });
      const besitz = { raum: "w32-s4", mandantId: f.bestand.id, wer: "p:MIT0001" };
      const t0 = performance.now();
      try {
        const r = pool.einreihen({
          art: "vorschlag",
          besitz,
          bestand: projektionFuerFaden(f.bestand),
          ym: f.ym,
          heute: f.heute,
          optionen: { freigabe: true, sollOrientiert: true },
        });
        const e = await pool.warten(r.auftragId, besitz);
        const p = e?.ergebnis?.planer || null;
        process.stdout.write(JSON.stringify({
          ms: +(performance.now() - t0).toFixed(1),
          rssMb: +(process.memoryUsage().rss / 1048576).toFixed(1),
          zustand: e.zustand,
          code: e.code ?? null,
          status: p?.status ?? null,
          gesetzt: Array.isArray(p?.gesetzt) ? p.gesetzt.length : 0,
          hatAbweichungen: !!(p && Object.prototype.hasOwnProperty.call(p, "abweichungen")),
          ergebnisBytes: e?.ergebnis ? ergebnisGroesse(e.ergebnis, 16 * 1024 * 1024) : null,
          berichtFehler: e?.ergebnis?.berichtFehler ?? null,
        }));
      } finally {
        await pool.schliessen();
      }
    `;
    const m = baueBetrieb2500({ multiSiteMode: "history" });
    const proc = execFileAsync(process.execPath, ["--input-type=module", "-e", childCode], {
      cwd: WURZEL,
      env: { PATH: process.env.PATH || "" },
      maxBuffer: 16 * 1024 * 1024,
    });
    proc.child.stdin?.end(JSON.stringify({ ym: YM, heute: HEUTE, bestand: m }));
    const { stdout } = await proc;
    const erg = JSON.parse(stdout);
    console.log("[W32-S4] Worker 192/24 MB (2.500 MA):", erg);
    expect(erg.code).toBeNull();
    expect(erg.zustand).toBe("fertig");
    expect(erg.status).toBe("ok");
    expect(erg.gesetzt).toBeGreaterThan(0);
    expect(erg.gesetzt).toBeLessThanOrEqual(UEBERNAHME_GRENZE.eintraege);
    expect(erg.hatAbweichungen).toBe(false);
    expect(erg.berichtFehler).toBe(false);
    expect(erg.ergebnisBytes).toBeLessThan(8 * 1024 * 1024);
    expect(erg.rssMb).toBeLessThan(1024);
  });

  it("T6: einsatz-nachweis nachweiseErgaenzen O(N) bei 2.000 Einträgen", () => {
    const personen = new Set(Array.from({ length: MA }, (_, i) => `MIT${String(i + 1).padStart(4, "0")}`));
    const liste = Array.from({ length: 1000 }, (_, i) => ({
      id: `n-cur-${i}`,
      personId: `MIT${String((i % MA) + 1).padStart(4, "0")}`,
      startAm: "2027-01-10T06:00:00.000Z",
      endeAm: "2027-01-10T14:00:00.000Z",
      status: "erfasst",
      begruendung: "Synthetischer Eintrag",
    }));
    const gesichert = [
      ...Array.from({ length: 500 }, (_, i) => ({
        id: `n-ov-${i}`,
        personId: `MIT${String((i % MA) + 1).padStart(4, "0")}`,
        startAm: "2027-01-10T08:00:00.000Z",
        endeAm: "2027-01-10T16:00:00.000Z",
        status: "erfasst",
        begruendung: "Überlappt mit Bestand",
      })),
      ...Array.from({ length: 1000 }, (_, i) => ({
        id: `n-new-${i}`,
        personId: `MIT${String(((i + 1000) % MA) + 1).padStart(4, "0")}`,
        startAm: "2027-01-11T06:00:00.000Z",
        endeAm: "2027-01-11T14:00:00.000Z",
        status: "erfasst",
        begruendung: "Fehlend aus Sicherung",
      })),
    ];
    const r = messen("nachweiseErgaenzen(1000+1500)", () => nachweiseErgaenzen(liste, gesichert, { personen }));
    expect(r.res.ergaenzt).toBe(1000);
    expect(r.res.liste).toHaveLength(NACHWEISE_MAX);
    expect(r.ms).toBeLessThan(200);
  });
});
