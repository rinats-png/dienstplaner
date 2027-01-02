/* Lohnausgabe: Dateiformat wählen, Datei vor dem Download prüfen und ansehen (Formatprüfung, Vorschau, Fehlerhinweise).
   Rechnet nichts selbst: Zeilen und Prüfungen kommen aus src/lib/lohn-layouts.js, derselbe Bestand im Sichtumfang wie die
   Datei. Entgelte werden nicht berechnet; keine Anordnung ist ein herstellerzertifiziertes Importformat. */
import { useMemo, useState } from "react";
import { Card, CardHead, Sel } from "../ui/bausteine.jsx";
import { Scrollbereich } from "../ui/scrollbereich.jsx";
import { C } from "../farben.js";
import { monatUnvollendet } from "../lib/fachlogik.js";
import { LOHN_LAYOUTS, layoutVon, lohnDateiPruefung } from "../lib/lohn-layouts.js";

export function LohnDateiformat({ mk, ym, layout, setLayout, mitPlan = false }) {
  const unvollendet = monatUnvollendet(mk, ym);
  const [planVorschau, setPlanVorschau] = useState(mitPlan);
  const mitPlanAktiv = unvollendet && (mitPlan || planVorschau);
  const l = layoutVon(layout);
  const p = useMemo(() => lohnDateiPruefung(mk, ym, l.id, { mitPlan: mitPlanAktiv }), [mk, ym, l.id, mitPlanAktiv]);
  const fehler = p.befunde.filter((b) => b.stufe === "fehler");
  const hinweise = p.befunde.filter((b) => b.stufe === "hinweis");
  return (
    <Card style={{ marginTop: 18 }} data-lohn-dateiformat>
      <CardHead right={<label style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 13 }}>
        <span>Dateiformat</span>
        <Sel value={l.id} aria-label="Dateiformat der Lohnausgabe" onChange={(e) => setLayout(e.target.value)}>
          {LOHN_LAYOUTS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </Sel></label>}>Dateiformat und Vorschau</CardHead>
      <div style={{ padding: "10px 20px 0", fontSize: 12.5, color: C.dim, lineHeight: 1.55 }}>
        {l.beschreibung} Dateiname: <span style={{ overflowWrap: "anywhere" }}>{p.datei.dateiname}</span>
      </div>
      {unvollendet && !mitPlan && (
        <label style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "10px 20px 0", fontSize: 12.5, color: C.text, cursor: "pointer" }}>
          <input type="checkbox" checked={planVorschau} onChange={(e) => setPlanVorschau(e.target.checked)} />
          <span>Vorläufig mit Planzeiten prüfen</span>
        </label>)}
      <div style={{ padding: "10px 20px 0", fontSize: 13, lineHeight: 1.55 }} data-lohn-pruefung>
        {fehler.length === 0 && hinweise.length === 0 && <div role="status">Formatprüfung: keine Auffälligkeiten ({p.datei.zeilen} {p.datei.zeilen === 1 ? "Zeile" : "Zeilen"}).</div>}
        {fehler.length > 0 && <div role="status" style={{ color: C.warn, fontWeight: 600 }}>
          Formatprüfung: {fehler.length === 1 ? "1 Fehler" : `${fehler.length} Fehler`} — bitte vor der Übergabe klären.</div>}
        {fehler.map((b) => <div key={b.code} role="alert" style={{ color: C.warn }}>{b.text}</div>)}
        {hinweise.map((b) => <div key={b.code} style={{ color: C.dim }}>{b.text}</div>)}
      </div>
      <div style={{ padding: "10px 20px 0", fontSize: 12.5, color: C.dim }}>
        Vorschau{unvollendet ? (mitPlanAktiv ? " · vorläufig mit Planzeiten (Knopf „Vorläufig mit Planzeiten ausgeben“)" : " · Zwischenstand (Knopf „Zwischenstand als CSV“)") : ""} — Kopfzeile und erste Zeilen, so wie die Datei sie enthält</div>
      <Scrollbereich label="Vorschau der Lohnausgabe">
        <pre data-lohn-vorschau style={{ margin: 0, padding: "8px 20px 4px", fontSize: 12, lineHeight: 1.5, whiteSpace: "pre", fontFamily: "ui-monospace, Menlo, Consolas, monospace" }}>
          {p.vorschau.zeilen.join("\n")}</pre>
      </Scrollbereich>
      <div style={{ padding: "4px 20px 14px", fontSize: 12.5, color: C.dim }}>
        {p.vorschau.weitere > 0 ? `… und ${p.vorschau.weitere} weitere ${p.vorschau.weitere === 1 ? "Zeile" : "Zeilen"}.` : "Das ist die ganze Datei."}
        {" "}Gesperrt wird nichts: Die Rückfrage vor dem Download nennt die Fehler.
      </div>
    </Card>);
}
