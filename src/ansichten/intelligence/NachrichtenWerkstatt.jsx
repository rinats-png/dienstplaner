/* ==========================================================================
   NACHRICHTEN-WERKSTATT (WP-I30 Rest, F5) — Karte für Planung und Leitung

   Zeigt den ENTWURF einer Mitteilung an Beschäftigte (server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs) und die Liste der Personen,
   die angesprochen werden dürfen. Die Karte SENDET NICHTS: der Entwurf lässt sich bearbeiten und kopieren; jede Mitteilung verfasst und verschickt
   ein Mensch über die bestehenden Wege. Bei Tagesvorlagen sind die Empfänger ALLE Beschäftigten der Einheit, nicht nur die Eingeteilten
   (das steht deutlich da).

   N1  Nur Leitung und Planung bekommen etwas gerendert; jede andere Rolle null (kein Platzhalter, auch kein Wort dazu).
   N2  Die Karte fragt zuerst den Server (status); ohne `verfuegbar: true` wird nichts gezeigt, auch nicht bei Fehler oder Zwischenzustand.
   N3  Gezeigt wird nur, was der Server liefert; die Herkunftskennzeichnung (V-P18) steht so da, wie der Server sie nennt, und wird nach einer
       eigenen Änderung des Textes zu „… und manuell bearbeitet“ (herkunft.mjs, dieselbe Funktion wie am Server). Ohne Modelltext kommt das Wort „KI“
       in dieser Datei nicht vor.
   N4  Texte nur als Text (React-Escaping), keine Links, kein Roh-HTML; umbrechender Text, nichts Klickbares kleiner als 24 px.
   N5  Kein console.*, kein Netz in dieser Datei: die Abrufe stehen in speicher.js; Kopieren nur auf Knopfdruck.
   N6  Eine Mitteilung der Absenderin an Beschäftigte entsteht nicht hier: es gibt keinen Versand-Knopf.
   ========================================================================== */
import { useCallback, useEffect, useRef, useState } from "react";
import { Btn, Inp, Sel, Field } from "../../ui/bausteine.jsx";
import { werkstattStatus, werkstattLaden, zugangsdaten } from "../../speicher.js";
import { FEHLER_GRUENDE_TEXTE, istZeitfehler, strukturiertenFehlerText } from "./fehler-meldungen.js";

export const istDemoWerkstatt = () => {
  try { return typeof zugangsdaten === "function" && zugangsdaten()?.demo === true; } catch { return false; }
};
import { herkunftKennzeichnung } from "../../../server/lib/intelligence/herkunft.mjs";
import {
  UEBERSETZUNG_HINWEIS,
  UEBERSETZUNG_MODELL_HINWEIS,
  UEBERSETZUNG_PRUEFSTAND,
  spracheAufloesen,
} from "../../../server/lib/intelligence/funktionen/nachrichten-sprachen.mjs";

