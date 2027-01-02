/* ==========================================================================
   ARBEITSZEITKONTEN — Oberfläche: Verlauf einer Person (Tabelle) und Übersicht eines Monats (Abrechnungsdaten)

   Beides rechnet src/lib/zeitkonten.js aus derselben Engine wie die Lohnausgabe; hier wird nur angezeigt und die Ausgabe
   angestoßen (akt.exportKontoVerlauf, akt.exportZeitkonten: sie prüfen Sichtumfang und Rolle erneut und melden zurück).
   Schmale Breite: raster-stapel (Zeilen werden zu Karten mit data-label), kein Querscrollen bei 390 px.
   `start`: Vorgabe nur für die Prüfung (aufgeklappt).
   ========================================================================== */
import { useMemo, useState } from "react";
import { Scrollbereich } from "../ui/scrollbereich.jsx";
import { Btn, Card, CardHead, Leer, Pill } from "../ui/bausteine.jsx";
import { Kennzahlen } from "../gestalt/ansichten.jsx";
import { KontobeginnHinweis } from "./kontobeginn-hinweis.jsx";
import { kontoSichtbar, kontoZeitraum } from "../lib/fachlogik.js";
import { kontoVerlaufZeilen, zeitkontenZeilen, zeitkontenSumme, grenzeVon, grenzenVon, grenzenText } from "../lib/zeitkonten.js";
import { monatText } from "../../server/lib/monatsabschluss.mjs";
import { n2, sgn } from "../lib/format.js";
import { fDatum } from "../lib/datum.js";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";

/** Zelle mit Zahl und Einheit oder „–“ (nicht verfügbar, nie 0). */
const stundenZelle = (v, f) => (v === null || v === undefined ? "–" : `${f(v)} h`);
const rechts = { textAlign: "right", ...NUM };

/**
 * Monatswerte des Stundenkontos als Tabelle (zwölf Monate bis `ym`), dazu die Ausgabe als CSV-Datei. Der Verlauf als
 * Linie bleibt unverändert darüber; die Tabelle ist die lesbare, vorlesbare und weitergebbare Form derselben Zahlen.
 * Ohne Konto im Sichtumfang oder ohne jeden Wert erscheint nichts.
 */
