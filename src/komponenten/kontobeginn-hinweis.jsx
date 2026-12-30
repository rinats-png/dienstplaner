/* Stundenkonto ohne hinterlegten Kontobeginn (E-KONTO-1 C: CENTRIC setzt den Tag nicht selbst): Dort, wo ein Saldo steht,
   sagt ein Hinweis, warum er so ausfallen kann, ab wann gerechnet wird und wer den Tag wo einträgt. Reine Anzeige. */
import { C } from "../farben.js";
import { Btn } from "../ui/bausteine.jsx";
import { darf } from "../lib/berechtigung.js";
import { fDatum } from "../lib/datum.js";
import { kontoZeitraum } from "../lib/fachlogik.js";
import { betriebAnsichtErlaubt } from "../app/navigation.js";

/** `person` null: Liste über alle Personen. `ym`: Monat, dessen Saldo gezeigt wird. */
export function KontobeginnHinweis({ sitz, akt, person = null, ym, onWeg, style }) {
  const m = sitz.mandant;
  const z = kontoZeitraum(m, person, ym);
  if (z.kontobeginn || !z.begonnen) return null;
  const setzt = darf(sitz, "org.edit");
  const kannNavigieren = !!(akt && typeof akt.mitteilungAnsehen === "function");
  const ab = z.eintritt ? `dem Eintritt am ${fDatum(z.eintritt)}` : `dem ${fDatum(z.ab)}`;
  return (
    <div data-vermerk="saldo-ohne-kontobeginn" role="note" style={{ margin: "0 0 16px", padding: "10px 12px",
      border: `1px solid ${C.warn}`, borderRadius: "var(--v4-r-klein)", color: C.text, fontSize: 13.5, lineHeight: 1.55, ...style }}>
      <b>Kein Kontobeginn hinterlegt.</b> {person ? "Gerechnet wird" : "Die Stundenkonten rechnen"} ab {ab}
      {!person && " (bei späterem Eintritt ab dem Eintritt)"}
      {z.jahresanfang && z.jahresanfang.art === "uebertrag" ? ", dazu kommt der Übertrag aus dem Vorjahr" : ""}.
      {" "}Zeiten aus den Wochen, bevor der Betrieb mit CENTRIC gearbeitet hat, können deshalb als Minusstunden erscheinen.{" "}
      {setzt
        ? "Den Tag legst du unter Betrieb → Standorte und Schalter → „Beginn der Stundenkonten“ fest."
        : "Den Tag trägt die Organisationsleitung ein."}
      {setzt && betriebAnsichtErlaubt(sitz) && kannNavigieren && (
        <div style={{ marginTop: 8 }}>
          <Btn size="sm" onClick={() => { if (onWeg) onWeg(); akt.mitteilungAnsehen("betrieb"); }}>Kontobeginn festlegen</Btn>
        </div>)}
    </div>);
}
