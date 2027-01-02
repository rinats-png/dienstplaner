/* ==========================================================================
   W32-S8 — UI-Skalierung bei 2.500 MA / 131.083 Schichten (2 Monate)
   Prüft bit-exakte Parität der optimierten Datenpfade (vorschau, offene
   Schichten, abwMonateFuer, ausfallSzenario-Memo), DOM-Begrenzungen durch
   Listenfenster/Suchfilter sowie SSR-Laufzeitbudgets auf Desktop, Tablet
   und Mobilgeräten (ohne Browser, ohne Netz, ohne echte Personendaten).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { performance } from "node:perf_hooks";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { addDays, dim_, montag, pad } from "../src/regelwerk.js";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import {
  abwMonateFuer,
  ausfallSzenario,
  pruefen,
  vorschau,
  kontoPrognose,
  auslastung,
  wunschAm,
  rangGruende,
  hindernisBefunde,
  personTag,
} from "../src/lib/fachlogik.js";
import {
  ausschreibungKandidaten,
  ausschreibungLage,
  bewerbungenGeordnet,
  bewerbungsPunkte,
  darfSichBewerben,
  meineOffenenSchichten,
  offeneSchichten,
} from "../src/lib/offene-schichten.js";
import { imDienst } from "../server/lib/fachpruefung.mjs";
import { hindertVorschlag } from "../server/lib/engine/einsatz.mjs";
import { Monatsplan } from "../src/ansichten/monatsplan.jsx";
import * as MP from "../src/ansichten/monatsplan-personen.jsx";
import { Einsatzplan } from "../src/ansichten/einsatzplan.jsx";
import { Lagebild } from "../src/ansichten/lagebild.jsx";
import { Zeitachse } from "../src/ansichten/zeitachse.jsx";
import { Verteilung } from "../src/ansichten/verteilung.jsx";
import { Kompetenzen } from "../src/ansichten/kompetenzen.jsx";
import { Nachweise } from "../src/ansichten/nachweise.jsx";
import { Jahresansicht } from "../src/ansichten/jahresansicht.jsx";
import { JahresUebersicht } from "../src/komponenten/jahresuebersicht.jsx";
import { Personal } from "../src/ansichten/personal.jsx";
import { AntraegeGeteilt } from "../src/ansichten/antraegegeteilt.jsx";
import { Tauschboerse } from "../src/ansichten/tauschboerse.jsx";
import { OffeneSchichten } from "../src/ansichten/offeneschichten.jsx";
import { MHeute, MPlan, MAnliegen, MMehr } from "../src/ansichten/mobil.jsx";
import { Belastbarkeit } from "../src/ansichten/belastbarkeit.jsx";
import { TabletPersonalSplit } from "../src/tablet/TabletPersonalSplit.jsx";
import { Datenschutz } from "../src/ansichten/datenschutz.jsx";

const HEUTE = "2026-10-15";
const YM = "2026-10";
const YM2 = "2026-11";
const TARGET_SHIFTS = 131083;

const noop = () => {};
const akt = new Proxy({}, { get: () => noop });

const TAGE_OKT = Array.from({ length: dim_(2026, 9) }, (_, i) => `${YM}-${pad(i + 1)}`);
const TAGE_NOV = Array.from({ length: dim_(2026, 10) }, (_, i) => `${YM2}-${pad(i + 1)}`);
const TAGE_2M = [...TAGE_OKT, ...TAGE_NOV];

function baueMandantKlein() {
  const einheiten = [
    { id: "e0", name: "Station 1", kurz: "S1", farbe: "#1D4ED8", versatz: 0, standortId: "s0" },
    { id: "e1", name: "Station 2", kurz: "S2", farbe: "#047857", versatz: 1, standortId: "s0" },
  ];
  const dienstarten = [
    { id: "F", name: "Frühdienst", kurz: "F", start: "06:00", ende: "14:00", pause: 30, farbe: "#1D4ED8", mindest: { mo_do: 3, fr: 3, sa: 2, so: 2 }, mindestQual: { fk: 1 } },
    { id: "S", name: "Spätdienst", kurz: "S", start: "14:00", ende: "22:00", pause: 30, farbe: "#B45309", mindest: { mo_do: 2, fr: 2, sa: 2, so: 1 } },
    { id: "N", name: "Nachtdienst", kurz: "N", start: "22:00", ende: "06:00", pause: 30, farbe: "#4338CA", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
  ];
  const qualifikationen = [
    { id: "fk", name: "Fachkraft", kurz: "FK", gueltigMonate: 24, nachweisPflicht: true },
    { id: "eh", name: "Erste Hilfe", kurz: "EH", gueltigMonate: 24, nachweisPflicht: false },
  ];
  const kompetenzen = [
    { id: "k0", name: "Einweisung A", art: "geraet", wiederholungMonate: 12, pflichtFuer: ["F"], zugedacht: [] },
  ];
  const personen = Array.from({ length: 12 }, (_, i) => ({
    id: `p${i}`,
    vorname: `Vor${i}`,
    nachname: `Nach${i}`,
    funktion: i % 2 === 0 ? "Fachkraft" : "Helfer",
    rolle: i === 0 ? "leitung" : "mitarbeiter",
    bereich: i === 0 ? "ALLE" : `e${i % 2}`,
    status: "aktiv",
    eintritt: "2023-01-01",
    wochenstunden: 38.5,
    urlaubsanspruch: 30,
    imSchichtdienst: true,
    springer: i === 9,
    qualifikationen: i % 2 === 0 ? ["fk", "eh"] : ["eh"],
    qualNachweise: i === 2 ? [{ qualId: "fk", ablauf: "2026-01-01" }] : [{ qualId: "fk", ablauf: "2027-12-01" }],
    kompetenzNachweise: i % 3 === 0 ? [{ kompetenzId: "k0", ab: "2026-06-01", bis: "2027-06-01" }] : [],
    zugehoerigkeit: [{ ab: "2023-01-01", einheitId: `e${i % 2}` }],
  }));
  const abweichungen = {
    "p0|2026-10-18": "-",
    "p1|2026-10-18": "-",
    "p2|2026-10-19": "S",
    "p|pipe|2026-10-20": "F",
  };
  const abwesenheiten = [
    { id: "a1", personId: "p3", art: "urlaub", von: "2026-10-16", bis: "2026-10-20" },
  ];
  const anfragen = [
    { id: "q1", typ: "abwesenheit", art: "urlaub", personId: "p0", von: "2026-10-19", bis: "2026-10-23", status: "offen", erstellt: "2026-10-10" },
    { id: "q2", typ: "abwesenheit", art: "urlaub", personId: "p4", von: "2026-11-02", bis: "2026-11-06", status: "offen", erstellt: "2026-10-11" },
    { id: "q3", typ: "tausch", personId: "p1", partnerId: "p5", von: "2026-10-22", bis: "2026-10-22", status: "offen", partnerAntwort: "zugestimmt", erstellt: "2026-10-12" },
  ];
  const ausschreibungen = [
    {
      id: "aus1",
      datum: "2026-10-18",
      dienstId: "F",
      einheitId: "e0",
      status: "offen",
      bewerbungen: [
        { personId: "p0", zeit: "2026-10-14T10:00:00Z", text: "" },
        { personId: "p1", zeit: "2026-10-14T11:00:00Z", text: "" },
        { personId: "p9", zeit: "2026-10-14T12:00:00Z", text: "" },
      ],
    },
    { id: "aus2", datum: "2026-10-10", dienstId: "S", einheitId: "e0", status: "vergeben", vergebenAn: "p0", bewerbungen: [] },
  ];
  return {
    id: "w32-s8-klein",
    name: "Kleiner Betrieb",
    einheitLabel: "Station",
    bundesland: "BE",
    anker: "2026-01-05",
    zyklus: { tage: ["F", "F", "S", "S", "N", "-", "-"] },
    standorte: [{ id: "s0", name: "Nord", bundesland: "BE" }],
    einheiten,
    dienstarten,
    qualifikationen,
    kompetenzen,
    personen,
    abweichungen,
    abwesenheiten,
    erfassung: {},
    anfragen,
    ausschreibungen,
    nachrichten: [],
    einstellungen: { sollWochenstunden: 38.5, urlaubReferenz: 30, ausgleichGrenze: 40, ruhezeit: 11, planfreigabeAb: "2026-01-01" },
    freigaben: { "2026-10": { stand: 1, datum: "2026-09-25" } },
  };
}

function baueMandant2500({ einheitenAnzahl = 100, zielSchichten = TARGET_SHIFTS } = {}) {
  const standorte = [
    { id: "s0", name: "Nord", bundesland: "BE" },
    { id: "s1", name: "Süd", bundesland: "BY" },
    { id: "s2", name: "West", bundesland: "NW" },
  ];
  const einheiten = Array.from({ length: einheitenAnzahl }, (_, i) => ({
    id: `e${i}`,
    name: `Station ${i + 1}`,
    kurz: `S${i + 1}`,
    farbe: "#1D4ED8",
    versatz: i % 4,
    versatzTage: i % 7,
    standortId: `s${i % 3}`,
  }));
  const dienstarten = [
    { id: "F", name: "Frühdienst", kurz: "F", start: "06:00", ende: "14:00", pause: 30, farbe: "#1D4ED8", ort: "Haus A", mindest: { mo_do: 120, fr: 120, sa: 80, so: 80 }, mindestQual: { fk: 20 } },
    { id: "S", name: "Spätdienst", kurz: "S", start: "14:00", ende: "22:00", pause: 30, farbe: "#B45309", ort: "Haus A", mindest: { mo_do: 100, fr: 100, sa: 70, so: 70 } },
    { id: "N", name: "Nachtdienst", kurz: "N", start: "22:00", ende: "06:00", pause: 30, farbe: "#4338CA", ort: "Haus A", mindest: { mo_do: 50, fr: 50, sa: 50, so: 50 } },
  ];
  const qualifikationen = [
    { id: "fk", name: "Fachkraft", kurz: "FK", gueltigMonate: 24, nachweisPflicht: true },
    { id: "eh", name: "Erste Hilfe", kurz: "EH", gueltigMonate: 24, nachweisPflicht: true },
    { id: "bs", name: "Brandschutz", kurz: "BS", gueltigMonate: 12, nachweisPflicht: false },
  ];
  const kompetenzen = Array.from({ length: 8 }, (_, i) => ({
    id: `k${i}`,
    name: `Kompetenz ${i + 1}`,
    art: i % 2 === 0 ? "geraet" : "taetigkeit",
    wiederholungMonate: 12,
    pflichtFuer: i < 2 ? ["F"] : [],
    zugedacht: [],
  }));
  const personen = [];
  const abwesenheiten = [];
  const erfassung = Object.create(null);
  const schichtenCode = ["F", "S", "N"];
  for (let i = 0; i < 2500; i++) {
    const id = `p${i}`;
    const eid = `e${i % einheitenAnzahl}`;
    const quals = i % 3 === 0 ? ["fk", "eh", "bs"] : i % 2 === 0 ? ["fk", "eh"] : ["eh"];
    const qualNachweise = quals.map((qid) => ({
      qualId: qid,
      ablauf: i % 15 === 0 ? "2026-09-01" : i % 11 === 0 ? "2026-11-05" : "2027-09-01",
    }));
    const kompetenzNachweise = [];
    if (i % 4 === 0) kompetenzNachweise.push({ kompetenzId: "k0", ab: "2026-06-01", bis: "2027-06-01" });
    if (i % 5 === 0) kompetenzNachweise.push({ kompetenzId: "k1", ab: "2025-10-25", bis: "2026-10-25" });
    personen.push({
      id,
      vorname: `Vor${i}`,
      nachname: `Nach${i}`,
      funktion: i % 5 === 0 ? "Fachkraft" : "Mitarbeitende",
      rolle: i === 0 ? "leitung" : i < 5 ? "planer" : "mitarbeiter",
      bereich: i < 5 ? "ALLE" : eid,
      status: "aktiv",
      eintritt: "2022-01-01",
      austritt: null,
      wochenstunden: 38.5,
      urlaubsanspruch: 30,
      imSchichtdienst: true,
      qualifikationen: quals,
      qualNachweise,
      kompetenzNachweise,
      zugehoerigkeit: [{ ab: "2022-01-01", einheitId: eid }],
    });
    if (i % 5 === 0) {
      abwesenheiten.push({ id: `abw${i}`, personId: id, art: "urlaub", von: "2026-10-12", bis: "2026-10-16" });
    }
    for (let d = 1; d <= 12; d++) {
      if ((i + d) % 3 === 0) {
        erfassung[`${id}|2026-10-${pad(d)}`] = { start: "06:00", ende: "14:00", pause: 30, bestaetigt: true };
      }
    }
  }
  const abweichungen = Object.create(null);
  let count = 0;
  for (let ti = 0; ti < TAGE_2M.length && count < zielSchichten; ti++) {
    const d = TAGE_2M[ti];
    for (let i = 0; i < personen.length && count < zielSchichten; i++) {
      if (((i * 7 + ti * 13) % 100) < 90) {
        abweichungen[`p${i}|${d}`] = schichtenCode[(i + ti) % 3];
        count++;
      }
    }
  }
  const anfragen = [];
  for (let i = 0; i < 300; i++) {
    const pid = `p${i % 2500}`;
    const partnerId = `p${(i + 50) % 2500}`;
    const tag = `2026-10-${pad(16 + (i % 14))}`;
    if (i % 3 === 0) {
      anfragen.push({ id: `anq${i}`, typ: "tausch", personId: pid, partnerId: i % 6 === 0 ? partnerId : null, von: tag, bis: tag, status: "offen", partnerAntwort: i % 6 === 0 ? "zugestimmt" : undefined, erstellt: "2026-10-10", interessenten: i % 6 === 3 ? [`p${(i + 10) % 2500}`, `p${(i + 20) % 2500}`] : [] });
    } else if (i % 3 === 1) {
      anfragen.push({ id: `anq${i}`, typ: "abwesenheit", art: "urlaub", personId: pid, von: tag, bis: tag, status: i < 200 ? "offen" : "genehmigt", erstellt: "2026-10-08" });
    } else {
      anfragen.push({ id: `anq${i}`, typ: "einsatz", dienstId: "F", personId: pid, von: tag, bis: tag, status: "offen", erstellt: "2026-10-12" });
    }
  }
  const ausschreibungen = Array.from({ length: 80 }, (_, i) => ({
    id: `aus${i}`,
    datum: `2026-10-${pad(16 + (i % 14))}`,
    dienstId: schichtenCode[i % 3],
    einheitId: `e${i % einheitenAnzahl}`,
    status: i < 50 ? "offen" : "vergeben",
    vergebenAn: i >= 50 ? `p${i}` : null,
    bewerbungen: i < 50 ? [{ personId: `p${i + 10}`, zeit: "2026-10-14T10:00:00Z", text: "" }] : [],
  }));
  const nachrichten = Array.from({ length: 200 }, (_, i) => ({
    id: `n${i}`,
    personId: `p${i % 20}`,
    titel: `Mitteilung ${i}`,
    text: "Hinweis zum Dienstplan",
    gelesen: i % 2 === 0,
    zeit: "2026-10-14T08:00:00Z",
  }));
  return {
    id: "w32-s8-2500",
    name: "Klinikum 2500",
    einheitLabel: "Station",
    bundesland: "BE",
    anker: "2026-01-05",
    zyklus: { tage: ["F", "F", "S", "S", "N", "-", "-"] },
    standorte,
    einheiten,
    dienstarten,
    qualifikationen,
    kompetenzen,
    personen,
    abweichungen,
    abwesenheiten,
    erfassung,
    anfragen,
    ausschreibungen,
    nachrichten,
    einstellungen: { sollWochenstunden: 38.5, urlaubReferenz: 30, ausgleichGrenze: 40, ruhezeit: 11, planfreigabeAb: "2026-01-01" },
    freigaben: { "2026-10": { stand: 1, datum: "2026-09-25" }, "2026-11": { stand: 1, datum: "2026-10-01" } },
  };
}

function zaehleTags(html) {
  return {
    bytes: html.length,
    tr: (html.match(/<tr\b/g) || []).length,
    td: (html.match(/<td\b/g) || []).length,
    btn: (html.match(/<button\b/g) || []).length,
    option: (html.match(/<option\b/g) || []).length,
    tags: (html.match(/<[a-z]/gi) || []).length,
  };
}

function messe(label, fn) {
  const t0 = performance.now();
  const html = renderToStaticMarkup(fn());
  const ms = performance.now() - t0;
  const s = zaehleTags(html);
  console.log(`[W32-S8] ${label.padEnd(36)} ${ms.toFixed(1).padStart(8)} ms | tags=${String(s.tags).padStart(6)} tr=${String(s.tr).padStart(4)} td=${String(s.td).padStart(5)} btn=${String(s.btn).padStart(4)} opt=${String(s.option).padStart(4)} bytes=${s.bytes}`);
  return { ms, ...s, html };
}

/* Referenz-Implementierung für vorschau() (vor W32-S8) für bit-exakte Parität. */
function refVorschau(m, wochen = 8) {
  const start = montag(HEUTE);
  const offen = (Array.isArray(m.anfragen) ? m.anfragen : []).filter((a) => a && a.status === "offen" && a.typ === "abwesenheit");
  const mitAntraegen = {
    ...m,
    abwesenheiten: [
      ...(Array.isArray(m.abwesenheiten) ? m.abwesenheiten : []),
      ...offen.map((a) => ({ id: `p_${a.id}`, personId: a.personId, art: a.art, von: a.von, bis: a.bis, notiz: "beantragt" })),
    ],
  };
  const out = [];
  for (let w = 0; w < wochen; w++) {
    const von = addDays(start, w * 7);
    const bis = addDays(von, 6);
    const jetzt = pruefen(m, von, bis).filter((x) => x.art === "besetzung" || x.art === "qualifikation");
    const dann = pruefen(mitAntraegen, von, bis).filter((x) => x.art === "besetzung" || x.art === "qualifikation");
    const betroffen = offen.filter((a) => a.von <= bis && a.bis >= von);
    out.push({
      kw: w,
      von,
      bis,
      jetzt: jetzt.length,
      dann: dann.length,
      neu: Math.max(0, dann.length - jetzt.length),
      antraege: betroffen.length,
      status: dann.length > jetzt.length ? "danger" : jetzt.length ? "warn" : "ok",
    });
  }
  return { wochen: out, offen };
}

