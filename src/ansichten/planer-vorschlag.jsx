/* ==========================================================================
   PLANVORSCHLAG ÜBERNEHMEN UND ZURÜCKNEHMEN (WP-I7 Stufe 3, Oberfläche für Leitung und Planung)

   Ablauf (jeder Schritt ein ausdrücklicher Klick, nie automatisch, auch nicht im Modus „Automatisch“):
   1. „Vorschlag erstellen“ (Server: POST /api/planer-vorschlag). Ist der Planer per Notschalter gesperrt (PLANER_AN = false; seit 30.11.2026 true), ist der Knopf aus und
      sagt warum; ein Vorschlag entsteht dann nicht.
   2. Die vorgeschlagenen Einteilungen stehen als Liste mit je einer Auswahl (Namen nur hier, aus dem eigenen Bestand; die Antwort des
      Servers trägt nur Kennungen). Ausgewählt ist anfangs nichts. Offene Lücken und die Gründe abgelehnter Einteilungen stehen dabei.
   3. „Auswahl prüfen“: der Server prüft alles, ohne zu schreiben. Erst danach erscheint „Übernahme bestätigen“; jede Änderung der
      Auswahl nimmt die Prüfung zurück.
   4. „Übernahme bestätigen“ schreibt (ein Schreibvorgang am Server). Danach wird der Stand neu geladen. Es werden KEINE Beschäftigten
      benachrichtigt; die Planfreigabe bleibt ein eigener Schritt (der Text sagt das ausdrücklich).
   Zurücknehmen: die offenen Übernahmen des Monats stehen als Liste (Server: POST /api/planer-rueckgaengig-liste), auch bei
   ausgeschaltetem Planer. „Rückgängig“ zeigt zuerst die Prüfung samt Besetzungshinweis („nicht bewertbar“ ist nie „keine Lücke“),
   erst „Rücknahme bestätigen“ schreibt.
   Rechte: nur Leitung und Planung, nie Demo (planerRechte); entschieden wird am Server. Texte je Kennung: src/lib/planer-oberflaeche.js
   (VORSCHLAG_FEHLER), nie Servertexte oder Rohkennungen. Mehrfachklick: ein Knopf ist während der Anfrage aus, und die Aktionen
   (src/lib/planer-aktionen.js) senden nie zwei Anfragen zugleich.
   Barrierefrei: nur Bausteine mit Mindestgröße (Btn, Card), Zustände als Text, keine Farbe als einziger Träger, keine Inline-Stile. EINE ständig
   vorhandene Ansage-Region (role="status", zuerst leer) pro Fläche statt vieler Regionen, die samt Inhalt erst eingehängt werden; nach der
   Bestätigung (Übernahme, Rücknahme) bekommt die Ergebnisüberschrift den Fokus, weil der Knopf mit der Bestätigung verschwindet.
   Monatswechsel: ein Ergebnis gilt nur für den Monat, in dem die Anfrage gestartet wurde (ymRef); es wird nie in einen anderen Monat
   geschrieben. Eine bestätigte Übernahme oder Rücknahme, die erst nach dem Wechsel antwortet, wird ehrlich als solche gemeldet.
   Erfüllungsbericht (WP-I8): Die Antwort trägt zum Vorschlag einen Bericht (Zählwerte, offene Stellen; src/lib/planer-bericht.js). Er steht über der Liste,
   gehört zum Vorschlag und wird mit ihm verworfen (auch beim Monatswechsel); ohne Bericht steht der Grund da. „Erfüllt“ heißt: keine Befunde in den Einteilungen.
   ========================================================================== */
import { useState, useMemo, useEffect, useRef } from "react";
import { Card, Btn, Feldfehler } from "../ui/bausteine.jsx";
import { fKurz, DOW } from "../lib/datum.js";
import { dow } from "../regelwerk.js";
import { planerRechte, planerZustand, vorschlagErstellenGrund, vorschlagZeilen, ablehnungen, unterbesetztAnzeige, andererMonatHinweis, planerLaufText, VORSCHLAG_SPRINGER_IN } from "../lib/planer-oberflaeche.js";
import { berichtAnzeige, BERICHT_TEXTE, vorgabeErfuellungJeMonat, variantenVergleich } from "../lib/planer-bericht.js";
import { PlanerAbschnittHinweis, PlanerAbschnittFortsetzung, abschnittAusAntwort, abschnittVorschlagText, abschnittFortsetzungText } from "../komponenten/planer-abschnitt-hinweis.jsx";
import { PlanerBerichtKonflikte, PlanerVorgabenMonat, PlanerVariantenVergleich } from "../komponenten/planer-bericht-helfer.js";
import * as SP from "../speicher.js";
import { FEHLER_GRUENDE_TEXTE, istZeitfehler, strukturiertenFehlerText } from "./intelligence/fehler-meldungen.js";

export const PLANVORSCHLAG_KI_CREDITS = 8;

