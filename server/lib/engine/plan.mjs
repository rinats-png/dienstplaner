/* ==========================================================================
   RECHENKERN — PLANRECHNUNG (WP-I12)

   Die Planrechnung je Mandant (Besetzung, Personentag, Soll/Ist, Stundenkonto), aus src/lib/fachlogik.js
   unverändert herausgelöst (WP-39 → WP-I12). Rein: kein React, kein DOM, kein Netz, kein Dateizugriff;
   die Eingabe (ein Mandant) wird nie verändert (nur der Zwischenspeicher je Bestand in einer WeakMap).
   Das Tagesdatum kommt aus ./zeit.mjs (heute) und ist für Gegenrechnungen festlegbar.
   ========================================================================== */
import { ABW_WEITERE, entgeltStatus } from "./abwesenheitsarten.mjs";
import { imDienst, imDienstZeitraum, einheitAm, planDienst, nachtschwelle, nachweisStand as fpNachweisStand, qualGueltig as fpQualGueltig, NACHWEIS_VORLAUF, schichtmodellWirkungAm, hatServerFolge, versatzTageVon, imSchichtdienstAm } from "../fachpruefung.mjs";
import { postenBesatzung as postenBesatzungRechnen, mindestFuer, mindestTagOffen, eingefrorenerMonat, abschlussLuecke, freezeStatus, sollMonat, sollZeitraum, nachtAnteilAm, eingefrorenerTag, eingefrorenerDienst, feiertagFuer } from "../isteinfrieren.mjs";
import { istEntwurfstag } from "../planfreigabe.mjs";
import { dim_, pad, addDays, dow, istNachtdienst, between, dauerAm, brutto, dauer } from "../regelwerk.mjs";
import { istVerfuegbar, zeitraumMonat, zeitraumJahr, IST_NICHT_VERFUEGBAR, zeitraumBisMonat, istZeitFuer, ungeplanterDienst, zurPruefung } from "../istdaten.mjs";
import { gewertet, bereitschaftBegleitfelder, bereitschaftAusFreeze, bereitschaftKontoMinuten } from "../lohnrechnung.mjs";
import { bereitschaftIndex, bereitschaftMonatsMinuten, bereitschaftKontoTage } from "../modul-bereitschaftsdienst.mjs";
import { heute } from "./zeit.mjs";
import { kontoAbAus, kontobasis, kontobeginn, monatsende } from "../stundenkonto-beginn.mjs";
import { jahresAnfang, geraeumtVor } from "../stundenkonto-uebertrag.mjs";
import { buchungen, buchungenSumme } from "../stundenkonto-buchungen.mjs";
import { neustartIm } from "../beschaeftigung.mjs";
import { gutschriftTag } from "../monatssoll.mjs";

export const ABW = [
  { id: "urlaub", label: "Urlaub", kurz: "U", farbe: "#2E6B4F", urlaub: true, bezahlt: true, rang: 3 },
  { id: "krank", label: "Krank", kurz: "K", farbe: "#B3261E", urlaub: false, bezahlt: true, rang: 5 },
  { id: "schulung", label: "Schulung", kurz: "S", farbe: "#35506B", urlaub: false, bezahlt: true, rang: 4 },
  { id: "frei", label: "Freistellung", kurz: "F", farbe: "#878C93", urlaub: false, bezahlt: false, rang: 1 },
  { id: "sonst", label: "Sonstiges", kurz: "X", farbe: "#8A5A00", urlaub: false, bezahlt: true, rang: 2 },
  { id: "ausgleich", label: "Freizeitausgleich", kurz: "A", farbe: "#0369A1", urlaub: false, bezahlt: false, rang: 2 },
  ...ABW_WEITERE,
];
/* WP-27: Wer Abwesenheiten nur gekürzt bekommt (Betriebsrat, Beschäftigte für
   fremde Personen), sieht „abwesend" — nicht „Sonstiges". */
export const ABW_NEUTRAL = { id: "abwesend", label: "abwesend", kurz: "–", farbe: ABW[3].farbe, urlaub: false, bezahlt: true, rang: 1 };
export const abwArt = (id) => ABW.find((a) => a.id === id) || (id === "abwesend" ? ABW_NEUTRAL : ABW[4]);
/* ==========================================================================
   ENGINE — arbeitet immer auf genau einem Mandanten
   ========================================================================== */
export const _c = new WeakMap();
/** Optionaler Lauf-Cache für istStunden (nur von planer.mjs bei !hatPosten gesetzt):
    { ymPlan: string, pIdx: Map<any, number>, revs: Int32Array, cache: Map<string, { rev: number, val: any }> } */
const _istLauf = new WeakMap();
export function istLaufCacheSetzen(stand, state) {
  if (state) _istLauf.set(stand, state);
  else _istLauf.delete(stand);
}
export function istLaufCacheLesen(stand) {
  return _istLauf.get(stand) || null;
}
/** Optionaler Lauf-Cache für personTag (nur von planer.mjs bei !hatPosten && !sichtEntwuerfe gesetzt):
    { basis: Map<person, Map<day, { aktiv: boolean, plan: any, abw: any, resNoAb: any }>>,
      abByPerson: Map<any, Map<string, any>>,
      hasOverride: boolean, overridePid: any, overrideDay: string, overrideVal: any } */
const _ptagLauf = new WeakMap();
const AB_FLYWEIGHT = new Map();
const abFlyweight = (ab) => {
  let r = AB_FLYWEIGHT.get(ab);
  if (!r) {
    r = Object.freeze({ dienstId: ab === "-" ? null : ab, plan: null, abweichung: ab, abwesenheit: null, quelle: "abweichung" });
    if (AB_FLYWEIGHT.size > 512) AB_FLYWEIGHT.clear();
    AB_FLYWEIGHT.set(ab, r);
  }
  return r;
};
const BASE_EXTERN = Object.freeze({ aktiv: false, plan: null, abw: null, resNoAb: Object.freeze({ dienstId: null, plan: null, abweichung: null, abwesenheit: null, quelle: "extern" }) });
const BASE_PLAN_FLYWEIGHT = new Map();
const basePlanFlyweight = (plan) => {
  let r = BASE_PLAN_FLYWEIGHT.get(plan);
  if (!r) {
    r = Object.freeze({ aktiv: true, plan, abw: null, resNoAb: planFlyweight(plan) });
    if (BASE_PLAN_FLYWEIGHT.size > 512) BASE_PLAN_FLYWEIGHT.clear();
    BASE_PLAN_FLYWEIGHT.set(plan, r);
  }
  return r;
};
export const KEIN_AB_CACHE = Symbol("keinAbCache");
export function ptagLaufCacheSetzen(stand, state) {
  if (state) {
    state.lastAbPid = KEIN_AB_CACHE;
    state.lastAbMap = undefined;
    _ptagLauf.set(stand, state);
  } else _ptagLauf.delete(stand);
}
export function ptagLaufCacheLesen(stand) {
  return _ptagLauf.get(stand) || null;
}
export function cache(m) { let c = _c.get(m); if (!c) { c = { map: new Map(), bes: new Map(), abs: null, posten: new Map(), ptag: new WeakMap(), postenQuelle: undefined, bdIndex: null, daById: null, einheitById: null, nachtIds: null, erfRef: undefined, erfZeuge: undefined, abwRef: undefined, abwZeuge: undefined }; _c.set(m, c); } return c; }
export function besMapFuer(m) { return cache(m).bes; }
/** Cache-Schlüssel für cache(m).bes: bindet Tag `d` an `heute()`, damit Mitternachts-Abläufe von Qualifikationen nicht veralten. */
export const besSchluessel = (d) => `${d}|${heute()}`;
export const daByIdFuer = (m) => {
  const c = cache(m);
  if (!c.daById) {
    const map = new Map();
    const list = Array.isArray(m && m.dienstarten) ? m.dienstarten : [];
    for (let i = 0; i < list.length; i += 1) {
      const x = list[i];
      if (x && typeof x === "object" && !map.has(x.id)) map.set(x.id, x);
    }
    c.daById = map;
  }
  return c.daById;
};
const einheitByIdFuer = (m) => {
  const c = cache(m);
  if (!c.einheitById) {
    const map = new Map();
    const list = Array.isArray(m && m.einheiten) ? m.einheiten : [];
    for (let i = 0; i < list.length; i += 1) {
      const x = list[i];
      if (x && typeof x === "object" && !map.has(x.id)) map.set(x.id, x);
    }
    c.einheitById = map;
  }
  return c.einheitById;
};
const postenQuelleFuer = (m) => {
  const c = cache(m);
  if (c.postenQuelle === undefined) {
    const pq = new Map();
    const list = Array.isArray(m && m.dienstarten) ? m.dienstarten : [];
    for (let i = 0; i < list.length; i += 1) {
      const x = list[i];
      if (x && x.posten && x.quelle && !pq.has(x.quelle)) pq.set(x.quelle, x);
    }
    c.postenQuelle = pq;
  }
  return c.postenQuelle;
};
const EXTERN_RES = Object.freeze({ dienstId: null, plan: null, abweichung: null, abwesenheit: null, quelle: "extern" });
const PLAN_FLYWEIGHT = new Map();
const planFlyweight = (plan) => {
  let r = PLAN_FLYWEIGHT.get(plan);
  if (!r) {
    r = Object.freeze({ dienstId: plan, plan, abweichung: null, abwesenheit: null, quelle: "plan" });
    if (PLAN_FLYWEIGHT.size > 512) PLAN_FLYWEIGHT.clear();
    PLAN_FLYWEIGHT.set(plan, r);
  }
  return r;
};
const bdIndexFuer = (m) => { const c = cache(m); if (!c.bdIndex) c.bdIndex = bereitschaftIndex(m); return c.bdIndex; };
export function memo(m, k, fn) { const cm = cache(m).map; const hit = cm.get(k); if (hit !== undefined || cm.has(k)) return hit; const v = fn(); cm.set(k, v); return v; }
/**
 * Zwischenergebnisse JE PERSON (Soll, Ist, Nächte, Konto) von einem Stand `von` auf einen Stand `nach` übernehmen, der sich von `von` nur in
 * den Daten der Personen in `ausser` unterscheidet (deren Abweichungen und Abwesenheiten; alles andere ist dasselbe Objekt oder gleich).
 * Der Ausfall-Vorschlag rechnet viele gedachte Stände, die sich nur um eine Einteilung oder Abwesenheit unterscheiden: ohne das rechnete jeder
 * Stand das Konto aller Personen (200 Personen: rund 60 ms je Stand) von vorn. Das Ergebnis bleibt dasselbe, weil diese Größen nur von der Person
 * selbst abhängen — AUSSER bei Posten (personTag → postenBesatzung hängt von den Einteilungen anderer Personen am selben Tag ab): hat der Betrieb
 * eine Dienstart `posten` (oder eine Kennung mit „|“), wird nichts übernommen (0). Schon vorhandene Einträge in `nach` bleiben. Rein im Speicher, ändert kein Eingabeobjekt.
 * @param {any} von @param {any} nach @param {Set<string>} ausser Kennungen (als Zeichenkette) @returns {number} Zahl übernommener Einträge
 */
