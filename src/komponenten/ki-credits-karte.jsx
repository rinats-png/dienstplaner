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

function datumDeutsch(iso) {
  if (typeof iso !== "string") return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  return m ? `${m[3]}.${m[2]}.${m[1]}` : "";
}

const CREDIT_PAKET_ZAHL = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 });

const CREDIT_PAKET_BEKANNTE_LABELS = Object.freeze({
  zusatz_500: "Zusatzpaket 500 Credits",
  nach_500: "Nachbuchung 500 Credits",
  nach_1000: "Nachbuchung 1.000 Credits",
  nach_2500: "Nachbuchung 2.500 Credits",
  nach_5000: "Nachbuchung 5.000 Credits",
  nach_10000: "Nachbuchung 10.000 Credits",
});

export function creditPaketBezeichnung(id) {
  if (typeof id !== "string") return "Nachbuchung";
  const roh = id.trim();
  if (!roh) return "Nachbuchung";
  const schluessel = roh.toLowerCase();
  if (Object.hasOwn(CREDIT_PAKET_BEKANNTE_LABELS, schluessel)) {
    return CREDIT_PAKET_BEKANNTE_LABELS[schluessel];
  }
  const match = /^(zusatz|nach)_(\d+)$/.exec(schluessel);
  if (match) {
    const prefix = match[1] === "zusatz" ? "Zusatzpaket" : "Nachbuchung";
    const menge = Number(match[2]);
    if (Number.isSafeInteger(menge) && menge > 0) {
      return `${prefix} ${CREDIT_PAKET_ZAHL.format(menge)} ${menge === 1 ? "Credit" : "Credits"}`;
    }
    return prefix;
  }
  return `Nachbuchung ${roh}`;
}

function vorschauText(wert) {
  if (typeof wert === "number" && Number.isInteger(wert) && wert >= 0) {
    return `${wert} ${wert === 1 ? "Credit" : "Credits"}`;
  }
  if (typeof wert === "string" && wert.trim()) {
    return `${wert.trim()} Credits`;
  }
  return "";
}