export const VORSCHLAG_TEXTE = Object.freeze({
  titel: "Planvorschlag übernehmen",
  hinweis: "Der Planer schlägt Einteilungen für offene Lücken dieses Monats vor. Nichts ändert sich, bevor Einteilungen ausdrücklich ausgewählt, geprüft und die Übernahme bestätigt ist; auch im Modus „Automatisch“ übernimmt der Planer nichts von selbst.",
  oeffnen: "Planvorschlag anzeigen",
  schliessen: "Planvorschlag ausblenden",
  erstellen: "Vorschlag erstellen",
  erstellenLaeuft: "Vorschlag wird erstellt …",
  erstellenVarianten: "Vorschlag mit Variantenvergleich erstellen",
  variantenHinweis: "Der Vergleich berechnet zwei weitere Varianten (wunschnah, möglichst stabil) nur zum Ansehen. Übernommen wird immer der Vorschlag selbst.",
  keiner: "Der Planer hat für diesen Monat keine Einteilung vorgeschlagen.",
  liste: "Vorgeschlagene Einteilungen",
  gesamt: "Einteilungen vorgeschlagen",
  offeneLuecken: "Offene Lücken nach diesem Vorschlag",
  offeneLueckenUnbekannt: "Offene Lücken nach diesem Vorschlag: nicht bewertbar",
  verfall: "Der Vorschlag gilt höchstens 24 Stunden und verfällt, sobald sich Plan oder Regeln ändern.",
  alle: "Alle auswählen",
  keine: "Keine auswählen",
  waehlen: "Auswählen",
  gewaehlt: "Ausgewählt",
  waehlenName: "Einteilung übernehmen",
  pruefen: "Auswahl prüfen",
  pruefenKeine: "Zum Prüfen mindestens eine Einteilung auswählen.",
  bestaetigen: "Übernahme bestätigen",
  bestaetigenHinweis: "Mit der Bestätigung werden genau diese Einteilungen in den Plan eingetragen. Beschäftigte werden dabei nicht benachrichtigt. Bis zum genannten Datum lässt sich die Übernahme zurücknehmen.",
  verwerfen: "Vorschlag verwerfen",
  laeuft: "Wird ausgeführt …",
  berechnungAbbrechen: "Berechnung abbrechen",   // B-4 Schritt 2: der Vorschlag rechnet im Hintergrund
  nichtMoeglich: "Nicht möglich",
  ergebnisTitel: "Übernahme gespeichert",
  keineMitteilung: "Es wurde keine Benachrichtigung an Beschäftigte versendet; die Planfreigabe bleibt ein eigener Schritt.",
  mitteilungUnklar: "Ob Beschäftigte benachrichtigt wurden, meldet der Server nicht eindeutig. Bitte nicht davon ausgehen.",
  monatFreigegeben: "Dieser Monat ist bereits für die Beschäftigten freigegeben: Sie sehen die Änderung, ohne darüber benachrichtigt worden zu sein.",
  verdraengt: "Hinweis: Dafür wurde der älteste gespeicherte Rücknahme-Datensatz verworfen; die dazugehörige frühere Übernahme lässt sich nicht mehr zurücknehmen.",
  rueckTitel: "Frühere Übernahmen zurücknehmen",
  rueckHinweis: "Eine Rücknahme stellt nur den Stand vor der Übernahme wieder her, solange die Einteilungen seitdem nicht verändert wurden. Sie ist auch möglich, wenn der Planer ausgeschaltet ist.",
  rueckLeer: "Für diesen Monat gibt es zurzeit nichts zurückzunehmen.",
  rueckLaden: "Die Liste wird geladen …",
  rueckNeu: "Liste neu laden",
  rueckgaengig: "Rückgängig",
  rueckPruefung: "Prüfung der Rücknahme",
  rueckBestaetigen: "Rücknahme bestätigen",
  rueckBestaetigenHinweis: "Mit der Bestätigung werden diese Einteilungen auf den Stand vor der Übernahme zurückgesetzt. Beschäftigte werden dabei nicht benachrichtigt.",
  abbrechen: "Abbrechen",
  rueckErgebnisTitel: "Rücknahme gespeichert",
  luecken: "Nach der Rücknahme fehlt Besetzung",
  keineLuecke: "Für die betroffenen Tage und Dienste entsteht durch die Rücknahme keine Besetzungslücke.",
  nichtBewertbar: "Nicht bewertbar: Ob nach der Rücknahme Besetzungslücken entstehen, ließ sich nicht prüfen. Das ist nicht dasselbe wie „keine Lücke“.",
  fehlt: "fehlt",
  qualFehlt: "Qualifikation fehlt",
  voraussetzungen: "Was für diesen Monat fehlt",
  fehlerAllgemein: "Die Anfrage konnte nicht ausgeführt werden. Es wurde nichts bestätigt. Bitte den Plan neu laden und prüfen.",
  erklaerungKnopf: "Erklärung vom Server anfordern",
  erklaerungLaeuft: "Erklärung wird geladen …",
  erklaerungKiKnopf: `KI-Erklärung erstellen (${PLANVORSCHLAG_KI_CREDITS} Credits)`,
  erklaerungKiBestaetigung: `Die KI-Erklärung verbraucht bis zu ${PLANVORSCHLAG_KI_CREDITS} Credits. Bitte ausdrücklich freigeben, um fortzufahren.`,
  erklaerungKiFreigeben: `Mit ${PLANVORSCHLAG_KI_CREDITS} Credits freigeben`,
  erklaerungKiAbbrechen: "Abbrechen",
  erklaerungKiRueckfall: "Die KI-Erklärung ist derzeit nicht verfügbar. Es wird die deterministische Server-Erklärung angezeigt.",
  erklaerungTransparenz: "KI-gestützter Entwurf · nicht veröffentlicht · rechtlich nicht geprüft · keine Personenbewertung.",
  erklaerungOk: "Server-Erklärung geladen.",
  erklaerungAus: "Die Planvorschlag-Erklärung ist derzeit nicht freigeschaltet.",
  erklaerungVerboten: "Die Planvorschlag-Erklärung ist für diese Rolle oder diesen Tarif nicht freigeschaltet.", erklaerungKontingent: FEHLER_GRUENDE_TEXTE.kontingent,
  erklaerungUngueltig: "Der Bericht konnte vom Server nicht geprüft werden. Bitte den Vorschlag neu erstellen.",
  erklaerungVoruebergehend: "Die Erklärung ist vorübergehend nicht verfügbar. Bitte in einigen Sekunden noch einmal versuchen.",
  erklaerungZuViele: "Zu viele Anfragen in kurzer Zeit. Bitte kurz warten.",
  erklaerungFehler: "Die Erklärung konnte nicht geladen werden. Bitte später noch einmal versuchen.",
});

/** Ruft POST /api/planvorschlag-erklaerung fail-closed auf; liefert niemals erfundene Erfolge. */
export async function planvorschlagErklaerungHolen(anfrage, laden = SP.planvorschlagErklaerungLaden, opt = null) {
  if (!anfrage || typeof anfrage !== "object" || !anfrage.bericht) {
    return { ergebnis: null, meldung: VORSCHLAG_TEXTE.erklaerungFehler };
  }
  try {
    const freigabe = opt && typeof opt === "object" && Number.isInteger(opt.creditsFreigabe)
      && opt.creditsFreigabe >= 0 && opt.creditsFreigabe <= 40
      ? opt.creditsFreigabe
      : undefined;
    const r = freigabe !== undefined ? await laden(anfrage, { creditsFreigabe: freigabe }) : await laden(anfrage);
    if (r && r.status === 200 && r.daten && r.daten.ok === true) {
      const z = r.daten.zusammenfassung;
      const hatKi = Boolean(
        z && z.verfuegbar === true && typeof z.text === "string" && z.text.trim()
        && z.kennzeichnung && z.kennzeichnung.kiGestuetzt === true
        && z.kennzeichnung.entwurf === true && z.kennzeichnung.veroeffentlicht === false,
      );
      return {
        ergebnis: r.daten,
        meldung: freigabe !== undefined && freigabe > 0 && !hatKi ? VORSCHLAG_TEXTE.erklaerungKiRueckfall : VORSCHLAG_TEXTE.erklaerungOk,
      };
    }
    const strukt = r ? strukturiertenFehlerText(r, r.status, { aus: VORSCHLAG_TEXTE.erklaerungAus, verboten: VORSCHLAG_TEXTE.erklaerungVerboten, kontingent: VORSCHLAG_TEXTE.erklaerungKontingent, zuViele: VORSCHLAG_TEXTE.erklaerungZuViele }) : null;
    if (strukt) return { ergebnis: null, meldung: strukt };
    if (r && r.status === 400) return { ergebnis: null, meldung: VORSCHLAG_TEXTE.erklaerungUngueltig };
    if (r && (r.status === 503 || r.status === 504)) return { ergebnis: null, meldung: VORSCHLAG_TEXTE.erklaerungVoruebergehend };
    return { ergebnis: null, meldung: VORSCHLAG_TEXTE.erklaerungFehler };
  } catch (err) {
    if (istZeitfehler(err)) return { ergebnis: null, meldung: VORSCHLAG_TEXTE.erklaerungVoruebergehend };
    return { ergebnis: null, meldung: VORSCHLAG_TEXTE.erklaerungFehler };
  }
}

