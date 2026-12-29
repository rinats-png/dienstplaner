/* ==========================================================================
   MONATSSOLL NACH ARBEITSZEIT- UND SCHICHTMODELL (Betreiberentscheidung, Planer Nr. 3)

   Die EINE Rechenstelle für das Soll eines Tages, Monats und Zeitraums. Planer
   (Soll-orientierte Höchstzahl), Stundenkonto, Zeitkonten, Zeitnachweis und
   Monatsabschluss lesen sie über sollMonat/sollZeitraum (isteinfrieren.mjs
   reicht beide weiter) bzw. sollStunden (engine/plan.mjs).

   Bisher galt für alle: Wochenstunden / 5 je Werktag Montag bis Freitag ohne
   Feiertag. Das unterstellt eine Fünftagewoche Mo–Fr. Für Beschäftigte in einer
   Schichtfolge oder mit hinterlegter Arbeitszeitverteilung stimmt das nicht:
   ihre Arbeitstage liegen woanders, ein Monat mit vielen Diensttagen der Folge
   hatte dasselbe Soll wie einer mit wenigen. Jetzt gilt je Tag:

   1. SCHICHTFOLGE (Betriebsfolge der Einheit oder eigenes Schichtmodell, mit
      Teilzeit): Soll haben die Tage, an denen die Folge der Person einen Dienst
      vorsieht (planDienst, dieselbe Stelle wie die Planrechnung). Das Tagessoll
      ist Wochenstunden / Arbeitstage der Folge je Woche (im Mittel über die
      Folge). Über eine ganze Folge ergibt das genau die Wochenstunden je Woche
      — das Modell verteilt die vertragliche Arbeitszeit, es erhöht sie nicht.
   2. ARBEITSZEITVERTEILUNG (ohne Schichtfolge, Verteilung hinterlegt): Soll
      haben die Arbeitstage der Verteilung; Tagessoll = Wochenstunden / Zahl der
      Arbeitstage, bei hinterlegten Stunden je Tag im Verhältnis dieser Stunden
      (die Woche ergibt immer die Wochenstunden).
   3. OHNE MODELL (keine Folge, keine Verteilung, Klärungsfall der Zuordnung,
      Folge ohne jeden Diensttag): wie bisher Wochenstunden / 5 je Werktag
      Mo–Fr.
   In allen drei Fällen zählt ein gesetzlicher Feiertag (Bundesland des
   Standorts) an einem Arbeitstag nicht zum Soll — die bisherige Regel, nur
   sind die Arbeitstage jetzt die des Modells.

   Begründete Abweichungen gegenüber der alten Rechnung (belegt in
   pruefungen/intelligence-planer-monatssoll.test.js):
   - Schichtfolge: Monatssoll folgt den Diensttagen der Folge im Monat (Januar
     2027, 38,5 h, Vorlage 5 Dienste in 7 Tagen: 23 Diensttage, einer am
     Feiertag ⇒ 169,4 h statt 154 h). Im Mittel über die Folge unverändert
     Wochenstunden je Woche.
   - Arbeitszeitverteilung mit weniger oder anderen Tagen als Mo–Fr: Soll an den
     eigenen Arbeitstagen; ein Feiertag an einem freien Tag mindert es nicht
     mehr, einer an einem Arbeitstag um den ganzen Arbeitstag.
   - Verteilung Mo–Fr ohne Stundenangabe und alles ohne Modell: unverändert.
   Abgeschlossene Monate rechnen weiter mit dem eingefrorenen Soll.

   Grenze: Rollen, deren Oberfläche die Folge nicht selbst rechnet (Teilrollen
   bei eingeschalteter Planwirkung der Schichtmodelle, schichtfolge-
   teilrollen.mjs), rechnen eigene Modelle anderer nicht nach; für sie gilt die
   Betriebsfolge bzw. Regel 3. Das EIGENE Soll bekommen Beschäftigte und
   Schichtverantwortung vom Server (`sollServer`, sollServerSetzen): je Tag das
   Soll nach dem eigenen Modell, damit Monatssoll und Stundenkonto in ihrer
   Oberfläche dieselben Zahlen zeigen wie Leitung, Planung und Lohnexport.

   FEIERTAG NACH REGEL DES BETRIEBS (Betreiberentscheidung 15.12.2026: schicht- und
   tarifabhängig). `einstellungen.feiertagsregel` (fehlt: Standard) gilt nur für
   die Grundlagen „folge“ und „verteilung“; ohne Modell bleibt es bei Regel 3.
     diensttag  "soll-entfaellt" (Standard): Feiertag an einem Arbeitstag des
                Modells — das Soll des Tags entfällt (gleichwertig zu einer
                Gutschrift in Höhe des Tagessolls; nie beides).
                "soll-bleibt": der Feiertag ist ein gewöhnlicher Arbeitstag der
                Folge/Verteilung (Ausgleich über Zuschlag oder Tarifregel
                außerhalb des Kontos); das Soll bleibt.
     freierTag  "keine" (Standard): Feiertag an einem freien Tag des Modells
                mindert nichts.
                "minderung": nur Schichtfolge — ein Feiertag an einem Werktag
                (Mo–Sa), der nach der Folge frei ist, mindert das Soll um ein
                Tagessoll der Folge (dienstplanmäßig frei am Feiertag).
   Standard ohne hinterlegte Regel (konservativ, wie bisher): Soll entfällt nur
   am Arbeitstag des Modells, am freien Tag keine Wirkung.

   GUTSCHRIFT BEI ABWESENHEIT (dieselbe Entscheidung): gutschriftTag liefert die
   Stunden, die ein Abwesenheitstag gutschriebe — genau das Tagessoll des Tags
   (Folge: Wochenstunden / Arbeitstage der Folge je Woche; Verteilung: Anteil
   des Tags an den Wochenstunden). Damit lässt bezahlte Abwesenheit das Konto
   unverändert, am Feiertag ohne Soll gibt es nichts (keine Doppelgutschrift),
   am freien Tag nichts. WELCHE Art gutschreibt, bestimmt gutschriftRegel
   (engine/abwesenheitsarten.mjs). Bisher: Folge pauschal Wochenstunden / 5 je
   geplantem Tag (auch am Feiertag ohne Soll); Verteilung die hinterlegten
   Stunden ohne Bezug auf die Wochenstunden. Ohne Modell: unverändert
   (`stunden: null` = Altregel des Aufrufers, `offen` = ungeklärt, gezählt).
   Abgeschlossene Monate behalten ihre eingefrorene Gutschrift.

   Rein: keine Uhr, keine Ablage.
   ========================================================================== */
