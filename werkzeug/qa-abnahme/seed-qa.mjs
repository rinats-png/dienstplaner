#!/usr/bin/env node
/* ==========================================================================
   W62 QA-ABNAHME — Deterministischer Seeder für die isolierte QA-Testumgebung

   Erzeugt eine vollständig isolierte, server-ladbare QA-Datenablage mit genau
   einem QA-Raum (`qa-abnahme`) und sieben synthetischen Betrieben:
     - qa-leer-2026 (0 MA, vollständig leer, Tarif basis)
     - qa-sicherheit-99 (99 aktive MA, Sicherheit, Tarif basis, §-34a gültig)
     - qa-pflege-199 (199 aktive MA = 100 + 99, Pflege, Tarif pro / Business 199 €)
     - qa-klinik-499 (499 aktive MA, Klinik, Tarif enterprise, 12/12 Module)
     - qa-industrie-1000 (1.000 aktive MA, Industrie, 5 Werke, individuelles Angebot)
     - qa-referenz-75 (75 aktive MA = 5×14+5 Reserve, 41 h/Woche, §-34a gültig)
     - qa-referenz-75-negativ (75 aktive MA, §-34a fehlend/abgelaufen, fail-closed)
   sowie exakt 10 getrennten temporären Rollen (inkl. isoliertem QA-Testbetreiber;
   0 Produktionsrechte).

   Sicherheit (fail-closed):
   - Zielpfad Pflicht (`--ziel <pfad>`).
   - Lehnt `/opt/apps/centric-dienstplanung`, jeden Pfad mit
     `centric-dienstplanung` (auch über Symlinks), Systemverzeichnisse,
     Produktions-Hosts in `CENTRIC_BASIS` und nicht-leere fremde Verzeichnisse
     strikt ab (Exit 3, nichts geschrieben).
   - Zugangscodes werden ausschließlich zur Laufzeit zufällig erzeugt
     (`crypto.randomBytes`), nie fest einprogrammiert und nie ins Repo
     geschrieben. Die Klartext-Ausgabe erfolgt nur in eine Datei mit
     Dateirechten 0600 (`--zugaenge <pfad>`, außerhalb des Repos).
   - Ausschließlich synthetische Daten (Adressen `@example.invalid`,
     Personalnummern `QAL-*`/`QAS-*`/`QAP-*`/`QAK-*`/`QAI-*`/`QAR-*`/`QARN-*`,
     keine Echtdaten).

   Aufruf:
     node werkzeug/qa-abnahme/seed-qa.mjs --ziel /opt/apps/centric-qa/data \
       --zugaenge /opt/apps/centric-qa/qa-zugaenge.json [--stichtag 2026-12-20]
     node werkzeug/qa-abnahme/seed-qa.mjs --ziel /tmp/qa-probe --trocken
     node werkzeug/qa-abnahme/seed-qa.mjs --ziel /opt/apps/centric-qa/data \
       --ueberschreiben --zugaenge /opt/apps/centric-qa/qa-zugaenge.json
   ========================================================================== */

import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { baueLeerenBetrieb, VERSION as BESTAND_VERSION } from "../../server/lib/leerbetrieb.mjs";
import { MATRIX } from "../../server/lib/rechte.mjs";
import { qualifikationenFuer, dienstartenFuer, quoteFuer } from "../../server/lib/branchen.mjs";
import { AKTUELLE_PREISVERSION, PREISVERSION_1219 } from "../../server/lib/preise.mjs";
import { BRANCHENMODULE } from "../../server/lib/branchenmodule.mjs";
import { addDays, dow } from "../../server/lib/schutzpruefung.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

export const QA_MARKE = ".centric-qa-umgebung";
export const QA_RAUM_STANDARD = "qa-abnahme";
export const QA_STICHTAG_STANDARD = "2026-12-20";
export const QA_SEED = 20261220;

export const QA_PREISVORBEREITUNG = Object.freeze({
  version: PREISVERSION_1219,
  hinweis: "QA-Mandanten nutzen historische Referenz-Preisversion 2026-12-19 (AKTUELLE_PREISVERSION=" + AKTUELLE_PREISVERSION + ").",
  basisNettoMonat: 79,
  proNettoMonat: 199,
  enterpriseNettoMonat: 379,
  steuersatz: 19,
});

export const QA_BETRIEBE = Object.freeze({
  leer: Object.freeze({
    id: "qa-leer-2026",
    name: "CENTRIC QA – Leerbetrieb",
    tarif: "basis",
    branche: "sonstiges",
    standorte: 0,
    mitarbeiter: 0,
    planer: 0,
    betriebsleiter: 0,
    subplaner: 0,
    betriebsrat: 0,
    personalPraefix: "QAL",
    kontakt: "qa-leer@example.invalid",
  }),
  sicherheit: Object.freeze({
    id: "qa-sicherheit-99",
    name: "CENTRIC QA – Sicherheit (99 MA)",
    tarif: "basis",
    branche: "sicherheit",
    standorte: 1,
    mitarbeiter: 99,
    planer: 2,
    betriebsleiter: 1,
    subplaner: 2,
    betriebsrat: 1,
    personalPraefix: "QAS",
    kontakt: "qa-sicherheit@example.invalid",
  }),
  pflege: Object.freeze({
    id: "qa-pflege-199",
    name: "CENTRIC QA – Pflege (199 MA)",
    tarif: "pro",
    branche: "pflege",
    standorte: 2,
    mitarbeiter: 199,
    planer: 3,
    betriebsleiter: 1,
    subplaner: 3,
    betriebsrat: 1,
    personalPraefix: "QAP",
    kontakt: "qa-pflege@example.invalid",
  }),
  klinik: Object.freeze({
    id: "qa-klinik-499",
    name: "CENTRIC QA – Klinikbetrieb (499 MA)",
    tarif: "enterprise",
    branche: "klinik",
    standorte: 4,
    mitarbeiter: 499,
    planer: 6,
    betriebsleiter: 1,
    subplaner: 6,
    betriebsrat: 2,
    personalPraefix: "QAK",
    kontakt: "qa-klinik@example.invalid",
  }),
  industrie: Object.freeze({
    id: "qa-industrie-1000",
    name: "CENTRIC QA – Industriewerk (1.000 MA)",
    tarif: "enterprise",
    branche: "produktion",
    standorte: 5,
    mitarbeiter: 1000,
    planer: 8,
    betriebsleiter: 1,
    subplaner: 10,
    betriebsrat: 2,
    personalPraefix: "QAI",
    kontakt: "qa-industrie@example.invalid",
  }),
  referenz: Object.freeze({
    id: "qa-referenz-75",
    name: "CENTRIC QA – Referenzbetrieb (75 MA)",
    tarif: "basis",
    branche: "sicherheit",
    standorte: 1,
    mitarbeiter: 75,
    planer: 2,
    betriebsleiter: 1,
    subplaner: 1,
    betriebsrat: 1,
    personalPraefix: "QAR",
    kontakt: "qa-referenz@example.invalid",
  }),
  referenzNegativ: Object.freeze({
    id: "qa-referenz-75-negativ",
    name: "CENTRIC QA – Referenzbetrieb Negativ (75 MA)",
    tarif: "basis",
    branche: "sicherheit",
    standorte: 1,
    mitarbeiter: 75,
    planer: 2,
    betriebsleiter: 1,
    subplaner: 1,
    betriebsrat: 1,
    personalPraefix: "QARN",
    kontakt: "qa-referenz-negativ@example.invalid",
  }),
  /* Rückwärtskompatible Aliase für bestehende Direktaufrufer */
  basis: Object.freeze({
    id: "qa-sicherheit-99",
    name: "CENTRIC QA – Sicherheit (99 MA)",
    tarif: "basis",
    branche: "sicherheit",
    standorte: 1,
    mitarbeiter: 99,
    planer: 2,
    betriebsleiter: 1,
    subplaner: 2,
    betriebsrat: 1,
    personalPraefix: "QAS",
    kontakt: "qa-sicherheit@example.invalid",
  }),
  enterprise: Object.freeze({
    id: "qa-klinik-499",
    name: "CENTRIC QA – Klinikbetrieb (499 MA)",
    tarif: "enterprise",
    branche: "klinik",
    standorte: 4,
    mitarbeiter: 499,
    planer: 6,
    betriebsleiter: 1,
    subplaner: 6,
    betriebsrat: 2,
    personalPraefix: "QAK",
    kontakt: "qa-klinik@example.invalid",
  }),
});

export const QA_ALLE_PAKETE = Object.freeze(["sicherheit", "pflege", "klinik", "industrie"]);
export const QA_ALLE_MODULE = Object.freeze(
  BRANCHENMODULE.filter((m) => m.pakete.some((p) => QA_ALLE_PAKETE.includes(p))).map((m) => m.id),
);

const VERBOTENE_SYSTEMPFADE = new Set(["/", "/opt", "/opt/apps", "/etc", "/var", "/usr", "/bin", "/sbin", "/lib", "/root", "/home"]);
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/* Synthetische, eindeutig fiktive Namenslisten (ohne Bezug zu realen Personen). */
const VORNAMEN = [
  "Anja", "Bernd", "Carsten", "Dilara", "Emre", "Frieda", "Gero", "Hanna", "Ilkay", "Jan",
  "Katja", "Lennart", "Mareike", "Nuri", "Oskar", "Petra", "Quirin", "Rahel", "Stefan", "Tessa",
  "Udo", "Vanessa", "Willem", "Xenia", "Yusuf", "Zoe", "Arne", "Birte", "Cem", "Doris",
  "Elmar", "Fenja", "Gunnar", "Hedda", "Ingo", "Jule", "Kerem", "Lotte", "Maren", "Niko",
];
const NACHNAMEN = [
  "Auenhagen", "Bärwinkel", "Callenfels", "Dornbusch", "Eckhoff", "Feldtmann", "Gerlinger", "Hasselbring",
  "Imhoff", "Jürgensee", "Kampsmeier", "Lindenbrink", "Möllerhaus", "Nordmeyer", "Oldenfeld", "Plettenau",
  "Quellbrock", "Reinkemeier", "Sandkuhl", "Tiedemeyer", "Uhlenbrock", "Vogelsang", "Wedderkopp", "Ziegenhain",
  "Abendroth", "Brinkhaus", "Claasen", "Detmering", "Elsholz", "Finkenwerder", "Grotewohl", "Heidkamp",
  "Ihnen", "Jastram", "Kirschning", "Lüthjohann", "Muhlenstedt", "Nienaber", "Ostendorp", "Pagenkopf",
  "Rodewald", "Steenbock", "Thalmann", "Uckermann", "Voßkuhle", "Warnstedt", "Ahlers", "Bockelmann",
  "Cordsen", "Dierksen", "Egestorf", "Fahrenholz", "Gesenhues", "Hinrichsen", "Isermann", "Jacobsmeyer",
];

/* ------------------------- Hilfsfunktionen ------------------------- */

