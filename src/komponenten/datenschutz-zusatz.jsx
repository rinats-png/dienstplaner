/* ==========================================================================
   DATENSCHUTZ, ERGÄNZUNGEN (Betreiberauftrag 18.12.2026; F23, IMP-7)

   Eigene Datei, damit die Ansicht datenschutz.jsx ihre Gestalt behält:
   - LoeschKategorien: Löschlauf je Kategorie (nur, wenn der Server es anbietet: loeschlaufKategorien, d. h.
     CENTRIC_LOESCHWEG_KONTROLLIERT). Die Auswahl geht mit Vorschau UND Bestätigung zum Server; sie ändert nichts am Weg.
   - LoeschProtokoll: die Einträge „Löschlauf: …“ des Betriebsprotokolls (nur Zahlen und Kategorien, keine Namen).
   - PlanhistorieVerwaltung: gespeicherte historische Pläne ansehen, ausgeben (Datei), fällige Einträge löschen, Prüffrist.
     Nichts davon löscht automatisch; gelöscht wird erst nach der zweiten Bestätigung durch die Leitung.
   Keine Inline-Stile (Pins der Oberfläche).
   ========================================================================== */
import { useState, useEffect, useCallback } from "react";
import { Card, CardHead, Btn, Field, Inp } from "../ui/bausteine.jsx";
import { PlanhistorieListe, dienstText } from "../ansichten/import-schicht.jsx";
import { planhistorie, csvExportAudit } from "../speicher.js";
import { auswertungAn } from "../lib/auswertung-schalter.js";
import { csvFeld, csvText, csvDatei } from "../csvfeld.js";
import { lade } from "../lib/download.js";
import { heute, fDatum } from "../lib/datum.js";
import { FRIST_GRENZEN } from "../aufbewahrung.js";

export const WAHL_KATEGORIEN = Object.freeze(["plan", "stamm", "grund"]);

/** Löschlauf je Kategorie: Auswahl mit den Zahlen der Vorschau. Nur, wenn der Server das anbietet. */
export function LoeschKategorien({ v, wahl, setWahl, standortServer = 0 }) {
  if (!auswertungAn("loeschlaufKategorien")) return null;
  const n = (x) => (typeof x === "number" ? x : 0);
  const standortHinweis = standortServer > 0
    ? `; ${standortServer === 1 ? "1 Standort-Ergebnis" : `${standortServer} Standort-Ergebnisse`} im Server-Löschschritt`
    : "";
  const zeilen = [
    ["plan", "Plan-, Zeit- und Stempeldaten", n(v.planSumme) + n(v.aenderungen) + n(v.planNachtraege)],
    ["stamm", "Ausgeschiedene Personen anonymisieren", Array.isArray(v.personen) ? v.personen.length : 0],
    ["grund", "Abwesenheitsgründe und Standort-Ergebnisse", n(v.gruende) + n(v.standort) + n(v.krankmeldungen) + n(v.abgewiesen), standortHinweis],
  ];
  const umschalten = (k) => setWahl(wahl.includes(k) ? wahl.filter((x) => x !== k) : WAHL_KATEGORIEN.filter((x) => x === k || wahl.includes(x)));
  return (
    <fieldset className="loesch-kategorien" aria-label="Kategorien des Löschlaufs">
      <legend>Der Löschlauf soll nur diese Kategorien löschen</legend>
      {zeilen.map(([k, text, zahl, zusatz = ""]) => (
        <div key={k}><label>
          <input type="checkbox" checked={wahl.includes(k)} onChange={() => umschalten(k)} /> {text} ({zahl} fällig{zusatz})
        </label></div>))}
      <small>Die Vorschau im nächsten Schritt zählt nur die gewählten Kategorien; erst die Bestätigung löscht. Nicht gewählte bleiben
        unberührt, auch nach einer Wiederherstellung aus einer Sicherung.</small>
    </fieldset>);
}

