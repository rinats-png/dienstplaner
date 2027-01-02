/* ==========================================================================
   MODUL FUNKTIONSDIENST — Funktionsbereiche mit eigener Besetzung (WP-19, Strang B)

   Nach der Entscheidungsmatrix (vorläufig bis zur Nutzerentscheidung):
     F1 a  Funktionsbereiche (OP, Anästhesie, Endoskopie …) mit eigener
           Sollbesetzung je Dienstart und verlangten Qualifikationen.
           Tagesaufgaben bleiben in der bestehenden Aufgabenfunktion.
     F2 a  Fehlende Besetzung oder Qualifikation ist ein Hinweis, nie eine
           Sperre. Verbindlich wird nur eine geprüfte, versionierte Regel
           (Regelregister, Stufe nach Nutzerentscheidung).

   Betriebsfelder: `funktionsbereiche` (Sachfeld, Liste mit id) und
   `funktionsPlan` (Personenfeld, Form „personId|Tag“ → Bereichs-Kennung).
   Rein: keine Ablage, keine Uhr.
   ========================================================================== */
import { modulAktiv, BRANCHENMODULE } from "./branchenmodule.mjs";
import { REGELN_BRANCHEN, alsEinteilungsBefund } from "./branchenkatalog.mjs";
import { pruefeRegel } from "./regelbaukasten.mjs";
import { inLuecke } from "./beschaeftigung.mjs";
import { geteilteAbschnitte } from "./schutzpruefung.mjs";
import { fensterMinuten } from "./modul-bereitschaftsdienst.mjs";