/* Referenz-Implementierung für offene-schichten.js (vor W32-S8). */
function refDarfSichBewerben(m, personId, a) {
  const p = m.personen.find((x) => x.id === personId);
  if (!p) return { darf: false, grund: "Person unbekannt" };
  if (a.status !== "offen") return { darf: false, grund: "nicht mehr offen" };
  if (a.datum < HEUTE) return { darf: false, grund: "liegt in der Vergangenheit" };
  if (!imDienst(p, a.datum)) return { darf: false, grund: "an diesem Tag nicht beschäftigt" };
  if ((a.bewerbungen || []).some((b) => b.personId === personId)) return { darf: false, grund: "bereits beworben" };
  const eigen = personTag(m, p, a.datum);
  if (eigen && eigen.dienstId && m.dienstarten.some((x) => x.id === eigen.dienstId))
    return { darf: false, grund: "an diesem Tag bereits eingeteilt" };
  const da = m.dienstarten.find((x) => x.id === a.dienstId);
  const bef = da ? hindernisBefunde(m, p, a.datum, da) : [];
  const sperre = bef.find((b) => b.sperrt);
  if (sperre) return { darf: false, grund: sperre.text, hindernisse: [sperre.text] };
  const hoechstzahl = bef.find((b) => b.regel === "maxDiensteWocheBetrieb");
  if (hoechstzahl) return { darf: false, grund: hoechstzahl.text, hindernisse: [hoechstzahl.text] };
  const h = bef.map((b) => b.text);
  const ohneWarnung = !bef.some(hindertVorschlag);
  return h.length ? { darf: true, hinweise: h, ohneWarnung } : { darf: true, ohneWarnung: true };
}

