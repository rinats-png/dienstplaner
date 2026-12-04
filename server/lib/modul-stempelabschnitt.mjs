/* ==========================================================================
   MODUL GETEILTERDIENST — Stempeln je Abschnitt (W56, D-2 / E6-8)

   Ein Stempeleintrag (Schlüssel „Person|Tag“, vom Aufrufer übergeben) trägt ein Paar Beginn/
   Ende. Beim geteilten Dienst (Dienstart mit `zweiterAbschnitt`) nimmt der
   Server nach dem ersten Paar ein zweites an — am selben Eintrag unter
   `abschnitt2` { start, startAm, ende, endeAm, endeDatum, ort…, ereignis…,
   offline…, markierungen }. Das Ende des zweiten Paars schreibt
   `zweiterAbschnitt` { start, ende } an die Ist-Zeit (m.erfassung); die
   Stundenrechnung (dauer/dauerAm) zählt dann beide Abschnitte, die Lücke nicht.

   Dunkel: ein zweiter BEGINN nur, wenn das Modul wirkt (modulAktiv) und an dem
   Tag ein gültiger geteilter Dienst geplant ist. Ein schon begonnenes zweites
   Paar bleibt beendbar — auch nach dem Abschalten, wie jeder offene Beginn.
   Rein: keine Ablage, keine Uhr.
   ========================================================================== */
import { modulAktiv } from "./branchenmodule.mjs";
import { istGeteilt, geteilteZeiten } from "./modul-geteilterdienst.mjs";
import { dienstAm } from "./fachpruefung.mjs";
import { zweiterAbschnittLage } from "./schutzpruefung.mjs";
import { offenerBeginn, langerDienstGrenze, geplanterDienst } from "./zeiterfassung.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Kennung am Anfang von erfassung.grund für ein zweites Paar, das nicht automatisch bestätigt wird. */
export const GETEILT_PRUEFEN = "GETEILT_PRUEFEN";
/** Kennzeichen eines ersten Paars, nach dem kein zweites beginnt (unvollständig oder ungeklärt). */
const ERSTES_PAAR_UNKLAR = ["START_FEHLT", "START_VERALTET", "KONFLIKT", "DAUER_NULL"];
/** Kennzeichen am zweiten Paar, die die Ist-Zeit zur Prüfung stellen. */
const ZWEITES_PAAR_PRUEFEN = ["START_VERALTET", "GERAETEZEIT_ABWEICHEND", "OFFLINE_ALT", "DAUER_NULL"];

/** Die geplante geteilte Dienstart der Person an dem Tag — nur, wenn das Modul wirkt; sonst null. */
export function geteilterPlanDienst(m, person, datum) {
  if (!m || !person || !modulAktiv(m, "geteilterdienst")) return null;
  const id = dienstAm(m, person, datum);
  const da = id ? (m.dienstarten || []).find((x) => x && String(x.id) === String(id)) : null;
  return da && istGeteilt(da) && geteilteZeiten(da) ? da : null;
}

/* Der offene Beginn eines Eintrags steht in zeiterfassung.mjs (offenerBeginn): Die Ist-Rechnung kennt ihn, ohne die
   Modulregistry zu laden. */
export { offenerBeginn };

/**
 * Grenze (Minuten) für beide Stempelpaare zusammen, ab der die Ist-Zeit ein Prüffall ist (LANGER_DIENST, Review W56
 * Nr. 1): wie beim ersten Paar geplante Dauer + 2 h (langerDienstGrenze), beim geteilten Plandienst samt zweitem
 * Abschnitt; ohne Plan 12 h. Unabhängig vom Modulschalter — ein schon begonnenes zweites Paar bleibt beendbar.
 */
export function zweitesPaarGrenze(m, person, datum) {
  const id = geplanterDienst(m, person, datum);
  const da = id ? ((m && m.dienstarten) || []).find((x) => x && String(x.id) === String(id)) : null;
  const z = da ? zweiterAbschnittLage(da) : null;
  return langerDienstGrenze(m, person, datum) + (z ? z.bis - z.von : 0);
}

/**
 * Gehört dieser Stempel zum zweiten Paar? "start" | "ende" | null.
 * @param {any} m  Betrieb
 * @param {any} person
 * @param {string} datum  Tag des Eintrags
 * @param {any} alt  bisheriger Eintrag
 * @param {"start"|"ende"} art
 */
export function zweitesPaar(m, person, datum, alt, art) {
  if (!istObjekt(alt)) return null;
  const a2 = istObjekt(alt.abschnitt2) ? alt.abschnitt2 : null;
  if (art === "ende") return alt.ende && a2 && a2.start && !a2.ende ? "ende" : null;
  if (art !== "start" || a2 || !alt.start || !alt.ende || alt.endeDatum) return null;
  const mk = Array.isArray(alt.markierungen) ? alt.markierungen : [];
  if (ERSTES_PAAR_UNKLAR.some((x) => mk.includes(x))) return null;
  return geteilterPlanDienst(m, person, datum) ? "start" : null;
}

/**
 * Die Ist-Zeit nach dem Ende des zweiten Paars, oder null (nichts ändern): ohne Ist-Zeit des ersten Paars oder
 * nach einer Korrektur der Leitung bleibt sie, wie sie ist — die Leitung trägt dann über die Korrektur ein.
 * Gültig und ohne Prüfkennzeichen: wie das erste Paar (bestätigt bleibt bestätigt). Sonst zur Prüfung
 * (`pruefen`: zusätzlicher Prüfanlass des Aufrufers, etwa ein spät eingegangener Offline-Stempel; `langMinuten`: beide
 * Paare zusammen über der Grenze zweitesPaarGrenze — Prüffall LANGER_DIENST wie beim ersten Paar, Review W56 Nr. 1).
 */
export function erfassungZweiterAbschnitt(erf, alt, a2, { pruefen: zusatz = false, langMinuten = null } = {}) {
  if (!istObjekt(erf) || erf.korrigiert === true) return null;
  if (istObjekt(alt) && Array.isArray(alt.korrekturen) && alt.korrekturen.length) return null;
  if (!istObjekt(a2)) return null;
  const zweiterAbschnitt = { start: a2.start, ende: a2.ende };
  const start = erf.start || (istObjekt(alt) ? alt.start : null);
  const ende = erf.ende || (istObjekt(alt) ? alt.ende : null);
  const gueltig = !!zweiterAbschnittLage({ start, ende, zweiterAbschnitt });
  const mk = Array.isArray(a2.markierungen) ? a2.markierungen : [];
  const lang = gueltig && Number.isFinite(langMinuten);
  const pruefen = !gueltig || lang || zusatz || ZWEITES_PAAR_PRUEFEN.some((x) => mk.includes(x));
  if (!pruefen || erf.bestaetigt !== true) return { ...erf, zweiterAbschnitt };
  if (lang) return { ...erf, zweiterAbschnitt, bestaetigt: false,
    grund: `LANGER_DIENST: ${Math.round(Number(langMinuten) / 6) / 10} Stunden in beiden Abschnitten — bitte prüfen` };
  return { ...erf, zweiterAbschnitt, bestaetigt: false,
    grund: `${GETEILT_PRUEFEN}: zweites Stempelpaar ${a2.start}–${a2.ende} ${gueltig ? "mit Kennzeichen" : "passt nicht hinter das erste"} — bitte prüfen` };
}