import { einheitAm, imDienst, planDienst, landFuerEinheit, versatzTageVon, schichtmodellWirkungAm, schichtmodellLageAm, hatServerFolge } from "./fachpruefung.mjs";
import { modellTageAm, modellVerzeichnisGemerkt } from "./schichtmodell-kern.mjs";
import { verteilungStattFolge, azvAm, AZV_FELD } from "./arbeitszeitverteilung.mjs";
import { feiertag, feiertage } from "./feiertage.mjs";
import { between, dow, addDays, dim_, pad } from "./regelwerk.mjs";

/* Soll der eigenen Person vom Server (Teilrollen bei Planwirkung): { person, von, bis, h } mit h[i] = Tagessoll des Tags von + i
   nach dem eigenen Schichtmodell (Zahl, an Feiertagsminderung negativ) oder null = die Oberfläche rechnet selbst wie bisher. Nur die
   Oberfläche setzt es (src/speicher.js, aus einer frischen Antwort); der Server rechnet immer mit allen Daten und kennt es nicht. */
/** @type {null | { person: string, von: string, bis: string, h: (number | null)[] }} */
let serverSoll = null;
const SOLL_TAG = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/** Angabe des Servers prüfen und übernehmen; jede ungültige Form gilt als keine Angabe (fail-closed: die bisherige Rechnung). @param {any} x */
export function sollServerSetzen(x) {
  serverSoll = null;
  if (!x || typeof x !== "object" || Array.isArray(x)) return;
  const { person, von, bis, h } = x;
  if (typeof person !== "string" || !person || typeof von !== "string" || typeof bis !== "string" || !SOLL_TAG.test(von) || !SOLL_TAG.test(bis) || von > bis) return;
  if (!Array.isArray(h) || h.length !== between(von, bis) + 1 || !h.every((v) => v === null || (typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 24))) return;
  serverSoll = { person, von, bis, h };
}
/** true, solange eine Sollvorgabe des Servers (Teilrolle) aktiv ist. */
export const sollServerAktiv = () => serverSoll !== null;
/** Das Soll des Servers für Person und Tag (Grundlage „folge“) in Stunden, sonst null. */
function serverSollAm(p, d) {
  if (serverSoll === null || !p || String(p.id) !== serverSoll.person || typeof d !== "string" || d < serverSoll.von || d > serverSoll.bis) return null;
  const v = serverSoll.h[between(serverSoll.von, d)];
  return typeof v === "number" ? v : null;
}

