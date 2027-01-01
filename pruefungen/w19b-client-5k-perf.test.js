/* ==========================================================================
   W19B — Bit-exakte Parität für Client-5k-Perf (besetzung, monatsLage,
   auslastung, teamAuslastung) & Streaming-Aggregation in planer-partition.mjs
   ========================================================================== */
import { describe, it, expect } from "vitest";
import {
  aktive,
  aktiveImZeitraum,
  auslastung,
  besetzung,
  einheitenAmStandort,
  istStunden,
  istTag,
  personTag,
  qualGueltig,
  sollStunden,
  teamAuslastung,
  ALLE_STANDORTE,
} from "../src/lib/fachlogik.js";
import { monatsLage } from "../src/lib/planhilfen.js";
import { einheitenPartitionPruefen, planeVorschlagPartitioniert } from "../server/lib/engine/planer-partition.mjs";
import { mindestFuer, mindestTagOffen, nachtAnteilAm, sollMonat } from "../server/lib/isteinfrieren.mjs";
import { sollTag } from "../server/lib/monatssoll.mjs";
import { einheitenImZeitraum, nachtschwelle } from "../server/lib/fachpruefung.mjs";
import { gewertet } from "../server/lib/lohnrechnung.mjs";
import { abwArt } from "../server/lib/engine/plan.mjs";
import { entgeltStatus } from "../server/lib/engine/abwesenheitsarten.mjs";
import { dim_, dow, pad } from "../src/regelwerk.js";
import { istVerfuegbar, zeitraumMonat } from "../src/istdaten.js";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";

const HEUTE = "2026-10-15";

function tageIm(ym) {
  const [y, mo] = ym.split("-").map(Number);
  return Array.from({ length: dim_(y, mo - 1) }, (_, i) => `${ym}-${pad(i + 1)}`);
}

/* Referenz-Implementationen (ohne W19B-Fast-Paths) für bit-exakte Parität. */
function refBesetzung(m, d) {
  const out = {};
  for (const da of Array.isArray(m && m.dienstarten) ? m.dienstarten : []) {
    out[da.id] = { da, personen: [], soll: mindestFuer(m, da, d) };
  }
  for (const p of aktive(m, d)) {
    const t = personTag(m, p, d);
    if (t.dienstId && out[t.dienstId]) out[t.dienstId].personen.push(p);
  }
  for (const k of Object.keys(out)) {
    const e = out[k];
    e.anzahl = e.personen.length;
    e.diff = e.anzahl - e.soll;
    const mq = e.da.mindestQual;
    if (mq !== undefined && mq !== null && (typeof mq !== "object" || Array.isArray(mq))) {
      e.qual = [{ qid: "mindestQual", noetig: 1, ist: 0, ok: false, offen: true }];
    } else {
      e.qual = Object.entries(mq || {}).flatMap(([qid, n]) => {
        if (n === undefined || n === null || n === 0) return [];
        if (typeof n !== "number" || !Number.isInteger(n) || n < 0) return [{ qid, noetig: n, ist: 0, ok: false, offen: true }];
        const ist = e.personen.filter((p) => qualGueltig(m, p, qid, d)).length;
        return [{ qid, noetig: n, ist, ok: ist >= n }];
      });
    }
    e.qualFehlt = e.qual.some((q) => !q.ok);
    e.status = e.diff < -1 ? "danger" : e.diff < 0 || e.qualFehlt ? "warn" : "ok";
    if ((!e.da.posten && mindestTagOffen(m, e.da, d)) || !Number.isFinite(e.soll)) e.bedarfOffen = true;
    if (e.bedarfOffen) e.status = "offen";
  }
  return out;
}

function refIstStundenOhneFast(m, p, ym) {
  const tage = tageIm(ym);
  let g = 0, gg = 0, nacht = 0, dienste = 0, naechte = 0, erfasst = 0, ungeklaert = 0, pruefFaelle = 0, ungeplant = 0;
  for (const d of tage) {
    const t = istTag(m, p, d);
    if (t.abwesenheit) {
      const es = entgeltStatus(abwArt(t.abwesenheit.art));
      const h = typeof t.gs === "number" ? t.gs : (t.plan ? t.wochenstunden / 5 : 0);
      if (es === "bezahlt" && h > 0) gg += h;
      else if (es === "ungeklaert" && (t.plan || h > 0)) ungeklaert++;
      continue;
    }
    const da = t.da;
    if (!da) continue;
    if (da.ungeplant) ungeplant++;
    const idn = t.idn;
    g += gewertet(da, idn.std);
    if (idn.erfasst) erfasst++;
    if (idn.zurPruefung) pruefFaelle++;
    const na = nachtAnteilAm(d, da, m.einstellungen);
    nacht += na;
    dienste++;
    if (na >= nachtschwelle(m.einstellungen)) naechte++;
  }
  return {
    geleistet: Math.round(g * 100) / 100,
    gutgeschrieben: Math.round(gg * 100) / 100,
    gesamt: Math.round((g + gg) * 100) / 100,
    nacht: Math.round(nacht * 100) / 100,
    dienste,
    naechte,
    erfasst,
    ungeklaert,
    zurPruefung: pruefFaelle,
    ungeplant,
  };
}

