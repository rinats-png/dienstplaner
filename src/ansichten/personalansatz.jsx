/* F10 Personalansatz und F14 „Was wäre, wenn?“ (nur Leitung). Gerechnet in server/lib/personalansatz.mjs auf der Sicht der
   Rolle; zusätzlich sind explizite Server-Abfragen an POST /api/personalansatz angebunden (fail-closed bei geschlossenem Tor).
   Es wird nichts gespeichert und kein Plan geändert. */
import { useState, useMemo, useEffect, useRef } from "react";
import { personalansatz, szenarioVergleich, zeitAenderbar, PERSONALANSATZ_KENNZAHLEN, SZENARIO_KENNZAHLEN }
  from "../../server/lib/personalansatz.mjs";
import { C } from "../farben.js";
import { Btn, Card, CardHead, Lab, Seg } from "../ui/bausteine.jsx";
import { NUM } from "../ui/thema.js";
import { n1, zahl } from "../lib/format.js";
import { fKurz } from "../lib/datum.js";
import { personalansatzLaden, zugangsdaten } from "../speicher.js";
import { FEHLER_GRUENDE_TEXTE, istZeitfehler, strukturiertenFehlerText } from "./intelligence/fehler-meldungen.js";

export const HINWEIS_PERSONALANSATZ = "Diese Kennzahlen beschreiben Bedarf, Kapazität und Reserve deiner Planung. Sie sind "
  + "keine Aussage über einzelne Beschäftigte und keine Empfehlung zu Personalmaßnahmen.";
export const HINWEIS_SZENARIO = "Mehr und weniger Kapazität werden gleich behandelt. Es werden keine Kosten berechnet. "
  + "Der Plan bleibt unverändert.";
export const PERSONALANSATZ_SERVER_TEXTE = Object.freeze({
  knopfF10: "Auswertung vom Server laden",
  knopfF14: "Szenario vom Server prüfen",
  laeuft: "Server-Auswertung wird geladen …",
  demo: "Im Demo-Modus ist die Server-Auswertung nicht verfügbar.",
  okDeterministisch: "Server-Auswertung bestätigt (rein deterministisch, ohne Modell).",
  okKi: "Server-Auswertung bestätigt (mit gegengerechnetem Entwurf).",
  aus: "Die Server-Auswertung ist derzeit nicht freigeschaltet.",
  verboten: "Diese Server-Auswertung ist im aktuellen Tarif oder für diese Rolle nicht freigeschaltet.",
  kontingent: FEHLER_GRUENDE_TEXTE.kontingent,
  nichtBildbar: "Diese Variante ist mit dem aktuellen Betrieb nicht bildbar.",
  voruebergehend: "Die Server-Auswertung ist vorübergehend nicht verfügbar. Bitte in einigen Sekunden noch einmal versuchen.",
  zuViele: "Zu viele Anfragen in kurzer Zeit. Bitte kurz warten.",
  fehler: "Die Server-Auswertung konnte nicht geladen werden. Bitte später noch einmal versuchen.",
  transparenz: "Entwurf · nicht veröffentlicht · keine Empfehlung zu Personalmaßnahmen.",
});

const istDemoPersonalansatz = () => {
  try { return typeof zugangsdaten === "function" && zugangsdaten()?.demo === true; } catch { return false; }
};

