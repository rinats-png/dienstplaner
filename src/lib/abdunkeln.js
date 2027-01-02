/* V4-Tokens Version 2 (Designreferenz 2026-12-03): der helle Seitengrund ist mit #d9e4e8 deutlich dunkler als zuvor
   (#f0f3ed). Dienstfarben, die als Schrift direkt auf dem Grund stehen (etwa die Legende unter dem Monatsplan), fielen
   dort unter 4,5:1 (WCAG 1.4.3). Gegenstück zu `aufhellenBis` in lesbar.js: die Farbe wird zum Schwarz hin abgedunkelt,
   bis sie auf `grund` `mindest` erreicht. Reicht sie schon, bleibt sie unverändert. Nur Darstellung. */
import { kontrastVon } from "../gestalt/lesbar.js";
import { V4_FARBEN } from "../v4/tokens.js";
import { dunkelAktiv } from "../farben.js";

const HEX6 = /^#[0-9a-f]{6}$/i;

/* Geprüft wird nicht nur gegen `grund`, sondern gegen die eigene Tönung der Farbe darüber (Deckkraft 0x22/255, die
   kräftigste Tönung, auf der Karten und Zellen eine Dienstfarbe als Schrift tragen, etwa `${farbe}0E` … `${farbe}22`).
   Anlass (W2-Volllauf, Basis 515db26c): „Dein Dienst heute“ stand als lesbar(#7C3AED) = #7a39e8 auf der Karte
   `${farbe}0E` über dem Grund und erreichte dort nur 4,21:1, obwohl die Farbe auf dem reinen Grund 4,5:1 erreichte.
   Die Tönung ist immer dunkler als der helle Grund, die Prüfung also strenger. */
const TOENUNG = 0x22 / 255;
const mische = (farbe, grund, a) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(farbe.slice(i, i + 2), 16) * a
  + parseInt(grund.slice(i, i + 2), 16) * (1 - a)).toString(16).padStart(2, "0")).join("");

/* Gemerkt: Der Monatsplan fragt je Zelle nach denselben wenigen Farben. Reine Funktion der drei Angaben (FIFO-Obergrenze). */
export const GEMERKT_MAX = 512;
const gemerkt = new Map();
export function abdunkelnBis(farbe, grund, mindest = 4.5) {
  const k = `${farbe}|${grund}|${mindest}`;
  let ton = gemerkt.get(k);
  if (ton === undefined) {
    ton = rechne(farbe, grund, mindest);
    if (gemerkt.size >= GEMERKT_MAX) gemerkt.delete(gemerkt.keys().next().value);
    gemerkt.set(k, ton);
  }
  return ton;
}
function rechne(farbe, grund, mindest) {
  if (!HEX6.test(farbe) || !HEX6.test(grund)) return farbe;
  const unten = mische(farbe, grund, TOENUNG);
  if (kontrastVon(farbe, unten) >= mindest) return farbe;
  const f = [1, 3, 5].map((i) => parseInt(farbe.slice(i, i + 2), 16));
  const hex = (t) => "#" + f.map((v) => Math.round(v * (1 - t)).toString(16).padStart(2, "0")).join("");
  for (let t = 0.02; t < 1; t += 0.02) { const c = hex(t); if (kontrastVon(c, unten) >= mindest) return c; }
  return hex(1);
}

/* V4-Tokens Version 3 (Designreferenz 2026-12-03): Schichtfarben Früh/Spät/Nacht der Referenz (--f/--s/--n, je mit -bg).
   Dienstfarben sind Daten des Betriebs. Nur die Standardfarben der Vorlagen (lib/fachlogik.js: Früh #1D4ED8, Spät
   #B03A0A, Nacht #7C3AED; dazu die hellen Referenztöne selbst) zeigt die Oberfläche in den Schichttönen des aktiven
   Erscheinungsbildes; jede vom Betrieb gewählte Farbe bleibt, wie sie ist. Gespeicherte Daten ändern sich nicht
   (Planrechnung und ihre Golden-Messungen bleiben unberührt). */
const SCHICHT_STANDARD = Object.freeze({
  "#1d4ed8": "frueh", "#1f4e99": "frueh",
  "#b03a0a": "spaet", "#8a420c": "spaet",
  "#7c3aed": "nacht", "#463696": "nacht",
});
const schichtSchluessel = (farbe) => (typeof farbe === "string" ? SCHICHT_STANDARD[farbe.toLowerCase()] : undefined);
const thema = () => (dunkelAktiv() ? "dunkel" : "hell");

/** Schrift-/Kantenton einer Dienstfarbe: Standardfarbe -> Schichtton der Referenz, sonst unverändert. */
export const schichtTon = (farbe) => { const s = schichtSchluessel(farbe); return s ? V4_FARBEN[thema()][s] : farbe; };

/** Fläche einer Planzelle: Standardfarbe -> Schichtfläche der Referenz, sonst die Tönung `${farbe}${deckkraft}`. */
export const schichtFlaeche = (farbe, deckkraft = "1C") => {
  const s = schichtSchluessel(farbe); return s ? V4_FARBEN[thema()][`${s}Flaeche`] : `${farbe}${deckkraft}`;
};
