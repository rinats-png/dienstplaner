/* ==========================================================================
   W16C-REQ042-OPT — Harte Äquivalenz-Regressionstests (100 % SHA-256-gleich)

   Prüft bit-/SHA-256-identisches Verhalten der Wave-16C-Hot-Path-Optimierungen:
   1. W16C-DM-01 (dienstmodell-simulator.mjs): Vorberechnung + Basis-Zähler /
      Differenz-Subtraktion + Zero-Alloc Fisher-Yates (Int32Array + Stamp)
      gegen die unoptimierte Referenz-Implementation (inkl. mulberry32-Parity,
      Object.create(null), Qualifikationen mit Ablauf/nurStatus/>31-Fallback,
      Abwesenheiten inkl. inaktiv, Eintritt/Austritt, Kleingruppe, doppelte
      Personen-IDs, Einheitenbedarf-Fallback, DST & zweiterAbschnitt).
   2. W16C-PL-01 (planer.mjs, plan.mjs, einsatz.mjs, befunde.mjs, regelwerk.mjs,
      fachpruefung.mjs, anheften.mjs, schutzpruefung.mjs, textformat.mjs):
      - Goldene SHA-256-Hashes aus Basiscommit 559590f15 für planerEinstieg
        (basis, partitioned >=120 MA, Object.create(null), einheitenbedarf,
        posten, vorgaben, erfassung leer/dicht, angeheftet).
      - ersatzruhetage mit { hatDienstNr, istFeiertagNr } exakt gleich zur
        reinen ISO-Referenz über 200 deterministische Zufallspläne.
      - dauerAm & ruhezeitStunden (DST-Fast-Path) exakt gleich zur
        fenster()/uhrversatz()-Referenz (inkl. März-/Oktober-Wechsel, Nachtdienst,
        24h-Dienst, zweiterAbschnitt, ungültige Zeiten fail-closed).
      - fKurz exakt gleich zur pISO()-Referenz.
      - Unveränderte Schutzgrenzen (MINDEST_MAX=999, AUSFALL_GRENZEN.personen=2000).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import {
  AUSFALL_STUFEN,
  STANDARD_SEED,
  ausfallSzenarioSeeded,
  berechneGruppenVersatz,
  mulberry32,
  personenVerteilen,
  simuliereDienstmodell,
} from "../server/lib/engine/dienstmodell-simulator.mjs";
import { DIENSTMODELL_BIBLIOTHEK, bestandAlsModell, modellAufBetriebAbbilden } from "../server/lib/engine/dienstmodell-bibliothek.mjs";
import { vergleicheKandidaten } from "../server/lib/engine/dienstmodell-bewertung.mjs";
import { planerEinstieg } from "../server/lib/engine/planer.mjs";
import { personTag, ptagLaufCacheSetzen } from "../server/lib/engine/plan.mjs";
import { ersatzVorschlaege } from "../server/lib/engine/einsatz.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { fKurz } from "../server/lib/engine/textformat.mjs";
import {
  ERSATZ_TAGE_FEIERTAG,
  ERSATZ_TAGE_SONNTAG,
  addDays,
  between,
  dauer,
  dauerAm,
  dow,
  ersatzruhetage,
  fenster,
  pISO,
  pad,
  ruhezeitStunden,
  uhrversatz,
  arbeitsEnde,
} from "../server/lib/regelwerk.mjs";
import { ohneZeiten, tagNr, tagAus, zweiterAbschnittLage } from "../server/lib/schutzpruefung.mjs";
import { feiertag } from "../server/lib/feiertage.mjs";
import { imDienst, qualGueltig } from "../server/lib/fachpruefung.mjs";
import { mindestFuer } from "../server/lib/isteinfrieren.mjs";
import { kleingruppeK } from "../server/lib/kleingruppe.mjs";
import { MINDEST_MAX } from "../server/lib/gestalt.mjs";
import { AUSFALL_GRENZEN } from "../server/lib/intelligence/funktionen/ausfallvorschlag.mjs";

const HEUTE = "2026-12-20";
const YM = "2027-02";
const sha256 = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");

/** Goldene SHA-256-Referenzen aus Basiscommit 559590f15 für simuliereDienstmodell + vergleicheKandidaten.
 *  Nach W13B (#1099) stuft server/lib/engine/dienstmodell-bewertung.mjs:163-167 (kernBewertbar) Modelle ohne gemessene
 *  Besetzung und Belastbarkeit auf status "nicht_bewertbar" hinter "empfohlen" ein (geteilter-dienst-flex, tags-mo-fr,
 *  vier-schicht-10h, fuenf-schicht; sonst byte-gleich inkl. gesamtScore/kategorien/simulation; befunde.mjs:650 hat hier 0 Diff). */
