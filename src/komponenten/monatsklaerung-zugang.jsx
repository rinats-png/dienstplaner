/* W15-A: Direktzugriff auf die Monatsklärung (CENTRIC_LOHN_KLAERUNG=true) aus der Lohnausgabe heraus.
   Ohne den Merker `klaerung` des Servers oder ohne `org.edit` zeichnet die Komponente nichts.
   Rechnet und prüft nichts selbst — zeigt den aktuellen Stand des Monats und führt entweder zu den Stempelbefunden
   oder öffnet die bestehende Komponente MonatsKlaerung direkt an Ort und Stelle. Keine Inline-Stile, keine Farb-/Formliterale. */
import { useState } from "react";
import { darf } from "../lib/berechtigung.js";
import { lohnSchalter } from "../lib/lohn-schalter.js";
import { monatText, KLAERUNG_ERGEBNISSE } from "../../server/lib/monatsabschluss.mjs";
import { MonatsKlaerung, klaerungAnlassText } from "../ansichten/monatsklaerung.jsx";
import { Seitenkarte } from "../gestalt/ansichten.jsx";
import { Btn } from "../ui/bausteine.jsx";

/**
 * @param {{ sitz: any, ym: string, akt?: { monatKorrektur?: (aktion: string, monat: string, extra?: object) => Promise<any> } | null, onOeffneKlaerung?: () => void }} p
 */
export function MonatsKlaerungZugang({ sitz, ym, akt = null, onOeffneKlaerung }) {
  const [direktOffen, setDirektOffen] = useState(false);
  if (!ym || !lohnSchalter("klaerung") || !darf(sitz, "org.edit")) return null;
  const m = sitz && sitz.mandant;
  const e = m && m.monatsabschluss && typeof m.monatsabschluss[ym] === "object" ? m.monatsabschluss[ym] : null;
  const k = e && e.klaerung && typeof e.klaerung === "object" ? e.klaerung : null;
  const abgeschlossen = !!e && e.abgeschlossen === true;
  const anlaesse = k && Array.isArray(k.anlaesse) ? k.anlaesse.map(klaerungAnlassText).join(", ") : "";
  const direktMoeglich = abgeschlossen && !!akt && typeof akt.monatKorrektur === "function";

  const statusText = k && k.status === "offen"
    ? `Status: offen (${anlaesse || "Anlass vom Server festgehalten"}). Der Vorgang dokumentiert nur; maßgeblich bleibt der bestätigte Export.`
    : k
      ? `Status: geschlossen (${KLAERUNG_ERGEBNISSE[k.ergebnis] || k.ergebnis}${anlaesse ? `, ${anlaesse}` : ""}).`
      : abgeschlossen
        ? "Kein Klärungsvorgang eröffnet. Eröffnen geht nur bei einem vom Server festgestellten Anlass (z. B. Abweichung vom bestätigten Export)."
        : "Der Monat ist noch offen. Ein Klärungsvorgang lässt sich erst nach dem Monatsabschluss öffnen.";

  return (
    <div data-monatsklaerung-zugang>
      <Seitenkarte
        titel={`Monatsklärung — ${monatText(ym)}`}
        sub={statusText}
        rechts={(
          <div>
            {typeof onOeffneKlaerung === "function" && (
              <Btn size="sm" onClick={onOeffneKlaerung}>Zu den Stempelbefunden</Btn>
            )}
            {direktMoeglich && (
              <Btn
                size="sm"
                kind={k && k.status === "offen" ? "primary" : "plain"}
                aria-expanded={direktOffen}
                onClick={() => setDirektOffen((offen) => !offen)}
              >
                {direktOffen ? "Klärungsvorgang ausblenden" : "Klärungsvorgang hier öffnen"}
              </Btn>
            )}
          </div>
        )}
      >
        {direktOffen && direktMoeglich && (
          <MonatsKlaerung key={`mk-lohn-${m.id}-${ym}`} sitz={sitz} ym={ym} akt={akt} />
        )}
      </Seitenkarte>
    </div>
  );
}