export const WERKSTATT_ROLLEN = Object.freeze(["leitung", "planer"]);
export const FREMDSPRACHEN_HINWEISE = Object.freeze({
  en: Object.freeze({
    label: "English",
    entwurfLabel: "Draft (not reviewed)",
    hinweis: "This is a pre-formulated draft translation and has not been reviewed by a qualified speaker. Please have a qualified speaker review it before sending.",
    modellHinweis: "This draft translation was automatically generated and has not been reviewed by a qualified speaker. Please have a qualified speaker review it before sending.",
  }),
  pl: Object.freeze({
    label: "Polski",
    entwurfLabel: "Wersja robocza (niesprawdzona)",
    hinweis: "To tłumaczenie zostało wstępnie sformułowane i nie zostało sprawdzone przez osobę, dla której ten język jest ojczysty, ani przez inną wykwalifikowaną osobę. Prosimy o weryfikację przed wysłaniem.",
    modellHinweis: "To tłumaczenie zostało wygenerowane automatycznie i nie zostało sprawdzone przez osobę, dla której ten język jest ojczysty, ani przez inną wykwalifikowaną osobę. Prosimy o weryfikację przed wysłaniem.",
  }),
  tr: Object.freeze({
    label: "Türkçe",
    entwurfLabel: "Taslak (kontrol edilmedi)",
    hinweis: "Bu çeviri önceden hazırlanmıştır ve bu dili ana dili olarak konuşan veya yetkin bir kişi tarafından kontrol edilmemiştir. Göndermeden önce lütfen kontrol ettirin.",
    modellHinweis: "Bu çeviri otomatik olarak oluşturulmuştur ve bu dili ana dili olarak konuşan veya yetkin bir kişi tarafından kontrol edilmemiştir. Göndermeden önce lütfen kontrol ettirin.",
  }),
});
export const WERKSTATT_TEXTE = Object.freeze({
  titel: "Nachricht entwerfen",
  einfuehrung: "Wähle eine Vorlage oder schreibe Stichworte. Du bekommst einen Textentwurf und siehst, wen die Nachricht erreichen würde. Es wird nichts gesendet.",
  vorlage: "Vorlage", vorlageWahl: "Bitte wählen", datum: "Tag", monat: "Monat", dienstart: "Dienst", einheit: "Bereich", stichworte: "Stichworte (kurz, ohne Namen und ohne Gesundheitsangaben)",
  sprache: "Sprache", knopf: "Entwurf erstellen", wartet: "Wird erstellt …", wahl: "Bitte wählen",
  entwurf: "Entwurf", betreff: "Betreff", text: "Text", empfaenger: "Wer die Nachricht erreichen würde", keineEmpfaenger: "Niemand",
  tagesvorlage: "Bei einem Tag und einem Bereich sind das alle Beschäftigten des Bereichs, nicht nur die Eingeteilten.",
  gekuerzt: "Die Liste ist gekürzt.", nichtGesendet: "Nichts wurde gesendet. Die Nachricht verfasst und verschickt ein Mensch.",
  kopieren: "Text kopieren", kopiert: "Kopiert.", kopierenFehler: "Kopieren nicht möglich. Bitte den Text im Feld markieren und manuell kopieren.", original: "Deutsche Fassung",
  entwurfUngeprueft: "Dieser Entwurf ist nicht geprüft und nicht veröffentlicht. Bitte vor dem Versand prüfen.",
  pruefstandOffen: "Prüfstand: noch nicht fachlich geprüft und nicht muttersprachlich freigegeben.",
  uebersetzungFehlt: "Eine Übersetzung ist für eigene Stichworte derzeit nicht verfügbar; gezeigt wird die deutsche Fassung.",
  freitextUebersetzungVorab: "Eigene Stichworte werden nur automatisch übersetzt, wenn die automatische Übersetzung aktiviert und verfügbar ist; sonst bleibt die deutsche Fassung erhalten.",
  entwurfVeraltet: "Die Sprache wurde geändert. Bitte den Entwurf neu erstellen.",
  eingabe: "Bitte eine Vorlage und die verlangten Angaben wählen oder Stichworte schreiben (3 bis 200 Zeichen).",
  kontingent: FEHLER_GRUENDE_TEXTE.kontingent,
  keineBerechtigung: "Diese Funktion steht für deine Rolle oder deinen Tarif derzeit nicht zur Verfügung.",
  nichtVerfuegbar: "Diese Funktion ist derzeit nicht freigeschaltet oder pausiert.",
  nichtVerarbeitbar: "Die Anfrage konnte nicht verarbeitet werden. Bitte die Angaben prüfen und erneut versuchen.",
  zuViele: "Zu viele Anfragen in kurzer Zeit. Bitte kurz warten.",
  zeitueberschreitung: "Der Dienst ist gerade nicht erreichbar oder hat zu lange gebraucht. Bitte gleich noch einmal versuchen.",
  fehler: "Der Entwurf konnte nicht erstellt werden. Bitte noch einmal versuchen.",
  entwurfTag: "Dieser Zeitraum ist im Dienstplan noch nicht veröffentlicht. Eine Nachricht an Beschäftigte dazu ist erst nach der Veröffentlichung möglich.",
  vergangen: "Dieser Tag liegt in der Vergangenheit. Dazu wird keine Nachricht entworfen.",
});
const RAHMEN = { border: "1px solid var(--v4-line-soft)", background: "var(--v4-flaeche-still)", borderRadius: "var(--v4-r-klein)", padding: 12, maxWidth: "100%", boxSizing: "border-box", overflowWrap: "anywhere" };
const FELD_STIL = { minWidth: 0 };
const EINGABE_STIL = { width: "100%", maxWidth: "100%", boxSizing: "border-box" };
const KNOPF_STIL = { maxWidth: "100%", whiteSpace: "normal" };
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
const text = (w) => (typeof w === "string" ? w : "");
const SPRACHEN = Object.freeze({ de: "Deutsch", en: "Englisch", pl: "Polnisch", tr: "Türkisch" });

