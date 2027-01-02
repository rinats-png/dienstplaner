/* ==========================================================================
   VARIANTE C, Schritt C1: Auswahl der Monatsscherben für den Teil-PUT

   Plan: docs/acc45/VARIANTE-C-PLAN.md, Abschnitt 2 (Auswahlregel) und 1.3.
   Reine Funktionen (dazu nur der Zähler der Rückfälle). Aufgerufen vom
   Teilweg in daten.mjs, nur mit CENTRIC_TEILPUT_INKREMENTELL (Vorgabe aus,
   schalter.mjs). Schalter aus: ohne Aufrufer.

   Auswahl (nur Scherben des eigenen Betriebs, Kennung „betriebId::JJJJ-MM"):
   - Monat jeder geänderten Zelle;
   - jeder Monat im Umfeld von RAND_TAGE Tagen um die Zelle (C2: das weiteste
     Fenster der Fachprüfung je Einteilung, § 5 Abs. 2 ArbZG in
     ruhezeit-ausnahme.mjs mit 64 Tagen und dem Vortag der Ruhe; der Plan
     nannte 7 Tage für Ruhezeit und Woche, das reicht dafür nicht);
   - bei jeder Kernänderung alle Monate von heute − HORIZONT_VOR bis
     heute + HORIZONT_NACH Tage (Strukturhorizont und B-H5 der Fachprüfung;
     nicht über strukturAenderung, die Abwesenheiten nicht erfasst).
     Ausgenommen nur Felder aus KERN_OHNE_FACHWIRKUNG (heute leer:
     jedes Feld dort braucht einen Test, dass die Fachprüfung es nicht
     auswertet). Unbekanntes oder jedes andere Kernfeld = Horizont;
   - nach F22 2b die Grenzmonate des Plan- und des Standort-Stichtags
     (immer; eine nicht vorhandene Scherbe liest bestandLesenAuswahlStreng
     ohnehin nicht).

   C2 (Aufruf in daten.mjs hinter CENTRIC_TEILPUT_INKREMENTELL): Gleichwertig
   nachgewiesen ist bisher nur die Änderung von Zellen. Eine Kernänderung geht
   auf Stufe 1 (c2Rueckfall, Grund „kern"): die Fachprüfung liest dann über den
   Horizont hinaus (Löschen einer Dienstart: alle vergangenen Einteilungen;
   geänderte Schutzangaben und § 34a: Tage hinter dem Horizont; Startsaldo und
   Kontoregeln: frühere Konto-Monate).

   Rückfall auf Stufe 1 (heutiger Weg), fail-closed: ungültiger Rumpf oder
   Tag, leere Auswahl, mehr als AUSWAHL_HOECHSTENS Monate, Betrieb nicht
   eindeutig, laufende Korrektur irgendwo im Raum (raumweit wie
   bestandSchreiben), Stichtage nicht berechenbar, aktive Anheftung in einem
   Monat außerhalb der Auswahl (Durchsicht C6). Die übrigen Rückfälle des
   Plans (Speicherweg-Anonymisierung, geänderter Startsaldo, Schrumpfung)
   hängen an der Rechnung der Kette und kommen mit C2/C5.
   ========================================================================== */

import { eigenerMandant } from "./rechte.mjs";
import { ANGEHEFTET_FELD, anheftungSchluesselOk } from "./engine/anheften.mjs";
import { hatLaufendeKorrektur } from "./monatsabschluss.mjs";
import { stichtage } from "./aufbewahrung.mjs";
import { zerlegenSchritte } from "./scherben.mjs";
import { inHaeppchen } from "./nachgeben.mjs";

export const AUSWAHL_HOECHSTENS = 8;
export const RAND_TAGE = 65;
export const HORIZONT_VOR = 7;
export const HORIZONT_NACH = 127;

/** Kernfelder ohne Wirkung auf die Fachprüfung (kein Horizont). Leer, bis ein Feld mit Test nachgewiesen ist. */
export const KERN_OHNE_FACHWIRKUNG = Object.freeze([]);

/** Listenfelder, deren Änderung je Eintrag (CENTRIC_ANTRAG_SEGMENTWEISE) die Fachprüfung nicht auswertet: kein Horizont. Die Fachprüfung
 *  liest Zellen (Einteilungen, Abweichungen, Erfassung) und die Struktur des Kerns; ein Antrag allein ändert nichts davon (Genehmigen
 *  trägt die Abwesenheit als eigenes Kernfeld mit und bleibt auf dem heutigen Weg). Nachweis: pruefungen/antrag-segmentweise.test.js
 *  (gespeicherter Stand byte-gleich zu Stufe 1). */
