/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useRef } from "react";
import { darf } from "../lib/berechtigung.js";
import { OHNE_ZWEITE_FREIGABE_TEXT, KONTO_VERALTET_TEXT, freezeGeloescht, lohnexportRueckfrage, VORMONAT_KATEGORIEN, freezeZeilen, pauseAnwesenheitFaelle, ungepruefteIstZeiten } from "../lib/fachlogik.js";
import { abschlussLuecken, abschlussLueckeText, ohneEintrittPrueffaelle, ohneEintrittFallText, OHNE_EINTRITT_TEXT } from "../../server/lib/isteinfrieren.mjs";
import { heute, zeitpunktText, fKurz } from "../lib/datum.js";
import { C } from "../farben.js";
import { monatText, SELBSTFREIGABE_HINWEIS, SELBSTFREIGABE_VERMERK, selbstfreigabenLetzterAbschluss, KLAERUNG_ERGEBNISSE } from "../../server/lib/monatsabschluss.mjs";
import { NUM } from "../ui/thema.js";
import { Btn, Sel, Inp } from "../ui/bausteine.jsx";
import { lohnSchalter, hatLohnfreigabeEinzelrecht } from "../lib/lohn-schalter.js";
import { berichtigungenNachAbschluss, nachAbschlussHinweis } from "../../server/lib/modul-berichtigung.mjs";
import { werName } from "../lib/wer-name.js";
import { VeralteteFolgemonate } from "../komponenten/veraltete-folgemonate.jsx";

/**
 * Stand des Monats in den Stempelbefunden — nur für Leitung und Planung (staff.edit). Abgeschlossen:
 * Wann, Wer, Verlauf mit Grund, nach dem Abschluss abgewiesene Stempel; „Wiederöffnen“ nur mit
 * org.edit (Leitung), mit Grund. Offen und vergangen: „Monat abschließen“. Laufender Monat: Hinweis.
 */
/* Rückfrage-Kasten (Vormonate, Ausnahmeweg ohne zweite Freigabe): eine Stelle für Rand und Rundung. */
const RUECKFRAGE_KASTEN = { marginTop: 8, padding: "10px 12px", border: `1px solid ${C.warn}`, borderRadius: "var(--v4-r-klein)" };

/** Wie ein Ereignis im Verlauf des Monats heißt. Früher stand jede Art außer Wiederöffnen und Lohnexport als „abgeschlossen“ da (auch Korrektur, Freigabe, Klärung). */
const VERLAUF_TEXT = Object.freeze({ abschluss: "abgeschlossen", wiederoeffnung: "wiedergeöffnet", lohnexport: "Lohnexport bestätigt",
  "lohnexport-freigabe": "Lohnexport freigegeben", "korrektur-beginn": "Korrektur begonnen", "korrektur-freigabe": "Korrektur freigegeben",
  "korrektur-verwerfen": "Korrektur verworfen", "konto-veraltet": "Konto als veraltet vermerkt", "konto-neu-gerechnet": "Konto neu gerechnet" });
/** @param {any} x ein Ereignis aus `monatsabschluss[monat].verlauf` */
export function verlaufArtText(x) {
  if (x && x.art === "klaerung") {
    return x.schritt === "geschlossen" ? `Klärung geschlossen${KLAERUNG_ERGEBNISSE[x.ergebnis] ? `: ${KLAERUNG_ERGEBNISSE[x.ergebnis]}` : ""}`
      : x.schritt === "vermerk" ? "Vermerk zur Klärung" : "Klärung eröffnet";
  }
  return (x && Object.prototype.hasOwnProperty.call(VERLAUF_TEXT, x.art) && VERLAUF_TEXT[x.art]) || "abgeschlossen";
}

