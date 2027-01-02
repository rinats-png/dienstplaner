/* Bewusste Abweichung von gepinntem Quelltext (Browserdurchgang Planung 13.12.): Das Konfliktfenster nennt Monate in Worten
   und stellt sie im Titel vor „Stammdaten“ (kein Markup, kein Stil, kein Attribut). Verhalten: planung-durchgang-1213.test.js. */
const LAGE = "src/ansichten/speicherlage.jsx";
const NACHTRAG = [
  [" import { monatText } from \"../../server/lib/monatsabschluss.mjs\";", ""],
  ["lage.monate.map(monatText) : [];   // „2026-11“ → „November 2026“", "lage.monate : [];"],
  [`          {monate.length === 1   /* Eine Planänderung schreibt auch Protokoll und Mitteilungen („kern“): die Monate zuerst nennen. */
            ? \`\${monate[0]} wurde gleichzeitig bearbeitet\`
            : monate.length > 1
              ? \`\${monate.length} Monate wurden gleichzeitig bearbeitet\`
              : kern
                ? "Die Stammdaten wurden gleichzeitig geändert"
                : "Gleichzeitig bearbeitet"}`, `          {kern
            ? "Die Stammdaten wurden gleichzeitig geändert"
            : monate.length === 1
              ? \`\${monate[0]} wurde gleichzeitig bearbeitet\`
              : monate.length > 1
                ? \`\${monate.length} Monate wurden gleichzeitig bearbeitet\`
                : "Gleichzeitig bearbeitet"}`],
];
export const ohnePlanung1213 = (datei, t) => (datei !== LAGE ? t : NACHTRAG.reduce((x, [neu, alt]) => {
  if (x.split(neu).length !== 2) throw new Error(`Planung-1213-Nachtrag in ${datei} nicht genau einmal`);
  return x.replace(neu, () => alt);
}, t));
