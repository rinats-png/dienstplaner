/* ==========================================================================
   ICONS — Brücke auf das zentrale Tabler Outline Icon-System (src/icons/)

   Alle bestehenden <Icon n="…" />-Aufrufe in der Anwendung bleiben vollständig
   kompatibel und rendern ab sofort einheitliche, lokal gebündelte, tree-shaken
   Tabler Outline Icons (MIT, src/icons/LICENSE-TABLER-MIT.txt). Keine CDNs,
   keine Icon-Fonts, keine Textzeichen. Farbe immer aus `currentColor`.
   Ein Icon trägt nie die einzige Information: Zierde ist aria-hidden.
   ========================================================================== */
import { CentricIcon } from "../icons/CentricIcon.jsx";
import { ICON_ALIAS } from "../icons/register.js";

/** Bewährter Satz bekannter CENTRIC-Icon-Namen (alle auf Tabler Outline abgebildet). */
export const ICON_NAMEN = [
  "raster", "kalender", "pruefliste", "personen", "saeulen", "zahnrad",
  "suche", "plus", "haken", "kreis-haken", "kreis-leer", "pfeil-rechts",
  "chevron-links", "chevron-rechts", "chevron-unten", "chevron-oben",
  "mehr", "warnung", "info", "schloss", "laden", "export", "stift", "tausch",
  "glocke", "sonne", "mond", "heute", "brief", "abmelden", "menue", "filter",
  "uhr", "person", "griff", "notruf", "fahrzeug", "schluessel", "buch",
  "rettungsring", "schild", "nadel", "stern", "x", "rueckgaengig",
  "euro", "rechner", "tarif", "krank", "haus", "regler", "offline",
];

/**
 * @param {object} props
 * @param {string} props.n Name aus dem Satz (ICON_NAMEN), Alias oder Tabler-Name
 * @param {number} [props.size=18] Kantenlänge in Pixeln
 * @param {number} [props.strokeWidth=1.7] Strichstärke
 * @param {object} [props.style]
 * @param {string} [props.className]
 */
export function Icon({ n, size = 18, strokeWidth = 1.7, style, className }) {
  const ziel = ICON_ALIAS[n] || n;
  return (
    <CentricIcon
      name={ziel}
      size={size}
      strokeWidth={strokeWidth}
      style={style}
      className={className}
    />
  );
}
export default Icon;
