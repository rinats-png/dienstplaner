/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { monatAbgeschlossen } from "../../server/lib/monatsabschluss.mjs";
import { ENDE_ZUKUNFT, endeInZukunft } from "../../server/lib/korrekturworkflow.mjs";
import { useState, useId, useRef } from "react";
import { C } from "../farben.js";
import { Inp, Btn, Card, Rubrik, Pill, CardHead, Lab } from "../ui/bausteine.jsx";
import { heute, fKurz, uhrzeitText } from "../lib/datum.js";
import { zweiterZeiten } from "../lib/format.js";
import { addDays } from "../regelwerk.js";
import { endeFehlt, MARKIERUNG_TEXT, geoAnzeige } from "../stempelvorgang.js";
import { NUM } from "../ui/thema.js";
import { erfassungenZurPruefung, istUngeplant, UNGEPLANT_ABWESEND_TEXT, nurKorrekturGrund, gemesseneDauerMin, dauerMinText } from "../istdaten.js";
import { darf } from "../lib/berechtigung.js";
import { Icon } from "../gestalt/icons.jsx";
import { Scrollbereich } from "../ui/scrollbereich.jsx";
import { werName } from "../lib/wer-name.js";
import { GEO_SPOOFING_TEXT } from "../../server/lib/geo.mjs";
import { abwesenheitAm } from "../lib/fachlogik.js";
import { istAutomatisch, AUTOMATISCH_TEXT } from "../../server/lib/pruefstand.mjs";
import { Monatsabschluss } from "./monatsabschluss.jsx";
import { KorrekturAntraege } from "./korrekturantraege.jsx";
import { MonatsKorrektur } from "./monatskorrektur.jsx";
import { MonatsKlaerung } from "./monatsklaerung.jsx";
import { SelbstauskunftFreigabe } from "./selbstauskunft.jsx";
import { KorrekturOffene, ZweiterAbschnittOffen, RuheHinweise } from "./korrekturoffene.jsx";
import { PLAUS_TEXT_LEITUNG } from "../../server/lib/zeitplausibilitaet.mjs";
import { zeitPlausibilitaetGemeldet, plausZeilen } from "../lib/zeit-hinweise.js";

/* Die Befundkennung aus geoAnzeige (stempelvorgang.js) ist Daten; das
   Häkchen zeigt die Oberfläche als Icon aus dem Satz, nicht als Textzeichen. */
export const GEO_SYMBOL_ICON = { "\u2713": "haken" };

/** Die Meldung nach einer Korrektur: Hinweis zu vielen Korrekturen oder die Regelhinweise (C3/C4), sonst der Standardsatz. */
/* Ob angezeigt wird, entscheidet der Aufrufer (Schalter des Servers und Recht); welche Stempel ankommen, der Server. */
function PlausHinweise({ stempel }) {
  const zeilen = plausZeilen(stempel);
  if (!zeilen.length) return null;
  return (
    <div className="plaus-hinweis">
      {zeilen.map((z) => <div key={z.phase}>{z.phase}: {z.text}</div>)}
      <div>{PLAUS_TEXT_LEITUNG}</div>
    </div>);
}

export function korrekturMeldung(erg) {
  const h = (erg && Array.isArray(erg.hinweise) ? erg.hinweise : []).map((x) => x.text);
  const kopf = (erg && erg.hinweis) || "Korrektur gespeichert — der Stempel bleibt unverändert.";
  return h.length ? `${kopf} Hinweise: ${h.join(" ")}` : kopf;
}

/* --------------------------------------------------------------------------
   KORREKTURWORKFLOW (WP-14) — Oberfläche
   -------------------------------------------------------------------------- */
export const UHR_FORMAT = /^([01]\d|2[0-3]):[0-5]\d$/;
export const ANTRAG_STATUS_TEXT = { offen: "offen", genehmigt: "genehmigt", abgelehnt: "abgelehnt", zurueckgezogen: "zurückgezogen" };

/* --------------------------------------------------------------------------
   MONATSABSCHLUSS (WP-16) — Oberfläche
   -------------------------------------------------------------------------- */
