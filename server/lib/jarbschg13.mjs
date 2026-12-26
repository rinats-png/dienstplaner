/* ==========================================================================
   JArbSchG § 13 — FREIZEIT DER JUGENDLICHEN (W205, A-7) — dunkel, Vorgabe AUS

   „Nach Beendigung der täglichen Arbeitszeit dürfen Jugendliche nicht vor Ablauf einer ununterbrochenen Freizeit von
   mindestens 12 Stunden beschäftigt werden.“ Die Planprüfung (engine/befunde.mjs) meldet eine kürzere Freizeit als
   HINWEIS (schwere „info“, Gruppe „Schutzvorschriften“), nur mit Schalter:

   CENTRIC_JARBSCHG13_HINWEIS  Nur genau `true` schaltet ein. Der Server meldet ihn im GET /api/bestand
                 (`jugendFreizeitHinweis: true`); die Oberfläche setzt ihn daraus (src/speicher.js) — fehlt die Angabe,
                 bleibt er dort aus. Ob die Regel hart gilt (Sperre der Einteilung) oder als Hinweis, ist NICHT
                 entschieden (Betreiberfrage); bis dahin nur der Hinweis, auch eingeschaltet erst nach Freigabe.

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