function refTeamAuslastung(m, ym, standortId) {
  const [y, mo] = ym.split("-").map(Number);
  const von = `${ym}-01`, bis = `${ym}-${pad(dim_(y, mo - 1))}`;
  const ids = !standortId || standortId === ALLE_STANDORTE ? null : new Set(einheitenAmStandort(m, standortId).map((e) => e.id));
  const leute = aktiveImZeitraum(m, von, bis).filter((p) => p.imSchichtdienst !== false
    && (!ids || einheitenImZeitraum(p, von, bis).some((id) => ids.has(id))));
  let ist = 0, soll = 0, ueber = 0, unter = 0, ohneIst = 0;
  for (const p of leute) {
    const pSoll = sollMonat(m, p, ym);
    if (m.sichtIstDaten && !istVerfuegbar(m, p, zeitraumMonat(ym))) {
      ohneIst++;
      soll += pSoll;
      continue;
    }
    const pIst = refIstStundenOhneFast(m, p, ym).gesamt;
    const pct = pSoll > 0 ? Math.round((pIst / pSoll) * 100) : 0;
    const stand = pct > 115 ? "hoch" : pct > 105 ? "erhoeht" : pct < 85 ? "niedrig" : "normal";
    ist += pIst;
    soll += pSoll;
    if (stand === "hoch" || stand === "erhoeht") ueber++;
    else if (stand === "niedrig") unter++;
  }
  if (ohneIst) return { personen: leute.length, ist: null, soll, pct: null, ueber: null, unter: null, nichtVerfuegbar: true };
  return { personen: leute.length, ist, soll, pct: soll > 0 ? Math.round((ist / soll) * 100) : 0, ueber, unter };
}

