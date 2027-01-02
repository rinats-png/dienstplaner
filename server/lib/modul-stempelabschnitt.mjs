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
import { PRUEFSTAND } from "./pruefstand.mjs";
import { offenerBeginn, langerDienstGrenze, geplanterDienst } from "./zeiterfassung.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Kennung am Anfang von erfassung.grund für ein zweites Paar, das nicht automatisch bestätigt wird. */
export const GETEILT_PRUEFEN = "GETEILT_PRUEFEN";
/** konfliktGrund am Stempel (P1): beim Ausstempeln lag schon eine bestätigte Ist-Zeit oder ein offener Antrag vor und der
 *  Stempel wurde nicht gebucht (V09: auch nach einer Korrektur mit anderem Ende, auch beim zweiten Paar). */
export const IST_VORHANDEN = "ist_vorhanden";
/** Noch nicht geklärt, solange seit dem Konflikt keine Stempelkorrektur dazukam (`konfliktAb` = Zahl davor). Eine schon
 *  vorher korrigierte Ist-Zeit (`korrigiert`) klärt den neuen Stempel nicht. */
export const konfliktUngeklaert = (stempel) => !!stempel && stempel.konfliktGrund === IST_VORHANDEN
  && (Array.isArray(stempel.korrekturen) ? stempel.korrekturen.length : 0) <= (stempel.konfliktAb || 0);
/** Kennzeichen eines ersten Paars, nach dem kein zweites beginnt (unvollständig oder ungeklärt). */
const ERSTES_PAAR_UNKLAR = ["START_FEHLT", "START_VERALTET", "KONFLIKT", "DAUER_NULL"];
/** Kennzeichen am zweiten Paar, die die Ist-Zeit zur Prüfung stellen. */
/* GERAETEZEIT_PRUEFEN (ZEIT-D) wird nur mit CENTRIC_ZEIT_PLAUSIBILITAET gesetzt; sonst nie vorhanden. */
const ZWEITES_PAAR_PRUEFEN = ["START_VERALTET", "GERAETEZEIT_ABWEICHEND", "OFFLINE_ALT", "DAUER_NULL", "GERAETEZEIT_PRUEFEN"];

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

const UHR = /^([01]\d|2[0-3]):[0-5]\d$/;
const minuten = (u) => Number(u.slice(0, 2)) * 60 + Number(u.slice(3));

/**
 * Ein einziges Stempelpaar über die Unterbrechung des geplanten geteilten Dienstes (Betreiberentscheidung 04.12.2026
 * 11:00 Nr. 3): Beginn bis zum Ende des ersten Abschnitts, Ende ab dem Beginn des zweiten. Dann ist die Ist-Zeit ein
 * Prüffall — die Originaldaten bleiben, nichts wird gekürzt, keine Pause erfunden; die Leitung klärt über die Korrektur.
 * Nur bei wirkendem Modul (geteilterPlanDienst); sonst null. Gibt die Dienstart zurück.
 * @param {any} m @param {any} person @param {string} datum @param {string} start @param {string} ende
 * @param {string} [endeDatum]  Kalendertag des Endes, wenn nicht der Tag des Eintrags
 */
export function paarUeberLuecke(m, person, datum, start, ende, endeDatum) {
  if (!UHR.test(String(start)) || !UHR.test(String(ende))) return null;
  return paarUeberLueckeFuer(geteilterPlanDienst(m, person, datum), datum, start, ende, endeDatum);
}
/** Wie paarUeberLuecke, mit schon bekannter geteilter Plan-Dienstart (null: keine) — der Plandienst wird einmal je Eintrag bestimmt. */
function paarUeberLueckeFuer(da, datum, start, ende, endeDatum) {
  if (!da || !UHR.test(String(start)) || !UHR.test(String(ende))) return null;
  const g = geteilteZeiten(da);
  if (!g) return null;
  const s = minuten(start);
  let e = minuten(ende);
  if (endeDatum && endeDatum !== datum) e += Math.round((Date.parse(`${endeDatum}T12:00:00Z`) - Date.parse(`${datum}T12:00:00Z`)) / 60000);
  else if (e <= s) e += 1440;
  return s <= g.abschnitte[0].bis && e >= g.abschnitte[1].von ? da : null;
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
  if (!erstesPaarKlar(alt)) return null;
  const da = geteilterPlanDienst(m, person, datum);         // einmal: Plandienst und Lücke ergeben sich aus derselben Dienstart
  /* Das erste Paar lief schon über die Unterbrechung (Prüffall, Entscheidung 04.12. Nr. 3): kein zweites. */
  return da && !paarUeberLueckeFuer(da, datum, alt.start, alt.ende, alt.endeDatum) ? "start" : null;
}
/** Das erste Paar ist weder unvollständig noch ungeklärt (ERSTES_PAAR_UNKLAR). */
const erstesPaarKlar = (alt) => { const mk = Array.isArray(alt.markierungen) ? alt.markierungen : [];
  /* P1: KONFLIKT nur mit der schon vorhandenen Ist-Zeit lässt das erste Paar vollständig — das zweite wird gestempelt. */
  return !ERSTES_PAAR_UNKLAR.some((x) => mk.includes(x) && !(x === "KONFLIKT" && alt.konfliktGrund === IST_VORHANDEN)); };

