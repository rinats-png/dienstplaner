/* Crystal 1.5 — AutomatikEinstellungen (P0-A § 4.3, P0-C § 6.6)
   Gebündelter Opt-in-Bereich in verwaltung -> einstellungen.
   Nur org.edit (nicht Demo) darf ändern; Planung liest; andere Rollen erhalten null.
   Speichert Planer-Modus ausschließlich über kiSteuerung (Default konservativ: knopfdruck / deaktiviert). */
import { useState, useEffect, useMemo } from "react";
import { CrystalKarte, CrystalHinweisKompakt } from "../../crystal15/CrystalFormen.jsx";
import { Seg, Schalter, Pill, Btn } from "../../ui/bausteine.jsx";
import { darf } from "../../lib/berechtigung.js";
import { heute as heuteTag } from "../../lib/datum.js";
import { reifeFuerMonat } from "../planungsreife.jsx";
import { reifePunkteFuerAnzeige, sprungAusfuehren } from "../../lib/planungsreife-konfig.js";
import { kiSteuerungLesen, kiSteuerungUnlesbar } from "../../../server/lib/ki-steuerung.mjs";
import "../../crystal15/automatisierung-ui.css";

const MODI = [
  { id: "deaktiviert", label: "Deaktiviert" },
  { id: "knopfdruck", label: "Knopfdruck" },
  { id: "automatisch", label: "Automatisch" },
];

function leseGespeichert(m) {
  const einst = m && m.einstellungen && typeof m.einstellungen === "object" ? m.einstellungen : {};
  const ak = einst.ausfallkette && typeof einst.ausfallkette === "object" ? einst.ausfallkette : {};
  let ki = null;
  let unlesbar = false;
  try {
    unlesbar = kiSteuerungUnlesbar(einst);
    ki = unlesbar ? null : kiSteuerungLesen(einst);
  } catch {
    unlesbar = true;
    ki = null;
  }
  const schalterAn = !!(ki && ki.planerSchalter && ki.planerSchalter.an === true);
  const rohModus = ki && ki.planerModus && !ki.planerModusUngueltig ? ki.planerModus.modus : null;
  const modus = !schalterAn || rohModus === "aus" ? "deaktiviert" : rohModus === "automatisch" ? "automatisch" : "knopfdruck";
  return { modus, notfallParallel: ak.notfallParallel === true, ausfallketteAn: ak.an === true, unlesbar };
}

