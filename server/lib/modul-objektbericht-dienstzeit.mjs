/* ==========================================================================
   DIENSTZEIT DES OBJEKTBERICHTS AUS DER BESTÄTIGTEN IST-ZEIT — SERVERKERN (WP-19.3, OB-2, M-OB1)

   Der Kern liegt hier (server/lib), damit der Endpunkt GET /api/objektbericht und die
   Browser-Ausgabe (src/module/dienstzeit.js, re-exportiert) EINE Regel rechnen. Der
   Server importiert nie aus src/.

   Der Objektbericht (modul-objektbericht.mjs, O3 a) zählt als Ist nur, wer an dem Tag
   nachweislich im Dienst war. Quelle ist allein die bestätigte Ist-Erfassung
   (m.erfassung["Person|Tag"], bestaetigt === true, WP-16) — nie die Planzeit. Fehlt sie,
   ist sie unbestätigt oder ohne Beginn/Ende, ist die Dienstzeit null mit einem Grundcode;
   der Bericht zeigt dann „ungeklärt“, nie „0“ und nie den Plan.

   Rollenschutz: Ob die Ist-Zeit einer Person zugänglich ist, entscheidet istVerfuegbar
   (istdaten.mjs) auf dem Bestand in der SICHT der Rolle (m.sichtIstDaten). Die Rollen- und
   Betriebsprüfung gehört dem Aufrufer (Sitzung); dieser Kern prüft sie nicht.

   Rein: keine Ablage, keine Uhr.
   ========================================================================== */
import { istVerfuegbar } from "./istdaten.mjs";
import { aktive, personTag } from "./engine/plan.mjs";
import { fenster, bruttoAm, toMin } from "./regelwerk.mjs";
import { zweiterAbschnittLage } from "./schutzpruefung.mjs";
import { postenIdsVon } from "./modul-posten.mjs";

/** Grundcodes, wenn keine bestätigte Dienstzeit vorliegt. */
export const DIENSTZEIT_GRUND = Object.freeze({
  KEIN_ZUGRIFF: "kein-zugriff",                 // Rolle ohne Berichtszugriff oder fremder Betrieb
  TAG_UNGUELTIG: "tag-ungueltig",
  PERSON_UNBEKANNT: "person-unbekannt",         // nicht in diesem Betrieb
  IST_NICHT_VERFUEGBAR: "ist-nicht-verfuegbar", // Rollenschutz (sichtIstDaten)
  KEINE_ERFASSUNG: "keine-erfassung",
  NICHT_BESTAETIGT: "nicht-bestaetigt",
  ZEITEN_UNVOLLSTAENDIG: "zeiten-unvollstaendig",
  DIENST_UNBEKANNT: "dienst-unbekannt",
  OBJEKT_UNBEKANNT: "objekt-unbekannt",
  AUSSERHALB_DIENST: "ausserhalb-dienst",       // bestätigt, aber ohne Überschneidung mit dem Dienst
});