export function personenSpeicherUebernehmen(von, nach, ausser) {
  if ((Array.isArray(von.dienstarten) ? von.dienstarten : []).some((x) => x && x.posten)) return 0;
  if ((Array.isArray(von.personen) ? von.personen : []).some((x) => !x || String(x.id).includes("|"))) return 0;   // der Schlüssel ließe die Person nicht erkennen
  const cv = _c.get(von); if (!cv) return 0;
  const cn = cache(nach).map;
  let n = 0;
  for (const [k, v] of cv.map) {
    const i = k.indexOf("|"); if (i < 0 || !PERSONEN_SPEICHER.has(k.slice(0, i))) continue;
    const j = k.indexOf("|", i + 1);
    if (ausser.has(k.slice(i + 1, j < 0 ? k.length : j)) || cn.has(k)) continue;
    cn.set(k, v); n++;
  }
  return n;
}
const PERSONEN_SPEICHER = new Set(["soll", "ist", "istz", "nt", "kja", "kto", "nacht"]);
export function absIdx(m) {
  const c = cache(m); if (c.abs) return c.abs;
  const x = new Map();
  for (const a of (Array.isArray(m && m.abwesenheiten) ? m.abwesenheiten : [])) {
    if (!a) continue;
    if (!x.has(a.personId)) x.set(a.personId, []);
    x.get(a.personId).push(a);
  }
  c.abs = x; return x;
}
/* einheitAm und imDienst: server/lib/fachpruefung.mjs (WP-22). */
export const aktive = (m, d) => memo(m, `akt|${d}`, () => m.personen.filter((p) => imDienst(p, d)));
/** Beschäftigt an irgendeinem Tag von–bis (Zeitraumansichten: Jahr, Monat; W1-Livelauf 2026-12-03). */
export const aktiveImZeitraum = (m, von, bis) => memo(m, `aktz|${von}|${bis}`, () => m.personen.filter((p) => imDienstZeitraum(p, von, bis)));
export function abwesenheitAm(m, pid, d) {
  const l = absIdx(m).get(pid); if (!l) return null;
  let best = null;
  for (const a of l) if (a && a.von <= d && a.bis >= d && (!best || abwArt(a.art).rang > abwArt(best.art).rang)) best = a;
  return best;
}
/* versatzTageVon, zyklusLaenge und einheitDienst (Schichtfolge einer Einheit)
   stehen seit WP-22 in server/lib/fachpruefung.mjs — der Server rechnet
   damit dieselbe Folge. Ein Betrieb ohne zyklus.tage liefert dort null. */
/* mindestFuer (C5: ein Feiertag hebt die Vorgabe an, senkt sie nie) und die Postenbesetzung stehen seit
   WP-16 (Review H1) in server/lib/isteinfrieren.mjs: Der Server friert beim Monatsabschluss das Ist mit
   derselben Planrechnung ein. Hier nur der Zwischenspeicher je Bestand. */
export const postenBesatzung = (m, eid, d, pid) => postenBesatzungRechnen(m, eid, d, pid, cache(m).posten);
export function personTag(m, p, d) {
  const lauf = _ptagLauf.get(m);
  if (lauf !== undefined) {
    let pMap;
    if (lauf.lastP === p) {
      pMap = lauf.lastPMap;
    } else {
      const laufBasis = lauf.basis;
      pMap = laufBasis.get(p);
      if (pMap === undefined) {
        pMap = new Map();
        laufBasis.set(p, pMap);
      }
      lauf.lastP = p;
      lauf.lastPMap = pMap;
    }
    let base = pMap.get(d);
    if (base === undefined) {
      const aktiv = imDienst(p, d);
      if (!aktiv) {
        base = BASE_EXTERN;
      } else {
        let abw = null;
        let abs = lauf.abs;
        if (abs === undefined) { abs = cache(m).abs || absIdx(m); lauf.abs = abs; }
        const l = abs.size ? abs.get(p.id) : undefined;
        if (l) {
          let abwRang = -1;
          for (let i = 0; i < l.length; i += 1) {
            const a = l[i];
            if (a.von <= d && a.bis >= d) {
              const r = abwArt(a.art).rang;
              if (!abw || r > abwRang) { abw = a; abwRang = r; }
            }
          }
        }
        const plan = planDienst(m, p, d, einheitAm(p, d));
        base = !abw
          ? basePlanFlyweight(plan)
          : { aktiv: true, plan, abw, resNoAb: { dienstId: null, plan, abweichung: null, abwesenheit: abw, quelle: "plan" } };
      }
      if (pMap.size >= 1024) {
        const aeltester = pMap.keys().next().value;
        if (aeltester !== undefined) pMap.delete(aeltester);
      }
      pMap.set(d, base);
    }
    if (!base.aktiv) return EXTERN_RES;
    let ab;
    if (lauf.hasOverride && d === lauf.overrideDay && p.id === lauf.overridePid) {
      ab = lauf.overrideVal;
    } else if (lauf.abByPerson.size > 0 && (lauf.minD === undefined || (d >= lauf.minD && d <= lauf.maxD))) {
      let pAb;
      if (lauf.lastAbPid === p.id) {
        pAb = lauf.lastAbMap;
      } else {
        pAb = lauf.abByPerson.get(p.id);
        lauf.lastAbPid = p.id;
        lauf.lastAbMap = pAb;
      }
      ab = pAb !== undefined ? pAb.get(d) : undefined;
    } else {
      ab = undefined;
    }
    if (ab === undefined) return base.resNoAb;
    if (!base.abw && base.plan === null) return abFlyweight(ab);
    return {
      dienstId: base.abw ? null : (ab === "-" ? null : ab),
      plan: base.plan,
      abweichung: ab,
      abwesenheit: base.abw,
      quelle: "abweichung",
    };
  }
  const c = cache(m);
  const aktiv = imDienst(p, d);
  const sicht = m.sichtEntwuerfe || null;
  const entwurf = !!(aktiv && sicht && istEntwurfstag(m, d, sicht.heute));
  const sm = aktiv && !entwurf ? schichtmodellWirkungAm(d, m) : false;
  const abMap = m.abweichungen;
  const ab = aktiv && !entwurf && abMap ? abMap[`${p.id}|${d}`] : undefined;
  let abw = null;
  if (aktiv) {
    const abs = c.abs || absIdx(m);
    const l = abs.size ? abs.get(p.id) : undefined;
    if (l) {
      let abwRang = -1;
      for (let i = 0; i < l.length; i += 1) {
        const a = l[i];
        if (a.von <= d && a.bis >= d) {
          const r = abwArt(a.art).rang;
          if (!abw || r > abwRang) { abw = a; abwRang = r; }
        }
      }
    }
  }
  let jeTag = c.ptag.get(p);
  if (jeTag) {
    const hit = jeTag.get(d);
    if (hit !== undefined) {
      if (hit === EXTERN_RES) {
        if (!aktiv) return EXTERN_RES;
      } else if (hit.res === undefined) {
        if (aktiv && !entwurf && !sm && ab === undefined && !abw) return hit;
      } else if (hit.aktiv === aktiv && hit.entwurf === entwurf && hit.sm === sm && hit.ab === ab && hit.abw === abw) {
        return hit.res;
      }
    }
  } else {
    jeTag = new Map();
    c.ptag.set(p, jeTag);
  }
  let res;
  let eintrag;
  if (!aktiv) {
    res = EXTERN_RES;
    eintrag = EXTERN_RES;
  } else if (entwurf) {
    res = { dienstId: null, plan: null, abweichung: null, abwesenheit: abw, quelle: "entwurf" };
    eintrag = { aktiv, entwurf, sm, ab, abw, res };
  } else {
    const eid = einheitAm(p, d);
    // Geschäftszimmer: Planung und Leitung fahren keine Rotation mit.
    // Sie erscheinen im Plan nur durch ausdrückliche Zuweisung.
    /* Schichtfolge mit Teilzeit (IMP-6: bei eingeschalteter Planwirkung das zugeordnete Modell; aus: wörtlich wie bisher). */
    const plan = planDienst(m, p, d, eid);
    let basis = ab !== undefined ? (ab === "-" ? null : ab) : plan;
    if (ab === undefined && plan) {
      const po = postenQuelleFuer(m).get(plan);
      if (po && postenBesatzung(m, eid, d, po.id).has(p.id)) basis = po.id;
    }
    const reinerPlan = ab === undefined && !abw && basis === plan;
    res = reinerPlan
      ? planFlyweight(plan)
      : { dienstId: abw ? null : basis, plan, abweichung: ab !== undefined ? ab : null, abwesenheit: abw,
        quelle: ab !== undefined ? "abweichung" : "plan" };
    eintrag = reinerPlan && !sm ? res : { aktiv, entwurf, sm, ab, abw, res };
  }
  if (!jeTag.has(d) && jeTag.size >= 512) {
    const aeltester = jeTag.keys().next().value;
    if (aeltester !== undefined) jeTag.delete(aeltester);
  }
  jeTag.set(d, eintrag);
  return res;
}
export function besetzung(m, d) {
  const bm = cache(m).bes;
  const bk = besSchluessel(d);
  const hit = bm.get(bk);
  if (hit !== undefined) return hit;
  const out = {};
  for (const da of (Array.isArray(m && m.dienstarten) ? m.dienstarten : [])) out[da.id] = { da, personen: [], soll: mindestFuer(m, da, d) };
  besetzungFuellen(m, d, out);
  for (const k of Object.keys(out)) {
    const e = out[k];
    e.anzahl = e.personen.length; e.diff = e.anzahl - e.soll;
    const mq = e.da.mindestQual;
    if (mq !== undefined && mq !== null && (typeof mq !== "object" || Array.isArray(mq))) {
      e.qual = [{ qid: "mindestQual", noetig: 1, ist: 0, ok: false, offen: true }];
    } else {
      e.qual = Object.entries(mq || {}).flatMap(([qid, n]) => {
        if (n === undefined || n === null || n === 0) return [];
        if (typeof n !== "number" || !Number.isInteger(n) || n < 0) return /** @type {{ qid: string, noetig: any, ist: number, ok: boolean, offen?: boolean }[]} */ ([{ qid, noetig: n, ist: 0, ok: false, offen: true }]);
        const ist = e.personen.filter((p) => qualGueltig(m, p, qid, d)).length;
        return /** @type {{ qid: string, noetig: any, ist: number, ok: boolean, offen?: boolean }[]} */ ([{ qid, noetig: n, ist, ok: ist >= n }]);
      });
    }
    e.qualFehlt = e.qual.some((q) => !q.ok);
    e.status = e.diff < -1 ? "danger" : e.diff < 0 || e.qualFehlt ? "warn" : "ok";
    /* A-4 (ABN-A4): Bedarf an diesem Tag nicht festgelegt — Altdienstart ohne mindest oder mit einem Tageswert,
       den mindestFeldStatus nicht als gültig einstuft (null, leer, false, Liste, negativ …; am Feiertag auch der
       So-Wert; mindestTagOffen). Posten brauchen keinen Bedarf (wie in der Planungsreife); bei ihnen zählt nur
       ein Tageswert, der keine Zahl ergibt. Nur Kennzeichen für die Anzeige („Bedarf nicht festgelegt" statt
       0/0 oder NaN); soll, diff und status bleiben wie bisher. Das Feld fehlt bei festgelegtem Bedarf ganz. */
    if ((!e.da.posten && mindestTagOffen(m, e.da, d)) || !Number.isFinite(e.soll)) e.bedarfOffen = true;
    /* W79 F7 (Entscheidung 04.12.2026 15:00, F7; P2-17): nicht festgelegter Bedarf erscheint nie als erfüllt — neutraler
       Status „offen“ (grau, „Bedarf nicht festgelegt“), wie in der Bereichsrechnung (bereich.mjs). soll und diff bleiben,
       damit keine Zahl erfunden wird; Zähler fragen bedarfOffen bzw. besetzungUrteil. */
    if (e.bedarfOffen) e.status = "offen";
  }
  bm.set(bk, out);
  return out;
}

