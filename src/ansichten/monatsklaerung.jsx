/* W9-Lohn 8: Klärungsvorgang für nicht reproduzierbare Lohnzeilen — Oberfläche (nur Leitung, nur mit CENTRIC_LOHN_KLAERUNG).
   Der Server stellt die Anlässe fest und entscheidet (lib/monatsabschluss.mjs, klaerung); die Oberfläche zeigt Status, Anlass
   und löst „eröffnen“, „vermerken“ und „schließen“ aus. Der Vorgang dokumentiert nur: Stunden, Zeilen, Freeze und Export
   bleiben unverändert, maßgeblich bleibt der bestätigte Export. Ohne den Merker `klaerung` des Servers zeichnet sie nichts. */
import { useState } from "react";
import { darf } from "../lib/berechtigung.js";
import { C } from "../farben.js";
import { monatText, KLAERUNG_TEXT, KLAERUNG_ERGEBNISSE } from "../../server/lib/monatsabschluss.mjs";
import { KLAERUNG_ANLASS_TEXT, klaerungAnlassCode } from "../lib/fachlogik.js";
import { lohnSchalter } from "../lib/lohn-schalter.js";
import { Btn, Sel, Inp, Field } from "../ui/bausteine.jsx";
import { fDatum } from "../lib/datum.js";
import { werName } from "../lib/wer-name.js";

/** Der Anlass-Text zu einem Code (unbekannte Codes erscheinen unverändert); die Leitung bekommt die Anlässe als Objekte mit `code`. @param {unknown} code */
export const klaerungAnlassText = (code) => { const c = klaerungAnlassCode(code); return KLAERUNG_ANLASS_TEXT[/** @type {string} */ (c)] || c; };

const VERLAUF_ART = { eroeffnet: "Eröffnet", vermerk: "Vermerk", geschlossen: "Geschlossen" };
/** Der Verlauf des Vorgangs, wie der Server ihn der Leitung liefert (Art, Zeitpunkt, Name, eingegebene Begründung); nie Markup. Den Namen nimmt `werName` aus der Personalliste `m`, sonst den des Zugangs. @param {unknown} v @param {any} [m] */
export const klaerungVerlauf = (v, m = null) => (Array.isArray(v) ? v : []).filter((x) => x && typeof x === "object" && typeof x.text === "string" && x.text)
  .map((x) => ({ art: VERLAUF_ART[x.art] || String(x.art || "Vermerk"), am: typeof x.am === "string" ? fDatum(x.am.slice(0, 10)) : "",
    wer: werName(m, x.wer), text: x.text }));

/**
 * @param {{sitz: any, ym: string, akt: {monatKorrektur?: (aktion: string, monat: string, extra?: object) => Promise<any>} | null}} p
 */
export function MonatsKlaerung({ sitz, ym, akt }) {
  const [offen, setOffen] = useState(false);
  const [text, setText] = useState("");
  const [ergebnis, setErgebnis] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  if (!ym || !akt || !akt.monatKorrektur || !lohnSchalter("klaerung") || !darf(sitz, "org.edit")) return null;
  const e = sitz.mandant.monatsabschluss && typeof sitz.mandant.monatsabschluss[ym] === "object" ? sitz.mandant.monatsabschluss[ym] : null;
  if (!e || e.abgeschlossen !== true) return null;
  const k = e.klaerung && typeof e.klaerung === "object" ? e.klaerung : null;
  const vorgangOffen = !!k && k.status === "offen";
  const anlaesse = k && Array.isArray(k.anlaesse) ? k.anlaesse.map(klaerungAnlassText).join(", ") : "";
  const verlauf = klaerungVerlauf(k && k.verlauf, sitz.mandant);
  const laenge = text.trim().length;
  const textOk = laenge >= KLAERUNG_TEXT.min && laenge <= KLAERUNG_TEXT.max;
  const senden = async (aktion) => {
    if (laeuft) return;
    setLaeuft(true);
    try {
      const r = await akt.monatKorrektur(aktion, ym, { grund: text.trim(), ...(aktion === "klaerung-schliessen" ? { ergebnis } : {}) });
      if (r && r.ok) { setOffen(false); setText(""); setErgebnis(""); }
    } finally { setLaeuft(false); }
  };
  return (
    <div data-vermerk="klaerung" style={{ padding: "10px 18px", borderBottom: `1px solid ${C.lineSoft}` }}>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <b style={{ fontSize: 13.5 }}>Klärung der Lohnzeilen — {monatText(ym)}</b>
        {k && <span style={{ fontSize: 12.5, color: vorgangOffen ? C.warn : C.dim }}>
          {vorgangOffen ? `offen (${anlaesse})`
            : `geschlossen: ${KLAERUNG_ERGEBNISSE[k.ergebnis] || k.ergebnis} (${anlaesse})`}</span>}
        {!offen && <Btn size="sm" onClick={() => setOffen(true)}>{vorgangOffen ? "Vermerk oder Abschluss" : "Klärungsvorgang eröffnen"}</Btn>}
      </div>
      <div style={{ fontSize: 12.5, color: C.dim, marginTop: 4 }}>
        Der Vorgang dokumentiert nur. Stunden, Zeilen und Export bleiben unverändert; maßgeblich bleibt der bestätigte Export.
        Eröffnen geht nur, wenn der Server einen Anlass feststellt; er nennt ihn nach dem Eröffnen hier.
        {verlauf.length > 0 && <ul aria-label="Verlauf des Klärungsvorgangs">
          {verlauf.map((x, i) => <li key={i}>{x.art}{x.am ? ` am ${x.am}` : ""}{x.wer ? `, ${x.wer}` : ""}: {x.text}</li>)}</ul>}</div>
      {offen && (
        <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 8, flexWrap: "wrap" }}>
          <Field label="Beschreibung des Klärungsvorgangs (Begründung)"
            hint={`Pflicht, ${KLAERUNG_TEXT.min}–${KLAERUNG_TEXT.max} Zeichen (jetzt ${laenge}). Der Text steht mit Datum im Verlauf des Monats.`}>
            <Inp value={text} disabled={laeuft} onChange={(x) => setText(x.target.value)} maxLength={KLAERUNG_TEXT.max} style={{ flex: 1, minWidth: "min(260px, 100%)" }} />
          </Field>
          {!vorgangOffen && <Btn size="sm" kind="primary" disabled={laeuft || !textOk} onClick={() => senden("klaerung-oeffnen")}>Eröffnen</Btn>}
          {vorgangOffen && <Btn size="sm" disabled={laeuft || !textOk} onClick={() => senden("klaerung-vermerken")}>Vermerk speichern</Btn>}
          {vorgangOffen && <Sel value={ergebnis} disabled={laeuft} aria-label="Ergebnis des Klärungsvorgangs" onChange={(x) => setErgebnis(x.target.value)}>
            <option value="">— Ergebnis wählen —</option>
            {Object.entries(KLAERUNG_ERGEBNISSE).map(([key, t]) => <option key={key} value={key}>{t}</option>)}
          </Sel>}
          {vorgangOffen && <Btn size="sm" kind="primary" disabled={laeuft || !textOk || !ergebnis} onClick={() => senden("klaerung-schliessen")}>Schließen</Btn>}
          <Btn size="sm" disabled={laeuft} onClick={() => { setOffen(false); setText(""); setErgebnis(""); }}>Abbrechen</Btn>
        </div>)}
    </div>);
}