function mulberry32(seed) {
  let a = seed | 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pad = (n, len = 2) => String(n).padStart(len, "0");
const monatVon = (tag) => tag.slice(0, 7);
const istTag = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const rund2 = (x) => Math.round(x * 100) / 100;

function montagVon(tag) {
  return addDays(tag, -dow(tag));
}

function tageBereich(von, bis) {
  const out = [];
  for (let d = von; d <= bis; d = addDays(d, 1)) out.push(d);
  return out;
}

function innerhalb(kandidat, basis) {
  const rel = path.relative(basis, kandidat);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function aufloesenMitEltern(pfad) {
  const abs = path.resolve(pfad);
  const rest = [];
  let cur = abs;
  while (!existsSync(cur)) {
    const parent = path.dirname(cur);
    if (parent === cur) break;
    rest.unshift(path.basename(cur));
    cur = parent;
  }
  const realBase = existsSync(cur) ? realpathSync(cur) : cur;
  return path.join(realBase, ...rest);
}

/** Erzeugt einen zufälligen Zugangscode (12 Zeichen ohne verwechselbare Glyphen). */
export function zufallscode() {
  const bytes = randomBytes(12);
  let out = "";
  for (let i = 0; i < 12; i += 1) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
}

/* ------------------------- Fail-Closed Schutz ------------------------- */

/**
 * Prüft Zielverzeichnis, Optional-Host und Zugangsdateipfad strikt fail-closed.
 * @param {{ ziel: string, zugaenge?: string | null, ueberschreiben?: boolean, basisUrl?: string }} o
 * @returns {{ ok: true, ziel: string, zugaenge: string | null } | { ok: false, grund: string }}
 */
export function zielPruefen({ ziel, zugaenge = null, ueberschreiben = false, basisUrl = process.env.CENTRIC_BASIS || "" }) {
  if (!ziel || typeof ziel !== "string" || !ziel.trim()) {
    return { ok: false, grund: "Zielpfad fehlt (--ziel <pfad>)." };
  }
  const absZiel = path.resolve(ziel);
  const realZiel = aufloesenMitEltern(absZiel);
  const pruefText = `${absZiel.toLowerCase()}\n${realZiel.toLowerCase()}`;

  if (VERBOTENE_SYSTEMPFADE.has(absZiel) || VERBOTENE_SYSTEMPFADE.has(realZiel)) {
    return { ok: false, grund: `Verbotenes Systemverzeichnis als Ziel: ${absZiel}` };
  }
  if (pruefText.includes("centric-dienstplanung")) {
    return { ok: false, grund: `Produktionspfad verweigert (centric-dienstplanung): ${absZiel}` };
  }
  if (basisUrl) {
    let host = "";
    try { host = new URL(basisUrl).hostname.toLowerCase(); } catch { host = String(basisUrl).toLowerCase(); }
    const erlaubt = host === "localhost" || host === "127.0.0.1" || host === "::1"
      || host.startsWith("qa.") || host.startsWith("staging.") || host.endsWith(".invalid");
    if (!erlaubt && host.includes("centric-dienstplanung")) {
      return { ok: false, grund: `Produktionshost in CENTRIC_BASIS verweigert: ${host}` };
    }
  }
  if (existsSync(realZiel)) {
    const st = statSync(realZiel);
    if (!st.isDirectory()) return { ok: false, grund: `Ziel ist kein Verzeichnis: ${realZiel}` };
    const eintraege = readdirSync(realZiel);
    if (eintraege.length > 0) {
      const hatMarke = existsSync(path.join(realZiel, QA_MARKE));
      if (!hatMarke || !ueberschreiben) {
        return {
          ok: false,
          grund: hatMarke
            ? `QA-Zielverzeichnis ist nicht leer; --ueberschreiben erforderlich: ${realZiel}`
            : `Zielverzeichnis ist nicht leer und trägt keine QA-Marke (${QA_MARKE}): ${realZiel}`,
        };
      }
    }
  }
  let realZugaenge = null;
  if (zugaenge) {
    realZugaenge = aufloesenMitEltern(zugaenge);
    if (innerhalb(realZugaenge, WURZEL)) {
      return { ok: false, grund: `Zugangsdatei darf nicht innerhalb des Repositories liegen: ${realZugaenge}` };
    }
  }
  return { ok: true, ziel: realZiel, zugaenge: realZugaenge };
}

/* ------------------------- Personen & Grunddaten ------------------------- */

function synthetischerName(index) {
  const vn = VORNAMEN[index % VORNAMEN.length];
  const nn = NACHNAMEN[Math.floor(index / VORNAMEN.length) % NACHNAMEN.length];
  const runde = Math.floor(index / (VORNAMEN.length * NACHNAMEN.length));
  return { vorname: vn, nachname: runde > 0 ? `${nn} ${runde + 1}` : nn };
}

function personErstellen({ id, nr, praefix, index, rolle, funktion, einheitId, wochenstunden, urlaubsanspruch, qualIds, stichtag, rnd, teilzeit = null }) {
  const { vorname, nachname } = synthetischerName(index);
  const eintrittJahr = 2020 + (index % 6);
  const eintrittMon = pad(1 + (index % 12));
  const eintritt = `${eintrittJahr}-${eintrittMon}-01`;
  const nachweise = qualIds.map((qualId, qi) => {
    const restTage = qi === 0 && index % 17 === 0 ? -12 : qi === 0 && index % 11 === 0 ? 18 : 180 + Math.floor(rnd() * 400);
    return { qualId, vorhanden: true, ablauf: addDays(stichtag, restTage) };
  });
  const uebertrag = rund2((rnd() - 0.35) * 28);
  const urlaubUebertrag = index % 5 === 0 ? 4 : index % 3 === 0 ? 2 : 0;
  return {
    id,
    vorname,
    nachname,
    funktion,
    email: `${praefix.toLowerCase()}-${pad(nr, 4)}@example.invalid`,
    personalnummer: `${praefix}-${pad(nr, 4)}`,
    zugehoerigkeit: [{ ab: eintritt, einheitId }],
    eintritt,
    austritt: null,
    wochenstunden,
    urlaubsanspruch,
    urlaubsuebertrag: urlaubUebertrag,
    stundenuebertrag: uebertrag,
    qualifikationen: qualIds,
    qualNachweise: nachweise,
    kompetenzNachweise: [],
    kontobuchungen: [],
    einschraenkungen: {
      keineNacht: rolle === "mitarbeiter" && index % 19 === 0,
      keinAlleindienst: false,
      maxDiensteWoche: wochenstunden <= 25 ? 4 : null,
      wiedereingliederung: null,
    },
    teilzeit,
    geburtstag: `${1972 + (index % 28)}-${pad(1 + (index % 12))}-${pad(1 + (index % 27))}`,
    springer: rolle === "mitarbeiter" && index % 13 === 0,
    rolle,
    bereich: einheitId,
    verfuegbarkeit: { aktiv: false, raster: Array(21).fill(true) },
    nachweise: [],
    kontrastmodus: false,
    einfuehrung: { erledigt: true, schritt: 0 },
    notiz: "Synthetische QA-Testperson (keine Echtdaten).",
    einarbeitung: null,
    benachrichtigung: { push: false, briefing: true, briefingZeit: "06:30" },
    rolleSeit: eintritt,
    status: "aktiv",
    imSchichtdienst: rolle !== "leitung" && rolle !== "betriebsrat",
  };
}

function schichtModellZuweisen(m, planTage, rnd, optionen = {}) {
  const muster = optionen.muster || ["F", "F", "S", "S", "N", "N", "-", "-", "-"];
  const aktiveDa = new Set(m.dienstarten.map((d) => d.id));
  const abw = {};
  const abwMap = new Set();
  for (const a of m.abwesenheiten) {
    for (let d = a.von; d <= a.bis; d = addDays(d, 1)) abwMap.add(`${a.personId}|${d}`);
  }
  const schichtLeute = m.personen.filter((p) => p.imSchichtdienst !== false);
  for (let i = 0; i < schichtLeute.length; i += 1) {
    const p = schichtLeute[i];
    const versatz = i % muster.length;
    for (let ti = 0; ti < planTage.length; ti += 1) {
      const tag = planTage[ti];
      const key = `${p.id}|${tag}`;
      if (abwMap.has(key)) continue;
      let dienst = muster[(ti + versatz) % muster.length];
      if (p.einschraenkungen && p.einschraenkungen.keineNacht && dienst === "N") dienst = "S";
      if (p.teilzeit && (ti + versatz) % 5 === 0) dienst = "-";
      if (optionen.geteilterDienst && ti % 4 === 1 && i % 9 === 0 && dienst === "F" && aktiveDa.has("GD")) {
        dienst = "GD";
      }
      if (dienst !== "-" && !aktiveDa.has(dienst)) dienst = "F";
      abw[key] = dienst;
    }
  }
  /* Kleiner deterministischer Zufallsreiz auf dem letzten Draft-Monat (ohne Ruhezeitkonflikt). */
  if (schichtLeute.length > 5 && planTage.length > 10 && rnd() >= 0) {
    const probeTag = planTage[planTage.length - 3];
    const probeP = schichtLeute[5];
    if (!abwMap.has(`${probeP.id}|${probeTag}`)) abw[`${probeP.id}|${probeTag}`] = "F";
  }
  return abw;
}

function basisAbwesenheiten(personen, stichtag, anzahl) {
  const arten = ["urlaub", "krank", "schulung", "ausgleich", "freistellung", "elternzeit"];
  const liste = [];
  const schicht = personen.filter((p) => p.imSchichtdienst !== false);
  for (let i = 0; i < Math.min(anzahl, schicht.length); i += 1) {
    const art = arten[i % arten.length];
    const offset = -18 + (i * 5) % 45;
    const dauer = art === "elternzeit" ? 20 : art === "urlaub" ? 5 : art === "krank" ? 3 : 1;
    const von = addDays(stichtag, offset);
    const bis = addDays(von, dauer - 1);
    liste.push({
      id: `abw-${i + 1}`,
      personId: schicht[(i * 3) % schicht.length].id,
      art,
      von,
      bis,
      status: i % 5 === 0 && von > stichtag ? "offen" : "genehmigt",
      notiz: "Synthetischer QA-Eintrag",
      erstellt: `${addDays(von, -7)}T08:00:00.000Z`,
    });
  }
  return liste;
}

/* ------------------------- Testbetrieb A: Basisbetrieb ------------------------- */

export function baueBasisMandant({ stichtag = QA_STICHTAG_STANDARD, rnd = mulberry32(QA_SEED) } = {}) {
  const cfg = QA_BETRIEBE.basis;
  const roh = baueLeerenBetrieb({
    name: cfg.name,
    branche: cfg.branche,
    email: cfg.kontakt,
    land: "HE",
    raum: cfg.id,
    selbstAngelegt: false,
  }).mandanten[0];

  roh.id = cfg.id;
  roh.tarif = cfg.tarif;
  roh.preisversion = PREISVERSION_1219;
  roh.preisversionZustimmungen = [];
  roh.status = "aktiv";
  roh.seit = "2026-01-01";
  roh.stichtag = null;
  roh.laeuftAb = null;
  roh.kontaktName = "QA Betriebsleitung Basis";
  roh.anschrift = "QA-Straße 1\n60311 Frankfurt am Main (synthetisch)";
  roh.anker = montagVon(addDays(stichtag, -30));
  roh.matrix = JSON.parse(JSON.stringify(MATRIX));
  roh.standorte = [{ id: "st1", name: "Standort Mitte (QA Basis)", bundesland: "HE", land: "HE", radius: 200 }];
  roh.einheiten = [
    { id: "e1", name: "Wohnbereich A", farbe: "#017070", versatz: 0, pool: false, standortId: "st1" },
    { id: "e2", name: "Wohnbereich B", farbe: "#2C5A8A", versatz: 2, pool: false, standortId: "st1" },
    { id: "e3", name: "Springerpool Basis", farbe: "#5B4A87", versatz: 4, pool: true, standortId: "st1" },
  ];
  roh.dienstarten = dienstartenFuer(cfg.branche).map((d) => ({
    ...d,
    faktor: 1,
    posten: false,
    quelle: null,
    ruhezeitNeutral: false,
    rufbereitschaft: false,
    mindest: { mo_do: 2, fr: 2, sa: 1, so: 1 },
    mindestQual: {},
  }));
  roh.dienstarten.push({
    id: "T", name: "Tagdienst", kurz: "T", start: "08:00", ende: "16:30", pause: 30,
    farbe: "#2C6B63", ort: "", faktor: 1, posten: false, quelle: null, ruhezeitNeutral: false, rufbereitschaft: false,
    mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 }, mindestQual: {},
  });
  roh.qualifikationen = qualifikationenFuer(cfg.branche);
  roh.pakete = [];
  roh.einstellungen = {
    ...roh.einstellungen,
    planFreigabePflicht: true,
    wochenstunden: 40,
    sollWochenstunden: 40,
    quote: quoteFuer(cfg.branche),
    pakete: [],
  };

  /* Exakt 99 aktive Mitarbeiter: 1 leitung + 2 planer + 2 subplaner + 1 betriebsrat + 93 mitarbeiter = 99. */
  const rollenPlan = [
    "leitung",
    ...Array(cfg.planer).fill("planer"),
    ...Array(cfg.subplaner).fill("subplaner"),
    ...Array(cfg.betriebsrat).fill("betriebsrat"),
    ...Array(cfg.mitarbeiter - 1 - cfg.planer - cfg.subplaner - cfg.betriebsrat).fill("mitarbeiter"),
  ];
  const fachQual = roh.qualifikationen.filter((q) => q.fachkraft).map((q) => q.id).slice(0, 1);
  const allgQual = roh.qualifikationen.filter((q) => !q.fachkraft && !q.nurStatus).map((q) => q.id);

  roh.personen = rollenPlan.map((rolle, i) => {
    const nr = i + 1;
    const id = `b-p${pad(nr, 3)}`;
    const einheitId = rolle === "leitung" || rolle === "betriebsrat" ? "e1" : roh.einheiten[i % roh.einheiten.length].id;
    const istTz = rolle === "mitarbeiter" && i % 4 === 0;
    const ws = istTz ? (i % 8 === 0 ? 20 : 30) : (i % 3 === 0 ? 38.5 : 40);
    const urlaub = istTz ? 24 : 30;
    const funktion = rolle === "leitung" ? "Betriebsleitung"
      : rolle === "planer" ? "Dienstplanerin / Planer"
        : rolle === "subplaner" ? "Schichtleitung"
          : rolle === "betriebsrat" ? "Betriebsrat"
            : i % 2 === 0 ? "Pflegefachkraft" : "Pflegeassistenz";
    const qIds = i % 2 === 0 ? [...fachQual, ...(allgQual[0] ? [allgQual[0]] : [])] : allgQual.slice(0, 2);
    return personErstellen({
      id, nr, praefix: cfg.personalPraefix, index: i, rolle, funktion, einheitId,
      wochenstunden: ws, urlaubsanspruch: urlaub, qualIds: qIds, stichtag, rnd,
      teilzeit: istTz ? { tage: ws === 20 ? 3 : 4, wochenstunden: ws } : null,
    });
  });

  /* Manuelle Stundenkontobuchungen im offenen Monat (2026-12) */
  const bTag = `${monatVon(stichtag)}-05`;
  roh.personen[3].kontobuchungen = [
    { id: "kb-b1", datum: bTag, art: "korrektur", stunden: 2.5, grund: "Synthetische QA-Zeitgutschrift", am: `${bTag}T09:00:00.000Z`, von: roh.personen[0].id },
  ];
  roh.personen[4].kontobuchungen = [
    { id: "kb-b2", datum: bTag, art: "auszahlung", stunden: -4, grund: "Synthetische QA-Überstundenauszahlung", am: `${bTag}T10:00:00.000Z`, von: roh.personen[0].id },
  ];

  roh.abwesenheiten = basisAbwesenheiten(roh.personen, stichtag, 14);

  /* Mehrere Schichtmodelle */
  roh.zyklus = { wochen: 3, tage: ["F", "F", "S", "S", "N", "N", "-", "-", "-", "F", "F", "S", "S", "-", "-", "F", "F", "S", "S", "-", "-"], vorlage: "3-schicht-qa" };
  roh.schichtmodelle = [
    { id: "sm-b1", name: "3-Schicht Basis", wochen: 3, tage: ["F", "F", "S", "S", "N", "N", "-", "-", "-", "F", "F", "S", "S", "-", "-", "F", "F", "S", "S", "-", "-"] },
    { id: "sm-b2", name: "Früh/Spät Teilzeit", wochen: 2, tage: ["F", "F", "S", "S", "-", "-", "-", "F", "S", "S", "-", "-", "-", "-"] },
    { id: "sm-b3", name: "Tagdienst Verwaltung", wochen: 1, tage: ["T", "T", "T", "T", "T", "-", "-"] },
  ];

  /* Plan: Nov 2026 (veröffentlicht), Dez 2026 (veröffentlicht), Jan 2027 (Entwurf). */
  const planTage = tageBereich("2026-11-01", "2027-01-31");
  roh.abweichungen = schichtModellZuweisen(roh, planTage, rnd);
  roh.freigaben = {
    "2026-11": { stand: 1, zeit: "2026-10-25T10:00:00.000Z", durch: `${roh.personen[0].vorname} ${roh.personen[0].nachname}` },
    "2026-12": { stand: 1, zeit: "2026-11-25T10:00:00.000Z", durch: `${roh.personen[0].vorname} ${roh.personen[0].nachname}` },
  };
  roh.planstaende = {};

  /* Offene Anträge (exaktes Schema aus src/ansichten/antraegegeteilt.jsx: typ, art, von, bis, partnerAntwort, text) */
  const ma1 = roh.personen.find((p) => p.rolle === "mitarbeiter");
  const ma2 = roh.personen.filter((p) => p.rolle === "mitarbeiter")[1];
  const ma3 = roh.personen.filter((p) => p.rolle === "mitarbeiter")[2];
  roh.anfragen = [
    { id: "anf-b1", personId: ma1.id, typ: "abwesenheit", art: "urlaub", von: "2027-01-11", bis: "2027-01-15", text: "Synthetischer Urlaubsantrag", status: "offen", erstellt: `${stichtag}T08:15:00.000Z` },
    { id: "anf-b2", personId: ma2.id, typ: "abwesenheit", art: "ausgleich", von: "2027-01-08", bis: "2027-01-08", text: "Synthetischer Freizeitausgleich", status: "offen", erstellt: `${stichtag}T08:20:00.000Z` },
    { id: "anf-b3", personId: ma3.id, typ: "tausch", von: "2026-12-28", partnerId: ma1.id, partnerAntwort: "offen", text: "Synthetischer Tauschwunsch", status: "offen", erstellt: `${stichtag}T08:25:00.000Z` },
  ];
  roh.nachrichten = [
    { id: "msg-b1", von: roh.personen[0].id, titel: "QA-Hinweis Basisbetrieb", text: "Dezemberplan ist veröffentlicht, Januar liegt als Entwurf vor.", am: `${stichtag}T07:00:00.000Z` },
  ];
  roh.qaHinweis = {
    tarif: "basis",
    preisversionVorbereitet: QA_PREISVORBEREITUNG.version,
    nettoMonatVorbereitet: QA_PREISVORBEREITUNG.basisNettoMonat,
    enthaltenePlaner: cfg.planer,
    zusaetzlicherBetriebsleiter: cfg.betriebsleiter,
  };
  return roh;
}

/* ------------------------- Testbetrieb B: Enterprisebetrieb ------------------------- */

export function baueEnterpriseMandant({ stichtag = QA_STICHTAG_STANDARD, rnd = mulberry32(QA_SEED + 100) } = {}) {
  const cfg = QA_BETRIEBE.enterprise;
  const roh = baueLeerenBetrieb({
    name: cfg.name,
    branche: cfg.branche,
    email: cfg.kontakt,
    land: "HE",
    raum: cfg.id,
    selbstAngelegt: false,
  }).mandanten[0];

  roh.id = cfg.id;
  roh.tarif = cfg.tarif;
  roh.preisversion = PREISVERSION_1219;
  roh.preisversionZustimmungen = [];
  roh.status = "aktiv";
  roh.seit = "2025-07-01";
  roh.stichtag = null;
  roh.laeuftAb = null;
  roh.kontaktName = "QA Betriebsleitung Enterprise";
  roh.anschrift = "QA-Campus 10\n60313 Frankfurt am Main (synthetisch)";
  roh.anker = montagVon(addDays(stichtag, -60));
  roh.matrix = JSON.parse(JSON.stringify(MATRIX));

  /* 4 Standorte, 8 Einheiten (2 je Standort) */
  roh.standorte = [
    { id: "st1", name: "Standort Nord (QA)", bundesland: "HH", land: "HH", radius: 250 },
    { id: "st2", name: "Standort Süd (QA)", bundesland: "BY", land: "BY", radius: 250 },
    { id: "st3", name: "Standort West (QA)", bundesland: "NW", land: "NW", radius: 250 },
    { id: "st4", name: "Standort Ost (QA)", bundesland: "BE", land: "BE", radius: 250 },
  ];
  const farben = ["#017070", "#2C5A8A", "#5B4A87", "#2C6B63", "#9A4A22", "#96335C", "#4A6B2E", "#2A5C77"];
  const einheitNamen = [
    "Station Nord 1", "Objekt Nord 2",
    "Station Süd 1", "Fertigung Süd 2",
    "Klinik West 1", "Funktionsbereich West 2",
    "Wohnbereich Ost 1", "Anlage Ost 2",
  ];
  roh.einheiten = einheitNamen.map((name, idx) => ({
    id: `e${idx + 1}`,
    name,
    farbe: farben[idx],
    versatz: idx,
    pool: idx === 7,
    standortId: `st${Math.floor(idx / 2) + 1}`,
  }));

  /* Dienstarten inkl. geteiltem Dienst (GD) und Bereitschaft (BD) */
  roh.dienstarten = dienstartenFuer(cfg.branche).map((d) => ({
    ...d,
    faktor: 1,
    posten: false,
    quelle: null,
    ruhezeitNeutral: false,
    rufbereitschaft: false,
    mindest: { mo_do: 4, fr: 4, sa: 3, so: 3 },
    mindestQual: {},
  }));
  roh.dienstarten.push(
    {
      id: "GD",
      name: "Geteilter Dienst",
      kurz: "GD",
      start: "07:00",
      ende: "11:00",
      pause: 0,
      zweiterAbschnitt: { start: "16:30", ende: "20:00" },
      farbe: "#8A5518",
      ort: "",
      faktor: 1,
      posten: false,
      quelle: null,
      ruhezeitNeutral: false,
      rufbereitschaft: false,
      mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 },
      mindestQual: {},
    },
    {
      id: "BD",
      name: "Bereitschaftsdienst",
      kurz: "BD",
      start: "18:00",
      ende: "06:00",
      pause: 0,
      farbe: "#7A3B8A",
      ort: "",
      faktor: 1,
      posten: false,
      quelle: null,
      ruhezeitNeutral: true,
      rufbereitschaft: true,
      mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 },
      mindestQual: {},
    },
  );

  /* Qualifikationen (Klinik-Katalog + Sicherheit + § 43b SGB XI Betreuung) */
  const basisQuals = qualifikationenFuer(cfg.branche);
  const nextId = (n) => `q${basisQuals.length + n}`;
  const qaFachId = basisQuals.find((q) => q.fachkraft)?.id || basisQuals[0].id;
  const qaAssistId = nextId(1);
  const qaBetreuId = nextId(2);
  const qa34aId = nextId(3);
  roh.qualifikationen = [
    ...basisQuals,
    { id: qaAssistId, name: "Pflegeassistenz (QA)", kurz: "PAS", ebene: "land", bezug: "person", gueltigMonate: null, nachweisPflicht: false, fachkraft: false, grundlage: "Synthetische QA-Assistenzzuordnung" },
    { id: qaBetreuId, name: "Betreuungskraft § 43b SGB XI (QA)", kurz: "BET", ebene: "bund", bezug: "taetigkeit", gueltigMonate: 12, nachweisPflicht: false, fachkraft: false, merkmal: "betreuung", grundlage: "§ 43b SGB XI (synthetischer QA-Eintrag)" },
    { id: qa34aId, name: "Sachkunde § 34a GewO (QA)", kurz: "34a", ebene: "bund", bezug: "taetigkeit", gueltigMonate: null, nachweisPflicht: true, fachkraft: false, grundlage: "§ 34a GewO (synthetischer QA-Eintrag)" },
  ];

  /* Alle 4 Branchenpakete + alle 12 Branchenmodule aktiv */
  roh.pakete = [...QA_ALLE_PAKETE];
  const modulEinstellungen = {};
  for (const mod of BRANCHENMODULE) {
    if (!mod.pakete.some((p) => QA_ALLE_PAKETE.includes(p))) continue;
    const param = {};
    if (mod.id === "wachbuch") param.kontrollIntervallMinuten = 60;
    if (mod.id === "pflegequal") { param.mindestFachkraefte = 1; param.mindestPflegekraefte = 2; }
    if (mod.id === "bereitschaftsdienst") { param.hoechstArbeitszeitStunden = 48; param.ausgleichsWochen = 4; param.kontoModus = "aus"; param.ruhezeitNachEinsatzStunden = 11; }
    if (mod.id === "geteilterdienst") param.hoechstSpanneStunden = 13;
    if (mod.id === "kontimodelle") { param.sollWochenstunden = 40; param.stundenJeFreischicht = 8; }
    modulEinstellungen[mod.id] = {
      an: true,
      eingeschaltetAm: "2026-10-01T08:00:00.000Z",
      geaendertAm: "2026-12-02T09:00:00.000Z",
      geaendertVon: "e-p001",
      ...(Object.keys(param).length ? { parameter: param } : {}),
      ...(mod.mitbestimmung
        ? { mitbestimmung: { grundlage: "Synthetische QA-Betriebsvereinbarung 2026-10", bestaetigtAm: "2026-10-01T08:00:00.000Z", bestaetigtVon: "e-p001" } }
        : {}),
    };
  }
  roh.einstellungen = {
    ...roh.einstellungen,
    planFreigabePflicht: true,
    wochenstunden: 40,
    sollWochenstunden: 40,
    quote: quoteFuer(cfg.branche),
    pakete: [...QA_ALLE_PAKETE],
    branchenmodule: modulEinstellungen,
  };

  /* Exakt 499 aktive Mitarbeiter: 1 leitung + 6 planer + 6 subplaner + 2 betriebsrat + 484 mitarbeiter = 499. */
  const rollenPlan = [
    "leitung",
    ...Array(cfg.planer).fill("planer"),
    ...Array(cfg.subplaner).fill("subplaner"),
    ...Array(cfg.betriebsrat).fill("betriebsrat"),
    ...Array(cfg.mitarbeiter - 1 - cfg.planer - cfg.subplaner - cfg.betriebsrat).fill("mitarbeiter"),
  ];
  roh.personen = rollenPlan.map((rolle, i) => {
    const nr = i + 1;
    const id = `e-p${pad(nr, 3)}`;
    const einheitId = rolle === "leitung" || rolle === "betriebsrat" ? "e1" : roh.einheiten[i % roh.einheiten.length].id;
    const istTz = rolle === "mitarbeiter" && i % 5 === 0;
    const ws = istTz ? (i % 10 === 0 ? 24 : 32) : (i % 4 === 0 ? 38.5 : 40);
    const funktion = rolle === "leitung" ? "Betriebsleitung (Enterprise)"
      : rolle === "planer" ? "Bereichsplaner"
        : rolle === "subplaner" ? "Schichtleitung"
          : rolle === "betriebsrat" ? "Betriebsrat"
            : i % 5 === 0 ? "Sicherheitsfachkraft" : i % 3 === 0 ? "Fachkraft OP / Pflege" : "Mitarbeiter Schichtbetrieb";
    const qIds = i % 5 === 0 ? [qa34aId] : i % 7 === 0 ? [qaBetreuId] : i % 2 === 0 ? [qaFachId] : [qaAssistId];
    return personErstellen({
      id, nr, praefix: cfg.personalPraefix, index: i + 100, rolle, funktion, einheitId,
      wochenstunden: ws, urlaubsanspruch: istTz ? 24 : 30, qualIds: qIds, stichtag, rnd,
      teilzeit: istTz ? { tage: ws === 24 ? 3 : 4, wochenstunden: ws } : null,
    });
  });

  /* Monats- und Jahresplanung (Nov 2026 bis Mär 2027) */
  roh.abwesenheiten = basisAbwesenheiten(roh.personen, stichtag, 32);
  const planTage = tageBereich("2026-11-01", "2027-03-31");
  roh.abweichungen = schichtModellZuweisen(roh, planTage, rnd, { geteilterDienst: true });
  roh.freigaben = {
    "2026-11": { stand: 1, zeit: "2026-10-25T10:00:00.000Z", durch: `${roh.personen[0].vorname} ${roh.personen[0].nachname}` },
    "2026-12": { stand: 1, zeit: "2026-11-25T10:00:00.000Z", durch: `${roh.personen[0].vorname} ${roh.personen[0].nachname}` },
  };

  /* Abgeschlossene Monate: Oktober & November 2026 */
  roh.monatsabschluss = {
    "2026-10": { abgeschlossen: true, am: "2026-11-04T16:00:00.000Z", von: roh.personen[0].id, hinweis: "Synthetischer Monatsabschluss Okt 2026" },
    "2026-11": { abgeschlossen: true, am: "2026-12-04T16:00:00.000Z", von: roh.personen[0].id, hinweis: "Synthetischer Monatsabschluss Nov 2026" },
  };

  /* Kontobuchungen im offenen Monat (2026-12, nach Abschluss 2026-11) */
  roh.personen[7].kontobuchungen = [
    { id: "kb-e1", datum: "2026-12-06", art: "korrektur", stunden: 4, grund: "Synthetische QA-Rufbereitschaftskorrektur", am: "2026-12-06T09:00:00.000Z", von: roh.personen[0].id },
  ];
  roh.personen[8].kontobuchungen = [
    { id: "kb-e2", datum: "2026-12-08", art: "auszahlung", stunden: -8, grund: "Synthetische QA-Auszahlung Jahresende", am: "2026-12-08T09:30:00.000Z", von: roh.personen[0].id },
  ];

  /* ---- Modul 1: Sicherheit — posten ---- */
  roh.objekte = [
    {
      id: "obj-1",
      name: "Objekt Nordpforte (QA)",
      standortId: "st1",
      einheitId: "e2",
      posten: [
        { id: "po-1", name: "Haupteingang Pforte", soll: { F: 2, S: 2, N: 1 }, qualifikationen: [qa34aId], alleinarbeit: false, gefaehrdungsbeurteilung: "GB-QA-2026-01" },
        { id: "po-2", name: "Streife Außengelände", soll: { F: 1, S: 1, N: 1 }, qualifikationen: [qa34aId], alleinarbeit: true, gefaehrdungsbeurteilung: "GB-QA-2026-02" },
      ],
    },
    {
      id: "obj-2",
      name: "Objekt Südwerk Tor (QA)",
      standortId: "st2",
      einheitId: "e4",
      posten: [
        { id: "po-3", name: "Werktor LKW", soll: { F: 1, S: 1, N: 1 }, qualifikationen: [qa34aId], alleinarbeit: false, gefaehrdungsbeurteilung: "GB-QA-2026-03" },
      ],
    },
  ];
  const wbTage = tageBereich(addDays(stichtag, -5), addDays(stichtag, 5));
  const sicherheitsLeute = roh.personen.filter((p) => p.qualifikationen.includes(qa34aId) && p.imSchichtdienst !== false).slice(0, 6);
  roh.postenPlan = {};
  for (let i = 0; i < sicherheitsLeute.length; i += 1) {
    for (let ti = 0; ti < wbTage.length; ti += 1) {
      const k = `${sicherheitsLeute[i].id}|${wbTage[ti]}`;
      roh.postenPlan[k] = i === 0 && ti === 5
        ? [{ posten: "po-1" }, { ab: "10:00", posten: "po-2" }]
        : (i % 3 === 0 ? "po-1" : i % 3 === 1 ? "po-2" : "po-3");
    }
  }

  /* ---- Modul 2: Sicherheit — wachbuch ---- */
  const wbTag1 = addDays(stichtag, -2);
  const wbTag2 = addDays(stichtag, -1);
  roh.wachbuch = {
    [`wb-1|${wbTag1}`]: { id: "wb-1", datum: wbTag1, uhrzeit: "06:10", objektId: "obj-1", art: "uebergabe", text: "Schichtübergabe ohne besondere Vorkommnisse (synthetisch).", einheitId: "e2", vonId: sicherheitsLeute[0].id, erfasst: `${wbTag1}T06:12:00.000Z` },
    [`wb-2|${wbTag1}`]: { id: "wb-2", datum: wbTag1, uhrzeit: "07:05", objektId: "obj-1", art: "kontrollgang", text: "Kontrollgang Nordflügel abgeschlossen (synthetisch).", einheitId: "e2", vonId: sicherheitsLeute[0].id, erfasst: `${wbTag1}T07:07:00.000Z` },
    [`wb-3|${wbTag2}`]: { id: "wb-3", datum: wbTag2, uhrzeit: "21:40", objektId: "obj-1", art: "vorkommnis", text: "Offenes Fenster EG Ost festgestellt und gesichert (synthetisch).", einheitId: "e2", vonId: sicherheitsLeute[1].id, erfasst: `${wbTag2}T21:43:00.000Z` },
    [`wb-4|${wbTag2}`]: { id: "wb-4", datum: wbTag2, uhrzeit: "21:55", objektId: "obj-1", art: "hinweis", text: "Nachtrag: Schließdienst informiert (synthetisch).", einheitId: "e2", vonId: sicherheitsLeute[1].id, erfasst: `${wbTag2}T21:56:00.000Z`, nachtragZu: "wb-3", begruendung: "Ergänzung des Meldewegs" },
  };
  /* ---- Modul 3: Sicherheit — objektbericht ----
     Nutzt objekte + postenPlan + wachbuch + dienstarten (keine eigenen Felder). */

  /* ---- Modul 4: Pflege — bereichsplan ---- */
  roh.einheiten[0].bereiche = [
    { id: "br-1", name: "Bereich Nord-A", soll: { F: 2, S: 2, N: 1 }, funktionen: [{ id: "fn-1", name: "Schichtleitung Bereich", qualifikationen: [qaFachId] }] },
    { id: "br-2", name: "Bereich Nord-B", soll: { F: 2, S: 1, N: 1 } },
  ];
  roh.einheiten[6].bereiche = [
    { id: "br-3", name: "Wohnbereich Ost-A", soll: { F: 2, S: 2, N: 1 } },
  ];
  roh.bereichsPlan = {};
  const pflegeLeute = roh.personen.filter((p) => (p.einheitId === "e1" || p.bereich === "e1" || p.bereich === "e7") && p.imSchichtdienst !== false).slice(0, 12);
  for (let i = 0; i < pflegeLeute.length; i += 1) {
    for (const d of wbTage.slice(0, 6)) {
      roh.bereichsPlan[`${pflegeLeute[i].id}|${d}`] = pflegeLeute[i].bereich === "e7" ? "br-3" : (i % 2 === 0 ? "br-1" : "br-2");
    }
  }

  /* ---- Modul 5: Pflege — pflegequal ---- */
  roh.pflegeNiveaus = [
    { id: "pn-fk", name: "Pflegefachkraft", gruppe: "fachkraft", versorgung: "vollstationaer", qualifikationen: [qaFachId] },
    { id: "pn-as", name: "Pflegeassistenz", gruppe: "assistenz", versorgung: "vollstationaer", qualifikationen: [qaAssistId] },
    { id: "pn-bt", name: "Betreuung § 43b SGB XI", gruppe: "betreuung", versorgung: "beides", qualifikationen: [qaBetreuId] },
  ];

  /* ---- Modul 6: Klinik — bereitschaftsdienst ---- */
  roh.bereitschaftStufen = [
    { id: "bs-1", name: "Bereitschaft Stufe II (TV-QA)", art: "bereitschaft", faktor: 0.75, quelle: "Synthetischer QA-Haustarif 2026" },
    { id: "bs-2", name: "Rufbereitschaft Werktag (TV-QA)", art: "rufbereitschaft", faktor: 0.125, quelle: "Synthetischer QA-Haustarif 2026" },
  ];
  const klinikLeute = roh.personen.filter((p) => p.rolle === "mitarbeiter" && p.qualifikationen.includes(qaFachId)).slice(0, 6);
  const bdTag1 = addDays(stichtag, 1);
  const bdTag2 = addDays(stichtag, 2);
  roh.bereitschaft = {
    [`${klinikLeute[0].id}|${bdTag1}`]: { stufe: "bs-1", beginn: "18:00", ende: "06:00", inanspruchnahmen: [{ von: "20:15", bis: "22:00" }, { von: "02:30", bis: "03:45" }] },
    [`${klinikLeute[1].id}|${bdTag2}`]: { stufe: "bs-2", beginn: "16:00", ende: "07:00", inanspruchnahmen: [{ von: "23:10", bis: "00:40" }] },
  };

  /* ---- Modul 7: Klinik — geteilterdienst ----
     Dienstart GD mit zweiterAbschnitt oben angelegt und in abweichungen geplant. */

  /* ---- Modul 8: Klinik — funktionsdienst ---- */
  roh.funktionsbereiche = [
    { id: "fb-op", name: "OP-Bereich (QA)", soll: { F: 2, S: 1 }, qualifikationen: [qaFachId] },
    { id: "fb-an", name: "Anästhesie (QA)", soll: { F: 1, S: 1 }, qualifikationen: [qaFachId] },
    { id: "fb-en", name: "Endoskopie (QA)", soll: { F: 1 }, qualifikationen: [qaFachId] },
  ];
  roh.funktionsPlan = {};
  for (let i = 0; i < klinikLeute.length; i += 1) {
    for (const d of wbTage.slice(2, 7)) {
      roh.funktionsPlan[`${klinikLeute[i].id}|${d}`] = i % 3 === 0 ? "fb-op" : i % 3 === 1 ? "fb-an" : "fb-en";
    }
  }

  /* ---- Modul 9: Klinik — rotation ---- */
  roh.rotationen = {
    [`rot-1|2026-12-01`]: { id: "rot-1", personId: klinikLeute[2].id, art: "einsatz", einheitId: "e6", von: "2026-12-01", bis: "2027-01-31" },
    [`rot-2|2027-01-01`]: { id: "rot-2", personId: klinikLeute[3].id, art: "zugehoerigkeit", einheitId: "e5", von: "2027-01-01", bestaetigt: "2026-12-10", vermerk: "Synthetische Leitungsbestätigung QA" },
    [`rot-3|2026-12-01`]: { id: "rot-3", personId: klinikLeute[4].id, art: "ziel", einheitId: "e6", von: "2026-12-01", pflicht: true },
  };

  /* ---- Modul 10: Industrie — anlagen ---- */
  roh.betriebsmittel = [
    {
      id: "anl-1",
      name: "Fertigungslinie L1 (QA)",
      art: "anlage",
      einheitId: "e4",
      mindestBesetzung: { F: 2, S: 2, N: 1 },
      grundlage: "GB-QA-Anlage-L1 (2026-09)",
      laufzeit: { wochentage: [true, true, true, true, true, true, false], ausnahmen: [{ datum: "2026-12-25", laeuft: false }] },
    },
    {
      id: "anl-2",
      name: "Abfüllanlage A2 (QA)",
      art: "anlage",
      einheitId: "e8",
      mindestBesetzung: { F: 1, S: 1 },
      grundlage: "GB-QA-Anlage-A2 (2026-10)",
      laufzeit: { wochentage: [true, true, true, true, true, false, false], ausnahmen: [] },
    },
  ];

  /* ---- Modul 11: Industrie — maschinenqual ---- */
  roh.kompetenzen = [
    {
      id: "komp-l1-bed",
      name: "Bedienung Fertigungslinie L1",
      art: "geraet",
      betriebsmittelId: "anl-1",
      wiederholungMonate: 12,
      befaehigtePerson: false,
      grundlage: "§ 12 BetrSichV (QA)",
      pflichtFuer: [],
      zugedacht: [],
    },
    {
      id: "komp-l1-bef",
      name: "Befähigte Person Fertigungslinie L1",
      art: "geraet",
      betriebsmittelId: "anl-1",
      wiederholungMonate: 12,
      befaehigtePerson: true,
      grundlage: "§ 2 Abs. 6 BetrSichV, TRBS 1203 (QA)",
      pflichtFuer: [],
      zugedacht: [],
    },
    {
      id: "komp-a2-bed",
      name: "Bedienung Abfüllanlage A2",
      art: "geraet",
      betriebsmittelId: "anl-2",
      wiederholungMonate: 12,
      befaehigtePerson: false,
      grundlage: "§ 12 BetrSichV (QA)",
      pflichtFuer: [],
      zugedacht: [],
    },
  ];
  const indLeute = roh.personen.filter((p) => (p.bereich === "e4" || p.bereich === "e8") && p.imSchichtdienst !== false).slice(0, 6);
  indLeute.forEach((p, idx) => {
    p.kompetenzNachweise = [
      {
        kompetenzId: idx === 0 ? "komp-l1-bef" : idx % 2 === 0 ? "komp-l1-bed" : "komp-a2-bed",
        datum: addDays(stichtag, idx === 3 ? -390 : -60),
        ablauf: addDays(stichtag, idx === 3 ? -25 : idx === 4 ? 14 : 300),
        pruefer: "QA Sicherheitsingenieur",
      },
    ];
  });

  /* ---- Modul 12: Industrie — kontimodelle ---- */
  const kontiFolge = ["F", "F", "S", "S", "N", "N", "-", "-", "-", "-"];
  roh.zyklus = { wochen: 5, tage: [...kontiFolge, ...kontiFolge, ...kontiFolge, "-", "-", "-", "-", "-"], vorlage: "vollkonti-5-gruppen" };
  roh.schichtmodelle = [
    { id: "sm-e1", name: "5-Gruppen-Kontischicht (QA)", wochen: 5, tage: [...kontiFolge, ...kontiFolge, ...kontiFolge, "-", "-", "-", "-", "-"], gruppen: 5, versatzTage: 2, vollkonti: true },
    { id: "sm-e2", name: "Klinik 3-Schicht", wochen: 3, tage: ["F", "F", "S", "S", "N", "N", "-", "-", "-", "F", "F", "S", "S", "-", "-", "F", "F", "S", "S", "-", "-"] },
    { id: "sm-e3", name: "Geteilter Dienst Tagesbetreuung", wochen: 1, tage: ["GD", "GD", "GD", "GD", "GD", "-", "-"] },
  ];

  roh.anfragen = [
    { id: "anf-e1", personId: klinikLeute[0].id, typ: "abwesenheit", art: "urlaub", von: "2027-02-01", bis: "2027-02-05", text: "Synthetischer Urlaubsantrag Enterprise", status: "offen", erstellt: `${stichtag}T09:00:00.000Z` },
    { id: "anf-e2", personId: indLeute[0].id, typ: "tausch", von: "2027-01-19", partnerId: indLeute[1].id, partnerAntwort: "offen", text: "Synthetischer Schichtwunsch Anlage", status: "offen", erstellt: `${stichtag}T09:05:00.000Z` },
  ];
  roh.nachrichten = [
    { id: "msg-e1", von: roh.personen[0].id, titel: "QA-Hinweis Enterprisebetrieb", text: "Alle 12 Branchenmodule sind aktiv und mit synthetischen Testdaten befüllt.", am: `${stichtag}T07:05:00.000Z` },
  ];
  roh.qaHinweis = {
    tarif: "enterprise",
    preisversionVorbereitet: QA_PREISVORBEREITUNG.version,
    nettoMonatVorbereitet: QA_PREISVORBEREITUNG.enterpriseNettoMonat,
    enthaltenePlaner: cfg.planer,
    zusaetzlicherBetriebsleiter: cfg.betriebsleiter,
    moduleAktiv: [...QA_ALLE_MODULE],
  };
  return roh;
}

