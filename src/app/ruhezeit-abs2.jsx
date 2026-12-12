/* § 5 Abs. 2 ArbZG: Eintragen und Zurücknehmen der Hinterlegung `einstellungen.ruhezeitAusnahmeAbs2`.
   Nur mit org.edit sichtbar; der Server prüft jeden Schreibweg und setzt Wer (`von`) und Wann (`am`) selbst
   (ruhezeit-ausnahme.mjs). Bereiche, Fristen und Grenzwerte stammen aus diesem Modul. */
import { useEffect, useRef, useState } from "react";
import { Card, CardHead, Pill, Btn, Inp, Sel, Field } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { darf } from "../lib/berechtigung.js";
import { RUHEZEIT_GESETZ } from "../../server/lib/regelwerk.mjs";
import { ABS2_BEREICHE, ABS2_FRISTEN, ABS2_VERKUERZUNG_MAX, ABS2_AUSGLEICH_MIN, ABS2_NORM, ABS2_FELD, ABS2_NACHWEIS_MAX,
  abs2Hinterlegung } from "../../server/lib/ruhezeit-ausnahme.mjs";

const objekt = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : null);

export function RuhezeitAbs2Karte({ sitz, akt }) {
  const m = sitz.mandant;
  const a = m ? objekt((m.einstellungen || {})[ABS2_FELD]) : null;
  const stand = JSON.stringify(a ? [a.bereich, a.frist, a.nachweis] : null);
  /* Eintragen und Zurücknehmen setzen das Formular neu auf, der betätigte Knopf verschwindet dabei: Der Fokus geht auf das
     Feld „Bereich“ der neuen Karte statt an den Seitenanfang. Nur nach eigenem Klick, nicht beim Nachladen. */
  const rumpf = useRef(null);
  const betaetigt = useRef(false);
  useEffect(() => {
    if (!betaetigt.current) return;
    betaetigt.current = false;
    const ziel = rumpf.current && rumpf.current.querySelector("select");
    if (ziel) ziel.focus();
  }, [stand]);
  if (!m || !darf(sitz, "org.edit")) return null;
  const setzen = (wert) => { betaetigt.current = true; akt.setzeRuhezeitAbs2(wert); };
  /* Der Schlüssel setzt das Formular neu auf, sobald sich der gespeicherte Stand ändert (Nachladen, Rückgängig). */
  return <Formular key={stand} m={m} a={a} setzen={setzen} rumpf={rumpf} />;
}

function Formular({ m, a, setzen, rumpf }) {
  const [bereich, setBereich] = useState(a && ABS2_BEREICHE[a.bereich] ? a.bereich : "");
  const [frist, setFrist] = useState(a && ABS2_FRISTEN[a.frist] ? a.frist : "");
  const [nachweis, setNachweis] = useState(a && typeof a.nachweis === "string" ? a.nachweis : "");

  const h = abs2Hinterlegung(m.einstellungen);
  /* Ohne `am` ist die Eingabe noch nicht vom Server zurückgekommen: Wer und Wann stehen erst danach fest. */
  const offen = !!a && !a.am;
  const person = a && a.am ? (m.personen || []).find((x) => String(x.id) === String(a.von)) : null;
  const name = person ? `${person.vorname || ""} ${person.nachname || ""}`.trim() : "";
  const vollstaendig = !!bereich && !!frist && !!nachweis.trim();
  const geaendert = !a || a.bereich !== bereich || a.frist !== frist || a.nachweis !== nachweis.trim();

  return (
    <Card>
      <CardHead right={<Pill tone={h.gueltig ? "ok" : undefined}>{h.gueltig ? "Eingetragen" : offen ? "Wird übernommen" : "Nicht eingetragen"}</Pill>}>
        Verkürzte Ruhezeit ({ABS2_NORM})</CardHead>
      <div ref={rumpf} style={{ padding: 22, display: "grid", gap: 14, fontSize: 13.5, color: C.dim, lineHeight: 1.55 }}>
        <div>
          Die Ruhezeit von {RUHEZEIT_GESETZ} Stunden kann nur in den unten wählbaren Bereichen um höchstens {ABS2_VERKUERZUNG_MAX} Stunde
          verkürzt werden. Voraussetzung: Jede Verkürzung wird innerhalb eines Kalendermonats oder innerhalb von vier Wochen
          durch Verlängerung einer anderen Ruhezeit auf mindestens {ABS2_AUSGLEICH_MIN} Stunden ausgeglichen. Die Branche des
          Betriebs oder ein gebuchtes Modul ersetzt die Eintragung nicht.
        </div>
        <div style={{ color: C.text }}>
          Die Eintragung ändert nur die Einordnung bei der Planfreigabe: Eine Unterschreitung wird dort nur dann als Ausnahme
          ausgewiesen, wenn alle Voraussetzungen erfüllt sind und der Ausgleich im Plan nachgewiesen ist. Sie hebt keine
          Sperre auf.
        </div>
        {a && a.am && (
          <div style={NUM}>Eingetragen am {new Date(a.am).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" })}
            {name ? ` von ${name}` : " (Person nicht in der Personalliste)"}.</div>)}
        {offen && <div role="status">Wer und wann eingetragen hat, ergänzt der Server; die Angabe erscheint nach dem nächsten Laden.</div>}
        {a && !offen && !h.gueltig && <div role="status">Die gespeicherte Eintragung wirkt nicht: {h.grund}.</div>}
        <Field label="Bereich">
          <Sel value={bereich} onChange={(e) => setBereich(e.target.value)}>
            <option value="">Bitte wählen</option>
            {Object.entries(ABS2_BEREICHE).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
          </Sel></Field>
        <Field label="Ausgleichsfrist">
          <Sel value={frist} onChange={(e) => setFrist(e.target.value)}>
            <option value="">Bitte wählen</option>
            {Object.entries(ABS2_FRISTEN).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
          </Sel></Field>
        <Field label="Nachweis" hint={`Art der Einrichtung und Grundlage, höchstens ${ABS2_NACHWEIS_MAX} Zeichen.`}>
          <Inp value={nachweis} maxLength={ABS2_NACHWEIS_MAX} onChange={(e) => setNachweis(e.target.value)} /></Field>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Btn kind="primary" disabled={!vollstaendig || !geaendert}
            onClick={() => setzen({ bereich, frist, nachweis: nachweis.trim() })}>
            {a ? "Änderung eintragen" : "Eintragen"}</Btn>
          {a && <Btn onClick={() => setzen(null)}>Zurücknehmen</Btn>}
        </div>
      </div>
    </Card>);
}
