/* ==========================================================================
   JAHRESÜBERSICHT URLAUB UND ZEITKONTO — Oberfläche (Jahresansicht, Form „Tabelle“)

   Rechnung und Rechte: src/lib/jahresuebersicht.js (urlaubskonto und dieselbe Engine wie Lohnausgabe und Zeitkonten; nur
   Personen im Sichtumfang der Rolle). Hier wird nur angezeigt und die Ausgabe angestoßen (jahresuebersichtAusgabe prüft
   Einheit und Sichtumfang erneut; die Meldung steht an Ort und Stelle, auch bei Ablehnung). Schmale Breite: raster-stapel, kein Querscrollen bei 390 px.
   ========================================================================== */
import { useMemo, useState } from "react";
import { Scrollbereich } from "../ui/scrollbereich.jsx";
import { Btn, Card, CardHead, Leer, Pill } from "../ui/bausteine.jsx";
import { Kennzahlen } from "../gestalt/ansichten.jsx";
import { jahresuebersichtZeilen, jahresuebersichtSumme, jahresuebersichtAusgabe } from "../lib/jahresuebersicht.js";
import { useListenFenster, ListenFensterLeiste } from "../lib/listenfenster.js";
import { lade } from "../lib/download.js";
import { csvExportAudit } from "../speicher.js";
import { grenzenText } from "../lib/zeitkonten.js";
import { n1, n2, sgn } from "../lib/format.js";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";

const zelle = (v, f) => (v === null || v === undefined ? "–" : f(v));
const rechts = { textAlign: "right", ...NUM };
const STATUS_TON = { "über der harten Grenze": "danger", "über der Grenze": "warn", "unter der Grenze": "warn", "im Rahmen": "ok", "nicht verfügbar": "neutral" };
/** Urlaubstage: ganze ohne Nachkommastelle, halbe mit Komma. */
const tage = (v) => (Number.isInteger(v) ? String(v) : n1(v));

/**
 * Eine Zeile je Person: Urlaub (Anspruch mit Übertrag, genommen, Rest) und Zeitkonto (Soll, Ist, Ist − Soll, Konto zum Jahresende)
 * des Jahres, mit Ausgabe als CSV. Nur Personen der gewählten Einheit, deren Konten die Rolle sehen darf.
 */