/* ------------------------- 5 weitere QA-Testbetriebe (7 Gesamt) ------------------------- */

export function baueLeerMandant({ stichtag = QA_STICHTAG_STANDARD } = {}) {
  const cfg = QA_BETRIEBE.leer;
  const roh = baueLeerenBetrieb({
    name: cfg.name,
    branche: cfg.branche,
    email: cfg.kontakt,
    land: "HE",
    raum: cfg.id,
    selbstAngelegt: false,
  }).mandanten[0];
  roh.id = cfg.id;
  roh.tarif = cfg.tarif;
  roh.preisversion = PREISVERSION_1219;
  roh.preisversionZustimmungen = [];
  roh.status = "aktiv";
  roh.seit = stichtag;
  roh.kontaktName = "QA Einrichtung (leer)";
  roh.anschrift = "QA-Startweg 0\n60311 Frankfurt am Main (synthetisch)";
  roh.standorte = [];
  roh.einheiten = [];
  roh.personen = [];
  roh.abwesenheiten = [];
  roh.abweichungen = {};
  roh.freigaben = {};
  roh.anfragen = [];
  roh.schichtmodelle = [];
  roh.pakete = [];
  roh.einstellungen = {
    ...roh.einstellungen,
    planFreigabePflicht: true,
    wochenstunden: 40,
    sollWochenstunden: 40,
    pakete: [],
  };
  roh.qaHinweis = {
    preisversionVorbereitet: PREISVERSION_1219,
    nettoMonatVorbereitet: QA_PREISVORBEREITUNG.basisNettoMonat,
    typ: "vollstaendig-leer",
  };
  return roh;
}