/**
 * GD-B2: Für den Monatsabschluss (offenePunkte, opt.zweitesPaarFehlt): ist der Eintrag `Person|Tag` ein geplanter geteilter
 * Dienst mit gestempeltem ersten, aber ganz fehlendem zweiten Paar? Dann ein Prüffall (keine Kürzung, keine Planzeit; die
 * Leitung klärt über die Korrektur). Null, wenn das Modul im Betrieb nicht wirkt. Rein; die Registry bleibt in diesem Modul.
 * @param {any} m
 * @returns {((schluessel: string, eintrag: any) => boolean) | null}
 */
export function zweitesPaarFehltPruefer(m) {
  if (!m || !modulAktiv(m, "geteilterdienst")) return null;
  /* Früh abbrechen: ohne geteilte Dienstart im Betrieb kann kein Tag betroffen sein. Je Dienstart-Kennung die erste
     (wie geteilterPlanDienst, find). */
  const geteilt = new Map();
  for (const x of Array.isArray(m.dienstarten) ? m.dienstarten : []) {
    if (!istObjekt(x) || geteilt.has(String(x.id))) continue;
    geteilt.set(String(x.id), istGeteilt(x) && geteilteZeiten(x) ? x : null);
  }
  if (![...geteilt.values()].some(Boolean)) return null;
  let personen = null, abwesend = null;
  const sicht = new Map();            // je Person: der Betrieb mit nur ihren Abwesenheiten (dienstAm liest sie linear je Aufruf)
  const sichtVon = (id) => {
    if (!personen) {
      personen = new Map((Array.isArray(m.personen) ? m.personen : []).filter(istObjekt).map((x) => [String(x.id), x]));
      abwesend = new Map();
      for (const a of Array.isArray(m.abwesenheiten) ? m.abwesenheiten : []) {
        if (!istObjekt(a)) continue;
        const l = abwesend.get(String(a.personId)); if (l) l.push(a); else abwesend.set(String(a.personId), [a]);
      }
    }
    let v = sicht.get(id);
    if (!v && personen.has(id)) { v = { person: personen.get(id), m: { ...m, abwesenheiten: abwesend.get(id) || [] } }; sicht.set(id, v); }
    return v || null;
  };
  return (schluessel, eintrag) => {
    if (!istObjekt(eintrag) || !eintrag.start || !eintrag.ende || eintrag.abschnitt2 || eintrag.endeDatum || !erstesPaarKlar(eintrag)) return false;
    const i = String(schluessel).indexOf("|");
    if (i < 0) return false;
    const datum = String(schluessel).slice(i + 1);
    const v = sichtVon(String(schluessel).slice(0, i));
    if (!v) return false;
    const id = dienstAm(v.m, v.person, datum);                       // einmal je Eintrag
    const da = id ? geteilt.get(String(id)) : null;
    return !!da && !paarUeberLueckeFuer(da, datum, eintrag.start, eintrag.ende, eintrag.endeDatum);
  };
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
  if (istObjekt(alt) && alt.konfliktGrund === IST_VORHANDEN) return null;        // P1: bestätigte Ist-Zeit nicht ändern
  if (!istObjekt(a2)) return null;
  const zweiterAbschnitt = { start: a2.start, ende: a2.ende };
  const start = erf.start || (istObjekt(alt) ? alt.start : null);
  const ende = erf.ende || (istObjekt(alt) ? alt.ende : null);
  const gueltig = !!zweiterAbschnittLage({ start, ende, zweiterAbschnitt });
  const mk = Array.isArray(a2.markierungen) ? a2.markierungen : [];
  const lang = gueltig && Number.isFinite(langMinuten);
  const pruefen = !gueltig || lang || zusatz || ZWEITES_PAAR_PRUEFEN.some((x) => mk.includes(x));
  if (!pruefen || erf.bestaetigt !== true) return { ...erf, zweiterAbschnitt };
  if (lang) return { ...erf, zweiterAbschnitt, bestaetigt: false, pruefstand: PRUEFSTAND.ZUR_PRUEFUNG,
    grund: `LANGER_DIENST: ${Math.round(Number(langMinuten) / 6) / 10} Stunden in beiden Abschnitten — bitte prüfen` };
  return { ...erf, zweiterAbschnitt, bestaetigt: false, pruefstand: PRUEFSTAND.ZUR_PRUEFUNG,
    grund: `${GETEILT_PRUEFEN}: zweites Stempelpaar ${a2.start}–${a2.ende} ${gueltig ? "mit Kennzeichen" : "passt nicht hinter das erste"} — bitte prüfen` };
}
