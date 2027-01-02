/* Produktive Funktionen vom 17.12.2026: die Umgebungsschalter, mit denen e2e/produktivfunktionen.spec.mjs läuft.
   Die Code-Konstanten (ENTWURFSMODELL_AN, AUSFALL_AN, AENDERUNGEN_AN) stehen im Quelltext auf true; hier stehen nur die Schalter,
   die der Betreiber in der .env setzt. Reine Liste ohne Seiteneffekt (geprüft in pruefungen/e2e-produktivfunktionen.test.js). */

/** Die Schalter dieser Browserprobe, genau wie in docs/acc45/PRODUKTIV-SCHALTER-1217.md und PRODUKTIV-SCHALTER-LOHN-1217.md. */
export const PRODUKTIV_SCHALTER = Object.freeze([
  "CENTRIC_LOHNARTEN_EDITOR", "CENTRIC_LOHN_MEHRARBEIT_WAHL", "CENTRIC_LOHN_ZUSCHLAGSBASIS", "CENTRIC_LOHN_KLAERUNG",
  "CENTRIC_TARIFWECHSEL_ZUSTIMMUNG", "CENTRIC_IMPORT_PLANMUSTER", "CENTRIC_ALTPLAN_VORSCHAU", "CENTRIC_VORGABEN_PROBELAUF",
  "CENTRIC_BERICHT_WUNSCH", "CENTRIC_LEITSTAND_HINWEISE", "CENTRIC_VERTRETUNG_ART", "CENTRIC_JARBSCHG13_HINWEIS", "CENTRIC_PLAN_NACHTRAG",
]);

/** Die Umgebung für den Lauf: jeder Schalter genau „true“. */
export const produktivUmgebung = () => Object.fromEntries(PRODUKTIV_SCHALTER.map((n) => [n, "true"]));

/** Sind alle Schalter dieser Probe gesetzt (genau „true“)? Ohne sie überspringt die Spec. @param {Record<string, string | undefined>} env */
export const produktivAn = (env = process.env) => PRODUKTIV_SCHALTER.every((n) => env[n] === "true");