function variantenFuerErklaerung(variantenRoh) {
  if (!Array.isArray(variantenRoh)) return [];
  const gesehen = new Set();
  const aus = [];
  for (const v of variantenRoh) {
    if (!v || typeof v !== "object" || (v.schluessel !== "wunschnah" && v.schluessel !== "stabil")) continue;
    if (gesehen.has(v.schluessel)) continue;
    gesehen.add(v.schluessel);
    aus.push({
      schluessel: v.schluessel,
      ...(v.bericht !== undefined ? { bericht: v.bericht } : {}),
      ...(v.berichtGrund !== undefined ? { berichtGrund: v.berichtGrund } : {}),
    });
  }
  return aus;
}

export function PlanvorschlagErklaerungBereich({ state = null, disabled = false, onLaden = null, onKiOffen = null, onKiFreigeben = null }) {
  if (typeof onLaden !== "function") return null;
  const T = VORSCHLAG_TEXTE;
  const ladenLaeuft = Boolean(state && state.busy);
  const busy = Boolean(disabled || ladenLaeuft);
  const kiOffen = Boolean(state && state.kiOffen);
  const ergebnis = state && state.ergebnis;
  const meldung = (state && state.meldung) || "";
  const hatKi = Boolean(
    ergebnis && ergebnis.zusammenfassung && ergebnis.zusammenfassung.verfuegbar === true
    && typeof ergebnis.zusammenfassung.text === "string" && ergebnis.zusammenfassung.text.trim()
    && ergebnis.zusammenfassung.kennzeichnung && ergebnis.zusammenfassung.kennzeichnung.kiGestuetzt === true
    && ergebnis.zusammenfassung.kennzeichnung.entwurf === true
    && ergebnis.zusammenfassung.kennzeichnung.veroeffentlicht === false,
  );
  const kannKi = Boolean(typeof onKiOffen === "function" && typeof onKiFreigeben === "function" && !hatKi);
  return (
    <section aria-label={T.erklaerungKnopf} data-testid="planvorschlag-erklaerung">
      <p>
        <Btn size="sm" kind="quiet" disabled={busy} data-testid="planvorschlag-erklaerung-laden" onClick={onLaden}>
          {T.erklaerungKnopf}
        </Btn>
        {kannKi && !kiOffen && (
          <>{" "}<Btn size="sm" kind="quiet" disabled={busy} data-testid="planvorschlag-ki-anfordern" onClick={() => onKiOffen(true)}>
            {T.erklaerungKiKnopf}
          </Btn></>
        )}
      </p>
      {kannKi && kiOffen && (
        <div role="group" aria-label={T.erklaerungKiKnopf} data-testid="planvorschlag-ki-bestaetigung">
          <p>{T.erklaerungKiBestaetigung}</p>
          <Btn size="sm" disabled={busy} data-testid="planvorschlag-ki-freigeben" onClick={onKiFreigeben}>
            {T.erklaerungKiFreigeben}
          </Btn>{" "}
          <Btn size="sm" kind="quiet" disabled={busy} onClick={() => onKiOffen(false)}>
            {T.erklaerungKiAbbrechen}
          </Btn>
        </div>
      )}
      <div role="status" aria-live="polite">
        {ladenLaeuft ? <p>{T.erklaerungLaeuft}</p> : (meldung ? <p>{meldung}</p> : null)}
        {ergebnis && Array.isArray(ergebnis.erklaerung) && ergebnis.erklaerung.length > 0 && (
          <ul>{ergebnis.erklaerung.map((s, i) => <li key={i}>{String(s)}</li>)}</ul>
        )}
        {ergebnis && ergebnis.zusammenfassung && ergebnis.zusammenfassung.verfuegbar === false && typeof ergebnis.zusammenfassung.text === "string" && (
          <p>{ergebnis.zusammenfassung.text}</p>
        )}
        {hatKi && (
          <div>
            <p>{ergebnis.zusammenfassung.text}</p>
            <p data-testid="planvorschlag-ki-transparenz">{T.erklaerungTransparenz}</p>
          </div>
        )}
      </div>
    </section>
  );
}

/** „Do 03.12.“ — Wochentag und Tag, damit die Liste ohne Kalender lesbar ist. */
const tagText = (d) => `${DOW[dow(d)]} ${fKurz(d)}`;
/** „07.01.2027“. */
const datumLang = (d) => `${fKurz(d)}${String(d).slice(0, 4)}`;
const zeitraumText = (z) => (z && z.von && z.bis ? (z.von === z.bis ? tagText(z.von) : `${tagText(z.von)} bis ${tagText(z.bis)}`) : "");
const einteilungen = (n) => `${n} ${n === 1 ? "Einteilung" : "Einteilungen"}`;

/** Besetzungshinweis nach einer Rücknahme als ein Satz (für die Ansage): Lücken, keine Lücke oder nicht bewertbar (nie „keine“ bei unbekannt). */
function besetzungSatz(u, m) {
  const T = VORSCHLAG_TEXTE;
  const a = unterbesetztAnzeige(u, m);
  if (a.zustand === "nicht_bewertbar") return T.nichtBewertbar;
  if (a.zustand === "keine") return T.keineLuecke;
  return `${T.luecken}: ${a.zeilen.map((z) => `${tagText(z.datum)} ${z.dienstName}`).join("; ")}.`;
}
/** Dasselbe sichtbar (bei Lücken als Liste). */
function Besetzung({ u, m }) {
  const T = VORSCHLAG_TEXTE;
  const a = unterbesetztAnzeige(u, m);
  if (a.zustand === "nicht_bewertbar") return <p>{T.nichtBewertbar}</p>;
  if (a.zustand === "keine") return <p>{T.keineLuecke}</p>;
  return <><p><strong>{T.luecken}:</strong></p>
    <ul aria-label={T.luecken}>
      {a.zeilen.map((z) => <li key={`${z.datum}|${z.dienstName}`}>{tagText(z.datum)} · {z.dienstName}: {[z.fehlt > 0 ? `${z.fehlt} ${T.fehlt}` : "", z.qualFehlt ? T.qualFehlt : "", z.quoteFehlt > 0 ? (z.quoteFehlt === 1 ? "1 Fachkraft fehlt zur Quote" : `${z.quoteFehlt} Fachkräfte fehlen zur Quote`) : ""].filter(Boolean).join(", ")}</li>)}
    </ul></>;
}

