/* E-14 (Betreiberentscheidung 03.12.2026): Resturlaub-Hinweise — Band für Berechtigte und Betriebseinstellung.
   Die Regeln stehen in src/lib/zustellung.js (urlaubshinweisAblauf) und am Server in server/lib/resturlaub-hinweise.mjs. */
import { darf } from "../lib/berechtigung.js";
import { Card, CardHead, Pill, Btn } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { fDatum } from "../lib/datum.js";
import { Icon } from "../gestalt/icons.jsx";
import { resturlaubModus, RESTURLAUB_AUS_HINWEIS } from "../lib/zustellung.js";
import { einstellungVon } from "../../server/lib/urlaubsfristen.mjs";
import "../crystal15/crystal-formen.css";

/** Bei Resturlaub und Fristen sieht die Planung die Urlaubskonten nicht; fällige Hinweise entstehen dann nur bei der Leitung. */
export const NUR_BEI_LEITUNG = "Der Betrieb führt Resturlaub und Fristen: Fällige Hinweise für andere Beschäftigte entstehen nur, wenn sich die Leitung anmeldet. Die Planung sieht deren Urlaubskonten nicht.";

/** Band „N Hinweise fällig – Jetzt verschicken“ (Modus „nach Bestätigung“). Verschickt erst auf Klick. */
export function ResturlaubBand({ anzahl, onVerschicken }) {
  if (!anzahl) return null;
  return (
    <Card className="c15f-hinweis-kompakt noprint" role="status" style={{ padding: "6px 12px", marginBottom: 10, background: C.accentLight, display: "flex", gap: 8, alignItems: "center" }}>
      <span aria-hidden="true" style={{ display: "inline-flex", flexShrink: 0, color: C.accent }}><Icon n="warnung" size={15} /></span>
      <div className="c15f-hinweis-titel" style={{ flex: "1 1 0", minWidth: 0, fontSize: 12.5, lineHeight: 1.3 }}>
        <strong>{anzahl} {anzahl === 1 ? "Hinweis" : "Hinweise"} zum Resturlaub fällig.</strong>
        <details className="c15f-hinweis-details">
          <summary>Details</summary>
          <p className="c15f-hinweis-text">Beschäftigte mit offenem Urlaub müssen rechtzeitig auf einen möglichen Verfall hingewiesen werden. CENTRIC lässt keinen Urlaub automatisch verfallen.</p>
        </details>
      </div>
      <Btn kind="primary" size="sm" onClick={onVerschicken}>Jetzt verschicken</Btn>
    </Card>);
}

/** WP-48 Frühwarnung: Größe des Bestands. Der Server schickt `bestandGroesse` erst ab der Schwelle und nur an Leitung,
    Planung und Betreiber (server/lib/bestandgroesse.mjs, docs/acc45/WP48-TEILSPEICHERUNG.md). Sperrt nichts. */
export function BestandGroesseHinweis({ groesse }) {
  if (!groesse || !groesse.warnung) return null;
  const kritisch = groesse.prozent >= 100;
  return (
    <Card className="noprint" style={{ padding: "12px 16px", marginBottom: 14, background: kritisch ? C.dangerLight : C.warnLight, fontSize: 13.5, lineHeight: 1.5 }}>
      <div role={kritisch ? "alert" : "status"} style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
        <span aria-hidden="true" style={{ display: "inline-flex", flexShrink: 0, marginTop: 2, color: kritisch ? C.danger : C.warn }}><Icon n="warnung" size={16} /></span>
        <div>
          <strong>{kritisch ? "Der Datenbestand hat die Speichergrenze erreicht."
            : `Der Datenbestand nähert sich der Speichergrenze (${groesse.prozent} %).`}</strong>{" "}
          {kritisch ? "Planänderungen können abgelehnt werden. " : "Ab 100 % können Planänderungen abgelehnt werden. "}
          Bitte melde dich bei uns. Du kannst weiterarbeiten.
        </div>
      </div>
    </Card>);
}

const TEXT = {
  bestaetigung: "Nach Bestätigung: Leitung und Planung sehen ein Band mit den fälligen Hinweisen und verschicken sie selbst.",
  automatisch: "Automatisch: Beim Öffnen durch Leitung oder Planung gehen fällige Hinweise ohne Rückfrage hinaus (je Person einmal im Jahr).",
  aus: RESTURLAUB_AUS_HINWEIS,
};
const NAME = { bestaetigung: "nach Bestätigung", automatisch: "automatisch", aus: "aus" };

/** Betriebseinstellung „Resturlaub-Hinweise“: schalten nur mit org.edit; Wann und Wer setzt der Server. */
export function ResturlaubSchalter({ sitz, akt }) {
  const e = sitz.mandant.einstellungen || {};
  const modus = resturlaubModus(sitz.mandant);
  const darfSchalten = darf(sitz, "org.edit");
  const durch = e.resturlaubHinweiseVon
    ? (sitz.mandant.personen.find((x) => String(x.id) === String(e.resturlaubHinweiseVon)) || {}) : null;
  return (
    <Card style={{ marginBottom: 20 }}>
      <CardHead right={<Pill tone={modus === "aus" ? "warn" : "ok"}>{NAME[modus]}</Pill>}>Resturlaub-Hinweise</CardHead>
      <div style={{ padding: 22, fontSize: 13.5, color: C.dim, lineHeight: 1.55, maxWidth: 760 }}>
        Ab Oktober weist CENTRIC Beschäftigte mit offenem Urlaub auf einen möglichen Verfall zum Jahresende hin. CENTRIC lässt keinen Urlaub automatisch verfallen.
        <div style={{ marginTop: 10, color: modus === "aus" ? C.warn : C.dim }}>{TEXT[modus]}{modus !== "aus" && einstellungVon(sitz.mandant) ? ` ${NUR_BEI_LEITUNG}` : ""}</div>
        {e.resturlaubHinweiseAm && (
          <div style={{ marginTop: 10, ...NUM }}>Zuletzt geändert am {fDatum(String(e.resturlaubHinweiseAm).slice(0, 10))}
            {durch && (durch.vorname || durch.nachname) ? ` von ${`${durch.vorname || ""} ${durch.nachname || ""}`.trim()}` : ""}.</div>)}
        {darfSchalten && (
          <div style={{ marginTop: 14, display: "flex", gap: 8, flexWrap: "wrap" }}>
            {["bestaetigung", "automatisch", "aus"].filter((x) => x !== modus).map((x) => (
              <Btn key={x} onClick={() => akt.setzeResturlaubModus(x)}>{`Auf „${NAME[x]}“ stellen`}</Btn>))}
          </div>)}
      </div>
    </Card>);
}