/** Ist der Monat dieses Tages abgeschlossen? Dieselbe Regel wie der Server (lib/monatsabschluss.mjs). */
export const monatGesperrt = (m, datum) => monatAbgeschlossen(m, datum);
export { ENDE_ZUKUNFT };
const ZEIT_FEHLER = "Bitte Beginn und Ende als Uhrzeit angeben.";
const GRUND_FEHLER = "Bitte einen Grund mit mindestens 10 Zeichen angeben.";
/** Prüfung vor dem Senden (WP-40 Befund 2): null oder der Fehlertext, der am Feld erscheint.
 *  W9-B6: Mit dem Tag (`datum`, nur beim Antrag) auch die Regel des Servers „Ende in der Zukunft“ (endeInZukunft). */
export function zeitFormularFehler(v, { datum, jetzt = new Date() } = {}) {
  if (!UHR_FORMAT.test(v.start || "") || !UHR_FORMAT.test(v.ende || "")) return ZEIT_FEHLER;
  if (datum && endeInZukunft(datum, v.start, v.ende, jetzt)) return ENDE_ZUKUNFT;
  if ((v.grund || "").trim().length < 10) return GRUND_FEHLER;
  return null;
}
export const ZWEITER_UNVOLLSTAENDIG = "Beim zweiten Abschnitt Beginn und Ende angeben — oder beide leer lassen, um ihn zu entfernen.";
/** An welchem Feld steht ein Fehler? "zeit" (Beginn und Ende), "ende", "grund", "zweiter" (zweiter Abschnitt) oder null (nur der Hinweis im Formular). */
export function fehlerFeld(f) {
  if (f === ZWEITER_UNVOLLSTAENDIG) return "zweiter";
  return f === ZEIT_FEHLER ? "zeit" : f === ENDE_ZUKUNFT ? "ende" : f === GRUND_FEHLER ? "grund" : null;
}
/** Prüfen und senden (W9-B6): Vorabfehler → nichts senden; antwortet onSenden mit { fehler }, kommt dessen Text zurück. */
export async function sendenGeprueft(v, onSenden, kontext) {
  const f = zeitFormularFehler(v, kontext);
  if (f) return f;
  const r = await onSenden(v);
  return r && typeof r === "object" && typeof r.fehler === "string" ? r.fehler : null;
}

/** Beginn, Ende, Pause und Grund — für Antrag und direkte Korrektur.
 *  WP-40 Befund 2 (WCAG 3.3.1/3.3.3): Der Knopf bleibt bedienbar; die Bedingung steht als Hinweis am Grund-Feld
 *  (aria-describedby), ein Senden ohne gültige Angaben sendet nichts und zeigt den Fehler (role="alert", aria-invalid). */
/**
 * Zweiter Abschnitt eines geteilten Dienstes aus dem Formular (W56 D-2): undefined ohne Felder, null wenn beide leer
 * (entfernen), { start, ende } wenn beide gesetzt, sonst { fehler }. Ob er hinter den ersten passt, prüft der Server.
 */
export function zweiterAusFormular(v, gezeigt) {
  if (!gezeigt) return undefined;
  const s = (v && v.z2start) || "", e = (v && v.z2ende) || "";
  if (!s && !e) return null;
  if (!s || !e) return { fehler: ZWEITER_UNVOLLSTAENDIG };
  return { start: s, ende: e };
}

