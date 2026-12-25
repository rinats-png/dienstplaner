/* ==========================================================================
   PLAN VERBESSERN (WP-I9 PR-C, Oberfläche für Leitung und Planung): Änderungsliste zu einem bestehenden Plan ansehen, Teilmenge prüfen,
   übernehmen oder ablehnen und eine Übernahme zurücknehmen. EINGEHÄNGT im Monatsplan (src/ansichten/monatsplan.jsx, hinter PLANER_AN, nach dem Planvorschlag;
   Pin 225 → 227 Zeilen vom Betreiber genehmigt am 30.11.2026 13:13).

   Ablauf (jeder Schritt ein ausdrücklicher Klick, nie automatisch):
   1. „Plan begutachten“ (Server: POST /api/planer-verbessern, rechnet im Hintergrund). Ohne Freigabe des Planers ist der Knopf aus und sagt warum.
   2. Die vorgeschlagenen Änderungen (Ersetzungen) stehen als Liste mit Grund und Wirkung und je einer Auswahl (Namen nur hier, aus dem eigenen Bestand;
      die Antwort des Servers trägt nur Kennungen). Ausgewählt ist anfangs nichts. Was der Server nicht bewertet, steht dabei.
   3. „Auswahl prüfen“: der Server prüft die Teilmenge gemeinsam auf dem aktuellen Stand, ohne zu schreiben. Erst danach erscheint „Übernahme bestätigen“,
      und nur, nachdem ausdrücklich bestätigt ist, dass das nicht Bewertete gelesen wurde (Feld `nichtBewertetBestaetigt`). Jede Änderung der Auswahl
      nimmt Prüfung und Bestätigung zurück.
   4. „Übernahme bestätigen“ schreibt (ein Schreibvorgang am Server). Beschäftigte werden NICHT benachrichtigt. „Alle ablehnen“ protokolliert die Ablehnung,
      der Plan bleibt unverändert.
   Zurücknehmen: die offenen Übernahmen des Monats stehen als Liste (Server: POST /api/planer-verbessern-rueckgaengig-liste), auch bei ausgeschaltetem
   Planer. „Rückgängig“ zeigt zuerst die Prüfung mit Warnung (Zahlen neu entstehender Befunde, Besetzung; „nicht bewertbar“ ist nie „unbedenklich“), erst
   „Rücknahme bestätigen“ schreibt. Gesperrte Einträge (Beschäftigte sehen die Tage schon) sind aus und nennen den Grund samt Folge.
   Rechte: nur Leitung und Planung, nie Demo (planerRechte); entschieden wird am Server. Texte je Kennung: src/lib/planer-oberflaeche.js, nie Servertexte
   oder Rohkennungen. Barrierefrei wie planer-vorschlag.jsx: nur Bausteine mit Mindestgröße, Zustände als Text, keine Inline-Stile, keine Farbwerte, EINE
   ständig vorhandene Ansage-Region (role="status"), nach der Bestätigung bekommt die Ergebnisüberschrift den Fokus.
   Monatswechsel: ein Ergebnis gilt nur für den Monat, in dem die Anfrage gestartet wurde (ymRef, epoche); eine bestätigte Übernahme oder Rücknahme, die
   erst nach dem Wechsel antwortet, wird ehrlich als solche gemeldet (nie still verworfen).
   ========================================================================== */
import { useState, useMemo, useEffect, useRef } from "react";
import { Card, Btn, Feldfehler } from "../ui/bausteine.jsx";
import { fKurz, DOW } from "../lib/datum.js";
import { dow } from "../regelwerk.js";
import { planerRechte, planerZustand, vorschlagErstellenGrund, verbessernZeilen, verbessernZeilenText, verbessernWirkungText, verbessernNichtBewertetTexte, verbessernWarnungAnzeige,
  andererMonatHinweis, planerLaufText, VORSCHLAG_FEHLER } from "../lib/planer-oberflaeche.js";
import * as SP from "../speicher.js";
import { PlanerUmsetzungen } from "./planer-umsetzungen.jsx";
import { tageswunschZeile } from "../lib/tageswunsch-text.js";

/** Ereignis, mit dem eine andere Fläche diese Ansicht öffnet. */
export const VERBESSERN_OEFFNEN = "centric:verbessern-oeffnen";

