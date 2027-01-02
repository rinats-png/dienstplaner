/* ==========================================================================
   P0-B — Deterministischer Dienstmodell-Simulator (§ 5.2, § 5.3, § 5.5)

   Rein & reproduzierbar (mulberry32(seed)). Rechnet Vollzyklus / Monat /
   Quartal / Jahr gegen den realen Personalbestand, Arbeitszeitverträge,
   Qualifikationen, Mindestbesetzungen, Abwesenheiten, Feiertage und DST.
   Fehlende Eingangsdaten (z. B. Stundensätze / Zuschläge / Mindestbesetzung)
   werden ehrlich als "nicht_bewertbar" markiert — keine Scheingenauigkeit.
   Kleingruppenschutz (kleingruppeK) gilt für alle Bestandskennzahlen.
   ========================================================================== */
import { addDays, between, dow, dauerAm, pauseGenuegt, pausePflicht, pausenAnwesenheit, ruhezeitAusgenommen, ruhezeitStunden, ruhezeitWirksam, uhrsprung } from "../regelwerk.mjs";
import { gueltigesDatum } from "../schichtmodell-kern.mjs";
import { betrieblicheGrenzeStand } from "../branchenmodule.mjs";
import { ohneZeiten, zweiterAbschnittLage } from "../schutzpruefung.mjs";
import { imDienst, imDienstZeitraum, qualGueltig, landFuerEinheit } from "../fachpruefung.mjs";
import { mindestFuer, nachtAnteilAm, tagesanteile, feiertagFuer } from "../isteinfrieren.mjs";
import { feiertag } from "../feiertage.mjs";
import { kontiKennzahlen, versatzVorschlag } from "../modul-kontimodelle.mjs";
import { kleingruppeK } from "../kleingruppe.mjs";
import { betriebstag } from "../betriebszeit.mjs";
import { modellAufBetriebAbbilden } from "./dienstmodell-bibliothek.mjs";

export const AUSFALL_STUFEN = Object.freeze([0, 0.05, 0.10, 0.20, 0.30]);
export const STANDARD_SEED = 20261220;
export const HORIZONTE = Object.freeze(["vollzyklus", "monat", "quartal", "jahr"]);
const TAGE_MAX = 366;
const TAG_STUNDEN_MAX = 10;
const WOCHE_STUNDEN_MAX = 48;

const liste = (x) => (Array.isArray(x) ? x : []);
const istFrei = (t) => !t || t === "-";
const runden = (x) => Math.round(x * 10) / 10;
const ggt = (a, b) => (b ? ggt(b, a % b) : a);
const kgv = (a, b) => (a && b ? Math.round((a * b) / ggt(a, b)) : Math.max(a || 0, b || 0));

