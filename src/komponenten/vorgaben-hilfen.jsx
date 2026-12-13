/* ==========================================================================
   F16/F17 im Abschnitt „Interne Vorgaben“ — regelbasiert, ohne KI

   Sichtbar nur, wenn die Funktion in der Intelligence-Steuerung des Betriebs
   eingeschaltet ist (Vorgabe AUS): F16 für die Leitung, F17 für Leitung und
   Planung. Der Satz bleibt im Browser; ein Vorschlag ändert nichts, erst
   „In das Formular übernehmen“ und dann „Speichern“ (Recht prüft der Server).
   ========================================================================== */
import { useState } from "react";
import { C } from "../farben.js";
import { Btn, Field, Inp } from "../ui/bausteine.jsx";
import { kiBetriebsEntscheidung } from "../../server/lib/ki-steuerung.mjs";
import { satzUebersetzen, SATZ_MAX } from "../../server/lib/regel-satz.mjs";
import { vorgabenKonflikte } from "../../server/lib/vorgaben-konflikte.mjs";

const an = (m, funktion) => kiBetriebsEntscheidung(m && m.einstellungen, funktion) === "OK";
const KASTEN = { borderRadius: "var(--r)", padding: 16, display: "grid", gap: 8 };

/** @param {{ sitz: any, neueId: () => string, onUebernehmen: (v: any) => void, start?: string }} p start nur für Prüfungen */
export function RegelSatz({ sitz, neueId, onUebernehmen, start = "" }) {
  const m = sitz.mandant;
  const [satz, setSatz] = useState(start);
  const [r, setR] = useState(() => (start ? satzUebersetzen(start, m, neueId()) : null));
  if (!sitz.person || sitz.person.rolle !== "leitung" || !an(m, "F16")) return null;
  const pruefen = () => setR(satzUebersetzen(satz, m, neueId()));
  return (
    <div className="karte-still" data-funktion="F16" style={KASTEN}>
      <Field label="Regel als Satz" hint="Ohne Namen und ohne Gründe. Regelbasiert erkannt, ohne KI; der Satz wird nur mit der Vorgabe gespeichert.">
        <Inp value={satz} maxLength={SATZ_MAX} placeholder="höchstens 3 Nachtdienste in Folge, danach 2 Tage frei"
          onChange={(e) => { setSatz(e.target.value); setR(null); }} onKeyDown={(e) => { if (e.key === "Enter") pruefen(); }} /></Field>
      <div><Btn size="sm" disabled={!satz.trim()} onClick={pruefen}>Vorschlag erzeugen</Btn></div>
      <div role="status" style={{ fontSize: 13.5, lineHeight: 1.5, display: "grid", gap: 8 }}>
        {r && r.status === "abgelehnt" && <div>{r.grund}</div>}
        {r && r.status === "rueckfrage" && r.fragen.map((f) => <div key={f}>{f}</div>)}
        {r && r.status === "vorschlag" && <>
          <div>Vorschlag: <strong>{r.vorgabe.name}</strong>. {r.test.ok ? "Test mit Beispielfällen bestanden." : "Test mit Beispielfällen nicht bestanden."} Es ist noch nichts gespeichert.</div>
          <div><Btn size="sm" kind="primary" onClick={() => { onUebernehmen(r.vorgabe); setSatz(""); setR(null); }}>In das Formular übernehmen</Btn></div>
        </>}
      </div>
    </div>);
}

/** @param {{ sitz: any }} p */
export function RegelKonflikte({ sitz }) {
  const m = sitz.mandant;
  if (!sitz.person || !["leitung", "planer"].includes(sitz.person.rolle) || !an(m, "F17")) return null;
  const liste = vorgabenKonflikte(m);
  if (!liste.length) return null;
  return (
    <div className="karte-still" role="alert" data-funktion="F17" style={KASTEN}>
      <strong style={{ fontSize: 14 }}>Vorgaben, die nicht zugleich erfüllbar sind</strong>
      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, lineHeight: 1.55, display: "grid", gap: 6 }}>
        {liste.map((k) => (
          <li key={k.ids.join("+")}>{k.namen.map((n) => `„${n}“`).join(" und ")}: {k.ursache} <span style={{ color: C.dim }}>{k.weg}</span></li>))}
      </ul>
      <div style={{ fontSize: 12.5, color: C.dim }}>Gerechnet ohne KI. Geprüft werden nur Zähl- und Folgenregeln; weitere Widersprüche sind möglich.</div>
    </div>);
}