export function KontoVerlaufTabelle({ sitz, m, p, ym, akt, start = false }) {
  const [offen, setOffen] = useState(start === true);
  const zeilen = useMemo(() => (p && kontoSichtbar(sitz, p) ? kontoVerlaufZeilen(m, p, ym, 12) : []), [sitz, m, p, ym]);
  if (!zeilen.some((z) => z.konto !== null || z.soll !== null)) return null;
  const grenze = grenzeVon(m);
  const { hart } = grenzenVon(m);
  const kannAusgeben = !!(akt && typeof akt.exportKontoVerlauf === "function");
  return (
    <div data-konto-verlauf style={{ marginTop: 16 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
        <Btn size="sm" aria-expanded={offen} onClick={() => setOffen(!offen)}>
          {offen ? "Monatswerte ausblenden" : "Monatswerte als Tabelle"}</Btn>
        {kannAusgeben && <Btn size="sm" onClick={() => akt.exportKontoVerlauf(p.id, ym)}>Verlauf als CSV ausgeben</Btn>}
      </div>
      {offen && (<>
        <Scrollbereich label="Stundenkonto, Monatswerte der letzten zwölf Monate">
          <table className="raster raster-stapel" aria-label="Stundenkonto, Monatswerte">
            <thead><tr><th scope="col">Monat</th><th scope="col" style={{ textAlign: "right" }}>Soll</th><th scope="col" style={{ textAlign: "right" }}>Ist</th>
              <th scope="col" style={{ textAlign: "right" }}>Veränderung</th><th scope="col" style={{ textAlign: "right" }}>Konto</th></tr></thead>
            <tbody>{zeilen.map((z) => (
              <tr key={z.ym} data-monat={z.ym}>
                <td data-label="Monat">{z.monat}{z.hinweis && <div style={{ fontSize: 12, color: C.dim }}>{z.hinweis}</div>}</td>
                <td data-label="Soll" style={rechts}>{stundenZelle(z.soll, n2)}</td>
                <td data-label="Ist" style={rechts}>{stundenZelle(z.ist, n2)}</td>
                <td data-label="Veränderung" style={rechts}>{stundenZelle(z.veraenderung, sgn)}</td>
                <td data-label="Konto" style={{ ...rechts, fontWeight: 600, color: z.konto !== null && hart !== null && z.konto > hart ? C.danger : z.konto !== null && Math.abs(z.konto) > grenze ? C.warn : C.text }}>
                  {stundenZelle(z.konto, sgn)}
                  {z.konto !== null && hart !== null && z.konto > hart ? <span className="nurLeser"> (über der harten Grenze)</span>
                    : z.konto !== null && Math.abs(z.konto) > grenze ? <span className="nurLeser"> ({z.konto > 0 ? "über der Grenze" : "unter der Grenze"})</span> : null}</td>
              </tr>))}</tbody>
          </table>
        </Scrollbereich>
        <div style={{ fontSize: 12.5, color: C.dim, marginTop: 8, lineHeight: 1.5 }}>
          Soll und Ist auf 0,01 h, Konto auf 0,1 h gerundet. Die Veränderung gilt gegenüber dem Vormonat im selben Jahr und
          enthält auch Buchungen von Hand (Korrektur, Auszahlung). {grenzenText(m)}.
        </div>
      </>)}
    </div>);
}

const STATUS_TON = { "über der harten Grenze": "danger", "über der Grenze": "warn", "unter der Grenze": "warn", "im Rahmen": "ok", "kein Schichtdienst": "neutral", "nicht verfügbar": "neutral" };

/**
 * Alle Arbeitszeitkonten des Monats für die Abrechnungsdaten (Reiter „Zeitkonten“): Soll, Ist, Differenz, Konto, Stand zur
 * Grenze — nur Personen im Sichtumfang der Rolle, mit Ausgabe als CSV.
 */
export function ZeitkontenUebersicht({ sitz, ym, akt }) {
  const m = sitz.mandant;
  const zeilen = useMemo(() => zeitkontenZeilen(sitz, m, ym), [sitz, m, ym]);
  const s = zeitkontenSumme(zeilen);
  const kannAusgeben = !!(akt && typeof akt.exportZeitkonten === "function");
  const kbRaw = m && typeof ym === "string" ? kontoZeitraum(m, null, ym)?.kontobeginn : null;
  const kb = typeof kbRaw === "string" ? kbRaw : "";
  const kbImMonat = kb.startsWith(`${ym}-`) && kb !== `${ym}-01` ? kb : "";
  return (
    <div data-zeitkonten>
      <Kennzahlen min={170} kacheln={[
        { label: "Konten im Monat", wert: s.personen, sub: monatText(ym) },
        { label: "Über der Grenze", wert: s.ueber, ton: s.hart ? "danger" : s.ueber ? "warn" : "ok", sub: `${grenzenText(m)}${s.hart ? ` · ${s.hart} über der harten Grenze` : ""}` },
        { label: "Unter der Grenze", wert: s.unter, ton: s.unter ? "warn" : "ok", sub: "Minusstunden" },
        { label: "Ohne Konto", wert: s.ohneKonto, sub: "nicht verfügbar oder vor Kontobeginn" }]} />
      <KontobeginnHinweis sitz={sitz} akt={akt} ym={ym} style={{ marginTop: 14, marginBottom: 0 }} />
      {kbImMonat && (
        <div data-vermerk="kontobeginn-im-monat" role="note" style={{ marginTop: 12, padding: "10px 12px", border: `1px solid ${C.lineSoft}`, borderRadius: "var(--v4-r-klein)", color: C.text, fontSize: 13, lineHeight: 1.5 }}>
          <b>Kontobeginn im Monat: ab {fDatum(kbImMonat)}.</b> Soll, Ist und Ist − Soll zeigen den gesamten Monat; das Stundenkonto rechnet erst ab diesem Tag.
        </div>)}
      <Card style={{ marginTop: 18 }}>
        <CardHead right={kannAusgeben && <Btn size="sm" kind="primary" disabled={!zeilen.length} onClick={() => akt.exportZeitkonten(ym)}>Zeitkonten als CSV ausgeben</Btn>}>
          Arbeitszeitkonten {monatText(ym)}</CardHead>
        {zeilen.length === 0
          ? <Leer titel="Keine Konten" text="Für diesen Monat gibt es keine Beschäftigten, deren Konto du sehen darfst." />
          : (<Scrollbereich label="Arbeitszeitkonten des Monats">
            <table className="raster raster-stapel" aria-label="Arbeitszeitkonten des Monats" style={{ minWidth: 760 }}>
              <thead><tr><th scope="col">Person</th><th scope="col" style={{ textAlign: "right" }}>Soll</th><th scope="col" style={{ textAlign: "right" }}>Ist</th>
                <th scope="col" style={{ textAlign: "right" }}>Ist − Soll</th><th scope="col" style={{ textAlign: "right" }}>Konto</th><th scope="col">Stand zur Grenze</th></tr></thead>
              <tbody>{zeilen.map((z) => (
                <tr key={z.id}>
                  <td style={{ fontSize: 13.5, fontWeight: 600 }}>{z.nachname}, {z.vorname}
                    {z.hinweis && <div style={{ fontSize: 11.5, fontWeight: 400, color: C.dim, marginTop: 3 }}>{z.hinweis}</div>}</td>
                  <td data-label="Soll" style={rechts}>{stundenZelle(z.soll, n2)}</td>
                  <td data-label="Ist" style={rechts}>{stundenZelle(z.ist, n2)}</td>
                  <td data-label="Ist − Soll" style={rechts}>{stundenZelle(z.differenz, sgn)}</td>
                  <td data-label="Konto" style={{ ...rechts, fontWeight: 600 }}>{stundenZelle(z.konto, sgn)}</td>
                  <td data-label="Stand zur Grenze"><Pill tone={STATUS_TON[z.status] || "neutral"}>{z.status}</Pill></td>
                </tr>))}</tbody>
            </table>
          </Scrollbereich>)}
        <div style={{ padding: "12px 20px 16px", fontSize: 12.5, color: C.dim, lineHeight: 1.6 }}>
          Das Konto ist der Stand wie in der Personalakte (Übertrag, Buchungen, Soll und Ist ab Kontobeginn). In einem laufenden Monat
          zählen Soll und Ist mit Planzeit, das Konto nur bis heute. Wo Ist-Zeiten zur Prüfung offen sind, zählt vorläufig die
          Planzeit; das steht in der Zeile und in der Spalte Hinweis der Datei. Entgelte werden nicht berechnet.
        </div>
      </Card>
    </div>);
}
