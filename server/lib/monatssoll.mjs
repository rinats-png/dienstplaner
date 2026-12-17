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
   Betriebsfolge bzw. Regel 3.

   Rein: keine Uhr, keine Ablage.
   ========================================================================== */
import { einheitAm, imDienst, planDienst, landFuerEinheit, versatzTageVon, schichtmodellWirkungAm, schichtmodellLageAm } from "./fachpruefung.mjs";
import { modellTageAm, modellVerzeichnisGemerkt } from "./schichtmodell-kern.mjs";
import { verteilungStattFolge, azvAm } from "./arbeitszeitverteilung.mjs";
import { feiertag } from "./feiertage.mjs";
import { between, dow, addDays, dim_, pad } from "./regelwerk.mjs";

/** Grundlage des Solls an einem Tag. */
export const SOLL_GRUNDLAGEN = Object.freeze(["folge", "verteilung", "werktage"]);

const dienstTag = (t) => !!t && t !== "-";
const ggT = (a, b) => { while (b) { [a, b] = [b, a % b]; } return a; };
const mod = (a, n) => ((a % n) + n) % n;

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
  const e = Array.isArray(m.einheiten) ? m.einheiten.find((x) => x && x.id === eid) : null;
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
  const k = `${start}|${[...mu.wochentage].sort().join(",")}`;
  let n = merk.get(k);
  if (n === undefined) {
    n = 0;
    for (let i = 0; i < L; i++) if (dienstTag(mu.tage[(start + i) % len]) && mu.wochentage.includes(i % 7)) n++;
    merk.set(k, n);
  }
  return (n * 7) / L;
}

/** Tagessoll an einem Arbeitstag der Verteilung: Wochenstunden / Arbeitstage, bei hinterlegten Stunden im Verhältnis; null: nicht bestimmbar. */
function verteilungSoll(e, wochenstunden, wt) {
  if (!e.tage.includes(wt)) return 0;
  const w = Number(wochenstunden);
  if (!(Number.isFinite(w) && w > 0)) return null;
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
 *   stunden    Soll des Tags (0 an freien Tagen, an Feiertagen und außerhalb des Beschäftigungsverhältnisses)
 * @param {any} m @param {any} p @param {string} d JJJJ-MM-TT
 * @returns {{ grundlage: "folge" | "verteilung" | "werktage", arbeitstag: boolean, feiertag: boolean, stunden: number }}
 */
export function sollTag(m, p, d) {
  if (!imDienst(p, d)) return { grundlage: "werktage", arbeitstag: false, feiertag: false, stunden: 0 };
  const eid = einheitAm(p, d);
  const frei = !!feiertag(d, landFuerEinheit(m, eid));
  const w = Number(p.wochenstunden);
  const wt = dow(d);
  if (Number.isFinite(w) && w > 0) {
    const mu = folgeMuster(m, p, d, eid);
    if (mu) {
      const at = arbeitstageJeWoche(mu, wt);
      if (at > 0) {
        const arbeitstag = !!planDienst(m, p, d, eid);
        return { grundlage: "folge", arbeitstag, feiertag: frei, stunden: arbeitstag && !frei ? w / at : 0 };
      }
    } else if (verteilungStattFolge(m, p, d, eid)) {
      const e = azvAm(p, d);
      const h = e ? verteilungSoll(e, w, wt) : null;
      if (h !== null) return { grundlage: "verteilung", arbeitstag: h > 0, feiertag: frei, stunden: frei ? 0 : h };
    }
  }
  const arbeitstag = wt < 5;
  return { grundlage: "werktage", arbeitstag, feiertag: frei, stunden: arbeitstag && !frei ? p.wochenstunden / 5 : 0 };
}

/** Summe über Tage: Werktage als Zahl (wie bisher gerechnet, auf den Cent gleich), der Rest in Stunden. */
function summe(m, p, tage) {
  let werktage = 0, sonst = 0;
  for (const d of tage) {
    const t = sollTag(m, p, d);
    if (t.grundlage === "werktage") { if (t.arbeitstag && !t.feiertag) werktage++; } else sonst += t.stunden;
  }
  return Math.round((p.wochenstunden / 5 * werktage + sonst) * 100) / 100;
}

/** Soll eines Monats nach dem Arbeitszeit- und Schichtmodell der Person (Kopf); ohne Modell Wochenstunden / 5 je Werktag ohne Feiertag. */
export function sollMonat(m, p, ym) {
  const [y, mo] = ym.split("-").map(Number); const n = dim_(y, mo - 1);
  const tage = []; for (let i = 1; i <= n; i++) tage.push(`${ym}-${pad(i)}`);
  return summe(m, p, tage);
}

/**
 * Vergleichsmaß „Vertragsstunden im Monat“: Wochenstunden / 5 je Montag bis Freitag ohne Feiertag, über den ganzen Monat und ohne Blick
 * auf Modell, Eintritt oder Austritt. KEIN Soll (das rechnet sollMonat): nur der Maßstab, an dem der Planer die Mehrarbeit anteilig
 * bemisst — der Umfang des Vertrags, nicht die Lage der Arbeitstage im Monat.
 * @param {any} m @param {any} p @param {string} ym @returns {number}
 */
export function vertragsstundenMonat(m, p, ym) {
  const [y, mo] = ym.split("-").map(Number); const n = dim_(y, mo - 1);
  let werktage = 0;
  for (let i = 1; i <= n; i++) { const d = `${ym}-${pad(i)}`; if (dow(d) < 5 && !feiertag(d, landFuerEinheit(m, einheitAm(p, d)))) werktage++; }
  const w = Number(p && p.wochenstunden);
  return Number.isFinite(w) && w > 0 ? Math.round(w / 5 * werktage * 100) / 100 : 0;
}

/** Soll der Tage von–bis (beide einschließlich, JJJJ-MM-TT) — dieselbe Regel wie sollMonat (Teilmonat des Kontos). */
export function sollZeitraum(m, p, von, bis) {
  const tage = []; for (let d = von; d <= bis; d = addDays(d, 1)) tage.push(d);
  return summe(m, p, tage);
}

/**
 * Die Grundlagen des Solls einer Person in einem Monat, für die Anzeige („Soll nach Schichtfolge“): Tage je Grundlage.
 * @returns {{ folge: number, verteilung: number, werktage: number }}
 */
export function sollGrundlagen(m, p, ym) {
  const [y, mo] = ym.split("-").map(Number); const n = dim_(y, mo - 1);
  const aus = { folge: 0, verteilung: 0, werktage: 0 };
  for (let i = 1; i <= n; i++) { const d = `${ym}-${pad(i)}`; if (imDienst(p, d)) aus[sollTag(m, p, d).grundlage]++; }
  return aus;
}
