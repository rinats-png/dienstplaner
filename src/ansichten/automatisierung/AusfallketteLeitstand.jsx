/* Crystal 1.5 — AusfallketteLeitstand (P0-C § 6.1–6.8)
   Eingebunden in heute -> lage für plan.edit.unit / req.approve.unit.
   Verdichtet 13 Server-Zustände in 4 deutsche Hauptphasen + eingeklappte <details>-Historie. */
import { useEffect, useState, useCallback } from "react";
import { CrystalKarte, CrystalHinweisKompakt } from "../../crystal15/CrystalFormen.jsx";
import { Btn, Pill } from "../../ui/bausteine.jsx";
import { darf } from "../../lib/berechtigung.js";
import { auswertungAn } from "../../lib/auswertung-schalter.js";
import { zeitpunktText } from "../../lib/datum.js";
import { sitzungsKopf, zugangsdaten } from "../../speicher.js";
import "../../crystal15/automatisierung-ui.css";

const STATUS_LABEL = Object.freeze({
  ERKANNT: "Erkannt",
  KANDIDATEN_GEPRUEFT: "Kandidaten geprüft",
  ANFRAGE_AUSSTEHEND: "Anfrage ausstehend",
  WARTET_ANTWORT: "Wartet auf Antwort",
  WEITERLEITUNG: "Weiterleitung",
  ZUSAGE_NACHPRUEFUNG: "Zusage in Nachprüfung",
  BESETZT: "Besetzt",
  UEBERNOMMEN: "Manuell übernommen",
  GELOEST_EXTERN: "Anderweitig besetzt",
  ABGEBROCHEN: "Abgebrochen",
  PAUSIERT: "Suche pausiert",
  ESKALIERT: "Eskaliert",
  KONFLIKT_MANUELL: "Konflikt — manuell prüfen",
});

const OPTION_LABEL = Object.freeze({
  tauschkette_pruefen: "Tauschkette prüfen",
  offene_schicht_ausschreiben: "Offene Schicht ausschreiben",
  unterschreitung_dokumentieren: "Unterschreitung dokumentieren",
});

function fristAnzeige(wert) {
  if (!wert || typeof wert !== "string") return "";
  return Number.isFinite(Date.parse(wert)) ? zeitpunktText(wert) : wert;
}

const PHASEN = [
  { id: "geprueft", label: "1. Geprüft" },
  { id: "angefragt", label: "2. Angefragt" },
  { id: "eskaliert", label: "3. Eskaliert" },
  { id: "abgeschlossen", label: "4. Besetzt / Ende" },
];

const ZUSTAND_ZU_PHASE = {
  ERKANNT: "geprueft",
  KANDIDATEN_GEPRUEFT: "geprueft",
  PAUSIERT: "geprueft",
  ANFRAGE_AUSSTEHEND: "angefragt",
  WARTET_ANTWORT: "angefragt",
  WEITERLEITUNG: "angefragt",
  ZUSAGE_NACHPRUEFUNG: "angefragt",
  ESKALIERT: "eskaliert",
  KONFLIKT_MANUELL: "eskaliert",
  BESETZT: "abgeschlossen",
  UEBERNOMMEN: "abgeschlossen",
  GELOEST_EXTERN: "abgeschlossen",
  ABGEBROCHEN: "abgeschlossen",
  // Abwärtskompatibel für ältere Demo-/Mock-Einträge
  erkannt: "geprueft",
  regelpruefung: "geprueft",
  wartet_freigabe: "geprueft",
  angefragt: "angefragt",
  frist_laeuft: "angefragt",
  weitergeleitet: "angefragt",
  nachpruefung: "angefragt",
  notfall_parallel: "angefragt",
  eskaliert: "eskaliert",
  keine_kandidaten: "eskaliert",
  konflikt: "eskaliert",
  besetzt: "abgeschlossen",
  abgebrochen: "abgeschlossen",
};

function phasenStand(phaseId, aktivPhase, eskaliert) {
  const reihe = ["geprueft", "angefragt", "eskaliert", "abgeschlossen"];
  const iAktiv = Math.max(0, reihe.indexOf(aktivPhase));
  const iPhase = reihe.indexOf(phaseId);
  if (phaseId === "eskaliert" && eskaliert) return "eskaliert";
  if (iPhase < iAktiv) return "fertig";
  if (iPhase === iAktiv) return "aktiv";
  return "offen";
}