/** Deterministischer PRNG (mulberry32). Gleicher Seed -> exakt dieselbe Folge. */
export function mulberry32(seed) {
  let a = (Number(seed) >>> 0);
  return function next() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Parst einen Seed strikt ohne null/leer -> 0-Koercion (B-15). */
export function parseSeed(wert, fallback = STANDARD_SEED) {
  if (wert === null || wert === undefined) return fallback;
  if (typeof wert === "string" && wert.trim() === "") return fallback;
  const n = typeof wert === "number" ? wert : (typeof wert === "string" ? Number(wert) : NaN);
  return Number.isFinite(n) ? n : fallback;
}

/** Addiert Kalendermonate UTC-stabil mit Monatsend-Klemmung (z. B. 2027-03-01 + 12 = 2028-03-01). */
function addKalenderMonate(iso, monate) {
  const j = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  const t = Number(iso.slice(8, 10));
  const zielIndex = (m - 1) + monate;
  const zielJahr = j + Math.floor(zielIndex / 12);
  const zielMonat = ((zielIndex % 12) + 12) % 12;
  const maxTag = new Date(Date.UTC(zielJahr, zielMonat + 1, 0)).getUTCDate();
  const zielTag = Math.min(t, maxTag);
  return `${String(zielJahr).padStart(4, "0")}-${String(zielMonat + 1).padStart(2, "0")}-${String(zielTag).padStart(2, "0")}`;
}

/** Berechnet die Zahl der Simulationstage für den gewählten Horizont über echte Kalendergrenzen. */
export function horizontTage(horizont, zyklusLen = 7, stichtag = "2026-12-21") {
  const start = gueltigesDatum(stichtag) ? stichtag : "2026-12-21";
  if (horizont === "monat") return Math.min(TAGE_MAX, Math.max(1, between(start, addKalenderMonate(start, 1))));
  if (horizont === "quartal") return Math.min(TAGE_MAX, Math.max(1, between(start, addKalenderMonate(start, 3))));
  if (horizont === "jahr") return Math.min(TAGE_MAX, Math.max(1, between(start, addKalenderMonate(start, 12))));
  const len = Math.max(1, Number(zyklusLen) || 7);
  return Math.min(kgv(len, 7), TAGE_MAX);
}

/** Abwesenheitsstatus, die eine Person nicht sicher aus dem Plan nehmen (B-12). */
const INAKTIVE_ABW_STATUS = new Set(["abgelehnt", "storniert", "zurueckgezogen", "offen", "eingegangen", "beantragt", "entwurf"]);

/** Prüft, ob eine Abwesenheit aktiv/genehmigt ist (fehlendes `status` gilt für Altbestand/direkte Einträge als aktiv). */
function abwesenheitAktiv(a) {
  if (!a || typeof a !== "object") return false;
  if (a.status === undefined || a.status === null || a.status === "") return true;
  return !INAKTIVE_ABW_STATUS.has(String(a.status).trim().toLowerCase());
}

/** Summiert den Bedarf je Einheit (`einheiten[].bedarf`, ohne Springerpool) als Fallback, wenn `da.mindest` fehlt/0 ist (B-12). */
function einheitsBedarfFuer(m, dienstartId, d) {
  let sum = 0;
  let gefunden = false;
  const w = dow(d);
  const feld = w === 6 ? "so" : w === 5 ? "sa" : w === 4 ? "fr" : "mo_do";
  for (const e of liste(m.einheiten)) {
    if (!e || e.pool || !e.bedarf || typeof e.bedarf !== "object") continue;
    const satz = e.bedarf[dienstartId];
    if (!satz || typeof satz !== "object") continue;
    const wt = Number(satz[feld]);
    const so = Number(satz.so);
    if (!Number.isFinite(wt) && !Number.isFinite(so)) continue;
    gefunden = true;
    const fei = !!feiertag(d, landFuerEinheit(m, e.id));
    sum += Math.max(Number.isFinite(wt) && wt > 0 ? wt : 0, fei && Number.isFinite(so) && so > 0 ? so : 0);
  }
  return gefunden ? sum : 0;
}

/** Liefert alle Stichtage im Horizont, an denen sich Ein-/Austritt oder Nachweisablauf ändern können (B-11/B-12). */
function bestandWechselTage(personen, von, bis) {
  const tage = new Set([von, bis]);
  const datumGueltig = new Map();
  const istGueltig = (s) => {
    let ok = datumGueltig.get(s);
    if (ok === undefined) {
      ok = gueltigesDatum(s);
      if (datumGueltig.size < 4096) datumGueltig.set(s, ok);
    }
    return ok;
  };
  for (const p of personen) {
    if (!p) continue;
    if (typeof p.eintritt === "string" && p.eintritt > von && p.eintritt <= bis && istGueltig(p.eintritt)) tage.add(p.eintritt);
    if (typeof p.austritt === "string" && p.austritt >= von && p.austritt < bis && istGueltig(p.austritt)) tage.add(addDays(p.austritt, 1));
    const nachweise = p.qualNachweise;
    if (Array.isArray(nachweise)) {
      for (let i = 0; i < nachweise.length; i++) {
        const n = nachweise[i];
        if (n && typeof n.ablauf === "string" && n.ablauf >= von && n.ablauf < bis && istGueltig(n.ablauf)) tage.add(addDays(n.ablauf, 1));
      }
    }
  }
  return [...tage].sort();
}

/** Ermittelt Qualifikationen, die im Horizont von 1..k-1 regulären Personen getragen werden (B-11). */
function ermittleVerdeckteQuals(m, alleReg, kritIds, pruefTage, kSchwelle) {
  const verdeckt = new Set();
  if (!kritIds.length || kSchwelle <= 1) return verdeckt;
  for (const qid of kritIds) {
    for (let ti = 0; ti < pruefTage.length; ti++) {
      const d = pruefTage[ti];
      let n = 0;
      for (let pi = 0; pi < alleReg.length; pi++) {
        const p = alleReg[pi];
        if (imDienst(p, d) && qualGueltig(m, p, qid, d)) n += 1;
      }
      if (n > 0 && n < kSchwelle) {
        verdeckt.add(qid);
        break;
      }
    }
  }
  return verdeckt;
}

/** Teilt eine Dienstart inkl. optionalem zweitem Abschnitt in DST-exakte Kalendertag-Minuten & Nachtstunden auf (B-10). */
function dienstZeitAnteile(m, d, da) {
  const teile = [];
  let nachtStunden = 0;
  const einAbschnitt = (tag, x) => {
    const nurDieser = x && x.zweiterAbschnitt !== undefined ? { ...x, zweiterAbschnitt: undefined } : x;
    nachtStunden += nachtAnteilAm(tag, nurDieser, m.einstellungen);
    for (const teil of tagesanteile(tag, x)) teile.push(teil);
  };
  einAbschnitt(d, da);
  const z = zweiterAbschnittLage(da);
  if (z) {
    einAbschnitt(z.von >= 1440 ? addDays(d, 1) : d, { start: da.zweiterAbschnitt.start, ende: da.zweiterAbschnitt.ende, pause: 0 });
  }
  return { teile, nachtStunden };
}

/** Berechnet den Phasenversatz eines Modells am `stichtag` anhand von `modell.anker` bzw. `m.anker` (bei Bestand). */
function phasenStartFuer(m, modell, stichtag) {
  if (modell && gueltigesDatum(modell.anker)) return between(modell.anker, stichtag);
  if (modell && modell.istBestand && m && gueltigesDatum(m.anker)) return between(m.anker, stichtag);
  return 0;
}

/** Prüft, ob eine Person an Tag `d` eine überlappende Abwesenheit hat. */
function personAbwesend(abwJePerson, personId, d) {
  const arr = abwJePerson.get(personId);
  if (!arr || !arr.length) return false;
  for (let i = 0; i < arr.length; i++) {
    const a = arr[i];
    if (d >= a.von && d <= a.bis) return true;
  }
  return false;
}

/** Verteilt reguläre Schichtpersonen deterministisch auf die Modellgruppen; Springer bleiben getrennt als Reserve. */
export function personenVerteilen(m, gruppenAnzahl, von, bis, modus = "balanciert", manuell = null) {
  const poolEinheiten = new Set(liste(m.einheiten).filter((e) => e && e.pool).map((e) => e.id));
  const aktiv = liste(m.personen)
    .filter((p) => p && p.imSchichtdienst !== false && imDienstZeitraum(p, von, bis))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));

  const reserve = [];
  const regulaer = [];
  for (const p of aktiv) {
    if (p.springer || poolEinheiten.has(p.einheit)) reserve.push(p);
    else regulaer.push(p);
  }

  const gruppen = Array.from({ length: Math.max(1, gruppenAnzahl) }, () => []);
  if (modus === "manuell" && manuell && typeof manuell === "object") {
    const personById = new Map(regulaer.map((p) => [p.id, p]));
    const zugeordnet = new Set();
    const keys = Object.keys(manuell).slice(0, gruppen.length);
    keys.forEach((k, gi) => {
      for (const pid of liste(manuell[k])) {
        const p = personById.get(pid);
        if (p && !zugeordnet.has(pid)) {
          gruppen[gi].push(p);
          zugeordnet.add(pid);
        }
      }
    });
    let idx = 0;
    for (const p of regulaer) {
      if (!zugeordnet.has(p.id)) {
        gruppen[idx % gruppen.length].push(p);
        idx++;
      }
    }
  } else if (modus === "einheiten") {
    const eids = liste(m.einheiten).filter((e) => e && !e.pool).map((e) => e.id);
    if (eids.length === gruppen.length) {
      const idxMap = new Map(eids.map((id, i) => [id, i]));
      for (const p of regulaer) {
        const gi = idxMap.has(p.einheit) ? idxMap.get(p.einheit) : 0;
        gruppen[gi].push(p);
      }
    } else {
      regulaer.forEach((p, i) => gruppen[i % gruppen.length].push(p));
    }
  } else {
    // Balanciert: kritische Qualifikationsträger zuerst gleichmäßig streuen, danach Rest im Rundlauf.
    const kritQuals = new Set();
    for (const da of liste(m.dienstarten)) {
      for (const [qid, n] of Object.entries((da && da.mindestQual) || {})) {
        if (n > 0) kritQuals.add(qid);
      }
    }
    const kritQualsArr = [...kritQuals];
    const qualAnzahl = new Map();
    for (let i = 0; i < regulaer.length; i++) {
      const p = regulaer[i];
      const tag = imDienst(p, von) ? von : (gueltigesDatum(p.eintritt) && p.eintritt > von ? p.eintritt : von);
      let cnt = 0;
      for (let qi = 0; qi < kritQualsArr.length; qi++) {
        if (qualGueltig(m, p, kritQualsArr[qi], tag)) cnt += 1;
      }
      qualAnzahl.set(p, cnt);
    }
    const qualSortiert = [...regulaer].sort((a, b) => {
      const qa = qualAnzahl.get(a);
      const qb = qualAnzahl.get(b);
      if (qb !== qa) return qb - qa;
      return String(a.id).localeCompare(String(b.id));
    });
    qualSortiert.forEach((p, i) => gruppen[i % gruppen.length].push(p));
  }

  return { regulaer, reserve, gruppen, gesamt: aktiv.length };
}

/** Ermittelt kritische Qualifikations-IDs (mindestQual > 0 oder nachweisPflicht === true). */
function kritischeQualIds(m) {
  const ids = new Set();
  for (const da of liste(m.dienstarten)) {
    for (const [qid, n] of Object.entries((da && da.mindestQual) || {})) {
      if (n > 0) ids.add(qid);
    }
  }
  for (const q of liste(m.qualifikationen)) {
    if (q && q.nachweisPflicht === true) ids.add(q.id);
  }
  return [...ids].sort();
}

