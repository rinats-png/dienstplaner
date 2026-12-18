/* Vorschau zum Abwesenheitsantrag (Rechner und Telefon): Urlaubstage, Rest danach und Lage im Team — vor dem Absenden.
   Rechnung und Grenzen: src/lib/antragvorschau.js. Reine Anzeige, sperrt nichts. */
import { useMemo } from "react";
import { C } from "../farben.js";
import { fDatum } from "../lib/datum.js";
import { antragVorschau, teamEng } from "../lib/antragvorschau.js";

const tageText = (n) => `${String(n).replace(".", ",")} ${n === 1 ? "Tag" : "Tage"}`;

export function Antragsvorschau({ m, person, antrag }) {
  const art = antrag && antrag.art, von = antrag && antrag.von, bis = antrag && antrag.bis;
  const v = useMemo(() => antragVorschau(m, person, { art, von, bis }), [m, person, art, von, bis]);
  if (!v || (!v.urlaub && !v.team)) return null;
  const u = v.urlaub;
  const jahre = u ? u.jahre : [];
  return (
    <div data-vermerk="antragsvorschau" role="status" aria-live="polite" className="karte-still"
      style={{ padding: "12px 14px", fontSize: 13.5, lineHeight: 1.55, color: C.text }}>
      <b>Was dieser Antrag bewirkt</b>
      {u && u.beiLeitung && <div>Dein Urlaubskonto führt die Leitung; die Tage rechnet sie bei der Entscheidung.</div>}
      {jahre.map((j) => (
        <div key={j.jahr}>
          {j.tage === 0
            ? `Kostet keinen Urlaubstag${jahre.length > 1 ? ` (${j.jahr})` : ""}: Im Zeitraum liegt kein Arbeitstag nach deinem Plan.`
            : `Kostet ${tageText(j.tage)} Urlaub${jahre.length > 1 ? ` (${j.jahr})` : ""}`}
          {j.rest !== null && j.tage > 0 && <>; danach bleiben {tageText(Math.max(0, j.rest))}.</>}
        </div>))}
      {u && u.zuViel > 0 && (
        <div style={{ color: C.warn }}>Das sind {tageText(u.zuViel)} mehr, als dein Urlaubskonto hergibt. Du kannst den Antrag trotzdem stellen; die Leitung entscheidet.</div>)}
      {v.team && (
        <div style={{ color: teamEng(v.team) ? C.warn : undefined }}>
          {v.team.hoechstens === 0
            ? `In ${v.team.einheit} ist im Zeitraum bisher niemand abwesend eingetragen.`
            : `In ${v.team.einheit} sind im Zeitraum bereits bis zu ${v.team.hoechstens} von ${v.team.gesamt} anderen abwesend eingetragen (am meisten am ${fDatum(v.team.datum)}).`}
        </div>)}
      <div style={{ fontSize: 12, color: C.dim, marginTop: 4 }}>Nur eingetragene Abwesenheiten; offene Anträge anderer sind nicht eingerechnet.</div>
    </div>);
}