function refBewerbungsPunkte(m, p, a) {
  const ym = a.datum.slice(0, 7);
  let punkte = 0;
  const konto = kontoPrognose(m, p, ym);
  const alle = m.personen.filter((x) => imDienst(x, a.datum) && x.imSchichtdienst !== false);
  const konten = alle.map((x) => kontoPrognose(m, x, ym)).filter((k) => k !== null);
  const mittel = konten.reduce((s, k) => s + k, 0) / (konten.length || 1);
  if (konto !== null) punkte += Math.max(-40, Math.min(40, (mittel - konto) * 0.8));
  const letzte = (m.ausschreibungen || []).filter((x) => x.status === "vergeben" && x.vergebenAn === p.id && x.datum >= addDays(HEUTE, -90)).length;
  punkte -= letzte * 12;
  const w = wunschAm(m, p.id, a.datum);
  if (w && w.art === "moechte") punkte += 15;
  if (w && w.art === "lieber_nicht") punkte -= 25;
  if (p.springer) punkte += 20;
  const au = auslastung(m, p, ym);
  if (au.pct < 85) punkte += 10; else if (au.pct > 105) punkte -= 15;
  return Math.round(punkte * 10) / 10;
}

describe("W32-S8 Parität & Rückwärtskompatibilität kleiner Betriebe", () => {
  it("vorschau() liefert bit-exakt dieselben Wochenwerte wie pruefen()-Referenz (inkl. offener Anträge & ohne)", () => {
    mitTagesdatum(HEUTE, () => {
      const m = baueMandantKlein();
      expect(vorschau({ ...m }, 8)).toEqual(refVorschau({ ...m }, 8));
      const mLeer = { ...m, anfragen: [] };
      expect(vorschau({ ...mLeer }, 8)).toEqual(refVorschau({ ...mLeer }, 8));
      expect(vorschau({ ...m }, 0)).toEqual({ wochen: [], offen: m.anfragen.filter((a) => a.typ === "abwesenheit") });
    });
  });

  it("offene-schichten.js stimmt bit-exakt mit der .find()-Referenz überein", () => {
    mitTagesdatum(HEUTE, () => {
      const m = baueMandantKlein();
      const a = m.ausschreibungen[0];
      for (const p of m.personen) {
        expect(darfSichBewerben(m, p.id, a)).toEqual(refDarfSichBewerben(m, p.id, a));
        expect(bewerbungsPunkte(m, p, a)).toBe(refBewerbungsPunkte(m, p, a));
      }
      const probe = { ...a, status: "offen", bewerbungen: [] };
      let refM = 0, refP = 0, refW = 0;
      for (const p of m.personen) {
        if (!imDienst(p, a.datum) || p.imSchichtdienst === false) continue;
        const r = refDarfSichBewerben(m, p.id, probe);
        if (!r.darf) continue;
        if (r.ohneWarnung) { refM += 1; if ((r.hinweise || []).length > 0) refP += 1; } else refW += 1;
      }
      expect(ausschreibungKandidaten(m, a)).toEqual({ moeglich: refM, mitPruefhinweis: refP, mitWarnung: refW });
      const refGeordnet = (a.bewerbungen || []).map((b) => {
        const p = m.personen.find((x) => x.id === b.personId);
        return { ...b, person: p, gruende: rangGruende(m, { person: p }, a.datum, a.dienstId), punkte: refBewerbungsPunkte(m, p, a) };
      }).sort((x, y) => y.punkte - x.punkte);
      expect(bewerbungenGeordnet(m, a)).toEqual(refGeordnet);
      expect(ausschreibungLage(m, a).anzahl).toBe(refGeordnet.length);
      expect(meineOffenenSchichten(m, "p0").map((x) => x.id)).toEqual(
        offeneSchichten(m).filter((x) => refDarfSichBewerben(m, "p0", x).darf).map((x) => x.id),
      );
    });
  });

  it("abwMonateFuer() unterstützt Object.create(null), leere Objekte und Pipe-IDs", () => {
    const abw = Object.create(null);
    abw["p0|2026-10-05"] = "F";
    abw["p|9|2026-11-12"] = "S";
    const s = abwMonateFuer({ abweichungen: abw });
    expect(s.has("p0|2026-10")).toBe(true);
    expect(s.has("p|9|2026-11")).toBe(true);
    expect(s.size).toBe(2);
    expect(abwMonateFuer({ abweichungen: {} }).size).toBe(0);
    expect(abwMonateFuer({}).size).toBe(0);
  });

  it("kleine Betriebe (<= 60/80/200 MA) zeigen keine Fenster-/Suchleisten", () => {
    mitTagesdatum(HEUTE, () => {
      const m = baueMandantKlein();
      const sitz = { rolle: "leitung", mandant: m, person: m.personen[0] };
      const jHtml = renderToStaticMarkup(h(JahresUebersicht, { sitz, m, jahr: 2026, einheitId: "e0" }));
      expect(jHtml).not.toContain("listenfenster-leiste");
      const kHtml = renderToStaticMarkup(h(Kompetenzen, { sitz, akt, startOffen: "k0" }));
      expect(kHtml).not.toContain("listenfenster-leiste");
      const dHtml = renderToStaticMarkup(h(Datenschutz, { sitz, akt }));
      expect(dHtml).not.toContain("Personen für Datenauskunft filtern");
      expect(dHtml).not.toContain("Personen für Artikel 17 filtern");
      expect(dHtml).toContain('aria-label="Person für die Datenauskunft"');
      const lHtml = renderToStaticMarkup(h(Lagebild, { sitz, oeffneTag: noop, akt }));
      expect(lHtml).not.toContain("listenfenster-leiste");
      const aHtml = renderToStaticMarkup(h(AntraegeGeteilt, { sitz, akt }));
      expect(aHtml).not.toContain("listenfenster-leiste");
    });
  });

  it("ausfallSzenario() memoisiert wiederholte Aufrufe auf demselben Mandantenstand", () => {
    mitTagesdatum(HEUTE, () => {
      const m = baueMandantKlein();
      const r1 = ausfallSzenario(m, 0.2, 14);
      const r2 = ausfallSzenario(m, 0.2, 14);
      expect(r2).toBe(r1);
    });
  });

  it("Kompetenzen (!darfPflegen) filtert vor der Fensterung auf echte Inhaber ab Index >= 80 und zählt exakt", () => {
    mitTagesdatum(HEUTE, () => {
      const base = baueMandantKlein();
      const holderIndices = [85, 92, 100, 110, 119];
      const personen5 = Array.from({ length: 120 }, (_, i) => {
        const kompetenzNachweise = [];
        if (i === 85) kompetenzNachweise.push({ kompetenzId: "k0", ab: "2026-06-01", bis: "2027-06-01" }); // gueltig
        if (i === 92) kompetenzNachweise.push({ kompetenzId: "k0", ab: "2025-10-25", bis: "2026-10-25" }); // laeuft_ab
        if (i === 100) kompetenzNachweise.push({ kompetenzId: "k0", ab: "2025-09-01", bis: "2026-09-01" }); // abgelaufen
        if (i === 110) kompetenzNachweise.push({ kompetenzId: "k0", ab: "2026-09-01", bis: "2027-09-01" }); // gueltig
        if (i === 119) kompetenzNachweise.push({ kompetenzId: "k0", ab: "2026-06-01" }); // aus Frist 12 Mon. gueltig
        return {
          ...base.personen[i % base.personen.length],
          id: `rp${i}`,
          vorname: `Rvor${i}`,
          nachname: `Rnach${i}`,
          rolle: "mitarbeiter",
          bereich: "e0",
          kompetenzNachweise,
        };
      });
      const m5 = { ...base, personen: personen5 };
      const sitzRead = { rolle: "mitarbeiter", mandant: m5, person: personen5[0] };
      const html5 = renderToStaticMarkup(h(Kompetenzen, { sitz: sitzRead, akt, startOffen: "k0" }));
      for (const idx of holderIndices) {
        expect(html5).toContain(`Rnach${idx}, R.`);
      }
      expect(html5).not.toContain("Rnach0, R.");
      expect(html5).not.toContain("listenfenster-leiste");

      // > 80 echte Inhaber (90 Stück ab Index 20): Fensterleiste zählt echte Inhaber (90), nicht alle 120
      const personen90 = personen5.map((p, i) => ({
        ...p,
        kompetenzNachweise: i >= 20 && i < 110 ? [{ kompetenzId: "k0", ab: "2026-06-01", bis: "2027-06-01" }] : [],
      }));
      const m90 = { ...base, personen: personen90 };
      const sitzRead90 = { rolle: "mitarbeiter", mandant: m90, person: personen90[0] };
      const html90 = renderToStaticMarkup(h(Kompetenzen, { sitz: sitzRead90, akt, startOffen: "k0" }));
      expect(html90).toContain("80 von 90 Personen angezeigt");
      expect(html90).not.toContain("80 von 120 Personen angezeigt");

      // P3 OffeneSchichten: unbekannte personId in bewerbungen zählt nicht im Seitenleisten-Badge
      const mAus = {
        ...base,
        ausschreibungen: [
          {
            id: "aus-p3",
            datum: "2026-10-18",
            dienstId: "F",
            einheitId: "e0",
            status: "offen",
            bewerbungen: [
              { personId: "p0", zeit: "2026-10-14T10:00:00Z", text: "" },
              { personId: "ghost-missing", zeit: "2026-10-14T11:00:00Z", text: "" },
            ],
          },
        ],
      };
      const sitzLeit = { rolle: "leitung", mandant: mAus, person: mAus.personen[0] };
      const osHtml = renderToStaticMarkup(h(OffeneSchichten, { sitz: sitzLeit, akt, gehZu: noop }));
      expect(osHtml).toContain("1 Meldung");
      expect(osHtml).not.toContain("2 Meldungen");
    });
  });
});

