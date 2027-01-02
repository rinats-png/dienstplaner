/* ==========================================================================
   P0-A (Punkt 9) — Deterministischer Generator für zufällig erzeugte,
   nachweislich 100-%-lösbare Betriebe (feste Seeds)

   Rahmenbedingungen über die Seeds:
   - Teamgrößen (klein 12–18 MA, mittel 30–48 MA, groß 75–90 MA, partitioniert 275 MA)
   - Qualifikationsquoten (0 %, knapp ~30 %, mittel ~50 %, Doppelqualifikation)
   - 2-Schicht (F/S) und 3-Schicht (F/S/N)
   - Teilzeit (20/24/30/32/38,5/40 h + Wochentags-Teilzeitmuster)
   - Abwesenheiten (Urlaub, Schulung, Krank im Planungsmonat)
   - Rotationen (zyklische Schichtfolge + aktives `m.rotation.einsaetze`)

   Jeder Seed erzeugt zuerst eine zufällige, aber regelkonforme Musterlösung
   (mit festem PRNG-Seed) und leitet daraus den Tagesbedarf (`mindest`,
   `mindestQual`) ab. Musterlösung UND P0-A-Ergebnis werden unabhängig gegen
   die echte CENTRIC-Regelprüfung (`hindernisBefunde`, `folgeVorwaerts`,
   `planbefundeNeu`, `besetzung`) geprüft (0 Gesetz-, 0 Muss-Verstöße).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { performance } from "node:perf_hooks";
import { planerEinstieg } from "../server/lib/engine/planer.mjs";
import { besetzung, sollStunden } from "../server/lib/engine/plan.mjs";
import { hindernisBefunde, folgeVorwaerts, planbefundeNeu, stufeRang } from "../server/lib/engine/einsatz.mjs";
import { neuesVorgabenBudget } from "../server/lib/vorgabenwirkung.mjs";
import { pad, dow, dauer } from "../server/lib/regelwerk.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";

const HEUTE = "2026-12-20";
const YM = "2027-02";
const N_TAGE = 28;
const TAGE = Array.from({ length: N_TAGE }, (_, i) => `${YM}-${pad(i + 1)}`);
const STEMPEL = { am: "2026-12-01T08:00:00.000Z", vonRolle: "leitung", vonPerson: "p1" };
const KI_AUTO = {
  betrieb: { an: true, ...STEMPEL },
  betriebsratFrage: { antwort: "nein", ...STEMPEL },
  pause: { aktiv: false, nr: 1, ...STEMPEL },
  planerSchalter: { an: true, ...STEMPEL },
  planerModus: { modus: "automatisch", ...STEMPEL },
};

/** Deterministischer PRNG (Mulberry32) — kein Math.random, exakt reproduzierbar. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function intZwischen(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

function bucketVon(datum) {
  const wd = dow(datum); // 0=Mo .. 6=So
  if (wd <= 3) return "mo_do";
  if (wd === 4) return "fr";
  if (wd === 5) return "sa";
  return "so";
}

function standardEinstellungen(extra = {}) {
  return {
    planFreigabe: true,
    wochenstunden: 40,
    sollWochenstunden: 40,
    ruhezeit: 11,
    maxFolge: 6,
    maxNachtFolge: 4,
    maxTagesstunden: 10,
    pausen: { ab6h: 30, ab9h: 45 },
    kiSteuerung: KI_AUTO,
    ...extra,
  };
}

const RUHE_OK = {
  "-": new Set(["-", "F", "S", "N"]),
  F: new Set(["-", "F", "S", "N"]),
  S: new Set(["-", "S", "N"]),       // S->F = 8h < 11h verboten
  N: new Set(["-", "N"]),            // N->F = 0h, N->S = 8h verboten
};

/** Verifiziert einen Plan gegen die echte CENTRIC-Regelprüfung (0 Gesetz, 0 Muss, 0 Vorwärts-/Planbefunde). */
function pruefePlanGegenRegelwerk(m, abw, { vollstaendig = true } = {}) {
  const stand = { ...m, abweichungen: abw };
  const budget = neuesVorgabenBudget();
  const pMap = new Map(m.personen.map((p) => [p.id, p]));
  const daMap = new Map(m.dienstarten.map((d) => [d.id, d]));
  const ohneAb = { ...abw };
  let gesetz = 0, muss = 0, vorw = 0, pf = 0, geprueft = 0, pfGeprueft = 0;
  const beispiele = [];

  for (const [k, did] of Object.entries(abw)) {
    if (did === "-") continue;
    const sep = k.lastIndexOf("|");
    const pid = k.slice(0, sep), d = k.slice(sep + 1);
    if (!d.startsWith(YM)) continue;
    const pfPruefen = vollstaendig || pfGeprueft < 200 || pid.endsWith("1");
    geprueft++;
    const p = pMap.get(pid), da = daMap.get(did);
    delete ohneAb[k];
    const ohne = { ...stand, abweichungen: ohneAb };
    for (const b of hindernisBefunde(ohne, p, d, da, { vorgabenBudget: budget, vorgabenAutomatisch: true })) {
      if (b.stufe === "recht") {
        gesetz++;
        if (beispiele.length < 5) beispiele.push(`RECHT ${k} ${did}: ${b.regel}`);
      } else if (stufeRang(b.stufe) >= 2) {
        muss++;
        if (beispiele.length < 5) beispiele.push(`MUSS ${k} ${did}: ${b.regel}`);
      }
    }
    const vw = folgeVorwaerts(ohne, p, d, da, () => true, stand);
    if (vw) {
      vorw++;
      if (beispiele.length < 5) beispiele.push(`VORW ${k} ${did}: ${vw.regel}`);
    }
    if (pfPruefen) {
      pfGeprueft++;
      const pfb = planbefundeNeu(ohne, p, d, da, () => true, stand);
      if (pfb) {
        pf++;
        if (beispiele.length < 5) beispiele.push(`PF ${k} ${did}: ${pfb.regel}`);
      }
    }
    ohneAb[k] = did;
  }

  let soll = 0, ist = 0, fehl = 0, qualFehl = 0;
  for (const d of TAGE) {
    const bes = besetzung(stand, d);
    for (const da of m.dienstarten) {
      const e = bes[da.id];
      soll += e.soll;
      ist += Math.min(e.anzahl, e.soll);
      if (e.diff < 0) fehl += -e.diff;
      if (e.qualFehlt) qualFehl++;
    }
  }
  return { soll, ist, fehl, qualFehl, gesetz, muss, vorw, pf, geprueft, pfGeprueft, beispiele };
}