/** Wohlgeformte Anfrage aus den Eingaben, sonst null (der Server prüft ohnehin alles noch einmal). */
export function werkstattAnfrage(vorlage, parameter, e) {
  if (!vorlage || typeof vorlage !== "object" || typeof vorlage.id !== "string" || !Array.isArray(vorlage.parameter) || !e || typeof e !== "object") return null;
  const a = { vorlage: vorlage.id };
  for (const p of vorlage.parameter) {
    const w = typeof e[p] === "string" ? e[p].trim() : "";
    if (!w) return null;
    if (p === "datum" && !TAG.test(w)) return null;
    if (p === "monat" && !MONAT.test(w)) return null;
    if (p === "stichworte" && ([...w].length < ((parameter && parameter.min) || 3) || [...w].length > ((parameter && parameter.max) || 200))) return null;
    a[p] = w;
  }
  if (e.sprache && e.sprache !== "de") a.sprache = e.sprache;
  return a;
}

/** Nur ein ausdrückliches „ja“ des Servers zeigt die Karte; Fehler, Zwischenzustände und alles andere heißen: nichts zeigen. */
export const werkstattFrei = (s) => !!s && typeof s === "object" && s.verfuegbar === true && Array.isArray(s.vorlagen);

/** Bildet HTTP-Fehlercodes und Zeitüberschreitungen verständlich auf deutsche Meldungen ab (ohne Rohcodes oder Budgets). */
export function werkstattFehlerText(antwort, fehlerObj = null) {
  if (istZeitfehler(fehlerObj)) {
    return WERKSTATT_TEXTE.zeitueberschreitung;
  }
  const status = antwort && typeof antwort.status === "number" ? antwort.status : 0;
  /* Aktuelle Server-Routen melden Credit-Sperren mit 404; 402 und strukturierte Codes (z. B. KI_KONTINGENT) bleiben kompatibel abgebildet. */
  const strukt = strukturiertenFehlerText(antwort, status, {
    zuViele: WERKSTATT_TEXTE.zuViele,
    kontingent: WERKSTATT_TEXTE.kontingent,
    verboten: WERKSTATT_TEXTE.keineBerechtigung,
    aus: WERKSTATT_TEXTE.nichtVerfuegbar,
  });
  if (strukt) return strukt;
  if (status === 400) return WERKSTATT_TEXTE.eingabe;
  if (status === 422) return WERKSTATT_TEXTE.nichtVerarbeitbar;
  if (status === 503 || status === 504) return WERKSTATT_TEXTE.zeitueberschreitung;
  return WERKSTATT_TEXTE.fehler;
}

/** Fragt den Entwurf ab. Gibt { ergebnis, meldung } zurück: nach 200 mit Entwurf oder Ablehnung das Ergebnis, sonst ein Satz in Worten. */
export async function werkstattAusfuehren(anfrage, laden) {
  if (!anfrage) return { ergebnis: null, meldung: WERKSTATT_TEXTE.eingabe };
  try {
    const r = await laden(anfrage);
    if (r && r.status === 200 && r.daten && typeof r.daten === "object" && (r.daten.status === "ok" || r.daten.status === "abgelehnt")) return { ergebnis: r.daten, meldung: "" };
    return { ergebnis: null, meldung: werkstattFehlerText(r) };
  } catch (e) { return { ergebnis: null, meldung: werkstattFehlerText(null, e) }; }
}

