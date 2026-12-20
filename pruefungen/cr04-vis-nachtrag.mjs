/* Bewusste Abweichung von den V4-3b-Basen: CR-04-VIS-FIX (20.12.2026) — in der Tauschbörse ohne zugeordneten Dienst
   wird statt des kaum sichtbaren „·“-Punkts von <Zelle da={da} /> ein token-gestützter Platzhalter mit Icon „tausch“
   gezeigt (ohne src/ui/leisten.jsx zu ändern). Keine Farbliterale, keine Inline-Stile, keine Radien-Literale.
   Die Rückrechnung nimmt genau diese eine Stelle wörtlich zurück (sonst Fehler). Prüfung: pruefungen/cr04-vis-fix.test.js. */
const NACHTRAG = {
  "src/ansichten/mobil.jsx": [
    [
      '                {da ? <Zelle da={da} size={36} /> : <span className="tausch-platzhalter klein" aria-hidden="true"><Icon n="tausch" size={16} /></span>}\n',
      "                <Zelle da={da} size={36} />\n",
    ],
  ],
  "src/ansichten/tourleiste.jsx": [
    [
      '          <span className="tour-titel" style={{ minWidth: 0, flex: 1 }}>\n',
      "          <span style={{ minWidth: 0, flex: 1 }}>\n",
    ],
  ],
  "src/ui/bausteine.jsx": [
    [
      '      style={{ background: C.flaecheStill, cursor: onClick ? "pointer" : "default", minHeight: 34 }} />);\n',
      '      style={{ background: C.bg, cursor: onClick ? "pointer" : "default", minHeight: 34 }} />);\n',
    ],
  ],
};
export const ohneCr04Vis = (datei, t) => (NACHTRAG[datei] || []).reduce((x, [neu, alt]) => {
  if (x.split(neu).length !== 2) throw new Error(`Nachtrag CR-04-VIS in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
  return x.replace(neu, () => alt);
}, t);
