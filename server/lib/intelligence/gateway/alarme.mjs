/* ==========================================================================
   INTELLIGENCE-GATEWAY — ALARME ALS REINE FUNKTION (WP-I15)

   Keine Ein-/Ausgabe, kein Mailversand, kein Webhook: die Funktion bekommt Zahlen und liefert eine Liste von
   Alarmen. Wer sie auslöst (gesund.mjs, Webhook, Mail) ist Sache des Betreibers (Haken `alarmHaken` im Gateway).
   Schwellen: Betrieb 70/90/100 % der Credits und des harten API-Budgets je Monat (Betreiberentscheidung 03.12.2026,
   I-3; keine 110 % mehr — es gibt keine Überschreitung) und Plattform 80/100 % des Tagesbudgets in Credits, Tag über
   dem Dreifachen des 7-Tage-Mittels (CENTRIC-INTELLIGENCE.md 7.5). Alle Alarme sind Codes ohne Personen- und Betriebsnamen.

   Die Alarme sind Hinweise, keine Sperren; gesperrt wird in limits.mjs. Ein Intelligence-Alarm setzt /gesund nie auf
   „kritisch“ (Plan I15) — das ist die Aufgabe des Aufrufers.
   ========================================================================== */

const STUFEN_BETRIEB = [[1.0, "100", "erreicht"], [0.9, "90", "dringlich"], [0.7, "70", "hinweis"]];
/** Stufe einer Warnung (70/90/100) als Alarmstufe. */
export const ALARMSTUFE = Object.freeze({ 70: "hinweis", 90: "dringlich", 100: "erreicht" });

const zahl = (n) => typeof n === "number" && Number.isFinite(n) && n >= 0;

/**
 * @param {{
 *   betrieb?: { anteilCredits?: number, anteilBudget?: number },
 *   gesamt?: { creditsTag: number, tagesCredits: number, hartTagesCredits?: number },
 *   tageswerte7?: number[],     // Verbrauch (Credits) der letzten sieben Tage der Plattform, ohne heute
 * }} d
 * @returns {{ ebene: "betrieb"|"gesamt", code: string, stufe: string }[]}
 */
export function alarmeBerechnen(d) {
  const aus = [];
  if (!d || typeof d !== "object") return aus;
  const b = d.betrieb;
  if (b && typeof b === "object") {
    for (const [feld, vorsatz] of [["anteilCredits", "CREDITS_"], ["anteilBudget", "BUDGET_"]]) {
      if (!zahl(b[feld])) continue;
      const treffer = STUFEN_BETRIEB.find(([schwelle]) => b[feld] >= schwelle);
      if (treffer) aus.push({ ebene: "betrieb", code: vorsatz + treffer[1], stufe: treffer[2] });
    }
  }
  const g = d.gesamt;
  if (g && zahl(g.creditsTag) && zahl(g.tagesCredits) && g.tagesCredits > 0) {
    if (zahl(g.hartTagesCredits) && g.hartTagesCredits > 0 && g.creditsTag >= g.hartTagesCredits) aus.push({ ebene: "gesamt", code: "GESAMT_HART", stufe: "sperre" });
    else if (g.creditsTag >= g.tagesCredits) aus.push({ ebene: "gesamt", code: "GESAMT_100", stufe: "sperre" });
    else if (g.creditsTag >= 0.8 * g.tagesCredits) aus.push({ ebene: "gesamt", code: "GESAMT_80", stufe: "klasse_c_verschieben" });
    const w = Array.isArray(d.tageswerte7) ? d.tageswerte7.filter(zahl) : [];
    if (w.length >= 3) {
      const mittel = w.reduce((s, x) => s + x, 0) / w.length;
      if (mittel > 0 && g.creditsTag > 3 * mittel) aus.push({ ebene: "gesamt", code: "KOSTEN_DREIFACH", stufe: "sofort" });
    }
  }
  return aus;
}