/** Grundlage des Solls an einem Tag. */
export const SOLL_GRUNDLAGEN = Object.freeze(["folge", "verteilung", "werktage"]);

/** Feld der Feiertagsregel des Betriebs und ihre zulässigen Werte (der erste ist jeweils der Standard). */
export const FEIERTAGSREGEL_FELD = "feiertagsregel";
export const FEIERTAGSREGEL_WERTE = Object.freeze({ diensttag: Object.freeze(["soll-entfaellt", "soll-bleibt"]), freierTag: Object.freeze(["keine", "minderung"]) });
export const FEIERTAGSREGEL_STANDARD = Object.freeze({ diensttag: "soll-entfaellt", freierTag: "keine", hinterlegt: false });

/** Fehlertext zu einer Feiertagsregel, sonst null (fehlt oder null: nicht hinterlegt). @param {unknown} r @returns {string | null} */
export function feiertagsregelFehler(r) {
  if (r === undefined || r === null) return null;
  if (typeof r !== "object" || Array.isArray(r)) return "Feiertagsregel: Angabe ist kein Objekt.";
  const o = /** @type {Record<string, unknown>} */ (r);
  const fremd = Object.keys(o).find((k) => !Object.prototype.hasOwnProperty.call(FEIERTAGSREGEL_WERTE, k));
  if (fremd) return `Feiertagsregel: Feld „${String(fremd).slice(0, 40)}“ ist unbekannt.`;
  for (const k of /** @type {("diensttag" | "freierTag")[]} */ (["diensttag", "freierTag"]))
    if (o[k] !== undefined && !FEIERTAGSREGEL_WERTE[k].includes(/** @type {any} */ (o[k]))) return `Feiertagsregel: „${k}“ ist ${FEIERTAGSREGEL_WERTE[k].join(" oder ")}.`;
  return null;
}

/**
 * Die im Betrieb wirksame Feiertagsregel: hinterlegt und gültig, sonst der Standard (eine ungültige Angabe wirkt nie).
 * @param {any} m @returns {{ diensttag: "soll-entfaellt" | "soll-bleibt", freierTag: "keine" | "minderung", hinterlegt: boolean }}
 */
export function feiertagsregelVon(m) {
  const r = m && m.einstellungen && typeof m.einstellungen === "object" ? m.einstellungen[FEIERTAGSREGEL_FELD] : null;
  if (!r || typeof r !== "object" || feiertagsregelFehler(r)) return FEIERTAGSREGEL_STANDARD;
  return { diensttag: r.diensttag || "soll-entfaellt", freierTag: r.freierTag || "keine", hinterlegt: true };
}

const dienstTag = (t) => !!t && t !== "-";
const ggT = (a, b) => { while (b) { [a, b] = [b, a % b]; } return a; };
const mod = (a, n) => ((a % n) + n) % n;
const EINHEIT_MAP_CACHE = new WeakMap();
const findeEinheit = (m, eid) => {
  const list = m && m.einheiten;
  if (!Array.isArray(list)) return null;
  const len = list.length;
  if (len === 0) return null;
  if (len < 6) {
    for (let i = 0; i < len; i++) {
      const x = list[i];
      if (x && x.id === eid) return x;
    }
    return null;
  }
  const first = list[0], last = list[len - 1];
  let cached = EINHEIT_MAP_CACHE.get(list);
  if (!cached || cached.len !== len || cached.first !== first || cached.last !== last) {
    const map = new Map();
    for (let i = 0; i < len; i++) {
      const x = list[i];
      if (x && typeof x === "object" && !map.has(x.id)) map.set(x.id, x);
    }
    cached = { len, first, last, map };
    EINHEIT_MAP_CACHE.set(list, cached);
  }
  const hit = cached.map.get(eid);
  if (hit && hit.id === eid) return hit;
  if (hit !== undefined) {
    EINHEIT_MAP_CACHE.delete(list);
    for (let i = 0; i < len; i++) {
      const x = list[i];
      if (x && x.id === eid) return x;
    }
  }
  return null;
};
const MONAT_TAGE_CACHE = new Map();
function monatTage(ym, y, mo) {
  let list = MONAT_TAGE_CACHE.get(ym);
  if (!list) {
    const n = dim_(y, mo - 1);
    list = new Array(n);
    for (let i = 1; i <= n; i++) list[i - 1] = `${ym}-${pad(i)}`;
    if (MONAT_TAGE_CACHE.size > 4096) MONAT_TAGE_CACHE.clear();
    MONAT_TAGE_CACHE.set(ym, list);
  }
  return list;
}
/** Liefert { ok: true, eid } falls die Einheit im ganzen Zeitraum [von, bis] konstant ist, sonst { ok: false }. */
function konstanteEinheit(p, von, bis) {
  const z = p && p.zugehoerigkeit;
  if (!Array.isArray(z) || z.length === 0) return { ok: true, eid: null };
  let eid = null;
  for (let i = 0; i < z.length; i++) {
    const e = z[i];
    if (!e || typeof e !== "object") continue;
    if (!e.ab || e.ab <= von) eid = e.einheitId;
    else if (e.ab <= bis) return { ok: false, eid: null };
  }
  return { ok: true, eid };
}