/** Die jüngsten Löschläufe aus dem Betriebsprotokoll (Text des Servers: Zahlen und Kategorien). */
export function LoeschProtokoll({ m, max = 10 }) {
  const eintraege = (Array.isArray(m && m.protokoll) ? m.protokoll : []).filter((e) => e && typeof e.text === "string" && e.text.startsWith("Löschlauf")).slice(0, max);
  if (!eintraege.length) return null;
  return (
    <Card role="region" aria-label="Löschprotokoll">
      <CardHead>Löschprotokoll</CardHead>
      <div className="c15-kartenkoerper">
        <ul>{eintraege.map((e) => <li key={e.id}><strong>{e.zeit}</strong>: {e.text}</li>)}</ul>
        <small>Jede Löschung steht hier und im Löschbuch des Servers; nach einer Wiederherstellung aus einer Sicherung wird sie dort erneut angewandt.</small>
      </div>
    </Card>);
}

/** Letzter Tag des Monats `monate` nach dem Monat von `bis`, ohne Überlauf — dieselbe Rechnung wie server/lib/planhistorie.mjs pruefTermin. */
export function pruefTerminAnzeige(bis, monate) {
  const [j, m, t] = String(bis).split("-").map(Number);
  const letzter = new Date(Date.UTC(j, m - 1 + monate + 1, 0)).getUTCDate();
  return new Date(Date.UTC(j, m - 1 + monate, Math.min(t, letzter))).toISOString().slice(0, 10);
}

/** CSV der gespeicherten Pläne: Nachname; Vorname; Personalnummer; Datum; Dienst (Freitext gegen Formeln geschützt). */
export function planhistorieCsv(eintraege, personen) {
  const p = new Map((personen || []).map((x) => [String(x.id), x]));
  const zeilen = [["Nachname", "Vorname", "Personalnummer", "Datum", "Dienst"].map(csvFeld).join(";")];
  for (const e of eintraege) {
    const namen = new Map(Array.isArray(e.dienste) ? e.dienste : []);
    for (const pe of e.personen) {
      const x = p.get(String(pe.personId)) || {};
      for (const [datum, k] of pe.tage)
        zeilen.push([csvText(x.nachname || ""), csvText(x.vorname || ""), csvText(x.personalnummer || ""), csvText(datum),
          csvText(namen.get(k) || dienstText(k))].join(";"));
    }
  }
  return csvDatei(zeilen);
}

