/* Rückfrage vor einer Abwesenheit, in deren Zeitraum ausdrückliche Einteilungen stehen (src/lib/abwesenheit-einteilungen.js):
   freigeben, bewusst stehen lassen oder abbrechen. Abbrechen (auch Escape) ändert nichts. Nur vorhandene Bausteine. */
import { useEffect } from "react";
import { Sheet } from "../ui/leisten.jsx";
import { Btn } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { fKurz } from "../lib/datum.js";
import { abwArt } from "../lib/fachlogik.js";
import { HINDERNIS_TEXT } from "../lib/abwesenheit-einteilungen.js";

/** Die beantwortete Frage an die Aktion zurückgeben, die sie gestellt hat. */
export function einteilungsfrageAntworten(akt, frage, freigeben) {
  const wahl = { freigeben };
  if (frage.wunschId) akt.wunschEntscheiden(frage.wunschId, true, wahl);
  else if (frage.antragId) akt.entscheideAntrag(frage.antragId, true, frage.text, wahl);
  else akt.neueAbwesenheit(frage.pid, frage.art, frage.von, frage.bis, wahl);
}

/** Die Warteschlange offener Fragen: gezeigt wird die erste; Fragen eines anderen Betriebs werden verworfen. */
export function Einteilungsfragen({ fragen, setFragen, m, akt }) {
  const eigene = fragen.filter((f) => f.mandantId === m.id);
  const fremde = eigene.length !== fragen.length;
  useEffect(() => { if (fremde) setFragen((q) => q.filter((f) => f.mandantId === m.id)); }, [fremde, m.id, setFragen]);
  const frage = eigene[0];
  if (!frage) return null;
  return <Einteilungsfrage key={frage.schluessel} frage={frage} m={m} akt={akt}
    onSchliessen={() => setFragen((q) => q.filter((f) => f.schluessel !== frage.schluessel))} />;
}

export function Einteilungsfrage({ frage, m, akt, onSchliessen }) {
  const p = m.personen.find((x) => x.id === frage.pid);
  const dienst = (id) => (id === "-" ? "frei" : (m.dienstarten.find((x) => x.id === id) || {}).name || id);
  const frei = frage.zellen.filter((z) => !z.hindernis);
  const tun = frage.antragId ? "genehmigen" : "eintragen";
  const antworten = (freigeben) => { onSchliessen(); einteilungsfrageAntworten(akt, frage, freigeben); };
  return (
    <Sheet open onClose={onSchliessen} titel="Einteilungen im Zeitraum" width={620}>
      <p style={{ fontSize: 13.5, lineHeight: 1.6, margin: "0 0 14px" }}>
        {p ? `${p.vorname} ${p.nachname}` : "Diese Person"}: {abwArt(frage.art).label} vom {fKurz(frage.von)} bis {fKurz(frage.bis)}{" "}
        In diesem Zeitraum {frage.zellen.length === 1 ? "steht eine Einteilung" : `stehen ${frage.zellen.length} Einteilungen`}.</p>
      <ul style={{ margin: "0 0 14px", paddingLeft: 20, fontSize: 13.5, lineHeight: 1.7 }}>
        {frage.zellen.map((z) => (
          <li key={z.tag}>{fKurz(z.tag)} · {dienst(z.dienstId)}
            {z.hindernis && <span style={{ color: C.dim }}> — bleibt stehen: {HINDERNIS_TEXT[z.hindernis]}</span>}</li>))}
      </ul>
      <p style={{ fontSize: 13, color: C.dim, lineHeight: 1.6, margin: "0 0 18px" }}>
        Freigeben entfernt die Einteilung; ohne die Abwesenheit gälte an dem Tag wieder die Schichtfolge. Stehen gelassene
        Einteilungen meldet die Prüfung als Dienst trotz Abwesenheit, und sie gelten wieder, wenn die Abwesenheit gelöscht wird.
        {" "}{frage.antragId ? "Abbrechen: Der Antrag bleibt offen und wird nicht genehmigt; nichts wird geändert."
          : "Abbrechen: Die Abwesenheit wird nicht eingetragen; nichts wird geändert."}</p>
      <div style={{ display: "flex", gap: 9, flexWrap: "wrap", justifyContent: "flex-end" }}>
        <Btn kind="quiet" onClick={onSchliessen}>Abbrechen</Btn>
        <Btn onClick={() => antworten([])}>Stehen lassen und {tun}</Btn>
        {frei.length > 0 && (
          <Btn kind="primary" onClick={() => antworten(frei)}>
            {frei.length < frage.zellen.length ? `${frei.length} freigeben` : "Freigeben"} und {tun}</Btn>)}
      </div>
    </Sheet>);
}