/** Prüft fail-closed, ob eine Antwort eine gültige Modell-Kennzeichnung für einen unveröffentlichten Entwurf trägt. */
const modellKennzeichnungGueltig = (e) => !!e && typeof e === "object"
  && !!e.modell && typeof e.modell === "object" && !Array.isArray(e.modell) && e.modell.status === "fertig"
  && !!e.modell.kennzeichnung && typeof e.modell.kennzeichnung === "object" && !Array.isArray(e.modell.kennzeichnung)
  && e.modell.kennzeichnung.kiGestuetzt === true
  && e.modell.kennzeichnung.entwurf === true
  && e.modell.kennzeichnung.veroeffentlicht !== true;

/** Gemeinsames fail-closed-Prädikat für einen aktuellen, gültigen Freitext-Modellentwurf (geteilt von WerkstattFormular und WerkstattEntwurf). */
export function hatGueltigeModellUebersetzung(ergebnis, eingabenSprache) {
  if (!ergebnis || typeof ergebnis !== "object") return false;
  const entwurfVeraltet = eingabenSprache !== undefined
    && ergebnis.status === "ok"
    && spracheAufloesen(ergebnis.sprache) !== spracheAufloesen(eingabenSprache);
  return !entwurfVeraltet
    && ergebnis.status === "ok"
    && !!ergebnis.vorlage && typeof ergebnis.vorlage === "object" && ergebnis.vorlage.id === "freitext"
    && !!ergebnis.entwurf && typeof ergebnis.entwurf === "object" && !Array.isArray(ergebnis.entwurf)
    && !!ergebnis.uebersetzung && typeof ergebnis.uebersetzung === "object" && !Array.isArray(ergebnis.uebersetzung)
    && ergebnis.uebersetzung.status === "modell"
    && modellKennzeichnungGueltig(ergebnis);
}

