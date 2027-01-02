/* ==========================================================================
   Bewusste Abweichungen W20 (NIGHT-E2 DST + NIGHT-D2 Responsive/Touch):
   - src/ansichten/testablauf.jsx: reine Kalendertagsdifferenz über tagNr() statt
     pISO()-Differenz (behebt +1-Tag-Fehler über die Herbst-Zeitumstellung).
   - src/ansichten/tourleiste.jsx: Einklappen ab (max-width: 768px), (max-height: 540px)
     sowie maxHeight + overflowY für niedrige Viewports / 200-%-Zoom (D2-02).
   - src/gestalt/bausteine.jsx: Inline-minHeight: 0 entfernt, damit .menue-punkt
     WCAG 2.5.8 (>= 24 px Desktop, >= 44 px Touch) einhält (D2-04).

   Keine neuen Farb-/Formliterale, keine Änderung an Inline-Stil-Zählern oder Zeilenzahlen.
   Jede Stelle muss genau einmal vorkommen, sonst Fehler.
   ========================================================================== */
export const NACHTRAG_W20 = Object.freeze({
  "src/ansichten/testablauf.jsx": Object.freeze([
    ['import { tagNr } from "../../server/lib/schutzpruefung.mjs";', 'import { pISO } from "../regelwerk.js";'],
    ["  const rest = tagNr(tag) - tagNr(heute());", "  const rest = Math.ceil((pISO(tag).getTime() - pISO(heute()).getTime()) / 86400000);"],
  ]),
  "src/ansichten/tourleiste.jsx": Object.freeze([
    ['    && window.matchMedia("(max-width: 768px), (max-height: 540px)").matches;',
     '    && window.matchMedia("(max-width: 560px)").matches;'],
    ['    overflowX: "hidden", overflowY: "auto", maxHeight: "calc(100dvh - 150px)", boxShadow: "var(--schatten-blatt)",',
     '    overflow: "hidden", boxShadow: "var(--schatten-blatt)",'],
  ]),
  "src/gestalt/bausteine.jsx": Object.freeze([
    ['              ? <button type="button" onClick={p.onClick} className="menue-punkt" style={{ padding: 0 }}>{inhalt}</button>',
     '              ? <button type="button" onClick={p.onClick} className="menue-punkt" style={{ padding: 0, minHeight: 0 }}>{inhalt}</button>'],
  ]),
});

export function ohneW20Nachtrag(datei, text) {
  const stellen = NACHTRAG_W20[datei];
  if (!stellen) return text;
  return stellen.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`W20-Nachtrag in ${datei} nicht genau einmal`);
    return t.replace(neu, () => alt);
  }, text);
}
