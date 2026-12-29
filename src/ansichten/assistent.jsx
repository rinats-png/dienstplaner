/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useRef, useEffect } from "react";
import { planeMonat } from "../lib/fachlogik.js";
import { offenText } from "../lib/assistentGruende.js";
import { tageswunschZeile } from "../lib/tageswunsch-text.js";
import { Sheet, Zelle } from "../ui/leisten.jsx";
import { MON, fKurz, heute } from "../lib/datum.js";
import { C } from "../farben.js";
import { Field, Inp, Btn, KpiRow, Kpi, Leer, Lab, Pill } from "../ui/bausteine.jsx";
import { Fehlerband } from "../gestalt/ansichten.jsx";
import { NUM } from "../ui/thema.js";
import { Planungsreife } from "./planungsreife.jsx";

const MAX_MIN = 1;
const MAX_MAX = 10;
const clampMax = (wert) => {
  const n = Number(wert);
  if (!Number.isFinite(n) || wert === "") return 3;
  return Math.min(MAX_MAX, Math.max(MAX_MIN, Math.round(n)));
};
const berechneVorschlag = (m, ym, max) => planeMonat(m, ym, { maxProPerson: max, abTag: heute() });

/* ========================== PLANUNGSASSISTENT ============================ */
export function Assistent({ sitz, ym, akt, onClose, gehZu = null }) {
  const m = sitz.mandant;
  const [max, setMax] = useState(3);
  const [ergebnis, setErgebnis] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(null);
  const [speichert, setSpeichert] = useState(false);
  const timerRef = useRef(null);
  const mountedRef = useRef(true);
  const map = Object.fromEntries(m.dienstarten.map((d) => [d.id, d]));

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const rechnen = () => {
    if (laeuft || speichert) return;
    const begrenzt = clampMax(max);
    setMax(begrenzt);
    setFehler(null);
    setLaeuft(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      if (!mountedRef.current) return;
      try {
        setErgebnis(berechneVorschlag(m, ym, begrenzt));
      } catch (err) {
        setErgebnis(null);
        setFehler((err && err.message) || "Der Planungsvorschlag konnte nicht berechnet werden.");
      } finally {
        if (mountedRef.current) setLaeuft(false);
      }
    }, 30);
  };

  const uebernehmen = async () => {
    if (!ergebnis || !ergebnis.gesetzt.length || speichert) return;
    setFehler(null);
    setSpeichert(true);
    try {
      const r = await akt.uebernehmeVorschlag(ergebnis);
      if (r && (r.ok === false || r.fehler)) {
        if (mountedRef.current) setFehler(r.fehler || "Die Einteilungen konnten nicht gespeichert werden.");
        return;
      }
      onClose();
    } catch (err) {
      if (mountedRef.current) setFehler((err && err.message) || "Die Einteilungen konnten nicht gespeichert werden.");
    } finally {
      if (mountedRef.current) setSpeichert(false);
    }
  };

  return (
    <Sheet open onClose={onClose} titel={`Planungsassistent · ${MON[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)}`} width={760}>
      {!ergebnis && (
        <div style={{ display: "grid", gap: 16 }}>
          <div style={{ fontSize: 14, color: C.dim, lineHeight: 1.55 }}>
            Der Assistent geht jeden Tag des Monats durch, sucht offene Stellen und schlägt Besetzungen vor.
            Er verwendet dieselbe Bewertung wie die Ersatzsuche: Qualifikation, Stundenkonto gegen den Median,
            Belastungsausgleich. Ruhezeiten und Einsatzeinschränkungen werden eingehalten.
            <b> Nichts wird ohne deine Freigabe übernommen.</b>
          </div>
          <Planungsreife m={m} ym={ym} heute={heute()} sitz={sitz} gehZu={gehZu ? (z) => { onClose(); gehZu(z); } : undefined} />
          <Field label="Höchstzahl zusätzlicher Dienste je Person"
            hint="Verhindert, dass der Assistent die Last auf wenige Schultern legt.">
            <Inp type="number" min={MAX_MIN} max={MAX_MAX} value={max}
              onChange={(e) => {
                const roh = e.target.value;
                if (roh === "") { setMax(""); return; }
                const n = Number(roh);
                setMax(Number.isFinite(n) ? Math.min(MAX_MAX, Math.max(MAX_MIN, Math.round(n))) : "");
              }}
              onBlur={() => setMax(clampMax(max))} /></Field>
          {fehler && <Fehlerband>{fehler}</Fehlerband>}
          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
            <Btn kind="quiet" onClick={onClose}>Abbrechen</Btn>
            <Btn kind="primary" disabled={laeuft} onClick={rechnen}>{laeuft ? "rechnet …" : "Vorschlag berechnen"}</Btn>
          </div>
        </div>)}

      {ergebnis && (<div>
        <KpiRow min={160}>
          <Kpi label="Vorgeschlagen" value={ergebnis.gesetzt.length} tone="accent" sub="zusätzliche Einteilungen" />
          <Kpi label="Betroffene Personen" value={ergebnis.betroffene} />
          <Kpi label="Bleibt offen" value={ergebnis.offen.length} tone={ergebnis.offen.length ? "danger" : "ok"}
            sub={ergebnis.offen.length ? "nicht deckbar" : "vollständig gedeckt"} />
        </KpiRow>

        {/* Tageswünsche der Beschäftigten: nur Zählwerte über den Betrieb (unter der Mindestgruppe keine Zahlen), nie eine Person. */}
        {tageswunschZeile(ergebnis.tageswunsch) && <p>{tageswunschZeile(ergebnis.tageswunsch)}</p>}

        {ergebnis.gesetzt.length === 0 && ergebnis.offen.length === 0 && (
          <div style={{ marginTop: 18 }}><Leer titel="Nichts zu tun"
            text="Der Monat ist bereits vollständig besetzt. Der Assistent hat keine offene Stelle gefunden." /></div>)}

        {ergebnis.gesetzt.length > 0 && (<>
          <Lab style={{ margin: "20px 0 10px" }}>Vorschläge</Lab>
          <div style={{ maxHeight: 300, overflowY: "auto" }}>
            {ergebnis.gesetzt.map((g, i) => (
              <div key={i} className="karte" style={{ display: "flex", alignItems: "center", gap: 12,
                padding: "10px 13px", marginBottom: 7 }}>
                <span style={{ fontSize: 12.5, color: C.dim, minWidth: 52, ...NUM }}>{fKurz(g.datum)}</span>
                <Zelle da={map[g.dienstId]} size={24} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13.5 }}>{g.name}</div>
                  <div style={{ fontSize: 11.5, color: C.dimmer }}>{g.grund}</div>
                </div>
                <Pill size="sm">{g.punkte}</Pill>
              </div>))}
          </div>
        </>)}

        {ergebnis.offen.length > 0 && (<>
          <Lab style={{ margin: "20px 0 10px" }}>Nicht deckbar · {ergebnis.offen.length}</Lab>
          <div style={{ maxHeight: 160, overflowY: "auto" }}>
            {ergebnis.offen.slice(0, 12).map((o, i) => (
              <div key={i} style={{ display: "flex", gap: 12, padding: "6px 0", fontSize: 12.5 }}>
                <span style={{ color: C.dim, minWidth: 52, ...NUM }}>{fKurz(o.datum)}</span>
                <span style={{ color: C.text, minWidth: 130 }}>{(map[o.dienstId] || {}).name}</span>
                <span style={{ color: C.danger }}>{offenText(o)}</span>
              </div>))}
          </div>
          <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 10, lineHeight: 1.5 }}>
            Für diese Stellen findet sich niemand, ohne Ruhezeit oder Einschränkungen zu verletzen.
            Hier greift die Eskalation: erweiterte Anfrage, Mehrarbeit oder dokumentierte Unterschreitung.
          </div>
        </>)}

        {fehler && <div style={{ marginTop: 14 }}><Fehlerband>{fehler}</Fehlerband></div>}

        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 22,
          paddingTop: 16, borderTop: `1px solid ${C.lineSoft}` }}>
          <Btn kind="quiet" disabled={speichert} onClick={() => { setFehler(null); setErgebnis(null); }}>Neu rechnen</Btn>
          <Btn kind="quiet" disabled={speichert} onClick={onClose}>Verwerfen</Btn>
          <Btn kind="primary" disabled={!ergebnis.gesetzt.length || speichert}
            onClick={uebernehmen}>
            {speichert ? "speichert …" : `${ergebnis.gesetzt.length} Einteilungen übernehmen`}</Btn>
        </div>
      </div>)}
    </Sheet>);
}