export const VERBESSERN_TEXTE = Object.freeze({
  titel: "Plan verbessern",
  hinweis: "Der Planer begutachtet den bestehenden Plan dieses Monats und schlägt Änderungen vor, die einen Regelverstoß beheben. Nichts ändert sich, bevor Änderungen ausdrücklich ausgewählt, geprüft und die Übernahme bestätigt ist.",
  oeffnen: "Verbessern anzeigen",
  schliessen: "Verbessern ausblenden",
  erstellen: "Plan begutachten",
  rechenpoolHinweis: "Die Berechnung läuft im Hintergrund im Rechenpool und lässt sich jederzeit abbrechen.",
  berechnungAbbrechen: "Berechnung abbrechen",
  keiner: "Der Planer hat in diesem Monat keine Verbesserung gefunden.",
  liste: "Vorgeschlagene Änderungen",
  gesamt: "Änderungen vorgeschlagen",
  verfall: "Die Liste gilt höchstens 24 Stunden und verfällt, sobald sich Plan oder Regeln ändern.",
  alle: "Alle auswählen",
  keine: "Keine auswählen",
  waehlen: "Auswählen",
  gewaehlt: "Ausgewählt",
  waehlenName: "Änderung übernehmen",
  wirkung: "Wirkung auf die Regelprüfung (ein kleinerer Wert ist besser)",
  grund: "Grund",
  pruefen: "Auswahl prüfen",
  pruefenKeine: "Zum Prüfen mindestens eine Änderung auswählen.",
  nichtBewertetTitel: "Das wird nicht bewertet",
  nichtBewertetHinweis: "Der Planer bewertet die folgenden Punkte nicht. Die Änderungen können sich darauf auswirken; bitte vor der Übernahme selbst prüfen.",
  nichtBewertetBestaetigung: "Ich habe gelesen, dass die genannten Punkte nicht bewertet wurden.",
  bestaetigen: "Übernahme bestätigen",
  bestaetigenHinweis: "Mit der Bestätigung werden genau diese Änderungen in den Plan eingetragen. Beschäftigte werden dabei nicht benachrichtigt. Bis zum genannten Datum lässt sich die Übernahme zurücknehmen.",
  ablehnen: "Alle ablehnen",
  ablehnenHinweis: "Die Ablehnung wird protokolliert (ohne Namen und Gründe). Der Plan bleibt unverändert.",
  /* W67 (R13): Weg „eigenen Plan trotzdem übernehmen“ (Plan-Warnen Abschn. 4.3): Freigabe über die Bestätigungsfrage mit Sammelbestätigung. */
  trotzdem: "Eigenen Plan trotzdem übernehmen: „Alle ablehnen“ wählen und den Plan wie gewohnt freigeben. "
    + "Offene Befunde bestätigst du dort im Warndialog, auf Wunsch gesammelt; ein Grund ist freiwillig. Die Freigabe ist immer möglich.",
  /* Ziel der Übernahme (WP-I9 PR-C; Entwurfsmodell, WP-23 Option C): kommt vom Server (`ziel`), nie aus einer Annahme der Oberfläche. Konservativ gilt immer: nichts wird
     automatisch veröffentlicht, niemand wird benachrichtigt; die Veröffentlichung ist ein eigener, ausdrücklicher Schritt der Leitung oder Planung. */
  zielEntwurf: "Ziel der Übernahme: der Entwurf dieses Monats. Der veröffentlichte Plan bleibt unverändert, Beschäftigte sehen davon nichts, und es wird nichts automatisch "
    + "veröffentlicht. Veröffentlichen kannst du den Entwurf später selbst im Monatsplan unter „Veröffentlichen …“.",
  zielPlan: "Ziel der Übernahme: der Plan dieses Monats, soweit Beschäftigte ihn noch nicht sehen (das prüft der Server). Es wird nichts automatisch veröffentlicht.",
  bestaetigenHinweisEntwurf: "Mit der Bestätigung werden genau diese Änderungen in den Entwurf eingetragen. Veröffentlicht wird nichts, Beschäftigte werden nicht benachrichtigt. "
    + "Bis zum genannten Datum lässt sich die Übernahme zurücknehmen, solange der Entwurf nicht veröffentlicht wurde.",
  trotzdemEntwurf: "Im Monat mit Entwurf heißt „freigeben“: den Entwurf über „Veröffentlichen …“ im Monatsplan veröffentlichen. Dort stehen die Änderungen mit ihrer Herkunft zur Prüfung.",
  ergebnisTitelEntwurf: "Übernahme im Entwurf gespeichert",
  ergebnisEntwurfText: "Der veröffentlichte Plan ist unverändert. Zum Veröffentlichen den Entwurf im Monatsplan prüfen.",
  geprueftZielEntwurf: "Ziel dieser Prüfung: der Entwurf dieses Monats (der veröffentlichte Plan bleibt unverändert).",
  geprueftZielPlan: "Ziel dieser Prüfung: der Plan dieses Monats, soweit Beschäftigte ihn noch nicht sehen.",
  imEntwurf: "im Entwurf",
  rueckBestaetigenHinweisEntwurf: "Mit der Bestätigung werden diese Änderungen im Entwurf auf den Stand vor der Übernahme zurückgesetzt. Der veröffentlichte Plan bleibt unverändert, Beschäftigte werden nicht benachrichtigt.",
  rueckErgebnisTitelEntwurf: "Rücknahme im Entwurf gespeichert",
  rueckErgebnisEntwurfText: "Der veröffentlichte Plan bleibt unverändert.",
  verwerfen: "Anzeige verwerfen",
  laeuft: "Wird ausgeführt …",
  ergebnisTitel: "Übernahme gespeichert",
  abgelehntText: "Die Änderungsliste wurde abgelehnt und protokolliert. Der Plan bleibt unverändert.",
  keineMitteilung: "Es wurde keine Benachrichtigung an Beschäftigte versendet.",
  mitteilungUnklar: "Ob Beschäftigte benachrichtigt wurden, meldet der Server nicht eindeutig. Bitte nicht davon ausgehen.",
  verdraengt: "Hinweis: Dafür wurde der älteste gespeicherte Rücknahme-Datensatz verworfen; die dazugehörige frühere Übernahme lässt sich nicht mehr zurücknehmen.",
  rueckTitel: "Frühere Verbesserungen zurücknehmen",
  rueckHinweis: "Eine Rücknahme stellt nur den Stand vor der Übernahme wieder her, solange die Einteilungen seitdem nicht verändert wurden. Sie ist auch möglich, wenn der Planer ausgeschaltet ist.",
  rueckLeer: "Für diesen Monat gibt es zurzeit nichts zurückzunehmen.",
  rueckLaden: "Die Liste wird geladen …",
  rueckNeu: "Liste neu laden",
  rueckgaengig: "Rückgängig",
  rueckPruefung: "Prüfung der Rücknahme",
  rueckBestaetigen: "Rücknahme bestätigen",
  rueckBestaetigenHinweis: "Mit der Bestätigung werden diese Änderungen auf den Stand vor der Übernahme zurückgesetzt. Beschäftigte werden dabei nicht benachrichtigt.",
  abbrechen: "Abbrechen",
  rueckErgebnisTitel: "Rücknahme gespeichert",
  gesperrt: "Nicht zurücknehmbar",
  warnungTitel: "Warnung zur Rücknahme",
  warnungBefunde: "Nach der Rücknahme neu entstehende Befunde",
  warnungKeine: "In dem, was der Planer prüft, entstehen keine neuen Befunde. Das heißt nicht, dass alles in Ordnung ist: Der Ausgleichszeitraum und die Wünsche werden nicht bewertet.",
  warnungUnbekannt: "Nicht bewertbar: Ob durch die Rücknahme neue Regelverstöße entstehen, ließ sich nicht prüfen. Das ist nicht dasselbe wie „keine Verstöße“.",
  luecken: "Nach der Rücknahme fehlt Besetzung",
  keineLuecke: "Für die betroffenen Tage und Dienste entsteht durch die Rücknahme keine Besetzungslücke.",
  nichtBewertbar: "Nicht bewertbar: Ob nach der Rücknahme Besetzungslücken entstehen, ließ sich nicht prüfen. Das ist nicht dasselbe wie „keine Lücke“.",
  fehlt: "fehlt",
  qualFehlt: "Qualifikation fehlt",
  quoteFehltEine: "1 Fachkraft fehlt zur Quote",
  wunschHinweis: "Stand mit allen vorgeschlagenen Änderungen. Wünsche sind nie der Grund einer Änderung; sie entscheiden nur zwischen gleich geeigneten Möglichkeiten.",
  quoteFehltMehrere: "Fachkräfte fehlen zur Quote",
  zaehler: "Gefundene Konflikte",
  grenze: "Die Prüfung war für diesen Betrieb sehr umfangreich und wurde an der Grenze beendet. Es kann weitere Verbesserungen geben, die hier nicht stehen.",
  fehlerAllgemein: "Die Anfrage konnte nicht ausgeführt werden. Es wurde nichts bestätigt. Bitte den Plan neu laden und prüfen.",
  /* Folgen der Schritte, die eine Absage nahelegt (WP-I9 Nachweis C7: vor dem Schritt anzeigen) */
  folge: Object.freeze({
    "monat-veroeffentlicht": "Folge: Nimmt die Leitung die Freigabe dieses Monats zurück, sehen Beschäftigte die künftigen Tage des Monats bis zur erneuten Freigabe nicht.",
    "plan-sichtbar": "Folge: Wird die Freigabe der Monatspläne aktiviert, sehen Beschäftigte die künftigen Tage aller nicht freigegebenen Monate nicht mehr.",
  }),
});

