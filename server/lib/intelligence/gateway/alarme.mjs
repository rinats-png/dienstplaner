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

const STANDARD_WARNSTUFEN = Object.freeze([70, 90, 100]);
const stufeFuerWert = (w) => (w >= 100 ? "erreicht" : w >= 90 ? "dringlich" : "hinweis");
const betriebStufenAus = (warnstufen) => {
  const roh = Array.isArray(warnstufen) && warnstufen.length
    ? warnstufen.filter((x) => typeof x === "number" && Number.isFinite(x) && x > 0)
    : STANDARD_WARNSTUFEN;
  const liste = roh.length ? [...new Set(roh)].sort((a, b) => b - a) : [...STANDARD_WARNSTUFEN].sort((a, b) => b - a);
  return liste.map((w) => [w / 100, String(w), stufeFuerWert(w)]);
};
/** Stufe einer Warnung (70/75/90/100) als Alarmstufe. */
export const ALARMSTUFE = Object.freeze({ 70: "hinweis", 75: "hinweis", 90: "dringlich", 100: "erreicht" });

const zahl = (n) => typeof n === "number" && Number.isFinite(n) && n >= 0;

/**
 * @param {{
 *   betrieb?: { anteilCredits?: number, anteilBudget?: number },
 *   gesamt?: { creditsTag: number, tagesCredits: number, hartTagesCredits?: number, kostenTagMikroEuro?: number, hartTagesKostenMikroEuro?: number },
 *   tageswerte7?: number[],     // Verbrauch (Credits) der letzten sieben Tage der Plattform, ohne heute
 *   warnstufen?: readonly number[],
 * }} d
 * @returns {{ ebene: "betrieb"|"gesamt", code: string, stufe: string }[]}
 */
export function alarmeBerechnen(d) {
  const aus = [];
  if (!d || typeof d !== "object") return aus;
  const stufenBetrieb = betriebStufenAus(d.warnstufen);
  const b = d.betrieb;
  if (b && typeof b === "object") {
    for (const [feld, vorsatz] of [["anteilCredits", "CREDITS_"], ["anteilBudget", "BUDGET_"]]) {
      if (!zahl(b[feld])) continue;
      const treffer = stufenBetrieb.find(([schwelle]) => b[feld] >= schwelle);
      if (treffer) aus.push({ ebene: "betrieb", code: vorsatz + treffer[1], stufe: treffer[2] });
    }
  }
  const g = d.gesamt;
  if (g && typeof g === "object") {
    if (zahl(g.creditsTag) && zahl(g.tagesCredits) && g.tagesCredits > 0) {
      if (zahl(g.hartTagesCredits) && g.hartTagesCredits > 0 && g.creditsTag >= g.hartTagesCredits) aus.push({ ebene: "gesamt", code: "GESAMT_HART", stufe: "sperre" });
      else if (g.creditsTag >= g.tagesCredits) aus.push({ ebene: "gesamt", code: "GESAMT_100", stufe: "sperre" });
      else if (g.creditsTag >= 0.8 * g.tagesCredits) aus.push({ ebene: "gesamt", code: "GESAMT_80", stufe: "klasse_c_verschieben" });
      const w = Array.isArray(d.tageswerte7) ? d.tageswerte7.filter(zahl) : [];
      if (w.length >= 3) {
        const mittel = w.reduce((s, x) => s + x, 0) / w.length;
        if (mittel > 0 && g.creditsTag > 3 * mittel) aus.push({ ebene: "gesamt", code: "KOSTEN_DREIFACH", stufe: "sofort" });
      }
    }
    /* Nach B7 verbrauchen fehlgeschlagene Aufrufe 0 Kundencredits: separates internes Tages-Kostendach alarmiert eigenständig. */
    if (zahl(g.kostenTagMikroEuro) && zahl(g.hartTagesKostenMikroEuro) && g.hartTagesKostenMikroEuro > 0) {
      if (g.kostenTagMikroEuro >= g.hartTagesKostenMikroEuro) aus.push({ ebene: "gesamt", code: "GESAMT_KOSTEN_HART", stufe: "sperre" });
      else if (g.kostenTagMikroEuro >= 0.8 * g.hartTagesKostenMikroEuro) aus.push({ ebene: "gesamt", code: "GESAMT_KOSTEN_80", stufe: "dringlich" });
    }
  }
  return aus;
}
