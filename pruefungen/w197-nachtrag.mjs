/* ==========================================================================
   Bewusste Abweichung von der Basis der Querschnittszeile (V4-3b Teil 1 und 2): W197 B4 (F33, Opus „ja nach X“, Koordinator).
   Der Betriebsratszugang ohne Person (Antwortfeld `sichtGeltung`) bekam die geführte Tour bei jedem Start von selbst, weil die
   Sitzungsperson eine fremde Person ohne eigenen Tourzustand ist. src/ansichten/tourleiste.jsx zeigt die Leiste dort nur noch,
   wenn die Tour ausdrücklich gestartet ist (lib/tour.js ohnePersonenbezug). Geändert: der Import (ein Name mehr) und
   +2 Zeilen nach der Inhaltsprüfung (Kommentar, Rückgabe null). Kein Stil, kein Radius, keine Farbe, kein Attribut.
   Die Rückrechnung in v4-3b-querschnitt-1.test.js und v4-3b-querschnitt-2.test.js nimmt genau diese Stellen wörtlich zurück
   (je genau einmal, sonst Fehler) und prüft danach weiter byte-gleich zur Basis. Verhalten: pruefungen/w197-b4-alle.test.js.
   ========================================================================== */
export const NACHTRAG_W197_TOUR = Object.freeze([
  ["import { _tour, tourKapitel, tourLaden, tourStand, ohnePersonenbezug } from \"../lib/tour.js\";",
   "import { _tour, tourKapitel, tourLaden, tourStand } from \"../lib/tour.js\";"],
  ["  if (!tour || !punkt || !t) return null;\n  /* W197 (B4): ohne Personenbezug kein Selbststart; nur ausdrücklich gestartet (Einstellungen, offen in dieser Sitzung). */\n  if (ohnePersonenbezug(sitz) && !(p.tour || {}).offen) return null;\n",
   "  if (!tour || !punkt || !t) return null;\n"]]);

export function ohneW197Nachtrag(datei, text) {
  if (datei !== "src/ansichten/tourleiste.jsx") return text;
  return NACHTRAG_W197_TOUR.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("W197-Nachtrag in tourleiste.jsx nicht genau einmal");
    return t.replace(neu, () => alt);
  }, text);
}
