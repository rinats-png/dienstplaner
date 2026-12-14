/* ==========================================================================
   ZAHLUNGSZIEL UND ZAHLUNGSVERZUG (Betreiberbeschluss 11.12.2026 Nr. 63, B-16) — BIBLIOTHEK, dunkel, nur Anzeige

   14 Tage Zahlungsziel (Vorgabe der Rechnung, BETREIBER_LEER.zahlungsziel), danach 14 Tage Kulanz. Tag 0 ist die
   Fälligkeit. Ersetzt als Ziel die frühere Schwelle „mehr als zwei Monatsbeträge“.

   Dieses Modul rechnet nur Termine: Es sperrt nichts, schränkt nichts ein, löscht nichts, versendet nichts und bucht
   nichts. Ein Zahlungseingang wird nirgends erfasst (eine Rechnung hat keinen Status, rechnungsausgang.mjs); ob eine
   Rechnung offen ist, prüft der Betreiber selbst. Rein: keine Ablage, keine Uhr.
   ========================================================================== */

export const KULANZ_TAGE = 14;
export const VERZUG_HINWEIS = "Ungeprüfter Entwurf: nur Termine. Der Zahlungseingang wird hier nicht erfasst; nichts wird automatisch eingeschränkt oder versendet.";
export const VERZUG_STUFEN = Object.freeze([
  [0, "Information"],
  [3, "Erinnerung, gegebenenfalls erneuter zulässiger Zahlungsversuch"],
  [7, "Zweite Erinnerung mit Hinweis auf mögliche Funktionseinschränkungen"],
  [KULANZ_TAGE, "Einschränkung auf Lese- und Exportzugriff vorgesehen, sofern vertraglich und rechtlich zulässig"],
].map(([tag, text]) => Object.freeze({ tag: /** @type {number} */ (tag), text: /** @type {string} */ (text) })));

const RECHNUNGEN_GEZEIGT = 3;
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const zeit = (t) => (typeof t === "string" && TAG.test(t) && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t ? Date.parse(`${t}T00:00:00Z`) : null);

/**
 * Stufen zu einer Fälligkeit. `erreicht` sagt nur, dass der Tag gekommen ist, nicht dass etwas geschehen wäre.
 * @param {string} faellig @param {string} heute
 */
export function verzugTermine(faellig, heute) {
  const ab = zeit(faellig), jetzt = zeit(heute);
  if (ab === null || jetzt === null) return null;
  const tageSeitFaellig = Math.round((jetzt - ab) / 86400000);
  return { tageSeitFaellig, termine: VERZUG_STUFEN.map((s) => ({ ...s, datum: new Date(ab + s.tag * 86400000).toISOString().slice(0, 10), erreicht: tageSeitFaellig >= s.tag })) };
}

/**
 * Die jüngsten nicht stornierten Rechnungen eines Betriebs mit ihren Stufen (Nummer und Tage, keine Beträge).
 * @param {unknown} rechnungen @param {string} mandantId @param {string} heute
 */
export function zahlungsTermine(rechnungen, mandantId, heute) {
  const eigene = (Array.isArray(rechnungen) ? rechnungen : []).filter((r) => r && typeof r === "object" && String(r.mandantId) === mandantId);
  const storniert = new Set(eigene.filter((r) => r.art === "storno").map((r) => r.bezug));
  const liste = eigene.filter((r) => r.art !== "storno" && typeof r.nummer === "string" && !storniert.has(r.nummer) && Number(r.brutto) > 0 && zeit(r.faellig) !== null)
    .sort((a, b) => b.faellig.localeCompare(a.faellig)).slice(0, RECHNUNGEN_GEZEIGT)
    .map((r) => ({ nummer: r.nummer, faellig: r.faellig, ...verzugTermine(r.faellig, heute) }));
  return liste.length ? { rechnungen: liste, hinweis: VERZUG_HINWEIS } : null;
}
