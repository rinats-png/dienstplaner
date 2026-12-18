/* Bewusste Abweichung von der Basis der Telefonschale (V4-3b): „1 Zeit bestätigen“ statt „1 Zeiten bestätigen“ (12.12.2026).
   src/ansichten/mobil.jsx („Mein Plan“), eine Stelle, nur Text. Die Rückrechnung nimmt genau sie wörtlich zurück. */
const DATEI = "src/ansichten/mobil.jsx";
const NEU = "links={offen.length === 1 ? \"1 Zeit bestätigen\" : `${offen.length} Zeiten bestätigen`}";
const ALT = "links={`${offen.length} Zeiten bestätigen`}";

export function ohneEinzahlZeit(datei, text) {
  if (datei !== DATEI) return text;
  if (text.split(NEU).length !== 2) throw new Error("Nachtrag Einzahl in mobil.jsx nicht genau einmal.");
  return text.replace(NEU, () => ALT);
}
