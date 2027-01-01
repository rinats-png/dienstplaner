/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useMemo, useRef } from "react";
import * as SP from "../speicher.js";
import { Scrollbereich } from "../ui/scrollbereich.jsx";
import { monatText } from "../../server/lib/monatsabschluss.mjs";
import { datevSaetze, freezeZeilen, ohneZeilenText, mehrarbeitText, mehrarbeitForm, betriebMitKonten, monatUnvollendet, lohnZwischenstandHinweis, personAktivInLohnausgabe } from "../lib/fachlogik.js";
import { KpiRow, Kpi, Card, CardHead, Btn } from "../ui/bausteine.jsx";
import { MON, fDatum, zeitpunktText } from "../lib/datum.js";
import { C } from "../farben.js";
import { zahl, n2 } from "../lib/format.js";

import { NUM } from "../ui/thema.js";
import { mehrarbeitNr, zuschlagsbasisFuer, zuschlagGrundlageHinweis } from "../lib/fachlogik.js";
import { ZUSCHLAGSBASIS_HINWEIS } from "../../server/lib/monatsabschluss.mjs";
import { zuschlagsbasisZeilen } from "../../server/lib/zuschlagsbasis.mjs";
import { LohnartenEditor, ZuschlagsbasisEditor, LohnfreigabeRechtEditor } from "../komponenten/lohnvorbereitung.jsx";
import { LohnDateiformat } from "../komponenten/lohn-dateiformat.jsx";
import { MonatsKlaerungZugang } from "../komponenten/monatsklaerung-zugang.jsx";
import { darf } from "../lib/berechtigung.js";
import { lohnSchalter } from "../lib/lohn-schalter.js";
import { auswertungAn } from "../lib/auswertung-schalter.js";



const EXPORTSTAND = { kein: "Monat offen, noch kein Exportstand", abgeschlossen: "Monat abgeschlossen, Lohnexport noch nicht bestätigt", exportiert: "Lohnexport bestätigt" };
const FALLART = { korrektur: "Korrekturantrag", selbstauskunft: "Selbstauskunft" };

/**
 * W223 (N-05 a): Abruf des Klärungsberichts (dunkel hinter CENTRIC_KLAERUNGSBERICHT; ohne Schalter nichts). Der Bericht wird erst auf
 * Knopfdruck geholt, nicht gespeichert und nicht in die Lohndatei übernommen; wer ihn sehen darf, entscheidet allein der Server.
 * @param {{ m: any, ym: string, daVorgabe?: boolean, berichtVorgabe?: any, fehlerVorgabe?: string }} p Vorgaben nur für die Prüfung
 */