export const FUNKTION_GRENZEN = Object.freeze({ bereiche: 100, sollMax: 99, planEintraege: 200_000, tageSpanne: 731, qualifikationen: 50, textMax: 120, idMax: 60 });

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const liste = (w) => (Array.isArray(w) ? w.filter(istObjekt) : []);
const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const ZEIT = /^([01]\d|2[0-3]):[0-5]\d$/;
const uhrMin = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
const TAG_PLUS_CACHE = new Map();
const tagPlus = (s, n) => {
  const k = `${s}|${n}`;
  const hit = TAG_PLUS_CACHE.get(k);
  if (hit !== undefined) return hit;
  const v = new Date(new Date(`${s}T12:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
  if (TAG_PLUS_CACHE.size > 4096) TAG_PLUS_CACHE.clear();
  TAG_PLUS_CACHE.set(k, v);
  return v;
};
const ECHTER_TAG_CACHE = new Map();
const echterTag = (s) => {
  if (typeof s !== "string") return false;
  const hit = ECHTER_TAG_CACHE.get(s);
  if (hit !== undefined) return hit;
  let ok = false;
  if (TAG.test(s)) {
    const t = new Date(`${s}T12:00:00Z`);
    ok = !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s;
  }
  if (ECHTER_TAG_CACHE.size > 4096) ECHTER_TAG_CACHE.clear();
  ECHTER_TAG_CACHE.set(s, ok);
  return ok;
};
const imFenster = (s, jetzt = Date.now()) => Math.abs(new Date(`${s}T12:00:00Z`).getTime() - jetzt) <= FUNKTION_GRENZEN.tageSpanne * 86400000 + 43200000;
const idOk = (s) => typeof s === "string" && s.trim().length >= 1 && s.length <= FUNKTION_GRENZEN.idMax;
const idSchluessel = (id) => (typeof id === "string" ? (id.trim().length >= 1 ? id : null) : typeof id === "number" && Number.isFinite(id) ? String(id) : null);

/**
 * Prüft die Funktionsbereiche. Leer oder fehlend ist in Ordnung.
 * @param {any} bereiche
 * @returns {string | null}
 */
export function pruefeFunktionsbereiche(bereiche) {
  if (bereiche === undefined || bereiche === null) return null;
  if (!Array.isArray(bereiche)) return "Funktionsbereiche: erwartet wird eine Liste.";
  if (bereiche.length > FUNKTION_GRENZEN.bereiche) return `Funktionsbereiche: höchstens ${FUNKTION_GRENZEN.bereiche}.`;
  const ids = new Set();
  for (const b of bereiche) {
    if (!istObjekt(b)) return "Funktionsbereich: erwartet wird ein Datensatz.";
    const wo = `Funktionsbereich ${String(b.name || b.id || "").slice(0, 40)}`.trim();
    if (Object.keys(b).some((k) => !["id", "name", "soll", "qualifikationen"].includes(k))) return `${wo}: unbekannte Felder.`;
    if (!idOk(b.id)) return `${wo}: Kennung fehlt oder ist zu lang.`;
    if (ids.has(b.id)) return `${wo}: Kennung kommt doppelt vor.`;
    ids.add(b.id);
    if (typeof b.name !== "string" || !b.name.trim() || b.name.length > FUNKTION_GRENZEN.textMax) return `${wo}: Name fehlt oder ist zu lang.`;
    if (b.soll !== undefined && b.soll !== null) {
      if (!istObjekt(b.soll)) return `${wo}: Sollbesetzung je Dienstart erwartet.`;
      for (const [k, n] of Object.entries(b.soll))
        if (!k.trim() || k.length > 12 || !Number.isInteger(n) || n < 0 || n > FUNKTION_GRENZEN.sollMax)
          return `${wo}: Sollbesetzung ist eine ganze Zahl von 0 bis ${FUNKTION_GRENZEN.sollMax}.`;
    }
    if (b.qualifikationen !== undefined && b.qualifikationen !== null
      && (!Array.isArray(b.qualifikationen) || b.qualifikationen.length > FUNKTION_GRENZEN.qualifikationen || b.qualifikationen.some((q) => !idOk(q))))
      return `${wo}: Qualifikationen als Liste von Kennungen erwartet.`;
  }
  return null;
}

/**
 * Prüft die Einteilung ({ "personId|Tag": bereichId }). Mit `alt` werden nur neue
 * oder geänderte Einträge streng geprüft.
 * @param {any} plan
 * @param {any} [alt]
 * @returns {string | null}
 */
export function pruefeFunktionsPlan(plan, alt) {
  if (plan === undefined || plan === null) return null;
  if (!istObjekt(plan)) return "Funktionsplan: erwartet wird { \"Person|Tag\": Bereich }.";
  const schluessel = Object.keys(plan);
  if (schluessel.length > FUNKTION_GRENZEN.planEintraege) return `Funktionsplan: höchstens ${FUNKTION_GRENZEN.planEintraege} Einträge.`;
  const vorher = istObjekt(alt) ? alt : {};
  for (const k of schluessel) {
    if (hat(vorher, k) && vorher[k] === plan[k]) continue;
    const i = k.lastIndexOf("|");
    if (i < 1 || i > FUNKTION_GRENZEN.idMax || !idOk(k.slice(0, i)) || !echterTag(k.slice(i + 1))) return "Funktionsplan: Schlüssel haben die Form „Person|JJJJ-MM-TT“.";
    if (!imFenster(k.slice(i + 1))) return "Funktionsplan: der Tag liegt mehr als zwei Jahre von heute entfernt.";
    if (!idOk(plan[k])) return "Funktionsplan: der Bereich ist eine Kennung.";
  }
  return null;
}

/** Alle Funktionsbereiche eines Betriebs nach Kennung. @param {any} m */
export function funktionsIndex(m) {
  const ix = new Map();
  const raw = Array.isArray(m && m.funktionsbereiche) ? m.funktionsbereiche : [];
  for (let i = 0; i < raw.length; i += 1) {
    const b = raw[i];
    if (istObjekt(b) && idSchluessel(b.id) !== null) ix.set(b.id, b);
  }
  return ix;
}

/**
 * Einmaliger Index für Funktionsdienst-Prüfungen (wie bereitschaftIndex in W67).
 * Nur für unveränderte Bestands-Schnappschüsse verwenden.
 * @param {any} m
 */
export function funktionsdienstIndex(m) {
  const bereiche = funktionsIndex(m);
  const qualifikationen = new Map();
  const rawQ = Array.isArray(m && m.qualifikationen) ? m.qualifikationen : [];
  for (let i = 0; i < rawQ.length; i += 1) {
    const q = rawQ[i];
    if (istObjekt(q) && idSchluessel(q.id) !== null) qualifikationen.set(q.id, q);
  }
  const stufenMap = new Map();
  const rawS = Array.isArray(m && m.bereitschaftStufen) ? m.bereitschaftStufen : [];
  for (let i = 0; i < rawS.length; i += 1) {
    const s = rawS[i];
    const sid = istObjekt(s) ? idSchluessel(s.id) : null;
    if (sid !== null) stufenMap.set(sid, s);
  }
  const personenMap = new Map();
  const rawP = Array.isArray(m && m.personen) ? m.personen : [];
  for (let i = 0; i < rawP.length; i += 1) {
    const p = rawP[i];
    const pid = istObjekt(p) ? idSchluessel(p.id) : null;
    if (pid !== null) personenMap.set(pid, p);
  }
  const abwesenheiten = new Map();
  const rawA = Array.isArray(m && m.abwesenheiten) ? m.abwesenheiten : [];
  for (let i = 0; i < rawA.length; i += 1) {
    const a = rawA[i];
    const pid = istObjekt(a) ? idSchluessel(a.personId) : null;
    if (pid === null || !echterTag(a.von) || !echterTag(a.bis)) continue;
    let l = abwesenheiten.get(pid);
    if (!l) { l = []; abwesenheiten.set(pid, l); }
    l.push(a);
  }
  const plan = istObjekt(m && m.funktionsPlan) ? m.funktionsPlan : null;
  /** @type {Map<string, { unbekannt: number, nichtImDienst: number, abwesend: number }>} */
  const unstimmigkeitenCache = new Map();
  if (plan && Array.isArray(m && m.personen)) {
    for (const k in plan) {
      if (!hat(plan, k)) continue;
      const bid = plan[k];
      if (idSchluessel(bid) === null) continue;
      const sep = k.lastIndexOf("|");
      if (sep <= 0) continue;
      const pid = k.slice(0, sep);
      const d = k.slice(sep + 1);
      if (!idOk(pid) || !echterTag(d)) continue;
      const uk = `${d}|${bid}`;
      let u = unstimmigkeitenCache.get(uk);
      if (!u) {
        u = { unbekannt: 0, nichtImDienst: 0, abwesend: 0 };
        unstimmigkeitenCache.set(uk, u);
      }
      const p = personenMap.get(pid);
      if (!p) u.unbekannt += 1;
      else if (personNichtImDienst(p, d)) u.nichtImDienst += 1;
      else {
        const abws = abwesenheiten.get(pid);
        if (abws) {
          for (let j = 0; j < abws.length; j += 1) {
            if (abws[j].von <= d && abws[j].bis >= d) {
              u.abwesend += 1;
              break;
            }
          }
        }
      }
    }
  }
  const bereitschaftPersonen = new Set();
  if (istObjekt(m && m.bereitschaft)) {
    const bd = m.bereitschaft;
    for (const k in bd) {
      if (!hat(bd, k)) continue;
      const sep = k.lastIndexOf("|");
      if (sep > 0 && idOk(k.slice(0, sep))) bereitschaftPersonen.add(k.slice(0, sep));
    }
  }
  return {
    bereiche,
    qualifikationen,
    stufenMap,
    personenMap,
    plan,
    bereitschaftPersonen,
    unstimmigkeitenCache,
    unstimmigkeitBefundCache: new Map(),
    dienstFensterCache: new WeakMap(),
    schichtCache: new WeakMap(),
    besetzungBefundCache: new WeakMap(),
    qualRegelCache: new Map(),
    qualEvalCache: new Map(),
    qualMissingCache: new Map(),
  };
}

const bereichDerPerson = (m, pid, d) => {
  if (!istObjekt(m && m.funktionsPlan)) return undefined;
  const pk = `${pid}|${d}`;
  return hat(m.funktionsPlan, pk) ? m.funktionsPlan[pk] : undefined;
};

/**
 * Soll und Ist je Funktionsbereich für einen Dienst an einem Tag. Nur Bereiche
 * mit Soll in diesem Dienst. Ist: wer im Dienst ist und dem Bereich zugeteilt ist.
 * Ist die Dienstzeit unbekannt (`personenImDienst` null), heißt die Zeile „ungeklärt“.
 * @param {any} m
 * @param {string} datum
 * @param {string} dienstId
 * @param {any[] | null} personenImDienst
 */
export function funktionsLage(m, datum, dienstId, personenImDienst) {
  const dKey = idSchluessel(dienstId);
  if (dKey === null) return [];
  const datumOk = echterTag(datum);
  const aus = [];
  for (const b of liste(m && m.funktionsbereiche)) {
    const soll = istObjekt(b.soll) && hat(b.soll, dKey) && Number.isInteger(b.soll[dKey]) ? b.soll[dKey] : 0;
    if (soll <= 0) continue;
    if (!datumOk || personenImDienst === null || personenImDienst === undefined) { aus.push({ bereich: b.id, name: b.name, soll, ist: null, fehlt: null, status: "ungeklaert" }); continue; }
    const gesehen = new Set();
    const ist = [];
    for (const x of liste(personenImDienst)) {
      const id = idSchluessel(x.id);
      if (id === null || gesehen.has(id) || bereichDerPerson(m, x.id, datum) !== b.id) continue;
      gesehen.add(id);
      ist.push(x.id);
    }
    aus.push({ bereich: b.id, name: b.name, soll, ist, fehlt: Math.max(0, soll - ist.length), status: "ok" });
  }
  return aus;
}

const REGEL_CACHE = new Map();
const regelNach = (id) => {
  let r = REGEL_CACHE.get(id);
  if (!r) {
    r = REGELN_BRANCHEN.find((x) => x.id === id);
    if (!r) throw new Error(`${id} fehlt im Branchenkatalog.`);
    REGEL_CACHE.set(id, r);
  }
  return r;
};

const personNichtImDienst = (p, d) => {
  if (p.eintritt === null || p.eintritt === "") return true;
  if (typeof p.eintritt === "string" && p.eintritt && d < p.eintritt) return true;
  if (typeof p.austritt === "string" && p.austritt && d > p.austritt) return true;
  if (inLuecke(p, d)) return true;
  return p.status === "gesperrt" || p.status === "archiviert" || p.status === "inaktiv";
};

/**
 * Zählt Einteilungen in `funktionsPlan` für einen Bereich am Tag `d`, deren
 * Person unbekannt (gelöscht), nicht im Dienst (archiviert/inaktiv/ausgetreten)
 * oder am Tag `d` abwesend ist. Ohne Personenliste oder ohne `funktionsPlan`
 * nur Nullen. Liefert bewusst keine Namen, Kennungen oder Abwesenheitsarten.
 * @param {any} m
 * @param {string} d
 * @param {string} bereichId
 * @param {ReturnType<typeof funktionsdienstIndex> | null} [index]
 * @returns {{ unbekannt: number, nichtImDienst: number, abwesend: number }}
 */
export function funktionsPlanUnstimmigkeiten(m, d, bereichId, index = null) {
  if (idSchluessel(bereichId) === null) return { unbekannt: 0, nichtImDienst: 0, abwesend: 0 };
  if (index) {
    if (!index.plan || !echterTag(d) || !Array.isArray(m && m.personen)) return { unbekannt: 0, nichtImDienst: 0, abwesend: 0 };
    return index.unstimmigkeitenCache.get(`${d}|${bereichId}`) || { unbekannt: 0, nichtImDienst: 0, abwesend: 0 };
  }
  const aus = { unbekannt: 0, nichtImDienst: 0, abwesend: 0 };
  if (!m || !istObjekt(m.funktionsPlan) || !echterTag(d) || !Array.isArray(m.personen)) return aus;
  const personen = new Map();
  for (const p of liste(m.personen)) {
    const pid = idSchluessel(p.id);
    if (pid !== null) personen.set(pid, p);
  }
  const abwesend = new Set();
  for (const a of liste(m.abwesenheiten)) {
    const pid = idSchluessel(a.personId);
    if (pid !== null && echterTag(a.von) && echterTag(a.bis) && a.von <= d && a.bis >= d)
      abwesend.add(pid);
  }
  const suffix = `|${d}`;
  for (const [k, v] of Object.entries(m.funktionsPlan)) {
    if (v !== bereichId || !k.endsWith(suffix)) continue;
    const pid = k.slice(0, -suffix.length);
    if (!idOk(pid)) continue;
    const p = personen.get(pid);
    if (!p) aus.unbekannt++;
    else if (personNichtImDienst(p, d)) aus.nichtImDienst++;
    else if (abwesend.has(pid)) aus.abwesend++;
  }
  return aus;
}

/** Zeitfenster einer Dienstart in Minuten ab Mitternacht des Tages `d`; geteilte Dienste als zwei Abschnitte. null: Zeiten fehlen. */
function dienstFenster(da) {
  if (!istObjekt(da)) return null;
  const g = geteilteAbschnitte(da);
  if (g && "abschnitte" in g) return g.abschnitte.map((a) => [a.von, a.bis]);
  if (typeof da.start !== "string" || typeof da.ende !== "string" || !ZEIT.test(da.start) || !ZEIT.test(da.ende)) return null;
  const s = uhrMin(da.start);
  let e = uhrMin(da.ende);
  if (e <= s) e += 1440;
  return [[s, e]];
}

/**
 * Kreuzprüfung Funktionsdienst ↔ Bereitschaftsdienst am selben Tag `d` (inkl.
 * über Mitternacht laufender Bereitschaft vom Vortag). Nur wenn beide Module
 * aktiv sind; erzeugt ausschließlich nicht-blockierende Hinweise (nie Sperren,
 * keine Personennamen, keine erfundenen gesetzlichen Grenzwerte).
 * @param {any} m
 * @param {any} da
 * @param {string} d
 * @param {any} person
 * @param {{ module?: readonly any[], index?: ReturnType<typeof funktionsdienstIndex> | null }} [o]
 */
export function funktionsBereitschaftBefunde(m, da, d, person, { module = BRANCHENMODULE, index = null } = {}) {
  if (!m || !istObjekt(person) || idSchluessel(person.id) === null || !istObjekt(da) || idSchluessel(da.id) === null || !echterTag(d)
    || !modulAktiv(m, "funktionsdienst", module) || !modulAktiv(m, "bereitschaftsdienst", module)) return [];
  if (!istObjekt(m.bereitschaft)) return [];
  const plan = index ? index.plan : (istObjekt(m.funktionsPlan) ? m.funktionsPlan : null);
  const pk = `${person.id}|${d}`;
  const bid = plan && hat(plan, pk) ? plan[pk] : undefined;
  const b = bid && idSchluessel(bid) !== null ? (index ? index.bereiche.get(bid) : funktionsIndex(m).get(bid)) : null;
  if (!b) return [];
  const pid = String(person.id);
  const stufen = index ? index.stufenMap : new Map(liste(m.bereitschaftStufen).map((s) => [String(s.id), s]));
  const fenster = dienstFenster(da);
  const rb = regelNach("FUNKTION-BESETZUNG-01");
  const wo = `Funktionsbereich ${b.name}`;
  const aus = [];
  const tags = [tagPlus(d, -1), d];
  const offsets = [-1440, 0];
  for (let ti = 0; ti < 2; ti += 1) {
    const tag = tags[ti];
    const offset = offsets[ti];
    const e = m.bereitschaft[`${pid}|${tag}`];
    if (!istObjekt(e) || typeof e.beginn !== "string" || typeof e.ende !== "string" || !ZEIT.test(e.beginn) || !ZEIT.test(e.ende)) continue;
    const dauer = fensterMinuten(e.beginn, e.ende);
    if (dauer <= 0) continue;
    const bVon = offset + uhrMin(e.beginn);
    const bBis = bVon + dauer;
    if (offset < 0 && bBis <= 0) continue;
    const stufe = e.stufe !== undefined && e.stufe !== null ? stufen.get(String(e.stufe)) : null;
    const art = stufe && stufe.art === "rufbereitschaft" ? "Rufbereitschaft"
      : stufe && stufe.art === "bereitschaft" ? "Bereitschaftsdienst" : "Bereitschaftseintrag (Stufe unbekannt)";
    const vortag = offset < 0;
    if (!fenster) {
      const f = alsEinteilungsBefund(rb, { zustand: "offen",
        text: `${wo}: ${art} ${e.beginn}–${e.ende}${vortag ? " (Vortag)" : ""} am selben Tag — zeitliche Überschneidung nicht bewertbar (Dienstzeiten fehlen)` });
      if (f) aus.push(f);
      continue;
    }
    if (!fenster.some(([v, bis]) => Math.min(bis, bBis) > Math.max(v, bVon))) continue;
    const f = alsEinteilungsBefund(rb, { zustand: stufe ? "verletzt" : "offen",
      text: `${wo}: zeitliche Überschneidung mit ${art} (${e.beginn}–${e.ende}${vortag ? ", Vortag" : ""}) — bitte prüfen` });
    if (f) aus.push(f);
  }
  return aus;
}

/**
 * Befunde zur Einteilung einer Person auf einen Funktionsbereich: Unterbesetzung,
 * fehlende Qualifikation, Kreuzprüfung mit Bereitschaftsdienst sowie Hinweise auf
 * unbekannte, nicht im Dienst befindliche oder abwesende Personen im Funktionsplan
 * (F2 a: nur Hinweise, nie Sperren). Inaktives Modul → keine.
 * @param {any} m
 * @param {{ id: any, start?: string, ende?: string, zweiterAbschnitt?: any }} da Dienstart
 * @param {string} d Tag
 * @param {any} person
 * @param {any[]} personen alle im Dienst
 * @param {{ auswerten: (r: any, k: any) => any, qualGueltig: (m: any, p: any, qid: string, heute: string) => boolean, heute: string, module?: readonly any[], index?: ReturnType<typeof funktionsdienstIndex> | null }} o
 */
export function funktionsBefunde(m, da, d, person, personen, { auswerten, qualGueltig, heute, module = BRANCHENMODULE, index = null } = /** @type {any} */ ({})) {
  if (!istObjekt(person) || idSchluessel(person.id) === null || !istObjekt(da) || idSchluessel(da.id) === null || !echterTag(d)
    || !modulAktiv(m, "funktionsdienst", module)) return [];
  const plan = index ? index.plan : (istObjekt(m && m.funktionsPlan) ? m.funktionsPlan : null);
  const pk = `${person.id}|${d}`;
  const bid = plan && hat(plan, pk) ? plan[pk] : undefined;
  const b = bid && idSchluessel(bid) !== null ? (index ? index.bereiche.get(bid) : funktionsIndex(m).get(bid)) : null;
  if (!b) return [];
  if (typeof auswerten !== "function" || typeof qualGueltig !== "function") throw new Error("funktionsBefunde: Auswertung oder Qualifikationsprüfung fehlt.");
  const wo = `Funktionsbereich ${b.name}`;
  const aus = [];
  const rbBasis = regelNach("FUNKTION-BESETZUNG-01");

  /* Kreuzprüfung Funktionsdienst ↔ Bereitschaftsdienst (nur wenn beide Module aktiv sind). */
  if (index) {
    const pidCheck = String(person.id);
    if (index.bereitschaftPersonen.has(pidCheck) && istObjekt(m.bereitschaft) && modulAktiv(m, "bereitschaftsdienst", module)) {
      let fenster = index.dienstFensterCache.get(da);
      if (fenster === undefined) {
        fenster = dienstFenster(da);
        index.dienstFensterCache.set(da, fenster);
      }
      const stufen = index.stufenMap;
      for (let ti = 0; ti < 2; ti += 1) {
        const vortag = ti === 0;
        const offset = vortag ? -1440 : 0;
        const e = m.bereitschaft[`${pidCheck}|${vortag ? tagPlus(d, -1) : d}`];
        if (!istObjekt(e) || typeof e.beginn !== "string" || typeof e.ende !== "string" || !ZEIT.test(e.beginn) || !ZEIT.test(e.ende)) continue;
        const dauer = fensterMinuten(e.beginn, e.ende);
        if (dauer <= 0) continue;
        const bVon = offset + uhrMin(e.beginn);
        const bBis = bVon + dauer;
        if (vortag && bBis <= 0) continue;
        const stufe = e.stufe !== undefined && e.stufe !== null ? stufen.get(String(e.stufe)) : null;
        const art = stufe && stufe.art === "rufbereitschaft" ? "Rufbereitschaft"
          : stufe && stufe.art === "bereitschaft" ? "Bereitschaftsdienst" : "Bereitschaftseintrag (Stufe unbekannt)";
        if (!fenster) {
          const f = alsEinteilungsBefund(rbBasis, { zustand: "offen",
            text: `${wo}: ${art} ${e.beginn}–${e.ende}${vortag ? " (Vortag)" : ""} am selben Tag — zeitliche Überschneidung nicht bewertbar (Dienstzeiten fehlen)` });
          if (f) aus.push(f);
          continue;
        }
        if (!fenster.some(([v, bis]) => Math.min(bis, bBis) > Math.max(v, bVon))) continue;
        const f = alsEinteilungsBefund(rbBasis, { zustand: stufe ? "verletzt" : "offen",
          text: `${wo}: zeitliche Überschneidung mit ${art} (${e.beginn}–${e.ende}${vortag ? ", Vortag" : ""}) — bitte prüfen` });
        if (f) aus.push(f);
      }
    }
  } else {
    const fb = funktionsBereitschaftBefunde(m, da, d, person, { module });
    for (let i = 0; i < fb.length; i += 1) aus.push(fb[i]);
  }

  /* Nicht-blockierender Hinweis auf verwaiste, nicht im Dienst befindliche oder abwesende Einteilungen im selben Bereich. */
  if (index) {
    const uk = `${d}|${bid}`;
    let ub = index.unstimmigkeitBefundCache.get(uk);
    if (ub === undefined) {
      const u = funktionsPlanUnstimmigkeiten(m, d, bid, index);
      const teile = [];
      if (u.unbekannt) teile.push(u.unbekannt === 1 ? "1 unbekannte Person" : `${u.unbekannt} unbekannte Personen`);
      if (u.nichtImDienst) teile.push(u.nichtImDienst === 1 ? "1 Person nicht im Dienst" : `${u.nichtImDienst} Personen nicht im Dienst`);
      if (u.abwesend) teile.push(u.abwesend === 1 ? "1 abwesende Person" : `${u.abwesend} abwesende Personen`);
      ub = teile.length
        ? alsEinteilungsBefund(rbBasis, { zustand: "offen", text: `${wo}: ${teile.join(", ")} im Funktionsplan am ${d} — bitte prüfen` })
        : null;
      index.unstimmigkeitBefundCache.set(uk, ub);
    }
    if (ub) aus.push(ub);
  } else {
    const u = funktionsPlanUnstimmigkeiten(m, d, bid);
    const teile = [];
    if (u.unbekannt) teile.push(u.unbekannt === 1 ? "1 unbekannte Person" : `${u.unbekannt} unbekannte Personen`);
    if (u.nichtImDienst) teile.push(u.nichtImDienst === 1 ? "1 Person nicht im Dienst" : `${u.nichtImDienst} Personen nicht im Dienst`);
    if (u.abwesend) teile.push(u.abwesend === 1 ? "1 abwesende Person" : `${u.abwesend} abwesende Personen`);
    if (teile.length) {
      const f = alsEinteilungsBefund(rbBasis, { zustand: "offen", text: `${wo}: ${teile.join(", ")} im Funktionsplan am ${d} — bitte prüfen` });
      if (f) aus.push(f);
    }
  }

  const soll = istObjekt(b.soll) && hat(b.soll, da.id) && Number.isInteger(b.soll[da.id]) ? b.soll[da.id] : 0;
  /* Besetzungsprüfung nur bei positivem Soll; Qualifikationsprüfung (FUNKTION-QUAL-01) gilt auch bei soll <= 0. */
  if (soll > 0) {
    const pidStr = String(person.id);
    if (index && Array.isArray(personen)) {
      let tagMap = index.schichtCache.get(personen);
      if (!tagMap) {
        tagMap = new Map();
        index.schichtCache.set(personen, tagMap);
      }
      let gruppen = tagMap.get(d);
      if (!gruppen) {
        gruppen = new Map();
        for (let i = 0; i < personen.length; i += 1) {
          const x = personen[i];
          const xid = istObjekt(x) ? idSchluessel(x.id) : null;
          if (xid === null) continue;
          const xk = `${x.id}|${d}`;
          const xb = plan && hat(plan, xk) ? plan[xk] : undefined;
          if (!xb) continue;
          let g = gruppen.get(xb);
          if (!g) {
            g = { ids: [], set: new Set() };
            gruppen.set(xb, g);
          }
          if (!g.set.has(xid)) {
            g.set.add(xid);
            g.ids.push({ id: x.id });
          }
        }
        tagMap.set(d, gruppen);
      }
      const g = gruppen.get(bid);
      const istIds = g ? (g.set.has(pidStr) ? g.ids : [...g.ids, { id: person.id }]) : [{ id: person.id }];
      const hatPerson = !!g && g.set.has(pidStr);
      if (hatPerson) {
        let bTag = index.besetzungBefundCache.get(personen);
        if (!bTag) { bTag = new Map(); index.besetzungBefundCache.set(personen, bTag); }
        const bKey = `${d}|${da.id}|${bid}`;
        const hit = bTag.get(bKey);
        if (hit && hit.auswerten === auswerten) {
          if (hit.befund) aus.push(hit.befund);
        } else {
          const rb = { ...rbBasis, parameter: { anforderungen: [{ art: "anzahl", min: soll }] } };
          const eb = auswerten(rb, { personen: istIds, datum: d });
          let f = null;
          if (eb.status === "verletzt") {
            f = alsEinteilungsBefund(rb, { ...eb, text: `${wo}: ${istIds.length} von ${soll} besetzt` });
            if (f) aus.push(f);
          }
          bTag.set(bKey, { auswerten, befund: f });
        }
      } else {
        const rb = { ...rbBasis, parameter: { anforderungen: [{ art: "anzahl", min: soll }] } };
        const eb = auswerten(rb, { personen: istIds, datum: d });
        if (eb.status === "verletzt") {
          const f = alsEinteilungsBefund(rb, { ...eb, text: `${wo}: ${istIds.length} von ${soll} besetzt` });
          if (f) aus.push(f);
        }
      }
    } else {
      const gesehen = new Set();
      const istIds = [];
      const rawP = Array.isArray(personen) ? personen : [];
      for (let i = 0; i < rawP.length; i += 1) {
        const x = rawP[i];
        const id = istObjekt(x) ? idSchluessel(x.id) : null;
        if (id === null) continue;
        const xk = `${x.id}|${d}`;
        if (gesehen.has(id) || (plan && hat(plan, xk) ? plan[xk] : undefined) !== bid) continue;
        gesehen.add(id);
        istIds.push({ id: x.id });
      }
      if (!gesehen.has(pidStr)) istIds.push({ id: person.id });
      const rb = { ...rbBasis, parameter: { anforderungen: [{ art: "anzahl", min: soll }] } };
      const eb = auswerten(rb, { personen: istIds, datum: d });
      if (eb.status === "verletzt") {
        const f = alsEinteilungsBefund(rb, { ...eb, text: `${wo}: ${istIds.length} von ${soll} besetzt` });
        if (f) aus.push(f);
      }
    }
  }

  const quals = Array.isArray(b.qualifikationen) ? b.qualifikationen : [];
  if (quals.length) {
    const rqBasis = regelNach("FUNKTION-QUAL-01");
    const qualMap = index ? index.qualifikationen : null;
    const rawQuals = qualMap ? null : liste(m.qualifikationen);
    const istStandardAuswerten = index && auswerten === pruefeRegel;
    for (let i = 0; i < quals.length; i += 1) {
      const qid = quals[i];
      const q = idSchluessel(qid) === null ? null : (qualMap ? qualMap.get(qid) : rawQuals.find((x) => x.id === qid));
      const rk = index ? `${bid}|${qid}` : "";
      let rq;
      if (index) {
        rq = index.qualRegelCache.get(rk);
        if (!rq) {
          rq = { ...rqBasis, bezeichnung: `Qualifikation für ${wo}`,
            parameter: { anforderungen: [{ art: "anzahlMit", merkmal: `qual:${qid}`, min: 1 }] } };
          index.qualRegelCache.set(rk, rq);
        }
      } else {
        rq = { ...rqBasis, bezeichnung: `Qualifikation für ${wo}`,
          parameter: { anforderungen: [{ art: "anzahlMit", merkmal: `qual:${qid}`, min: 1 }] } };
      }
      if (!q || !echterTag(heute)) {
        if (!q && index) {
          let mb = index.qualMissingCache.get(rk);
          if (mb === undefined) {
            mb = alsEinteilungsBefund(rq, { zustand: "offen", text: `${wo}: Qualifikation „${String(qid).slice(0, 30)}" ist nicht bekannt — nicht bewertbar` });
            index.qualMissingCache.set(rk, mb);
          }
          if (mb) aus.push(mb);
        } else {
          const text = !q
            ? `${wo}: Qualifikation „${String(qid).slice(0, 30)}" ist nicht bekannt — nicht bewertbar`
            : `${wo}: Stichtag ungültig — Qualifikation „${String(q.name || qid).slice(0, 30)}" nicht bewertbar`;
          const f = alsEinteilungsBefund(rq, { zustand: "offen", text });
          if (f) aus.push(f);
        }
        continue;
      }
      const hatQual = !!qualGueltig(m, person, qid, heute);
      if (istStandardAuswerten) {
        const ek = `${rk}|${d}|${hatQual ? 1 : 0}`;
        let eb = index.qualEvalCache.get(ek);
        if (eb === undefined) {
          const merkmale = hatQual ? [`qual:${qid}`] : [];
          const eq = auswerten(rq, { personen: [{ id: person.id, merkmale }], datum: d });
          eb = eq.status === "verletzt"
            ? alsEinteilungsBefund(rq, { ...eq, text: `${q.name} fehlt oder ist abgelaufen — verlangt für ${wo}` })
            : null;
          index.qualEvalCache.set(ek, eb);
        }
        if (eb) aus.push(eb);
      } else {
        const merkmale = hatQual ? [`qual:${qid}`] : [];
        const eq = auswerten(rq, { personen: [{ id: person.id, merkmale }], datum: d });
        if (eq.status === "verletzt") {
          const f = alsEinteilungsBefund(rq, { ...eq, text: `${q.name} fehlt oder ist abgelaufen — verlangt für ${wo}` });
          if (f) aus.push(f);
        }
      }
    }
  }
  return aus;
}