/**
 * Das Muster der Schichtfolge einer Person an einem Tag (vor Abweichung, Posten und Abwesenheit): Zyklustage, Lage im Zyklus und die
 * Teilzeit, wie planDienst sie anwendet (feste Wochentage; Quote nur in der Betriebsfolge). null: keine Folge (dann Verteilung oder Werktage).
 * @returns {null | { tage: string[], index: number, wochentage: number[] | null, quote: number }}
 */
function folgeMuster(m, p, d, eid) {
  if (verteilungStattFolge(m, p, d, eid)) return null;
  const tz = p.teilzeit && p.teilzeit.aktiv ? p.teilzeit : null;
  const wochentage = tz && tz.modus === "wochentage" ? (Array.isArray(tz.wochentage) ? tz.wochentage : []) : null;
  if (schichtmodellWirkungAm(d, m)) {
    const l = schichtmodellLageAm(m, p, d);
    if (l.art !== "dienst") return null;                                        // Klärungsfall: wie bisher (Werktage)
    if (l.quelle === "zuordnung") {
      const eigen = modellVerzeichnisGemerkt(m).get(l.modellId);
      const tage = modellTageAm(m, l.modellId, d).tage || (eigen && eigen.tage);
      return Array.isArray(tage) && tage.length ? { tage, index: mod(l.index, tage.length), wochentage, quote: 1 } : null;
    }
  }
  const e = findeEinheit(m, eid);
  const tage = (m.zyklus && m.zyklus.tage) || null;
  if (!e || e.pool || !Array.isArray(tage) || !tage.length || typeof m.anker !== "string") return null;
  const index = mod(between(m.anker, d) + versatzTageVon(e), tage.length);
  let quote = 1;
  if (tz && !wochentage) {
    const voll = (m.einstellungen && m.einstellungen.sollWochenstunden) || 40;
    quote = Math.max(0.05, Math.min(1, (p.wochenstunden || voll) / voll));
    if (quote >= 0.999) quote = 1;
  }
  return { tage, index, wochentage, quote };
}

/** Zwischenspeicher je Zyklus (die Liste der Zyklustage ist je Betriebsstand dieselbe). */
const MUSTER = new WeakMap();
/**
 * Arbeitstage je Woche, die ein Muster im Mittel vorsieht (0: kein Diensttag). Feste Wochentage: gezählt über das kleinste gemeinsame
 * Vielfache von Zykluslänge und Woche ab der Lage des Tags; sonst Diensttage des Zyklus, mit der Quote der Teilzeit.
 * @param {{ tage: string[], index: number, wochentage: number[] | null, quote: number }} mu @param {number} wt Wochentag des Tags (0 = Montag)
 */
function arbeitstageJeWoche(mu, wt) {
  const len = mu.tage.length;
  let merk = MUSTER.get(mu.tage);
  if (!merk) { merk = new Map(); MUSTER.set(mu.tage, merk); }
  if (!mu.wochentage) {
    let n = merk.get("alle");
    if (n === undefined) { n = mu.tage.filter(dienstTag).length; merk.set("alle", n); }
    return (n * mu.quote * 7) / len;
  }
  const L = (len * 7) / ggT(len, 7);
  /* Nur die Lage zueinander zählt: Zyklustag des Montags derselben Woche. */
  const start = mod(mu.index - wt, len);
  let wtMask = 0;
  for (let d = 0; d < 7; d++) if (mu.wochentage.includes(d)) wtMask |= 1 << d;
  const k = `${start}|${wtMask}`;
  let n = merk.get(k);
  if (n === undefined) {
    n = 0;
    for (let i = 0; i < L; i++) if (dienstTag(mu.tage[(start + i) % len]) && (wtMask & (1 << (i % 7)))) n++;
    merk.set(k, n);
  }
  return (n * 7) / L;
}

