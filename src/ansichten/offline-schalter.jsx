/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { darf } from "../lib/berechtigung.js";
import { useState } from "react";
import { Card, CardHead, Pill, Btn, Inp, Sel, Field, Feldfehler } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { fDatum } from "../lib/datum.js";
import { betriebstag } from "../../server/lib/betriebszeit.mjs";
import { kontoJahresAnfang } from "../../server/lib/engine/plan.mjs";
import { ERSTES_UEBERTRAG_JAHR, uebertragRegeln, regelFuer, regelAnwenden, regelFehler, regelText } from "../../server/lib/stundenkonto-uebertrag.mjs";
import { sgn } from "../lib/format.js";

/** Tag eines Zeitpunkts in Berliner Zeit (nicht UTC). */
const berlinTag = (iso) => { const d = new Date(String(iso)); return Number.isNaN(d.getTime()) ? String(iso).slice(0, 10) : betriebstag(d); };

/* ==========================================================================
   STANDORTE

   Ein Standort war einmal eine Preisposition: Die Grundgebühr fiel je
   Standort an, wer einen anlegte, änderte den Vertrag — und musste dafür,
   je nach Rolle, entweder selbst bestätigen oder einen Antrag stellen,
   den die Leitung entschied.

   Das galt für einen mobilen Pflegedienst mit vielen kleinen Einsatzorten
   genauso wie für eine Zentrale mit einer großen Filiale — und traf damit
   den falschen Betrieb. Ein Standort kostet jetzt nichts, solange er zum
   Kontingent der gebuchten Stufe gehört; die größten zählen automatisch
   dazu. Anlegen ist deshalb keine Vertragsänderung mehr, sondern eine
   Frage der Struktur — offen für jeden, der die Seite erreicht.

   Was einen Zuschlag auslösen kann, ist nicht das Anlegen, sondern das
   Wachsen: ein Standort jenseits des Kontingents, der über die Schwelle
   in `standorte.js` hinauswächst. Das zeigt diese Seite an, ohne
   irgendetwas zu blockieren — es gibt nichts mehr zu bestätigen.
   ========================================================================== */
/**
 * Standortprüfung beim Stempeln ein- und ausschalten (Geo-Spezifikation E7).
 * Vorgabe: aus. Einschalten nur mit der ausdrücklichen Bestätigung; die
 * Arbeitszeit wird in jedem Fall erfasst.
 */
/**
 * Offline-Stempeln vertrauen (WP-07, Review-Auflage A1). Vorgabe: aus — eine
 * offline erfasste Zeit, die 15 Minuten oder später ankommt, steht zur
 * Prüfung. Schalten nur mit org.edit; wann und von wem, setzt der Server.
 */
export function OfflineSchalter({ sitz, akt }) {
  /* ANW-T01-1: Der Kontobeginn hängt hier an, weil die Schalterseite in App.jsx gepinnt ist (v4-3b-querschnitt). */
  return (<>
    <OfflineSchalterKarte sitz={sitz} akt={akt} />
    <KontobeginnKarte sitz={sitz} akt={akt} />
    <JahreswechselKarte sitz={sitz} akt={akt} />
  </>);
}

