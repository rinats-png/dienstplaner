/* ==========================================================================
   INTELLIGENCE — FAKTEN FÜR F8 (Schichtmodell-Analyse) (nur für Gateway mit Attrappe)

   Die Zahlen rechnet lib/schichtmodell-analyse.mjs ohne Modell. Ein Modelltext bekäme nur die Summen: keine Person, kein
   Name, keine Einheit, kein Satz. Nur im Tarif. Nichts ist verdrahtet: keine Route, keine Ablage, kein process.env; der
   Router kennt für F8 noch keine Stufe.
   ========================================================================== */
import { schichtmodellAnalyse, f8ImTarif } from "../../schichtmodell-analyse.mjs";
import { mitTagesdatum } from "../../engine/zeit.mjs";

/**
 * Faktenquelle des Gateways (WP-I12-Schnittstelle). Die Sicht ist die Rollensicht des Faktenpakets.
 * @param {() => string} heute JJJJ-MM-TT
 */
export const schichtmodellFaktenquelle = (heute) => ({ funktion, sicht }) => {
  const tag = heute();
  if (funktion !== "F8" || !f8ImTarif(sicht, tag)) return [];
  const r = /** @type {any} */ (mitTagesdatum(tag, () => schichtmodellAnalyse(sicht, { stichtag: tag })));
  if (!r.ok) return [];
  return Object.entries(r.ebenen).flatMap(([ebene, werte]) => Object.entries(werte || {})
    .filter(([, wert]) => typeof wert === "number")
    .map(([id, wert]) => ({ feld: "kennzahl.wert", ref: `${ebene}.${id}`, wert })));
};