export function baueSicherheit99Mandant({ stichtag = QA_STICHTAG_STANDARD, rnd = mulberry32(QA_SEED + 10) } = {}) {
  const m = baueBasisMandant({ stichtag, rnd });
  m.id = QA_BETRIEBE.sicherheit.id;
  m.name = QA_BETRIEBE.sicherheit.name;
  m.branche = "sicherheit";
  m.kontakt = QA_BETRIEBE.sicherheit.kontakt;
  m.pakete = ["sicherheit"];
  m.einstellungen = {
    ...m.einstellungen,
    pakete: ["sicherheit"],
    branchenmodule: {
      ...(m.einstellungen.branchenmodule || {}),
      posten: { an: true },
      wachbuch: {
        an: true,
        mitbestimmung: { grundlage: "Synthetische QA-Betriebsvereinbarung Sicherheit 2026-10", bestaetigtAm: "2026-10-01T08:00:00.000Z", bestaetigtVon: "s-p001" },
      },
      objektbericht: {
        an: true,
        mitbestimmung: { grundlage: "Synthetische QA-Betriebsvereinbarung Sicherheit 2026-10", bestaetigtAm: "2026-10-01T08:00:00.000Z", bestaetigtVon: "s-p001" },
      },
    },
  };
  /* §-34a-Nachweisarten aus dem Sicherheitskatalog wiederverwenden (keine unmarkierte Dublette q-s34a). */
  const zuvId = m.qualifikationen.find((q) => q.s34a === "zuverlaessigkeit")?.id;
  const skId = m.qualifikationen.find((q) => q.s34a === "sachkunde")?.id;
  const gueltigBis = addDays(stichtag, 730);
  m.dienstarten = m.dienstarten.map((d) => ({
    ...d,
    s34a: d.id === "T" ? "keine" : "bewachung",
  }));

  const idMap = new Map();
  m.personen.forEach((p, idx) => {
    const neuId = `s-p${pad(idx + 1, 3)}`;
    idMap.set(p.id, neuId);
    p.id = neuId;
    p.email = `qa-sicherheit-${pad(idx + 1, 3)}@example.invalid`;
    const neueQuals = new Set(Array.isArray(p.qualifikationen) ? p.qualifikationen : []);
    if (zuvId) neueQuals.add(zuvId);
    if (skId) neueQuals.add(skId);
    p.qualifikationen = [...neueQuals];
    const restNachweise = (Array.isArray(p.qualNachweise) ? p.qualNachweise : [])
      .filter((n) => n && n.qualId !== zuvId && n.qualId !== skId);
    if (zuvId) restNachweise.push({ qualId: zuvId, vorhanden: true, ablauf: gueltigBis });
    if (skId) restNachweise.push({ qualId: skId, vorhanden: true, ablauf: gueltigBis });
    p.qualNachweise = restNachweise;
  });
  const mapPerson = (id) => (id && idMap.has(id) ? idMap.get(id) : id);
  const neueAbw = {};
  for (const [key, val] of Object.entries(m.abweichungen || {})) {
    const sep = key.indexOf("|");
    if (sep > 0) {
      const pid = key.slice(0, sep);
      neueAbw[`${mapPerson(pid)}${key.slice(sep)}`] = val;
    } else {
      neueAbw[key] = val;
    }
  }
  m.abweichungen = neueAbw;
  m.abwesenheiten = (m.abwesenheiten || []).map((a) => ({ ...a, personId: mapPerson(a.personId) }));
  m.anfragen = (m.anfragen || []).map((a) => ({
    ...a,
    personId: mapPerson(a.personId),
    ...(a.partnerId ? { partnerId: mapPerson(a.partnerId) } : {}),
  }));
  m.nachrichten = (m.nachrichten || []).map((n) => ({ ...n, von: mapPerson(n.von) }));
  m.personen.forEach((p) => {
    if (Array.isArray(p.kontobuchungen)) {
      p.kontobuchungen = p.kontobuchungen.map((kb) => (kb.von ? { ...kb, von: mapPerson(kb.von) } : kb));
    }
  });
  m.qaHinweis = {
    tarif: "basis",
    preisversionVorbereitet: PREISVERSION_1219,
    nettoMonatVorbereitet: QA_PREISVORBEREITUNG.basisNettoMonat,
    paket: "sicherheit",
    s34a: "vollstaendig-gueltig",
  };
  return m;
}

