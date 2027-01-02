/* ==========================================================================
   FRISTEN NACH VERTRAGSENDE (Betreiberbeschluss 11.12.2026 Nr. 70, B-20 Option B+) — BIBLIOTHEK, dunkel, nur Anzeige

   Die Fristen sind „Implementierungsziele“. Vor einer vertraglichen Zusage sind Durchsetzbarkeit und Rechtslage (auch EU Data
   Act) zu prüfen. Deshalb rechnet dieses Modul nur Termine: Es sperrt nichts, löscht nichts, versendet nichts und wird von
   keinem Zugriffs-, Export- oder Löschweg gelesen. Tag 0 ist das Vertragsende. Rein: keine Ablage, keine Uhr.
   ========================================================================== */

export const FRISTEN_HINWEIS = "Die Terminübersicht allein löst weder Sperren noch Löschung oder Versand aus.";
export const EXPORT_BIS_TAG = 30;
export const VERTRAGSENDE_TERMINE = Object.freeze([
  [0, "Reguläre Nutzung endet; Lesen und Export vorgesehen"],
  [30, "Letzter Tag des regulären Exportzugriffs"],
  [60, "Vorgesehene Löschung aktiver Kundendaten, soweit rechtlich zulässig"],
].map(([tag, text]) => Object.freeze({ tag: /** @type {number} */ (tag), text: /** @type {string} */ (text) })));

const TAG = /^\d{4}-\d{2}-\d{2}$/;
const zeit = (t) => (typeof t === "string" && TAG.test(t) && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t ? Date.parse(`${t}T00:00:00Z`) : null);

/**
 * Termine und Lage zum Stichtag. `erreicht` sagt nur, dass der Tag gekommen ist, nicht dass etwas geschehen wäre.
 * @param {string} vertragsendeAm @param {string} heute
 * @returns {{tageSeitEnde: number, lage: "vor_ende"|"export_vorgesehen"|"export_beendet"|"loeschpruefung",
 *   termine: {tag: number, datum: string, text: string, erreicht: boolean}[], hinweis: string} | null}
 */
export function vertragsendeFristen(vertragsendeAm, heute, zusaetzlich = 0) {
  if (!Number.isInteger(zusaetzlich) || zusaetzlich < 0 || zusaetzlich > 14) return null;
  const ende = zeit(vertragsendeAm), jetzt = zeit(heute);
  if (ende === null || jetzt === null) return null;
  if (new Date(ende + VERTRAGSENDE_TERMINE[VERTRAGSENDE_TERMINE.length - 1].tag * 86400000).getUTCFullYear() > 9999) return null;
  const tageSeitEnde = Math.round((jetzt - ende) / 86400000);
  const lage = tageSeitEnde < 0 ? "vor_ende" : tageSeitEnde <= EXPORT_BIS_TAG + zusaetzlich ? "export_vorgesehen" : tageSeitEnde < 60 ? "export_beendet" : "loeschpruefung";
  const termine = VERTRAGSENDE_TERMINE.map(t => t.tag === EXPORT_BIS_TAG && zusaetzlich ? {tag: t.tag + zusaetzlich, text:"Letzter Tag des verlängerten Exportzugriffs"} : t).map((t) => ({ ...t, datum: new Date(ende + t.tag * 86400000).toISOString().slice(0, 10), erreicht: tageSeitEnde >= t.tag }));
  return { tageSeitEnde, lage, termine, hinweis: FRISTEN_HINWEIS };
}

/**
 * BE18/19/21: Anzeige für den aktuellen Kündigungsvorgang (übernommen aus Codex W3 62ee1de1f).
 * Die Fassung von Nr. 70 bleibt als historischer Vergleich erhalten. Keine Zugriffs- oder
 * Versandentscheidung. Nur bereits bestätigte Verlängerungstage eines einzelnen Vorgangs
 * übergeben, niemals die beantragte Dauer.
 * @param {{vertragsendeAm: string, kuendigungAm?: string|null}} vertrag
 * @param {number} [genehmigteTage]
 */
export function mitnahmeTermine(vertrag, genehmigteTage = 0) {
  const ende = zeit(vertrag?.vertragsendeAm);
  if (ende === null || !Number.isInteger(genehmigteTage) || genehmigteTage < 0 || genehmigteTage > 14) return null;
  const tag = (n) => new Date(ende + n * 86400000).toISOString().slice(0, 10);
  if (zeit(tag(60)) === null) return null;
  const eingang = vertrag.kuendigungAm ? zeit(vertrag.kuendigungAm) : null;
  if (vertrag.kuendigungAm && (eingang === null || eingang > ende)) return null;
  const bis = EXPORT_BIS_TAG + genehmigteTage;
  return {
    eingang: eingang === null ? null : vertrag.kuendigungAm,
    ende: tag(0),
    erinnerung14: tag(bis - 14),
    erinnerung3: tag(bis - 3),
    exportEnde: tag(bis),
    vorwarnung: tag(60 - 7),
    loeschziel: tag(60),
    // Eine erfolgte Löschung lässt sich aus keiner Frist ableiten.
  };
}
