#!/usr/bin/env node
/* ==========================================================================
   PERFORMANCE 2027 — Deterministischer Multi-Scale-Betriebsgenerator

   Erzeugt vollständig synthetische, seedbare, datenschutzfreie Testbetriebe
   ohne reale Daten für alle 19 Mitarbeitergrößen, 6 Standortstrukturen und
   7 Historien-Spannen inkl. Streaming-/On-Demand-Modus für 10 000–50 000 MA.

   Aufruf (Schnellcheck):
     node werkzeug/perf-referenz/betrieb-generator.mjs --ma 500 --standorte 4 --historie 1m
   ========================================================================== */
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const STANDARD_SEED = 20270101;
export const MITARBEITER_GROESSEN = Object.freeze([
  1, 10, 25, 50, 99, 100, 101, 199, 200, 201, 499, 500, 501, 1000, 2500, 5000, 10000, 25000, 50000,
]);
export const STANDORT_STRUKTUREN = Object.freeze([1, 2, 4, 10, 50, 100]);
export const HISTORIEN_SPANNE = Object.freeze(["1d", "1m", "6m", "1y", "3y", "5y", "10y"]);
export const HISTORIE_TAGE = Object.freeze({
  "1d": 1,
  "1m": 31,
  "6m": 183,
  "1y": 365,
  "3y": 1096,
  "5y": 1826,
  "10y": 3652,
});

const ABW_ARTEN = Object.freeze(["urlaub", "krank", "schulung", "elternzeit", "sonderurlaub", "frei", "ausgleich"]);
const BESCHAEFTIGUNG = Object.freeze(["vollzeit", "teilzeit", "minijob"]);
const LAENDER = Object.freeze(["NW", "BY", "BE", "BW", "HE", "HH", "SN"]);
const ZYKLUS_STANDARD = Object.freeze(["F", "F", "F", "S", "S", "N", "N", "-", "-", "-"]);

