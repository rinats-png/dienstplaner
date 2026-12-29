/* ==========================================================================
   Bewusste Abweichung (W29-10D / A11y WAI-ARIA 1.2):
   - src/ansichten/tourleiste.jsx: kennzeichnet beide nicht-modalen
     TourLeiste-Elemente explizit mit aria-modal="false" (eingeklappt und
     ausgeklappt), ohne role="dialog" oder bestehende E2E-Selektoren zu brechen.
   Nimmt exakt diese Stellen woertlich zurueck (jeweils genau einmal,
   sonst Fehler). Verhalten: pruefungen/tour-dialog.test.js.
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/ansichten/tourleiste.jsx": [
    [
      '      <div role="dialog" aria-modal="false" aria-label="Geführte Tour, eingeklappt" className="tourleiste noprint"',
      '      <div role="dialog" aria-label="Geführte Tour, eingeklappt" className="tourleiste noprint"',
    ],
    [
      '    <div role="dialog" aria-modal="false" aria-label="Geführte Tour" className="tourleiste noprint" style={rahmen}>',
      '    <div role="dialog" aria-label="Geführte Tour" className="tourleiste noprint" style={rahmen}>',
    ],
  ],
});

export function ohneW2910TourAria(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag W29-10-TOUR-ARIA in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