const alsZahl = (x) => {
  if (typeof x === "number") return Number.isFinite(x) ? x : null;
  if (typeof x === "string" && x.trim() !== "") {
    const n = Number(x);
    return Number.isFinite(n) ? n : null;
  }
  return null;
};

/** Fehlendes oder ungültiges Wochensoll bleibt NaN (nicht 0), damit Ist−Soll kein falsches Mehrarbeits-Plus erzeugt. */
const basisSoll = (w, werktage, sonst = 0) => (
  w === null || w < 0
    ? Number.NaN
    : Math.round((w / 5 * werktage + sonst) * 100) / 100
);

/** Tagessoll an einem Arbeitstag der Verteilung: Wochenstunden / Arbeitstage, bei hinterlegten Stunden im Verhältnis; null: nicht bestimmbar. */
function verteilungSoll(e, wochenstunden, wt) {
  if (!e.tage.includes(wt)) return 0;
  const w = alsZahl(wochenstunden);
  if (!(w !== null && w > 0)) return null;
  if (e.stunden && typeof e.stunden === "object") {
    let summe = 0;
    for (const t of e.tage) summe += Number(e.stunden[String(t)]) || 0;
    return summe > 0 ? (w * (Number(e.stunden[String(wt)]) || 0)) / summe : null;
  }
  return w / e.tage.length;
}

/**
 * Das Soll einer Person an einem Tag mit seiner Grundlage.
 *   grundlage  "folge" | "verteilung" | "werktage"
 *   arbeitstag ob der Tag nach der Grundlage ein Arbeitstag ist (vor dem Feiertag)
 *   feiertag   ob der Tag am Standort der Person ein gesetzlicher Feiertag ist
 *   stunden    Soll des Tags (0 an freien Tagen, an Feiertagen nach der Regel und außerhalb des Beschäftigungsverhältnisses;
 *              negativ nur bei `minderung`)
 *   minderung  nur gesetzt (true), wenn der Feiertag an einem freien Tag der Folge das Soll nach hinterlegter Regel mindert
 * @param {any} m @param {any} p @param {string} d JJJJ-MM-TT
 * @returns {{ grundlage: "folge" | "verteilung" | "werktage", arbeitstag: boolean, feiertag: boolean, stunden: number, minderung?: true }}
 */
export function sollTag(m, p, d) {
  if (!imDienst(p, d)) return { grundlage: "werktage", arbeitstag: false, feiertag: false, stunden: 0 };
  const eid = einheitAm(p, d);
  const frei = !!feiertag(d, landFuerEinheit(m, eid));
  const w = alsZahl(p.wochenstunden);
  const wt = dow(d);
  const vomServer = serverSollAm(p, d);                                         // Teilrolle: das eigene Soll nach dem Modell
  if (vomServer !== null)
    return vomServer < 0 ? { grundlage: "folge", arbeitstag: false, feiertag: frei, stunden: vomServer, minderung: true }
      : { grundlage: "folge", arbeitstag: vomServer > 0, feiertag: frei, stunden: vomServer };
  if (w !== null && w > 0) {
    /* Feiertagsregel des Betriebs (Kopf): nur gelesen, wenn der Tag ein Feiertag ist. */
    const regel = frei ? feiertagsregelVon(m) : FEIERTAGSREGEL_STANDARD;
    const entfaellt = frei && regel.diensttag !== "soll-bleibt";
    const mu = folgeMuster(m, p, d, eid);
    if (mu) {
      const at = arbeitstageJeWoche(mu, wt);
      if (at > 0) {
        const arbeitstag = !!planDienst(m, p, d, eid);
        if (frei && !arbeitstag && regel.freierTag === "minderung" && wt < 6)
          return { grundlage: "folge", arbeitstag, feiertag: frei, stunden: -(w / at), minderung: true };
        return { grundlage: "folge", arbeitstag, feiertag: frei, stunden: arbeitstag && !entfaellt ? w / at : 0 };
      }
    } else if (verteilungStattFolge(m, p, d, eid)) {
      const e = azvAm(p, d);
      const h = e ? verteilungSoll(e, w, wt) : null;
      if (h !== null) return { grundlage: "verteilung", arbeitstag: h > 0, feiertag: frei, stunden: entfaellt ? 0 : h };
    }
  }
  const arbeitstag = wt < 5;
  return { grundlage: "werktage", arbeitstag, feiertag: frei, stunden: arbeitstag && !frei && w !== null && w > 0 ? w / 5 : 0 };
}