/** Der Erfüllungsbericht (Anzeigeform aus berichtAnzeige): Rangfolge als nummerierte Liste, Status als Text, offene Stellen als Liste mit Wo, Warum, Wegen. */
function Erfuellungsbericht({ b }) {
  const T = BERICHT_TEXTE;
  return <section aria-labelledby="planer-bericht-titel" data-testid="planer-bericht">
    <h3 id="planer-bericht-titel">{T.titel}</h3>
    {!b.verfuegbar ? <p>{b.text}</p> : <>
      <p>{T.hinweis}</p>{Array.isArray(b.erklaerung) && b.erklaerung.length > 0 && <ul data-testid="planer-erklaerung">{b.erklaerung.map((s, i) => <li key={i}>{String(s)}</li>)}</ul>}
      {b.massgeblich && <p><strong>{T.massgeblich}: {b.massgeblich.name} ({b.massgeblich.statusText})</strong></p>}
      <p><strong>{b.erstesProblem ? `${T.erstesProblem}: ${b.erstesProblem.name} (${b.erstesProblem.statusText})` : T.keinProblem}</strong></p>
      <h4>{T.kategorienTitel}</h4>
      <ol aria-label={T.kategorienTitel}>
        {b.kategorien.map((k) => <li key={k.kategorie}>
          <strong>{k.name}: {k.statusText}</strong>{k.massgeblich ? ` – ${T.massgeblich}` : ""}{k.erstesProblem ? ` – ${T.erstesProblem}` : ""}
          {k.hinweis && <p>{k.hinweis}</p>}
          {k.zeilen.map((z, i) => <p key={i}>{z}</p>)}
        </li>)}
      </ol>
      <h4>{T.konflikteTitel}</h4>
      {b.notizen.map((n, i) => <p key={i}>{n}</p>)}
      {b.konflikte.length === 0 ? (
        <p>{T.keineKonflikte}</p>
      ) : (
        <PlanerBerichtKonflikte
          konflikte={b.konflikte}
          texte={T}
        />
      )}
    </>}
  </section>;
}

/**
 * Nur die Darstellung (Eigenschaften statt Zustand, damit sie ohne Browser prüfbar ist).
 * `vorschlag`: null oder { zeilen: vorschlagZeilen(...), offen: Zahl | null }; `auswahl`: Vorschlags-Indizes; `geprueft`: null oder { anzahl };
 * `abgelehnt`: [{ index, text }]; `ergebnis` / `rueckErgebnis`: Rückmeldung nach dem Speichern; `liste`: { zustand: "laden" | "fertig" | "fehler",
 * eintraege, text }; `rueck`: null oder { uebernahme, anzahl, unterbesetzt }; `status`: null oder { ok, text, punkte? }.
 * `bericht`: null oder die Anzeigeform des Erfüllungsberichts (berichtAnzeige; gehört zum Vorschlag).
 * `ansageArt`: was die Ansage-Region gerade sagt ("vorschlag" | "geprueft" | "ergebnis" | "rueckPruefung" | "rueckErgebnis" | "status" | null);
 * `ergebnisRef` / `rueckRef`: Referenzen auf die Ergebnisüberschriften (Fokus nach der Bestätigung).
 */
