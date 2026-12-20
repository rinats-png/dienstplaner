#!/usr/bin/env node
/**
 * Deterministische Referenz-Fixtures für die 4 Vergleichspfade aus
 * `docs/betrieb/RUST-POSTGRES-PILOT-PLAN.md`.
 *
 * Reproduzierbarer PRNG (Mulberry32, fester Seed 20261219), keine Zufallsschwankung,
 * keine echten Personendaten, keine Berührung von Produktion oder src/server-Code.
 *
 * CLI:
 *   node werkzeug/perf-referenz/pilot-fixtures.mjs [--groessen 100,250,500]
 */
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  AKTUELLE_PREISVERSION,
  PREISVERSION_1211,
  PREISVERSION_1219,
  jahresUpgradeDifferenzBerechnen,
  jahresVorauszahlungBerechnen,
  passenderTarif,
  preisRechnen,
} from "../../server/lib/preise.mjs";

export const STANDARD_SEED = 20261219;
export const GROESSEN = Object.freeze([100, 250, 500, 1000, 5000]);
const ZYKLUS = Object.freeze(["F", "F", "F", "F", "F", "-", "-", "S", "S", "S", "S", "S", "-", "-", "N", "N", "N", "N", "N", "-", "-", "-", "-", "-"]);
const QUALIFIKATIONEN = Object.freeze(["pflegefachkraft", "ersthilfe", "wachleitung", "anlagenfuehrer", "pforte"]);
const EINHEITEN = Object.freeze(["Nord", "Mitte", "Sued", "West"]);
const SCHICHT_ZEIT = Object.freeze({
  F: { start: 360, ende: 840 },
  S: { start: 840, ende: 1320 },
  N: { start: 1320, ende: 1800 },
});
const SOLL_JE_SCHICHT = Object.freeze({ F: 4, S: 3, N: 2 });

/** Mulberry32: einfacher, schneller, bitgenau reproduzierbarer PRNG. */
export function erzeugeSeed(seed = STANDARD_SEED) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Kanonischer JSON-String mit sortierten Objektschlüsseln für stabile Hashes. */
export function kanonischJson(wert) {
  if (wert === null || typeof wert !== "object") return JSON.stringify(wert);
  if (Array.isArray(wert)) return `[${wert.map(kanonischJson).join(",")}]`;
  const schluessel = Object.keys(wert).sort();
  return `{${schluessel.map((k) => `${JSON.stringify(k)}:${kanonischJson(wert[k])}`).join(",")}}`;
}

export function sha256Hex(wert) {
  const roh = typeof wert === "string" ? wert : kanonischJson(wert);
  return createHash("sha256").update(roh, "utf8").digest("hex");
}

/** Synthetischer Datensatz für genau `maAnzahl` Mitarbeitende. */
export function erzeugeFixture(maAnzahl, seed = STANDARD_SEED) {
  if (!Number.isInteger(maAnzahl) || maAnzahl <= 0) {
    throw new Error(`Ungültige Mitarbeiteranzahl: ${String(maAnzahl)}`);
  }
  const rand = erzeugeSeed(seed + maAnzahl * 17);
  const standortAnzahl = maAnzahl <= 100 ? 1 : maAnzahl <= 500 ? 4 : 5;
  const mandantId = `pilot-${maAnzahl}`;
  const fremdMandantId = `pilot-fremd-${maAnzahl}`;

  const mandant = {
    id: mandantId,
    name: `Synthetischer Pilotbetrieb ${maAnzahl} MA`,
    monat: "2026-12",
    preisversion_referenz: AKTUELLE_PREISVERSION,
    ziel_tarifstruktur: "2026-12-19",
    standorte: Array.from({ length: standortAnzahl }, (_, i) => ({
      id: `st-${i + 1}`,
      name: `Standort ${EINHEITEN[i % EINHEITEN.length]} ${i + 1}`,
    })),
    aktive_ma_soll: maAnzahl,
    fremd_mandant_negativprobe: fremdMandantId,
  };

  const personal = Array.from({ length: maAnzahl }, (_, i) => {
    const gruppe = i % 6;
    const standort = mandant.standorte[i % standortAnzahl].id;
    const aktiv = true;
    const qualAnzahl = 1 + Math.floor(rand() * 2);
    const quals = [];
    for (let q = 0; q < qualAnzahl; q += 1) {
      const name = QUALIFIKATIONEN[(i + q + Math.floor(rand() * QUALIFIKATIONEN.length)) % QUALIFIKATIONEN.length];
      if (!quals.includes(name)) quals.push(name);
    }
    quals.sort();
    return {
      id: `ma-${String(i + 1).padStart(5, "0")}`,
      kuerzel: `P${String(i + 1).padStart(5, "0")}`,
      nachname: `Muster${String(i + 1).padStart(5, "0")}`,
      standort_id: standort,
      gruppe,
      aktiv,
      qualifikationen: quals,
      soll_stunden_monat: 160 - (i % 3) * 16,
    };
  });

  /* 31-Tage-Monatsplan (Dezember 2026), jede 29. Person erhält eine gezielte Ruhezeitabweichung zur Prüfpfad-Messung. */
  const tage = Array.from({ length: 31 }, (_, d) => d + 1);
  const monatsplan = personal.map((p, idx) => {
    const schichten = tage.map((tag) => {
      let code = ZYKLUS[(tag - 1 + p.gruppe * 4) % 24];
      if (idx % 29 === 0 && tag === 10) code = "N";
      if (idx % 29 === 0 && tag === 11) code = "F";
      return code;
    });
    return { person_id: p.id, schichten };
  });

  return { mandant, personal, monatsplan };
}