const TAG = /^\d{4}-\d{2}-\d{2}$/;
const UHR = /^([01]\d|2[0-3]):[0-5]\d$/;
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const idSchluessel = (id) => (typeof id === "string" ? (id.trim().length >= 1 ? id : null) : typeof id === "number" && Number.isFinite(id) ? String(id) : null);
export const echterTag = (s) => { if (typeof s !== "string" || !TAG.test(s)) return false; const t = new Date(`${s}T12:00:00Z`); return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s; };
const folgetag = (t) => new Date(Date.parse(`${t}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);

/**
 * Zwischenspeicher EINER Rechnung (Rechenaufwand begrenzen): Personenindex und je Tag die Einteilung nach Dienst. Er gilt nur für den
 * Bestand, mit dem er erzeugt wurde, und nur solange dieser unverändert bleibt (eine Anfrage).
 * @typedef {{ index: Map<string, any> | null, tage: Map<string, Map<string, any[]>>, stand: Map<string, any>, objekte: Map<any, Set<any> | null> }} Kontext
 */
/** @returns {Kontext} */
export const kontext = () => ({ index: null, tage: new Map(), stand: new Map(), objekte: new Map() });

/** Personen nach Kennung (die erste mit dieser Kennung gilt, wie bei der einfachen Suche). */
function personIndex(m, ctx) {
  if (!ctx.index) {
    ctx.index = new Map();
    for (const x of Array.isArray(m && m.personen) ? m.personen : []) {
      if (!istObjekt(x)) continue;
      const pid = idSchluessel(x.id);
      if (pid !== null && !ctx.index.has(pid)) ctx.index.set(pid, x);
    }
  }
  return ctx.index;
}

/** Posten-Kennungen eines Objekts (null, wenn das Objekt im Betrieb unbekannt ist). */
function objektPostenIds(m, objektId, ctx) {
  if (idSchluessel(objektId) === null) return null;
  if (ctx.objekte.has(objektId)) return ctx.objekte.get(objektId);
  const o = (Array.isArray(m.objekte) ? m.objekte : []).find((x) => istObjekt(x) && x.id === objektId);
  const ids = o ? new Set((Array.isArray(o.posten) ? o.posten : []).filter((p) => istObjekt(p) && idSchluessel(p.id) !== null).map((p) => p.id)) : null;
  ctx.objekte.set(objektId, ids);
  return ids;
}

/** Zeitabschnitte eines Dienstes oder einer Ist-Zeit auf der Minutenachse; bei gültigem zweiterAbschnitt ohne die Lücke. */
function abschnitteAm(datum, d) {
  const [von, bis] = fenster(datum, d);
  const z = zweiterAbschnittLage(d);
  if (!z) return [[von, bis]];
  const basis = von - toMin(d.start);
  return [[von, bis], [basis + z.von, basis + z.bis]];
}

/** Die für einen Dienst eingeteilten Personen eines Tages (Plan mit Abweichung, ohne Abwesende), optional auf die Posten eines Objekts begrenzt. */
function einteilungAm(m, datum, ctx, dienstId, postenIds = null) {
  let t = ctx.tage.get(datum);
  if (!t) {
    t = new Map();
    for (const p of aktive(m, datum)) {
      const d = personTag(m, p, datum).dienstId;
      if (d === null || d === undefined) continue;
      const l = t.get(d);
      if (l) l.push(p); else t.set(d, [p]);
    }
    ctx.tage.set(datum, t);
  }
  const alle = t.get(dienstId) || [];
  if (!postenIds) return alle;
  if (!postenIds.size || !istObjekt(m.postenPlan)) return [];
  const plan = m.postenPlan;
  return alle.filter((p) => postenIdsVon(plan[`${p.id}|${datum}`]).some((id) => postenIds.has(id)));
}

/**
 * Die bestätigte Dienstzeit einer Person an einem Tag (Tag = Beginn des Dienstes).
 * Ein Ende vor oder gleich dem Beginn liegt am Folgetag (Nachtdienst, wie regelwerk.fenster).
 * @param {any} m Betrieb in der Sicht der Rolle (mit sichtIstDaten vom Server)
 * @param {any} personId
 * @param {string} datum JJJJ-MM-TT
 * @param {Kontext} [ctx] Zwischenspeicher einer Rechnung (kontext()); ohne ihn wird die Person je Aufruf gesucht
 * @returns {{ dienstzeit: { beginn: string, ende: string, von: string, bis: string, endeTag: string, anwesenheitStd: number, zweiterAbschnitt?: { start: string, ende: string } }, grund: null }
 *   | { dienstzeit: null, grund: string }}
 */
export function bestaetigteDienstzeit(m, personId, datum, ctx) {
  const nein = (grund) => ({ dienstzeit: null, grund });
  if (!istObjekt(m)) return nein(DIENSTZEIT_GRUND.KEIN_ZUGRIFF);
  if (!echterTag(datum)) return nein(DIENSTZEIT_GRUND.TAG_UNGUELTIG);
  const pid = idSchluessel(personId);
  if (pid === null) return nein(DIENSTZEIT_GRUND.PERSON_UNBEKANNT);
  const p = ctx ? personIndex(m, ctx).get(pid) : (Array.isArray(m.personen) ? m.personen : [])
    .find((x) => istObjekt(x) && idSchluessel(x.id) === pid);
  if (!p) return nein(DIENSTZEIT_GRUND.PERSON_UNBEKANNT);
  if (!istVerfuegbar(m, p, datum)) return nein(DIENSTZEIT_GRUND.IST_NICHT_VERFUEGBAR);
  const ek = `${p.id}|${datum}`;
  const e = istObjekt(m.erfassung) && hat(m.erfassung, ek) ? m.erfassung[ek] : null;
  if (!istObjekt(e)) return nein(DIENSTZEIT_GRUND.KEINE_ERFASSUNG);
  if (e.bestaetigt !== true) return nein(DIENSTZEIT_GRUND.NICHT_BESTAETIGT);
  /* Kein Rückfall auf die Dienstart (anders als istZeitFuer): ohne erfassten Beginn und Ende keine Dienstzeit. */
  if (typeof e.start !== "string" || typeof e.ende !== "string" || !UHR.test(e.start) || !UHR.test(e.ende)) return nein(DIENSTZEIT_GRUND.ZEITEN_UNVOLLSTAENDIG);
  const z = zweiterAbschnittLage({ start: e.start, ende: e.ende, zweiterAbschnitt: e.zweiterAbschnitt });
  if (!z) {
    const endeTag = e.ende <= e.start ? folgetag(datum) : datum;
    return { dienstzeit: { beginn: `${datum}T${e.start}`, ende: `${endeTag}T${e.ende}`, von: e.start, bis: e.ende, endeTag,
      anwesenheitStd: Math.round(bruttoAm(datum, { start: e.start, ende: e.ende }) * 100) / 100 }, grund: null };
  }
  const z2 = { start: e.zweiterAbschnitt.start, ende: e.zweiterAbschnitt.ende };
  const endeTag = z.bis >= 1440 ? folgetag(datum) : datum;
  const zStartTag = z.von >= 1440 ? folgetag(datum) : datum;
  const anwesenheitStd = Math.round((bruttoAm(datum, { start: e.start, ende: e.ende }) + bruttoAm(zStartTag, z2)) * 100) / 100;
  return { dienstzeit: { beginn: `${datum}T${e.start}`, ende: `${endeTag}T${z2.ende}`, von: e.start, bis: z2.ende, endeTag,
    anwesenheitStd, zweiterAbschnitt: z2 }, grund: null };
}

/**
 * Wer war in diesem Dienst an diesem Tag nachweislich im Dienst? (ohne Rollen- und Betriebsprüfung — die macht der Aufrufer)
 * Alle für den Dienst (bzw. bei objektId für Posten dieses Objekts laut postenPlan) eingeteilten Personen brauchen eine
 * bestätigte Dienstzeit, die sich mit einem Abschnitt des Dienstes überschneidet — sonst „ungeklärt“ (personen null) mit dem
 * ersten Grund. Keine Abwesenheitsangabe im Ergebnis.
 * @param {any} m Betrieb in der Sicht der Rolle
 * @param {string} datum
 * @param {string} dienstId
 * @param {Kontext} [ctx] Zwischenspeicher einer Rechnung (kontext()); gleiche Antwort mit und ohne
 * @param {any} [objektId] optionale Objektkennung: prüft nur Personen, die laut postenPlan einem Posten dieses Objekts zugeteilt sind
 * @returns {{ personen: string[], grund: null } | { personen: null, grund: string }}
 */
export function dienstzeitImBetrieb(m, datum, dienstId, ctx = kontext(), objektId = undefined) {
  const nein = (grund) => ({ personen: null, grund });
  if (!istObjekt(m)) return nein(DIENSTZEIT_GRUND.KEIN_ZUGRIFF);
  if (!echterTag(datum)) return nein(DIENSTZEIT_GRUND.TAG_UNGUELTIG);
  if (idSchluessel(dienstId) === null) return nein(DIENSTZEIT_GRUND.DIENST_UNBEKANNT);
  const da = (Array.isArray(m.dienstarten) ? m.dienstarten : []).find((d) => istObjekt(d) && d.id === dienstId);
  if (!da || typeof da.start !== "string" || typeof da.ende !== "string" || !UHR.test(da.start) || !UHR.test(da.ende)) return nein(DIENSTZEIT_GRUND.DIENST_UNBEKANNT);
  let postenIds = null;
  if (objektId !== undefined && objektId !== null) {
    postenIds = objektPostenIds(m, objektId, ctx);
    if (!postenIds) return nein(DIENSTZEIT_GRUND.OBJEKT_UNBEKANNT);
  }
  /* Eingeteilt wie in besetzung (engine/plan.mjs): Plan mit Abweichung, ohne Abwesende — nur die Einteilung, keine Zeit. */
  const eingeteilt = einteilungAm(m, datum, ctx, dienstId, postenIds);
  const dienstAbschnitte = abschnitteAm(datum, da);
  const aus = [];
  for (const p of eingeteilt) {
    const r = bestaetigteDienstzeit(m, p.id, datum, ctx);
    if (!r.dienstzeit) return nein(r.grund);
    const e = m.erfassung[`${p.id}|${datum}`];
    const istAbschnitte = abschnitteAm(datum, r.dienstzeit.zweiterAbschnitt
      ? { start: e.start, ende: e.ende, zweiterAbschnitt: r.dienstzeit.zweiterAbschnitt }
      : { start: r.dienstzeit.von, ende: r.dienstzeit.bis });
    if (!dienstAbschnitte.some(([dVon, dBis]) => istAbschnitte.some(([iVon, iBis]) => iVon < dBis && dVon < iBis)))
      return nein(DIENSTZEIT_GRUND.AUSSERHALB_DIENST);
    aus.push(String(p.id));
  }
  return { personen: aus.sort(), grund: null };
}

/**
 * Die Quelle `dienstzeit(datum, dienstId, objektId?)` für objektberichtDaten, gebunden an einen Betrieb in der Sicht der Rolle.
 * @param {any} m @param {any} [objektId] @returns {(datum: string, dienstId: string, aufrufObjektId?: any) => string[] | null}
 */
export function dienstzeitQuelle(m, objektId = undefined) {
  const ctx = kontext();
  return (datum, dienstId, aufrufObjektId = objektId) => {
    const oid = aufrufObjektId === undefined || aufrufObjektId === null ? undefined : aufrufObjektId;
    const schluessel = oid === undefined ? `${datum}\0${dienstId}` : `${datum}\0${dienstId}\0${oid}`;
    let r = ctx.stand.get(schluessel);
    if (r === undefined) { r = dienstzeitImBetrieb(m, datum, dienstId, ctx, oid).personen; ctx.stand.set(schluessel, r); }
    return r === null ? null : r.slice();
  };
}