export function bauePflege199Mandant({ stichtag = QA_STICHTAG_STANDARD, rnd = mulberry32(QA_SEED + 20) } = {}) {
  const cfg = QA_BETRIEBE.pflege;
  const roh = baueLeerenBetrieb({
    name: cfg.name,
    branche: cfg.branche,
    email: cfg.kontakt,
    land: "NW",
    raum: cfg.id,
    selbstAngelegt: false,
  }).mandanten[0];
  roh.id = cfg.id;
  roh.tarif = cfg.tarif;
  roh.preisversion = PREISVERSION_1219;
  roh.preisversionZustimmungen = [];
  roh.status = "aktiv";
  roh.seit = "2026-01-01";
  roh.kontaktName = "QA Betriebsleitung Pflege";
  roh.anschrift = "QA-Pflegepark 2\n40210 Düsseldorf (synthetisch)";
  roh.anker = montagVon(addDays(stichtag, -30));
  roh.matrix = JSON.parse(JSON.stringify(MATRIX));
  /* Exakt 2 Standorte: 100 + 99 = 199 aktive MA (Business max. 200 MA, max. 100/Standort bei 2 Standorten). */
  roh.standorte = [
    { id: "st1", name: "Pflegehaus West (100 MA)", bundesland: "NW", land: "NW", radius: 200 },
    { id: "st2", name: "Pflegehaus Ost (99 MA)", bundesland: "NW", land: "NW", radius: 200 },
  ];
  roh.einheiten = [
    { id: "e1", name: "Wohnbereich West 1", farbe: "#017070", versatz: 0, pool: false, standortId: "st1" },
    { id: "e2", name: "Wohnbereich Ost 1", farbe: "#2C5A8A", versatz: 2, pool: false, standortId: "st2" },
  ];
  roh.dienstarten = dienstartenFuer(cfg.branche).map((d) => ({
    ...d, faktor: 1, posten: false, quelle: null, ruhezeitNeutral: false, rufbereitschaft: false,
    mindest: { mo_do: 6, fr: 6, sa: 4, so: 4 }, mindestQual: {},
  }));
  roh.qualifikationen = qualifikationenFuer(cfg.branche);
  const fkId = (roh.qualifikationen.find((q) => q.fachkraft) || { id: "fk" }).id;
  roh.pakete = ["pflege"];
  roh.einstellungen = {
    ...roh.einstellungen,
    planFreigabePflicht: true,
    wochenstunden: 38.5,
    sollWochenstunden: 38.5,
    quote: 0.5,
    pakete: ["pflege"],
    branchenmodule: { ...(roh.einstellungen.branchenmodule || {}), bereichsplan: { an: true }, pflegequal: { an: true } },
  };
  const rollen = [
    "leitung",
    ...Array(cfg.planer).fill("planer"),
    ...Array(cfg.subplaner).fill("subplaner"),
    ...Array(cfg.betriebsrat).fill("betriebsrat"),
    ...Array(cfg.mitarbeiter - 1 - cfg.planer - cfg.subplaner - cfg.betriebsrat).fill("mitarbeiter"),
  ];
  roh.personen = rollen.map((rolle, i) => {
    const einheitId = i < 100 ? "e1" : "e2";
    const istFachkraft = i < 110; // >= 55% Fachkraftquote
    return personErstellen({
      id: `pf-p${pad(i + 1, 3)}`,
      nr: i + 1,
      praefix: cfg.personalPraefix,
      index: 300 + i,
      rolle,
      funktion: istFachkraft ? "Pflegefachkraft" : "Pflegehilfskraft",
      einheitId,
      wochenstunden: 38.5,
      urlaubsanspruch: 30,
      qualIds: istFachkraft ? [fkId] : [],
      stichtag,
      rnd,
    });
  });
  roh.abwesenheiten = basisAbwesenheiten(roh.personen, stichtag, 18);
  roh.schichtmodelle = [
    { id: "sm-pf1", name: "3-Schicht Pflege", wochen: 2, tage: ["F", "F", "S", "S", "N", "N", "-", "-", "F", "F", "S", "S", "-", "-"] },
  ];
  roh.freigaben = {
    "2026-12": { stand: 1, zeit: `${stichtag}T06:00:00.000Z`, durch: "QA Betriebsleitung Pflege" },
  };
  roh.anfragen = [];
  roh.qaHinweis = {
    tarif: "pro",
    tarifName: "Business",
    preisversionVorbereitet: PREISVERSION_1219,
    nettoMonatVorbereitet: QA_PREISVORBEREITUNG.proNettoMonat,
    mitarbeiterMax: 200,
    mitarbeiterMaxProStandort: 100,
    standortVerteilung: [100, 99],
    fachkraftQuoteProzent: 55,
  };
  return roh;
}