export function KiCreditsKarte({ credits = null }) {
  if (!credits || typeof credits !== "object") return null;
  const gesamt = Number.isFinite(credits.creditsGesamt) ? credits.creditsGesamt : 0;
  const verbraucht = Number.isFinite(credits.creditsVerbraucht) ? credits.creditsVerbraucht : 0;
  const rest = Number.isFinite(credits.creditsRest) ? credits.creditsRest : 0;
  const prozent = Number.isFinite(credits.auslastungProzent)
    ? Math.max(0, Math.min(100, Math.round(credits.auslastungProzent)))
    : (gesamt > 0 ? Math.max(0, Math.min(100, Math.round((verbraucht / gesamt) * 100))) : 0);
  const ton = credits.gesperrt || credits.warnstufe === 100
    ? "danger"
    : credits.warnstufe === 90 || credits.warnstufe === 75 || credits.warnstufe === 70
      ? "warn"
      : "ok";
  const fuellKlasse = ton === "danger"
    ? "c15-gem-fuellung c15-gem-fuellung--gefahr"
    : ton === "warn"
      ? "c15-gem-fuellung c15-gem-fuellung--warn"
      : "c15-gem-fuellung";
  const balkenTonKlasse = ton === "danger"
    ? "c15-gem-verlauf-balken c15-gem-verlauf-balken--gefahr"
    : ton === "warn"
      ? "c15-gem-verlauf-balken c15-gem-verlauf-balken--warn"
      : "c15-gem-verlauf-balken";
  const erneuerung = datumDeutsch(credits.naechsteErneuerung);
  const zusatz = credits.zusatzpakete && typeof credits.zusatzpakete === "object"
    ? {
      anzahl: Number.isInteger(credits.zusatzpakete.anzahl) && credits.zusatzpakete.anzahl > 0 ? credits.zusatzpakete.anzahl : 0,
      credits: Number.isInteger(credits.zusatzpakete.credits) && credits.zusatzpakete.credits > 0 ? credits.zusatzpakete.credits : 0,
    }
    : { anzahl: 0, credits: 0 };
  const nachbuchungen = Array.isArray(credits.nachbuchungen)
    ? credits.nachbuchungen.filter((n) => n && typeof n === "object"
      && typeof n.id === "string" && n.id.trim()
      && Number.isInteger(n.anzahl) && n.anzahl > 0
      && Number.isInteger(n.credits) && n.credits >= 0)
    : [];
  const verlauf = Array.isArray(credits.verlaufTage)
    ? credits.verlaufTage.filter((t) => t && typeof t === "object"
      && datumDeutsch(t.tag) !== ""
      && Number.isInteger(t.credits) && t.credits >= 0)
    : [];
  const maxTag = verlauf.reduce((acc, t) => Math.max(acc, t.credits), 0);
  const vorschau = Array.isArray(credits.vorschauJeAktion)
    ? credits.vorschauJeAktion.filter((v) => v && typeof v === "object"
      && typeof v.label === "string" && v.label.trim()
      && vorschauText(v.credits) !== "")
    : [];
  const warnKopf = credits.gesperrt || credits.warnstufe === 100
    ? "Kontingent erschöpft: "
    : credits.warnstufe === 90
      ? "Warnung (90 %): "
      : credits.warnstufe === 75
        ? "Hinweis (75 %): "
        : credits.warnstufe === 70
          ? "Hinweis (70 %): "
          : "";
  const ersatzHinweis = credits.gesperrt || credits.warnstufe === 100
    ? "Das monatliche Credit-Kontingent ist ausgeschöpft. Es erfolgt keine automatische kostenpflichtige Nachbuchung."
    : credits.warnstufe === 90
      ? "Mehr als 90 % des monatlichen Credit-Kontingents sind verbraucht. Zusatzpakete können nur aktiv gebucht werden."
      : credits.warnstufe === 75 || credits.warnstufe === 70
        ? `Mehr als ${credits.warnstufe} % des monatlichen Credit-Kontingents sind verbraucht.`
        : "";
  const hinweisText = typeof credits.nachbuchungHinweis === "string" && credits.nachbuchungHinweis.trim()
    ? credits.nachbuchungHinweis.trim()
    : ersatzHinweis;
  const hatZukaeufe = zusatz.anzahl > 0 || nachbuchungen.length > 0;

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
        {erneuerung && (
          <div className="c15-gem-kachel">
            <span className="c15-gem-label">Nächste Erneuerung</span>
            <span className="c15-gem-wert">{erneuerung}</span>
          </div>
        )}
      </div>

      <progress
        className={fuellKlasse}
        aria-label="Credit-Auslastung"
        max={100}
        value={prozent}
      >
        {prozent} %
      </progress>

      {hinweisText ? (
        <div className={ton === "danger" ? "c15-gem-gefahr" : "c15-gem-warn"} role="note">
          {warnKopf}{hinweisText}
        </div>
      ) : (
        <div className="c15-gem-hinweis" role="note">
          Keine automatische kostenpflichtige Nachbuchung.
        </div>
      )}

      {hatZukaeufe && (
        <div className="c15-gem-abschnitt">
          <p className="c15-gem-untertitel">Gebuchte Zusatzpakete und Nachbuchungen (laufender Monat)</p>
          <ul className="c15-gem-liste">
            {zusatz.anzahl > 0 && (
              <li className="c15-gem-zeile">
                <span>Zusatzpakete ({zusatz.anzahl})</span>
                <span>+{zusatz.credits} Credits</span>
              </li>
            )}
            {nachbuchungen.map((n) => (
              <li key={n.id} className="c15-gem-zeile">
                <span>{creditPaketBezeichnung(n.id)} ({n.anzahl})</span>
                <span>+{n.credits} Credits</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="c15-gem-abschnitt">
        <p className="c15-gem-untertitel">Tagesverlauf (Credits)</p>
        {verlauf.length === 0 ? (
          <p className="c15-gem-leer">Noch kein Tagesverlauf vorhanden</p>
        ) : (
          <>
            <ul className="c15-gem-verlauf" aria-label="Tagesverlauf der verbrauchten Credits">
              {verlauf.map((e) => {
                const tagDe = datumDeutsch(e.tag);
                const schritt = maxTag > 0 ? Math.round((e.credits / maxTag) * 20) * 5 : 0;
                const hoehe = e.credits > 0 ? Math.max(5, Math.min(100, schritt)) : 0;
                return (
                  <li
                    key={e.tag}
                    className="c15-gem-verlauf-tag"
                    title={`${tagDe}: ${e.credits} Credits`}
                    aria-label={`${tagDe}: ${e.credits} Credits`}
                  >
                    <span className={`${balkenTonKlasse} c15-gem-h-${hoehe}`} aria-hidden="true" />
                    <span className="nurLeser">{tagDe}: {e.credits} Credits</span>
                  </li>
                );
              })}
            </ul>
            <div className="c15-gem-verlauf-achse" aria-hidden="true">
              <span>{datumDeutsch(verlauf[0].tag)}</span>
              <span>Spitze: {maxTag} Credits</span>
              <span>{datumDeutsch(verlauf[verlauf.length - 1].tag)}</span>
            </div>
          </>
        )}
      </div>

      {vorschau.length > 0 && (
        <details className="c15-gem-details">
          <summary className="c15-gem-summary">Geschätzter Verbrauch je Aktion</summary>
          <div className="c15-gem-tabelle-wrap">
            <table className="c15-gem-tabelle">
              <caption className="nurLeser">Geschätzter Credit-Verbrauch je Aktion (Richtwerte)</caption>
              <thead>
                <tr>
                  <th scope="col">Aktion</th>
                  <th scope="col" className="c15-gem-zahl">Credits (Richtwert)</th>
                </tr>
              </thead>
              <tbody>
                {vorschau.map((v) => (
                  <tr key={v.label}>
                    <td>{v.label}</td>
                    <td className="c15-gem-zahl">{vorschauText(v.credits)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </Card>
  );
}