/**
 * Gutschrift eines Abwesenheitstags (Kopf): das Tagessoll des Tags nach dem Modell der Person, auf 0,0001 h (die Summe eines Monats
 * trifft so das Soll auf den Cent). Sagt nichts darüber, OB die Abwesenheitsart gutschreibt (gutschriftRegel).
 *   stunden  Zahl ≥ 0 bei Grundlage „folge“/„verteilung“; null ohne Modell (Altregel des Aufrufers: Plan der Folge, Wochenstunden / 5)
 *   offen    ohne Schichtfolge und ohne brauchbare Arbeitszeitverteilung: ungeklärt, keine Gutschrift, wird gezählt
 * @param {any} m @param {any} p @param {string} d
 * @returns {{ grundlage: "folge" | "verteilung" | "werktage", stunden: number | null, offen: boolean }}
 */
export function gutschriftTag(m, p, d) {
  const t = sollTag(m, p, d);
  if (t.grundlage === "werktage") return { grundlage: "werktage", stunden: null, offen: !!verteilungStattFolge(m, p, d) };
  return { grundlage: t.grundlage, stunden: Math.max(0, Math.round(t.stunden * 10000) / 10000), offen: false };
}

/** Summe über Tage: Werktage als Zahl (wie bisher gerechnet, auf den Cent gleich), der Rest in Stunden. */
function summe(m, p, tage) {
  let werktage = 0, sonst = 0;
  for (const d of tage) {
    const t = sollTag(m, p, d);
    if (t.grundlage === "werktage") { if (t.arbeitstag && !t.feiertag) werktage++; } else sonst += t.stunden;
  }
  const w = alsZahl(p && p.wochenstunden);
  return basisSoll(w, werktage, sonst);
}

const WERKTAGE_CACHE = new Map();
const ZYKLUS_SOLL_MAX = 4096;
const ZYKLUS_SOLL_CACHE = new Map();
function werktageImMonat(y, ym, tage, ftMap, land) {
  const k = `${land || ""}|${ym}`;
  let w = WERKTAGE_CACHE.get(k);
  if (w !== undefined) return w;
  const baseWt = dow(tage[0]);
  w = 0;
  for (let i = 0; i < tage.length; i++) {
    if ((baseWt + i) % 7 < 5 && !ftMap[tage[i]]) w++;
  }
  if (WERKTAGE_CACHE.size > 4096) WERKTAGE_CACHE.clear();
  WERKTAGE_CACHE.set(k, w);
  return w;
}