const GOLDEN_DM = Object.freeze({
  vollzyklus: "a4d9fd3d955917e5bf0a46a71a139b657042fa78b228f00ed72078dfa0914e48",
  monat: "d93999e0c685a97d2a07f56a22ae168f62ad3b72fc78ac86fbfa56e76a52f6c6",
  quartal: "8d49a9d77998385710e814e071e57376e22aa3c2865a1bb234826976103293a6",
});

/** Goldene SHA-256-Referenzen aus unoptimiertem Commit 559590f15. */
const GOLDEN_PLANER = Object.freeze({
  basis: "a56c509d7adc80714d0f9e9f9a647a0c8cb66d9d9b6b29378b6e758ddf446ea0",
  partitioned: "51d3ac999ae8ab752b6aa289b4941ac0de62927a13b8b01d8fe408a594c7f145",
  nullproto: "a56c509d7adc80714d0f9e9f9a647a0c8cb66d9d9b6b29378b6e758ddf446ea0",
  // Hash neu festgelegt 01.01.2027: Besetzung/Mindestqualifikation wird zum Schichtdatum bewertet (Betreiberentscheidung P0), nicht zum Tagesdatum.
  einheitenbedarf: "b222f1f2800c4fe8239ea7fe2c8df004b020d23694d4f396259791162dffff9d",
  // Hash neu festgelegt 01.01.2027 (Qualifikation zum Schichtdatum, s. einheitenbedarf).
  posten: "028455f67028497a300f69f903644130cb36135c9c929dda2e6e0cb7a021c5fc",
  vorgaben: "a56c509d7adc80714d0f9e9f9a647a0c8cb66d9d9b6b29378b6e758ddf446ea0",
  erfassung_empty: "a56c509d7adc80714d0f9e9f9a647a0c8cb66d9d9b6b29378b6e758ddf446ea0",
  // Hash neu festgelegt 01.01.2027 (Qualifikation zum Schichtdatum, s. einheitenbedarf).
  erfassung_dense: "fbe7b94b653d68d87dcbd12fdeef3808d416a2f26505f169d950af2c3c554b54",
  anheftung: "1cb131f581cb7e119602fd778ead86aa4985a7a3c5818b9b25eb6804ce91129a",
});