export function ZeitFormular({ datum, start = "", ende = "", pause = "", zweiter, knopf, onSenden, onAbbrechen, grundHilfe = "Mindestens 10 Zeichen", fehlerVorgabe = null }) {
  const mitZweitem = zweiter !== undefined;
  const [v, setV] = useState({ start, ende, pause: pause === undefined || pause === null ? "" : String(pause), grund: "",
    z2start: (zweiter && zweiter.start) || "", z2ende: (zweiter && zweiter.ende) || "" });
  const [fehler, setFehler] = useState(fehlerVorgabe);
  const [sendet, setSendet] = useState(false);
  const sperre = useRef(false);
  const id = useId();
  const hinweisId = `${id}-grund-hinweis`, fehlerId = `${id}-fehler`;
  const set = (f) => (e) => { setFehler(null); setV((x) => ({ ...x, [f]: e.target.value })); };
  const senden = async () => {
    if (sperre.current) return;
    const z2 = zweiterAusFormular(v, mitZweitem);
    if (z2 && "fehler" in z2) { setFehler(z2.fehler); return; }
    sperre.current = true;
    setSendet(true);
    try {
      const f = await sendenGeprueft(mitZweitem ? { ...v, zweiterAbschnitt: z2 } : v, onSenden, { datum });
      if (f) setFehler(f);
    } catch (e) {
      setFehler((e && e.message) || "Die Angabe konnte nicht gespeichert werden.");
    } finally {
      sperre.current = false;
      setSendet(false);
    }
  };
  const feld = fehlerFeld(fehler);
  const zeitFehler = feld === "zeit", endeFehler = zeitFehler || feld === "ende", grundFehler = feld === "grund";
  const z2Feld = (wert) => feld === "zweiter" ? { "aria-invalid": wert ? undefined : "true", "aria-describedby": fehlerId } : {};
  return (
    <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-start", padding: "8px 0" }}>
      <label style={{ fontSize: 12, color: C.dim }}>Beginn<br /><Inp type="time" value={v.start} onChange={set("start")} aria-label="Beginn" style={{ width: 136 }}
        aria-invalid={zeitFehler ? "true" : undefined} aria-describedby={zeitFehler ? fehlerId : undefined} /></label>
      <label style={{ fontSize: 12, color: C.dim }}>Ende<br /><Inp type="time" value={v.ende} onChange={set("ende")} aria-label="Ende" style={{ width: 136 }}
        aria-invalid={endeFehler ? "true" : undefined} aria-describedby={endeFehler ? fehlerId : undefined} /></label>
      <label style={{ fontSize: 12, color: C.dim }}>Pause (min)<br /><Inp type="number" min="0" max="180" value={v.pause} onChange={set("pause")} aria-label="Pause in Minuten" style={{ width: 90 }} /></label>
      {mitZweitem && <>
        <label style={{ fontSize: 12, color: C.dim }}>2. Abschnitt Beginn<br /><Inp type="time" value={v.z2start} onChange={set("z2start")} aria-label="2. Abschnitt Beginn" style={{ width: 136 }} {...z2Feld(v.z2start)} /></label>
        <label style={{ fontSize: 12, color: C.dim }}>2. Abschnitt Ende<br /><Inp type="time" value={v.z2ende} onChange={set("z2ende")} aria-label="2. Abschnitt Ende" style={{ width: 136 }} {...z2Feld(v.z2ende)} /></label>
      </>}
      <label style={{ fontSize: 12, color: C.dim, flex: 1, minWidth: "min(220px, 100%)" }}>Grund<br /><Inp value={v.grund} onChange={set("grund")} aria-label="Grund" placeholder={grundHilfe} style={{ width: "100%" }}
        aria-invalid={grundFehler ? "true" : undefined} aria-describedby={grundFehler ? `${hinweisId} ${fehlerId}` : hinweisId} />
        <span id={hinweisId} style={{ display: "block", marginTop: 4 }}>Grund mit mindestens 10 Zeichen.</span></label>
      <div style={{ display: "flex", gap: 8, paddingTop: 18 }}>
        <Btn size="sm" kind="primary" disabled={sendet} onClick={senden}>{knopf}</Btn>
        {onAbbrechen && <Btn size="sm" onClick={onAbbrechen}>Abbrechen</Btn>}
      </div>
      {fehler && <div id={fehlerId} role="alert" style={{ flexBasis: "100%", fontSize: 13, color: C.danger }}>{fehler}</div>}
    </div>);
}

/* „Ende fehlt“ nur, solange es fehlt: Eine genehmigte oder eingetragene Korrektur setzt die geltende Zeit, der Stempel bleibt. */
const ohneEnde = (datum, e, ist) => endeFehlt(datum, e) && !(ist && ist.bestaetigt === true && ist.korrigiert === true && !!ist.ende);

/**
 * Die eigenen Stempel der letzten 14 Tage mit „Korrektur beantragen“ (WP-14). Das Original bleibt;
 * der Antrag nennt Beginn, Ende, Pause und Grund, die Leitung entscheidet. Offene Anträge lassen
 * sich zurückziehen; abgelehnte zeigen die Begründung.
 */
