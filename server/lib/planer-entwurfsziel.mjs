/* ==========================================================================
   INTELLIGENCE IM ENTWURFSMODELL (P18-12, WP-23 Option C; docs/acc45/P18-SCHNITT.md)

   Planvorschlag (planer-aktion.mjs) und Verbessern (planer-verbessern-aktion.mjs) schreiben in einem Monat mit Version
   (veroeffentlichung[ym].version ≥ 1) im aktivierten Betrieb NIE in `abweichungen`, sondern in den Entwurf:
   - Gerechnet und geprüft wird auf der Sicht „veröffentlicht ⊕ Entwurf“ (entwurfUeberlagert, verfallene Zellen vorher entfernt).
   - Der Patch des Kerns (Schlüssel → Wert, null = Abweichung entfernen) wird in Entwurfszellen übersetzt. `basis` ist der
     veröffentlichte, aufgelöste Wert; `herkunft` setzt allein der Server (Planvorschlag `centric-vorschlag`, Verbessern
     `centric-verbessern`), `am` die Serveruhr, `von` die Personenkennung der Sitzung. Der Rumpf trägt keines dieser Felder
     (unbekannte Felder: 400 `anfrage-ungueltig`).
   - Ist der Wert wieder der veröffentlichte, fällt die Zelle weg; der Kopf entwuerfe[ym] wird nachgeführt (Status `offen`,
     Basisversion, Hash), ohne Zelle entfällt er.
   - Rückgängig-Datensätze tragen `ziel: "entwurf"` und die Version. Nach einer Veröffentlichung (andere Version) oder ohne
     Modell: `monat-veroeffentlicht` (Hinweis `entwurfsweg`) — nie ein Schreiben in den veröffentlichten Stand. Ein
     Datensatz ohne Ziel (`bestand`) in einem Monat, der inzwischen eine Version hat: ebenso.
   - Nur Tage nach heute (Entwurfszellen bis heute verfallen): sonst `vergangen`.
   - Tageszuordnung der Springerdienste (`einsatzbereiche` des Patches): als `einheit` an der Zelle; `einsatzbereiche` des Betriebs bleibt bis zur
     Veröffentlichung unverändert (entwurfsmodell.mjs entwurfUeberlagert zeigt sie dem Planer, die Veröffentlichung des Entwurfs schreibt sie mit).
   - Änderungseinträge (`aenderungen`) entfallen im Entwurf: sichtbar wird erst die Veröffentlichung. Modulprotokoll und
     Rückgängig-Datensatz bleiben.
   Ohne ENTWURFSMODELL_AN === true oder ohne Marke im Betrieb gilt der bisherige Weg samt Sichtbarkeitssperre unverändert.
   Rein, ohne Uhr; wirft nie.
   ========================================================================== */
import { ENTWURFSMODELL_AN, betriebMarkiert, aufgeloesterMonat, entwurfZellenHash, entwurfUeberlagert, pruefeEntwurfsmodell } from "./entwurfsmodell.mjs";

/** Herkunft je Weg (nur der Server setzt sie). */
export const KI_HERKUNFT = Object.freeze({ vorschlag: "centric-vorschlag", verbessern: "centric-verbessern" });
/** Ziel eines Rückgängig-Datensatzes im Entwurf. */
export const ZIEL_ENTWURF = "entwurf";

/** Nur für Prüfungen: Schalter des Entwurfsmodells. Wirkt ausschließlich unter vitest; im Betrieb gilt allein die Konstante. */
export const _pruefhaken = Object.seal({ an: null });
const schalter = () => (typeof process !== "undefined" && process.env && process.env.VITEST && _pruefhaken.an !== null ? _pruefhaken.an : ENTWURFSMODELL_AN);

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
const tagDes = (k) => String(k).slice(String(k).lastIndexOf("|") + 1);

/**
 * Schreibt Intelligence in diesem Monat in den Entwurf? { version } oder null (bisheriger Weg).
 * @param {any} m Betrieb (Rohstand) @param {string} ym
 */
export function entwurfsziel(m, ym) {
  if (schalter() !== true || !betriebMarkiert(m) || typeof ym !== "string" || !MONAT.test(ym)) return null;
  const v = istObjekt(m.veroeffentlichung) && istObjekt(m.veroeffentlichung[ym]) ? m.veroeffentlichung[ym] : null;
  return v && Number.isInteger(v.version) && v.version >= 1 ? { version: v.version } : null;
}

