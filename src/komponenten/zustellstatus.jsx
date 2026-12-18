/* ==========================================================================
   ZUSTELLSTATUS IM POSTFACH (Mitteilungen aller Rollen mit eigener Person)

   GET /zustellung/status gab es schon, die Oberfläche fragte ihn nie: Wer eine Antwort auf einen Antrag erwartete, sah nicht,
   ob die E-Mail oder die Gerätemitteilung hinausgegangen war oder warum nicht. Diese Zeile steht unter jeder Mitteilung
   (Rechner und Telefon). Ein Abruf für alle Zeilen: Der Stand wird beim ersten Zeichnen geladen und kurz gemerkt.
   Ohne Sitzung, ohne Person oder bei einer Störung steht nichts da — der Status ist Zusatz, nie Voraussetzung.
   ========================================================================== */
import { useState, useEffect } from "react";
import * as SP from "../speicher.js";
import { C } from "../farben.js";
import { statusJeMitteilung, zustellProblem } from "../lib/zustellstatus.js";

const FRIST_MS = 15000;
/** @type {{ t: number, p: Promise<Map<string, any[]>> } | null} */
let gemerkt = null;

/** Ein Abruf für alle Zeilen; nach FRIST_MS wird neu gefragt (wer das Postfach erneut öffnet, sieht den neuen Stand). */
export function zustellStandLaden(laden = SP.zustellStatusLaden, jetzt = Date.now()) {
  if (!gemerkt || jetzt - gemerkt.t > FRIST_MS) gemerkt = { t: jetzt, p: laden().then(statusJeMitteilung, () => new Map()) };
  return gemerkt.p;
}
/** Nur für Prüfungen. */
export const zustellStandVergessen = () => { gemerkt = null; };

/** Die Darstellung ohne Zustand (prüfbar ohne Server). */
export function ZustellStatusText({ eintraege }) {
  if (!eintraege || !eintraege.length) return null;
  return (
    <div style={{ marginTop: 6, fontSize: 12, lineHeight: 1.5, color: zustellProblem(eintraege) ? C.warn : C.dimmer }}
      aria-label="Zustellung dieser Mitteilung">
      {eintraege.map((x) => <div key={x.kanal}>{x.satz}</div>)}
    </div>);
}

/** @param {{ id: string, laden?: Function }} props */
export function ZustellStatus({ id, laden }) {
  const [eintraege, setEintraege] = useState(null);
  useEffect(() => {
    let weg = false;
    zustellStandLaden(laden).then((m) => { if (!weg) setEintraege(m.get(String(id)) || null); });
    return () => { weg = true; };
  }, [id]);   // eslint-disable-line react-hooks/exhaustive-deps
  return <ZustellStatusText eintraege={eintraege} />;
}
