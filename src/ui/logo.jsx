/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { Marke } from "../marke.jsx";


/* ==========================================================================
   MARKE — CENTRIC
   Das C-Zeichen kommt aus marke.jsx; hier bleibt nur der alte Name Logo()
   für die Aufrufer. Die Markenfarben sind fest; `hell` (dunkler Grund) fügt nur den feinen Rand hinzu.
   ========================================================================== */
export function Logo({ size = 40, hell = false }) {
  /* hell = auf dunklem Grund (Seitenleiste): die Marke bekommt ihren feinen Rand (marke.jsx, kante). */
  return <Marke size={size} kante={hell} aria-hidden={undefined} role="img" aria-label="CENTRIC" />;
}
