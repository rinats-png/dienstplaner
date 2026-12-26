/* ==========================================================================
   PLAN-NACHTRAG FÜR VERGANGENE ABWEICHUNGEN (W189, F31 b; Schalter CENTRIC_PLAN_NACHTRAG, Vorgabe aus)

   Betreiberentscheidung 2026-12-05 11:00 (F31 b), Variante 2 (Koordinator): Vergangene Abweichungen werden nicht durch
   gewöhnliche Speichervorgänge unbemerkt gelöscht oder geändert.

   - „Vergangen“ heißt: vor gestern (Nachtdienste über Mitternacht werden am Folgetag noch planmäßig nachgetragen; der
     Sofortweg und der PUT ändern heute und gestern wie bisher).
   - Abgeschlossener Monat: nur über die Korrekturrevision (läuft sie, gilt die Zelle als Teil der Korrektur).
   - Offener vergangener Monat: nur mit ausdrücklichem Plan-Nachtrag — je Zelle ein Grund (Pflicht, auf 200 Zeichen
     gekürzt). Ohne ihn 409 ABWEICHUNG_VERGANGEN. Jede so geänderte Zelle bekommt einen Eintrag im Nachtragsprotokoll
     des Betriebs (`planNachtraege`): wann, wer (Personenkennung), Zelle, alt → neu (nur Dienstart bzw. Code), Grund.
   - Ausnahmen: Löschlauf/Aufbewahrung (eigener Weg, Fristablauf), laufende Korrekturrevision des Monats, die
     Serverwege des Löschwegs (F23) und das Wiederherstellen einer Sicherung (zulässiger Datenrettungsweg, F36).

   `planNachtraege` ist ein reines Serverfeld: über das Speichern kommt es immer aus dem gespeicherten Stand.
   Schalter aus: keine Prüfung, kein Feld — Speichern bytegleich wie bisher.
   ========================================================================== */
import { monatAbgeschlossen } from "./monatsabschluss-stand.mjs";
import { korrekturOffen } from "./monatsabschluss.mjs";
import { loeschStichtag } from "./stempelintegritaet.mjs";

export const ABWEICHUNG_VERGANGEN = "ABWEICHUNG_VERGANGEN";
/* W198: Feldname im Blattmodul der Datenschutzwege (Aufbewahrung, Anonymisierung, Auskunft — ohne Importzyklus). */
import { NACHTRAG_FELD } from "./plan-nachtrag-daten.mjs";
export { NACHTRAG_FELD };
export const NACHTRAG_GRUND_MAX = 200;
export const NACHTRAG_ZELLEN_MAX = 500;
export const NACHTRAG_PROTOKOLL_MAX = 2000;

