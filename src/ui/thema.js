/* Gemeinsame Quelle für Darstellungsmodus und Lesbarkeit (aus src/App.jsx herausgelöst, WP-39).
   Der Modus lebt hier genau einmal; App.jsx setzt ihn über dunkelSetzen(), alle Bausteine lesen ihn über istDunkel(). */
import { C } from "../farben.js";
import { aufhellenBis } from "../gestalt/lesbar.js"; import { abdunkelnBis, schichtTon } from "../lib/abdunkeln.js";

let _dunkel = false;
export const istDunkel = () => _dunkel;
export const dunkelSetzen = (dunkel) => { _dunkel = !!dunkel; };

/* Dienstarten: entsättigte Tönungen mit dünner Akzentlinie — keine Farbflächen. */
export const TON = (farbe, staerke = 1) => ({
  background: `${farbe}${staerke > 1 ? "1F" : "12"}`,
  borderLeft: `2.5px solid ${lesbar(farbe, 3)}`,
});

/** Farben von Dienstarten und Einheiten sind Daten, gewählt für hellen Grund. Als Schrift
 *  oder Kante auf dem dunklen Kartengrund werden sie aufgehellt (nur Darstellung, siehe
 *  gestalt/lesbar.js). Hell bleibt sie, wie sie ist, solange sie auf C.bg reicht; Standard-Schichtfarben in Referenztönen (lib/abdunkeln.js). */
/* Gegen beide Kartenflächen geprüft: auf `flaecheStill` (karte-still) ist der Grund heller als auf `flaeche`. */
export const lesbar = (farbe, mindest = 4.5) => (istDunkel()
  ? aufhellenBis(aufhellenBis(schichtTon(farbe), C.flaeche, mindest), C.flaecheStill || C.flaeche, mindest) : abdunkelnBis(schichtTon(farbe), C.bg, mindest));

export const NUM = { fontVariantNumeric: "tabular-nums", fontFeatureSettings: "'tnum'" };
