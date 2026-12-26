/* ==========================================================================
   LEITSTAND-HINWEISE OHNE KI (WP-I29, Oberfläche) — Karte für Leitung und Planung im Lagebild

   Nur lesend: POST /api/leitstand-hinweise, auf Anforderung. Sichtbar nur, wenn der Server `leitstandHinweise` meldet.
   Das Wochenbriefing (F4) ist der Leitung vorbehalten. Die Sätze kommen vom Server; was er nicht bewertet, wird genannt. `start`: ein schon geladener Stand (Prüfung).
   ========================================================================== */
import { useState } from "react";
import * as SP from "../speicher.js";
import { auswertungAn } from "../lib/auswertung-schalter.js";
import { heute, fKurz } from "../lib/datum.js";
import { Btn, Card, Field, Inp } from "../ui/bausteine.jsx";
import { sitzRolle } from "../lib/planer-oberflaeche.js";

export const HINWEIS_ARTEN = { fruehwarnungen: "Frühwarnungen", abschluss: "Abschluss-Prüfliste", briefing: "Wochenbriefing" };
export const NICHT_BEWERTET = {
  ueberstundengrenze: "Überstundengrenze", zuschlagszuordnung: "Zuschlagszuordnung",
  vormonatsabweichung: "Abweichung zum Vormonat", fehlende_zeiterfassung: "fehlende Zeiterfassung",
};

function Ergebnis({ e }) {
  const punkte = (e.art === "fruehwarnungen" ? e.ereignisse : e.punkte) || [];
  const offen = Array.isArray(e.nichtBewertet) ? e.nichtBewertet : [];
  return (
    <div role="status" data-hinweise={e.art}>
      <strong>{`${HINWEIS_ARTEN[e.art]}${e.von ? ` ${fKurz(e.von)} bis ${fKurz(e.bis)}` : ""}`}</strong>
      {punkte.length ? <ul>{punkte.map((p) => <li key={p.id}>{p.satz}</li>)}</ul> : <p>Keine Hinweise.</p>}
      {e.abgeschnitten && <p>Es werden nur die ersten Hinweise gezeigt.</p>}
      {offen.length > 0 && <p>{`Nicht bewertet: ${offen.map((x) => NICHT_BEWERTET[x] || x).join(", ")}.`}</p>}
      {e.zusammenfassung && e.zusammenfassung.verfuegbar === true
        && typeof e.zusammenfassung.text === "string" && e.zusammenfassung.text.trim()
        && e.zusammenfassung.kennzeichnung && e.zusammenfassung.kennzeichnung.kiGestuetzt === true
        && e.zusammenfassung.kennzeichnung.entwurf === true
        && e.zusammenfassung.kennzeichnung.veroeffentlicht === false && (
        <section aria-label="KI-Entwurf (nicht veröffentlicht)">
          <strong>KI-Entwurf (nicht veröffentlicht):</strong> {e.zusammenfassung.text}
        </section>
      )}
    </div>);
}

export function LeitstandHinweise({ sitz, api = SP, start = null }) {
  if (!auswertungAn("leitstandHinweise") || !sitz || !sitz.person || !["leitung", "planer"].includes(sitzRolle(sitz))) return null;
  return <Karte api={api} start={start} leitung={sitzRolle(sitz) === "leitung"} />;
}

function Karte({ api, start, leitung }) {
  const [ym, setYm] = useState((start && start.ym) || heute().slice(0, 7));
  const [ergebnis, setErgebnis] = useState(start);
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(false);

  const laden = async (art) => {
    setLaeuft(true); setFehler(null); setErgebnis(null);
    try { setErgebnis(await api.leitstandHinweise(art === "abschluss" ? { art, ym } : { art })); }
    catch (e) { setFehler(e && e.code === "aufwand" ? "Der Betrieb ist für diese Auswertung in einem Zug zu groß." : "Die Hinweise sind gerade nicht verfügbar."); }
    finally { setLaeuft(false); }
  };

  return (
    <Card className="kachel-karte auswertung-karte" data-leitstand-hinweise>
      <div className="kachel-karte-kopf"><strong>Leitstand-Hinweise · Hinweise auf Abruf</strong></div>
      <div>Feste Regeln ohne KI auf dem gespeicherten Stand. Nur zum Lesen, ohne Namen.</div>
      <div className="zeilenkachel">
        <Btn disabled={laeuft} onClick={() => laden("fruehwarnungen")}>{HINWEIS_ARTEN.fruehwarnungen}</Btn>
        {leitung && <Btn disabled={laeuft} onClick={() => laden("briefing")}>{HINWEIS_ARTEN.briefing}</Btn>}
        <Field label="Monat für den Abschluss"><Inp type="month" value={ym} disabled={laeuft}
          onChange={(ev) => { setYm(ev.target.value); setErgebnis(null); }} /></Field>
        <Btn disabled={laeuft || !ym} onClick={() => laden("abschluss")}>{HINWEIS_ARTEN.abschluss}</Btn>
      </div>
      {laeuft && <p role="status">Wird berechnet …</p>}
      {ergebnis && <Ergebnis e={ergebnis} />}
      {fehler && <p role="alert">{fehler}</p>}
    </Card>);
}