export function JahresUebersicht({ sitz, m, jahr, einheitId }) {
  const [meldung, setMeldung] = useState("");
  const zeilen = useMemo(() => jahresuebersichtZeilen(sitz, m, jahr, einheitId), [sitz, m, jahr, einheitId]);
  const s = useMemo(() => jahresuebersichtSumme(zeilen), [zeilen]);
  const fenster = useListenFenster(zeilen.length, 60, `${jahr}|${einheitId}`);
  const sichtbareZeilen = useMemo(() => zeilen.slice(0, fenster.zeigen), [zeilen, fenster.zeigen]);
  const ausgeben = () => {
    const a = jahresuebersichtAusgabe(sitz, m, jahr, einheitId);
    if (!a.ok) { setMeldung(a.meldung); return; }
    const ok = lade(a.name, a.inhalt, "text/csv;charset=utf-8");
    if (ok) void csvExportAudit({ art: "jahresuebersicht", zeitraum: /^\d{4}$/.test(String(jahr)) ? String(jahr) : null, zeilen: zeilen.length });
    setMeldung(ok ? a.meldung : "Die Datei konnte auf diesem Gerät nicht gespeichert werden.");
  };
  return (
    <div data-jahresuebersicht>
      <Kennzahlen min={170} kacheln={[
        { label: "Personen", wert: s.personen, sub: String(jahr) },
        { label: "Resturlaub gesamt", wert: s.restTage === null ? "–" : tage(s.restTage), einheit: s.restTage === null ? undefined : "Tage", sub: "Summe der Reste" },
        { label: "Konto über der Grenze", wert: s.ueber, ton: s.hart ? "danger" : s.ueber ? "warn" : "ok", sub: `${grenzenText(m)}${s.hart ? ` · ${s.hart} über der harten Grenze` : ""}` },
        { label: "Konto unter der Grenze", wert: s.unter, ton: s.unter ? "warn" : "ok", sub: "Minusstunden" }]} />
      <Card style={{ marginTop: 18 }}>
        <CardHead right={<Btn size="sm" kind="primary" disabled={!zeilen.length} onClick={ausgeben}>Jahresübersicht als CSV ausgeben</Btn>}>
          Urlaub und Zeitkonto {jahr}</CardHead>
        {zeilen.length === 0
          ? <Leer titel="Keine Konten" text="Für dieses Jahr und diese Einheit gibt es keine Beschäftigten, deren Konto du sehen darfst." />
          : (<Scrollbereich label="Urlaub und Zeitkonto des Jahres">
            <table className="raster raster-stapel" aria-label="Urlaub und Zeitkonto des Jahres" style={{ minWidth: 900 }}>
              <thead><tr><th scope="col">Person</th><th scope="col" style={{ textAlign: "right" }}>Anspruch</th><th scope="col" style={{ textAlign: "right" }}>Genommen</th>
                <th scope="col" style={{ textAlign: "right" }}>Resturlaub</th><th scope="col" style={{ textAlign: "right" }}>Soll</th><th scope="col" style={{ textAlign: "right" }}>Ist</th>
                <th scope="col" style={{ textAlign: "right" }}>Ist − Soll</th><th scope="col" style={{ textAlign: "right" }}>Konto Jahresende</th><th scope="col">Stand zur Grenze</th></tr></thead>
              <tbody>{sichtbareZeilen.map((z) => (
                <tr key={z.id}>
                  <td style={{ fontSize: 13.5, fontWeight: 600 }}>{z.nachname}, {z.vorname}
                    {z.hinweis && <div style={{ fontSize: 11.5, fontWeight: 400, color: C.dim, marginTop: 3 }}>{z.hinweis}</div>}</td>
                  <td data-label="Anspruch" style={rechts}>{zelle(z.anspruch, tage)}{z.anspruch === null ? "" : " Tage"}</td>
                  <td data-label="Genommen" style={rechts}>{zelle(z.genommen, tage)}{z.genommen === null ? "" : " Tage"}</td>
                  <td data-label="Resturlaub" style={{ ...rechts, fontWeight: 600 }}>{zelle(z.rest, tage)}{z.rest === null ? "" : " Tage"}</td>
                  <td data-label="Soll" style={rechts}>{zelle(z.soll, n2)}{z.soll === null ? "" : " h"}</td>
                  <td data-label="Ist" style={rechts}>{zelle(z.ist, n2)}{z.ist === null ? "" : " h"}</td>
                  <td data-label="Ist − Soll" style={rechts}>{zelle(z.differenz, sgn)}{z.differenz === null ? "" : " h"}</td>
                  <td data-label="Konto Jahresende" style={{ ...rechts, fontWeight: 600 }}>{zelle(z.konto, sgn)}{z.konto === null ? "" : " h"}</td>
                  <td data-label="Stand zur Grenze"><Pill tone={STATUS_TON[z.status] || "neutral"}>{z.status}</Pill></td>
                </tr>))}</tbody>
            </table>
          </Scrollbereich>)}
        {zeilen.length > 0 && <ListenFensterLeiste fenster={fenster} gesamt={zeilen.length} schwelle={60} einheit="Personen" />}
        {meldung && <div role="status" data-jahresuebersicht-meldung style={{ padding: "12px 20px 0", fontSize: 13.5, lineHeight: 1.55 }}>{meldung}</div>}
        <div style={{ padding: "12px 20px 16px", fontSize: 12.5, color: C.dim, lineHeight: 1.6 }}>
          Anspruch, genommen und Rest stammen aus dem Urlaubskonto der Person (mit Übertrag, Fristen und Austritt, wie in der Personalliste).
          Soll und Ist sind die Summen der zwölf Monate; im laufenden Jahr zählt das Ist auch geplante Stunden, das Konto nur bis heute.
          Nicht verfügbare Werte stehen als „–“, nie als 0. Entgelte werden nicht berechnet.
        </div>
      </Card>
    </div>);
}
