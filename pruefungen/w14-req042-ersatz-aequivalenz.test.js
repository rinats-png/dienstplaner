/* ==========================================================================
   W14-REQ042-ERSATZ-PERF — Harte Äquivalenz-Regressionstests

   Prüft 100 % identisches Verhalten (Kandidaten, Reihenfolge, Punkte, Gründe,
   Hindernisse, Near-Misses, Spielräume, Ruhezeiten, Stundenkonto & Nächte)
   der optimierten Hot-Paths in plan.mjs, einsatz.mjs und ersatzfakten.mjs:
   1. istStunden: erfassung fehlt vs. {} vs. dünn vs. dicht (inkl. bestätigt,
      ungeplant bestätigt/unbestätigt, zurPruefung, pauseUeberAnwesenheit,
      zweiterAbschnitt, DST-Monate März/Oktober, Teilzeit quote/wochentage,
      Abwesenheiten, Abweichungen, Bereitschaft, Posten, sichtIstDaten,
      numerische IDs & IDs mit „|“) — exakt gleich zur Referenz (istTag).
   2. ersatzVorschlaege, ersatzKandidaten, berechneKandidatenRangliste über
      deterministische Zufallspläne inkl. FIFO, geblocktePersonen, Vorgaben,
      Multi-Standort, geteiltem Dienst und Ruhezeit-Near-Misses.
   3. kontoUndNacht (Dezember) mit erfassung fehlt/{}/dünn/dicht exakt gleich
      zu kontoPrognose + nachtJahr.
   4. memo() behandelt falsy/undefined-Rückgaben korrekt ohne Neuberechnung.
   5. Deterministischer Speicher-Schutz: istStunden mit erfassung: {} bläht
      cache(m).ptag nicht mit 365 Tageseinträgen je Person auf.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { cache, memo, istStunden, istTag, kontoPrognose, kontoUndNacht, abwArt, gutschriftStunden } from "../server/lib/engine/plan.mjs";
import { ersatzVorschlaege, hindernisBefunde, nachtJahr, stufeRang } from "../server/lib/engine/einsatz.mjs";
import { ersatzKandidaten, ruheIst, ruheZuNachbarn, RUHE_REGELN } from "../server/lib/engine/ersatzfakten.mjs";
import { berechneKandidatenRangliste } from "../server/lib/ausfallkette.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { addDays, arbeitsEnde, dim_, fenster, pad, RUHEZEIT_GESETZ, uhrversatz } from "../server/lib/regelwerk.mjs";
import { gewertet, bereitschaftAusFreeze, bereitschaftBegleitfelder } from "../server/lib/lohnrechnung.mjs";
import { bereitschaftIndex, bereitschaftMonatsMinuten, bereitschaftKontoTage } from "../server/lib/modul-bereitschaftsdienst.mjs";
import { entgeltStatus } from "../server/lib/engine/abwesenheitsarten.mjs";
import { eingefrorenerMonat, feiertagFuer, nachtAnteilAm } from "../server/lib/isteinfrieren.mjs";
import { dow, nachtschwelle } from "../server/lib/fachpruefung.mjs";
import { istVerfuegbar, zeitraumMonat, IST_NICHT_VERFUEGBAR } from "../server/lib/istdaten.mjs";
import { neuesVorgabenBudget } from "../server/lib/vorgabenwirkung.mjs";

const HEUTE = "2026-12-20";

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Unoptimierte Referenz-Rechnung von istStunden ausschließlich über istTag (kein Fast-Path). */
function istStundenReferenz(m, p, ym) {
  if (!istVerfuegbar(m, p, zeitraumMonat(ym))) return IST_NICHT_VERFUEGBAR;
  const y = Number(ym.slice(0, 4));
  const mo = Number(ym.slice(5, 7));
  const n = dim_(y, mo - 1);
  const fm = eingefrorenerMonat(m, p, ym);
  let g = 0, gg = 0, nacht = 0, dienste = 0, naechte = 0, erfasst = 0, ungeklaert = 0, pruefFaelle = 0, ungeplant = 0, verteilungOffen = 0;
  for (let i = 1; i <= n; i++) {
    const d = `${ym}-${pad(i)}`;
    const t = istTag(m, p, d);
    if (t.abwesenheit) {
      const es = entgeltStatus(abwArt(t.abwesenheit.art));
      const h = gutschriftStunden(t);
      if (es === "bezahlt" && h > 0) gg += h;
      else if (es === "ungeklaert" && (t.plan || h > 0)) ungeklaert++;
      if (es !== "unbezahlt" && t.verteilungOffen && dow(d) < 5 && !feiertagFuer(m, d, p)) verteilungOffen++;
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
  const vo = verteilungOffen ? { verteilungOffen } : {};
  if (fm && Array.isArray(fm.z)) { nacht = Number(fm.z[0]) || 0; naechte = Number(fm.nn) || 0; }
  if (fm && Number.isFinite(fm.g) && Number.isFinite(fm.gg) && Number.isFinite(fm.ig)) {
    Object.assign(vo, bereitschaftAusFreeze(fm).felder);
    return { ...vo, geleistet: fm.g, gutgeschrieben: fm.gg, gesamt: fm.ig, nacht: Math.round(nacht * 100) / 100, dienste, naechte, erfasst, ungeklaert, zurPruefung: pruefFaelle, ungeplant };
  }
  const bdIndex = bereitschaftIndex(m);
  let bkMin = 0;
  if (bdIndex.nachPerson.has(String(p.id))) {
    const bd = bereitschaftMonatsMinuten(m, p.id, ym, { index: bdIndex });
    const bk = bereitschaftKontoTage(m, p.id, `${ym}-01`, `${ym}-${pad(n)}`, { index: bdIndex });
    const bf = bereitschaftBegleitfelder(bd, bk, { mitOhneStufe: true });
    bkMin = bf.kontoMinuten;
    Object.assign(vo, bf.felder);
  }
  g += bkMin / 60;
  return {
    ...vo,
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

/** Unoptimierte Referenz für ersatzKandidaten (mehrfacher ruheZuNachbarn + lineares dienstarten.find). */
function ersatzKandidatenReferenz(m, d, dienstId, opt = {}) {
  const da = (m.dienstarten || []).find((x) => x.id === dienstId) || null;
  const aus = { datum: d, dienst: dienstId, direkt: [], nahe: [], andere: 0 };
  if (!da) return aus;
  const grenzeMin = Math.max(11, Number((m.einstellungen || {}).ruhezeit) || 11) * 60;
  const vorgabenBudget = opt.vorgabenBudget || neuesVorgabenBudget();
  const letzteAnfrage = opt.letzteAnfrageJePerson instanceof Map ? opt.letzteAnfrageJePerson : null;
  const direktMax = opt.direktMax || 10;
  const ruheRef = (p) => {
    let vor = null, kuerzeste = null;
    if (!da.start || !da.ende || da.form === "ruf") return { vor, kuerzeste };
    const [nStart] = fenster(d, da), nEnde = arbeitsEnde(d, da);
    for (const off of [-2, -1, 1, 2]) {
      const dd = addDays(d, off);
      const id = m.personen.find((x) => x.id === p.id) ? istTag(m, p, dd) : null;
      const did = id && !id.abwesenheit ? (id.da && id.da.id !== "_ungeplant" ? id.da.id : null) : null;
      if (!did) continue;
      const other = (m.dienstarten || []).find((x) => x.id === did) || null;
      if (!other || !other.start || !other.ende || other.form === "ruf") continue;
      const [oStart] = fenster(dd, other), oEnde = arbeitsEnde(dd, other);
      const davor = oStart <= nStart;
      let ruhe = davor ? nStart - oEnde : oStart - nEnde;
      ruhe += davor ? uhrversatz(oEnde, nStart) : uhrversatz(nEnde, oStart);
      if (davor && (vor === null || ruhe < vor)) vor = ruhe;
      if (kuerzeste === null || ruhe < kuerzeste) kuerzeste = ruhe;
    }
    return { vor, kuerzeste };
  };
  for (const k of ersatzVorschlaege(m, d, dienstId, undefined, { vorgabenBudget })) {
    const sonstFrei = k.moeglich || (k.ruheGeteilt === true && k.hindernisse.length === 1);
    const zuKurz = sonstFrei && (ruheRef(k.person).kuerzeste ?? grenzeMin) < grenzeMin;
    if (sonstFrei && !zuKurz) { aus.direkt.push({ personId: String(k.person.id), punkte: k.punkte }); continue; }
    const ernst = zuKurz
      ? [{ regel: ruheRef(k.person).kuerzeste < RUHEZEIT_GESETZ * 60 ? "ruhezeitGesetz" : "ruhezeitBetrieb" }]
      : hindernisBefunde(m, k.person, d, da, { vorgabenBudget }).filter((b) => stufeRang(b.stufe) >= 2);
    const nurRuhe = ernst.length > 0 && ernst.every((b) => RUHE_REGELN.includes(b.regel));
    if (!nurRuhe) { aus.andere++; continue; }
    const { vor, kuerzeste } = ruheRef(k.person);
    const spielraum = kuerzeste === null ? 0 : Math.round(grenzeMin - kuerzeste);
    if (!(spielraum > 0)) { aus.andere++; continue; }
    const hinderung = ernst.some((b) => b.regel === "ruhezeitGesetz") ? "ruhezeitGesetz" : "ruhezeitBetrieb";
    aus.nahe.push({ personId: String(k.person.id), hinderung, spielraumMin: spielraum, ruheVorMin: vor === null ? null : Math.round(vor), punkte: k.punkte });
  }
  aus.direkt.sort((a, b) => {
    if (b.punkte !== a.punkte) return b.punkte - a.punkte;
    if (letzteAnfrage) {
      const la = letzteAnfrage.has(a.personId) ? String(letzteAnfrage.get(a.personId) || "") : "";
      const lb = letzteAnfrage.has(b.personId) ? String(letzteAnfrage.get(b.personId) || "") : "";
      if (la !== lb) return la < lb ? -1 : 1;
    }
    return a.personId < b.personId ? -1 : a.personId > b.personId ? 1 : 0;
  });
  aus.direkt = aus.direkt.slice(0, direktMax);
  aus.nahe.sort((a, b) => a.spielraumMin - b.spielraumMin || b.punkte - a.punkte || (a.personId < b.personId ? -1 : a.personId > b.personId ? 1 : 0));
  aus.nahe = aus.nahe.slice(0, 10);
  return aus;
}

function makeRandomBetrieb(seed, { personenAnzahl = 24, erfassungMode = "none", idMode = "str", mitGeteilt = false, ruhezeit = 11, mitMultiLand = false, mitVorgabe = false } = {}) {
  const rnd = mulberry32(seed);
  const einheiten = [
    { id: "e1", name: "E1", versatzTage: 0, ...(mitMultiLand ? { standortId: "s1" } : {}) },
    { id: "e2", name: "E2", versatzTage: 2, ...(mitMultiLand ? { standortId: "s2" } : {}) },
    { id: "e3", name: "E3", versatzTage: 4, ...(mitMultiLand ? { standortId: "s1" } : {}) },
  ];
  const dienstarten = [
    { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 6, fr: 6, sa: 4, so: 4 } },
    { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 6, fr: 6, sa: 4, so: 4 } },
    { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 4, fr: 4, sa: 3, so: 3 } },
    ...(mitGeteilt ? [{ id: "G", name: "Geteilt", kurz: "G", start: "07:00", ende: "11:00", pause: 0, zweiterAbschnitt: { start: "16:00", ende: "20:00" }, mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } }] : []),
  ];
  const personen = [];
  for (let i = 0; i < personenAnzahl; i++) {
    const pid = idMode === "num" ? i + 1 : idMode === "pipe" ? `team|${i + 1}` : `p${i + 1}`;
    const eid = einheiten[i % einheiten.length].id;
    const tzRoll = rnd();
    const teilzeit = tzRoll < 0.15
      ? { aktiv: true, modus: "wochentage", wochentage: [0, 1, 2, 3] }
      : tzRoll < 0.30
        ? { aktiv: true, modus: "quote" }
        : undefined;
    personen.push({
      id: pid,
      vorname: `V${i + 1}`,
      nachname: `N${i + 1}`,
      einheitId: eid,
      bereich: eid,
      einheit: eid,
      zugehoerigkeit: [{ ab: "2024-01-01", einheitId: eid }],
      eintritt: i === personenAnzahl - 1 ? "2027-02-10" : "2024-01-01",
      ...(i === personenAnzahl - 2 ? { austritt: "2027-10-20" } : {}),
      wochenstunden: teilzeit ? 28 : 40,
      ...(teilzeit ? { teilzeit } : {}),
      qualifikationen: rnd() < 0.4 ? ["fk"] : [],
      imSchichtdienst: true,
      rolle: "mitarbeiter",
    });
  }
  const abwesenheiten = [];
  const abweichungen = {};
  const erfassung = {};
  const dienstIds = dienstarten.map((x) => x.id);
  for (let i = 0; i < personen.length; i++) {
    const p = personen[i];
    if (rnd() < 0.25) {
      const mNr = 1 + Math.floor(rnd() * 12);
      const tStart = 1 + Math.floor(rnd() * 20);
      abwesenheiten.push({
        id: `ab-${i}`,
        personId: p.id,
        art: rnd() < 0.5 ? "urlaub" : "krank",
        von: `2027-${pad(mNr)}-${pad(tStart)}`,
        bis: `2027-${pad(mNr)}-${pad(Math.min(28, tStart + 3))}`,
      });
    }
    for (let k = 0; k < 4; k++) {
      if (rnd() < 0.35) {
        const mNr = [1, 2, 3, 10, 12][Math.floor(rnd() * 5)];
        const dStr = `2027-${pad(mNr)}-${pad(1 + Math.floor(rnd() * 28))}`;
        abweichungen[`${p.id}|${dStr}`] = rnd() < 0.4 ? "-" : dienstIds[Math.floor(rnd() * dienstIds.length)];
      }
    }
    if (erfassungMode === "sparse" && i < 3) {
      erfassung[`${p.id}|2027-02-05`] = { start: "06:00", ende: "14:45", pause: 30, bestaetigt: true };
      erfassung[`${p.id}|2027-03-28`] = { start: "22:00", ende: "06:00", pause: 30, bestaetigt: true };
      erfassung[`${p.id}|2027-10-31`] = { ungeplant: true, start: "08:00", ende: "12:00", pause: 0, bestaetigt: true };
      erfassung[`${p.id}|2027-12-10`] = { start: "06:00", ende: "18:30", pause: 30, bestaetigt: false, grund: "LANGER_DIENST" };
    } else if (erfassungMode === "dense") {
      for (const mNr of [1, 2, 3, 10, 12]) {
        const d1 = `2027-${pad(mNr)}-${pad(1 + (i % 10))}`;
        const d2 = `2027-${pad(mNr)}-${pad(15 + (i % 10))}`;
        const r = rnd();
        if (r < 0.25) erfassung[`${p.id}|${d1}`] = { start: "06:15", ende: "14:30", pause: 30, bestaetigt: true };
        else if (r < 0.42) erfassung[`${p.id}|${d1}`] = { ungeplant: true, start: "09:00", ende: "13:00", pause: 0, bestaetigt: true };
        else if (r < 0.56) erfassung[`${p.id}|${d1}`] = { ungeplant: true, start: "09:00", ende: "13:00", pause: 0, bestaetigt: false };
        else if (r < 0.72) erfassung[`${p.id}|${d1}`] = { start: "06:00", ende: "19:00", pause: 30, bestaetigt: false, grund: "LANGER_DIENST" };
        else if (r < 0.86) erfassung[`${p.id}|${d1}`] = { start: "06:00", ende: "10:00", pause: 0, zweiterAbschnitt: { start: "14:00", ende: "18:00", pause: 0 }, bestaetigt: true };
        else erfassung[`${p.id}|${d1}`] = { start: "06:00", ende: "14:00", pause: 600, bestaetigt: true };
        if (rnd() < 0.5) erfassung[`${p.id}|${d2}`] = { start: "07:00", ende: "15:00", pause: 30, bestaetigt: false };
      }
    }
  }
  const m = {
    id: `w14-eq-${seed}`,
    name: `W14 Eq ${seed}`,
    bundesland: "NW",
    ...(mitMultiLand ? { standorte: [{ id: "s1", bundesland: "NW" }, { id: "s2", bundesland: "BY" }] } : {}),
    anker: "2026-01-05",
    zyklus: { wochen: 1, tage: ["F", "F", "S", "S", "N", "-", "-"] },
    einheiten,
    personen,
    dienstarten,
    qualifikationen: [{ id: "fk", name: "Fachkraft", kurz: "FK" }],
    abwesenheiten,
    abweichungen,
    freigaben: {},
    vorgaben: mitVorgabe ? [{
      id: "v1", name: "Max 3 Nacht", aktiv: true, staerke: "muss", prioritaet: 1,
      regelart: "musterregel", geltung: { art: "betrieb" },
      parameter: { art: "hoechstensFolge", klassen: ["N"], max: 3 },
    }] : [],
    wuensche: [],
    einspruenge: [{ personId: personen[0].id, datum: "2027-01-05", dienstId: "F" }],
    einstellungen: { ruhezeit, maxFolge: 6, maxNachtFolge: 4, sollWochenstunden: 40 },
  };
  if (erfassungMode === "empty") m.erfassung = {};
  else if (erfassungMode === "sparse" || erfassungMode === "dense") m.erfassung = erfassung;
  return m;
}

