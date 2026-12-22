/* Crystal 1.5 — EinsatzangeboteKarte (P0-C § 6.4–6.5)
   Strikt anonymisiert: zeigt Beschäftigten niemals Namen oder Grund der ausgefallenen Person.
   Eingebunden in anliegen -> offene; 44-px-Touch-Ziele, atomare Annahme/Ablehnung. */
import { useState } from "react";
import { CrystalKarte } from "../../crystal15/CrystalFormen.jsx";
import { Btn, Pill } from "../../ui/bausteine.jsx";
import { fLang } from "../../lib/datum.js";
import { zeitText } from "../../lib/format.js";
import "../../crystal15/automatisierung-ui.css";

function fristKurzText(wert) {
  if (!wert || typeof wert !== "string") return "";
  const ms = Date.parse(wert);
  if (!Number.isFinite(ms)) return wert;
  try {
    return new Date(ms).toLocaleString("de-DE", {
      timeZone: "Europe/Berlin",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }) + " Uhr";
  } catch {
    return wert;
  }
}

export function EinsatzangeboteKarte({ sitz, akt }) {
  const m = sitz && sitz.mandant;
  const ich = sitz && sitz.person;
  const [status, setStatus] = useState("");
  if (!m || !ich) return null;

  const meineAngebote = (m.anfragen || []).filter(
    (a) => a && a.typ === "einsatz" && a.status === "offen" && String(a.personId) === String(ich.id),
  );
  if (meineAngebote.length === 0) return null;

  const dienstartMap = Object.fromEntries((m.dienstarten || []).map((d) => [d.id, d]));

  return (
    <CrystalKarte className="p0-karte" aria-label="Meine Einsatzangebote">
      <div className="p0-kopf">
        <div className="p0-titelgruppe">
          <h2 className="p0-titel">Meine Einsatzangebote</h2>
          <p className="p0-unter">
            Offene Schichten, die nach Ruhezeit und Qualifikation zu dir passen. Die Zusage wird beim Speichern live geprüft.
          </p>
        </div>
        <Pill tone="accent" size="sm">{meineAngebote.length} offen</Pill>
      </div>

      <ul className="p0-liste">
        {meineAngebote.map((a) => {
          const da = dienstartMap[a.dienstId];
          return (
            <li key={a.id} className="p0-einlass" style={{ display: "grid", gap: 10 }}>
              <div className="p0-zeile-text">
                <b>{fLang(a.von)}{da ? ` · ${da.name}` : ""}</b>
                <small>
                  {da ? zeitText(da) : "Einsatzdienst"}
                  {da && da.ort ? ` · ${da.ort}` : ""}
                  {a.fristBis || a.frist ? ` · Antwort bis ${fristKurzText(a.fristBis || a.frist)}` : ""}
                </small>
              </div>

              <div className="p0-aktionen">
                <Btn
                  kind="ok"
                  size="sm"
                  onClick={() => {
                    if (akt && akt.beantworteEinsatz) akt.beantworteEinsatz(a.id, true);
                    setStatus("Zusage wird live gegen Ruhezeit und Planstatus geprüft …");
                  }}
                >
                  Annehmen
                </Btn>
                <Btn
                  kind="quiet"
                  size="sm"
                  onClick={() => {
                    if (akt && akt.beantworteEinsatz) akt.beantworteEinsatz(a.id, false);
                    setStatus("Angebot abgelehnt — die Anfrage wird bei Bedarf automatisch weitergeleitet.");
                  }}
                >
                  Ablehnen
                </Btn>
              </div>

              <details className="p0-details">
                <summary>Details</summary>
                <p className="p0-hinweis" style={{ marginTop: 6 }}>
                  Ruhezeit und Qualifikation wurden vorab geprüft. Aus Datenschutzgründen erscheinen hier weder Name noch Grund eines Ausfalls.
                </p>
              </details>
            </li>
          );
        })}
      </ul>

      {status && <p className="p0-hinweis" role="status" aria-live="polite">{status}</p>}
    </CrystalKarte>
  );
}
