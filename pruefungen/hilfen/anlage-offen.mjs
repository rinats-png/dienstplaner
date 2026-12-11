/* Vitest-Vorlauf (vite.config.js, test.setupFiles): öffnet die öffentliche Anlage im Prüfprozess (SELBSTSTART-1).
   Im Code ist sie geschlossen (FREIGEGEBENER_STAND = null); die beiden Aufrufe wirken nur unter vitest. Schalter
   (CENTRIC_SELBSTSTART, CENTRIC_PUBLIC_REGISTRATION) bleiben jeder Prüfung selbst überlassen. */
import { standFuerPruefungen } from "../../server/lib/einwilligung.mjs";
import { selbststartGrenzeFuerPruefungen } from "../../server/lib/selbststart-grenze.mjs";

standFuerPruefungen("R3-test");
/* Die Tagesgrenze (Vorgabe 50) soll Prüfungen mit vielen Anlagen nicht stören; die Prüfung der Grenze setzt sie selbst. */
selbststartGrenzeFuerPruefungen(100000);
