/* ==========================================================================
   BERICHTIGUNG NACH ART. 16 DSGVO ALS NACHTRAG (W81 F9 [S]; Betreiberentscheidung 04.12.2026 15:00 F9)

   Karte in „Datenschutz“, nur für die Leitung und nur, wenn der Server den Berichtigungsweg anbietet: Das Feld
   `modulBerichtigungen` steht in der Sicht nur mit CENTRIC_BERICHTIGUNG_NACHTRAG (rechte.mjs) — sonst zeichnet die Karte nichts.
   - Liste der Nachträge: berichtigter Wert, „berichtigt am … (Art. 16)“ und das Original (bleibt gespeichert).
   - Neue Berichtigung: Datensatz eines ausgeschalteten Moduls, berichtigter Wert (Wertschema wie der Ausnahmeweg, ausnahmeweg.js),
     Aktenzeichen (Pflicht) und der aktuelle Code aus der App. Der Server prüft alles noch einmal (POST /api/modul-berichtigung).
   ========================================================================== */
import { useState } from "react";
import { Card, CardHead, Field, Inp, Sel, Btn } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { fKurz } from "../lib/datum.js";
import { BRANCHENMODULE, modulVon, AKTENZEICHEN_MUSTER } from "../../server/lib/branchenmodule.mjs";
import { postenWertText } from "../../server/lib/modul-posten.mjs";
import { BERICHTIGUNG_FELD, BERICHTIGUNG_GRUND } from "../../server/lib/modul-berichtigung.mjs";
import { ausnahmeAngabe, berichtigbareDatensaetze } from "../module/ausnahmeweg.js";

export { berichtigbareDatensaetze };

/** Ein Wert in lesbarer Form (Postenwechsel als Text). */
export function wertText(feld, w) {
  if (w === null || w === undefined) return "—";
  if (feld === "postenPlan") { const t = postenWertText(w); if (t !== null) return t; }
  return typeof w === "string" || typeof w === "number" ? String(w) : JSON.stringify(w);
}

/** „Vorname Nachname, TT.MM.“ zu einem Schlüssel „Person|Tag“. */
export function datensatzName(m, schluessel) {
  const [pid, tag] = String(schluessel).split("|");
  const p = (Array.isArray(m && m.personen) ? m.personen : []).find((x) => x && String(x.id) === pid);
  const name = p ? `${p.vorname || ""} ${p.nachname || ""}`.trim() || pid : pid;
  return tag ? `${name}, ${fKurz(tag)}` : name;
}

/**
 * Baut aus dem Formular die Anfrage — oder einen Fehler. Dasselbe Wertschema wie der Ausnahmeweg (ausnahmeAngabe).
 * @param {any} m @param {{ wahl: string, wert: string, aktenzeichen: string, code: string }} f @param {readonly any[]} [liste]
 */
