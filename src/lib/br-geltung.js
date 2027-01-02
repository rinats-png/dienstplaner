/* ==========================================================================
   F32: Betriebsratszugang ohne Person — Hinweis auf die begrenzte Sicht

   Mit CENTRIC_BR_GELTUNG_SERVER schneidet der Server die Daten eines Betriebsratszugangs ohne Person auf dessen Geltungsbereich zu
   (sicht.mjs, brGeltungFiltern): keine Einheit eingeräumt, keine Personen; eine Einheit, nur deren Personen. Ansichten, die Besetzung,
   offene Lücken oder Prüfbefunde aus den Einteilungen rechnen, zeigten dann Zahlen, die nach „Betrieb ist unterbesetzt“ aussehen.
   Dieser Hinweis sagt ehrlich, warum. Er erscheint nur, wenn der Server das Kennzeichen meldet (GET /api/bestand, `brGeltungServer`)
   UND die Sicht einen Geltungsbereich trägt (`sichtGeltung`); ausdrücklich betriebsweit eingeräumt („ALLE“) bekommt keinen Hinweis.
   Er ändert nichts an den Daten und gibt kein Recht.
   ========================================================================== */
/** Wie BR_BETRIEBSWEIT in server/lib/sicht.mjs (dort nicht ladbar: Serverbaustein). */
const BR_BETRIEBSWEIT = "ALLE";

let gemeldet = false;
/** Nur aus src/speicher.js (frische Antwort des Servers) und aus Prüfungen. */
export function brGeltungServerSetzen(/** @type {unknown} */ wert) { gemeldet = wert === true; }

export const BR_GELTUNG_OHNE_EINHEIT = "Dein Zugang ist keiner Einheit zugeordnet. Personen und ihre Einteilungen sind deshalb ausgeblendet; "
  + "Zahlen zu Besetzung, offenen Lücken und Prüfbefunden beschreiben in dieser Ansicht nicht den Betrieb. "
  + "Die Leitung kann dem Zugang eine Einheit einräumen.";
export const BR_GELTUNG_EINHEIT = (/** @type {string} */ name) => `Dein Zugang gilt für die Einheit „${name}“. Personen anderer Einheiten sind ausgeblendet; `
  + "Zahlen zu Besetzung, offenen Lücken und Prüfbefunden betreffen deshalb nicht den ganzen Betrieb.";

/**
 * Der Hinweistext für diese Sitzung oder null.
 * @param {any} sitz @param {boolean} [gemeldetVorgabe] nur für Prüfungen (Vorgabe: Angabe des Servers)
 * @returns {string | null}
 */
export function brGeltungHinweis(sitz, gemeldetVorgabe) {
  if (!(gemeldetVorgabe === undefined ? gemeldet : gemeldetVorgabe === true)) return null;
  const m = sitz && sitz.mandant;
  const g = m && m.sichtGeltung && typeof m.sichtGeltung === "object" ? m.sichtGeltung : null;
  if (!g || g.einheit === BR_BETRIEBSWEIT) return null;
  if (g.einheit === null || g.einheit === undefined || g.einheit === "") return BR_GELTUNG_OHNE_EINHEIT;
  const e = (Array.isArray(m.einheiten) ? m.einheiten : []).find((x) => x && String(x.id) === String(g.einheit));
  const name = e && typeof (e.name || e.kurz) === "string" ? (e.name || e.kurz) : null;
  return name ? BR_GELTUNG_EINHEIT(name) : BR_GELTUNG_OHNE_EINHEIT;
}