/**
 * Erzeugt deterministisch einen zufälligen, nachweislich 100-%-lösbaren Betrieb
 * inkl. validierbarer Musterlösung (`muster`).
 */
function generiereZufallsbetrieb(cfg) {
  const {
    id,
    seed,
    nPersonen,
    einheitenAnzahl = 1,
    schichten = 3,
    fkQuote = 0,
    zweitQualQuote = 0,
    teilzeitQuote = 0,
    wochentagsTzQuote = 0,
    abwesenheitsQuote = 0,
    maxFolge = 6,
    maxNachtFolge = 4,
    rotationModus = "zyklus", // "zyklus" | "aktiv" | "gemischt"
    basisRotations = null,
    phasenVersatz = "zufall", // "zufall" | "gleichmaessig"
    mindestQualAktiv = true,
  } = cfg;

  const rng = mulberry32(seed);
  const daListe = schichten === 2
    ? [
        { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
        { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      ]
    : [
        { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
        { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
        { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      ];
  const schichtDauer = dauer(daListe[0]); // 7.5 h

  const einheiten = Array.from({ length: einheitenAnzahl }, (_, i) => ({
    id: `e${i + 1}`,
    name: `Einheit ${i + 1}`,
  }));

  const qualifikationen = [];
  if (fkQuote > 0) qualifikationen.push({ id: "fk", name: "Fachkraft", fachkraft: true });
  if (zweitQualQuote > 0) qualifikationen.push({ id: "eh", name: "Ersthelfer" });

  const fkAnzahl = fkQuote > 0 ? Math.max(2, Math.round(nPersonen * fkQuote)) : 0;
  const ehAnzahl = zweitQualQuote > 0 ? Math.max(2, Math.round(nPersonen * zweitQualQuote)) : 0;
  const tzWochenPool = [20, 24, 30, 32, 38.5];
  const abwArten = ["urlaub", "schulung", "krank"];

  const personen = [];
  for (let i = 0; i < nPersonen; i++) {
    const eid = `e${(i % einheitenAnzahl) + 1}`;
    const quals = [];
    if (i < fkAnzahl) quals.push("fk");
    if (ehAnzahl > 0 && (i % Math.max(1, Math.floor(nPersonen / ehAnzahl)) === 0) && quals.length < 2) {
      quals.push("eh");
    }
    const istTz = rng() < teilzeitQuote;
    const wochenstunden = istTz ? tzWochenPool[intZwischen(rng, 0, tzWochenPool.length - 1)] : 40;
    const p = {
      id: `p${pad(i + 1, 3)}`,
      vorname: "MA",
      nachname: `${i + 1}`,
      bereich: eid,
      zugehoerigkeit: [{ ab: "2024-01-01", einheitId: eid }],
      eintritt: "2024-01-01",
      wochenstunden,
      qualifikationen: quals,
      imSchichtdienst: true,
      rolle: "mitarbeiter",
    };
    if (rng() < wochentagsTzQuote) {
      const freiTag1 = intZwischen(rng, 0, 6);
      const freiTag2 = (freiTag1 + intZwischen(rng, 1, 3)) % 7;
      p.teilzeit = {
        aktiv: true,
        modus: "wochentage",
        wochentage: [0, 1, 2, 3, 4, 5, 6].filter((w) => w !== freiTag1 && w !== freiTag2),
      };
    }
    personen.push(p);
  }
  // Sicherstellen, dass genug Zweitqualifikationen vorhanden sind, falls angefordert.
  if (ehAnzahl > 0) {
    let vorhanden = personen.filter((p) => p.qualifikationen.includes("eh")).length;
    for (let i = nPersonen - 1; i >= 0 && vorhanden < ehAnzahl; i--) {
      if (!personen[i].qualifikationen.includes("eh")) {
        personen[i].qualifikationen.push("eh");
        vorhanden++;
      }
    }
  }

  // Abwesenheiten deterministisch streuen (vermeidbare Überschneidung je Person pro Monat)
  const abwesenheiten = [];
  const abwTage = new Set();
  for (let i = 0; i < nPersonen; i++) {
    if (rng() < abwesenheitsQuote) {
      const len = intZwischen(rng, 2, 5);
      const start = intZwischen(rng, 1, N_TAGE - len);
      const art = abwArten[intZwischen(rng, 0, abwArten.length - 1)];
      abwesenheiten.push({
        id: `abw-${i + 1}`,
        personId: personen[i].id,
        art,
        von: `${YM}-${pad(start)}`,
        bis: `${YM}-${pad(start + len - 1)}`,
      });
      for (let d = start; d < start + len; d++) abwTage.add(`${personen[i].id}|${YM}-${pad(d)}`);
    }
  }

  const rotation = (rotationModus === "aktiv" || rotationModus === "gemischt") && einheitenAnzahl >= 2
    ? {
        einsaetze: [
          {
            personId: personen[0].id,
            einheitId: einheiten[1].id,
            von: `${YM}-01`,
            bis: `${YM}-28`,
          },
        ],
      }
    : undefined;

  const mBasis = {
    id,
    name: `Zufallsbetrieb ${id} (Seed ${seed})`,
    bundesland: "NW",
    personen,
    einheiten,
    dienstarten: daListe,
    qualifikationen,
    abwesenheiten,
    abweichungen: {},
    freigaben: {},
    vorgaben: [],
    wuensche: [],
    ...(rotation ? { rotation } : {}),
    einstellungen: standardEinstellungen({ maxFolge, maxNachtFolge }),
  };

  // Rotationsmuster für die Musterlösung bauen (regelkonform: S->F, N->F, N->S verboten)
  const standardRotationen = schichten === 2
    ? [
        ["F", "F", "S", "-", "-"],
        ["F", "S", "S", "-", "-"],
        ["F", "F", "F", "S", "-", "-"],
        ["F", "S", "-", "-"],
      ]
    : [
        ["F", "S", "N", "-", "-"],
        ["F", "F", "S", "N", "-", "-"],
        ["F", "S", "N", "N", "-", "-", "-"],
        ["F", "F", "S", "S", "N", "-", "-", "-"],
      ];
  const patPool = basisRotations || standardRotationen;
  const gewaehlteRot = patPool[intZwischen(rng, 0, patPool.length - 1)];

  // Musterlösung erzeugen: respektiert Abwesenheiten, Teilzeit-Wochentage, Ruhezeit, Folge, Nachtfolge und Soll-Stunden.
  const muster = {};
  const zaehlerTag = TAGE.map(() => {
    const o = { F: 0, S: 0, N: 0, fk: { F: 0, S: 0, N: 0 }, eh: { F: 0, S: 0, N: 0 } };
    return o;
  });

  const fkBasisOff = intZwischen(rng, 0, gewaehlteRot.length - 1);
  const nfBasisOff = intZwischen(rng, 0, gewaehlteRot.length - 1);
  let fkSeen = 0, nfSeen = 0;
  for (let i = 0; i < nPersonen; i++) {
    const p = personen[i];
    const soll = mitTagesdatum(HEUTE, () => sollStunden(mBasis, p, YM));
    const maxShifts = Math.max(0, Math.floor((typeof soll === "number" ? soll : 120) / schichtDauer));
    const hatFk = p.qualifikationen.includes("fk");
    const hatEh = p.qualifikationen.includes("eh");
    const offset = phasenVersatz === "gleichmaessig"
      ? (hatFk ? (fkBasisOff + fkSeen++) : (nfBasisOff + nfSeen++)) % gewaehlteRot.length
      : intZwischen(rng, 0, gewaehlteRot.length - 1);
    const tzTage = p.teilzeit && p.teilzeit.aktiv && p.teilzeit.modus === "wochentage"
      ? new Set(p.teilzeit.wochentage)
      : null;

    let prev = "-";
    let folge = 0;
    let nachtFolge = 0;
    let genutzt = 0;

    for (let dIdx = 0; dIdx < N_TAGE; dIdx++) {
      const datum = TAGE[dIdx];
      let wahl = "-";
      const abwesend = abwTage.has(`${p.id}|${datum}`);
      const tzOk = !tzTage || tzTage.has(dow(datum));

      if (!abwesend && tzOk && genutzt < maxShifts && folge < maxFolge) {
        const wunsch = gewaehlteRot[(dIdx + offset) % gewaehlteRot.length];
        if (wunsch !== "-" && RUHE_OK[prev].has(wunsch) && (wunsch !== "N" || nachtFolge < maxNachtFolge)) {
          wahl = wunsch;
        } else if (rotationModus !== "zyklus" && wunsch === "-" && rng() < 0.15) {
          // Zufällige aber legale Auffüllung für heterogenere Tagesprofile
          const moeglich = daListe.map((x) => x.id).filter((sid) => RUHE_OK[prev].has(sid) && (sid !== "N" || nachtFolge < maxNachtFolge));
          if (moeglich.length) wahl = moeglich[intZwischen(rng, 0, moeglich.length - 1)];
        }
      }

      if (wahl !== "-") {
        muster[`${p.id}|${datum}`] = wahl;
        zaehlerTag[dIdx][wahl]++;
        if (hatFk) zaehlerTag[dIdx].fk[wahl]++;
        if (hatEh) zaehlerTag[dIdx].eh[wahl]++;
        folge++;
        nachtFolge = wahl === "N" ? nachtFolge + 1 : 0;
        genutzt++;
      } else {
        folge = 0;
        nachtFolge = 0;
      }
      prev = wahl;
    }
  }

  // Bedarf (`mindest`, `mindestQual`) exakt aus der nachweislichen Musterlösung ableiten (Minimum je Bucket)
  const buckets = ["mo_do", "fr", "sa", "so"];
  const dienstartenMitBedarf = daListe.map((da) => {
    const mindest = {};
    for (const bk of buckets) {
      let minWert = Infinity;
      for (let dIdx = 0; dIdx < N_TAGE; dIdx++) {
        if (bucketVon(TAGE[dIdx]) === bk) minWert = Math.min(minWert, zaehlerTag[dIdx][da.id]);
      }
      mindest[bk] = Number.isFinite(minWert) ? minWert : 0;
    }
    const mindestQual = {};
    if (mindestQualAktiv && fkQuote > 0) {
      let minFk = Infinity;
      for (let dIdx = 0; dIdx < N_TAGE; dIdx++) minFk = Math.min(minFk, zaehlerTag[dIdx].fk[da.id]);
      if (Number.isFinite(minFk) && minFk > 0) mindestQual.fk = minFk;
    }
    if (mindestQualAktiv && zweitQualQuote > 0) {
      let minEh = Infinity;
      for (let dIdx = 0; dIdx < N_TAGE; dIdx++) minEh = Math.min(minEh, zaehlerTag[dIdx].eh[da.id]);
      if (Number.isFinite(minEh) && minEh > 0) mindestQual.eh = minEh;
    }
    return {
      ...da,
      mindest,
      ...(Object.keys(mindestQual).length ? { mindestQual } : {}),
    };
  });

  // Sicherstellen, dass jede Schicht einen positiven Mindestbedarf erzeugt (oder wenigstens die Summe > 0 ist)
  const sumMindest = dienstartenMitBedarf.reduce((s, d) => s + d.mindest.mo_do + d.mindest.fr + d.mindest.sa + d.mindest.so, 0);
  if (sumMindest <= 0) {
    throw new Error(`Generator ${id} (Seed ${seed}) lieferte leeren Bedarf — Seed/Parameter prüfen.`);
  }

  return {
    m: { ...mBasis, dienstarten: dienstartenMitBedarf },
    muster,
    meta: { seed, nPersonen, einheitenAnzahl, schichten, fkAnzahl, ehAnzahl, abwesenheiten: abwesenheiten.length, rotation: gewaehlteRot.join(""), aktivRotation: !!rotation },
  };
}

const SZENARIEN = [
  { id: "rand-01-2sh-klein", seed: 1001, nPersonen: 14, schichten: 2, fkQuote: 0.35, teilzeitQuote: 0.25, abwesenheitsQuote: 0.15, maxFolge: 5, maxNachtFolge: 4, rotationModus: "zyklus" },
  { id: "rand-02-3sh-klein-fk", seed: 2002, nPersonen: 16, schichten: 3, fkQuote: 0.38, teilzeitQuote: 0.2, abwesenheitsQuote: 0.1, maxFolge: 6, maxNachtFolge: 3, rotationModus: "zyklus" },
  { id: "rand-03-3sh-klein-ohne-fk", seed: 3003, nPersonen: 15, schichten: 3, fkQuote: 0, teilzeitQuote: 0.35, wochentagsTzQuote: 0.2, abwesenheitsQuote: 0.15, maxFolge: 5, maxNachtFolge: 3, rotationModus: "zyklus" },
  { id: "rand-04-2sh-tz-abw", seed: 4004, nPersonen: 24, schichten: 2, fkQuote: 0.4, teilzeitQuote: 0.45, wochentagsTzQuote: 0.25, abwesenheitsQuote: 0.25, maxFolge: 5, maxNachtFolge: 4, rotationModus: "gemischt" },
  { id: "rand-05-3sh-mittel-doppelqual", seed: 5005, nPersonen: 36, schichten: 3, fkQuote: 0.42, zweitQualQuote: 0.35, teilzeitQuote: 0.3, abwesenheitsQuote: 0.2, maxFolge: 6, maxNachtFolge: 4, rotationModus: "zyklus" },
  { id: "rand-06-3sh-mittel-rotation-aktiv", seed: 6006, nPersonen: 42, einheitenAnzahl: 3, schichten: 3, fkQuote: 0.35, teilzeitQuote: 0.25, abwesenheitsQuote: 0.2, maxFolge: 6, maxNachtFolge: 3, rotationModus: "aktiv" },
  { id: "rand-07-3sh-streng-folge4", seed: 7007, nPersonen: 32, schichten: 3, fkQuote: 0.5, teilzeitQuote: 0.15, abwesenheitsQuote: 0.15, maxFolge: 4, maxNachtFolge: 2, rotationModus: "zyklus" },
  { id: "rand-08-2sh-mittel-multi", seed: 8008, nPersonen: 48, einheitenAnzahl: 4, schichten: 2, fkQuote: 0.3, zweitQualQuote: 0.25, teilzeitQuote: 0.4, wochentagsTzQuote: 0.15, abwesenheitsQuote: 0.2, maxFolge: 6, maxNachtFolge: 4, rotationModus: "aktiv" },
  { id: "rand-09-3sh-gross-75", seed: 9009, nPersonen: 75, einheitenAnzahl: 5, schichten: 3, fkQuote: 0.4, teilzeitQuote: 0.25, abwesenheitsQuote: 0.15, maxFolge: 6, maxNachtFolge: 4, rotationModus: "zyklus" },
  { id: "rand-10-3sh-partition-275", seed: 10010, nPersonen: 275, einheitenAnzahl: 11, schichten: 3, fkQuote: 0.4, teilzeitQuote: 0.2, abwesenheitsQuote: 0.15, maxFolge: 6, maxNachtFolge: 4, rotationModus: "zyklus" },
  { id: "rand-11-3sh-hohe-tz", seed: 11011, nPersonen: 30, schichten: 3, fkQuote: 0.45, teilzeitQuote: 0.7, wochentagsTzQuote: 0.3, abwesenheitsQuote: 0.2, maxFolge: 5, maxNachtFolge: 3, rotationModus: "zyklus" },
  { id: "rand-12-2sh-eng-fk", seed: 12012, nPersonen: 20, schichten: 2, fkQuote: 0.25, teilzeitQuote: 0.15, abwesenheitsQuote: 0.1, maxFolge: 6, maxNachtFolge: 4, rotationModus: "zyklus" },
  // Hohe Auslastung (knapper Spielraum: gleichmäßige phasenverschobene Zyklen ohne Ausfall-Durchhang)
  { id: "rand-13-3sh-eng-15", seed: 13013, nPersonen: 15, schichten: 3, fkQuote: 0.34, teilzeitQuote: 0, abwesenheitsQuote: 0, maxFolge: 6, maxNachtFolge: 4, rotationModus: "zyklus", basisRotations: [["F", "S", "N", "-", "-"]], phasenVersatz: "gleichmaessig" },
  { id: "rand-14-2sh-eng-16-tz", seed: 14014, nPersonen: 16, schichten: 2, fkQuote: 0.38, teilzeitQuote: 0.25, abwesenheitsQuote: 0, maxFolge: 5, maxNachtFolge: 4, rotationModus: "zyklus", basisRotations: [["F", "F", "S", "-"]], phasenVersatz: "gleichmaessig" },
  { id: "rand-15-3sh-eng-24-fk", seed: 15015, nPersonen: 24, schichten: 3, fkQuote: 0.25, teilzeitQuote: 0.15, abwesenheitsQuote: 0, maxFolge: 5, maxNachtFolge: 3, rotationModus: "zyklus", basisRotations: [["F", "F", "S", "N", "-", "-"]], phasenVersatz: "gleichmaessig" },
  { id: "rand-16-3sh-eng-28-res", seed: 16016, nPersonen: 28, einheitenAnzahl: 2, schichten: 3, fkQuote: 0.36, zweitQualQuote: 0.3, teilzeitQuote: 0.2, abwesenheitsQuote: 0.05, maxFolge: 6, maxNachtFolge: 3, rotationModus: "aktiv", basisRotations: [["F", "S", "N", "-", "-"]], phasenVersatz: "gleichmaessig" },
];

describe("P0-A (Punkt 9) — Zufällig erzeugte, nachweislich 100-%-lösbare Betriebe (feste Seeds)", () => {
  it("Generator ist vollständig deterministisch (identischer Seed → identischer Betrieb & Musterplan)", () => {
    const a = generiereZufallsbetrieb(SZENARIEN[0]);
    const b = generiereZufallsbetrieb(SZENARIEN[0]);
    expect(a.m).toEqual(b.m);
    expect(a.muster).toEqual(b.muster);
  });

  for (const cfg of SZENARIEN) {
    it(`${cfg.id} (Seed ${cfg.seed}): Musterlösung validiert, P0-A liefert 0 Gesetz-/0 Muss-Verstöße und 100 % zulässige Besetzung`, () => {
      const { m, muster, meta } = generiereZufallsbetrieb(cfg);
      const voll = cfg.nPersonen <= 100;

      // 1. Musterlösung unabhängig gegen echte Regelprüfung validieren
      const mv = mitTagesdatum(HEUTE, () => pruefePlanGegenRegelwerk(m, muster, { vollstaendig: voll }));
      expect(mv.soll).toBeGreaterThan(0);
      expect(mv.fehl, `Muster-Defizit ${cfg.id}`).toBe(0);
      expect(mv.qualFehl, `Muster-Qual ${cfg.id}`).toBe(0);
      expect(mv.gesetz, `Muster-Gesetz ${cfg.id}: ${mv.beispiele.join("; ")}`).toBe(0);
      expect(mv.muss, `Muster-Muss ${cfg.id}: ${mv.beispiele.join("; ")}`).toBe(0);
      expect(mv.vorw, `Muster-Vorw ${cfg.id}: ${mv.beispiele.join("; ")}`).toBe(0);
      expect(mv.pf, `Muster-PF ${cfg.id}: ${mv.beispiele.join("; ")}`).toBe(0);

      // 2. P0-A auf leerem Plan ausführen
      const t0 = performance.now();
      const r = planerEinstieg(m, YM, { knopf: false, heute: HEUTE, sollOrientiert: true, mehrarbeit: 0 });
      const dauerMs = +(performance.now() - t0).toFixed(1);

      expect(r.status).toBe("ok");
      expect(r.rang.gesetz).toBe(0);
      expect(r.rang.muss).toBe(0);
      if (cfg.rotationModus === "aktiv") {
        expect(r.partition).toBeUndefined();
      }

      // 3. P0-A-Ausgabe unabhängig gegen die echte Regelprüfung prüfen
      const pv = mitTagesdatum(HEUTE, () => pruefePlanGegenRegelwerk(m, r.abweichungen, { vollstaendig: voll }));
      const quoteIst = pv.soll > 0 ? +((pv.ist / pv.soll) * 100).toFixed(2) : 100;
      const luecke = pv.fehl + pv.qualFehl;

      // Diagnostik für Nachvollziehbarkeit in Testprotokollen
      console.info(JSON.stringify({
        id: cfg.id,
        seed: cfg.seed,
        meta,
        soll: pv.soll,
        ist: pv.ist,
        quoteIst,
        bestmoeglich: "100%",
        luecke,
        fehl: pv.fehl,
        qualFehl: pv.qualFehl,
        gesetz: pv.gesetz,
        muss: pv.muss,
        vorw: pv.vorw,
        pf: pv.pf,
        partition: r.partition || null,
        ausgeschoepft: !!r.aufwand?.ausgeschoepft,
        dauerMs,
      }));

      expect(pv.gesetz, `P0-A Gesetz ${cfg.id}: ${pv.beispiele.join("; ")}`).toBe(0);
      expect(pv.muss, `P0-A Muss ${cfg.id}: ${pv.beispiele.join("; ")}`).toBe(0);
      expect(pv.vorw, `P0-A Vorw ${cfg.id}: ${pv.beispiele.join("; ")}`).toBe(0);
      expect(pv.pf, `P0-A PF ${cfg.id}: ${pv.beispiele.join("; ")}`).toBe(0);
      expect(pv.fehl, `P0-A Kopfzahl-Lücke ${cfg.id} (Soll ${pv.soll}, Ist ${pv.ist}, dauer ${dauerMs} ms)`).toBe(0);
      expect(pv.qualFehl, `P0-A Qual-Lücke ${cfg.id} (Soll ${pv.soll}, dauer ${dauerMs} ms)`).toBe(0);
    }, 45000);
  }
});
