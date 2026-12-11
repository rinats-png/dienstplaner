/* ==========================================================================
   ZEIT-D (P2-38, Rest): technische Plausibilität der Gerätezeit — REINE REGELFUNKTION, nicht verdrahtet.

   Quelle: docs/acc45/ZEIT-BETRIEBSTAG-VERTRAG.md Abschnitt 7 (Regeln, Stufen, Texte). Zweck ausschließlich Datenintegrität
   (Betreiberentscheidung E5): keine Verhaltens- oder Leistungsbewertung, keine Häufigkeitsauswertung je Person, keine
   Ablehnung eines gültigen Stempels wegen der Zeit (Datenverlust ist schlimmer als ein Prüffall). Eine abweichende
   Gerätezeitzone ist nie auffällig (sie wird nicht übertragen). Keine Koordinaten, keine Geräte-ID, kein Freitext.

   Stand: vorbereitet und geprüft; NICHT in den Schreibweg eingehängt. Vor dem Einhängen (plaus im Stempel, Marke
   GERAETEZEIT_PRUEFEN, OFFLINE_PRUEF_MARKIERUNGEN) sind zu klären: Beteiligung der Vertretung (§ 87 Abs. 1 Nr. 6 BetrVG),
   Informationstexte für Beschäftigte, Einstellbarkeit je Betrieb (E4), Opus-Review der Sichtbarkeit (H8+).
   Die Schwellen sind Vorgaben im Code (Grenzen aus dem Vertrag), keine Betriebseinstellung.
   Nichts hier liest die Uhr oder schreibt Daten.
   ========================================================================== */
import { UHR_TOLERANZ_MS, OFFLINE_MAX_ALTER_MS, OFFLINE_SOFORT_MS } from "./zeiterfassung.mjs";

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
  if (ereignis !== null && kontakt !== null && typeof e.monotonMs === "number" && Number.isFinite(e.monotonMs)
    && Math.abs((ereignis - kontakt) - e.monotonMs) > schwellen.uhrsprungMs) melden("UHRSPRUNG", (ereignis - kontakt) - e.monotonMs);
  const vorher = e.vorherigerStempelAm === undefined || e.vorherigerStempelAm === null ? null : zeit(e.vorherigerStempelAm);
  if (ereignis !== null && vorher !== null && ereignis < vorher - schwellen.reihenfolgeMs) melden("REIHENFOLGE", ereignis - vorher);
  const uniq = PLAUS_GRUENDE.filter((g) => gr.includes(g));
  return { stufe: uniq.length ? "pruefen" : "unauffaellig", gruende: uniq, deltaMs: uniq.length ? delta : null };
}
