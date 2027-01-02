/* WP-16c: Korrekturrevision nach bestätigtem Lohnexport — Oberfläche (Leitung). Eigene Datei; eingehängt wird sie in den
   Stempelbefunden hinter <Monatsabschluss …/> (Snippet: docs/acc45/wp16c-nachweis.md). Alle Entscheidungen trifft der Server
   (lib/monatsabschluss.mjs); die Oberfläche zeigt den Stand und löst die Schritte aus. */
import { useState, useRef } from "react";
import { Scrollbereich } from "../ui/scrollbereich.jsx";
import { darf } from "../lib/berechtigung.js";
import { C } from "../farben.js";
import { monatText, KORREKTUR_ANLAESSE, EXPORTFORMEN, UEBERTRAG_FOLGEJAHR_TEXT } from "../../server/lib/monatsabschluss.mjs";
import { KONTO_VERALTET_TEXT } from "../lib/fachlogik.js";
import { lohnSchalter, hatLohnfreigabeEinzelrecht } from "../lib/lohn-schalter.js";
import { zeitpunktText } from "../lib/datum.js";
import { werName } from "../lib/wer-name.js";
import { AusnahmeGesetzlichAbschluss } from "../komponenten/lohn-ausnahme-gesetzlich.jsx";
import { NUM } from "../ui/thema.js";
import { Btn, Sel, Inp } from "../ui/bausteine.jsx";

const VERWERFEN_FRAGE = "Grund für das Verwerfen der Korrektur (mindestens 10 Zeichen)";

/**
 * Fragt, bis der Grund lang genug ist oder abgebrochen wird. Ein zu kurzer Grund wurde früher ohne Meldung verschluckt.
 * @param {(text: string, vorher: string) => string | null} frage
 * @returns {string | null}
 */
export function grundErfragen(frage) {
  let g = frage(VERWERFEN_FRAGE, "");
  while (g !== null && g.trim().length < 10) g = frage(`Noch nicht verworfen: Der Grund ist zu kurz.\n${VERWERFEN_FRAGE}`, g);
  return g === null ? null : g.trim();
}

/**
 * @param {{sitz: any, ym: string, akt: {monatKorrektur?: (aktion: string, monat: string, extra?: object) => Promise<any>} | null}} p
 */
