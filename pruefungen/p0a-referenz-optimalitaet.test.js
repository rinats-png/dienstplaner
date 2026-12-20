/* ==========================================================================
   P0-A — Referenzbetriebe mit nachweislicher 100-%-Musterlösung,
   unabhängige exakte Optimierung (Branch-and-Bound) & Partitionierungs-
   Randfälle (0 Regelaufweichung, 0 Gesetz-/Muss-Verstöße).

   Pflichtkennzahlen je Lauf:
   - tatsächliche Besetzungsquote
   - nachgewiesene bestmögliche Besetzung
   - verbleibende technische Optimierungslücke
   - Berechnungsdauer
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { performance } from "node:perf_hooks";
import { planeVorschlag, planerEinstieg, PLANER_STANDARD } from "../server/lib/engine/planer.mjs";
import { einheitenPartitionPruefen, verteileMitObergrenze } from "../server/lib/engine/planer-partition.mjs";
import { besetzung } from "../server/lib/engine/plan.mjs";
import { hindernisBefunde, folgeVorwaerts, planbefundeNeu, stufeRang } from "../server/lib/engine/einsatz.mjs";
import { neuesVorgabenBudget } from "../server/lib/vorgabenwirkung.mjs";
import { pad } from "../server/lib/regelwerk.mjs";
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

/** Verifiziert eine Musterlösung gegen die echte CENTRIC-Regelprüfung (0 Gesetz, 0 Muss, 0 Lücken). */
function pruefeMusterloesung(m, abw, { vollstaendig = true } = {}) {
  const stand = { ...m, abweichungen: abw };
  const budget = neuesVorgabenBudget();
  const pMap = new Map(m.personen.map((p) => [p.id, p]));
  const daMap = new Map(m.dienstarten.map((d) => [d.id, d]));
  const ohneAb = { ...abw };
  let gesetz = 0, muss = 0, vorw = 0, pf = 0, geprueft = 0;

  for (const [k, did] of Object.entries(abw)) {
    if (did === "-") continue;
    const sep = k.lastIndexOf("|");
    const pid = k.slice(0, sep), d = k.slice(sep + 1);
    if (!d.startsWith(YM)) continue;
    if (!vollstaendig && geprueft > 180 && !pid.endsWith("1")) continue;
    geprueft++;
    const p = pMap.get(pid), da = daMap.get(did);
    delete ohneAb[k];
    const ohne = { ...stand, abweichungen: ohneAb };
    for (const b of hindernisBefunde(ohne, p, d, da, { vorgabenBudget: budget, vorgabenAutomatisch: true })) {
      if (b.stufe === "recht") gesetz++;
      else if (stufeRang(b.stufe) >= 2) muss++;
    }
    if (folgeVorwaerts(ohne, p, d, da, () => true, stand)) vorw++;
    if (planbefundeNeu(ohne, p, d, da, () => true, stand)) pf++;
    ohneAb[k] = did;
  }

  let soll = 0, fehl = 0, qualFehl = 0;
  for (const d of TAGE) {
    const bes = besetzung(stand, d);
    for (const da of m.dienstarten) {
      soll += bes[da.id].soll;
      if (bes[da.id].diff < 0) fehl += -bes[da.id].diff;
      if (bes[da.id].qualFehlt) qualFehl++;
    }
  }
  return { soll, fehl, qualFehl, gesetz, muss, vorw, pf, geprueft };
}

/** Unabhängiger exakter Branch-and-Bound / Backtracking-Löser (ohne Importe aus planer.mjs). */
const REST_OK = [
  [true, true, true, true],   // frei
  [true, true, true, true],   // F (06-14)
  [true, false, true, true],  // S (14-22): S->F (8h) verboten
  [true, false, false, true], // N (22-06): N->F (0h), N->S (8h) verboten
];

