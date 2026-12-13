/* ==========================================================================
   VARIANTE C, Schritt C1: Auswahl der Monatsscherben für den Teil-PUT

   Plan: docs/acc45/VARIANTE-C-PLAN.md, Abschnitt 2 (Auswahlregel) und 1.3.
   Nur reine Funktionen, ohne Aufrufer im Schreibweg: Verdrahtet wird erst
   zusammen mit den Prüfungen auf der Auswahl (C2) hinter
   dem Schalter der Stufe 2 (VARIANTE-C-PLAN.md, Vorgabe aus, registriert in C6). Bis dahin
   ändert diese Datei nichts am Verhalten des Servers.

   Auswahl (nur Scherben des eigenen Betriebs, Kennung „betriebId::JJJJ-MM"):
   - Monat jeder geänderten Zelle;
   - Nachbarmonat, wenn die Zelle höchstens RAND_TAGE Tage vom Monatsrand
     liegt (Ruhezeit, Wochenhöchstzeit);
   - bei jeder Kernänderung alle Monate von heute − HORIZONT_VOR bis
     heute + HORIZONT_NACH Tage (Strukturhorizont und B-H5 der Fachprüfung;
     nicht über strukturAenderung, die Abwesenheiten nicht erfasst).
     Ausgenommen nur Felder aus KERN_OHNE_FACHWIRKUNG (heute leer:
     jedes Feld dort braucht einen Test, dass die Fachprüfung es nicht
     auswertet). Unbekanntes oder jedes andere Kernfeld = Horizont;
   - nach F22 2b die Grenzmonate des Plan- und des Standort-Stichtags
     (immer; eine nicht vorhandene Scherbe liest bestandLesenAuswahlStreng
     ohnehin nicht).

   Rückfall auf Stufe 1 (heutiger Weg), fail-closed: ungültiger Rumpf oder
   Tag, leere Auswahl, mehr als AUSWAHL_HOECHSTENS Monate, Betrieb nicht
   eindeutig, laufende Korrektur irgendwo im Raum (raumweit wie
   bestandSchreiben), Stichtage nicht berechenbar. Die übrigen Rückfälle des
   Plans (Speicherweg-Anonymisierung, geänderter Startsaldo, Schrumpfung)
   hängen an der Rechnung der Kette und kommen mit C2/C5.
   ========================================================================== */

import { eigenerMandant } from "./rechte.mjs";
import { hatLaufendeKorrektur } from "./monatsabschluss.mjs";
import { stichtage } from "./aufbewahrung.mjs";

export const AUSWAHL_HOECHSTENS = 8;
export const RAND_TAGE = 7;
export const HORIZONT_VOR = 7;
export const HORIZONT_NACH = 127;

/** Kernfelder ohne Wirkung auf die Fachprüfung (kein Horizont). Leer, bis ein Feld mit Test nachgewiesen ist. */
export const KERN_OHNE_FACHWIRKUNG = Object.freeze([]);