/** Hash des Entwurfs eines Monats (Kopf entwuerfe[ym].entwurf) oder null. @param {any} m @param {string} ym */
export function entwurfHashVon(m, ym) {
  const k = istObjekt(m) && istObjekt(m.entwuerfe) && istObjekt(m.entwuerfe[ym]) ? m.entwuerfe[ym] : null;
  return k && typeof k.entwurf === "string" ? k.entwurf : null;
}

/**
 * Der Rohstand ohne verfallene Zellen (Grundlage zum Schreiben) und die Sicht „veröffentlicht ⊕ Entwurf“ (Grundlage zum Rechnen).
 * @param {any} m @param {string} ym @param {string} heute
 * @returns {{ roh: any, sicht: any }}
 */
export function entwurfGrundlage(m, ym, heute) {
  /* Verfall wie beim Entwurfsweg, aber nur für diesen Monat (andere Monate bleiben, wie sie sind): Zellen bis heute entfallen. */
  const alle = istObjekt(m) && istObjekt(m.entwurfAbweichungen) ? m.entwurfAbweichungen : {};
  const verfallen = Object.keys(alle).filter((k) => tagDes(k).startsWith(`${ym}-`) && tagDes(k) <= heute);
  let roh = m;
  if (verfallen.length) {
    const zellen = { ...alle };
    for (const k of verfallen) delete zellen[k];
    roh = { ...m, entwurfAbweichungen: zellen };
    const entwuerfe = { ...(istObjekt(m.entwuerfe) ? m.entwuerfe : {}) };
    if (istObjekt(entwuerfe[ym])) {
      if (Object.keys(zellen).some((k) => tagDes(k).startsWith(`${ym}-`))) entwuerfe[ym] = { ...entwuerfe[ym], entwurf: entwurfZellenHash(roh, ym) };
      else delete entwuerfe[ym];
    }
    roh = { ...roh, entwuerfe };
  }
  /* Gerechnet wird der Entwurf: für den Planer ist der Monat nicht freigegeben (er plant den nächsten Stand, nicht den veröffentlichten). */
  const sicht = entwurfUeberlagert(roh, ym);
  if (istObjekt(sicht.freigaben) && Object.prototype.hasOwnProperty.call(sicht.freigaben, ym)) {
    const freigaben = { ...sicht.freigaben };
    delete freigaben[ym];
    sicht.freigaben = freigaben;
  }
  return { roh, sicht };
}

/**
 * Den Patch des Kerns als Entwurfszellen schreiben. { ok: true, mandant } oder { ok: false, grund }.
 * @param {any} roh Rohstand ohne verfallene Zellen (entwurfGrundlage) @param {string} ym @param {{ abweichungen: Record<string, any>, einsatzbereiche?: Record<string, any> }} patch
 * @param {{ herkunft: string, am: string, von: string, version: number, heute: string, zurueck?: any }} o
 * @returns {any}
 */
