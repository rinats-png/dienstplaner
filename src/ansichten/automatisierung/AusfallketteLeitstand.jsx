/* Crystal 1.5 — AusfallketteLeitstand (P0-C § 6.1–6.8)
   Eingebunden in heute -> lage für plan.edit.unit / req.approve.unit.
   Verdichtet 13 Server-Zustände in 4 deutsche Hauptphasen + eingeklappte <details>-Historie. */
import { useState } from "react";
import { CrystalKarte, CrystalHinweisKompakt } from "../../crystal15/CrystalFormen.jsx";
import { Btn, Pill } from "../../ui/bausteine.jsx";
import { darf } from "../../lib/berechtigung.js";
import "../../crystal15/automatisierung-ui.css";

const PHASEN = [
  { id: "geprueft", label: "1. Geprüft" },
  { id: "angefragt", label: "2. Angefragt" },
  { id: "eskaliert", label: "3. Eskaliert" },
  { id: "abgeschlossen", label: "4. Besetzt / Ende" },
];

const ZUSTAND_ZU_PHASE = {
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

export function AusfallketteLeitstand({ sitz, akt }) {
  const m = sitz && sitz.mandant;
  const darfSteuern = darf(sitz, "plan.edit.unit") || darf(sitz, "req.approve.unit");
  const [hinweis, setHinweis] = useState("");
  if (!m || !darfSteuern) return null;

  const ketten = Array.isArray(m.nachbesetzungsketten) ? m.nachbesetzungsketten : [];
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
        <Pill tone={ketten.length > 0 ? "warn" : "ok"} size="sm">
          {ketten.length > 0 ? `◆ ${ketten.length} aktiv` : offeneAusschreibungen > 0 ? `◆ ${offeneAusschreibungen} offen` : "✓ Ruhig"}
        </Pill>
      </div>

      {ketten.length === 0 ? (
        <CrystalHinweisKompakt titel="Keine automatische Kette aktiv" detailsLabel="Ablauf">
          Bei einem kurzfristigen Ausfall prüft das System zuerst Ruhezeit und Qualifikationen, fragt faire Kandidaten an und
          eskaliert erst bei ausbleibender Zusage oder Regelkonflikt an die Leitung.
        </CrystalHinweisKompakt>
      ) : (
        <div style={{ display: "grid", gap: 12 }}>
          {ketten.slice(0, 6).map((k) => {
            const phase = ZUSTAND_ZU_PHASE[k.zustand] || "geprueft";
            const eskaliert = phase === "eskaliert";
            const verlauf = Array.isArray(k.verlauf) ? k.verlauf : [];
            return (
              <div key={k.id} className="p0-einlass" style={{ display: "grid", gap: 10 }}>
                <div className="p0-kopf">
                  <div className="p0-zeile-text">
                    <b>{k.datum || "Schicht"} · {k.dienstName || k.dienstId || "Dienst"}</b>
                    <small>{k.statusText || "Automatische Prüfung läuft"}{k.frist ? ` · Frist ${k.frist}` : ""}</small>
                  </div>
                  <Pill tone={eskaliert ? "danger" : phase === "abgeschlossen" ? "ok" : "accent"} size="sm">
                    {eskaliert ? "▲ Eskaliert" : phase === "abgeschlossen" ? "✓ Besetzt" : "◆ Läuft"}
                  </Pill>
                </div>

                <div className="p0-phasen" role="list" aria-label="Phasen der Nachbesetzung">
                  {PHASEN.map((p) => (
                    <div key={p.id} className="p0-phase" data-stand={phasenStand(p.id, phase, eskaliert)} role="listitem">
                      {p.label}
                    </div>
                  ))}
                </div>

                <div className="p0-aktionen">
                  <Btn size="sm" kind="quiet" onClick={() => {
                    if (akt && akt.ketteAktion) akt.ketteAktion(k.id, "pause");
                    setHinweis("Pause-Anfrage vorgemerkt.");
                  }}>Pause</Btn>
                  <Btn size="sm" kind="primary" onClick={() => {
                    if (akt && akt.ketteAktion) akt.ketteAktion(k.id, "uebernehmen");
                    setHinweis("Manuelle Übernahme vorgemerkt.");
                  }}>Übernehmen</Btn>
                  <Btn size="sm" kind="danger" onClick={() => {
                    if (akt && akt.ketteAktion) akt.ketteAktion(k.id, "abbruch");
                    setHinweis("Abbruch vorgemerkt.");
                  }}>Abbruch</Btn>
                </div>

                {verlauf.length > 0 && (
                  <details className="p0-details">
                    <summary>Verlauf ({verlauf.length} Einträge)</summary>
                    <ul className="p0-liste" style={{ marginTop: 8 }}>
                      {verlauf.slice(-13).map((e, i) => (
                        <li key={i} className="p0-zeile">
                          <div className="p0-zeile-text">
                            <b>{e.text || e.zustand}</b>
                            {e.zeit && <small>{e.zeit}</small>}
                          </div>
                        </li>
                      ))}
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