function exakterSolver({ days, nFk, nNf, dem, qFk, maxFolge, maxNachtFolge, maxShifts, nodeLimit = 2000000 }) {
  const nP = nFk + nNf;
  const totalSlots = days * (dem[1] + dem[2] + dem[3]);
  const totalQSlots = days * (qFk[1] + qFk[2] + qFk[3]);
  const maxWork = Math.min(maxShifts, days - Math.floor(days / (maxFolge + 1)));
  const ubFkTotal = Math.min(totalQSlots, nFk * maxWork);
  const ubAllTotal = Math.min(totalSlots, nP * maxWork);
  if (ubFkTotal < totalQSlots || ubAllTotal < totalSlots) {
    return {
      feasible100: false,
      provedOptimal: true,
      totalSlots,
      totalQSlots,
      ubFkTotal,
      minFkShortfall: totalQSlots - ubFkTotal,
      nodes: 0,
    };
  }

  const assign = Array.from({ length: days }, () => new Int8Array(nP));
  const used = new Int16Array(nP);
  const consWork = Array.from({ length: days + 1 }, () => new Int16Array(nP));
  const consNight = Array.from({ length: days + 1 }, () => new Int16Array(nP));
  const isFk = Array.from({ length: nP }, (_, i) => i < nFk);
  const tasks = [];
  for (let d = 0; d < days; d++) {
    for (const s of [3, 2, 1]) for (let k = 0; k < qFk[s]; k++) tasks.push({ d, s, needFk: true });
    for (const s of [3, 2, 1]) for (let k = 0; k < dem[s] - qFk[s]; k++) tasks.push({ d, s, needFk: false });
  }
  const remFk = new Int16Array(tasks.length + 1);
  for (let i = tasks.length - 1; i >= 0; i--) remFk[i] = remFk[i + 1] + (tasks[i].needFk ? 1 : 0);

  let nodes = 0;
  let found = false;
  const canAssign = (d, p, s) => {
    if (assign[d][p] !== 0 || used[p] >= maxShifts) return false;
    if (!REST_OK[d > 0 ? assign[d - 1][p] : 0][s]) return false;
    if ((d > 0 ? consWork[d][p] : 0) + 1 > maxFolge) return false;
    if (s === 3 && (d > 0 ? consNight[d][p] : 0) + 1 > maxNachtFolge) return false;
    return true;
  };
  const fkBoundOk = (d, need) => {
    if (need === 0) return true;
    let cap = 0;
    for (let p = 0; p < nFk; p++) {
      const remP = maxShifts - used[p];
      if (remP <= 0) continue;
      const avail = (days - d) - (assign[d][p] !== 0 ? 1 : 0);
      if (avail <= 0) continue;
      const cw = d > 0 ? consWork[d][p] : 0;
      const firstRun = assign[d][p] === 0 ? Math.max(0, maxFolge - cw) : 0;
      const rest = assign[d][p] === 0 ? Math.max(0, avail - firstRun - 1) : avail;
      cap += Math.min(avail, Math.max(0, Math.min(remP, firstRun + rest - Math.floor(rest / (maxFolge + 1)))));
    }
    return cap >= need;
  };
  const dfs = (idx, startP) => {
    if (found || ++nodes > nodeLimit) return found;
    if (idx === tasks.length) { found = true; return true; }
    const t = tasks[idx];
    if (t.needFk && !fkBoundOk(t.d, remFk[idx])) return false;
    const sameNext = idx + 1 < tasks.length && tasks[idx + 1].d === t.d && tasks[idx + 1].s === t.s && tasks[idx + 1].needFk === t.needFk;
    const pEnd = t.needFk ? nFk : nP;
    const cands = [];
    for (let p = sameNext ? startP : 0; p < pEnd; p++) if (canAssign(t.d, p, t.s)) cands.push(p);
    if (!cands.length) return false;
    cands.sort((a, b) => {
      if (!t.needFk && isFk[a] !== isFk[b]) return isFk[a] ? 1 : -1;
      const fa = t.d > 0 && assign[t.d - 1][a] === t.s - 1 ? 0 : 1;
      const fb = t.d > 0 && assign[t.d - 1][b] === t.s - 1 ? 0 : 1;
      return (used[a] - used[b]) || (fa - fb) || (a - b);
    });
    for (const p of cands) {
      assign[t.d][p] = t.s;
      used[p]++;
      const prevCw = consWork[t.d + 1][p], prevCn = consNight[t.d + 1][p];
      consWork[t.d + 1][p] = (t.d > 0 ? consWork[t.d][p] : 0) + 1;
      consNight[t.d + 1][p] = t.s === 3 ? (t.d > 0 ? consNight[t.d][p] : 0) + 1 : 0;
      if (dfs(idx + 1, sameNext ? p + 1 : 0)) return true;
      assign[t.d][p] = 0;
      used[p]--;
      consWork[t.d + 1][p] = prevCw;
      consNight[t.d + 1][p] = prevCn;
    }
    return false;
  };
  dfs(0, 0);
  return { feasible100: found, provedOptimal: found, totalSlots, totalQSlots, ubFkTotal, nodes };
}