export function Klaerungsbericht({ m, ym, daVorgabe, berichtVorgabe, fehlerVorgabe }) {
  const da = daVorgabe !== undefined ? daVorgabe === true : auswertungAn("klaerungsbericht");
  const [bericht, setBericht] = useState(berichtVorgabe || null);
  const [fehler, setFehler] = useState(fehlerVorgabe || null);
  const [laeuft, setLaeuft] = useState(false);
  const sperreRef = useRef(false);
  if (!da) return null;
  const abschluss = m.monatsabschluss && m.monatsabschluss[ym];
  const abdruck = abschluss && abschluss.abgeschlossen === true && typeof abschluss.abdruck === "string" ? abschluss.abdruck : null;

  const laden = async () => {
    if (sperreRef.current) return;
    sperreRef.current = true;
    setLaeuft(true); setFehler(null); setBericht(null);
    try { setBericht(await SP.klaerungsberichtLesen(ym, abdruck)); }
    catch (e) { setFehler(e.message); }
    finally { sperreRef.current = false; setLaeuft(false); }
  };
  const b = bericht && bericht.exportBezug;

  return (
    <Card style={{ marginTop: 18 }} data-klaerungsbericht>
      <CardHead right={<Btn size="sm" onClick={laden} disabled={laeuft}>{bericht ? "Neu abrufen" : "Bericht abrufen"}</Btn>}>
        Klärungsbericht {monatText(ym)}</CardHead>
      <div style={{ padding: "14px 20px", fontSize: 13, lineHeight: 1.6 }}>
        <div style={{ color: C.dim }}>Ungeklärte Fälle in eigener Sache, getrennt von der Lohndatei. Nur für Personen, die den
          Lohnexport freigeben dürfen.</div>
        {fehler && <div role="alert" style={{ color: C.warn, marginTop: 8 }}>{fehler}</div>}
        <div role="status">
          {laeuft && "Bericht wird abgerufen …"}
          {bericht && <>
            <div style={{ marginTop: 8, fontWeight: 600 }}>{zahl(bericht.summe.offen)} {bericht.summe.offen === 1 ? "offener Fall" : "offene Fälle"},
              davon {zahl(bericht.summe.abgelaufen)} mit abgelaufener Frist.</div>
            <div style={{ overflowWrap: "anywhere", ...NUM }}>
              Zuordnung: {monatText(b.monat)} · {EXPORTSTAND[b.exportstand] || b.exportstand}
              {b.revision !== null && ` · Revision ${b.revision}`}
              {b.stand && ` · Abschlussstand ${b.stand}`}
              {b.abdruck && ` · Abdruck ${b.abdruck}`}
              <div style={{ color: C.dim }}>Prüfsumme des Berichts: {bericht.hash}</div>
            </div>
          </>}
        </div>
        {bericht && !bericht.vollstaendig && <div role="alert" style={{ color: C.warn }}>Unvollständig: {bericht.unvollstaendigGrund}</div>}
        {bericht && <div style={{ marginTop: 8 }}>{bericht.hinweis}</div>}
      </div>
      {bericht && bericht.faelle.length > 0 && (
        <Scrollbereich label="Klärungsbericht, offene Fälle">
          <table className="raster">
            <thead><tr>{["Art", "Tag", "Personalnummer", "Stand", "Klärungsfrist"].map((t) => (
              <th key={t} scope="col" style={{ textAlign: "left" }}>{t}</th>))}</tr></thead>
            <tbody>{bericht.faelle.map((f, i) => (
              <tr key={i}>
                <td>{FALLART[f.art] || f.art}</td>
                <td style={NUM}>{fDatum(f.tag)}</td>
                <td style={NUM}>{f.person.personalnummer || `ohne Nummer (Kennung ${f.person.kennung})`}</td>
                <td>{f.stand}</td>
                <td style={NUM}>{monatText(f.frist.bis)}{f.frist.abgelaufen ? " · abgelaufen" : ""}</td>
              </tr>))}</tbody>
          </table>
        </Scrollbereich>)}
    </Card>);
}

/**
 * Lohnausgabe für die Lohnbuchhaltung. Bewusst als Stunden je Lohnart —
 * Entgelte gehören in die Lohnabrechnung, nicht in die Dienstplanung.
 */