const TAG = /^\d{4}-\d{2}-\d{2}$/;
/** Kalendertag um n Tage verschoben (UTC-Mittag, ohne Sommerzeitfehler). */
const plusTage = (s, n) => new Date(Date.parse(`${s}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
/** Nur Dienstart bzw. Code — nie ein Freitext oder ein Objekt aus der Zelle. */
const kurz = (v) => (v === undefined || v === null ? null : typeof v === "string" ? v.slice(0, 40) : "(Eintrag)");

/**
 * Form des Plan-Nachtrags im Rumpf: `{ "<person>|<JJJJ-MM-TT>": "Grund" }`. null = in Ordnung (auch: nicht angegeben).
 * @param {unknown} n @returns {string|null}
 */
export function nachtragFormFehler(n) {
  if (n === undefined) return null;
  if (!objekt(n)) return "Plan-Nachtrag: ungültige Form.";
  const k = Object.keys(/** @type {object} */ (n));
  if (k.length > NACHTRAG_ZELLEN_MAX) return "Plan-Nachtrag: zu viele Zellen auf einmal.";
  for (const s of k) {
    const tag = s.split("|")[1] || "";
    if (s.length > 120 || !TAG.test(tag)) return "Plan-Nachtrag: ungültige Zelle.";
    const g = /** @type {any} */ (n)[s];
    if (typeof g !== "string" || !g.trim()) return `Plan-Nachtrag: Grund fehlt (${tag}).`;
  }
  return null;
}

/**
 * Prüft die vergangenen Abweichungen eines Betriebs. Nur ausdrücklich mitgeschickte `abweichungen` zählen.
 * @param {any} altM gespeicherter Betrieb @param {any} neuM übermittelter Betrieb
 * @param {{ heute: string, nachtrag?: any, am?: string, von?: any, loeschlauf?: boolean }} o  loeschlauf: volle Rolle —
 *   das Löschen eines Tages jenseits der Aufbewahrungsfrist (loeschStichtag) ist Fristablauf, kein Nachtrag.
 * @returns {{ absage: { status: number, code: string, monat?: string, tag: string, grund: string, zellen?: string[] } } | { eintraege: any[] }}
 */
export function planNachtragPruefen(altM, neuM, o) {
  const leer = { eintraege: [] };
  if (!objekt(neuM) || !hat(neuM, "abweichungen") || !TAG.test(String(o && o.heute))) return leer;
  const grenze = plusTage(o.heute, -1);                                     // gestern und später: kein Nachtrag
  const a = objekt(altM) && objekt(altM.abweichungen) ? altM.abweichungen : {};
  const n = objekt(neuM.abweichungen) ? neuM.abweichungen : {};
  const nachtrag = objekt(o.nachtrag) ? o.nachtrag : {};
  const stich = o.loeschlauf ? loeschStichtag(altM, o.heute) : null;
  const eintraege = [];
  /* W196 (Oberfläche): alle Zellen ohne Grund sammeln (`zellen`), damit die Oberfläche je Zelle ein Grundfeld anbietet.
     Ein abgeschlossener Monat geht vor — dort hilft kein Grund (ohne `zellen`). */
  const ohneGrund = [];
  let ersterOhne = null;
  const schluessel = [...new Set([...Object.keys(a), ...Object.keys(n)])].sort();
  for (const k of schluessel) {
    const tag = k.split("|")[1] || "";
    if (!TAG.test(tag) || tag >= grenze) continue;
    const alt = hat(a, k) ? a[k] : undefined, neu = hat(n, k) ? n[k] : undefined;
    if (JSON.stringify(alt) === JSON.stringify(neu)) continue;
    if (neu === undefined && stich && tag < stich) continue;                 // Löschlauf nach Fristablauf
    if (korrekturOffen(altM, tag)) continue;                                 // Teil der laufenden Korrekturrevision
    if (monatAbgeschlossen(altM, tag))
      return { absage: { status: 409, code: ABWEICHUNG_VERGANGEN, monat: tag.slice(0, 7), tag,
        grund: `Der Dienstplan vom ${tag} gehört zu einem abgeschlossenen Monat. Er ändert sich nur über die Korrekturrevision der Leitung.` } };
    const g = hat(nachtrag, k) && typeof nachtrag[k] === "string" ? nachtrag[k].trim().slice(0, NACHTRAG_GRUND_MAX) : "";
    if (!g) {
      if (ersterOhne === null) ersterOhne = tag;
      if (k.length <= 120 && ohneGrund.length < NACHTRAG_ZELLEN_MAX) ohneGrund.push(k);   // längere Schlüssel nimmt der Nachtrag nicht an
      continue;
    }
    eintraege.push({ am: o.am || new Date().toISOString(), von: o.von === undefined || o.von === null ? null : String(o.von).slice(0, 40),
      k: k.slice(0, 120), alt: kurz(alt), neu: kurz(neu), grund: g });
  }
  if (ersterOhne !== null) {
    const tag = ersterOhne;
    return { absage: { status: 409, code: ABWEICHUNG_VERGANGEN, tag, zellen: ohneGrund,
      grund: `Der Dienstplan vom ${tag} liegt in der Vergangenheit. Eine Änderung braucht einen Plan-Nachtrag mit Grund.` } };
  }
  return { eintraege };
}

/**
 * Das Serverfeld aus dem gespeicherten Stand übernehmen und neue Einträge anhängen (begrenzt, älteste fallen heraus).
 * @param {any} altM @param {any} neuM @param {any[]} [eintraege]
 */
export function nachtragsfeldSetzen(altM, neuM, eintraege = []) {
  if (!objekt(neuM)) return neuM;
  const bisher = objekt(altM) && Array.isArray(altM[NACHTRAG_FELD]) ? altM[NACHTRAG_FELD] : null;
  const aus = { ...neuM };
  if (!bisher && !eintraege.length) { delete aus[NACHTRAG_FELD]; return aus; }
  aus[NACHTRAG_FELD] = [...(bisher || []), ...eintraege].slice(-NACHTRAG_PROTOKOLL_MAX);
  return aus;
}