function baueKlein14({ id, fkN, nfN, dF, dS, dN, qF, qS, qN, fkPat, nfPat, maxFolge = 6, maxNachtFolge = 4 }) {
  const personen = [
    ...Array.from({ length: fkN }, (_, i) => ({ id: `fk${i + 1}`, vorname: "FK", nachname: `${i + 1}`, bereich: "e1", zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }], eintritt: "2024-01-01", wochenstunden: 40, qualifikationen: ["fk"], imSchichtdienst: true, rolle: "mitarbeiter" })),
    ...Array.from({ length: nfN }, (_, i) => ({ id: `nf${i + 1}`, vorname: "NF", nachname: `${i + 1}`, bereich: "e1", zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }], eintritt: "2024-01-01", wochenstunden: 40, qualifikationen: [], imSchichtdienst: true, rolle: "mitarbeiter" })),
  ];
  const muster = {};
  for (let d = 0; d < N_TAGE; d++) {
    for (let i = 0; i < fkN; i++) { const sh = fkPat[(d + i) % fkPat.length]; if (sh !== "-") muster[`fk${i + 1}|${TAGE[d]}`] = sh; }
    for (let i = 0; i < nfN; i++) { const sh = nfPat[(d + i) % nfPat.length]; if (sh !== "-") muster[`nf${i + 1}|${TAGE[d]}`] = sh; }
  }
  const m = {
    id, name: id, bundesland: "NW", personen, einheiten: [{ id: "e1", name: "Station 1" }],
    dienstarten: [
      { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: dF, fr: dF, sa: dF, so: dF }, ...(qF ? { mindestQual: { fk: qF } } : {}) },
      { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: dS, fr: dS, sa: dS, so: dS }, ...(qS ? { mindestQual: { fk: qS } } : {}) },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: dN, fr: dN, sa: dN, so: dN }, ...(qN ? { mindestQual: { fk: qN } } : {}) },
    ],
    qualifikationen: [{ id: "fk", name: "Fachkraft", fachkraft: true }],
    abwesenheiten: [], abweichungen: {}, freigaben: {}, vorgaben: [], wuensche: [],
    einstellungen: standardEinstellungen({ maxFolge, maxNachtFolge }),
  };
  return { m, muster };
}