export function Lohnausgabe({ sitz, ym, akt, onOeffneKlaerung }) {
  const m = sitz.mandant;
  const [layout, setLayout] = useState("standard");   // Dateiformat der CSV (src/lib/lohn-layouts.js)
  /* Zeilen, Summen und Namen nur im Umfang der Tabelle und der CSV-Datei. */
  const mk = useMemo(() => betriebMitKonten(sitz, m), [sitz, m]);
  const saetze = useMemo(() => datevSaetze(mk, ym), [mk, ym]);
  /* Unvollendeter Monat: daneben die Vorschau mit Planzeit — getrennt ausgewiesen, nie vermischt. */
  const unvollendet = monatUnvollendet(mk, ym);
  const vorschau = useMemo(() => (unvollendet ? datevSaetze(mk, ym, { mitPlan: true }) : []), [mk, ym, unvollendet]);
  /* Ohne Personalnummer trägt die Ausgabe die interne Kennung — für einen
     Import wertlos, und im Zweifel merkt es erst das Lohnbüro. */
  const ohneNummer = useMemo(() => mk.personen.filter((p) => personAktivInLohnausgabe(mk, p, ym)
    && !String(p.personalnummer || "").trim()), [mk, ym]);
  const nachLohnart = useMemo(() => {
    const g = {};
    const eintrag = (z) => g[z.lohnart] || (g[z.lohnart] = { nr: z.lohnart, text: z.bezeichnung, stunden: 0, personen: 0, mitPlan: 0 });
    for (const z of saetze) { const e = eintrag(z); e.stunden += z.stunden; e.personen++; }
    for (const z of vorschau) eintrag(z).mitPlan += z.stunden;
    return Object.values(g).sort((a, b) => (a.nr < b.nr ? -1 : 1));
  }, [saetze, vorschau]);
  const stundenKopf = unvollendet ? "Stunden Zwischenstand" : "Stunden";
  /* Hinweise wie im Blatt zum Gegenlesen (WP-16, Nachtrag vierter Review A-1/A-3/A-4/A-5): Vormonate, Abweichung von der
     bestätigten Ausgabe, Freeze nach Frist gelöscht, Übertrag, Austritt im Monat. Mehrarbeit heißt Kontostand (A-6). */
  const hinweise = useMemo(() => [...freezeZeilen(mk, ym), ...ohneZeilenText(mk, ym)].filter(Boolean), [mk, ym]);
  const maNr = useMemo(() => mehrarbeitNr(m, ym), [m, ym]);
  const abschlussRegel = useMemo(() => {
    const e = m && m.monatsabschluss && typeof m.monatsabschluss === "object" ? m.monatsabschluss[ym] : null;
    const r = e && typeof e === "object" && e.regel && typeof e.regel === "object" && typeof e.regel.zweiteFreigabe === "boolean" ? e.regel : null;
    return r;
  }, [m, ym]);

  return (
    <div>
      <KpiRow min={170}>
        <Kpi label="Lohnartensätze" value={saetze.length} sub={`für ${MON[Number(ym.slice(5, 7)) - 1]}`} />
        <Kpi label="Lohnarten" value={nachLohnart.length} />
        <Kpi label="Betroffene Personen" value={new Set(saetze.map((z) => z.personalnummer)).size} />
      </KpiRow>
      {abschlussRegel && (
        <div data-abschluss-regel="" style={{ fontSize: 12.5, color: C.dim, marginTop: 12, ...NUM }}>
          Vier-Augen-Prinzip bei Beginn ({monatText(ym)}): {abschlussRegel.zweiteFreigabe ? "Aktiviert" : "Deaktiviert"}
          {Number.isInteger(abschlussRegel.version) ? ` · Regelversion ${abschlussRegel.version}` : ""}
          {typeof abschlussRegel.am === "string" && abschlussRegel.am ? ` · festgeschrieben am ${zeitpunktText(abschlussRegel.am)}` : ""}
        </div>)}

      {hinweise.length > 0 && (
        <Card style={{ marginTop: 18, borderLeft: `3px solid ${C.warn}` }}>
          <div style={{ padding: "14px 20px", fontSize: 13, lineHeight: 1.55 }}>
            {hinweise.map((t, i) => <div key={i} style={{ color: /^ACHTUNG/.test(t) ? C.warn : /^ {2}/.test(t) ? C.dim : C.text }}>{t}</div>)}
          </div>
        </Card>)}

      {ohneNummer.length > 0 && (
        <Card style={{ marginTop: 18, borderLeft: `3px solid ${C.warn}`, background: C.warnLight }}>
          <div style={{ padding: "16px 20px", fontSize: 13.5, lineHeight: 1.6 }}>
            <b>{zahl(ohneNummer.length)} {ohneNummer.length === 1 ? "Person" : "Personen"} ohne
            Personalnummer.</b>{" "}
            Für sie trägt die Ausgabe die interne Kennung — ein Lohnbüro kann damit nichts
            zuordnen. Die Personalnummer steht in der Personalakte unter Stammdaten.
            <div style={{ fontSize: 12.5, color: C.dim, marginTop: 7 }}>
              {ohneNummer.slice(0, 8).map((p) => `${p.nachname}, ${p.vorname}`).join(" · ")}
              {ohneNummer.length > 8 ? ` … und ${zahl(ohneNummer.length - 8)} weitere` : ""}
            </div>
          </div>
        </Card>)}

      <LohnDateiformat mk={mk} ym={ym} layout={layout} setLayout={setLayout} />
      <Card style={{ marginTop: 18 }}>
        <CardHead right={<div style={{ display: "flex", flexWrap: "wrap", gap: 9 }}>
          <Btn size="sm" onClick={() => akt.exportLohnBlatt(ym)}>Blatt zum Gegenlesen</Btn>
          {unvollendet && <Btn size="sm" onClick={() => akt.exportDATEV(ym, { mitPlan: true, layout })}>Vorläufig mit Planzeiten ausgeben</Btn>}
          <Btn size="sm" kind="primary" onClick={() => akt.exportDATEV(ym, { layout })}>{unvollendet ? "Zwischenstand als CSV" : "Als CSV ausgeben"}</Btn>
        </div>}>Summen je Lohnart</CardHead>
        <div style={{ padding: "10px 20px 0", fontSize: 13, color: C.warn, fontWeight: 600 }}>{ZUSCHLAGSBASIS_HINWEIS}</div>
        {zuschlagGrundlageHinweis(m, ym) && <div data-zuschlag-grundlage style={{ padding: "4px 20px 0", fontSize: 12.5, color: C.dim }}>{zuschlagGrundlageHinweis(m, ym)}</div>}
        {unvollendet && <div data-lohn-zwischenstand style={{ padding: "6px 20px 0", fontSize: 13, lineHeight: 1.55 }}>
          {lohnZwischenstandHinweis(mk, ym)} Die Spalte „Mit Planzeit“ ist nur eine Vorschau und nicht abrechenbar.</div>}
        {/* W9-Lohn 4 / W10 I-q: abweichende Zuschlagsbasis je Art mit der Annahme zur Lage der Pause (wie das Blatt). */}
        {zuschlagsbasisZeilen(zuschlagsbasisFuer(m, ym)).map((z) => (
          <div key={z} style={{ padding: "4px 20px 0", fontSize: 12.5, color: C.dim }}>Zuschlagsbasis {z}</div>))}
        {nachLohnart.length === 0 ? (
          <div style={{ padding: "18px 20px", fontSize: 13.5, color: C.dim, lineHeight: 1.6 }}>
            Für diesen Monat fällt nichts an, was auf eine eigene Lohnart gehört. Zuschläge
            entstehen aus Nacht-, Sonntags-, Feiertags- und Samstagsstunden, Mehrarbeit aus
            einem Stundenkonto im Plus. Solange der Monat nicht geplant ist, bleibt die
            Aufstellung leer.
          </div>) : (
          <Scrollbereich label="Lohnarten des Monats">
          <table className="raster">
            <thead><tr>{["Lohnart", "Bezeichnung", "Personen", stundenKopf,
              ...(unvollendet ? ["Mit Planzeit (vorläufig)"] : [])].map((h, i) => (
              <th key={i} scope="col" style={{ textAlign: i >= 2 ? "right" : "left" }}>{h}</th>))}</tr></thead>
            <tbody>
              {nachLohnart.map((l) => (
                <tr key={l.nr}>
                  <td style={NUM}>{l.nr}</td>
                  <td>{(() => {
                    const txt = String(l.text);
                    if (String(l.nr) !== maNr) return txt;
                    const zuw = mehrarbeitForm(m, ym) === "zuwachs";
                    if (zuw) {
                      if (/\bKontostand\b/.test(txt)) return txt.replace(/\bKontostand\b/, "Zuwachs");
                      return /\bZuwachs\b/.test(txt) ? txt : `${txt} (Zuwachs, vorläufig)`;
                    }
                    if (/\bZuwachs\b/.test(txt)) return txt.replace(/\bZuwachs\b/, "Kontostand");
                    return /\bKontostand\b/.test(txt) ? txt : `${txt} (Kontostand, vorläufig)`;
                  })()}</td>
                  <td style={{ textAlign: "right", ...NUM }}>{l.personen}</td>
                  <td style={{ textAlign: "right", fontWeight: 600, ...NUM }}>{n2(l.stunden)}</td>
                  {unvollendet && <td style={{ textAlign: "right", color: C.dim, ...NUM }}>{n2(l.mitPlan)}</td>}
                </tr>))}
            </tbody>
            <tfoot><tr>
              <td colSpan={2} style={{ fontWeight: 650 }}>Summe</td>
              <td style={{ textAlign: "right", ...NUM }}>
                {new Set(saetze.map((z) => z.personalnummer)).size}</td>
              <td style={{ textAlign: "right", fontWeight: 700, ...NUM }}>
                {n2(saetze.reduce((a, z) => a + z.stunden, 0))}</td>
              {unvollendet && <td style={{ textAlign: "right", color: C.dim, ...NUM }}>{n2(vorschau.reduce((a, z) => a + z.stunden, 0))}</td>}
            </tr></tfoot>
          </table>
          </Scrollbereich>)}
        <div style={{ padding: "14px 20px", fontSize: 12.5, color: C.dim, lineHeight: 1.6 }}>
          <b style={{ color: C.text }}>Die CSV-Datei</b> enthält je Person und Lohnart eine Zeile
          mit Stunden, sortiert nach Personalnummer. Sie ist kein amtliches DATEV-Importformat,
          sondern eine klar benannte Spaltenliste, wie sie ein Lohnbüro einliest oder
          übernimmt. Vor dem ersten Lauf einmal mit der Lohnbuchhaltung abstimmen, welche
          Lohnartennummern dort geführt werden{lohnSchalter("lohnartenEditor") ? " — sie lassen sich je Betrieb anpassen." : "."}
          <div style={{ marginTop: 8 }}>
            <b style={{ color: C.text }}>Lohnart {maNr}</b>: {mehrarbeitText(m, ym)}
          </div>
          <div style={{ marginTop: 8 }}>
            <b style={{ color: C.text }}>Das Blatt zum Gegenlesen</b> enthält dieselben Zahlen als
            lesbare Aufstellung mit Gesamtsumme — gedacht für den Blick darauf, bevor die Datei
            das Haus verlässt.
          </div>
          <div style={{ marginTop: 8 }}>
            Entgelte werden bewusst nicht berechnet: Stundensätze, Tarifgruppen und
            Steuerfreibeträge gehören in die Lohnabrechnung.
          </div>
        </div>
      </Card>
      <Klaerungsbericht key={`kb-${m.id}-${ym}-${(m.monatsabschluss && m.monatsabschluss[ym] && m.monatsabschluss[ym].abdruck) || ""}`} m={m} ym={ym} />
      <MonatsKlaerungZugang sitz={sitz} ym={ym} akt={akt} onOeffneKlaerung={onOeffneKlaerung} />
      {/* W9-Lohn 2: nur mit Schalter und für die Leitung (org.edit), sonst nichts. */}
      <LohnartenEditor key={m.id} m={m} akt={akt} darf={darf(sitz, "org.edit")} />
      <ZuschlagsbasisEditor key={`zb-${m.id}`} m={m} akt={akt} darf={darf(sitz, "org.edit")} />
      <LohnfreigabeRechtEditor key={`lfr-${m.id}`} m={m} sitz={sitz} akt={akt} darf={darf(sitz, "org.edit")} />
    </div>);
}