/** Der Entwurf, die Herkunft und die Empfänger; `bearbeitet` und `onText` gehören dem Behälter. */
export function WerkstattEntwurf({ rolle, ergebnis, bearbeitetText, onText, onKopieren, kopiert, kopierFehler = false }) {
  if (!WERKSTATT_ROLLEN.includes(rolle)) return null;
  const e = ergebnis;
  if (!e || typeof e !== "object") return null;
  if (e.status === "abgelehnt") return <p role="status">{text(e.text) || WERKSTATT_TEXTE.fehler}</p>;
  if (e.status !== "ok" || !e.entwurf || typeof e.entwurf !== "object") return null;
  const modellFertig = !!e.modell && typeof e.modell === "object" && e.modell.status === "fertig";
  if (modellFertig && !modellKennzeichnungGueltig(e)) {
    return <p role="status">{WERKSTATT_TEXTE.fehler}</p>;
  }
  const modellKenn = modellFertig ? e.modell.kennzeichnung : null;
  const uebersObj = e.uebersetzung && typeof e.uebersetzung === "object" ? e.uebersetzung : null;
  const uebersNichtVerfuegbar = !!uebersObj && uebersObj.status === "nicht_verfuegbar";
  const uebersModellRoh = !!uebersObj && uebersObj.status === "modell";
  const uebersModell = hatGueltigeModellUebersetzung(e);
  const fremdSpracheRoh = spracheAufloesen(e.sprache);
  const fremdSprache = !uebersNichtVerfuegbar && Object.prototype.hasOwnProperty.call(FREMDSPRACHEN_HINWEISE, fremdSpracheRoh)
    ? fremdSpracheRoh
    : undefined;
  const fremdInfo = fremdSprache ? FREMDSPRACHEN_HINWEISE[fremdSprache] : null;
  const aktuell = typeof bearbeitetText === "string" ? bearbeitetText : text(e.entwurf.text);
  const bearbeitet = aktuell !== text(e.entwurf.text);
  const uebersGeprueft = !bearbeitet && uebersObj && fremdInfo
    && !!e.vorlage && typeof e.vorlage === "object" && e.vorlage.id !== "freitext"
    && uebersObj.status === "vorformuliert"
    && !modellFertig
    && !uebersModell && !uebersModellRoh && !uebersNichtVerfuegbar
    ? uebersObj.geprueft === true && UEBERSETZUNG_PRUEFSTAND.geprueft === true
    : false;
  const uebersMuttersprachlich = uebersGeprueft && uebersObj && fremdInfo
    && !modellFertig
    && !uebersModell && !uebersModellRoh && !uebersNichtVerfuegbar
    ? uebersObj.muttersprachlichFreigegeben === true && UEBERSETZUNG_PRUEFSTAND.muttersprachlichFreigegeben === true
    : false;
  const standardHinweis = uebersModell ? UEBERSETZUNG_MODELL_HINWEIS : UEBERSETZUNG_HINWEIS;
  const uebersHinweis = uebersNichtVerfuegbar
    ? WERKSTATT_TEXTE.uebersetzungFehlt
    : (fremdInfo || uebersObj
      ? (!uebersGeprueft ? standardHinweis : UEBERSETZUNG_PRUEFSTAND.hinweis)
      : "");
  const fremdHinweisText = fremdInfo ? (uebersModell ? fremdInfo.modellHinweis : fremdInfo.hinweis) : "";
  const h = e.herkunft && typeof e.herkunft === "object" ? herkunftKennzeichnung({ herkunft: e.herkunft.herkunft, bearbeitet }) : null;
  const liste = Array.isArray(e.empfaenger) ? e.empfaenger : [];
  const tagesvorlage = !!e.vorlage && ["schichtwechsel", "planaenderung", "dienstbeginn_erinnerung"].includes(e.vorlage.id);
  return (
    <div style={{ maxWidth: "100%", overflowWrap: "anywhere" }}>
      <h4 style={{ margin: "10px 0 4px" }}>
        {WERKSTATT_TEXTE.entwurf}
        {fremdInfo ? <> — <span lang={fremdSprache}>{uebersGeprueft ? fremdInfo.label : `${fremdInfo.label} · ${fremdInfo.entwurfLabel}`}</span></> : null}
      </h4>
      <p><strong>{WERKSTATT_TEXTE.betreff}:</strong> <span lang={fremdSprache}>{text(e.entwurf.betreff)}</span></p>
      <Field label={WERKSTATT_TEXTE.text}>
        <textarea className="inp" rows={6} lang={fremdSprache} style={{ width: "100%", boxSizing: "border-box" }} value={aktuell} onChange={(ev) => onText && onText(ev.target.value)} />
      </Field>
      {h && h.text ? <p role="note">{h.text}</p> : null}
      {modellFertig && modellKenn.geprueft !== true ? <p role="note">{WERKSTATT_TEXTE.entwurfUngeprueft}</p> : null}
      {uebersHinweis ? (
        <div
          role="note"
          data-uebersetzung-geprueft={fremdInfo ? String(uebersGeprueft) : undefined}
          data-muttersprachlich-freigegeben={fremdInfo ? String(uebersMuttersprachlich) : undefined}
        >
          <p lang="de">{uebersHinweis}{fremdInfo && !uebersGeprueft ? ` ${WERKSTATT_TEXTE.pruefstandOffen}` : ""}</p>
          {fremdInfo && !uebersGeprueft ? <p lang={fremdSprache}>{fremdHinweisText}</p> : null}
        </div>
      ) : null}
      {e.original && typeof e.original === "object" ? <details><summary style={{ minHeight: 24, padding: "4px 0", cursor: "pointer" }}>{WERKSTATT_TEXTE.original}</summary><p lang="de">{text(e.original.betreff)}</p><p lang="de">{text(e.original.text)}</p></details> : null}
      <Btn style={KNOPF_STIL} onClick={() => onKopieren && onKopieren(aktuell)}>{WERKSTATT_TEXTE.kopieren}</Btn>
      {kopierFehler || kopiert
        ? <span role="status" aria-live="polite"> {kopierFehler ? WERKSTATT_TEXTE.kopierenFehler : WERKSTATT_TEXTE.kopiert}</span>
        : null}
      <h4 style={{ margin: "10px 0 4px" }}>{WERKSTATT_TEXTE.empfaenger}</h4>
      {tagesvorlage ? <p>{WERKSTATT_TEXTE.tagesvorlage}</p> : null}
      {liste.length === 0 ? <p>{WERKSTATT_TEXTE.keineEmpfaenger}</p> : (
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {liste.map((p, i) => <li key={`${text(p && p.personId)}|${i}`}>{text(p && p.name)}</li>)}
        </ul>)}
      {e.gekuerzt === true ? <p>{WERKSTATT_TEXTE.gekuerzt}</p> : null}
      <p>{WERKSTATT_TEXTE.nichtGesendet}</p>
    </div>);
}

