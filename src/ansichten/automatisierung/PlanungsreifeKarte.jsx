/* Crystal 1.5 — PlanungsreifeKarte (P0-A § 4.1, § 4.7)
   Eingebunden in heute -> start und planung -> plan; kein neuer Navigationspunkt. */
import { useEffect, useMemo, useState } from "react";
import { CrystalKarte, CrystalHinweisKompakt } from "../../crystal15/CrystalFormen.jsx";
import { Btn, Pill } from "../../ui/bausteine.jsx";
import { darf } from "../../lib/berechtigung.js";
import { sitzungsKopf, zugangsdaten } from "../../speicher.js";
import { heute as heuteTag } from "../../lib/datum.js";
import { reifeFuerMonat } from "../planungsreife.jsx";
import { reifePunkteFuerAnzeige, reifeUrteilMitKonfig, sprungAusfuehren } from "../../lib/planungsreife-konfig.js";
import "../../crystal15/automatisierung-ui.css";

const TONE = {
  bereit: { tone: "ok", zeichen: "●", text: "Planungsbereit" },
  bereit_mit_hinweisen: { tone: "warn", zeichen: "◆", text: "Bereit mit Hinweisen" },
  nicht_bereit: { tone: "danger", zeichen: "▲", text: "Noch nicht bereit" },
};

const PRIO_PILL = {
  kritisch: { tone: "danger", zeichen: "▲", label: "Kritisch" },
  hoch: { tone: "warn", zeichen: "◆", label: "Wichtig" },
  hinweis: { tone: "neutral", zeichen: "●", label: "Hinweis" },
};

const MAX_NAMEN = 6;
const MAX_ZEILEN = 8;

function modusText(modus) {
  if (modus === "automatisch") return "Aktiv (Entwurf)";
  if (modus === "knopfdruck" || modus === "manuell") return "Auf Knopfdruck";
  return "Deaktiviert";
}