const _besAbTagIdx = new WeakMap();
function besAbweichungenAm(m, d) {
  const abMap = m.abweichungen;
  if (!abMap || typeof abMap !== "object") return undefined;
  const proto = Object.getPrototypeOf(abMap);
  if (proto !== Object.prototype && proto !== null) return null;
  let entry = _besAbTagIdx.get(m);
  if (!entry || entry.ref !== abMap) {
    entry = { ref: abMap, calls: 0, byDay: undefined };
    _besAbTagIdx.set(m, entry);
  }
  entry.calls += 1;
  if (entry.byDay === undefined) {
    const keys = Object.keys(abMap);
    if (keys.length === 0) {
      entry.byDay = null;
    } else if (keys.length <= 20000 || entry.calls >= 2) {
      const byDay = new Map();
      for (let i = 0; i < keys.length; i += 1) {
        const k = keys[i];
        const val = abMap[k];
        if (val === undefined) continue;
        const sep = k.lastIndexOf("|");
        if (sep < 0) continue;
        const tag = k.slice(sep + 1);
        const pid = k.slice(0, sep);
        let dm = byDay.get(tag);
        if (dm === undefined) { dm = new Map(); byDay.set(tag, dm); }
        dm.set(pid, val);
      }
      entry.byDay = byDay;
    } else {
      return null;
    }
  }
  return entry.byDay === null ? undefined : entry.byDay.get(d);
}
function besetzungFuellen(m, d, out) {
  if (_ptagLauf.get(m) !== undefined || postenQuelleFuer(m).size > 0 || schichtmodellWirkungAm(d, m)) {
    for (const p of aktive(m, d)) { const t = personTag(m, p, d); if (t.dienstId && out[t.dienstId]) out[t.dienstId].personen.push(p); }
    return;
  }
  const sicht = m.sichtEntwuerfe || null;
  if (sicht && istEntwurfstag(m, d, sicht.heute)) return;
  const c = cache(m);
  const abs = c.abs || absIdx(m);
  let abwSet = null;
  if (abs.size > 0 && Array.isArray(m.abwesenheiten) && m.abwesenheiten.length <= 5000) {
    abwSet = new Set();
    const abwArr = m.abwesenheiten;
    for (let i = 0; i < abwArr.length; i += 1) {
      const a = abwArr[i];
      if (a && a.von <= d && a.bis >= d) abwSet.add(a.personId);
    }
  }
  const dayAb = besAbweichungenAm(m, d);
  let zTage = m.zyklus && Array.isArray(m.zyklus.tage) && m.zyklus.tage.length && typeof m.anker === "string" ? m.zyklus.tage : null;
  if (zTage) {
    let hatDienst = false;
    for (let i = 0; i < zTage.length; i += 1) {
      const zt = zTage[i];
      if (zt && zt !== "-") { hatDienst = true; break; }
    }
    if (!hatDienst) zTage = null;
  }
  const zLen = zTage ? zTage.length : 0;
  const baseDiff = zLen ? between(m.anker, d) : 0;
  const einheitById = zLen ? einheitByIdFuer(m) : null;
  const edCache = zLen ? new Map() : null;
  const aktCache = c.map.get(`akt|${d}`);
  const personen = aktCache !== undefined ? aktCache : (Array.isArray(m && m.personen) ? m.personen : []);
  const filterAktiv = aktCache === undefined;
  for (let i = 0; i < personen.length; i += 1) {
    const p = personen[i];
    if (filterAktiv && !imDienst(p, d)) continue;
    if (abwSet !== null) {
      if (abwSet.has(p.id)) continue;
    } else if (abs.size > 0) {
      const l = abs.get(p.id);
      if (l) {
        let abwesend = false;
        for (let j = 0; j < l.length; j += 1) {
          const a = l[j];
          if (a.von <= d && a.bis >= d) { abwesend = true; break; }
        }
        if (abwesend) continue;
      }
    }
    const ab = dayAb === undefined
      ? undefined
      : (dayAb === null ? m.abweichungen[`${p.id}|${d}`] : dayAb.get(typeof p.id === "string" ? p.id : String(p.id)));
    if (ab !== undefined) {
      if (ab && ab !== "-" && out[ab]) out[ab].personen.push(p);
      continue;
    }
    if (hatServerFolge(p)) {
      const plan = planDienst(m, p, d, einheitAm(p, d));
      if (plan && out[plan]) out[plan].personen.push(p);
      continue;
    }
    if (!zLen || p.springer || !imSchichtdienstAm(p, d)) continue;
    const eid = einheitAm(p, d);
    if (!eid) continue;
    let plan;
    if (p.teilzeit && p.teilzeit.aktiv) {
      plan = planDienst(m, p, d, eid);
    } else {
      plan = edCache.get(eid);
      if (plan === undefined) {
        const e = einheitById.get(eid);
        if (!e || e.pool) plan = null;
        else {
          const tid = zTage[(((baseDiff + versatzTageVon(e)) % zLen) + zLen) % zLen];
          plan = tid && tid !== "-" ? tid : null;
        }
        edCache.set(eid, plan);
      }
    }
    if (plan && out[plan]) out[plan].personen.push(p);
  }
}

/** W79 F7: die drei Urteile der Besetzung (Ampel). */
export const BESETZUNG_URTEIL_TEXT = Object.freeze({ ausreichend: "ausreichend", unterbesetzung: "Unterbesetzung",
  "ohne-grundlage": "Bedarf nicht festgelegt" });
/**
 * Urteil über einen Eintrag aus besetzung(): „ohne-grundlage“ (Bedarf nicht festgelegt, nie erfüllt), „unterbesetzung“
 * (weniger eingeteilt als festgelegt) oder „ausreichend“. Fehlt der Eintrag: ohne Grundlage (fail-closed).
 * @param {any} b @returns {"ausreichend"|"unterbesetzung"|"ohne-grundlage"}
 */