export const EINTRAG_OHNE_FACHWIRKUNG = Object.freeze(["anfragen"]);
/** T-04: Listenfelder, die der Teil-PUT nur anhängt (teilweg.mjs ANHANG_FELDER) und die die Fachprüfung nicht auswertet. */
export const ANHANG_OHNE_FACHWIRKUNG = Object.freeze(["protokoll"]);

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
    /* Umfeld: jeder Monat, in dem ein Tag im Abstand ≤ RAND_TAGE liegt (auch die Monate dazwischen). */
    for (const mon of monateZwischen(tagPlus(tag, -RAND_TAGE), tagPlus(tag, RAND_TAGE))) monate.add(mon);
  }
  const kern = rumpf.kern === undefined ? {} : rumpf.kern;
  if (!objekt(kern)) return { rueckfall: "ungueltig" };
  const eintraege = rumpf.eintraege === undefined ? {} : rumpf.eintraege;
  if (!objekt(eintraege)) return { rueckfall: "ungueltig" };
  /* Nur Anträge geändert (keine Zelle, kein Kernfeld): nur die Grenzmonate (waehle) werden gelesen. */
  const anhaenge = rumpf.anhaengen === undefined ? {} : rumpf.anhaengen;
  if (!objekt(anhaenge)) return { rueckfall: "ungueltig" };
  const nurEintraege = !zellen.length && !Object.keys(kern).length && (Object.keys(eintraege).length > 0 || Object.keys(anhaenge).length > 0);
  if (Object.keys(kern).some((f) => !KERN_OHNE_FACHWIRKUNG.includes(f)))
    for (const mon of monateZwischen(tagPlus(heute, -HORIZONT_VOR), tagPlus(heute, HORIZONT_NACH))) monate.add(mon);
  if (!monate.size && !nurEintraege) return { rueckfall: "leer" };
  return { monate: [...monate].sort() };
}

/**
 * C2: Rückfall vor dem Lesen, der nicht an der Auswahl hängt. null = Variante C möglich.
 * @param {any} rumpf
 * @returns {string | null}
 */
export function c2Rueckfall(rumpf) {
  if (!objekt(rumpf)) return "ungueltig";
  if (rumpf.kern !== undefined && (!objekt(rumpf.kern) || Object.keys(rumpf.kern).length)) return "kern";
  if (rumpf.eintraege !== undefined
    && (!objekt(rumpf.eintraege) || Object.keys(rumpf.eintraege).some((f) => !EINTRAG_OHNE_FACHWIRKUNG.includes(f)))) return "eintrag";
  /* T-04: angehängte Protokolleinträge liegen im Kern und werten die Fachprüfung nicht aus (kein Horizont). */
  if (rumpf.anhaengen !== undefined
    && (!objekt(rumpf.anhaengen) || Object.keys(rumpf.anhaengen).some((f) => !ANHANG_OHNE_FACHWIRKUNG.includes(f)))) return "anhang";
  return null;
}

/**
 * C2: Teile für den Segmentschreiber aus dem Ergebnis der Kette — der ganze Kern und JEDE Scherbe der Auswahl (leer, wenn
 * sie nach der Kette keine Einträge mehr hat; der Segmentschreiber entfernt sie dann). null, wenn die Kette Monatsdaten
 * außerhalb der Auswahl trägt (dann gilt Stufe 1; nie wird eine nicht gelesene Scherbe geschrieben oder gelöscht).
 * @param {any} zuSchreiben @param {string[]} wahl Kennungen „betriebId::JJJJ-MM"
 */
export async function teilwegTeile(zuSchreiben, wahl) {
  const z = await inHaeppchen(zerlegenSchritte(zuSchreiben));
  const erlaubt = new Set(wahl);
  if ([...z.scherben.keys()].some((id) => !erlaubt.has(id))) return null;
  return { kern: z.kern, scherben: wahl.map((id) => z.scherben.get(id) || (() => {
    const [mandantId, monat] = id.split("::");
    return { mandantId, monat, felder: {} };
  })()) };
}

/* Rückfälle auf Stufe 1 je Grund, seit dem Start des Prozesses (Messplan: Anteil der Rückfälle). Bewusst nicht im
   Betriebsprotokoll: Mit Rückfall ist jede Nebenspur gleich dem heutigen Weg (I1, I9). */
const RUECKFAELLE = new Map();
/** @param {string} grund */
export function rueckfallZaehlen(grund) { RUECKFAELLE.set(grund, (RUECKFAELLE.get(grund) || 0) + 1); }
export const rueckfaelle = () => Object.fromEntries(RUECKFAELLE);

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

/** Trägt der Betrieb eine nicht aufgehobene Anheftung (Schlüssel „Person|JJJJ-MM-TT") außerhalb der Monate? */
function anheftungAusserhalb(betrieb, monate) {
  const karte = betrieb[ANGEHEFTET_FELD];
  if (!objekt(karte)) return false;
  const gelesen = new Set(monate);
  return Object.entries(karte).some(([k, e]) => anheftungSchluesselOk(k) && objekt(e)
    && !Object.prototype.hasOwnProperty.call(e, "aufgehobenAm") && !gelesen.has(k.slice(-10, -3)));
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
    /* anheftenZusammen liest je aktiver Anheftung die Einteilung: Fehlt ihr Monat, gälte sie als verwaist und würde aufgehoben. */
    if (anheftungAusserhalb(m, monate)) return nein("anheftung");
    return monate.map((mon) => `${m.id}::${mon}`);
  };
  waehle.grund = null;
  return waehle;
}
