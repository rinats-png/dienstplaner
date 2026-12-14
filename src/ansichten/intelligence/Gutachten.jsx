/* ==========================================================================
   PLAN-GUTACHTEN (WP-I34, F18) — Knopf „Gutachten erstellen“ im Monatsplan

   Zeigt die BERECHNETEN Sätze des Servers (server/lib/intelligence/funktionen/gutachten.mjs). Es steht nichts von „KI“ darauf.
   Nur Leitung und Planung; ohne Freigabe des Servers wird nichts gerendert. Ändert nichts am Plan.
   ========================================================================== */
import { useEffect, useRef, useState } from "react";
import { Btn, Card } from "../../ui/bausteine.jsx";
import { fLang } from "../../lib/datum.js";
import { gutachtenStatus, gutachtenLaden } from "../../speicher.js";

export const GUTACHTEN_ROLLEN = Object.freeze(["leitung", "planer"]);
export const GUTACHTEN_UI = Object.freeze({
  titel: "Plan-Gutachten", knopf: "Gutachten erstellen", wartet: "Wird berechnet …", gut: "Gut aufgebaut", konflikte: "Konflikte",
  eng: "Wo es eng werden kann", empfehlung: "Empfehlung", tage: "Tage", weitere: "weitere", schritt: "Möglicher Schritt",
  probe: "Tage ohne Ersatz bei Ausfall",
  zuViele: "Zu viele Anfragen in kurzer Zeit. Bitte kurz warten.", fehler: "Das Gutachten konnte nicht erstellt werden. Bitte noch einmal versuchen.",
});

export async function gutachtenHolen(ym, laden = gutachtenLaden) {
  try {
    const r = await laden(ym);
    if (r && r.status === 200 && r.daten && Array.isArray(r.daten.konflikte)) return { ergebnis: r.daten, meldung: "" };
    return { ergebnis: null, meldung: r && r.status === 429 ? GUTACHTEN_UI.zuViele : GUTACHTEN_UI.fehler };
  } catch { return { ergebnis: null, meldung: GUTACHTEN_UI.fehler }; }
}

const Saetze = ({ titel, saetze }) => (Array.isArray(saetze) && saetze.length
  ? <><h3>{titel}</h3><ul>{saetze.map((s, i) => <li key={i}>{s}</li>)}</ul></> : null);

export function GutachtenText({ ergebnis }) {
  if (!ergebnis || !Array.isArray(ergebnis.konflikte)) return null;
  const T = GUTACHTEN_UI;
  return (
    <div>
      <Saetze titel={T.gut} saetze={ergebnis.gut} />
      {ergebnis.konflikte.length > 0 && <>
        <h3>{T.konflikte}</h3>
        <ul>{ergebnis.konflikte.map((k) => <li key={`${k.stufe}|${k.art}`}>
          <strong>{k.stufe} ({k.anzahl}):</strong> {k.thema} {T.tage}: {k.tage.map(fLang).join(", ")}
          {k.weitereTage > 0 ? ` und ${k.weitereTage} ${T.weitere}` : ""}. {T.schritt}: {k.naechsterSchritt}</li>)}</ul>
      </>}
      <Saetze titel={T.eng} saetze={ergebnis.eng} />
      {ergebnis.probe && ergebnis.probe.dienste.length > 0 && <>
        <h3>{T.probe}</h3>
        <ul>{ergebnis.probe.dienste.map((d, i) => <li key={i}>{d.dienst}: {d.tage.map(fLang).join(", ")}
          {d.weitereTage > 0 ? ` und ${d.weitereTage} ${T.weitere}` : ""}</li>)}</ul>
      </>}
      <p><strong>{T.empfehlung}:</strong> {ergebnis.empfehlung}</p>
      <p>{ergebnis.hinweis}</p>
    </div>);
}

export function PlanGutachten({ ym, sitz, status = gutachtenStatus, laden = gutachtenLaden }) {
  const rolle = sitz && sitz.person && sitz.person.rolle;
  const [frei, setFrei] = useState(false);
  const [s, setS] = useState({ busy: false, ergebnis: null, meldung: "" });
  const nr = useRef(0);
  useEffect(() => {
    let aktiv = true;
    if (GUTACHTEN_ROLLEN.includes(rolle)) status().then((w) => { if (aktiv) setFrei(w === true); }).catch(() => {});
    return () => { aktiv = false; };
  }, [status, rolle]);
  /* Ein Gutachten gehört zu genau einem Monat. */
  useEffect(() => { nr.current++; setS({ busy: false, ergebnis: null, meldung: "" }); }, [ym]);
  if (!frei || !GUTACHTEN_ROLLEN.includes(rolle)) return null;
  const holen = async () => {
    const meins = ++nr.current;
    setS({ busy: true, ergebnis: null, meldung: "" });
    const r = await gutachtenHolen(ym, laden);
    if (nr.current === meins) setS({ busy: false, ...r });
  };
  return (
    <Card still className="noprint planer-panel" data-testid="plan-gutachten" role="region" aria-label={GUTACHTEN_UI.titel}>
      <h2 className="abschnitt-titel">{GUTACHTEN_UI.titel}</h2>
      <Btn disabled={s.busy} onClick={holen}>{GUTACHTEN_UI.knopf}</Btn>
      <div role="status" aria-live="polite">{s.busy ? GUTACHTEN_UI.wartet : s.meldung}<GutachtenText ergebnis={s.ergebnis} /></div>
    </Card>);
}
