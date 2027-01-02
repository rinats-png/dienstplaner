/* WP-48.8 Lesefenster (src/app/lesefenster.js): sichtbarer Ladezustand, solange die Oberfläche ältere Monate nachlädt.
   Die Anwendung bekommt den Bestand erst vollständig; bis dahin steht im Ladegerüst, was geladen wird. Ohne Nachladen
   (nur bei CENTRIC_BESTAND_FENSTER=aus; Vorgabe ist an) zeigt die Komponente nichts. */
import { useEffect, useState } from "react";
import * as SP from "../speicher.js";
import { fensterText } from "./lesefenster.js";

export function LesefensterStand() {
  const [lage, setLage] = useState(null);
  useEffect(() => { SP.beiLesefenster(setLage); return () => SP.beiLesefenster(null); }, []);
  if (!lage) return null;
  return <p className="lesefenster-stand" role="status" aria-live="polite">{fensterText(lage)}</p>;
}
