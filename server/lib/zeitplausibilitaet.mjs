/* ==========================================================================
   ZEIT-D (P2-38, Rest): technische Plausibilität der Gerätezeit — Regelfunktion und Aufbereitung der Eingaben.

   Quelle: docs/acc45/ZEIT-BETRIEBSTAG-VERTRAG.md Abschnitt 7 (Regeln, Stufen, Texte). Zweck ausschließlich Datenintegrität
   (Betreiberentscheidung E5): keine Verhaltens- oder Leistungsbewertung, keine Häufigkeitsauswertung je Person, keine
   Ablehnung eines gültigen Stempels wegen der Zeit (Datenverlust ist schlimmer als ein Prüffall). Eine abweichende
   Gerätezeitzone ist nie auffällig (sie wird nicht übertragen). Keine Koordinaten, keine Geräte-ID, kein Freitext.

   Stand: eingehängt in den Stempelweg (daten.mjs) NUR hinter CENTRIC_ZEIT_PLAUSIBILITAET (genau true, Vorgabe aus,
   schalter.mjs) und nur für Ereignisse mit Zeitmodell 2 (plaus ist Teil des Originals zeitStart/zeitEnde, Vertrag 7.3).
   Ohne Schalter bleibt der Stempelweg bitgleich. Vor dem Einschalten im Betrieb (RELEASE-UNFERTIG.json zeit-plausibilitaet):
   Beteiligung der Vertretung (§ 87 Abs. 1 Nr. 6 BetrVG), Informationstexte für Beschäftigte, Opus-Review der Sichtbarkeit (H8+).
   Die Schwellen sind Vorgaben im Code (Grenzen aus dem Vertrag), keine Betriebseinstellung (E4).
   Nichts in diesem Modul liest die Uhr, die Umgebung oder schreibt Daten.
   ========================================================================== */
import { UHR_TOLERANZ_MS, OFFLINE_MAX_ALTER_MS, OFFLINE_SOFORT_MS, tagePlus } from "./zeiterfassung.mjs";

/** Schwellen mit Grenzen (Vertrag 7.2). Einstellbar nur nach E4; hier nur die Vorgaben. */
export const PLAUS_SCHWELLEN = Object.freeze({
  versatzMs: UHR_TOLERANZ_MS,            // 1–15 min
  zukunftMs: UHR_TOLERANZ_MS,            // 1–15 min
  sehrAltMs: OFFLINE_MAX_ALTER_MS,       // 24–168 h
  spaetMs: OFFLINE_SOFORT_MS,            // nur offline
  vorKontaktMs: 2 * 60 * 1000,           // 1–10 min
  uhrsprungMs: 2 * 60 * 1000,            // 1–10 min
  reihenfolgeMs: 60 * 1000,              // 0–5 min
});

/** Gründe in fester Reihenfolge (der erste bestimmt deltaMs). */
export const PLAUS_GRUENDE = Object.freeze(["UNLESBAR", "ZUKUNFT", "VERSATZ", "SEHR_ALT", "SPAET", "VOR_KONTAKT", "UHRSPRUNG", "REIHENFOLGE"]);

/** Neutrale Texte (Vertrag 7.6): nie „Manipulation“, „Verdacht“, „Verstoß“. */
export const PLAUS_TEXT_PERSON = "Gespeichert. Die Uhr dieses Geräts ließ sich nicht sicher zuordnen — die Leitung bestätigt die Zeit.";
export const PLAUS_TEXT_OFFLINE = "Gespeichert. Die Leitung bestätigt diese Zeit noch, weil sie ohne Netz erfasst wurde.";
export const PLAUS_TEXT_LEITUNG = "Technische Plausibilität, kein Vorwurf.";

const zeit = (x) => {
  if (typeof x === "number") return Number.isFinite(x) ? x : null;
  if (typeof x !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(x)) return null;
  const t = Date.parse(x);
  return Number.isFinite(t) ? t : null;
};
const sek = (ms) => Math.round(ms / 1000) * 1000;

/**
 * Bewertet EIN Ereignis (Beginn oder Ende).
 * @param {{eingegangenAm: string|number, geraetAm?: string|null, gesendetAm?: string|null, ereignisAm?: string|number|null,
 *   offline?: boolean, letzterKontaktAm?: string|number|null, monotonMs?: number|null, vorherigerStempelAm?: string|number|null,
 *   offlineSofortAus?: boolean}} e
 *   eingegangenAm = Serveruhr beim Eingang; geraetAm = vom Gerät gemeldete Ereigniszeit (erfasstAm); gesendetAm = Geräteuhr
 *   beim Senden; ereignisAm = die vom Server berichtigte Ereigniszeit (falls schon bestimmt, sonst geraetAm);
 *   monotonMs = Gerätemessung seit dem letzten Kontakt (monotone Uhr); offlineSofortAus = Betriebsschalter „Offline vertraut“.
 * @returns {{stufe: "unauffaellig"|"pruefen", gruende: string[], deltaMs: number|null}}
 */
