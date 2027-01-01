/* ==========================================================================
   LEITSTAND-HINWEISE OHNE KI (WP-I29, Oberfläche) — Karte für Leitung und Planung im Lagebild

   Nur lesend: POST /api/leitstand-hinweise, auf Anforderung. Sichtbar nur, wenn der Server `leitstandHinweise` meldet.
   Das Wochenbriefing (F4) ist der Leitung vorbehalten. Die Sätze kommen vom Server; was er nicht bewertet, wird genannt. `start`: ein schon geladener Stand (Prüfung).
   ========================================================================== */
import { useEffect, useRef, useState } from "react";
import * as SP from "../speicher.js";
import { auswertungAn } from "../lib/auswertung-schalter.js";
import { heute, fKurz } from "../lib/datum.js";
import { Btn, Card, Field, Inp, Pill } from "../ui/bausteine.jsx";
import { sitzRolle } from "../lib/planer-oberflaeche.js";
import { istZeitfehler, strukturiertenFehlerText } from "../ansichten/intelligence/fehler-meldungen.js";
import "../crystal15/leitstand-nachtlauf.css";

export const HINWEIS_ARTEN = { fruehwarnungen: "Frühwarnungen", abschluss: "Abschluss-Prüfliste", briefing: "Wochenbriefing" };
export const NICHT_BEWERTET = {
  ueberstundengrenze: "Überstundengrenze", zuschlagszuordnung: "Zuschlagszuordnung",
  vormonatsabweichung: "Abweichung zum Vormonat", fehlende_zeiterfassung: "fehlende Zeiterfassung",
};
export const NICHT_BEWERTET_GRUENDE = Object.freeze({
  ueberstundengrenze: "Im Betrieb ist keine verbindliche Überstundengrenze als Datenfeld hinterlegt.",
  zuschlagszuordnung: "Die Zuschlagszuordnung ist fachlich nicht abschließend festgelegt und wird vorläufig nicht automatisch bewertet.",
  vormonatsabweichung: "Für Abweichungen zum Vormonat ist keine verbindliche Schwellen- oder Vergleichsregel festgelegt.",
  fehlende_zeiterfassung: "Es ist nicht festgelegt, welche fehlenden Zeiterfassungen gegenüber Plan oder Abwesenheit als Fehler zählen.",
});

const sitzGesperrt = (sitz) => !sitz || sitz.demo === true || sitz.nurSicherung === true
  || sitz.intelligence === true || sitz.platzhalter === true || sitz.support === true;
const personVorhanden = (sitz) => !!sitz && !!sitz.person
  && ((typeof sitz.person.id === "string" && sitz.person.id.trim().length > 0)
    || (typeof sitz.person.id === "number" && Number.isFinite(sitz.person.id)));
const ISO_TAG = /^\d{4}-\d{2}-\d{2}$/;
const MONAT = /^20\d{2}-(0[1-9]|1[0-2])$/;

const fehlerAntwort = (e) => {
  if (!e || typeof e !== "object") return null;
  if (e.daten && typeof e.daten === "object") return e;
  return {
    daten: {
      ...(typeof e.code === "string" ? { code: e.code } : {}),
      ...(typeof e.grund === "string" ? { grund: e.grund } : {}),
    },
  };
};

const kennzeichnungGueltig = (k) => !!k && typeof k === "object" && !Array.isArray(k)
  && k.kiGestuetzt === true && k.entwurf === true && k.veroeffentlicht === false;

function bausteinText(b) {
  if (typeof b === "string") return b;
  if (b && typeof b === "object" && typeof b.text === "string") return b.text;
  return null;
}