export function PlanerVorschlagAnsicht({ m, ym, offen = false, onOffen = () => {}, erstellenGrund = null, beschaeftigt = false,
  vorschlag = null, bericht = null, auswahl = [], geprueft = null, abgelehnt = [], ergebnis = null, rueckErgebnis = null,
  liste = { zustand: "laden", eintraege: [], text: "" }, rueck = null, status = null, ansageArt = null, ergebnisRef = null, rueckRef = null,
  onErstellen = () => {}, onErstellenVarianten = null, vorgaben = null, varianten = null, erklaerungState = null, onErklaerungLaden = null, onErklaerungKiOffen = null, onErklaerungKiFreigeben = null, onToggle = () => {}, onAlle = () => {}, onKeine = () => {}, onPruefen = () => {}, onBestaetigen = () => {}, onVerwerfen = () => {},
  onListeNeu = () => {}, onRueckPruefen = () => {}, onRueckBestaetigen = () => {}, onRueckAbbrechen = () => {}, lauf = null, onBerechnungAbbrechen = () => {} }) {
  const T = VORSCHLAG_TEXTE;
  const monat = `${ym.slice(5, 7)}/${ym.slice(0, 4)}`;
  const gewaehlt = new Set(auswahl);
  const grund = (i) => { const a = abgelehnt.find((x) => x.index === i); return a ? a.text : null; };
  const mitteilung = ergebnis && (ergebnis.versandt === false ? T.keineMitteilung : T.mitteilungUnklar);
  /* Die Sätze stehen sichtbar und (je nach Schritt) einmal in der Ansage-Region. */
  const vorSatz = vorschlag ? `${einteilungen(vorschlag.zeilen.length)} vorgeschlagen.` : "";
  const offenSatz = vorschlag ? (vorschlag.offen === null ? T.offeneLueckenUnbekannt : `${T.offeneLuecken}: ${vorschlag.offen}`) : "";
  const gepSatz = geprueft ? `Geprüft: ${einteilungen(geprueft.anzahl)} können übernommen werden. Bisher wurde nichts geändert.` : "";
  const ergSatz = ergebnis ? `${T.ergebnisTitel}: ${einteilungen(ergebnis.anzahl)}${zeitraumText(ergebnis.zeitraum) ? ` (${zeitraumText(ergebnis.zeitraum)})` : ""}.` : "";
  const fristSatz = ergebnis && ergebnis.rueckgaengigBis ? `Zurücknehmen ist möglich bis ${datumLang(ergebnis.rueckgaengigBis)}.` : "";
  const rueckPSatz = rueck ? `${T.rueckPruefung}: ${einteilungen(rueck.anzahl)} werden auf den Stand vor der Übernahme zurückgesetzt. Bisher wurde nichts geändert.` : "";
  const rueckESatz = rueckErgebnis ? `${T.rueckErgebnisTitel}: ${einteilungen(rueckErgebnis.anzahl)}${zeitraumText(rueckErgebnis.zeitraum) ? ` (${zeitraumText(rueckErgebnis.zeitraum)})` : ""}.` : "";
  const ansage = ({ vorschlag: `${abschnittVorschlagText(vorschlag && vorschlag.abschnitt)}${vorSatz} ${offenSatz}`, geprueft: gepSatz, ergebnis: `${fristSatz} ${mitteilung}${abschnittFortsetzungText(ergebnis)}`, status: status && status.ok ? status.text : "",
    rueckPruefung: `${rueckPSatz} ${rueck ? besetzungSatz(rueck.unterbesetzt, m) : ""}`,
    rueckErgebnis: `Beschäftigte wurden dabei nicht benachrichtigt. ${rueckErgebnis ? besetzungSatz(rueckErgebnis.unterbesetzt, m) : ""}` })[ansageArt] || "";
  return (
    <Card still className="planer-panel" data-testid="planer-vorschlag" role="region" aria-label={`${T.titel}, ${monat}`}>
      <h2 className="abschnitt-titel" id="planer-vorschlag-titel">{T.titel}</h2>
      <div className="nurLeser" role="status" aria-live="polite" aria-atomic="true" data-testid="planer-vorschlag-ansage">{ansage.replace(/\s+/g, " ").trim()}</div>
      <p>{T.hinweis}</p>
      <Btn size="sm" kind="quiet" aria-expanded={offen} aria-controls="planer-vorschlag-inhalt" onClick={onOffen}>{offen ? T.schliessen : T.oeffnen}</Btn>
      {offen && <div id="planer-vorschlag-inhalt">
        <section aria-label={T.erstellen}>
          <Btn kind="primary" disabled={!!erstellenGrund || beschaeftigt} onClick={onErstellen}>{beschaeftigt ? T.laeuft : T.erstellen}</Btn>
          {onErstellenVarianten && <>{" "}<Btn size="sm" kind="quiet" disabled={!!erstellenGrund || beschaeftigt} onClick={onErstellenVarianten}>{T.erstellenVarianten}</Btn></>}
          {onErstellenVarianten && <p>{T.variantenHinweis}</p>}
          {erstellenGrund && <p>{erstellenGrund}</p>}
          {lauf && <p role="status" data-testid="planer-vorschlag-lauf">{lauf}{" "}<Btn size="sm" kind="quiet" onClick={onBerechnungAbbrechen}>{T.berechnungAbbrechen}</Btn></p>}
        </section>

        {bericht && <Erfuellungsbericht b={bericht} />}
        {bericht && bericht.verfuegbar && (
          <PlanvorschlagErklaerungBereich
            state={erklaerungState}
            disabled={beschaeftigt}
            onLaden={onErklaerungLaden}
            onKiOffen={onErklaerungKiOffen}
            onKiFreigeben={onErklaerungKiFreigeben}
          />
        )}
        {bericht && bericht.verfuegbar && vorgaben && <PlanerVorgabenMonat modell={vorgaben} />}
        {varianten && <PlanerVariantenVergleich vergleich={varianten} />}

        {vorschlag && <section aria-label={T.liste}><PlanerAbschnittHinweis abschnitt={vorschlag.abschnitt} />
          <p><strong>{vorSatz}</strong>{" "}{offenSatz}</p>
          <p>{T.verfall}</p>
          <p><Btn size="sm" kind="quiet" disabled={beschaeftigt} onClick={onAlle}>{T.alle}</Btn>{" "}
            <Btn size="sm" kind="quiet" disabled={beschaeftigt} onClick={onKeine}>{T.keine}</Btn>{" "}
            {auswahl.length} von {vorschlag.zeilen.length} ausgewählt</p>
          <ul aria-label={T.liste}>
            {vorschlag.zeilen.map((z) => <li key={z.index}>
              {tagText(z.datum)} · {z.personName}: {z.dienstName}{z.einheitName ? ` (${VORSCHLAG_SPRINGER_IN} ${z.einheitName})` : ""}{" "}
              <Btn size="sm" kind={gewaehlt.has(z.index) ? "primary" : "quiet"} aria-pressed={gewaehlt.has(z.index)} disabled={beschaeftigt}
                aria-label={`${gewaehlt.has(z.index) ? T.gewaehlt : T.waehlen} (${T.waehlenName}): ${z.personName}, ${tagText(z.datum)}, ${z.dienstName}`} onClick={() => onToggle(z.index)}>
                {gewaehlt.has(z.index) ? T.gewaehlt : T.waehlen}</Btn>
              {grund(z.index) && <p>{T.nichtMoeglich}: {grund(z.index)}.</p>}
            </li>)}
          </ul>
          <p><Btn kind={geprueft ? "quiet" : "primary"} disabled={beschaeftigt || auswahl.length === 0} onClick={onPruefen}>{T.pruefen}</Btn>{" "}
            <Btn size="sm" kind="quiet" disabled={beschaeftigt} onClick={onVerwerfen}>{T.verwerfen}</Btn></p>
          {auswahl.length === 0 && <p>{T.pruefenKeine}</p>}
          {geprueft && <>
            <p><strong>{gepSatz}</strong></p>
            <p>{T.bestaetigenHinweis}</p>
            <Btn kind="primary" disabled={beschaeftigt} onClick={onBestaetigen}>{T.bestaetigen}</Btn>
          </>}
        </section>}

        {ergebnis && <section aria-label={T.ergebnisTitel}>
          <h3 tabIndex={-1} ref={ergebnisRef}>{ergSatz}</h3>
          <p>{fristSatz}</p>
          <p>{mitteilung}</p>
          {ergebnis.planFreigegeben === true && <p>{T.monatFreigegeben}</p>}
          {ergebnis.verdraengt > 0 && <p>{T.verdraengt}</p>}<PlanerAbschnittFortsetzung ergebnis={ergebnis} disabled={beschaeftigt || !!erstellenGrund} onNaechster={onErstellen} />
        </section>}

        {status && (status.ok ? <p>{status.text}</p> : <Feldfehler text={status.text} />)}
        {status && Array.isArray(status.punkte) && status.punkte.length > 0 && <>
          <p><strong>{T.voraussetzungen}</strong></p>
          <ul aria-label={T.voraussetzungen}>{status.punkte.map((p) => <li key={p}>{p}</li>)}</ul></>}

        <section aria-label={T.rueckTitel}>
          <h3>{T.rueckTitel}</h3>
          <p>{T.rueckHinweis}</p>
          {liste.zustand === "laden" && <p>{T.rueckLaden}</p>}
          {liste.zustand === "fehler" && <><Feldfehler text={liste.text} /><Btn size="sm" kind="quiet" disabled={beschaeftigt} onClick={onListeNeu}>{T.rueckNeu}</Btn></>}
          {liste.zustand === "fertig" && liste.eintraege.length === 0 && <p>{T.rueckLeer}</p>}
          {liste.zustand === "fertig" && liste.eintraege.length > 0 && <ul aria-label={T.rueckTitel}>
            {liste.eintraege.map((e) => <li key={e.uebernahme}>
              {einteilungen(e.anzahl)}, {zeitraumText({ von: e.von, bis: e.bis })}; zurücknehmbar bis {datumLang(e.rueckgaengigBis)}{" "}
              <Btn size="sm" kind="quiet" disabled={beschaeftigt} aria-label={`${T.rueckgaengig}: ${einteilungen(e.anzahl)}, ${zeitraumText({ von: e.von, bis: e.bis })}`}
                onClick={() => onRueckPruefen(e.uebernahme)}>{T.rueckgaengig}</Btn>
              {rueck && rueck.uebernahme === e.uebernahme && <div>
                <p><strong>{rueckPSatz}</strong></p>
                <Besetzung u={rueck.unterbesetzt} m={m} />
                <p>{T.rueckBestaetigenHinweis}</p>
                <Btn kind="primary" disabled={beschaeftigt} onClick={onRueckBestaetigen}>{T.rueckBestaetigen}</Btn>{" "}
                <Btn size="sm" kind="quiet" disabled={beschaeftigt} onClick={onRueckAbbrechen}>{T.abbrechen}</Btn>
              </div>}
            </li>)}
          </ul>}
          {rueckErgebnis && <div>
            <h4 tabIndex={-1} ref={rueckRef}>{rueckESatz}</h4>
            <p>Beschäftigte wurden dabei nicht benachrichtigt.</p>
            <Besetzung u={rueckErgebnis.unterbesetzt} m={m} />
          </div>}
        </section>
      </div>}
    </Card>
  );
}