const nameVon = (x) => text(x && (x.name || x.kurz)) || text(x && x.id);

/** Die Eingaben und das Ergebnis; ohne eigenen Zustand (der Behälter NachrichtenWerkstattKarte hält ihn). */
export function WerkstattFormular({ rolle, katalog, einheiten, dienstarten, eingaben, busy, meldung, ergebnis, bearbeitetText, kopiert, kopierFehler = false, onEingabe, onLos, onText, onKopieren }) {
  if (!WERKSTATT_ROLLEN.includes(rolle)) return null;
  const vorlagen = Array.isArray(katalog && katalog.vorlagen) ? katalog.vorlagen : [];
  const vorlage = vorlagen.find((v) => v && v.id === eingaben.vorlage) || null;
  const sprachen = Array.isArray(katalog && katalog.sprachen) ? katalog.sprachen.filter((s) => typeof s === "string" && Object.prototype.hasOwnProperty.call(SPRACHEN, s)) : ["de"];
  const auswahlFremd = sprachen.includes(eingaben.sprache) && Object.prototype.hasOwnProperty.call(FREMDSPRACHEN_HINWEISE, eingaben.sprache)
    ? eingaben.sprache
    : null;
  const auswahlInfo = auswahlFremd ? FREMDSPRACHEN_HINWEISE[auswahlFremd] : null;
  const auswahlFreitext = eingaben.vorlage === "freitext";
  const manuellGeaendert = typeof bearbeitetText === "string" && bearbeitetText !== ergebnis?.entwurf?.text;
  const katalogGeprueft = !manuellGeaendert && !auswahlFreitext && UEBERSETZUNG_PRUEFSTAND.geprueft === true;
  const entwurfVeraltet = !!ergebnis && typeof ergebnis === "object" && ergebnis.status === "ok"
    && spracheAufloesen(ergebnis.sprache) !== spracheAufloesen(eingaben.sprache);
  const hatModellUebersetzung = hatGueltigeModellUebersetzung(ergebnis, eingaben.sprache);
  const liste = (a) => (Array.isArray(a) ? a.filter((x) => x && (typeof x.id === "string" || typeof x.id === "number")) : []);
  const braucht = (p) => !!vorlage && Array.isArray(vorlage.parameter) && vorlage.parameter.includes(p);
  return (
    <section aria-label={WERKSTATT_TEXTE.titel} style={RAHMEN}>
      <h3 style={{ marginTop: 0 }}>{WERKSTATT_TEXTE.titel}</h3>
      <p>{WERKSTATT_TEXTE.einfuehrung}</p>
      <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(min(180px, 100%), 1fr))", marginBottom: 10 }}>
        <Field label={WERKSTATT_TEXTE.vorlage} style={FELD_STIL}>
          <Sel style={EINGABE_STIL} value={eingaben.vorlage} onChange={(ev) => onEingabe("vorlage", ev.target.value)}>
            <option value="">{WERKSTATT_TEXTE.vorlageWahl}</option>
            {vorlagen.map((v) => <option key={text(v.id)} value={text(v.id)}>{text(v.titel)}</option>)}
          </Sel>
        </Field>
        {braucht("datum") ? <Field label={WERKSTATT_TEXTE.datum} style={FELD_STIL}><Inp style={EINGABE_STIL} type="date" value={eingaben.datum} onChange={(ev) => onEingabe("datum", ev.target.value)} /></Field> : null}
        {braucht("monat") ? <Field label={WERKSTATT_TEXTE.monat} style={FELD_STIL}><Inp style={EINGABE_STIL} type="month" value={eingaben.monat} onChange={(ev) => onEingabe("monat", ev.target.value)} /></Field> : null}
        {braucht("dienstart") ? (
          <Field label={WERKSTATT_TEXTE.dienstart} style={FELD_STIL}>
            <Sel style={EINGABE_STIL} value={eingaben.dienstart} onChange={(ev) => onEingabe("dienstart", ev.target.value)}>
              <option value="">{WERKSTATT_TEXTE.wahl}</option>
              {liste(dienstarten).map((d) => <option key={String(d.id)} value={String(d.id)}>{nameVon(d)}</option>)}
            </Sel>
          </Field>) : null}
        {braucht("einheit") ? (
          <Field label={WERKSTATT_TEXTE.einheit} style={FELD_STIL}>
            <Sel style={EINGABE_STIL} value={eingaben.einheit} onChange={(ev) => onEingabe("einheit", ev.target.value)}>
              <option value="">{WERKSTATT_TEXTE.wahl}</option>
              {liste(einheiten).filter((x) => !x.pool).map((x) => <option key={String(x.id)} value={String(x.id)}>{nameVon(x)}</option>)}
            </Sel>
          </Field>) : null}
        {braucht("stichworte") ? (
          <Field label={WERKSTATT_TEXTE.stichworte} style={FELD_STIL}>
            <textarea className="inp" rows={3} maxLength={200} style={EINGABE_STIL} value={eingaben.stichworte} onChange={(ev) => onEingabe("stichworte", ev.target.value)} />
          </Field>) : null}
        {sprachen.length > 1 ? (
          <Field label={WERKSTATT_TEXTE.sprache} style={FELD_STIL}>
            <Sel style={EINGABE_STIL} value={eingaben.sprache} onChange={(ev) => onEingabe("sprache", ev.target.value)}>
              {sprachen.map((s) => <option key={s} value={s}>{SPRACHEN[s]}</option>)}
            </Sel>
          </Field>) : null}
      </div>
      {auswahlInfo ? (
        <div
          role="note"
          data-sprache-auswahl={auswahlFremd}
          data-uebersetzung-geprueft={String(katalogGeprueft)}
          data-muttersprachlich-freigegeben={String(katalogGeprueft && UEBERSETZUNG_PRUEFSTAND.muttersprachlichFreigegeben === true)}
        >
          {katalogGeprueft && <p lang="de">{UEBERSETZUNG_PRUEFSTAND.hinweis}</p>}
          {!katalogGeprueft && auswahlFreitext && !hatModellUebersetzung ? (
            <>
              <p lang="de">{WERKSTATT_TEXTE.freitextUebersetzungVorab} {WERKSTATT_TEXTE.pruefstandOffen}</p>
              <p lang={auswahlFremd}>{`${auswahlInfo.label} · ${auswahlInfo.entwurfLabel}`}</p>
            </>
          ) : null}
          {!katalogGeprueft && !(auswahlFreitext && !hatModellUebersetzung) ? (
            <>
              <p lang="de">{auswahlFreitext ? UEBERSETZUNG_MODELL_HINWEIS : UEBERSETZUNG_HINWEIS} {WERKSTATT_TEXTE.pruefstandOffen}</p>
              <p lang={auswahlFremd}>{`${auswahlInfo.label} · ${auswahlInfo.entwurfLabel}: ${auswahlFreitext ? auswahlInfo.modellHinweis : auswahlInfo.hinweis}`}</p>
            </>
          ) : null}
        </div>
      ) : null}
      <Btn style={KNOPF_STIL} onClick={onLos} disabled={busy}>{WERKSTATT_TEXTE.knopf}</Btn>
      <p role="status" aria-live="polite">{busy ? WERKSTATT_TEXTE.wartet : meldung}</p>
      {entwurfVeraltet
        ? <p role="status" data-entwurf-veraltet="true">{WERKSTATT_TEXTE.entwurfVeraltet}</p>
        : <WerkstattEntwurf rolle={rolle} ergebnis={ergebnis} bearbeitetText={bearbeitetText} kopiert={kopiert} kopierFehler={kopierFehler} onText={onText} onKopieren={onKopieren} />}
    </section>);
}