export function besetzungUrteil(b) {
  if (!b || b.bedarfOffen === true || !Number.isFinite(b.soll) || !Number.isFinite(b.diff)) return "ohne-grundlage";
  return b.diff < 0 ? "unterbesetzung" : "ausreichend";
}
export function sollStunden(m, p, ym) {
  return memo(m, `soll|${p.id}|${ym}`, () => {
    /* Abgeschlossener Monat (WP-16, Nachtrag M-neu-2): das Soll zum Abschluss — spätere Änderungen an
       Wochenstunden, Eintritt/Austritt, Standort oder Bundesland ändern es nicht. */
    const fm = eingefrorenerMonat(m, p, ym);
    if (fm && Number.isFinite(fm.s) && !abschlussLuecke(m, p, ym)) return fm.s;
    /* Schema ≥ 2 (WP-16, Nachtrag dritter Review M-1/N-e): ohne brauchbaren Monatseintrag kein live gerechnetes
       Soll — „nicht verfügbar" (null), auch für Rollen, die den Eintrag nicht sehen (Betriebsrat, Schicht-
       verantwortung ohne den ganzen Monat im Bereich). Nur wer im Monat gar nicht im Dienst war, hat Soll 0. */
    const st = freezeStatus(m, ym);
    if (st && (st.unbekannt || st.schema >= 2) && !(fm && !Number.isFinite(fm.s) && !abschlussLuecke(m, p, ym))) {
      const y = Number(ym.slice(0, 4)), mo = Number(ym.slice(5, 7));
      let im = false;
      for (let i = 1; i <= dim_(y, mo - 1) && !im; i++) im = imDienst(p, `${ym}-${pad(i)}`);
      return im ? null : 0;
    }
    return sollMonat(m, p, ym);
  });
}
const MONAT_TAGE_PLAN = new Map();
function monatTagePlan(ym, y, mo) {
  let tage = MONAT_TAGE_PLAN.get(ym);
  if (!tage) {
    const n = dim_(y, mo - 1);
    tage = new Array(n);
    for (let i = 1; i <= n; i += 1) tage[i - 1] = `${ym}-${pad(i)}`;
    if (MONAT_TAGE_PLAN.size > 4096) MONAT_TAGE_PLAN.clear();
    MONAT_TAGE_PLAN.set(ym, tage);
  }
  return tage;
}
const istObjLeerGecacht = (c, obj, refFeld, zeugeFeld) => {
  if (!obj || typeof obj !== "object") return true;
  if (c[refFeld] === obj && c[zeugeFeld] !== undefined && Object.prototype.hasOwnProperty.call(obj, c[zeugeFeld])) return false;
  for (const k in obj) {
    if (Object.prototype.hasOwnProperty.call(obj, k)) {
      c[refFeld] = obj;
      c[zeugeFeld] = k;
      return false;
    }
  }
  if (c[refFeld] === obj) {
    c[refFeld] = undefined;
    c[zeugeFeld] = undefined;
  }
  return true;
};
const MONAT_NON_DST = new Map();
function monatNonDst(ym, y, mo, tage) {
  let mask = MONAT_NON_DST.get(ym);
  if (mask === undefined) {
    if (y < 2000 || y > 2999) {
      mask = null;
    } else {
      const n = tage.length;
      mask = new Uint8Array(n);
      mask.fill(1);
      if (mo === 3 || mo === 10) {
        let lastSun = -1;
        for (let i = n - 1; i >= 0; i -= 1) {
          if (dow(tage[i]) === 6) { lastSun = i; break; }
        }
        if (lastSun >= 0) {
          mask[lastSun] = 0;
          if (lastSun > 0) mask[lastSun - 1] = 0;
        }
      }
    }
    if (MONAT_NON_DST.size > 4096) MONAT_NON_DST.clear();
    MONAT_NON_DST.set(ym, mask);
  }
  return mask;
}
export function istStunden(m, p, ym, opt) {
  /* Ohne Zugang zu den Ist-Daten (Rollenschutz, src/istdaten.js) gibt es keine
     Ist-Stunden — auch nicht aus dem Plan. */
  const optGebunden = !!(opt && m && opt._m === m && opt._ym === ym && opt._abwRef === m.abweichungen && opt._erfRef === m.erfassung);
  const zm = optGebunden && opt.zm ? opt.zm : null;
  if (m && m.sichtIstDaten && !(zm ? istVerfuegbar(m, p, zm) : istVerfuegbar(m, p, zeitraumMonat(ym)))) return IST_NICHT_VERFUEGBAR;
  /* Abgeschlossener Monat ohne Freeze dieser Person (WP-16, Nachtrag N3): nicht 0 h, sondern Prüffall. */
  if (abschlussLuecke(m, p, ym)) return { ...IST_NICHT_VERFUEGBAR, abschlussLuecke: true };
  const abwMonate = opt && opt.abwMonate ? opt.abwMonate : null;
  const erfMonate = opt && opt.erfMonate ? opt.erfMonate : null;
  const abwMonatByPerson = optGebunden && opt.abwMonatByPerson ? opt.abwMonatByPerson : null;
  const erfMonatByPerson = optGebunden && opt.erfMonatByPerson ? opt.erfMonatByPerson : null;
  const pidStr = (abwMonatByPerson || erfMonatByPerson) ? (typeof p.id === "string" ? p.id : String(p.id)) : "";
  const lauf = _istLauf.get(m);
  const laufPos = lauf ? lauf.pIdx.get(p.id) : undefined;
  const laufRev = laufPos !== undefined ? (ym === lauf.ymPlan ? lauf.revs[laufPos] : 0) : -1;
  const laufKey = laufPos !== undefined ? `${p.id}|${ym}` : "";
  if (laufPos !== undefined) {
    const hit = lauf.cache.get(laufKey);
    if (hit !== undefined && hit.rev === laufRev) return hit.val;
  }
  const c = cache(m);
  const cMap = c.map;
  const istKey = `ist|${p.id}|${ym}`;
  const istHit = cMap.get(istKey);
  if (istHit !== undefined) {
    if (laufPos !== undefined) lauf.cache.set(laufKey, { rev: laufRev, val: istHit });
    return istHit;
  }
  const berechne = () => {
    const y = Number(ym.slice(0, 4)), mo = Number(ym.slice(5, 7));
    const tage = monatTagePlan(ym, y, mo);
    const n = tage.length;
    const tag1 = tage[0];
    const tagN = tage[n - 1];
    const fm = eingefrorenerMonat(m, p, ym);
    const erfassung = m.erfassung && typeof m.erfassung === "object" ? m.erfassung : null;
    const erfPersonArr = erfMonatByPerson ? (erfMonatByPerson.get(pidStr) || null) : null;
    const skipErf = !erfassung || (erfMonatByPerson ? !erfPersonArr : (erfMonate ? !erfMonate.has(`${p.id}|${ym}`) : istObjLeerGecacht(c, erfassung, "erfRef", "erfZeuge")));
    const hatPosten = postenQuelleFuer(m).size > 0;
    const sicht = m.sichtEntwuerfe || null;
    const tz = p.teilzeit;
    const tzAktiv = !!(tz && tz.aktiv);
    const tzModus = tzAktiv ? (tz.modus === "wochentage" ? "wochentage" : "quote") : null;
    const kannFast = !fm && !freezeStatus(m, ym) && !hatPosten && !sicht
      && !hatServerFolge(p)
      && !schichtmodellWirkungAm(tag1, m) && !schichtmodellWirkungAm(tagN, m)
      && (!tzAktiv || tzModus === "wochentage" || tzModus === "quote")
      && (!Array.isArray(p.unterbrechungen) || p.unterbrechungen.length === 0)
      && (!p.schichtdienstAb || tag1 >= p.schichtdienstAb || tagN < p.schichtdienstAb);
    let g = 0, gg = 0, nacht = 0, dienste = 0, naechte = 0, erfasst = 0, ungeklaert = 0, pruefFaelle = 0, ungeplantTage = 0, verteilungOffen = 0;
    let nutztFast = false;
    if (kannFast) {
      let konstEid = true;
      let eid = null;
      const z = p.zugehoerigkeit;
      if (Array.isArray(z)) {
        for (let i = 0; i < z.length; i += 1) {
          const e = z[i];
          if (!e || typeof e !== "object") continue;
          if (!e.ab || e.ab <= tag1) eid = e.einheitId;
          else if (e.ab <= tagN) { konstEid = false; break; }
        }
      }
      if (konstEid) {
        nutztFast = true;
        const daById = daByIdFuer(m);
        const abMap = m.abweichungen;
        const abwPersonArr = abwMonatByPerson ? (abwMonatByPerson.get(pidStr) || null) : null;
        const abwListe = absIdx(m).get(p.id) || null;
        let hatAbwImMonat = false;
        if (abwListe) {
          for (let j = 0; j < abwListe.length; j += 1) {
            const a = abwListe[j];
            if (a.von <= tagN && a.bis >= tag1) { hatAbwImMonat = true; break; }
          }
        }
        const eintritt = p.eintritt;
        const austritt = p.austritt;
        const gesperrt = eintritt === null || eintritt === "" || p.status === "gesperrt";
        const einheit = eid ? (einheitByIdFuer(m).get(eid) || null) : null;
        let zTage = einheit && !einheit.pool && m.zyklus && Array.isArray(m.zyklus.tage) && m.zyklus.tage.length
          && typeof m.anker === "string" && !p.springer && p.imSchichtdienst !== false
          && (!p.schichtdienstAb || tag1 >= p.schichtdienstAb) ? m.zyklus.tage : null;
        if (zTage) {
          let hatDienst = false;
          for (let i = 0; i < zTage.length; i += 1) {
            const zt = zTage[i];
            if (zt && zt !== "-") { hatDienst = true; break; }
          }
          if (!hatDienst) zTage = null;
        }
        const zLen = zTage ? zTage.length : 0;
        const baseDiff = zTage ? between(m.anker, tag1) + versatzTageVon(einheit) : 0;
        const startIdx = zTage ? (((baseDiff % zLen) + zLen) % zLen) : 0;
        const schwelle = nachtschwelle(m.einstellungen);
        const einst = m.einstellungen;
        if (!gesperrt) {
          const skipAbw = !abMap || typeof abMap !== "object"
            || (abwMonatByPerson
              ? !abwPersonArr
              : (!!(abwMonate && !abwMonate.has(`${p.id}|${ym}`))
                || (lauf && lauf.abwLeerImMonat ? lauf.abwLeerImMonat(p.id, ym) : (!abwMonate && istObjLeerGecacht(c, abMap, "abwRef", "abwZeuge")))));
          const abPrefix = ((abMap && !skipAbw && !abwPersonArr) || (erfassung && !skipErf && !erfPersonArr)) ? `${p.id}|` : "";
          const vollMonat = (!eintritt || eintritt <= tag1) && (!austritt || austritt >= tagN);
          const wtList = tzModus === "wochentage" ? (tz.wochentage || []) : null;
          if ((!tzAktiv || tzModus === "wochentage") && skipAbw && skipErf && !hatAbwImMonat && zTage && vollMonat) {
            const baseKey = !tzAktiv
              ? `istbase|${ym}|${startIdx}`
              : `istbase_wt|${ym}|${startIdx}|${JSON.stringify(wtList)}`;
            let base = cMap.get(baseKey);
            if (base === undefined) {
              let bg = 0, bnacht = 0, bdienste = 0, bnaechte = 0, bung = 0;
              for (let i = 0; i < n; i += 1) {
                const zt = zTage[(startIdx + i) % zLen];
                if (!zt || zt === "-") continue;
                const d = tage[i];
                if (wtList && !wtList.includes(dow(d))) continue;
                const da = daById.get(zt);
                if (!da) continue;
                const dk = `dati|${d}|${zt}`;
                let info = cMap.get(dk);
                if (info === undefined) {
                  const gVal = gewertet(da, dauerAm(d, da));
                  const naVal = nachtAnteilAm(d, da, einst);
                  info = { g: gVal, na: naVal, isN: naVal >= schwelle ? 1 : 0, ung: da.ungeplant ? 1 : 0 };
                  cMap.set(dk, info);
                }
                bg += info.g;
                bnacht += info.na;
                bdienste++;
                bnaechte += info.isN;
                bung += info.ung;
              }
              const gRounded = Math.round(bg * 100) / 100;
              const obj = Object.freeze({
                geleistet: gRounded,
                gutgeschrieben: 0,
                gesamt: gRounded,
                nacht: Math.round(bnacht * 100) / 100,
                dienste: bdienste,
                naechte: bnaechte,
                erfasst: 0,
                ungeklaert: 0,
                zurPruefung: 0,
                ungeplant: bung,
              });
              base = { g: bg, nacht: bnacht, dienste: bdienste, naechte: bnaechte, ung: bung, obj };
              cMap.set(baseKey, base);
            }
            if (!bdIndexFuer(m).nachPerson.has(String(p.id))) {
              return { shared: true, val: base.obj };
            }
            g = base.g; nacht = base.nacht; dienste = base.dienste; naechte = base.naechte; ungeplantTage = base.ung;
          } else if (!skipAbw || !skipErf || hatAbwImMonat || zTage) {
            let tzWt = wtList, tzQuote = 1, tzNr = 0, tzVersatz = 0;
            if (tzModus === "quote" && zTage) {
              const sollW = (einst && einst.sollWochenstunden) || 40;
              tzQuote = Math.max(0.05, Math.min(1, (p.wochenstunden || sollW) / sollW));
              if (tzQuote < 0.999) {
                let gesamt = 0;
                for (let zi = 0; zi < zLen; zi += 1) if (zTage[zi] && zTage[zi] !== "-") gesamt++;
                if (gesamt > 0) {
                  let vor = 0;
                  for (let zi = 0; zi < startIdx; zi += 1) if (zTage[zi] && zTage[zi] !== "-") vor++;
                  tzNr = Math.floor(baseDiff / zLen) * gesamt + vor;
                  let h = 0;
                  const s = String(p.id);
                  for (let si = 0; si < s.length; si += 1) h = (h * 31 + s.charCodeAt(si)) >>> 0;
                  tzVersatz = (h % 997) / 997;
                } else tzQuote = 1;
              }
            }
            const datiKey = `istdati|${ym}`;
            let monthDati = cMap.get(datiKey);
            if (monthDati === undefined) { monthDati = new Map(); cMap.set(datiKey, monthDati); }
            const nonDst = skipErf ? null : monatNonDst(ym, y, mo, tage);
            let lastErfS = null, lastErfE = null, lastErfP = -1, lastErfStd = 0, lastErfPruef = false;
            for (let i = 0; i < n; i += 1) {
              const d = tage[i];
              let planDid = null;
              if (zTage) {
                const zt = zTage[(startIdx + i) % zLen];
                if (zt && zt !== "-") {
                  if (tzModus === "wochentage") {
                    planDid = tzWt.includes(dow(d)) ? zt : null;
                  } else if (tzModus === "quote" && tzQuote < 0.999) {
                    const keep = Math.floor((tzNr + 1 + tzVersatz) * tzQuote) > Math.floor((tzNr + tzVersatz) * tzQuote);
                    tzNr++;
                    planDid = keep ? zt : null;
                  } else {
                    planDid = zt;
                  }
                }
              }
              if (eintritt && d < eintritt) continue;
              if (austritt && d > austritt) break;
              let abw = null;
              if (hatAbwImMonat) {
                for (let j = 0; j < abwListe.length; j += 1) {
                  const a = abwListe[j];
                  if (a.von <= d && a.bis >= d && (!abw || abwArt(a.art).rang > abwArt(abw.art).rang)) abw = a;
                }
              }
              if (abw) {
                const es = entgeltStatus(abwArt(abw.art));
                const gr = gutschriftTag(m, p, d);
                const h = typeof gr.stunden === "number" ? gr.stunden : (planDid ? p.wochenstunden / 5 : 0);
                if (es === "bezahlt" && h > 0) gg += h;
                else if (es === "ungeklaert" && (planDid || h > 0)) ungeklaert++;
                if (es !== "unbezahlt" && gr.offen && dow(d) < 5 && !feiertagFuer(m, d, p)) verteilungOffen++;
                continue;
              }
              const ab = (!skipAbw && abMap) ? (abwPersonArr ? abwPersonArr[i] : abMap[abPrefix + d]) : undefined;
              const did = ab !== undefined ? (ab === "-" ? null : ab) : planDid;
              const erf = (!skipErf && erfassung) ? (erfPersonArr ? erfPersonArr[i] : erfassung[abPrefix + d]) : null;
              if (!did) {
                if (erf && erf.ungeplant === true && erf.bestaetigt === true) {
                  const uda = ungeplanterDienst(m, p, d);
                  if (uda) {
                    ungeplantTage++;
                    const idn = istZeitFuer(m, p, d, uda);
                    g += gewertet(uda, idn.std);
                    if (idn.erfasst) erfasst++;
                    if (idn.zurPruefung) pruefFaelle++;
                    const na = nachtAnteilAm(d, uda, einst);
                    nacht += na;
                    dienste++;
                    if (na >= schwelle) naechte++;
                  }
                }
                continue;
              }
              const da = daById.get(did);
              if (!da) continue;
              let dArr = monthDati.get(did);
              if (dArr === undefined) { dArr = new Array(n); monthDati.set(did, dArr); }
              let info = dArr[i];
              if (info === undefined) {
                const gVal = gewertet(da, dauerAm(d, da));
                const naVal = nachtAnteilAm(d, da, einst);
                info = { g: gVal, na: naVal, isN: naVal >= schwelle ? 1 : 0, ung: da.ungeplant ? 1 : 0 };
                dArr[i] = info;
              }
              if (erf) {
                if (da.ungeplant) ungeplantTage++;
                if (!erf.bestaetigt) {
                  if (zurPruefung(erf)) pruefFaelle++;
                  g += info.g;
                } else {
                  const rawStart = erf.start || da.start;
                  const rawEnde = erf.ende || da.ende;
                  const rawPause = erf.pause !== undefined && erf.pause !== null && (typeof erf.pause !== "string" || erf.pause.trim() !== "") && Number.isFinite(Number(erf.pause)) ? Number(erf.pause) : (da.pause || 0);
                  const hasZweiter = !!(erf.zweiterAbschnitt && typeof erf.zweiterAbschnitt === "object") || (!erf.start && !erf.ende && !!da.zweiterAbschnitt);
                  if (!hasZweiter && nonDst && nonDst[i] === 1 && typeof rawStart === "string" && typeof rawEnde === "string" && typeof rawPause === "number") {
                    if (lastErfS !== rawStart || lastErfE !== rawEnde || lastErfP !== rawPause) {
                      const roh = { start: rawStart, ende: rawEnde, pause: rawPause };
                      lastErfStd = Math.max(0, dauer(roh));
                      lastErfPruef = lastErfStd <= 0 || rawPause >= Math.round(brutto(roh) * 60);
                      lastErfS = rawStart;
                      lastErfE = rawEnde;
                      lastErfP = rawPause;
                    }
                    g += gewertet(da, lastErfStd);
                    erfasst++;
                    if (lastErfPruef) pruefFaelle++;
                  } else {
                    const idn = istZeitFuer(m, p, d, da);
                    g += gewertet(da, idn.std);
                    if (idn.erfasst) erfasst++;
                    if (idn.zurPruefung) pruefFaelle++;
                  }
                }
                nacht += info.na;
                dienste++;
                naechte += info.isN;
                continue;
              }
              g += info.g;
              nacht += info.na;
              dienste++;
              naechte += info.isN;
              ungeplantTage += info.ung;
            }
          }
        }
      }
    }
    if (!nutztFast) {
      for (let i = 0; i < n; i++) {
        /* istTag: im abgeschlossenen Monat nur das eingefrorene Ist (WP-16, Review H1). */
        const d = tage[i]; const t = /** @type {any} */ (istTag(m, p, d));
        if (t.abwesenheit) {
          /* Ungeklärt ist nicht unbezahlt: nichts gutschreiben, aber zählen, damit
             die Prüfansicht sagen kann, dass das Konto dort unvollständig ist. */
          const es = entgeltStatus(abwArt(t.abwesenheit.art));
          const h = gutschriftStunden(t);
          if (es === "bezahlt" && h > 0) gg += h;
          else if (es === "ungeklaert" && (t.plan || h > 0)) ungeklaert++;
          /* Ohne Schichtfolge und ohne Arbeitszeitverteilung (Entscheidung 2026-12-12 Nr. 1): nicht still 0 h — gezählt. */
          /* Wochenende und Feiertag zählen nicht mit: Das Soll kennt dort keine Stunden. */
          if (es !== "unbezahlt" && t.verteilungOffen && dow(d) < 5 && !feiertagFuer(m, d, p)) verteilungOffen++;
          continue;
        }
        /* Ohne geplanten Dienst zählt nur ein gestempelter und von der Leitung
           bestätigter ungeplanter Dienst (WP-13) — mit seiner Ist-Dauer. */
        const da = t.da;
        if (!da) continue;
        if (da.ungeplant) ungeplantTage++;
        const idn = t.idn;
        g += gewertet(da, idn.std); if (idn.erfasst) erfasst++;
        /* Ist-Zeit zur Prüfung (WP-17, W1): vorläufig die Planzeit — gezählt,
           damit Konto und Lohnausgabe es sagen können, statt still zu rechnen. */
        if (idn.zurPruefung) pruefFaelle++;
        const na = nachtAnteilAm(d, da, m.einstellungen); nacht += na; dienste++;
        if (na >= nachtschwelle(m.einstellungen)) naechte++;
      }
    }
    /* Abgeschlossener Monat: Nachtstunden und Nachtdienste wie zum Abschluss (Nachtfenster von damals, M-neu-2). */
    /* Kennzeichen „Arbeitszeitverteilung ungeklärt“ (2026-12-12) nur, wo es Tage gibt — sonst bleibt das Ergebnis wie bisher. */
    const vo = /** @type {any} */ (verteilungOffen ? { verteilungOffen } : {});
    if (fm && Array.isArray(fm.z)) { nacht = Number(fm.z[0]) || 0; naechte = Number(fm.nn) || 0; }
    /* Schema 3 (WP-16, Nachtrag dritter Review N-d): die Summen wie zum Abschluss gerechnet — eine spätere Änderung an
       Anrechnungsfaktor, Entgeltstatus oder kontoModus ändert den abgeschlossenen Monat nicht. */
    if (fm && Number.isFinite(fm.g) && Number.isFinite(fm.gg) && Number.isFinite(fm.ig)) {
      Object.assign(vo, bereitschaftAusFreeze(fm).felder);
      return { ...vo, geleistet: fm.g, gutgeschrieben: fm.gg, gesamt: fm.ig, nacht: Math.round(nacht * 100) / 100, dienste, naechte, erfasst, ungeklaert,
        zurPruefung: pruefFaelle, ungeplant: ungeplantTage };
    }
    /* Bereitschaft (Modul bereitschaftsdienst, W20): Arbeitszeit der Bereitschaft im Monat als eigene Angabe NEBEN dem Ist.
       Bei kontoModus „aus“ (Vorgabe) bleibt gesamt/geleistet unverändert. Bei „arbeitszeit“ oder „faktor“ (mit E-3-Grundlage)
       fließen die bewerteten Bereitschaftsminuten in geleistet und gesamt ein (offener Monat; abgeschlossener Monat bleibt eingefroren). */
    const bdIndex = bdIndexFuer(m);
    let bkMin = 0;
    if (bdIndex.nachPerson.has(String(p.id))) {
      const bd = bereitschaftMonatsMinuten(m, p.id, ym, { index: bdIndex });
      const bk = bereitschaftKontoTage(m, p.id, `${ym}-01`, `${ym}-${pad(n)}`, { index: bdIndex });
      const bf = bereitschaftBegleitfelder(bd, bk, { mitOhneStufe: true });
      bkMin = bf.kontoMinuten;
      Object.assign(vo, bf.felder);
    }
    g += bkMin / 60;
    return { ...vo, geleistet: Math.round(g * 100) / 100, gutgeschrieben: Math.round(gg * 100) / 100,
      gesamt: Math.round((g + gg) * 100) / 100, nacht: Math.round(nacht * 100) / 100, dienste, naechte, erfasst, ungeklaert, zurPruefung: pruefFaelle, ungeplant: ungeplantTage };
  };
  const res = berechne();
  const ergebnis = res && res.shared ? res.val : res;
  if (!(res && res.shared)) cMap.set(istKey, ergebnis);
  if (laufPos !== undefined) {
    lauf.cache.set(laufKey, { rev: laufRev, val: ergebnis });
  }
  return ergebnis;
}
/* --------------------------------------------------------------------------
   § 2 Abs. 5 ArbZG — WER NACHTARBEITNEHMER IST

   Nicht jeder, der einmal nachts arbeitet. Nachtarbeitnehmer ist, wer
   Nachtarbeit in Wechselschicht leistet oder sonst an mindestens 48 Tagen
   im Kalenderjahr. Gezählt wird deshalb über das ganze Jahr, nicht über den
   angesehenen Monat — und zwar mit istNachtdienst aus dem Regelwerk, das
   die Nachtzeit von 23 bis 6 Uhr und die Zwei-Stunden-Grenze des § 2 Abs. 4
   kennt. Die betriebliche Nachtschwelle aus den Einstellungen ist etwas
   anderes und gilt hier ausdrücklich nicht.
   -------------------------------------------------------------------------- */