/** Ruft POST /api/personalansatz fail-closed auf; liefert niemals erfundene Erfolge. */
export async function personalansatzVomServer(anfrage, laden = personalansatzLaden) {
  if (istDemoPersonalansatz()) return { ergebnis: null, meldung: PERSONALANSATZ_SERVER_TEXTE.demo };
  try {
    const r = await laden(anfrage);
    if (r && r.status === 200 && r.daten && r.daten.ok === true) {
      const hatEntwurf = Boolean(
        r.daten.zusammenfassung && r.daten.zusammenfassung.verfuegbar === true
        && typeof r.daten.zusammenfassung.text === "string" && r.daten.zusammenfassung.text.trim()
        && r.daten.zusammenfassung.kennzeichnung && r.daten.zusammenfassung.kennzeichnung.kiGestuetzt === true
        && r.daten.zusammenfassung.kennzeichnung.entwurf === true
        && r.daten.zusammenfassung.kennzeichnung.veroeffentlicht === false,
      );
      return {
        ergebnis: r.daten,
        meldung: hatEntwurf ? PERSONALANSATZ_SERVER_TEXTE.okKi : PERSONALANSATZ_SERVER_TEXTE.okDeterministisch,
      };
    }
    const strukt = r ? strukturiertenFehlerText(r, r.status, {
      aus: PERSONALANSATZ_SERVER_TEXTE.aus,
      verboten: PERSONALANSATZ_SERVER_TEXTE.verboten,
      kontingent: PERSONALANSATZ_SERVER_TEXTE.kontingent,
      zuViele: PERSONALANSATZ_SERVER_TEXTE.zuViele,
    }) : null;
    if (strukt) return { ergebnis: null, meldung: strukt };
    if (r && r.status === 422) return { ergebnis: null, meldung: PERSONALANSATZ_SERVER_TEXTE.nichtBildbar };
    if (r && (r.status === 503 || r.status === 504)) return { ergebnis: null, meldung: PERSONALANSATZ_SERVER_TEXTE.voruebergehend };
    return { ergebnis: null, meldung: PERSONALANSATZ_SERVER_TEXTE.fehler };
  } catch (err) {
    if (istZeitfehler(err)) return { ergebnis: null, meldung: PERSONALANSATZ_SERVER_TEXTE.voruebergehend };
    return { ergebnis: null, meldung: PERSONALANSATZ_SERVER_TEXTE.fehler };
  }
}

function serverParameterAus(p) {
  const aus = {};
  for (const k of ["personalansatz", "mindestbesetzung", "abwesenheitsquote", "schichtbeginn", "schichtlaenge"]) {
    if (Number.isInteger(p[k]) && p[k] !== 0) aus[k] = p[k];
  }
  if (typeof p.dienstartId === "string" && p.dienstartId) aus.dienstartId = p.dienstartId;
  return aus;
}

function EntwurfAnzeige({ ergebnis }) {
  const z = ergebnis && ergebnis.zusammenfassung;
  if (!z || z.verfuegbar !== true || typeof z.text !== "string" || !z.text.trim()) return null;
  const k = z.kennzeichnung;
  if (!k || k.kiGestuetzt !== true || k.entwurf !== true || k.veroeffentlicht !== false) return null;
  return (
    <div style={{ marginTop: 8, padding: "10px 12px", borderRadius: "var(--v4-r-klein)", border: "1px solid var(--v4-line-soft)", background: "var(--v4-flaeche-still)" }}>
      <p style={{ margin: "0 0 4px" }}>{z.text}</p>
      <div style={{ fontSize: 12, color: C.dim }}>{PERSONALANSATZ_SERVER_TEXTE.transparenz}</div>
    </div>
  );
}

const ziffern = (v) => (Number.isInteger(v) ? zahl(v) : n1(v));
const wert = (v, einheit) => (v === null || v === undefined ? "–" : `${ziffern(v)}${einheit ? ` ${einheit}` : ""}`);
const mitZeichen = (v, einheit) => (v === null ? "–" : `${v > 0 ? "+" : ""}${ziffern(v)}${einheit ? ` ${einheit === "%" ? "Punkte" : einheit}` : ""}`);
const stufen = (werte, einheit = "") => werte.map((v) => ({ id: String(v), label: `${v > 0 ? "+" : ""}${v}${einheit}` }));
const LEER = { personalansatz: 0, mindestbesetzung: 0, abwesenheitsquote: 0, schichtbeginn: 0, schichtlaenge: 0, dienstartId: "" };