export function patchInEntwurf(roh, ym, patch, { herkunft, am, von, version, heute, zurueck = null }) {
  try {
    if (!(/** @type {string[]} */ (Object.values(KI_HERKUNFT))).includes(herkunft)) return { ok: false, grund: "anwendung-fehlgeschlagen" };
    if (!istObjekt(roh) || !istObjekt(patch) || !istObjekt(patch.abweichungen)) return { ok: false, grund: "anwendung-fehlgeschlagen" };
    /* Tageszuordnung der Springerdienste (`einsatzbereiche` des Patches, planer-uebernahme.mjs): im Entwurf als `einheit` an der Zelle desselben
       Schlüssels — sie gilt erst mit der Veröffentlichung. Nur zu Schlüsseln des Patches und zu Einheiten des Betriebs; `null` (Rücknahme) heißt keine. */
    const zuordnung = patch.einsatzbereiche === undefined ? {} : patch.einsatzbereiche;
    if (!istObjekt(zuordnung)) return { ok: false, grund: "anwendung-fehlgeschlagen" };
    const einheiten = new Set((Array.isArray(roh.einheiten) ? roh.einheiten : []).filter((e) => istObjekt(e) && e.pool !== true).map((e) => String(e.id)));
    for (const [k, e] of Object.entries(zuordnung))
      if (!Object.prototype.hasOwnProperty.call(patch.abweichungen, k) || !(e === null || (typeof e === "string" && einheiten.has(e)))) return { ok: false, grund: "anwendung-fehlgeschlagen" };
    if (pruefeEntwurfsmodell(roh)) return { ok: false, grund: "entwurf-unstimmig" };
    const kopf = istObjekt(roh.entwuerfe) && istObjekt(roh.entwuerfe[ym]) ? roh.entwuerfe[ym] : null;
    if (kopf && entwurfZellenHash(roh, ym) !== kopf.entwurf) return { ok: false, grund: "entwurf-unstimmig" };
    const veroeffentlicht = aufgeloesterMonat(roh, ym);
    const abw = istObjekt(roh.abweichungen) ? roh.abweichungen : {};
    const zellen = { ...(istObjekt(roh.entwurfAbweichungen) ? roh.entwurfAbweichungen : {}) };
    /** @type {Record<string, any>} die Zellen vor dem Schreiben (null = keine) — für die Rücknahme */
    const vorher = {};
    const setzen = (k, z) => Object.defineProperty(zellen, k, { value: z, enumerable: true, writable: true, configurable: true });
    for (const [k, w] of Object.entries(patch.abweichungen)) {
      const tag = tagDes(k);
      if (!tag.startsWith(`${ym}-`)) return { ok: false, grund: "anwendung-fehlgeschlagen" };
      if (tag <= heute) return { ok: false, grund: "vergangen" };
      const basis = veroeffentlicht[k];
      if (typeof basis !== "string") return { ok: false, grund: "anwendung-fehlgeschlagen" };
      Object.defineProperty(vorher, k, { value: Object.prototype.hasOwnProperty.call(zellen, k) && istObjekt(zellen[k]) ? { ...zellen[k] } : null,
        enumerable: true, writable: true, configurable: true });
      const bisher = Object.prototype.hasOwnProperty.call(abw, k) && typeof abw[k] === "string" ? abw[k] : null;
      /* Rücknahme: die frühere Zelle (etwa eine menschliche) kommt unverändert zurück, wenn sie genau diesen Wert trug. */
      const frueher = istObjekt(zurueck) && Object.prototype.hasOwnProperty.call(zurueck, k) && istObjekt(zurueck[k]) ? zurueck[k] : null;
      if (w === bisher) delete zellen[k];
      else if (frueher && frueher.wert === w && frueher.basis === basis) setzen(k, { ...frueher });
      else setzen(k, { wert: w, basis, herkunft, am, von, ...(typeof zuordnung[k] === "string" && typeof w === "string" && w !== "-" ? { einheit: zuordnung[k] } : {}) });
    }
    let mandant = { ...roh, entwurfAbweichungen: zellen };
    const entwuerfe = { ...(istObjekt(roh.entwuerfe) ? roh.entwuerfe : {}) };
    if (Object.keys(zellen).some((k) => tagDes(k).startsWith(`${ym}-`)))
      entwuerfe[ym] = { status: "offen", basisVersion: version, entwurf: entwurfZellenHash(mandant, ym), geaendertAm: am, zurPruefung: null };
    else delete entwuerfe[ym];
    mandant = { ...mandant, entwuerfe };
    if (pruefeEntwurfsmodell(mandant)) return { ok: false, grund: "entwurf-unstimmig" };
    return { ok: true, mandant, vorher };
  } catch {
    return { ok: false, grund: "anwendung-fehlgeschlagen" };
  }
}

/**
 * Vorbereitung eines Schreibens in den Entwurf: nur Tage nach heute, eine aktive Person des Betriebs als Urheber.
 * { roh, sicht, von } oder { grund }.
 * @param {any} m Rohstand @param {string} ym @param {string[]} tage @param {string} heute @param {any} person Personenkennung der Sitzung
 * @returns {any}
 */
export function entwurfVorbereiten(m, ym, tage, heute, person) {
  if (!Array.isArray(tage) || tage.some((d) => typeof d !== "string" || d <= heute)) return { grund: "vergangen" };
  const p = typeof person === "string" && istObjekt(m) && Array.isArray(m.personen)
    ? m.personen.find((x) => istObjekt(x) && x.id === person && x.anonym !== true && !(typeof x.austritt === "string" && x.austritt.slice(0, 10) < heute)) : null;
  if (!p) return { grund: "benutzerkennung-fehlt" };
  return { ...entwurfGrundlage(m, ym, heute), von: p.id };
}

/**
 * Darf ein Rückgängig-Datensatz noch wirken? null = ja (mit `ziel` aus entwurfsziel bzw. bisherigem Weg); sonst die Absage-Kennung.
 * @param {any} m Rohstand @param {any} satz
 * @returns {any} { ziel } (null = bisheriger Weg) oder { grund }
 */
export function rueckgaengigZiel(m, satz) {
  const z = entwurfsziel(m, satz && satz.ym);
  if (satz && satz.ziel === ZIEL_ENTWURF) return z && z.version === satz.version ? { ziel: z } : { grund: "monat-veroeffentlicht" };
  return z ? { grund: "monat-veroeffentlicht" } : { ziel: null };
}
