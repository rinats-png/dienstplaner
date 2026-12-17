/* ==========================================================================
   BRANCHENMODULE IN „PLANEN“ — die Moduloberflächen für Leitung und Planung

   Posten, Bereitschaft, Funktionsbereiche, Bereiche, Rotation, Anlagen und die übrigen Moduloberflächen lagen bisher nur
   unten in „Verwaltung“ → „Betrieb“, hinter allen Stammdaten. Diese Ansicht steht in „Planen“ (Navigation, Recht
   MODULPLAN) und zeigt dieselbe Komponente BranchenModule (kern.jsx) mit denselben Rechten — aber nur mit den Modulen, die im
   Betrieb wirken (zugriff.js planungsModule). Die Zeilen unbenutzter Module und ihre Regelwerke bleiben in „Betrieb“.

   Kein neues Recht und kein neuer Schreibweg: Schalten und Regelwerte nur mit org.edit (Leitung), jede Pflegemaske wie in „Betrieb“;
   der Server prüft jeden Schreibweg. Kein JSX (createElement, wie arbeitsplatz.js): keine Ansichtsdatei im V4-Inventar.
   ========================================================================== */
import { createElement as h } from "react";
import { BranchenModule } from "./kern.jsx";
import { planungsModule } from "./zugriff.js";
import { darf } from "../lib/berechtigung.js";
import { besetzung } from "../lib/fachlogik.js";
import { H1 } from "../ui/bausteine.jsx";

/** Wer im Dienst ist, aus dem vollständigen Plan der Rolle (wie in „Betrieb“). @param {any} m */
export const personenImDienstVon = (m) => (tag, dienstId) => ((besetzung(m, tag) || {})[dienstId] || { personen: [] }).personen;

/** @param {{ sitz: any, akt: any }} props */
export function ModulPlanung({ sitz, akt }) {
  const liste = planungsModule(sitz);
  if (!liste.length)
    return h("div", null, h(H1, { sub: "Kein Branchenmodul wirkt in diesem Betrieb. Module schaltet die Organisationsleitung unter Verwaltung, Betrieb." }, "Branchenmodule"));
  return h("div", null,
    h(H1, { sub: "Die Module, die in diesem Betrieb wirken: Posten, Bereitschaft, Bereiche und weitere, mit Tag und Dienst als Auswahl." }, "Branchenmodule"),
    h(BranchenModule, { sitz, akt, darf: (r) => darf(sitz, r), liste, kontext: { personenImDienst: personenImDienstVon(sitz.mandant) } }));
}
