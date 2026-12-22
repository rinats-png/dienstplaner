/* Laufzeit des Testbetriebs in Tagen — die eine Quelle (P-6 des Betreibers, Koordinator 03.12.2026).
   Der Server setzt sie durch (provisionierung.mjs: laeuftAb, aufraeumen.mjs: Löschlauf), die Preisquelle
   (preise.mjs testbetrieb.tage) und die Oberfläche (Selbststart, Einstieg, Mandantenanlage) lesen sie von hier.
   Rein und ohne Abhängigkeiten, damit auch die Oberfläche sie importieren kann. */
export const TESTTAGE = 30;

/** Kostenfreie Pilotfreiphase für ausgewählte Pilotunternehmen (§ 11 D-07, Tage 1..60, ohne automatische Umwandlung). */
export const PILOT_FREITAGE = 60;

const TAG_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TAG_MS = 86400000;

function tagZuUtcMs(tag) {
  if (typeof tag !== "string") return null;
  const m = TAG_RE.exec(tag);
  if (!m) return null;
  const j = Number(m[1]);
  const mo = Number(m[2]);
  const t = Number(m[3]);
  if (j < 2000 || j > 2999 || mo < 1 || mo > 12 || t < 1) return null;
  const ms = Date.UTC(j, mo - 1, t);
  const d = new Date(ms);
  if (d.getUTCFullYear() !== j || d.getUTCMonth() !== mo - 1 || d.getUTCDate() !== t) return null;
  return ms;
}

/**
 * 1-basierter Tag innerhalb einer Test- oder Pilotphase aus Startdatum und Stichtag (`JJJJ-MM-TT`).
 * Tag 1 = `startDatum`. Ungültige Daten liefern `null` (fail-closed); `stichtag < startDatum` liefert `0`.
 * @param {string} startDatum
 * @param {string} stichtag
 * @returns {number|null}
 */
export function testphaseTagAusDatum(startDatum, stichtag) {
  const startMs = tagZuUtcMs(startDatum);
  const stichMs = tagZuUtcMs(stichtag);
  if (startMs === null || stichMs === null) return null;
  const diff = Math.round((stichMs - startMs) / TAG_MS);
  return diff < 0 ? 0 : diff + 1;
}

/**
 * Verbindliche Testphasen- und Pilotregel (§ 11 D-07) — rein, browser- und serverfähig, fail-closed auf „regulaer“.
 * - Pilot (`istPilot: true` oder `modus: "pilot"`): 60 Tage; ausgewählter Grundtarif, ausgewählte Branchenpakete und
 *   ausgewähltes Intelligence-Paket inkl. regulärem Kontingent = 0 € netto; keine unbegrenzte KI-Nutzung;
 *   Nachbuchungen & individuelle Dienstleistungen bleiben separat berechenbar; keine automatische Umwandlung.
 * - Regulär (Standard): 30 Tage; ausschließlich Grundtarif = 0 € netto; zusätzliche Pakete, Intelligence,
 *   zusätzliche Standorte/Planer, Support und Dienstleistungen ab Buchung kostenpflichtig; keine automatische Umwandlung.
 * @param {{ istPilot?: boolean, modus?: "pilot"|"regulaer" }} [optionen]
 */
export function testphaseRegel(optionen = {}) {
  const istPilot = !!optionen && typeof optionen === "object"
    ? (typeof optionen.istPilot === "boolean" ? optionen.istPilot : optionen.modus === "pilot")
    : false;
  if (istPilot) {
    return Object.freeze({
      modus: "pilot",
      tage: PILOT_FREITAGE,
      grundtarifKostenlos: true,
      ausgewaehltePaketeKostenlos: true,
      intelligenceInklusiveKostenlos: true,
      zusatzStandorteUndPlanerSofortKostenpflichtig: false,
      nachbuchungenImmerSeparat: true,
      automatischeUmwandlung: false,
    });
  }
  return Object.freeze({
    modus: "regulaer",
    tage: TESTTAGE,
    grundtarifKostenlos: true,
    ausgewaehltePaketeKostenlos: false,
    intelligenceInklusiveKostenlos: false,
    zusatzStandorteUndPlanerSofortKostenpflichtig: true,
    nachbuchungenImmerSeparat: true,
    automatischeUmwandlung: false,
  });
}

/**
 * Bewertet den Status einer Test- oder Pilotphase für einen expliziten Tag (`tagNr`) oder (`startDatum`, `stichtag`).
 * Rein und fail-closed: fehlende oder ungültige Datums-/Tagesangaben schalten keine Gratisphase frei (`aktiv: false`).
 * @param {{ istPilot?: boolean, modus?: "pilot"|"regulaer", tagNr?: number, startDatum?: string, stichtag?: string }} [optionen]
 */
export function testphaseZustand(optionen = {}) {
  const o = optionen && typeof optionen === "object" ? optionen : {};
  const regel = testphaseRegel(o);
  const tagNr = Number.isInteger(o.tagNr)
    ? o.tagNr
    : (o.startDatum && o.stichtag ? testphaseTagAusDatum(o.startDatum, o.stichtag) : null);
  if (tagNr === null || tagNr < 1) {
    return Object.freeze({
      regel,
      aktiv: false,
      abgelaufen: false,
      tagNr,
      restTage: null,
      automatischeUmwandlung: false,
    });
  }
  if (tagNr <= regel.tage) {
    return Object.freeze({
      regel,
      aktiv: true,
      abgelaufen: false,
      tagNr,
      restTage: regel.tage - tagNr,
      automatischeUmwandlung: false,
    });
  }
  return Object.freeze({
    regel,
    aktiv: false,
    abgelaufen: true,
    tagNr,
    restTage: 0,
    automatischeUmwandlung: false,
  });
}
