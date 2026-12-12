/* ==========================================================================
   Bewusste Abweichung von der Basis der Telefonschale (V4-3b): Störungsfälle beim Urlaubsantrag (12.12.2026).
   src/ansichten/mobil.jsx („Frei beantragen“): Das Blatt schließt erst, wenn das Speichern bestätigt ist; bis dahin ist
   der Knopf gesperrt, eine Absage steht im Blatt. Vier Stellen, kein Radius, keine Farbe, kein Inline-Stil. Die
   Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler), danach die übrigen
   Nachträge. Prüfung des Inhalts: pruefungen/stoerung-meldewege.test.js.
   ========================================================================== */
const DATEI = "src/ansichten/mobil.jsx";

const NACHTRAG = Object.freeze([
  ["import { SelbstauskunftStatus, blattAbsenden } from \"./selbstauskunft.jsx\";\n",
    "import { SelbstauskunftStatus } from \"./selbstauskunft.jsx\";\n"],
  ["            {antrag.fehler && <Fehlerband>{antrag.fehler}</Fehlerband>}\n", ""],
  ["<Btn kind=\"primary\" disabled={!!antrag.sendet} style={{ height: 52,", "<Btn kind=\"primary\" style={{ height: 52,"],
  ["                blattAbsenden(antrag, (w) => akt.stelleAntrag({ typ: \"abwesenheit\", art: w.art,\n"
    + "                  von: w.von, bis: w.bis, text: w.text }), setAntrag); }}>\n",
  "                akt.stelleAntrag({ typ: \"abwesenheit\", art: antrag.art,\n"
    + "                  von: antrag.von, bis: antrag.bis, text: antrag.text }); setAntrag(null); }}>\n"],
]);

export function ohneStoerungAntrag(datei, text) {
  if (datei !== DATEI) return text;
  return NACHTRAG.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("Störungs-Nachtrag in mobil.jsx nicht genau einmal: " + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