/** Pfad 1: Mandanten-Lesepfad inkl. Cross-Tenant-Negativprobe. */
export function pfadMandantLesen(fixture) {
  return {
    mandant_id: fixture.mandant.id,
    standorte: fixture.mandant.standorte.length,
    aktive_ma: fixture.personal.filter((p) => p.aktiv).length,
    cross_tenant_probe: {
      angefragt: fixture.mandant.fremd_mandant_negativprobe,
      erwarteter_status: 403,
    },
  };
}

/** Pfad 2: Personal-Filter & deterministische Sortierung (Qualifikation + Standort + Name). */
export function pfadPersonalFilterSort(fixture) {
  const gefiltert = fixture.personal
    .filter((p) => p.aktiv && p.qualifikationen.includes("pflegefachkraft"))
    .sort((a, b) => a.standort_id.localeCompare(b.standort_id) || a.nachname.localeCompare(b.nachname));
  return {
    treffer_anzahl: gefiltert.length,
    erste_fuenf: gefiltert.slice(0, 5).map((p) => p.id),
    letzte_id: gefiltert.length ? gefiltert[gefiltert.length - 1].id : null,
  };
}

/** Pfad 3: Monatsplan-Regelprüfung (Ruhezeit < 660 Min, tägliche Unterbesetzung). */
export function pfadMonatsplanPruefung(fixture) {
  let ruhezeitVerstoesse = 0;
  let unterbesetzungsTage = 0;
  const besetzungTag = Array.from({ length: 31 }, () => ({ F: 0, S: 0, N: 0 }));

  for (const eintrag of fixture.monatsplan) {
    let vorEnde = null;
    for (let t = 0; t < eintrag.schichten.length; t += 1) {
      const code = eintrag.schichten[t];
      if (code === "-") {
        vorEnde = null;
        continue;
      }
      besetzungTag[t][code] += 1;
      const z = SCHICHT_ZEIT[code];
      const startAbs = t * 1440 + z.start;
      const endeAbs = t * 1440 + z.ende;
      if (vorEnde !== null && startAbs - vorEnde < 660) {
        ruhezeitVerstoesse += 1;
      }
      vorEnde = endeAbs;
    }
  }

  for (const tag of besetzungTag) {
    if (tag.F < SOLL_JE_SCHICHT.F || tag.S < SOLL_JE_SCHICHT.S || tag.N < SOLL_JE_SCHICHT.N) {
      unterbesetzungsTage += 1;
    }
  }

  return {
    tage: 31,
    gepruefte_personen: fixture.monatsplan.length,
    ruhezeit_verstoesse: ruhezeitVerstoesse,
    unterbesetzungs_tage: unterbesetzungsTage,
    summe_schichten: besetzungTag.reduce((s, d) => s + d.F + d.S + d.N, 0),
  };
}

