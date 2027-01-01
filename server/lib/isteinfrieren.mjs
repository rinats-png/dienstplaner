/* ==========================================================================
   EINGEFRORENES IST ABGESCHLOSSENER MONATE (WP-16, Review H1)

   Das Ist eines Tages hängt nicht nur an Stempel und Erfassung (die der
   Abschluss sperrt), sondern auch am Plan: Ohne bestätigte Erfassung — und
   bei der Selbstauskunft „wie geplant" — zählt die Zeit der geplanten
   Dienstart (istZeitFuer), ihre Pause, die Abwesenheit und die
   Wochenstunden. Plan, Dienstarten und Abwesenheiten bleiben nach dem
   Abschluss bewusst änderbar (Korrekturen am Plan sollen möglich bleiben;
   Dienstarten gelten für alle Monate). Damit sich das Ist eines
   abgeschlossenen Monats trotzdem nicht ändert, friert der Abschluss es je
   Person und Tag ein:

     m.istEingefroren["personId|JJJJ-MM-TT"] =
       { d: Verweis auf die Dienstart, wie sie an dem Tag galt (Verzeichnis
         "*|JJJJ-MM"), std, e?: 1 (erfasst), p?: 1 (zur Prüfung) } — ein Dienst
       { a: [Abwesenheitsarten], pl?: 1 (geplant), w: Wochenstunden }
                                                      — eine Abwesenheit
   dazu je Person und Monat Soll, Zuschläge, Zugehörigkeit und je Betrieb und
   Monat Dienstarten, Lohnarten, Zuschlagsregeln (Schema 2, unten bei
   istEinfrieren; WP-16 Nachtrag H-neu-1/M-neu-2).

   Kein Eintrag: an dem Tag weder Dienst noch Abwesenheit. Gerechnet wird mit
   derselben Rechnung wie in der Oberfläche (istdaten.mjs, Schichtfolge und
   Posten wie personTag). Das Feld wird je Monat abgelegt (scherben.mjs)
   und gehört zu den Ist-Feldern des Abschlusses (monatsabschluss.mjs): in
   der Prüfsumme, über PUT nicht änderbar, beim Wiederöffnen verworfen,
   beim Wiederherstellen der heutige Stand. Für abgeschlossene Monate
   rechnen Stundenkonto, Lohnausgabe/DATEV, Zuschläge, Ausgleichszeitraum,
   Prüfungsansicht und Betriebsrat-Auswertung NUR damit (eingefrorenerTag).
   Sicht wie die Erfassung: Beschäftigte die eigenen, Betriebsrat keine,
   Schichtverantwortung eigene und Bereich (sicht.mjs).
   ========================================================================== */
import { synchron, vereinigtSchritte, monatsTeil } from "./nachgeben.mjs";
import { einheitAm, imDienst, einheitDienst, teilzeitDienst, landFuerEinheit, nachtAnteil, nachtschwelle, eintrittFehlt,
  planDienst, schichtmodellWirkungAm, imSchichtdienstAm, hatServerFolge,
  schichtmodellSnapshotLesen, mitSchichtmodellSnapshot } from "./fachpruefung.mjs";
import { between, dow, addDays, toMin, fenster, uhrsprung, uhrversatz, dim_, pad, dauerAm } from "./regelwerk.mjs";
import { zweiterAbschnittLage, ohneZeiten, nachtFenster, nachtAnteilMinuten, dauer } from "./schutzpruefung.mjs";
import { gewertet, abwHoechste, abwBezahlt, LOHNARTEN_STD, RECHEN_STAND, bereitschaftBegleitfelder, bereitschaftAusFreeze, bereitschaftKontoMinuten } from "./lohnrechnung.mjs";
import { zeitpunktAusWanduhr } from "./betriebszeit.mjs";
import { feiertag } from "./feiertage.mjs";
import { kontoAbAus, kontobasis, monatsende } from "./stundenkonto-beginn.mjs";
import { neustartIm } from "./beschaeftigung.mjs";
import { jahresAnfang, kontoImJahr, regelFuer, regelKurz, geraeumtVor, startsaldo, ERSTES_UEBERTRAG_JAHR } from "./stundenkonto-uebertrag.mjs";
import { buchungenSumme } from "./stundenkonto-buchungen.mjs";
import { bereitschaftIndex, bereitschaftKontoTage, bereitschaftMonatsMinuten } from "./modul-bereitschaftsdienst.mjs";
import { zuschlagsbasisRechnung, mitArbeitszeit, arbeitszeitAnteil } from "./zuschlagsbasis.mjs";
import { azvEintraege } from "./arbeitszeitverteilung.mjs";
import { sollMonat, sollZeitraum, gutschriftTag, sollServerAktiv } from "./monatssoll.mjs";
import { istZeitFuer, istStundenFuer, istGleichDa, pruefZeitFuer, ungeplanterDienst, istVerfuegbar, UNGEPLANT_NAME, zeitraumMonat } from "./istdaten.mjs";

export const IST_EINGEFROREN = "istEingefroren";