/** Berechnet Tages-, Bedarfs-, Fairness- und Personen-Basis-Zähler einmalig je (Modell, Gruppen, Horizont). */
function vorberechneDeckung(m, modell, zeiten, mapping, gruppen, versatz, tage, abwJePerson, mitAbw, kleingruppe, verdeckteQual = new Set(), phasenStart = 0) {
  const len = modell.tage.length;
  const T = tage.length;
  const G = gruppen.length;
  const land = m.bundesland || null;
  let slotsGesamt = 0;
  let sichtbareQualAnf = 0;
  let verdeckteQualAnf = 0;
  let bedarfVorhanden = false;
  let einheitsBedarfGenutzt = false;
  let dstTage = 0;
  let feiertageImHorizont = 0;
  const dienstStundenJeGruppe = new Array(G).fill(0);
  const weNachtJeGruppe = new Array(G).fill(0);
  const feiJeGruppe = new Array(G).fill(0);

  const betriebsArten = new Map(liste(m.dienstarten).filter((d) => d && !d.posten).map((d) => [d.id, d]));
  const serviceIdx = new Map();
  const qualIdx = new Map();
  const qids = [];
  const slots = [];

  for (let ti = 0; ti < T; ti++) {
    const d = tage[ti];
    if (uhrsprung(d) !== 0) dstTage += 1;
    const istFei = !!feiertag(d, land);
    if (istFei) feiertageImHorizont += 1;
    const istWe = dow(d) >= 5;

    for (let gi = 0; gi < G; gi++) {
      const code = modell.tage[((ti + phasenStart - versatz[gi]) % len + len) % len];
      if (istFrei(code)) continue;
      const da = zeiten[code];
      const zaehlbar = da && !ohneZeiten(da) && !ruhezeitAusgenommen(da);
      const dSt = zaehlbar ? dauerAm(d, da) : 0;
      dienstStundenJeGruppe[gi] += dSt;
      if (zaehlbar) {
        const { teile, nachtStunden } = dienstZeitAnteile(m, d, da);
        if (nachtStunden > 0 && (istWe || teile.some((t) => dow(t.datum) >= 5))) weNachtJeGruppe[gi] += 1;
        const p0 = gruppen[gi] && gruppen[gi][0];
        if (teile.some((t) => (p0 ? feiertagFuer(m, t.datum, p0) : feiertag(t.datum, land)))) feiJeGruppe[gi] += 1;
      } else {
        const p0 = gruppen[gi] && gruppen[gi][0];
        if (p0 ? feiertagFuer(m, d, p0) : istFei) feiJeGruppe[gi] += 1;
      }
    }

    for (const key of modell.dienste) {
      const mappedId = mapping[key] || key;
      const bda = betriebsArten.get(mappedId);
      if (!bda) continue;
      const sollDirekt = mindestFuer(m, bda, d) || 0;
      const soll = sollDirekt > 0 ? sollDirekt : einheitsBedarfFuer(m, mappedId, d);
      if (sollDirekt <= 0 && soll > 0) einheitsBedarfGenutzt = true;
      const qualAnf = Object.entries(bda.mindestQual || {}).filter(([, n]) => n > 0);
      if (!(soll > 0) && !qualAnf.length) continue;
      bedarfVorhanden = true;
      slotsGesamt += 1;
      let sIdx = serviceIdx.get(mappedId);
      if (sIdx === undefined) {
        sIdx = serviceIdx.size;
        serviceIdx.set(mappedId, sIdx);
      }
      let qualChecks = null;
      if (!kleingruppe && qualAnf.length) {
        for (const [qid, noetig] of qualAnf) {
          if (verdeckteQual.has(qid)) { verdeckteQualAnf += 1; continue; }
          sichtbareQualAnf += 1;
          let qi = qualIdx.get(qid);
          if (qi === undefined) {
            qi = qids.length;
            qualIdx.set(qid, qi);
            qids.push(qid);
          }
          if (!qualChecks) qualChecks = [];
          qualChecks.push(qi, noetig);
        }
      }
      slots.push({ ti, sIdx, cell: 0, soll, qualChecks });
    }
  }

  const S = serviceIdx.size;
  const Q = qids.length;
  for (let i = 0; i < slots.length; i++) slots[i].cell = slots[i].ti * S + slots[i].sIdx;

  const spanne = (arr) => (arr.length > 1 ? runden(Math.max(...arr) - Math.min(...arr)) : 0);
  const qualVerdecktKomplett = kleingruppe || (verdeckteQualAnf > 0 && sichtbareQualAnf === 0);
  const basisMeta = {
    bedarfVorhanden,
    einheitsBedarfGenutzt,
    slotsGesamt,
    qualVerdecktKomplett,
    qualifikationsVerdeckt: verdeckteQual.size > 0,
    dstTage,
    feiertageImHorizont,
    fairness: {
      stundenSpanne: spanne(dienstStundenJeGruppe),
      weNachtSpanne: spanne(weNachtJeGruppe),
      feiertagsSpanne: spanne(feiJeGruppe),
    },
  };

  // Personen flach in Gruppenreihenfolge (identisch zu gruppen.flat())
  let R = 0;
  for (let gi = 0; gi < G; gi++) R += gruppen[gi].length;
  const alleReg = new Array(R);
  const personGroup = new Int32Array(R);
  const idCheck = new Set();
  let hasDupIds = false;
  let rWrite = 0;
  for (let gi = 0; gi < G; gi++) {
    const grp = gruppen[gi];
    for (let pi = 0; pi < grp.length; pi++) {
      const p = grp[pi];
      alleReg[rWrite] = p;
      personGroup[rWrite] = gi;
      if (idCheck.has(p.id)) hasDupIds = true;
      else idCheck.add(p.id);
      rWrite++;
    }
  }

  if (hasDupIds || Q > 31 || S === 0 || !slots.length) {
    return {
      nutzbar: S === 0 || !slots.length,
      basisMeta,
      alleReg,
      R,
      S,
      Q,
      slots,
      besetztBasis: new Int32Array(0),
      qualBasis: new Int32Array(0),
      pStart: new Int32Array(R + 1),
      pEntryCell: new Int32Array(0),
      pEntryQMask: new Uint32Array(0),
      leerBasis: slots.filter((sl) => sl.soll > 0).length,
      unterdecktBasis: slots.filter((sl) => sl.soll > 0).length,
      qualLueckenBasis: slots.reduce((sum, sl) => sum + (sl.qualChecks ? sl.qualChecks.length / 2 : 0), 0),
    };
  }

  const groupServiceAt = new Int32Array(T * G);
  groupServiceAt.fill(-1);
  const groupWorkDays = new Int32Array(G);
  for (let ti = 0; ti < T; ti++) {
    for (let gi = 0; gi < G; gi++) {
      const code = modell.tage[((ti + phasenStart - versatz[gi]) % len + len) % len];
      if (istFrei(code)) continue;
      const mappedId = mapping[code] || code;
      const sIdx = serviceIdx.get(mappedId);
      if (sIdx !== undefined) {
        groupServiceAt[ti * G + gi] = sIdx;
        groupWorkDays[gi] += 1;
      }
    }
  }

  let maxEntries = 0;
  for (let gi = 0; gi < G; gi++) maxEntries += gruppen[gi].length * groupWorkDays[gi];

  // Qualifikations-Metadaten einmalig je sichtbarer Qualifikation vorberechnen
  const qObjById = new Map();
  if (Q > 0 && Array.isArray(m.qualifikationen)) {
    for (let i = 0; i < m.qualifikationen.length; i++) {
      const q = m.qualifikationen[i];
      if (q && typeof q === "object" && !qObjById.has(q.id)) qObjById.set(q.id, q);
    }
  }
  const qStatic = new Int8Array(Q);
  for (let qi = 0; qi < Q; qi++) {
    const qObj = qObjById.get(qids[qi]);
    qStatic[qi] = !qObj || qObj.nurStatus || !qObj.gueltigMonate ? 1 : 0;
  }

  const numCells = T * S;
  const besetztBasis = new Int32Array(numCells);
  const qualBasis = Q > 0 ? new Int32Array(numCells * Q) : new Int32Array(0);
  const pStart = new Int32Array(R + 1);
  const pEntryCell = new Int32Array(maxEntries);
  const pEntryQMask = Q > 0 ? new Uint32Array(maxEntries) : new Uint32Array(0);
  const pCandQ = Q > 0 ? new Int32Array(Q) : null;
  const pStaticMaskArr = Q > 0 ? new Uint32Array(1) : null;
  const pAblaufIso = Q > 0 ? new Array(Q) : null;
  const pAblaufGueltig = Q > 0 ? new Int8Array(Q) : null;
  const von = T > 0 ? tage[0] : "";

  let writePos = 0;
  for (let r = 0; r < R; r++) {
    pStart[r] = writePos;
    const p = alleReg[r];
    const gi = personGroup[r];
    if (groupWorkDays[gi] === 0) continue;
    const pAbw = mitAbw ? abwJePerson.get(p.id) : null;
    const hatAbw = !!(pAbw && pAbw.length);

    let pCandCount = 0;
    let pStaticMask = 0;
    if (Q > 0) {
      const pQuals = Array.isArray(p.qualifikationen) ? p.qualifikationen : null;
      if (pQuals && pQuals.length) {
        const pNachw = Array.isArray(p.qualNachweise) ? p.qualNachweise : null;
        for (let qi = 0; qi < Q; qi++) {
          const qid = qids[qi];
          if (!pQuals.includes(qid)) continue;
          if (qStatic[qi] === 1) {
            if (qualGueltig(m, p, qid, von)) pStaticMask |= (1 << qi);
          } else {
            let n = null;
            if (pNachw) {
              for (let ni = 0; ni < pNachw.length; ni++) {
                const x = pNachw[ni];
                if (x && typeof x === "object" && x.qualId === qid) { n = x; break; }
              }
            }
            if (n && n.ablauf) {
              pCandQ[pCandCount++] = qi;
              pAblaufIso[qi] = n.ablauf;
              pAblaufGueltig[qi] = gueltigesDatum(n.ablauf) ? 1 : 0;
            }
          }
        }
      }
      pStaticMaskArr[0] = pStaticMask;
    }

    for (let ti = 0; ti < T; ti++) {
      const sIdx = groupServiceAt[ti * G + gi];
      if (sIdx < 0) continue;
      const d = tage[ti];
      if (!imDienst(p, d)) continue;
      if (hatAbw) {
        let abwesend = false;
        for (let ai = 0; ai < pAbw.length; ai++) {
          const a = pAbw[ai];
          if (d >= a.von && d <= a.bis) { abwesend = true; break; }
        }
        if (abwesend) continue;
      }
      const cell = ti * S + sIdx;
      besetztBasis[cell] += 1;
      pEntryCell[writePos] = cell;
      if (Q > 0) {
        let qm = pStaticMaskArr[0];
        for (let ci = 0; ci < pCandCount; ci++) {
          const qi = pCandQ[ci];
          const ok = pAblaufGueltig[qi] === 1 ? pAblaufIso[qi] >= d : qualGueltig(m, p, qids[qi], d);
          if (ok) qm |= (1 << qi);
        }
        pEntryQMask[writePos] = qm;
        if (qm !== 0) {
          const qOff = cell * Q;
          let rem = qm;
          do {
            const lsb = rem & -rem;
            qualBasis[qOff + (31 - Math.clz32(lsb))] += 1;
            rem ^= lsb;
          } while (rem !== 0);
        }
      }
      writePos++;
    }
  }
  pStart[R] = writePos;

  let leerBasis = 0;
  let unterdecktBasis = 0;
  let qualLueckenBasis = 0;
  for (let i = 0; i < slots.length; i++) {
    const sl = slots[i];
    const ist = besetztBasis[sl.cell];
    if (sl.soll > 0) {
      if (ist === 0) leerBasis += 1;
      if (ist < sl.soll) unterdecktBasis += 1;
    }
    const qcs = sl.qualChecks;
    if (qcs) {
      const qOff = sl.cell * Q;
      for (let j = 0; j < qcs.length; j += 2) {
        if (qualBasis[qOff + qcs[j]] < qcs[j + 1]) qualLueckenBasis += 1;
      }
    }
  }

  return {
    nutzbar: true,
    basisMeta,
    alleReg,
    R,
    S,
    Q,
    slots,
    besetztBasis,
    qualBasis,
    pStart,
    pEntryCell,
    pEntryQMask,
    leerBasis,
    unterdecktBasis,
    qualLueckenBasis,
  };
}