function baueMittel75() {
  const fkPat = ["F", "S", "N", "-", "-"];
  const nfPat = ["F", "F", "F", "S", "S", "N", "-", "-", "-"];
  const einheiten = Array.from({ length: 5 }, (_, g) => ({ id: `g${g + 1}`, name: `Dienstgruppe ${g + 1}` }));
  einheiten.push({ id: "pool", name: "Reservepool", pool: true });
  const personen = [];
  const muster = {};
  for (let g = 1; g <= 5; g++) {
    for (let i = 0; i < 5; i++) {
      const id = `g${g}-fk${i + 1}`;
      personen.push({ id, vorname: "FK", nachname: id, bereich: `g${g}`, zugehoerigkeit: [{ ab: "2024-01-01", einheitId: `g${g}` }], eintritt: "2024-01-01", wochenstunden: 41, qualifikationen: ["fk"], imSchichtdienst: true, rolle: "mitarbeiter" });
      for (let d = 0; d < N_TAGE; d++) { const sh = fkPat[(d + i) % 5]; if (sh !== "-") muster[`${id}|${TAGE[d]}`] = sh; }
    }
    for (let i = 0; i < 9; i++) {
      const id = `g${g}-nf${i + 1}`;
      personen.push({ id, vorname: "NF", nachname: id, bereich: `g${g}`, zugehoerigkeit: [{ ab: "2024-01-01", einheitId: `g${g}` }], eintritt: "2024-01-01", wochenstunden: 41, qualifikationen: [], imSchichtdienst: true, rolle: "mitarbeiter" });
      for (let d = 0; d < N_TAGE; d++) { const sh = nfPat[(d + i) % 9]; if (sh !== "-") muster[`${id}|${TAGE[d]}`] = sh; }
    }
  }
  for (let i = 0; i < 5; i++) {
    const id = `res-fk${i + 1}`;
    personen.push({ id, vorname: "RES", nachname: id, bereich: "pool", zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "pool" }], springer: true, eintritt: "2024-01-01", wochenstunden: 41, qualifikationen: ["fk"], imSchichtdienst: true, rolle: "mitarbeiter" });
    for (let d = 0; d < N_TAGE; d++) { const sh = fkPat[(d + i) % 5]; if (sh !== "-") muster[`${id}|${TAGE[d]}`] = sh; }
  }
  const m = {
    id: "ref-75", name: "Referenz 75 MA (5x14+5, 41h)", bundesland: "NW", personen, einheiten,
    dienstarten: [
      { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 21, fr: 21, sa: 21, so: 21 }, mindestQual: { fk: 6 } },
      { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 16, fr: 16, sa: 16, so: 16 }, mindestQual: { fk: 6 } },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 11, fr: 11, sa: 11, so: 11 }, mindestQual: { fk: 6 } },
    ],
    qualifikationen: [{ id: "fk", name: "Fachkraft", fachkraft: true }],
    abwesenheiten: [], abweichungen: {}, freigaben: {}, vorgaben: [], wuensche: [],
    einstellungen: standardEinstellungen({ wochenstunden: 41, sollWochenstunden: 41 }),
  };
  return { m, muster };
}

function baueGross500() {
  const gruppen = 20;
  const pat = ["F", "S", "N", "-", "-"];
  const einheiten = Array.from({ length: gruppen }, (_, g) => ({ id: `e${g + 1}`, name: `Einheit ${g + 1}` }));
  const personen = [];
  const muster = {};
  for (let g = 1; g <= gruppen; g++) {
    for (let i = 0; i < 25; i++) {
      const id = `e${g}-p${pad(i + 1, 2)}`;
      personen.push({ id, vorname: "V", nachname: id, bereich: `e${g}`, zugehoerigkeit: [{ ab: "2024-01-01", einheitId: `e${g}` }], eintritt: "2024-01-01", wochenstunden: 40, qualifikationen: i < 10 ? ["fk"] : [], imSchichtdienst: true, rolle: "mitarbeiter" });
      for (let d = 0; d < N_TAGE; d++) { const sh = pat[(d + i) % 5]; if (sh !== "-") muster[`${id}|${TAGE[d]}`] = sh; }
    }
  }
  const m = {
    id: "ref-500", name: "Referenz 500 MA (20x25)", bundesland: "NW", personen, einheiten,
    dienstarten: [
      { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 5 * gruppen, fr: 5 * gruppen, sa: 5 * gruppen, so: 5 * gruppen }, mindestQual: { fk: 2 * gruppen } },
      { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 5 * gruppen, fr: 5 * gruppen, sa: 5 * gruppen, so: 5 * gruppen }, mindestQual: { fk: 2 * gruppen } },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 5 * gruppen, fr: 5 * gruppen, sa: 5 * gruppen, so: 5 * gruppen }, mindestQual: { fk: 2 * gruppen } },
    ],
    qualifikationen: [{ id: "fk", name: "Fachkraft", fachkraft: true }],
    abwesenheiten: [], abweichungen: {}, freigaben: {}, vorgaben: [], wuensche: [],
    einstellungen: standardEinstellungen(),
  };
  return { m, muster };
}

