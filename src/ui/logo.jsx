/* WP-39: aus src/App.jsx herausgeloest. Crystal 1.5: unveränderte SVG-Bildmarke aus marke.jsx. */
import { Marke } from "../marke.jsx";
import { dunkelAktiv } from "../farben.js";

/* ==========================================================================
   MARKE — CENTRIC (Crystal 1.5)
   Die Bildmarke kommt als unverändertes <img> aus marke.jsx (kein CSS-Filter,
   kein künstlicher Rahmen nötig). `dunkel` schaltet zwischen centric15-icon
   (Crystal Light) und amber-icon (Midnight Amber).
   ========================================================================== */
export function Logo({ size = 40, hell = false, dunkel }) {
  void hell;
  const istDunkel = dunkel !== undefined ? dunkel : dunkelAktiv();
  return <Marke size={size} dunkel={istDunkel} role="img" alt="CENTRIC" aria-label="CENTRIC" />;
}