const JAHRES_TAGE_CACHE = new Map();
function jahresTage(jahr) {
  let tage = JAHRES_TAGE_CACHE.get(jahr);
  if (!tage) {
    tage = [];
    for (let mo = 1; mo <= 12; mo++) {
      const ym = `${jahr}-${pad(mo)}`;
      const dm = dim_(jahr, mo - 1);
      for (let d = 1; d <= dm; d++) tage.push(`${ym}-${pad(d)}`);
    }
    if (JAHRES_TAGE_CACHE.size > 64) JAHRES_TAGE_CACHE.clear();
    JAHRES_TAGE_CACHE.set(jahr, tage);
  }
  return tage;
}
/** `genug`: höchstens bis zu dieser Zahl zählen (die Vorsorgeprüfung fragt nur, ob die Schwelle erreicht ist). */
export function nachtTageImJahr(m, p, jahr, genug = Infinity, abwVonPerson = undefined) {
  return memo(m, `nt|${p.id}|${jahr}|${genug}`, () => {
    const c = cache(m);
    if (!c.nachtIds) {
      const s = new Set();
      const list = Array.isArray(m && m.dienstarten) ? m.dienstarten : [];
      for (let i = 0; i < list.length; i += 1) {
        const da = list[i];
        if (da && da.form !== "ruf" && istNachtdienst(da)) s.add(da.id);
      }
      c.nachtIds = s;
    }
    const nachtIds = c.nachtIds;
    if (nachtIds.size === 0) return 0;
    const hatPosten = postenQuelleFuer(m).size > 0;
    const abMap = m.abweichungen;
    const abwListe = absIdx(m).get(p.id);
    const sicht = m.sichtEntwuerfe || null;
    const start = `${jahr}-01-01`;
    const ende = `${jahr}-12-31`;
    const hatFolge = !!(m.zyklus && Array.isArray(m.zyklus.tage) && m.zyklus.tage.length && typeof m.anker === "string");
    const hatWirkung = schichtmodellWirkungAm(start, m) || schichtmodellWirkungAm(ende, m);
    /* Schneller Exaktpfad: ohne Posten, ohne Schichtfolge, ohne Planwirkung und ohne Server-Folge können
       Nachtdienste ausschließlich aus den Abweichungen dieser Person stammen (kein 365-Tage-Scan nötig). */
    if (!hatPosten && !hatFolge && !hatWirkung && !hatServerFolge(p) && abwVonPerson !== undefined) {
      if (!abwVonPerson || abwVonPerson.size === 0) return 0;
      let n = 0;
      for (const [d, ab] of abwVonPerson) {
        if (n >= genug) break;
        if (d < start || d > ende || !ab || ab === "-" || !nachtIds.has(ab)) continue;
        if (!imDienst(p, d)) continue;
        if (sicht && istEntwurfstag(m, d, sicht.heute)) continue;
        if (abwListe) {
          let abwesend = false;
          for (let i = 0; i < abwListe.length; i += 1) {
            const a = abwListe[i];
            if (a.von <= d && a.bis >= d) { abwesend = true; break; }
          }
          if (abwesend) continue;
        }
        n++;
      }
      return n;
    }
    const tage = jahresTage(Number(jahr));
    /* Schneller Exaktpfad mit konstanter Einheit, ohne Teilzeit, ohne Posten, ohne Entwurfssicht, ohne Unterbrechungen. */
    if (!hatPosten && !sicht && !hatWirkung && !hatServerFolge(p)
      && !(p.teilzeit && p.teilzeit.aktiv)
      && (!Array.isArray(p.unterbrechungen) || p.unterbrechungen.length === 0)
      && (!p.schichtdienstAb || start >= p.schichtdienstAb || ende < p.schichtdienstAb)) {
      if (p.eintritt === null || p.eintritt === "" || p.status === "gesperrt") return 0;
      const z = p.zugehoerigkeit;
      let konstEid = true;
      let eid = null;
      if (Array.isArray(z)) {
        for (let i = 0; i < z.length; i += 1) {
          const e = z[i];
          if (!e || typeof e !== "object") continue;
          if (!e.ab || e.ab <= start) eid = e.einheitId;
          else if (e.ab <= ende) { konstEid = false; break; }
        }
      }
      if (konstEid) {
        const einheit = eid && Array.isArray(m.einheiten) ? m.einheiten.find((x) => x && x.id === eid) : null;
        const zTage = hatFolge && einheit && !einheit.pool && !p.springer && p.imSchichtdienst !== false && (!p.schichtdienstAb || start >= p.schichtdienstAb) ? m.zyklus.tage : null;
        const zLen = zTage ? zTage.length : 0;
        const baseDiff = zTage ? between(m.anker, start) + versatzTageVon(einheit) : 0;
        const startIdx = zTage ? (((baseDiff % zLen) + zLen) % zLen) : 0;
        const prefix = abwVonPerson === undefined && abMap ? `${p.id}|` : "";
        let n = 0;
        const eintritt = p.eintritt || "";
        const austritt = p.austritt || "";
        for (let i = 0; i < tage.length && n < genug; i += 1) {
          const d = tage[i];
          if (eintritt && d < eintritt) continue;
          if (austritt && d > austritt) break;
          if (abwListe) {
            let abwesend = false;
            for (let j = 0; j < abwListe.length; j += 1) {
              const a = abwListe[j];
              if (a.von <= d && a.bis >= d) { abwesend = true; break; }
            }
            if (abwesend) continue;
          }
          const ab = abwVonPerson !== undefined ? (abwVonPerson ? abwVonPerson.get(d) : undefined) : (abMap ? abMap[prefix + d] : undefined);
          if (ab !== undefined) {
            if (ab !== "-" && nachtIds.has(ab)) n++;
          } else if (zTage) {
            const did = zTage[(startIdx + i) % zLen];
            if (did && did !== "-" && nachtIds.has(did)) n++;
          }
        }
        return n;
      }
    }
    let n = 0;
    for (let i = 0; i < tage.length && n < genug; i += 1) {
      const d = tage[i];
      if (hatPosten) {
        const t = personTag(m, p, d);
        if (!t.abwesenheit && t.dienstId && nachtIds.has(t.dienstId)) n++;
        continue;
      }
      if (!imDienst(p, d)) continue;
      if (sicht && istEntwurfstag(m, d, sicht.heute)) continue;
      if (abwListe) {
        let abwesend = false;
        for (let j = 0; j < abwListe.length; j += 1) {
          const a = abwListe[j];
          if (a.von <= d && a.bis >= d) { abwesend = true; break; }
        }
        if (abwesend) continue;
      }
      const ab = abwVonPerson !== undefined ? (abwVonPerson ? abwVonPerson.get(d) : undefined) : (abMap ? abMap[`${p.id}|${d}`] : undefined);
      const did = ab !== undefined ? (ab === "-" ? null : ab) : planDienst(m, p, d, einheitAm(p, d));
      if (did && nachtIds.has(did)) n++;
    }
    return n;
  });
}
/**
 * Ist (gesamt) der Tage von–bis eines Monats (Teilmonat des Kontos: ab dem Kontobeginn, bis heute) — dieselben Regeln
 * wie istStunden (bezahlte Abwesenheit: Tagessoll des Tags, gutschriftStunden; Dienst: gewertete Ist-Dauer). null: nicht verfügbar.
 */