export function MonatsKorrektur({ sitz, ym, akt }) {
  const m = sitz.mandant;
  const [offen, setOffen] = useState(false);
  const [anlass, setAnlass] = useState("");
  const [grund, setGrund] = useState("");
  /* W9-Lohn 6: Exportform (Differenz oder Storno und Neubuchung) — nur mit dem Lohnschalter wählbar. */
  const [exportform, setExportform] = useState("differenz");
  const [differenz, setDifferenz] = useState(null);
  const [sendet, setSendet] = useState(false);
  const sperre = useRef(false);
  if (!ym || !akt || !akt.monatKorrektur) return null;
  const e = m.monatsabschluss && typeof m.monatsabschluss[ym] === "object" ? m.monatsabschluss[ym] : null;
  if (!e) return null;
  const revisionen = Array.isArray(e.revisionen) ? e.revisionen : [];
  const kor = e.korrektur && typeof e.korrektur === "object" ? e.korrektur : null;
  const exportiert = e.abgeschlossen === true && !!e.lohnexport && typeof e.lohnexport === "object";
  const laeuft = !!kor && kor.offen === true;
  const darfOrg = darf(sitz, "org.edit");
  const darfEinzel = hatLohnfreigabeEinzelrecht(sitz);
  if (!darfOrg && !(laeuft && darfEinzel)) return null;
  /* Verworfen, noch nicht neu abgeschlossen: Neubeginn möglich. */
  const verworfen = !!kor && kor.verworfen === true && e.abgeschlossen !== true;
  if (!exportiert && !laeuft && !revisionen.length) return null;
  const revision = Number.isInteger(e.revision) ? e.revision : 1;
  /* W9-Lohn 7 (nur mit CENTRIC_LOHN_FOLGEMONATE vom Server gesetzt; ohne Schalter fehlen beide Angaben): Kontostand veraltet
     und — nach dem Abschluss einer Dezember-Korrektur — „Übertrag ins Folgejahr prüfen“ aus dem letzten Abschluss. */
  const veraltet = Array.isArray(e.kontoVeraltet) ? e.kontoVeraltet.filter((x) => x && typeof x === "object") : [];
  const letzterAbschluss = (Array.isArray(e.verlauf) ? e.verlauf : []).filter((x) => x && x.art === "abschluss").slice(-1)[0];
  const uebertrag = !laeuft && letzterAbschluss && letzterAbschluss.uebertragFolgejahr && typeof letzterAbschluss.uebertragFolgejahr === "object"
    ? letzterAbschluss.uebertragFolgejahr : null;
  const beginnen = async () => {
    if (sperre.current) return;
    sperre.current = true; setSendet(true);
    try {
      const r = await akt.monatKorrektur("korrektur-beginnen", ym,
        { anlass, grund, ...(lohnSchalter("storno") && exportform === "storno" ? { exportform } : {}) });
      if (r && r.ok) { setOffen(false); setGrund(""); setAnlass(""); }
    } finally { sperre.current = false; setSendet(false); }
  };
  const freigeben = async () => {
    if (sperre.current) return;
    sperre.current = true; setSendet(true);
    try {
      /* Erst die Differenz ansehen (der Server liefert sie mit 409), dann mit ihrer Prüfsumme freigeben. */
      const erg = await akt.monatKorrektur("korrektur-freigeben", ym, differenz ? { differenz: differenz.abdruck } : {});
      if (erg && erg.differenz && !erg.ok) setDifferenz(erg.differenz); else if (erg && erg.ok) setDifferenz(null);
    } finally { sperre.current = false; setSendet(false); }
  };
  /* Ausweg bei hängender Korrektur (nur Leitung, Grund Pflicht, keine zweite Person): Sperren fallen, Revision N bleibt. */
  const verwerfen = async () => {
    if (sperre.current) return;
    const g = grundErfragen((text, vorher) => window.prompt(text, vorher));
    if (g === null) return;
    sperre.current = true; setSendet(true);
    try { await akt.monatKorrektur("korrektur-verwerfen", ym, { grund: g }); }
    finally { sperre.current = false; setSendet(false); }
  };
  return (
    <div style={{ padding: "10px 18px", borderBottom: `1px solid ${C.lineSoft}` }}>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <b style={{ fontSize: 13.5 }}>Korrektur nach Lohnexport — {monatText(ym)}</b>
        <span style={{ fontSize: 12.5, color: C.dim, ...NUM }}>Revision {revision}{revisionen.length ? ` · ${revisionen.length} abgelegt` : ""}</span>
        {darfOrg && (exportiert || verworfen) && !offen && <Btn size="sm" onClick={() => setOffen(true)}>{verworfen ? "Korrektur neu beginnen" : "Korrektur beginnen"}</Btn>}
        {laeuft && <span style={{ fontSize: 12.5, color: C.warn }}>Korrektur läuft seit {zeitpunktText(kor.am)} — {KORREKTUR_ANLAESSE[kor.anlass] || kor.anlass}{kor.exportform === "storno" ? ` · ${EXPORTFORMEN.storno}` : ""}</span>}
        {darfOrg && laeuft && <Btn size="sm" disabled={sendet} onClick={verwerfen}>Korrektur verwerfen</Btn>}
        {laeuft && (darfOrg || darfEinzel) && <Btn size="sm" disabled={sendet} onClick={freigeben}>{differenz ? "Differenz freigeben" : "Differenz ansehen / freigeben"}</Btn>}
      </div>
      {verworfen && <div data-vermerk="korrektur-verworfen" style={{ fontSize: 12.5, color: C.warn, marginTop: 4 }}>
        Korrektur verworfen. Geänderte Ist-Zeiten bleiben stehen. Ein Neubeginn setzt die Freigabe zurück; die Mitwirkenden nur, wenn
        der Stand wieder der exportierten Revision entspricht.</div>}
      {veraltet.length > 0 && <div data-vermerk="konto-veraltet" style={{ fontSize: 12.5, color: C.warn, marginTop: 4 }}>
        {KONTO_VERALTET_TEXT}: {veraltet.map((x) => `${monatText(x.durch)} korrigiert${x.revision != null && typeof x.revision !== "boolean" && String(x.revision).trim() !== "" && Number.isFinite(Number(x.revision)) ? ` (Revision ${x.revision})` : ""}`).join(", ")} — die Korrektur dieses Monats rechnet das Konto neu.</div>}
      {uebertrag && <div data-vermerk="uebertrag-folgejahr" style={{ fontSize: 12.5, color: C.warn, marginTop: 4, ...NUM }}>
        {UEBERTRAG_FOLGEJAHR_TEXT}: {uebertrag.n === 1 ? "1 Person" : `${uebertrag.n} Personen`} (Δ {uebertrag.summe > 0 ? "+" : ""}{String(uebertrag.summe).replace(".", ",")} h){Number(String(ym).slice(0, 4)) >= 2026
          ? " — das Konto überträgt die Änderung selbst ins Folgejahr, soweit die Regel des Betriebs (Grenze, Neustart) es zulässt; nichts nachtragen."
          : " — Übertrag im Januar pflegen."}</div>}
      {laeuft && kor.freigabe && <div style={{ fontSize: 12.5, color: C.dim, marginTop: 4 }}>
        Freigegeben von {werName(m, kor.freigabe.wer) || "einer zweiten Person"} ({kor.freigabe.n} Lohnzeilen) — gilt nur für den jetzigen Stand.</div>}
      {differenz && (
        <div style={{ marginTop: 4 }}>
          <div style={{ fontSize: 12.5, color: C.warn }}>
            Die Korrektur ändert {differenz.n} Lohnzeilen (Summe {differenz.summe} h). Zweite Person: bitte prüfen und „Differenz freigeben“.</div>
          {/* Die Freigabe sieht, was sie freigibt: Personalnummer, Lohnart, Stunden (nur für org.edit). */}
          <Scrollbereich label="Differenz der Lohnzeilen">
          <table style={{ fontSize: 12.5, marginTop: 4, borderCollapse: "collapse", ...NUM }}>
            <tbody>{(Array.isArray(differenz.zeilen) ? differenz.zeilen : []).map((z, i) => (
              <tr key={i}><td style={{ padding: "1px 10px 1px 0" }}>{z.personalnummer}</td><td style={{ padding: "1px 10px 1px 0" }}>{z.lohnart}</td>
                <td style={{ padding: "1px 10px 1px 0" }}>{z.bezeichnung}</td><td style={{ textAlign: "right" }}>{z.stunden > 0 ? "+" : ""}{z.stunden} h</td></tr>))}</tbody>
          </table>
          </Scrollbereich>
        </div>)}
      <AusnahmeGesetzlichAbschluss sitz={sitz} ym={ym} akt={akt} />
      {darfOrg && offen && (
        <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 8, flexWrap: "wrap" }}>
          <Sel value={anlass} aria-label="Anlass der Korrektur" onChange={(x) => setAnlass(x.target.value)}>
            <option value="">— Anlass wählen —</option>
            {Object.entries(KORREKTUR_ANLAESSE).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
          </Sel>
          {lohnSchalter("storno") && <Sel value={exportform} aria-label="Exportform der Korrektur" onChange={(x) => setExportform(x.target.value)}>
            {Object.entries(EXPORTFORMEN).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
          </Sel>}
          <Inp value={grund} onChange={(x) => setGrund(x.target.value)} aria-label="Grund der Korrektur" placeholder="Grund (mindestens 10 Zeichen)" style={{ flex: 1, minWidth: "min(240px, 100%)" }} />
          <Btn size="sm" kind="primary" disabled={sendet || !anlass || grund.trim().length < 10} onClick={beginnen}>Korrektur beginnen</Btn>
          <Btn size="sm" onClick={() => setOffen(false)}>Abbrechen</Btn>
        </div>)}
    </div>);
}