export function PlanungsreifeKarte({ sitz, ym, gehZu, nurBeiLuecken = false }) {
  const m = sitz && sitz.mandant;
  const mId = m && m.id;
  const z = zugangsdaten();
  const istDemo = !!(sitz && sitz.demo === true) || !!(z && z.demo === true);
  const istSicherung = !!(sitz && sitz.nurSicherung === true) || !!(z && z.nurSicherung === true);
  const serverRolle = (sitz && sitz.zugangRolle) || (z && z.rolle)
    || (sitz && sitz.rolle && sitz.rolle !== "kunde" ? sitz.rolle : null)
    || (sitz && sitz.person && sitz.person.rolle) || null;
  const darfSehen = darf(sitz, "plan.view.unit") || darf(sitz, "org.edit");
  /* Exakter Abgleich mit server/lib/planer-aktion.mjs (planerAktionErlaubt):
     nur leitung/planer mit plan.edit.all, nie demo oder Sicherungsschlüssel. */
  const darfAutoStatus = !!(sitz && !istDemo && !istSicherung
    && ["leitung", "planer"].includes(serverRolle) && darf(sitz, "plan.edit.all"));
  const monat = ym || heuteTag().slice(0, 7);
  const [autoStatus, setAutoStatus] = useState(null);
  const [autoMeldung, setAutoMeldung] = useState("");

  useEffect(() => {
    if (!mId || !darfAutoStatus || typeof fetch !== "function") return;
    let aktiv = true;
    fetch(`/api/planer-auto-status?ym=${encodeURIComponent(monat)}`, { method: "GET", credentials: "same-origin", headers: sitzungsKopf() })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (aktiv && d && d.ok === true) setAutoStatus(d); })
      .catch(() => {});
    return () => { aktiv = false; };
  }, [mId, monat, darfAutoStatus]);

  const ausloesen = async () => {
    try {
      const r = await fetch("/api/planer-auto-ausloesen", {
        method: "POST",
        credentials: "same-origin",
        headers: sitzungsKopf(),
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
  const anzeige = reifePunkteFuerAnzeige(r, m, { max: MAX_ZEILEN });
  const urteil = reifeUrteilMitKonfig(r, m);
  if (nurBeiLuecken && urteil === "bereit" && anzeige.gesamt === 0) return null;

  const personenMap = new Map((m && Array.isArray(m.personen) ? m.personen : []).map((p) => [p.id, `${p.vorname || ""} ${p.nachname || ""}`.trim()]));
  const namen = (ids) => {
    const n = (ids || []).map((id) => personenMap.get(id)).filter(Boolean);
    if (!n.length) return "";
    return n.slice(0, MAX_NAMEN).join(", ") + (n.length > MAX_NAMEN ? ` und ${n.length - MAX_NAMEN} weitere` : "");
  };

  const st = TONE[urteil] || TONE.nicht_bereit;
  const modus = (autoStatus && autoStatus.modus)
    || (m.einstellungen && m.einstellungen.automatisierung && m.einstellungen.automatisierung.modus)
    || "deaktiviert";

  return (
    <CrystalKarte className="p0-karte" aria-label="Planungsbereitschaft">
      <div className="p0-kopf">
        <div className="p0-titelgruppe">
          <h2 className="p0-titel">Planungsbereitschaft · {monat}</h2>
          <p className="p0-unter">
            Automatische Planung: <b>{modusText(modus)}</b>
            {" · "}Veröffentlichte Pläne und manuelle Fixierungen bleiben geschützt.
          </p>
        </div>
        <Pill tone={st.tone} size="sm">
          <span aria-hidden="true">{st.zeichen} </span>{st.text}
        </Pill>
      </div>

      {anzeige.eintraege.length > 0 && (
        <ul className="p0-liste" aria-label="Offene Punkte vor der Planung">
          {anzeige.eintraege.map((eintrag) => {
            const prio = PRIO_PILL[eintrag.prioritaet] || PRIO_PILL.kritisch;
            const sprung = eintrag.sprung;
            const erlaubt = darf(sitz, sprung.recht);
            const n = namen(eintrag.ids);
            return (
              <li key={eintrag.id} className="p0-zeile" data-prio={eintrag.prioritaet}>
                <div className="p0-zeile-text">
                  <div className="p0-zeile-meta">
                    <Pill tone={prio.tone} size="sm">
                      <span aria-hidden="true">{prio.zeichen} </span>{prio.label}
                    </Pill>
                    <span className="p0-feldtag">Feld: {sprung.feldLabel}</span>
                  </div>
                  <b>{eintrag.text}{n ? ` (${n})` : ""}</b>
                  {eintrag.detail && <small>{eintrag.detail}</small>}
                </div>
                <div className="p0-zeile-aktion">
                  {gehZu && erlaubt ? (
                    <Btn
                      size="sm"
                      kind={eintrag.prioritaet === "kritisch" ? "primary" : "quiet"}
                      aria-label={`${sprung.label}: ${sprung.feldLabel}`}
                      onClick={() => sprungAusfuehren(gehZu, sprung)}
                    >
                      {sprung.label}
                    </Btn>
                  ) : !erlaubt ? (
                    <span className="p0-zeile-rechtehinweis">Änderung durch die Leitung</span>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {anzeige.weitere > 0 && (
        <p className="p0-hinweis" role="status">
          Und {anzeige.weitere} weitere{anzeige.weitere === 1 ? "r Punkt" : " Punkte"} vor der vollständigen Planung.
        </p>
      )}

      {urteil === "bereit" && (
        <CrystalHinweisKompakt titel="Alle Pflichtvoraussetzungen erfüllt" detailsLabel="Schutzregeln">
          Neue Vorschläge entstehen als unveröffentlichter Entwurf — für Beschäftigte unsichtbar bis zur Freigabe.
        </CrystalHinweisKompakt>
      )}
      {modus === "automatisch" && urteil !== "nicht_bereit" && darfAutoStatus && (
        <div className="p0-aktionen">
          <Btn size="sm" kind="quiet" onClick={ausloesen}>Auto-Entwurf anstoßen</Btn>
        </div>
      )}
      {autoMeldung && <p className="p0-hinweis" role="status" aria-live="polite">{autoMeldung}</p>}
    </CrystalKarte>
  );
}