export function plausibilitaet(e, schwellen = PLAUS_SCHWELLEN) {
  const eingang = zeit(e && e.eingegangenAm);
  const gr = [];
  let delta = null;
  const melden = (code, d) => { gr.push(code); if (delta === null && d !== null) delta = sek(d); };
  if (eingang === null) return { stufe: "pruefen", gruende: ["UNLESBAR"], deltaMs: null };
  const geraet = e.geraetAm === undefined || e.geraetAm === null ? null : zeit(e.geraetAm);
  if (e.geraetAm !== undefined && e.geraetAm !== null && geraet === null) melden("UNLESBAR", null);
  const ereignis = e.ereignisAm !== undefined && e.ereignisAm !== null ? zeit(e.ereignisAm) : geraet;
  const gesendet = e.gesendetAm === undefined || e.gesendetAm === null ? null : zeit(e.gesendetAm);
  if (ereignis !== null && ereignis - eingang > schwellen.zukunftMs) melden("ZUKUNFT", ereignis - eingang);
  if (gesendet !== null && Math.abs(eingang - gesendet) > schwellen.versatzMs) melden("VERSATZ", eingang - gesendet);
  if (ereignis !== null && eingang - ereignis > schwellen.sehrAltMs) melden("SEHR_ALT", eingang - ereignis);
  if (e.offline === true && e.offlineSofortAus !== true && ereignis !== null && eingang - ereignis >= schwellen.spaetMs) melden("SPAET", eingang - ereignis);
  const kontakt = e.letzterKontaktAm === undefined || e.letzterKontaktAm === null ? null : zeit(e.letzterKontaktAm);
  if (ereignis !== null && kontakt !== null && ereignis < kontakt - schwellen.vorKontaktMs) melden("VOR_KONTAKT", ereignis - kontakt);
  /* UHRSPRUNG nur in EINE Richtung: performance.now steht im Ruhezustand still, monotonMs ist darum nur eine Untergrenze der
     verstrichenen Zeit. Sicher ist nur eine Ereigniszeit, die FRÜHER liegt als letzter Kontakt plus gemessene Dauer. */
  if (ereignis !== null && kontakt !== null && typeof e.monotonMs === "number" && Number.isFinite(e.monotonMs)
    && e.monotonMs - (ereignis - kontakt) > schwellen.uhrsprungMs) melden("UHRSPRUNG", (ereignis - kontakt) - e.monotonMs);
  const vorher = e.vorherigerStempelAm === undefined || e.vorherigerStempelAm === null ? null : zeit(e.vorherigerStempelAm);
  if (ereignis !== null && vorher !== null && ereignis < vorher - schwellen.reihenfolgeMs) melden("REIHENFOLGE", ereignis - vorher);
  const uniq = PLAUS_GRUENDE.filter((g) => gr.includes(g));
  return { stufe: uniq.length ? "pruefen" : "unauffaellig", gruende: uniq, deltaMs: uniq.length ? delta : null };
}

/* --------------------------------------------------------------------------
   Aufbereitung für den Stempelweg (hinter CENTRIC_ZEIT_PLAUSIBILITAET)
   -------------------------------------------------------------------------- */

/** Kennzeichen für die NEUEN Gründe (Vertrag 7.3); die übrigen Gründe haben ihre Marken (GERAETEZEIT_ABWEICHEND, OFFLINE_ALT, Verspätung). */
export const PLAUS_MARKE = "GERAETEZEIT_PRUEFEN";
export const PLAUS_NEUE_GRUENDE = Object.freeze(["VOR_KONTAKT", "UHRSPRUNG", "REIHENFOLGE"]);
const JAHR_MS = 366 * 24 * 60 * 60 * 1000;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * Optionale Hinweise des Geräts (letzter Kontakt zum Server, monotone Dauer seit dann). Nur gültige Werte; alles andere
 * (fremder Typ, Zukunft, unlesbar, negativ, über ein Jahr) wird verworfen — es gibt weder Absage noch Marke wegen der Hinweise selbst.
 * Die Hinweise werden nicht gespeichert (Datenminimierung, E5).
 * @param {any} rumpf @param {number} eingangMs
 * @returns {{letzterKontaktAm: string|null, monotonMs: number|null}}
 */
export function plausHinweise(rumpf, eingangMs) {
  const r = rumpf && typeof rumpf === "object" ? rumpf : {};
  let kontakt = null;
  if (typeof r.letzterKontaktAm === "string" && ISO.test(r.letzterKontaktAm)) {
    const t = Date.parse(r.letzterKontaktAm);
    if (Number.isFinite(t) && t <= eingangMs && eingangMs - t <= JAHR_MS) kontakt = r.letzterKontaktAm;
  }
  const mono = typeof r.monotonMs === "number" && Number.isFinite(r.monotonMs) && r.monotonMs >= 0 && r.monotonMs <= JAHR_MS ? r.monotonMs : null;
  return { letzterKontaktAm: kontakt, monotonMs: kontakt === null ? null : mono };
}

