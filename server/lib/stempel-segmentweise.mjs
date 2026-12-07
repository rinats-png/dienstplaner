/* ==========================================================================
   STEMPELN SEGMENTWEISE (W136, Variante a2 aus docs/acc45/STEMPELPFAD.md)

   Bisher las POST /api/stempeln unter der Raumsperre den ganzen Bestand und schrieb ihn über bestandSchreiben zurück.
   Die Sperre hielt deshalb O(Historie): gemessen 2,1 s (150 × 36) bzw. 6,0 s (400 × 36) je Stempel; bei 50 Stempeln
   zum Schichtwechsel erreichten die meisten die Sperrzeitgrenze (503 SPEICHERN_BELEGT, Nachweis W133).

   Mit CENTRIC_STEMPEL_SEGMENTWEISE (Vorgabe aus) liest der Stempel nur den Kern und die Monatsscherben des eigenen
   Betriebs im Fenster `stempelMonate` und schreibt Kern + berührte Scherben über den Segmentschreiber (teileSchreiben).
   Muster: Monatsabschluss Stufe a (abschluss-segmentweise.mjs). Die Fachlogik des Endpunkts bleibt unverändert; sie
   sieht einen Betrieb, dessen Monatsfelder nur das Fenster enthalten.

   Warum das Fenster genügt (STEMPELPFAD.md Abschnitt 2): Jede Prüfung des Stempels liest höchstens
   - die Person, Rhythmus, Dienstarten, Einstellungen, Module, Abschlussstatus (Kern),
   - `einstempeln` der Person für die Idempotenz (ereignisFinden: ab min(Eingang − 14, Ereignistag) − 2 Tage),
   - heute und Vortag des Vorgangs (stempelZiel, 20-Stunden-Grenze, offener Beginn, Nachtdienst, KONFLIKT am Vortag),
   - Vortag und Folgetag der Ist-Zeit (regelHinweise, Ruhezeit § 5 ArbZG), Plan des Tages (geplanterDienst, Geo).
   Das Fenster reicht vom früheren aus (Eingang − 16 Tage) und (Ereignistag − 3 Tage) bis zum späteren aus Eingang und
   Ereignistag + 1 Tag — mit Spielraum je Seite.

   Fail-closed zurück auf den vollen Weg (nicht segmentweise):
   - Kern/Zeiger/Vermerk/Verzeichnis unklar, Journal liegt, keine Epoche, Betriebskennungen nicht eindeutig;
   - irgendein Betrieb des Raums mit laufender Korrekturrevision (bestandSchreiben vermerkt Mitwirkende);
   - die Rechnung hat etwas in den Monatsfeldern außerhalb des Fensters verändert (stempelTeile → null);
   - der Segmentschreiber meldet „unbestimmt“ oder „epoche“.
   ========================================================================== */

import { zerlegen, monatVon, MONATSFELDER } from "./scherben.mjs";
import { eigenerMandant } from "./rechte.mjs";

