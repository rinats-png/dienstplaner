/* ==========================================================================
   ERKLÄRER (WP-I22) — „Erklären“ am Befund der Prüfung (F2) und „Warum steht das so?“ im Tagesfenster (F1)

   Zeigt die BERECHNETEN Sätze des Servers (server/lib/intelligence/funktionen/erklaerer.mjs). Es steht nichts von „KI“ darauf.
   Nur Leitung und Planung; ohne Freigabe des Servers wird nichts gerendert. Texte nur als Text, kein Netz in dieser Datei.
   ========================================================================== */
import { useEffect, useRef, useState } from "react";
import { Btn, Sel, Field } from "../../ui/bausteine.jsx";
import { erklaererStatus, erklaererLaden, zugangsdaten } from "../../speicher.js";

export const istDemoErklaerer = () => {
  try { return typeof zugangsdaten === "function" && zugangsdaten()?.demo === true; } catch { return false; }
};

export const ERKLAERER_ROLLEN = Object.freeze(["leitung", "planer"]);
export const ERKLAERER_TEXTE = Object.freeze({
  befund: "Erklären", befundZu: "Erklärung ausblenden", zelle: "Warum steht das so?", person: "Person", wahl: "Bitte wählen",
  knopf: "Erklärung anzeigen", wartet: "Wird berechnet …", ist: "Stand", soll: "Vorgabe", schritt: "Möglicher Schritt",
  leer: "Dazu liegen derzeit keine weiteren Befunde oder Erklärungen vor.",
  aus: "Diese Erklärung ist derzeit nicht freigeschaltet.",
  verboten: "Diese Erklärung steht für deine Rolle oder deinen Tarif derzeit nicht zur Verfügung.",
  ungueltig: "Diese Anfrage konnte nicht erklärt werden. Bitte die Auswahl prüfen.",
  voruebergehend: "Die Erklärung ist vorübergehend nicht verfügbar. Bitte in einigen Sekunden noch einmal versuchen.",
  zuViele: "Zu viele Anfragen in kurzer Zeit. Bitte kurz warten.",
  fehler: "Das konnte nicht erklärt werden. Bitte noch einmal versuchen.",
});
const text = (w) => (typeof w === "string" ? w : "");

/** Freigegebene Funktionen („F1“, „F2“); andere Rollen fragen den Server gar nicht erst. */
export function useErklaerer(rolle, status = erklaererStatus) {
  const [frei, setFrei] = useState([]);
  useEffect(() => {
    let aktiv = true;
    if (istDemoErklaerer()) return () => { aktiv = false; };
    if (ERKLAERER_ROLLEN.includes(rolle)) status().then((s) => { if (aktiv && s && Array.isArray(s.funktionen)) setFrei(s.funktionen); }).catch(() => {});
    return () => { aktiv = false; };
  }, [status, rolle]);
  return ERKLAERER_ROLLEN.includes(rolle) ? frei : [];
}

export async function erklaerungHolen(anfrage, laden = erklaererLaden) {
  try {
    const r = await laden(anfrage);
    if (r && r.status === 200 && r.daten && Array.isArray(r.daten.befunde)) return { ergebnis: r.daten, meldung: "" };
    if (r && r.status === 429) return { ergebnis: null, meldung: ERKLAERER_TEXTE.zuViele };
    if (r && r.status === 404) return { ergebnis: null, meldung: ERKLAERER_TEXTE.aus };
    if (r && r.status === 403) return { ergebnis: null, meldung: ERKLAERER_TEXTE.verboten };
    if (r && r.status === 400) return { ergebnis: null, meldung: ERKLAERER_TEXTE.ungueltig };
    if (r && (r.status === 503 || r.status === 504)) return { ergebnis: null, meldung: ERKLAERER_TEXTE.voruebergehend };
    return { ergebnis: null, meldung: ERKLAERER_TEXTE.fehler };
  } catch (err) {
    if (err && (err.name === "AbortError" || err.name === "TimeoutError")) return { ergebnis: null, meldung: ERKLAERER_TEXTE.voruebergehend };
    return { ergebnis: null, meldung: ERKLAERER_TEXTE.fehler };
  }
}