const zelle = { textAlign: "right", ...NUM };
const fuss = () => ({ padding: "12px 20px 18px", fontSize: 12.5, color: C.dim, lineHeight: 1.55 });

export function Personalansatz({ sitz, laden = personalansatzLaden }) {
  const m = sitz.mandant;
  const [tage, setTage] = useState(28);
  const [p, setP] = useState(LEER);
  const [f10Srv, setF10Srv] = useState({ busy: false, ergebnis: null, meldung: "" });
  const [f14Srv, setF14Srv] = useState({ busy: false, ergebnis: null, meldung: "" });
  const f10Nr = useRef(0);
  const f14Nr = useRef(0);
  const a = useMemo(() => personalansatz(m, { tage }), [m, tage]);
  const gedacht = p.personalansatz || p.mindestbesetzung || p.abwesenheitsquote || p.schichtbeginn || p.schichtlaenge;
  const s = useMemo(() => (gedacht ? szenarioVergleich(m, p, { tage }) : null), [m, p, tage, gedacht]);
  useEffect(() => { f10Nr.current += 1; setF10Srv({ busy: false, ergebnis: null, meldung: "" }); }, [tage]);
  useEffect(() => { f14Nr.current += 1; setF14Srv({ busy: false, ergebnis: null, meldung: "" }); }, [tage, p]);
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
  const ladeF10 = async () => {
    const meins = ++f10Nr.current;
    setF10Srv({ busy: true, ergebnis: null, meldung: "" });
    const r = await personalansatzVomServer({ funktion: "F10", von: a.von, tage }, laden);
    if (f10Nr.current === meins) setF10Srv({ busy: false, ...r });
  };
  const ladeF14 = async () => {
    const meins = ++f14Nr.current;
    setF14Srv({ busy: true, ergebnis: null, meldung: "" });
    const r = await personalansatzVomServer({ funktion: "F14", von: a.von, tage, parameter: serverParameterAus(p) }, laden);
    if (f14Nr.current === meins) setF14Srv({ busy: false, ...r });
  };

  return (
    <div style={{ marginTop: 20 }}>
      <Card style={{ marginBottom: 20 }}>
        <CardHead right={<Seg value={String(tage)} onChange={(v) => setTage(Number(v))}
          options={[{ id: "14", label: "14 Tage" }, { id: "28", label: "28 Tage" }, { id: "56", label: "56 Tage" }]} />}>
          Personalansatz: Bedarf gegen Besetzung</CardHead>
        <div style={{ padding: "12px 20px 0", display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", justifyContent: "space-between" }}>
          <Lab>{`${fKurz(a.von)} bis ${fKurz(a.bis)}`}</Lab>
          <Btn size="sm" kind="quiet" disabled={f10Srv.busy} data-testid="personalansatz-f10-server" onClick={ladeF10}>
            {PERSONALANSATZ_SERVER_TEXTE.knopfF10}
          </Btn>
        </div>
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
        <div role="status" aria-live="polite" style={{ padding: "0 20px", fontSize: 12.5, color: C.dim }}>
          {f10Srv.busy ? PERSONALANSATZ_SERVER_TEXTE.laeuft : f10Srv.meldung}
          <EntwurfAnzeige ergebnis={f10Srv.ergebnis} />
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
            <div style={{ marginBottom: 12 }}>
              <Btn size="sm" kind="quiet" disabled={f14Srv.busy} data-testid="personalansatz-f14-server" onClick={ladeF14}>
                {PERSONALANSATZ_SERVER_TEXTE.knopfF14}
              </Btn>
            </div>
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
            <div role="status" aria-live="polite" style={{ marginTop: 10, fontSize: 12.5, color: C.dim }}>
              {f14Srv.busy ? PERSONALANSATZ_SERVER_TEXTE.laeuft : f14Srv.meldung}
              <EntwurfAnzeige ergebnis={f14Srv.ergebnis} />
            </div>
          </div>)}
        <div style={fuss()}>{HINWEIS_SZENARIO}</div>
      </Card>
    </div>);
}