/** Ganzzahl-Cent-Berechnung für bestätigte Tarifstruktur 2026-12-19. */
function berechneZielEckwert20261219(szenario) {
  const { planer, standortPersonen, pakete } = szenario;
  const SOLL_1219 = {
    basis: { grundCent: 7900, planerInkl: 2, standorteInkl: 1, maxMa: 100, paketeInkl: 0, blInkl: 1 },
    pro: { grundCent: 19900, planerInkl: 3, standorteInkl: 2, maxMa: 200, maxMaProStandort: 100, paketeInkl: 0, blInkl: 1 },
    enterprise: { grundCent: 37900, planerInkl: 6, standorteInkl: 4, maxMa: 500, paketeInkl: 2, blInkl: 1 },
  };
  const PAKET_CENT_1219 = { sicherheit: 7900, pflege: 3900, klinik: 12900, industrie: 5900 };
  const gesamtMa = standortPersonen.reduce((a, b) => a + b, 0);
  const maxJeSt = standortPersonen.length ? Math.max(...standortPersonen) : 0;
  let tarifId = null;
  if (planer < 16 && standortPersonen.length <= 4 && gesamtMa <= 500) {
    if (standortPersonen.length <= 1 && gesamtMa <= 100) tarifId = "basis";
    else if (standortPersonen.length <= 2 && gesamtMa <= 200 && (standortPersonen.length < 2 || maxJeSt <= 100)) tarifId = "pro";
    else tarifId = "enterprise";
  }
  if (!tarifId) {
    return { tarif: "grosskunde_anfrage", gesamt_cent: null, grund_cent: null, inklusiv_pakete: null };
  }
  const s = SOLL_1219[tarifId];
  const zusatzPlanerCent = Math.max(0, planer - s.planerInkl) * 2500;
  const ohnePflegeBeiKlinik = pakete.includes("klinik") ? pakete.filter((p) => p !== "pflege") : [...pakete];
  const sortiert = [...new Set(ohnePflegeBeiKlinik)].sort((a, b) => PAKET_CENT_1219[b] - PAKET_CENT_1219[a]);
  const wunsch = pakete.includes("klinik") && tarifId === "enterprise" ? ["klinik", "sicherheit"].filter((id) => sortiert.includes(id)) : [];
  const reihe = [...wunsch, ...sortiert.filter((id) => !wunsch.includes(id))];
  const freieIds = new Set(reihe.slice(0, s.paketeInkl));
  const paketeAbgedeckt = pakete.filter((id) =>
    freieIds.has(id) || (id === "pflege" && pakete.includes("klinik") && freieIds.has("klinik"))
  ).length;
  const paketCent = reihe.slice(s.paketeInkl).reduce((sum, id) => sum + PAKET_CENT_1219[id], 0);
  return {
    tarif: tarifId,
    gesamt_cent: s.grundCent + zusatzPlanerCent + paketCent,
    grund_cent: s.grundCent,
    planer_inkl: s.planerInkl,
    betriebsleiter_inkl: s.blInkl,
    inklusiv_pakete: s.paketeInkl,
    pakete_abgedeckt: paketeAbgedeckt,
  };
}

