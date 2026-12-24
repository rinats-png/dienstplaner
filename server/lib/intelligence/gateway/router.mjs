/* ==========================================================================
   INTELLIGENCE-GATEWAY — ROUTER: FUNKTION → STARTSTUFE (WP-I13)

   Reine, deterministische Tabelle nach CENTRIC-INTELLIGENCE.md 6.3.
   Stufen sind NUMMERN (1 = Haiku-Klasse, 2 = Sonnet-Klasse, 3 = Opus-Klasse);
   welches Modell dahintersteht, entscheidet allein der Adapter / die
   Betreiberkonfiguration (Model Registry, WP-I18). Wechsel nur NACH OBEN.

   NEU-1 (24.12.2026): F8, F13, F16 und F17 sind providerunabhängig im Router
   zugeordnet (F8/F16/F17 → Stufe 1, F13 → Stufe 2 wie F3/F18; F7B bleibt
   bewusst außerhalb von STARTSTUFE auf der lokalen 0-€-Pipeline). Alle
   Schutz-Gates (schalter, funktionenFreigegeben, betriebAktiv, namenspolitik,
   FREISCHALTUNG_GESPERRT, apiBudget=null) bleiben unverändert fail-closed.
   ========================================================================== */

export const STARTSTUFE = Object.freeze({
  F1: 1, F2: 1, F5: 1, F6: 1, F8: 1, F9: 1, F7A: 1, F15: 1,
  F4: 1, F10: 1, F11: 1, F12: 1, F14: 1, F16: 1, F17: 1,
  F3: 2, F13: 2, F18: 2,
});

/** @returns {1|2|3|null} */
export function startstufe(funktion) {
  return Object.prototype.hasOwnProperty.call(STARTSTUFE, funktion) ? STARTSTUFE[funktion] : null;
}

/** Die Kette einer Funktion: von der Startstufe bis zur höchsten erlaubten (nur aufwärts). */
export function stufenKette(funktion, hoechste = 3) {
  const s = startstufe(funktion);
  if (s === null || !Number.isInteger(hoechste) || hoechste < s) return [];
  const kette = [];
  for (let i = s; i <= Math.min(3, hoechste); i++) kette.push(i);
  return kette;
}