function OfflineSchalterKarte({ sitz, akt }) {
  const e = sitz.mandant.einstellungen || {};
  const an = e.offlineStempelVertrauen === true;
  const darfSchalten = darf(sitz, "org.edit");
  const durch = e.offlineStempelVertrauenVon
    ? (sitz.mandant.personen.find((x) => String(x.id) === String(e.offlineStempelVertrauenVon)) || {}) : null;
  return (
    <Card style={{ marginBottom: 20 }}>
      <CardHead right={<Pill tone={an ? "warn" : "ok"}>{an ? "gelockert" : "streng"}</Pill>}>
        Stempeln ohne Netz</CardHead>
      <div style={{ padding: 22, fontSize: 13.5, color: C.dim, lineHeight: 1.55, maxWidth: 760 }}>
        Ohne Netz gestempelt zählt die Uhrzeit des Geräts. Sie lässt sich mit Flugmodus und verstellter Uhr fälschen.
        Deshalb steht eine Ist-Zeit zur Prüfung, wenn ein offline erfasster Beginn oder ein offline erfasstes Ende
        15 Minuten oder später beim Server ankommt — bis die Leitung sie in den Stempelbefunden bestätigt.
        {" "}Gelockert gilt sie dann als bestätigt; eine abweichende Geräteuhr und Stempel über 48 Stunden bleiben zur Prüfung.
        {e.offlineStempelVertrauenAm && (
          <div style={{ marginTop: 10, ...NUM }}>Zuletzt geändert am {fDatum(String(e.offlineStempelVertrauenAm).slice(0, 10))}
            {durch && (durch.vorname || durch.nachname) ? ` von ${`${durch.vorname || ""} ${durch.nachname || ""}`.trim()}` : ""}.</div>)}
        {darfSchalten && (
          <div style={{ marginTop: 14 }}>
            {an ? <Btn onClick={() => akt.setzeOfflineVertrauen(false)}>Wieder streng prüfen</Btn>
              : <Btn onClick={() => akt.setzeOfflineVertrauen(true)}>Lockern</Btn>}
          </div>)}
      </div>
    </Card>);
}

/**
 * Kontobeginn des Stundenkontos (Anwenderabnahme ANW-T01-1, server/lib/stundenkonto-beginn.mjs): ab diesem Tag zählen
 * Soll und Ist; davor gibt es kein Konto. Ohne Kontobeginn rechnet das Konto ab dem 1. Januar. Setzen nur org.edit; der
 * Server nimmt nur einen Tag nach dem letzten abgeschlossenen Monat an und setzt wann und von wem.
 */