export function baueKlinik499Mandant({ stichtag = QA_STICHTAG_STANDARD, rnd = mulberry32(QA_SEED + 100) } = {}) {
  const m = baueEnterpriseMandant({ stichtag, rnd });
  m.id = QA_BETRIEBE.klinik.id;
  m.name = QA_BETRIEBE.klinik.name;
  m.kontakt = QA_BETRIEBE.klinik.kontakt;
  m.pakete = ["klinik", "pflege", "sicherheit", "industrie"];
  m.einstellungen = { ...m.einstellungen, pakete: ["klinik", "pflege", "sicherheit", "industrie"] };
  return m;
}

export function baueIndustrie1000Mandant({ stichtag = QA_STICHTAG_STANDARD, rnd = mulberry32(QA_SEED + 200) } = {}) {
  const cfg = QA_BETRIEBE.industrie;
  const roh = baueLeerenBetrieb({
    name: cfg.name,
    branche: cfg.branche,
    email: cfg.kontakt,
    land: "BY",
    raum: cfg.id,
    selbstAngelegt: false,
  }).mandanten[0];
  roh.id = cfg.id;
  roh.tarif = cfg.tarif;
  roh.preisversion = PREISVERSION_1219;
  roh.preisversionZustimmungen = [];
  roh.status = "aktiv";
  roh.seit = "2025-01-01";
  roh.kontaktName = "QA Werksleitung Industrie";
  roh.anschrift = "QA-Industrieallee 5\n80331 München (synthetisch)";
  roh.anker = montagVon(addDays(stichtag, -30));
  roh.matrix = JSON.parse(JSON.stringify(MATRIX));
  /* 5 Werke × 200 MA = exakt 1.000 aktive MA (Großkunde >= 501 MA). */
  roh.standorte = Array.from({ length: 5 }, (_, i) => ({
    id: `w${i + 1}`, name: `Werk ${i + 1} (QA Industrie)`, bundesland: "BY", land: "BY", radius: 400,
  }));
  roh.einheiten = Array.from({ length: 5 }, (_, i) => ({
    id: `e${i + 1}`, name: `Fertigung Werk ${i + 1}`, farbe: "#2C5A8A", versatz: i, pool: false, standortId: `w${i + 1}`,
  }));
  roh.dienstarten = dienstartenFuer(cfg.branche).map((d) => ({
    ...d, faktor: 1, posten: false, quelle: null, ruhezeitNeutral: false, rufbereitschaft: false,
    mindest: { mo_do: 20, fr: 20, sa: 15, so: 15 }, mindestQual: {},
  }));
  roh.qualifikationen = qualifikationenFuer(cfg.branche);
  roh.pakete = ["industrie"];
  roh.einstellungen = {
    ...roh.einstellungen,
    planFreigabePflicht: true,
    wochenstunden: 40,
    sollWochenstunden: 40,
    pakete: ["industrie"],
    branchenmodule: { ...(roh.einstellungen.branchenmodule || {}), anlagen: { an: true }, maschinenqual: { an: true } },
  };
  const rollen = [
    "leitung",
    ...Array(cfg.planer).fill("planer"),
    ...Array(cfg.subplaner).fill("subplaner"),
    ...Array(cfg.betriebsrat).fill("betriebsrat"),
    ...Array(cfg.mitarbeiter - 1 - cfg.planer - cfg.subplaner - cfg.betriebsrat).fill("mitarbeiter"),
  ];
  roh.personen = rollen.map((rolle, i) => {
    const werk = Math.floor(i / 200) + 1;
    return personErstellen({
      id: `in-p${pad(i + 1, 4)}`,
      nr: i + 1,
      praefix: cfg.personalPraefix,
      index: 1000 + i,
      rolle,
      funktion: "Anlagenfahrer",
      einheitId: `e${werk}`,
      wochenstunden: 40,
      urlaubsanspruch: 30,
      qualIds: [],
      stichtag,
      rnd,
    });
  });
  roh.abwesenheiten = basisAbwesenheiten(roh.personen, stichtag, 40);
  roh.schichtmodelle = [
    { id: "sm-in1", name: "4x4 Vollkonti entzerrt", wochen: 4, tage: ["F", "F", "F", "F", "-", "S", "S", "S", "S", "-", "N", "N", "N", "N", "-", "-", "F", "F", "F", "F", "-", "S", "S", "S", "S", "-", "N", "N"] },
  ];
  roh.freigaben = {
    "2026-12": { stand: 1, zeit: `${stichtag}T06:00:00.000Z`, durch: "QA Werksleitung Industrie" },
  };
  roh.anfragen = [];
  roh.qaHinweis = {
    preisversionVorbereitet: PREISVERSION_1219,
    grosskunde: true,
    werke: 5,
    mitarbeiter: 1000,
  };
  return roh;
}