/** Absage, die nur „kurz warten“ heißt (Laufmarke oder Pause je Raum, server/lib/planer-verbessern-aktion.mjs). */
const WARTEN = "pruefung-kurz-warten";

/**
 * Rückmeldung ohne Änderungsliste, je Zustand des Servers (`ergebnisArt`): „Keine Verbesserung gefunden“ nur, wenn die Suche in ihren
 * Grenzen abgeschlossen ist. Abgebrochen, unvollständig oder blockiert wird nie als Negativergebnis ausgegeben. @param {any} d Antwort
 */
export function verbessernLeerText(d) {
  const zahl = (x) => (Number.isInteger(x) && x > 0 ? x : 0);
  const konflikte = zahl(d && d.konflikte), offen = zahl(d && d.ungeprueft) + zahl(d && d.konflikteAbgeschnitten), art = d && d.ergebnisArt;
  const nichts = "Es wurde nichts verändert.";
  const kein = `Deshalb ist keine Änderung vorgeschlagen; es kann trotzdem Verbesserungen geben. ${nichts}`;
  const keine = `Keine Änderung ist vorgeschlagen; es kann trotzdem Verbesserungen geben. ${nichts}`;
  if (art === "kein-tag") return `In diesem Monat liegt kein Tag mehr nach heute. Der Planer ändert nur künftige Tage; es wurde nichts begutachtet.`;
  if (offen && offen >= konflikte) {
    return `Die Prüfung wurde an der Rechengrenze beendet: ${konflikte === 1 ? "Der gefundene Konflikt wurde nicht vollständig geprüft"
      : `Keiner der ${konflikte} gefundenen Konflikte wurde vollständig geprüft`}. ${kein}`;
  }
  if (offen) return `Die Prüfung wurde an der Rechengrenze beendet: ${offen} von ${konflikte} gefundenen Konflikten ${offen === 1 ? "wurde" : "wurden"} nicht vollständig geprüft. ${keine}`;
  if (zahl(d && d.nichtBewertbar) || (d && d.datenOffen === true)) return `Die Prüfung ist unvollständig: Ein Teil ließ sich nicht bewerten, weil Ist-Daten fehlen. ${keine}`;
  if (konflikte && d.aufwand && d.aufwand.ausgeschoepft === true) return `Die Prüfung ist an eine Rechengrenze gestoßen. ${keine}`;
  const fest = zahl(d && d.blockiert), angeheftet = zahl(d && d.angeheftet);
  if (art === "blockiert" && fest) {
    const schutz = angeheftet >= fest ? "angeheftet" : angeheftet > 0 ? "angeheftet oder durch eine Muss-Vorgabe geschützt – etwa eine Block-, Muster- oder Zählregel"
      : "durch eine Muss-Vorgabe geschützt – etwa eine Block-, Muster- oder Zählregel";
    return `Keine Änderung ist vorgeschlagen: Bei ${fest} von ${konflikte} gefundenen Konflikten darf der Planer die Einteilung nicht ändern (${schutz}).${fest < konflikte ? " Für die übrigen fand er in seinen Suchgrenzen keine Verbesserung." : ""} ${nichts}`;
  }
  if (art === "keine-zulaessige") return `${konflikte === 1 ? "Für den gefundenen Konflikt" : `Für keinen der ${konflikte} gefundenen Konflikte`} gibt es ${konflikte === 1 ? "keine" : "eine"} zulässige Änderung: Nach den Regeln des Planers ist niemand als Ersatz oder Tauschpartner einsetzbar und kein anderer Tag möglich. ${nichts}`;
  return VERBESSERN_TEXTE.keiner;
}

/** Zusatz zum abgeschlossenen Ergebnis ohne Verbesserung: die Suchgrenzen, keine Aussage über das Optimum; sonst null. @param {any} d */
export function verbessernLeerZusatz(d) {
  if (!d || d.ergebnisArt !== "ohne-verbesserung") return null;
  const k = Number.isInteger(d.konflikte) ? d.konflikte : 0;
  const was = k === 0 ? "Der Planer untersucht nur Konflikte an eingeteilten Diensten nach heute und hat dort keinen gefunden."
    : `${k === 1 ? "Der gefundene Konflikt wurde" : `Die ${k} gefundenen Konflikte wurden`} in den Suchgrenzen des Planers untersucht (je Konflikt nur wenige Änderungen).`;
  return `${was} Das heißt nicht, dass keine Verbesserung möglich ist.`;
}

/** „Do 03.12.“ — Wochentag und Tag, damit die Liste ohne Kalender lesbar ist. */
const tagText = (d) => `${DOW[dow(d)]} ${fKurz(d)}`;
/** „07.01.2027“. */
const datumLang = (d) => `${fKurz(d)}${String(d).slice(0, 4)}`;
const zeitraumText = (z) => (z && z.von && z.bis ? (z.von === z.bis ? tagText(z.von) : `${tagText(z.von)} bis ${tagText(z.bis)}`) : "");
/** Ziel aus der Antwort des Servers: nur die zwei bekannten Werte, alles andere ist „unbekannt“ (dann keine Aussage). */
const zielVon = (x) => (x === "entwurf" || x === "plan" ? x : null);
const aenderungen = (n) => `${n} ${n === 1 ? "Änderung" : "Änderungen"}`;