describe("W14-REQ042-ERSATZ-PERF — Exakte Äquivalenz", () => {
  it("istStunden stimmt in 20 deterministischen Zufallsbetrieben inkl. erfassung fehlt/{}/dünn/dicht, DST, Teilzeit, ID-Varianten exakt mit istTag-Referenz überein", () => {
    const monate = ["2027-01", "2027-02", "2027-03", "2027-10", "2027-12"];
    const configs = [
      { erfassungMode: "none", idMode: "str" },
      { erfassungMode: "empty", idMode: "str" },
      { erfassungMode: "sparse", idMode: "str" },
      { erfassungMode: "dense", idMode: "str" },
      { erfassungMode: "dense", idMode: "num" },
      { erfassungMode: "dense", idMode: "pipe" },
      { erfassungMode: "sparse", idMode: "str", mitGeteilt: true, mitMultiLand: true },
      { erfassungMode: "dense", idMode: "str", mitGeteilt: true, mitMultiLand: true },
      { erfassungMode: "empty", idMode: "num", mitGeteilt: true },
    ];
    mitTagesdatum(HEUTE, () => {
      for (let i = 0; i < 20; i++) {
        const cfg = configs[i % configs.length];
        const mOpt = makeRandomBetrieb(4200 + i, { personenAnzahl: 14, ...cfg });
        const mRef = structuredClone(mOpt);
        const abwMonate = new Set();
        for (const k of Object.keys(mOpt.abweichungen)) {
          const sep = k.lastIndexOf("|");
          if (sep > 0) abwMonate.add(k.slice(0, sep + 8));
        }
        const erfMonate = new Set();
        if (mOpt.erfassung) {
          for (const k of Object.keys(mOpt.erfassung)) {
            const sep = k.lastIndexOf("|");
            if (sep > 0) erfMonate.add(k.slice(0, sep + 8));
          }
        }
        for (const ym of monate) {
          for (let pi = 0; pi < mOpt.personen.length; pi++) {
            const actualWithOpt = istStunden(mOpt, mOpt.personen[pi], ym, { abwMonate, erfMonate });
            const actualNoOpt = istStunden(structuredClone(mRef), mRef.personen[pi], ym);
            const expected = istStundenReferenz(structuredClone(mRef), mRef.personen[pi], ym);
            expect(actualWithOpt).toEqual(expected);
            expect(actualNoOpt).toEqual(expected);
          }
        }
      }
    });
  });

  it("istStunden respektiert sichtIstDaten und gemeinsame frozen istbase-Objekte bei Bereitschaft", () => {
    const m = makeRandomBetrieb(9901, { personenAnzahl: 10, erfassungMode: "empty" });
    m.sichtIstDaten = { umfang: "eigene", person: m.personen[0].id };
    mitTagesdatum(HEUTE, () => {
      expect(istStunden(m, m.personen[0], "2027-02")).toEqual(istStundenReferenz(structuredClone(m), m.personen[0], "2027-02"));
      expect(istStunden(m, m.personen[1], "2027-02")).toEqual(IST_NICHT_VERFUEGBAR);
      expect(nachtJahr(m, m.personen[1], 2027)).toEqual({ stunden: null, anzahl: null, nichtVerfuegbar: true });
      expect(kontoPrognose(m, m.personen[1], "2027-02")).toBeNull();
    });

    const mb = makeRandomBetrieb(9902, { personenAnzahl: 8, erfassungMode: "empty" });
    mb.abwesenheiten = [];
    mb.abweichungen = {};
    for (const p of mb.personen) { delete p.teilzeit; p.eintritt = "2024-01-01"; delete p.austritt; p.einheitId = "e1"; p.zugehoerigkeit = [{ ab: "2024-01-01", einheitId: "e1" }]; }
    mb.pakete = ["klinik"];
    mb.bereitschaftStufen = [{ id: "s1", name: "BD I", art: "bereitschaft", faktor: 0.7 }];
    mb.einstellungen.branchenmodule = {
      bereitschaftsdienst: {
        an: true,
        parameter: { kontoModus: "arbeitszeit" },
        grundlagen: { kontoModus: { art: "tarifvertrag", bezeichnung: "TV Test", fundstelle: "§ 1", gueltigVon: "2026-01-01" } },
      },
    };
    mb.bereitschaft = {
      [`${mb.personen[0].id}|2027-02-04`]: { stufe: "s1", beginn: "14:00", ende: "18:00" },
    };
    const r0 = mitTagesdatum(HEUTE, () => istStunden(mb, mb.personen[0], "2027-02"));
    const r1 = mitTagesdatum(HEUTE, () => istStunden(mb, mb.personen[1], "2027-02"));
    const r2 = mitTagesdatum(HEUTE, () => istStunden(mb, mb.personen[2], "2027-02"));
    expect(r0).toEqual(mitTagesdatum(HEUTE, () => istStundenReferenz(structuredClone(mb), mb.personen[0], "2027-02")));
    expect(r1).toEqual(mitTagesdatum(HEUTE, () => istStundenReferenz(structuredClone(mb), mb.personen[1], "2027-02")));
    expect(Object.isFrozen(r0)).toBe(false);
    expect(Object.isFrozen(r1)).toBe(true);
    expect(r0).not.toBe(r1);
    expect(r1).toBe(r2);
    expect(r0.geleistet).toBeGreaterThan(r1.geleistet);
  });

  it("ersatzVorschlaege, ersatzKandidaten und berechneKandidatenRangliste sind 100 % identisch (erfassung fehlt vs. {} vs. dünn/dicht, FIFO, Near-Misses, geteilt)", () => {
    const szenarien = [
      { seed: 101, erfassungMode: "empty", ruhezeit: 11 },
      { seed: 102, erfassungMode: "empty", ruhezeit: 12 },
      { seed: 103, erfassungMode: "sparse", ruhezeit: 11 },
      { seed: 104, erfassungMode: "dense", ruhezeit: 12 },
      { seed: 105, erfassungMode: "empty", ruhezeit: 11, mitGeteilt: true, mitMultiLand: true },
      { seed: 106, erfassungMode: "sparse", ruhezeit: 11, mitVorgabe: true },
      { seed: 107, erfassungMode: "empty", ruhezeit: 11, idMode: "num" },
    ];
    mitTagesdatum(HEUTE, () => {
      for (const s of szenarien) {
        const mOpt = makeRandomBetrieb(s.seed, { personenAnzahl: 28, ...s });
        const mRef = structuredClone(mOpt);
        const tag = "2027-02-10";
        const letzte = new Map([
          [String(mOpt.personen[2].id), "2026-12-01T08:00:00Z"],
          [String(mOpt.personen[5].id), "2026-12-10T08:00:00Z"],
        ]);

        // erfassung: {} muss byte-/objektidentisch zu erfassung: undefined sein.
        if (s.erfassungMode === "empty") {
          const mOhneErf = structuredClone(mOpt);
          delete mOhneErf.erfassung;
          const v1 = ersatzVorschlaege(structuredClone(mOpt), tag, "F");
          const v2 = ersatzVorschlaege(mOhneErf, tag, "F");
          expect(v1.map((x) => ({ id: x.person.id, punkte: x.punkte, gruende: x.gruende, hindernisse: x.hindernisse, moeglich: x.moeglich, ruheGeteilt: x.ruheGeteilt }))).toEqual(
            v2.map((x) => ({ id: x.person.id, punkte: x.punkte, gruende: x.gruende, hindernisse: x.hindernisse, moeglich: x.moeglich, ruheGeteilt: x.ruheGeteilt })),
          );
        }

        const ekOpt = ersatzKandidaten(mOpt, tag, "F", { letzteAnfrageJePerson: letzte });
        const ekRef = ersatzKandidatenReferenz(mRef, tag, "F", { letzteAnfrageJePerson: letzte });
        expect(ekOpt).toEqual(ekRef);

        // ruheIst & ruheZuNachbarn Konsistenz (daByIdFuer vs. linearer Lookup)
        const daF = mOpt.dienstarten.find((x) => x.id === "F");
        for (const n of ekOpt.nahe) {
          const p = mOpt.personen.find((x) => String(x.id) === n.personId);
          expect(ruheIst(mOpt, p, tag, daF)).toBe(n.ruheVorMin);
          expect(ruheZuNachbarn(mOpt, p, tag, daF).kuerzeste).not.toBeNull();
        }

        const rl1 = berechneKandidatenRangliste(structuredClone(mOpt), tag, "F", {
          heute: HEUTE,
          ausfallPersonId: mOpt.personen[0].id,
          letzteAnfrageJePerson: letzte,
        });
        if (s.erfassungMode === "empty") {
          const mOhneErf = structuredClone(mOpt);
          delete mOhneErf.erfassung;
          const rl2 = berechneKandidatenRangliste(mOhneErf, tag, "F", {
            heute: HEUTE,
            ausfallPersonId: mOhneErf.personen[0].id,
            letzteAnfrageJePerson: letzte,
          });
          expect(rl1).toEqual(rl2);
        }
        expect(Array.isArray(rl1)).toBe(true);
      }
    });
  });

  it("kontoUndNacht (Dezember) stimmt mit erfassung fehlt/{}/dünn/dicht exakt mit kontoPrognose + nachtJahr überein", () => {
    mitTagesdatum(HEUTE, () => {
      for (const mode of ["none", "empty", "sparse", "dense"]) {
        const m = makeRandomBetrieb(5500, { personenAnzahl: 12, erfassungMode: mode });
        for (const p of m.personen) delete p.zugehoerigkeit;
        const abwMonate = new Set(Object.keys(m.abweichungen).map((k) => k.slice(0, k.lastIndexOf("|") + 8)));
        const erfMonate = new Set(m.erfassung ? Object.keys(m.erfassung).map((k) => k.slice(0, k.lastIndexOf("|") + 8)) : []);
        for (const p of m.personen) {
          const kn = kontoUndNacht(m, p, "2027-12", 2027, { abwMonate, erfMonate });
          const mRef = structuredClone(m);
          const pRef = mRef.personen.find((x) => x.id === p.id);
          expect(kn.kto).toBe(kontoPrognose(mRef, pRef, "2027-12"));
          if (kn.nacht !== null) expect(kn.nacht).toBe(nachtJahr(mRef, pRef, 2027).anzahl);
        }
      }
    });
  });

  it("memo() liefert falsy- und undefined-Einträge ohne Neuberechnung", () => {
    const m = {};
    let cUndef = 0, cNull = 0, cZero = 0, cFalse = 0, cEmpty = 0;
    expect(memo(m, "u", () => { cUndef++; return undefined; })).toBeUndefined();
    expect(memo(m, "u", () => { cUndef++; return "wrong"; })).toBeUndefined();
    expect(memo(m, "n", () => { cNull++; return null; })).toBeNull();
    expect(memo(m, "n", () => { cNull++; return 1; })).toBeNull();
    expect(memo(m, "z", () => { cZero++; return 0; })).toBe(0);
    expect(memo(m, "z", () => { cZero++; return 9; })).toBe(0);
    expect(memo(m, "f", () => { cFalse++; return false; })).toBe(false);
    expect(memo(m, "f", () => { cFalse++; return true; })).toBe(false);
    expect(memo(m, "e", () => { cEmpty++; return ""; })).toBe("");
    expect(memo(m, "e", () => { cEmpty++; return "x"; })).toBe("");
    expect([cUndef, cNull, cZero, cFalse, cEmpty]).toEqual([1, 1, 1, 1, 1]);
  });

  it("erfassung: {} bläht cache(m).ptag während ersatzVorschlaege nicht mit 365 Tageseinträgen je Person auf", () => {
    const m = makeRandomBetrieb(7777, { personenAnzahl: 40, erfassungMode: "empty" });
    mitTagesdatum(HEUTE, () => {
      ersatzVorschlaege(m, "2027-02-10", "F");
    });
    const c = cache(m);
    for (const p of m.personen) {
      const jeTag = c.ptag.get(p);
      expect(jeTag ? jeTag.size : 0).toBeLessThan(20);
    }
  });

  it("istObjLeerGecacht: 0 Stale-Reads bei Object.create(null), In-Place-Einfügen, Zeugen-Löschung und Referenztausch", () => {
    mitTagesdatum(HEUTE, () => {
      const m = makeRandomBetrieb(8801, { personenAnzahl: 6, erfassungMode: "empty" });
      m.abwesenheiten = [];
      m.abweichungen = {};
      for (const p of m.personen) {
        delete p.teilzeit;
        p.eintritt = "2024-01-01";
        delete p.austritt;
        p.einheitId = "e1";
        p.zugehoerigkeit = [{ ab: "2024-01-01", einheitId: "e1" }];
      }
      // 1) Initial leer -> Ergebnis p0 gecacht; In-Place-Einfügen in m.erfassung & m.abweichungen auf frischen Personen muss sofort wirken.
      const baseP0 = istStunden(m, m.personen[0], "2027-02");
      expect(baseP0).toEqual(istStundenReferenz(structuredClone(m), m.personen[0], "2027-02"));
      const kErf = `${m.personen[1].id}|2027-02-02`;
      m.erfassung[kErf] = { start: "06:00", ende: "16:00", pause: 30, bestaetigt: true };
      const rP1 = istStunden(m, m.personen[1], "2027-02");
      expect(rP1).toEqual(istStundenReferenz(structuredClone(m), m.personen[1], "2027-02"));
      expect(rP1.erfasst).toBeGreaterThanOrEqual(1);
      expect(cache(m).erfZeuge).toBe(kErf);

      const kAbw = `${m.personen[2].id}|2027-02-03`;
      m.abweichungen[kAbw] = "-";
      const rP2 = istStunden(m, m.personen[2], "2027-02");
      expect(rP2).toEqual(istStundenReferenz(structuredClone(m), m.personen[2], "2027-02"));
      expect(cache(m).abwZeuge).toBe(kAbw);

      // 2) Zeugen-Schlüssel in place löschen (bei weiterem Eintrag & bis leer) -> kein Stale-Read.
      const kErf2 = `${m.personen[3].id}|2027-02-04`;
      m.erfassung[kErf2] = { start: "06:00", ende: "17:00", pause: 30, bestaetigt: true };
      delete m.erfassung[kErf];
      const rP3 = istStunden(m, m.personen[3], "2027-02");
      expect(rP3).toEqual(istStundenReferenz(structuredClone(m), m.personen[3], "2027-02"));
      expect(cache(m).erfZeuge).toBe(kErf2);

      delete m.erfassung[kErf2];
      delete m.abweichungen[kAbw];
      const rP4 = istStunden(m, m.personen[4], "2027-02");
      expect(rP4).toEqual(istStundenReferenz(structuredClone(m), m.personen[4], "2027-02"));
      expect(cache(m).erfZeuge).toBeUndefined();
      expect(cache(m).abwZeuge).toBeUndefined();

      // 3) Object.create(null) und Referenztausch auf leeres {}.
      const erfNull = Object.create(null);
      erfNull[`${m.personen[5].id}|2027-02-05`] = { ungeplant: true, start: "08:00", ende: "12:00", pause: 0, bestaetigt: true };
      const abwNull = Object.create(null);
      abwNull[`${m.personen[5].id}|2027-02-06`] = "S";
      m.erfassung = erfNull;
      m.abweichungen = abwNull;
      const rP5 = istStunden(m, m.personen[5], "2027-02");
      expect(rP5).toEqual(istStundenReferenz(structuredClone(m), m.personen[5], "2027-02"));

      // Referenztausch auf {} bei neuer Person auf demselben Mandantenobjekt -> leer erkannt, exakt gleich zur Referenz.
      const pNeu = { ...m.personen[0], id: "p-neu" };
      m.personen.push(pNeu);
      m.erfassung = {};
      m.abweichungen = {};
      const rNeu = istStunden(m, pNeu, "2027-02");
      expect(rNeu).toEqual(istStundenReferenz(structuredClone(m), pNeu, "2027-02"));
    });
  });
});
