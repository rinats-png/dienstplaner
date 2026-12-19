/* W214 (N-09): Art der Vertretung (Betriebsrat, Personalrat, Mitarbeitervertretung) als Betriebseinstellung.
   Nur sichtbar, wenn der Server das Kennzeichen `sichtVertretungArt` liefert (Schalter CENTRIC_VERTRETUNG_ART); sonst nichts.
   Festlegen darf nur die Leitung (org.edit, serverseitig geprüft); wann und von wem, setzt der Server. Nur die Anzeige der Texte
   folgt der Art; Kennung, Rechte und Preis bleiben. Die Normbezüge der Fachtexte bleiben „fachlich zu prüfen“. */
import { Card, CardHead, Pill, Btn } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { fDatum } from "../lib/datum.js";
import { vertretungsBezeichnung, VERTRETUNG_NEUTRAL } from "../lib/rollen.js";

const ARTEN = [["betriebsrat", "Betriebsrat"], ["personalrat", "Personalrat"], ["mav", "Mitarbeitervertretung"]];

export function VertretungArt({ sitz, akt, nurLesen = false }) {
  const m = sitz.mandant;
  if (!m || m.sichtVertretungArt !== true) return null;
  const a = (m.einstellungen || {}).vertretungArt || {};
  const gesetzt = ARTEN.some(([k]) => k === a.art) ? a.art : null;
  const durch = a.geaendertVon ? (m.personen.find((x) => String(x.id) === String(a.geaendertVon)) || {}) : null;
  return (
    <Card style={{ marginBottom: 20 }}>
      <CardHead right={<Pill tone={gesetzt ? "ok" : undefined}>{vertretungsBezeichnung(m) || VERTRETUNG_NEUTRAL}</Pill>}>
        Art der Vertretung</CardHead>
      <div style={{ padding: 22, fontSize: 13.5, color: C.dim, lineHeight: 1.55, maxWidth: 760 }}>
        Wie heißt die Interessenvertretung der Beschäftigten in deinem Betrieb? Die Texte der Anwendung folgen dieser Angabe.
        Ohne Angabe heißt sie „{VERTRETUNG_NEUTRAL}“. Es ändert sich nur die Bezeichnung, keine Rechte; welche Rechtsgrundlage
        gilt, ist fachlich zu prüfen.
        {a.geaendertAm && (
          <div style={{ marginTop: 10, ...NUM }}>Zuletzt geändert am {fDatum(String(a.geaendertAm).slice(0, 10))}
            {durch && (durch.vorname || durch.nachname) ? ` von ${`${durch.vorname || ""} ${durch.nachname || ""}`.trim()}` : ""}.</div>)}
        {nurLesen ? <div style={{ marginTop: 14 }}>Festlegen und ändern kann nur die Leitung.</div> : <div style={{ marginTop: 14, display: "flex", gap: 8, flexWrap: "wrap" }}>
          {ARTEN.map(([k, t]) => (
            <Btn key={k} kind={gesetzt === k ? "primary" : undefined} onClick={() => akt.setzeVertretungArt(k)}>{t}</Btn>))}
          {gesetzt && <Btn onClick={() => akt.setzeVertretungArt(null)}>Keine Angabe</Btn>}
        </div>}
      </div>
    </Card>);
}
