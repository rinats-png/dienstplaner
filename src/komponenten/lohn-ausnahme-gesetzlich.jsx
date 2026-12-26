/* W15-A: Oberfläche für den Ausnahmeweg bei gesetzlichen Berichtigungen (Nr. 8, CENTRIC_LOHN_AUSNAHME_GESETZLICH).
   Alle Entscheidungen trifft der Server (server/lib/monatsabschluss.mjs, abschliessenSchritte): nur bei genau einer
   freigabeberechtigten Person (sowohl beim Korrekturbeginn als auch heute), nur bei Anlass „gesetzlich“, nicht bei
   eigenen Lohnzeilen und ohne unbekannten Autor. Pflichtbegründung (20–500 Zeichen) wird im Monatsverlauf protokolliert.
   Ohne den Merker `ausnahmeGesetzlich` des Servers zeichnet die Komponente nichts. Keine Inline-Stile, keine Farb-/Formliterale. */
import { useState } from "react";
import { darf } from "../lib/berechtigung.js";
import { lohnSchalter } from "../lib/lohn-schalter.js";
import { monatText, OHNE_ZWEITE_FREIGABE_GRUND } from "../../server/lib/monatsabschluss.mjs";
import { Seitenkarte } from "../gestalt/ansichten.jsx";
import { Btn, Field, Inp } from "../ui/bausteine.jsx";

/**
 * @param {{ sitz: any, ym: string, akt: { monatAbschliessen?: (monat: string, extra?: object) => Promise<boolean> } | null }} p
 */
export function AusnahmeGesetzlichAbschluss({ sitz, ym, akt }) {
  const [offen, setOffen] = useState(false);
  const [grund, setGrund] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  if (!ym || !akt || typeof akt.monatAbschliessen !== "function" || !lohnSchalter("ausnahmeGesetzlich") || !darf(sitz, "org.edit")) return null;
  const m = sitz && sitz.mandant;
  const e = m && m.monatsabschluss && typeof m.monatsabschluss[ym] === "object" ? m.monatsabschluss[ym] : null;
  const kor = e && e.korrektur && typeof e.korrektur === "object" ? e.korrektur : null;
  if (!kor || kor.offen !== true || kor.anlass !== "gesetzlich") return null;

  const getrimmt = grund.trim();
  const laenge = getrimmt.length;
  const gueltig = laenge >= OHNE_ZWEITE_FREIGABE_GRUND.min && laenge <= OHNE_ZWEITE_FREIGABE_GRUND.max;
  const beiBeginnUnpassend = Array.isArray(kor.freigabeBerechtigte) && kor.freigabeBerechtigte.length !== 1;

  const absenden = async () => {
    if (laeuft || !gueltig) return;
    setLaeuft(true);
    try {
      const ok = await akt.monatAbschliessen(ym, { ohneZweiteFreigabe: { grund: getrimmt } });
      if (ok) { setOffen(false); setGrund(""); }
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <div data-vermerk="ausnahme-gesetzlich">
      <Seitenkarte
        still
        titel={`Ausnahmeweg: gesetzliche Berichtigung (${monatText(ym)})`}
        sub="Nur zulässig, wenn es im Betrieb genau eine freigabeberechtigte Person gibt, die Korrektur keine eigenen Lohnzeilen ändert und keine unbekannten Mitwirkenden enthält. Der Server prüft alle Voraussetzungen und protokolliert die Begründung im Verlauf."
        rechts={!offen && !beiBeginnUnpassend && (
          <Btn size="sm" onClick={() => setOffen(true)}>Ohne zweite Freigabe abschließen</Btn>
        )}
      >
        {beiBeginnUnpassend && (
          <p role="status" className="ssub">
            Für diese Korrektur ist der Ausnahmeweg nicht verfügbar, weil beim Beginn nicht genau eine freigabeberechtigte Person festgehalten wurde. Bitte von einer zweiten Person freigeben lassen.
          </p>
        )}
        {offen && !beiBeginnUnpassend && (
          <div>
            <Field
              label="Begründung der gesetzlichen Berichtigung"
              hint={`Pflichtangabe, ${OHNE_ZWEITE_FREIGABE_GRUND.min}–${OHNE_ZWEITE_FREIGABE_GRUND.max} Zeichen (jetzt ${laenge}). Steht mit Zeitpunkt und Person im Monatsverlauf.`}
            >
              <Inp
                value={grund}
                disabled={laeuft}
                maxLength={OHNE_ZWEITE_FREIGABE_GRUND.max}
                onChange={(ev) => setGrund(ev.target.value)}
                placeholder="z. B. Rechtsgrundlage, Bescheid oder Frist der gesetzlichen Berichtigung"
              />
            </Field>
            <div className="skopf">
              <Btn size="sm" kind="primary" disabled={laeuft || !gueltig} onClick={absenden}>
                Gesetzliche Berichtigung abschließen
              </Btn>
              <Btn size="sm" disabled={laeuft} onClick={() => { setOffen(false); setGrund(""); }}>
                Abbrechen
              </Btn>
            </div>
          </div>
        )}
      </Seitenkarte>
    </div>
  );
}
