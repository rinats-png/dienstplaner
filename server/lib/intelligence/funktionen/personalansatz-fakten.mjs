/* ==========================================================================
   INTELLIGENCE — FAKTEN FÜR F10 (Personalansatz) UND F14 (Was wäre, wenn) (nur für Gateway mit Attrappe)

   Die Zahlen rechnet lib/personalansatz.mjs ohne Modell. Ein Modelltext bekäme nur die Summen des Betriebs: keine Person,
   kein Name, keine Einheit, keine Abwesenheitsart. Nichts ist verdrahtet: keine Route, keine Ablage, kein process.env.
   ========================================================================== */
import { personalansatz, szenarioVergleich, PERSONALANSATZ_KENNZAHLEN, SZENARIO_KENNZAHLEN, TAGE_GRENZEN } from "../../personalansatz.mjs";
import { mitTagesdatum } from "../../engine/zeit.mjs";
import { between } from "../../regelwerk.mjs";

const fakt = (ref, wert) => ({ feld: "kennzahl.wert", ref, wert });

/**
 * Faktenquelle des Gateways (WP-I12). Die Sicht ist die Rollensicht des Faktenpakets; `parameter` (F14) und `imTarif` (Enterprise) legt der Server
 * fest; ohne `imTarif: true` gibt es keine Fakten.
 * @param {() => string} heute JJJJ-MM-TT @param {{ parameter?: any, imTarif?: boolean }} [opt]
 */
export const personalansatzFaktenquelle = (heute, opt = {}) => ({ funktion, sicht, zeitraum }) => {
  if (opt.imTarif !== true || (funktion !== "F10" && funktion !== "F14") || !zeitraum) return [];
  const bereich = { von: zeitraum.von, tage: between(zeitraum.von, zeitraum.bis) + 1 };
  if (bereich.tage > TAGE_GRENZEN.max) return [];
  return /** @type {any[]} */ (mitTagesdatum(heute(), () => {
    if (funktion === "F10") {
      const r = personalansatz(sicht, bereich);
      return r.ok ? PERSONALANSATZ_KENNZAHLEN.filter((k) => r.gesamt[k.id] !== null).map((k) => fakt(k.id, r.gesamt[k.id])) : [];
    }
    const r = szenarioVergleich(sicht, opt.parameter, bereich);
    if (!r.ok) return [];
    return SZENARIO_KENNZAHLEN.flatMap((k, i) => (r.unterschiede[i].differenz === null ? [] : [
      fakt(`basis_${k.id}`, r.basis[k.id]), fakt(`variante_${k.id}`, r.variante[k.id]), fakt(`differenz_${k.id}`, r.unterschiede[i].differenz)]));
  }));
};

/* Sperrwörter F10/F14 (Spezifikation: kein Personalabbau-Vokabular, keine Euro-Beträge). */
const SPERRWOERTER = /zu viel|überflüssig|überbesetz|einspar|abbau|\bstellen\b|planstelle|euro|€/i;

/** Einhängbar als `gegenrechnung` des Gateways: verwirft Texte zu F10/F14 mit Sperrwörtern. */
export const personalansatzGegenrechnung = ({ ausgabe, paket }) => ({
  ok: !((paket.funktion === "F10" || paket.funktion === "F14") && SPERRWOERTER.test(JSON.stringify(ausgabe ?? ""))),
});