/** Unoptimierte Referenz-Implementation von ausfallSzenarioSeeded (pre-W16C). */
function ausfallSzenarioReferenz(m, modell, zeiten, mapping, gruppen, versatz, tage, abwJePerson, optionen = {}) {
  const seed = optionen.seed ?? STANDARD_SEED;
  const stufen = Array.isArray(optionen.stufen) && optionen.stufen.length ? optionen.stufen : AUSFALL_STUFEN;
  const modi = Array.isArray(optionen.modi) && optionen.modi.length ? optionen.modi : ["gleichmaessig", "seeded_welle", "kritische_quals"];
  const subSeeds = Math.max(1, Math.min(40, Number(optionen.subSeeds) || 20));
  const mitAbw = optionen.mitAbwesenheiten !== false;
  const kleingruppe = Boolean(optionen.kleingruppe);
  const phasenStart = Number.isInteger(optionen.phasenStart) ? optionen.phasenStart : 0;
  const alleReg = gruppen.flat();
  const pruefTage = Array.isArray(optionen.pruefTage) && optionen.pruefTage.length ? optionen.pruefTage : [tage[0]];
  const land = m.bundesland || null;
  const len = modell.tage.length;

  const kritSet = new Set();
  for (const da of m.dienstarten || []) {
    for (const [qid, n] of Object.entries((da && da.mindestQual) || {})) if (n > 0) kritSet.add(qid);
  }
  for (const q of m.qualifikationen || []) if (q && q.nachweisPflicht === true) kritSet.add(q.id);
  const kritIds = [...kritSet].sort();

  const verdeckteQual = optionen.verdeckteQual instanceof Set
    ? optionen.verdeckteQual
    : (() => {
      const s = new Set();
      const k = kleingruppeK(m);
      if (kleingruppe) return new Set(kritIds);
      if (k <= 1) return s;
      for (const qid of kritIds) {
        for (const d of pruefTage) {
          let n = 0;
          for (const p of alleReg) if (imDienst(p, d) && qualGueltig(m, p, qid, d)) n++;
          if (n > 0 && n < k) { s.add(qid); break; }
        }
      }
      return s;
    })();
  const kritIdsSichtbar = kritIds.filter((q) => !verdeckteQual.has(q));
  const betriebsArten = new Map((m.dienstarten || []).filter((d) => d && !d.posten).map((d) => [d.id, d]));

  const abw = (pid, d) => {
    const arr = abwJePerson.get(pid);
    if (!arr) return false;
    return arr.some((a) => d >= a.von && d <= a.bis);
  };
  const einheitsBedarf = (did, d) => {
    let sum = 0;
    let gef = false;
    const w = dow(d);
    const feld = w === 6 ? "so" : w === 5 ? "sa" : w === 4 ? "fr" : "mo_do";
    const fei = !!feiertag(d, land);
    for (const e of m.einheiten || []) {
      if (!e || e.pool || !e.bedarf || typeof e.bedarf !== "object") continue;
      const satz = e.bedarf[did];
      if (!satz || typeof satz !== "object") continue;
      const wt = Number(satz[feld]);
      const so = Number(satz.so);
      if (!Number.isFinite(wt) && !Number.isFinite(so)) continue;
      gef = true;
      sum += Math.max(Number.isFinite(wt) && wt > 0 ? wt : 0, fei && Number.isFinite(so) && so > 0 ? so : 0);
    }
    return gef ? sum : 0;
  };
  const bewerten = (aus) => {
    let unterdeckt = 0;
    let leer = 0;
    let qualLuecken = 0;
    let sichtQual = 0;
    let verdQual = 0;
    for (let ti = 0; ti < tage.length; ti++) {
      const d = tage[ti];
      const bes = new Map();
      const pers = new Map();
      for (let gi = 0; gi < gruppen.length; gi++) {
        const code = modell.tage[((ti + phasenStart - versatz[gi]) % len + len) % len];
        if (!code || code === "-") continue;
        const mid = mapping[code] || code;
        const akt = gruppen[gi].filter((p) => imDienst(p, d) && !aus.has(p.id) && (!mitAbw || !abw(p.id, d)));
        bes.set(mid, (bes.get(mid) || 0) + akt.length);
        let pl = pers.get(mid);
        if (!pl) { pl = []; pers.set(mid, pl); }
        for (const p of akt) pl.push(p);
      }
      for (const key of modell.dienste) {
        const mid = mapping[key] || key;
        const bda = betriebsArten.get(mid);
        if (!bda) continue;
        const sollD = mindestFuer(m, bda, d) || 0;
        const soll = sollD > 0 ? sollD : einheitsBedarf(mid, d);
        const qualAnf = Object.entries(bda.mindestQual || {}).filter(([, n]) => n > 0);
        if (!(soll > 0) && !qualAnf.length) continue;
        const ist = bes.get(mid) || 0;
        if (soll > 0) {
          if (ist === 0) leer++;
          if (ist < soll) unterdeckt++;
        }
        if (!kleingruppe && qualAnf.length) {
          const anw = pers.get(mid) || [];
          for (const [qid, noetig] of qualAnf) {
            if (verdeckteQual.has(qid)) { verdQual++; continue; }
            sichtQual++;
            if (anw.filter((p) => qualGueltig(m, p, qid, d)).length < noetig) qualLuecken++;
          }
        }
      }
    }
    const qualVerdecktKomplett = kleingruppe || (verdQual > 0 && sichtQual === 0);
    return { unterdeckteSchichten: unterdeckt, leereSchichten: leer, qualifikationsLuecken: qualVerdecktKomplett ? null : qualLuecken };
  };
  const perz = (s, q) => s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))];
  const erg = [];
  for (const modus of modi) {
    for (const anteil of stufen) {
      const betroffenAnzahl = anteil <= 0 ? 0 : Math.min(alleReg.length, Math.max(1, Math.round(alleReg.length * anteil)));
      if (modus === "seeded_welle" && anteil > 0 && alleReg.length > 0) {
        const werte = [];
        let maxLeer = 0;
        let maxQual = 0;
        let qualAlleNull = true;
        for (let s = 0; s < subSeeds; s++) {
          const rng = mulberry32(seed + Math.round(anteil * 1000) + s * 31);
          const misch = [...alleReg];
          for (let i = misch.length - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            const tmp = misch[i];
            misch[i] = misch[j];
            misch[j] = tmp;
          }
          const aus = new Set(misch.slice(0, betroffenAnzahl).map((p) => p.id));
          const r = bewerten(aus);
          werte.push(r.unterdeckteSchichten);
          maxLeer = Math.max(maxLeer, r.leereSchichten);
          if (r.qualifikationsLuecken !== null) { qualAlleNull = false; maxQual = Math.max(maxQual, r.qualifikationsLuecken); }
        }
        werte.sort((a, b) => a - b);
        const p50 = perz(werte, 0.5);
        const p95 = perz(werte, 0.95);
        erg.push({
          anteil, seed, modus, betroffenAnzahl,
          unterdeckteSchichten: p50,
          leereSchichten: maxLeer,
          qualLuecken: kleingruppe || qualAlleNull ? null : maxQual,
          p50Unterdeckung: p50,
          p95Unterdeckung: p95,
          haltbar: maxLeer === 0 && p95 === 0,
          hinweisKleingruppe: kleingruppe || verdeckteQual.size > 0,
        });
      } else if (modus === "kritische_quals" && anteil > 0 && !kleingruppe && verdeckteQual.size > 0 && kritIdsSichtbar.length === 0) {
        erg.push({
          anteil, seed, modus, betroffenAnzahl: 0,
          unterdeckteSchichten: null, leereSchichten: null, qualLuecken: null, haltbar: null, hinweisKleingruppe: true,
        });
      } else {
        const aus = new Set();
        if (modus === "kritische_quals" && anteil > 0 && !kleingruppe && kritIdsSichtbar.length > 0) {
          const traeger = alleReg.filter((p) => kritIdsSichtbar.some((q) => pruefTage.some((d) => imDienst(p, d) && qualGueltig(m, p, q, d))));
          const n = Math.min(traeger.length, Math.max(1, Math.round(traeger.length * anteil)));
          traeger.slice(0, n).forEach((p) => aus.add(p.id));
        } else if (anteil > 0) {
          let gew = 0;
          let runde = 0;
          while (gew < betroffenAnzahl && runde < alleReg.length) {
            for (let gi = 0; gi < gruppen.length && gew < betroffenAnzahl; gi++) {
              if (runde < gruppen[gi].length) { aus.add(gruppen[gi][runde].id); gew++; }
            }
            runde++;
          }
        }
        const r = bewerten(aus);
        erg.push({
          anteil, seed, modus, betroffenAnzahl: aus.size,
          unterdeckteSchichten: r.unterdeckteSchichten,
          leereSchichten: r.leereSchichten,
          qualLuecken: r.qualifikationsLuecken,
          haltbar: r.leereSchichten === 0 && r.unterdeckteSchichten === 0,
          hinweisKleingruppe: kleingruppe || (modus === "kritische_quals" && verdeckteQual.size > 0),
        });
      }
    }
  }
  return erg;
}

