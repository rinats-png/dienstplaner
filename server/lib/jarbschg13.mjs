/* ==========================================================================
   JArbSchG § 13 — FREIZEIT DER JUGENDLICHEN (W205, A-7; E7.2 verbindlich hart)

   „Nach Beendigung der täglichen Arbeitszeit dürfen Jugendliche nicht vor Ablauf einer ununterbrochenen Freizeit von
   mindestens 12 Stunden beschäftigt werden.“

   Betreiberentscheidung E7.2 (2026-12-31): Die konservative 12-Stunden-Grenze (720 min) gilt als verbindliche
   Produkteinstellung dauerhaft HART für alle Personen unter 18 Jahren am Schichttag (Europe/Berlin) — über alle
   Planungs-, Prüf-, Tausch-, Ersatz-, Selbstplanungs- und Übernahmepfade hinweg, unabhängig vom Alt-Schalter
   CENTRIC_JARBSCHG13_HINWEIS.

   CENTRIC_JARBSCHG13_HINWEIS  Alt-/Kompatibilitätsschalter (nur genau `true`). Der Server meldet ihn weiter im
                 GET /api/bestand (`jugendFreizeitHinweis: true`), die Oberfläche übernimmt ihn (src/speicher.js).
                 Er steuert NICHT mehr die 12-h-Sperre; diese wirkt nach E7.2 immer.

   Läuft auf Server und in der Oberfläche (dieselbe Engine): process.env nur, wenn es ihn gibt.
   ========================================================================== */
export const JUGEND_FREIZEIT_STUNDEN = 12;

/** @type {boolean|undefined} Angabe des Servers für die Oberfläche (speicher.js); undefined: Umgebung. */
let gesetzt;
/** Oberfläche: Angabe aus GET /api/bestand übernehmen (true/false); undefined setzt zurück. */
export function jugendfreizeitSetzen(/** @type {boolean|undefined} */ wert) { gesetzt = wert === undefined ? undefined : wert === true; }

const umgebung = () => (typeof process !== "undefined" && process && process.env ? process.env : {});
/** Ist der Hinweis an? Nur genau `true`. @param {Record<string, string|undefined> | null} [env] */
export function jugendfreizeitAn(env) {
  if (env === undefined && gesetzt !== undefined) return gesetzt;
  const quelle = env === undefined ? umgebung() : env;
  return !!quelle && typeof quelle === "object" && quelle.CENTRIC_JARBSCHG13_HINWEIS === "true";
}
