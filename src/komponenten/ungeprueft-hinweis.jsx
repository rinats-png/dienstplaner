/* Zeitkonto (Meine Schichten, Personalakte): ungeprüfte Ist-Zeiten als solche kennzeichnen (Betreiberentscheidung
   14.12.2026, Nr. 6). Nur Anzeige — Stunden und Kontostand bleiben, wie sie sind. */
import { ungepruefteIstZeiten, ungepruefteVormonate, ungeprueftStandText } from "../lib/fachlogik.js";
import { fKurz } from "../lib/datum.js";
import { C } from "../farben.js";

export function UngeprueftHinweis({ m, ym, personId, style }) {
  const h = ungepruefteIstZeiten(m, ym, personId);
  const v = ungepruefteVormonate(m, ym, personId);
  if (!h && !v.length) return null;
  return (
    <div data-ist-ungeprueft style={{ fontSize: 13, color: C.warn, lineHeight: 1.5, ...style }}>
      {h && <div>{h.text} Betroffen: {h.faelle.map((f) => `${fKurz(f.datum)} (${ungeprueftStandText(f)})`).join(", ")}.</div>}
      {v.length > 0 && <div>Ungeprüfte Ist-Zeiten in früheren Monaten: {v.map((x) => `${x.monat} (${x.anzahl})`).join(", ")}.</div>}
    </div>);
}
