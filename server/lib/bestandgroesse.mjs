/* ==========================================================================
   BESTANDSGRÖSSE: FRÜHWARNUNG VOR DER SPEICHERGRENZE (WP-48, V4.0)

   Ohne Teilspeicherung (CENTRIC_TEILSPEICHERUNG aus) geht jede Speicherung als
   Voll-PUT; ab BESTAND_GRENZE_BYTES antwortet der Server mit 413, und es wird
   nichts geschrieben. Gemessen reicht der sichere Bereich bis etwa 4,5 MB
   (≈ 25 Beschäftigte, ≈ 24 Monate). Dieses Modul meldet das VOR der Grenze:

     - je Raum wird nur die letzte gemessene Größe in Bytes gemerkt (nie der
       Bestand, nie ein Name);
     - /gesund zählt die Räume ab der Schwelle (Zahl und Höchstwert in
       Prozent, keine Raumnamen oder Kennungen);
     - die Antwort an Leitung, Planung und Betreiber des EIGENEN Raums trägt
       `bestandGroesse: { prozent, warnung }`.

   Die Grenze selbst (RUMPF_MAX in funktionen/daten.mjs, wertgleich, per Test gepinnt) bleibt unverändert. Keine Uhr, keine Ablage.
   ========================================================================== */

/** Obergrenze eines Voll-PUT (6 MiB) — wertgleich mit RUMPF_MAX in funktionen/daten.mjs. */
export const BESTAND_GRENZE_BYTES = 6 * 1024 * 1024;
/** Ab hier wird gewarnt (4,5 MB, Messung WP-48). */
export const FRUEHWARNUNG_BYTES = 4_500_000;
/** Rollen, die den Hinweis sehen (nie Beschäftigte, Betriebsrat, Kunde, Schichtverantwortung). */
export const HINWEIS_ROLLEN = Object.freeze(["leitung", "planer", "betreiber"]);

export const HINWEIS_TEXT = "Der Datenbestand dieses Betriebs nähert sich der Speichergrenze (%). Bitte den Betreiber informieren.";
export const UEBER_GRENZE_TEXT = "Bestand über der Speichergrenze: Planänderungen werden bis zur Reduzierung mit 413 abgelehnt";

/** @param {unknown} bytes */
export function bestandGroesse(bytes) {
  const b = Number(bytes);
  if (!Number.isFinite(b) || b < 0) return null;
  return { prozent: Math.round((b / BESTAND_GRENZE_BYTES) * 100), warnung: b >= FRUEHWARNUNG_BYTES,
    ueberGrenze: b > BESTAND_GRENZE_BYTES };
}

/** Das Feld für die Antwort: nur für Leitung/Planer/Betreiber, sonst undefined (Feld fehlt). */
export function bestandGroesseFuer(rolle, bytes) {
  if (!HINWEIS_ROLLEN.includes(rolle)) return undefined;
  const g = bestandGroesse(bytes);
  /* Ohne Warnung fehlt das Feld ganz: Antworten im Normalfall bleiben byte-gleich (Differenz-/Golden-Tests). */
  return g && g.warnung ? { prozent: g.prozent, warnung: true } : undefined;
}

/** @type {Map<string, number>} */
const letzte = new Map();
/** Die zuletzt gemessene Größe eines Raums vermerken (nur die Zahl). */
export function groesseVermerken(raum, bytes) {
  const b = Number(bytes);
  if (!Number.isFinite(b) || b < 0) return;
  if (letzte.size > 5000) letzte.clear();
  letzte.set(String(raum), b);
}

/** Für /gesund: Zahl der Räume ab der Schwelle und der Höchstwert in Prozent der Grenze. Keine Raumnamen. */
export function raeumeUeberSchwelle() {
  let n = 0, max = 0;
  for (const b of letzte.values()) {
    if (b >= FRUEHWARNUNG_BYTES) n++;
    if (b > max) max = b;
  }
  return { raeume: n, maxProzent: Math.round((max / BESTAND_GRENZE_BYTES) * 100) };
}

/** Der größte zuletzt gemessene Bestand in Bytes (lib/kapazitaet.mjs). */
export function groessterBestand() {
  let max = 0;
  for (const b of letzte.values()) if (b > max) max = b;
  return max;
}

/** Nur für Prüfungen. */
export function groesseLeeren() { letzte.clear(); }
