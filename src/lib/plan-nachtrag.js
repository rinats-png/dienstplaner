/* ==========================================================================
   W196 (F31 b Oberfläche): Grundfeld für den Plan-Nachtrag. Rein, ohne Netz.

   Antwortet der Server beim Speichern mit 409 ABWEICHUNG_VERGANGEN (nur mit CENTRIC_PLAN_NACHTRAG; server/lib/plan-nachtrag.mjs),
   nennt er im offenen Monat die Zellen ohne Grund (`zellen`, „<person>|<JJJJ-MM-TT>“). Die Oberfläche bietet je Zelle ein
   Pflicht-Grundfeld an (höchstens 200 Zeichen) und sendet den Auftrag mit `nachtrag` erneut (src/speicher.js nachtragSenden).
   Im abgeschlossenen Monat (`monat`) hilft kein Grund — dort kein Grundfeld, nur die Meldung (Korrekturrevision).
   Kein Versionskonflikt: nichts davon läuft über das Konfliktfenster.
   ========================================================================== */
export const ABWEICHUNG_VERGANGEN = "ABWEICHUNG_VERGANGEN";
/** Wie der Server (NACHTRAG_GRUND_MAX, NACHTRAG_ZELLEN_MAX): Grund je Zelle, Zellen je Vorgang. */
export const NACHTRAG_GRUND_MAX = 200;
export const NACHTRAG_ZELLEN_MAX = 500;

const ZELLE = /^[^|]{1,100}\|\d{4}-\d{2}-\d{2}$/;
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Ist die Absage ein fehlender Plan-Nachtrag? @param {number|null} status @param {any} daten */
export const istNachtragAbsage = (status, daten) => status === 409 && objekt(daten) && daten.code === ABWEICHUNG_VERGANGEN;

/**
 * Die Zellen der Absage, für die ein Grundfeld angeboten wird (nur gültige Form, ohne Doppelte). Abgeschlossener Monat: keine.
 * @param {any} daten Antwort des Servers @returns {string[]}
 */
export function nachtragZellen(daten) {
  if (!objekt(daten) || daten.code !== ABWEICHUNG_VERGANGEN || daten.monat || !Array.isArray(daten.zellen)) return [];
  return [...new Set(daten.zellen.filter((z) => typeof z === "string" && z.length <= 120 && ZELLE.test(z)))].slice(0, NACHTRAG_ZELLEN_MAX);
}

/**
 * Die Gründe für den Rumpf: je Zelle Pflicht, getrimmt und auf 200 Zeichen gekürzt. Fehlt einer (oder gibt es keine Zelle): null.
 * @param {string[]} zellen @param {Record<string, unknown>} eingabe @returns {Record<string, string>|null}
 */
export function nachtragGruende(zellen, eingabe) {
  if (!Array.isArray(zellen) || !zellen.length || !objekt(eingabe)) return null;
  /** @type {Record<string, string>} */
  const aus = {};
  for (const z of zellen) {
    const g = Object.prototype.hasOwnProperty.call(eingabe, z) && typeof eingabe[z] === "string" ? String(eingabe[z]).trim().slice(0, NACHTRAG_GRUND_MAX) : "";
    if (!g) return null;
    aus[z] = g;
  }
  return aus;
}

/**
 * Lage für die Oberfläche (wie die anderen Lagen von speicher.js): Text und Begründung des Servers, Tag, Monat, Zellen.
 * @param {any} daten @returns {{ art: "nachtrag", text: string, grund: string, status: 409, zeit: string, tag: string|null, monat: string|null, zellen: string[] }}
 */
export function nachtragLage(daten) {
  const d = objekt(daten) ? daten : {};
  const grund = typeof d.text === "string" ? d.text.slice(0, 500) : "";
  return { art: "nachtrag", text: grund || String(d.fehler || "Vergangener Dienstplan.").slice(0, 200), grund, status: 409,
    zeit: new Date().toISOString(), tag: typeof d.tag === "string" ? d.tag.slice(0, 10) : null,
    monat: typeof d.monat === "string" ? d.monat.slice(0, 7) : null, zellen: nachtragZellen(d) };
}