function makeDmBetrieb({ nullProto = false, dupIds = false, qualAnzahl = 0, mitBedarfFallback = false, kleingruppe = false } = {}) {
  const n = kleingruppe ? 4 : 30;
  const vieleQuals = qualAnzahl > 0;
  const qualifikationen = vieleQuals
    ? Array.from({ length: qualAnzahl }, (_, i) => ({ id: `q${i}`, name: `Q${i}`, ...(i % 2 === 0 ? { gueltigMonate: 12 } : { nurStatus: i % 3 === 0 }) }))
    : [
      { id: "fk", name: "FK", gueltigMonate: 24, nachweisPflicht: true },
      { id: "ns", name: "NS", nurStatus: true },
      { id: "unb", name: "Unbefristet" },
    ];
  const mq = nullProto ? Object.create(null) : {};
  if (vieleQuals) {
    for (let i = 0; i < qualAnzahl; i++) mq[`q${i}`] = 1;
  } else {
    mq.fk = 1;
    mq.ns = 1;
    mq.unb = 1;
  }
  const personen = Array.from({ length: n }, (_, i) => {
    const id = dupIds && i === 5 ? "p-1" : `p-${i + 1}`;
    const quals = vieleQuals
      ? qualifikationen.filter((_, qi) => (i + qi) % 3 === 0).map((q) => q.id)
      : [...(i % 2 === 0 ? ["fk"] : []), ...(i % 3 === 0 ? ["ns"] : []), ...(i % 4 === 0 ? ["unb"] : [])];
    const qualNachweise = vieleQuals
      ? qualifikationen.map((q, qi) => (q.nurStatus ? { qualId: q.id, vorhanden: (i + qi) % 2 === 0 } : { qualId: q.id, ablauf: (i + qi) % 5 === 0 ? "2027-01-12" : "2028-06-01" }))
      : [
        ...(i % 2 === 0 ? [{ qualId: "fk", ablauf: i === 4 ? "2027-01-15" : "2028-06-01" }] : []),
        ...(i % 3 === 0 ? [{ qualId: "ns", vorhanden: i % 6 === 0 }] : []),
      ];
    return {
      id,
      vorname: `V${i + 1}`,
      nachname: `N${i + 1}`,
      einheit: `g-${(i % 4) + 1}`,
      rolle: "mitarbeiter",
      wochenstunden: i % 5 === 0 ? 28 : 40,
      imSchichtdienst: true,
      springer: false,
      qualifikationen: quals,
      qualNachweise,
      eintritt: i === 7 ? "2027-01-10" : "2024-01-01",
      ...(i === 9 ? { austritt: "2027-01-20" } : {}),
    };
  });
  return {
    id: "w16c-dm",
    name: "W16C DM",
    bundesland: "NW",
    anker: "2026-01-05",
    einstellungen: { sollWochenstunden: 38.5, ruhezeit: 11, maxFolge: 6 },
    einheiten: [
      { id: "g-1", name: "G1", ...(mitBedarfFallback ? { bedarf: { F: { mo_do: 2, fr: 2, sa: 1, so: 1 } } } : {}) },
      { id: "g-2", name: "G2", ...(mitBedarfFallback ? { bedarf: { F: { mo_do: 1, fr: 1, sa: 1, so: 1 } } } : {}) },
      { id: "g-3", name: "G3" },
      { id: "g-4", name: "G4" },
    ],
    dienstarten: [
      { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, mindest: mitBedarfFallback ? 0 : 4, mindestQual: mq },
      { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30, mindest: 3 },
      { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 30, mindest: 2 },
    ],
    qualifikationen,
    zyklus: { wochen: 2, tage: ["F", "F", "S", "S", "N", "N", "-", "-", "F", "F", "S", "S", "-", "-"] },
    personen,
    abwesenheiten: [
      { id: "ab1", personId: "p-1", von: "2027-01-05", bis: "2027-01-09", art: "urlaub", status: "genehmigt" },
      { id: "ab2", personId: "p-2", von: "2027-01-05", bis: "2027-01-09", art: "urlaub", status: "beantragt" },
      { id: "ab3", personId: "p-3", von: "2027-01-12", bis: "2027-01-15", art: "krank" },
    ],
    abweichungen: {},
  };
}