/** Pfad 4: Tarifberechnungs-Matrix (99/100/101, 499/500/501, klinik+pflege Inklusivpakete) gegen Node-Referenz. */
export function pfadTarifberechnung() {
  const szenarien = [
    { id: "basis-99", aktiveMa: 99, standorte: 1, standortPersonen: [99], planer: 2, tarifNode: "basis", pakete: [] },
    { id: "basis-100", aktiveMa: 100, standorte: 1, standortPersonen: [100], planer: 2, tarifNode: "basis", pakete: [] },
    { id: "uebergang-101", aktiveMa: 101, standorte: 2, standortPersonen: [60, 41], planer: 3, tarifNode: "pro", pakete: ["pflege"] },
    { id: "enterprise-499", aktiveMa: 499, standorte: 4, standortPersonen: [150, 129, 120, 100], planer: 6, tarifNode: "enterprise", pakete: ["klinik", "pflege"] },
    { id: "enterprise-500", aktiveMa: 500, standorte: 4, standortPersonen: [150, 130, 120, 100], planer: 6, tarifNode: "enterprise", pakete: ["klinik", "pflege"] },
    { id: "grosskunde-501", aktiveMa: 501, standorte: 5, standortPersonen: [150, 130, 101, 60, 60], planer: 8, tarifNode: "enterprise", pakete: ["klinik", "pflege", "sicherheit"] },
  ];

  const ergebnisse = szenarien.map((s) => {
    const nodeRef = preisRechnen(PREISVERSION_1211, {
      tarif: s.tarifNode,
      planer: s.planer,
      standortPersonen: s.standortPersonen,
      pakete: s.pakete,
      inklusivPaket: s.pakete.includes("klinik") ? "klinik" : null,
      stichtag: "2026-12-11",
    });
    return {
      id: s.id,
      aktive_ma: s.aktiveMa,
      standorte: s.standorte,
      pakete: [...s.pakete].sort(),
      node_referenz_2026_12_11: {
        version: nodeRef.version,
        tarif: nodeRef.tarif,
        gesamt_cent: Math.round(nodeRef.gesamt * 100),
        zwischensumme_cent: Math.round(nodeRef.zwischensumme * 100),
        individuelles_angebot: nodeRef.individuellesAngebot,
      },
      ziel_eckwert_2026_12_19: berechneZielEckwert20261219(s),
    };
  });

  const cent = (e) => Math.round(e * 100);
  const rechne = (eingabe) => {
    const tarif = eingabe.tarif || passenderTarif(PREISVERSION_1219, { planer: eingabe.planer, standortPersonen: eingabe.standortPersonen }).tarif;
    return {
      tarif,
      gesamt_cent: cent(preisRechnen(PREISVERSION_1219, { ...eingabe, tarif, stichtag: "2026-12-19" }).gesamt),
    };
  };
  const referenzenS8 = [
    { id: "s8-01-basis-2pl", ...rechne({ planer: 2, standortPersonen: [100] }), erwartet_cent: 7900 },
    { id: "s8-02-basis-3pl", ...rechne({ planer: 3, standortPersonen: [100] }), erwartet_cent: 10400 },
    { id: "s8-03-business-60-41-pflege", ...rechne({ planer: 3, standortPersonen: [60, 41], pakete: ["pflege"] }), erwartet_cent: 23800 },
    { id: "s8-04-business-100-100", ...rechne({ planer: 1, standortPersonen: [100, 100] }), erwartet_cent: 19900 },
    { id: "s8-05-enterprise-101-50", ...rechne({ planer: 1, standortPersonen: [101, 50] }), erwartet_cent: 37900 },
    { id: "s8-06-enterprise-201", ...rechne({ planer: 1, standortPersonen: [201] }), erwartet_cent: 37900 },
    { id: "s8-07-enterprise-3x45", ...rechne({ planer: 1, standortPersonen: [45, 45, 45] }), erwartet_cent: 37900 },
    { id: "s8-08-enterprise-4pakete-default", ...rechne({ tarif: "enterprise", planer: 6, standortPersonen: [100], pakete: ["sicherheit", "pflege", "klinik", "industrie"] }), erwartet_cent: 43800 },
    { id: "s8-09-enterprise-wahl-si", ...rechne({ tarif: "enterprise", planer: 6, standortPersonen: [100], pakete: ["sicherheit", "pflege", "klinik", "industrie"], inklusivPakete: ["sicherheit", "industrie"] }), erwartet_cent: 50800 },
    { id: "s8-10-basis-jahresvorauszahlung", tarif: "basis", gesamt_cent: cent(jahresVorauszahlungBerechnen(79).jahresNetto), erwartet_cent: 85320 },
    { id: "s8-11-upgrade-6m-business", tarif: "pro", gesamt_cent: jahresUpgradeDifferenzBerechnen(79, 199, 6).differenzCent, erwartet_cent: 64800 },
  ];

  return {
    aktive_node_version: AKTUELLE_PREISVERSION,
    ziel_referenz: PREISVERSION_1219,
    business_pro_offen: false,
    jahresrabatt_prozent_offen: false,
    referenzen_s8: referenzenS8,
    szenarien: ergebnisse,
  };
}

/** Erstellt vollständiges Prüfbericht-Objekt inkl. SHA-256 je Pfad für eine Betriebsgröße. */
export function pruefePilotFixtures(maAnzahl, seed = STANDARD_SEED) {
  const fixture = erzeugeFixture(maAnzahl, seed);
  const p1 = pfadMandantLesen(fixture);
  const p2 = pfadPersonalFilterSort(fixture);
  const p3 = pfadMonatsplanPruefung(fixture);
  const p4 = pfadTarifberechnung();
  return {
    ma_anzahl: maAnzahl,
    seed,
    fixture_bytes_approx: JSON.stringify(fixture).length,
    pfade: {
      mandant_lesen: { daten: p1, sha256: sha256Hex(p1) },
      personal_filter_sort: { daten: p2, sha256: sha256Hex(p2) },
      monatsplan_pruefung: { daten: p3, sha256: sha256Hex(p3) },
      tarifberechnung: { daten: p4, sha256: sha256Hex(p4) },
    },
  };
}

function parseGroessen(argv) {
  const idx = argv.indexOf("--groessen");
  if (idx >= 0 && argv[idx + 1]) {
    return argv[idx + 1].split(",").map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n > 0);
  }
  return [...GROESSEN];
}

function main() {
  const groessen = parseGroessen(process.argv.slice(2));
  const bericht = groessen.map((g) => {
    const r = pruefePilotFixtures(g);
    return {
      ma_anzahl: r.ma_anzahl,
      fixture_bytes: r.fixture_bytes_approx,
      sha256: Object.fromEntries(Object.entries(r.pfade).map(([k, v]) => [k, v.sha256])),
    };
  });
  console.log(JSON.stringify({ seed: STANDARD_SEED, ergebnisse: bericht }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