/** Gespeicherte historische Pläne: Ansicht, Ausgabe, Löschvorschau, Prüffrist. Nur für die Leitung, nur wenn der Server es anbietet. */
export function PlanhistorieVerwaltung({ m, akt, dienst = planhistorie, ausgeben = lade }) {
  const [eintraege, setEintraege] = useState(null);
  const [meldung, setMeldung] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const [sicher, setSicher] = useState(false);
  const an = auswertungAn("planhistorieArchiv");
  const laden = useCallback(async () => {
    try { setEintraege((await dienst()).eintraege || []); } catch (e) { setMeldung({ fehler: true, text: e.message }); }
  }, [dienst]);
  useEffect(() => { if (an) laden(); }, [an, laden]);
  if (!an) return null;
  const monate = (m.aufbewahrung && m.aufbewahrung.planhistorieMonate) || 24;
  const heuteTag = heute();
  const liste = (eintraege || []).map((e) => ({ ...e, pruefTermin: pruefTerminAnzeige(e.bis, monate), pruefFaellig: pruefTerminAnzeige(e.bis, monate) <= heuteTag }));
  const tage = (e) => e.personen.reduce((a, p) => a + p.tage.length, 0);
  const faellig = liste.filter((e) => e.pruefFaellig);
  const senden = async (rumpf, erfolg) => {
    setLaeuft(true); setMeldung(null);
    try { setMeldung({ text: erfolg(await dienst(rumpf)) }); await laden(); }
    catch (e) { setMeldung({ fehler: true, text: e.message }); }
    finally { setLaeuft(false); }
  };
  const faelligeLoeschen = async () => {
    setSicher(false); setLaeuft(true); setMeldung(null);
    let tageGeloescht = 0, ok = 0;
    try { for (const e of faellig) { tageGeloescht += (await dienst({ aktion: "loeschen", id: e.id })).entfernt || 0; ok += 1; } setMeldung({ text: `Gelöscht: ${ok} Einträge, ${tageGeloescht} Tage.` }); }
    catch (x) { setMeldung({ fehler: true, text: `${x.message} (${ok} Einträge wurden gelöscht.)` }); }
    finally { setLaeuft(false); await laden(); }
  };
  return (
    <Card role="region" aria-label="Gespeicherte historische Pläne">
      <CardHead>Historische Dienstpläne</CardHead>
      <div className="c15-kartenkoerper">
      <p>Nur zur Ansicht und als Auswertungsgrundlage; sie ändern keine Soll- oder Ist-Zeiten, Konten, Urlaubsstände oder Abschlüsse.
        Die Prüffrist beträgt {monate} Monate nach dem letzten Plantag (vorläufige Annahme, rechtlich nicht bestätigt). Sie kennzeichnet nur;
        gelöscht wird nichts automatisch, sondern erst auf Ihre Bestätigung.</p>
      <Field label={`Prüffrist in Monaten (${FRIST_GRENZEN.min} bis ${FRIST_GRENZEN.max}; leer: 24)`}>
        <Inp type="number" min={FRIST_GRENZEN.min} max={FRIST_GRENZEN.max} step="1" value={m.aufbewahrung && m.aufbewahrung.planhistorieMonate ? m.aufbewahrung.planhistorieMonate : ""}
          aria-label="Historische Pläne: Prüffrist festlegen"
          onChange={(e) => akt.setzeAufbewahrung("planhistorieMonate", e.target.value === "" ? null : Number(e.target.value))} />
      </Field>
      {meldung && <p role={meldung.fehler ? "alert" : "status"}>{meldung.text}</p>}
      {eintraege && (
        <p>{liste.length === 0 ? "Keine historischen Pläne gespeichert." : `${liste.length} ${liste.length === 1 ? "Eintrag" : "Einträge"}, ${liste.reduce((a, e) => a + tage(e), 0)} Tage gespeichert.`}
          {faellig.length ? ` Löschvorschau: ${faellig.length} ${faellig.length === 1 ? "Eintrag hat" : "Einträge haben"} den Prüftermin erreicht (${faellig.reduce((a, e) => a + tage(e), 0)} Tage, zuletzt bis ${fDatum(faellig.map((e) => e.bis).sort().pop())}).` : ""}</p>)}
      {eintraege && liste.length > 0 && (
        <p>
          <Btn disabled={laeuft} onClick={() => { const ok = ausgeben(`historische-plaene_${heuteTag}.csv`, planhistorieCsv(liste, m.personen), "text/csv;charset=utf-8");
            if (ok) void csvExportAudit({ art: "planhistorie", zeilen: liste.length });
            setMeldung(ok ? { text: "Datei ausgegeben (enthält Namen und Dienste; vertraulich behandeln)." } : { fehler: true, text: "Die Datei konnte nicht ausgegeben werden." }); }}>
            Als Datei ausgeben (CSV)</Btn>{" "}
          {faellig.length > 0 && (!sicher
            ? <Btn kind="quiet" disabled={laeuft} onClick={() => setSicher(true)}>Fällige Einträge löschen …</Btn>
            : <><Btn disabled={laeuft} onClick={faelligeLoeschen}>{faellig.length} fällige Einträge endgültig löschen</Btn>{" "}
              <Btn kind="quiet" onClick={() => setSicher(false)}>Abbrechen</Btn></>)}
        </p>)}
      {eintraege && liste.length > 0 && <PlanhistorieListe eintraege={liste} personen={m.personen} laeuft={laeuft}
        onLoeschen={(was) => senden({ aktion: "loeschen", ...was }, (d) => `Gelöscht: ${d.entfernt} Tage.`)} />}
      </div>
    </Card>);
}