function baueEdgeMandant({ mitPosten = false, sichtEntwuerfe = null, feiertagsregel = undefined, leerZyklus = false } = {}) {
  const einheiten = [
    { id: "e0", name: "Nord-1", versatzTage: 0, standortId: "s0" },
    { id: "e1", name: "Süd-1", versatzTage: 2, standortId: "s1" },
    { id: "e2", name: "West-1", versatzTage: 5, standortId: "s2" },
    { id: "e3", name: "Nord-2", versatzTage: 1, standortId: "s0" },
    { id: "e4", name: "Süd-2", versatzTage: 3, standortId: "s1" },
    { id: "e5", name: "West-2", versatzTage: 6, standortId: "s2" },
    { id: "pool", name: "Pool", pool: true, standortId: "s0" },
  ];
  const standorte = [
    { id: "s0", name: "Nord", bundesland: "BE" },
    { id: "s1", name: "Süd", bundesland: "BY" },
    { id: "s2", name: "West", bundesland: "NW" },
  ];
  const dienstarten = [
    {
      id: "F",
      name: "Früh",
      kurz: "F",
      start: "06:00",
      ende: "14:00",
      pause: 30,
      mindest: { mo_do: 3, fr: 3, sa: 2, so: 2 },
      mindestQual: { fk: 1 },
    },
    { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 2, so: 1 } },
    { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    {
      id: "G",
      name: "Geteilt",
      kurz: "G",
      start: "07:00",
      ende: "11:00",
      pause: 30,
      zweiterAbschnitt: { start: "15:00", ende: "19:00" },
      mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 },
    },
    ...(mitPosten
      ? [{ id: "PF", name: "Posten Früh", kurz: "PF", posten: true, quelle: "F", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }]
      : []),
  ];
  const qualifikationen = [{ id: "fk", name: "Fachkraft", kurz: "FK", gueltigMonate: 12, harteSperre: false }];
  const personen = [
    { id: "p0", vorname: "A", nachname: "Vollzeit", eintritt: "2020-01-01", wochenstunden: 38.5, imSchichtdienst: true, qualifikationen: ["fk"], qualNachweise: [{ qualId: "fk", ablauf: "2027-06-01" }], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e0" }] },
    { id: "p1", vorname: "B", nachname: "Abgelaufen", eintritt: "2020-01-01", wochenstunden: 38.5, imSchichtdienst: true, qualifikationen: ["fk"], qualNachweise: [{ qualId: "fk", ablauf: "2026-01-01" }], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "p2", vorname: "C", nachname: "TeilzeitQuote", eintritt: "2020-01-01", wochenstunden: 20, imSchichtdienst: true, teilzeit: { aktiv: true, modus: "quote" }, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] },
    { id: "p3", vorname: "D", nachname: "TeilzeitWT", eintritt: "2020-01-01", wochenstunden: 24, imSchichtdienst: true, teilzeit: { aktiv: true, modus: "wochentage", wochentage: [0, 2, 4] }, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e3" }] },
    { id: "p4", vorname: "E", nachname: "EintrittMitte", eintritt: "2026-10-12", wochenstunden: 38.5, imSchichtdienst: true, zugehoerigkeit: [{ ab: "2026-10-12", einheitId: "e4" }] },
    { id: "p5", vorname: "F", nachname: "AustrittMitte", eintritt: "2020-01-01", austritt: "2026-10-18", wochenstunden: 38.5, imSchichtdienst: true, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e5" }] },
    { id: "p6", vorname: "G", nachname: "Wechsel", eintritt: "2020-01-01", wochenstunden: 38.5, imSchichtdienst: true, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e0" }, { ab: "2026-10-15", einheitId: "e1" }] },
    { id: "p7", vorname: "H", nachname: "Springer", eintritt: "2020-01-01", wochenstunden: 38.5, imSchichtdienst: true, springer: true, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "pool" }] },
    { id: "p8", vorname: "I", nachname: "Buero", eintritt: "2020-01-01", wochenstunden: 38.5, imSchichtdienst: false, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e0" }] },
    { id: "p|9", vorname: "J", nachname: "PipeId", eintritt: "2020-01-01", wochenstunden: 38.5, imSchichtdienst: true, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] },
    { id: 42, vorname: "K", nachname: "NumId", eintritt: "2020-01-01", wochenstunden: 38.5, imSchichtdienst: true, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e0" }] },
    { id: "p11", vorname: "L", nachname: "Unterbr", eintritt: "2020-01-01", wochenstunden: 38.5, imSchichtdienst: true, unterbrechungen: [{ von: "2026-10-08", ab: "2026-10-14" }], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "p12", vorname: "M", nachname: "Schaltjahr", eintritt: "2024-02-15", wochenstunden: 38.5, imSchichtdienst: true, zugehoerigkeit: [{ ab: "2024-02-15", einheitId: "e0" }] },
    { id: "p13", vorname: "N", nachname: "OhneEintritt", eintritt: null, wochenstunden: 38.5, imSchichtdienst: true, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e0" }] },
    { id: "p14", vorname: "O", nachname: "Gesperrt", eintritt: "2020-01-01", status: "gesperrt", wochenstunden: 38.5, imSchichtdienst: true, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e0" }] },
  ];
  const abweichungen = Object.create(null);
  Object.assign(abweichungen, {
    "p0|2026-10-03": "S",
    "p0|2026-10-10": "-",
    "p0|2026-10-25": "N",
    "p1|2026-10-05": "G",
    "p1|2026-03-29": "N",
    "p2|2024-02-29": "F",
    "p7|2026-10-04": "F",
    "p8|2026-10-06": "F",
    "p|9|2026-10-07": "N",
    "p|9|2026-10-08": "-",
    "42|2026-10-09": "S",
    "p0|2026-10-11": "",
  });
  const erfassung = Object.create(null);
  Object.assign(erfassung, {
    "p0|2026-10-01": { start: "06:00", ende: "14:00", pause: 30, bestaetigt: true },
    "p0|2026-10-02": { start: "06:00", ende: "14:00", pause: 480, bestaetigt: true },
    "p0|2026-10-03": { start: "14:00", ende: "22:00", pause: 500, bestaetigt: true },
    "p0|2026-10-04": { start: "06:00", ende: "20:00", bestaetigt: false, grund: "LANGER_DIENST" },
    "p0|2026-10-10": { start: "07:00", ende: "15:00", pause: 30, bestaetigt: true, ungeplant: true },
    "p0|2026-10-25": { start: "22:00", ende: "06:00", pause: 30, bestaetigt: true },
    "p1|2026-10-05": { start: "", ende: "", pause: 30, bestaetigt: true },
    "p1|2026-03-29": { start: "22:00", ende: "06:00", pause: 30, bestaetigt: true },
    "p2|2024-02-29": { start: "06:00", ende: "15:00", pause: 30, bestaetigt: true },
    "p|9|2026-10-07": { start: "22:00", ende: "06:00", pause: "45", bestaetigt: true },
    "42|2026-10-09": { start: "14:00", ende: "22:00", pause: 30, bestaetigt: true },
    "p0|2026-10-06": { start: "06:00", ende: "14:00", bestaetigt: false, ungeplant: true },
    "p0|2026-10-11": { start: "06:00", ende: "14:00", pause: 0, bestaetigt: true },
    "p1|2026-10-12|extra": { start: "06:00", ende: "23:00", pause: 0, bestaetigt: true },
  });
  const abwesenheiten = [
    { personId: "p0", art: "urlaub", von: "2026-10-12", bis: "2026-10-16" },
    { personId: "p0", art: "krank", von: "2026-10-14", bis: "2026-10-15" },
    { personId: "p|9", art: "schulung", von: "2026-10-20", bis: "2026-10-21" },
    { personId: 42, art: "frei", von: "2026-10-22", bis: "2026-10-22" },
  ];
  return {
    id: "w19b-edge",
    name: "W19B Edge",
    bundesland: "BE",
    anker: "2024-01-01",
    zyklus: { tage: leerZyklus ? ["-", "-", "-", "-", "-", "-", "-"] : ["F", "F", "S", "S", "N", "-", "-"] },
    einheiten,
    standorte,
    dienstarten,
    qualifikationen,
    personen,
    abweichungen,
    abwesenheiten,
    erfassung,
    ...(sichtEntwuerfe ? { sichtEntwuerfe } : {}),
    einstellungen: {
      sollWochenstunden: 38.5,
      ...(feiertagsregel ? { feiertagsregel } : {}),
    },
  };
}

function baue5kMandant(n, { mitSicht = false } = {}) {
  const einheitenCount = Math.max(5, Math.ceil(n / 25));
  const einheiten = Array.from({ length: einheitenCount }, (_, i) => ({
    id: `e${i}`,
    name: `Einheit ${i}`,
    versatz: i % 4,
    versatzTage: i % 7,
    standortId: `s${i % 3}`,
  }));
  const standorte = [
    { id: "s0", name: "Nord", bundesland: "BE" },
    { id: "s1", name: "Süd", bundesland: "BY" },
    { id: "s2", name: "West", bundesland: "NW" },
  ];
  const dienstarten = [
    { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 10, fr: 10, sa: 6, so: 6 } },
    { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 8, fr: 8, sa: 5, so: 5 } },
    { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 4, fr: 4, sa: 4, so: 4 } },
  ];
  const personen = [];
  const abweichungen = {};
  const erfassung = {};
  const abwesenheiten = [];
  for (let i = 0; i < n; i++) {
    const id = `p${i}`;
    personen.push({
      id,
      vorname: `Vor${i}`,
      nachname: `Nach${i}`,
      rolle: "mitarbeiter",
      status: "aktiv",
      eintritt: i % 100 === 0 ? "2026-10-10" : "2020-01-01",
      ...(i % 120 === 0 ? { austritt: "2026-10-20" } : {}),
      wochenstunden: 38.5,
      imSchichtdienst: true,
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: `e${i % einheitenCount}` }],
    });
    if (i % 5 === 0) abweichungen[`${id}|2026-10-10`] = "F";
    if (i % 7 === 0) abweichungen[`${id}|2026-10-20`] = "N";
    for (let d = 1; d <= 15; d++) {
      if ((i + d) % 3 === 0) erfassung[`${id}|2026-10-${pad(d)}`] = { start: "06:00", ende: "14:00", bestaetigt: true, pause: 30 };
    }
    if (i % 10 === 0) erfassung[`${id}|2026-10-05`] = { start: "06:00", ende: "20:00", bestaetigt: false, grund: "LANGER_DIENST" };
    if (i % 25 === 0) erfassung[`${id}|2026-10-06`] = { start: "07:00", ende: "15:00", bestaetigt: false, ungeplant: true };
    if (i % 20 === 0) abwesenheiten.push({ personId: id, art: "urlaub", von: "2026-10-12", bis: "2026-10-16" });
  }
  const m = {
    id: `w19b-${n}`,
    name: `W19B ${n}`,
    bundesland: "BE",
    anker: "2026-01-05",
    zyklus: { tage: ["F", "F", "S", "S", "N", "-", "-"] },
    einheiten,
    standorte,
    dienstarten,
    personen,
    abweichungen,
    abwesenheiten,
    erfassung,
    einstellungen: { sollWochenstunden: 38.5 },
  };
  if (mitSicht) {
    m.sichtIstDaten = {
      umfang: "personen",
      personen: Object.freeze(personen.slice(0, Math.ceil(n / 2)).map((p) => p.id)),
    };
  }
  return m;
}

