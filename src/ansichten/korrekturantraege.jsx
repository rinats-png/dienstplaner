/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useRef } from "react";

import { darf } from "../lib/berechtigung.js";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { fKurz, uhrzeitText } from "../lib/datum.js";
import { zweiterZeiten } from "../lib/format.js";
import { Btn, Inp } from "../ui/bausteine.jsx";
import { antragUeberholt } from "../istdaten.js";

/**
 * Offene Korrekturanträge für Leitung und Planung (WP-14): Original, bisherige Ist-Zeit und Vorschlag
 * nebeneinander; Genehmigen oder Ablehnen mit Begründung. Wie überall in den Stempelbefunden kein
 * Zugriff für die Schichtverantwortung (sie sieht fremde Stempel nicht, H8+).
 */
export function KorrekturAntraege({ sitz, akt }) {
  const m = sitz.mandant;
  const [ablehnen, setAblehnen] = useState(null);
  const [text, setText] = useState("");
  /* W193 (F12 C): nachträglicher Klärungsweg nach Ende der Klärungsfrist — { id, entscheidung, begruendung } */
  const [nach, setNach] = useState(null);
  const [nachText, setNachText] = useState("");
  const [auftrag, setAuftrag] = useState(null);
  const [auftragGrund, setAuftragGrund] = useState("");
  const [auftragFehler, setAuftragFehler] = useState("");
  const [auftragLaeuft, setAuftragLaeuft] = useState(false);
  const [entscheidet, setEntscheidet] = useState(false);
  const sperre = useRef(false);
  const kannDatenrettung = (pid, a) => !!a.klaerungBis && !!akt && !!akt.datenrettungBeauftragen
    && !!sitz && !!sitz.person && sitz.person.rolle === "leitung"
    && sitz.person.id !== null && sitz.person.id !== undefined
    && String(sitz.person.id) !== String(pid);
  /** Entscheiden; meldet der Server KLAERUNGSFRIST_ABGELAUFEN, öffnet sich das Begründungsfeld. true nur bei Erfolg. */
  const entscheiden = async (pid, datum, a, entscheidung, begruendung, nachklaerung) => {
    if (sperre.current) return false;
    sperre.current = true;
    setEntscheidet(true);
    try {
      const r = await akt.korrekturEntscheiden(pid, datum, a.id, entscheidung, begruendung, nachklaerung);
      if (r && r.nachklaerung) { setNach({ id: a.id, entscheidung, begruendung }); setNachText(""); return false; }
      if (r === true) setNach(null);
      return r === true;
    } finally {
      sperre.current = false;
      setEntscheidet(false);
    }
  };
  const darfEntscheiden = darf(sitz, "staff.edit");
  const name = (pid) => { const x = m.personen.find((q) => String(q.id) === String(pid)); return x ? `${x.vorname} ${x.nachname}` : pid; };
  const liste = [];
  for (const [k, e] of Object.entries(m.einstempeln || {})) {
    const [pid, datum] = k.split("|");
    for (const a of (e && Array.isArray(e.antraege) ? e.antraege : [])) if (a && a.status === "offen") liste.push({ pid, datum, a });
  }
  liste.sort((x, y) => x.a.gestellt.localeCompare(y.a.gestellt));
  if (!liste.length) return null;
  return (
    <div style={{ padding: "14px 18px", borderBottom: `1px solid ${C.lineSoft}` }}>
      <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 6 }}>
        {liste.length === 1 ? "1 Korrekturantrag" : `${liste.length} Korrekturanträge`}</div>
      {liste.map(({ pid, datum, a }) => {
        /* WP-14c (F7): Hat sich die Ist-Zeit seit dem Antrag geändert, ist er überholt (der Server weist die Genehmigung ab):
           „gilt bisher“ zeigt die aktuelle Ist-Zeit, Genehmigen ist gesperrt, Ablehnen bleibt möglich. */
        const aktuell = (m.erfassung || {})[`${pid}|${datum}`];
        const ueberholt = antragUeberholt(a, aktuell);
        return (
        <div key={a.id} style={{ padding: "6px 0", borderTop: `1px solid ${C.lineSoft}` }}>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ minWidth: 200, ...NUM }}>{name(pid)} · {fKurz(datum)}</span>
            <span style={{ ...NUM }}>Original {uhrzeitText(a.original.start)}–{uhrzeitText(a.original.ende)}</span>
            {(ueberholt ? aktuell : a.ist) && <span style={{ color: C.dim, ...NUM }}>gilt bisher {uhrzeitText((ueberholt ? aktuell : a.ist).start)}–{uhrzeitText((ueberholt ? aktuell : a.ist).ende)}{zweiterZeiten(ueberholt ? aktuell : a.ist)}</span>}
            {ueberholt && <span style={{ color: C.warn, fontWeight: 600 }}>überholt — die Ist-Zeit wurde nach dem Antrag geändert</span>}
            <b style={{ ...NUM }}>beantragt {uhrzeitText(a.vorschlag.start)}–{uhrzeitText(a.vorschlag.ende)}{a.vorschlag.pause !== undefined ? ` · Pause ${a.vorschlag.pause} min` : ""}</b>
            {darfEntscheiden && akt && <>
              <Btn size="sm" kind="ok" disabled={ueberholt || entscheidet} title={ueberholt ? "Überholt: bitte ablehnen und einen neuen Antrag stellen lassen" : undefined}
                onClick={() => entscheiden(pid, datum, a, "genehmigt")}>Genehmigen</Btn>
              <Btn size="sm" kind="danger" disabled={entscheidet} onClick={() => { setAblehnen(a.id); setText(""); }}>Ablehnen</Btn></>}
          </div>
          <div style={{ fontSize: 12.5, color: C.dim, marginTop: 3 }}>Grund: {a.grund}</div>
          {a.klaerungBis && <div style={{ fontSize: 12.5, color: C.dim, marginTop: 3 }}>Klärungsfall: Es zählt der Originalwert. Klärungsfrist bis zum
            Monatsabschluss {a.klaerungBis}, danach nur nachträgliche Klärung mit Begründung.</div>}
          {a.datenrettung && <div style={{ fontSize: 12.5, color: C.dim, marginTop: 3 }}>Datenrettung durch den Betreiber vermerkt (keine Entscheidung).</div>}
          {a.datenrettungAuftrag && <p className="leise" data-befund="datenrettungsauftrag-vermerkt">Datenrettungsauftrag vermerkt{a.datenrettungAuftrag.grund ? `: ${a.datenrettungAuftrag.grund}` : ""}.</p>}
          {!a.datenrettungAuftrag && kannDatenrettung(pid, a) && auftrag !== a.id && (
            <div><Btn size="sm" onClick={() => { setAuftrag(a.id); setAuftragGrund(""); setAuftragFehler(""); }}>Datenrettung beauftragen</Btn></div>)}
          {!a.datenrettungAuftrag && kannDatenrettung(pid, a) && auftrag === a.id && (
            <div data-befund="datenrettungsauftrag">
              <Inp value={auftragGrund} maxLength={300} onChange={(e) => { setAuftragGrund(e.target.value); setAuftragFehler(""); }}
                aria-label="Begründung des Datenrettungsauftrags" placeholder="Begründung (40–300 Zeichen)" />
              <Btn size="sm" disabled={auftragLaeuft || auftragGrund.trim().length < 40 || auftragGrund.trim().length > 300}
                onClick={async () => {
                  if (auftragLaeuft) return;
                  setAuftragLaeuft(true);
                  try {
                    const r = await akt.datenrettungBeauftragen({ art: "antrag", personId: pid, datum, antragId: a.id, grund: auftragGrund.trim() });
                    if (r && r.ok) { setAuftrag(null); setAuftragGrund(""); setAuftragFehler(""); }
                    else setAuftragFehler((r && r.fehler) || "Der Datenrettungsauftrag ließ sich nicht speichern.");
                  } catch (e) {
                    setAuftragFehler((e && e.message) || "Der Datenrettungsauftrag ließ sich nicht speichern.");
                  } finally {
                    setAuftragLaeuft(false);
                  }
                }}>Auftrag speichern</Btn>
              <Btn size="sm" onClick={() => { setAuftrag(null); setAuftragFehler(""); }}>Abbrechen</Btn>
              {auftragFehler && <p className="leise" role="alert">{auftragFehler}</p>}
            </div>)}
          {ablehnen === a.id && darfEntscheiden && akt && (
            <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 6, flexWrap: "wrap" }}>
              <Inp value={text} onChange={(e) => setText(e.target.value)} aria-label="Begründung der Ablehnung" placeholder="Begründung (mindestens 10 Zeichen)" style={{ flex: 1, minWidth: "min(240px, 100%)" }} />
              <Btn size="sm" kind="danger" disabled={entscheidet || text.trim().length < 10}
                onClick={async () => { if (await entscheiden(pid, datum, a, "abgelehnt", text)) setAblehnen(null); }}>Ablehnung speichern</Btn>
              <Btn size="sm" onClick={() => setAblehnen(null)}>Abbrechen</Btn>
            </div>)}
          {nach && nach.id === a.id && darfEntscheiden && akt && (
            <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 6, flexWrap: "wrap" }} data-befund="nachklaerung">
              <span style={{ color: C.warn, fontWeight: 600 }}>Klärungsfrist abgelaufen — {nach.entscheidung === "genehmigt" ? "Genehmigen" : "Ablehnen"} nur
                noch als nachträgliche Klärung mit Begründung.</span>
              <Inp value={nachText} onChange={(e) => setNachText(e.target.value)} aria-label="Begründung der nachträglichen Klärung"
                placeholder="Begründung (mindestens 20 Zeichen)" style={{ flex: 1, minWidth: "min(240px, 100%)" }} />
              <Btn size="sm" kind={nach.entscheidung === "genehmigt" ? "ok" : "danger"} disabled={entscheidet || nachText.trim().length < 20}
                onClick={async () => { if (await entscheiden(pid, datum, a, nach.entscheidung, nach.begruendung, nachText.trim())) setAblehnen(null); }}>Nachträglich klären</Btn>
              <Btn size="sm" onClick={() => setNach(null)}>Abbrechen</Btn>
            </div>)}
        </div>);
      })}
    </div>);
}
