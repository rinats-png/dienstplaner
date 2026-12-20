/* ==========================================================================
   INTELLIGENCE — CREDITS, TARIFE, VORABANZEIGE (reine Vorgaben, außerhalb des Gateways)

   Aus server/lib/intelligence/gateway/credits.mjs herausgelöst, damit die reine
   lesende Oberfläche (src/lib/intelligence-kontingent.js, WP-I35) keine Datei
   aus server/lib/intelligence/gateway/ importiert (Modulgrenze WP-I13).

   Reine Konstanten und Funktionen: kein Netz, keine Umgebung, keine node:-Importe,
   kein Speicher, keine Buchung, kein Anbietername.
   ========================================================================== */

const tief = (o) => { for (const v of Object.values(o)) if (v && typeof v === "object") tief(v); return Object.freeze(o); };

/** 1 € in Mikroeuro. */
export const MIKRO_JE_EURO = 1_000_000;

/** I-2: Tarife (netto je Monat). */
export const TARIFE = tief({
  intelligence: { preisNettoEuro: 19, credits: 1000, budgetMikroEuro: 8 * MIKRO_JE_EURO },
  plus: { preisNettoEuro: 39, credits: 2500, budgetMikroEuro: 20 * MIKRO_JE_EURO },
  max: { preisNettoEuro: 89, credits: 5000, budgetMikroEuro: 35 * MIKRO_JE_EURO },
});

/** I-3: Credits je Analyseart. */
export const CREDITS_JE_ART = tief({ lokal: 0, einfach: 1, erweitert: 8, tiefenanalyse: 40 });
/** C2: Analyseart je Modellstufe (1 niedrig, 2 mittel, 3 hoch). */
export const ART_JE_STUFE = tief({ 1: "einfach", 2: "erweitert", 3: "tiefenanalyse" });
/** I-3 „größere Analysen“: ab hier zeigt die Oberfläche den Verbrauch vorab und das Gateway verlangt die Freigabe. */
export const BESTAETIGUNG_AB_CREDITS = CREDITS_JE_ART.erweitert;
/** I-3: Warnstufen in Prozent des Monatskontingents bzw. -budgets. */
export const WARNSTUFEN = tief([70, 90, 100]);
/** C5: Zusatzpaket — vorbereitet, nicht buchbar. */
export const ZUSATZPAKET = tief({ credits: 500, preisNettoEuro: 15, budgetErhoehungMikroEuro: 4 * MIKRO_JE_EURO,
  status: "vorbereitet", buchbar: false, budgetErhoehungBestaetigt: true });
/** Überführung der Altzähler: 1 IE = 1 Credit. */
export const IE_ZU_CREDITS = 1;

/** @returns {number|null} Credits einer Modellstufe (1–3), sonst null. */
export function creditsFuerStufe(stufe) {
  return Object.prototype.hasOwnProperty.call(ART_JE_STUFE, stufe) && Number.isInteger(stufe) ? CREDITS_JE_ART[ART_JE_STUFE[stufe]] : null;
}

/** @returns {string|null} Tarifkennung, wenn bekannt. */
export const tarifGueltig = (t) => (typeof t === "string" && Object.prototype.hasOwnProperty.call(TARIFE, t) ? t : null);

/** Höchste erreichte Warnstufe zu einem Anteil (0…1+). Unlesbar zählt als 100 (fail closed). */
export function warnstufe(anteil) {
  if (typeof anteil !== "number" || !Number.isFinite(anteil) || anteil < 0) return 100;
  let w = 0;
  for (const s of WARNSTUFEN) if (anteil * 100 >= s - 1e-9) w = s;
  return w;
}

/**
 * Vorabanzeige (I-3): was eine Aktion kostet und was danach bleibt. Bucht nichts.
 * @param {{ tarif: string|null, grenzen?: { credits: number, budgetMikroEuro: number }|null, verbrauchtCredits: number, verbrauchtMikroEuro: number, credits: number, kostenMaxMikroEuro?: number }} a
 */
export function vorabanzeige(a) {
  const credits = a.credits;
  const bestaetigen = credits >= BESTAETIGUNG_AB_CREDITS;
  /* `grenzen` (gebuchte Credits und Budget je Betrieb, einschließlich Zusatzpaketen; von außen aus server/lib/intelligence-buchung.mjs
     über Limits.grenzenFuer) geht vor dem Klartarif; ohne gültigen Wert kein Tarif. */
  const tarif = a.grenzen !== undefined && a.grenzen !== null ? a.grenzen : (tarifGueltig(a.tarif) ? TARIFE[a.tarif] : null);
  if (!tarif) {
    const lokal = credits === 0 && !(a.kostenMaxMikroEuro > 0);
    return { credits, rest: 0, restNach: 0, warnstufeNach: lokal ? 0 : 100, bestaetigen, moeglich: lokal, grund: lokal ? null : "kein_tarif" };
  }
  const rest = Math.max(0, tarif.credits - a.verbrauchtCredits);
  const restNach = Math.max(0, rest - credits);
  const kosten = a.kostenMaxMikroEuro || 0;
  const budgetNach = a.verbrauchtMikroEuro + kosten;
  const anteil = Math.max((a.verbrauchtCredits + credits) / tarif.credits, budgetNach / tarif.budgetMikroEuro);
  let grund = null;
  if (credits > rest) grund = "credits";
  else if (budgetNach > tarif.budgetMikroEuro) grund = "budget";
  return { credits, rest, restNach, warnstufeNach: warnstufe(anteil), bestaetigen, moeglich: grund === null, grund };
}