export function berichtigungRumpf(m, f, liste = BRANCHENMODULE) {
  const [modId, feld, schluessel] = String(f.wahl || "").split("§");
  const mod = modulVon(modId, liste);
  if (!mod || !feld || !schluessel) return { fehler: "Datensatz wählen." };
  const az = String(f.aktenzeichen || "").trim();
  if (!AKTENZEICHEN_MUSTER.test(az)) return { fehler: "Aktenzeichen ist Pflicht: Ziffern, wahlweise mit 2 bis 5 Großbuchstaben davor (z. B. DS-2026-014) — keine Namen." };
  const a = ausnahmeAngabe(m, mod, { art: "berichtigung", grund: BERICHTIGUNG_GRUND, aktenzeichen: az,
    auswahl: { [feld]: { [schluessel]: true } }, neu: { [feld]: { [schluessel]: String(f.wert || "") } } });
  if (a.fehler) return { fehler: a.fehler };
  const code = String(f.code || "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(code)) return { fehler: "Den aktuellen Code aus der App eingeben (sechs Ziffern)." };
  const wert = a.aendern(m)[feld][schluessel];
  return { rumpf: { modul: mod.id, feld, schluessel, wert, grund: BERICHTIGUNG_GRUND, aktenzeichen: az, zweifaktor: code } };
}

const LEER = Object.freeze({ wahl: "", wert: "", aktenzeichen: "", code: "" });

/**
 * @param {{ m: any, akt: any, liste?: readonly any[] }} props
 */
export function ModulBerichtigung({ m, akt, liste = BRANCHENMODULE }) {
  const [f, setF] = useState(LEER);
  const [meldung, setMeldung] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  if (!m || !Array.isArray(m[BERICHTIGUNG_FELD]) || !akt || typeof akt.modulBerichtigen !== "function") return null;
  const bisher = m[BERICHTIGUNG_FELD].filter((b) => b && typeof b === "object" && (Object.prototype.hasOwnProperty.call(b, "wert") || b.geloescht === true));
  const datensaetze = berichtigbareDatensaetze(m, liste);
  const r = berichtigungRumpf(m, f, liste);
  const setze = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const senden = async () => {
    if (!r.rumpf) return;
    setLaeuft(true);
    const a = await akt.modulBerichtigen(r.rumpf);
    setLaeuft(false);
    if (a && a.ok) { setF(LEER); setMeldung("Berichtigung gespeichert (Nachtrag, das Original bleibt erhalten)."); }
    else { setF((x) => ({ ...x, code: "" })); setMeldung((a && a.fehler) || "Die Berichtigung ließ sich nicht speichern."); }
  };
  return (
    <Card style={{ marginTop: 16 }}>
      <CardHead>Berichtigung nach Art. 16 DSGVO</CardHead>
      <div style={{ padding: "var(--pad-y) var(--pad-x)", display: "grid", gap: 12 }}>
        <div style={{ fontSize: 13, color: C.dim, lineHeight: 1.5 }}>
          Für Daten ausgeschalteter Branchenmodule auf Antrag der betroffenen Person. Der berichtigte Wert gilt in Ansichten, Exporten
          und Auskunft; das Original bleibt zum Nachweis gespeichert. Das Modul bleibt aus. Nur mit Aktenzeichen und dem Code aus der App.</div>
        {bisher.length > 0 && (
          <ul aria-label="Bisherige Berichtigungen" style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.5 }}>
            {bisher.map((b) => {
              const mod = modulVon(b.modul, liste);
              return (
                <li key={b.id || `${b.feld}|${b.schluessel}|${b.am}`}>
                  {/* W86: Zu einem gelöschten Datensatz liefert der Server weder Schlüssel noch Wert — nur den Vermerk. */}
                  {mod ? mod.name : b.modul}: {b.geloescht ? "Datensatz gelöscht" : `${datensatzName(m, b.schluessel)} — ${wertText(b.feld, b.wert)}`} · {b.text}
                  {b.geloescht ? "" : ` · Original: ${wertText(b.feld, b.original)}`}
                  {b.aktenzeichen ? ` · Aktenzeichen ${b.aktenzeichen}` : ""}</li>);
            })}
          </ul>)}
        {!datensaetze.length
          ? <div style={{ fontSize: 13, color: C.dim }}>Kein ausgeschaltetes Modul mit berichtigbaren Daten.</div>
          : (<>
            <Field label="Datensatz">
              <Sel value={f.wahl} onChange={setze("wahl")} aria-label="Datensatz für die Berichtigung">
                <option value="">— Datensatz wählen —</option>
                {datensaetze.map((x) => (
                  <option key={`${x.mod.id}|${x.feld}|${x.schluessel}`} value={`${x.mod.id}§${x.feld}§${x.schluessel}`}>
                    {x.mod.name}: {datensatzName(m, x.schluessel)} — {String(x.wert)}</option>))}
              </Sel>
            </Field>
            <Field label="Berichtigter Wert"><Inp value={f.wert} onChange={setze("wert")} aria-label="Berichtigter Wert" /></Field>
            <Field label="Aktenzeichen (Pflicht, keine Namen)">
              <Inp value={f.aktenzeichen} maxLength={20} autoComplete="off" onChange={setze("aktenzeichen")} aria-label="Aktenzeichen" /></Field>
            <Field label="Code aus der App">
              <Inp value={f.code} maxLength={6} inputMode="numeric" autoComplete="one-time-code" onChange={setze("code")} aria-label="Code aus der App" /></Field>
            {r.fehler && (f.wahl || f.wert || f.aktenzeichen || f.code) && <div role="alert" style={{ fontSize: 12.5, color: C.warn }}>{r.fehler}</div>}
            <div><Btn kind="primary" disabled={!r.rumpf || laeuft} onClick={senden}>Berichtigung speichern</Btn></div>
          </>)}
        {meldung && <div role="status" style={{ fontSize: 12.5, color: C.dim }}>{meldung}</div>}
      </div>
    </Card>);
}