function KontobeginnKarte({ sitz, akt }) {
  const e = sitz.mandant.einstellungen || {};
  const kb = typeof e.kontobeginn === "string" ? e.kontobeginn : "";
  const [wert, setWert] = useState(kb);
  const [fehler, setFehler] = useState(null);
  const darfSetzen = darf(sitz, "org.edit");
  const durch = e.kontobeginnGeaendertVon
    ? (sitz.mandant.personen.find((x) => String(x.id) === String(e.kontobeginnGeaendertVon)) || {}) : null;
  const uebernehmen = () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(wert)) { setFehler("Bitte einen Tag wählen."); return; }
    setFehler(null);
    akt.setzeKontobeginn(wert);
  };
  return (
    <Card style={{ marginBottom: 20 }}>
      <CardHead right={<Pill tone={kb ? "ok" : "warn"}>{kb ? `ab ${fDatum(kb)}` : "nicht festgelegt"}</Pill>}>
        Beginn der Stundenkonten</CardHead>
      <div style={{ padding: 22, fontSize: 13.5, color: C.dim, lineHeight: 1.55, maxWidth: 760 }}>
        Das Stundenkonto vergleicht ab diesem Tag die geleisteten mit den vertraglichen Stunden, und zwar bis heute.
        Für die Zeit davor gibt es kein Konto. Ohne festgelegten Tag rechnet es ab dem 1. Januar, und Wochen vor der
        Einführung erscheinen dann als Minusstunden. Einen Anfangssaldo aus der Zeit davor erfasst diese Seite nicht;
        ein eingetragener zählt einmal, im ersten Jahr des Kontos. Zum Jahreswechsel siehe unten.
        {" "}Abgeschlossene, wiedergeöffnete und exportierte Monate behalten ihr Konto: Der Tag muss nach dem letzten
        dieser Monate liegen, höchstens zehn Jahre zurück und höchstens ein Jahr voraus. Jede Änderung steht im Protokoll.
        {e.kontobeginnGeaendertAm && (
          <div style={{ marginTop: 10, ...NUM }}>Zuletzt geändert am {fDatum(berlinTag(e.kontobeginnGeaendertAm))}
            {durch && (durch.vorname || durch.nachname) ? ` von ${`${durch.vorname || ""} ${durch.nachname || ""}`.trim()}` : ""}.</div>)}
        {darfSetzen && (
          <div style={{ marginTop: 14, display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
            <Field label="Stundenkonten beginnen am">
              <Inp type="date" value={wert} onChange={(ev) => setWert(ev.target.value)} /></Field>
            <Btn onClick={uebernehmen} disabled={!wert || wert === kb}>Übernehmen</Btn>
          </div>)}
        <Feldfehler text={fehler} />
      </div>
    </Card>);
}

/**
 * Jahreswechsel der Stundenkonten (E-KONTO-3 A, server/lib/stundenkonto-uebertrag.mjs): Vorgabe ist der volle Übertrag.
 * Die Leitung kann je Jahr eine Grenze oder einen Neustart wählen — mit Vorschau je Person, bevor die Regel gilt. Der Server
 * nimmt sie nur von org.edit, nur für Jahre ohne Abschluss, und setzt wann und von wem.
 */
function JahreswechselKarte({ sitz, akt }) {
  const m = sitz.mandant;
  const heuteJ = Number(betriebstag(new Date()).slice(0, 4));
  const jahre = [];
  for (let j = Math.max(ERSTES_UEBERTRAG_JAHR, heuteJ); j <= heuteJ + 1; j++) jahre.push(j);
  const [jahr, setJahr] = useState(jahre[0] || ERSTES_UEBERTRAG_JAHR);
  const gespeichert = uebertragRegeln(m);
  const eigen = gespeichert[String(jahr)] || null;
  const [art, setArt] = useState(eigen ? eigen.art : "voll");
  const [plus, setPlus] = useState(eigen && eigen.plus !== null && eigen.plus !== undefined ? String(eigen.plus) : "");
  const [minus, setMinus] = useState(eigen && eigen.minus !== null && eigen.minus !== undefined ? String(eigen.minus) : "");
  const [fehler, setFehler] = useState(null);
  const darfSetzen = darf(sitz, "org.edit");
  const jahrWaehlen = (j) => {
    const e = gespeichert[String(j)] || null;
    setJahr(j); setArt(e ? e.art : "voll"); setFehler(null);
    setPlus(e && e.plus !== null && e.plus !== undefined ? String(e.plus) : "");
    setMinus(e && e.minus !== null && e.minus !== undefined ? String(e.minus) : "");
  };
  if (!jahre.length) return null;
  const zahl = (t) => (String(t).trim() === "" ? null : Number(String(t).replace(",", ".")));
  const wunsch = art === "grenzen" ? { art, plus: zahl(plus), minus: zahl(minus) } : { art };
  const wunschFehler = regelFehler(wunsch);
  const vorschauRegeln = wunschFehler ? gespeichert : { ...gespeichert, [String(jahr)]: wunsch };
  const heute = regelFuer(m, jahr), neu = regelFuer(m, jahr, vorschauRegeln);
  const durch = eigen && eigen.von ? (m.personen.find((x) => String(x.id) === String(eigen.von)) || {}) : null;
  const personen = (m.personen || []).filter((p) => p && !p.anonym && (!p.austritt || String(p.austritt).slice(0, 4) >= String(jahr - 1)));
  const zeilen = personen.map((p) => {
    const ja = kontoJahresAnfang(m, p, jahr);
    if (!ja) return { p, nichtRechenbar: true };
    if (ja.art !== "uebertrag") return { p, start: ja.anfang };
    if (ja.vorjahr === null) return { p, nichtRechenbar: true };
    return { p, vorjahr: ja.vorjahr, jetzt: regelAnwenden(ja.vorjahr, heute), danach: regelAnwenden(ja.vorjahr, neu) };
  });
  const nichtRechenbar = zeilen.filter((z) => z.nichtRechenbar).length;
  const betroffen = zeilen.filter((z) => z.danach && z.danach.nichtUebertragen !== 0);
  const dezOffen = !(m.monatsabschluss && m.monatsabschluss[`${jahr - 1}-12`] && m.monatsabschluss[`${jahr - 1}-12`].abgeschlossen === true);
  const kb = m.einstellungen && typeof m.einstellungen.kontobeginn === "string" ? m.einstellungen.kontobeginn : null;
  const uebernehmen = () => {
    if (wunschFehler) { setFehler(wunschFehler); return; }
    setFehler(null);
    akt.setzeKontoUebertrag(jahr, art === "voll" && !eigen ? null : wunsch);
  };
  const name = (p) => `${p.vorname || ""} ${p.nachname || ""}`.trim() || String(p.id);
  const zelle = { padding: "4px 8px", textAlign: "right", ...NUM };
  return (
    <Card style={{ marginBottom: 20 }}>
      <CardHead right={<Pill tone={heute.art === "voll" ? "ok" : "warn"}>{`${jahr}: ${regelText(heute)}`}</Pill>}>
        Jahreswechsel der Stundenkonten</CardHead>
      <div style={{ padding: 22, fontSize: 13.5, color: C.dim, lineHeight: 1.55, maxWidth: 860 }}>
        Vorgabe ist der volle Übertrag: Der Saldo zum 31. Dezember — Plus- wie Minusstunden — ist der Anfang des neuen Jahres.
        Eine Grenze oder ein Neustart überträgt einen Teil nicht; diese Stunden bleiben im Kontoblatt als „nicht übertragen“
        ausgewiesen, nichts wird still gelöscht. Was mit ihnen geschieht (etwa Auszahlung), regelt der Betrieb.
        {" "}<b>Ob eine Begrenzung oder ein Neustart zulässig ist, muss der Betrieb prüfen; CENTRIC prüft das nicht.</b>
        {" "}Eine Grenze gilt ab dem gewählten Jahr bis zu einer neuen Regel, ein Neustart nur für sein Jahr. Ändern lässt sich
        die Regel nur, solange im Jahr noch kein Monat abgeschlossen ist. Jede Änderung steht im Protokoll.
        {jahr === ERSTES_UEBERTRAG_JAHR && <div data-vermerk="dezember-nichts-nachpflegen" style={{ marginTop: 10, color: C.warn }}>
          Im Dezember {jahr - 1} keinen erwarteten Saldo als Stundenübertrag nachpflegen: Das Konto trägt den Saldo selbst ins
          Jahr {jahr}, ein nachgetragener Wert wirkte doppelt.</div>}
        {!kb && <div style={{ marginTop: 10, color: C.warn }}>Kein Kontobeginn festgelegt: Der Saldo {jahr - 1} zählt ab dem 1. Januar
          {" "}{jahr - 1}, auch Wochen vor der Einführung — und geht so ins neue Jahr. Bitte den Beginn oben prüfen.</div>}
        {dezOffen && <div style={{ marginTop: 10 }}>Der Dezember {jahr - 1} ist nicht abgeschlossen. Ohne abgeschlossenen Dezember
          rechnet das Konto die Vorjahre aus den Plandaten; sind diese nach Ablauf der Aufbewahrungsfrist gelöscht, ist es „nicht
          verfügbar“. Deshalb jeden Dezember abschließen. Ein Neustart ist auch ohne rechenbaren Vorjahressaldo möglich.</div>}
        {nichtRechenbar > 0 && <div style={{ marginTop: 10, color: C.warn }}>Für {nichtRechenbar === 1 ? "1 Person" : `${nichtRechenbar} Personen`} ist
          der Saldo zum 31.12.{jahr - 1} nicht rechenbar — ihr Konto {jahr} ist ohne Neustart „nicht verfügbar“.</div>}
        {eigen && eigen.am && (
          <div style={{ marginTop: 10, ...NUM }}>Regel für {jahr} zuletzt geändert am {fDatum(berlinTag(eigen.am))}
            {durch && (durch.vorname || durch.nachname) ? ` von ${`${durch.vorname || ""} ${durch.nachname || ""}`.trim()}` : ""}.</div>)}
        {darfSetzen && (
          <div style={{ marginTop: 14, display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
            {jahre.length > 1 && <Field label="Jahr"><Sel value={jahr} onChange={(ev) => jahrWaehlen(Number(ev.target.value))}>
              {jahre.map((j) => <option key={j} value={j}>{j}</option>)}</Sel></Field>}
            <Field label={`Anfang ${jahr}`}><Sel value={art} onChange={(ev) => setArt(ev.target.value)}>
              <option value="voll">voller Übertrag</option>
              <option value="grenzen">Übertrag begrenzen</option>
              <option value="neustart">Neustart bei 0 (nur {jahr})</option></Sel></Field>
            {art === "grenzen" && <Field label="höchstens Plusstunden (leer: unbegrenzt)">
              <Inp inputMode="decimal" value={plus} onChange={(ev) => setPlus(ev.target.value)} /></Field>}
            {art === "grenzen" && <Field label="höchstens Minusstunden (leer: unbegrenzt)">
              <Inp inputMode="decimal" value={minus} onChange={(ev) => setMinus(ev.target.value)} /></Field>}
            <Btn onClick={uebernehmen} disabled={!!wunschFehler}>Übernehmen</Btn>
          </div>)}
        <Feldfehler text={fehler || (darfSetzen ? wunschFehler : null)} />
        <div style={{ marginTop: 16 }}>
          <b>Vorschau je Person</b> — Saldo zum 31.12.{jahr - 1}{dezOffen ? " (Dezember offen: gerechnet mit dem Plan bis Monatsende, kann sich noch ändern)" : ""},
          {" "}Anfang {jahr} nach der geltenden und nach der gewählten Regel.
          {" "}{betroffen.length ? `Nach der gewählten Regel nicht übertragen: ${betroffen.length === 1 ? "1 Person" : `${betroffen.length} Personen`}.`
            : "Nach der gewählten Regel wird alles übertragen."}
        </div>
        {/* Die Tabelle rollt quer (Telefon) und längs (viele Personen) und hat nichts Bedienbares: Bereich selbst fokussierbar (WCAG 2.1.1). */}
        <div role="region" aria-label="Vorschau Jahreswechsel je Person" tabIndex={0} style={{ maxHeight: 360, overflow: "auto", marginTop: 8 }}>
          <table data-vorschau="jahreswechsel" style={{ borderCollapse: "collapse", fontSize: 12.5, width: "100%" }}>
            <thead><tr><th style={{ textAlign: "left", padding: "4px 8px" }}>Person</th><th style={zelle}>Saldo 31.12.{jahr - 1}</th>
              <th style={zelle}>Anfang {jahr} (geltend)</th><th style={zelle}>Anfang {jahr} (gewählt)</th><th style={zelle}>nicht übertragen</th></tr></thead>
            <tbody>{zeilen.map((z) => (
              <tr key={z.p.id}><td style={{ padding: "4px 8px" }}>{name(z.p)}</td>
                {z.nichtRechenbar ? <td colSpan={4} style={zelle}>nicht rechenbar (Vorjahr unvollständig oder nicht einsehbar)</td>
                  : z.danach === undefined ? <td colSpan={4} style={zelle}>kein Konto {jahr - 1} — Anfang {sgn(z.start)} h (Startsaldo)</td>
                    : (<>
                      <td style={zelle}>{sgn(z.vorjahr)} h</td><td style={zelle}>{sgn(z.jetzt.anfang)} h</td>
                      <td style={zelle}>{sgn(z.danach.anfang)} h</td>
                      <td style={{ ...zelle, color: z.danach.nichtUebertragen ? C.warn : undefined }}>{z.danach.nichtUebertragen ? `${sgn(z.danach.nichtUebertragen)} h` : "–"}</td></>)}
              </tr>))}</tbody>
          </table>
        </div>
      </div>
    </Card>);
}