function makePlanerEdge(kind) {
  const stempel = { am: "2026-12-01T08:00:00.000Z", vonRolle: "leitung", vonPerson: "p1" };
  const abwObj = kind === "nullproto" ? Object.create(null) : {};
  abwObj["p1|2027-02-03"] = "F";
  abwObj["p2|2027-02-04"] = "-";
  const mqObj = kind === "nullproto" ? Object.create(null) : {};
  mqObj.fk = 1;
  const einheiten = kind === "einheitenbedarf"
    ? [
      { id: "e1", name: "E1", bedarf: { F: { mo_do: 1, fr: 1, sa: 1, so: 1 }, S: { mo_do: 1, fr: 1, sa: 1, so: 1 } } },
      { id: "e2", name: "E2", bedarf: { F: { mo_do: 1, fr: 1, sa: 1, so: 1 }, S: { mo_do: 1, fr: 1, sa: 1, so: 1 } } },
    ]
    : [{ id: "e1", name: "E1" }, { id: "e2", name: "E2", versatzTage: 2 }];
  const n = kind === "partitioned" ? 130 : 14;
  const gruppen = kind === "partitioned" ? 6 : 2;
  const pers = Array.from({ length: n }, (_, i) => {
    const eid = kind === "partitioned" ? `e${(i % gruppen) + 1}` : (i < 7 ? "e1" : "e2");
    const p = {
      id: `p${i + 1}`,
      vorname: `V${i + 1}`,
      nachname: `N${i + 1}`,
      bereich: eid,
      einheit: eid,
      zugehoerigkeit: [{ ab: "2024-01-01", einheitId: eid }],
      eintritt: i === n - 1 ? "2027-02-05" : "2024-01-01",
      wochenstunden: i % 4 === 0 ? 28 : 40,
      qualifikationen: i % 2 === 0 ? ["fk"] : [],
      qualNachweise: i % 2 === 0 ? [{ qualId: "fk", ablauf: i === 2 ? "2027-02-12" : "2028-12-31" }] : [],
      imSchichtdienst: true,
      rolle: "mitarbeiter",
    };
    if (i === 3) p.teilzeit = { aktiv: true, modus: "wochentage", wochentage: [0, 1, 2, 3] };
    if (i === 6) p.teilzeit = { aktiv: true, modus: "quote" };
    return p;
  });
  const eList = kind === "partitioned"
    ? Array.from({ length: gruppen }, (_, g) => ({ id: `e${g + 1}`, name: `E${g + 1}` }))
    : einheiten;
  const bedarf = kind === "partitioned" ? 10 : 2;
  const dienstarten = [
    { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: bedarf, fr: bedarf, sa: Math.max(1, bedarf - 1), so: Math.max(1, bedarf - 1) }, mindestQual: mqObj },
    { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: bedarf, fr: bedarf, sa: Math.max(1, bedarf - 1), so: Math.max(1, bedarf - 1) } },
    { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
  ];
  if (kind === "posten") {
    dienstarten.push({ id: "FP", name: "Posten", kurz: "FP", start: "06:00", ende: "14:00", pause: 30, posten: true, quelle: "F", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } });
  }
  return {
    id: `w16c-${kind}`,
    name: `W16C ${kind}`,
    bundesland: "NW",
    ...(kind === "posten" ? { anker: "2026-01-05", zyklus: { wochen: 1, tage: ["F", "F", "S", "S", "-", "-", "-"] } } : {}),
    einheiten: eList,
    personen: pers,
    dienstarten,
    qualifikationen: [{ id: "fk", name: "Fachkraft", kurz: "FK", gueltigMonate: 24, nachweisPflicht: true }],
    abwesenheiten: [
      { id: "a1", personId: "p1", art: "urlaub", von: "2027-02-08", bis: "2027-02-12" },
      { id: "a2", personId: "p4", art: "krank", von: "2027-02-15", bis: "2027-02-17" },
    ],
    abweichungen: abwObj,
    freigaben: {},
    vorgaben: kind === "vorgaben" ? [{
      id: "v1", name: "Max 1 Nacht", aktiv: true, staerke: "muss", prioritaet: 1,
      regelart: "musterregel", geltung: { art: "betrieb" },
      parameter: { art: "hoechstensFolge", klassen: ["N"], max: 1 },
    }] : [],
    wuensche: [],
    ...(kind === "erfassung_empty" ? { erfassung: {} } : {}),
    ...(kind === "erfassung_dense" ? { erfassung: { "p1|2027-02-03": { start: "06:00", ende: "18:30", pause: 30, bestaetigt: true } } } : {}),
    ...(kind === "anheftung" ? { angeheftet: { "p3|2027-02-10": { am: "2026-12-10T10:00:00.000Z", vonRolle: "leitung" } } } : {}),
    einspruenge: [{ personId: "p2", datum: "2027-01-05", dienstId: "F" }],
    einstellungen: {
      planFreigabe: true, ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4, sollWochenstunden: 40,
      kiSteuerung: {
        betrieb: { an: true, ...stempel },
        betriebsratFrage: { antwort: "nein", ...stempel },
        pause: { aktiv: false, nr: 1, ...stempel },
        planerSchalter: { an: true, ...stempel },
        planerModus: { modus: "automatisch", ...stempel },
      },
    },
  };
}