/** Soll eines Monats nach dem Arbeitszeit- und Schichtmodell der Person (Kopf); ohne Modell Wochenstunden / 5 je Werktag ohne Feiertag. */
export function sollMonat(m, p, ym) {
  const y = Number(ym.slice(0, 4));
  const mo = Number(ym.slice(5, 7));
  const tage = monatTage(ym, y, mo);
  const n = tage.length;
  const tag1 = tage[0];
  const tagN = tage[n - 1];
  /* Schneller Exaktpfad: kein Server-Soll, keine Unterbrechungen, keine AZV, keine Planwirkung im Monat, konstante Einheit. */
  if (serverSoll === null && p && !hatServerFolge(p)
    && (!Array.isArray(p.unterbrechungen) || p.unterbrechungen.length === 0)
    && (!Array.isArray(p[AZV_FELD]) || p[AZV_FELD].length === 0)
    && !schichtmodellWirkungAm(tag1, m) && !schichtmodellWirkungAm(tagN, m)) {
    if (p.eintritt === null || p.eintritt === "" || p.status === "gesperrt") return Math.round((p.wochenstunden / 5 * 0) * 100) / 100;
    if (p.eintritt && p.eintritt > tagN) return Math.round((p.wochenstunden / 5 * 0) * 100) / 100;
    if (p.austritt && p.austritt < tag1) return Math.round((p.wochenstunden / 5 * 0) * 100) / 100;
    const ke = konstanteEinheit(p, tag1, tagN);
    if (ke.ok && (!p.eintritt || tag1 >= p.eintritt) && (!p.austritt || tagN <= p.austritt)
      && (!p.schichtdienstAb || tag1 >= p.schichtdienstAb || tagN < p.schichtdienstAb)) {
      const eid = ke.eid;
      const land = landFuerEinheit(m, eid);
      const ftMap = feiertage(y, land);
      const w = alsZahl(p.wochenstunden);
      const e = eid ? findeEinheit(m, eid) : null;
      const zTage = m && m.zyklus && Array.isArray(m.zyklus.tage) && m.zyklus.tage.length ? m.zyklus.tage : null;
      const hatBetriebsFolge = !!(e && !e.pool && zTage && typeof m.anker === "string" && !p.springer
        && p.imSchichtdienst !== false && (!p.schichtdienstAb || tag1 >= p.schichtdienstAb));
      if (!hatBetriebsFolge || !(w !== null && w > 0)) {
        /* Grundlage „werktage“ für den gesamten Monat. */
        const werktage = werktageImMonat(y, ym, tage, ftMap, land);
        return basisSoll(w, werktage);
      }
      const baseWt = dow(tag1);
      const tz = p.teilzeit && p.teilzeit.aktiv ? p.teilzeit : null;
      const wochentage = tz && tz.modus === "wochentage" ? (Array.isArray(tz.wochentage) ? tz.wochentage : []) : null;
      if (!tz || wochentage) {
        const len = zTage.length;
        const baseDiff = between(m.anker, tag1) + versatzTageVon(e);
        const startIdx = mod(baseDiff, len);
        const landOk = land === null || land === undefined || (typeof land === "string" && land.length <= 16);
        const ymOk = typeof ym === "string" && ym.length === 7 && ym.charCodeAt(4) === 45;
        if (len <= 512 && Number.isInteger(startIdx) && landOk && ymOk) {
          let zSig = "";
          for (let i = 0; i < len; i++) zSig += zTage[i] && zTage[i] !== "-" ? "1" : "0";
          let wtKey = "*";
          let wtMask = 0;
          if (wochentage) {
            for (let d = 0; d < 7; d++) if (wochentage.includes(d)) wtMask |= 1 << d;
            wtKey = String(wtMask);
          }
          const landKey = land === null ? "N" : land === undefined ? "U" : `S${land.length}:${land}`;
          const regel = feiertagsregelVon(m);
          const entfaellt = regel.diensttag !== "soll-bleibt";
          const minderung = regel.freierTag === "minderung";
          const regelKey = (entfaellt ? 1 : 0) | (minderung ? 2 : 0);
          const cacheKey = `${landKey}|${ym}|${startIdx}|${wtKey}|${regelKey}|${w}|${zSig}`;
          const cached = ZYKLUS_SOLL_CACHE.get(cacheKey);
          if (cached !== undefined) return cached;
          let at;
          if (!wochentage) {
            let dienstTage = 0;
            for (let i = 0; i < len; i++) if (zSig.charCodeAt(i) === 49) dienstTage++;
            at = (dienstTage * 7) / len;
          } else {
            const L = (len * 7) / ggT(len, 7);
            const start = mod(startIdx - baseWt, len);
            let dienstTage = 0;
            for (let i = 0; i < L; i++) {
              if (zSig.charCodeAt((start + i) % len) === 49 && (wtMask & (1 << (i % 7)))) dienstTage++;
            }
            at = (dienstTage * 7) / L;
          }
          if (at > 0) {
            const tagSoll = w / at;
            let sonst = 0;
            for (let i = 0; i < n; i++) {
              const wt = (baseWt + i) % 7;
              const frei = !!ftMap[tage[i]];
              const arbeitstag = zSig.charCodeAt((startIdx + i) % len) === 49 && (!wochentage || !!(wtMask & (1 << wt)));
              if (frei && !arbeitstag && minderung && wt < 6) sonst += -tagSoll;
              else if (arbeitstag && !(frei && entfaellt)) sonst += tagSoll;
            }
            const ergebnis = Math.round(sonst * 100) / 100;
            if (ZYKLUS_SOLL_CACHE.size >= ZYKLUS_SOLL_MAX) {
              const aeltester = ZYKLUS_SOLL_CACHE.keys().next().value;
              if (aeltester !== undefined) ZYKLUS_SOLL_CACHE.delete(aeltester);
            }
            ZYKLUS_SOLL_CACHE.set(cacheKey, ergebnis);
            return ergebnis;
          }
          /* at === 0: alle Tage fallen auf Grundlage „werktage“. */
          let werktage = 0;
          for (let i = 0; i < n; i++) {
            if ((baseWt + i) % 7 < 5 && !ftMap[tage[i]]) werktage++;
          }
          return Math.round((p.wochenstunden / 5 * werktage) * 100) / 100;
        }
        const at = arbeitstageJeWoche({ tage: zTage, index: startIdx, wochentage, quote: 1 }, baseWt);
        if (at > 0) {
          const tagSoll = w / at;
          let sonst = 0;
          let regel = null;
          let entfaellt = false;
          for (let i = 0; i < n; i++) {
            const wt = (baseWt + i) % 7;
            const frei = !!ftMap[tage[i]];
            if (frei && regel === null) {
              regel = feiertagsregelVon(m);
              entfaellt = regel.diensttag !== "soll-bleibt";
            }
            const t = zTage[(startIdx + i) % len];
            const arbeitstag = !!t && t !== "-" && (!wochentage || wochentage.includes(wt));
            if (frei && !arbeitstag && regel.freierTag === "minderung" && wt < 6) sonst += -tagSoll;
            else if (arbeitstag && !(frei && entfaellt)) sonst += tagSoll;
          }
          return Math.round(sonst * 100) / 100;
        }
        /* at === 0: alle Tage fallen auf Grundlage „werktage“. */
        let werktage = 0;
        for (let i = 0; i < n; i++) {
          if ((baseWt + i) % 7 < 5 && !ftMap[tage[i]]) werktage++;
        }
        return Math.round((p.wochenstunden / 5 * werktage) * 100) / 100;
      }
    }
  }
  return summe(m, p, tage);
}