describe("W32-S8 UI-Skalierung, DOM-Fensterung & Budgets (2.500 MA / 131.083 Schichten)", () => {
  it("hält DOM-Knotenzahlen, Fensterleisten und CI-feste Renderbudgets auf Desktop, Tablet & Mobil ein", () => {
    mitTagesdatum(HEUTE, () => {
      const m = baueMandant2500();
      expect(m.personen).toHaveLength(2500);
      expect(Object.keys(m.abweichungen)).toHaveLength(TARGET_SHIFTS);
      const sitzLeitung = { rolle: "leitung", mandant: m, person: m.personen[0] };
      const sitzMA = { rolle: "mitarbeiter", mandant: m, person: m.personen[10] };

      const m1 = baueMandant2500({ einheitenAnzahl: 1 });
      const sitz1 = { rolle: "leitung", mandant: m1, person: m1.personen[0] };
      const map = Object.fromEntries(m1.dienstarten.map((d) => [d.id, d]));

      const mp = messe("Monatsplan (100 Einh., default)", () => h(Monatsplan, { sitz: sitzLeitung, ym: YM, setYm: noop, oeffneTag: noop, akt, schmal: false }));
      const pz = messe("Personenzeilen (1x2500 MA)", () => h("table", null, h("tbody", null, h(MP.Personenzeilen, { m: m1, e: m1.einheiten[0], personen: m1.personen, tage: TAGE_OKT, map, d0: HEUTE, oeffneTag: noop, ym: YM, stunden: true }))));
      messe("Einsatzplan (100 Einh.)", () => h(Einsatzplan, { sitz: sitzLeitung, ym: YM, setYm: noop, akt, oeffnePerson: noop }));
      const ep1 = messe("Einsatzplan (1x2500 MA)", () => h(Einsatzplan, { sitz: sitz1, ym: YM, setYm: noop, akt, oeffnePerson: noop }));
      const lb = messe("Lagebild", () => h(Lagebild, { sitz: sitzLeitung, oeffneTag: noop, akt }));
      messe("Zeitachse (default Woche)", () => h(Zeitachse, { sitz: sitzLeitung, oeffneTag: noop, akt }));
      const vt = messe("Verteilung (default Diagramm)", () => h(Verteilung, { sitz: sitzLeitung, ym: YM }));
      messe("Kompetenzen (zu)", () => h(Kompetenzen, { sitz: sitzLeitung, akt }));
      const kp = messe("Kompetenzen (offen k0)", () => h(Kompetenzen, { sitz: sitzLeitung, akt, startOffen: "k0" }));
      const nw = messe("Nachweise", () => h(Nachweise, { sitz: sitzLeitung, akt }));
      messe("Jahresansicht (default)", () => h(Jahresansicht, { sitz: sitzLeitung, ym: YM, oeffnePerson: noop }));
      const ju = messe("JahresUebersicht (1x2500 MA)", () => h(JahresUebersicht, { sitz: sitz1, m: m1, jahr: 2026, einheitId: "e0" }));
      const pe = messe("Personal (default Liste)", () => h(Personal, { sitz: sitzLeitung, ym: YM, akt, oeffnePerson: noop }));
      const tp = messe("TabletPersonalSplit", () => h(TabletPersonalSplit, { sitz: sitzLeitung, ym: YM, oeffnePerson: noop }));
      const an = messe("AntraegeGeteilt", () => h(AntraegeGeteilt, { sitz: sitzLeitung, akt }));
      const tb = messe("Tauschboerse (Leitung)", () => h(Tauschboerse, { sitz: sitzLeitung, akt }));
      const os = messe("OffeneSchichten", () => h(OffeneSchichten, { sitz: sitzLeitung, akt, gehZu: noop }));
      const ds = messe("Datenschutz", () => h(Datenschutz, { sitz: sitzLeitung, akt }));
      const bl = messe("Belastbarkeit", () => h(Belastbarkeit, { sitz: sitzLeitung, akt, oeffneTag: noop }));
      const mhMa = messe("Mobil MHeute (MA)", () => h(MHeute, { sitz: sitzMA, akt, setTab: noop, oeffnen: noop }));
      const mhLt = messe("Mobil MHeute (Leitung)", () => h(MHeute, { sitz: sitzLeitung, akt, setTab: noop, oeffnen: noop }));
      const mpMa = messe("Mobil MPlan (MA)", () => h(MPlan, { sitz: sitzMA, akt, oeffnen: noop }));
      const maMa = messe("Mobil MAnliegen (MA)", () => h(MAnliegen, { sitz: sitzMA, akt, oeffnen: noop }));
      const mmMa = messe("Mobil MMehr (MA)", () => h(MMehr, { sitz: sitzMA, akt, oeffnen: noop, aufRechner: noop }));

      // DOM-Fensterung (verhindert DOM-Explosion bei 2.500 MA)
      expect(pz.tr).toBe(61);
      expect(ep1.tr).toBe(61);
      expect(pe.tr).toBe(81);
      expect(tp.tr).toBe(81);
      expect(nw.tr).toBe(61);

      expect(ju.tr).toBe(61);
      expect(ju.td).toBe(540);
      expect(ju.html).toContain("60 von 2500 Personen angezeigt");
      expect(ju.html).toContain('aria-live="polite"');

      expect(kp.btn).toBeLessThanOrEqual(95);
      expect(kp.html).toContain("80 von 2500 Personen angezeigt");

      expect(lb.tags).toBeLessThan(6500);
      expect(lb.html).toContain("80 von");
      expect(lb.html).toContain("listenfenster-leiste");

      expect(an.btn).toBeLessThanOrEqual(165);
      expect(an.html).toContain("80 von 267 Anträge angezeigt");

      expect(ds.option).toBeLessThanOrEqual(220);
      expect(ds.html).toContain('aria-label="Personen für Datenauskunft filtern"');
      expect(ds.html).toContain('aria-label="Personen für Artikel 17 filtern"');
      expect(ds.html).toContain("Suche eingrenzen.");

      expect(tb.html).toContain("listenfenster-leiste");

      // Großzügige, CI-stabile Obergrenzen gegen O(N²)-Rückfall
      expect(an.ms).toBeLessThan(1500);       // Baseline: 17.714 ms
      expect(os.ms).toBeLessThan(1000);       // Baseline:  1.107 ms (jetzt ~90 ms)
      expect(kp.ms).toBeLessThan(200);        // Baseline:    127 ms / 2.506 Buttons (jetzt ~10 ms / 88 Buttons)
      expect(nw.ms).toBeLessThan(300);        // Baseline:     61 ms
      expect(tb.ms).toBeLessThan(500);        // Baseline:     93 ms
      expect(vt.ms).toBeLessThan(1500);       // Baseline:    380 ms
      expect(ju.ms).toBeLessThan(4000);       // Compute-bound; DOM 30.048 -> 772 Tags
      expect(mp.ms).toBeLessThan(8000);       // server/lib/engine/befunde.mjs pruefen(31d)
      expect(lb.ms).toBeLessThan(8000);       // server/lib/engine/befunde.mjs pruefen(14d)
      expect(bl.ms).toBeLessThan(15000);      // 4× ausfallSzenario
      expect(mhMa.ms).toBeLessThan(200);
      expect(mhLt.ms).toBeLessThan(1000);
      expect(mpMa.ms).toBeLessThan(200);
      expect(maMa.ms).toBeLessThan(1000);
      expect(mmMa.ms).toBeLessThan(200);

      // Crystal-1.5/1.6 Grundverträge bleiben erhalten
      expect(ds.html).toContain('aria-label="Person für die Datenauskunft"');
      expect(lb.html).toContain("Heute im Dienst");
      expect(os.html).toContain("Offene Schichten");
    });
  }, 120000);
});