export function AusfallketteLeitstand({ sitz, akt, gehZu = null, initialKetten = null }) {
  const m = sitz && sitz.mandant;
  const mId = m && m.id;
  const z = zugangsdaten();
  const istDemo = !!(sitz && sitz.demo === true) || !!(z && z.demo === true);
  const istSicherung = !!(sitz && sitz.nurSicherung === true) || !!(z && z.nurSicherung === true);
  const istSonder = !!(sitz && (sitz.intelligence === true || sitz.platzhalter === true))
    || !!(z && (z.intelligence === true || z.platzhalter === true));
  const serverRolle = (sitz && sitz.zugangRolle) || (z && z.rolle)
    || (sitz && sitz.rolle === "betreiber" ? "betreiber" : null)
    || (sitz && sitz.person && sitz.person.rolle) || null;
  /* Exakter Abgleich mit server/funktionen/daten.mjs (/api/ausfallkette-status):
     nur plan.edit.all/plan.edit.unit, nie demo/nurSicherung/intelligence/platzhalter/mitarbeiter/betriebsrat. */
  const darfSteuern = !!(sitz && !istDemo && !istSicherung && !istSonder
    && serverRolle !== "mitarbeiter" && serverRolle !== "betriebsrat"
    && (darf(sitz, "plan.edit.all") || darf(sitz, "plan.edit.unit")));
  /* Ohne Betriebs-Opt-in (ausfallkette.an === true) und Server-Master gibt es keine aktiven Ketten; vermeidet unnötige 404. */
  const ausfallketteOptIn = !!(m && m.einstellungen && m.einstellungen.ausfallkette && m.einstellungen.ausfallkette.an === true);
  const ausfallketteMaster = auswertungAn("ausfallketteMaster");
  const ausfallketteAktiv = ausfallketteOptIn && ausfallketteMaster;
  const [hinweis, setHinweis] = useState("");
  const [serverKetten, setServerKetten] = useState(initialKetten);

  const ladeStatus = useCallback(async () => {
    if (!mId || !darfSteuern || !ausfallketteAktiv || typeof fetch !== "function") return;
    try {
      const r = await fetch("/api/ausfallkette-status", { method: "GET", credentials: "same-origin", headers: sitzungsKopf() });
      if (!r.ok) return;
      const d = await r.json();
      if (d && d.ok === true && Array.isArray(d.ketten)) setServerKetten(d.ketten);
    } catch { /* dunkel / offline */ }
  }, [mId, darfSteuern, ausfallketteAktiv]);

  useEffect(() => { ladeStatus(); }, [ladeStatus]);

  if (!m || !darfSteuern) return null;

  const steuern = async (ketteId, aktion, meldungOk) => {
    if (akt && typeof akt.ketteAktion === "function") {
      akt.ketteAktion(ketteId, aktion);
      setHinweis(meldungOk);
      return;
    }
    try {
      const r = await fetch("/api/ausfallkette-steuern", {
        method: "POST",
        credentials: "same-origin",
        headers: sitzungsKopf(),
        body: JSON.stringify({ ketteId, aktion }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.ok !== false) {
        setHinweis(meldungOk);
        await ladeStatus();
      } else {
        setHinweis(d.fehler || d.code || "Steueraktion konnte nicht ausgeführt werden.");
      }
    } catch {
      setHinweis("Server derzeit nicht erreichbar.");
    }
  };

  const ketten = Array.isArray(serverKetten) ? serverKetten : [];
  const notfallParallelErlaubt = !!(m.einstellungen && m.einstellungen.ausfallkette && m.einstellungen.ausfallkette.notfallParallel === true);
  const offeneAusschreibungen = (m.ausschreibungen || []).filter((a) => a && a.status === "offen").length;

  return (
    <CrystalKarte className="p0-karte" aria-label="Ausfallmanagement und laufende Nachbesetzungen">
      <div className="p0-kopf">
        <div className="p0-titelgruppe">
          <h2 className="p0-titel">Ausfallmanagement</h2>
          <p className="p0-unter">
            Laufende Nachbesetzungsketten in 4 klaren Phasen. Push- und In-App-Anfragen enthalten nie Namen oder Grund der ausgefallenen Person.
          </p>
        </div>
        <Pill tone={ketten.length > 0 ? "warn" : (!ausfallketteAktiv && initialKetten === null ? "neutral" : "ok")} size="sm">
          {ketten.length > 0
            ? `◆ ${ketten.length} aktiv`
            : offeneAusschreibungen > 0
              ? `◆ ${offeneAusschreibungen} offen`
              : (!ausfallketteAktiv && initialKetten === null ? "○ Ausgeschaltet" : "● Ruhig")}
        </Pill>
      </div>

      {ketten.length === 0 ? (
        <CrystalHinweisKompakt
          titel={!ausfallketteAktiv && initialKetten === null ? "Automatische Ausfallkette ausgeschaltet" : "Keine automatische Kette aktiv"}
          detailsLabel="Ablauf"
        >
          {!ausfallketteAktiv && initialKetten === null
            ? (!ausfallketteMaster
              ? "Der Server-Master-Schalter ist derzeit ausgeschaltet. Es starten und versenden keine automatischen Nachbesetzungsketten."
              : "Das Betriebs-Opt-in für die automatische Ausfallkette ist nicht aktiviert. Es starten und versenden keine automatischen Ketten.")
            : "Bei einem kurzfristigen Ausfall prüft das System zuerst Ruhezeit und Qualifikationen, fragt faire Kandidaten an und eskaliert erst bei ausbleibender Zusage oder Regelkonflikt an die Leitung."}
        </CrystalHinweisKompakt>
      ) : (
        <div style={{ display: "grid", gap: 12 }}>
          {ketten.slice(0, 6).map((k) => {
            const zustandWert = k.status || k.zustand;
            const phase = ZUSTAND_ZU_PHASE[zustandWert] || "geprueft";
            const eskaliert = phase === "eskaliert";
            const verlauf = Array.isArray(k.verlauf) ? k.verlauf : [];
            return (
              <div key={k.id} className="p0-einlass" style={{ display: "grid", gap: 10 }}>
                <div className="p0-kopf">
                  <div className="p0-zeile-text">
                    <b>{k.datum || k.tag || "Schicht"} · {k.dienstName || k.dienstId || "Dienst"}</b>
                    <small>
                      {k.statusText || STATUS_LABEL[zustandWert] || zustandWert || "Automatische Prüfung läuft"}
                      {k.frist || k.fristBis ? ` · Frist ${fristAnzeige(k.frist || k.fristBis)}` : ""}
                    </small>
                  </div>
                  <Pill tone={eskaliert ? "danger" : phase === "abgeschlossen" ? "ok" : "accent"} size="sm">
                    {eskaliert ? "▲ Eskaliert" : phase === "abgeschlossen" ? "● Besetzt" : "◆ Läuft"}
                  </Pill>
                </div>

                <div className="p0-phasen" role="list" aria-label="Phasen der Nachbesetzung">
                  {PHASEN.map((p) => (
                    <div key={p.id} className="p0-phase" data-stand={phasenStand(p.id, phase, eskaliert)} role="listitem">
                      {p.label}
                    </div>
                  ))}
                </div>

                {phase !== "abgeschlossen" && k.eskalation && k.eskalation.alternativen && (
                  <div className="p0-auto-entwurf" aria-label="Eskalationsalternativen">
                    {Array.isArray(k.eskalation.alternativen.nearMiss) && k.eskalation.alternativen.nearMiss.length > 0 && (
                      <p className="p0-hinweis">
                        Knappe Kandidaten (manuell prüfen): {k.eskalation.alternativen.nearMiss.length}
                      </p>
                    )}
                    {Array.isArray(k.eskalation.alternativen.optionen) && k.eskalation.alternativen.optionen.length > 0 && (
                      <div className="p0-auto-pills">
                        {k.eskalation.alternativen.optionen.map((op) => {
                          const label = OPTION_LABEL[op] || String(op);
                          const ziel = op === "offene_schicht_ausschreiben" ? "offen"
                            : op === "tauschkette_pruefen" ? "tausch"
                            : op === "unterschreitung_dokumentieren" ? "tagesdetail"
                            : null;
                          return gehZu && ziel ? (
                            <Btn key={String(op)} size="sm" kind="plain" onClick={() => gehZu(ziel)}>{label}</Btn>
                          ) : (
                            <Pill key={String(op)} tone="neutral" size="sm">{label}</Pill>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {phase !== "abgeschlossen" && (
                  <div className="p0-aktionen">
                    {zustandWert === "PAUSIERT" ? (
                      <Btn size="sm" kind="quiet" onClick={() => steuern(k.id, "fortsetzen", "Kette fortgesetzt.")}>Fortsetzen</Btn>
                    ) : (
                      <Btn size="sm" kind="quiet" onClick={() => steuern(k.id, "pause", "Kette pausiert.")}>Pause</Btn>
                    )}
                    {notfallParallelErlaubt && k.modus !== "notfall_parallel" && (
                      <Btn size="sm" kind="quiet" onClick={() => steuern(k.id, "notfall_oeffnen", "Notfall-Parallelausschreibung geöffnet.")}>Notfall parallel öffnen</Btn>
                    )}
                    <Btn size="sm" kind="primary" onClick={() => steuern(k.id, "uebernehmen", "Manuelle Übernahme erfasst.")}>Übernehmen</Btn>
                    <Btn size="sm" kind="danger" onClick={() => steuern(k.id, "abbrechen", "Kette abgebrochen.")}>Abbruch</Btn>
                  </div>
                )}

                {verlauf.length > 0 && (
                  <details className="p0-details">
                    <summary>Verlauf ({verlauf.length} Einträge)</summary>
                    <ul className="p0-liste" style={{ marginTop: 8 }}>
                      {verlauf.slice(-13).map((e, i) => {
                        const titel = e.text
                          || e.zustand
                          || (e.nach ? `${e.von ? `${e.von} → ` : ""}${e.nach}${e.grund ? ` (${e.grund})` : ""}` : "Zustandsänderung");
                        const meta = [e.zeit, e.durch].filter(Boolean).join(" · ");
                        return (
                          <li key={i} className="p0-zeile">
                            <div className="p0-zeile-text">
                              <b>{titel}</b>
                              {meta && <small>{meta}</small>}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </details>
                )}
              </div>
            );
          })}
        </div>
      )}

      {hinweis && <p className="p0-hinweis" role="status" aria-live="polite">{hinweis}</p>}
    </CrystalKarte>
  );
}