export function AutomatikEinstellungen({ sitz, akt, gehZu = null }) {
  const m = sitz && sitz.mandant;
  const darfBearbeiten = darf(sitz, "org.edit") && !(sitz && sitz.demo);
  const darfLesen = darfBearbeiten || (sitz && sitz.person && sitz.person.rolle === "planer");
  const stand = leseGespeichert(m);
  const [modus, setModus] = useState(stand.modus);
  const [notfallParallel, setNotfallParallel] = useState(stand.notfallParallel);
  const [hinweis, setHinweis] = useState("");
  const [laeuft, setLaeuft] = useState(false);

  const luecken = useMemo(() => {
    if (!m || !darfLesen) return { eintraege: [], gesamt: 0, weitere: 0, konfigFehlerAnzahl: 0 };
    const heute = heuteTag();
    let reife = null;
    try { reife = reifeFuerMonat(m, heute.slice(0, 7), heute).reife; } catch { reife = null; }
    return reifePunkteFuerAnzeige(reife, m, { max: 6 });
  }, [m, darfLesen]);

  useEffect(() => {
    setModus(stand.modus);
    setNotfallParallel(stand.notfallParallel);
  }, [stand.modus, stand.notfallParallel]);

  if (!m || !darfLesen) return null;

  const speichern = async (teil, rollback) => {
    if (!darfBearbeiten || laeuft) return;
    if (stand.unlesbar) {
      if (rollback) rollback();
      setHinweis("Die Intelligence-Steuerung ist nicht lesbar. Es wird nichts geändert.");
      return;
    }
    if (!akt || typeof akt.setzeAutomatisierung !== "function") {
      if (rollback) rollback();
      setHinweis("Speicherweg ist in dieser Ansicht nicht verbunden.");
      return;
    }
    setLaeuft(true);
    try {
      const res = await akt.setzeAutomatisierung(teil);
      if (res && res.ok === false) {
        if (rollback) rollback();
        setHinweis(res.text || "Die Änderung wurde vom Server nicht übernommen.");
      } else if (teil.modus === "automatisch" && luecken.gesamt > 0) {
        setHinweis("Änderung an den Server übergeben. Automatische Entwürfe entstehen erst, wenn alle offenen Pflichtangaben vollständig festgelegt sind.");
      } else {
        setHinweis("Änderung an den Server übergeben.");
      }
    } catch {
      if (rollback) rollback();
      setHinweis("Die Änderung konnte nicht gespeichert werden.");
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <CrystalKarte className="p0-karte" aria-label="Automatisierungseinstellungen">
      <div className="p0-kopf">
        <div className="p0-titelgruppe">
          <h2 className="p0-titel">Automatisierung (Opt-in)</h2>
          <p className="p0-unter">
            Steuert autonome Dienstplanung und Ausfall-Nachbesetzung. Bestehende Betriebe bleiben bis zur ausdrücklichen Freigabe deaktiviert.
          </p>
        </div>
        <Pill tone={modus === "automatisch" ? "accent" : modus === "knopfdruck" ? "warn" : "neutral"} size="sm">
          {modus === "automatisch" ? "Automatisch" : modus === "knopfdruck" ? "Knopfdruck" : "Deaktiviert"}
        </Pill>
      </div>

      <div className="p0-einlass">
        <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 8 }}>Planungsmodus</div>
        <Seg
          value={modus}
          options={MODI}
          onChange={(v) => {
            if (!darfBearbeiten || laeuft) return;
            const vorher = modus;
            setModus(v);
            speichern({ modus: v }, () => setModus(vorher));
          }}
        />
        {!darfBearbeiten && (
          <p className="p0-hinweis" style={{ marginTop: 8 }}>Nur die Leitung darf diesen Modus ändern.</p>
        )}
      </div>

      <div className="p0-zeile">
        <div className="p0-zeile-text">
          <b>Notfall-Parallelausschreibung</b>
          <small>
            Sendet bei dringenden Lücken zeitgleich mehrere Anfragen (nur wirksam bei explizitem Betriebsschalter „Ausfallkette aktiv“: {stand.ausfallketteAn ? "aktiv" : "aus"}).
          </small>
        </div>
        <Schalter
          an={notfallParallel}
          label="Notfall-Parallelausschreibung erlauben"
          onChange={() => {
            if (!darfBearbeiten || laeuft) return;
            const vorher = notfallParallel;
            const naechst = !notfallParallel;
            setNotfallParallel(naechst);
            speichern({ notfallParallel: naechst }, () => setNotfallParallel(vorher));
          }}
        />
      </div>

      {luecken.eintraege.length > 0 && (
        <div className="p0-einlass" role="region" aria-label="Offene Pflichtangaben für die automatische Planung">
          <div style={{ fontSize: 13.5, fontWeight: 620, marginBottom: 6 }}>
            Voraussetzungen noch unvollständig ({luecken.gesamt})
          </div>
          <p className="p0-hinweis" style={{ marginBottom: 10 }}>
            Es werden keine Standardwerte still vorausgesetzt. Fehlende oder ungültige Angaben können hier direkt geöffnet und festgelegt werden.
          </p>
          <ul className="p0-liste">
            {luecken.eintraege.map((e) => {
              const erlaubt = darf(sitz, e.sprung.recht);
              return (
                <li key={e.id} className="p0-zeile" data-prio={e.prioritaet}>
                  <div className="p0-zeile-text">
                    <div className="p0-zeile-meta">
                      <Pill tone={e.prioritaet === "kritisch" ? "danger" : e.prioritaet === "hoch" ? "warn" : "neutral"} size="sm">
                        <span aria-hidden="true">{e.prioritaet === "kritisch" ? "▲ " : e.prioritaet === "hoch" ? "◆ " : "● "}</span>
                        {e.prioritaet === "kritisch" ? "Kritisch" : e.prioritaet === "hoch" ? "Wichtig" : "Hinweis"}
                      </Pill>
                      <span className="p0-feldtag">Feld: {e.sprung.feldLabel}</span>
                    </div>
                    <b>{e.text}</b>
                    {e.detail && <small>{e.detail}</small>}
                  </div>
                  <div className="p0-zeile-aktion">
                    {gehZu && erlaubt ? (
                      <Btn
                        size="sm"
                        kind={e.prioritaet === "kritisch" ? "primary" : "quiet"}
                        aria-label={`${e.sprung.label}: ${e.sprung.feldLabel}`}
                        onClick={() => sprungAusfuehren(gehZu, e.sprung)}
                      >
                        {e.sprung.label}
                      </Btn>
                    ) : !erlaubt ? (
                      <span className="p0-zeile-rechtehinweis">Änderung durch die Leitung</span>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
          {luecken.weitere > 0 && (
            <p className="p0-hinweis" style={{ marginTop: 8 }}>
              Und {luecken.weitere} weitere{luecken.weitere === 1 ? "r Punkt" : " Punkte"} vor der vollständigen Planung.
            </p>
          )}
        </div>
      )}

      <CrystalHinweisKompakt titel="Schutz veröffentlichter Pläne & Datenschutz" detailsLabel="Mehr erfahren">
        Automatische Läufe erzeugen ausschließlich Entwürfe und verändern keine veröffentlichten Pläne oder manuellen Fixierungen.
        Anfragen an Beschäftigte enthalten weder Namen noch Grund einer ausgefallenen Person.
      </CrystalHinweisKompakt>

      {hinweis && (
        <p className="p0-hinweis" role="status" aria-live="polite">{hinweis}</p>
      )}
    </CrystalKarte>
  );
}
