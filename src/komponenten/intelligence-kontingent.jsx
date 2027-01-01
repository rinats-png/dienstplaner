/* ==========================================================================
   CRYSTAL 1.5 — Intelligence-Kontingent, Preise & Zukauf-Vorschau (WP-I35)

   Rein lesende Darstellung auf Basis von server/lib/preise.mjs („2026-12-19“
   bzw. Vertragsversion bei Bestandsschutz). Keine Schreibfunktion, kein Netz.
   Der Zukauf-Knopf ist dauerhaft hinter den Freigabe-Sperren deaktiviert.
   ========================================================================== */
import { useState } from "react";
import { Btn, Pill } from "../ui/bausteine.jsx";
import { eur } from "../lib/format.js";
import {
  kontingentVorschau,
  pilotKontingentAnzeige,
  zukaufVorschauRechnen,
} from "../lib/intelligence-kontingent.js";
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

export const PILOT_KONTINGENT_TEXTE = Object.freeze({
  titel: "KI-Pilotkontingent (kostenfrei)",
  unter: "Keine automatische Verlängerung, keine automatische Nachbuchung, keine Zahlungsdaten erforderlich.",
  anfrageTitel: "Kostenlose Zusatzcredits anfragen",
  anfrageKnopf: "Zusatzcredits anfragen",
  anfrageStatusTitel: "Status Ihrer Nachbewilligungsanfragen",
  creditLogikTitel: "Creditlogik je Analyseart",
  lokalHinweis: "Regelbasierte und lokale Funktionen (0 Credits) bleiben auch bei ausgeschöpftem Kontingent vollständig nutzbar.",
});

const ANFRAGE_STATUS_META = Object.freeze({
  offen: { label: "In Prüfung", ton: "warn" },
  genehmigt: { label: "Genehmigt", ton: "ok" },
  teilgenehmigt: { label: "Teilweise genehmigt", ton: "info" },
  abgelehnt: { label: "Abgelehnt", ton: "danger" },
});

function formatPilotDatum(wert) {
  if (typeof wert !== "string" || !wert) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(wert);
  if (!m) return wert;
  return `${m[3]}.${m[2]}.${m[1]}`;
}

/**
 * Kundensichere Anzeige für das kostenfreie KI-Pilotkontingent (BE-24).
 * Streng ohne EUR-Werte, interne Kosten, Margen oder globale Budgets.
 * Bewusst rein darstellend ohne eigene Netzanfrage oder Klick-Handler — Formular-Submit ruft `onNachbewilligungAnfragen`.
 */
