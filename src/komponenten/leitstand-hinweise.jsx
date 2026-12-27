/* ==========================================================================
   LEITSTAND-HINWEISE OHNE KI (WP-I29, Oberfläche) — Karte für Leitung und Planung im Lagebild

   Nur lesend: POST /api/leitstand-hinweise, auf Anforderung. Sichtbar nur, wenn der Server `leitstandHinweise` meldet.
   Das Wochenbriefing (F4) ist der Leitung vorbehalten. Die Sätze kommen vom Server; was er nicht bewertet, wird genannt. `start`: ein schon geladener Stand (Prüfung).
   ========================================================================== */
import { useState } from "react";
import * as SP from "../speicher.js";
import { auswertungAn } from "../lib/auswertung-schalter.js";
import { heute, fKurz } from "../lib/datum.js";
import { Btn, Card, Field, Inp, Pill } from "../ui/bausteine.jsx";
import { sitzRolle } from "../lib/planer-oberflaeche.js";
import "../crystal15/leitstand-nachtlauf.css";

export const HINWEIS_ARTEN = { fruehwarnungen: "Frühwarnungen", abschluss: "Abschluss-Prüfliste", briefing: "Wochenbriefing" };
export const NICHT_BEWERTET = {
  ueberstundengrenze: "Überstundengrenze", zuschlagszuordnung: "Zuschlagszuordnung",
  vormonatsabweichung: "Abweichung zum Vormonat", fehlende_zeiterfassung: "fehlende Zeiterfassung",
};

const kennzeichnungGueltig = (k) => !!k && typeof k === "object"
  && k.kiGestuetzt === true && k.entwurf === true && k.veroeffentlicht === false;

function bausteinText(b) {
  if (typeof b === "string") return b;
  if (b && typeof b === "object" && typeof b.text === "string") return b.text;
  return null;
}

function NachtlaufEntwurfInhalt({ ergebnis }) {
  if (!ergebnis || typeof ergebnis !== "object" || !kennzeichnungGueltig(ergebnis.kennzeichnung)) {
    return <p className="c15-nl-leer" role="status">Für diesen Betrieb liegt derzeit kein gespeicherter KI-Entwurf vor.</p>;
  }
  const ant = ergebnis.antwort && typeof ergebnis.antwort === "object" ? ergebnis.antwort : null;
  const text = ant && typeof ant.text === "string" ? ant.text.trim() : "";
  const bausteine = ant && Array.isArray(ant.bausteine)
    ? ant.bausteine.map(bausteinText).filter((x) => typeof x === "string" && x.trim())
    : [];
  if (!text && !bausteine.length) {
    return <p className="c15-nl-leer" role="status">Für diesen Betrieb liegt derzeit kein gespeicherter KI-Entwurf vor.</p>;
  }
  const tagText = typeof ergebnis.tag === "string" && /^\d{4}-\d{2}-\d{2}$/.test(ergebnis.tag) ? fKurz(ergebnis.tag) : null;
  return (
    <div className="c15-nl-box" role="status" data-nachtlauf-entwurf="vorhanden">
      <div className="c15-nl-meta">
        <Pill size="sm" tone="warn">KI-Entwurf · nicht veröffentlicht</Pill>
        <Pill size="sm" tone={ergebnis.kennzeichnung.geprueft === true ? "ok" : "neutral"}>
          {ergebnis.kennzeichnung.geprueft === true ? "geprüft" : "ungeprüft"}
        </Pill>
        {tagText && <span>{`Stand: ${tagText}`}</span>}
      </div>
      {text && <p className="c15-nl-text">{text}</p>}
      {bausteine.length > 0 && (
        <ul className="c15-nl-liste">
          {bausteine.map((zeile, idx) => <li key={idx}>{zeile}</li>)}
        </ul>
      )}
    </div>
  );
}

function NachtlaufEntwurf({ api, start = null }) {
  const [zustand, setZustand] = useState(start);
  const [laeuft, setLaeuft] = useState(false);

  const laden = async () => {
    setLaeuft(true);
    try {
      const daten = await api.leitstandNachtlauf({ funktion: "F12" });
      setZustand({ status: "geladen", ergebnis: daten && daten.ergebnis ? daten.ergebnis : null });
    } catch (e) {
      const nachricht = e && e.status === 503
        ? "Der Speicher für KI-Entwürfe ist derzeit nicht erreichbar."
        : "Der gespeicherte KI-Entwurf ist derzeit nicht verfügbar.";
      setZustand({ status: "fehler", fehler: nachricht });
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <section className="c15-nl-abschnitt" aria-label="Gespeicherter KI-Nachtlauf-Entwurf (Abschluss-Assistent)" data-leitstand-nachtlauf>
      <div className="c15-nl-kopf">
        <strong className="c15-nl-titel">Gespeicherter KI-Entwurf (F12 · Abschluss-Assistent)</strong>
        <Btn size="sm" disabled={laeuft} onClick={laden}>KI-Entwurf laden</Btn>
      </div>
      {laeuft && <p className="c15-nl-leer" role="status">Gespeicherter KI-Entwurf wird geladen …</p>}
      {!laeuft && zustand && zustand.status === "geladen" && <NachtlaufEntwurfInhalt ergebnis={zustand.ergebnis} />}
      {!laeuft && zustand && zustand.status === "fehler" && <p className="c15-nl-fehler" role="alert">{zustand.fehler}</p>}
    </section>
  );
}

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
        && kennzeichnungGueltig(e.zusammenfassung.kennzeichnung) && (
        <section aria-label="KI-Entwurf (nicht veröffentlicht)">
          <strong>KI-Entwurf (nicht veröffentlicht):</strong> {e.zusammenfassung.text}
        </section>
      )}
    </div>);
}

export function LeitstandHinweise({ sitz, api = SP, start = null, nachtlaufStart = null }) {
  if (!auswertungAn("leitstandHinweise") || !sitz || !sitz.person || !["leitung", "planer"].includes(sitzRolle(sitz))) return null;
  return <Karte api={api} start={start} nachtlaufStart={nachtlaufStart} leitung={sitzRolle(sitz) === "leitung"} />;
}

function Karte({ api, start, nachtlaufStart, leitung }) {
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
      {auswertungAn("leitstandNachtlauf") && <NachtlaufEntwurf api={api} start={nachtlaufStart} />}
    </Card>);
}