export function istZeitraum(m, p, von, bis) {
  const ym = von.slice(0, 7);
  if ((m && m.sichtIstDaten && !istVerfuegbar(m, p, zeitraumMonat(ym))) || abschlussLuecke(m, p, ym)) return null;
  return memo(m, `istz|${p.id}|${von}|${bis}`, () => {
    let g = 0;
    for (let d = von; d <= bis; d = addDays(d, 1)) {
      const t = istTag(m, p, d);
      if (t.abwesenheit) { if (entgeltStatus(abwArt(t.abwesenheit.art)) === "bezahlt") g += gutschriftStunden(t); continue; }
      if (t.da) g += gewertet(t.da, t.idn.std);
    }
    const bk = bereitschaftKontoTage(m, p.id, von, bis, { index: bdIndexFuer(m) });
    g += bereitschaftKontoMinuten(bk) / 60;
    return Math.round(g * 100) / 100;
  });
}
/**
 * STUNDENKONTO (ANW-T01-1, server/lib/stundenkonto-beginn.mjs)
 *
 * Anfang des Jahres + Σ (Ist − Soll) ab dem 1. Januar bzw. ab dem Kontobeginn des Betriebs, wenn er später liegt.
 * Anfang (E-KONTO-3 A, stundenkonto-uebertrag.mjs): bis 2026 und im ersten Kontojahr der Stundenübertrag der Person,
 * danach der Endsaldo des Vorjahres nach der Regel des Betriebs (Vorgabe: voll) — kontoJahresAnfang.
 *   stundenkonto  der Stand: Soll und Ist nur bis heute (Anzeige, Hinweise, Lohnvorschau offener Monate).
 *                 Vor dem Kontobeginn (auch: Monat ganz nach heute im nächsten Jahr) null — es gibt dort kein Konto.
 *   kontoPrognose bis zum Monatsende, mit dem Plan der restlichen Tage (Ausgleich, Reihung, Planer).
 * Ein abgeschlossener Monat liefert in beiden das Konto, wie der Abschluss es rechnete (unverändert).
 */
export function stundenkonto(m, p, ym, opt) {
  if (!istVerfuegbar(m, p, zeitraumBisMonat(ym))) return null;
  return kontoRechnen(m, p, ym, heute(), opt);
}
export function kontoPrognose(m, p, ym, opt) {
  if (!istVerfuegbar(m, p, zeitraumBisMonat(ym))) return null;
  return kontoRechnen(m, p, ym, null, opt);
}
/**
 * Deckt das Guthaben die Auszahlungen, wenn `eintrag` (stunden < 0) dazukommt? Geprüft wird nicht nur heute: am Buchungstag, an
 * jedem späteren Auszahlungstag und zu jedem Jahresende dazwischen — sonst ließe sich nach einer Grenze oder einem Neustart
 * dasselbe Vorjahresguthaben mehrfach auszahlen. Nicht rechenbar: nicht gedeckt.
 * @param {any} m Betrieb @param {any} p Person ohne den neuen Eintrag @param {{datum: string, art: string, stunden: number}} eintrag @param {string} heuteTag
 */
export function auszahlungGedeckt(m, p, eintrag, heuteTag) {
  const person = { ...p, kontobuchungen: [...buchungen(p), eintrag] };
  const b = { ...m, personen: m.personen.map((x) => (x === p ? person : x)) };
  const tage = new Set([heuteTag, eintrag.datum]);
  for (const x of buchungen(p)) if (x.art === "auszahlung" && x.datum > eintrag.datum) tage.add(x.datum);
  for (let j = Number(eintrag.datum.slice(0, 4)); j < Number(heuteTag.slice(0, 4)); j++) tage.add(`${j}-12-31`);
  return [...tage].every((tag) => {
    const k = istVerfuegbar(b, person, zeitraumBisMonat(tag.slice(0, 7))) ? kontoRechnen(b, person, tag.slice(0, 7), tag) : null;
    return k !== null && k >= 0;
  });
}
/** Ab wann und bis wann stundenkonto(m, p, ym) rechnet — für die Anzeige („Stand …, gerechnet ab …“). */
export function kontoZeitraum(m, p, ym, stichtag = heute()) {
  /* Ein Monat ganz nach dem Stichtag zeigt den Stand am Stichtag (Review F3), wie stundenkonto. */
  const zukunft = !!stichtag && `${ym}-01` > stichtag && !freezeStatus(m, ym);
  if (zukunft) ym = stichtag.slice(0, 7);
  /* N1: Ein Monat mit Abschlussgeschichte (auch wiedergeöffnet) rechnet mit der Grundlage seines ersten Abschlusses. */
  const basisAb = kontoAbAus(kontobasis(m, ym), ym.slice(0, 4)), ende = monatsende(ym);
  const bis = stichtag && stichtag < ende ? stichtag : ende;
  /* Wiedereintritt: Das Konto beginnt mit dem neuen Zeitraum bei null; der alte Stand wird nicht übernommen. */
  const neustart = neustartIm(p, basisAb, bis);
  const ab = neustart || basisAb;
  const eintritt = neustart || (typeof p?.eintritt === "string" && p.eintritt > ab ? p.eintritt.slice(0, 10) : null);
  /* Anfang des Jahres (E-KONTO-3 A): Startsaldo oder Übertrag aus dem Vorjahr, mit Regel und nicht übertragenen Stunden. */
  const ja = p && istVerfuegbar(m, p, zeitraumBisMonat(ym)) ? kontoJahresAnfang(m, p, Number(ym.slice(0, 4))) : null;
  return { ab, bis, kontobeginn: kontobeginn(m), eintritt, begonnen: ab <= bis, abgeschlossen: !!freezeStatus(m, ym), zukunft,
    /* Nur mit Buchungen (Nr. 97) — sonst bleibt das Ergebnis wie bisher. */
    ...(buchungenSumme(p, ab, bis) ? { buchungen: buchungenSumme(p, ab, bis) } : {}),
    uebertrag: ja ? (neustart ? 0 : ja.anfang) : null, jahresanfang: neustart ? null : ja };
}
/**
 * Anfang des Kontos im Jahr `jahr` (E-KONTO-3 A, stundenkonto-uebertrag.mjs) — null, wenn der Vorjahressaldo nicht
 * rechenbar ist (Rollenschutz, fehlender Abschluss, nach dem Löschlauf fehlende Plandaten eines offenen Vorjahres).
 */
