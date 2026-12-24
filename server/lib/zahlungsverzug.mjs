/* ==========================================================================
   ZAHLUNGSZIEL UND ZAHLUNGSVERZUG (Betreiberbeschluss 11.12.2026 Nr. 63, B-16; UB-04.2)

   14 Tage Zahlungsziel (Vorgabe der Rechnung, BETREIBER_LEER.zahlungsziel), danach 14 Tage Kulanz. Tag 0 ist die
   Fälligkeit. Ersetzt als Ziel die frühere Schwelle „mehr als zwei Monatsbeträge“.

   Produktive Stufen:
     - Tag 0:  Information
     - Tag 3:  Erinnerung, gegebenenfalls erneuter zulässiger Zahlungsversuch
     - Tag 7:  Zweite Erinnerung mit Hinweis auf mögliche Funktionseinschränkungen
     - Tag 14: Einschränkung auf Lese- und Exportzugriff gemäß bestehendem Beschluss

   Kein automatischer externer E-Mail- oder Inkassoversand. Testrechnungen sperren niemals.
   Rein: keine Ablage, keine Uhr.
   ========================================================================== */

export const ZAHLUNGSZIEL_STANDARD_TAGE = 14;
export const KULANZ_TAGE = 14;
export const VERZUG_HINWEIS = "Verbindliche Stufen (11.12.2026 Nr. 63, B-16): 14 Tage Zahlungsziel, danach 14 Tage Kulanz; ab Tag 14 Einschränkung auf Lese- und Exportzugriff. Kein automatischer externer E-Mail- oder Inkassoversand.";
export const VERZUG_STUFEN = Object.freeze([
  [0, "Information"],
  [3, "Erinnerung, gegebenenfalls erneuter zulässiger Zahlungsversuch"],
  [7, "Zweite Erinnerung mit Hinweis auf mögliche Funktionseinschränkungen"],
  [KULANZ_TAGE, "Einschränkung auf Lese- und Exportzugriff vorgesehen, sofern vertraglich und rechtlich zulässig"],
].map(([tag, text]) => Object.freeze({ tag: /** @type {number} */ (tag), text: /** @type {string} */ (text) })));

const RECHNUNGEN_GEZEIGT = 3;
const OFFENE_REAL_STATUS = new Set(["offen", "ueberfaellig", "ruecklastschrift"]);
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const zeit = (t) => (typeof t === "string" && TAG.test(t) && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t ? Date.parse(`${t}T00:00:00Z`) : null);

/**
 * Berechnet das Fälligkeitsdatum aus Rechnungsdatum und Zahlungsziel (Standard: 14 Tage).
 * @param {string} rechnungsDatum
 * @param {number} [zahlungszielTage]
 */
export function faelligkeitAusDatum(rechnungsDatum, zahlungszielTage = ZAHLUNGSZIEL_STANDARD_TAGE) {
  const ab = zeit(rechnungsDatum);
  if (ab === null) return null;
  const tage = Number.isInteger(zahlungszielTage) && zahlungszielTage >= 0 && zahlungszielTage <= 365
    ? zahlungszielTage
    : ZAHLUNGSZIEL_STANDARD_TAGE;
  return new Date(ab + tage * 86400000).toISOString().slice(0, 10);
}

/**
 * Stufen zu einer Fälligkeit (abwärtskompatibel erweitert um `aktuelleStufe`, `stufenText`, `leseUndExportNur`).
 * @param {string} faellig
 * @param {string} heute
 * @param {{ kulanzTage?: number }} [optionen]
 */
export function verzugTermine(faellig, heute, optionen = {}) {
  const ab = zeit(faellig), jetzt = zeit(heute);
  if (ab === null || jetzt === null) return null;
  const kulanzTage = Number.isInteger(optionen.kulanzTage) && optionen.kulanzTage >= 0 && optionen.kulanzTage <= 365
    ? optionen.kulanzTage
    : KULANZ_TAGE;
  const stufen = [
    { tag: 0, text: VERZUG_STUFEN[0].text },
    { tag: 3, text: VERZUG_STUFEN[1].text },
    { tag: 7, text: VERZUG_STUFEN[2].text },
    { tag: kulanzTage, text: VERZUG_STUFEN[3].text },
  ];
  const tageSeitFaellig = Math.round((jetzt - ab) / 86400000);
  const termine = stufen.map((s) => ({
    ...s,
    datum: new Date(ab + s.tag * 86400000).toISOString().slice(0, 10),
    erreicht: tageSeitFaellig >= s.tag,
  }));
  let aktuelleStufe = null;
  let stufenText = null;
  for (const t of termine) {
    if (t.erreicht) {
      aktuelleStufe = t.tag;
      stufenText = t.text;
    }
  }
  return {
    tageSeitFaellig,
    kulanzTage,
    aktuelleStufe,
    stufenText,
    leseUndExportNur: tageSeitFaellig >= kulanzTage,
    termine,
  };
}

