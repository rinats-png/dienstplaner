/* V4-Tokens Version 2 (Designreferenz des Betreibers, 2026-12-03): Instrument Sans statt Inter.
   Belegte Anforderungsänderung für die Rückrechnungen der V4-3b-Prüfungen (Querschnitt 1/2, Einstieg, Selbsttest):
   Die festgeschriebenen Dateien tragen die Schriftfamilie als Zeichenkette (src/ui/schriftart.js, src/main.jsx,
   src/startbild.jsx, src/pruefung.jsx). Vor dem Prüfsummenvergleich mit der Basis wird nur dieser Familienname
   zurückgesetzt; jede andere Abweichung fällt weiter über die Prüfsumme auf. Die Zeilenzahl ändert sich nicht. */
export const SCHRIFT_NEU = "'Instrument Sans', -apple-system";
export const SCHRIFT_ALT = "Inter, -apple-system";

/* Zweite belegte Änderung derselben Anforderung: der helle Seitengrund #d9e4e8 (Tokens V2) ist dunkler als zuvor;
   Dienstfarben als Schrift direkt auf dem Grund (Legende unter dem Monatsplan) fielen unter 4,5:1 (axe in
   e2e/v4-visuell.spec.mjs). `lesbar` in src/ui/thema.js dunkelt sie hell deshalb über src/lib/abdunkeln.js ab.
   Zurückgesetzt werden genau diese drei Stellen (Import in derselben Zeile, damit die Zeilenzahl bleibt; Kommentarsatz;
   Rückgabe in beiden Zweigen; seit Version 3 dort auch schichtTon). */
export const THEMA_NACHTRAG = Object.freeze([
  ['import { aufhellenBis } from "../gestalt/lesbar.js"; import { abdunkelnBis, schichtTon } from "../lib/abdunkeln.js";\n',
    'import { aufhellenBis } from "../gestalt/lesbar.js";\n'],
  ["Hell bleibt sie, wie sie ist, solange sie auf C.bg reicht; Standard-Schichtfarben in Referenztönen (lib/abdunkeln.js). */",
    "Im hellen Erscheinungsbild bleibt die Farbe, wie sie ist. */"],
  ["? aufhellenBis(aufhellenBis(schichtTon(farbe), C.flaeche, mindest), C.flaecheStill || C.flaeche, mindest) : abdunkelnBis(schichtTon(farbe), C.bg, mindest));",
    "? aufhellenBis(aufhellenBis(farbe, C.flaeche, mindest), C.flaecheStill || C.flaeche, mindest) : farbe);"],
  /* Dritte belegte Änderung (V4-Tokens Version 3, Schichtfarben der Referenz --f/--s/--n): die Planzelle in
     src/ui/bausteine.jsx zeigt Standard-Dienstfarben in Schichtton und Schichtfläche (src/lib/abdunkeln.js).
     Zurückgesetzt: Import (in derselben Zeile) und der Ausdruck für Fläche und Schrift. */
  ['import { istDunkel, lesbar, NUM } from "./thema.js"; import { schichtTon, schichtFlaeche } from "../lib/abdunkeln.js";\n',
    'import { istDunkel, lesbar, NUM } from "./thema.js";\n'],
  ["background: schichtFlaeche(da.farbe), color: planzellenSchrift(schichtTon(da.farbe), 5.4),",
    "background: `${da.farbe}1C`, color: planzellenSchrift(da.farbe, 5.4),"],
]);

/** Quelltext mit dem alten Familiennamen und ohne den Grund-Nachtrag in thema.js (nur für den Vergleich mit der Basis). */
export const ohneSchriftNachtrag = (text) => THEMA_NACHTRAG.reduce(
  (t, [neu, alt]) => t.split(neu).join(alt), text.split(SCHRIFT_NEU).join(SCHRIFT_ALT));
