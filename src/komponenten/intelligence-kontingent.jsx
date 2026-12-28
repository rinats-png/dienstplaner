/* ==========================================================================
   CRYSTAL 1.5 — Intelligence-Kontingent, Preise & Zukauf-Vorschau (WP-I35)

   Rein lesende Darstellung auf Basis von server/lib/preise.mjs („2026-12-19“
   bzw. Vertragsversion bei Bestandsschutz). Keine Schreibfunktion, kein Netz.
   Der Zukauf-Knopf ist dauerhaft hinter den Freigabe-Sperren deaktiviert.
   ========================================================================== */
import { Btn, Pill } from "../ui/bausteine.jsx";
import { eur } from "../lib/format.js";
import { kontingentVorschau, zukaufVorschauRechnen } from "../lib/intelligence-kontingent.js";
import "../crystal15/intelligence-kontingent.css";

export const KONTINGENT_TEXTE = Object.freeze({
  titel: "Intelligence: Kontingent & Preise",
  nurVorschau: "Nur Vorschau — nicht buchbar",
  keinTarif: "Kein Intelligence-Tarif gebucht.",
  keineRabatte: "Nicht rabattfähig. Monatliche Erneuerung ohne Übertrag und ohne automatische Überschreitung.",
  zukaufTitel: "Zusatzpaket Credits (gesperrt)",
  nachbuchungenTitel: "Einmalige Nachbuchungspakete (Übersicht, kein Übertrag)",
  zukaufKnopf: "Zukauf (derzeit gesperrt)",
  datenUnlesbar: "Der Verbrauchsstand ist nicht lesbar (fail closed).",
});

const balkenKlasse = (stufe) => (stufe >= 100
  ? "c15k-balken-wert c15k-balken-wert--danger"
  : stufe >= 70
    ? "c15k-balken-wert c15k-balken-wert--warn"
    : "c15k-balken-wert");

/**
 * Rein lesende Kontingent-/Preis-/Zukauf-Vorschaukarte.
 * @param {{
 *   mandant?: any,
 *   monat: string,
 *   verbrauchtCredits?: number,
 *   verbrauchtMikroEuro?: number,
 *   aktionCredits?: number,
 *   zukaufAnzahl?: number,
 *   mitInternBudget?: boolean,
 * }} props
 */