/** Baut das Ergebnisobjekt aus vorberechneten Metadaten und den Differenz-Zählern zusammen. */
function deckungAusZaehlern(vorab, unterdeckt, leer, qualLuecken) {
  const meta = vorab.basisMeta;
  const deckungsgradPct = meta.bedarfVorhanden && meta.slotsGesamt > 0
    ? runden(((meta.slotsGesamt - unterdeckt) / meta.slotsGesamt) * 100)
    : null;
  return {
    bedarfVorhanden: meta.bedarfVorhanden,
    einheitsBedarfGenutzt: meta.einheitsBedarfGenutzt,
    slotsGesamt: meta.slotsGesamt,
    unterdeckteSchichten: unterdeckt,
    leereSchichten: leer,
    qualifikationsLuecken: meta.qualVerdecktKomplett ? null : qualLuecken,
    qualifikationsVerdeckt: meta.qualifikationsVerdeckt,
    deckungsgradPct,
    dstTage: meta.dstTage,
    feiertageImHorizont: meta.feiertageImHorizont,
    fairness: meta.fairness,
  };
}

/** Subtrahiert genau die ausgefallenen Personen-Indizes von den Basis-Zählern (O(Betroffene × Arbeitstage)). */
function bewerteMitVorab(vorab, ausIdx, ausCount, besetztCur, qualCur) {
  if (ausCount === 0 || vorab.slots.length === 0 || vorab.S === 0) {
    return {
      unterdeckteSchichten: vorab.unterdecktBasis,
      leereSchichten: vorab.leerBasis,
      qualifikationsLuecken: vorab.basisMeta.qualVerdecktKomplett ? null : vorab.qualLueckenBasis,
    };
  }
  const { besetztBasis, qualBasis, pStart, pEntryCell, pEntryQMask, Q, slots } = vorab;
  besetztCur.set(besetztBasis);
  if (Q === 0) {
    for (let i = 0; i < ausCount; i++) {
      const r = ausIdx[i];
      const end = pStart[r + 1];
      for (let e = pStart[r]; e < end; e++) {
        besetztCur[pEntryCell[e]] -= 1;
      }
    }
  } else {
    qualCur.set(qualBasis);
    for (let i = 0; i < ausCount; i++) {
      const r = ausIdx[i];
      const end = pStart[r + 1];
      for (let e = pStart[r]; e < end; e++) {
        const cell = pEntryCell[e];
        besetztCur[cell] -= 1;
        let qm = pEntryQMask[e];
        if (qm !== 0) {
          const qOff = cell * Q;
          do {
            const lsb = qm & -qm;
            qualCur[qOff + (31 - Math.clz32(lsb))] -= 1;
            qm ^= lsb;
          } while (qm !== 0);
        }
      }
    }
  }
  let leer = 0;
  let unterdeckt = 0;
  let qualLuecken = 0;
  for (let i = 0; i < slots.length; i++) {
    const sl = slots[i];
    const ist = besetztCur[sl.cell];
    if (sl.soll > 0) {
      if (ist === 0) leer += 1;
      if (ist < sl.soll) unterdeckt += 1;
    }
    const qcs = sl.qualChecks;
    if (qcs) {
      const qOff = sl.cell * Q;
      for (let j = 0; j < qcs.length; j += 2) {
        if (qualCur[qOff + qcs[j]] < qcs[j + 1]) qualLuecken += 1;
      }
    }
  }
  return {
    unterdeckteSchichten: unterdeckt,
    leereSchichten: leer,
    qualifikationsLuecken: vorab.basisMeta.qualVerdecktKomplett ? null : qualLuecken,
  };
}

