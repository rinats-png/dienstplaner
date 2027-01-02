/* WP-39: aus src/App.jsx herausgeloest. */
import { planFreigabePflicht, planFreigabeAktiv, entwurfVerbergenFuer, BR_ENTWURF_VERBERGEN } from "../../server/lib/planfreigabe.mjs";
import { Card, CardHead, Pill, Btn, Schalter } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { fDatum } from "../lib/datum.js";
import { darf } from "../lib/berechtigung.js";

/**
 * Planfreigabe als Pflicht (WP-23) und betriebsbezogener Entwurfsfilter für den Betriebsrat
 * (WP-23 Option C, FB1-13). Eingeschaltet (oder sobald ein Monat freigegeben ist) sehen Beschäftigte
 * die Einteilungen eines nicht freigegebenen Monats nicht — sie sehen dort „noch nicht veröffentlicht“.
 * Mit `einstellungen.brEntwurfVerbergen === true` gilt das ebenso für den Betriebsrat. Schalten darf,
 * wer org.edit und plan.publish hat (Leitung); wann und von wem (planFreigabePflicht), setzt der Server.
 */
export function PlanFreigabeSchalter({ sitz, akt }) {
  const m = sitz.mandant;
  const e = m.einstellungen || {};
  const pflicht = planFreigabePflicht(m);
  const wirkt = planFreigabeAktiv(m);
  const brOptIn = e.brEntwurfVerbergen === true;
  const brVerborgen = entwurfVerbergenFuer(m, "betriebsrat");
  /* RB-3 / FB1-02: umlegen nur mit org.edit UND plan.publish (wie der Server in rechte.mjs) — weder Planung noch die Altrolle „kunde" schalten. */
  const kannSchalten = darf(sitz, "org.edit") && darf(sitz, "plan.publish");
  const durch = e.planFreigabePflichtGeaendertVon
    ? (m.personen.find((x) => String(x.id) === String(e.planFreigabePflichtGeaendertVon)) || {}) : null;
  return (
    <Card style={{ marginBottom: 20 }}>
      <CardHead right={<Pill tone={wirkt ? "ok" : "warn"}>{wirkt ? "Entwürfe verborgen" : "Beschäftigte sehen Entwürfe"}</Pill>}>
        Planfreigabe</CardHead>
      <div style={{ padding: 22, fontSize: 13.5, color: C.dim, lineHeight: 1.55, maxWidth: 760 }}>
        Ein Monatsplan ist ein Entwurf, bis er freigegeben wird. Ist die Planfreigabe eingeschaltet, sehen
        Beschäftigte die Einteilungen eines nicht freigegebenen Monats nicht — dort steht „noch nicht
        veröffentlicht“. Heute und frühere Tage zählen nie als Entwurf. Schichtverantwortung, Planung und
        Leitung sehen weiter alles
        {brVerborgen
          ? "; für den Betriebsrat sind Entwürfe derzeit ebenfalls verborgen. "
          : brOptIn && !wirkt
            ? "; für den Betriebsrat ist der Entwurfsschutz eingeschaltet und greift, sobald die Planfreigabe wirkt. "
            : "; der Betriebsrat sieht Entwürfe weiter, sofern der Schalter unten ausgeschaltet ist. "}
        {!pflicht && wirkt && "Die Pflicht ist aus, wirkt aber, weil schon ein Monat freigegeben wurde. "}
        {!wirkt && "Solange sie aus ist und noch kein Monat freigegeben wurde, sehen Beschäftigte auch Entwürfe."}
        {e.planFreigabePflichtGeaendertAm && (
          <div style={{ marginTop: 10, ...NUM }}>Zuletzt geändert am {fDatum(String(e.planFreigabePflichtGeaendertAm).slice(0, 10))}
            {durch && (durch.vorname || durch.nachname) ? ` von ${`${durch.vorname || ""} ${durch.nachname || ""}`.trim()}` : ""}.</div>)}
        {kannSchalten && (
          <div style={{ marginTop: 14 }}>
            <Btn kind={pflicht ? undefined : "primary"} onClick={() => akt.setzePlanFreigabePflicht(!pflicht)}>
              {pflicht ? "Planfreigabe ausschalten" : "Planfreigabe aktivieren"}</Btn>
          </div>)}
        <div style={{ marginTop: 18, paddingTop: 16, borderTop: `1px solid ${C.lineSoft}` }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <strong style={{ color: C.text, fontWeight: 600 }}>Entwürfe vor dem Betriebsrat verbergen</strong>
              <Pill tone={brVerborgen ? "ok" : brOptIn ? "warn" : undefined}>
                {brVerborgen ? "Entwürfe verborgen" : brOptIn ? "erst mit Planfreigabe" : "sieht Entwürfe"}
              </Pill>
            </div>
            {kannSchalten && (
              <Schalter
                an={brOptIn || BR_ENTWURF_VERBERGEN}
                disabled={BR_ENTWURF_VERBERGEN}
                label="Entwürfe vor dem Betriebsrat verbergen"
                onChange={(v) => akt.setzeBrEntwurfVerbergen(v)}
              />)}
          </div>
          <div style={{ marginTop: 8 }}>
            Gilt nur, solange die Planfreigabe wirkt (Pflicht eingeschaltet oder mindestens ein Monat freigegeben).
            Ist dieser Schalter an, erhält der Betriebsrat Entwurfstage nach heute weder in der Planansicht
            (samt Tageszuordnung, Unterdeckung, Planänderungen und Vergaben) noch im Kalender-Feed, im vom Server
            gerechneten Dienst oder in der Betriebsratsauswertung.
            {BR_ENTWURF_VERBERGEN
              ? " Die zentrale Vorgabe blendet Entwürfe für den Betriebsrat unabhängig von diesem Schalter aus."
              : brOptIn && !wirkt
                ? " Der Schalter ist an, wirkt aber erst, sobald die Planfreigabe aktiv ist oder ein Monat freigegeben wurde."
                : ""}
          </div>
        </div>
        {!kannSchalten && (
          <div style={{ marginTop: 14 }}>Umschalten kann nur die Leitung (Organisationsverwaltung und verbindliche Planfreigabe).</div>)}
      </div>
    </Card>);
}
