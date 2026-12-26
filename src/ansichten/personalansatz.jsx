/* F10 Personalansatz und F14 „Was wäre, wenn?“ (nur Leitung). Gerechnet in server/lib/personalansatz.mjs auf der Sicht der
   Rolle; hier nur Anzeige. Es wird nichts gespeichert und kein Plan geändert. */
import { useState, useMemo } from "react";
import { personalansatz, szenarioVergleich, zeitAenderbar, PERSONALANSATZ_KENNZAHLEN, SZENARIO_KENNZAHLEN }
  from "../../server/lib/personalansatz.mjs";
import { C } from "../farben.js";
import { Card, CardHead, Lab, Seg } from "../ui/bausteine.jsx";
import { NUM } from "../ui/thema.js";
import { n1, zahl } from "../lib/format.js";
import { fKurz } from "../lib/datum.js";

export const HINWEIS_PERSONALANSATZ = "Diese Kennzahlen beschreiben Bedarf, Kapazität und Reserve deiner Planung. Sie sind "
  + "keine Aussage über einzelne Beschäftigte und keine Empfehlung zu Personalmaßnahmen.";
export const HINWEIS_SZENARIO = "Mehr und weniger Kapazität werden gleich behandelt. Es werden keine Kosten berechnet. "
  + "Der Plan bleibt unverändert.";

const ziffern = (v) => (Number.isInteger(v) ? zahl(v) : n1(v));
const wert = (v, einheit) => (v === null || v === undefined ? "–" : `${ziffern(v)}${einheit ? ` ${einheit}` : ""}`);
const mitZeichen = (v, einheit) => (v === null ? "–" : `${v > 0 ? "+" : ""}${ziffern(v)}${einheit ? ` ${einheit === "%" ? "Punkte" : einheit}` : ""}`);
const stufen = (werte, einheit = "") => werte.map((v) => ({ id: String(v), label: `${v > 0 ? "+" : ""}${v}${einheit}` }));
const LEER = { personalansatz: 0, mindestbesetzung: 0, abwesenheitsquote: 0, schichtbeginn: 0, schichtlaenge: 0, dienstartId: "" };

const zelle = { textAlign: "right", ...NUM };
const fuss = () => ({ padding: "12px 20px 18px", fontSize: 12.5, color: C.dim, lineHeight: 1.55 });