/** Rechnet Bedarf/Deckung/Qualifikationslücken über alle Tage für eine gegebene Menge ausgefallener Personen-IDs. */
function bewerteDeckung(m, modell, zeiten, mapping, gruppen, versatz, tage, abwJePerson, ausgefallen, mitAbw, kleingruppe, verdeckteQual = new Set(), phasenStart = 0) {
  const len = modell.tage.length;
  const land = m.bundesland || null;
  let slotsGesamt = 0;
  let unterdeckt = 0;
  let leer = 0;
  let qualLuecken = 0;
  let sichtbareQualAnf = 0;
  let verdeckteQualAnf = 0;
  let bedarfVorhanden = false;
  let einheitsBedarfGenutzt = false;
  let dstTage = 0;
  let feiertageImHorizont = 0;
  const dienstStundenJeGruppe = new Array(gruppen.length).fill(0);
  const weNachtJeGruppe = new Array(gruppen.length).fill(0);
  const feiJeGruppe = new Array(gruppen.length).fill(0);

  const betriebsArten = new Map(liste(m.dienstarten).filter((d) => d && !d.posten).map((d) => [d.id, d]));

  for (let ti = 0; ti < tage.length; ti++) {
    const d = tage[ti];
    if (uhrsprung(d) !== 0) dstTage += 1;
    const istFei = !!feiertag(d, land);
    if (istFei) feiertageImHorizont += 1;
    const istWe = dow(d) >= 5;

    const besetztJeDienst = new Map();
    const personenJeDienst = new Map();
    for (let gi = 0; gi < gruppen.length; gi++) {
      const code = modell.tage[((ti + phasenStart - versatz[gi]) % len + len) % len];
      if (istFrei(code)) continue;
      const da = zeiten[code];
      const mappedId = mapping[code] || code;
      const zaehlbar = da && !ohneZeiten(da) && !ruhezeitAusgenommen(da);
      const dSt = zaehlbar ? dauerAm(d, da) : 0;
      dienstStundenJeGruppe[gi] += dSt;
      if (zaehlbar) {
        const { teile, nachtStunden } = dienstZeitAnteile(m, d, da);
        if (nachtStunden > 0 && (istWe || teile.some((t) => dow(t.datum) >= 5))) weNachtJeGruppe[gi] += 1;
        const p0 = gruppen[gi] && gruppen[gi][0];
        if (teile.some((t) => (p0 ? feiertagFuer(m, t.datum, p0) : feiertag(t.datum, land)))) feiJeGruppe[gi] += 1;
      } else {
        const p0 = gruppen[gi] && gruppen[gi][0];
        if (p0 ? feiertagFuer(m, d, p0) : istFei) feiJeGruppe[gi] += 1;
      }

      const aktiveGruppe = gruppen[gi].filter((p) => imDienst(p, d) && !ausgefallen.has(p.id) && (!mitAbw || !personAbwesend(abwJePerson, p.id, d)));
      besetztJeDienst.set(mappedId, (besetztJeDienst.get(mappedId) || 0) + aktiveGruppe.length);
      let plist = personenJeDienst.get(mappedId);
      if (!plist) { plist = []; personenJeDienst.set(mappedId, plist); }
      for (let pi = 0; pi < aktiveGruppe.length; pi++) plist.push(aktiveGruppe[pi]);
    }

    for (const key of modell.dienste) {
      const mappedId = mapping[key] || key;
      const bda = betriebsArten.get(mappedId);
      if (!bda) continue;
      const sollDirekt = mindestFuer(m, bda, d) || 0;
      const soll = sollDirekt > 0 ? sollDirekt : einheitsBedarfFuer(m, mappedId, d);
      if (sollDirekt <= 0 && soll > 0) einheitsBedarfGenutzt = true;
      const qualAnf = Object.entries(bda.mindestQual || {}).filter(([, n]) => n > 0);
      if (!(soll > 0) && !qualAnf.length) continue;
      bedarfVorhanden = true;
      slotsGesamt += 1;
      const ist = besetztJeDienst.get(mappedId) || 0;
      if (soll > 0) {
        if (ist === 0) leer += 1;
        if (ist < soll) unterdeckt += 1;
      }
      if (!kleingruppe && qualAnf.length) {
        const anwesend = personenJeDienst.get(mappedId) || [];
        for (const [qid, noetig] of qualAnf) {
          if (verdeckteQual.has(qid)) { verdeckteQualAnf += 1; continue; }
          sichtbareQualAnf += 1;
          const habt = anwesend.filter((p) => qualGueltig(m, p, qid, d)).length;
          if (habt < noetig) qualLuecken += 1;
        }
      }
    }
  }

  const deckungsgradPct = bedarfVorhanden && slotsGesamt > 0
    ? runden(((slotsGesamt - unterdeckt) / slotsGesamt) * 100)
    : null;
  const spanne = (arr) => (arr.length > 1 ? runden(Math.max(...arr) - Math.min(...arr)) : 0);
  const qualVerdecktKomplett = kleingruppe || (verdeckteQualAnf > 0 && sichtbareQualAnf === 0);

  return {
    bedarfVorhanden,
    einheitsBedarfGenutzt,
    slotsGesamt,
    unterdeckteSchichten: unterdeckt,
    leereSchichten: leer,
    qualifikationsLuecken: qualVerdecktKomplett ? null : qualLuecken,
    qualifikationsVerdeckt: verdeckteQual.size > 0,
    deckungsgradPct,
    dstTage,
    feiertageImHorizont,
    fairness: {
      stundenSpanne: spanne(dienstStundenJeGruppe),
      weNachtSpanne: spanne(weNachtJeGruppe),
      feiertagsSpanne: spanne(feiJeGruppe),
    },
  };
}

/** Perzentil (linear nächstliegend, sortiertes Array). */
function perzentil(sortiert, q) {
  if (!sortiert.length) return 0;
  const idx = Math.min(sortiert.length - 1, Math.max(0, Math.ceil(q * sortiert.length) - 1));
  return sortiert[idx];
}

/**
 * Reproduzierbarer Ausfall-Stresstest (`0/5/10/20/30 %`, `gleichmaessig`,
 * `seeded_welle` mit p50/p95 über feste Sub-Seeds sowie `kritische_quals`).
 * Gibt niemals Namen oder IDs einzelner Personen zurück!
 */