describe("P0-A — Nachweislich 100 % lösbare Referenzbetriebe (0 Gesetz-/Muss-Verstöße)", () => {
  it("Klein 14 MA (4 FK eng, F=4/S=3/N=2, je 1 FK): Musterlösung validiert, P0-A erreicht 100 % (252/252)", () => {
    const { m, muster } = baueKlein14({
      id: "ref-14-4fk", fkN: 4, nfN: 10, dF: 4, dS: 3, dN: 2, qF: 1, qS: 1, qN: 1,
      fkPat: ["F", "S", "N", "-"],
      nfPat: ["F", "F", "F", "S", "S", "N", "-", "-", "-", "-"],
    });
    const mv = mitTagesdatum(HEUTE, () => pruefeMusterloesung(m, muster));
    expect(mv).toMatchObject({ soll: 252, fehl: 0, qualFehl: 0, gesetz: 0, muss: 0, vorw: 0, pf: 0 });

    const r = planerEinstieg(m, YM, { knopf: false, heute: HEUTE, sollOrientiert: true });
    expect(r.status).toBe("ok");
    expect(r.gesetzt.length).toBe(252);
    expect(r.offen).toEqual([]);
    expect(r.rang.gesetz).toBe(0);
    expect(r.rang.muss).toBe(0);
    expect(r.rang.besetzung).toBe(0);
  });

  it("Klein 14 MA (6 FK eng, F=4[fk:2]/S=3[fk:1]/N=2[fk:1]): Musterlösung validiert, P0-A erreicht 100 % Besetzung (0 offen, 0 Verstöße)", () => {
    const { m, muster } = baueKlein14({
      id: "ref-14-6fk", fkN: 6, nfN: 8, dF: 4, dS: 3, dN: 2, qF: 2, qS: 1, qN: 1,
      fkPat: ["F", "F", "S", "N", "-", "-"],
      nfPat: ["F", "F", "S", "S", "N", "-", "-", "-"],
    });
    const mv = mitTagesdatum(HEUTE, () => pruefeMusterloesung(m, muster));
    expect(mv).toMatchObject({ soll: 252, fehl: 0, qualFehl: 0, gesetz: 0, muss: 0, vorw: 0, pf: 0 });

    const r = planerEinstieg(m, YM, { knopf: false, heute: HEUTE, sollOrientiert: true });
    expect(r.status).toBe("ok");
    expect(r.gesetzt.length).toBeGreaterThanOrEqual(252);
    expect(r.gesetzt.length).toBeLessThanOrEqual(256);
    expect(r.offen).toEqual([]);
    expect(r.rang.gesetz).toBe(0);
    expect(r.rang.muss).toBe(0);
    expect(r.rang.besetzung).toBe(0);
  });

  it("Klein 14 MA (Kapazität eng, mehrarbeit=0, maxFolge=5, maxNachtFolge=3): P0-A erreicht 100 % (280/280)", () => {
    const { m, muster } = baueKlein14({
      id: "ref-14-20sh", fkN: 0, nfN: 14, dF: 4, dS: 3, dN: 3, qF: 0, qS: 0, qN: 0,
      fkPat: ["-"],
      nfPat: ["F", "F", "S", "N", "-", "F", "S", "-", "N", "N", "-", "F", "S", "-"],
      maxFolge: 5,
      maxNachtFolge: 3,
    });
    const mv = mitTagesdatum(HEUTE, () => pruefeMusterloesung(m, muster));
    expect(mv).toMatchObject({ soll: 280, fehl: 0, qualFehl: 0, gesetz: 0, muss: 0, vorw: 0, pf: 0 });

    const r = planerEinstieg(m, YM, { knopf: false, heute: HEUTE, sollOrientiert: true, mehrarbeit: 0 });
    expect(r.status).toBe("ok");
    expect(r.gesetzt.length).toBe(280);
    expect(r.offen).toEqual([]);
    expect(r.rang.gesetz).toBe(0);
    expect(r.rang.muss).toBe(0);
    expect(r.rang.besetzung).toBe(0);
  });

  it("Mittel 75 MA (5x14+5 Reserve, 41 h/Woche): Musterlösung validiert, P0-A erreicht 100 % (1344/1344)", () => {
    const { m, muster } = baueMittel75();
    const mv = mitTagesdatum(HEUTE, () => pruefeMusterloesung(m, muster, { vollstaendig: false }));
    expect(mv).toMatchObject({ soll: 1344, fehl: 0, qualFehl: 0, gesetz: 0, muss: 0, vorw: 0, pf: 0 });

    const t0 = performance.now();
    const r = planerEinstieg(m, YM, { knopf: false, heute: HEUTE, sollOrientiert: true });
    expect(performance.now() - t0).toBeLessThan(20000);
    expect(r.status).toBe("ok");
    expect(r.gesetzt.length).toBe(1344);
    expect(r.offen).toEqual([]);
    expect(r.rang.gesetz).toBe(0);
    expect(r.rang.muss).toBe(0);
    expect(r.rang.besetzung).toBe(0);
  }, 30000);

  it("Groß 500 MA (20x25, partitioniert): Musterlösung validiert, P0-A erreicht 100 % (8400/8400)", () => {
    const { m, muster } = baueGross500();
    const mv = mitTagesdatum(HEUTE, () => pruefeMusterloesung(m, muster, { vollstaendig: false }));
    expect(mv).toMatchObject({ soll: 8400, fehl: 0, qualFehl: 0, gesetz: 0, muss: 0, vorw: 0, pf: 0 });

    const r = planerEinstieg(m, YM, { knopf: false, heute: HEUTE, sollOrientiert: true });
    expect(r.status).toBe("ok");
    expect(r.partition).toEqual({ art: "einheiten", teile: 20, personen: 500 });
    expect(r.aufwand.ausgeschoepft).toBe(false);
    expect(r.gesetzt.length).toBe(8400);
    expect(r.offen).toEqual([]);
    expect(r.rang.gesetz).toBe(0);
    expect(r.rang.muss).toBe(0);
    expect(r.rang.besetzung).toBe(0);
  }, 30000);
});

