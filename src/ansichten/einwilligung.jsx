/* ==========================================================================
   ZUSTIMMUNG ZU DEN RECHTSTEXTEN — gemeinsame Bausteine der öffentlichen Anlage (SELBSTSTART-1, Option B)

   Wer sich öffentlich anlegt (Konto registrieren, Selbst starten), sieht die Rechtstexte und muss sie ausdrücklich
   annehmen. Diese Datei hat nur Darstellung und eine reine Prüffunktion; entschieden wird im Server
   (server/lib/einwilligung.mjs), der die Zustimmung nur für den freigegebenen Stand annimmt.

   - rechtstexteFreigegeben: Solange ein Pflichttext noch Platzhalter oder den Entwurfsstatus trägt (hatPlatzhalter),
     bietet die Oberfläche die Anlage gar nicht erst an. Das ist die zweite Sicherung neben dem Server.
   - EinwilligungFeld: Kästchen mit Beschriftung, zwei Schaltflächen zum Lesen der Texte, Fehlermeldung als Hinweis.
   ========================================================================== */
import { C } from "../farben.js";
import { RECHTSTEXTE, hatPlatzhalter } from "../rechtstexte.jsx";
import { RECHTSTEXTE_PFLICHT } from "../lib/rechtstext-stand.js";

/**
 * Sind alle Pflichttexte vorhanden und ohne Platzhalter oder Entwurfsstatus?
 * @param {{id: string, text: string}[]} [texte]
 * @param {readonly string[]} [pflicht]
 */
export function rechtstexteFreigegeben(texte = RECHTSTEXTE, pflicht = RECHTSTEXTE_PFLICHT) {
  return pflicht.every((id) => {
    const t = texte.find((x) => x.id === id);
    return !!t && typeof t.text === "string" && t.text.trim() !== "" && !hatPlatzhalter(t.text);
  });
}

const NAME = { agb: "Allgemeine Geschäftsbedingungen", datenschutz: "Datenschutzerklärung" };
/* Im Satz „Ich habe die …“ steht der Akkusativ. */
const IM_SATZ = { agb: "Allgemeinen Geschäftsbedingungen", datenschutz: "Datenschutzerklärung" };

const lesenStil = (F) => ({ border: "none", background: "transparent", color: F.accent, fontFamily: "inherit",
  fontSize: 13.5, fontWeight: 600, cursor: "pointer", padding: "6px 0", minHeight: 24, textDecoration: "underline" });

/**
 * @param {{F?: any, id?: string, angenommen: boolean, onAendern: (b: boolean) => void, fehler?: string|null,
 *   onLesen: (id: string) => void, pflicht?: readonly string[]}} p
 */
export function EinwilligungFeld({ F = C, id = "einwilligung", angenommen, onAendern, fehler = null, onLesen,
  pflicht = RECHTSTEXTE_PFLICHT }) {
  return (
    <div data-einwilligung="" style={{ marginTop: 14 }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
        <input id={id} type="checkbox" checked={angenommen} onChange={(e) => onAendern(e.target.checked)}
          aria-required="true" aria-invalid={fehler ? "true" : undefined}
          aria-describedby={fehler ? `${id}-fehler` : undefined}
          style={{ width: 20, height: 20, marginTop: 1, accentColor: F.accent, cursor: "pointer", flexShrink: 0 }} />
        <label htmlFor={id} style={{ fontSize: 13.5, lineHeight: 1.5, color: F.text, cursor: "pointer" }}>
          Ich habe die {pflicht.map((t) => IM_SATZ[t] || t).join(" und die ")} gelesen und nehme sie an.
        </label>
      </div>
      <div style={{ display: "flex", gap: 18, flexWrap: "wrap", marginLeft: 30 }}>
        {pflicht.map((t) => (
          <button key={t} type="button" aria-haspopup="dialog" onClick={() => onLesen(t)} style={lesenStil(F)}>
            {NAME[t] || t} lesen</button>))}
      </div>
      {fehler && <div id={`${id}-fehler`} role="alert"
        style={{ marginTop: 6, marginLeft: 30, fontSize: 13, color: F.danger, lineHeight: 1.45 }}>{fehler}</div>}
    </div>);
}
