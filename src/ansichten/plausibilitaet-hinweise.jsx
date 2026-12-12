/* ZEIT-D, Anzeige für die Leitung (ZEIT-BETRIEBSTAG-VERTRAG.md 7.2, 7.6): Grund und gemessene Abweichung aus dem Original
   des Stempels (zeitStart/zeitEnde.plaus). Je Stempel, nie je Person gezählt oder ausgewertet (E5). Ob angezeigt wird,
   entscheidet der Aufrufer (Schalter des Servers und Recht); welche Stempel ankommen, entscheidet der Server (sicht.mjs). */
import { C } from "../farben.js";
import { PLAUS_TEXT_LEITUNG } from "../../server/lib/zeitplausibilitaet.mjs";

export const PLAUS_GRUND_TEXT = Object.freeze({
  UNLESBAR: "Uhrzeit des Geräts nicht lesbar",
  ZUKUNFT: "Zeit des Geräts liegt nach dem Eingang beim Server",
  VERSATZ: "Uhr des Geräts wich beim Senden von der Serveruhr ab",
  SEHR_ALT: "lange nach der Erfassung eingegangen",
  SPAET: "ohne Netz erfasst und später eingegangen",
  VOR_KONTAKT: "Zeit liegt vor dem letzten Serverkontakt des Geräts",
  UHRSPRUNG: "Uhr des Geräts passt nicht zur Dauer seit dem letzten Serverkontakt",
  REIHENFOLGE: "Zeit liegt vor dem vorherigen Stempel",
});

/** Betrag der gemessenen Abweichung als Text; "" ohne Messwert. */
export function abweichungText(deltaMs) {
  if (typeof deltaMs !== "number" || !Number.isFinite(deltaMs)) return "";
  const s = Math.round(Math.abs(deltaMs) / 1000);
  if (s < 60) return `${s} s`;
  const min = Math.round(s / 60);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")} h`;
}

/** Die Zeilen eines Stempels: [{ phase, text }]. Unbekannte Gründe werden nicht gezeigt. */
export function plausZeilen(e) {
  return [["Beginn", e && e.zeitStart], ["Ende", e && e.zeitEnde]].flatMap(([phase, z]) => {
    const p = z && z.plaus;
    const gruende = p && Array.isArray(p.gruende) ? p.gruende : [];
    /* deltaMs gehört zum ersten Grund (Vertrag 7.2). */
    const teile = gruende.map((g, i) => {
      if (!Object.hasOwn(PLAUS_GRUND_TEXT, g)) return "";
      const d = i === 0 ? abweichungText(p.deltaMs) : "";
      return `${PLAUS_GRUND_TEXT[g]} (${g}${d ? `, Abweichung ${d}` : ""})`;
    }).filter(Boolean);
    return teile.length ? [{ phase, text: teile.join("; ") }] : [];
  });
}

export function PlausHinweise({ stempel }) {
  const zeilen = plausZeilen(stempel);
  if (!zeilen.length) return null;
  return (
    <div style={{ flexBasis: "100%", fontSize: 12.5, color: C.dim, lineHeight: 1.45, marginTop: 4 }}>
      {zeilen.map((z) => <div key={z.phase}>{z.phase}: {z.text}</div>)}
      <div>{PLAUS_TEXT_LEITUNG}</div>
    </div>);
}