/**
 * Gerätezeit eines Stempels MIT Netz (E3: die Serveruhr ist maßgeblich, die Gerätezeit nur zusätzlich für die Plausibilität).
 * Nur gültige Zeitpunkte, nie die Rohangabe; wird allein mit der Plausibilitätsprüfung gelesen und gespeichert.
 * @param {any} rumpf @returns {{geraetAm: string|null, gesendetAm: string|null}}
 */
export function geraeteZeiten(rumpf) {
  const gueltig = (x) => (typeof x === "string" && ISO.test(x) && Number.isFinite(Date.parse(x)) ? x : null);
  return { geraetAm: gueltig(rumpf && rumpf.erfasstAm), gesendetAm: gueltig(rumpf && rumpf.gesendetAm) };
}

/**
 * Zeitpunkt des vorherigen Stempelereignisses derselben Person (für REIHENFOLGE): bei einem Ende der Beginn desselben Stempels,
 * bei einem Beginn das späteste Ereignis der Stempel dieser Person (beide Paare eines geteilten Dienstes) an den drei Tagen
 * davor und am Tag selbst. Nur lesend.
 * @param {Record<string, any>|undefined} einstempeln @param {string} personId @param {string} datum @param {"start"|"ende"} art @param {any} alt
 * @returns {string|null}
 */
export function vorherigerStempelAm(einstempeln, personId, datum, art, alt) {
  if (art === "ende") return alt && typeof alt.startAm === "string" ? alt.startAm : null;
  if (!einstempeln || typeof einstempeln !== "object" || !/^\d{4}-\d{2}-\d{2}$/.test(String(datum))) return null;
  const ab = tagePlus(String(datum), -3);
  let spaet = null;
  for (const [k, e] of Object.entries(einstempeln)) {
    if (!e || typeof e !== "object" || !k.startsWith(`${personId}|`)) continue;
    const tag = k.slice(String(personId).length + 1);
    if (tag < ab || tag > String(datum)) continue;
    for (const f of [e.startAm, e.endeAm, e.abschnitt2?.startAm, e.abschnitt2?.endeAm]) {
      const t = typeof f === "string" ? Date.parse(f) : NaN;
      if (Number.isFinite(t) && (spaet === null || t > spaet)) spaet = t;
    }
  }
  return spaet === null ? null : new Date(spaet).toISOString();
}

/**
 * Bewertet ein Stempelereignis aus dem Ergebnis von stempelEreignis (zeiterfassung.mjs). Online ist die Ereigniszeit der Eingang;
 * die Gerätezeit dient dort nur dem Grund VERSATZ (keine Marke, keine Änderung der Zeit).
 * Offline wird die vom Server berichtigte Ereigniszeit aus Geräteangabe und Versatz gebildet (vor dem Kappen auf den Eingang,
 * damit ZUKUNFT messbar bleibt).
 * @param {{eingang: Date, ereignis: {info: any, quelle?: string}, rumpf?: any, offlineSofortAus?: boolean, vorherigerStempelAm?: string|null}} p
 */
export function plausibilitaetFuerStempel({ eingang, ereignis, rumpf, offlineSofortAus = false, vorherigerStempelAm: vorher = null }) {
  const info = ereignis && ereignis.info && typeof ereignis.info === "object" ? ereignis.info : null;
  const h = plausHinweise(rumpf, eingang.getTime());
  const offline = info !== null && info.offline === true;
  let ereignisAm = eingang.toISOString();
  if (offline) {
    const g = zeit(info.geraetAm);
    if (g === null) ereignisAm = null;
    else {
      const v = typeof info.versatzMs === "number" && Number.isFinite(info.versatzMs) ? info.versatzMs : 0;
      ereignisAm = new Date(Math.abs(v) > UHR_TOLERANZ_MS ? g + v : g).toISOString();
    }
  }
  const g = offline ? info : geraeteZeiten(rumpf);
  return plausibilitaet({
    eingegangenAm: eingang.toISOString(), geraetAm: g.geraetAm, gesendetAm: g.gesendetAm,
    ereignisAm, offline, offlineSofortAus, letzterKontaktAm: h.letzterKontaktAm, monotonMs: h.monotonMs, vorherigerStempelAm: vorher,
  });
}

/** Muss der Stempel die Marke GERAETEZEIT_PRUEFEN tragen? Nur bei einem der neuen Gründe. */
export const brauchtMarke = (p) => !!p && p.stufe === "pruefen" && p.gruende.some((g) => PLAUS_NEUE_GRUENDE.includes(g));