export function KorrekturKarte({ sitz, akt }) {
  const m = sitz.mandant, p = sitz.person;
  const [offen, setOffen] = useState(null);
  if (!p) return null;
  const d0 = heute();
  const tage = Object.entries(m.einstempeln || {})
    .map(([k, e]) => { const [pid, datum] = k.split("|"); return { pid, datum, e }; })
    .filter((z) => String(z.pid) === String(p.id) && z.datum && z.datum <= d0 && z.datum >= addDays(d0, -14) && z.e)
    .sort((a, b) => b.datum.localeCompare(a.datum));
  if (!tage.length) return null;
  return (
    <Card style={{ padding: 20, marginTop: 16 }}>
      <Rubrik>Meine Stempel · Korrektur beantragen</Rubrik>
      <div style={{ fontSize: 12.5, color: C.dim, margin: "6px 0 10px", lineHeight: 1.45 }}>
        Dein Stempel bleibt, wie er ist. Eine Korrektur beantragst du mit Grund; die Leitung genehmigt oder lehnt ab.</div>
      {tage.map(({ datum, e }) => {
        const antraege = Array.isArray(e.antraege) ? e.antraege : [];
        const letzter = antraege[antraege.length - 1];
        const ist = (m.erfassung || {})[`${p.id}|${datum}`];
        const marken = [...(e.markierungen || []), ...(ohneEnde(datum, e, ist) ? ["ENDE_FEHLT"] : [])];
        /* Monatsabschluss (WP-16): im abgeschlossenen Monat kein Antrag — der Server nimmt ihn nicht an. */
        const zu = monatGesperrt(m, datum);
        return (
          <div key={datum} style={{ padding: "8px 0", borderTop: `1px solid ${C.lineSoft}` }}>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              <span style={{ minWidth: 90, ...NUM }}>{fKurz(datum)}</span>
              <span style={{ ...NUM }}>Stempel {e.ende ? `${uhrzeitText(e.start)}–${uhrzeitText(e.ende)}` : `${uhrzeitText(e.start)} bis offen`}</span>
              {ist && ist.bestaetigt && <span style={{ color: C.dim, ...NUM }}>gilt {uhrzeitText(ist.start)}–{uhrzeitText(ist.ende)}{zweiterZeiten(ist)}{ist.pause !== undefined ? ` · Pause ${ist.pause} min` : ""}{istAutomatisch(ist) ? ` · ${AUTOMATISCH_TEXT}` : ""}</span>}
              {marken.map((x) => <Pill key={x} size="sm" tone="warn">{MARKIERUNG_TEXT[x] || x}</Pill>)}
              {letzter && <Pill size="sm" tone={letzter.status === "genehmigt" ? "ok" : letzter.status === "abgelehnt" ? "danger" : "accent"}>
                Antrag {ANTRAG_STATUS_TEXT[letzter.status] || letzter.status}</Pill>}
              {zu && <Pill size="sm" tone="neutral">Monat abgeschlossen — Korrektur nur nach Wiederöffnen durch die Leitung</Pill>}
              {!zu && (!letzter || letzter.status !== "offen") && offen !== datum &&
                <Btn size="sm" onClick={() => setOffen(datum)}>Korrektur beantragen</Btn>}
              {!zu && letzter && letzter.status === "offen" &&
                <Btn size="sm" onClick={() => akt.korrekturEntscheiden(String(p.id), datum, letzter.id, "zurueckgezogen")}>Antrag zurückziehen</Btn>}
            </div>
            {letzter && letzter.status === "offen" && (
              <div style={{ fontSize: 12.5, color: C.dim, marginTop: 4, ...NUM }}>
                Beantragt: {uhrzeitText(letzter.vorschlag.start)}–{uhrzeitText(letzter.vorschlag.ende)}{letzter.vorschlag.pause !== undefined ? ` · Pause ${letzter.vorschlag.pause} min` : ""} — {letzter.grund}</div>)}
            {letzter && letzter.status === "abgelehnt" && letzter.entschieden && (
              <div style={{ fontSize: 12.5, color: C.dim, marginTop: 4 }}>Abgelehnt: {letzter.entschieden.begruendung}</div>)}
            {offen === datum && (
              <ZeitFormular datum={datum} start={e.start || ""} ende={e.ende || ""} pause={ist && ist.pause !== undefined ? ist.pause : ""} knopf="Antrag stellen"
                onAbbrechen={() => setOffen(null)}
                onSenden={async (v) => { const r = await akt.korrekturBeantragen(datum, v.start, v.ende, v.pause, v.grund); if (r === true) setOffen(null); else return r; }} />)}
          </div>);
      })}
    </Card>);
}