export function kontoJahresAnfang(m, p, jahr, opt) {
  return memo(m, `kja|${p.id}|${jahr}`, () => jahresAnfang(m, p, jahr, (vj) => {
    const dez = `${vj}-12`;
    /* Ein offener Dezember rechnet live; liegt sein Jahr (teils) vor dem schon geräumten Zeitraum, fehlen Plandaten — dann nicht geschätzt. */
    if (!freezeStatus(m, dez)) {
      const g = geraeumtVor(m);
      if (g && kontoAbAus(kontobasis(m, dez), vj) < g) return null;
    }
    return kontoRechnen(m, p, dez, null, opt);
  }));
}
function kontoRechnen(m, p, ym, stichtag, opt) {
  if (m && m.sichtIstDaten && !istVerfuegbar(m, p, zeitraumBisMonat(ym))) return null;
  return memo(m, `kto|${p.id}|${ym}|${stichtag || ""}`, () => {
    /* Abgeschlossener Monat (WP-16, Nachtrag dritter Review H-1): das Konto zum Monatsende, wie der Abschluss es
       rechnete — mit dem Übertrag und den Vormonaten von damals. Ein später geänderter Übertrag oder ein geänderter
       offener Vormonat ändert es nicht (Lohnart Mehrarbeit). Unbrauchbarer Freeze: nicht verfügbar. */
    const st = freezeStatus(m, ym);
    if (st) {
      if (st.unbekannt || abschlussLuecke(m, p, ym)) return null;
      const fm = eingefrorenerMonat(m, p, ym);
      if (st.reproduzierbar && fm) return Number.isFinite(fm.k) ? fm.k : null;
    }
    /* Altabschluss ohne eingefrorenes Konto (Schema 1/2, Review F2): mit der Grundlage seines Abschlusses und bis zum
       Monatsende — ein später gesetzter Kontobeginn nimmt ihm weder Konto noch Mehrarbeitszeile. */
    const stich = st ? null : stichtag;
    /* Ein Monat ganz nach dem Stichtag (Review F3): der Stand am Stichtag, nicht „beginnt am“ oder „–“. */
    if (stich && `${ym}-01` > stich) return kontoRechnen(m, p, stich.slice(0, 7), stich, opt);
    /* N1: kontobasis auch für den wiedergeöffneten Monat (nicht der heutige Kontobeginn). */
    const basisAb = kontoAbAus(kontobasis(m, ym), ym.slice(0, 4)), ende = monatsende(ym);
    const bis = stich && stich < ende ? stich : ende;
    const neustart = neustartIm(p, basisAb, bis);
    const ab = neustart || basisAb;
    if (ab > bis) return null;
    const anfang = neustart ? { anfang: 0 } : kontoJahresAnfang(m, p, Number(ym.slice(0, 4)), opt);
    if (!anfang) return null;
    let d = anfang.anfang;
    for (let k = ab.slice(0, 7); k <= bis.slice(0, 7); k = naechsterMonat(k)) {
      const von = k === ab.slice(0, 7) ? ab : `${k}-01`, b = k === bis.slice(0, 7) ? bis : monatsende(k);
      let ist, soll;
      if (von === `${k}-01` && b === monatsende(k)) {
        ist = istStunden(m, p, k, opt).gesamt;
        /* Ein abgeschlossener Monat ohne Freeze (N3) oder nicht-endlicher Wert: Konto unbekannt, nicht geschätzt. */
        if (typeof ist !== "number" || !Number.isFinite(ist)) return null;
        soll = sollStunden(m, p, k);
      } else if (freezeStatus(m, k)) {
        /* Teilmonat in einem abgeschlossenen Monat: nur der Anteil ab dem Kontobeginn, wie der Abschluss ihn festhielt. */
        const fm = eingefrorenerMonat(m, p, k);
        if (!(b === monatsende(k) && fm && fm.ka && fm.ka.ab === von && Number.isFinite(fm.ka.ig) && Number.isFinite(fm.ka.s))) return null;
        ist = fm.ka.ig; soll = fm.ka.s;
      } else {
        ist = istZeitraum(m, p, von, b);
        if (typeof ist !== "number" || !Number.isFinite(ist)) return null;
        soll = sollZeitraum(m, p, von, b);
      }
      if (typeof soll !== "number" || !Number.isFinite(soll)) return null;
      d += ist - soll;
    }
    /* Buchungen von Hand (Nr. 97, stundenkonto-buchungen.mjs): Korrektur und Auszahlung ab ihrem Tag. */
    d += buchungenSumme(p, ab, bis);
    return Math.round(d * 10) / 10;
  });
}
/**
 * Kombinierter O(1)-Vorab-Pass für ersatzVorschlaege: berechnet `kontoPrognose(m, p, ym)` und `nachtJahr(m, p, jahr).anzahl`
 * in einem gemeinsamen Durchlauf über die Monate — 100 % ergebnisgleich zu beiden Einzelaufrufen.
 */
export function kontoUndNacht(m, p, ym, jahr, opt) {
  const verfuegbarKto = !(m && m.sichtIstDaten) || istVerfuegbar(m, p, zeitraumBisMonat(ym));
  const verfuegbarNacht = !(m && m.sichtIstDaten) || istVerfuegbar(m, p, zeitraumJahr(jahr));
  if (!verfuegbarKto || !verfuegbarNacht || !opt || !opt.abwMonate) {
    return { kto: verfuegbarKto ? kontoRechnen(m, p, ym, null, opt) : null, nacht: null };
  }
  const st = freezeStatus(m, ym);
  const ymJahr = Number(ym.slice(0, 4));
  if (st || ymJahr !== jahr || !ym.endsWith("-12")) {
    return { kto: kontoRechnen(m, p, ym, null, opt), nacht: null };
  }
  const basisAb = kontoAbAus(kontobasis(m, ym), ymJahr);
  const ende = monatsende(ym);
  const neustart = neustartIm(p, basisAb, ende);
  const ab = neustart || basisAb;
  if (ab !== `${jahr}-01-01` || ab > ende) {
    return { kto: kontoRechnen(m, p, ym, null, opt), nacht: null };
  }
  const anfang = neustart ? { anfang: 0 } : kontoJahresAnfang(m, p, jahr);
  if (!anfang) return { kto: null, nacht: null };
  const abwMonate = opt.abwMonate;
  const tz = p.teilzeit;
  const tzAktiv = !!(tz && tz.aktiv);
  const tzWtList = tzAktiv && tz.modus === "wochentage" ? (tz.wochentage || []) : null;
  const erfMonate = opt && opt.erfMonate ? opt.erfMonate : null;
  const kannClean = (!!erfMonate || !m.erfassung || (typeof m.erfassung === "object" && istObjLeerGecacht(cache(m), m.erfassung, "erfRef", "erfZeuge"))) && !m.sichtEntwuerfe && postenQuelleFuer(m).size === 0
    && !hatServerFolge(p) && (!tzAktiv || tzWtList !== null)
    && (!Array.isArray(p.unterbrechungen) || p.unterbrechungen.length === 0)
    && !p.springer && p.imSchichtdienst !== false && p.status !== "gesperrt"
    && !p.arbeitszeitverteilung && !p.verteilung && !p.bundesland && !p.schichtmodell && !p.vertragsstunden
    && !Array.isArray(p.zugehoerigkeit)
    && !m.istdatenBeschraenkt && !m.sichtIstDaten
    && (!p.eintritt || p.eintritt <= `${jahr}-01-01`) && (!p.austritt || p.austritt >= `${jahr}-12-31`)
    && (!p.schichtdienstAb || p.schichtdienstAb <= `${jahr}-01-01`);
  if (!kannClean) {
    let dFb = anfang.anfang;
    let nFb = 0;
    let ktoNullFb = false;
    let nachtNullFb = false;
    for (let mo = 1; mo <= 12; mo += 1) {
      const k = `${jahr}-${pad(mo)}`;
      if (freezeStatus(m, k)) return { kto: kontoRechnen(m, p, ym, null, opt), nacht: null };
      const ir = istStunden(m, p, k, opt);
      if (ir.abschlussLuecke) nachtNullFb = true;
      else nFb += ir.naechte;
      if (ir.gesamt === null || ir.gesamt === undefined) ktoNullFb = true;
      else {
        const ss = sollStunden(m, p, k);
        if (ss === null || ss === undefined) ktoNullFb = true;
        else dFb += ir.gesamt - ss;
      }
    }
    return {
      kto: ktoNullFb ? null : Math.round((dFb + buchungenSumme(p, ab, ende)) * 10) / 10,
      nacht: nachtNullFb ? null : nFb,
    };
  }
  const bdIdx = bdIndexFuer(m);
  const hatBd = bdIdx.nachPerson.has(String(p.id));
  const pAbwListe = absIdx(m).get(p.id) || null;
  const cacheMap = cache(m).map;
  const jahrMeta = memo(m, `kncm|${jahr}`, () => {
    const arr = new Array(12);
    for (let mo = 1; mo <= 12; mo += 1) {
      const k = `${jahr}-${pad(mo)}`;
      const von = `${k}-01`, b = monatsende(k);
      if (freezeStatus(m, k) || schichtmodellWirkungAm(von, m) || schichtmodellWirkungAm(b, m)) return null;
      arr[mo - 1] = { k, von, b };
    }
    return arr;
  });
  if (!jahrMeta) return { kto: kontoRechnen(m, p, ym, null, opt), nacht: null };
  const wtKey = tzWtList ? `w:${tzWtList.join(",")}` : "0";
  const personBase = `knc|${p.einheitId || ""}|${p.standortId || ""}|${p.wochenstunden}|${wtKey}|`;
  const pid = p.id;
  let d = anfang.anfang;
  let nSum = 0;
  let ktoNull = false;
  let nachtNull = false;
  for (let mo = 0; mo < 12; mo += 1) {
    const { k, von, b } = jahrMeta[mo];
    let hatAbw = abwMonate.has(`${pid}|${k}`) || (!!erfMonate && erfMonate.has(`${pid}|${k}`));
    if (!hatAbw && hatBd) {
      const bdListe = bdIdx.nachPerson.get(String(pid));
      for (let j = 0; j < bdListe.length; j += 1) {
        const tg = bdListe[j].tag;
        if (tg >= von && tg <= b) { hatAbw = true; break; }
      }
    }
    if (!hatAbw && pAbwListe) {
      for (let j = 0; j < pAbwListe.length; j += 1) {
        if (pAbwListe[j].von <= b && pAbwListe[j].bis >= von) { hatAbw = true; break; }
      }
    }
    if (!hatAbw) {
      const ck = personBase + k;
      let rec = cacheMap.get(ck);
      if (rec === undefined) {
        const ir = istStunden(m, p, k, opt);
        if (ir.abschlussLuecke || ir.gesamt === null || ir.gesamt === undefined) {
          rec = null;
        } else {
          const ss = sollStunden(m, p, k);
          rec = (ss === null || ss === undefined) ? null : { delta: ir.gesamt - ss, naechte: ir.naechte };
        }
        cacheMap.set(ck, rec);
      }
      if (!rec) { ktoNull = true; nachtNull = true; break; }
      d += rec.delta;
      nSum += rec.naechte;
    } else {
      const ir = istStunden(m, p, k, opt);
      if (ir.abschlussLuecke) { nachtNull = true; }
      else nSum += ir.naechte;
      if (ir.gesamt === null || ir.gesamt === undefined) { ktoNull = true; }
      else {
        const ss = sollStunden(m, p, k);
        if (ss === null || ss === undefined) ktoNull = true;
        else d += ir.gesamt - ss;
      }
    }
  }
  const kto = ktoNull ? null : Math.round((d + buchungenSumme(p, ab, ende)) * 10) / 10;
  return { kto, nacht: nachtNull ? null : nSum };
}
const naechsterMonat = (k) => {
  const j = (k.charCodeAt(0) - 48) * 1000 + (k.charCodeAt(1) - 48) * 100 + (k.charCodeAt(2) - 48) * 10 + (k.charCodeAt(3) - 48);
  const mo = (k.charCodeAt(5) - 48) * 10 + (k.charCodeAt(6) - 48);
  return mo === 12 ? `${j + 1}-01` : `${j}-${mo + 1 < 10 ? `0${mo + 1}` : mo + 1}`;
};
/* ------------------------------ Ist-Erfassung ---------------------------- */
/** Tatsächliche Dauer eines Dienstes: erfasste Zeit schlägt die geplante. */
/* Diese Stelle ist der Engpass für alle geleisteten Stunden — Stundenkonto,
   Lohnausgabe, Ausgleichszeitraum, Belastung hängen daran. Die Rechnung steht
   in src/istdaten.js, mit dem Rollenschutz: Ohne Zugang zu den Ist-Daten
   ist std null, nie die Planzeit. */
