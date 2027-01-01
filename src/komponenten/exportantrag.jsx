import { useState } from "react";
import { Btn, Field, Inp } from "../ui/bausteine.jsx";

export function Exportantrag({ stand, senden, laeuft }) {
  const [tage,setTage] = useState("14");
  const [grund,setGrund] = useState("");
  if (!stand) return null;
  const { antrag, entscheidung } = stand;
  return <section aria-label="Exportverlängerung" style={{display:"grid",gap:10,overflowWrap:"anywhere"}}>
    <strong>Einmalige kostenlose Verlängerung des Lese- und Exportzugangs</strong>
    {antrag && <p>Antrag vom {antrag.am.slice(0,10)} über {antrag.tage} Tage · {antrag.grund}</p>}
    {entscheidung ? <p role="status">{entscheidung.tage ? "Genehmigt für " + entscheidung.tage + " zusätzliche Tage" : "Keine Verlängerung genehmigt"} am {entscheidung.am}.</p>
      : antrag ? <p role="status">Die persönliche Entscheidung steht noch aus.</p>
      : senden && stand.erlaubt ? <>
        <Field label="Zusätzliche Tage"><Inp type="number" min={1} max={14} step={1} value={tage} onChange={e=>setTage(e.target.value)} /></Field>
        <Field label="Grund ohne personenbezogene oder vertrauliche Angaben"><Inp value={grund} maxLength={300} onChange={e=>setGrund(e.target.value)} /></Field>
        <Btn type="button" disabled={laeuft || grund.trim().length < 5 || !Number.isInteger(+tage) || +tage<1 || +tage>14}
          onClick={()=>senden({aktion:"exportantrag",antrag:{tage:+tage,grund:grund.trim(),vorgangId:stand.vorgangId}})}>Verlängerung beantragen</Btn>
        <small>Der Antrag ändert keine Frist. Die Verlängerung erlaubt keine Bearbeitung und gibt keinen vollständigen Datenexport frei.</small>
      </> : null}
  </section>;
}