export function baueReferenz75Mandant({ stichtag = QA_STICHTAG_STANDARD, rnd = mulberry32(QA_SEED + 300) } = {}) {
  const cfg = QA_BETRIEBE.referenz;
  const roh = baueLeerenBetrieb({
    name: cfg.name,
    branche: cfg.branche,
    email: cfg.kontakt,
    land: "NW",
    raum: cfg.id,
    selbstAngelegt: false,
  }).mandanten[0];
  roh.id = cfg.id;
  roh.tarif = cfg.tarif;
  roh.preisversion = PREISVERSION_1219;
  roh.preisversionZustimmungen = [];
  roh.status = "aktiv";
  roh.seit = "2026-01-01";
  roh.kontaktName = "QA Leitung Referenzbetrieb";
  roh.anschrift = "QA-Referenzstr. 75\n50667 Köln (synthetisch)";
  roh.anker = montagVon(addDays(stichtag, -30));
  roh.matrix = JSON.parse(JSON.stringify(MATRIX));
  roh.standorte = [{ id: "st1", name: "Standort Referenz (75 MA)", bundesland: "NW", land: "NW", radius: 200 }];
  /* Exakt 5 Dienstgruppen à 14 MA = 70 + 5 Reserven = 75 aktive MA, 41 h/Woche. */
  roh.einheiten = [
    { id: "g-1", name: "Dienstgruppe A", farbe: "#017070", versatz: 0, pool: false, standortId: "st1" },
    { id: "g-2", name: "Dienstgruppe B", farbe: "#2C5A8A", versatz: 1, pool: false, standortId: "st1" },
    { id: "g-3", name: "Dienstgruppe C", farbe: "#5B4A87", versatz: 2, pool: false, standortId: "st1" },
    { id: "g-4", name: "Dienstgruppe D", farbe: "#9A4A22", versatz: 3, pool: false, standortId: "st1" },
    { id: "g-5", name: "Dienstgruppe E", farbe: "#4A6B2E", versatz: 4, pool: false, standortId: "st1" },
    { id: "pool", name: "Reservepool (5 MA)", farbe: "#475569", versatz: 0, pool: true, standortId: "st1" },
  ];
  roh.dienstarten = [
    { id: "F9", name: "Frühdienst 9,75h", kurz: "F", start: "06:00", ende: "15:45", pause: 0, farbe: "#1D4ED8", faktor: 1, posten: false, quelle: null, ruhezeitNeutral: false, rufbereitschaft: false, s34a: "sachkunde", mindest: { mo_do: 10, fr: 10, sa: 10, so: 10 }, mindestQual: { fk: 2 } },
    { id: "S9", name: "Spätdienst 9,75h", kurz: "S", start: "13:45", ende: "23:30", pause: 0, farbe: "#B03A0A", faktor: 1, posten: false, quelle: null, ruhezeitNeutral: false, rufbereitschaft: false, s34a: "sachkunde", mindest: { mo_do: 10, fr: 10, sa: 10, so: 10 }, mindestQual: { fk: 2 } },
    { id: "N9", name: "Nachtdienst 9,75h", kurz: "N", start: "21:30", ende: "07:15", pause: 0, farbe: "#7C3AED", faktor: 1, posten: false, quelle: null, ruhezeitNeutral: false, rufbereitschaft: false, s34a: "sachkunde", mindest: { mo_do: 8, fr: 8, sa: 8, so: 8 }, mindestQual: { fk: 2 } },
  ];
  roh.qualifikationen = [
    { id: "fk", name: "Fachkraft / § 34a", kurz: "FK", fachkraft: true, nachweisPflicht: true },
    { id: "zuv", name: "Zuverlässigkeit geprüft — Status", kurz: "ZUV", s34a: "zuverlaessigkeit", ebene: "bund", bezug: "person", gueltigMonate: 60, nachweisPflicht: true, fachkraft: false, nurStatus: true, grundlage: "§ 34a Abs. 1 Satz 3 GewO, § 8 BewachV (synthetisch)" },
    { id: "sk", name: "Sachkundeprüfung § 34a GewO", kurz: "SK", s34a: "sachkunde", ebene: "bund", bezug: "taetigkeit", gueltigMonate: null, nachweisPflicht: true, fachkraft: false, grundlage: "§ 34a Abs. 1a Satz 2 GewO (synthetisch)" },
  ];
  roh.pakete = ["sicherheit"];
  roh.einstellungen = {
    ...roh.einstellungen,
    planFreigabePflicht: true,
    wochenstunden: 41,
    sollWochenstunden: 41,
    maxFolge: 5,
    pakete: ["sicherheit"],
    s34a: { aktiv: true, seit: "2026-01-01", von: "anlage" },
  };
  const gueltigBis = addDays(stichtag, 730);
  const gruppenPers = [];
  for (let i = 0; i < 70; i++) {
    const rolle = i === 0 ? "leitung" : i <= 2 ? "planer" : i === 3 ? "subplaner" : i === 4 ? "betriebsrat" : "mitarbeiter";
    const gid = `g-${(i % 5) + 1}`;
    const hatFk = i % 3 === 0;
    const qualIds = hatFk ? ["fk", "zuv", "sk"] : ["zuv", "sk"];
    const gp = personErstellen({
      id: `r-p${pad(i + 1, 3)}`,
      nr: i + 1,
      praefix: cfg.personalPraefix,
      index: 2500 + i,
      rolle,
      funktion: hatFk ? "Fachkraft" : "Sicherheitskraft",
      einheitId: gid,
      wochenstunden: 41,
      urlaubsanspruch: 30,
      qualIds,
      stichtag,
      rnd,
    });
    gp.springer = false;
    gp.qualNachweise = qualIds.map((qualId) => ({ qualId, vorhanden: true, ablauf: gueltigBis }));
    gruppenPers.push(gp);
  }
  for (let r = 1; r <= 5; r++) {
    const qualIds = ["fk", "zuv", "sk"];
    const rp = personErstellen({
      id: `r-res${r}`,
      nr: 70 + r,
      praefix: cfg.personalPraefix,
      index: 2600 + r,
      rolle: "mitarbeiter",
      funktion: "Reserve Fachkraft",
      einheitId: "pool",
      wochenstunden: 41,
      urlaubsanspruch: 30,
      qualIds,
      stichtag,
      rnd,
    });
    rp.springer = true;
    rp.qualNachweise = qualIds.map((qualId) => ({ qualId, vorhanden: true, ablauf: gueltigBis }));
    gruppenPers.push(rp);
  }
  roh.personen = gruppenPers;
  roh.abwesenheiten = basisAbwesenheiten(roh.personen, stichtag, 8);
  roh.schichtmodelle = [
    {
      id: "sm-ref-5", name: "5-Schicht Vollkonti 9,75h", wochen: 5,
      tage: ["-","N9","N9","N9","N9","-","-","-","S9","S9","S9","-","N9","N9","N9","-","-","-","S9","S9","S9","S9","-","-","F9","F9","-","-","F9","F9","F9","-","-","F9","F9"],
    },
  ];
  roh.freigaben = {
    "2026-12": { stand: 1, zeit: `${stichtag}T06:00:00.000Z`, durch: "QA Leitung Referenzbetrieb" },
  };
  roh.anfragen = [];
  roh.qaHinweis = {
    preisversionVorbereitet: PREISVERSION_1219,
    nettoMonatVorbereitet: QA_PREISVORBEREITUNG.basisNettoMonat,
    aufbau: "5x14+5 Reserve=75 MA, 41h/Woche",
    s34a: "vollstaendig-gueltig",
  };
  return roh;
}

/** Negativer Referenzbetrieb (fail-closed): fehlende und abgelaufene §-34a-/Fachkraft-Nachweise bei allen 75 MA. */
export function baueReferenz75NegativMandant({ stichtag = QA_STICHTAG_STANDARD, rnd = mulberry32(QA_SEED + 350) } = {}) {
  const cfg = QA_BETRIEBE.referenzNegativ;
  const roh = baueReferenz75Mandant({ stichtag, rnd });
  roh.id = cfg.id;
  roh.name = cfg.name;
  roh.kontakt = cfg.kontakt;
  roh.kontaktName = "QA Leitung Referenzbetrieb Negativ";
  roh.qualifikationen = roh.qualifikationen.map((q) => (q.id === "fk" ? { ...q, gueltigMonate: 24 } : q));
  const gueltigBis = addDays(stichtag, 730);
  const abgelaufenAm = addDays(stichtag, -30);
  roh.personen = roh.personen.map((p, idx) => {
    const nr = idx + 1;
    const istReserve = idx >= 70;
    const id = istReserve ? `rn-res${idx - 69}` : `rn-p${pad(nr, 3)}`;
    const fall = idx % 3; // 0: fehlende Zuverlässigkeit · 1: fehlende Sachkunde · 2: abgelaufene FK + fehlende §-34a-Nachweise
    let qualifikationen;
    let qualNachweise;
    if (fall === 0) {
      qualifikationen = p.qualifikationen.includes("fk") ? ["fk", "zuv", "sk"] : ["zuv", "sk"];
      qualNachweise = [
        ...(qualifikationen.includes("fk") ? [{ qualId: "fk", vorhanden: true, ablauf: gueltigBis }] : []),
        { qualId: "zuv", vorhanden: false, ablauf: gueltigBis },
        { qualId: "sk", vorhanden: true, ablauf: gueltigBis },
      ];
    } else if (fall === 1) {
      qualifikationen = p.qualifikationen.includes("fk") ? ["fk", "zuv"] : ["zuv"];
      qualNachweise = [
        ...(qualifikationen.includes("fk") ? [{ qualId: "fk", vorhanden: true, ablauf: gueltigBis }] : []),
        { qualId: "zuv", vorhanden: true, ablauf: gueltigBis },
      ];
    } else {
      qualifikationen = ["fk", "zuv"];
      qualNachweise = [
        { qualId: "fk", vorhanden: true, ablauf: abgelaufenAm },
        { qualId: "zuv", vorhanden: false, ablauf: abgelaufenAm },
      ];
    }
    return {
      ...p,
      id,
      email: `${cfg.personalPraefix.toLowerCase()}-${pad(nr, 4)}@example.invalid`,
      personalnummer: `${cfg.personalPraefix}-${pad(nr, 4)}`,
      qualifikationen,
      qualNachweise,
    };
  });
  roh.abwesenheiten = basisAbwesenheiten(roh.personen, stichtag, 8);
  roh.freigaben = {
    "2026-12": { stand: 1, zeit: `${stichtag}T06:00:00.000Z`, durch: "QA Leitung Referenzbetrieb Negativ" },
  };
  roh.qaHinweis = {
    preisversionVorbereitet: PREISVERSION_1219,
    nettoMonatVorbereitet: QA_PREISVORBEREITUNG.basisNettoMonat,
    aufbau: "5x14+5 Reserve=75 MA, 41h/Woche",
    s34a: "negativ-fehlend-und-abgelaufen",
  };
  return roh;
}

/* ------------------------- Gesamtbestand (7 zurücksetzbare Betriebe) ------------------------- */