/** Besetzungshinweis nach einer Rücknahme als ein Satz (für die Ansage). */
function besetzungSatz(a) {
  const T = VERBESSERN_TEXTE;
  if (a.zustand === "nicht_bewertbar") return T.nichtBewertbar;
  if (a.zustand === "keine") return T.keineLuecke;
  return `${T.luecken}: ${a.zeilen.map((z) => `${tagText(z.datum)} ${z.dienstName}`).join("; ")}.`;
}
/** Warnung der Rücknahme (Befunde je Stufe, Besetzung, nicht Bewertetes): immer mit dem Vorbehalt, nie „unbedenklich“. */
function Warnung({ w }) {
  const T = VERBESSERN_TEXTE;
  const a = w.unterbesetzt;
  return <section aria-label={T.warnungTitel}>
    <p><strong>{T.warnungTitel}</strong></p>
    {w.befunde === null ? <p>{T.warnungUnbekannt}</p> : <>
      <p>{w.befunde.gesamt === 0 ? T.warnungKeine : `${T.warnungBefunde}: ${w.befunde.gesamt}`}</p>
      {w.befunde.gesamt > 0 && <ul aria-label={T.warnungBefunde}>{w.befunde.zeilen.filter((z) => z.anzahl > 0).map((z) => <li key={z.name}>{z.name}: {z.anzahl}</li>)}</ul>}</>}
    {a.zustand === "luecken"
      ? <><p><strong>{T.luecken}:</strong></p>
        <ul aria-label={T.luecken}>{a.zeilen.map((z) => <li key={`${z.datum}|${z.dienstName}`}>{tagText(z.datum)} · {z.dienstName}: {[z.fehlt > 0 ? `${z.fehlt} ${T.fehlt}` : "", z.qualFehlt ? T.qualFehlt : "", z.quoteFehlt > 0 ? (z.quoteFehlt === 1 ? T.quoteFehltEine : `${z.quoteFehlt} ${T.quoteFehltMehrere}`) : ""].filter(Boolean).join(", ")}</li>)}</ul></>
      : <p>{besetzungSatz(a)}</p>}
    <p>{T.nichtBewertetTitel}: {w.nichtBewertet.join("; ")}.</p>
  </section>;
}

/**
 * Nur die Darstellung (Eigenschaften statt Zustand, damit sie ohne Browser prüfbar ist).
 * `liste`: null oder { zeilen: verbessernZeilen(...), zaehler: Text, grenze: boolean }; `auswahl`: Indizes der Liste; `geprueft`: null oder { anzahl, nichtBewertet: [Text] };
 * `nbBestaetigt`: das nicht Bewertete ist ausdrücklich bestätigt; `ergebnis`: Rückmeldung nach der Übernahme;
 * `rueckErgebnis`: nach der Rücknahme { anzahl, zeitraum, warnung, ziel? }; `rueckListe`: { zustand: "laden" | "fertig" | "fehler", eintraege, text };
 * `rueck`: null oder { uebernahme, anzahl, warnung }; `status`: null oder { ok, text, code? }; `ansageArt`: was die Ansage-Region sagt.
 */