/** Deterministischer PRNG (Mulberry32) — kein Math.random(). */
export function prng(seed = STANDARD_SEED) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Addiert `delta` Tage auf ein ISO-Datum (UTC, schaltjahrsicher). */
export function isoPlusTage(datum, delta) {
  const [y, m, d] = datum.split("-").map(Number);
  const ms = Date.UTC(y, m - 1, d) + delta * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

/** Wählt eine passende Standortzahl, falls nicht explizit vorgegeben. */
export function standardStandorteFuer(maAnzahl) {
  if (maAnzahl <= 25) return 1;
  if (maAnzahl <= 100) return 2;
  if (maAnzahl <= 500) return 4;
  if (maAnzahl <= 2500) return 10;
  if (maAnzahl <= 10000) return 50;
  return 100;
}

/**
 * Streaming-Generator für Kalendertage einer Historien-Spanne (keine Voll-Allokation im RAM).
 * Endet am `stichtag` (inklusive), umfasst bei >= 1y automatisch DST-Wechsel & ab 3y Schaltjahre.
 * @param {keyof typeof HISTORIE_TAGE} [historie]
 * @param {string} [stichtag]
 */
export function* historieTageStream(historie = "1m", stichtag = "2026-12-31") {
  const tage = HISTORIE_TAGE[historie];
  if (!tage) throw new Error(`Unbekannte Historie: ${String(historie)}`);
  const start = isoPlusTage(stichtag, -(tage - 1));
  const [y, m, d] = start.split("-").map(Number);
  let ms = Date.UTC(y, m - 1, d);
  for (let i = 0; i < tage; i += 1) {
    yield new Date(ms).toISOString().slice(0, 10);
    ms += 86_400_000;
  }
}

/** Baut Standorte, OEs (Einheiten) & Leitungs-/Planer-Struktur. */
export function baueStruktur(maAnzahl, standortAnzahl) {
  const sCount = Math.max(1, Math.min(standortAnzahl, Math.max(1, maAnzahl)));
  const standorte = [];
  const einheiten = [];
  const oeJeStandort = sCount >= 50 ? 2 : sCount >= 10 ? 2 : 3;
  for (let s = 0; s < sCount; s += 1) {
    const sid = `st-${String(s + 1).padStart(3, "0")}`;
    const land = LAENDER[s % LAENDER.length];
    standorte.push({ id: sid, name: `Standort ${s + 1}`, land });
    for (let o = 0; o < oeJeStandort; o += 1) {
      const eid = `e-${String(s + 1).padStart(3, "0")}-${o + 1}`;
      einheiten.push({
        id: eid,
        name: `OE ${s + 1}.${o + 1}`,
        standortId: sid,
        land,
        versatz: (s + o) % ZYKLUS_STANDARD.length,
        bereiche: [
          { id: `b-${eid}-1`, name: `Bereich ${s + 1}.${o + 1}.A`, soll: { F: 2, S: 2, N: 1 } },
          { id: `b-${eid}-2`, name: `Bereich ${s + 1}.${o + 1}.B`, soll: { F: 1, S: 1, N: 1 } },
        ],
      });
    }
  }
  return { standorte, einheiten };
}

/**
 * Erzeugt genau eine synthetische Person (Streaming-fähig, O(1) RAM).
 * @param {number} i 0-basierter Index
 * @param {{ rand: () => number, standorte: any[], einheiten: any[], stichtag: string, maAnzahl: number }} ctx
 */
export function erzeugePerson(i, { rand, standorte, einheiten, stichtag }) {
  const pid = `p-${String(i + 1).padStart(6, "0")}`;
  const r = rand();
  const beschaeftigung = r < 0.62 ? BESCHAEFTIGUNG[0] : r < 0.88 ? BESCHAEFTIGUNG[1] : BESCHAEFTIGUNG[2];
  const wochenstunden = beschaeftigung === "vollzeit" ? (i % 2 === 0 ? 38.5 : 40) : beschaeftigung === "teilzeit" ? (20 + (i % 3) * 5) : 10;
  const einheit = einheiten[i % einheiten.length];
  const standortUebergreifend = standorte.length > 1 && i % 17 === 0;
  const statusRoll = rand();
  const status = statusRoll < 0.90 ? "aktiv" : statusRoll < 0.96 ? "inaktiv" : "archiviert";
  const rolle = i === 0 ? "leitung"
    : i % 100 === 1 ? "planer"
      : i % 50 === 2 ? "subplaner"
        : i % 25 === 3 ? "sv"
          : i % 200 === 4 ? "br"
            : "ma";

  const eintrittsJahreZurueck = 1 + (i % 9);
  const eintritt = `${2026 - eintrittsJahreZurueck}-${String((i % 12) + 1).padStart(2, "0")}-01`;
  const austritt = status === "archiviert" ? isoPlusTage(stichtag, -(30 + (i % 180))) : undefined;

  const qs = i % 3 === 0 ? ["pfk-ex", "q-eh"] : i % 3 === 1 ? ["pa-1j", "q-hyg"] : i % 10 === 2 ? ["bk-43b"] : ["so-hw"];
  const ablaufTag = i % 11 === 0 ? "2026-10-01" : i % 7 === 0 ? "2026-12-28" : "2027-12-31";
  const nachweise = {};
  if (qs[0] === "pfk-ex") nachweise["pfk-ex"] = { ablauf: ablaufTag };
  if (qs.includes("q-eh")) nachweise["q-eh"] = { ablauf: i % 9 === 0 ? "2026-09-15" : "2027-08-31" };

  const teilzeit = beschaeftigung === "teilzeit"
    ? (i % 2 === 0 ? { aktiv: true, modus: "quote", quote: Math.round((wochenstunden / 38.5) * 100) / 100 } : { aktiv: true, modus: "wochentage", wochentage: [0, 1, 2, 3] })
    : undefined;

  const p = {
    id: pid,
    vorname: `Synth${i + 1}`,
    nachname: `Muster${i + 1}`,
    rolle,
    status,
    beschaeftigung,
    wochenstunden,
    eintritt,
    ...(austritt ? { austritt } : {}),
    einheitId: einheit.id,
    standortId: einheit.standortId,
    ...(standortUebergreifend ? { einsatzStandorte: [einheit.standortId, standorte[(i + 1) % standorte.length].id] } : {}),
    geburtstag: `19${65 + (i % 38)}-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}`,
    qualifikationen: qs,
    nachweise,
    kompetenzNachweise: i % 5 === 0 ? [] : [{ kompetenzId: "k-anl-01-bed", ab: "2026-01-15", bis: ablaufTag }],
    ...(teilzeit ? { teilzeit } : {}),
    einschraenkungen: i % 20 === 0 ? { keineNacht: true } : i % 25 === 0 ? { maxDiensteWoche: 5 } : {},
    ...(status === "archiviert" ? { anonym: true } : {}),
    ...(i % 15 === 0 ? { stundenkontoSaldo: Math.round((rand() * 40 - 15) * 10) / 10 } : {}),
  };
  return p;
}

/**
 * Streaming-Generator über alle `maAnzahl` Personen (konstanter Speicher für 10k–50k MA).
 * @param {number} maAnzahl
 * @param {{ seed?: number, standorte?: number, stichtag?: string }} [opts]
 */
export function* personenStream(maAnzahl, opts = {}) {
  const seed = opts.seed ?? STANDARD_SEED;
  const stichtag = opts.stichtag ?? "2026-12-31";
  const standortAnzahl = opts.standorte ?? standardStandorteFuer(maAnzahl);
  const rand = prng(seed + maAnzahl * 31 + standortAnzahl * 7);
  const { standorte, einheiten } = baueStruktur(maAnzahl, standortAnzahl);
  for (let i = 0; i < maAnzahl; i += 1) {
    yield erzeugePerson(i, { rand, standorte, einheiten, stichtag, maAnzahl });
  }
}

/**
 * Erzeugt einen vollständigen deterministischen Testbetrieb für die Kern- und Modul-Benchmarks.
 * Bei >= 10 000 MA reduziert `kompakt` automatisch dichte Tages-Maps auf repräsentative
 * Stichproben, damit 10k/25k/50k-Proben deterministisch und RAM-schonend bleiben.
 * @param {number} maAnzahl
 * @param {{ seed?: number, standorte?: number, historie?: keyof typeof HISTORIE_TAGE, stichtag?: string, kompakt?: boolean }} [opts]
 */
export function erzeugeBetrieb(maAnzahl, opts = {}) {
  if (!Number.isInteger(maAnzahl) || maAnzahl <= 0) throw new Error(`Ungültige MA-Anzahl: ${String(maAnzahl)}`);
  const seed = opts.seed ?? STANDARD_SEED;
  const historie = opts.historie ?? "1m";
  if (!HISTORIE_TAGE[historie]) throw new Error(`Unbekannte Historie: ${String(historie)}`);
  const stichtag = opts.stichtag ?? "2026-12-31";
  const standortAnzahl = opts.standorte ?? standardStandorteFuer(maAnzahl);
  const kompakt = opts.kompakt ?? (maAnzahl >= 10_000 || HISTORIE_TAGE[historie] > 365);

  const rand = prng(seed + maAnzahl * 31 + standortAnzahl * 7 + HISTORIE_TAGE[historie]);
  const { standorte, einheiten } = baueStruktur(maAnzahl, standortAnzahl);

  const dienstarten = [
    { id: "F", kurz: "F", name: "Frühdienst", start: "06:00", ende: "14:30", pause: 30, soll: Math.max(1, Math.floor(maAnzahl * 0.25)), mindestQual: { "pfk-ex": Math.max(1, Math.floor(maAnzahl * 0.08)) }, fachkraftQuote: 50 },
    { id: "S", kurz: "S", name: "Spätdienst", start: "14:00", ende: "22:30", pause: 30, soll: Math.max(1, Math.floor(maAnzahl * 0.22)), mindestQual: { "pfk-ex": Math.max(1, Math.floor(maAnzahl * 0.06)) }, fachkraftQuote: 50 },
    { id: "N", kurz: "N", name: "Nachtdienst", start: "22:00", ende: "06:30", pause: 30, soll: Math.max(1, Math.floor(maAnzahl * 0.12)), mindestQual: { "pfk-ex": Math.max(1, Math.floor(maAnzahl * 0.04)) }, fachkraftQuote: 50 },
    { id: "G", kurz: "G", name: "Geteilter Dienst", start: "07:00", ende: "10:30", pause: 0, zweiterAbschnitt: { start: "16:30", ende: "21:30", pause: 0 }, soll: 0 },
  ];

  const qualifikationen = [
    { id: "pfk-ex", name: "Examinierte Pflegefachkraft", fachkraft: true, nachweisPflicht: true },
    { id: "pa-1j", name: "Pflegeassistenz 1-jährig", fachkraft: false },
    { id: "bk-43b", name: "Betreuungskraft § 43b SGB XI", fachkraft: false, grundlage: "§ 43b SGB XI" },
    { id: "q-eh", name: "Erste Hilfe", fachkraft: false, nachweisPflicht: true },
    { id: "q-hyg", name: "Hygiene", fachkraft: false },
    { id: "so-hw", name: "Hauswirtschaft", fachkraft: false },
  ];

  const pflegeNiveaus = [
    { id: "n-fk", name: "Fachkraft", gruppe: "fachkraft", versorgung: "vollstationaer", qualifikationen: ["pfk-ex"] },
    { id: "n-pa", name: "Assistenz", gruppe: "assistenz", versorgung: "vollstationaer", qualifikationen: ["pa-1j"] },
    { id: "n-bk", name: "Betreuung", gruppe: "betreuung", versorgung: "vollstationaer", qualifikationen: ["bk-43b"] },
    { id: "n-so", name: "Sonstige", gruppe: "sonstige", versorgung: "vollstationaer", qualifikationen: ["so-hw"] },
  ];

  const personen = [];
  const abwesenheiten = [];
  const abweichungen = {};
  const bereitschaft = {};
  const bereichsPlan = {};
  const postenPlan = {};
  const rotationen = {};
  const funktionsPlan = {};
  const planversionen = [
    { id: "pv-1", monat: "2026-12", stand: 1, erstellt: "2026-11-20T09:00:00Z", status: "freigegeben" },
    { id: "pv-2", monat: "2026-12", stand: 2, erstellt: "2026-11-28T14:30:00Z", status: "veroeffentlicht" },
  ];
  const schichttausch = [];
  const verlaeufe = [];
  const stundenkontoBuchungen = [];

  const betriebsmittel = [
    {
      id: "anl-01",
      name: "Anlage 1",
      art: "anlage",
      grundlage: "GB-2026-01",
      mindestBesetzung: { F: Math.min(99, Math.max(1, Math.floor(maAnzahl * 0.05))), S: Math.min(99, Math.max(1, Math.floor(maAnzahl * 0.04))) },
      laufzeit: { wochentage: [true, true, true, true, true, true, false], ausnahmen: [{ datum: "2026-12-25", laeuft: false }, { datum: "2026-03-29", laeuft: true }] },
    },
  ];
  const kompetenzen = [
    { id: "k-anl-01-bed", name: "Bedienung Anlage 1", art: "geraet", betriebsmittelId: "anl-01", wiederholungMonate: 12, befaehigtePerson: false },
  ];
  const objekte = standorte.slice(0, Math.min(standorte.length, 10)).map((st, idx) => ({
    id: `obj-${idx + 1}`,
    name: `Objekt ${idx + 1}`,
    standortId: st.id,
    posten: [
      { id: `po-${idx + 1}-1`, name: `Pforte ${idx + 1}`, soll: { F: 2, S: 2, N: 1 }, qualifikationen: ["q-eh"] },
      { id: `po-${idx + 1}-2`, name: `Streife ${idx + 1}`, soll: { F: 1, S: 1, N: 1 }, qualifikationen: ["q-eh"] },
    ],
  }));
  const funktionsbereiche = [
    { id: "fb-op", name: "OP", soll: { F: 2, S: 1, N: 1 }, qualifikationen: ["pfk-ex"] },
    { id: "fb-an", name: "Anästhesie", soll: { F: 1, S: 1, N: 1 }, qualifikationen: ["pfk-ex"] },
  ];

  const dichtLimit = kompakt ? Math.min(maAnzahl, 500) : maAnzahl;
  const monatsTage = Math.min(31, HISTORIE_TAGE[historie]);
  const fensterStart = isoPlusTage(stichtag, -(monatsTage - 1));
  const abwSchritt = maAnzahl <= 500 ? 10 : maAnzahl <= 5000 ? 15 : 50;

  for (let i = 0; i < maAnzahl; i += 1) {
    const p = erzeugePerson(i, { rand, standorte, einheiten, stichtag, maAnzahl });
    personen.push(p);

    if (i % abwSchritt === 0) {
      const art = ABW_ARTEN[(i / abwSchritt) % ABW_ARTEN.length | 0];
      const von = isoPlusTage(fensterStart, i % Math.max(1, monatsTage - 4));
      const bis = isoPlusTage(von, art === "elternzeit" ? 90 : art === "urlaub" ? 5 : 2);
      abwesenheiten.push({ id: `abw-${i}`, personId: p.id, art, von, bis, status: "genehmigt" });
    }

    if (i < dichtLimit) {
      const d1 = isoPlusTage(fensterStart, i % monatsTage);
      const d2 = isoPlusTage(fensterStart, (i + 1) % monatsTage);
      abweichungen[`${p.id}|${d1}`] = i % 3 === 0 ? "F" : i % 3 === 1 ? "S" : "N";
      if (i % 8 === 0) {
        bereitschaft[`${p.id}|${d1}`] = { stufe: "bd-1", beginn: "18:00", ende: "06:00", inanspruchnahmen: [{ von: "20:00", bis: "22:00" }] };
      }
      if (i % 12 === 0 && maAnzahl <= 5000) {
        const oid = objekte[i % objekte.length];
        bereichsPlan[`${p.id}|${d1}`] = einheiten[i % einheiten.length].bereiche[0].id;
        postenPlan[`${p.id}|${d1}`] = oid.posten[0].id;
        funktionsPlan[`${p.id}|${d1}`] = funktionsbereiche[i % funktionsbereiche.length].id;
        rotationen[`re-${p.id}|${d1}`] = { id: `re-${p.id}`, personId: p.id, art: "einsatz", einheitId: einheiten[(i + 1) % einheiten.length].id, von: d1, bis: d2 };
      }
      if (i % 40 === 0 && i + 1 < maAnzahl) {
        schichttausch.push({ id: `st-${i}`, datum: d1, vonPerson: p.id, anPerson: `p-${String(i + 2).padStart(6, "0")}`, status: "bestaetigt" });
      }
      if (i % 30 === 0) {
        verlaeufe.push({ id: `v-${i}`, personId: p.id, datum: d1, art: "dienstplan", zuschlag: i % 2 === 0 ? "nacht" : "wochenende" });
        stundenkontoBuchungen.push({ id: `bk-${i}`, personId: p.id, datum: d1, minuten: i % 2 === 0 ? 120 : -60, grund: i % 2 === 0 ? "ueberstunden" : "freizeitausgleich" });
      }
    }
  }

  /* Sondertermine (DST-Übergänge, Schaltjahr-Marker, Feiertage) als explizite Szenario-Metadaten */
  const sondertermine = {
    dstStart: "2026-03-29",
    dstEnde: "2026-10-25",
    schaltjahrTag: "2024-02-29",
    feiertage: ["2026-12-25", "2026-12-26", "2026-01-01"],
  };

  const wachbuch = {};
  const wbCount = Math.min(200, Math.max(4, Math.floor(dichtLimit / 5)));
  for (let w = 0; w < wbCount; w += 1) {
    const id = `wb-${String(w + 1).padStart(4, "0")}`;
    const tag = isoPlusTage(fensterStart, w % monatsTage);
    wachbuch[`${id}|${tag}`] = {
      id,
      datum: tag,
      uhrzeit: `${String(6 + (w % 16)).padStart(2, "0")}:15`,
      objektId: objekte[w % objekte.length].id,
      art: w % 2 === 0 ? "kontrollgang" : "hinweis",
      text: `Synthetischer Eintrag ${w + 1}`,
      einheitId: einheiten[0].id,
      vonId: personen[0].id,
      erfasst: `${tag}T12:00:00Z`,
    };
  }

  const schichtGroesse = Math.ceil(maAnzahl / 3);
  const mandant = {
    id: `p2027-${maAnzahl}-s${standortAnzahl}-${historie}`,
    pakete: ["pflege", "klinik", "sicherheit", "industrie"],
    anker: "2026-01-01",
    zyklus: { tage: [...ZYKLUS_STANDARD] },
    standorte,
    einheiten,
    dienstarten,
    qualifikationen,
    pflegeNiveaus,
    betriebsmittel,
    kompetenzen,
    objekte,
    funktionsbereiche,
    personen,
    abwesenheiten,
    abweichungen,
    unterschreitungen: [],
    aufgaben: [{ id: "auf-1", name: "Pflegeplanung", dienstarten: ["F", "S"], qualifikationen: ["pfk-ex"] }],
    bereitschaftStufen: [{ id: "bd-1", name: "Stufe I", art: "bereitschaft", faktor: 0.25, quelle: "TV-Ref" }],
    bereitschaft,
    bereichsPlan,
    postenPlan,
    rotationen,
    funktionsPlan,
    wachbuch,
    planversionen,
    schichttausch,
    verlaeufe,
    stundenkontoBuchungen,
    sondertermine,
    einstellungen: {
      maxFolge: 6,
      maxNachtFolge: 3,
      maxUrlaubJeEinheit: Math.max(3, Math.ceil(maAnzahl / (einheiten.length * 4))),
      ruhezeit: { stunden: 11 },
      branchenmodule: {
        pflegequal: {
          an: true,
          parameter: {
            mindestFachkraefte: Math.min(200, Math.max(2, Math.floor(schichtGroesse * 0.45))),
            mindestPflegekraefte: Math.min(200, Math.max(4, Math.floor(schichtGroesse * 0.78))),
          },
        },
        bereitschaftsdienst: { an: true, parameter: { hoechstArbeitszeitStunden: 48, hoechstArbeitszeitGrundlage: "TV-Ref" } },
        geteilterdienst: { an: true, parameter: { maxSpanneStunden: 14 } },
        anlagen: { an: true },
        maschinenqual: { an: true },
        bereichsplan: { an: true },
        rotation: { an: true },
        posten: { an: true },
        funktionsdienst: { an: true },
      },
    },
    meta: {
      seed,
      maAnzahl,
      standortAnzahl,
      historie,
      historieTage: HISTORIE_TAGE[historie],
      stichtag,
      kompakt,
      synthetisch: true,
    },
  };

  return mandant;
}

/** Kompakte Strukturstatistik & Prüfsumme über einen erzeugten Betrieb. */
export function betriebStatistik(m) {
  const rollen = {};
  const status = {};
  const beschaeftigung = {};
  let standortuebergreifend = 0;
  for (let i = 0; i < m.personen.length; i += 1) {
    const p = m.personen[i];
    rollen[p.rolle] = (rollen[p.rolle] || 0) + 1;
    status[p.status] = (status[p.status] || 0) + 1;
    beschaeftigung[p.beschaeftigung] = (beschaeftigung[p.beschaeftigung] || 0) + 1;
    if (Array.isArray(p.einsatzStandorte) && p.einsatzStandorte.length > 1) standortuebergreifend += 1;
  }
  const h = createHash("sha256").update(JSON.stringify({
    id: m.id,
    n: m.personen.length,
    s: m.standorte.length,
    e: m.einheiten.length,
    abw: m.abwesenheiten.length,
    first: m.personen[0] ? m.personen[0].id : null,
    last: m.personen[m.personen.length - 1] ? m.personen[m.personen.length - 1].id : null,
    rollen,
    status,
    beschaeftigung,
  })).digest("hex");
  return {
    id: m.id,
    personen: m.personen.length,
    standorte: m.standorte.length,
    einheiten: m.einheiten.length,
    standortuebergreifend,
    abwesenheiten: m.abwesenheiten.length,
    abweichungen: Object.keys(m.abweichungen).length,
    rollen,
    status,
    beschaeftigung,
    kompakt: m.meta.kompakt,
    sha256: h,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  let ma = 500;
  let standorte;
  let historie = "1m";
  let seed = STANDARD_SEED;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--ma" && args[i + 1]) ma = Number(args[++i]);
    else if (args[i] === "--standorte" && args[i + 1]) standorte = Number(args[++i]);
    else if (args[i] === "--historie" && args[i + 1]) historie = args[++i];
    else if (args[i] === "--seed" && args[i + 1]) seed = Number(args[++i]);
  }
  const t0 = performance.now();
  const m = erzeugeBetrieb(ma, { seed, standorte, historie });
  const ms = Math.round((performance.now() - t0) * 100) / 100;
  const st = betriebStatistik(m);
  process.stdout.write(JSON.stringify({ erstellungMs: ms, rssMb: Math.round(process.memoryUsage().rss / 1048576 * 10) / 10, ...st }, null, 2) + "\n");
}