export function Monatsabschluss({ sitz, ym, akt }) {
  const m = sitz.mandant;
  const [grund, setGrund] = useState("");
  const [oeffnen, setOeffnen] = useState(false);
  /* Überstimmung offener/geänderter Vormonate beim Lohnexport (WP-16, Nachtrag vierter Review A-2): Kategorie und Begründung. */
  const [trotz, setTrotz] = useState(null);
  const [sendet, setSendet] = useState(false);
  const sperre = useRef(false);
  const ausfuehren = async (fn) => {
    if (sperre.current) return false;
    sperre.current = true; setSendet(true);
    try { return await fn(); }
    finally { sperre.current = false; setSendet(false); }
  };
  if (!darf(sitz, "staff.edit") || !ym) return null;
  const e = m.monatsabschluss && m.monatsabschluss[ym] && typeof m.monatsabschluss[ym] === "object" ? m.monatsabschluss[ym] : null;
  const zu = !!e && e.abgeschlossen === true;
  const exportiert = zu && !!e.lohnexport && typeof e.lohnexport === "object";
  const luecken = zu && !freezeGeloescht(m, ym) ? abschlussLuecken(m, ym) : [];
  /* Auflage A (Datenreview PR #130): Stempel von Personen ohne Eintrittsdatum — Prüffall, offen wie abgeschlossen. */
  const ohneEintritt = ohneEintrittPrueffaelle(m, ym);
  /* WP-14c-Nachbesserung: bestätigte Ist-Zeiten mit Pause ≥ Anwesenheit (0 h) — Prüffall, offen wie abgeschlossen; nur
     Kennzeichnung (ob sie den Abschluss sperren, ist offen: ENTSCHEIDUNGSLISTE P2-6 b, P2-12 Schritt 3). */
  const pauseFaelle = pauseAnwesenheitFaelle(m, ym);
  /* Entscheidung 14.12.2026 Nr. 6: Abschluss und Lohnexport übernehmen auch ungeprüfte Ist-Zeiten — sichtbar, nicht still. */
  const ungeprueft = ungepruefteIstZeiten(m, ym);
  const rueckfrage = zu && !exportiert ? lohnexportRueckfrage(m, ym) : null;
  const bestaetigen = () => { if (rueckfrage && rueckfrage.vormonate) setTrotz({ kategorie: "", grund: "" }); else ausfuehren(() => akt.lohnexportBestaetigen(ym)); };
  const laufend = ym >= heute().slice(0, 7);
  const name = (pid) => { const x = m.personen.find((q) => String(q.id) === String(pid)); return x ? `${x.vorname} ${x.nachname}` : pid; };
  const verlauf = e && Array.isArray(e.verlauf) ? e.verlauf : [];
  const abgewiesen = e && Array.isArray(e.abgewiesen) ? e.abgewiesen : [];
  /* Review M3: weitere über der Obergrenze je Person nur gezählt. */
  const gezaehlt = e && e.abgewiesenGezaehlt && typeof e.abgewiesenGezaehlt === "object"
    ? Object.entries(e.abgewiesenGezaehlt).filter(([, n]) => Number(n) > 0) : [];
  /* W67 (Opus-Review R9): Stempelkorrekturen ohne zweite Person — die Zahl sieht hier auch die zweite Person (Lohnexport). */
  const selbst = zu ? selbstfreigabenLetzterAbschluss(e) : 0;
  /* W81 F9 (CENTRIC_BERICHTIGUNG_NACHTRAG): Berichtigungen nach Art. 16 nach dem Abschluss — nur Nachtrag, keine Neuberechnung. */
  const nachBerichtigt = zu ? berichtigungenNachAbschluss(m, ym) : 0;
  const anzahlAbgewiesen = abgewiesen.reduce((a, x) => a + (Number(x.anzahl) || 1), 0) + gezaehlt.reduce((a, [, n]) => a + Number(n), 0);
  return (
    <div style={{ padding: "14px 18px", borderBottom: `1px solid ${C.lineSoft}` }}>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <b style={{ fontSize: 13.5 }}>{zu ? `${monatText(ym)} abgeschlossen` : laufend ? `${monatText(ym)} läuft` : `${monatText(ym)} ist offen`}</b>
        {zu && <span style={{ fontSize: 12.5, color: C.dim, ...NUM }}>am {zeitpunktText(e.am)}{werName(m, e.wer) ? ` von ${werName(m, e.wer)}` : ""}</span>}
        {!zu && !laufend && akt && <Btn size="sm" kind="primary" disabled={sendet} onClick={() => ausfuehren(() => akt.monatAbschliessen(ym))}>Monat abschließen</Btn>}
        {zu && akt && darf(sitz, "org.edit") && !oeffnen && !exportiert && <Btn size="sm" onClick={() => { setOeffnen(true); setGrund(""); }}>Wiederöffnen</Btn>}
        {/* Lohnexport bestätigen (Betreiberentscheidung 2026-11-03): danach kein einfaches Wiederöffnen mehr. */}
        {zu && akt && akt.lohnexportBestaetigen && darf(sitz, "org.edit") && !exportiert && !oeffnen && !trotz
          && <Btn size="sm" disabled={sendet} onClick={bestaetigen}>Lohnexport bestätigen</Btn>}
        {/* W9-Lohn 5: zweite Freigabe beim ersten Lohnexport (nur mit Schalter; prüfen tut der Server). */}
        {zu && akt && akt.lohnexportFreigeben && lohnSchalter("zweiteFreigabe") && (darf(sitz, "org.edit") || hatLohnfreigabeEinzelrecht(sitz)) && !exportiert && !oeffnen && !trotz
          && !(e.exportFreigabe && e.exportFreigabe.abdruck === e.abdruck)
          && <Btn size="sm" disabled={sendet} onClick={() => ausfuehren(() => akt.lohnexportFreigeben(ym))}>Lohnexport freigeben</Btn>}
        {/* Nr. 8 (04.12.2026): beim ersten Export kein Ausnahmeweg „ohne zweite Freigabe“ — nur bei gesetzlicher Berichtigung. */}
        {zu && !exportiert && e.exportFreigabe && e.exportFreigabe.abdruck === e.abdruck
          && <span style={{ fontSize: 12.5, color: C.dim, ...NUM }}>freigegeben am {zeitpunktText(e.exportFreigabe.am)}{werName(m, e.exportFreigabe.wer) ? ` von ${werName(m, e.exportFreigabe.wer)}` : ""} — bestätigen muss eine andere Person</span>}
        {exportiert && <span style={{ fontSize: 12.5, color: C.dim, ...NUM }}>Lohnexport bestätigt am {zeitpunktText(e.lohnexport.am)}{werName(m, e.lohnexport.wer) ? ` von ${werName(m, e.lohnexport.wer)}` : ""}</span>}
        {exportiert && e.lohnexport.ohneZweiteFreigabe === true && <span data-vermerk="ohne-zweite-freigabe" style={{ fontSize: 12.5, color: C.warn }}>{OHNE_ZWEITE_FREIGABE_TEXT}</span>}
        {/* W9-Lohn 7: vom Server gesetzt (nur mit Schalter) — die eigene Korrekturrevision rechnet das Konto neu. */}
        {e && Array.isArray(e.kontoVeraltet) && e.kontoVeraltet.length > 0 && <span data-vermerk="konto-veraltet" style={{ fontSize: 12.5, color: C.warn }}>
          {KONTO_VERALTET_TEXT}: {e.kontoVeraltet.map((x) => `${monatText(x.durch)} korrigiert${x.revision != null && typeof x.revision !== "boolean" && String(x.revision).trim() !== "" && Number.isFinite(Number(x.revision)) ? ` (Revision ${x.revision})` : ""}`).join(", ")} — bitte Korrektur dieses Monats beginnen</span>}
      </div>
      <VeralteteFolgemonate m={m} />
      {e && e.regel && typeof e.regel === "object" && typeof e.regel.zweiteFreigabe === "boolean" && (
        <div data-abschluss-regel="" style={{ fontSize: 12.5, color: C.dim, marginTop: 4, ...NUM }}>
          Vier-Augen-Prinzip bei Beginn: {e.regel.zweiteFreigabe ? "Aktiviert" : "Deaktiviert"}
          {Number.isInteger(e.regel.version) ? ` · Regelversion ${e.regel.version}` : ""}
          {typeof e.regel.am === "string" && e.regel.am ? ` · festgeschrieben am ${zeitpunktText(e.regel.am)}` : ""}
        </div>)}
      {exportiert && <div style={{ fontSize: 12.5, color: C.warn, marginTop: 4 }}>
        Der Lohnexport ist bestätigt — der Abschluss lässt sich nicht mehr einfach wiederöffnen; eine Änderung braucht den Korrekturprozess.</div>}
      {selbst > 0 && <div data-vermerk="selbstfreigaben" style={{ fontSize: 12.5, color: C.warn, marginTop: 4 }}>{SELBSTFREIGABE_HINWEIS(selbst)}</div>}
      {nachBerichtigt > 0 && <div data-vermerk="berichtigung-nach-abschluss" style={{ fontSize: 12.5, color: C.warn, marginTop: 4 }}>{nachAbschlussHinweis(nachBerichtigt)}</div>}
      {luecken.length > 0 && <div style={{ fontSize: 12.5, color: C.warn, marginTop: 4 }}>
        {luecken.length === 1 ? "1 Person" : `${luecken.length} Personen`} ohne eingefrorenes Ist ({luecken.map((p) => `${p.vorname} ${p.nachname}`).join(", ")}): {abschlussLueckeText(m, ym)}</div>}
      {ohneEintritt.length > 0 && <div style={{ fontSize: 12.5, color: C.warn, marginTop: 4 }}>
        Prüffall: {OHNE_EINTRITT_TEXT} ({ohneEintritt.map(ohneEintrittFallText).join("; ")}). Die Stempel sind gespeichert; {zu
          /* Review d6c92e0, Befund 3: Im abgeschlossenen Monat ist das Ist eingefroren — ein später gesetztes
             Eintrittsdatum ändert dessen Stunden nicht von selbst. */
          ? (exportiert
            ? "der Monat ist abgeschlossen und der Lohnexport bestätigt — ein später gesetztes Eintrittsdatum ändert die eingefrorenen Stunden nicht; nachtragen nur über den Korrekturprozess."
            : "der Monat ist abgeschlossen — ein später gesetztes Eintrittsdatum ändert die eingefrorenen Stunden nicht; nachtragen nur über Wiederöffnen und erneuten Abschluss.")
          : "nach dem Setzen des Eintrittsdatums rechnen die Stunden mit."}</div>}
      {pauseFaelle && <div data-befund="pause-anwesenheit" style={{ fontSize: 12.5, color: C.warn, marginTop: 4 }}>
        Prüffall: {pauseFaelle.text} Betroffen: {pauseFaelle.faelle.map((f) => `${fKurz(f.datum)} ${name(f.personId)}`).join("; ")}.{zu
          ? (exportiert ? " Der Monat ist abgeschlossen und der Lohnexport bestätigt — berichtigen nur über den Korrekturprozess."
            : " Der Monat ist abgeschlossen — berichtigen nur über Wiederöffnen und erneuten Abschluss.")
          : ""}</div>}
      {ungeprueft && <div data-befund="ist-ungeprueft" style={{ fontSize: 12.5, color: C.warn, marginTop: 4 }}>
        {ungeprueft.text} Abschluss und Lohnexport übernehmen sie unverändert; geprüft sind sie dadurch nicht.
        Die Tage je Person stehen im Blatt zum Gegenlesen (Lohnausgabe).</div>}
      {trotz && zu && !exportiert && (
        <div style={RUECKFRAGE_KASTEN}>
          <div style={{ fontSize: 12.5, color: C.warn, whiteSpace: "pre-line", lineHeight: 1.45 }}>{rueckfrage ? rueckfrage.text : ""}</div>
          <div style={{ fontSize: 12.5, color: C.dim, marginTop: 4 }}>Bestätigen nur ausdrücklich: Kategorie wählen und begründen (steht im Verlauf).</div>
          <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 8, flexWrap: "wrap" }}>
            <Sel value={trotz.kategorie} aria-label="Kategorie der Begründung" onChange={(x) => setTrotz({ ...trotz, kategorie: x.target.value })}>
              <option value="">— Kategorie wählen —</option>
              {VORMONAT_KATEGORIEN.map((k) => <option key={k.id} value={k.id}>{k.text}</option>)}</Sel>
            <Inp value={trotz.grund} maxLength={500} onChange={(x) => setTrotz({ ...trotz, grund: x.target.value })} aria-label="Begründung für den Lohnexport trotz Vormonat"
              placeholder="Begründung (10–500 Zeichen)" style={{ flex: 1, minWidth: "min(240px, 100%)" }} />
            <Btn size="sm" kind="danger" disabled={sendet || !trotz.kategorie || trotz.grund.trim().length < 10 || trotz.grund.trim().length > 500}
              onClick={async () => { if (await ausfuehren(() => akt.lohnexportBestaetigen(ym, { kategorie: trotz.kategorie, grund: trotz.grund.trim() }))) setTrotz(null); }}>Trotz Vormonat bestätigen</Btn>
            <Btn size="sm" onClick={() => setTrotz(null)}>Abbrechen</Btn>
          </div>
        </div>)}
      {/* Freeze-Hinweise (WP-16, Nachtrag dritter Review H-1/M-1/N-d): Format, offene Vormonate, Rechenstand, entfernte Personen. */}
      {zu && freezeZeilen(m, ym).filter(Boolean).map((t, i) => <div key={i} style={{ fontSize: 12.5, color: /^ACHTUNG/.test(t) ? C.warn : C.dim, marginTop: 4 }}>{t}</div>)}
      <div style={{ fontSize: 12.5, color: C.dim, marginTop: 4, lineHeight: 1.45 }}>
        {zu ? "Ist-Zeiten, Stempel, Korrekturen, Anträge und Selbstauskunft dieses Monats sind gesperrt; Stundenkonto und Lohnausgabe rechnen mit dem Ist zum Abschluss — spätere Änderungen an Plan, Dienstarten oder Abwesenheiten wirken erst, wenn der Monat wieder offen ist. Wieder öffnen kann ihn nur die Leitung, mit Grund."
          : laufend ? "Abschließen lässt sich ein Monat erst nach dem Monatsende."
            : "Mit dem Abschluss werden Ist-Zeiten, Stempel, Korrekturen, Anträge und Selbstauskunft dieses Monats gesperrt."}</div>
      {oeffnen && zu && (
        <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 8, flexWrap: "wrap" }}>
          <Inp value={grund} onChange={(x) => setGrund(x.target.value)} aria-label="Grund für das Wiederöffnen" placeholder="Grund (mindestens 10 Zeichen)" style={{ flex: 1, minWidth: "min(240px, 100%)" }} />
          <Btn size="sm" kind="danger" disabled={sendet || grund.trim().length < 10}
            onClick={async () => { if (await ausfuehren(() => akt.monatWiederoeffnen(ym, grund))) setOeffnen(false); }}>Monat wiederöffnen</Btn>
          <Btn size="sm" onClick={() => setOeffnen(false)}>Abbrechen</Btn>
        </div>)}
      {anzahlAbgewiesen > 0 && (
        <div style={{ marginTop: 8 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: C.warn }}>
            {anzahlAbgewiesen === 1 ? "1 Stempel nach dem Abschluss abgewiesen" : `${anzahlAbgewiesen} Stempel nach dem Abschluss abgewiesen`}</div>
          <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.45 }}>
            {exportiert
              ? "Nicht gespeichert, nicht verloren: auf dem Gerät der Person sichtbar. Der Lohnexport ist bestätigt — ein Nachtrag geht nur noch über den Korrekturprozess, nicht durch erneutes Senden."
              : "Nicht gespeichert, nicht verloren: auf dem Gerät der Person sichtbar. Ist der Monat wieder offen, lässt er sich dort erneut senden."}</div>
          {abgewiesen.map((x, i) => (
            <div key={`${x.ereignis || i}`} style={{ fontSize: 12.5, ...NUM }}>
              {name(x.personId)} · {fKurz(x.datum)} · {x.art === "start" ? "Beginn" : "Ende"} {x.zeit || ""}{x.abschnitt === 2 ? " · zweiter Abschnitt" : ""}{x.offline ? " · offline erfasst" : ""}{x.alt ? ", erst nach über 48 Stunden gesendet" : ""}{Number(x.anzahl) > 1 ? ` · ${x.anzahl}-mal` : ""}</div>))}
          {gezaehlt.map(([pid, n]) => (
            <div key={`gezaehlt-${pid}`} style={{ fontSize: 12.5, color: C.dim, ...NUM }}>
              {name(pid)} · {n} weitere nur gezählt (über der Obergrenze je Person)</div>))}
        </div>)}
      {verlauf.length > 0 && (
        <div style={{ marginTop: 8 }}>
          {verlauf.map((x) => x.art === "loeschung" ? (
            <div key={x.id} style={{ fontSize: 12.5, color: C.dim, ...NUM }}>Ortsangaben nach Aufbewahrungsfrist gelöscht ({String(x.am || "").slice(8, 10)}.{String(x.am || "").slice(5, 7)}.{String(x.am || "").slice(0, 4)})</div>) : (
            <div key={x.id} style={{ fontSize: 12.5, color: C.dim, ...NUM }}>
              {verlaufArtText(x)} {zeitpunktText(x.am)}{werName(m, x.wer) ? ` · ${werName(m, x.wer)}` : ""}{x.grund ? ` — ${x.grund}` : x.ohneZweiteFreigabe && typeof x.ohneZweiteFreigabe.grund === "string" && x.ohneZweiteFreigabe.grund ? ` — ohne zweite Freigabe (gesetzlich): ${x.ohneZweiteFreigabe.grund}` : ""}{x.art === "abschluss" && Number(x.selbstfreigaben) > 0 ? SELBSTFREIGABE_VERMERK(Number(x.selbstfreigaben)) : ""}{x.art === "wiederoeffnung" && Number(x.istNeu) > 0 ? ` · Ist an ${x.istNeu} Personentagen seit dem Abschluss geändert (Plan, Dienstart oder Abwesenheit)` : ""}</div>))}
        </div>)}
    </div>);
}