function ausfallSzenarioIntern(m, modell, zeiten, mapping, gruppen, versatz, tage, abwJePerson, optionen, vorab) {
  const seed = parseSeed(optionen.seed, STANDARD_SEED);
  const stufen = liste(optionen.stufen).length ? optionen.stufen : AUSFALL_STUFEN;
  const modi = liste(optionen.modi).length ? optionen.modi : ["gleichmaessig", "seeded_welle", "kritische_quals"];
  const subSeeds = Math.max(1, Math.min(40, Number(optionen.subSeeds) || 20));
  const mitAbw = optionen.mitAbwesenheiten !== false;
  const kleingruppe = Boolean(optionen.kleingruppe);
  const phasenStart = Number.isInteger(optionen.phasenStart) ? optionen.phasenStart : 0;
  const alleReg = vorab.alleReg;
  const R = vorab.R;
  const pruefTage = Array.isArray(optionen.pruefTage) && optionen.pruefTage.length ? optionen.pruefTage : [tage[0]];
  const kritIds = kritischeQualIds(m);
  const verdeckteQual = optionen.verdeckteQual instanceof Set
    ? optionen.verdeckteQual
    : (kleingruppe ? new Set(kritIds) : ermittleVerdeckteQuals(m, alleReg, kritIds, pruefTage, kleingruppeK(m)));
  const kritIdsSichtbar = kritIds.filter((q) => !verdeckteQual.has(q));
  const ergebnisse = [];

  if (!vorab.nutzbar) {
    let traegerFallback = null;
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
            const r = bewerteDeckung(m, modell, zeiten, mapping, gruppen, versatz, tage, abwJePerson, aus, mitAbw, kleingruppe, verdeckteQual, phasenStart);
            werte.push(r.unterdeckteSchichten);
            maxLeer = Math.max(maxLeer, r.leereSchichten);
            if (r.qualifikationsLuecken !== null) {
              qualAlleNull = false;
              maxQual = Math.max(maxQual, r.qualifikationsLuecken);
            }
          }
          werte.sort((a, b) => a - b);
          const p50 = perzentil(werte, 0.5);
          const p95 = perzentil(werte, 0.95);
          ergebnisse.push({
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
          ergebnisse.push({
            anteil, seed, modus, betroffenAnzahl: 0,
            unterdeckteSchichten: null,
            leereSchichten: null,
            qualLuecken: null,
            haltbar: null,
            hinweisKleingruppe: true,
          });
        } else {
          const aus = new Set();
          if (modus === "kritische_quals" && anteil > 0 && !kleingruppe && kritIdsSichtbar.length > 0) {
            if (!traegerFallback) {
              traegerFallback = alleReg.filter((p) => kritIdsSichtbar.some((q) => pruefTage.some((d) => imDienst(p, d) && qualGueltig(m, p, q, d))));
            }
            const n = Math.min(traegerFallback.length, Math.max(1, Math.round(traegerFallback.length * anteil)));
            traegerFallback.slice(0, n).forEach((p) => aus.add(p.id));
          } else if (anteil > 0) {
            let gewaehlt = 0;
            let runde = 0;
            while (gewaehlt < betroffenAnzahl && runde < alleReg.length) {
              for (let gi = 0; gi < gruppen.length && gewaehlt < betroffenAnzahl; gi++) {
                if (runde < gruppen[gi].length) {
                  aus.add(gruppen[gi][runde].id);
                  gewaehlt++;
                }
              }
              runde++;
            }
          }
          const r = bewerteDeckung(m, modell, zeiten, mapping, gruppen, versatz, tage, abwJePerson, aus, mitAbw, kleingruppe, verdeckteQual, phasenStart);
          ergebnisse.push({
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
    return ergebnisse;
  }

  const mischIdx = new Int32Array(R);
  const ausStamp = new Int32Array(R);
  const ausIdxBuf = new Int32Array(R);
  const besetztCur = new Int32Array(vorab.besetztBasis.length);
  const qualCur = vorab.Q > 0 ? new Int32Array(vorab.qualBasis.length) : new Int32Array(0);
  const gruppenOffsets = new Int32Array(gruppen.length);
  {
    let off = 0;
    for (let gi = 0; gi < gruppen.length; gi++) { gruppenOffsets[gi] = off; off += gruppen[gi].length; }
  }
  let runId = 0;
  let traegerIdx = null;

  for (const modus of modi) {
    for (const anteil of stufen) {
      const betroffenAnzahl = anteil <= 0 ? 0 : Math.min(R, Math.max(1, Math.round(R * anteil)));
      if (modus === "seeded_welle" && anteil > 0 && R > 0) {
        const werte = [];
        let maxLeer = 0;
        let maxQual = 0;
        let qualAlleNull = true;
        for (let s = 0; s < subSeeds; s++) {
          const rng = mulberry32(seed + Math.round(anteil * 1000) + s * 31);
          for (let i = 0; i < R; i++) mischIdx[i] = i;
          for (let i = R - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            const tmp = mischIdx[i];
            mischIdx[i] = mischIdx[j];
            mischIdx[j] = tmp;
          }
          if (runId >= 0x7fffffff) { ausStamp.fill(0); runId = 0; }
          runId += 1;
          let ausCount = 0;
          for (let k = 0; k < betroffenAnzahl; k++) {
            const idx = mischIdx[k];
            if (ausStamp[idx] !== runId) { ausStamp[idx] = runId; ausIdxBuf[ausCount++] = idx; }
          }
          const r = bewerteMitVorab(vorab, ausIdxBuf, ausCount, besetztCur, qualCur);
          werte.push(r.unterdeckteSchichten);
          maxLeer = Math.max(maxLeer, r.leereSchichten);
          if (r.qualifikationsLuecken !== null) {
            qualAlleNull = false;
            maxQual = Math.max(maxQual, r.qualifikationsLuecken);
          }
        }
        werte.sort((a, b) => a - b);
        const p50 = perzentil(werte, 0.5);
        const p95 = perzentil(werte, 0.95);
        ergebnisse.push({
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
        // B-11: Einzelträger (< k) einer kritischen Qualifikation niemals gezielt ausfallen lassen oder offenlegen.
        ergebnisse.push({
          anteil, seed, modus, betroffenAnzahl: 0,
          unterdeckteSchichten: null,
          leereSchichten: null,
          qualLuecken: null,
          haltbar: null,
          hinweisKleingruppe: true,
        });
      } else {
        if (runId >= 0x7fffffff) { ausStamp.fill(0); runId = 0; }
        runId += 1;
        let ausCount = 0;
        if (modus === "kritische_quals" && anteil > 0 && !kleingruppe && kritIdsSichtbar.length > 0) {
          if (!traegerIdx) {
            traegerIdx = [];
            for (let idx = 0; idx < R; idx++) {
              const p = alleReg[idx];
              if (kritIdsSichtbar.some((q) => pruefTage.some((d) => imDienst(p, d) && qualGueltig(m, p, q, d)))) {
                traegerIdx.push(idx);
              }
            }
          }
          const n = Math.min(traegerIdx.length, Math.max(1, Math.round(traegerIdx.length * anteil)));
          for (let k = 0; k < n; k++) {
            const idx = traegerIdx[k];
            if (ausStamp[idx] !== runId) { ausStamp[idx] = runId; ausIdxBuf[ausCount++] = idx; }
          }
        } else if (anteil > 0) {
          // Gleichmäßig stratifiziert über Gruppen nach sortierter person.id
          let gewaehlt = 0;
          let runde = 0;
          while (gewaehlt < betroffenAnzahl && runde < R) {
            for (let gi = 0; gi < gruppen.length && gewaehlt < betroffenAnzahl; gi++) {
              if (runde < gruppen[gi].length) {
                const idx = gruppenOffsets[gi] + runde;
                if (ausStamp[idx] !== runId) { ausStamp[idx] = runId; ausIdxBuf[ausCount++] = idx; }
                gewaehlt++;
              }
            }
            runde++;
          }
        }
        const r = bewerteMitVorab(vorab, ausIdxBuf, ausCount, besetztCur, qualCur);
        ergebnisse.push({
          anteil, seed, modus, betroffenAnzahl: ausCount,
          unterdeckteSchichten: r.unterdeckteSchichten,
          leereSchichten: r.leereSchichten,
          qualLuecken: r.qualifikationsLuecken,
          haltbar: r.leereSchichten === 0 && r.unterdeckteSchichten === 0,
          hinweisKleingruppe: kleingruppe || (modus === "kritische_quals" && verdeckteQual.size > 0),
        });
      }
    }
  }
  return ergebnisse;
}

export function ausfallSzenarioSeeded(m, modell, zeiten, mapping, gruppen, versatz, tage, abwJePerson, optionen = {}) {
  const mitAbw = optionen.mitAbwesenheiten !== false;
  const kleingruppe = Boolean(optionen.kleingruppe);
  const phasenStart = Number.isInteger(optionen.phasenStart) ? optionen.phasenStart : 0;
  const pruefTage = Array.isArray(optionen.pruefTage) && optionen.pruefTage.length ? optionen.pruefTage : [tage[0]];
  const alleReg = gruppen.flat();
  const kritIds = kritischeQualIds(m);
  const verdeckteQual = optionen.verdeckteQual instanceof Set
    ? optionen.verdeckteQual
    : (kleingruppe ? new Set(kritIds) : ermittleVerdeckteQuals(m, alleReg, kritIds, pruefTage, kleingruppeK(m)));
  const vorab = vorberechneDeckung(m, modell, zeiten, mapping, gruppen, versatz, tage, abwJePerson, mitAbw, kleingruppe, verdeckteQual, phasenStart);
  return ausfallSzenarioIntern(m, modell, zeiten, mapping, gruppen, versatz, tage, abwJePerson, { ...optionen, verdeckteQual, pruefTage }, vorab);
}

/** Berechnet optionale Kostenindikation ausschließlich bei belegten Kostendaten (mit Mitternachts-, Feiertags-, DST- und 23–06-Uhr-Split, B-10). */
function kostenIndikation(m, modell, zeiten, tage, versatz0 = 0, phasenStart = 0, bezugsPerson = null) {
  const e = (m && m.einstellungen) || {};
  const hatLohn = Number(e.stundenlohn) > 0;
  const hatZuschlag = !!(e.zuschlagsregeln && typeof e.zuschlagsregeln === "object" && Object.keys(e.zuschlagsregeln).length > 0);
  const hatBdStufen = Array.isArray(m && m.bereitschaftStufen) && m.bereitschaftStufen.length > 0;
  if (!hatLohn && !hatZuschlag && !hatBdStufen) {
    return { status: "nicht_bewertbar", grund: "Im Betrieb sind keine Stundensätze, Zuschlagsregeln oder Bereitschaftsstufen hinterlegt." };
  }
  const len = modell.tage.length;
  const land = m.bundesland || null;
  let nachtStunden = 0;
  let sonnStunden = 0;
  let feiStunden = 0;
  for (let ti = 0; ti < tage.length; ti++) {
    const d = tage[ti];
    const code = modell.tage[((ti + phasenStart - versatz0) % len + len) % len];
    if (istFrei(code)) continue;
    const da = zeiten[code];
    if (!da || ohneZeiten(da) || ruhezeitAusgenommen(da)) continue;
    const { teile, nachtStunden: nSt } = dienstZeitAnteile(m, d, da);
    nachtStunden += nSt;
    for (const teil of teile) {
      const std = teil.minuten / 60;
      const fei = bezugsPerson
        ? feiertagFuer(m, teil.datum, bezugsPerson)
        : feiertag(teil.datum, landFuerEinheit(m, da && da.einheitId) || land);
      if (fei) feiStunden += std;
      else if (dow(teil.datum) === 6) sonnStunden += std;
    }
  }
  const z = e.zuschlagsregeln || {};
  const satz = Number(e.stundenlohn) || 0;
  const zuschlagBetrag = satz > 0
    ? runden((nachtStunden * (Number(z.nachtPct) || 0) + sonnStunden * (Number(z.sonntagPct) || 0) + feiStunden * (Number(z.feiertagPct) || 0)) * satz / 100)
    : null;
  return {
    status: "gemessen",
    nachtStunden: runden(nachtStunden),
    sonntagsStunden: runden(sonnStunden),
    feiertagsStunden: runden(feiStunden),
    zuschlagEuro: zuschlagBetrag,
  };
}

/** Berechnet die Gruppen-Versätze deterministisch (identisch in Simulation und Übernahme). */
export function berechneGruppenVersatz(modell, gruppenAnzahl = Math.max(1, Number(modell && modell.gruppen) || 1)) {
  const len = Math.max(1, liste(modell && modell.tage).length);
  if (modell && modell.versatzTage > 0 && gruppenAnzahl > 1) {
    return Array.from({ length: gruppenAnzahl }, (_, i) => (i * modell.versatzTage) % len);
  }
  if (gruppenAnzahl > 1) {
    const vorschlag = versatzVorschlag(modell.tage, gruppenAnzahl);
    const schritt = Number.isInteger(vorschlag && vorschlag.versatzTage) && vorschlag.versatzTage > 0
      ? vorschlag.versatzTage
      : Math.max(1, Math.floor(len / gruppenAnzahl));
    return Array.from({ length: gruppenAnzahl }, (_, i) => (i * schritt) % len);
  }
  return [0];
}

/**
 * Vollzyklus-/Monats-/Quartals-/Jahressimulation eines Dienstmodellkandidaten
 * gegen den realen Betriebsbestand.
 */
export function simuliereDienstmodell(m, modell, optionen = {}) {
  const stichtag = gueltigesDatum(optionen.stichtag)
    ? optionen.stichtag : betriebstag(new Date());
  const horizont = HORIZONTE.includes(optionen.horizont) ? optionen.horizont : "vollzyklus";
  const seed = parseSeed(optionen.seed, STANDARD_SEED);
  const mitAbw = optionen.mitAbwesenheiten !== false;
  const len = Math.max(1, liste(modell && modell.tage).length);
  const anzahlTage = horizontTage(horizont, len, stichtag);
  const tage = Array.from({ length: anzahlTage }, (_, i) => addDays(stichtag, i));
  const von = tage[0];
  const bis = tage[tage.length - 1];

  const abbildung = modellAufBetriebAbbilden(modell, m.dienstarten, optionen.dienstMapping || null);
  const gruppenAnzahl = Math.max(1, Number(modell.gruppen) || 1);
  const verteilung = personenVerteilen(m, gruppenAnzahl, von, bis, optionen.verteilungsModus || "balanciert", optionen.manuelleZuordnung || null);
  const kSchwelle = kleingruppeK(m);
  const kleingruppe = verteilung.regulaer.length > 0 && verteilung.regulaer.length < kSchwelle;
  const pruefTage = bestandWechselTage(verteilung.regulaer, von, bis);
  const verdeckteQual = ermittleVerdeckteQuals(m, verteilung.regulaer, kritischeQualIds(m), pruefTage, kSchwelle);
  const phasenStart = phasenStartFuer(m, modell, stichtag);

  const versatz = berechneGruppenVersatz(modell, gruppenAnzahl);
  const versatz0 = versatz[0] || 0;
  const codeAm = (ti) => modell.tage[((ti + phasenStart - versatz0) % len + len) % len];

  const abwJePerson = new Map();
  if (mitAbw) {
    for (const a of liste(m.abwesenheiten)) {
      if (!abwesenheitAktiv(a) || !a.personId || !a.von || !a.bis || a.bis < von || a.von > bis) continue;
      let arr = abwJePerson.get(a.personId);
      if (!arr) { arr = []; abwJePerson.set(a.personId, arr); }
      arr.push(a);
    }
  }

  // Legalität & Ergonomie über den realen Horizont (DST-sicher mit dauerAm & ruhezeitStunden; P5: ruhezeitAusgenommen; B-13: § 4 ArbZG)
  const grenze = ruhezeitWirksam((m.einstellungen || {}).ruhezeit);
  let ruhezeitVerletzungen = 0;
  let tageUeberZehnStunden = 0;
  let pausenVerletzungen = 0;
  let wochenStundenSum = 0;
  let unpruefbar = 0;
  let freieWe = 0;
  for (let ti = 0; ti < tage.length; ti++) {
    const d = tage[ti];
    const code = codeAm(ti);
    if (istFrei(code)) continue;
    const da = abbildung.zeiten[code];
    if (!da || ohneZeiten(da)) { unpruefbar += 1; continue; }
    if (ruhezeitAusgenommen(da)) continue;
    if (!pauseGenuegt(da) && pausePflicht(pausenAnwesenheit(da)) > 0) pausenVerletzungen += 1;
    const st = dauerAm(d, da);
    wochenStundenSum += st;
    if (st > TAG_STUNDEN_MAX) tageUeberZehnStunden += 1;
    const nx = abbildung.zeiten[codeAm(ti + 1)];
    if (nx && !ohneZeiten(nx) && !ruhezeitAusgenommen(nx)) {
      if (ruhezeitStunden(d, da, nx) < grenze) ruhezeitVerletzungen += 1;
    }
  }
  const wochenstunden = runden((wochenStundenSum * 7) / Math.max(1, tage.length));
  const standVon = betrieblicheGrenzeStand(m, "bereitschaftsdienst", "hoechstArbeitszeitStunden", von);
  const standBis = betrieblicheGrenzeStand(m, "bereitschaftsdienst", "hoechstArbeitszeitStunden", bis);
  const para7GrundlageVorhanden = Boolean(
    standVon && standVon.zustand === "wirksam" && standVon.grundlage
    && standBis && standBis.zustand === "wirksam" && standBis.grundlage,
  );
  const konti = kontiKennzahlen({ tage: modell.tage, gruppen: gruppenAnzahl, versatzTage: modell.versatzTage || 0, dienste: modell.dienste }, abbildung.zeiten, { stichtag });
  const serieGrenze = Number((m.einstellungen || {}).maxFolge) || null;
  for (let ti = 0; ti + 1 < tage.length; ti++) {
    if (dow(tage[ti]) === 5 && istFrei(codeAm(ti)) && istFrei(codeAm(ti + 1))) freieWe += 1;
  }
  const freieWeProJahr = runden((freieWe / Math.max(1, tage.length)) * 365);

  const vorabDeckung = vorberechneDeckung(
    m, modell, abbildung.zeiten, abbildung.mapping,
    verteilung.gruppen, versatz, tage, abwJePerson, mitAbw, kleingruppe, verdeckteQual, phasenStart,
  );
  const deckung = vorabDeckung.nutzbar
    ? deckungAusZaehlern(vorabDeckung, vorabDeckung.unterdecktBasis, vorabDeckung.leerBasis, vorabDeckung.qualLueckenBasis)
    : bewerteDeckung(
      m, modell, abbildung.zeiten, abbildung.mapping,
      verteilung.gruppen, versatz, tage, abwJePerson, new Set(), mitAbw, kleingruppe, verdeckteQual, phasenStart,
    );
  const stresstest = ausfallSzenarioIntern(
    m, modell, abbildung.zeiten, abbildung.mapping,
    verteilung.gruppen, versatz, tage, abwJePerson,
    { seed, stufen: AUSFALL_STUFEN, modi: optionen.ausfallModi, subSeeds: optionen.subSeeds, mitAbwesenheiten: mitAbw, kleingruppe, verdeckteQual, pruefTage, phasenStart },
    vorabDeckung,
  );
  const kosten = kostenIndikation(m, modell, abbildung.zeiten, tage, versatz0, phasenStart, (verteilung.gruppen[0] && verteilung.gruppen[0][0]) || null);
  // Posten werden in P0-B bewusst nicht simuliert: Posten-Dienstarten (postenBesatzung)
  // hängen an realer Einheit, m.anker, m.abweichungen und dem Ist-Plan (posten.quelle);
  // objektbezogene Posten (m.objekte[].posten[]) benötigen eine Objekt-/Postenzuordnung
  // für umverteilte Kandidatengruppen, die im Simulator-Eingang fehlt.
  const postenNichtSimuliert = liste(m.dienstarten).filter((d) => d && d.posten === true).length;
  const objektPostenNichtSimuliert = liste(m.objekte).reduce(
    (sum, o) => sum + (o && Array.isArray(o.posten) ? o.posten.filter((p) => p && typeof p === "object" && !Array.isArray(p)).length : 0),
    0,
  );
  /** @type {string[]} */
  const postenAusschlussTeile = [];
  if (postenNichtSimuliert > 0) {
    postenAusschlussTeile.push(`${postenNichtSimuliert} Posten-Dienstart(en) (Einheiten-/Abweichungsbindung)`);
  }
  if (objektPostenNichtSimuliert > 0) {
    postenAusschlussTeile.push(`${objektPostenNichtSimuliert} objektbezogene(r) Posten (fehlende Objekt-/Postenzuordnung im Simulator-Eingang)`);
  }
  const postenNichtSimuliertGrund = postenAusschlussTeile.length
    ? `Nicht simuliert: ${postenAusschlussTeile.join(" und ")}. Keine Projektion des Ist-Postenplans auf umverteilte Kandidatengruppen.`
    : null;
  const sollRoh = Number((m.einstellungen || {}).sollWochenstunden);
  const sollWoche = Number.isFinite(sollRoh) && sollRoh > 0 ? sollRoh : null;
  const differenzSoll = sollWoche !== null ? runden(wochenstunden - sollWoche) : null;

  return {
    modellId: modell.id,
    modellName: modell.name,
    horizont,
    von,
    bis,
    tage: anzahlTage,
    seed,
    kleingruppeHinweis: kleingruppe,
    abbildung: {
      vollstaendig: abbildung.vollstaendig,
      fehlend: abbildung.fehlend,
      aufBetriebAbbildbar: abbildung.aufBetriebAbbildbar,
      betriebsFehlend: abbildung.betriebsFehlend,
    },
    zuordnung: {
      gruppenAnzahl,
      regulaerAnzahl: verteilung.regulaer.length,
      reserveAnzahl: verteilung.reserve.length,
      gesamtAktiv: verteilung.gesamt,
      gruppenGroessen: verteilung.gruppen.map((g) => g.length),
      versatz,
    },
    legalitaet: {
      ruhezeitGrenzeH: grenze,
      ruhezeitVerletzungen,
      tageUeberZehnStunden,
      pausenVerletzungen,
      wochenstunden,
      wochenstundenUeberschritten: wochenstunden > WOCHE_STUNDEN_MAX ? 1 : 0,
      serieGrenze,
      serieUeberschritten: serieGrenze !== null && konti.maxSerie > serieGrenze ? 1 : 0,
      nichtPruefbareDienste: unpruefbar,
      para7GrundlageVorhanden,
      rechtlicheVoraussetzungen: modell.rechtlicheVoraussetzungen || null,
    },
    besetzung: {
      status: deckung.bedarfVorhanden ? "gemessen" : "nicht_bewertbar",
      grund: deckung.bedarfVorhanden ? null : "Im Betrieb ist keine Mindestbesetzung für die Dienstarten dieses Modells hinterlegt.",
      einheitsBedarfGenutzt: deckung.einheitsBedarfGenutzt,
      postenNichtSimuliert,
      objektPostenNichtSimuliert,
      postenNichtSimuliertGrund,
      deckungsgradPct: deckung.deckungsgradPct,
      slotsGesamt: deckung.slotsGesamt,
      unterdeckteSchichten: deckung.unterdeckteSchichten,
      leereSchichten: deckung.leereSchichten,
      qualifikationsLuecken: deckung.qualifikationsLuecken,
      qualifikationsVerdeckt: deckung.qualifikationsVerdeckt,
      dstTage: deckung.dstTage,
      feiertageImHorizont: deckung.feiertageImHorizont,
    },
    ergonomie: {
      zyklusLaenge: len,
      maxSerie: konti.maxSerie,
      maxNacht: konti.maxNacht,
      rueckwaertswechsel: konti.rueckwaerts,
      einzeldienste: konti.einzel,
      freieWochenendenJahr: freieWeProJahr,
    },
    fairness: deckung.fairness,
    sollzeit: {
      status: sollWoche !== null ? "gemessen" : "nicht_bewertbar",
      grund: sollWoche !== null ? null : "Im Betrieb ist keine Soll-Wochenarbeitszeit hinterlegt.",
      modellWochenstunden: wochenstunden,
      sollWochenstunden: sollWoche,
      abweichungWochenstunden: differenzSoll,
      freischichtenVorschlagJahr: differenzSoll !== null && differenzSoll > 0.2
        ? Math.round((differenzSoll * 52) / 8)
        : (sollWoche !== null ? 0 : null),
    },
    kosten,
    stresstest,
  };
}