/**
 * Vergleichsmaß „Vertragsstunden im Monat“: Wochenstunden / 5 je Montag bis Freitag ohne Feiertag, über den ganzen Monat und ohne Blick
 * auf Modell, Eintritt oder Austritt. KEIN Soll (das rechnet sollMonat): nur der Maßstab, an dem der Planer die Mehrarbeit anteilig
 * bemisst — der Umfang des Vertrags, nicht die Lage der Arbeitstage im Monat.
 * @param {any} m @param {any} p @param {string} ym @returns {number}
 */
export function vertragsstundenMonat(m, p, ym) {
  const y = Number(ym.slice(0, 4)), mo = Number(ym.slice(5, 7));
  const tage = monatTage(ym, y, mo);
  const ke = konstanteEinheit(p, tage[0], tage[tage.length - 1]);
  const baseWt = dow(tage[0]);
  let werktage = 0;
  if (ke.ok) {
    const ftMap = feiertage(y, landFuerEinheit(m, ke.eid));
    for (let i = 0; i < tage.length; i++) if ((baseWt + i) % 7 < 5 && !ftMap[tage[i]]) werktage++;
  } else {
    for (let i = 0; i < tage.length; i++) { const d = tage[i]; if ((baseWt + i) % 7 < 5 && !feiertag(d, landFuerEinheit(m, einheitAm(p, d)))) werktage++; }
  }
  const w = alsZahl(p && p.wochenstunden);
  return w !== null && w > 0 ? Math.round(w / 5 * werktage * 100) / 100 : 0;
}

/** Soll der Tage von–bis (beide einschließlich, JJJJ-MM-TT) — dieselbe Regel wie sollMonat (Teilmonat des Kontos). */
export function sollZeitraum(m, p, von, bis) {
  let werktage = 0, sonst = 0;
  for (let d = von; d <= bis; d = addDays(d, 1)) {
    const t = sollTag(m, p, d);
    if (t.grundlage === "werktage") { if (t.arbeitstag && !t.feiertag) werktage++; } else sonst += t.stunden;
  }
  const w = alsZahl(p && p.wochenstunden);
  return basisSoll(w, werktage, sonst);
}

/**
 * Die Grundlagen des Solls einer Person in einem Monat, für die Anzeige („Soll nach Schichtfolge“): Tage je Grundlage.
 * @returns {{ folge: number, verteilung: number, werktage: number }}
 */
export function sollGrundlagen(m, p, ym) {
  const y = Number(ym.slice(0, 4)), mo = Number(ym.slice(5, 7));
  const tage = monatTage(ym, y, mo);
  const aus = { folge: 0, verteilung: 0, werktage: 0 };
  for (let i = 0; i < tage.length; i++) { const d = tage[i]; if (imDienst(p, d)) aus[sollTag(m, p, d).grundlage]++; }
  return aus;
}