describe("W16C-REQ042-OPT — Harte SHA-256-Äquivalenz", () => {
  it("W16C-DM-01: ausfallSzenarioSeeded stimmt über normale, Null-Proto-, Fallback-, Kleingruppen-, DupID-, Q=31-, Q=32- und Q=34-Betriebe bitgenau mit der Referenz überein", () => {
    const szenarien = [
      {},
      { nullProto: true },
      { mitBedarfFallback: true },
      { kleingruppe: true },
      { dupIds: true },
      { qualAnzahl: 31 },
      { qualAnzahl: 32 },
      { qualAnzahl: 34 },
    ];
    for (const cfg of szenarien) {
      const m = makeDmBetrieb(cfg);
      const modell = bestandAlsModell(m);
      const abbildung = modellAufBetriebAbbilden(modell, m.dienstarten, null);
      const tage = Array.from({ length: 28 }, (_, i) => addDays("2027-01-01", i));
      const vert = personenVerteilen(m, Math.max(1, Number(modell.gruppen) || 1), tage[0], tage[tage.length - 1], "balanciert");
      const versatz = berechneGruppenVersatz(modell, vert.gruppen.length);
      const abwJe = new Map();
      for (const a of m.abwesenheiten) {
        if (a.status === "beantragt") continue;
        let arr = abwJe.get(a.personId);
        if (!arr) { arr = []; abwJe.set(a.personId, arr); }
        arr.push(a);
      }
      for (const seed of [0, 42, STANDARD_SEED]) {
        const opt = { seed, subSeeds: 5, stufen: AUSFALL_STUFEN, mitAbwesenheiten: true, kleingruppe: Boolean(cfg.kleingruppe), pruefTage: [tage[0], "2027-01-10", "2027-01-15", "2027-01-20"] };
        const ist = ausfallSzenarioSeeded(m, modell, abbildung.zeiten, abbildung.mapping, vert.gruppen, versatz, tage, abwJe, opt);
        const soll = ausfallSzenarioReferenz(m, modell, abbildung.zeiten, abbildung.mapping, vert.gruppen, versatz, tage, abwJe, opt);
        expect(sha256(ist)).toBe(sha256(soll));
      }
    }
  });

  it("W16C-DM-01: simuliereDienstmodell + vergleicheKandidaten treffen exakt die goldenen SHA-256-Hashes aus Basiscommit 559590f15 über Vollzyklus, Monat & Quartal inkl. DST", () => {
    const m = makeDmBetrieb();
    const modelle = [bestandAlsModell(m), ...DIENSTMODELL_BIBLIOTHEK];
    for (const [horizont, stichtag] of [["vollzyklus", "2027-03-15"], ["monat", "2027-10-15"], ["quartal", "2027-01-01"]]) {
      const a = vergleicheKandidaten(modelle.map((mod) => simuliereDienstmodell(m, mod, { stichtag, horizont, seed: STANDARD_SEED, subSeeds: 3 })));
      expect(sha256(a), `DM SHA-256 mismatch for ${horizont}`).toBe(GOLDEN_DM[horizont]);
      expect(a).toHaveLength(16);
    }
  });

  it("W16C-PL-01: planerEinstieg liefert für alle 9 Kantenfälle exakt die goldenen SHA-256-Hashes aus Basiscommit 559590f15", () => {
    for (const [kind, erwarteterHash] of Object.entries(GOLDEN_PLANER)) {
      const m = makePlanerEdge(kind);
      const erg = mitTagesdatum(HEUTE, () => planerEinstieg(m, YM, { freigabe: true, knopf: true, sollOrientiert: true, heute: HEUTE }));
      expect(sha256(erg), `SHA-256 mismatch for ${kind}`).toBe(erwarteterHash);
      expect(erg.status).toBe("ok");
      expect(erg.rang.gesetz).toBe(0);
    }
    // ersatzVorschlaege ohne ctx bleibt identisch zu Wiederholungslauf
    const mEv = makePlanerEdge("basis");
    const r1 = mitTagesdatum(HEUTE, () => ersatzVorschlaege(structuredClone(mEv), "2027-02-10", "N"));
    const r2 = mitTagesdatum(HEUTE, () => ersatzVorschlaege(structuredClone(mEv), "2027-02-10", "N"));
    expect(sha256(r1)).toBe(sha256(r2));
  });

  it("W16C-PL-01: ersatzruhetage ({ hatDienstNr, istFeiertagNr }), dauerAm, ruhezeitStunden und fKurz stimmen exakt mit den Referenzen überein", () => {
    // 1. ersatzruhetage mit Ganzzahl-Callbacks über 200 Zufallspläne
    const rng = mulberry32(9901);
    for (let i = 0; i < 200; i++) {
      const work = new Map();
      const fei = new Map();
      const pWork = 0.2 + rng() * 0.7;
      const land = ["NW", "BY", "SN"][i % 3];
      const von = i % 2 === 0 ? "2026-11-15" : "2027-01-01";
      const bis = i % 2 === 0 ? "2027-02-15" : "2027-03-31";
      const hatD = (d) => { if (!work.has(d)) work.set(d, rng() < pWork); return work.get(d); };
      const isF = (d) => { if (!fei.has(d)) fei.set(d, !!feiertag(d, land)); return fei.get(d); };
      const istOpt = ersatzruhetage(hatD, isF, von, bis, {
        hatDienstNr: (n) => hatD(tagAus(n)),
        istFeiertagNr: (n) => isF(tagAus(n)),
      });
      const sollRef = ersatzruhetage(hatD, isF, von, bis);
      expect(istOpt).toEqual(sollRef);
    }

    // 2. dauerAm & ruhezeitStunden über normale Tage, DST-März, DST-Oktober, Nacht & 24h & zweiterAbschnitt
    const dienste = [
      { id: "F", start: "06:00", ende: "14:00", pause: 30 },
      { id: "S", start: "14:00", ende: "22:00", pause: 30 },
      { id: "N", start: "22:00", ende: "06:00", pause: 30 },
      { id: "D24", start: "08:00", ende: "08:00", pause: 60 },
      { id: "G", start: "07:00", ende: "11:00", pause: 0, zweiterAbschnitt: { start: "16:00", ende: "20:00" } },
      { id: "INV", start: "25:00", ende: "06:00", pause: 0 },
    ];
    const tage = ["2026-12-30", "2026-12-31", "2027-01-01", "2027-03-26", "2027-03-27", "2027-03-28", "2027-03-29", "2027-10-30", "2027-10-31", "2027-11-01"];
    for (const d of tage) {
      for (const da of dienste) {
        if (da.id === "INV") continue;
        const [von, bis] = fenster(d, da);
        const z = zweiterAbschnittLage(da);
        const basis = between("2000-01-01", d) * 1440;
        const versatz = uhrversatz(von, bis) + (z ? uhrversatz(basis + z.von, basis + z.bis) : 0);
        const refDauer = !versatz ? dauer(da) : Math.round((dauer(da) + versatz / 60) * 100) / 100;
        expect(dauerAm(d, da), `dauerAm ${d} ${da.id}`).toBe(refDauer);
      }
      for (const d1 of dienste) {
        for (const d2 of dienste) {
          for (const sp of [0, 1, 2]) {
            let refRuhe;
            if (ohneZeiten(d1) || ohneZeiten(d2)) refRuhe = Infinity;
            else if (d1.id === "INV" || d2.id === "INV") refRuhe = NaN;
            else {
              const ende = arbeitsEnde(d, d1);
              const [start] = fenster(addDays(d, sp), d2);
              refRuhe = (start - ende + uhrversatz(ende, start)) / 60;
            }
            const got = ruhezeitStunden(d, d1, d2, sp);
            if (Number.isNaN(refRuhe)) expect(Number.isNaN(got)).toBe(true);
            else expect(got, `ruhe ${d} ${d1.id}->${d2.id} +${sp}`).toBe(refRuhe);
          }
        }
      }
    }

    // 3. fKurz inkl. ungültiger Kalenderdaten (müssen exakt auf pISO zurückfallen)
    for (const s of ["", null, "2027-02-05", "2027-12-31", "2027-03-01", "2026-01-09", "2027-02-31", "2027-13-01", "abcd-ef-gh"]) {
      const ref = s ? `${pad(pISO(s).getDate())}.${pad(pISO(s).getMonth() + 1)}.` : "—";
      expect(fKurz(s), `fKurz(${String(s)})`).toBe(ref);
    }
    expect(tagAus(tagNr("2027-03-28"))).toBe("2027-03-28");
  });

  it("W16C-REVIEW: tagNr(\"\") liefert kalt und nach Cache-Treffer NaN; personTag lastAbPid behandelt p.id === undefined korrekt", async () => {
    // 1. Frischer Modulimport -> kalter Sentinel darf "" nicht als 0 liefern
    const frisch = await import("../server/lib/schutzpruefung.mjs?cold=w16c-review");
    expect(Number.isNaN(frisch.tagNr(""))).toBe(true);
    expect(frisch.tagNr("2027-03-28")).toBe(tagNr("2027-03-28"));
    expect(Number.isNaN(frisch.tagNr(""))).toBe(true);
    expect(Number.isNaN(tagNr(""))).toBe(true);

    // 2. p.id === undefined darf keinen falschen lastAbPid-Treffer erzeugen
    const m = {
      id: "w16c-undef-pid",
      bundesland: "NW",
      einheiten: [{ id: "e1", name: "E1" }],
      dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30 }],
      personen: [],
      abwesenheiten: [],
      abweichungen: {},
      einstellungen: {},
    };
    const pUndef = { id: undefined, eintritt: "2024-01-01", einheit: "e1", zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }] };
    const pOther = { id: "p-other", eintritt: "2024-01-01", einheit: "e1", zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }] };
    const abByPerson = new Map([
      [undefined, new Map([["2027-02-03", "F"]])],
      ["p-other", new Map([["2027-02-03", "-"]])],
    ]);
    ptagLaufCacheSetzen(m, { basis: new Map(), abByPerson, minD: "2027-02-03", maxD: "2027-02-03", hasOverride: false, overridePid: null, overrideDay: "", overrideVal: undefined });
    expect(personTag(m, pUndef, "2027-02-03").dienstId).toBe("F");
    expect(personTag(m, pOther, "2027-02-03").dienstId).toBeNull();
    expect(personTag(m, pUndef, "2027-02-03").dienstId).toBe("F");
  });

  it("Schutzgrenzen bleiben unverändert", () => {
    expect(MINDEST_MAX).toBe(999);
    expect(AUSFALL_GRENZEN.personen).toBe(3000);
  });
});
