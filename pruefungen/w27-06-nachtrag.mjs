/* ==========================================================================
   Bewusste Abweichung von gepinnten UI-Dateien (W27-06, 31.12.2026):
   - src/ui/leisten.jsx: optionale Prop `schliessLabel = "Fertig"` am Sheet, damit
     Dialoge mit eigenem „Abbrechen“-/„Schließen“-Knopf (z. B. Krankmeldung) keinen
     konkurrierenden zweiten „Fertig“-Knopf im Kopf anzeigen. Standard bleibt „Fertig“.
   Kein Radius, keine Farbe, kein Inline-Stil, kein Schatten, kein Übergang, gleiche Zeilenzahl.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler).
   ========================================================================== */
export const NACHTRAG_W27_06 = Object.freeze({
  "src/ui/leisten.jsx": Object.freeze([
    [
      'export function Sheet({ open, onClose, titel, children, width = 700, erledigt = false, onVerwerfen = null, sofort = false, nurKnopf = false, schliessLabel = "Fertig" }) {',
      "export function Sheet({ open, onClose, titel, children, width = 700, erledigt = false, onVerwerfen = null, sofort = false, nurKnopf = false }) {",
    ],
    [
      '        {schliessLabel ? <Btn size="sm" kind="quiet" onClick={onClose}>{schliessLabel}</Btn> : null}',
      '        <Btn size="sm" kind="quiet" onClick={onClose}>Fertig</Btn>',
    ],
  ]),
});

export function ohneW2706Nachtrag(datei, text) {
  return (NACHTRAG_W27_06[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`W27-06-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