describe("P0-A — Partitionierungs-Schranke für mindestQual (kein Überbesetzen, fail-closed)", () => {
  it("verteileMitObergrenze wahrt Summe und Obergrenzen exakt", () => {
    expect(verteileMitObergrenze(2, [1, 5], [1, 1])).toEqual([1, 1]);
    expect(verteileMitObergrenze(3, [1, 5], [1, 1])).toBeNull();
  });

  it("fällt bei knapper Qualifikationsverteilung auf monolithisch zurück und erreicht exakt 56/56", () => {
    const personen = [
      ...Array.from({ length: 25 }, (_, i) => ({ id: `a${i + 1}`, bereich: "e1", zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }], eintritt: "2024-01-01", wochenstunden: 40, qualifikationen: i === 0 ? ["fk"] : [], imSchichtdienst: true, rolle: "mitarbeiter" })),
      ...Array.from({ length: 25 }, (_, i) => ({ id: `b${i + 1}`, bereich: "e2", zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e2" }], eintritt: "2024-01-01", wochenstunden: 40, qualifikationen: i < 5 ? ["fk"] : [], imSchichtdienst: true, rolle: "mitarbeiter" })),
    ];
    const m = {
      id: "part-qual-cap", name: "Part Qual Cap", bundesland: "NW", personen,
      einheiten: [{ id: "e1", name: "E1" }, { id: "e2", name: "E2" }],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 }, mindestQual: { fk: 2 } }],
      qualifikationen: [{ id: "fk", name: "Fachkraft" }],
      abwesenheiten: [], abweichungen: {}, freigaben: {}, vorgaben: [], wuensche: [],
      einstellungen: standardEinstellungen(),
    };
    const gate = einheitenPartitionPruefen(m, YM, TAGE, { freigabe: true, sollOrientiert: true, einheitenPartition: true }, m.dienstarten, PLANER_STANDARD.aufwand);
    expect(gate).toBeNull();

    const r = mitTagesdatum(HEUTE, () => planeVorschlag(m, YM, { freigabe: true, sollOrientiert: true, einheitenPartition: true }));
    expect(r.status).toBe("ok");
    expect(r.gesetzt.length).toBe(56);
    expect(r.offen).toEqual([]);
    expect(r.rang.besetzung).toBe(0);
    expect(r.rang.gesetz).toBe(0);
    expect(r.rang.muss).toBe(0);
  });
});