export function Personalansatz({ sitz }) {
  const m = sitz.mandant;
  const [tage, setTage] = useState(28);
  const [p, setP] = useState(LEER);
  const a = useMemo(() => personalansatz(m, { tage }), [m, tage]);
  const gedacht = p.personalansatz || p.mindestbesetzung || p.abwesenheitsquote || p.schichtbeginn || p.schichtlaenge;
  const s = useMemo(() => (gedacht ? szenarioVergleich(m, p, { tage }) : null), [m, p, tage, gedacht]);
  if (!a.ok) return null;
  const zeilen = [...a.einheiten, { id: "_gesamt", name: "Gesamter Betrieb", bedarfHinterlegt: true, ...a.gesamt }];
  const regler = [
    { id: "personalansatz", label: "Personalansatz (Personen, nur Kapazität)", options: stufen([-2, -1, 0, 1, 2]) },
    { id: "mindestbesetzung", label: "Mindestbesetzung je Dienst", options: stufen([-2, -1, 0, 1, 2]) },
    { id: "abwesenheitsquote", label: "Zusätzliche Abwesenheit", options: stufen([0, 5, 10, 20], " %") },
    { id: "schichtbeginn", label: "Schichtbeginn (Minuten)", options: stufen([-60, -30, 0, 30, 60]) },
    { id: "schichtlaenge", label: "Schichtlänge (Minuten)", options: stufen([-60, -30, 0, 30, 60]) },
  ];
  const dienste = [{ id: "", label: "alle Dienste" },
    ...m.dienstarten.filter(zeitAenderbar).map((d) => ({ id: String(d.id), label: d.kurz || d.name }))];

  return (
    <div style={{ marginTop: 20 }}>
      <Card style={{ marginBottom: 20 }}>
        <CardHead right={<Seg value={String(tage)} onChange={(v) => setTage(Number(v))}
          options={[{ id: "14", label: "14 Tage" }, { id: "28", label: "28 Tage" }, { id: "56", label: "56 Tage" }]} />}>
          Personalansatz: Bedarf gegen Besetzung</CardHead>
        <div style={{ padding: "12px 20px 0" }}><Lab>{`${fKurz(a.von)} bis ${fKurz(a.bis)}`}</Lab></div>
        <div style={{ padding: 18, overflowX: "auto" }} tabIndex={0} role="region" aria-label="Bedarf gegen Besetzung">
          <table className="raster">
            <thead><tr><th style={{ textAlign: "left" }}>{m.einheitLabel || "Einheit"}</th>
              {PERSONALANSATZ_KENNZAHLEN.map((k) => <th key={k.id} style={{ textAlign: "right" }}>{k.name}</th>)}</tr></thead>
            <tbody>
              {zeilen.map((z) => (
                <tr key={z.id}>
                  <td>{z.name}{!z.bedarfHinterlegt && <Lab>kein Bedarf hinterlegt</Lab>}</td>
                  {PERSONALANSATZ_KENNZAHLEN.map((k) => (
                    /* Qualifikationen und Befunde hängen am betriebsweiten Dienst, nie an der Einheit. */
                    <td key={k.id} style={zelle}>{wert(k.id === "qualOhneReserve" && z.id !== "_gesamt" ? null : z[k.id], k.einheit)}</td>))}
                </tr>))}
            </tbody>
          </table>
        </div>
        <div style={fuss()}>{HINWEIS_PERSONALANSATZ} Stunden fehlen dort, wo sie über weniger als fünf Personen Auskunft gäben.</div>
      </Card>

      <Card>
        <CardHead right={gedacht ? <button type="button" className="btn btn-sm btn-quiet" onClick={() => setP(LEER)}>Zurücksetzen</button> : null}>
          Was wäre, wenn?</CardHead>
        <div style={{ padding: "14px 20px", display: "flex", gap: 18, flexWrap: "wrap" }}>
          {regler.map((r) => (
            <div key={r.id} role="group" aria-label={r.label}>
              <Lab style={{ marginBottom: 6 }}>{r.label}</Lab>
              <Seg value={String(p[r.id])} onChange={(v) => setP({ ...p, [r.id]: Number(v) })} options={r.options} />
            </div>))}
          <div role="group" aria-label="Änderung gilt für">
            <Lab style={{ marginBottom: 6 }}>Änderung am Dienst gilt für</Lab>
            <Seg value={p.dienstartId} onChange={(v) => setP({ ...p, dienstartId: v })} options={dienste} />
          </div>
        </div>
        {!s && <div style={fuss()}>Wähle eine gedachte Änderung. CENTRIC rechnet sie durch, ohne etwas zu speichern.</div>}
        {s && !s.ok && <div style={fuss()}>Mit diesen Werten lässt sich keine Schicht bilden.</div>}
        {s && s.ok && (
          <div style={{ padding: 18, overflowX: "auto" }} tabIndex={0} role="region" aria-label="Vergleich der gedachten Änderung">
            <table className="raster">
              <thead><tr>{["Kennzahl", "Wie geplant", "Gedacht", "Unterschied"].map((h, i) => (
                <th key={h} style={{ textAlign: i ? "right" : "left" }}>{h}</th>))}</tr></thead>
              <tbody>
                {SZENARIO_KENNZAHLEN.map((k, i) => (
                  <tr key={k.id}>
                    <td>{k.name}</td>
                    <td style={zelle}>{wert(s.basis[k.id], k.einheit)}</td>
                    <td style={zelle}>{wert(s.variante[k.id], k.einheit)}</td>
                    <td style={zelle}>{mitZeichen(s.unterschiede[i].differenz, k.einheit)}</td>
                  </tr>))}
              </tbody>
            </table>
          </div>)}
        <div style={fuss()}>{HINWEIS_SZENARIO}</div>
      </Card>
    </div>);
}
