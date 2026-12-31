/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useMemo, useState } from "react";
import { vorschau } from "../lib/fachlogik.js";
import { Card, CardHead, Lab, Leer, Seg } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { fKurz } from "../lib/datum.js";

const HORIZONTE = [
  { id: "4", label: "4 Wo." },
  { id: "8", label: "8 Wo." },
  { id: "12", label: "12 Wo." },
  { id: "26", label: "26 Wo." },
  { id: "52", label: "52 Wo." },
];
const HORIZONT_TITEL = {
  4: "vier Wochen",
  8: "acht Wochen",
  12: "zwölf Wochen",
  26: "26 Wochen",
  52: "52 Wochen (Jahr)",
};

/* ===================== ANTRÄGE MIT VORSCHAU UND RUNDE ==================== */
export function Kapazitaetsvorschau({ sitz }) {
  const m = sitz.mandant;
  const [wochen, setWochen] = useState(8);
  const v = useMemo(() => vorschau(m, wochen), [m, wochen]);
  const alleOffen = useMemo(
    () => (Array.isArray(m.anfragen) ? m.anfragen : []).filter((a) => a && a.status === "offen").length,
    [m],
  );
  const andereOffen = Math.max(0, alleOffen - v.offen.length);
  const gesund = !v.offen.length && v.wochen.every((w) => w.status === "ok");
  const titelText = `Kapazität der nächsten ${HORIZONT_TITEL[wochen] || `${wochen} Wochen`}`;
  const offenText = andereOffen > 0
    ? `${v.offen.length} von ${alleOffen} offenen Anträgen einbezogen (nur Abwesenheiten)`
    : v.offen.length === 0 ? "keine offenen Anträge"
      : v.offen.length === 1 ? "1 offener Antrag einbezogen" : `${v.offen.length} offene Anträge einbezogen`;
  const rechts = (
    <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      <Lab>{offenText}</Lab>
      <Seg value={String(wochen)} onChange={(wert) => setWochen(Number(wert))}
        options={HORIZONTE} gruppe label="Vorschauhorizont" />
    </div>
  );
  return (
    <Card style={{ marginBottom: 20 }}>
      <CardHead right={rechts}>{titelText}</CardHead>
      {gesund ? (
        <Leer symbol="haken"
          titel={`Keine Engpässe in den nächsten ${HORIZONT_TITEL[wochen] || `${wochen} Wochen`}`}
          text="Es liegen keine offenen Abwesenheitsanträge vor, und alle geprüften Wochen sind ohne Besetzungs- oder Qualifikationsbefund." />
      ) : (<>
        <div style={{ padding: "18px 22px", display: "grid", gap: 10,
          gridTemplateColumns: "repeat(auto-fill, minmax(116px, 1fr))",
          maxHeight: wochen > 12 ? 360 : undefined, overflowY: wochen > 12 ? "auto" : undefined }}>
          {v.wochen.map((w, i) => (
            <div key={i} className="karte" style={{ padding: "12px 14px", minWidth: 0,
              background: w.status === "danger" ? C.dangerLight : w.status === "warn" ? C.warnLight : undefined }}>
              <div style={{ fontSize: 11.5, color: C.dimmer, ...NUM }}>ab {fKurz(w.von)}</div>
              <div style={{ display: "flex", alignItems: "baseline", gap: 6, marginTop: 5 }}>
                <span style={{ fontSize: 20, fontWeight: 650, ...NUM,
                  color: w.status === "danger" ? C.danger : w.status === "warn" ? C.warn : C.ok }}>{w.dann}</span>
                <span style={{ fontSize: 11.5, color: C.dimmer, ...NUM }}>{w.dann === 1 ? "Befund" : "Befunde"}</span>
              </div>
              <div style={{ fontSize: 11, color: C.dimmer, marginTop: 4, ...NUM }}>
                {w.neu > 0 ? `+${w.neu} durch ${w.antraege === 1 ? "Antrag" : "Anträge"}` : w.antraege ? `${w.antraege === 1 ? "1 Antrag" : `${w.antraege} Anträge`}, tragbar` : "keine Anträge"}
              </div>
            </div>))}
        </div>
        <div style={{ padding: "0 22px 18px", fontSize: 12.5, color: C.dimmer, lineHeight: 1.5 }}>
          Gezeigt wird der Zustand, der entstünde, wenn alle offenen Anträge genehmigt würden.
          Rot markierte Wochen kippen erst dadurch.
        </div>
      </>)}
    </Card>);
}
