import { Btn, Lab } from "../ui/bausteine.jsx";
import { NAV_KUNDE, ansichtErlaubt } from "../app/navigation.js";

/* ==========================================================================
   HILFE, REGELBASIERTE SUCHE (Betreiberauftrag 18.12.2026, Paket B3)

   Zwei kleine Bausteine für die Karte „Hilfe durchsuchen“ (src/ansichten/hilfe-frage.jsx):
   - die ehrliche Kennzeichnung, wie die Treffer entstehen (fest hinterlegte Hilfetexte, kein Modell),
   - der Weg zur passenden Ansicht („Team → Personal“) mit „Öffnen“, wenn die Person die Ansicht erreicht.
   Die Texte stehen hier und nicht in HILFE_TEXTE, damit die Querschnittszeile der Oberfläche
   (pruefungen/hilfe-regel-nachtrag.mjs) nur die Einbindung zurückrechnen muss. Entschieden wird im Server:
   „Öffnen“ ist nur Navigation, jede Ansicht prüft ihre Rechte selbst.
   ========================================================================== */

export const HILFE_REGEL_TEXTE = Object.freeze({
  art: "Regelbasierte Suche in den festen Hilfetexten: Es ist kein Modell angebunden. Die Treffer werden nicht formuliert, sondern wörtlich aus den Hilfetexten gezeigt; die Frage verlässt den Server nicht.",
  wo: "Wo finde ich das:",
  oeffnen: "Öffnen",
});

/** Kennung einer Ansicht, die diese Person öffnen darf, sonst null — nach der Navigation der Anwendung. */
export function oeffenbar(ansicht, sitz) {
  if (!sitz || typeof ansicht !== "string") return null;
  const v = NAV_KUNDE.find((x) => x[0] === ansicht);
  return v && ansichtErlaubt(sitz, v[2]) ? ansicht : null;
}

/** Die Zeile zur Art der Suche. Mit angebundenem Modell (`modell`) entfällt sie: dann gilt die Kennzeichnung der Antwort. */
export const HilfeArt = ({ modell = false }) => (modell ? null : <Lab>{HILFE_REGEL_TEXTE.art}</Lab>);

/** Der Weg unter einem Treffer; „Öffnen“ nur mit `gehZu` und für eine erreichbare Ansicht. */
export function HilfeWeg({ weg, gehZu = null, sitz = null }) {
  if (!weg || typeof weg.pfad !== "string") return null;
  return (
    <Lab>{HILFE_REGEL_TEXTE.wo} {weg.pfad}{" "}
      {gehZu && oeffenbar(weg.ansicht, sitz) && (
        <Btn size="sm" type="button" onClick={() => gehZu(weg.ansicht)}>{HILFE_REGEL_TEXTE.oeffnen}</Btn>)}
    </Lab>);
}