const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
/** JSON mit sortierten Objektschlüsseln (Inhalt statt Reihenfolge; Listen behalten ihre Reihenfolge). */
const stabilJson = (x) => (Array.isArray(x) ? `[${x.map(stabilJson).join(",")}]`
  : objekt(x) ? `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stabilJson(x[k])}`).join(",")}}`
    : JSON.stringify(x === undefined ? null : x));
const liste = (w) => (Array.isArray(w) ? w : []).filter((x) => x && typeof x === "object");

/** Hat die Dienstart eine Mindestbesetzung (ein Objekt)? Fehlt sie, ist das ein Befund („Mindestbesetzung fehlt"),
    kein stilles 0 im Bestand (Abnahme V4, A-4; Betreiberentscheidung 2026-11-13). */
export const mindestVorhanden = (da) => !!da && objekt(da.mindest);

/** Mindestbesetzung einer Dienstart als vier Zahlen — nur zum ANZEIGEN und Rechnen in der Oberfläche, nie
    zurückgeschrieben (sonst „reading 'fr'", A-4). Ein Altstand mit Text ("2") liest sich wie bisher als Zahl
    (Number), ohne gültigen Wert als 0; ob die Angabe fehlt, sagt mindestVorhanden. */
export function mindestWerte(da) {
  const md = mindestVorhanden(da) ? da.mindest : {};
  const z = (v) => { const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
    return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0; };
  return { mo_do: z(md.mo_do), fr: z(md.fr), sa: z(md.sa), so: z(md.so) };
}

/** Zustand eines gespeicherten Mindestbesetzungs-Felds: "ok" (ganze Zahl 0..999, als Altwert auch als Text "2"),
    "fehlt" (nicht vorhanden oder null) oder "ungueltig" (negativ, Kommazahl, über 999, kein Zahlwert, leer). */
export function mindestFeldStatus(v) {
  if (v === undefined || v === null) return "fehlt";
  if (typeof v === "number") return Number.isInteger(v) && v >= 0 && v <= 999 ? "ok" : "ungueltig";
  if (typeof v === "string") return /^\d{1,3}$/.test(v.trim()) ? "ok" : "ungueltig";
  return "ungueltig";
}

/** Felder der Mindestbesetzung, die fehlen oder ungültig sind (negativ, Kommazahl, über 999, kein Zahlwert) — alle
    vier, wenn `mindest` fehlt. Für den Befund „Mindestbesetzung fehlt/unvollständig/ungültig" in der Oberfläche;
    ändert nichts am gespeicherten Stand. */
export function mindestLuecken(da) {
  const md = mindestVorhanden(da) ? da.mindest : {};
  return ["mo_do", "fr", "sa", "so"].filter((k) => mindestFeldStatus(md[k]) !== "ok");
}

/** Nur die Felder, die einen Wert tragen, der ungültig ist (negativ, Kommazahl, über 999, kein Zahlwert). */
export function mindestUngueltig(da) {
  const md = mindestVorhanden(da) ? da.mindest : {};
  return ["mo_do", "fr", "sa", "so"].filter((k) => mindestFeldStatus(md[k]) === "ungueltig");
}

/** Mindestbesetzung eines Dienstes an einem Tag; ein Feiertag hebt sie an, senkt sie nie (C5).
    Mit `mindest` genau die bisherige Rechnung (auch für Altwerte als Text: Math.max wandelt "2" in 2) — Planung,
    Monatsabschluss und Prüfung bleiben gleich. Ohne `mindest` (Altstand, A-4) 0 statt Absturz; gemeldet wird das
    Fehlen von der Planungsreife und der Oberfläche, nicht hier. */
export function mindestFuer(m, da, d, einheitId = undefined) {
  if (!mindestVorhanden(da)) return 0;
  const w = dow(d);
  const md = da.mindest;
  const wt = w === 6 ? md.so : w === 5 ? md.sa : w === 4 ? md.fr : md.mo_do;
  const land = landFuerEinheit(m, einheitId ?? (da && da.einheitId));
  return Math.max(wt, feiertag(d, land) ? md.so : 0);
}

/** Ist der Bedarf einer Dienstart an einem Tag NICHT festgelegt (A-4, ABN-A4)? Ja, wenn `mindest` fehlt oder der
    Tageswert, den mindestFuer liest (am Feiertag auch der So-Wert), nach mindestFeldStatus nicht "ok" ist (fehlt,
    null, leer, negativ, Kommazahl, kein Zahlwert). 0 und ein Altwert als Text ("2") sind festgelegt. Nur für die
    Kennzeichnung in der Anzeige; mindestFuer und alles, was damit rechnet, bleiben unverändert. */
export function mindestTagOffen(m, da, d, einheitId = undefined) {
  if (!mindestVorhanden(da)) return true;
  const w = dow(d);
  const md = da.mindest;
  const feld = w === 6 ? "so" : w === 5 ? "sa" : w === 4 ? "fr" : "mo_do";
  if (mindestFeldStatus(md[feld]) !== "ok") return true;
  const land = landFuerEinheit(m, einheitId ?? (da && da.einheitId));
  return !!feiertag(d, land) && mindestFeldStatus(md.so) !== "ok";
}

/* Abwesenheiten je Person, einmal je Zwischenspeicher (merk) — sonst liefe jeder Tag jeder Person über die ganze Liste. */
const ABW_INDEX = Symbol("abwesenheiten je Person");
const LEERE_ABW = Object.freeze([]);
/** @type {readonly string[]} */
const LEERE_ARTEN = Object.freeze([]);
const POSTEN_QUELLE_INDEX = Symbol("posten je quelle");
const ABW_KEY_INDEX = Symbol("abweichungen je Person");
const EINHEIT_MONAT_INDEX = Symbol("einheitDienst je Monat und Einheit");

const LEER_MONAT_MAP = new Map();

function feldIstLeer(o) {
  for (const k in o) if (Object.prototype.hasOwnProperty.call(o, k)) return false;
  return true;
}

function monatsFeldJePerson(feldObj, mon, tageLen) {
  if (feldIstLeer(feldObj)) return LEER_MONAT_MAP;
  const byPerson = new Map();
  const c0 = mon.charCodeAt(0), c1 = mon.charCodeAt(1), c2 = mon.charCodeAt(2), c3 = mon.charCodeAt(3);
  const c4 = mon.charCodeAt(4), c5 = mon.charCodeAt(5), c6 = mon.charCodeAt(6);
  let lastPid = null;
  let lastArr = null;
  const ks = Object.keys(feldObj);
  for (let j = 0; j < ks.length; j += 1) {
    const k = ks[j];
    const sep = k.indexOf("|");
    if (sep < 0 || k.length !== sep + 11) continue;
    if (k.charCodeAt(sep + 1) !== c0 || k.charCodeAt(sep + 2) !== c1 || k.charCodeAt(sep + 3) !== c2
      || k.charCodeAt(sep + 4) !== c3 || k.charCodeAt(sep + 5) !== c4 || k.charCodeAt(sep + 6) !== c5
      || k.charCodeAt(sep + 7) !== c6 || k.charCodeAt(sep + 8) !== 45) continue;
    const d1 = k.charCodeAt(sep + 9) - 48;
    const d2 = k.charCodeAt(sep + 10) - 48;
    if (d1 < 0 || d1 > 3 || d2 < 0 || d2 > 9) continue;
    const tagIdx = d1 * 10 + d2 - 1;
    if (tagIdx < 0 || tagIdx >= tageLen) continue;
    const pid = k.slice(0, sep);
    let arr;
    if (pid === lastPid) {
      arr = lastArr;
    } else {
      arr = byPerson.get(pid);
      if (!arr) { arr = new Array(tageLen); byPerson.set(pid, arr); }
      lastPid = pid;
      lastArr = arr;
    }
    arr[tagIdx] = feldObj[k];
  }
  return byPerson.size ? byPerson : LEER_MONAT_MAP;
}

function feldAlleMonateJePerson(feldObj) {
  const byMonat = new Map();
  if (feldIstLeer(feldObj)) return byMonat;
  const tageLenByMon = new Map();
  let lastMon = "";
  let lastByPerson = null;
  let lastTageLen = 0;
  let lastPid = null;
  let lastArr = null;
  const ks = Object.keys(feldObj);
  for (let j = 0; j < ks.length; j += 1) {
    const k = ks[j];
    const sep = k.indexOf("|");
    if (sep < 0 || k.length !== sep + 11) continue;
    if (k.charCodeAt(sep + 5) !== 45 || k.charCodeAt(sep + 8) !== 45) continue;
    const y1 = k.charCodeAt(sep + 1) - 48;
    const y2 = k.charCodeAt(sep + 2) - 48;
    const y3 = k.charCodeAt(sep + 3) - 48;
    const y4 = k.charCodeAt(sep + 4) - 48;
    if ((y1 | y2 | y3 | y4) < 0 || y1 > 9 || y2 > 9 || y3 > 9 || y4 > 9) continue;
    const m1 = k.charCodeAt(sep + 6) - 48;
    const m2 = k.charCodeAt(sep + 7) - 48;
    if (m1 < 0 || m1 > 1 || m2 < 0 || m2 > 9) continue;
    const mo = m1 * 10 + m2;
    if (mo < 1 || mo > 12) continue;
    const d1 = k.charCodeAt(sep + 9) - 48;
    const d2 = k.charCodeAt(sep + 10) - 48;
    if (d1 < 0 || d1 > 3 || d2 < 0 || d2 > 9) continue;
    const tagIdx = d1 * 10 + d2 - 1;
    if (tagIdx < 0) continue;
    const mon = k.slice(sep + 1, sep + 8);
    let byPerson;
    let tageLen;
    if (mon === lastMon) {
      byPerson = lastByPerson;
      tageLen = lastTageLen;
    } else {
      byPerson = byMonat.get(mon);
      if (!byPerson) {
        byPerson = new Map();
        byMonat.set(mon, byPerson);
        tageLen = tageDes(mon).length;
        tageLenByMon.set(mon, tageLen);
      } else {
        tageLen = tageLenByMon.get(mon);
      }
      lastMon = mon;
      lastByPerson = byPerson;
      lastTageLen = tageLen;
      lastPid = null;
      lastArr = null;
    }
    if (tagIdx >= tageLen) continue;
    const pid = k.slice(0, sep);
    let arr;
    if (pid === lastPid) {
      arr = lastArr;
    } else {
      arr = byPerson.get(pid);
      if (!arr) { arr = new Array(tageLen); byPerson.set(pid, arr); }
      lastPid = pid;
      lastArr = arr;
    }
    arr[tagIdx] = feldObj[k];
  }
  return byMonat;
}

function einheitDienstMonat(m, mon, tage, eid, merk) {
  let entry = merk.get(EINHEIT_MONAT_INDEX);
  if (!entry || entry.einheiten !== m.einheiten || entry.zyklus !== m.zyklus || entry.anker !== m.anker) {
    entry = { einheiten: m.einheiten, zyklus: m.zyklus, anker: m.anker, jeMonat: new Map() };
    merk.set(EINHEIT_MONAT_INDEX, entry);
  }
  let jeEinheit = entry.jeMonat.get(mon);
  if (!jeEinheit) { jeEinheit = new Map(); entry.jeMonat.set(mon, jeEinheit); }
  let arr = jeEinheit.get(eid);
  if (!arr) {
    arr = new Array(tage.length);
    for (let i = 0; i < tage.length; i += 1) arr[i] = einheitDienst(m, eid, tage[i]);
    jeEinheit.set(eid, arr);
  }
  return arr;
}
function abweichungFuer(m, pid, d, merk) {
  const ab = m.abweichungen;
  if (!objekt(ab)) return undefined;
  if (typeof d === "string" && d.length >= 7 && !String(pid).includes("|")) {
    const teil = monatsTeil(ab, d.slice(0, 7));
    if (teil !== null) return teil[`${pid}|${d}`];
  }
  let entry = merk.get(ABW_KEY_INDEX);
  if (!entry || entry.quelle !== ab) {
    let anzahl = 0;
    for (const _k in ab) {
      if (!Object.prototype.hasOwnProperty.call(ab, _k)) continue;
      if (++anzahl > 20000) break;
    }
    if (anzahl === 0) {
      entry = { quelle: ab, leer: true, byPerson: null };
    } else if (anzahl <= 20000) {
      const byPerson = new Map();
      for (const k in ab) {
        if (!Object.prototype.hasOwnProperty.call(ab, k)) continue;
        const sep = k.lastIndexOf("|");
        if (sep < 0) continue;
        const pKey = k.slice(0, sep);
        const tag = k.slice(sep + 1);
        let jeTag = byPerson.get(pKey);
        if (!jeTag) { jeTag = new Map(); byPerson.set(pKey, jeTag); }
        jeTag.set(tag, ab[k]);
      }
      entry = { quelle: ab, leer: false, byPerson };
    } else {
      entry = { quelle: ab, leer: false, byPerson: null };
    }
    merk.set(ABW_KEY_INDEX, entry);
  }
  if (entry.leer) return undefined;
  if (entry.byPerson) {
    const jeTag = entry.byPerson.get(typeof pid === "string" ? pid : String(pid));
    return jeTag ? jeTag.get(d) : undefined;
  }
  return ab[`${pid}|${d}`];
}
function abwesenheitenVon(m, pid, merk) {
  let idx = merk.get(ABW_INDEX);
  if (!idx) {
    idx = new Map();
    for (const a of liste(m.abwesenheiten)) {
      const k = String(a.personId);
      if (!idx.has(k)) idx.set(k, []);
      idx.get(k).push(a);
    }
    merk.set(ABW_INDEX, idx);
  }
  return idx.get(typeof pid === "string" ? pid : String(pid)) || LEERE_ABW;
}
function postenKarteFuer(m, merk) {
  let entry = merk.get(POSTEN_QUELLE_INDEX);
  if (!entry || entry.quelle !== m.dienstarten) {
    const map = new Map();
    const ds = m.dienstarten;
    if (Array.isArray(ds)) {
      for (let i = 0; i < ds.length; i += 1) {
        const x = ds[i];
        if (x && typeof x === "object" && x.posten && !map.has(x.quelle)) map.set(x.quelle, x);
      }
    }
    entry = { quelle: ds, map };
    merk.set(POSTEN_QUELLE_INDEX, entry);
  }
  return entry.map;
}
function postenFuerQuelle(m, plan, merk) {
  return postenKarteFuer(m, merk).get(plan);
}
const abwesend = (m, pid, d, merk) => abwesenheitenVon(m, pid, merk).some((a) => a.von <= d && a.bis >= d);

/**
 * Postenbesetzung (vorher nur in src/App.jsx): manuelle Zuweisungen zählen
 * an, der Pool bleibt stabil. Ungeeignete werden während der Iteration
 * übersprungen, nicht vorher entfernt — dadurch verschiebt ein einzelner
 * Ausfall die Besatzung nur um eine Person. `merk` ist der Zwischenspeicher
 * des Aufrufers (Oberfläche: je Bestand).
 * @returns {Set<any>}
 */
export function postenBesatzung(m, eid, d, pid, merk = new Map()) {
  const k = `${eid}|${d}|${pid}`;
  if (merk.has(k)) return merk.get(k);
  const ab = objekt(m.abweichungen) ? m.abweichungen : {};
  const posten = liste(m.dienstarten).find((x) => x.id === pid);
  const soll = posten ? mindestFuer(m, posten, d, eid) : 0;
  const manuell = liste(m.personen).filter((p) => imDienst(p, d) && ab[`${p.id}|${d}`] === pid).map((p) => p.id);
  const rest = Math.max(0, soll - manuell.length);
  const out = new Set(manuell);
  if (rest === 0) { merk.set(k, out); return out; }
  const pool = liste(m.personen).filter((p) => imDienst(p, d) && einheitAm(p, d) === eid
      && imSchichtdienstAm(p, d) && p.funktion !== "Schichtleitung")
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  if (!pool.length) { merk.set(k, out); return out; }
  const start = Math.abs(between(m.anker, d)) % pool.length;
  const wirkung = schichtmodellWirkungAm(d, m);                                // AUS oder vor dem Stichtag (P2-27): wie bisher
  let n = 0;
  for (let i = 0; i < pool.length && n < rest; i++) {
    const p = pool[(start + i) % pool.length];
    if (abwesend(m, p.id, d, merk)) continue;
    if (ab[`${p.id}|${d}`] !== undefined) continue;
    // Teilzeitkräfte, die an diesem Tag nicht arbeiten, können den Posten nicht besetzen
    if (!wirkung) { if (p.springer || !teilzeitDienst(m, p, d, einheitDienst(m, eid, d))) continue; }
    /* IMP-6 Planwirkung: jede Person hat ihre eigene Folge — den Posten besetzt nur, wer an diesem Tag den
       Gruppendienst des Postens hat (ohne Modelle haben alle der Einheit dieselbe Folge: gleiche Auswahl). */
    else { const r = p.springer ? null : planDienst(m, p, d, eid); if (!r || (posten && r !== posten.quelle)) continue; }
    out.add(p.id); n++;
  }
  merk.set(k, out); return out;
}

/**
 * Der Tag einer Person nach Plan, wie ihn die Oberfläche (personTag) rechnet:
 * Schichtfolge mit Teilzeit, Abweichung, Posten, Abwesenheit. Außerhalb des
 * Beschäftigungsverhältnisses null.
 * @returns {null | {dienstId: any, plan: any, arten: readonly string[]}}
 */
export function planTag(m, p, d, merk = new Map()) {
  if (!imDienst(p, d)) return null;
  const eid = einheitAm(p, d);
  /* Schichtfolge mit Teilzeit (IMP-6: bei eingeschalteter Planwirkung das zugeordnete Modell; aus: wörtlich wie bisher). */
  const plan = planDienst(m, p, d, eid);
  const ab = abweichungFuer(m, p.id, d, merk);
  let basis = ab !== undefined ? (ab === "-" ? null : ab) : plan;
  if (ab === undefined && plan) {
    const po = postenFuerQuelle(m, plan, merk);
    if (po && postenBesatzung(m, eid, d, po.id, merk).has(p.id)) basis = po.id;
  }
  const abws = abwesenheitenVon(m, p.id, merk);
  /** @type {string[] | null} */
  let arten = null;
  if (abws.length) {
    for (let i = 0; i < abws.length; i += 1) {
      const a = abws[i];
      if (a.von <= d && a.bis >= d) {
        if (arten === null) arten = [String(a.art)];
        else arten.push(String(a.art));
      }
    }
  }
  const ausArten = arten === null ? LEERE_ARTEN : arten;
  return { dienstId: ausArten.length ? null : basis, plan, arten: ausArten };
}

function planTagSchnell(m, p, d, merk, pAbw, hatAbwIdx, tagIdx, mon, tage, wirkungMonat = null, pHatServerFolge = hatServerFolge(p)) {
  if (!imDienst(p, d)) return null;
  const eid = einheitAm(p, d);
  const wirkung = wirkungMonat === null ? schichtmodellWirkungAm(d, m) : wirkungMonat;
  const plan = !wirkung && !pHatServerFolge
    ? (eid && !p.springer && imSchichtdienstAm(p, d) ? teilzeitDienst(m, p, d, einheitDienstMonat(m, mon, tage, eid, merk)[tagIdx]) : null)
    : planDienst(m, p, d, eid);
  const ab = hatAbwIdx ? (pAbw ? pAbw[tagIdx] : undefined) : abweichungFuer(m, p.id, d, merk);
  let basis = ab !== undefined ? (ab === "-" ? null : ab) : plan;
  if (ab === undefined && plan) {
    const po = postenFuerQuelle(m, plan, merk);
    if (po && postenBesatzung(m, eid, d, po.id, merk).has(p.id)) basis = po.id;
  }
  const abws = abwesenheitenVon(m, p.id, merk);
  /** @type {string[] | null} */
  let arten = null;
  if (abws.length) {
    for (let i = 0; i < abws.length; i += 1) {
      const a = abws[i];
      if (a.von <= d && a.bis >= d) {
        if (arten === null) arten = [String(a.art)];
        else arten.push(String(a.art));
      }
    }
  }
  const ausArten = arten === null ? LEERE_ARTEN : arten;
  return { dienstId: ausArten.length ? null : basis, plan, arten: ausArten };
}

/** Die Dienstart, wie sie an dem Tag galt — ohne Besetzungsvorgaben (nur, was das Ist braucht). */
export function dienstKopie(da) {
  const aus = {};
  for (const [k, v] of Object.entries(da || {})) {
    if (v === undefined) continue;
    if (v === null || typeof v !== "object" || k === "zweiterAbschnitt") aus[k] = v;
  }
  return aus;
}

/* --------------------------------------------------------------------------
   MONATSRECHNUNG (eine Fassung für Oberfläche und Abschluss, WP-16 Nachtrag M-neu-2)

   Soll, Feiertag aus Sicht der Person, Nachtanteil und Zuschlagsanteile eines
   Tages — vorher nur in src/App.jsx. Der Abschluss friert ihre Ergebnisse ein;
   die Oberfläche rechnet offene Monate mit genau diesen Funktionen.
   -------------------------------------------------------------------------- */

/** Feiertag aus Sicht einer bestimmten Person an einem Tag (Bundesland ihres Standorts). */
export function feiertagFuer(m, datum, p) {
  return feiertag(datum, p ? landFuerEinheit(m, einheitAm(p, datum)) : m.bundesland);
}

/* Soll eines Monats und eines Zeitraums: die eine Rechenstelle ist monatssoll.mjs (nach Arbeitszeit- und Schichtmodell der Person;
   ohne Modell Wochenstunden / 5 je Werktag ohne Feiertag). Hier nur weitergereicht, damit Abschluss und Oberfläche dieselbe Fassung lesen. */
export { sollMonat, sollZeitraum };

/**
 * Nachtstunden an einem bestimmten Tag — mit der Sommerzeit. Der Sprungpunkt
 * liegt um 02:00 Ortszeit und damit immer innerhalb des Nachtfensters.
 */
/**
 * Exakter DST-Minutenversatz eines Abschnitts [von, bis) innerhalb des konfigurierten Nachtfensters.
 * Herbst (+60): doppelte Stunde [02:00, 03:00) wird voll mit dem Nachtfenster geschnitten (beim Überqueren von 02:00
 * wurde die erste Stunde 02:00–03:00 CEST vollständig geleistet). Frühjahr (−60): nur der vom Abschnitt überstrichene
 * Teil von [02:00, 03:00) wird mit dem Nachtfenster geschnitten.
 */
function nachtDstVersatz(von, bis, einst) {
  if (!(bis > von)) return 0;
  const f = nachtFenster(einst);
  const nv = toMin(f.von), nb = toMin(f.bis);
  if (nv === nb) return 0;
  const nachtSegs = nv > nb ? [[0, nb], [nv, 1440]] : [[nv, nb]];
  let summe = 0;
  const ersterTag = Math.floor(von / 1440);
  const letzterTag = Math.floor((bis - 1) / 1440);
  for (let t = ersterTag; t <= letzterTag; t++) {
    const sprung = uhrsprung(addDays("2000-01-01", t));
    if (!sprung) continue;
    const punkt = t * 1440 + 120;
    if (!(punkt > von && punkt < bis)) continue;
    const rVon = sprung > 0 ? 120 : Math.max(von, punkt) - t * 1440;
    const rBis = sprung > 0 ? 180 : Math.min(bis, punkt + 60) - t * 1440;
    let ueb = 0;
    for (const [a, b] of nachtSegs) ueb += Math.max(0, Math.min(rBis, b) - Math.max(rVon, a));
    summe += sprung > 0 ? ueb : -ueb;
  }
  return summe;
}
const NACHT_ANTEIL_AM_CACHE = new Map();
export function nachtAnteilAm(datum, d, einst) {
  if (d && !d.zweiterAbschnitt && typeof d.start === "string" && typeof d.ende === "string") {
    const k = `${datum}|${d.start}|${d.ende}|${(einst && einst.nachtVon) || ""}|${(einst && einst.nachtBis) || ""}`;
    const hit = NACHT_ANTEIL_AM_CACHE.get(k);
    if (hit !== undefined) return hit;
    const [von, bis] = fenster(datum, d);
    const versatz = nachtDstVersatz(von, bis, einst);
    const res = !versatz ? nachtAnteil(d, einst) : Math.max(0, Math.round((nachtAnteilMinuten(d, einst) + versatz) / 60 * 100) / 100);
    if (NACHT_ANTEIL_AM_CACHE.size > 4096) NACHT_ANTEIL_AM_CACHE.clear();
    NACHT_ANTEIL_AM_CACHE.set(k, res);
    return res;
  }
  const [von, bis] = fenster(datum, d);
  /* Geteilter Dienst: auch ein Uhrsprung im zweiten Abschnitt zählt, exakt auf [02:00, 03:00) ∩ Nachtfenster. */
  const z = zweiterAbschnittLage(d), basis = von - toMin(d.start);
  const versatz = nachtDstVersatz(von, bis, einst) + (z ? nachtDstVersatz(basis + z.von, basis + z.bis, einst) : 0);
  if (!versatz) return nachtAnteil(d, einst);
  return Math.max(0, Math.round((nachtAnteilMinuten(d, einst) + versatz) / 60 * 100) / 100);
}

/* --------------------------------------------------------------------------
   ZUSCHLÄGE IN DEN UMSTELLUNGSNÄCHTEN (WP-ZEIT, Teilpaket ZEIT-E / E6, Befund Z47)

   Bis Rechenstand 2 teilte tagesanteile einen Dienst an der Wanduhr-Mitternacht
   und zählte Wanduhr-Minuten: In der Nacht zum letzten Sonntag im Oktober
   (25 Stunden) fehlte dem Sonntag eine Stunde, im März (23 Stunden) bekam er
   eine zu viel — für Sonntags-, Feiertags- und Samstagsanteile. Die
   Nachtstunden rechneten schon richtig (nachtAnteilAm, uhrversatz).

   Ab Rechenstand 3 (lohnrechnung.mjs) rechnet tagesanteile mit Zeitpunkten:
   Beginn, Ende und die Mitternacht dazwischen werden in Europe/Berlin auf
   wirkliche Zeitpunkte abgebildet, die Minuten sind deren Abstand. Betriebs-
   zone ist ausschließlich Europe/Berlin (Betreiberentscheidung E1 a).

   Betreiberentscheidung 2026-11-14 (E6, bindend): Die Korrektur gilt für
   OFFENE Monate. Abgeschlossene Monate bleiben unverändert — sie rechnen aus
   dem Freeze (z) bzw. ohne eingefrorene Zuschläge (Schema 1) mit dem
   Rechenstand ihres Abschlusses (zuschlagStand); nichts wird still
   umgerechnet. Eine historische Korrektur geht nur über den kontrollierten
   Revisionsweg (Wiederöffnen mit Grund und neuer Abschluss, WP-16/WP-16c):
   Der neue Abschluss friert mit dem dann gültigen Rechenstand ein (rv).

   Die Abbildung Wanduhr → Zeitpunkt liegt seit ZEIT-P2 in betriebszeit.mjs (zeitpunktAusWanduhr).
   -------------------------------------------------------------------------- */
export const BETRIEBSZONE_ZUSCHLAEGE = "Europe/Berlin";
/** Rechenstand vor ZEIT-E: Kalendertage an der Wanduhr, ohne Zeitumstellung (abgeschlossene Altmonate). */
export const RECHEN_STAND_WANDUHR = 2;
/** Ab diesem Rechenstand zählen Zuschläge des zweiten Abschnitts eines geteilten Dienstes (E-6 D-1b, lohnrechnung.mjs Stand 4). */
export const RECHEN_STAND_GETEILT = 4;
/**
 * Der wirkliche Zeitpunkt (ms seit 1970, UTC) einer Wanduhrzeit in Europe/Berlin: Kalendertag `datum` plus
 * `minuten` (auch über 1440 hinaus, dann Folgetag). Rechnung und Auflösung der Lücke/Doppelstunde stehen in
 * betriebszeit.mjs (zeitpunktAusWanduhr); tagesanteile braucht nur Mitternachten.
 */
export const berlinZeitpunkt = (datum, minuten) => zeitpunktAusWanduhr(datum, minuten, BETRIEBSZONE_ZUSCHLAEGE);

/**
 * Zerlegt einen Dienst in Kalendertage (Nachtdienst Sa 21:30–So 07:15: anteilig Samstag und Sonntag).
 * Rechenstand ≥ 3: wirkliche Minuten je Kalendertag in Europe/Berlin (Zeitumstellung, Z47); darunter die
 * Wanduhr-Teilung von damals (nur für abgeschlossene Altmonate, zuschlagStand).
 */
const TAGESANTEILE_CACHE = new Map();
export function tagesanteile(datum, da, stand = RECHEN_STAND) {
  if (ohneZeiten(da)) return [];
  const cacheOk = typeof datum === "string" && typeof da.start === "string" && typeof da.ende === "string";
  const cacheKey = cacheOk ? `${datum}|${da.start}|${da.ende}|${stand < 3 ? 2 : 3}` : null;
  if (cacheKey !== null) {
    const hit = TAGESANTEILE_CACHE.get(cacheKey);
    if (hit !== undefined) return hit;
  }
  const s = toMin(da.start);
  let e = toMin(da.ende);
  if (e <= s) e += 1440;
  const out = [];
  if (stand < 3) {
    const ersterTeil = Math.min(e, 1440) - s;
    if (ersterTeil > 0) out.push(Object.freeze({ datum, minuten: ersterTeil }));
    if (e > 1440) out.push(Object.freeze({ datum: addDays(datum, 1), minuten: e - 1440 }));
    if (cacheKey !== null) {
      if (TAGESANTEILE_CACHE.size > 4096) TAGESANTEILE_CACHE.clear();
      const fest = Object.freeze(out);
      TAGESANTEILE_CACHE.set(cacheKey, fest);
      return fest;
    }
    return out;
  }
  /* Beginn als Zeitpunkt ab der (immer eindeutigen) Mitternacht des Tages, Ende = Beginn + wirkliche Dauer — dieselbe
     Dauer wie bruttoAm/dauerAm (Lohn), auch wenn Beginn oder Ende in der Frühjahrslücke bzw. der doppelten
     Herbststunde liegen (Z22 offen). Für jede eindeutige Wanduhrzeit ist das genau berlinZeitpunkt(datum, s|e).
     Beginn GENAU 02:00 am Umstellungstag: uhrversatz zählt den Sprung dann nicht in die Dauer (Beginn gilt als
     nach dem Sprung), also zählt er hier in den Abstand zur Mitternacht (von + 1: Sprungpunkt ≤ Beginn). Sonst
     lag der Beginn im Herbst eine Stunde zu früh (25.10. 02:00–00:30: Folgetag −30 Min.) und im Frühjahr eine
     Stunde zu spät (29.03. 02:00–00:00: 60 Min. fielen weg). Die Teile ergeben immer die Gesamtdauer. */
  const [von, bis] = fenster(datum, da);
  const dauer = bis - von + uhrversatz(von, bis);
  const a = berlinZeitpunkt(datum, 0) + (s + uhrversatz(von - s, von + 1)) * 60000;
  const mitternacht = berlinZeitpunkt(datum, 1440);
  const ersterTeil = Math.max(0, Math.min(dauer, Math.round((mitternacht - a) / 60000)));
  if (ersterTeil > 0) out.push(Object.freeze({ datum, minuten: ersterTeil }));
  if (dauer - ersterTeil > 0) out.push(Object.freeze({ datum: addDays(datum, 1), minuten: dauer - ersterTeil }));
  if (cacheKey !== null) {
    if (TAGESANTEILE_CACHE.size > 4096) TAGESANTEILE_CACHE.clear();
    const fest = Object.freeze(out);
    TAGESANTEILE_CACHE.set(cacheKey, fest);
    return fest;
  }
  return out;
}

/**
 * Mit welchem Rechenstand die Zuschlagsanteile eines Monats gerechnet werden: offen der heutige (RECHEN_STAND);
 * abgeschlossen der des Abschlusses (`rv` im Verzeichnis) — ohne Angabe (Schema 1/2, vor ZEIT-E) die Wanduhr-
 * Teilung. Bei Schema ≥ 2 gelten ohnehin die eingefrorenen Zuschläge (z); das hier betrifft nur Altabschlüsse,
 * die keine haben. So ändert ZEIT-E keinen abgeschlossenen Monat (Betreiberentscheidung E6).
 */
export function zuschlagStand(m, mon) {
  const st = freezeStatus(m, mon);
  if (!st) return RECHEN_STAND;
  const w = objekt(m[IST_EINGEFROREN]) ? m[IST_EINGEFROREN] : {};
  const b = w[betriebsSchluessel(mon)];
  const rv = objekt(b) ? b.rv : undefined;
  return Number.isInteger(rv) && rv >= 3 && rv <= RECHEN_STAND ? rv : RECHEN_STAND_WANDUHR;
}

const UHR_VON_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const UHR_BIS_RE = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;
const SA_FENSTER_OFFEN = Symbol("samstagFensterOffen");

/**
 * Explizite Samstags-Zeitfenster [vonMin, bisMin] aus den Zuschlagsregeln des Betriebs (bzw. des eingefrorenen Monats).
 * Fehlt ein explizites Fenster (von/bis) auf einer maßgeblichen Samstagsregel oder gibt es keine Samstagsregel, liefert
 * die Funktion null — dann zählt rückwärtskompatibel der gesamte Samstag (00:00–24:00 Uhr).
 * @returns {Array<[number, number]> | null}
 */
function samstagSegmente(m, d) {
  const ym = typeof d === "string" && d.length >= 7 ? d.slice(0, 7) : "";
  const fb = ym && m && objekt(m.monatsabschluss) ? eingefrorenerBetrieb(m, ym) : undefined;
  const roh = fb && Array.isArray(fb.zs) ? fb.zs : (m && Array.isArray(m.zuschlaege) ? m.zuschlaege : null);
  if (!roh || !roh.length) return null;
  let hatAktiv = false;
  for (let i = 0; i < roh.length; i += 1) {
    const z = roh[i];
    if (objekt(z) && z.art === "samstag" && z.aktiv === true) { hatAktiv = true; break; }
  }
  /** @type {Array<[number, number]> | null} */
  let segs = null;
  for (let i = 0; i < roh.length; i += 1) {
    const z = roh[i];
    if (!objekt(z) || z.art !== "samstag") continue;
    if (hatAktiv && z.aktiv !== true) continue;
    if (typeof z.von !== "string" || !UHR_VON_RE.test(z.von) || typeof z.bis !== "string" || !UHR_BIS_RE.test(z.bis)) {
      return null;
    }
    const v = toMin(z.von);
    const b = z.bis === "24:00" ? 1440 : toMin(z.bis);
    if (!segs) segs = [];
    if (v < b) segs.push([v, b]);
    else if (v > b) {
      if (b > 0) segs.push([0, b]);
      segs.push([v, 1440]);
    }
  }
  if (!segs) return null;
  if (segs.length > 1) {
    segs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const ver = [segs[0]];
    for (let i = 1; i < segs.length; i += 1) {
      const l = ver[ver.length - 1], c = segs[i];
      if (c[0] <= l[1]) l[1] = Math.max(l[1], c[1]);
      else ver.push(c);
    }
    return ver;
  }
  return segs;
}

/** Überlappungsminuten eines Samstag-Tagesanteils `teil` mit den expliziten Samstagsfenstern `segs`. */
function samstagTeilMinuten(tag, x, teil, segs, stand) {
  const s = toMin(x.start);
  let e = toMin(x.ende);
  if (e <= s) e += 1440;
  const tVon = teil.datum === tag ? s : 0;
  const tBis = teil.datum === tag ? Math.min(e, 1440) : e - 1440;
  let min = 0;
  for (let i = 0; i < segs.length; i += 1) {
    const uVon = Math.max(tVon, segs[i][0]);
    const uBis = Math.min(tBis, segs[i][1]);
    if (uBis > uVon) {
      min += stand >= 3
        ? Math.max(0, Math.round((berlinZeitpunkt(teil.datum, uBis) - berlinZeitpunkt(teil.datum, uVon)) / 60000))
        : uBis - uVon;
    }
  }
  return Math.min(teil.minuten, min);
}

/**
 * Nacht-, Sonn-, Feiertags- und Samstagsanteile eines Diensttages auf r aufaddieren (zuschlagStunden).
 * W9-Lohn 4: `zb` (Zuschlagsbasis, zuschlagsbasis.mjs) — Arten mit Arbeitszeit bekommen den Tagesanteil mal
 * (Dauer − Pause) / Dauer. Ohne `zb` (Vorgabe) die Anwesenheit wie bisher, ohne jede Umrechnung.
 */
export function zuschlagTagAddieren(m, p, d, da, r, stand = RECHEN_STAND, zb = null) {
  const t = zb ? { nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 } : r;
  let minuten = 0;
  /** @type {any} */
  let saSegs = SA_FENSTER_OFFEN;
  const abschnitt = (tag, x) => {
    /* Je Abschnitt genau dessen Nachtanteil: nachtAnteil zählt seit W56 (Review Nr. 6) den zweiten Abschnitt mit — hier
       steht er unten mit eigener Lage und Rechenstand, Altstände (vor D-1b) ohne ihn. */
    const nurDieser = x && x.zweiterAbschnitt !== undefined ? { ...x, zweiterAbschnitt: undefined } : x;
    t.nacht += nachtAnteilAm(tag, nurDieser, m.einstellungen);
    for (const teil of tagesanteile(tag, x, stand)) {
      minuten += teil.minuten;
      const std = teil.minuten / 60;
      const w = dow(teil.datum);
      if (feiertagFuer(m, teil.datum, p)) t.feiertag += std;
      else if (w === 6) t.sonntag += std;
      else if (w === 5) {
        if (saSegs === SA_FENSTER_OFFEN) saSegs = samstagSegmente(m, d);
        t.samstag += saSegs ? samstagTeilMinuten(tag, x, teil, saSegs, stand) / 60 : std;
      }
    }
  };
  abschnitt(d, da);
  /* Geteilter Dienst (E-6 D-1b): der zweite Abschnitt mit eigener Lage, ab dem heutigen Rechenstand. Altabschlüsse
     rechnen mit dem Stand ihres Abschlusses (zuschlagStand) und bleiben unverändert; Schema 2 liest ohnehin z. */
  const z = stand >= RECHEN_STAND_GETEILT ? zweiterAbschnittLage(da) : null;
  if (z) abschnitt(z.von >= 1440 ? addDays(d, 1) : d, { start: da.zweiterAbschnitt.start, ende: da.zweiterAbschnitt.ende, pause: 0 });
  if (!zb) return;
  const anteil = arbeitszeitAnteil(minuten, da.pause);
  for (const k of ["nacht", "sonntag", "feiertag", "samstag"]) r[k] += mitArbeitszeit(zb, k) ? t[k] * anteil : t[k];
}

/* --------------------------------------------------------------------------
   ZUSCHLÄGE NACH BESTÄTIGTEN IST-ZEITEN (Betreiberentscheidung 13.12. Nr. 5B; RECHEN_STAND 5)

   Bis Rechenstand 4 lagen alle Zuschlagsanteile auf den Zeiten der GEPLANTEN Dienstart — auch wenn eine bestätigte
   Ist-Zeit anders lag (später Beginn, längerer Dienst, andere Pause). Ab Rechenstand 5:
     - Nacht, Sonntag, Feiertag (ZUSCHLAG_IST_ARTEN; § 3b EStG setzt tatsächlich geleistete Arbeit voraus) liegen auf
       der BESTÄTIGTEN Ist-Zeit des Tages (Beginn, Ende, Pause, zweiter Abschnitt wie pruefZeitFuer). Mitternacht,
       Feiertagsgrenze und Zeitumstellung rechnet tagesanteile wie bisher, nur mit der Lage der Ist-Zeit.
     - Ohne bestätigte Ist-Zeit bleibt die Planlage (bisheriges Verhalten) — gekennzeichnet: „plan“ (nichts erfasst)
       oder „vorlaeufig“ (erfasst, nicht bestätigt). Nichts fällt still weg.
     - Samstag bleibt auf der Planlage (ZUSCHLAG_PLAN_ARTEN): kein § 3b-Zuschlag, rein vertraglich/tariflich; ob die
       Regel des Betriebs Plan oder Ist meint, ist fachlich nicht festgelegt — bisheriges Verhalten, gekennzeichnet.
   Herkunft je Art (`zh` im Monatseintrag des Freeze, `herkunft` in der Oberfläche): die Stunden, die NICHT auf einer
   bestätigten Ist-Zeit beruhen, getrennt nach „plan“ und „vorlaeufig“. Steuerliche Behandlung rechnet CENTRIC nicht;
   die Herkunft ist die Grundlage für die Prüfung im Lohnbüro. Abgeschlossene Monate behalten z und ihren Rechenstand
   (rv); ein Altabschluss ohne z rechnet mit seinem Stand (< 5) wie damals — nichts wird rückwirkend umgerechnet.
   -------------------------------------------------------------------------- */
/** Ab diesem Rechenstand liegen Nacht-, Sonntags- und Feiertagsanteile auf der bestätigten Ist-Zeit. */
export const RECHEN_STAND_IST = 5;
export const ZUSCHLAG_IST_ARTEN = Object.freeze(["nacht", "sonntag", "feiertag"]);
export const ZUSCHLAG_PLAN_ARTEN = Object.freeze(["samstag"]);
const ZUSCHLAG_ARTEN4 = ["nacht", "sonntag", "feiertag", "samstag"];
const nullZ = () => ({ nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 });
/** Leere Herkunft: Stunden je Art, die nicht auf einer bestätigten Ist-Zeit beruhen. */
export const zuschlagHerkunftLeer = () => ({ plan: nullZ(), vorlaeufig: nullZ() });

/**
 * Wie zuschlagTagAddieren, mit der Grundlage je Art (Rechenstand ≥ 5): Nacht/Sonntag/Feiertag aus der bestätigten
 * Ist-Zeit, Samstag und Tage ohne bestätigte Ist-Zeit aus der Planlage. `herkunft` (optional) sammelt, was nicht auf
 * bestätigtem Ist beruht. Unter Rechenstand 5 genau zuschlagTagAddieren (Altabschlüsse unverändert).
 * @returns {"bestaetigt"|"vorlaeufig"|"plan"} Grundlage des Tages
 */
export function zuschlagTagNachGrundlage(m, p, d, da, r, stand = RECHEN_STAND, zb = null, herkunft = null) {
  const e = m && objekt(m.erfassung) ? m.erfassung[`${p.id}|${d}`] : null;
  const ist = objekt(e) && e.bestaetigt === true ? pruefZeitFuer(m, p, d, da) : null;
  const quelle = ist ? "bestaetigt" : objekt(e) ? "vorlaeufig" : "plan";
  if (stand < RECHEN_STAND_IST) { zuschlagTagAddieren(m, p, d, da, r, stand, zb); return quelle; }
  const plan = nullZ();
  zuschlagTagAddieren(m, p, d, da, plan, stand, zb);
  let nachIst = plan;
  /* Nur die Lage der Ist-Zeit: ein einziges gestempeltes Paar eines geteilten Dienstes bleibt ein Abschnitt. Der Kalendertag
     des Ist-Beginns: der Schichttag, der Folgetag (geplant Sa 22:00, bestätigt ab 00:15) oder der Vortag (geplant 00:00,
     bestätigt ab 23:45) — je nachdem, welcher Beginn dem geplanten am nächsten liegt (istBeginnTag). Der zweite Abschnitt
     liegt relativ zum Beginn (zweiterAbschnittLage) und wandert mit. */
  if (ist) {
    const gleichePause = ist.pause === da.pause
      || (Number.isFinite(Number(ist.pause ?? 0)) && Number.isFinite(Number(da.pause ?? 0)) && Number(ist.pause ?? 0) === Number(da.pause ?? 0));
    if (ist.start === da.start && ist.ende === da.ende && gleichePause && !ist.zweiterAbschnitt && !da.zweiterAbschnitt) {
      nachIst = plan;
    } else {
      nachIst = nullZ();
      zuschlagTagAddieren(m, p, istBeginnTag(d, da, ist), { start: ist.start, ende: ist.ende, pause: ist.pause, zweiterAbschnitt: ist.zweiterAbschnitt }, nachIst, stand, zb);
    }
  }
  for (const k of ZUSCHLAG_ARTEN4) {
    const aufIst = ZUSCHLAG_IST_ARTEN.includes(k);
    const v = aufIst ? nachIst[k] : plan[k];
    r[k] += v;
    if (!herkunft || !v) continue;
    const q = aufIst ? quelle : "plan";
    if (q !== "bestaetigt") herkunft[q][k] += v;
  }
  return quelle;
}

/**
 * Kalendertag, an dem eine bestätigte Ist-Zeit beginnt (5B, Gegenprüfung 1). Die Erfassung trägt nur Uhrzeiten am Schichttag;
 * gewählt wird unter Vortag, Schichttag und Folgetag der Beginn mit dem kleinsten Abstand zum geplanten Beginn (bei
 * Gleichstand der Schichttag). Ohne geplante Uhrzeit der Schichttag.
 */
export function istBeginnTag(d, da, ist) {
  const UHR = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!da || !ist || !UHR.test(String(da.start)) || !UHR.test(String(ist.start))) return d;
  const plan = toMin(da.start), beginn = toMin(ist.start);
  let best = 0;
  for (const k of [-1, 1]) if (Math.abs(beginn + k * 1440 - plan) < Math.abs(beginn + best * 1440 - plan)) best = k;
  return best ? addDays(d, best) : d;
}

/** Herkunft kompakt für den Freeze: { p: [4], v: [4] } nur mit Werten, sonst null. */
export function herkunftKompakt(h) {
  const reihe = (x) => ZUSCHLAG_ARTEN4.map((k) => r2(x[k]));
  const p = reihe(h.plan), v = reihe(h.vorlaeufig);
  const hat = (a) => a.some((x) => x !== 0);
  return hat(p) || hat(v) ? { ...(hat(p) ? { p } : {}), ...(hat(v) ? { v } : {}) } : null;
}

/* --------------------------------------------------------------------------
   EINFRIEREN — kompakt und versioniert (WP-16 Nachtrag H-neu-1, M-neu-2)

   Schema 2 (FREEZE_SCHEMA) in m.istEingefroren, alle Schlüssel „…|JJJJ-MM[-TT]"
   (damit gelten Prüfsumme, PUT-Sperre, Wiederöffnen, Wiederherstellen,
   Monatsablage und Löschfrist unverändert):

     "*|JJJJ-MM"      Betrieb, einmal je Monat:
                      { v: 2, da: { ref: Dienstart wie am Abschluss },
                        la: Lohnarten, zs: Zuschlagsregeln }
     "pid|JJJJ-MM"    Person, einmal je Monat:
                      { s: Soll, z: [Nacht, Sonntag, Feiertag, Samstag],
                        nn: Nachtdienste, i: 1 (im Monat mindestens 1 Tag im Dienst, A-5 Variante A; historische Alt-Freezes können 0 tragen), u: Einheit }
     "pid|JJJJ-MM-TT" Tag: { d: ref, std, e?, p?, u? }  Dienst
                           { a, pl?, w, u? }            Abwesenheit

   Ein Tag verweist auf die Dienstart im Verzeichnis des Monats (Schema 1: je
   Tag eine volle Kopie, ~266 B je Personentag). `u` am Tag nur, wenn die
   Einheit von der des Monats abweicht (Versetzung im Monat).
   Schema 1 (ohne "*|…", Tag mit `da`) bleibt lesbar.

   SCHEMA 3 (WP-16, Nachtrag dritter Opus-Delta-Review H-1/M-1/N-d) — dazu:
     "*|JJJJ-MM"   la: die WIRKSAMEN Lohnarten (eigene oder LOHNARTEN_STD, nie
                   null), zs: Zuschlagsregeln ([] statt null), rv: Rechenstand
                   (RECHEN_STAND), vo: Vormonate des Jahres, die beim Abschluss
                   offen waren (das Konto rechnet mit ihnen, wie sie damals waren)
     "pid|JJJJ-MM" g/gg/ig: geleistet, gutgeschrieben, Ist gesamt (wie
                   istStunden der Oberfläche), k: Stundenkonto zum Monatsende
                   (Übertrag `ue` + alle Monate des Jahres bis hierher, wie sie
                   zum Abschluss galten; null = nicht rechenbar), br:
                   [Bereitschaft, Ruf] in Stunden, nm: [Personalnummer,
                   Nachname, Vorname] für die Lohnausgabe.
   Damit liest die Lohnausgabe (DATEV) eines abgeschlossenen Monats NUR den
   Freeze (datevAusFreeze) — Übertrag, Vormonate, Personalstamm und
   Code-Konstanten ändern sie nicht mehr. Fail-closed (freezeStatus): fehlt
   bei Schema ≥ 2 das Verzeichnis oder der Monatseintrag einer Person, ist
   die Version unbekannt oder zu neu, oder verweist ein Tag ins Leere, ist das
   Ist „nicht verfügbar" (abschlussLuecke) — nie still 0 h oder live gerechnet.
   Schema 1 und 2 bleiben lesbar, sind aber als „nicht reproduzierbar"
   gekennzeichnet (Soll, Zuschläge oder Konto dort teils live).

   NACHTRAG VIERTER OPUS-DELTA-REVIEW (WP-16, A-1/N-1) — ohne neue Version:
     "*|JJJJ-MM"   vs: { Vormonat: Kennung des Abschlusses } — die Vormonate des
                   Jahres, die beim Abschluss abgeschlossen waren, mit dem Stand,
                   aus dem das Konto gerechnet ist. Wird ein Vormonat später
                   wiederöffnet und neu abgeschlossen (neue Kennung), sagt die
                   Lohnausgabe „Vormonat nach dem Abschluss geändert“, und der
                   Lohnexport braucht die ausdrückliche Überstimmung.
     br            Bereitschaft/Ruf aus dem eingefrorenen Ist des Tages (std:
                   Sommerzeit, erfasste Zeit) statt aus der Plandauer
                   (RECHEN_STAND 2).
   -------------------------------------------------------------------------- */
export const FREEZE_SCHEMA = 3;
const TAG_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONAT_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export const betriebsSchluessel = (monat) => `*|${monat}`;
/** Ein Schlüssel ohne Personenbezug (Verzeichnis und Einstellungen des Betriebs). */
export const istBetriebsSchluessel = (k) => String(k).startsWith("*|");
/** Ein Schlüssel je Person und Tag (nicht je Monat, nicht Betrieb). */
export const istTagesSchluessel = (k) => !istBetriebsSchluessel(k) && TAG_RE.test(String(k).split("|")[1] || "");
/** Ein Schlüssel je Person und Monat. */
export const istMonatsSchluessel = (k) => !istBetriebsSchluessel(k) && MONAT_RE.test(String(k).split("|")[1] || "");

const TAGE_DES_CACHE = new Map();
const tageDes = (monat) => {
  let aus = TAGE_DES_CACHE.get(monat);
  if (aus) return aus;
  const [j, mo] = monat.split("-").map(Number);
  const n = new Date(Date.UTC(j, mo, 0)).getUTCDate();
  aus = new Array(n);
  for (let d = `${monat}-01`, i = 0; i < n; i++, d = addDays(d, 1)) aus[i] = d;
  if (TAGE_DES_CACHE.size > 4096) TAGE_DES_CACHE.clear();
  TAGE_DES_CACHE.set(monat, aus);
  return aus;
};
const r2 = (x) => Math.round(x * 100) / 100;

/**
 * Das Ist eines Monats je Person und Tag einfrieren (am gespeicherten,
 * vollständigen Betrieb) — dazu je Person Soll, Zuschläge, Zugehörigkeit und
 * je Betrieb Dienstarten, Lohnarten und Zuschlagsregeln.
 * @returns {Record<string, object>}
 */
export function istEinfrieren(m, monat) {
  return synchron(istEinfrierenSchritte(m, monat));
}

function* mitSchalterSchritte(snap, it) {
  let fertig = false;
  try {
    let r = mitSchichtmodellSnapshot(snap, () => it.next());
    while (!r.done) {
      yield r.value;
      r = mitSchichtmodellSnapshot(snap, () => it.next());
    }
    fertig = true;
    return r.value;
  } finally {
    if (!fertig && typeof it.return === "function") mitSchichtmodellSnapshot(snap, () => it.return());
  }
}

/**
 * Dasselbe als Schritte (W139, lib/nachgeben.mjs): `yield` nach jeder Person in beiden Gängen und nach jedem Monat
 * des Kontos — für inHaeppchen. Dieselben Schritte in derselben Reihenfolge (Verzeichnis der Dienste, Gedächtnis).
 * @returns {Generator<void, Record<string, object>, void>}
 */
export function* istEinfrierenSchritte(m, monat) {
  /* P2-12 (Variante B): nur ein echter Monat „JJJJ-MM" (01–12) — „2026-13" würde sonst still in den Folgemonat rollen. */
  if (typeof monat !== "string" || !MONAT_RE.test(monat)) throw new RangeError(`Ungültiger Monat: ${String(monat)}`);
  const schalterSnap = schichtmodellSnapshotLesen();
  const merk = new Map();
  const ctx = einfrierKontext(m);
  const aus = {};
  const verzeichnis = {}; const refs = new Map(); const refByObj = new Map();
  const ref = (x) => {
    let r = refByObj.get(x);
    if (r !== undefined) return r;
    const kopie = dienstKopie(x); const j = JSON.stringify(kopie);
    r = refs.get(j);
    if (r === undefined) { r = refs.size; refs.set(j, r); verzeichnis[r] = kopie; }
    refByObj.set(x, r);
    return r;
  };
  const tage = tageDes(monat);
  const summen = new Map();
  /* Die Vormonate des Jahres, die jetzt offen sind: Das Konto rechnet mit ihrem heutigen Stand (gekennzeichnet). */
  const vo = vormonate(monat).filter((x) => !abgeschlossenerEintrag(m, x));
  /* Die abgeschlossenen Vormonate mit der Kennung ihres Abschlusses (WP-16, Nachtrag vierter Review A-1). */
  const vs = Object.fromEntries(vormonate(monat).filter((x) => abgeschlossenerEintrag(m, x))
    .map((x) => [x, abschlussKennung(abgeschlossenerEintrag(m, x))]));
  const personen = liste(m.personen);
  for (let pi = 0; pi < personen.length; pi += 1) {
    const p = personen[pi];
    const pm = mitSchichtmodellSnapshot(schalterSnap, () => personMonat(m, p, monat, tage, merk, ctx, ref, aus, summen));
    if (!pm) continue;
    aus[`${p.id}|${monat}`] = pm;
    yield;
  }
  /** @type {Record<string, any>} */
  const b = { v: FREEZE_SCHEMA, da: verzeichnis,
    /* Die wirksamen Lohnarten (WP-16, Nachtrag dritter Review M-1/N-d): ohne eigene die Standardnummern — nie null,
       sonst griffen später angelegte Lohnarten rückwirkend. Zuschlagsregeln ohne Regeln: [] statt null. */
    la: objekt(m.lohnarten) ? structuredClone(m.lohnarten) : structuredClone(LOHNARTEN_STD), zs: Array.isArray(m.zuschlaege) ? m.zuschlaege : [],
    rv: RECHEN_STAND, ...(vo.length ? { vo } : {}), ...(Object.keys(vs).length ? { vs } : {}),
    /* W9-Lohn 4: nur mit abweichender Zuschlagsbasis (sonst byte-gleich wie bisher). */
    ...(ctx.zb ? { zb: ctx.zb } : {}) };
  aus[betriebsSchluessel(monat)] = b;
  /* Zweiter Gang: Summen aus genau den eingefrorenen Tagen (dieselbe Rechnung wie die Oberfläche im abgeschlossenen
     Monat) und das Konto zum Monatsende. */
  const altFreeze = objekt(m[IST_EINGEFROREN]) ? m[IST_EINGEFROREN] : null;
  const altFreezeLeer = !altFreeze || istFreezeLeer(altFreeze);
  const altMonatLeer = altFreezeLeer || !monatImFreeze(altFreeze, monat);
  const w = altFreezeLeer ? aus : yield* vereinigtSchritte(altFreeze, aus);
  /* W9-Lohn 3: Mehrarbeit als Monatszuwachs (nur mit der Wahl in den eingefrorenen Lohnarten). */
  const zuwachs = objekt(b.la) && objekt(b.la.mehrarbeit) && b.la.mehrarbeit.form === "zuwachs";
  /* Kontogrundlage des Monats (Review F1): mit Abschlussgeschichte die des ersten Abschlusses, sonst der heutige Kontobeginn. */
  const kb = kontobasis(m, monat);
  const jahr = Number(monat.slice(0, 4));
  let uebertragen = false;
  const bIndex = bereitschaftIndex(m);
  ctx.bIndex = bIndex;
  const basisAb = kontoAbAus(kb, monat.slice(0, 4));
  const monEnde = monatsende(monat);
  const monErster = `${monat}-01`;
  const vormon = vormonate(monat);
  for (let pi = 0; pi < personen.length; pi += 1) {
    const p = personen[pi];
    const k = `${p.id}|${monat}`;
    const pm = aus[k];
    if (!pm) continue;
    const tRoh = (altMonatLeer && summen.get(k)) || summeAusTagen(w, monat, p.id);
    const bd = bereitschaftMonatsMinuten(m, p.id, monat, { index: bIndex });
    const bk = bereitschaftKontoTage(m, p.id, monErster, monEnde, { index: bIndex });
    const bf = bereitschaftBegleitfelder(bd, bk, { mitOhneGrundlageAlt: true, mitOhneStufe: true });
    const bkGesamt = bf.kontoMinuten / 60;
    const t = bkGesamt ? { ...tRoh, g: r2(tRoh.g + bkGesamt), ig: r2(tRoh.ig + bkGesamt) } : tRoh;
    const bereitschaftFelder = bf.felder;
    /* Kontobeginn (ANW-T01-1, stundenkonto-beginn.mjs): Vor ihm gibt es kein Konto (vk, kein k/kz); beginnt es in diesem
       Monat nach dem Ersten, zählt nur der Teil ab dem Kontobeginn (ka, für spätere Monate festgehalten). */
    const neustart = neustartIm(p, basisAb, monEnde), ab = neustart || basisAb;
    const vorBeginn = ab.slice(0, 7) > monat;
    const ka = ab.slice(0, 7) === monat && ab !== monErster
      ? { ab, ig: r2(summeAusTagen(w, monat, p.id, ab).ig + bereitschaftKontoStd(m, p.id, ab, monEnde, bIndex)),
        s: mitSchichtmodellSnapshot(schalterSnap, () => sollZeitraum(m, p, ab, monEnde)) } : null;
    const dieser = ka ? { ig: ka.ig, s: ka.s } : { ig: t.ig, s: pm.s };
    /* Anfang des Jahres (E-KONTO-3 A, stundenkonto-uebertrag.mjs): bis 2026 und im ersten Kontojahr der Stundenübertrag,
       danach der Endsaldo des Vorjahres nach der Regel des Betriebs — abgeleitet, festgehalten in ue und uj. null: Der
       Vorjahressaldo ist nicht rechenbar — dann auch das Konto nicht (Prüffall kontoFehlt), nie geschätzt. */
    const ja = vorBeginn ? { anfang: startsaldo(p), art: "start" } : neustart ? { anfang: 0, art: "neustart" }
      : yield* mitSchalterSchritte(schalterSnap, jahresAnfangSchritte(m, p, jahr, merk, ctx));
    /* E-KONTO-2 B: Wirkt ein Startsaldo (ja.startsaldo), ist er der Anfang (ue) und bleibt mit Tag und Stunden festgehalten (sa);
       ohne ihn bleibt der Eintrag byte-gleich wie bisher (numerisches ja.anfang, damit String-Überträge in datevHinweise greifen). */
    const ue = ja ? ja.anfang : null;
    if (ja && ja.art === "uebertrag") uebertragen = true;
    const konto = vorBeginn || !ja ? null : yield* mitSchalterSchritte(schalterSnap, kontoBisSchritte(m, p, monat, dieser, merk, ctx, ja.anfang, kb, vormon));
    pm.g = t.g; pm.gg = t.gg; pm.ig = t.ig; pm.br = t.br; pm.ue = ue; pm.k = konto;
    if (ja && ja.art === "uebertrag") pm.uj = { v: ja.vorjahr, n: ja.nichtUebertragen, r: regelKurz(ja.regel) };
    if (ja && ja.startsaldo && !vorBeginn) pm.sa = { ab: ja.startsaldo.ab, h: ja.startsaldo.stunden };
    if (vorBeginn) pm.vk = ab;
    if (ka) pm.ka = ka;
    if (zuwachs) pm.kz = vorBeginn ? null : kontoZuwachs(dieser.ig, dieser.s);
    Object.assign(pm, bereitschaftFelder);
    pm.nm = [p.personalnummer || p.id, p.nachname ?? null, p.vorname ?? null];
    yield;
  }
  /* E-KONTO-3 A: Ab 2027 hat der Übertrag einen Jahresbezug (ja: die Regel des Jahres). Der Vorjahresdezember zählt wie ein
     Vormonat: offen in vo, abgeschlossen mit seiner Kennung in vs — eine spätere Korrektur meldet die Lohnausgabe. */
  if (jahr >= ERSTES_UEBERTRAG_JAHR) {
    b.ja = regelKurz(regelFuer(m, jahr));
    if (uebertragen) {
      const dez = `${jahr - 1}-12`, e = abgeschlossenerEintrag(m, dez);
      if (e) b.vs = { [dez]: abschlussKennung(e), ...(b.vs || {}) };
      else b.vo = [dez, ...(b.vo || [])];
    }
  }
  return aus;
}

/** Anfang des Jahres für den Abschluss — wie kontoJahresAnfang der Oberfläche, mit der Rechnung des Einfrierens. */
function* jahresAnfangSchritte(m, p, jahr, merk, ctx) {
  if (!(jahr >= ERSTES_UEBERTRAG_JAHR) || !kontoImJahr(m, p, jahr - 1)) return jahresAnfang(m, p, jahr, () => null);
  const v = yield* endsaldoSchritte(m, p, jahr - 1, merk, ctx);
  return jahresAnfang(m, p, jahr, () => v);
}
/** Konto der Person zum 31.12. des Jahres: abgeschlossener Dezember aus dem Freeze, sonst gerechnet; null: nicht rechenbar. */
function* endsaldoSchritte(m, p, jahr, merk, ctx) {
  const dez = `${jahr}-12`;
  if (abgeschlossenerEintrag(m, dez)) {
    const st = freezeStatus(m, dez);
    if (!st || st.unbekannt || freezeDefekt(m, p, dez, st)) return null;
    if (st.reproduzierbar) {
      const fm = (objekt(m[IST_EINGEFROREN]) ? m[IST_EINGEFROREN] : {})[`${p.id}|${dez}`];
      return objekt(fm) && Number.isFinite(fm.k) ? fm.k : null;
    }
  } else {
    /* Nach dem Löschlauf fehlen Plandaten vor dem geräumten Zeitraum — ein offenes Jahr davor wird nicht geschätzt. */
    const g = geraeumtVor(m);
    if (g && kontoAbAus(kontobasis(m, dez), jahr) < g) return null;
  }
  const kb = kontobasis(m, dez), basisAb = kontoAbAus(kb, jahr);
  const neustart = neustartIm(p, basisAb, `${dez}-31`), ab = neustart || basisAb;
  const dieser = monatFuerKonto(m, p, dez, merk, ctx, ab.slice(0, 7) === dez && ab !== `${dez}-01` ? ab : null);
  if (!dieser || dieser.ig === null || dieser.ig === undefined) return null;
  const ja = neustart ? { anfang: 0 } : yield* jahresAnfangSchritte(m, p, jahr, merk, ctx);
  if (!ja) return null;
  return yield* kontoBisSchritte(m, p, dez, dieser, merk, ctx, ja.anfang, kb);
}

/**
 * Zuwachs des Kontos im Monat (W9-Lohn 3; neu gefasst nach W10 L-34/I-6): Ist − Soll DIESES Monats, auf 0,01 h.
 *
 * Das Konto rechnet „Übertrag + Σ (Ist − Soll) der Monate des Kalenderjahres“ (kontoBis); sein Zuwachs im Monat ist
 * genau Ist − Soll des Monats. Direkt gerechnet hängt er weder am Übertrag (jährlich gepflegt oder einmaliger Startwert)
 * noch an offenen oder später geänderten Vormonaten noch am eingefrorenen Konto des Vormonats; Eintritt im Monat und
 * Wiedereinstellung brauchen keinen Sonderweg (das Soll rechnet ab Eintritt). null nur ohne Ist oder Soll (Prüffall).
 */
function kontoZuwachs(ig, s) {
  return Number.isFinite(ig) && Number.isFinite(s) ? Math.round((ig - s) * 100) / 100 : null;
}

/** Was das Einfrieren je Betrieb einmal braucht. */
function einfrierKontext(m) {
  const ds = liste(m.dienstarten);
  const da = new Map();
  const daDauer = new Map();
  const daGewertet = new Map();
  const daGewertetPos = new Map();
  for (let i = 0; i < ds.length; i += 1) {
    const x = ds[i];
    const dStd = dauer(x);
    da.set(x.id, x);
    daDauer.set(x, dStd);
    daGewertet.set(x, gewertet(x, dStd));
    daGewertetPos.set(x, gewertet(x, Math.max(0, dStd)));
  }
  return { da, daDauer, daGewertet, daGewertetPos,
    /* Das Einfrieren rechnet immer mit allen Ist-Daten (kein Rollenschutz). */
    voll: { ...m, sichtIstDaten: undefined }, einst: m.einstellungen || {},
    /* W9-Lohn 4: die Zuschlagsbasis des Betriebs (null = Anwesenheit, wie bisher). */
    zb: zuschlagsbasisRechnung(m),
    vollJeMonat: new Map(),
    abwIdxJeMonat: new Map(),
    erfIdxJeMonat: new Map(),
    abwAlleMonate: null,
    erfAlleMonate: null,
    einheitBasisIst: new Map(),
    einheitBasisSoll: new Map(),
    planZuschlagCache: new Map(),
    nachtschwelleWert: nachtschwelle(m.einstellungen || {}),
    dauerAmCache: new Map(),
    wirkungJeMonat: new Map(),
    landJeEinheit: new Map() };
}

function landJeEinheitGemerkt(m, ctx, eid) {
  if (ctx.landJeEinheit.has(eid)) return ctx.landJeEinheit.get(eid);
  const land = landFuerEinheit(m, eid);
  ctx.landJeEinheit.set(eid, land);
  return land;
}

function dauerAmGemerkt(ctx, d, x) {
  let jeTag = ctx.dauerAmCache.get(x);
  if (!jeTag) { jeTag = new Map(); ctx.dauerAmCache.set(x, jeTag); }
  let v = jeTag.get(d);
  if (v === undefined) { v = dauerAm(d, x); jeTag.set(d, v); }
  return v;
}

/**
 * Monotonie von schichtmodellWirkungAm über gültige Kalendertage:
 * false = im ganzen Monat aus, true = im ganzen Monat an, null = Stichtag liegt mitten im Monat (je Tag prüfen).
 */
function wirkungImMonat(m, ctx, mon, ersterTag, letzterTag) {
  let v = ctx.wirkungJeMonat.get(mon);
  if (v !== undefined) return v;
  if (!schichtmodellWirkungAm(letzterTag, m)) v = false;
  else if (schichtmodellWirkungAm(ersterTag, m)) v = true;
  else v = null;
  ctx.wirkungJeMonat.set(mon, v);
  return v;
}

function festeEinheitImMonat(p, ersterTag, letzterTag) {
  const z = p.zugehoerigkeit;
  if (!Array.isArray(z) || z.length === 0) return { fest: true, id: null };
  for (let i = 0; i < z.length; i += 1) {
    const e = z[i];
    if (e && typeof e === "object" && e.ab && e.ab > ersterTag && e.ab <= letzterTag) return { fest: false, id: null };
  }
  return { fest: true, id: einheitAm(p, ersterTag) };
}

function abwesenheitenImMonat(m, pid, ersterTag, letzterTag, merk) {
  const alle = abwesenheitenVon(m, pid, merk);
  if (!alle.length) return LEERE_ABW;
  let aus = null;
  for (let i = 0; i < alle.length; i += 1) {
    const a = alle[i];
    if (a.von <= letzterTag && a.bis >= ersterTag) {
      if (aus === null) aus = [a];
      else aus.push(a);
    }
  }
  return aus === null ? LEERE_ABW : aus;
}

function vollFuerMonat(m, ctx, mon) {
  let cached = ctx.vollJeMonat.get(mon);
  if (cached !== undefined) return cached;
  const erfMon = monatsTeil(m.erfassung, mon);
  cached = erfMon !== null ? { ...ctx.voll, erfassung: erfMon } : ctx.voll;
  ctx.vollJeMonat.set(mon, cached);
  return cached;
}

function abwIdxFuerMonat(m, ctx, mon, tageLen) {
  if (!objekt(m.abweichungen)) return LEER_MONAT_MAP;
  let cached = ctx.abwIdxJeMonat.get(mon);
  if (cached !== undefined) return cached;
  const teil = monatsTeil(m.abweichungen, mon);
  if (teil !== null) {
    cached = monatsFeldJePerson(teil, mon, tageLen);
  } else {
    if (ctx.abwAlleMonate === null) ctx.abwAlleMonate = feldAlleMonateJePerson(m.abweichungen);
    cached = ctx.abwAlleMonate.get(mon) || LEER_MONAT_MAP;
  }
  ctx.abwIdxJeMonat.set(mon, cached);
  return cached;
}

function erfIdxFuerMonat(m, ctx, mon, tageLen) {
  if (!objekt(m.erfassung)) return LEER_MONAT_MAP;
  let cached = ctx.erfIdxJeMonat.get(mon);
  if (cached !== undefined) return cached;
  const teil = monatsTeil(m.erfassung, mon);
  if (teil !== null) {
    cached = monatsFeldJePerson(teil, mon, tageLen);
  } else {
    if (ctx.erfAlleMonate === null) ctx.erfAlleMonate = feldAlleMonateJePerson(m.erfassung);
    cached = ctx.erfAlleMonate.get(mon) || LEER_MONAT_MAP;
  }
  ctx.erfIdxJeMonat.set(mon, cached);
  return cached;
}

function planZuschlagTag(voll, p, landKey, tagIdx, tageLen, d, x, ctx) {
  let jeLand = ctx.planZuschlagCache.get(x);
  if (!jeLand) { jeLand = new Map(); ctx.planZuschlagCache.set(x, jeLand); }
  let arr = jeLand.get(landKey);
  if (!arr) { arr = new Array(tageLen); jeLand.set(landKey, arr); }
  let entry = arr[tagIdx];
  if (entry === undefined) {
    const plan = nullZ();
    zuschlagTagAddieren(voll, p, d, x, plan, RECHEN_STAND, null);
    entry = {
      nacht: plan.nacht,
      sonntag: plan.sonntag,
      feiertag: plan.feiertag,
      samstag: plan.samstag,
      isNacht: nachtAnteilAm(d, x, ctx.einst) >= ctx.nachtschwelleWert,
    };
    arr[tagIdx] = entry;
  }
  return entry;
}

function sollEinfachGemerkt(m, p, mon, tage, ctx, eid, wirkungMonat = wirkungImMonat(m, ctx, mon, tage[0], tage[tage.length - 1])) {
  if (sollServerAktiv() || typeof p.wochenstunden !== "number" || !Number.isFinite(p.wochenstunden)) return sollMonat(m, p, mon);
  if (wirkungMonat !== false || hatServerFolge(p)
    || p.springer || p.imSchichtdienst === false || (p.schichtdienstAb && p.schichtdienstAb > tage[0])
    || (p.teilzeit && p.teilzeit.aktiv) || p.status === "gesperrt"
    || p.eintritt === null || p.eintritt === "" || (p.eintritt && p.eintritt > tage[0])
    || (p.austritt && p.austritt < tage[tage.length - 1])
    || (Array.isArray(p.unterbrechungen) && p.unterbrechungen.length > 0)
    || azvEintraege(p).length > 0) return sollMonat(m, p, mon);
  const k = `${mon}\0${eid || ""}\0${p.wochenstunden}`;
  let s = ctx.einheitBasisSoll.get(k);
  if (s === undefined) { s = sollMonat(m, p, mon); ctx.einheitBasisSoll.set(k, s); }
  return s;
}

/** War die Person im Monat `monat` an mindestens einem Tag im Dienst? (P05 / A-5 Variante A: Lohnzeilen bis zum Austritt). */
export function imDienstImMonat(p, monat) {
  if (!p || typeof monat !== "string" || !MONAT_RE.test(monat)) return false;
  return tageDes(monat).some((d) => imDienst(p, d));
}

/** Die Tage (direkt in `ziel`) und der Monatseintrag (Soll, Zuschläge, Zugehörigkeit) einer Person — null, wenn nie im Dienst. */
function personMonat(m, p, monat, tage, merk, ctx, ref, ziel, summen) {
  const tageLen = tage.length;
  const ersterTag = tage[0];
  const letzterTag = tage[tageLen - 1];
  const pidStr = typeof p.id === "string" ? p.id : String(p.id);
  const prefix = `${pidStr}|`;
  const ohnePipe = !pidStr.includes("|");
  const voll = ohnePipe ? vollFuerMonat(m, ctx, monat) : ctx.voll;
  const hasVollErf = !voll.sichtIstDaten;
  const abwIdx = ohnePipe ? abwIdxFuerMonat(m, ctx, monat, tageLen) : null;
  const erfIdx = ohnePipe ? erfIdxFuerMonat(m, ctx, monat, tageLen) : null;
  const hasAbwIdx = abwIdx !== null;
  const hasErfIdx = erfIdx !== null && hasVollErf;
  const pAbw = abwIdx ? abwIdx.get(pidStr) : null;
  const pErf = erfIdx ? erfIdx.get(pidStr) : null;
  const j = Number(monat.slice(0, 4));
  const dstJahrOk = j >= 2000 && j <= 2999;
  const mo = monat.slice(5, 7);
  const ohneDstMonat = dstJahrOk && mo !== "03" && mo !== "10";
  const zuschlagSchnell = hasVollErf && !ctx.zb && RECHEN_STAND >= RECHEN_STAND_IST;
  const wirkungMonat = wirkungImMonat(m, ctx, monat, ersterTag, letzterTag);
  const pHatServerFolge = hatServerFolge(p);
  const einhInfo = festeEinheitImMonat(p, ersterTag, letzterTag);
  const einhFest = einhInfo.fest;
  const einhRaw = einhFest ? einhInfo.id : null;
  const eidFest = einhFest ? (einhRaw ?? null) : null;
  const landKey = einhFest ? `${monat}\0${landJeEinheitGemerkt(m, ctx, eidFest) || ""}` : "";
  const folgetagSelbeEinheit = einhFest && einheitAm(p, addDays(letzterTag, 1)) === einhRaw;
  const vollImDienst = p.status !== "gesperrt" && p.eintritt !== null && p.eintritt !== ""
    && (!p.eintritt || p.eintritt <= ersterTag) && (!p.austritt || p.austritt >= letzterTag)
    && !(Array.isArray(p.unterbrechungen) && p.unterbrechungen.length > 0);
  const pAbws = abwesenheitenImMonat(m, p.id, ersterTag, letzterTag, merk);
  const keineAbws = pAbws.length === 0;
  const hatPosten = postenKarteFuer(m, merk).size > 0;
  const hatTz = !!(p.teilzeit && p.teilzeit.aktiv);
  const imSchichtOhneAb = p.imSchichtdienst !== false && (!p.schichtdienstAb || p.schichtdienstAb <= ersterTag);
  const einfachPlan = einhFest && !p.springer && wirkungMonat === false && !pHatServerFolge
    && imSchichtOhneAb && !hatTz && !hatPosten;
  const einhArr = einfachPlan && einhRaw ? einheitDienstMonat(m, monat, tage, einhRaw, merk) : null;
  let im = false, u, naechte = 0, g = 0, gg = 0, ber = 0, ruf = 0;
  const z = { nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 };
  const herkunft = zuschlagHerkunftLeer();
  const planH = herkunft.plan;
  if (einfachPlan && vollImDienst && keineAbws) {
    im = true;
    u = eidFest;
    for (let i = 0; i < tageLen; i += 1) {
      const abV = hasAbwIdx ? (pAbw ? pAbw[i] : undefined) : abweichungFuer(m, p.id, tage[i], merk);
      const dienstId = abV !== undefined ? (abV === "-" ? null : abV) : (einhArr ? einhArr[i] : null);
      const d = tage[i];
      let x;
      let k = null;
      if (dienstId) {
        x = ctx.da.get(dienstId);
      } else if (hasErfIdx) {
        x = pErf && pErf[i] && pErf[i].ungeplant === true ? ungeplanterDienst(voll, p, d) : null;
      } else {
        x = ungeplanterDienst(voll, p, d);
      }
      if (!x) continue;
      let e;
      if (hasErfIdx) {
        e = pErf ? pErf[i] : null;
      } else {
        k = prefix + d;
        e = voll.erfassung ? voll.erfassung[k] : null;
      }
      if (k === null) k = prefix + d;
      let std;
      if (zuschlagSchnell && !e && ctx.daDauer.has(x) && (i + 1 < tageLen || folgetagSelbeEinheit)) {
        const ohneDst = ohneDstMonat || (dstJahrOk && i < 23);
        std = ohneDst ? ctx.daDauer.get(x) : dauerAmGemerkt(ctx, d, x);
        ziel[k] = { d: ref(x), std };
        const pz = planZuschlagTag(voll, p, landKey, i, tageLen, d, x, ctx);
        if (pz.nacht) { z.nacht += pz.nacht; planH.nacht += pz.nacht; }
        if (pz.sonntag) { z.sonntag += pz.sonntag; planH.sonntag += pz.sonntag; }
        if (pz.feiertag) { z.feiertag += pz.feiertag; planH.feiertag += pz.feiertag; }
        if (pz.samstag) { z.samstag += pz.samstag; planH.samstag += pz.samstag; }
        if (pz.isNacht) naechte++;
        g += ohneDst ? ctx.daGewertet.get(x) : gewertet(x, Number(std));
      } else {
        const ist = istZeitFuer(voll, p, d, x);
        std = ist.std;
        const eintrag = { d: ref(x), std };
        if (ist.erfasst) eintrag.e = 1;
        if (ist.zurPruefung) eintrag.p = 1;
        ziel[k] = eintrag;
        zuschlagTagNachGrundlage(voll, p, d, x, z, RECHEN_STAND, ctx.zb, herkunft);
        if (nachtAnteilAm(d, x, ctx.einst) >= ctx.nachtschwelleWert) naechte++;
        g += gewertet(x, Number(std));
      }
      if (x.form === "bereitschaft" || x.form === "ruf") {
        const stdRoh = std !== null && std !== undefined && Number.isFinite(Number(std)) ? Number(std) : dauerAm(d, x);
        const stdB = Number.isFinite(stdRoh) && stdRoh >= 0 ? stdRoh : 0;
        if (x.form === "bereitschaft") ber += stdB;
        else ruf += stdB;
      }
    }
  } else {
    for (let i = 0; i < tageLen; i += 1) {
      const d = tage[i];
      const t = planTagSchnell(m, p, d, merk, pAbw, hasAbwIdx, i, monat, tage, wirkungMonat, pHatServerFolge);
      if (!t) continue;
      const eid = einhFest ? eidFest : (einheitAm(p, d) ?? null);
      if (!im) { im = true; u = eid; }
      const k = prefix + d;
      if (t.arten.length) {
        /* Gutschrift in Höhe des Tagessolls (gutschriftTag, monatssoll.mjs): gs = nach der Arbeitszeitverteilung (2026-12-12 Nr. 1),
           gt = nach der Schichtfolge (Entscheidung 15.12.2026), vo = ungeklärt. Ohne Modell fehlen alle drei (Altregel über pl und w). */
        const gr = gutschriftTag(m, p, d);
        const wStd = Number.isFinite(Number(p.wochenstunden)) ? Number(p.wochenstunden) : 0;
        const eintrag = { a: t.arten };
        if (t.plan) eintrag.pl = 1;
        eintrag.w = wStd;
        if (typeof gr.stunden === "number") eintrag[gr.grundlage === "folge" ? "gt" : "gs"] = gr.stunden;
        if (gr.offen) eintrag.vo = 1;
        if (eid !== u) eintrag.u = eid;
        ziel[k] = eintrag;
        if (abwBezahlt(abwHoechste(t.arten))) {
          if (typeof gr.stunden === "number" && Number.isFinite(gr.stunden)) gg += gr.stunden;
          else if (t.plan) gg += wStd / 5;
        }
        continue;
      }
      const x = t.dienstId ? ctx.da.get(t.dienstId)
        : (hasErfIdx
          ? (pErf && pErf[i] && pErf[i].ungeplant === true ? ungeplanterDienst(voll, p, d) : null)
          : ungeplanterDienst(voll, p, d));
      if (!x) continue;
      const e = hasErfIdx
        ? (pErf ? pErf[i] : null)
        : (voll.erfassung ? voll.erfassung[k] : null);
      let std;
      if (zuschlagSchnell && !e && ctx.daDauer.has(x) && einhFest && (i + 1 < tageLen || folgetagSelbeEinheit)) {
        const ohneDst = ohneDstMonat || (dstJahrOk && i < 23);
        std = ohneDst ? ctx.daDauer.get(x) : dauerAmGemerkt(ctx, d, x);
        ziel[k] = eid !== u ? { d: ref(x), std, u: eid } : { d: ref(x), std };
        const pz = planZuschlagTag(voll, p, landKey, i, tageLen, d, x, ctx);
        if (pz.nacht) { z.nacht += pz.nacht; planH.nacht += pz.nacht; }
        if (pz.sonntag) { z.sonntag += pz.sonntag; planH.sonntag += pz.sonntag; }
        if (pz.feiertag) { z.feiertag += pz.feiertag; planH.feiertag += pz.feiertag; }
        if (pz.samstag) { z.samstag += pz.samstag; planH.samstag += pz.samstag; }
        if (pz.isNacht) naechte++;
        g += ohneDst ? ctx.daGewertet.get(x) : gewertet(x, Number(std));
      } else {
        const ist = istZeitFuer(voll, p, d, x);
        std = ist.std;
        const eintrag = { d: ref(x), std };
        if (ist.erfasst) eintrag.e = 1;
        if (ist.zurPruefung) eintrag.p = 1;
        if (eid !== u) eintrag.u = eid;
        ziel[k] = eintrag;
        /* 5B (Rechenstand 5): Nacht/Sonntag/Feiertag auf der bestätigten Ist-Zeit; Herkunft gekennzeichnet (zh). */
        zuschlagTagNachGrundlage(voll, p, d, x, z, RECHEN_STAND, ctx.zb, herkunft);
        if (nachtAnteilAm(d, x, ctx.einst) >= ctx.nachtschwelleWert) naechte++;
        g += gewertet(x, Number(std));
      }
      if (x.form === "bereitschaft" || x.form === "ruf") {
        const stdRoh = std !== null && std !== undefined && Number.isFinite(Number(std)) ? Number(std) : dauerAm(d, x);
        const stdB = Number.isFinite(stdRoh) && stdRoh >= 0 ? stdRoh : 0;
        if (x.form === "bereitschaft") ber += stdB;
        else ruf += stdB;
      }
    }
  }
  if (!im) return null;
  if (summen) summen.set(`${p.id}|${monat}`, { g: r2(g), gg: r2(gg), ig: r2(g + gg), br: [r2(ber), r2(ruf)] });
  const s = einhFest ? sollEinfachGemerkt(m, p, monat, tage, ctx, einhRaw, wirkungMonat) : sollMonat(m, p, monat);
  /* Arbeitstage der Verteilung wie zum Abschluss (urlaubskonto): Der Abschluss ändert den Urlaubsstand nicht, eine spätere
     Änderung erreicht den Monat nicht. Ohne Verteilung fehlt das Feld. */
  const azRoh = azvEintraege(p);
  const az = azRoh.length ? azRoh.map((e) => ({ ab: e.ab, tage: [...e.tage] })) : null;
  const zh = herkunftKompakt(herkunft);
  return { ...(Number.isFinite(s) ? { s } : {}), z: [r2(z.nacht), r2(z.sonntag), r2(z.feiertag), r2(z.samstag)], ...(zh ? { zh } : {}),
    /* P05 / A-5 Variante A: `personMonat` bricht ohne einen einzigen Diensttag oben ab (`!im`); wer im Monat im Dienst
       war (auch bei Austritt vor dem 28. oder Eintritt danach), wird mit i: 1 berücksichtigt — Stunden und Zuschläge
       enden ohnehin am Austrittstag. RECHEN_STAND bleibt bewusst auf 5 (kein unnötiges Aufbrechen bestehender
       Alt-Abschluss-Hashes); historische Freezes tragen weiter ihr gespeichertes i: 0 und werden über
       datevHinweise.ausgetreten ehrlich ausgewiesen (P07). */
    nn: naechte, i: 1, u: u ?? null, ...(az ? { az } : {}) };
}

/** Die Monate des Jahres vor diesem ("2026-10" → "2026-01" … "2026-09"). */
const VORMONATE_CACHE = new Map();
function vormonate(monat) {
  let aus = VORMONATE_CACHE.get(monat);
  if (aus) return aus;
  const [j, mo] = monat.split("-").map(Number);
  aus = Object.freeze(Array.from({ length: mo - 1 }, (_, i) => `${j}-${pad(i + 1)}`));
  if (VORMONATE_CACHE.size > 4096) VORMONATE_CACHE.clear();
  VORMONATE_CACHE.set(monat, aus);
  return aus;
}

/**
 * Ist-Summen eines Monats aus den eingefrorenen Tagen — dieselbe Rechnung wie istStunden der Oberfläche im
 * abgeschlossenen Monat: Dienst gewertet (Anrechnungsfaktor), bezahlte Abwesenheit mit der festgehaltenen Gutschrift (gs/gt:
 * Tagessoll), in Altabschlüssen ohne sie an geplanten Tagen mit Wochenstunden / 5; dazu Bereitschafts- und Rufstunden für die Lohnausgabe — aus der eingefrorenen Ist-Zeit des
 * Tages (Sommerzeit, erfasste Zeit; WP-16, Nachtrag vierter Review N-1), nur ohne sie aus der Dauer an dem Tag.
 */
function summeAusTagen(w, monat, pid, ab = null) {
  let g = 0, gg = 0, ber = 0, ruf = 0;
  const b = w[betriebsSchluessel(monat)];
  const bDa = objekt(b) && objekt(b.da) ? b.da : null;
  for (const d of tageDes(monat)) {
    if (ab && d < ab) continue;   // Teilmonat ab dem Kontobeginn
    const e = w[`${pid}|${d}`];
    if (!objekt(e)) continue;
    if (Array.isArray(e.a) && e.a.length) {
      if (abwBezahlt(abwHoechste(e.a)) && typeof e.gs === "number" && Number.isFinite(e.gs)) gg += e.gs;   // Arbeitszeitverteilung
      else if (abwBezahlt(abwHoechste(e.a)) && typeof e.gt === "number" && Number.isFinite(e.gt)) gg += e.gt;   // Tagessoll der Schichtfolge
      else if (abwBezahlt(abwHoechste(e.a)) && e.pl) gg += (Number.isFinite(Number(e.w)) ? Number(e.w) : 0) / 5;
      continue;
    }
    const x = e.d !== undefined ? (bDa && objekt(bDa[e.d]) ? bDa[e.d] : undefined) : e.da;
    if (!objekt(x)) continue;
    g += gewertet(x, Number(e.std));
    const stdRoh = e.std !== null && e.std !== undefined && Number.isFinite(Number(e.std)) ? Number(e.std) : dauerAm(d, x);
    const std = Number.isFinite(stdRoh) && stdRoh >= 0 ? stdRoh : 0;
    if (x.form === "bereitschaft") ber += std;
    else if (x.form === "ruf") ruf += std;   // nur die Form (P5, 2026-11-29): ein Merker allein macht keine Rufstunden; Eingefrorenes bleibt
  }
  return { g: r2(g), gg: r2(gg), ig: r2(g + gg), br: [r2(ber), r2(ruf)] };
}

function bereitschaftKontoStd(m, pid, von, bis, index = undefined) {
  const bk = bereitschaftKontoTage(m, pid, von, bis, index ? { index } : undefined);
  return bereitschaftKontoMinuten(bk) / 60;
}

function istGesamtOffen(m, p, mon, merk, ctx, ab = null) {
  const tage = tageDes(mon);
  const ersterTag = tage[0], letzterTag = tage[tage.length - 1];
  const pidStr = typeof p.id === "string" ? p.id : String(p.id);
  const ohnePipe = !pidStr.includes("|");
  const voll = ohnePipe ? vollFuerMonat(m, ctx, mon) : ctx.voll;
  const abwIdx = ohnePipe ? abwIdxFuerMonat(m, ctx, mon, tage.length) : null;
  const erfIdx = ohnePipe ? erfIdxFuerMonat(m, ctx, mon, tage.length) : null;
  const pAbw = abwIdx ? abwIdx.get(pidStr) : null;
  const pErf = erfIdx ? erfIdx.get(pidStr) : null;
  const j = Number(mon.slice(0, 4));
  const dstJahrOk = j >= 2000 && j <= 2999;
  const mo = mon.slice(5, 7);
  const ohneDstMonat = dstJahrOk && mo !== "03" && mo !== "10";
  const vollImDienst = p.status !== "gesperrt" && p.eintritt !== null && p.eintritt !== ""
    && (!p.eintritt || p.eintritt <= ersterTag) && (!p.austritt || p.austritt >= letzterTag)
    && !(Array.isArray(p.unterbrechungen) && p.unterbrechungen.length > 0);
  const wirkungMonat = wirkungImMonat(m, ctx, mon, ersterTag, letzterTag);
  const pHatServerFolge = hatServerFolge(p);
  const einhInfo = vollImDienst ? festeEinheitImMonat(p, ersterTag, letzterTag) : { fest: false, id: null };
  const abwsMon = abwesenheitenImMonat(m, p.id, ersterTag, letzterTag, merk);
  const schnellPfad = vollImDienst && wirkungMonat === false && !pHatServerFolge && einhInfo.fest
    && !p.springer && p.imSchichtdienst !== false && (!p.schichtdienstAb || p.schichtdienstAb <= ersterTag)
    && !(p.teilzeit && p.teilzeit.aktiv) && postenKarteFuer(m, merk).size === 0
    && abwsMon.length === 0 && abwIdx !== null && erfIdx !== null && !voll.sichtIstDaten;
  if (schnellPfad) {
    if (!pAbw && !pErf) {
      if (!einhInfo.id) return 0;
      const basisKey = `${mon}\0${einhInfo.id}\0${ab || ""}`;
      const cached = ctx.einheitBasisIst.get(basisKey);
      if (cached !== undefined) return cached;
      const einhArr = einheitDienstMonat(m, mon, tage, einhInfo.id, merk);
      let g = 0;
      for (let i = 0; i < tage.length; i += 1) {
        const d = tage[i];
        if (ab && d < ab) continue;
        const dienstId = einhArr[i];
        if (!dienstId) continue;
        const x = ctx.da.get(dienstId);
        if (!x) continue;
        const ohneDst = ohneDstMonat || (dstJahrOk && i < 23);
        g += ohneDst ? ctx.daGewertet.get(x) : gewertet(x, Number(dauerAmGemerkt(ctx, d, x)));
      }
      const erg = r2(g);
      ctx.einheitBasisIst.set(basisKey, erg);
      return erg;
    }
    const einhArr = einhInfo.id ? einheitDienstMonat(m, mon, tage, einhInfo.id, merk) : null;
    let g = 0;
    for (let i = 0; i < tage.length; i += 1) {
      const d = tage[i];
      if (ab && d < ab) continue;
      const abV = pAbw ? pAbw[i] : undefined;
      const dienstId = abV !== undefined ? (abV === "-" ? null : abV) : (einhArr ? einhArr[i] : null);
      if (!dienstId) {
        const eUn = pErf ? pErf[i] : null;
        if (eUn && eUn.ungeplant === true) {
          const xUn = ungeplanterDienst(voll, p, d);
          if (xUn) g += gewertet(xUn, Number(istStundenFuer(voll, p, d, xUn)));
        }
        continue;
      }
      const x = ctx.da.get(dienstId);
      if (!x) continue;
      const e = pErf ? pErf[i] : null;
      const ohneDst = ohneDstMonat || (dstJahrOk && i < 23);
      if (ohneDst && (!e || !e.bestaetigt)) {
        g += ctx.daGewertet.get(x);
      } else if (ohneDst && istGleichDa(e, x)) {
        g += ctx.daGewertetPos.get(x);
      } else {
        const daStd = ohneDst ? ctx.daDauer.get(x) : dauerAmGemerkt(ctx, d, x);
        let std;
        if (!e || !e.bestaetigt) std = daStd;
        else if (istGleichDa(e, x)) std = Math.max(0, daStd);
        else std = Number(istStundenFuer(voll, p, d, x));
        g += gewertet(x, Number(std));
      }
    }
    return r2(g);
  }
  let g = 0, gg = 0;
  for (let i = 0; i < tage.length; i += 1) {
    const d = tage[i];
    if (ab && d < ab) continue;
    const t = planTagSchnell(m, p, d, merk, pAbw, abwIdx !== null, i, mon, tage, wirkungMonat, pHatServerFolge);
    if (!t) continue;
    if (t.arten.length) {
      if (abwBezahlt(abwHoechste(t.arten))) {
        const gr = gutschriftTag(m, p, d);
        if (typeof gr.stunden === "number" && Number.isFinite(gr.stunden)) gg += gr.stunden;
        else if (t.plan) gg += (Number.isFinite(Number(p.wochenstunden)) ? Number(p.wochenstunden) : 0) / 5;
      }
      continue;
    }
    let x;
    if (t.dienstId) {
      x = ctx.da.get(t.dienstId);
    } else if (erfIdx !== null && !voll.sichtIstDaten) {
      const eUn = pErf ? pErf[i] : null;
      x = eUn && eUn.ungeplant === true ? ungeplanterDienst(voll, p, d) : null;
    } else {
      x = ungeplanterDienst(voll, p, d);
    }
    if (!x) continue;
    if (t.dienstId && !voll.sichtIstDaten && ctx.daDauer.has(x)) {
      const e = erfIdx !== null ? (pErf ? pErf[i] : null) : (voll.erfassung ? voll.erfassung[`${p.id}|${d}`] : null);
      const ohneDst = ohneDstMonat || (dstJahrOk && i < 23);
      if (ohneDst && (!e || !e.bestaetigt)) {
        g += ctx.daGewertet.get(x);
      } else if (ohneDst && istGleichDa(e, x)) {
        g += ctx.daGewertetPos.get(x);
      } else {
        const daStd = ohneDst ? ctx.daDauer.get(x) : dauerAmGemerkt(ctx, d, x);
        let std;
        if (!e || !e.bestaetigt) std = daStd;
        else if (istGleichDa(e, x)) std = Math.max(0, daStd);
        else std = Number(istStundenFuer(voll, p, d, x));
        g += gewertet(x, Number(std));
      }
    } else {
      g += gewertet(x, Number(istStundenFuer(voll, p, d, x)));
    }
  }
  return r2(g + gg);
}

/**
 * Ist gesamt und Soll eines (anderen) Monats für das Konto: abgeschlossen aus dem Freeze, offen wie heute gerechnet.
 * null: nicht rechenbar (Freeze fehlt oder unbekannt) — dann ist auch das Konto unbekannt.
 */
function monatFuerKonto(m, p, mon, merk, ctx, ab = null) {
  if (abgeschlossenerEintrag(m, mon)) {
    const st = freezeStatus(m, mon);
    if (!st || st.unbekannt || freezeDefekt(m, p, mon, st)) return null;
    const w = objekt(m[IST_EINGEFROREN]) ? m[IST_EINGEFROREN] : {};
    const fm = w[`${p.id}|${mon}`];
    /* Teilmonat ab dem Kontobeginn: nur, wie ihn der Abschluss festhielt (ka) — sonst nicht rechenbar. */
    if (ab) return objekt(fm) && objekt(fm.ka) && fm.ka.ab === ab && Number.isFinite(fm.ka.ig) && Number.isFinite(fm.ka.s)
      ? { ig: fm.ka.ig, s: fm.ka.s } : null;
    if (objekt(fm) && Number.isFinite(fm.ig)) return { ig: fm.ig, s: Number.isFinite(fm.s) ? fm.s : sollMonat(m, p, mon) };
    return { ig: summeAusTagen(w, mon, p.id).ig, s: objekt(fm) && Number.isFinite(fm.s) ? fm.s : sollMonat(m, p, mon) };
  }
  /* Offen: wie heute gerechnet — dieselbe Tagesrechnung wie beim Einfrieren, ohne Zuschläge/Freeze-Kopie. */
  const tage = tageDes(mon);
  const s = ab ? sollZeitraum(m, p, ab, monatsende(mon)) : (() => {
    const einhInfo = festeEinheitImMonat(p, tage[0], tage[tage.length - 1]);
    return einhInfo.fest ? sollEinfachGemerkt(m, p, mon, tage, ctx, einhInfo.id) : sollMonat(m, p, mon);
  })();
  const bk = bereitschaftKontoStd(m, p.id, ab || tage[0], monatsende(mon), ctx.bIndex);
  const basisIg = istGesamtOffen(m, p, mon, merk, ctx, ab);
  return { ig: r2(basisIg + bk), s };
}

/** Stundenkonto zum Ende des Monats wie kontoPrognose() der Oberfläche: Übertrag + Σ (Ist − Soll) ab Januar bzw. ab dem
    Kontobeginn (stundenkonto-beginn.mjs). Der Aufrufer ruft es nur für Monate ab dem Kontobeginn. */
function* kontoBisSchritte(m, p, monat, dieser, merk, ctx, ue, kb, vormon = vormonate(monat)) {
  const basisAb = kontoAbAus(kb, monat.slice(0, 4));
  const ab = neustartIm(p, basisAb, monatsende(monat)) || basisAb, abMon = ab.slice(0, 7);
  let d = ue;
  for (let i = 0; i < vormon.length; i += 1) {
    const mon = vormon[i];
    if (mon < abMon) continue;
    const x = monatFuerKonto(m, p, mon, merk, ctx, mon === abMon && ab !== `${mon}-01` ? ab : null);
    if (!x || x.ig === null || x.ig === undefined) return null;
    d += x.ig - x.s;
    yield;   // W139: ein offener Vormonat rechnet die Tage der Person neu
  }
  if (monat >= abMon) {
    if (!dieser || dieser.ig === null || dieser.ig === undefined) return null;
    d += dieser.ig - dieser.s;
    yield;
  }
  /* Buchungen von Hand (Nr. 97) wie in plan.mjs kontoRechnen; der Zuwachs (kz) bleibt reine Arbeitszeit. */
  d += buchungenSumme(p, ab, monatsende(monat));
  return Number.isFinite(d) ? Math.round(d * 10) / 10 : null;
}

/** Die eingefrorenen Einträge eines Monats aus dem Bestand. */
export function eingefrorenDesMonats(m, monat) {
  const w = m && objekt(m[IST_EINGEFROREN]) ? m[IST_EINGEFROREN] : {};
  return Object.fromEntries(Object.entries(w).filter(([k]) => String(k).split("|")[1]?.slice(0, 7) === monat));
}

/** Ein Tageseintrag mit aufgelöster Dienstart (`da`) und Einheit (`u`) — Schema 1 und 2. */
function aufgeloest(w, monat, pid, e) {
  const b = w[betriebsSchluessel(monat)];
  const pm = w[`${pid}|${monat}`];
  const { d: ref, ...rest } = e;
  let da = e.da;
  if (ref !== undefined) da = objekt(b) && objekt(b.da) && objekt(b.da[ref]) ? b.da[ref] : undefined;
  const u = e.u !== undefined ? e.u : (objekt(pm) && pm.u !== undefined ? pm.u : undefined);
  if (da) rest.da = da; else delete rest.da;
  if (u !== undefined) rest.u = u;
  return rest;
}

/** Wie viele Personentage weichen im gerechneten Ist heute vom eingefrorenen ab? (Hinweis beim Wiederöffnen) */
export function istAbweichungen(m, monat) {
  const jetzt = istEinfrieren(m, monat), eingefroren = eingefrorenDesMonats(m, monat);
  /* WP-14c-Nachbesserung: verglichen wird der Inhalt, nicht die Schlüsselreihenfolge (ein Altabschluss Schema 1 trägt
     `da` vorn, der heutige Stand hinten — vorher zählte dort JEDER Personentag als „geändert"), und ohne die
     Prüffall-Kennzeichnung `p`: Sie ist keine Ist-Zeit. Ein Abschluss vor der Kennzeichnung (WP-14c F2, #268) zählte
     sonst einen Tag mit Pause gleich Anwesenheit als „Ist geändert", obwohl Stunden, Dienst und Erfassung gleich sind.
     Das Ist selbst (std, e, Dienst, Abwesenheit, Einheit des Tages ausgenommen wie bisher) zählt unverändert. */
  const vergleich = (w, k) => {
    if (!objekt(w[k])) return null;
    const x = aufgeloest(w, monat, String(k).split("|")[0], w[k]);
    delete x.u;
    delete x.p;
    return stabilJson(x);
  };
  let n = 0;
  for (const k of new Set([...Object.keys(jetzt), ...Object.keys(eingefroren)])) {
    if (!istTagesSchluessel(k)) continue;
    if (vergleich(jetzt, k) !== vergleich(eingefroren, k)) n++;
  }
  return n;
}

/**
 * Wie viele Personen nach der Neuberechnung andere Zuschläge (z: Nacht, Sonntag, Feiertag, Samstag) hätten als
 * eingefroren — ohne Namen (W10 L-11). Grund: Ein gestempelter geteilter Dienst ändert ab Rechenstand 4 nur die
 * Zuschläge, nicht das Ist des Tages; istAbweichungen sähe das nicht.
 */
export function zuschlagAbweichungen(m, monat) {
  const jetzt = istEinfrieren(m, monat), eingefroren = eingefrorenDesMonats(m, monat);
  const personZ = (w, k) => (objekt(w[k]) && Array.isArray(w[k].z) ? stabilJson(w[k].z) : null);
  let n = 0;
  for (const k of new Set([...Object.keys(jetzt), ...Object.keys(eingefroren)])) {
    const [pid, mon] = String(k).split("|");
    if (pid === "*" || mon !== monat) continue;
    /* Altabschluss ohne eingefrorene Zuschläge (Schema 1): nichts zu vergleichen, zählt nicht. */
    const alt = personZ(eingefroren, k);
    if (alt !== null && personZ(jetzt, k) !== alt) n++;
  }
  return n;
}

const abgeschlossenerEintrag = (m, mon) => {
  const a = m && objekt(m.monatsabschluss) ? m.monatsabschluss[mon] : null;
  return objekt(a) && a.abgeschlossen === true ? a : null;
};
/** Kennung eines Abschlusses: `stand` (seit dem dritten Nachtrag), bei älteren Abschlüssen der Zeitpunkt. */
const abschlussKennung = (a) => (a ? a.stand ?? a.am ?? null : null);
/** Hat der Freeze irgendeinen Eintrag? O(1)-Schnellprüfung für leere Objekte (vermeidet 31-Tage-Schleifen). */
const istFreezeLeer = (w) => {
  if (!objekt(w)) return true;
  for (const k in w) if (Object.prototype.hasOwnProperty.call(w, k)) return false;
  return true;
};

/** Hat der Freeze irgendeinen Eintrag zu diesem Monat (Verzeichnis, Person, Tag)? */
const monatImFreeze = (w, mon) => !istFreezeLeer(w) && Object.keys(w).some((k) => String(k).split("|")[1]?.slice(0, 7) === mon);

/** Gibt es zu dieser Person im Freeze des Monats irgendetwas (Monats- oder Tageseintrag)? */
function personImFreeze(w, pid, mon) {
  if (istFreezeLeer(w)) return false;
  if (objekt(w[`${pid}|${mon}`])) return true;
  const prefix = `${pid}|${mon}-`;
  for (let i = 1; i <= 31; i++) if (objekt(w[prefix + pad(i)])) return true;
  return false;
}

/**
 * Stand des Freezes eines abgeschlossenen Monats (WP-16, Nachtrag dritter Review M-1) — null, wenn der Monat offen ist.
 *   { schema: 1 }  Altabschluss ohne Verzeichnis: Tage lesbar, Soll/Zuschläge/Konto live — nicht reproduzierbar;
 *   { schema: 2 }  ohne Konto, Summen und Personalangaben — nicht reproduzierbar (Konto, Lohnausgabe teils live);
 *   { schema: 3, reproduzierbar: true };
 *   { unbekannt: true, grund }  Version unbekannt oder zu neu, Abschluss und Verzeichnis widersprechen sich oder das
 *                  Verzeichnis fehlt, obwohl der Abschluss Schema ≥ 2 sagt — dann ist nichts verfügbar (fail-closed);
 *                  grund "geloescht": Lohnexport bestätigt und der Freeze des Monats ist ganz weg (Löschlauf nach Ablauf
 *                  der Aufbewahrungsfrist, Nachtrag vierter Review A-3) — kein Prüffall zum Wiederöffnen.
 * Die Version steht im Verzeichnis (`v`) und — für Planung und Leitung — am Abschluss (`schema`); andere Rollen sehen
 * am Abschluss nur den Status.
 */
export function freezeStatus(m, mon) {
  const a = abgeschlossenerEintrag(m, mon);
  if (!a) return null;
  const w = objekt(m[IST_EINGEFROREN]) ? m[IST_EINGEFROREN] : {};
  const b = w[betriebsSchluessel(mon)];
  const es = a.schema;
  const bekannt = (x, min) => Number.isInteger(x) && x >= min && x <= FREEZE_SCHEMA;
  if (es !== undefined && !bekannt(es, 1)) return { unbekannt: true, grund: "version" };
  if (objekt(b)) {
    if (!bekannt(b.v, 2)) return { unbekannt: true, grund: "version" };
    if (es !== undefined && es !== b.v) return { unbekannt: true, grund: "version" };
    if (!objekt(b.da)) return { unbekannt: true, grund: "verzeichnis" };
    return b.v >= 3 ? { schema: b.v, reproduzierbar: true } : { schema: b.v };
  }
  if (objekt(a.lohnexport) && !monatImFreeze(w, mon)) return { unbekannt: true, grund: "geloescht" };
  if (es !== undefined && es >= 2) return { unbekannt: true, grund: "verzeichnis" };
  return { schema: 1 };
}

/**
 * Ist der Freeze dieser Person im abgeschlossenen Monat unbrauchbar? Schema ≥ 2: Monatseintrag fehlt (P5) oder ein
 * Tag verweist auf eine Dienstart, die das Verzeichnis nicht hat (P3); Schema 1: gar nichts zur Person (N3).
 */
function freezeDefekt(m, p, mon, st) {
  const w = objekt(m[IST_EINGEFROREN]) ? m[IST_EINGEFROREN] : {};
  if (st.schema >= 2 ? !objekt(w[`${p.id}|${mon}`]) : !personImFreeze(w, p.id, mon)) return true;
  const b = w[betriebsSchluessel(mon)];
  const da = objekt(b) && objekt(b.da) ? b.da : null;
  for (let i = 1; i <= 31; i++) {
    const e = w[`${p.id}|${mon}-${pad(i)}`];
    if (objekt(e) && e.d !== undefined && !(da && objekt(da[e.d]))) return true;
  }
  return false;
}

/**
 * Fehlt der Freeze dieser Person im abgeschlossenen Monat (Review N3) oder ist er unbrauchbar (Nachtrag dritter
 * Review M-1: Verzeichnis fehlt, Version unbekannt, Monatseintrag fehlt, Verweis ins Leere)? Etwa: Person
 * nachträglich mit Eintritt im abgeschlossenen Monat angelegt, oder ein Abschluss ohne Freeze. Dann ist das Ist
 * nicht 0 h, sondern unbekannt — ein Prüffall (fail-closed). Für Rollen ohne Ist-Zugang und für tageweise
 * begrenzte Sicht (Schichtverantwortung nach Versetzung) wird nicht geurteilt.
 */
export function abschlussLuecke(m, p, mon) {
  if (!p || !abgeschlossenerEintrag(m, mon)) return false;
  const s = m.sichtIstDaten;
  if (s && s.umfang === "personen" && objekt(s.zeitraeume) && s.zeitraeume[String(p.id)] !== undefined) return false;
  if (!istVerfuegbar(m, p, zeitraumMonat(mon))) return false;
  if (!tageDes(mon).some((d) => imDienst(p, d))) return false;
  const st = freezeStatus(m, mon);
  if (!st || st.unbekannt) return true;
  return freezeDefekt(m, p, mon, st);
}
/** Alle Personen eines abgeschlossenen Monats ohne Freeze (für Hinweis und Lohnausgabe). */
export function abschlussLuecken(m, mon) {
  return liste(m && m.personen).filter((p) => abschlussLuecke(m, p, mon));
}
export const ABSCHLUSS_LUECKE_TEXT = "Im abgeschlossenen Monat fehlt das eingefrorene Ist — "
  + "Stunden nicht verfügbar (Prüffall: Monat wiederöffnen und erneut abschließen).";
/** Bestätigter Lohnexport, Freeze nach Ablauf der Aufbewahrungsfrist gelöscht (Nachtrag vierter Review A-3). */
export const FREEZE_GELOESCHT_TEXT = "Das eingefrorene Ist dieses Monats ist nach Frist gelöscht (Aufbewahrungsfrist abgelaufen) — "
  + "Stunden nicht mehr verfügbar. Maßgeblich bleibt die bestätigte Lohnausgabe.";
/** Der Text zur Lücke eines abgeschlossenen Monats: nach Frist gelöscht oder Prüffall. */
export function abschlussLueckeText(m, mon) {
  const st = freezeStatus(m, mon);
  return st && st.grund === "geloescht" ? FREEZE_GELOESCHT_TEXT : ABSCHLUSS_LUECKE_TEXT;
}
/* Auflage A (Datenreview PR #130): Eine Person ohne Eintrittsdatum (null/leer) darf stempeln — der Stempel wird
   gespeichert. Ins Ist geht er nicht ein (imDienst ist an keinem Tag wahr), deshalb auch keine abschlussLuecke und
   keine Lohnzeile. Damit die Stunden nicht still fehlen, ist das ein eigener PRÜFFALL in Monatsabschluss und
   Lohnausgabe — mit der Anzahl der Stempel (Tage mit Stempel oder Ist-Eintrag). Der Freeze bleibt unberührt. */
export const OHNE_EINTRITT_TEXT = "Eintrittsdatum fehlt – Stunden nicht abgerechnet";
/** Zahl der Tage im Monat mit Stempel oder Ist-Eintrag einer Person ohne Eintritt, sonst 0. */
export function stempelOhneEintritt(m, p, mon) {
  if (!m || !p || !eintrittFehlt(p)) return 0;
  if (!istVerfuegbar(m, p, zeitraumMonat(mon))) return 0;
  const tage = new Set();
  for (const feld of ["einstempeln", "erfassung"]) {
    for (const [k, e] of Object.entries(objekt(m[feld]) ? m[feld] : {})) {
      if (!objekt(e)) continue;
      const i = String(k).lastIndexOf("|");
      if (i < 0 || String(k).slice(0, i) !== String(p.id)) continue;
      const d = String(k).slice(i + 1);
      if (d.slice(0, 7) === mon) tage.add(d);
    }
  }
  return tage.size;
}
/** Alle Personen ohne Eintritt mit Stempeln im Monat: [{ person, anzahl }]. */
export function ohneEintrittPrueffaelle(m, mon) {
  return liste(m && m.personen).map((p) => ({ person: p, anzahl: stempelOhneEintritt(m, p, mon) })).filter((x) => x.anzahl > 0);
}
/** Kurztext je Fall: „Nachname, Vorname: n Stempel". */
export const ohneEintrittFallText = (f) => `${f.person.nachname || "?"}, ${f.person.vorname || "?"}: ${f.anzahl} Stempel`;

/** Markierung eines Tages ohne Freeze im abgeschlossenen Monat. */
export const LUECKE = Object.freeze({ luecke: true });

/**
 * Der eingefrorene Tag für die Rechnung (Oberfläche, Betriebsrat-Auswertung):
 *   undefined — der Monat ist nicht abgeschlossen oder die Ist-Daten dieser
 *               Person sind für die Rolle nicht zugänglich: wie bisher rechnen;
 *   null      — abgeschlossen, an dem Tag weder Dienst noch Abwesenheit;
 *   LUECKE    — abgeschlossen, aber für die Person fehlt der Freeze (N3) oder er ist unbrauchbar (M-1);
 *   sonst der Eintrag (Dienstart aufgelöst als `da`, Einheit als `u`).
 */
export function eingefrorenerTag(m, p, d) {
  const mon = String(d).slice(0, 7);
  if (!p || !abgeschlossenerEintrag(m, mon)) return undefined;
  if (!istVerfuegbar(m, p, d)) return undefined;
  /* Erst prüfen, ob der Freeze der Person brauchbar ist — ein Tag mit Verweis ins Leere wäre sonst still 0 h (P3). */
  if (abschlussLuecke(m, p, mon)) return LUECKE;
  const w = objekt(m[IST_EINGEFROREN]) ? m[IST_EINGEFROREN] : {};
  const e = w[`${p.id}|${d}`];
  if (objekt(e)) return aufgeloest(w, mon, p.id, e);
  return null;
}

/** Der Monatseintrag einer Person (Soll, Zuschläge, Zugehörigkeit, Konto) im abgeschlossenen Monat — sonst undefined. */
export function eingefrorenerMonat(m, p, mon) {
  if (!p || !abgeschlossenerEintrag(m, mon)) return undefined;
  if (!istVerfuegbar(m, p, zeitraumMonat(mon))) return undefined;
  const st = freezeStatus(m, mon);
  if (!st || st.unbekannt) return undefined;
  const w = objekt(m[IST_EINGEFROREN]) ? m[IST_EINGEFROREN] : {};
  const e = w[`${p.id}|${mon}`];
  return objekt(e) ? e : undefined;
}

/** Der Betriebseintrag (Dienstarten, Lohnarten, Zuschlagsregeln) im abgeschlossenen Monat — sonst undefined. */
export function eingefrorenerBetrieb(m, mon) {
  const st = freezeStatus(m, mon);
  if (!st || st.unbekannt) return undefined;
  const w = objekt(m[IST_EINGEFROREN]) ? m[IST_EINGEFROREN] : {};
  const e = w[betriebsSchluessel(mon)];
  return objekt(e) ? e : undefined;
}

/* --------------------------------------------------------------------------
   LOHNAUSGABE AUS DEM FREEZE (WP-16, Nachtrag dritter Review H-1)

   Für einen abgeschlossenen Monat (Schema 3) entstehen die DATEV-Zeilen nur aus
   dem Freeze: Lohnarten aus dem Verzeichnis, je Person Zugehörigkeit (`i`),
   Zuschläge (`z`), Bereitschaft/Ruf (`br`), Konto (`k`, Mehrarbeit) und die
   Personalangaben (`nm`) — auch für eine Person, die heute nicht mehr im
   Personalstamm steht. Oberfläche (Datei) und Server (Prüfsumme der Zeilen
   beim Bestätigen des Lohnexports) rechnen damit dieselben Zeilen.
   -------------------------------------------------------------------------- */
const DATEV_FOLGE = [["nacht", 0], ["sonntag", 1], ["feiertag", 2], ["samstag", 3]];
/**
 * DATEV-Zeilen eines abgeschlossenen Monats nur aus dem Freeze — null, wenn der Monat dafür nicht taugt (offen,
 * Schema < 3, unbekannt, Lohnarten fehlen). Personen mit unbrauchbarem Freeze fehlen (Prüffall, datevHinweise).
 * @returns {null | Array<{personalnummer: any, nachname: any, vorname: any, lohnart: string, bezeichnung: string, stunden: number, monat: string}>}
 */
export function datevAusFreeze(m, mon) {
  const st = freezeStatus(m, mon);
  if (!st || st.unbekannt || !st.reproduzierbar) return null;
  const w = objekt(m[IST_EINGEFROREN]) ? m[IST_EINGEFROREN] : {};
  const b = w[betriebsSchluessel(mon)];
  if (!objekt(b.la)) return null;
  const la = b.la;
  const zeilen = [];
  for (const [k, e] of Object.entries(w)) {
    if (!istMonatsSchluessel(k) || String(k).split("|")[1] !== mon || !objekt(e)) continue;
    if (e.i !== 1) continue;
    const pid = String(k).split("|")[0];
    if (freezeDefekt(m, { id: pid }, mon, st)) continue;
    const nm = Array.isArray(e.nm) ? e.nm : [pid, null, null];
    const eintrag = (schluessel, stunden) => {
      if (!Number.isFinite(stunden) || Math.abs(stunden) < 0.01) return;
      const l = la[schluessel] || { nr: "9999", text: schluessel };
      zeilen.push({ personalnummer: nm[0], nachname: nm[1], vorname: nm[2],
        lohnart: l.nr, bezeichnung: l.text, stunden: Math.round(stunden * 100) / 100, monat: mon });
    };
    const z = Array.isArray(e.z) ? e.z : [];
    for (const [s, i] of DATEV_FOLGE) eintrag(s, Number(z[i]) || 0);
    const br = Array.isArray(e.br) ? e.br : [];
    eintrag("bereitschaft", Number(br[0]) || 0);
    eintrag("ruf", Number(br[1]) || 0);
    /* W9-Lohn 3: mit der eingefrorenen Wahl „zuwachs“ der Zuwachs des Monats (kz), sonst der Kontostand (k). */
    const ma = objekt(la.mehrarbeit) && la.mehrarbeit.form === "zuwachs" ? e.kz : e.k;
    if (Number.isFinite(ma) && ma > 0) eintrag("mehrarbeit", ma);
  }
  return zeilen;
}

/**
 * Hinweise zur Lohnausgabe eines abgeschlossenen Monats — Prüffälle statt stiller Zahlen (null: Monat offen):
 *   unbekannt         Freeze unbrauchbar (Version, Verzeichnis): keine Zeilen;
 *   nichtReproduzierbar  Schema 1/2: Soll/Zuschläge/Konto teils mit heutigen Stammdaten gerechnet;
 *   lohnartenFehlen   Verzeichnis ohne Lohnarten: keine Zeilen;
 *   entfernt          Personen im Freeze, die nicht mehr im Personalstamm stehen (Zeilen bleiben, aus dem Abschluss);
 *   kontoFehlt        Personen, deren Konto zum Abschluss nicht rechenbar war (mit „Kontostand“: keine Mehrarbeitszeile);
 *   zuwachsFehlt      nur mit der Wahl „Zuwachs“ (W9-Lohn 3, W10 L-34): Personen ohne rechenbares Ist − Soll des Monats (keine Zeile);
 *   vormonateOffen    Vormonate des Jahres, die beim Abschluss offen waren oder es heute sind (Konto vorläufig);
 *   vormonatGeaendert Vormonate, die beim Abschluss abgeschlossen waren und seitdem wiederöffnet und neu
 *                     abgeschlossen wurden (andere Kennung als in `vs`) — das Konto ist veraltet (Nachtrag vierter
 *                     Review A-1);
 *   ausgetreten       nur historische Alt-Freezes (vor A-5 Variante A, i: 0): Personen, die am 28. nicht im Dienst waren
 *                     und damals keine Zeilen erhielten (P07: nicht rückwirkend verändert); neue Freezes setzen i: 1;
 *   uebertragGeaendert  Personen, deren Übertrag sich seit einem früher abgeschlossenen Monat des Jahres geändert hat
 *                     (`ue` dort anders) — der Übertrag hat keinen Jahresbezug (A-4), nichts umgerechnet;
 *   uebertragJahreswechsel  der Monat wurde erst im Folgejahr abgeschlossen — der Übertrag könnte schon der des
 *                     neuen Jahres sein (A-4);
 *   rechenstand       der Abschluss entstand mit einem anderen Rechenstand (Code-Konstanten, N-d).
 */
export function datevHinweise(m, mon) {
  const st = freezeStatus(m, mon);
  if (!st) return null;
  const leer = { entfernt: [], kontoFehlt: [], vormonateOffen: [], vormonatGeaendert: [], ausgetreten: [], uebertragGeaendert: [],
    uebertragJahreswechsel: false };
  if (st.unbekannt) return { unbekannt: true, ...(st.grund === "geloescht" ? { geloescht: true } : {}), ...leer };
  const w = objekt(m[IST_EINGEFROREN]) ? m[IST_EINGEFROREN] : {};
  const b = w[betriebsSchluessel(mon)];
  const stamm = new Map(liste(m.personen).map((p) => [String(p.id), p]));
  const entfernt = [], kontoFehlt = [], ausgetreten = [], uebertragGeaendert = [], zuwachsFehlt = [],
    bereitschaftKontoOhneGrundlage = [], bereitschaftUngeklaert = [];
  const zuwachs = objekt(b) && objekt(b.la) && objekt(b.la.mehrarbeit) && b.la.mehrarbeit.form === "zuwachs";
  /* Die abgeschlossenen Vormonate des Jahres, jüngster zuerst — für den Übertrag (A-4). */
  const frueher = vormonate(mon).filter((x) => abgeschlossenerEintrag(m, x)).reverse();
  if (st.reproduzierbar) for (const [k, e] of Object.entries(w)) {
    if (!istMonatsSchluessel(k) || String(k).split("|")[1] !== mon || !objekt(e)) continue;
    const pid = String(k).split("|")[0];
    const nm = Array.isArray(e.nm) ? e.nm : [pid, null, null];
    const wer = { personId: pid, personalnummer: nm[0], nachname: nm[1], vorname: nm[2] };
    if (e.i !== 1) {
      const p = stamm.get(pid);
      const aus = p && typeof p.austritt === "string" && p.austritt.slice(0, 7) === mon ? p.austritt.slice(0, 10) : null;
      if (e.i === 0) ausgetreten.push({ ...wer, austritt: aus });
      continue;
    }
    if (!stamm.has(pid)) entfernt.push(wer);
    /* W10 L-34: mit „Zuwachs“ hängt die Zeile nur an kz (Ist − Soll des Monats), nicht am Konto. */
    /* Vor dem Kontobeginn (vk) gibt es kein Konto — kein Prüffall, keine Mehrarbeitszeile. */
    if (typeof e.vk === "string") { /* nichts */ }
    else if (zuwachs && !Number.isFinite(e.kz)) zuwachsFehlt.push(wer);
    else if (!Number.isFinite(e.k)) kontoFehlt.push(wer);
    const br = bereitschaftAusFreeze(e);
    if (br.ohneGrundlage > 0)
      bereitschaftKontoOhneGrundlage.push({ ...wer, anzahl: br.ohneGrundlage });
    if (br.ungeklaert > 0)
      bereitschaftUngeklaert.push({ ...wer, anzahl: br.ungeklaert });
    if (Number.isFinite(e.ue)) for (const x of frueher) {
      const v = w[`${pid}|${x}`];
      if (!objekt(v) || !Number.isFinite(v.ue)) continue;
      /* E-KONTO-2 B: Ein Unterschied, der nur daher kommt, dass der Startsaldo (sa) statt des Stundenübertrags gilt, ist kein „Übertrag geändert“. */
      const vomStartsaldo = (z) => objekt(z.sa) && Number.isFinite(z.sa.h) && z.ue === z.sa.h;
      if (v.ue !== e.ue && !(vomStartsaldo(e) !== vomStartsaldo(v) && (vomStartsaldo(e) || vomStartsaldo(v)))) uebertragGeaendert.push({ ...wer, ue: e.ue, vorher: v.ue, seit: x });
      break;
    }
  }
  const offenHeute = vormonate(mon).filter((x) => !abgeschlossenerEintrag(m, x));
  /* Monate ganz vor dem Kontobeginn dieses Monats haben kein Konto — sie machen es nicht vorläufig. */
  const kb = kontobasis(m, mon);
  const vormonateOffen = [...new Set([...(objekt(b) && Array.isArray(b.vo) ? b.vo : []), ...offenHeute])]
    .filter((x) => !kb || x >= kb.slice(0, 7)).sort();
  const vs = objekt(b) && objekt(b.vs) ? b.vs : {};
  const vormonatGeaendert = Object.keys(vs).filter((x) => {
    const v = abgeschlossenerEintrag(m, x);
    return !!v && abschlussKennung(v) !== vs[x];
  }).sort();
  const ab = abgeschlossenerEintrag(m, mon);
  /* E-KONTO-3 A: Mit Jahresbezug (ja, ab 2027) ist der eingefrorene Übertrag der Anfang dieses Jahres — kein Hinweis. */
  const uebertragJahreswechsel = !!st.reproduzierbar && !!ab && typeof ab.am === "string" && ab.am.slice(0, 4) > mon.slice(0, 4)
    && !(objekt(b) && b.ja !== undefined);
  return { unbekannt: false, nichtReproduzierbar: !st.reproduzierbar, schema: st.schema,
    lohnartenFehlen: st.schema >= 2 && objekt(b) && !objekt(b.la), entfernt, kontoFehlt, vormonateOffen,
    vormonatGeaendert, ausgetreten, uebertragGeaendert, uebertragJahreswechsel,
    /* E-KONTO-3 Review B5: ein Monat ab 2027, noch ohne Jahresbezug abgeschlossen (vor der Auslieferung) — sein Konto beginnt
       beim Stundenübertrag, spätere Monate mit dem Vorjahressaldo. Wiederöffnen und neu abschließen. */
    ohneJahresbezug: !!st.reproduzierbar && Number(mon.slice(0, 4)) >= ERSTES_UEBERTRAG_JAHR && !(objekt(b) && b.ja !== undefined),
    /* W9-Lohn 3: nur mit der Wahl Zuwachs — Personen ohne Konto des Vormonats (keine Mehrarbeitszeile). */
    ...(zuwachs ? { zuwachsFehlt } : {}),
    ...(bereitschaftKontoOhneGrundlage.length ? { bereitschaftKontoOhneGrundlage } : {}),
    ...(bereitschaftUngeklaert.length ? { bereitschaftUngeklaert } : {}),
    rechenstand: st.reproduzierbar && objekt(b) && b.rv !== RECHEN_STAND ? (b.rv ?? null) : undefined };
}

/** Das eingefrorene Ist einer Person für die Auskunft (Art. 15): Tage mit aufgelöster Dienstart, Monatseinträge. */
export function eingefrorenFuerPerson(m, pid) {
  const w = m && objekt(m[IST_EINGEFROREN]) ? m[IST_EINGEFROREN] : {};
  const aus = {};
  for (const [k, v] of Object.entries(w)) {
    if (String(k).split("|")[0] !== String(pid) || !objekt(v)) continue;
    aus[k] = istTagesSchluessel(k) ? aufgeloest(w, String(k).split("|")[1].slice(0, 7), pid, v) : v;
  }
  return aus;
}

/** Die Dienstart eines eingefrorenen Tages (ungeplanter Dienst: mit Namen wie in der Oberfläche). */
export function eingefrorenerDienst(e) {
  if (!objekt(e) || !objekt(e.da)) return null;
  return e.da.ungeplant === true ? { name: UNGEPLANT_NAME, ...e.da } : e.da;
}