describe("W19B — Bit-exakte Parität für besetzung, monatsLage, auslastung & teamAuslastung", () => {
  it("besetzung & monatsLage stimmen bit-exakt mit der Referenz überein (Posten, Entwürfe, Teilzeit, Pipe/Num-IDs, Schaltjahr, leerer Zyklus)", () => {
    mitTagesdatum(HEUTE, () => {
      const varianten = [
        baueEdgeMandant(),
        baueEdgeMandant({ mitPosten: true }),
        baueEdgeMandant({ sichtEntwuerfe: { heute: "2026-10-10" } }),
        baueEdgeMandant({ leerZyklus: true }),
      ];
      for (const mOpt of varianten) {
        for (const ym of ["2026-10", "2026-03", "2024-02"]) {
          const tage = tageIm(ym);
          const mRef = { ...mOpt };
          const mFast = { ...mOpt };
          const besRef = Object.fromEntries(tage.map((d) => [d, refBesetzung(mRef, d)]));
          const besFast = Object.fromEntries(tage.map((d) => [d, besetzung(mFast, d)]));
          expect(besFast).toEqual(besRef);
          expect(monatsLage(mFast, tage, besFast)).toEqual(monatsLage(mRef, tage, besRef));
        }
      }
    });
  });

  it("teamAuslastung & auslastung stimmen bit-exakt überein (DST März/Oktober, Schaltjahr, Feiertagsregel, Geteilt, Ungeplant, frozen sichtIstDaten)", () => {
    mitTagesdatum(HEUTE, () => {
      const regeln = [undefined, { diensttag: "soll-bleibt", freierTag: "minderung" }];
      for (const feiertagsregel of regeln) {
        for (const ym of ["2026-10", "2026-03", "2024-02"]) {
          const tage = tageIm(ym);
          const mBase = baueEdgeMandant({ feiertagsregel });
          const mRef = { ...mBase };
          const mFast = { ...mBase };
          for (const stId of [ALLE_STANDORTE, "s0", "s1", "s2"]) {
            expect(teamAuslastung(mFast, ym, tage[0], stId)).toEqual(refTeamAuslastung(mRef, ym, stId));
          }
          for (const p of mFast.personen) {
            expect(istStunden(mFast, p, ym).gesamt).toBe(refIstStundenOhneFast(mRef, p, ym).gesamt);
            expect(sollStunden(mFast, p, ym)).toBe(sollMonat(mRef, p, ym));
            expect(auslastung(mFast, p, ym)).toEqual(auslastung(mRef, p, ym));
          }

          // Frozen sichtIstDaten inkl. Teilzeitraum
          const mSicht = {
            ...mBase,
            sichtIstDaten: {
              umfang: "personen",
              personen: Object.freeze(["p0", "p1", "p2", "p3", "p4", "p5", "p6", "p7", "p|9", "42"]),
              zeitraeume: { p0: [{ von: `${ym}-01`, bis: `${ym}-15` }] },
            },
          };
          expect(teamAuslastung({ ...mSicht }, ym, tage[0], ALLE_STANDORTE)).toEqual(refTeamAuslastung({ ...mSicht }, ym, ALLE_STANDORTE));
          expect(auslastung({ ...mSicht }, mSicht.personen[0], ym).nichtVerfuegbar).toBe(true);
        }
      }
    });
  });

  it("besetzung, teamAuslastung & mSichtFrozen sind bei 5.000 MA bit-exakt zur Referenz und unter 100 ms (bzw. CI-fest)", () => {
    mitTagesdatum(HEUTE, () => {
      const ym = "2026-10";
      const tage = tageIm(ym);
      const m = baue5kMandant(5000);
      const mRef = { ...m };
      const mSicht = baue5kMandant(5000, { mitSicht: true });
      const mSichtRef = { ...mSicht };

      // Vorab-Check für repräsentative Tage (inkl. Abweichungstage 10./20. und Abwesenheitswoche 12.–16. und DST 25.)
      for (const d of ["2026-10-01", "2026-10-10", "2026-10-14", "2026-10-20", "2026-10-25", "2026-10-31"]) {
        expect(besetzung(m, d)).toEqual(refBesetzung(mRef, d));
      }
      const mFresh = baue5kMandant(5000);
      const tBes = performance.now();
      const bes = Object.fromEntries(tage.map((d) => [d, besetzung(mFresh, d)]));
      const besMs = performance.now() - tBes;

      const tTa = performance.now();
      const taFast = teamAuslastung(mFresh, ym, tage[0], ALLE_STANDORTE);
      const taMs = performance.now() - tTa;

      const tTas = performance.now();
      const tasFast = teamAuslastung(mSicht, ym, tage[0], ALLE_STANDORTE);
      const tasMs = performance.now() - tTas;

      // Vollständige bit-exakte Gleichheit über alle 31 Tage und alle 5.000 MA (nach der Zeitmessung).
      const besRefAll = Object.fromEntries(tage.map((d) => [d, refBesetzung(mRef, d)]));
      expect(bes).toEqual(besRefAll);
      expect(monatsLage(mFresh, tage, bes)).toEqual(monatsLage(mRef, tage, besRefAll));

      const taRefFull = refTeamAuslastung(mRef, ym, ALLE_STANDORTE);
      expect(taFast).toEqual(taRefFull);
      expect(taFast.personen).toBe(5000);
      expect(tasFast.nichtVerfuegbar).toBe(true);
      // mSichtRef: selbes Soll-Gesamtergebnis
      const mSichtSoll = mSichtRef.personen.reduce((s, p) => s + sollMonat(mSichtRef, p, ym), 0);
      expect(tasFast.soll).toBe(mSichtSoll);

      // Großzügige, CI-stabile Obergrenzen gegen Rückfall (lokal ~21 ms / ~43 ms / ~33 ms)
      expect(besMs).toBeLessThan(250);
      expect(taMs).toBeLessThan(300);
      expect(tasMs).toBeLessThan(300);
      // sanity: Wochentagsannahme für 2026-10-25 (Sonntag)
      expect(dow("2026-10-25")).toBe(6);
    });
  });

  it("Regressionen: ZYKLUS_SOLL_CACHE (wochentage [] vs null vs Strings), >5k Abwesenheiten, >20k Abweichungen, Non-Plain-Prototyp, sichtIstDaten (ungeplant/geteilt) & gebundenes istOpt", () => {
    mitTagesdatum(HEUTE, () => {
      const ym = "2026-10";
      const tage = tageIm(ym);

      // 1. Wochentage [] vs Vollzeit (null) vs String-["0","1"] vs numerisch [0,1] — keine Cache-Kollision!
      const refSoll = (m, p, monat) => {
        let werktage = 0, sonst = 0;
        for (const d of tageIm(monat)) {
          const t = sollTag(m, p, d);
          if (t.grundlage === "werktage") { if (t.arbeitstag && !t.feiertag) werktage++; } else sonst += t.stunden;
        }
        return Math.round((p.wochenstunden / 5 * werktage + sonst) * 100) / 100;
      };
      const mTz = baueEdgeMandant();
      const ymTz = "2026-05"; // Mai 2026: Feiertage (01.05., 14.05., 25.05.) trennen Vollzeit-Folge vs. Werktage-Fallback eindeutig.
      const pVoll = { id: "tzV", eintritt: "2020-01-01", wochenstunden: 38.5, imSchichtdienst: true, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] };
      const pLeer = { id: "tzL", eintritt: "2020-01-01", wochenstunden: 38.5, imSchichtdienst: true, teilzeit: { aktiv: true, modus: "wochentage", wochentage: [] }, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] };
      const pNum = { id: "tzN", eintritt: "2020-01-01", wochenstunden: 38.5, imSchichtdienst: true, teilzeit: { aktiv: true, modus: "wochentage", wochentage: [0, 1] }, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] };
      const pStr = { id: "tzS", eintritt: "2020-01-01", wochenstunden: 38.5, imSchichtdienst: true, teilzeit: { aktiv: true, modus: "wochentage", wochentage: ["0", "1"] }, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] };
      // Zuerst Vollzeit, dann leer, dann Num, dann Str — und umgekehrt mit frischem Mandanten.
      const sVoll = sollStunden(mTz, pVoll, ymTz);
      const sLeer = sollStunden(mTz, pLeer, ymTz);
      const sNum = sollStunden(mTz, pNum, ymTz);
      const sStr = sollStunden(mTz, pStr, ymTz);
      expect(sVoll).toBe(refSoll(mTz, pVoll, ymTz));
      expect(sLeer).toBe(refSoll(mTz, pLeer, ymTz));
      expect(sNum).toBe(refSoll(mTz, pNum, ymTz));
      expect(sStr).toBe(refSoll(mTz, pStr, ymTz));
      expect(sVoll).toBeGreaterThan(0);
      expect(sLeer).not.toBe(sVoll);
      expect(sStr).toBe(sLeer);
      expect(sNum).not.toBe(sStr);
      // Rückreihenfolge muss exakt dieselben Werte liefern.
      const mTzRev = { ...mTz };
      expect(sollStunden(mTzRev, pStr, ymTz)).toBe(sStr);
      expect(sollStunden(mTzRev, pNum, ymTz)).toBe(sNum);
      expect(sollStunden(mTzRev, pLeer, ymTz)).toBe(sLeer);
      expect(sollStunden(mTzRev, pVoll, ymTz)).toBe(sVoll);

      // 2. m.abwesenheiten.length > 5000 (Fallback-Zweig in besetzungFuellen).
      const mAbw = baueEdgeMandant();
      const vieleAbw = [];
      for (let i = 0; i < 5050; i++) {
        vieleAbw.push({ personId: i === 5040 ? "p0" : `x${i}`, art: "urlaub", von: "2026-10-12", bis: "2026-10-14" });
      }
      mAbw.abwesenheiten = vieleAbw;
      expect(mAbw.abwesenheiten.length).toBeGreaterThan(5000);
      expect(besetzung({ ...mAbw }, "2026-10-13")).toEqual(refBesetzung({ ...mAbw }, "2026-10-13"));
      expect(besetzung({ ...mAbw }, "2026-10-13").F.personen.some((p) => p.id === "p0")).toBe(false);

      // 3. m.abweichungen > 20000 Schlüssel: 1. Aufruf (Fallback) UND 2. Aufruf (indiziert).
      const mVieleAb = baueEdgeMandant();
      const abGross = {};
      for (let i = 0; i < 20050; i++) abGross[`ghost${i}|2026-11-01`] = "F";
      abGross["p0|2026-10-10"] = "N";
      abGross["p1|2026-10-11"] = "S";
      mVieleAb.abweichungen = abGross;
      const mVieleAbFast = { ...mVieleAb };
      const mVieleAbRef = { ...mVieleAb };
      expect(besetzung(mVieleAbFast, "2026-10-10")).toEqual(refBesetzung(mVieleAbRef, "2026-10-10"));
      expect(besetzung(mVieleAbFast, "2026-10-11")).toEqual(refBesetzung(mVieleAbRef, "2026-10-11"));
      expect(besetzung(mVieleAbFast, "2026-10-10").N.personen.some((p) => p.id === "p0")).toBe(true);
      expect(besetzung(mVieleAbFast, "2026-10-11").S.personen.some((p) => p.id === "p1")).toBe(true);

      // 4. Non-plain prototype auf abweichungen in besetzung & teamAuslastung.
      const protoAb = { "p0|2026-10-10": "N" };
      const abInherited = Object.create(protoAb);
      abInherited["p1|2026-10-10"] = "S";
      const mProto = { ...baueEdgeMandant(), abweichungen: abInherited };
      expect(besetzung({ ...mProto }, "2026-10-10")).toEqual(refBesetzung({ ...mProto }, "2026-10-10"));
      expect(teamAuslastung({ ...mProto }, ym, tage[0], ALLE_STANDORTE)).toEqual(refTeamAuslastung({ ...mProto }, ym, ALLE_STANDORTE));

      // 5. teamAuslastung mit ungeplant & zweiterAbschnitt unter sichtIstDaten (sichtbar vs. zeitraum-begrenzt).
      const mSichtUz = baueEdgeMandant();
      const mSichtNurSichtbar = {
        ...mSichtUz,
        personen: [mSichtUz.personen[0], mSichtUz.personen[1], mSichtUz.personen[2], mSichtUz.personen[3]],
        sichtIstDaten: {
          umfang: "personen",
          personen: Object.freeze(["p0", "p1", "p2", "p3", "p4", "p5", "p6", "p7"]),
        },
      };
      expect(teamAuslastung({ ...mSichtNurSichtbar }, ym, tage[0], ALLE_STANDORTE))
        .toEqual(refTeamAuslastung({ ...mSichtNurSichtbar }, ym, ALLE_STANDORTE));
      const mSichtTeil = {
        ...mSichtNurSichtbar,
        sichtIstDaten: {
          ...mSichtNurSichtbar.sichtIstDaten,
          zeitraeume: { p0: [{ von: "2026-10-01", bis: "2026-10-20" }] },
        },
      };
      expect(teamAuslastung({ ...mSichtTeil }, ym, tage[0], ALLE_STANDORTE))
        .toEqual(refTeamAuslastung({ ...mSichtTeil }, ym, ALLE_STANDORTE));
      expect(teamAuslastung({ ...mSichtTeil }, ym, tage[0], ALLE_STANDORTE).nichtVerfuegbar).toBe(true);

      // 6. Ungebundenes / fremdes istOpt darf NICHT in istStunden leaken (fail-closed Fallback).
      const mOptA = baueEdgeMandant();
      const mOptB = { ...mOptA, erfassung: { ...mOptA.erfassung, "p0|2026-10-01": { start: "06:00", ende: "18:00", pause: 30, bestaetigt: true } } };
      const mOptRef = { ...mOptB };
      const fakeAbwMap = new Map([["p0", new Array(31).fill("N")]]);
      const fakeErfMap = new Map([["p0", new Array(31).fill({ start: "06:00", ende: "07:00", pause: 0, bestaetigt: true })]]);
      const expectedP0 = refIstStundenOhneFast(mOptRef, mOptRef.personen[0], ym).gesamt;
      const expectedP0Nov = refIstStundenOhneFast(mOptRef, mOptRef.personen[0], "2026-11").gesamt;
      // 6a. ohne Bindungsfelder
      expect(istStunden({ ...mOptB }, mOptB.personen[0], ym, {
        zm: { von: "2026-10-01", bis: "2026-10-31" },
        abwMonatByPerson: fakeAbwMap,
        erfMonatByPerson: fakeErfMap,
      }).gesamt).toBe(expectedP0);
      // 6b. Bindung auf anderes Mandanten-Objekt (_m !== m)
      expect(istStunden({ ...mOptB }, mOptB.personen[0], ym, {
        _m: mOptA, _ym: ym, _abwRef: mOptB.abweichungen, _erfRef: mOptB.erfassung,
        zm: { von: "2026-10-01", bis: "2026-10-31" },
        abwMonatByPerson: fakeAbwMap,
        erfMonatByPerson: fakeErfMap,
      }).gesamt).toBe(expectedP0);
      // 6c. Bindung auf anderen Monat (_ym !== ym)
      expect(istStunden({ ...mOptB }, mOptB.personen[0], "2026-11", {
        _m: mOptB, _ym: ym, _abwRef: mOptB.abweichungen, _erfRef: mOptB.erfassung,
        zm: { von: "2026-10-01", bis: "2026-10-31" },
        abwMonatByPerson: fakeAbwMap,
        erfMonatByPerson: fakeErfMap,
      }).gesamt).toBe(expectedP0Nov);
      // 6d. Bindung auf alte erfassung-/abweichungen-Referenz
      const mOptC = { ...mOptB };
      expect(istStunden(mOptC, mOptC.personen[0], ym, {
        _m: mOptC, _ym: ym, _abwRef: {}, _erfRef: mOptC.erfassung,
        abwMonatByPerson: fakeAbwMap,
        erfMonatByPerson: fakeErfMap,
      }).gesamt).toBe(expectedP0);
      const mOptD = { ...mOptB };
      expect(istStunden(mOptD, mOptD.personen[0], ym, {
        _m: mOptD, _ym: ym, _abwRef: mOptD.abweichungen, _erfRef: mOptA.erfassung,
        abwMonatByPerson: fakeAbwMap,
        erfMonatByPerson: fakeErfMap,
      }).gesamt).toBe(expectedP0);
      // 6e. Giftiges zm unter sichtIstDaten (würde Sichtschutz umgehen, wenn ungebunden genutzt)
      const mSichtPoison = {
        ...mOptB,
        sichtIstDaten: {
          umfang: "personen",
          personen: Object.freeze(["p0", "p1", "p2", "p3", "p4", "p5", "p6", "p7"]),
          zeitraeume: { p0: [{ von: "2026-10-01", bis: "2026-10-15" }] },
        },
      };
      expect(istStunden(mSichtPoison, mSichtPoison.personen[0], ym, {
        _m: mOptA, _ym: ym, _abwRef: mSichtPoison.abweichungen, _erfRef: mSichtPoison.erfassung,
        zm: { von: "2026-10-01", bis: "2026-10-15" },
      }).nichtVerfuegbar).toBe(true);
    });
  });

  it("W18B-B3: planeVorschlagPartitioniert streamt Teilergebnisse exakt (inkl. Kapazität, Mehrarbeit, Einheiten, Tageswunsch, Fail-Closed-Rang)", () => {
    const gruppen = 4;
    const einheiten = Array.from({ length: gruppen }, (_, g) => ({ id: `e${g + 1}`, name: `E${g + 1}`, bedarf: { F: { mo_do: 1, fr: 1, sa: 1, so: 1 } } }));
    const personen = Array.from({ length: 120 }, (_, i) => {
      const eid = `e${(i % gruppen) + 1}`;
      return { id: `p${i}`, vorname: `V${i}`, nachname: `N${i}`, bereich: eid, zugehoerigkeit: [{ ab: "2024-01-01", einheitId: eid }], eintritt: "2024-01-01", wochenstunden: 40, imSchichtdienst: true, rolle: "mitarbeiter" };
    });
    const m = {
      id: "w19b-part",
      name: "Part",
      bundesland: "NW",
      anker: "2026-01-05",
      zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
      einheiten,
      personen,
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 4, fr: 4, sa: 4, so: 4 } }],
      qualifikationen: [],
      abwesenheiten: [],
      abweichungen: { "p0|2026-10-01": "F" },
      freigaben: {},
      vorgaben: [],
      wuensche: [],
      einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 },
    };
    const tage = tageIm("2026-10");
    const part = einheitenPartitionPruefen(m, "2026-10", tage, { einheitenPartition: true }, m.dienstarten, 1000);
    expect(part).not.toBeNull();
    let idx = 0;
    const res = planeVorschlagPartitioniert(m, "2026-10", {}, part, m.dienstarten, 7, 1000, null, (mTeil) => {
      const i = idx++;
      return {
        status: "ok",
        gesetzt: [{ personId: mTeil.personen[0].id, datum: `2026-10-0${i + 2}`, dienstId: "F" }],
        offen: [{ datum: "2026-10-02", dienstId: "F", fehlt: i === 0 ? 1 : 0, qualFehlt: i === 1, quoteFehlt: i === 2, grund: i === 1 ? "aufwand" : "regel" }],
        abweichungen: { ...mTeil.abweichungen },
        rang: { gesetz: i, besetzung: i, quote: i, muss: 1, soll: 2, verteilung: 3, wunsch: 4, stabilitaet: 1 },
        nichtBewertet: i === 2 ? ["wunsch"] : [],
        kapazitaet: { fehltVorher: 10, bisSoll: 5, hoechstens: 2 },
        mehrarbeit: { dienste: "alle", quelle: "test", kontoGrenze: 10, kontoGekuerzt: 1, kontoArt: "monat", kontoWarnschwelle: 8, kontoUeberWarnung: i },
        gewichte: { w: 1 },
        tageswunsch: { bewertet: i !== 3, vollstaendig: true, summe: i, gesamt: { erfuellt: 1, nichtErfuellt: i, nichtBewertbar: 0 } },
        vorgabenNichtImPlan: [{ vorgabeId: `v${i % 2}`, grund: "test" }],
        aufwand: { grenze: 1000, verbraucht: 10 + i, ausgeschoepft: i === 2, planbefund: { grenze: 500, verbraucht: 5, ausgeschoepft: false } },
        verbessert: 2,
        getauscht: 1,
        tauschAbbruch: i === 3,
        angeheftet: 1,
        ursachenUnvollstaendig: 1,
      };
    });
    expect(res.status).toBe("ok");
    expect(res.gesetzt).toHaveLength(4);
    expect(res.offen).toEqual([{ datum: "2026-10-02", dienstId: "F", fehlt: 1, qualFehlt: true, quoteFehlt: true, grund: "aufwand" }]);
    expect(res.rang).toEqual({ gesetz: 6, besetzung: 2, quote: 6, muss: 4, soll: 8, verteilung: 12, wunsch: 16, stabilitaet: 4 });
    expect(res.nichtBewertet).toEqual(["wunsch"]);
    expect(res.kapazitaet).toEqual({ fehltVorher: 40, bisSoll: 20, hoechstens: 8 });
    expect(res.mehrarbeit).toEqual({ dienste: "alle", quelle: "test", kontoGrenze: 10, kontoGekuerzt: 4, kontoArt: "monat", kontoWarnschwelle: 8, kontoUeberWarnung: 6 });
    expect(res.einheiten.nachher).toEqual({
      fehlt: 1,
      ueber: 0,
      quoteFehlt: 1,
      springerOhneZuordnung: 0,
      netto: 1,
      einheiten: [
        { einheitId: "e1", fehlt: 1, ueber: 0, quoteFehlt: 0 },
        { einheitId: "e2", fehlt: 0, ueber: 0, quoteFehlt: 0 },
        { einheitId: "e3", fehlt: 0, ueber: 0, quoteFehlt: 1 },
        { einheitId: "e4", fehlt: 0, ueber: 0, quoteFehlt: 0 },
      ],
    });
    expect(res.tageswunsch).toEqual({ bewertet: false, vollstaendig: true, summe: 6, gesamt: { erfuellt: 4, nichtErfuellt: 6, nichtBewertbar: 0 } });
    expect(res.vorgabenNichtImPlan).toEqual([{ vorgabeId: "v0", grund: "test" }, { vorgabeId: "v1", grund: "test" }]);
    expect(res.aufwand).toEqual({ grenze: 4000, jeEinheit: 1000, verbraucht: 46, ausgeschoepft: true, planbefund: { grenze: 2000, verbraucht: 20, ausgeschoepft: false } });
    expect(res.tauschAbbruch).toBe("rechenaufwand");
    expect(res.verbessert).toBe(8);
    expect(res.getauscht).toBe(4);
    expect(res.angeheftet).toBe(4);
    expect(res.ursachenUnvollstaendig).toBe(4);
    expect(res.abweichungen["p0|2026-10-01"]).toBe("F");

    // Präzedenz: ungültiger Rang in Teil 0 wird von späterem status !== "ok" in Teil 2 überstimmt (wie vorher).
    let idx2 = 0;
    const prec = planeVorschlagPartitioniert(m, "2026-10", {}, part, m.dienstarten, 7, 1000, null, () => {
      const i = idx2++;
      if (i === 0) return { status: "ok", gesetzt: [], offen: [], rang: { gesetz: NaN, muss: 0 }, aufwand: { verbraucht: 5, planbefund: { grenze: 1, verbraucht: 1 } } };
      if (i === 2) return { status: "abgebrochen", grund: "abbruch", aufwand: { verbraucht: 7, planbefund: { grenze: 1, verbraucht: 1 } } };
      return { status: "ok", gesetzt: [], offen: [], rang: { gesetz: 0, muss: 0 }, aufwand: { verbraucht: 3, planbefund: { grenze: 1, verbraucht: 1 } } };
    });
    expect(prec.status).toBe("abgebrochen");
    expect(prec.partition.abgebrochenBei).toBe(2);
    expect(prec.aufwand.verbraucht).toBe(15);
  });
});
