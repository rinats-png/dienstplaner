/* Crystal 1.5 — PlanungsreifeKarte (P0-A § 4.1, § 4.7)
   Eingebunden in heute -> start und planung -> plan; kein neuer Navigationspunkt. */
import { useEffect, useMemo, useState } from "react";
import { CrystalKarte, CrystalHinweisKompakt } from "../../crystal15/CrystalFormen.jsx";
import { Btn, Pill } from "../../ui/bausteine.jsx";
import { darf } from "../../lib/berechtigung.js";
import { heute as heuteTag } from "../../lib/datum.js";
import { reifeFuerMonat } from "../planungsreife.jsx";
import "../../crystal15/automatisierung-ui.css";

const TONE = {
  bereit: { tone: "ok", zeichen: "✓", text: "Planungsbereit" },
  bereit_mit_hinweisen: { tone: "warn", zeichen: "◆", text: "Bereit mit Hinweisen" },
  nicht_bereit: { tone: "danger", zeichen: "▲", text: "Noch nicht bereit" },
};

const SPRUNG_ZIEL = [
  { match: /dienstart|bedarf|schicht/i, label: "Dienste prüfen", ziel: "dienste", recht: "org.edit" },
  { match: /personal|person|qualifikation/i, label: "Personal prüfen", ziel: "personal", recht: "staff.view" },
  { match: /zyklus|folge|modell/i, label: "Schichtfolge prüfen", ziel: "folge", recht: "pattern.edit" },
];

function zielFuerLuecke(text) {
  const s = String(text || "");
  return SPRUNG_ZIEL.find((z) => z.match.test(s)) || { label: "Betrieb öffnen", ziel: "betrieb", recht: "org.edit" };
}

export function PlanungsreifeKarte({ sitz, ym, gehZu, nurBeiLuecken = false }) {
  const m = sitz && sitz.mandant;
  const darfSehen = darf(sitz, "plan.view.unit") || darf(sitz, "org.edit");
  const monat = ym || heuteTag().slice(0, 7);
  const [autoStatus, setAutoStatus] = useState(null);
  const [autoMeldung, setAutoMeldung] = useState("");

  useEffect(() => {
    if (!m || !darfSehen || typeof fetch !== "function") return;
    let aktiv = true;
    fetch(`/api/planer-auto-status?ym=${encodeURIComponent(monat)}`, { method: "GET", credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (aktiv && d && d.ok === true) setAutoStatus(d); })
      .catch(() => {});
    return () => { aktiv = false; };
  }, [m, monat, darfSehen]);

  const ausloesen = async () => {
    try {
      const r = await fetch("/api/planer-auto-ausloesen", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ym: monat }),
      });
      const d = await r.json().catch(() => ({}));
      setAutoMeldung(r.ok ? `Auto-Lauf vorgemerkt (${d.zustand || "wartet_debounce"}).` : (d.fehler || d.code || "Auslösung nicht möglich."));
    } catch {
      setAutoMeldung("Server derzeit nicht erreichbar.");
    }
  };

  const erg = useMemo(() => {
    if (!m || !darfSehen) return null;
    try { return reifeFuerMonat(m, monat, heuteTag()); } catch { return null; }
  }, [m, monat, darfSehen]);

  if (!erg || !erg.reife) return null;
  const r = erg.reife;
  const punkte = [...(r.blocker || []), ...(r.hinweise || [])].slice(0, 4);
  if (nurBeiLuecken && r.urteil === "bereit" && punkte.length === 0) return null;

  const st = TONE[r.urteil] || TONE.bereit_mit_hinweisen;
  const modus = (autoStatus && autoStatus.modus)
    || (m.einstellungen && m.einstellungen.automatisierung && m.einstellungen.automatisierung.modus)
    || "deaktiviert";

  return (
    <CrystalKarte className="p0-karte" aria-label="Planungsbereitschaft">
      <div className="p0-kopf">
        <div className="p0-titelgruppe">
          <h2 className="p0-titel">Planungsbereitschaft · {monat}</h2>
          <p className="p0-unter">
            Automatische Planung: <b>{modus === "automatisch" ? "Aktiv (Entwurf)" : modus === "manuell" ? "Auf Knopfdruck" : "Deaktiviert"}</b>
            {" · "}Veröffentlichte Pläne und manuelle Fixierungen bleiben geschützt.
          </p>
        </div>
        <Pill tone={st.tone} size="sm">
          <span aria-hidden="true">{st.zeichen} </span>{st.text}
        </Pill>
      </div>

      {punkte.length > 0 && (
        <ul className="p0-liste" aria-label="Offene Punkte vor der Planung">
          {punkte.map((p, idx) => {
            const titel = typeof p === "string" ? p : (p.titel || p.text || p.code || "Voraussetzung prüfen");
            const sprung = zielFuerLuecke(titel);
            const erlaubt = darf(sitz, sprung.recht);
            return (
              <li key={idx} className="p0-zeile">
                <div className="p0-zeile-text">
                  <b>{titel}</b>
                  {typeof p === "object" && p.detail && <small>{p.detail}</small>}
                </div>
                {gehZu && erlaubt && (
                  <Btn size="sm" kind="quiet" onClick={() => gehZu(sprung.ziel)}>{sprung.label}</Btn>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {r.urteil === "bereit" && (
        <CrystalHinweisKompakt titel="Alle Pflichtvoraussetzungen erfüllt" detailsLabel="Schutzregeln">
          Neue Vorschläge entstehen als unveröffentlichter Entwurf — für Beschäftigte unsichtbar bis zur Freigabe.
        </CrystalHinweisKompakt>
      )}
      {modus === "automatisch" && darf(sitz, "plan.edit.unit") && (
        <div className="p0-aktionen">
          <Btn size="sm" kind="quiet" onClick={ausloesen}>Auto-Entwurf anstoßen</Btn>
        </div>
      )}
      {autoMeldung && <p className="p0-hinweis" role="status" aria-live="polite">{autoMeldung}</p>}
    </CrystalKarte>
  );
}