const TAG = /^(\d{4})-(\d{2})-(\d{2})$/;
const SCHLUESSEL = /\|(\d{4}-\d{2}-\d{2})$/;
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const tagPlus = (t, n) => new Date(Date.parse(`${t}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

function tagGueltig(t) {
  const m = TAG.exec(String(t ?? ""));
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

/** Alle Monate („JJJJ-MM") von Tag `von` bis Tag `bis` (einschließlich). */
export function monateZwischen(von, bis) {
  const aus = [];
  let j = Number(von.slice(0, 4)), mo = Number(von.slice(5, 7));
  const ende = bis.slice(0, 7);
  for (;;) {
    const m = `${j}-${String(mo).padStart(2, "0")}`;
    if (m > ende) break;
    aus.push(m);
    mo += 1; if (mo > 12) { mo = 1; j += 1; }
  }
  return aus;
}

/**
 * Die Monate, die ein Teil-PUT lesen, prüfen und schreiben muss — ohne Grenzmonate (die hängen am Betrieb).
 * @param {any} rumpf   Teil-Rumpf, Form bereits durch teileFormFehler geprüft
 * @param {string} heute Berliner Tag „JJJJ-MM-TT"
 * @returns {{ monate: string[] } | { rueckfall: string }}
 */
export function teilwegMonate(rumpf, heute) {
  if (!objekt(rumpf) || !tagGueltig(heute)) return { rueckfall: "ungueltig" };
  const monate = new Set();
  const zellen = rumpf.zellen === undefined ? [] : rumpf.zellen;
  if (!Array.isArray(zellen)) return { rueckfall: "ungueltig" };
  for (const z of zellen) {
    const m = objekt(z) && typeof z.k === "string" ? SCHLUESSEL.exec(z.k) : null;
    if (!m || !tagGueltig(m[1])) return { rueckfall: "ungueltig" };
    const tag = m[1];
    monate.add(tag.slice(0, 7));
    /* Nachbarmonate: ein Tag im Abstand ≤ RAND_TAGE liegt in einem anderen Monat. */
    monate.add(tagPlus(tag, -RAND_TAGE).slice(0, 7));
    monate.add(tagPlus(tag, RAND_TAGE).slice(0, 7));
  }
  const kern = rumpf.kern === undefined ? {} : rumpf.kern;
  if (!objekt(kern)) return { rueckfall: "ungueltig" };
  if (Object.keys(kern).some((f) => !KERN_OHNE_FACHWIRKUNG.includes(f)))
    for (const mon of monateZwischen(tagPlus(heute, -HORIZONT_VOR), tagPlus(heute, HORIZONT_NACH))) monate.add(mon);
  if (!monate.size) return { rueckfall: "leer" };
  return { monate: [...monate].sort() };
}

/**
 * Grenzmonate nach F22 2b: Monat des Plan- und des Standort-Stichtags des Betriebs; null, wenn nicht berechenbar.
 * @param {object} betrieb
 * @param {string} heute
 */
export function grenzMonate(betrieb, heute) {
  try {
    const s = stichtage(betrieb, heute);
    const aus = [s.plan, s.standort].map((t) => String(t ?? "").slice(0, 7));
    return aus.every((m) => /^\d{4}-\d{2}$/.test(m)) ? [...new Set(aus)] : null;
  } catch {
    return null;
  }
}

/**
 * Auswahl für bestandLesenAuswahlStreng auf dem Teilweg (Variante C).
 * `grund` hält nach dem Aufruf den Rückfallgrund (für das Protokoll „teilweg-stufe1:<Grund>"), sonst null.
 * @param {{ mandantId?: string, betrieb?: any }} sitzung
 * @param {any} rumpf
 * @param {string} heute
 * @returns {((kern: object) => (string[] | null)) & { grund: string | null }}
 */
export function teilwegAuswahl(sitzung, rumpf, heute) {
  const waehle = (kern) => {
    waehle.grund = null;
    const nein = (g) => { waehle.grund = g; return null; };
    const r = teilwegMonate(rumpf, heute);
    if ("rueckfall" in r) return nein(r.rueckfall);
    if (!objekt(kern) || !Array.isArray(kern.mandanten)) return nein("kern");
    /* Raumweit wie bestandSchreiben: Mitwirkende einer laufenden Korrektur brauchen das Jahr (1.3 Nr. 6). */
    if (kern.mandanten.some(hatLaufendeKorrektur)) return nein("korrektur");
    const m = eigenerMandant(kern, sitzung || {});
    if (!objekt(m) || typeof m.id !== "string" || !m.id || m.id.includes(":")) return nein("betrieb");
    const ids = kern.mandanten.map((x) => (objekt(x) ? x.id : undefined));
    if (new Set(ids).size !== ids.length) return nein("betrieb");
    const grenze = grenzMonate(m, heute);
    if (!grenze) return nein("stichtag");
    const monate = [...new Set([...r.monate, ...grenze])].sort();
    if (monate.length > AUSWAHL_HOECHSTENS) return nein("auswahl-gross");
    return monate.map((mon) => `${m.id}::${mon}`);
  };
  waehle.grund = null;
  return waehle;
}