export function Erklaerung({ ergebnis }) {
  if (!ergebnis || !Array.isArray(ergebnis.befunde)) return null;
  const saetze = Array.isArray(ergebnis.saetze) ? ergebnis.saetze : [];
  const hatZusammenfassung = Boolean(ergebnis.zusammenfassung && text(ergebnis.zusammenfassung.text).trim());
  if (!saetze.length && !ergebnis.befunde.length && !hatZusammenfassung) {
    return <p style={{ fontSize: 13, margin: "4px 0" }}>{ERKLAERER_TEXTE.leer}</p>;
  }
  return (
    <div style={{ fontSize: 13, lineHeight: 1.55, overflowWrap: "anywhere", maxWidth: "80ch" }}>
      {saetze.map((s, i) => <p key={i} style={{ margin: "4px 0" }}>{text(s)}</p>)}
      {ergebnis.befunde.map((b, i) => (
        <div key={i} style={{ margin: "8px 0" }}>
          <p style={{ margin: "2px 0" }}><strong>{text(b.stufe)}:</strong> {text(b.was)}</p>
          {text(b.ist) && <p style={{ margin: "2px 0" }}>{ERKLAERER_TEXTE.ist}: {b.ist}</p>}
          {text(b.soll) && <p style={{ margin: "2px 0" }}>{ERKLAERER_TEXTE.soll}: {b.soll}</p>}
          <p style={{ margin: "2px 0" }}>{ERKLAERER_TEXTE.schritt}: {text(b.naechsterSchritt)}</p>
        </div>))}
      {ergebnis.zusammenfassung && ergebnis.zusammenfassung.verfuegbar === false && <p style={{ margin: "6px 0 0" }}>{text(ergebnis.zusammenfassung.text)}</p>}
      {ergebnis.zusammenfassung && ergebnis.zusammenfassung.verfuegbar === true
        && text(ergebnis.zusammenfassung.text).trim()
        && ergebnis.zusammenfassung.kennzeichnung
        && ergebnis.zusammenfassung.kennzeichnung.kiGestuetzt === true
        && ergebnis.zusammenfassung.kennzeichnung.entwurf === true
        && ergebnis.zusammenfassung.kennzeichnung.veroeffentlicht === false && (
        <section aria-label="KI-Entwurf (nicht veröffentlicht)" style={{ margin: "6px 0 0" }}>
          <p style={{ margin: "2px 0" }}><strong>KI-Entwurf (nicht veröffentlicht):</strong> {text(ergebnis.zusammenfassung.text)}</p>
          {text(ergebnis.zusammenfassung.hinweis) && <p style={{ margin: "2px 0" }}>{text(ergebnis.zusammenfassung.hinweis)}</p>}
        </section>)}
    </div>);
}

function useAbruf(laden) {
  const [s, setS] = useState({ busy: false, ergebnis: null, meldung: "" });
  const nr = useRef(0);
  const aktivRef = useRef(true);
  useEffect(() => {
    aktivRef.current = true;
    return () => { aktivRef.current = false; nr.current += 1; };
  }, []);
  const holen = async (anfrage) => {
    const meins = ++nr.current;
    setS({ busy: true, ergebnis: null, meldung: "" });
    const r = await erklaerungHolen(anfrage, laden);
    if (aktivRef.current && nr.current === meins) setS({ busy: false, ...r });
  };
  const leeren = () => { nr.current++; if (aktivRef.current) setS({ busy: false, ergebnis: null, meldung: "" }); };
  return [s, holen, leeren];
}

/** F2: Knopf unter einem Befund der Prüfung. `frei` entscheidet der Aufrufer über useErklaerer. */
export function BefundErklaerung({ frei, befund, einheit, laden = erklaererLaden }) {
  const [s, holen, leeren] = useAbruf(laden);
  if (!frei || !befund) return null;
  const offen = !!(s.ergebnis || s.meldung);
  const anfrage = { art: "befund", befundId: befund.id, datum: befund.datum, ...(einheit ? { einheit: String(einheit) } : {}) };
  return (
    <div className="noprint" style={{ padding: "0 var(--pad-x) 8px" }}>
      <Btn size="sm" disabled={s.busy} aria-expanded={offen} aria-label={`${offen ? ERKLAERER_TEXTE.befundZu : ERKLAERER_TEXTE.befund}: ${befund.titel}`}
        onClick={() => (offen ? leeren() : holen(anfrage))}>{offen ? ERKLAERER_TEXTE.befundZu : ERKLAERER_TEXTE.befund}</Btn>
      <div role="status" aria-live="polite">{s.busy ? ERKLAERER_TEXTE.wartet : s.meldung}<Erklaerung ergebnis={s.ergebnis} /></div>
    </div>);
}

/** F1: im Tagesfenster Person wählen und die Planzelle erklären lassen. */
export function ZellenErklaerung({ rolle, personen, datum, status = erklaererStatus, laden = erklaererLaden }) {
  const frei = useErklaerer(rolle, status).includes("F1");
  const [personId, setPersonId] = useState("");
  const [s, holen, leeren] = useAbruf(laden);
  useEffect(() => { setPersonId(""); leeren(); }, [datum]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!frei) return null;
  const wahl = (Array.isArray(personen) ? personen : []).map((p) => ({ id: String(p.id), name: `${text(p.vorname)} ${text(p.nachname)}`.trim() }))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
  return (
    <section className="noprint" aria-label={ERKLAERER_TEXTE.zelle} style={{ marginTop: 22 }}>
      <h3 style={{ fontSize: 14, margin: "0 0 8px" }}>{ERKLAERER_TEXTE.zelle}</h3>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
        <Field label={ERKLAERER_TEXTE.person}>
          <Sel value={personId} onChange={(ev) => { setPersonId(ev.target.value); leeren(); }}>
            <option value="">{ERKLAERER_TEXTE.wahl}</option>
            {wahl.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Sel>
        </Field>
        <Btn disabled={!personId || s.busy} onClick={() => holen({ art: "zelle", personId, datum })}>{ERKLAERER_TEXTE.knopf}</Btn>
      </div>
      <div role="status" aria-live="polite">{s.busy ? ERKLAERER_TEXTE.wartet : s.meldung}<Erklaerung ergebnis={s.ergebnis} /></div>
    </section>);
}