/** Eine einzelne Absage als Anzeige: Text und die Voraussetzungen (nur ihr Text, nie die Kennung) bei „nicht planungsreif“. */
const statusAus = (r) => ({ ok: false, text: r.text,
  punkte: r.code === "nicht-planungsreif" && r.daten && Array.isArray(r.daten.voraussetzungen)
    ? r.daten.voraussetzungen.map((v) => (v && typeof v.text === "string" ? v.text.replace(/\s+/g, " ").trim().slice(0, 200) : "")).filter(Boolean).slice(0, 10) : [] });

/**
 * Die Fläche im Monatsplan: nur Leitung und Planung (nicht Demo), nur mit den Aktionen aus src/lib/planer-aktionen.js. Gerechnet und gefragt
 * wird erst nach dem Öffnen. `startOffen` und `freigegeben` nur für Prüfungen (Vorgabe: zu bzw. die globale Freigabe des Planers).
 * @param {{ m: any, ym: string, sitz: any, akt: any, startOffen?: boolean, freigegeben?: boolean }} p
 */
export function PlanerVorschlag({ m, ym, sitz, akt, startOffen = false, freigegeben }) {
  const [offen, setOffen] = useState(startOffen === true);
  const [vorschlag, setVorschlag] = useState(null);   // { id, eintraege, offen }
  const [auswahl, setAuswahl] = useState([]);
  const [geprueft, setGeprueft] = useState(null);     // { schluessel, anzahl }
  const [abgelehnt, setAbgelehnt] = useState([]);
  const [ergebnis, setErgebnis] = useState(null);
  const [rueckErgebnis, setRueckErgebnis] = useState(null);
  const [liste, setListe] = useState({ zustand: "laden", eintraege: [], text: "" });
  const [rueck, setRueck] = useState(null);
  const [status, setStatus] = useState(null);
  const [beschaeftigt, setBeschaeftigt] = useState(false);
  const [lauf, setLauf] = useState(null);   // Stand der Berechnung im Hintergrund (Text), nur während des Erstellens
  const [ansageArt, setAnsageArt] = useState(null);   // was die eine Ansage-Region gerade sagt
  const [erklaerungState, setErklaerungState] = useState({ busy: false, kiOffen: false, ergebnis: null, meldung: "" });
  const erklaerungNr = useRef(0);
  const sperre = useRef(false);        // Mehrfachklick: steht vor dem ersten await, anders als der Zustand
  const zaehler = useRef(0);           // veraltete Antworten der Liste verwerfen
  const aktRef = useRef(akt);
  aktRef.current = akt;
  const rechnetHier = useRef(false);   // läuft gerade die Berechnung DIESER Fläche? (nur dann bricht ein Monatswechsel sie ab)
  const abbrechenHier = () => { if (rechnetHier.current && aktRef.current && typeof aktRef.current.planerBerechnungAbbrechen === "function") aktRef.current.planerBerechnungAbbrechen(); };
  const ymRef = useRef(ym);            // der Monat, der jetzt angezeigt wird: nach jedem await prüfen, ob die Anfrage noch zu ihm gehört
  ymRef.current = ym;
  const epoche = useRef(0);            // zählt jeden Monatswechsel: Dez → Jan → Dez während einer Anfrage ist nicht derselbe Stand wie davor
  const ergebnisKopf = useRef(null);   // Fokus nach der Bestätigung: der Bestätigungsknopf verschwindet
  const rueckKopf = useRef(null);
  const demo = !!sitz && (sitz.demo === true || (SP.zugangsdaten() || {}).demo === true);
  const rechte = planerRechte(sitz, { demo });
  /* Übernehmen und Zurücknehmen dürfen dieselben Rollen wie Anheften (Leitung, Planung, nie Demo; die Prüfung vergleicht beide Listen). */
  const zeigen = !!m && rechte.sehen && rechte.anheften && !!akt && typeof akt.planerVorschlagErzeugen === "function";

  const erklaerungZurueck = () => { erklaerungNr.current += 1; setErklaerungState({ busy: false, kiOffen: false, ergebnis: null, meldung: "" }); };
  const alleZurueck = () => { erklaerungZurueck(); setVorschlag(null); setAuswahl([]); setGeprueft(null); setAbgelehnt([]); setErgebnis(null); setRueckErgebnis(null); setRueck(null); setStatus(null); setAnsageArt(null);
    setListe({ zustand: "laden", eintraege: [], text: "" }); };
  useEffect(() => { epoche.current += 1; alleZurueck(); return abbrechenHier; }, [ym]);   // ein Vorschlag gilt für genau einen Monat; Monatswechsel und Verlassen beenden die eigene Berechnung
  useEffect(() => { if (ergebnis && ergebnisKopf.current) ergebnisKopf.current.focus(); }, [ergebnis]);
  useEffect(() => { if (rueckErgebnis && rueckKopf.current) rueckKopf.current.focus(); }, [rueckErgebnis]);

  /** Die Liste der offenen Rücknahmen für `monat`; gilt nur, solange dieser Monat noch angezeigt wird (nie die Liste eines anderen Monats). */
  const ladeListe = async (monat) => {
    if (ymRef.current !== monat) return;
    const mein = ++zaehler.current;
    setListe((l) => ({ ...l, zustand: "laden" }));
    let r;
    try { r = await aktRef.current.planerRueckgaengigListe(monat); } catch { r = { ok: false, text: VORSCHLAG_TEXTE.fehlerAllgemein }; }
    if (mein !== zaehler.current || ymRef.current !== monat) return;
    setListe(r.ok ? { zustand: "fertig", eintraege: r.daten.eintraege.filter((e) => e && typeof e.uebernahme === "string" && Number.isInteger(e.anzahl)), text: "" }
      : { zustand: "fehler", eintraege: [], text: r.text });
  };
  useEffect(() => { if (zeigen && offen) ladeListe(ym); }, [zeigen, offen, ym]); // laden beim Öffnen und beim Monatswechsel

  const zeilen = useMemo(() => (vorschlag ? vorschlagZeilen(m, vorschlag.eintraege) : []), [vorschlag, m]);
  const berichtRoh = vorschlag ? vorschlag.bericht : (status && status.bericht) || null;   // Bericht und Vorschlag haben dieselbe Lebensdauer
  const holeErklaerung = async (opt = null) => {
    if (sperre.current || !berichtRoh || !berichtRoh.bericht || demo) return;
    const meins = ++erklaerungNr.current;
    const monat = ym, ep = epoche.current, gilt = () => ymRef.current === monat && epoche.current === ep && erklaerungNr.current === meins;
    const variantenPayload = variantenFuerErklaerung(berichtRoh.varianten);
    const anfrage = {
      bericht: berichtRoh.bericht,
      ...(variantenPayload.length ? { varianten: variantenPayload } : {}),
      ym: monat,
    };
    const istKi = Boolean(opt && typeof opt === "object" && Number.isInteger(opt.creditsFreigabe) && opt.creditsFreigabe > 0);
    setErklaerungState((prev) => ({ busy: true, kiOffen: false, ergebnis: istKi ? prev.ergebnis : null, meldung: "" }));
    const r = await planvorschlagErklaerungHolen(anfrage, SP.planvorschlagErklaerungLaden, opt);
    if (gilt()) setErklaerungState((prev) => ({ busy: false, kiOffen: false, ergebnis: r.ergebnis !== null || !istKi ? r.ergebnis : prev.ergebnis, meldung: r.meldung }));
  };
  const berichtModell = useMemo(() => (berichtRoh ? berichtAnzeige(berichtRoh.bericht, berichtRoh.grund, m, ym, vorschlag ? vorschlag.eintraege : null) : null), [berichtRoh, m, ym, vorschlag]);
  /* 54-F13: Erfüllung je Vorgabe und Monat sowie der Variantenvergleich — nur aus dem Bericht dieses Vorschlags (und seiner Varianten), nur Zählwerte. */
  const vorgabenModell = useMemo(() => (berichtRoh && berichtRoh.bericht ? vorgabeErfuellungJeMonat(berichtRoh.bericht, m, ym) : null), [berichtRoh, m, ym]);
  const variantenModell = useMemo(() => (berichtRoh && berichtRoh.bericht && Array.isArray(berichtRoh.varianten) && berichtRoh.varianten.length
    ? variantenVergleich([{ schluessel: "ausgewogen", bericht: berichtRoh.bericht, grund: berichtRoh.grund },
      ...berichtRoh.varianten.map((v) => ({ schluessel: v && v.schluessel, bericht: v && v.bericht, grund: v && v.berichtGrund }))], m, ym) : null), [berichtRoh, m, ym]);
  if (!zeigen) return null;
  const sortiert = [...auswahl].sort((a, b) => a - b);
  const schluessel = sortiert.join(",");

  /** `fn(monat, gilt)`: `monat` ist der Monat beim Klick, `gilt()` sagt, ob er noch angezeigt wird und seitdem nicht gewechselt wurde (sonst das Ergebnis nicht in diese Fläche schreiben). */
  const ausfuehren = async (fn) => {
    if (sperre.current) return;
    sperre.current = true; setBeschaeftigt(true); setStatus(null); setAnsageArt(null);
    const monat = ym, ep = epoche.current, gilt = () => ymRef.current === monat && epoche.current === ep;
    try { await fn(monat, gilt); } catch { if (gilt()) setStatus({ ok: false, text: VORSCHLAG_TEXTE.fehlerAllgemein }); } finally { sperre.current = false; setBeschaeftigt(false); }
  };
  /** Eine bestätigte Übernahme oder Rücknahme antwortet erst nach dem Monatswechsel: ehrlich melden, nichts in die neue Fläche eintragen. */
  const fremderMonat = (art, monat, r) => {
    const hier = ymRef.current === monat;   // Rückkehr in denselben Monat: der Stand und die Liste sind inzwischen neu, die Liste wurde vor dem Ergebnis gelesen
    const h = andererMonatHinweis(art, monat, r, hier); setStatus(h); setAnsageArt(h.ok ? "status" : null);
    if (hier) ladeListe(monat);
  };
  const planerAktion = () => aktRef.current;

  const erstellen = (mitVarianten = false) => ausfuehren(async (monat, gilt) => {
    erklaerungZurueck(); setErgebnis(null); setRueckErgebnis(null); setGeprueft(null); setAbgelehnt([]); setRueck(null);
    rechnetHier.current = true;
    let r;
    try { r = await planerAktion().planerVorschlagErzeugen(monat, { fortschritt: (f) => { if (gilt()) setLauf(planerLaufText(f)); }, ...(mitVarianten === true ? { varianten: true } : {}) }); }
    finally { rechnetHier.current = false; setLauf(null); }
    if (!gilt()) return;   // anderer Monat: am Plan hat sich nichts geändert, der Vorschlag verfällt am Server
    erklaerungZurueck();
    if (!r.ok) { setVorschlag(null); setAuswahl([]); setStatus(statusAus(r)); return; }
    const d = r.daten;
    const n = Array.isArray(d.eintraege) ? d.eintraege.length : 0;
    const bericht = { bericht: d.bericht, grund: d.berichtGrund, erklaerung: d.erklaerung, varianten: Array.isArray(d.varianten) ? d.varianten : null };   // gehört zu diesem Vorschlag und fällt mit ihm weg
    if (!d.vorschlag || n === 0) {
      setVorschlag(null); setAuswahl([]);
      setAnsageArt("status");
      setStatus({ ok: true, text: `${abschnittVorschlagText(abschnittAusAntwort(d))}${VORSCHLAG_TEXTE.keiner} ${Number.isInteger(d.offen) ? `${VORSCHLAG_TEXTE.offeneLuecken}: ${d.offen}.` : VORSCHLAG_TEXTE.offeneLueckenUnbekannt + "."}`, bericht });
      return;
    }
    setVorschlag({ id: d.vorschlag, eintraege: d.eintraege, offen: Number.isInteger(d.offen) ? d.offen : null, bericht, abschnitt: abschnittAusAntwort(d) });
    setAuswahl([]); setAnsageArt("vorschlag");
  });
  const waehle = (neu) => { setAuswahl(neu); setGeprueft(null); setAbgelehnt([]); setStatus(null); setAnsageArt(null); };
  const umschalten = (i) => waehle(auswahl.includes(i) ? auswahl.filter((x) => x !== i) : [...auswahl, i]);
  const pruefen = () => ausfuehren(async (monat, gilt) => {
    if (!vorschlag || !sortiert.length) return;
    const r = await planerAktion().planerAuswahlPruefen(vorschlag.id, sortiert);
    if (!gilt()) return;   // die Prüfung schreibt nichts und gehört zum anderen Monat
    if (r.ok) { setGeprueft({ schluessel, anzahl: Number.isInteger(r.daten.anzahl) ? r.daten.anzahl : sortiert.length }); setAbgelehnt([]); setAnsageArt("geprueft"); return; }
    setGeprueft(null);
    setAbgelehnt(ablehnungen(r.daten && r.daten.abgelehnt, sortiert));
    setStatus(statusAus(r));
    if (r.verbraucht) { erklaerungZurueck(); setVorschlag(null); setAuswahl([]); }
  });
  const bestaetigen = () => ausfuehren(async (monat, gilt) => {
    if (!vorschlag || !geprueft || geprueft.schluessel !== schluessel) return;   // nur genau die geprüfte Auswahl
    const r = await planerAktion().planerUebernehmen(vorschlag.id, sortiert);   // die Aktion lädt den Stand bei Erfolg und bei unklarem Ausgang selbst neu
    if (!gilt()) { fremderMonat("uebernahme", monat, r); return; }   // geschrieben sein kann es trotzdem: nie still verwerfen
    if (r.ok) {
      const d = r.daten, mt = d.mitteilungen && typeof d.mitteilungen === "object" ? d.mitteilungen : {};
      setErgebnis({ anzahl: Number.isInteger(d.anzahl) ? d.anzahl : sortiert.length, zeitraum: d.zeitraum, rueckgaengigBis: typeof d.rueckgaengigBis === "string" ? d.rueckgaengigBis : null,
        verdraengt: Number.isInteger(d.rueckgaengigVerdraengt) ? d.rueckgaengigVerdraengt : 0, versandt: mt.versandt, planFreigegeben: mt.planFreigegeben === true, fortsetzung: !!(vorschlag.abschnitt && vorschlag.abschnitt.fortsetzungMoeglich) });
      erklaerungZurueck(); setVorschlag(null); setAuswahl([]); setGeprueft(null); setAbgelehnt([]); setRueckErgebnis(null); setAnsageArt("ergebnis");
    } else {
      if (r.code !== "schreiben-fehlgeschlagen") setGeprueft(null);   // nur nach „nichts geschrieben, später noch einmal“ bleibt die Prüfung stehen
      setAbgelehnt(ablehnungen(r.daten && r.daten.abgelehnt, sortiert));
      setStatus(statusAus(r));
      if (r.verbraucht) { erklaerungZurueck(); setVorschlag(null); setAuswahl([]); }
    }
    await ladeListe(monat);   // auch bei unklarem Ausgang: die Liste zeigt, ob der Datensatz entstanden ist
  });
  const rueckPruefen = (id) => ausfuehren(async (monat, gilt) => {
    setRueck(null); setRueckErgebnis(null);
    const r = await planerAktion().planerRueckgaengigPruefen(id);
    if (!gilt()) return;   // nur geprüft, nichts geschrieben
    if (r.ok) { setRueck({ uebernahme: id, anzahl: Number.isInteger(r.daten.anzahl) ? r.daten.anzahl : 0, unterbesetzt: Object.hasOwn(r.daten, "unterbesetzt") ? r.daten.unterbesetzt : null }); setAnsageArt("rueckPruefung"); return; }
    setStatus(statusAus(r));
    await ladeListe(monat);
  });
  const rueckBestaetigen = () => ausfuehren(async (monat, gilt) => {
    if (!rueck) return;
    const r = await planerAktion().planerRueckgaengigAusfuehren(rueck.uebernahme);
    if (!gilt()) { fremderMonat("rueckgaengig", monat, r); return; }
    if (r.ok) {
      const d = r.daten;
      setRueckErgebnis({ anzahl: Number.isInteger(d.anzahl) ? d.anzahl : rueck.anzahl, zeitraum: d.zeitraum, unterbesetzt: Object.hasOwn(d, "unterbesetzt") ? d.unterbesetzt : null });
      setErgebnis(null); setAnsageArt("rueckErgebnis");
    } else setStatus(statusAus(r));
    setRueck(null);
    await ladeListe(monat);
  });

  const z = planerZustand(m.einstellungen, { freigegeben });
  return <PlanerVorschlagAnsicht m={m} ym={ym} offen={offen} onOffen={() => setOffen((o) => !o)} erstellenGrund={vorschlagErstellenGrund(z)} beschaeftigt={beschaeftigt}
    vorschlag={vorschlag ? { zeilen, offen: vorschlag.offen, abschnitt: vorschlag.abschnitt } : null} bericht={berichtModell && { ...berichtModell, erklaerung: berichtRoh.erklaerung }} auswahl={auswahl} geprueft={geprueft && geprueft.schluessel === schluessel ? geprueft : null}
    abgelehnt={abgelehnt} ergebnis={ergebnis} rueckErgebnis={rueckErgebnis} liste={liste} rueck={rueck} status={status}
    ansageArt={ansageArt} ergebnisRef={ergebnisKopf} rueckRef={rueckKopf} lauf={lauf} onBerechnungAbbrechen={abbrechenHier}
    onErstellen={() => erstellen(false)} onErstellenVarianten={() => erstellen(true)} vorgaben={vorgabenModell} varianten={variantenModell}
    erklaerungState={erklaerungState}
    onErklaerungLaden={!demo && berichtRoh && berichtRoh.bericht ? () => holeErklaerung() : null}
    onErklaerungKiOffen={(offenNeu) => setErklaerungState((st) => ({ ...st, kiOffen: offenNeu === true }))}
    onErklaerungKiFreigeben={() => holeErklaerung({ creditsFreigabe: PLANVORSCHLAG_KI_CREDITS })}
    onToggle={umschalten} onAlle={() => waehle(zeilen.map((x) => x.index))} onKeine={() => waehle([])} onPruefen={pruefen}
    onBestaetigen={bestaetigen} onVerwerfen={() => { erklaerungZurueck(); setVorschlag(null); setAuswahl([]); setGeprueft(null); setAbgelehnt([]); setStatus(null); setAnsageArt(null); }}
    onListeNeu={() => ladeListe(ym)} onRueckPruefen={rueckPruefen} onRueckBestaetigen={rueckBestaetigen} onRueckAbbrechen={() => setRueck(null)} />;
}