export function PlanerVerbessernAnsicht({ ym, offen = false, onOffen = () => {}, erstellenGrund = null, beschaeftigt = false,
  liste = null, auswahl = [], geprueft = null, nbBestaetigt = false, ergebnis = null, rueckErgebnis = null,
  rueckListe = { zustand: "laden", eintraege: [], text: "" }, rueck = null, status = null, ansageArt = null, ergebnisRef = null, rueckRef = null, lauf = null,
  onErstellen = () => {}, onToggle = () => {}, onAlle = () => {}, onKeine = () => {}, onPruefen = () => {}, onNbBestaetigt = () => {}, onBestaetigen = () => {},
  onAblehnen = () => {}, onVerwerfen = () => {}, onListeNeu = () => {}, onRueckPruefen = () => {}, onRueckBestaetigen = () => {}, onRueckAbbrechen = () => {},
  onBerechnungAbbrechen = () => {}, zusatz = null }) {
  const T = VERBESSERN_TEXTE;
  const monat = `${ym.slice(5, 7)}/${ym.slice(0, 4)}`;
  const gewaehlt = new Set(auswahl);
  /* Die Pause nach einer Rechnung gilt für alle im Raum: Warten, kein Fehler. */
  const warten = !!status && !status.ok && status.code === WARTEN;
  const mitteilung = ergebnis && (ergebnis.versandt === false ? T.keineMitteilung : T.mitteilungUnklar);
  const listeSatz = liste ? `${aenderungen(liste.zeilen.length)} vorgeschlagen.` : "";
  const gepSatz = geprueft ? `Geprüft: ${aenderungen(geprueft.anzahl)} können übernommen werden. Bisher wurde nichts geändert.` : "";
  const ergSatz = ergebnis ? `${ergebnis.ziel === "entwurf" ? T.ergebnisTitelEntwurf : T.ergebnisTitel}: ${aenderungen(ergebnis.anzahl)}${zeitraumText(ergebnis.zeitraum) ? ` (${zeitraumText(ergebnis.zeitraum)})` : ""}.` : "";
  const fristSatz = ergebnis && ergebnis.rueckgaengigBis ? `Zurücknehmen ist möglich bis ${datumLang(ergebnis.rueckgaengigBis)}.` : "";
  const rueckPSatz = rueck ? `${T.rueckPruefung}: ${aenderungen(rueck.anzahl)} werden auf den Stand vor der Übernahme zurückgesetzt. Bisher wurde nichts geändert.` : "";
  const rueckESatz = rueckErgebnis ? `${rueckErgebnis.ziel === "entwurf" ? T.rueckErgebnisTitelEntwurf : T.rueckErgebnisTitel}: ${aenderungen(rueckErgebnis.anzahl)}${zeitraumText(rueckErgebnis.zeitraum) ? ` (${zeitraumText(rueckErgebnis.zeitraum)})` : ""}.` : "";
  const ansage = warten ? status.text : ({ liste: listeSatz, geprueft: gepSatz, ergebnis: `${ergebnis && ergebnis.ziel === "entwurf" ? T.ergebnisEntwurfText : ""} ${fristSatz} ${mitteilung}`, status: status && status.ok ? `${status.text} ${status.zusatz || ""}` : "",
    rueckPruefung: `${rueckPSatz} ${rueck ? besetzungSatz(rueck.warnung.unterbesetzt) : ""}`,
    rueckErgebnis: `${rueckErgebnis && rueckErgebnis.ziel === "entwurf" ? `${T.rueckErgebnisEntwurfText} ` : ""}Beschäftigte wurden dabei nicht benachrichtigt. ${rueckErgebnis ? besetzungSatz(rueckErgebnis.warnung.unterbesetzt) : ""}` })[ansageArt] || "";
  const bestaetigenFrei = !!geprueft && nbBestaetigt && !beschaeftigt;
  return (
    <Card still className="planer-panel" data-testid="planer-verbessern" role="region" aria-label={`${T.titel}, ${monat}`}>
      <h2 className="abschnitt-titel" id="planer-verbessern-titel">{T.titel}</h2>
      <div className="nurLeser" role="status" aria-live="polite" aria-atomic="true" data-testid="planer-verbessern-ansage">{ansage.replace(/\s+/g, " ").trim()}</div>
      <p>{T.hinweis}</p>
      <Btn size="sm" kind="quiet" aria-expanded={offen} aria-controls="planer-verbessern-inhalt" onClick={onOffen}>{offen ? T.schliessen : T.oeffnen}</Btn>
      {!offen && erstellenGrund && <p data-testid="planer-verbessern-einstieg-hinweis">{erstellenGrund}</p>}
      {offen && <div id="planer-verbessern-inhalt">
        <section aria-label={T.erstellen}>
          <Btn kind="primary" disabled={!!erstellenGrund || beschaeftigt} onClick={onErstellen}>{beschaeftigt ? T.laeuft : T.erstellen}</Btn>
          {erstellenGrund && <p>{erstellenGrund}</p>}
          {!erstellenGrund && !lauf && <p data-testid="planer-verbessern-rechenpool">{T.rechenpoolHinweis}</p>}
          {lauf && <p role="status" data-testid="planer-verbessern-lauf">{lauf}{" "}<Btn size="sm" kind="quiet" onClick={onBerechnungAbbrechen}>{T.berechnungAbbrechen}</Btn></p>}
        </section>

        {/* `zusatz`: der Abschnitt „Umsetzungen im bestehenden Plan“ (planer-umsetzungen.jsx; nur Vorschlag, eigener Zustand). */}
        {zusatz}

        {liste && <section aria-label={T.liste}>
          <p><strong>{listeSatz}</strong>{" "}{liste.zaehler}</p>
          {liste.wunsch && <p data-testid="planer-verbessern-wunsch">{liste.wunsch} {T.wunschHinweis}</p>}
          {liste.grenze && <p>{T.grenze}</p>}
          <p>{T.verfall}</p>
          {liste.ziel && <p data-testid="planer-verbessern-ziel">{liste.ziel === "entwurf" ? T.zielEntwurf : T.zielPlan}</p>}
          <p><Btn size="sm" kind="quiet" disabled={beschaeftigt} onClick={onAlle}>{T.alle}</Btn>{" "}
            <Btn size="sm" kind="quiet" disabled={beschaeftigt} onClick={onKeine}>{T.keine}</Btn>{" "}
            {auswahl.length} von {liste.zeilen.length} ausgewählt</p>
          <ul aria-label={T.liste}>
            {liste.zeilen.map((z) => <li key={z.index}>
              {tagText(z.datum)} · {z.dienstName}: {verbessernZeilenText(z, tagText).satz}{" "}
              <Btn size="sm" kind={gewaehlt.has(z.index) ? "primary" : "quiet"} aria-pressed={gewaehlt.has(z.index)} disabled={beschaeftigt}
                aria-label={`${gewaehlt.has(z.index) ? T.gewaehlt : T.waehlen} (${T.waehlenName}): ${verbessernZeilenText(z, tagText).wer}, ${tagText(z.datum)}, ${z.dienstName}`} onClick={() => onToggle(z.index)}>
                {gewaehlt.has(z.index) ? T.gewaehlt : T.waehlen}</Btn>
              <p>{T.grund}: {z.grundText}</p>
              <details>
                <summary>{T.wirkung}</summary>
                <ul aria-label={`${T.wirkung}: ${tagText(z.datum)}, ${z.dienstName}`}>{z.wirkung.map((s) => <li key={s.stufe}>{s.name}: {verbessernWirkungText(s)}</li>)}</ul>
              </details>
            </li>)}
          </ul>
          <p><Btn kind={geprueft ? "quiet" : "primary"} disabled={beschaeftigt || auswahl.length === 0} onClick={onPruefen}>{T.pruefen}</Btn>{" "}
            <Btn size="sm" kind="quiet" disabled={beschaeftigt} onClick={onAblehnen}>{T.ablehnen}</Btn>{" "}
            <Btn size="sm" kind="quiet" disabled={beschaeftigt} onClick={onVerwerfen}>{T.verwerfen}</Btn></p>
          <p>{T.ablehnenHinweis}</p>
          <p>{T.trotzdem}</p>
          {liste.ziel === "entwurf" && <p>{T.trotzdemEntwurf}</p>}
          {auswahl.length === 0 && <p>{T.pruefenKeine}</p>}
          {geprueft && <>
            <p><strong>{gepSatz}</strong></p>
            {(geprueft.ziel || liste.ziel) && <p data-testid="planer-verbessern-geprueft-ziel">{(geprueft.ziel || liste.ziel) === "entwurf" ? T.geprueftZielEntwurf : T.geprueftZielPlan}</p>}
            <section aria-label={T.nichtBewertetTitel}>
              <p><strong>{T.nichtBewertetTitel}</strong></p>
              <p>{T.nichtBewertetHinweis}</p>
              <ul aria-label={T.nichtBewertetTitel}>{geprueft.nichtBewertet.map((t) => <li key={t}>{t}</li>)}</ul>
              <label><input type="checkbox" checked={nbBestaetigt} disabled={beschaeftigt} onChange={(e) => onNbBestaetigt(e.target.checked)} /> {T.nichtBewertetBestaetigung}</label>
            </section>
            <p>{(geprueft.ziel || liste.ziel) === "entwurf" ? T.bestaetigenHinweisEntwurf : T.bestaetigenHinweis}</p>
            <Btn kind="primary" disabled={!bestaetigenFrei} onClick={onBestaetigen}>{T.bestaetigen}</Btn>
          </>}
        </section>}

        {ergebnis && <section aria-label={T.ergebnisTitel}>
          <h3 tabIndex={-1} ref={ergebnisRef}>{ergSatz}</h3>
          <p>{fristSatz}</p>
          <p>{mitteilung}</p>
          {ergebnis.ziel === "entwurf" && <p>{T.ergebnisEntwurfText}</p>}
          {ergebnis.ziel !== "entwurf" && ergebnis.planFreigegeben === true && <p>Dieser Monat ist bereits für die Beschäftigten freigegeben: Sie sehen die Änderung, ohne darüber benachrichtigt worden zu sein.</p>}
          {ergebnis.verdraengt > 0 && <p>{T.verdraengt}</p>}
        </section>}

        {status && (status.ok || warten ? <><p data-testid={warten ? "planer-verbessern-warten" : undefined}>{status.text}</p>{status.zusatz && <p>{status.zusatz}</p>}</> : <Feldfehler text={status.text} />)}
        {status && !status.ok && status.code && Object.hasOwn(T.folge, status.code) && <p>{T.folge[status.code]}</p>}

        <section aria-label={T.rueckTitel}>
          <h3>{T.rueckTitel}</h3>
          <p>{T.rueckHinweis}</p>
          {rueckListe.zustand === "laden" && <p>{T.rueckLaden}</p>}
          {rueckListe.zustand === "fehler" && <><Feldfehler text={rueckListe.text} /><Btn size="sm" kind="quiet" disabled={beschaeftigt} onClick={onListeNeu}>{T.rueckNeu}</Btn></>}
          {rueckListe.zustand === "fertig" && rueckListe.eintraege.length === 0 && <p>{T.rueckLeer}</p>}
          {rueckListe.zustand === "fertig" && rueckListe.eintraege.length > 0 && <ul aria-label={T.rueckTitel}>
            {rueckListe.eintraege.map((e) => <li key={e.uebernahme}>
              {aenderungen(e.anzahl)}, {zeitraumText({ von: e.von, bis: e.bis })}{e.ziel === "entwurf" ? `; ${T.imEntwurf}` : ""}; zurücknehmbar bis {datumLang(e.rueckgaengigBis)}{" "}
              <Btn size="sm" kind="quiet" disabled={beschaeftigt || !!e.gesperrtText} aria-label={`${T.rueckgaengig}: ${aenderungen(e.anzahl)}, ${zeitraumText({ von: e.von, bis: e.bis })}`}
                onClick={() => onRueckPruefen(e.uebernahme)}>{T.rueckgaengig}</Btn>
              {e.gesperrtText && <p>{T.gesperrt}: {e.gesperrtText}{e.folgeText ? ` ${e.folgeText}` : ""}</p>}
              {rueck && rueck.uebernahme === e.uebernahme && <div>
                <p><strong>{rueckPSatz}</strong></p>
                <Warnung w={rueck.warnung} />
                <p>{rueck.ziel === "entwurf" ? T.rueckBestaetigenHinweisEntwurf : T.rueckBestaetigenHinweis}</p>
                <Btn kind="primary" disabled={beschaeftigt} onClick={onRueckBestaetigen}>{T.rueckBestaetigen}</Btn>{" "}
                <Btn size="sm" kind="quiet" disabled={beschaeftigt} onClick={onRueckAbbrechen}>{T.abbrechen}</Btn>
              </div>}
            </li>)}
          </ul>}
          {rueckErgebnis && <div>
            <h4 tabIndex={-1} ref={rueckRef}>{rueckESatz}</h4>
            <p>Beschäftigte wurden dabei nicht benachrichtigt.</p>
            {rueckErgebnis.ziel === "entwurf" && <p data-testid="planer-verbessern-rueck-ziel">{T.rueckErgebnisEntwurfText}</p>}
            <Warnung w={rueckErgebnis.warnung} />
          </div>}
        </section>
      </div>}
    </Card>
  );
}