function NachtlaufEntwurfInhalt({ ergebnis, funktionen = ["F12"] }) {
  const erlaubteFunktionen = Array.isArray(funktionen)
    ? funktionen.filter((f) => typeof f === "string" && Object.hasOwn(NACHTLAUF_META, f))
    : [];
  const funktionErlaubt = !ergebnis
    || (typeof ergebnis.funktion === "string" && erlaubteFunktionen.includes(ergebnis.funktion));
  if (!ergebnis || typeof ergebnis !== "object" || Array.isArray(ergebnis) || !funktionErlaubt || !kennzeichnungGueltig(ergebnis.kennzeichnung)) {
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

const NACHTLAUF_META = Object.freeze({
  F12: Object.freeze({ titel: "F12 · Abschluss-Assistent", knopf: "KI-Entwurf laden", knopfMehr: "F12-Entwurf laden" }),
  F11: Object.freeze({ titel: "F11 · Frühwarnungen", knopf: "F11-Entwurf laden", knopfMehr: "F11-Entwurf laden" }),
  F4: Object.freeze({ titel: "F4 · Wochenbriefing", knopf: "F4-Entwurf laden", knopfMehr: "F4-Entwurf laden" }),
});

function NachtlaufEntwurf({ api, start = null, funktionen = ["F12"] }) {
  const erlaubteFunktionen = Array.isArray(funktionen)
    ? funktionen.filter((f) => typeof f === "string" && Object.hasOwn(NACHTLAUF_META, f))
    : [];
  const startFunktion = start && start.ergebnis && typeof start.ergebnis.funktion === "string"
    && erlaubteFunktionen.includes(start.ergebnis.funktion)
    ? start.ergebnis.funktion
    : null;
  const initialZustand = start && start.status === "geladen" && start.ergebnis && !startFunktion
    ? { status: "geladen", ergebnis: null }
    : start;
  const [zustand, setZustand] = useState(initialZustand);
  const [aktivFunktion, setAktivFunktion] = useState(startFunktion || erlaubteFunktionen[0] || "F12");
  const [laeuft, setLaeuft] = useState(false);
  const aktivRef = useRef(true);
  const seqRef = useRef(0);
  const funktionenRef = useRef(erlaubteFunktionen);
  funktionenRef.current = erlaubteFunktionen;
  useEffect(() => {
    aktivRef.current = true;
    return () => { aktivRef.current = false; seqRef.current += 1; };
  }, []);
  const effektivFunktion = erlaubteFunktionen.includes(aktivFunktion)
    ? aktivFunktion
    : (erlaubteFunktionen[0] || "F12");
  const meta = NACHTLAUF_META[effektivFunktion] || NACHTLAUF_META.F12;

  const laden = async (funktion) => {
    if (!erlaubteFunktionen.includes(funktion)) return;
    const seq = ++seqRef.current;
    setAktivFunktion(funktion);
    setLaeuft(true);
    try {
      const daten = await api.leitstandNachtlauf({ funktion });
      if (!aktivRef.current || seq !== seqRef.current || !funktionenRef.current.includes(funktion)) return;
      const roh = daten && typeof daten === "object" && !Array.isArray(daten) && daten.ok !== false
        && daten.ergebnis && typeof daten.ergebnis === "object" && !Array.isArray(daten.ergebnis)
        ? daten.ergebnis : null;
      const passend = roh && roh.funktion === funktion ? roh : null;
      setZustand({ status: "geladen", ergebnis: passend });
    } catch (e) {
      if (!aktivRef.current || seq !== seqRef.current) return;
      const status = e && typeof e.status === "number" ? e.status : 0;
      const strukt = status ? strukturiertenFehlerText(fehlerAntwort(e), status) : null;
      const nachricht = status === 401
        ? "Die Anmeldung ist abgelaufen. Bitte neu anmelden."
        : istZeitfehler(e) || status === 504
          ? "Der Abruf des gespeicherten KI-Entwurfs hat zu lange gedauert. Bitte in einigen Sekunden noch einmal versuchen."
          : strukt
            ? strukt
            : status === 503
              ? "Der Speicher für KI-Entwürfe ist derzeit nicht erreichbar."
              : "Der gespeicherte KI-Entwurf ist derzeit nicht verfügbar.";
      setZustand({ status: "fehler", fehler: nachricht });
    } finally {
      if (aktivRef.current && seq === seqRef.current) setLaeuft(false);
    }
  };

  return (
    <section className="c15-nl-abschnitt" aria-label={`Gespeicherter KI-Nachtlauf-Entwurf (${meta.titel})`} data-leitstand-nachtlauf>
      <div className="c15-nl-kopf">
        <strong className="c15-nl-titel">{`Gespeicherter KI-Entwurf (${meta.titel})`}</strong>
        <div className="c15-nl-aktionen">
          {erlaubteFunktionen.map((f) => (
            <Btn
              key={f}
              size="sm"
              disabled={laeuft}
              aria-pressed={!!zustand && effektivFunktion === f}
              data-nachtlauf-funktion={f}
              onClick={() => laden(f)}
            >
              {erlaubteFunktionen.length > 1 ? NACHTLAUF_META[f].knopfMehr : NACHTLAUF_META[f].knopf}
            </Btn>
          ))}
        </div>
      </div>
      {laeuft && <p className="c15-nl-leer" role="status">Gespeicherter KI-Entwurf wird geladen …</p>}
      {!laeuft && zustand && zustand.status === "geladen" && <NachtlaufEntwurfInhalt ergebnis={zustand.ergebnis} funktionen={erlaubteFunktionen} />}
      {!laeuft && zustand && zustand.status === "fehler" && <p className="c15-nl-fehler" role="alert">{zustand.fehler}</p>}
    </section>
  );
}

function Ergebnis({ e }) {
  if (!e || typeof e !== "object" || Array.isArray(e) || e.ok === false || !Object.hasOwn(HINWEIS_ARTEN, e.art)) {
    return <p role="alert">Die Hinweise sind gerade nicht verfügbar.</p>;
  }
  const rohPunkte = e.art === "fruehwarnungen" ? e.ereignisse : e.punkte;
  const punkte = (Array.isArray(rohPunkte) ? rohPunkte : [])
    .filter((p) => p && typeof p === "object" && typeof p.satz === "string" && p.satz.trim());
  const offen = (Array.isArray(e.nichtBewertet) ? e.nichtBewertet : [])
    .filter((x) => typeof x === "string" && x.trim());
  const offenGruende = offen.filter((x) => Object.hasOwn(NICHT_BEWERTET_GRUENDE, x));
  const zeitraum = typeof e.von === "string" && typeof e.bis === "string" && ISO_TAG.test(e.von) && ISO_TAG.test(e.bis)
    ? ` ${fKurz(e.von)} bis ${fKurz(e.bis)}` : "";
  return (
    <div role="status" data-hinweise={e.art}>
      <strong>{`${HINWEIS_ARTEN[e.art]}${zeitraum}`}</strong>
      {punkte.length ? <ul>{punkte.map((p, idx) => <li key={p.id ?? idx}>{p.satz}</li>)}</ul> : <p>Keine Hinweise.</p>}
      {e.abgeschnitten && <p>Es werden nur die ersten Hinweise gezeigt.</p>}
      {offen.length > 0 && <p>{`Nicht bewertet: ${offen.map((x) => (Object.hasOwn(NICHT_BEWERTET, x) ? NICHT_BEWERTET[x] : x)).join(", ")}.`}</p>}
      {offenGruende.length > 0 && (
        <details className="c15-nl-gruende" data-nicht-bewertet-gruende>
          <summary className="c15-nl-gruende-summary">Begründung zu nicht bewerteten Prüffeldern</summary>
          <ul className="c15-nl-gruende-liste">
            {offenGruende.map((x) => (
              <li key={x}>
                <strong>{`${Object.hasOwn(NICHT_BEWERTET, x) ? NICHT_BEWERTET[x] : x}:`}</strong>{" "}
                {NICHT_BEWERTET_GRUENDE[x]}
              </li>
            ))}
          </ul>
        </details>
      )}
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
  if (!auswertungAn("leitstandHinweise") || sitzGesperrt(sitz) || !personVorhanden(sitz) || !["leitung", "planer"].includes(sitzRolle(sitz))) return null;
  return <Karte sitz={sitz} api={api} start={start} nachtlaufStart={nachtlaufStart} leitung={sitzRolle(sitz) === "leitung"} />;
}

function Karte({ sitz, api, start, nachtlaufStart, leitung }) {
  const [ym, setYm] = useState((start && start.ym) || heute().slice(0, 7));
  const [ergebnis, setErgebnis] = useState(start);
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const aktivRef = useRef(true);
  const seqRef = useRef(0);
  const leitungRef = useRef(leitung);
  const sitzRef = useRef(sitz);
  leitungRef.current = leitung;
  sitzRef.current = sitz;
  useEffect(() => {
    aktivRef.current = true;
    return () => { aktivRef.current = false; seqRef.current += 1; };
  }, []);

  const laden = async (art) => {
    if (sitzGesperrt(sitzRef.current)) return;
    if (art !== "fruehwarnungen" && art !== "abschluss" && !(art === "briefing" && leitungRef.current)) return;
    if (art === "abschluss" && !MONAT.test(ym)) {
      setErgebnis(null);
      setFehler("Bitte einen gültigen Monat (JJJJ-MM) wählen.");
      return;
    }
    const seq = ++seqRef.current;
    setLaeuft(true); setFehler(null); setErgebnis(null);
    try {
      const daten = await api.leitstandHinweise(art === "abschluss" ? { art, ym } : { art });
      if (!aktivRef.current || seq !== seqRef.current || sitzGesperrt(sitzRef.current)) return;
      if (art === "briefing" && !leitungRef.current) return;
      const gueltig = !!daten && typeof daten === "object" && !Array.isArray(daten) && daten.ok !== false && daten.art === art;
      setErgebnis(gueltig ? daten : null);
      if (!gueltig) setFehler("Die Hinweise sind gerade nicht verfügbar.");
    }
    catch (e) {
      if (!aktivRef.current || seq !== seqRef.current) return;
      const status = e && typeof e.status === "number" ? e.status : 0;
      const strukt = status ? strukturiertenFehlerText(fehlerAntwort(e), status) : null;
      setFehler(e && e.code === "aufwand"
        ? "Der Betrieb ist für diese Auswertung in einem Zug zu groß."
        : status === 401
          ? "Die Anmeldung ist abgelaufen. Bitte neu anmelden."
          : istZeitfehler(e) || status === 504
            ? "Die Anfrage hat zu lange gedauert. Bitte in einigen Sekunden noch einmal versuchen."
            : strukt
              ? strukt
              : status === 503
                ? "Die Hinweise sind vorübergehend nicht erreichbar. Bitte in einigen Sekunden noch einmal versuchen."
                : "Die Hinweise sind gerade nicht verfügbar.");
    }
    finally { if (aktivRef.current && seq === seqRef.current) setLaeuft(false); }
  };

  const sichtbaresErgebnis = ergebnis && (leitung || ergebnis.art !== "briefing") ? ergebnis : null;

  const nachtlaufFunktionen = [
    ...(auswertungAn("leitstandNachtlauf") ? ["F12"] : []),
    ...(auswertungAn("leitstandNachtlaufF11") ? ["F11"] : []),
    ...(leitung && auswertungAn("leitstandNachtlaufF4") ? ["F4"] : []),
  ];

  return (
    <Card className="kachel-karte auswertung-karte" data-leitstand-hinweise>
      <div className="kachel-karte-kopf"><strong>Leitstand-Hinweise · Hinweise auf Abruf</strong></div>
      <div>Feste Regeln ohne KI für die Berechnung auf dem gespeicherten Stand; optionale Textzusammenfassungen oder gespeicherte Nachtlauf-Entwürfe werden gesondert als KI-Entwurf gekennzeichnet. Nur zum Lesen, ohne Namen. Vor einem Einsatz zur Leistungs- oder Verhaltenskontrolle ist die zuständige Vertretung zu beteiligen (§ 87 Abs. 1 Nr. 6 BetrVG; im öffentlichen Dienst bzw. bei kirchlichen Trägern entsprechend PersVG/MAV).</div>
      <div className="zeilenkachel">
        <Btn disabled={laeuft} onClick={() => laden("fruehwarnungen")}>{HINWEIS_ARTEN.fruehwarnungen}</Btn>
        {leitung && <Btn disabled={laeuft} onClick={() => laden("briefing")}>{HINWEIS_ARTEN.briefing}</Btn>}
        <Field label="Monat für den Abschluss"><Inp type="month" value={ym} disabled={laeuft}
          onChange={(ev) => { seqRef.current += 1; setLaeuft(false); setYm(ev.target.value); setErgebnis(null); setFehler(null); }} /></Field>
        <Btn disabled={laeuft || !ym} onClick={() => laden("abschluss")}>{HINWEIS_ARTEN.abschluss}</Btn>
      </div>
      {laeuft && <p role="status">Wird berechnet …</p>}
      {sichtbaresErgebnis && <Ergebnis e={sichtbaresErgebnis} />}
      {fehler && <p role="alert">{fehler}</p>}
      {nachtlaufFunktionen.length > 0 && <NachtlaufEntwurf api={api} start={nachtlaufStart} funktionen={nachtlaufFunktionen} />}
    </Card>);
}