export function PilotKontingentAnzeige({
  pilotBudget = null,
  aktionCredits = 0,
  onNachbewilligungAnfragen = null,
  anfrageLaeuft = false,
  anfrageErgebnis = null,
  anfrageFehler = null,
}) {
  const [begruendung, setBegruendung] = useState("");
  const [wunschCredits, setWunschCredits] = useState("");
  const [lokalFehler, setLokalFehler] = useState(null);

  const p = pilotKontingentAnzeige(pilotBudget);
  if (!p.istPilot) return null;

  const hatAktion = Number.isSafeInteger(aktionCredits) && aktionCredits > 0;
  const restNachAktion = hatAktion ? Math.max(0, p.restCredits - aktionCredits) : p.restCredits;
  const aktionMoeglich = !hatAktion || (!p.abgelaufen && !p.pausiert && !p.erschoepft && aktionCredits <= p.restCredits);

  const pillTon = p.abgelaufen
    ? "neutral"
    : p.pausiert || p.erschoepft || p.warnstufe >= 100
      ? "danger"
      : p.warnstufe >= 75
        ? "warn"
        : "ok";
  const pillLabel = p.abgelaufen
    ? "Pilotzeitraum beendet"
    : p.pausiert
      ? "Pausiert"
      : p.erschoepft
        ? "100 % ausgeschöpft"
        : p.warnstufe >= 90
          ? `Hinweis ${p.warnstufe} %`
          : p.warnstufe >= 75
            ? `Hinweis ${p.warnstufe} %`
            : `${p.prozent} % genutzt`;

  const handleSubmit = (e) => {
    e.preventDefault();
    setLokalFehler(null);
    const grund = begruendung.trim();
    if (!grund) {
      setLokalFehler("Bitte kurz begründen, wofür die kostenlosen Zusatzcredits benötigt werden.");
      return;
    }
    let gewuenschteCredits = null;
    if (wunschCredits.trim() !== "") {
      const n = Number(wunschCredits.trim());
      if (!Number.isSafeInteger(n) || n <= 0) {
        setLokalFehler("Bitte eine ganze positive Zahl für die gewünschten Zusatzcredits angeben oder leer lassen.");
        return;
      }
      gewuenschteCredits = n;
    }
    if (typeof onNachbewilligungAnfragen === "function") {
      onNachbewilligungAnfragen({
        begruendung: grund,
        ...(gewuenschteCredits !== null ? { gewuenschteCredits } : {}),
      });
    }
  };

  const anfrageForm = (
    <form className="c15k-einlass" onSubmit={handleSubmit} aria-label={PILOT_KONTINGENT_TEXTE.anfrageTitel}>
      <strong>{PILOT_KONTINGENT_TEXTE.anfrageTitel}</strong>
      <p className="c15k-unter">
        Die Anfrage ist unverbindlich und kostenfrei. Es erfolgt keine automatische Verlängerung oder Freigabe;
        die Bearbeitung erfolgt durch den Betreiber.
      </p>
      <label className="c15k-unter" htmlFor="pilot-anfrage-begruendung">
        Begründung (Pflichtfeld)
      </label>
      <textarea
        id="pilot-anfrage-begruendung"
        name="begruendung"
        rows={3}
        maxLength={1000}
        required
        value={begruendung}
        onChange={(e) => setBegruendung(e.target.value)}
        placeholder="Kurzer Hinweis, welche Aufgaben im Pilotbetrieb noch anstehen."
      />
      <label className="c15k-unter" htmlFor="pilot-anfrage-credits">
        Gewünschte Zusatzcredits (optional)
      </label>
      <input
        id="pilot-anfrage-credits"
        name="gewuenschteCredits"
        type="number"
        min={1}
        step={1}
        value={wunschCredits}
        onChange={(e) => setWunschCredits(e.target.value)}
        placeholder="z. B. 1000"
      />
      {(lokalFehler || anfrageFehler) && (
        <p className="c15k-unter" role="alert">{lokalFehler || anfrageFehler}</p>
      )}
      {anfrageErgebnis && (
        <p className="c15k-unter" role="status">{anfrageErgebnis}</p>
      )}
      <div className="c15k-zukauf">
        <span className="c15k-unter">
          {typeof onNachbewilligungAnfragen === "function"
            ? "Keine Zahlungsdaten nötig."
            : "Anfrage derzeit nur im angemeldeten Betrieb verfügbar."}
        </span>
        <Btn
          type="submit"
          kind="primary"
          size="sm"
          disabled={anfrageLaeuft || typeof onNachbewilligungAnfragen !== "function"}
          aria-disabled={anfrageLaeuft || typeof onNachbewilligungAnfragen !== "function"}
        >
          {anfrageLaeuft ? "Wird gesendet …" : PILOT_KONTINGENT_TEXTE.anfrageKnopf}
        </Btn>
      </div>
    </form>
  );

  return (
    <section
      aria-label={PILOT_KONTINGENT_TEXTE.titel}
      data-pilot-kontingent=""
      className="c15f-karte c15k-karte"
    >
      <div className="c15k-kopf">
        <div>
          <h2 className="c15k-titel">{PILOT_KONTINGENT_TEXTE.titel}</h2>
          <p className="c15k-unter">
            Laufzeit: {formatPilotDatum(p.pilotBeginn)} bis {formatPilotDatum(p.pilotEnde)}
            {" "}({p.verbleibendeTage} {p.verbleibendeTage === 1 ? "Tag" : "Tage"} verbleibend) · {PILOT_KONTINGENT_TEXTE.unter}
          </p>
        </div>
        <Pill size="sm" ton={pillTon}>{pillLabel}</Pill>
      </div>

      <div className="c15k-einlass" role="status">
        {!p.datenGueltig ? (
          <div>{KONTINGENT_TEXTE.datenUnlesbar}</div>
        ) : (
          <>
            <div className="c15k-kopf">
              <span>
                <strong>{p.verbrauchtCredits} von {p.zugewiesenCredits} Credits</strong> verbraucht
                {" "}· <strong>{p.restCredits} Credits</strong> verbleibend ({p.prozent} % ausgeschöpft)
              </span>
              <span>{p.verbleibendeTage} Tage Restlaufzeit</span>
            </div>
            <progress
              className="c15k-balken"
              value={Math.round(p.prozent)}
              max={100}
              aria-label="Ausschöpfung des KI-Pilotkontingents"
              aria-valuetext={`${p.prozent} Prozent ausgeschöpft, ${p.restCredits} Credits verbleibend`}
            />
            {hatAktion && (
              <p className="c15k-unter">
                Nächste Aktion ({aktionCredits} Credits):{" "}
                {aktionMoeglich
                  ? `danach ${restNachAktion} Credits verbleibend.`
                  : "mit dem aktuellen Restkontingent derzeit nicht ausführbar."}
              </p>
            )}
          </>
        )}
      </div>

      {p.hinweisText && (
        <div
          className="c15k-einlass"
          role={p.hinweisStufe === "erschoepft" || p.hinweisStufe === "pausiert" ? "alert" : "status"}
          data-pilot-hinweis={p.hinweisStufe || undefined}
        >
          <strong>
            {p.hinweisStufe === "dezent"
              ? "Hinweis (75 %)"
              : p.hinweisStufe === "deutlich"
                ? "Wichtiger Hinweis (90 %)"
                : p.hinweisStufe === "erschoepft"
                  ? "Kontingent ausgeschöpft (100 %)"
                  : p.hinweisStufe === "pausiert"
                    ? "Kontingent pausiert"
                    : "Pilotzeitraum beendet"}
          </strong>
          <p className="c15k-unter">{p.hinweisText}</p>
        </div>
      )}

      <div className="c15k-einlass" aria-label={PILOT_KONTINGENT_TEXTE.creditLogikTitel}>
        <strong>{PILOT_KONTINGENT_TEXTE.creditLogikTitel}</strong>
        <ul className="c15k-tarife" aria-label="Creditkosten je Analyseart">
          <li className="c15k-tarif">
            <strong>Lokal / regelbasiert</strong>
            <div className="c15k-preis">{p.creditLogik.lokal} Credits</div>
            <div className="c15k-unter">immer verfügbar</div>
          </li>
          <li className="c15k-tarif">
            <strong>Einfache Analyse</strong>
            <div className="c15k-preis">{p.creditLogik.einfach} Credit</div>
            <div className="c15k-unter">kurze Erläuterungen</div>
          </li>
          <li className="c15k-tarif">
            <strong>Erweiterte Analyse</strong>
            <div className="c15k-preis">{p.creditLogik.erweitert} Credits</div>
            <div className="c15k-unter">detaillierte Auswertungen</div>
          </li>
          <li className="c15k-tarif">
            <strong>Tiefenanalyse</strong>
            <div className="c15k-preis">{p.creditLogik.tiefenanalyse} Credits</div>
            <div className="c15k-unter">komplexe Prüfungen</div>
          </li>
        </ul>
        <p className="c15k-unter">{PILOT_KONTINGENT_TEXTE.lokalHinweis}</p>
      </div>

      {p.anfrageMoeglich && (p.anfrageEmpfohlen ? anfrageForm : (
        <details className="c15k-einlass">
          <summary>{PILOT_KONTINGENT_TEXTE.anfrageTitel}</summary>
          {anfrageForm}
        </details>
      ))}

      {p.nachbewilligungen.length > 0 && (
        <div className="c15k-einlass" aria-label={PILOT_KONTINGENT_TEXTE.anfrageStatusTitel}>
          <strong>{PILOT_KONTINGENT_TEXTE.anfrageStatusTitel}</strong>
          <ul className="c15k-sperren">
            {p.nachbewilligungen.map((a) => {
              const meta = ANFRAGE_STATUS_META[a.status] || ANFRAGE_STATUS_META.offen;
              return (
                <li key={a.anfrageId}>
                  <Pill size="sm" ton={meta.ton}>{meta.label}</Pill>
                  {" "}Angefragt am {formatPilotDatum(a.angefragtAm)}
                  {a.gewuenschteCredits !== null ? ` · Wunsch: ${a.gewuenschteCredits} Credits` : ""}
                  {a.bewilligteCredits !== null && a.status !== "abgelehnt"
                    ? ` · Bewilligt: ${a.bewilligteCredits} Credits`
                    : ""}
                  {a.entschiedenAm ? ` · Entschieden am ${formatPilotDatum(a.entschiedenAm)}` : ""}
                  {a.kommentarKunde ? ` · Rückmeldung: ${a.kommentarKunde}` : ""}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}

/**
 * Rein lesende Kontingent-/Preis-/Zukauf-Vorschaukarte.
 * @param {{
 *   mandant?: any,
 *   monat: string,
 *   preisversion?: string,
 *   verbrauchtCredits?: number,
 *   verbrauchtMikroEuro?: number,
 *   aktionCredits?: number,
 *   zukaufAnzahl?: number,
 *   mitInternBudget?: boolean,
 *   pilotBudget?: any,
 *   onNachbewilligungAnfragen?: ((eingabe: { begruendung: string, gewuenschteCredits?: number }) => void) | null,
 *   anfrageLaeuft?: boolean,
 *   anfrageErgebnis?: string | null,
 *   anfrageFehler?: string | null,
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
  pilotBudget = null,
  onNachbewilligungAnfragen = null,
  anfrageLaeuft = false,
  anfrageErgebnis = null,
  anfrageFehler = null,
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
  const zeigePilot = !!pilotBudget && pilotBudget.istPilot === true;

  const vorschauKarte = (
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

  if (!zeigePilot) return vorschauKarte;
  return (
    <>
      <PilotKontingentAnzeige
        pilotBudget={pilotBudget}
        aktionCredits={aktionCredits}
        onNachbewilligungAnfragen={onNachbewilligungAnfragen}
        anfrageLaeuft={anfrageLaeuft}
        anfrageErgebnis={anfrageErgebnis}
        anfrageFehler={anfrageFehler}
      />
      {vorschauKarte}
    </>
  );
}