export function IntelligenceKontingentVorschau({
  mandant = null,
  monat,
  preisversion = undefined,
  verbrauchtCredits = 0,
  verbrauchtMikroEuro = 0,
  aktionCredits = 0,
  zukaufAnzahl = 1,
  mitInternBudget = false,
}) {
  const k = kontingentVorschau(mandant, monat, {
    verbrauchtCredits,
    verbrauchtMikroEuro,
    aktionCredits,
    mitInternBudget,
    ...(preisversion ? { versionId: preisversion } : {}),
  });
  if (!k.ok) return null;
  const pv = k.preisvorschau;
  const zv = k.gebucht ? zukaufVorschauRechnen(mandant, monat, zukaufAnzahl) : null;
  const ton = k.warnstufe >= 100 ? "danger" : k.warnstufe >= 70 ? "warn" : "neutral";
  const sperrgruende = [...new Set(k.zukaufSperrgruende || [])];

  return (
    <section
      aria-label={KONTINGENT_TEXTE.titel}
      data-intelligence-kontingent=""
      className="c15f-karte c15k-karte"
    >
      <div className="c15k-kopf">
        <div>
          <h2 className="c15k-titel">{KONTINGENT_TEXTE.titel}</h2>
          <p className="c15k-unter">
            Preisversion {pv.version} (gültig ab {pv.gueltigAb}) · Monat {k.monat} · {pv.tarifHinweis}
          </p>
        </div>
        <Pill size="sm" ton="warn">{KONTINGENT_TEXTE.nurVorschau}</Pill>
      </div>

      <div className="c15k-einlass" role="status">
        {!k.gebucht ? (
          <div>{KONTINGENT_TEXTE.keinTarif}</div>
        ) : k.verbrauchtCredits === null ? (
          <div>
            <strong>{k.tarif.name}</strong> ({k.creditsGesamt} Credits): {KONTINGENT_TEXTE.datenUnlesbar}
          </div>
        ) : (
          <>
            <div className="c15k-kopf">
              <span>
                <strong>{k.tarif.name}</strong>: {k.verbrauchtCredits} von {k.creditsGesamt} Credits verbraucht
                {" "}(Rest {k.restCredits}{k.zusatzCredits > 0 ? `, davon ${k.zusatzCredits} Zusatz` : ""}{k.nachbuchungCredits > 0 ? `, davon ${k.nachbuchungCredits} Nachbuchung` : ""})
              </span>
              <Pill size="sm" ton={ton}>
                {k.warnstufe >= 100 ? "100 % erreicht" : k.warnstufe > 0 ? `Warnstufe ${k.warnstufe} %` : `${k.anteilProzent} % genutzt`}
              </Pill>
            </div>
            <div className="c15k-balken" aria-hidden="true">
              <span className={balkenKlasse(k.warnstufe)} style={{ width: `${Math.max(0, Math.min(100, k.anteilProzent || 0))}%` }} />
            </div>
            {k.vorab && (
              <p className="c15k-unter">
                Nächste Aktion ({k.vorab.credits} Credits): danach {k.vorab.restNach} Credits frei
                {k.vorab.bestaetigen ? " · ausdrückliche Freigabe erforderlich" : ""}.
                {!k.vorab.moeglich ? " Derzeit nicht ausführbar." : ""}
              </p>
            )}
          </>
        )}
      </div>

      <ul className="c15k-tarife" aria-label="Intelligence-Tarife">
        {pv.tarife.map((t) => {
          const aktiv = k.gebucht && k.tarif && k.tarif.id === t.id;
          return (
            <li key={t.id} className={`c15k-tarif${aktiv ? " c15k-tarif--aktiv" : ""}`}>
              <div className="c15k-kopf">
                <strong>{t.name}</strong>
                {aktiv && <Pill size="sm" ton="accent">aktiv</Pill>}
              </div>
              <div className="c15k-preis">{t.abPreis ? `ab ${eur(t.preisNetto)}` : eur(t.preisNetto)}</div>
              <div className="c15k-unter">
                netto je Monat · {typeof t.credits === "number" ? `${t.credits} Credits` : "individuelles Kontingent"}
                {mitInternBudget && typeof t.apiBudgetNetto === "number" ? ` · API-Budget ${eur(t.apiBudgetNetto)}` : ""}
              </div>
            </li>
          );
        })}
      </ul>

      <p className="c15k-unter">{KONTINGENT_TEXTE.keineRabatte}</p>

      {pv.zusatzpaket && (
        <div className="c15k-einlass" aria-label={KONTINGENT_TEXTE.zukaufTitel}>
          <div className="c15k-zukauf">
            <div>
              <strong>{KONTINGENT_TEXTE.zukaufTitel}</strong>
              <p className="c15k-unter">
                {pv.zusatzpaket.credits} Zusatzcredits für {eur(pv.zusatzpaket.preisNetto)} netto einmalig im Monat ({pv.paketHinweis})
                {mitInternBudget && typeof pv.zusatzpaket.apiBudgetErhoehungNetto === "number"
                  ? ` · internes API-Budget +${eur(pv.zusatzpaket.apiBudgetErhoehungNetto)}`
                  : ""}
              </p>
              {zv && zv.ok && <p className="c15k-unter">{zv.hinweis}</p>}
            </div>
            <Btn kind="quiet" size="sm" disabled aria-disabled="true">
              {KONTINGENT_TEXTE.zukaufKnopf}
            </Btn>
          </div>
          {sperrgruende.length > 0 && (
            <ul className="c15k-sperren" aria-label="Sperrgründe für den Zukauf">
              {sperrgruende.map((g) => <li key={g}>{g}</li>)}
            </ul>
          )}
        </div>
      )}
      {Array.isArray(pv.nachbuchungen) && pv.nachbuchungen.length > 0 && (
        <div className="c15k-einlass" aria-label={KONTINGENT_TEXTE.nachbuchungenTitel}>
          <strong>{KONTINGENT_TEXTE.nachbuchungenTitel}</strong>
          <ul className="c15k-tarife" aria-label="Nachbuchungspakete">
            {pv.nachbuchungen.map((nb) => (
              <li key={nb.id} className="c15k-tarif">
                <strong>{nb.credits} Credits</strong>
                <div className="c15k-preis">{eur(nb.preisNetto)}</div>
                <div className="c15k-unter">
                  netto einmalig im Monat · keine Auto-Nachbuchung
                  {mitInternBudget && typeof nb.apiBudgetNetto === "number" ? ` · API-Budget +${eur(nb.apiBudgetNetto)}` : ""}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