const LEER = { vorlage: "", datum: "", monat: "", dienstart: "", einheit: "", stichworte: "", sprache: "de" };

/* --------------------------------------------------------------------------
   Karte (Einhängepunkt Prioritäten). Nein, unklar oder Fehler des Status heißt: nichts zeigen, auch keinen Platzhalter.
   `einheiten`, `dienstarten`: aus der Sicht der Rolle (sitz.mandant); mehr kennt die Oberfläche nicht.
   -------------------------------------------------------------------------- */
export function NachrichtenWerkstattKarte({ rolle, einheiten, dienstarten, status = werkstattStatus, laden = werkstattLaden }) {
  const [katalog, setKatalog] = useState(null);
  const [eingaben, setEingaben] = useState(LEER);
  const [busy, setBusy] = useState(false);
  const [antwort, setAntwort] = useState(null);
  const [meldung, setMeldung] = useState("");
  const [bearbeitet, setBearbeitet] = useState(null);
  const [kopiert, setKopiert] = useState(false);
  const [kopierFehler, setKopierFehler] = useState(false);
  const aktiv = useRef(true);
  const laufIdRef = useRef(0);
  const kopierIdRef = useRef(0);
  const textAendern = useCallback((wert) => {
    kopierIdRef.current += 1;
    setBearbeitet(wert);
    setKopiert(false);
    setKopierFehler(false);
  }, []);
  useEffect(() => {
    aktiv.current = true;
    if (istDemoWerkstatt()) return () => { aktiv.current = false; laufIdRef.current += 1; };
    /* Andere Rollen fragen den Server gar nicht erst. */
    if (WERKSTATT_ROLLEN.includes(rolle)) status().then((s) => { if (aktiv.current && werkstattFrei(s)) setKatalog(s); }).catch(() => {});
    return () => { aktiv.current = false; laufIdRef.current += 1; };
  }, [status, rolle]);
  const los = useCallback(async () => {
    const vorlage = katalog && Array.isArray(katalog.vorlagen) ? katalog.vorlagen.find((v) => v && v.id === eingaben.vorlage) : null;
    const a = werkstattAnfrage(vorlage, katalog && katalog.stichworte, eingaben);
    const id = laufIdRef.current + 1;
    laufIdRef.current = id;
    setBusy(true); setMeldung(""); setAntwort(null); textAendern(null);
    const r = await werkstattAusfuehren(a, laden);
    if (aktiv.current && laufIdRef.current === id) { setAntwort(r.ergebnis); setMeldung(r.meldung); setBusy(false); }
  }, [katalog, eingaben, laden, textAendern]);
  const eingabeAendern = useCallback((k, w) => {
    setEingaben((x) => ({ ...x, [k]: w }));
    if (k === "sprache" || k === "vorlage") {
      laufIdRef.current += 1;
      setBusy(false);
    } else if (busy) {
      // Auch Datum, Monat, Dienst, Bereich und Stichworte bestimmen Entwurf und Empfänger.
      laufIdRef.current += 1;
      setBusy(false);
    }
    setAntwort(null);
    textAendern(null);
    setMeldung("");
  }, [busy, textAendern]);
  const kopieren = useCallback((t) => {
    const id = ++kopierIdRef.current;
    /* Nur auf Knopfdruck und nur in die Zwischenablage; ohne Erlaubnis oder Zugriff bleibt es beim Text im Feld mit ehrlichem Hinweis. */
    setKopiert(false);
    setKopierFehler(false);
    const schreib = typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function"
      ? navigator.clipboard.writeText.bind(navigator.clipboard)
      : null;
    if (!schreib) {
      if (aktiv.current) setKopierFehler(true);
      return;
    }
    try {
      Promise.resolve(schreib(t))
        .then(() => { if (aktiv.current && kopierIdRef.current === id) { setKopiert(true); setKopierFehler(false); } })
        .catch(() => { if (aktiv.current && kopierIdRef.current === id) { setKopiert(false); setKopierFehler(true); } });
    } catch {
      if (aktiv.current && kopierIdRef.current === id) { setKopiert(false); setKopierFehler(true); }
    }
  }, []);
  if (!katalog || !WERKSTATT_ROLLEN.includes(rolle)) return null;
  return (
    <div className="abschnitt">
      <WerkstattFormular rolle={rolle} katalog={katalog} einheiten={einheiten} dienstarten={dienstarten} eingaben={eingaben} busy={busy} meldung={meldung}
        ergebnis={antwort} bearbeitetText={bearbeitet} kopiert={kopiert} kopierFehler={kopierFehler} onEingabe={eingabeAendern} onLos={los}
        onText={textAendern} onKopieren={kopieren} />
    </div>);
}
