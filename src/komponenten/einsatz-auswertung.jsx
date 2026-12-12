/* ==========================================================================
   EINSATZAUSWERTUNG (N08C, Oberfläche) — Karte der Leitung in der Personalakte

   Nur lesend: GET /api/einsatzauswertung je Person und Monat, erst auf Knopfdruck (jeder Abruf wird protokolliert).
   Sichtbar nur, wenn der Server `einsatzAuswertung` meldet. Ist-Zeit, Abschluss und Lohnexport bleiben unberührt.
   `start`: ein schon geladener Stand (Prüfung).
   ========================================================================== */
import { useState } from "react";
import * as SP from "../speicher.js";
import { auswertungAn } from "../lib/auswertung-schalter.js";
import { fKurz, zeitpunktText } from "../lib/datum.js";
import { Btn, Card, Field, Inp } from "../ui/bausteine.jsx";

const stunden = (min) => `${(Math.round(((min || 0) / 60) * 100) / 100).toLocaleString("de-DE")} h`;
const ARTEN = { nacht: "Nacht", sonntag: "Sonntag", feiertag: "Feiertag", samstag: "Samstag" };
const FEHLER_EINSATZ = "Nicht auswertbar: Die Zeiten dieses Einsatzes bitte prüfen.";

function Zeile({ e, monat }) {
  const a = e.auswertung;
  const anteil = a && a.jeMonat && a.jeMonat[monat];
  const zuschlag = anteil ? Object.keys(ARTEN).filter((k) => anteil.zuschlag.arbeitszeit[k] > 0)
    .map((k) => `${ARTEN[k]} ${stunden(anteil.zuschlag.arbeitszeit[k])}`).join(", ") : "";
  const hinweise = [e.bestaetigt ? null : "noch nicht bestätigt", e.korrigiert ? "korrigiert" : null, e.abgeschlossen ? "Monat abgeschlossen" : null,
    ...(a ? a.befunde.map((b) => b.text) : [FEHLER_EINSATZ])].filter(Boolean);
  return (
    <tr data-einsatz={e.tag}>
      <td data-label="Tag">{fKurz(e.tag)}</td>
      <td data-label="Zeitraum">{a ? `${zeitpunktText(a.startAm)} bis ${zeitpunktText(a.endeAm)}` : "—"}</td>
      <td data-label="Arbeitszeit im Monat">{anteil ? `${stunden(anteil.arbeitMin)} (Pause ${anteil.pauseMin} min)` : "—"}</td>
      <td data-label="Zuschlagszeiten">{zuschlag || "—"}</td>
      <td data-label="Hinweise">{hinweise.join(" · ") || "—"}</td>
    </tr>);
}

function Ergebnis({ d }) {
  const ruhe = (d.ruhe || []).filter((r) => r.unterschritten || r.befund);
  const abweichung = d.schatten ? Object.keys(ARTEN).filter((k) => d.schatten.abweichung[k])
    .map((k) => `${ARTEN[k]} ${d.schatten.abweichung[k].toLocaleString("de-DE")} h`) : [];
  return (
    <div role="status">
      {d.einsaetze.length ? (
        <table className="raster raster-stapel" aria-label="Einsätze im Monat">
          <thead><tr><th scope="col">Tag</th><th scope="col">Zeitraum</th><th scope="col">Arbeitszeit im Monat</th><th scope="col">Zuschlagszeiten</th><th scope="col">Hinweise</th></tr></thead>
          <tbody>{d.einsaetze.map((e) => <Zeile key={e.tag} e={e} monat={d.monat} />)}</tbody>
        </table>) : <p>Keine erfassten Einsätze in diesem Monat.</p>}
      {ruhe.map((r, i) => <p key={r.vor || `offen-${i}`}>{r.befund ? r.befund.text
        : `Ruhezeit unterschritten vor dem Einsatz ab ${zeitpunktText(r.vor)}: ${r.stunden.toLocaleString("de-DE")} h statt ${r.noetigStunden} h.`}</p>)}
      {d.ausgelassen > 0 && <p>{`Geteilte Dienste werden hier nicht ausgewertet: ${d.ausgelassen}.`}</p>}
      {d.vorschlaege.length > 0 && <p>{`Getrennt gestempelt, möglicherweise ein Einsatz: ${d.vorschlaege.map((v) => `${fKurz(v.beginnTag)} und ${fKurz(v.endeTag)}`).join(", ")}.`}</p>}
      {abweichung.length > 0 && <p>{`Vergleichsrechnung der Zuschlagsstunden weicht ab (nur Anzeige): ${abweichung.join(", ")}.`}</p>}
    </div>);
}

export function EinsatzAuswertungKarte({ sitz, personId, ym, api = SP, start = null }) {
  if (!auswertungAn("einsatzAuswertung") || !sitz || !sitz.person || sitz.person.rolle !== "leitung") return null;
  return <Karte key={String(personId)} personId={personId} ym={ym} api={api} start={start} />;
}

function Karte({ personId, ym, api, start }) {
  const [wahl, setWahl] = useState(null);
  const [daten, setDaten] = useState(start);
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const monat = wahl ?? ym;

  const laden = async () => {
    setLaeuft(true); setFehler(null); setDaten(null);
    try { setDaten(await api.einsatzAuswertung({ person: personId, monat })); }
    catch (e) { setFehler(String((e && e.message) || e)); }
    finally { setLaeuft(false); }
  };

  return (
    <Card className="kachel-karte auswertung-karte" data-einsatz-auswertung>
      <div className="kachel-karte-kopf"><strong>Einsätze im Monat</strong></div>
      <div>Zeigt die erfassten Einsätze abschnittsgenau, nur zum Lesen. Jeder Abruf wird protokolliert.</div>
      <div className="zeilenkachel">
        <Field label="Monat der Auswertung"><Inp type="month" value={monat} disabled={laeuft}
          onChange={(ev) => { setWahl(ev.target.value); setDaten(null); setFehler(null); }} /></Field>
        <Btn disabled={laeuft || !monat} onClick={laden}>{laeuft ? "Lädt …" : "Auswerten"}</Btn>
      </div>
      {daten && daten.monat === monat && String(daten.person) === String(personId) && <Ergebnis d={daten} />}
      {fehler && <p role="alert">{fehler}</p>}
    </Card>);
}
