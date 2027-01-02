/* ==========================================================================
   Bewusste Abweichung von der Basis der Telefonschale (V4-3b): Zustellstatus im Postfach (17.12.2026).
   src/ansichten/mobil.jsx, Blatt „Mitteilungen“: Unter jeder Mitteilung steht, ob E-Mail und Gerätemitteilung hinausgegangen
   sind (Baustein src/komponenten/zustellstatus.jsx, Abruf GET /zustellung/status). Zwei Stellen in mobil.jsx (Einbindung und
   Zeile); kein Radius, keine Farbe, kein Inline-Stil.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler) und prüft danach weiter
   byte-gleich zur Basis. Sie läuft vor allen älteren Nachträgen (die Einbindung steht zwischen deren Zeilen).
   Prüfung: pruefungen/postfach-zustellstatus.test.js.
   ========================================================================== */
export const POSTFACH_STATUS_DATEI = "src/ansichten/mobil.jsx";

export const NACHTRAG_POSTFACH_STATUS = Object.freeze([
  ["import { ZustellStatus } from \"../komponenten/zustellstatus.jsx\";\n", ""],
  ["              <ZustellStatus id={n.id} />\n", ""],
]);

export function ohnePostfachStatus(datei, text) {
  if (datei !== POSTFACH_STATUS_DATEI) return text;
  return NACHTRAG_POSTFACH_STATUS.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("Postfach-Status-Nachtrag in mobil.jsx nicht genau einmal: " + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
