/* ==========================================================================
   BETREIBER: GOOGLE GEMINI API LAUFZEITSTATUS (BE-02 § 10, Crystal 1.5)

   Reine Darstellung ohne Geheimnisse, Projekt-IDs oder personenbezogene Prompts.
   Ausschließlich --v4-* Tokens, 0 Farb-Literale, 0 Inline-Stile.
   ========================================================================== */

import { Btn, Card, CardHead, Pill } from "../ui/bausteine.jsx";
import "../crystal15/ki-gemini-status.css";

const euro = (v) => (typeof v === "number" && Number.isFinite(v)
  ? `${v.toFixed(2).replace(".", ",")} €`
  : "—");

function ersteZahl(...werte) {
  for (const w of werte) {
    if (typeof w === "number" && Number.isFinite(w)) return w;
  }
  return null;
}

export function KiGeminiStatusKarte({ uebersicht = null, onOeffneKiKosten = null }) {
  if (!uebersicht || typeof uebersicht !== "object" || !uebersicht.status || typeof uebersicht.status !== "object" || Array.isArray(uebersicht.status)) return null;
  const st = uebersicht.status;
  const fehlend = Array.isArray(st.fehlend) ? st.fehlend : [];
  const funktionen = Array.isArray(uebersicht.funktionen19) ? uebersicht.funktionen19.filter((f) => f && typeof f === "object") : [];
  const deckel = uebersicht.tarifDeckel && typeof uebersicht.tarifDeckel === "object" && !Array.isArray(uebersicht.tarifDeckel)
    ? Object.entries(uebersicht.tarifDeckel).filter(([, t]) => t && typeof t === "object" && !Array.isArray(t))
    : [];
  const auslastung = uebersicht.auslastung && typeof uebersicht.auslastung === "object" && !Array.isArray(uebersicht.auslastung) ? uebersicht.auslastung : {};
  const modelle = st.modelle && typeof st.modelle === "object" && !Array.isArray(st.modelle) ? st.modelle : {};
  const budgetSchutz = uebersicht.budgetSchutz && typeof uebersicht.budgetSchutz === "object" && !Array.isArray(uebersicht.budgetSchutz)
    ? uebersicht.budgetSchutz
    : null;
  const eff = budgetSchutz && budgetSchutz.effektiv && typeof budgetSchutz.effektiv === "object" && !Array.isArray(budgetSchutz.effektiv)
    ? budgetSchutz.effektiv
    : budgetSchutz;
  const budgetMonat = eff
    ? ersteZahl(eff.effektivesMonatsBudgetEuro, eff.monatEuro, eff.monat, eff.monatLimitEuro, budgetSchutz.effektivesMonatsBudgetEuro, budgetSchutz.monatEuro)
    : null;
  const budgetTag = eff
    ? ersteZahl(eff.effektivesTagesBudgetEuro, eff.tagEuro, eff.tag, eff.tagLimitEuro, budgetSchutz.effektivesTagesBudgetEuro, budgetSchutz.tagEuro)
    : null;
  const budget10Min = eff
    ? ersteZahl(eff.fensterBudgetEuro, eff.zehnMinEuro, eff.zehnMin, eff.zehnMinutenEuro, eff.fenster10MinEuro, budgetSchutz.fensterBudgetEuro, budgetSchutz.zehnMinEuro)
    : null;
  const budgetProjekt = eff
    ? ersteZahl(eff.projektObergrenzeEuro, eff.projektEuro, eff.projekt, eff.projektLimitEuro, budgetSchutz.projektObergrenzeEuro, budgetSchutz.projektEuro)
    : null;
  const monatsDeckelGesamt = eff ? ersteZahl(eff.monatsbudgetGesamtEuro, budgetSchutz.monatsbudgetGesamtEuro) : null;
  const verfuegbaresGuthaben = eff ? ersteZahl(eff.verfuegbaresGuthabenEuro, budgetSchutz.verfuegbaresGuthabenEuro) : null;
  const entwicklungsReserve = eff ? ersteZahl(eff.entwicklungsReserveEuro, budgetSchutz.entwicklungsReserveEuro) : null;
  const zeigeAufschluesselung = monatsDeckelGesamt !== null || verfuegbaresGuthaben !== null || entwicklungsReserve !== null;

  return (
    <Card data-testid="ki-gemini-status-karte">
      <CardHead
        right={
          <Pill size="sm" tone={st.bereit ? "ok" : "warn"}>
            {st.bereit ? "Bereit" : "Fail-closed (aus)"}
          </Pill>
        }
      >
        Google Gemini API (BE-02)
      </CardHead>

      <div className="c15-gem-raster">
        <div className="c15-gem-kachel">
          <span className="c15-gem-label">Protokoll</span>
          <span className="c15-gem-wert">{st.protokoll || "—"}</span>
        </div>
        <div className="c15-gem-kachel">
          <span className="c15-gem-label">Datenresidenz</span>
          <span className="c15-gem-wert">
            {st.euDatenresidenz ? (st.region ? `EU (${st.region})` : "EU") : st.region || "global"}
          </span>
        </div>
        <div className="c15-gem-kachel">
          <span className="c15-gem-label">Funktionen (BE-02)</span>
          <span className="c15-gem-wert">{funktionen.length} / 19</span>
        </div>
        <div className="c15-gem-kachel">
          <span className="c15-gem-label">Aufrufe gesamt</span>
          <span className="c15-gem-wert">{typeof auslastung.aufrufeGesamt === "number" && Number.isFinite(auslastung.aufrufeGesamt) ? auslastung.aufrufeGesamt : 0}</span>
        </div>
      </div>

      {budgetSchutz && (
        <div className="c15-gem-hinweis" data-testid="ki-gemini-budgetschutz">
          <div className="c15-gem-zeile">
            <span>Effektiver Budgetschutz (Monat / Tag / 10-Min / Projekt)</span>
            <strong>{`${euro(budgetMonat)} / ${euro(budgetTag)} / ${euro(budget10Min)} / ${euro(budgetProjekt)}`}</strong>
          </div>
          {zeigeAufschluesselung && (
            <div className="c15-gem-zeile" data-testid="ki-gemini-budgetaufschluesselung">
              <span>Basis (Monatsdeckel / Guthaben / Reserve — getrennt, keine Summe)</span>
              <strong>{`${euro(monatsDeckelGesamt)} / ${euro(verfuegbaresGuthaben)} / ${euro(entwicklungsReserve)}`}</strong>
            </div>
          )}
        </div>
      )}

      {typeof onOeffneKiKosten === "function" && (
        <div className="c15-gem-hinweis">
          <Btn size="sm" kind="quiet" onClick={onOeffneKiKosten}>
            KI-Kosten &amp; Verbrauch öffnen
          </Btn>
        </div>
      )}

      {typeof uebersicht.euHinweis === "string" && uebersicht.euHinweis.trim() && <div className="c15-gem-hinweis">{uebersicht.euHinweis}</div>}

      {fehlend.length > 0 && (
        <div className="c15-gem-warn" role="note">
          <strong>Aktivierungs-Voraussetzungen offen:</strong> {fehlend.join(", ")}
          {fehlend.includes("EU_RESIDENZ_FEHLT") && st.protokoll === "gemini_generate" && (
            <div data-testid="ki-gemini-eu-residenz-hinweis">
              Hinweis: Auf gemini_generate besteht keine EU-Datenresidenz; neben Vertex-EU-Residenz ist eine Aktivierung nur mit explizitem CENTRIC_GEMINI_GLOBAL_FREIGABE=ja nach erfüllten Datenschutzvoraussetzungen möglich.
            </div>
          )}
        </div>
      )}

      <ul className="c15-gem-liste" aria-label="Gemini-Modellstufen">
        <li className="c15-gem-zeile">
          <span>Stufe 1 (schnell)</span>
          <strong>{modelle.stufe1 || "—"}</strong>
        </li>
        <li className="c15-gem-zeile">
          <span>Stufe 2 (Standard)</span>
          <strong>{modelle.stufe2 || "—"}</strong>
        </li>
        <li className="c15-gem-zeile">
          <span>Stufe 3 (komplex)</span>
          <strong>{modelle.stufe3 || "—"}</strong>
        </li>
      </ul>

      {deckel.length > 0 && (
        <details className="c15-gem-details">
          <summary className="c15-gem-summary">§-2-Tarifdeckel &amp; API-Budgets</summary>
          <ul className="c15-gem-liste">
            {deckel.map(([id, t]) => (
              <li key={id} className="c15-gem-zeile">
                <span>{id} ({typeof t.credits === "number" && Number.isFinite(t.credits) ? `${t.credits} Credits` : "individuell"})</span>
                <strong>{euro(t.preisNettoEuro)} / Budget {euro(t.apiBudgetEuro)}</strong>
              </li>
            ))}
          </ul>
        </details>
      )}

      {funktionen.length > 0 && (
        <details className="c15-gem-details">
          <summary className="c15-gem-summary">Zugeordnete Funktionen ({funktionen.length})</summary>
          <ul className="c15-gem-liste">
            {funktionen.map((f) => (
              <li key={f.id} className="c15-gem-zeile">
                <span>{f.id} · {f.code} {f.titel}</span>
                <span>Stufe {f.stufe} ({f.modell})</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Card>
  );
}