/**
 * Wertet offene Real-Rechnungen eines Mandanten gegen den Stichtag aus (ohne Beträge).
 * Testrechnungen, Entwürfe, bezahlte und stornierte Rechnungen sperren niemals.
 * Eine gesetzte Kulanzverlängerung (`kulanzVerlaengertBis >= heute`) hält Tag 14 offen.
 * @param {unknown} zahlungsRechnungen
 * @param {string} mandantId
 * @param {string} heute
 * @param {{ kulanzTage?: number, inklTestrechnungen?: boolean }} [optionen]
 */
export function mandantVerzugAuswerten(zahlungsRechnungen, mandantId, heute, optionen = {}) {
  const kulanzTage = Number.isInteger(optionen.kulanzTage) && optionen.kulanzTage >= 0 && optionen.kulanzTage <= 365
    ? optionen.kulanzTage
    : KULANZ_TAGE;
  const inklTest = optionen.inklTestrechnungen === true;
  const leer = {
    mandantId: typeof mandantId === "string" ? mandantId : "",
    kulanzTage,
    offeneUeberfaellige: 0,
    maxTageSeitFaellig: null,
    aktuelleStufe: null,
    stufenText: null,
    leseUndExportNur: false,
    ausloesendeRechnungen: [],
    hinweis: VERZUG_HINWEIS,
  };
  if (typeof mandantId !== "string" || !mandantId || zeit(heute) === null) return leer;

  const liste = (Array.isArray(zahlungsRechnungen) ? zahlungsRechnungen : []).filter((r) => (
    r && typeof r === "object"
    && String(r.mandantId) === mandantId
    && OFFENE_REAL_STATUS.has(r.status)
    && (inklTest || (r.istTestrechnung !== true && r.anbieter !== "testausgang"))
  ));

  let maxTage = null;
  let maxStufe = null;
  let maxStufenText = null;
  let leseUndExportNur = false;
  let offeneUeberfaellige = 0;
  const ausloesende = [];

  for (const r of liste) {
    const faellig = typeof r.faelligAm === "string" ? r.faelligAm : (typeof r.faellig === "string" ? r.faellig : null);
    const v = faellig ? verzugTermine(faellig, heute, { kulanzTage }) : null;
    if (!v || v.tageSeitFaellig < 0) continue;
    offeneUeberfaellige += 1;
    const kulanzBis = typeof r.kulanzVerlaengertBis === "string" && zeit(r.kulanzVerlaengertBis) !== null
      ? r.kulanzVerlaengertBis
      : null;
    const kulanzAktiv = kulanzBis !== null && kulanzBis >= heute;
    const sperreAktiv = v.leseUndExportNur && !kulanzAktiv;
    if (sperreAktiv) leseUndExportNur = true;
    if (maxTage === null || v.tageSeitFaellig > maxTage) {
      maxTage = v.tageSeitFaellig;
      maxStufe = v.aktuelleStufe;
      maxStufenText = v.stufenText;
    }
    ausloesende.push({
      id: typeof r.id === "string" ? r.id : null,
      rechnungsNummer: typeof r.rechnungsNummer === "string" ? r.rechnungsNummer : (typeof r.nummer === "string" ? r.nummer : null),
      status: r.status,
      faelligAm: faellig,
      tageSeitFaellig: v.tageSeitFaellig,
      aktuelleStufe: v.aktuelleStufe,
      stufenText: v.stufenText,
      kulanzVerlaengertBis: kulanzBis,
      kulanzAktiv,
      sperreAktiv,
    });
  }

  return {
    mandantId,
    kulanzTage,
    offeneUeberfaellige,
    maxTageSeitFaellig: maxTage,
    aktuelleStufe: maxStufe,
    stufenText: maxStufenText,
    leseUndExportNur,
    ausloesendeRechnungen: ausloesende.sort((a, b) => b.tageSeitFaellig - a.tageSeitFaellig),
    hinweis: VERZUG_HINWEIS,
  };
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