/** Text zu einer Sperre der Rücknahme (Kennung der Sichtbarkeitssperre); unbekannt: allgemein, nie die Rohkennung. */
const SPERRTEXT = (c) => (Object.hasOwn(VORSCHLAG_FEHLER, c) ? VORSCHLAG_FEHLER[c] : "Die Rücknahme ist derzeit gesperrt.");
/** Eine einzelne Absage als Anzeige (Text und Kennung für die Folge). */
const statusAus = (r) => ({ ok: false, text: r.text, code: r.code || null });

/**
 * Die Fläche für den Monatsplan: nur Leitung und Planung (nicht Demo), nur mit den Aktionen aus src/lib/planer-aktionen.js. Gerechnet und gefragt wird erst
 * nach dem Öffnen. `startOffen` und `freigegeben` nur für Prüfungen (Vorgabe: zu bzw. die globale Freigabe des Planers).
 * @param {{ m: any, ym: string, sitz: any, akt: any, startOffen?: boolean, freigegeben?: boolean }} p
 */
export function PlanerVerbessern({ m, ym, sitz, akt, startOffen = false, freigegeben }) {
  const [offen, setOffen] = useState(startOffen === true);
  /* Aufruf von außen (Plan-Gutachten): nur öffnen und hinscrollen; gerechnet und übernommen wird erst hier. */
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.addEventListener !== "function") return undefined;
    const zeige = () => {
      setOffen(true);
      const el = document.querySelector('[data-testid="planer-verbessern"]');
      if (el) el.scrollIntoView({ block: "start" });
    };
    window.addEventListener(VERBESSERN_OEFFNEN, zeige);
    return () => window.removeEventListener(VERBESSERN_OEFFNEN, zeige);
  }, []);
  const [liste, setListe] = useState(null);           // { id, aenderungen, zaehler, grenze }
  const [auswahl, setAuswahl] = useState([]);
  const [geprueft, setGeprueft] = useState(null);     // { schluessel, anzahl, nichtBewertet }
  const [nbBestaetigt, setNbBestaetigt] = useState(false);
  const [ergebnis, setErgebnis] = useState(null);
  const [rueckErgebnis, setRueckErgebnis] = useState(null);
  const [rueckListe, setRueckListe] = useState({ zustand: "laden", eintraege: [], text: "" });
  const [rueck, setRueck] = useState(null);
  const [status, setStatus] = useState(null);
  const [beschaeftigt, setBeschaeftigt] = useState(false);
  const [lauf, setLauf] = useState(null);             // Stand der Berechnung im Hintergrund (Text), nur während des Begutachtens
  const [ansageArt, setAnsageArt] = useState(null);
  const sperre = useRef(false);        // Mehrfachklick: steht vor dem ersten await, anders als der Zustand
  const zaehler = useRef(0);           // veraltete Antworten der Rücknahme-Liste verwerfen
  const aktRef = useRef(akt);
  aktRef.current = akt;
  const rechnetHier = useRef(false);   // läuft gerade die Berechnung DIESER Fläche? (nur dann bricht ein Monatswechsel sie ab)
  const abbrechenHier = () => { if (rechnetHier.current && aktRef.current && typeof aktRef.current.planerBerechnungAbbrechen === "function") aktRef.current.planerBerechnungAbbrechen(); };
  const ymRef = useRef(ym);            // der Monat, der jetzt angezeigt wird: nach jedem await prüfen, ob die Anfrage noch zu ihm gehört
  ymRef.current = ym;
  const epoche = useRef(0);            // zählt jeden Monatswechsel (Dez → Jan → Dez ist nicht derselbe Stand wie davor)
  const ergebnisKopf = useRef(null);   // Fokus nach der Bestätigung: der Bestätigungsknopf verschwindet
  const rueckKopf = useRef(null);
  const demo = !!sitz && (sitz.demo === true || (SP.zugangsdaten() || {}).demo === true);
  const rechte = planerRechte(sitz, { demo });
  const zeigen = !!m && rechte.sehen && rechte.anheften && !!akt && typeof akt.planerVerbessernErzeugen === "function";

  const alleZurueck = () => { setListe(null); setAuswahl([]); setGeprueft(null); setNbBestaetigt(false); setErgebnis(null); setRueckErgebnis(null); setRueck(null);
    setStatus(null); setAnsageArt(null); setRueckListe({ zustand: "laden", eintraege: [], text: "" }); };
  useEffect(() => { epoche.current += 1; alleZurueck(); return abbrechenHier; }, [ym]);   // eine Liste gilt für genau einen Monat; Monatswechsel und Verlassen beenden die eigene Berechnung
  useEffect(() => { if (ergebnis && ergebnisKopf.current) ergebnisKopf.current.focus(); }, [ergebnis]);
  useEffect(() => { if (rueckErgebnis && rueckKopf.current) rueckKopf.current.focus(); }, [rueckErgebnis]);

  /** Die Liste der offenen Rücknahmen für `monat`; gilt nur, solange dieser Monat noch angezeigt wird. */
  const ladeListe = async (monat) => {
    if (ymRef.current !== monat) return;
    const mein = ++zaehler.current;
    setRueckListe((l) => ({ ...l, zustand: "laden" }));
    let r;
    try { r = await aktRef.current.planerVerbessernRueckgaengigListe(monat); } catch { r = { ok: false, text: VERBESSERN_TEXTE.fehlerAllgemein }; }
    if (mein !== zaehler.current || ymRef.current !== monat) return;
    setRueckListe(r.ok ? { zustand: "fertig", eintraege: r.daten.eintraege.filter((e) => e && typeof e.uebernahme === "string" && Number.isInteger(e.anzahl)), text: "" }
      : { zustand: "fehler", eintraege: [], text: r.text });
  };
  useEffect(() => { if (zeigen && offen) ladeListe(ym); }, [zeigen, offen, ym]); // laden beim Öffnen und beim Monatswechsel

  const zeilen = useMemo(() => (liste ? verbessernZeilen(m, liste.aenderungen) : []), [liste, m]);
  if (!zeigen) return null;
  const sortiert = [...auswahl].sort((a, b) => a - b);
  const schluessel = sortiert.join(",");

  /** `fn(monat, gilt)`: `gilt()` sagt, ob der Monat noch angezeigt wird und seitdem nicht gewechselt wurde (sonst das Ergebnis nicht in diese Fläche schreiben). */
  const ausfuehren = async (fn) => {
    if (sperre.current) return;
    sperre.current = true; setBeschaeftigt(true); setStatus(null); setAnsageArt(null);
    const monat = ym, ep = epoche.current, gilt = () => ymRef.current === monat && epoche.current === ep;
    try { await fn(monat, gilt); } catch { if (gilt()) setStatus({ ok: false, text: VERBESSERN_TEXTE.fehlerAllgemein, code: null }); } finally { sperre.current = false; setBeschaeftigt(false); }
  };
  const fremderMonat = (art, monat, r) => {
    const hier = ymRef.current === monat;
    const h = andererMonatHinweis(art, monat, r, hier); setStatus({ ...h, code: null }); setAnsageArt(h.ok ? "status" : null);
    if (hier) ladeListe(monat);
  };
  const verwerfen = () => { setListe(null); setAuswahl([]); setGeprueft(null); setNbBestaetigt(false); };
  const aktion = () => aktRef.current;
  const waehle = (neu) => { setAuswahl(neu); setGeprueft(null); setNbBestaetigt(false); setStatus(null); setAnsageArt(null); };
  const umschalten = (i) => waehle(auswahl.includes(i) ? auswahl.filter((x) => x !== i) : [...auswahl, i]);

  const erstellen = () => ausfuehren(async (monat, gilt) => {
    setErgebnis(null); setRueckErgebnis(null); setGeprueft(null); setNbBestaetigt(false); setRueck(null);
    rechnetHier.current = true;
    let r;
    try { r = await aktion().planerVerbessernErzeugen(monat, { fortschritt: (f) => { if (gilt()) setLauf(planerLaufText(f)); } }); }
    finally { rechnetHier.current = false; setLauf(null); }
    if (!gilt()) return;   // anderer Monat: am Plan hat sich nichts geändert, die Liste verfällt am Server
    if (!r.ok) { verwerfen(); setStatus(statusAus(r)); return; }
    const d = r.daten, n = Array.isArray(d.aenderungen) ? d.aenderungen.length : 0;
    if (!d.vorschlag || n === 0) { verwerfen(); setAnsageArt("status"); setStatus({ ok: true, text: verbessernLeerText(d), zusatz: verbessernLeerZusatz(d), code: null }); return; }
    const zahl = (x) => (Number.isInteger(x) ? x : 0);
    setListe({ id: d.vorschlag, aenderungen: d.aenderungen, ziel: zielVon(d.ziel), wunsch: tageswunschZeile(d.tageswunsch), grenze: !!(d.aufwand && d.aufwand.ausgeschoepft === true) || zahl(d.konflikteAbgeschnitten) > 0,
      zaehler: `${VERBESSERN_TEXTE.zaehler}: ${zahl(d.konflikte)}; unverändert: ${zahl(d.unveraendert)}; durch andere Änderungen schon behoben: ${zahl(d.mitgeloest)}; nicht vollständig geprüft: ${zahl(d.ungeprueft) + zahl(d.konflikteAbgeschnitten)}.` });
    setAuswahl([]); setAnsageArt("liste");
  });
  const pruefen = () => ausfuehren(async (monat, gilt) => {
    if (!liste || !sortiert.length) return;
    const r = await aktion().planerVerbessernPruefen(liste.id, sortiert);
    if (!gilt()) return;   // die Prüfung schreibt nichts und gehört zum anderen Monat
    if (r.ok) {
      setGeprueft({ schluessel, ziel: zielVon(r.daten.ziel), anzahl: Number.isInteger(r.daten.anzahl) ? r.daten.anzahl : sortiert.length, nichtBewertet: verbessernNichtBewertetTexte(r.daten.nichtBewertet) });
      setNbBestaetigt(false); setAnsageArt("geprueft"); return;
    }
    setGeprueft(null); setNbBestaetigt(false);
    setStatus(statusAus(r));
    if (r.verbraucht) verwerfen();
  });
  const bestaetigen = () => ausfuehren(async (monat, gilt) => {
    if (!liste || !geprueft || geprueft.schluessel !== schluessel || !nbBestaetigt) return;   // nur genau die geprüfte Auswahl, nur mit ausdrücklich bestätigtem Nicht-Bewertetem
    const r = await aktion().planerVerbessernUebernehmen(liste.id, sortiert, { nichtBewertetBestaetigt: true });   // die Aktion lädt den Stand bei Erfolg und bei unklarem Ausgang selbst neu
    if (!gilt()) { fremderMonat("uebernahme", monat, r); return; }   // geschrieben sein kann es trotzdem: nie still verwerfen
    if (r.ok) {
      const d = r.daten, mt = d.mitteilungen && typeof d.mitteilungen === "object" ? d.mitteilungen : {};
      setErgebnis({ anzahl: Number.isInteger(d.anzahl) ? d.anzahl : sortiert.length, zeitraum: d.zeitraum, rueckgaengigBis: typeof d.rueckgaengigBis === "string" ? d.rueckgaengigBis : null,
        verdraengt: Number.isInteger(d.rueckgaengigVerdraengt) ? d.rueckgaengigVerdraengt : 0, versandt: mt.versandt, planFreigegeben: mt.planFreigegeben === true, ziel: zielVon(d.ziel) });
      verwerfen(); setRueckErgebnis(null); setAnsageArt("ergebnis");
    } else {
      if (r.code !== "schreiben-fehlgeschlagen" && r.code !== WARTEN) { setGeprueft(null); setNbBestaetigt(false); }   // nur nach „nichts geschrieben, später noch einmal“ bleibt die Prüfung stehen
      setStatus(statusAus(r));
      if (r.verbraucht) verwerfen();
    }
    await ladeListe(monat);   // auch bei unklarem Ausgang: die Liste zeigt, ob der Datensatz entstanden ist
  });
  const ablehnen = () => ausfuehren(async (monat, gilt) => {
    if (!liste) return;
    const r = await aktion().planerVerbessernAblehnen(liste.id);
    if (!gilt()) { const h = andererMonatHinweis("ablehnung", monat, r); setStatus({ ...h, code: null }); setAnsageArt(h.ok ? "status" : null); return; }   // protokolliert ist es trotzdem: nie still verwerfen
    if (r.ok) { verwerfen(); setAnsageArt("status"); setStatus({ ok: true, text: VERBESSERN_TEXTE.abgelehntText, code: null }); return; }
    setStatus(statusAus(r));
    if (r.verbraucht) verwerfen();
  });
  const rueckPruefen = (id) => ausfuehren(async (monat, gilt) => {
    setRueck(null); setRueckErgebnis(null);
    const r = await aktion().planerVerbessernRueckgaengigPruefen(id);
    if (!gilt()) return;   // nur geprüft, nichts geschrieben
    if (r.ok) { setRueck({ uebernahme: id, ziel: zielVon(r.daten.ziel), anzahl: Number.isInteger(r.daten.anzahl) ? r.daten.anzahl : 0, warnung: verbessernWarnungAnzeige(r.daten.warnung, m) }); setAnsageArt("rueckPruefung"); return; }
    setStatus(statusAus(r));
    await ladeListe(monat);
  });
  const rueckBestaetigen = () => ausfuehren(async (monat, gilt) => {
    if (!rueck) return;
    const r = await aktion().planerVerbessernRueckgaengigAusfuehren(rueck.uebernahme);
    if (!gilt()) { fremderMonat("rueckgaengig", monat, r); return; }
    if (r.ok) {
      const d = r.daten;
      setRueckErgebnis({ anzahl: Number.isInteger(d.anzahl) ? d.anzahl : rueck.anzahl, zeitraum: d.zeitraum, ziel: zielVon(d.ziel), warnung: verbessernWarnungAnzeige(d.warnung, m) });
      setErgebnis(null); setAnsageArt("rueckErgebnis");
    } else setStatus(statusAus(r));
    setRueck(null);
    await ladeListe(monat);
  });

  const z = planerZustand(m.einstellungen, { freigegeben });
  /* Gesperrte Einträge (T0): Text der Kennung samt Folge; unbekannte Sperre: allgemein (nie die Rohkennung). */
  const eintraege = rueckListe.eintraege.map((e) => ({ ...e, ziel: zielVon(e.ziel), gesperrtText: e.gesperrt ? SPERRTEXT(e.gesperrt) : null, folgeText: e.gesperrt && Object.hasOwn(VERBESSERN_TEXTE.folge, e.gesperrt) ? VERBESSERN_TEXTE.folge[e.gesperrt] : null }));
  return <PlanerVerbessernAnsicht ym={ym} offen={offen} onOffen={() => setOffen((o) => !o)} erstellenGrund={vorschlagErstellenGrund(z)} beschaeftigt={beschaeftigt}
    liste={liste ? { zeilen, zaehler: liste.zaehler, grenze: liste.grenze, ziel: liste.ziel, wunsch: liste.wunsch } : null} auswahl={auswahl} geprueft={geprueft && geprueft.schluessel === schluessel ? geprueft : null}
    nbBestaetigt={nbBestaetigt} ergebnis={ergebnis} rueckErgebnis={rueckErgebnis} rueckListe={{ ...rueckListe, eintraege }} rueck={rueck} status={status}
    ansageArt={ansageArt} ergebnisRef={ergebnisKopf} rueckRef={rueckKopf} lauf={lauf} onBerechnungAbbrechen={abbrechenHier}
    onErstellen={erstellen} onToggle={umschalten} onAlle={() => waehle(zeilen.map((x) => x.index))} onKeine={() => waehle([])} onPruefen={pruefen}
    onNbBestaetigt={setNbBestaetigt} onBestaetigen={bestaetigen} onAblehnen={ablehnen} onVerwerfen={() => { verwerfen(); setStatus(null); setAnsageArt(null); }}
    onListeNeu={() => ladeListe(ym)} onRueckPruefen={rueckPruefen} onRueckBestaetigen={rueckBestaetigen} onRueckAbbrechen={() => setRueck(null)}
    zusatz={<PlanerUmsetzungen m={m} ym={ym} akt={akt} gesperrtGrund={vorschlagErstellenGrund(z)} />} />;
}