export const istDauer = (m, p, d, da) => istZeitFuer(m, p, d, da);
/* Der bestätigte ungeplante Dienst eines Tages (WP-13), sonst null — nur wo
   die Person im Dienst und nichts geplant oder abwesend ist. Der Aufrufer hat
   den Plan schon befragt (personTag.dienstId leer). */
export const ungeplantAm = (m, p, d) => (imDienst(p, d) && !abwesenheitAm(m, p.id, d) ? ungeplanterDienst(m, p, d) : null);
/**
 * Der Tag einer Person, wie er ins Ist eingeht — die eine Stelle für Stundenkonto, Lohnausgabe/DATEV,
 * Zuschläge, Ausgleichszeitraum und Prüfungsansicht:
 *   abwesenheit  die Abwesenheit des Tages (nur `art`) oder null
 *   plan         ob nach Schichtfolge ein Dienst geplant war (Gutschrift bezahlter Abwesenheit)
 *   da           die Dienstart, die zählt (auch ein bestätigter ungeplanter Dienst), sonst null
 *   idn          istZeitFuer für diesen Dienst, sonst null
 *   wochenstunden  für die Gutschrift (im abgeschlossenen Monat die zum Abschluss)
 * Abgeschlossener Monat (WP-16, Review H1): NUR das eingefrorene Ist (server/lib/isteinfrieren.mjs) —
 * eine spätere Änderung an Plan, Dienstart oder Abwesenheit ändert es nicht. Nicht zugängliche Ist-Daten
 * (Rollenschutz): wie bisher, also „nicht verfügbar", nie die Planzeit.
 */
export function istTag(m, p, d) {
  const fz = eingefrorenerTag(m, p, d);
  if (fz !== undefined) {
    if (!fz) return { abwesenheit: null, plan: null, da: null, idn: null, wochenstunden: p.wochenstunden, eingefroren: true };
    /* Freeze fehlt (N3): kein Dienst „0 h", sondern ein Prüffall — die Monatsrechnungen geben null zurück. */
    if (fz.luecke) return { abwesenheit: null, plan: null, da: null, idn: null, wochenstunden: p.wochenstunden, eingefroren: true, luecke: true };
    if (Array.isArray(fz.a) && fz.a.length) {
      const art = fz.a.reduce((best, x) => (best === null || abwArt(x).rang > abwArt(best).rang ? x : best), null);
      /* Gutschrift, wie der Abschluss sie festhielt: gs (Arbeitszeitverteilung, 2026-12-12) bzw. gt (Tagessoll der Schichtfolge,
         2026-12-15); Altabschlüsse ohne beide wie bisher (Plan der Folge, Wochenstunden / 5) — sie ändern sich nicht rückwirkend. */
      const fest = typeof fz.gs === "number" && Number.isFinite(fz.gs) ? fz.gs : typeof fz.gt === "number" && Number.isFinite(fz.gt) ? fz.gt : null;
      return { abwesenheit: { art }, plan: fz.pl ? true : null, da: null, idn: null,
        wochenstunden: Number.isFinite(Number(fz.w)) ? Number(fz.w) : p.wochenstunden, eingefroren: true,
        ...(fest !== null ? { gs: fest } : {}), ...(fz.vo === 1 ? { verteilungOffen: true } : {}) };
    }
    const da = eingefrorenerDienst(fz);
    return { abwesenheit: null, plan: null, da, eingefroren: true, wochenstunden: p.wochenstunden,
      idn: da ? { std: Number(fz.std), erfasst: fz.e === 1, abweichung: 0, ...(fz.p === 1 ? { zurPruefung: true } : {}) } : null };
  }
  const t = personTag(m, p, d);
  const da = t.dienstId ? daByIdFuer(m).get(t.dienstId) : ungeplantAm(m, p, d);
  /* Gutschrift (Entscheidung 15.12.2026): das Tagessoll des Tags nach dem Modell der Person (gutschriftTag, ../monatssoll.mjs) —
     Schichtfolge und Arbeitszeitverteilung; ohne Modell Kennzeichen „ungeklärt“ (2026-12-12 Nr. 1) bzw. die Altregel. */
  const gr = t.abwesenheit ? gutschriftTag(m, p, d) : null;
  return { abwesenheit: t.abwesenheit, plan: t.plan, da: da || null, idn: da ? istDauer(m, p, d, da) : null, wochenstunden: p.wochenstunden,
    ...(gr && typeof gr.stunden === "number" ? { gs: gr.stunden } : {}), ...(gr && gr.offen ? { verteilungOffen: true } : {}) };
}
/**
 * Stunden, die ein Abwesenheitstag gutschreiben würde (bei Gutschriftregel „tagessoll“, abwesenheitsarten.mjs): das Tagessoll des
 * Tags (gs — offener Monat: gutschriftTag; abgeschlossener: wie festgehalten). Nur ohne diesen Wert (kein Modell, Altabschluss) die
 * Altregel: Wochenstunden / 5 an Tagen mit Dienst nach der Schichtfolge, sonst 0.
 * @param {{ plan: any, wochenstunden: any, gs?: number }} t
 */
export function gutschriftStunden(t) {
  if (typeof t.gs === "number") return t.gs;
  return t.plan ? t.wochenstunden / 5 : 0;
}
/* --------------------------- Nachweise und Ablauf ------------------------ */
const UNTERWEISUNG_TAG_MUSTER = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
function gueltigerKalendertag(s) {
  if (typeof s !== "string" || !UNTERWEISUNG_TAG_MUSTER.test(s)) return false;
  const j = Number(s.slice(0, 4)), mo = Number(s.slice(5, 7)), t = Number(s.slice(8, 10));
  const d = new Date(Date.UTC(j, mo - 1, t));
  return d.getUTCFullYear() === j && d.getUTCMonth() === mo - 1 && d.getUTCDate() === t;
}
function monateAddieren(isoTag, monate) {
  const j = Number(isoTag.slice(0, 4)), mo = Number(isoTag.slice(5, 7)), t = Number(isoTag.slice(8, 10));
  const gesamt = j * 12 + (mo - 1) + monate;
  const nj = Math.floor(gesamt / 12);
  const nmo = gesamt - nj * 12 + 1;
  const letzter = new Date(Date.UTC(nj, nmo, 0)).getUTCDate();
  return `${String(nj).padStart(4, "0")}-${pad(nmo)}-${pad(Math.min(t, letzter))}`;
}
/** Getrennte Nachverfolgung wiederkehrender Unterweisungen bei unbefristeter Grundausbildung (z. B. STAPLER). */
function unterweisungStand(p, q, stichtag) {
  const intervall = q && q.unterweisungIntervallMonate;
  if (!Number.isInteger(intervall) || intervall <= 0) return null;
  const n = Array.isArray(p && p.qualNachweise)
    ? p.qualNachweise.find((x) => x && typeof x === "object" && x.qualId === q.id)
    : null;
  let ablauf = null;
  if (n && gueltigerKalendertag(n.unterweisungAblauf)) {
    ablauf = n.unterweisungAblauf;
  } else if (n && gueltigerKalendertag(n.letzteUnterweisung)) {
    ablauf = monateAddieren(n.letzteUnterweisung, intervall);
  }
  if (!ablauf || !gueltigerKalendertag(stichtag)) {
    return { stand: "fehlt", ablauf: null, intervallMonate: intervall };
  }
  const tage = between(stichtag, ablauf);
  if (!Number.isFinite(tage)) {
    return { stand: "fehlt", ablauf: null, intervallMonate: intervall };
  }
  return {
    stand: tage < 0 ? "abgelaufen" : tage <= NACHWEIS_VORLAUF ? "laeuft_ab" : "gueltig",
    ablauf,
    tage,
    intervallMonate: intervall,
  };
}
/* Gültigkeitsstand eines Nachweises: server/lib/fachpruefung.mjs (WP-22),
   dort mit dem Tag als Argument — hier optional (SI-03), Vorgabe heute.
   Bei unbefristeten Qualifikationen mit unterweisungIntervallMonate bleibt die
   Grundqualifikation gültig; ein getrennt dokumentiertes Unterweisungsdatum
   (unterweisungAblauf bzw. letzteUnterweisung) wird separat gegen `stichtag` geprüft. */
export const nachweisStand = (m, p, qualId, tag = heute()) => {
  const stichtag = tag || heute();
  const basis = fpNachweisStand(m, p, qualId, stichtag);
  if (!basis || !basis.unbefristet || basis.nurStatus || !basis.qual) return basis;
  const unterweisung = unterweisungStand(p, basis.qual, stichtag);
  return unterweisung ? { ...basis, unterweisung } : basis;
};
/* sperreWirkt: server/lib/fachpruefung.mjs (WP-22). Seit E-21 warnen eigene
   Vorgaben in jeder Stufe; die Verbindlichkeit bestimmt nur die Warnstufe. */
export const qualGueltig = (m, p, qualId, tag = heute()) => fpQualGueltig(m, p, qualId, tag || heute());