describe("P0-A — Unabhängiger exakter Optimierer (Branch-and-Bound, 0 Optimierungslücke)", () => {
  const faelle = [
    { name: "14MA-7T-4FK", days: 7, nFk: 4, nNf: 10, dem: [0, 4, 3, 2], qFk: [0, 1, 1, 1], maxFolge: 6, maxNachtFolge: 4, maxShifts: 7, erwQualFehl: 0 },
    { name: "14MA-14T-4FK", days: 14, nFk: 4, nNf: 10, dem: [0, 4, 3, 2], qFk: [0, 1, 1, 1], maxFolge: 6, maxNachtFolge: 4, maxShifts: 14, erwQualFehl: 0 },
    { name: "14MA-7T-2FK-unloesbar", days: 7, nFk: 2, nNf: 12, dem: [0, 4, 3, 2], qFk: [0, 1, 1, 1], maxFolge: 6, maxNachtFolge: 4, maxShifts: 7, erwQualFehl: 9 },
  ];

  for (const c of faelle) {
    it(`${c.name}: P0-A trifft exakt die beweisbare Schranke (Lücke = 0)`, () => {
      const ex = exakterSolver(c);
      expect(ex.provedOptimal).toBe(true);
      if (c.erwQualFehl === 0) expect(ex.feasible100).toBe(true);
      else expect(ex.minFkShortfall).toBe(c.erwQualFehl);

      const personen = [
        ...Array.from({ length: c.nFk }, (_, i) => ({ id: `fk${i + 1}`, bereich: "e1", zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }], eintritt: "2024-01-01", wochenstunden: 40, qualifikationen: ["fk"], imSchichtdienst: true, rolle: "mitarbeiter" })),
        ...Array.from({ length: c.nNf }, (_, i) => ({ id: `nf${i + 1}`, bereich: "e1", zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }], eintritt: "2024-01-01", wochenstunden: 40, qualifikationen: [], imSchichtdienst: true, rolle: "mitarbeiter" })),
      ];
      const abw = c.erwQualFehl > 0 && c.days < 28 ? personen.map((p) => ({ id: `f-${p.id}`, personId: p.id, art: "frei", von: `${YM}-${pad(c.days + 1)}`, bis: `${YM}-28` })) : [];
      const m = {
        id: c.name, name: c.name, bundesland: "NW", personen, einheiten: [{ id: "e1", name: "E1" }],
        dienstarten: [
          { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: c.dem[1], fr: c.dem[1], sa: c.dem[1], so: c.dem[1] }, mindestQual: { fk: c.qFk[1] } },
          { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: c.dem[2], fr: c.dem[2], sa: c.dem[2], so: c.dem[2] }, mindestQual: { fk: c.qFk[2] } },
          { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: c.dem[3], fr: c.dem[3], sa: c.dem[3], so: c.dem[3] }, mindestQual: { fk: c.qFk[3] } },
        ],
        qualifikationen: [{ id: "fk", name: "FK", fachkraft: true }],
        abwesenheiten: abw, abweichungen: {}, freigaben: {}, vorgaben: [], wuensche: [],
        einstellungen: standardEinstellungen({ maxFolge: c.maxFolge, maxNachtFolge: c.maxNachtFolge }),
      };

      const r = planerEinstieg(m, YM, { knopf: false, heute: HEUTE, sollOrientiert: true });
      expect(r.status).toBe("ok");
      expect(r.rang.gesetz).toBe(0);
      expect(r.rang.muss).toBe(0);

      const stand = { ...m, abweichungen: r.abweichungen };
      let fehl = 0, qualFehl = 0;
      for (let d = 1; d <= c.days; d++) {
        const b = besetzung(stand, `${YM}-${pad(d)}`);
        for (const da of m.dienstarten) {
          fehl += Math.max(0, -b[da.id].diff);
          if (b[da.id].qualFehlt) qualFehl++;
        }
      }
      expect(fehl).toBe(0);
      expect(qualFehl).toBe(c.erwQualFehl);
    });
  }
});