const TAG = /^\d{4}-\d{2}-\d{2}$/;
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const tagPlus = (t, n) => new Date(Date.parse(`${t}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** Spielraum des Fensters (Tage): Idempotenz 14 + 2, Ereignistag − 2 (ereignisFinden) bzw. − 1 (Vortag) und + 1. */
export const FENSTER_VOR_EINGANG = 16;
export const FENSTER_VOR_EREIGNIS = 3;
export const FENSTER_NACH = 1;

/**
 * Die Monate („JJJJ-MM“), die ein Stempel lesen muss.
 * @param {string} eingangTag  Berliner Tag des Eingangs beim Server
 * @param {string} ereignisTag Berliner Tag des Stempelzeitpunkts (offline: Erfassung auf dem Gerät)
 * @returns {string[] | null} aufsteigend; null bei ungültiger Angabe (dann voller Weg)
 */
export function stempelMonate(eingangTag, ereignisTag) {
  if (!TAG.test(String(eingangTag)) || !TAG.test(String(ereignisTag))) return null;
  const von = [tagPlus(eingangTag, -FENSTER_VOR_EINGANG), tagPlus(ereignisTag, -FENSTER_VOR_EREIGNIS)].sort()[0];
  const bis = tagPlus([eingangTag, ereignisTag].sort()[1], FENSTER_NACH);
  const aus = [];
  let j = Number(von.slice(0, 4)), mo = Number(von.slice(5, 7));
  const ende = bis.slice(0, 7);
  for (;;) {
    const m = `${j}-${String(mo).padStart(2, "0")}`;
    aus.push(m);
    if (m >= ende || aus.length > 120) break;
    mo += 1; if (mo > 12) { mo = 1; j += 1; }
  }
  return aus;
}

/** Derselbe Betrieb, den der Endpunkt wählt — W225: eigenerMandant (Kennung zuerst; kein Rückfall auf den ersten Betrieb
    eines Raums mit mehreren Betrieben). Bis W225: `mandanten[s.betrieb]`, sonst der erste. */
export const stempelBetrieb = (b, sitzung) => eigenerMandant(b, sitzung || {}) || null;

/** Auswahl für bestandLesenAuswahlStreng: die Scherben des eigenen Betriebs im Fenster; null = voller Weg. */
export function stempelAuswahl(sitzung, monate) {
  return (kern) => {
    if (!Array.isArray(monate) || !monate.length) return null;
    const m = stempelBetrieb(kern, sitzung);
    if (!objekt(m) || typeof m.id !== "string" || !m.id || m.id.includes(":")) return null;
    /* Alle Betriebskennungen eindeutig (wie abschlussAuswahl), sonst würfe der Segmentschreiber. */
    const ids = kern.mandanten.map((x) => (objekt(x) ? x.id : undefined));
    if (new Set(ids).size !== ids.length) return null;
    return monate.map((mon) => `${m.id}::${mon}`);
  };
}

/** Die Monate, in denen die Monatsfelder von mAlt nach mNeu verändert wurden — oder null, wenn außerhalb des Fensters. */
function beruehrteMonate(mAlt, mNeu, fenster) {
  const monate = new Set();
  for (const feld of MONATSFELDER) {
    const a = objekt(mAlt[feld]) ? mAlt[feld] : {}, n = objekt(mNeu[feld]) ? mNeu[feld] : {};
    if (a === n) continue;
    const merken = (k) => {
      const mon = monatVon(k);
      if (!mon || !fenster.has(mon)) return false;
      monate.add(mon);
      return true;
    };
    for (const k of Object.keys(a))
      if ((!Object.prototype.hasOwnProperty.call(n, k) || n[k] !== a[k]) && !merken(k)) return null;
    for (const k of Object.keys(n))
      if (!Object.prototype.hasOwnProperty.call(a, k) && !merken(k)) return null;
  }
  return monate;
}

/**
 * Kern und berührte Monatsscherben für teileSchreiben — oder null (dann voller Weg).
 * @param {object} gelesen  der segmentweise gelesene Bestand (Kern + Fenster)
 * @param {object} mAlt     der Betrieb daraus
 * @param {object} mNeu     derselbe Betrieb nach dem Stempel
 * @param {string[]} monate das gelesene Fenster
 */
export function stempelTeile(gelesen, mAlt, mNeu, monate) {
  if (!objekt(gelesen) || !Array.isArray(gelesen.mandanten) || !objekt(mAlt) || !objekt(mNeu) || mNeu.id !== mAlt.id) return null;
  if (!gelesen.mandanten.includes(mAlt) || !Array.isArray(monate)) return null;
  const beruehrt = beruehrteMonate(mAlt, mNeu, new Set(monate));
  if (!beruehrt) return null;
  const z = zerlegen({ ...gelesen, mandanten: gelesen.mandanten.map((x) => (x === mAlt ? mNeu : x)) });
  const scherben = [...beruehrt].sort().map((mon) => z.scherben.get(`${mAlt.id}::${mon}`)
    || { mandantId: mAlt.id, monat: mon, felder: Object.fromEntries(MONATSFELDER.map((f) => [f, {}])) });
  return { kern: z.kern, scherben };
}
