/* ==========================================================================
   PLAN-PROBELAUF EINER VORGABE (WP-I4, Oberfläche) — Karte der Leitung unter „Interne Vorgaben“

   Nur probeweise: POST /api/vorgaben-probelauf rechnet auf dem gespeicherten Stand und ändert nichts. Sichtbar nur, wenn
   der Server `vorgabenProbelauf` meldet. Ergebnis nur Zählwerte und Tage. `start`: ein schon geladener Stand (Prüfung).
   ========================================================================== */
import { useState } from "react";
import * as SP from "../speicher.js";
import { auswertungAn } from "../lib/auswertung-schalter.js";
import { heute, fKurz } from "../lib/datum.js";
import { Btn, Card, Field, Inp, Sel } from "../ui/bausteine.jsx";
import { sitzRolle } from "../lib/planer-oberflaeche.js";

const FEHLER = {
  "vorgabe-unbekannt": "Diese Vorgabe ist noch nicht gespeichert. Bitte nach dem Speichern erneut versuchen.",
  "vorgabe-ungueltig": "Diese Vorgabe ist unvollständig. Bitte zuerst bearbeiten.",
  aufwand: "Der Betrieb ist für einen Probelauf in einem Zug zu groß.",
};

function Ergebnis({ e }) {
  if (!e.wirktImPlan) return <p role="status">Diese Vorgabe wirkt derzeit nicht im Plan; es wurde nichts geprüft.</p>;
  const tage = Array.isArray(e.tage) ? e.tage : [];
  return (
    <div role="status">
      <p>{`${e.geprueft} Einteilungen geprüft, ${e.mitBefund} mit Befund.`}</p>
      {!e.vollstaendig && <p>{`Nicht vollständig geprüft: ${e.offen} Einteilungen blieben offen.`}</p>}
      {tage.length > 0 && <p>{`Betroffene Tage: ${tage.map((t) => fKurz(t)).join(", ")}`}</p>}
    </div>);
}

export function VorgabenProbelauf({ sitz, api = SP, start = null }) {
  if (!auswertungAn("vorgabenProbelauf") || !sitz || !sitz.person || sitzRolle(sitz) !== "leitung" || !sitz.mandant) return null;
  const liste = Array.isArray(sitz.mandant.vorgaben) ? sitz.mandant.vorgaben : [];
  if (!liste.length) return null;
  return <Karte liste={liste} api={api} start={start} />;
}

function Karte({ liste, api, start }) {
  const [wahl, setWahl] = useState(start ? start.vorgabeId : null);
  const [ym, setYm] = useState(start ? start.ym : heute().slice(0, 7));
  const [ergebnis, setErgebnis] = useState(start);
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const id = liste.some((v) => String(v.id) === wahl) ? wahl : String(liste[0].id);
  const neu = (setze) => (ev) => { setze(ev.target.value); setErgebnis(null); setFehler(null); };

  const rechnen = async () => {
    setLaeuft(true); setFehler(null); setErgebnis(null);
    try { setErgebnis(await api.vorgabenProbelauf({ id, ym })); }
    catch (e) { setFehler(FEHLER[e && e.code] || "Der Probelauf ist gerade nicht möglich."); }
    finally { setLaeuft(false); }
  };

  return (
    <Card className="kachel-karte auswertung-karte" data-vorgaben-probelauf>
      <div className="kachel-karte-kopf"><strong>Probelauf im Plan</strong></div>
      <div>Zeigt, was eine Vorgabe (auch ein Entwurf) im gespeicherten Plan eines Monats melden würde. Es wird nichts geändert.</div>
      <div className="zeilenkachel">
        <Field label="Vorgabe"><Sel value={id} disabled={laeuft} onChange={neu(setWahl)}>
          {liste.map((v) => <option key={v.id} value={String(v.id)}>{v.name}</option>)}</Sel></Field>
        <Field label="Monat"><Inp type="month" value={ym} disabled={laeuft} onChange={neu(setYm)} /></Field>
        <Btn disabled={laeuft || !ym} onClick={rechnen}>{laeuft ? "Rechnet …" : "Probelauf rechnen"}</Btn>
      </div>
      {ergebnis && ergebnis.vorgabeId === id && ergebnis.ym === ym && <Ergebnis e={ergebnis} />}
      {fehler && <p role="alert">{fehler}</p>}
    </Card>);
}
