/* Monatsknopf im Seitenkopf (Referenz 34 Planstand: Pille mit Kalender und „Oktober 2026“). Dieselben Wege wie in der
   Prüfung: Monat zurück, zum laufenden Monat, Monat vor. Aussehen in src/app/start-stil.js (nur Tokens). */
import { MON, heute } from "../lib/datum.js";
import { Icon } from "../gestalt/icons.jsx";

/** @param {string} ym JJJJ-MM @param {number} d */
export const monatVersetzt = (ym, d) => {
  const [y, m] = ym.split("-").map(Number);
  const i = y * 12 + (m - 1) + d;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
};

export function MonatsKnopf({ ym, setYm }) {
  const text = `${MON[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)}`;
  const jetzt = heute().slice(0, 7);
  return (
    <div className="mk-monat noprint" role="group" aria-label="Monat">
      <button type="button" className="mk-monat-pfeil" onClick={() => setYm(monatVersetzt(ym, -1))} aria-label="Monat zurück">
        <Icon n="chevron-links" size={16} /></button>
      <button type="button" className="mk-monat-knopf" onClick={() => setYm(jetzt)} disabled={ym === jetzt}
        title={ym === jetzt ? undefined : "Zum laufenden Monat"}>
        <Icon n="kalender" size={16} />{text}</button>
      <button type="button" className="mk-monat-pfeil" onClick={() => setYm(monatVersetzt(ym, 1))} aria-label="Monat vor">
        <Icon n="chevron-rechts" size={16} /></button>
    </div>);
}