/**
 * Schreibweg: prüft Bereiche und Einteilung. Mit `altM` nur Geändertes streng.
 * Waisenschutz (M-UI-4, Option `waisen`, Vorgabe an): Ein gespeicherter Funktionsbereich, den die Übermittlung entfernt, darf in der
 * Einteilung (übermittelt, sonst gespeichert) nicht mehr vorkommen — sonst zeigte eine Einteilung auf nichts. Aus nur auf dem geprüften
 * Ausnahmeweg dieses Moduls (Art. 16/17, modul-wege.mjs), der Sachfeld und Einteilung je eigens löscht (wie bisher). Der Grund nennt
 * den Bereich, keine Person.
 * @param {any} neuM
 * @param {any} [altM]
 * @param {{ waisen?: boolean }} [o]
 * @returns {{ grund?: string }}
 */
export function funktionsZusammen(neuM, altM, { waisen = true } = {}) {
  if (!neuM || typeof neuM !== "object") return {};
  if (waisen && altM && Array.isArray(altM.funktionsbereiche) && neuM.funktionsbereiche !== undefined) {
    const bleibt = new Set(liste(neuM.funktionsbereiche).map((b) => idSchluessel(b.id)).filter((x) => x !== null));
    const plan = istObjekt(neuM.funktionsPlan) ? neuM.funktionsPlan : istObjekt(altM.funktionsPlan) ? altM.funktionsPlan : {};
    const belegt = new Set(Object.values(plan).map(idSchluessel).filter((x) => x !== null));
    const b0 = liste(altM.funktionsbereiche).find((b) => {
      const bid = idSchluessel(b.id);
      return bid !== null && !bleibt.has(bid) && belegt.has(bid);
    });
    if (b0) return { grund: `Funktionsbereich ${String(b0.name || b0.id).slice(0, 40)}: Es sind noch Personen eingeteilt — erst die Einteilungen lösen.` };
  }
  if (!(altM && gleich(neuM.funktionsbereiche, altM.funktionsbereiche))) {
    const f = pruefeFunktionsbereiche(neuM.funktionsbereiche);
    if (f) return { grund: f };
  }
  const f2 = pruefeFunktionsPlan(neuM.funktionsPlan, altM && altM.funktionsPlan);
  if (f2) return { grund: f2 };
  /* Verweise: der Bereich gehört zum Betrieb, die Person ebenso (nur neue oder geänderte Einträge). */
  if (istObjekt(neuM.funktionsPlan)) {
    const bereiche = new Set((Array.isArray(neuM.funktionsbereiche) ? neuM.funktionsbereiche : []).filter(istObjekt).map((b) => idSchluessel(b.id)).filter((x) => x !== null));
    const personen = Array.isArray(neuM.personen) ? new Set(neuM.personen.filter(istObjekt).map((p) => idSchluessel(p.id)).filter((x) => x !== null)) : null;
    const vorher = istObjekt(altM && altM.funktionsPlan) ? altM.funktionsPlan : {};
    for (const [k, v] of Object.entries(neuM.funktionsPlan)) {
      if (hat(vorher, k) && vorher[k] === v) continue;
      const vid = idSchluessel(v);
      if (vid === null || !bereiche.has(vid)) return { grund: "Funktionsplan: der Bereich ist unbekannt." };
      const pid = idSchluessel(k.slice(0, k.lastIndexOf("|")));
      if (personen && (pid === null || !personen.has(pid))) return { grund: "Funktionsplan: die Person gehört nicht zum Betrieb." };
    }
  }
  return {};
}
