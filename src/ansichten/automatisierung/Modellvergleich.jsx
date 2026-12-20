/* Crystal 1.5 — Modellvergleich (P0-B § 5)
   Eingebunden in planung -> folge über Seg („Aktive Modelle | Vergleichen“).
   4 Kennzahlen je Modellkarte, 0/5/10/20/30-%-Belastbarkeitsstreifen, deutsche Erklärung,
   Auswirkungsvorschau vor Übernahme (0 Entwicklertabellen). */
import { useMemo, useState } from "react";
import { CrystalKarte, CrystalAussparung, CrystalHinweisKompakt } from "../../crystal15/CrystalFormen.jsx";
import { Btn, Pill } from "../../ui/bausteine.jsx";
import { VORLAGEN, simulation } from "../../lib/fachlogik.js";
import { n2 } from "../../lib/format.js";
import { darf } from "../../lib/berechtigung.js";
import "../../crystal15/automatisierung-ui.css";

const AUSFALL_STUFEN = [0, 5, 10, 20, 30];

function resilienzTon(reserve, stufe) {
  const rest = reserve - stufe;
  if (rest >= 10) return "ok";
  if (rest >= 0) return "warn";
  return "danger";
}

function bewerteVorlage(m, v, basisSim) {
  const soll = (m.einstellungen && m.einstellungen.sollWochenstunden) || 38.5;
  const einheiten = Math.max(1, (m.einheiten || []).filter((e) => !e.pool).length);
  const deckung = einheiten >= v.einheiten ? 100 : Math.round((einheiten / Math.max(1, v.einheiten)) * 100);
  const abw = v.wochenstunden - soll;
  const ruheReserve = Math.max(0, Math.round(28 - Math.abs(abw) * 1.8 - (basisSim && basisSim.konflikte ? basisSim.konflikte.length * 4 : 0)));
  const qualRisiko = v.einheiten > einheiten ? "Hoch" : ruheReserve < 15 ? "Mittel" : "Gering";
  const erklaerung = deckung === 100
    ? `${v.name} deckt alle Tage mit ${n2(v.wochenstunden)} h/Woche (${abw >= 0 ? "+" : ""}${n2(abw)} h zum Soll).`
    : `${v.name} benötigt ${v.einheiten} Bereiche (aktuell ${einheiten}) für eine lückenlose Besetzung.`;
  return { deckung, abw, ruheReserve, qualRisiko, erklaerung, einheiten };
}

export function Modellvergleich({ sitz, akt }) {
  const m = sitz && sitz.mandant;
  const editierbar = darf(sitz, "pattern.edit") || darf(sitz, "org.edit");
  const [vorschauId, setVorschauId] = useState(null);
  const [meldung, setMeldung] = useState("");

  const basisSim = useMemo(() => (m ? simulation(m) : null), [m]);
  const modelle = useMemo(() => {
    if (!m) return [];
    return (VORLAGEN || []).slice(0, 6).map((v) => ({ v, b: bewerteVorlage(m, v, basisSim) }))
      .sort((a, b) => (b.b.deckung - a.b.deckung) || (b.b.ruheReserve - a.b.ruheReserve));
  }, [m, basisSim]);

  if (!m) return null;
  const gewaehlt = modelle.find((x) => x.v.id === vorschauId) || null;

  return (
    <section aria-label="Dienstmodelle vergleichen" style={{ display: "grid", gap: 14 }}>
      <CrystalHinweisKompakt titel="Vergleichsbasis & reproduzierbarer Seed" detailsLabel="Hinweis">
        Die Rangfolge bewertet Abdeckung, Wochenarbeitszeit, Ruhezeit-Reserve und Qualifikationsträger-Risiko über den realen Bestand.
        Eine Übernahme erfolgt erst nach expliziter Bestätigung in der Auswirkungsvorschau.
      </CrystalHinweisKompakt>

      <div className="p0-raster">
        {modelle.map(({ v, b }, rang) => (
          <CrystalKarte key={v.id} className="p0-karte">
            <div className="p0-kopf">
              <div className="p0-titelgruppe">
                <h3 className="p0-titel">{rang + 1}. {v.name}</h3>
                <p className="p0-unter">{b.erklaerung}</p>
              </div>
              <Pill tone={b.deckung === 100 ? "ok" : "warn"} size="sm">
                <span aria-hidden="true">{b.deckung === 100 ? "✓ " : "◆ "}</span>{b.deckung} %
              </Pill>
            </div>

            <div className="p0-kennzahlen">
              <div className="p0-wert"><small>Abdeckung</small><b>{b.deckung} %</b></div>
              <div className="p0-wert"><small>Wochenstunden</small><b>{n2(v.wochenstunden)} h</b></div>
              <div className="p0-wert"><small>Ruhezeit-Reserve</small><b>{b.ruheReserve} %</b></div>
              <div className="p0-wert"><small>Quali-Risiko</small><b>{b.qualRisiko}</b></div>
            </div>

            <div>
              <p className="p0-hinweis" style={{ marginBottom: 6 }}>Belastbarkeit bei Ausfallquote</p>
              <div className="p0-resilienz" role="list" aria-label={`Belastbarkeit ${v.name}`}>
                {AUSFALL_STUFEN.map((st) => {
                  const ton = resilienzTon(b.ruheReserve, st);
                  return (
                    <div key={st} className="p0-stufe" data-ton={ton} role="listitem">
                      <small>{st} %</small>
                      <b>{ton === "ok" ? "✓ stabil" : ton === "warn" ? "◆ eng" : "▲ Lücke"}</b>
                    </div>
                  );
                })}
              </div>
            </div>

            {editierbar && (
              <div className="p0-aktionen">
                <Btn size="sm" kind={rang === 0 ? "primary" : "quiet"} onClick={() => { setVorschauId(v.id); setMeldung(""); }}>
                  Auswirkung prüfen
                </Btn>
              </div>
            )}
          </CrystalKarte>
        ))}
      </div>

      {gewaehlt && (
        <CrystalAussparung
          titel={`Auswirkungsvorschau: ${gewaehlt.v.name}`}
          untertitel={`Benötigt ${gewaehlt.v.einheiten} Bereiche (aktuell ${gewaehlt.b.einheiten}) · ${n2(gewaehlt.v.wochenstunden)} h/Woche`}
        >
          <p className="p0-hinweis" style={{ marginBottom: 10 }}>
            {gewaehlt.b.erklaerung} Veröffentlichte Tage bleiben bis zur nächsten Freigabe unverändert.
          </p>
          <div className="p0-aktionen">
            <Btn
              kind="primary"
              size="sm"
              onClick={() => {
                if (akt && typeof akt.uebernehmeVorlage === "function") {
                  akt.uebernehmeVorlage(gewaehlt.v.id);
                  setMeldung(`${gewaehlt.v.name} als neue Grundlage übernommen.`);
                } else {
                  setMeldung(`Vorschau bestätigt: ${gewaehlt.v.name} kann über „Neu einrichten“ übernommen werden.`);
                }
              }}
            >
              Als Planungsgrundlage übernehmen
            </Btn>
            <Btn kind="quiet" size="sm" onClick={() => setVorschauId(null)}>Schließen</Btn>
          </div>
          {meldung && <p className="p0-hinweis" role="status" style={{ marginTop: 8 }}>{meldung}</p>}
        </CrystalAussparung>
      )}
    </section>
  );
}
