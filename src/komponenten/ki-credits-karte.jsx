/* ==========================================================================
   KUNDEN-CREDITS-KARTE (BE-02 § 11, Crystal 1.5)

   Rein lesende Kundenanzeige für monatliche Intelligence-Credits.
   Enthält NIEMALS interne API-Budgets, Einkaufspreise oder USD-Werte.
   Ausschließlich --v4-* Tokens, 0 Farb-Literale, 0 Inline-Stile, 0 Buttons.
   ========================================================================== */

import { Card, CardHead, Pill } from "../ui/bausteine.jsx";
import { aktivePreisversionId, PREISVERSIONEN, preisversion } from "../../server/lib/preise.mjs";
import "../crystal15/ki-gemini-status.css";

function intelligenceTarifName(credits) {
  if (typeof credits.tarifName === "string" && credits.tarifName.trim()) {
    return credits.tarifName.trim();
  }
  const id = credits.tarifId;
  if (!id) return "—";
  const quellen = [];
  if (typeof credits.preisversion === "string" && credits.preisversion) quellen.push(credits.preisversion);
  quellen.push(aktivePreisversionId());
  for (const vid of Object.keys(PREISVERSIONEN).sort().reverse()) {
    if (!quellen.includes(vid)) quellen.push(vid);
  }
  for (const vid of quellen) {
    try {
      const eintrag = (preisversion(vid).intelligence || []).find((it) => it && it.id === id);
      if (eintrag && typeof eintrag.name === "string" && eintrag.name.trim()) return eintrag.name;
    } catch {
      /* Unbekannte Version: nächste bekannte Preisversion prüfen. */
    }
  }
  return id;
}

export function KiCreditsKarte({ credits = null }) {
  if (!credits || typeof credits !== "object") return null;
  const gesamt = Number.isFinite(credits.creditsGesamt) ? credits.creditsGesamt : 0;
  const verbraucht = Number.isFinite(credits.creditsVerbraucht) ? credits.creditsVerbraucht : 0;
  const rest = Number.isFinite(credits.creditsRest) ? credits.creditsRest : 0;
  const prozent = Number.isFinite(credits.auslastungProzent)
    ? Math.max(0, Math.min(100, Math.round(credits.auslastungProzent)))
    : 0;
  const ton = credits.gesperrt || credits.warnstufe === 100
    ? "danger"
    : credits.warnstufe === 90 || credits.warnstufe === 75
      ? "warn"
      : "ok";
  const fuellKlasse = ton === "danger"
    ? "c15-gem-fuellung c15-gem-fuellung--gefahr"
    : ton === "warn"
      ? "c15-gem-fuellung c15-gem-fuellung--warn"
      : "c15-gem-fuellung";

  return (
    <Card data-testid="ki-credits-karte">
      <CardHead
        right={
          <Pill size="sm" tone={ton}>
            {credits.gesperrt ? "Kontingent erschöpft" : `${prozent} % genutzt`}
          </Pill>
        }
      >
        Monatliche Intelligence-Credits
      </CardHead>

      <div className="c15-gem-raster">
        <div className="c15-gem-kachel">
          <span className="c15-gem-label">Tarif</span>
          <span className="c15-gem-wert">{intelligenceTarifName(credits)}</span>
        </div>
        <div className="c15-gem-kachel">
          <span className="c15-gem-label">Verbraucht</span>
          <span className="c15-gem-wert">{verbraucht} / {gesamt}</span>
        </div>
        <div className="c15-gem-kachel">
          <span className="c15-gem-label">Verfügbar</span>
          <span className="c15-gem-wert">{rest} Credits</span>
        </div>
      </div>

      <progress
        className={fuellKlasse}
        aria-label="Credit-Auslastung"
        max={100}
        value={prozent}
      >
        {prozent} %
      </progress>

      {credits.nachbuchungHinweis && (
        <div className={ton === "danger" ? "c15-gem-gefahr" : "c15-gem-warn"} role="note">
          {credits.nachbuchungHinweis}
        </div>
      )}
    </Card>
  );
}