export function StempelBefunde({ sitz, ym, akt }) {
  const m = sitz.mandant;
  const name = (pid) => { const x = m.personen.find((q) => String(q.id) === String(pid)); return x ? `${x.vorname} ${x.nachname}` : pid; };
  /* Lange Dienste zur Prüfung (WP-17, W1): Die Stempeluhr bestätigt eine
     Dauer über geplanter Dauer + 2 h nicht selbst. Bis die Leitung oder
     Planung hier bestätigt, zählt im Konto die Planzeit — sichtbar, nicht
     still. Bestätigen steht im Betriebsprotokoll. */
  const pruef = erfassungenZurPruefung(m, ym);
  /* Bestätigen nur Leitung und Planung (staff.edit) — nicht die
     Schichtverantwortung und nie die eigene Zeit (WP-17, Nachprüfung 3). */
  const darfBestaetigen = darf(sitz, "staff.edit");
  /* ZEIT-D: Gründe der Plausibilitätsprüfung für Leitung und Planung, nur wenn der Server die Prüfung meldet. */
  const mitPlaus = zeitPlausibilitaetGemeldet() && darf(sitz, "staff.edit");
  const eigene = sitz.person ? String(sitz.person.id) : null;
  const zeilen = Object.entries(m.einstempeln || {})
    .map(([k, e]) => { const [pid, datum] = k.split("|"); return { pid, datum, e }; })
    .filter((z) => z.datum && z.datum.startsWith(ym) && z.e)
    .sort((a, b) => (b.datum.localeCompare(a.datum)) || String(name(a.pid)).localeCompare(String(name(b.pid))));
  const Befund = ({ e, phase }) => {
    const g = geoAnzeige(e, phase);
    if (!g) return <span style={{ color: C.dimmer }}>–</span>;
    const titel = [g.text, g.grundText, g.warnung ? "Genauigkeit schlechter als 100 m" : ""].filter(Boolean).join(" — ");
    return (<span title={titel} style={{ ...NUM }}>
      <b style={{ color: g.ton === "ok" ? C.ok : g.ton === "warn" ? C.warn : C.dim }}>{GEO_SYMBOL_ICON[g.symbol]
        ? <Icon n={GEO_SYMBOL_ICON[g.symbol]} size={14} style={{ verticalAlign: "-2px" }} /> : g.symbol}</b>
      {g.entfernung ? ` ${g.entfernung}` : ""}
      {g.genauigkeit !== null ? <span style={{ color: g.warnung ? C.warn : C.dimmer }}>{` ±${g.genauigkeit} m`}</span> : null}
    </span>);
  };
  return (
    <Card>
      <CardHead right={<Lab><span style={{ display: "inline-flex", alignItems: "center", gap: 4, whiteSpace: "nowrap" }}><Icon n="haken" size={13} style={{ verticalAlign: "-2px" }} /> bestätigt</span> · ! abweichend · ? nicht bewertbar · ○ Prüfung aus</Lab>}>Stempelbefunde</CardHead>
      <div style={{ padding: "10px 18px", borderBottom: `1px solid ${C.lineSoft}`, fontSize: 12.5, color: C.dim, lineHeight: 1.45 }}>
        {GEO_SPOOFING_TEXT}</div>
      {pruef.length > 0 && (
        <div style={{ padding: "14px 18px", borderBottom: `1px solid ${C.lineSoft}` }}>
          <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 6 }}>
            {pruef.length === 1 ? "1 Ist-Zeit zur Prüfung" : `${pruef.length} Ist-Zeiten zur Prüfung`}</div>
          <div style={{ fontSize: 12.5, color: C.dim, marginBottom: 10, lineHeight: 1.45 }}>
            Länger als geplant + 2 Stunden gestempelt: bis zur Bestätigung zählt im Stundenkonto die Planzeit. Ohne geplanten
            Dienst gestempelt (ungeplant): bis zur Bestätigung zählt der Dienst nicht — danach mit der gestempelten Dauer.
            Offline gestempelt und spät eingegangen oder mit abweichender Geräteuhr: bis zur Bestätigung zählt die Planzeit.
            Der Export (Zuschläge) und die Lohnausgabe fragen vor dem Download noch einmal nach.</div>
          {pruef.map(({ personId, datum, erfassung }) => (
            <div key={`${personId}|${datum}`} style={{ display: "flex", gap: 12, alignItems: "center", padding: "5px 0", flexWrap: "wrap" }}>
              <span style={{ flex: 1, minWidth: 180, ...NUM }}>{name(personId)} · {fKurz(datum)} · {uhrzeitText(erfassung.start)}–{uhrzeitText(erfassung.ende)}{erfassung.zweiterAbschnitt ? ` · ${uhrzeitText(erfassung.zweiterAbschnitt.start)}–${uhrzeitText(erfassung.zweiterAbschnitt.ende)}` : ""}</span>
              <Pill size="sm" tone="warn">{String(erfassung.grund || "").startsWith("DAUER_NULL") ? MARKIERUNG_TEXT.DAUER_NULL
                : String(erfassung.grund || "").startsWith("ZEITUMSTELLUNG") ? MARKIERUNG_TEXT.ZEITUMSTELLUNG
                : String(erfassung.grund || "").startsWith("PAUSE_ZU_LANG") ? MARKIERUNG_TEXT.PAUSE_ZU_LANG
                : String(erfassung.grund || "").startsWith("OFFLINE_PRUEFEN") ? MARKIERUNG_TEXT.OFFLINE_PRUEFEN
                : String(erfassung.grund || "").startsWith("GETEILT_PRUEFEN") ? MARKIERUNG_TEXT.GETEILT_PRUEFEN
                : istUngeplant(erfassung) ? MARKIERUNG_TEXT.UNGEPLANT_PRUEFUNG : MARKIERUNG_TEXT.LANGER_DIENST}</Pill>
              {istUngeplant(erfassung) && abwesenheitAm(m, personId, datum) && (
                <Pill size="sm" tone="danger">Abwesenheit an diesem Tag — {UNGEPLANT_ABWESEND_TEXT}, auch nach der Bestätigung</Pill>)}
              {/* Dauer 0 (Nachprüfung B1): nicht „wie gestempelt" bestätigen — 06:00–06:00 zählte als 24 Stunden;
                  die Zeiten trägt die Leitung über die Korrektur ein. */}
              {/* WP-14c (F5): die gemessene Dauer (zwischen den eindeutigen Zeitpunkten) neben den Uhrzeiten. */}
              {gemesseneDauerMin((m.einstempeln || {})[`${personId}|${datum}`]) !== null && (
                <span style={{ fontSize: 12.5, color: C.dim, ...NUM }}>gestempelt {dauerMinText(gemesseneDauerMin((m.einstempeln || {})[`${personId}|${datum}`]))}</span>)}
              {darfBestaetigen && akt && String(personId) !== eigene && (nurKorrekturGrund(erfassung.grund)
                ? <span style={{ fontSize: 12.5, color: C.dim }}>Zeiten über „Korrigieren“ eintragen</span>
                : <Btn size="sm" kind="ok" onClick={() => akt.langerDienstBestaetigen(personId, datum)}>Bestätigen</Btn>)}
              {mitPlaus && <PlausHinweise stempel={(m.einstempeln || {})[`${personId}|${datum}`]} />}
            </div>))}
        </div>)}
      {/* Je Betrieb und Monat ein eigener Zustand: Begründung, offene Rückfrage und Differenz wandern nie in einen anderen Monat. */}
      <Monatsabschluss key={`abschluss-${m.id}|${ym}`} sitz={sitz} ym={ym} akt={akt} />
      <MonatsKorrektur key={`korrektur-${m.id}|${ym}`} sitz={sitz} ym={ym} akt={akt} />
      <MonatsKlaerung key={`klaerung-${m.id}|${ym}`} sitz={sitz} ym={ym} akt={akt} />
      {akt && darf(sitz, "staff.edit") && <SelbstauskunftFreigabe m={m} ichId={sitz.person && sitz.person.id}
        sitz={sitz} onDatenrettung={akt.datenrettungBeauftragen} onErgebnis={akt.uebernehmeSelbstauskunft} melde={akt.melde} />}
      <KorrekturAntraege sitz={sitz} akt={akt} />
      <RuheHinweise sitz={sitz} ym={ym} />
      <KorrekturOffene sitz={sitz} ym={ym} akt={akt} />
      <ZweiterAbschnittOffen sitz={sitz} akt={akt} />
      {zeilen.length === 0 ? <div style={{ padding: 22, color: C.dim }}>In diesem Monat wurde nicht gestempelt.</div> : (
        <Scrollbereich label="Stempelbefunde des Monats">
        {/* 390 px: gestapelt (raster-stapel, Zellen mit data-label) statt eine achtspaltige Tabelle quer zu schieben. */}
        <table className="raster raster-stapel" style={{ fontSize: 13 }}>
          <thead><tr style={{ textAlign: "left" }}>{["Person", "Tag", "Start", "Befund Start", "Ende", "Befund Ende", "Standort", "Kennzeichen"]
            .map((h) => <th key={h} scope="col"><Lab>{h}</Lab></th>)}</tr></thead>
          <tbody>{zeilen.map(({ pid, datum, e }) => {
            const ref = (e.geoStart && e.geoStart.referenz) || (e.geoEnde && e.geoEnde.referenz);
            return (<tr key={`${pid}|${datum}`} className="row">
              <td>{name(pid)}</td>
              <td data-label="Tag" style={NUM}>{fKurz(datum)}</td>
              <td data-label="Start" style={NUM}>{uhrzeitText(e.start)}</td>
              <td data-label="Befund Start"><Befund e={e} phase="Start" /></td>
              <td data-label="Ende" style={NUM}>{uhrzeitText(e.ende)}</td>
              <td data-label="Befund Ende"><Befund e={e} phase="Ende" /></td>
              <td data-label="Standort">{ref && ref.name ? ref.name : "–"}</td>
              <td data-label="Kennzeichen">{[...(e.markierungen || []), ...(ohneEnde(datum, e, (m.erfassung || {})[`${pid}|${datum}`]) ? ["ENDE_FEHLT"] : [])].map((x) => (
                <Pill key={x} size="sm" tone="warn">{MARKIERUNG_TEXT[x] || x}</Pill>))}
                {istAutomatisch((m.erfassung || {})[`${pid}|${datum}`]) && <Pill size="sm" tone="neutral">{AUTOMATISCH_TEXT}</Pill>}
                {mitPlaus && <PlausHinweise stempel={e} />}
                {/* Korrekturereignisse (WP-06): das Original steht links, die
                    gültige Ist-Zeit nach der letzten Korrektur hier. */}
                {Array.isArray(e.korrekturen) && e.korrekturen.length > 0 && (() => {
                  const z = e.korrekturen[e.korrekturen.length - 1];
                  return (<span title={e.korrekturen.map((x) => `${x.wann ? new Date(x.wann).toLocaleString("de-DE", { timeZone: "Europe/Berlin" }) : ""} · ${werName(m, x.wer) || "–"}: ${x.vorher ? `${uhrzeitText(x.vorher.start)}–${uhrzeitText(x.vorher.ende)}${zweiterZeiten(x.vorher)}` : "ohne Ist-Zeit"} → ${uhrzeitText(x.nachher.start)}–${uhrzeitText(x.nachher.ende)}${zweiterZeiten(x.nachher)} (${x.grund})${Array.isArray(x.hinweise) && x.hinweise.length ? ` · Hinweise: ${x.hinweise.map((h) => h.text).join(" ")}` : ""}`).join("\n")}><Pill size="sm" tone="accent">
                    {`korrigiert${e.korrekturen.length > 1 ? ` (${e.korrekturen.length}×)` : ""}: ${uhrzeitText(z.nachher.start)}–${uhrzeitText(z.nachher.ende)}${zweiterZeiten(z.nachher)}`}</Pill></span>);
                })()}</td>
            </tr>);
          })}</tbody>
        </table>
        </Scrollbereich>)}
    </Card>);
}

/* ============================== PERSONALIMPORT ========================== */