export function baueQaBestand({ stichtag = QA_STICHTAG_STANDARD } = {}) {
  const leer = baueLeerMandant({ stichtag });
  const sicherheit = baueSicherheit99Mandant({ stichtag, rnd: mulberry32(QA_SEED + 10) });
  const pflege = bauePflege199Mandant({ stichtag, rnd: mulberry32(QA_SEED + 20) });
  const klinik = baueKlinik499Mandant({ stichtag, rnd: mulberry32(QA_SEED + 100) });
  const industrie = baueIndustrie1000Mandant({ stichtag, rnd: mulberry32(QA_SEED + 200) });
  const referenz = baueReferenz75Mandant({ stichtag, rnd: mulberry32(QA_SEED + 300) });
  const referenzNegativ = baueReferenz75NegativMandant({ stichtag, rnd: mulberry32(QA_SEED + 350) });

  const betreiberInfo = {
    firma: "CENTRIC QA Testbetreiber GmbH (synthetisch)",
    anschrift: "QA-Testweg 99\n60311 Frankfurt am Main",
    ustId: "DE000000000",
    iban: "DE00000000000000000000",
    steuersatz: 19,
    zahlungsziel: 14,
  };

  /* Schema-konforme Rechnungen gemäß server/lib/rechnungsausgang.mjs (ohne paketId wg. G9). */
  const rechnungBauen = (lfd, nummer, monat, m, nettoMonat, label) => {
    const steuer = rund2(nettoMonat * 0.19);
    const brutto = rund2(nettoMonat + steuer);
    return {
      lfd,
      erstellt: `${monat}-01T08:00:00.000Z`,
      nummer,
      art: "rechnung",
      datum: `${monat}-01`,
      faellig: `${monat}-15`,
      zeitraum: `${monat} (QA synthetisch)`,
      monat,
      mandantId: m.id,
      mandant: m.name,
      anschrift: m.anschrift,
      betreiber: { ...betreiberInfo },
      positionen: [
        { text: label, menge: "1", einzel: `${nettoMonat.toFixed(2).replace(".", ",")} €`, betrag: `${nettoMonat.toFixed(2).replace(".", ",")} €` },
      ],
      netto: nettoMonat,
      steuersatz: 19,
      steuer,
      brutto,
      standorte: m.standorte.length,
      personen: m.personen.length,
      tarif: m.tarif,
    };
  };

  return {
    version: BESTAND_VERSION,
    stand: 0,
    betreiber: betreiberInfo,
    tarife: [
      { id: "basis", name: "Basis (QA Zielpreis 2026-12-19)", grund: QA_PREISVORBEREITUNG.basisNettoMonat, planerInklusive: 2, betriebsleiterInklusive: 1, standorteInklusive: 1, mitarbeiterMax: 100 },
      { id: "pro", name: "Business (QA Zielpreis 2026-12-19)", grund: QA_PREISVORBEREITUNG.proNettoMonat, planerInklusive: 3, betriebsleiterInklusive: 1, standorteInklusive: 2, mitarbeiterMax: 200, mitarbeiterMaxProStandort: 100 },
      { id: "enterprise", name: "Enterprise (QA Zielpreis 2026-12-19)", grund: QA_PREISVORBEREITUNG.enterpriseNettoMonat, planerInklusive: 6, betriebsleiterInklusive: 1, standorteInklusive: 4, mitarbeiterMax: 500 },
    ],
    rechnungen: [
      rechnungBauen(4, "QA-2026-0004", "2026-12", pflege, QA_PREISVORBEREITUNG.proNettoMonat, "Business-Tarif (synthetische QA-Rechnung)"),
      rechnungBauen(3, "QA-2026-0003", "2026-12", klinik, QA_PREISVORBEREITUNG.enterpriseNettoMonat, "Enterprise-Tarif (synthetische QA-Rechnung)"),
      rechnungBauen(2, "QA-2026-0002", "2026-11", klinik, QA_PREISVORBEREITUNG.enterpriseNettoMonat, "Enterprise-Tarif (synthetische QA-Rechnung)"),
      rechnungBauen(1, "QA-2026-0001", "2026-12", sicherheit, QA_PREISVORBEREITUNG.basisNettoMonat, "Basis-Tarif (synthetische QA-Rechnung)"),
    ],
    protokoll: [
      { am: `${stichtag}T06:00:00.000Z`, aktion: "qa-seed", durch: "seed-qa.mjs", hinweis: "Synthetischer QA-Bestand erzeugt (7 Betriebe, 10 Rollen, 0 Echtdaten)." },
    ],
    mandanten: [leer, sicherheit, pflege, klinik, industrie, referenz, referenzNegativ],
    session: null,
  };
}

/** Erzeugt exakt 10 getrennte temporäre Testidentitäten (Laufzeit-randomBytes, 0 Klartext im Repo). */
function kontenErstellen(bestand, raum, stichtag) {
  const sicherheit = bestand.mandanten.find((m) => m.id === "qa-sicherheit-99");
  const klinik = bestand.mandanten.find((m) => m.id === "qa-klinik-499");
  const klinikIdx = bestand.mandanten.findIndex((m) => m.id === "qa-klinik-499");
  const sicherheitIdx = bestand.mandanten.findIndex((m) => m.id === "qa-sicherheit-99");
  const angelegt = `${stichtag}T06:00:00.000Z`;
  const eintraege = [];
  const hinzu = (gruppe, rolle, betrieb, mandantId, person, name) => {
    const code = zufallscode();
    eintraege.push({
      gruppe,
      code,
      konto: {
        name,
        bestand: raum,
        rolle,
        person,
        betrieb,
        mandantId,
        demo: false,
        gruppe: null,
        hinweis: "CENTRIC QA-Abnahme 20.12.2026 (synthetisch, temporär)",
        angelegt,
      },
    });
  };

  /* (1) Auf Testbestände (`qa-abnahme`) beschränkter Betreiber */
  hinzu("1.betreiber", "betreiber", 0, null, null, "CENTRIC QA – Betreiber (nur qa-abnahme)");

  /* (2)–(9) Rollen im Haupt-Abnahmebetrieb `qa-klinik-499` (alle 12 Branchenmodule) */
  const kLeitung = klinik.personen.find((p) => p.rolle === "leitung");
  const kPlaner = klinik.personen.find((p) => p.rolle === "planer");
  const kSub = klinik.personen.find((p) => p.rolle === "subplaner");
  const kMas = klinik.personen.filter((p) => p.rolle === "mitarbeiter").slice(0, 4);
  const kBr = klinik.personen.find((p) => p.rolle === "betriebsrat");
  hinzu("2.betriebsleitung", "leitung", klinikIdx, klinik.id, kLeitung.id, "CENTRIC QA Klinik – Betriebsleitung");
  hinzu("3.planer", "planer", klinikIdx, klinik.id, kPlaner.id, "CENTRIC QA Klinik – Planer");
  hinzu("4.subplaner", "subplaner", klinikIdx, klinik.id, kSub.id, "CENTRIC QA Klinik – SUB-Planer");
  kMas.forEach((p, idx) => hinzu(`${5 + idx}.mitarbeiter_${idx + 1}`, "mitarbeiter", klinikIdx, klinik.id, p.id, `CENTRIC QA Klinik – Mitarbeiter ${idx + 1}`));
  hinzu("9.betriebsrat", "betriebsrat", klinikIdx, klinik.id, kBr.id, "CENTRIC QA Klinik – Betriebsrat");

  /* (10) Benutzer eines zweiten isolierten Unternehmens (Mandantentrennung gegen `qa-klinik-499`) */
  const sLeitung = sicherheit.personen.find((p) => p.rolle === "leitung");
  hinzu("10.fremdunternehmen", "leitung", sicherheitIdx, sicherheit.id, sLeitung.id, "CENTRIC QA Sicherheit – Zweites Unternehmen");

  return eintraege;
}

/* ------------------------- Hauptfunktion ------------------------- */

export async function qaSeedAusfuehren(optionen = {}) {
  const {
    ziel,
    zugaenge = null,
    raum = QA_RAUM_STANDARD,
    stichtag = QA_STICHTAG_STANDARD,
    trocken = false,
    ueberschreiben = false,
    ohneZugaenge = false,
  } = optionen;

  if (!istTag(stichtag)) throw new Error(`Ungültiger Stichtag (JJJJ-MM-TT erwartet): ${stichtag}`);
  if (!/^[a-z0-9][a-z0-9_-]{2,60}$/i.test(raum)) throw new Error(`Ungültiger QA-Raumname: ${raum}`);

  const pruefung = zielPruefen({ ziel, zugaenge, ueberschreiben });
  if (!pruefung.ok) {
    const err = new Error(pruefung.grund);
    err.exitCode = 3;
    throw err;
  }

  const bestand = baueQaBestand({ stichtag });
  const konten = kontenErstellen(bestand, raum, stichtag);

  const zusammenfassung = {
    raum,
    stichtag,
    trocken,
    ziel: pruefung.ziel,
    zugaengeDatei: ohneZugaenge ? null : pruefung.zugaenge,
    betriebe: bestand.mandanten.map((m) => ({
      id: m.id,
      name: m.name,
      tarif: m.tarif,
      standorte: m.standorte.length,
      mitarbeiter: m.personen.length,
      planer: m.personen.filter((p) => p.rolle === "planer").length,
      betriebsleiter: m.personen.filter((p) => p.rolle === "leitung").length,
      moduleAktiv: Object.keys(m.einstellungen.branchenmodule || {}).filter((id) => m.einstellungen.branchenmodule[id]?.an === true).length,
    })),
    kontenGesamt: konten.length,
    preisvorbereitung: QA_PREISVORBEREITUNG,
  };

  if (trocken) return { ...zusammenfassung, bestand, konten };

  mkdirSync(pruefung.ziel, { recursive: true, mode: 0o700 });
  writeFileSync(
    path.join(pruefung.ziel, QA_MARKE),
    JSON.stringify({ marke: "CENTRIC_QA_ABNAHME", raum, stichtag, erstellt: `${stichtag}T06:00:00.000Z`, hinweis: "Synthetische QA-Umgebung, keine Produktionsdaten." }, null, 2) + "\n",
    { mode: 0o600 },
  );

  const vorherDaten = process.env.CENTRIC_DATEN;
  const vorherAblage = process.env.CENTRIC_ABLAGE;
  process.env.CENTRIC_DATEN = pruefung.ziel;
  process.env.CENTRIC_ABLAGE = "dateien";

  try {
    const { getStore } = await import("../../server/lib/ablage.mjs");
    const { bestandSchreiben } = await import("../../server/lib/bestand.mjs");
    const { kontoSchreiben } = await import("../../server/lib/konten.mjs");
    const { ablageSchluessel, pfeffrig } = await import("../../server/lib/codes.mjs");

    const store = getStore({ name: "centric", consistency: "strong" });
    await bestandSchreiben(store, raum, bestand, { durch: "QA-Seed (synthetisch)" });
    for (const eintrag of konten) {
      await kontoSchreiben(store, ablageSchluessel(eintrag.code), eintrag.konto);
    }

    if (!ohneZugaenge && pruefung.zugaenge) {
      const zugaengeObj = {
        warnung: "VERTRAULICH — Nur für die isolierte QA-Abnahme am 20.12.2026. Nie ins Repo, nie in Produktion verwenden.",
        raum,
        stichtag,
        hashModus: pfeffrig() ? "hmac-sha256-pfeffer" : "sha256-alt-wird-beim-login-umgeschluesselt",
        preisvorbereitung: QA_PREISVORBEREITUNG,
        zugaenge: konten.map((e) => ({
          schluessel: e.gruppe,
          name: e.konto.name,
          rolle: e.konto.rolle,
          mandantId: e.konto.mandantId,
          betrieb: e.konto.betrieb,
          person: e.konto.person,
          code: e.code,
        })),
      };
      mkdirSync(path.dirname(pruefung.zugaenge), { recursive: true, mode: 0o700 });
      writeFileSync(pruefung.zugaenge, JSON.stringify(zugaengeObj, null, 2) + "\n", { mode: 0o600 });
    }
  } finally {
    if (vorherDaten === undefined) delete process.env.CENTRIC_DATEN;
    else process.env.CENTRIC_DATEN = vorherDaten;
    if (vorherAblage === undefined) delete process.env.CENTRIC_ABLAGE;
    else process.env.CENTRIC_ABLAGE = vorherAblage;
  }

  return zusammenfassung;
}

/* ------------------------- CLI ------------------------- */

function cliLesen(argv) {
  const out = { ziel: "", zugaenge: null, raum: QA_RAUM_STANDARD, stichtag: QA_STICHTAG_STANDARD, trocken: false, ueberschreiben: false, ohneZugaenge: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--ziel") out.ziel = argv[++i] || "";
    else if (a === "--zugaenge") out.zugaenge = argv[++i] || "";
    else if (a === "--raum") out.raum = argv[++i] || "";
    else if (a === "--stichtag") out.stichtag = argv[++i] || "";
    else if (a === "--trocken") out.trocken = true;
    else if (a === "--ueberschreiben") out.ueberschreiben = true;
    else if (a === "--ohne-zugaenge") out.ohneZugaenge = true;
    else throw new Error(`Unbekannte Option: ${a}`);
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = cliLesen(process.argv.slice(2));
    const ergebnis = await qaSeedAusfuehren(args);
    process.stdout.write(JSON.stringify({
      ok: true,
      raum: ergebnis.raum,
      stichtag: ergebnis.stichtag,
      trocken: ergebnis.trocken,
      ziel: ergebnis.ziel,
      zugaengeDatei: ergebnis.zugaengeDatei,
      betriebe: ergebnis.betriebe,
      kontenGesamt: ergebnis.kontenGesamt,
    }, null, 2) + "\n");
  } catch (err) {
    process.stderr.write(`QA-Seed abgelehnt: ${String(err && err.message ? err.message : err)}\n`);
    process.exitCode = err && err.exitCode ? err.exitCode : 1;
  }
}
