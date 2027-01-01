/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useMemo } from "react";
import { H1, Card, CardHead, Lab, Leer, klickbar, Pill } from "../ui/bausteine.jsx";
import { feiertag } from "../../server/lib/feiertage.mjs";
import { einheitAm, landFuerEinheit } from "../../server/lib/fachpruefung.mjs";
import { fKurz, heute, DOW } from "../lib/datum.js";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { dow, montag } from "../regelwerk.js";
import { Zelle } from "../ui/leisten.jsx";
import { bereitschaftsplan } from "../lib/fachlogik.js";
import { darf } from "../lib/berechtigung.js";
import { BereitschaftUebersicht } from "../komponenten/uebersichten.jsx";

/* ============================== BEREITSCHAFT ========================== */
export function Bereitschaft({ sitz, akt, oeffneTag }) {
  const m = sitz.mandant;
  /* Ab Montag dieser Woche: die Tageskarten zeigen die ganze Woche (Referenz 11), die Liste drei Wochen. */
  const ab = montag(heute());
  const plan = useMemo(() => bereitschaftsplan(m, ab, 21), [m, ab]);
  const darfEinteilen = darf(sitz, "plan.edit.all") || darf(sitz, "plan.edit.unit");
  if (!plan) return (
    <div className="plan-kompakt br-kompakt">
      <H1 rubrik="Planung" sub="Wer ist erreichbar und wer ist Rückfallebene. Rufbereitschaft zählt anteilig auf die Arbeitszeit und unterbricht die Ruhezeit nicht.">
        Bereitschaft</H1>
      <Card>
        <Leer titel="Keine Rufbereitschaft eingerichtet"
          text={'Lege unter Dienstarten eine Dienstart mit dem Kennzeichen „Rufbereitschaft" an. Sie wird anteilig auf die Arbeitszeit angerechnet und unterbricht die Ruhezeit nicht.'} />
      </Card>
    </div>);

  return (
    <div className="plan-kompakt br-kompakt">
      <H1 rubrik="Planung" sub="Wer ist erreichbar und wer ist Rückfallebene. Rufbereitschaft zählt anteilig auf die Arbeitszeit und unterbricht die Ruhezeit nicht.">
        Bereitschaft</H1>
      <BereitschaftUebersicht m={m} plan={plan} ab={ab} darfEinteilen={darfEinteilen} oeffneTag={oeffneTag} />
      <Card>
        <CardHead right={<Lab>Erreichbar und Rückfallebene</Lab>}>Die nächsten drei Wochen</CardHead>
        {plan.tage.map((t, i) => {
          const p0 = t.eintraege.flatMap((x) => x.personen || [])[0] || null;
          const fei = feiertag(t.datum, landFuerEinheit(m, p0 ? einheitAm(p0, t.datum) : ((sitz.person && sitz.person.bereich && sitz.person.bereich !== "ALLE") ? sitz.person.bereich : (Array.isArray(m.einheiten) && m.einheiten.length === 1 && m.einheiten[0] ? m.einheiten[0].id : undefined))));
          return (
            /* WP-40 (WCAG 2.5.3): kein eigener Name; die Zeile heißt, was sichtbar in ihr steht (Tag, Einträge). */
            <div key={t.datum} className="row" {...klickbar(() => oeffneTag(t.datum))}
              style={{ display: "flex", alignItems: "center", gap: 16, padding: "13px 22px", cursor: "pointer",
                borderBottom: i < plan.tage.length - 1 ? `1px solid ${C.lineSoft}` : "none",
                background: t.datum === heute() ? C.accentLight : undefined, flexWrap: "wrap" }}>
              <div style={{ minWidth: 116 }}>
                <div style={{ fontSize: 13.5, fontWeight: t.datum === heute() ? 700 : 500, ...NUM }}>
                  {DOW[dow(t.datum)]} {fKurz(t.datum)}</div>
                {fei && <div style={{ fontSize: 11.5, color: C.danger }}>Feiertag</div>}
              </div>
              {t.eintraege.map((e) => (
                <div key={e.da.id} style={{ flex: 1, minWidth: 210, display: "flex", alignItems: "center", gap: 11 }}>
                  <Zelle da={e.da} size={26} />
                  {e.personen.length === 0
                    ? <Pill size="sm" tone="danger">nicht besetzt</Pill>
                    : <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        {e.personen.map((p, k) => (
                          <Pill key={p.id} size="sm" tone={k === 0 ? "accent" : "neutral"}>
                            {k === 0 ? "" : "Rückfall: "}{p.nachname}</Pill>))}
                      </div>}
                </div>))}
            </div>);
        })}
      </Card>
    </div>);
}
