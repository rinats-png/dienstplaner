/* ==========================================================================
   PLANER: VORAUSSETZUNGEN IM BETRIEB (Bedienweg der Intelligence-Steuerung, docs/acc45/KI-STEUERUNG-BEDIENWEG.md)

   Bisher ließen sich Hauptschalter und Frage nach der Mitbestimmungsvertretung nur über PUT /api/bestand setzen (die Karte
   „Intelligence: Steuerung“ ist seit 2026-12-02 über KI_STEUERUNG_PROZESS = „an“ sichtbar, Wirkung je Betrieb gebunden. Ohne sie wirkt der Planerschalter nicht.
   Diese Fläche bietet genau die Teile an, die der Planer braucht, auf dem vorhandenen Server-Weg (kein neuer Weg, kein neues Recht):
   - Frage nach Betriebsrat, Personalrat oder Mitarbeitervertretung: „Ja“ sofort (der Server pausiert dann selbst), „Nein“ erst nach
     ausdrücklicher Erklärung im zweiten Schritt.
   - Hauptschalter „Intelligence für diesen Betrieb“: einschalten erst, wenn die Frage beantwortet ist (sonst lehnt der Server ab).
   - Pause der Leitung setzen; aufheben im zweiten Schritt (nach „ja“ nur mit der Erklärung, dass die Beteiligung der Vertretung geklärt
     ist), Compare-and-set mit dem Stempel der gesehenen Pause (`am`, `nr`).
   - Pause des Betriebsrats: nur angezeigt. Aufheben (Wiederaktivierung) bleibt in dieser Fläche außen vor; nach den aktuellen Server-Regeln hebt sie allein die Leitung im Abschnitt „Intelligence: Steuerung und Transparenz“ auf (endgültige Wiederaktivierungsregeln stehen noch unter rechtlicher Prüfung).
   - Sperre durch das System (Betreiberentscheidung 01.12.): angezeigt, solange der Stand nicht lesbar ist oder der Server ihn ersetzt hat;
     aufheben (Leitung) im zweiten Schritt mit ausdrücklicher Erklärung, Compare-and-set mit dem gesehenen Stempel. Bei ganz unlesbarem
     Stand bleibt es bei der Warnung ohne Bedienung (Review C-1).
   - Protokoll der Steuerung (auf Knopfdruck): Datum, Art, Rolle — keine Personenkennung.
   Rechte: sehen Leitung und Planung (planerRechte), schalten nur die Leitung, nicht Demo (KI_RECHTE des Servers); entschieden wird am
   Server. Unlesbarer Stand: Warnung, keine Bedienung (der Server zählt ihn als Pause).
   Eingehängt in PlanerSteuerung (src/ansichten/planer-steuerung.jsx). Barrierefrei: Zustände als Text, echte Schalter und Knöpfe mit
   Namen, keine Inline-Stile und keine Farbwerte, Rückmeldung als role=status bzw. role=alert.
   ========================================================================== */
import { useEffect, useRef, useState } from "react";
import { Card, CardHead, Pill, Btn, Schalter, Feldfehler } from "../ui/bausteine.jsx";
import { fDatum } from "../lib/datum.js";
import { vertretungText } from "../lib/rollen.js";
import { planerRechte, sitzRolle } from "../lib/planer-oberflaeche.js";
import { kiSteuerungLesen, kiSteuerungUnlesbar, KI_RECHTE } from "../../server/lib/ki-steuerung.mjs";

export const KI_GRUNDLAGEN_TEXTE = Object.freeze({
  titel: "Planer: Voraussetzungen im Betrieb",
  einleitung: "Der Planer rechnet in diesem Betrieb erst, wenn die Frage nach der Vertretung beantwortet, Intelligence für den Betrieb eingeschaltet und keine Pause aktiv ist (dazu der Schalter des Planers oben).",
  frage: "Gibt es einen Betriebsrat, Personalrat oder eine Mitarbeitervertretung?",
  frageHinweis: "Die Antwort ist eine Erklärung der Leitung, keine Rechtsbewertung. Bei „Ja“ pausiert der Server die Intelligence-Funktionen sofort, bis die Leitung die Pause aufhebt.",
  unbeantwortet: "noch nicht beantwortet",
  ja: "Ja", nein: "Nein",
  neinErklaerung: "Ich erkläre für die Leitung: In diesem Betrieb gibt es keinen Betriebsrat, keinen Personalrat und keine Mitarbeitervertretung.",
  neinBestaetigen: "Erklärung abgeben: Nein",
  abbrechen: "Abbrechen",
  haupt: "Intelligence für diesen Betrieb",
  hauptHinweis: "Gilt für den Planer. Optionale Modellfunktionen arbeiten bei erfüllten Schutzbedingungen mit Klarnamen (kein Modelltraining, 7-Tage-Löschfrist mit Erinnerung an Tag 6 und Pause ohne Löschbeleg, Interactions-API-Speicherung aus, Missbrauchskontrolle ≤ 55 Tage nur bei Google). Gesundheitsdaten sind ausnahmslos ausgeschlossen.",
  hauptErstFrage: "Einschalten ist möglich, sobald die Frage nach der Vertretung beantwortet ist.",
  an: "an", aus: "aus",
  pause: "Pause der Intelligence-Funktionen",
  keinePause: "keine Pause",
  pauseLeitung: "Pause der Leitung aktiv",
  pauseLeitungUnlesbar: "Pause der Leitung nicht lesbar, gilt als aktiv",
  pauseBetriebsrat: "Pause des Betriebsrats aktiv",
  pauseBetriebsratUnlesbar: "Pause des Betriebsrats nicht lesbar, gilt als aktiv",
  pauseBetriebsratHinweis: "Die Pause des Betriebsrats lässt sich in diesem Abschnitt nicht aufheben. Nach den aktuellen Server-Regeln kann sie nur die Leitung im Abschnitt „Intelligence: Steuerung und Transparenz“ aufheben (sind beide Pausen aktiv, jeweils einzeln — zuerst die Pause der Leitung). Produktive Rechte und endgültige Regeln für die Wiederaufnahme stehen noch unter rechtlicher Prüfung.",
  pauseHinweis: "Die normale Dienstplanung läuft in jeder Pause weiter.",
  pauseSetzen: "Pause setzen",
  pauseAufheben: "Pause der Leitung aufheben",
  aufhebenErklaerung: "Die Pause der Leitung wird aufgehoben. Danach kann der Planer wieder rechnen, wenn alle übrigen Voraussetzungen erfüllt sind.",
  aufhebenErklaerungJa: "Ich bestätige für die Leitung: Die Beteiligung des Betriebsrats, Personalrats oder der Mitarbeitervertretung an der Nutzung ist geklärt.",
  aufhebenBestaetigen: "Aufheben bestätigen",
  protokoll: "Protokoll der Steuerung",
  protokollAuf: "Protokoll der Steuerung anzeigen",
  protokollZu: "Protokoll der Steuerung ausblenden",
  protokollLeer: "Noch keine Änderung protokolliert.",
  protokollHinweis: "Die letzten 20 Änderungen, neueste zuerst. Genannt wird nur die Rolle, keine Person.",
  geaendert: "zuletzt geändert",
  nie: "noch nie geändert",
  nurLesen: "Nur lesen: Ändern kann die Leitung.",
  demoLesen: "In der Demo lässt sich hier nichts ändern.",
  systemSperre: "Sperre durch das System (Stand nicht lesbar)",
  systemSperreHinweis: "Der frühere Stand der Steuerung war nicht lesbar; ob eine Pause des Betriebsrats bestand, ist nicht bekannt.",
  systemSperreAufheben: "Sperre durch das System aufheben",
  systemSperreErklaerung: "Ich bestätige für die Leitung: Der frühere Stand der Steuerung war nicht lesbar. Ob eine Pause des Betriebsrats bestand, ist geklärt; die Sperre durch das System wird aufgehoben.",
  unlesbar: "Die Intelligence-Steuerung dieses Betriebs ist nicht lesbar. Sie gilt als pausiert; hier lässt sich nichts ändern. Bitte den Betreiber verständigen.",
  speichern: "Wird gespeichert …",
});

const T = KI_GRUNDLAGEN_TEXTE;
export const KI_GRUNDLAGEN_PROTOKOLL_ZAHL = 20;
const ROLLE = Object.freeze({ leitung: "Leitung", betriebsrat: "Betriebsrat", planer: "Planung", system: "System" });
const rolleText = (r) => (typeof r === "string" && Object.hasOwn(ROLLE, r) ? ROLLE[r] : "andere Rolle");
const datum = (am) => (typeof am === "string" && /^\d{4}-\d{2}-\d{2}/.test(am) ? fDatum(am.slice(0, 10)) : null);
const stempelText = (s) => {
  const d = s ? datum(s.am) : null;
  return d ? `${T.geaendert} ${d} (${rolleText(s.vonRolle)})` : T.nie;
};

/** Text je Protokolleintrag (Art und Wert des Servers → Satz); Unbekanntes bleibt allgemein. @param {any} x */
export function protokollText(x) {
  const w = x && x.wert;
  switch (x && x.art) {
    case "betrieb-an": return "Intelligence für diesen Betrieb eingeschaltet";
    case "betrieb-aus": return "Intelligence für diesen Betrieb ausgeschaltet";
    case "frage": return `Frage nach der Vertretung beantwortet: ${w === "ja" ? "Ja" : w === "nein" ? "Nein" : "unbekannt"}`;
    case "pause-gesetzt": return "Pause des Betriebsrats gesetzt";
    case "pause-aufgehoben": return "Pause des Betriebsrats aufgehoben";
    case "leitungspause-gesetzt": return "Pause der Leitung gesetzt";
    case "leitungspause-aufgehoben": return "Pause der Leitung aufgehoben";
    case "system-sperre": return "Sperre durch das System gesetzt: Stand nicht lesbar, früherer Zustand der Pause des Betriebsrats nicht bekannt";
    case "system-sperre-aufgehoben": return "Sperre durch das System aufgehoben";
    case "planer-an": return "Planer für diesen Betrieb eingeschaltet";
    case "planer-aus": return "Planer für diesen Betrieb ausgeschaltet";
    case "planermodus": return `Betriebsmodus des Planers geändert: ${w === "aus" ? "AUS" : w === "knopfdruck" ? "Auf Knopfdruck" : w === "automatisch" ? "Automatisch" : "unbekannt"}`;
    case "planer-mehrarbeit": return `Mehrarbeit im Planvorschlag geändert: höchstens ${Number.isInteger(w) && w >= 0 && w <= 31 ? w : "?"} ${w === 1 ? "Dienst" : "Dienste"} über dem Monatssoll`;
    case "planer-gewichte": return "Optimierungsgewichte des Planers geändert";
    case "pause-verlangt": return "Pausierung verlangt";
    case "pause-verlangen-pausiert": return "Verlangte Pausierung umgesetzt";
    case "pause-verlangen-abgelehnt": return "Verlangte Pausierung abgelehnt";
    case "funktion-an": return `Funktion ${String(x.ziel || "").replace(/[^A-Z0-9]/g, "").slice(0, 4)} eingeschaltet`;
    case "funktion-aus": return `Funktion ${String(x.ziel || "").replace(/[^A-Z0-9]/g, "").slice(0, 4)} ausgeschaltet`;
    default: return "Änderung der Steuerung";
  }
}

/**
 * Zustand der Fläche aus den Einstellungen des Betriebs (rein, wirft nie). Keine Personenkennung im Ergebnis.
 * @param {any} einstellungen
 */
export function kiGrundlagenZustand(einstellungen) {
  let unlesbar = false, s = null;
  try { unlesbar = kiSteuerungUnlesbar(einstellungen); s = unlesbar ? null : kiSteuerungLesen(einstellungen); } catch { unlesbar = true; s = null; }
  const ohne = (x) => (x ? { am: typeof x.am === "string" ? x.am : null, vonRolle: typeof x.vonRolle === "string" ? x.vonRolle : null } : null);
  const lp = s && s.leitungPause ? s.leitungPause : null;
  const ss = s && s.systemSperre ? s.systemSperre : null;
  const protokoll = s ? s.protokoll.slice(-KI_GRUNDLAGEN_PROTOKOLL_ZAHL).reverse()
    .map((x) => ({ datum: datum(x.am) || "—", text: protokollText(x), rolle: rolleText(x.vonRolle) })) : [];
  return {
    unlesbar,
    betriebAn: !!s && !!s.betrieb && s.betrieb.an === true,
    betriebStempel: s ? ohne(s.betrieb) : null,
    frage: s && s.betriebsratFrage ? s.betriebsratFrage.antwort : null,
    frageStempel: s ? ohne(s.betriebsratFrage) : null,
    brPauseAktiv: !!s && (s.pauseUngueltig || (!!s.pause && s.pause.aktiv === true)),
    brPauseUnlesbar: !!s && s.pauseUngueltig === true,
    leitungPauseAktiv: !!s && (s.leitungPauseUngueltig || (!!lp && lp.aktiv === true)),
    leitungPauseUnlesbar: !!s && s.leitungPauseUngueltig === true,
    /** Stempel der gesehenen Leitungspause für das Aufheben (Compare-and-set); null bei unlesbarer Pause (der Server hebt sie ohne Stempel auf). */
    leitungPauseStempel: lp && !s.leitungPauseUngueltig ? { am: lp.am, nr: Number.isInteger(lp.nr) ? lp.nr : 0 } : null,
    leitungPauseZeit: ohne(lp),
    /** Sperre durch das System: ganz unlesbarer Stand (der Server zählt ihn als gesperrt) oder vom Server gesetzt bzw. selbst unlesbar. */
    systemSperreAktiv: unlesbar || (!!s && (s.systemSperreUngueltig === true || (!!ss && ss.aktiv === true))),
    systemSperreStempel: ss && !s.systemSperreUngueltig ? { am: ss.am, nr: Number.isInteger(ss.nr) ? ss.nr : 0 } : null,
    protokoll,
  };
}

/**
 * Die Absicht für „Pause der Leitung aufheben“: mit dem Stempel der gesehenen Pause; eine unlesbare Pause ohne Stempel.
 * @param {ReturnType<typeof kiGrundlagenZustand>} z
 */
export const aufhebenAbsicht = (z) => ({ leitungPause: z.leitungPauseStempel ? { aktiv: false, am: z.leitungPauseStempel.am, nr: z.leitungPauseStempel.nr } : { aktiv: false } });
/** Die Absicht für „Sperre durch das System aufheben“: mit dem Stempel der gesehenen Sperre; eine selbst unlesbare ohne Stempel. @param {ReturnType<typeof kiGrundlagenZustand>} z */
export const systemSperreAufhebenAbsicht = (z) => ({ systemSperre: z.systemSperreStempel ? { aktiv: false, am: z.systemSperreStempel.am, nr: z.systemSperreStempel.nr } : { aktiv: false } });

/**
 * Darf diese Sitzung hier schalten? Nur mit allen drei Rechten des Servers (KI_RECHTE), nie Demo.
 * @param {any} sitz @param {{ demo?: boolean }} [o]
 */
export function kiGrundlagenRechte(sitz, o = {}) {
  const r = planerRechte(sitz, o);
  const rolle = sitzRolle(sitz);
  const demo = !!(o && o.demo) || !!(sitz && sitz.demo === true);
  const recht = (x) => !!rolle && Object.hasOwn(KI_RECHTE, rolle) && KI_RECHTE[rolle].includes(x);
  return { sehen: r.sehen, steuern: r.sehen && !demo && recht("betrieb") && recht("frage") && recht("leitungPause") };
}

/**
 * Darf diese Sitzung die Sperre durch das System aufheben? Steuern (oben) und das Recht `systemSperre` des Servers (KI_RECHTE), nie Demo.
 * @param {any} sitz @param {{ demo?: boolean }} [o]
 */
export function kiGrundlagenSperreAufheben(sitz, o = {}) {
  const rolle = sitzRolle(sitz);
  return kiGrundlagenRechte(sitz, o).steuern && !!rolle && Object.hasOwn(KI_RECHTE, rolle) && KI_RECHTE[rolle].includes("systemSperre");
}

/**
 * Nur die Darstellung (Eigenschaften statt Zustand, ohne Browser prüfbar).
 * `bestaetigen`: null | "nein" | "aufheben" | "system-aufheben" (zweiter Schritt offen). `sperreAufheben`: Recht, die Sperre durch das System aufzuheben.
 */
export function KiGrundlagenAnsicht({ z, m = null, steuern = false, sperreAufheben = false, demo = false, status = null, beschaeftigt = false, bestaetigen = null, protokollOffen = false,
  onProtokoll = () => {}, onFrage = () => {}, onHaupt = () => {}, onPauseSetzen = () => {}, onPauseAufheben = () => {}, onSystemSperreAufheben = () => {}, onBestaetigen = () => {}, onAbbrechen = () => {} }) {
  const bedienen = steuern && !z.unlesbar;
  const pausiert = z.brPauseAktiv || z.leitungPauseAktiv || z.systemSperreAktiv;
  const vt = (t) => vertretungText(t, m);   // W203 (A-6): Rollenname der erfassten Vertretung
  const sperreBedienen = bedienen && sperreAufheben && z.systemSperreAktiv;
  const kopf = z.unlesbar ? "nicht lesbar" : pausiert ? "pausiert" : z.betriebAn && z.frage ? "eingerichtet" : "nicht eingerichtet";
  return (
    <Card role="region" aria-label={T.titel} aria-busy={beschaeftigt ? "true" : undefined} data-testid="ki-grundlagen">
      <CardHead right={<Pill tone={kopf === "eingerichtet" ? "ok" : "warn"}>{kopf}</Pill>}>{T.titel}</CardHead>
      <div className="c15-kartenkoerper">
      <p>{T.einleitung}</p>
      {z.unlesbar && <p role="alert">{T.unlesbar}</p>}

      <section aria-label={T.frage}>
        <p><strong>{T.frage}</strong></p>
        <p>{T.frageHinweis}</p>
        <p>Antwort: {z.frage === "ja" ? T.ja : z.frage === "nein" ? T.nein : T.unbeantwortet} · {stempelText(z.frageStempel)}</p>
        {bedienen && bestaetigen !== "nein" && (
          <p>
            <Btn kind={z.frage === "ja" ? "primary" : undefined} aria-pressed={z.frage === "ja"} disabled={beschaeftigt} onClick={() => onFrage("ja")}>{T.ja}</Btn>{" "}
            <Btn kind={z.frage === "nein" ? "primary" : undefined} aria-pressed={z.frage === "nein"} disabled={beschaeftigt} onClick={() => onFrage("nein")}>{T.nein}</Btn>
          </p>)}
        {bedienen && bestaetigen === "nein" && (
          <div role="group" aria-label={T.neinBestaetigen}>
            <p>{T.neinErklaerung}</p>
            <p>
              <Btn kind="primary" disabled={beschaeftigt} onClick={() => onBestaetigen("nein")}>{T.neinBestaetigen}</Btn>{" "}
              <Btn disabled={beschaeftigt} onClick={onAbbrechen}>{T.abbrechen}</Btn>
            </p>
          </div>)}
      </section>

      <section aria-label={T.haupt}>
        <p><strong>{T.haupt}: {z.betriebAn ? T.an : T.aus}</strong>
          {bedienen && (z.betriebAn || z.frage) && <>{" "}<Schalter an={z.betriebAn} label={T.haupt} disabled={beschaeftigt} onChange={(v) => onHaupt(v)} /></>}</p>
        <p>{stempelText(z.betriebStempel)}</p>
        <p>{T.hauptHinweis}</p>
        {bedienen && !z.betriebAn && !z.frage && <p>{T.hauptErstFrage}</p>}
      </section>

      <section aria-label={T.pause}>
        <p><strong>{T.pause}: {pausiert ? "pausiert" : T.keinePause}</strong></p>
        <ul>
          <li>{z.leitungPauseUnlesbar ? T.pauseLeitungUnlesbar : z.leitungPauseAktiv ? `${T.pauseLeitung} · ${stempelText(z.leitungPauseZeit)}` : `Pause der Leitung: keine`}</li>
          <li>{vt(z.brPauseUnlesbar ? T.pauseBetriebsratUnlesbar : z.brPauseAktiv ? T.pauseBetriebsrat : "Pause des Betriebsrats: keine")}</li>
          {z.systemSperreAktiv && <li>{T.systemSperre}</li>}
        </ul>
        {z.systemSperreAktiv && <p>{T.systemSperreHinweis}</p>}
        {sperreBedienen && bestaetigen !== "system-aufheben" && <p><Btn disabled={beschaeftigt} onClick={onSystemSperreAufheben}>{T.systemSperreAufheben}</Btn></p>}
        {sperreBedienen && bestaetigen === "system-aufheben" && (
          <div role="group" aria-label={T.systemSperreAufheben}>
            <p>{T.systemSperreErklaerung}</p>
            <p>
              <Btn kind="primary" disabled={beschaeftigt} onClick={() => onBestaetigen("system-aufheben")}>{T.aufhebenBestaetigen}</Btn>{" "}
              <Btn disabled={beschaeftigt} onClick={onAbbrechen}>{T.abbrechen}</Btn>
            </p>
          </div>)}
        <p>{T.pauseHinweis}</p>
        {z.brPauseAktiv && <p>{vt(T.pauseBetriebsratHinweis)}</p>}
        {bedienen && !z.leitungPauseAktiv && <p><Btn disabled={beschaeftigt} onClick={onPauseSetzen}>{T.pauseSetzen}</Btn></p>}
        {bedienen && z.leitungPauseAktiv && bestaetigen !== "aufheben" && <p><Btn disabled={beschaeftigt} onClick={onPauseAufheben}>{T.pauseAufheben}</Btn></p>}
        {bedienen && z.leitungPauseAktiv && bestaetigen === "aufheben" && (
          <div role="group" aria-label={T.pauseAufheben}>
            <p>{z.frage === "ja" ? T.aufhebenErklaerungJa : T.aufhebenErklaerung}</p>
            <p>
              <Btn kind="primary" disabled={beschaeftigt} onClick={() => onBestaetigen("aufheben")}>{T.aufhebenBestaetigen}</Btn>{" "}
              <Btn disabled={beschaeftigt} onClick={onAbbrechen}>{T.abbrechen}</Btn>
            </p>
          </div>)}
      </section>

      <section aria-label={T.protokoll}>
        <p><Btn size="sm" kind="quiet" aria-expanded={protokollOffen} aria-controls="ki-grundlagen-protokoll" onClick={onProtokoll}>
          {protokollOffen ? T.protokollZu : T.protokollAuf} ({z.protokoll.length})</Btn></p>
        {protokollOffen && <div id="ki-grundlagen-protokoll">
          <p>{T.protokollHinweis}</p>
          {z.protokoll.length === 0 ? <p>{T.protokollLeer}</p> : (
            <ol aria-label={T.protokoll}>
              {z.protokoll.map((x, i) => <li key={i}>{x.datum}: {x.text} ({x.rolle})</li>)}
            </ol>)}
        </div>}
      </section>

      {!steuern && <p>{demo ? T.demoLesen : T.nurLesen}</p>}
      <div role="status" aria-live="polite">{beschaeftigt ? T.speichern : status && status.ok ? status.text : ""}</div>
      {status && !status.ok && <Feldfehler text={status.text} />}
      </div>
    </Card>
  );
}

/**
 * Was eine Bedienung auslöst (rein): `senden` = Absicht an den Server oder null, `bestaetigen` = zweiter Schritt, der jetzt offen ist.
 * „Ja“, Hauptschalter und Pause setzen senden sofort; „Nein“ und „Aufheben“ öffnen erst den zweiten Schritt; nur dessen Bestätigung sendet.
 * @param {"frage-ja" | "frage-nein" | "haupt-an" | "haupt-aus" | "pause-setzen" | "pause-aufheben" | "bestaetigt-nein" | "bestaetigt-aufheben" | "system-aufheben" | "bestaetigt-system-aufheben" | "abbrechen"} was
 * @param {ReturnType<typeof kiGrundlagenZustand>} z
 * @returns {{ senden: any, bestaetigen: null | "nein" | "aufheben" | "system-aufheben" }}
 */
export function kiGrundlagenSchritt(was, z) {
  switch (was) {
    case "frage-ja": return { senden: { betriebsratFrage: { antwort: "ja" } }, bestaetigen: null };
    case "frage-nein": return { senden: null, bestaetigen: "nein" };
    case "bestaetigt-nein": return { senden: { betriebsratFrage: { antwort: "nein" } }, bestaetigen: null };
    case "haupt-an": return { senden: z && (z.frage || z.betriebAn) ? { betrieb: { an: true } } : null, bestaetigen: null };
    case "haupt-aus": return { senden: { betrieb: { an: false } }, bestaetigen: null };
    case "pause-setzen": return { senden: { leitungPause: { aktiv: true } }, bestaetigen: null };
    case "pause-aufheben": return { senden: null, bestaetigen: z && z.leitungPauseAktiv ? "aufheben" : null };
    case "bestaetigt-aufheben": return { senden: z && z.leitungPauseAktiv ? aufhebenAbsicht(z) : null, bestaetigen: null };
    /* Sperre durch das System: nur bei lesbarem Stand (bei ganz unlesbarem keine Bedienung, Review C-1). */
    case "system-aufheben": return { senden: null, bestaetigen: z && z.systemSperreAktiv && !z.unlesbar ? "system-aufheben" : null };
    case "bestaetigt-system-aufheben": return { senden: z && z.systemSperreAktiv && !z.unlesbar ? systemSperreAufhebenAbsicht(z) : null, bestaetigen: null };
    default: return { senden: null, bestaetigen: null };
  }
}

/**
 * @param {{ sitz: any, akt: any, demo?: boolean }} p
 * `akt.setzeKiGrundsteuerung(absicht)` kommt aus src/lib/planer-aktionen.js.
 */
export function KiGrundlagen({ sitz, akt, demo = false }) {
  const mId = sitz && sitz.mandant ? sitz.mandant.id : null;
  const [status, setStatus] = useState(null);
  const [beschaeftigt, setBeschaeftigt] = useState(false);
  const [bestaetigen, setBestaetigen] = useState(null);
  const [protokollOffen, setProtokollOffen] = useState(false);
  const aktivRef = useRef(true);
  const laeuftRef = useRef(false);
  const mandantRef = useRef(mId);
  const vorherMandantRef = useRef(mId);
  const seqRef = useRef(0);
  mandantRef.current = mId;

  useEffect(() => {
    aktivRef.current = true;
    return () => {
      aktivRef.current = false;
      laeuftRef.current = false;
      seqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (vorherMandantRef.current === mId) return;
    vorherMandantRef.current = mId;
    laeuftRef.current = false;
    seqRef.current += 1;
    setStatus(null);
    setBeschaeftigt(false);
    setBestaetigen(null);
    setProtokollOffen(false);
  }, [mId]);

  const rechte = kiGrundlagenRechte(sitz, { demo });
  if (!rechte.sehen) return null;
  const z = kiGrundlagenZustand(sitz.mandant ? sitz.mandant.einstellungen : null);
  const steuern = rechte.steuern && !!akt && typeof akt.setzeKiGrundsteuerung === "function";
  const schritt = async (was) => {
    if (laeuftRef.current || beschaeftigt || !steuern || z.unlesbar) return;
    const { senden, bestaetigen: offen } = kiGrundlagenSchritt(was, z);
    setStatus(null); setBestaetigen(offen);
    if (!senden) return;
    const seq = ++seqRef.current;
    const reqMandant = mId;
    laeuftRef.current = true;
    setBeschaeftigt(true);
    try {
      const ergebnis = await akt.setzeKiGrundsteuerung(senden);
      if (aktivRef.current && seq === seqRef.current && mandantRef.current === reqMandant) {
        setStatus(ergebnis && typeof ergebnis === "object" && !Array.isArray(ergebnis)
          && typeof ergebnis.ok === "boolean" && typeof ergebnis.text === "string"
          ? ergebnis
          : { ok: false, text: "Die Änderung konnte nicht gespeichert werden." });
      }
    } catch {
      if (aktivRef.current && seq === seqRef.current && mandantRef.current === reqMandant) {
        setStatus({ ok: false, text: "Die Änderung konnte nicht gespeichert werden." });
      }
    } finally {
      if (seq === seqRef.current) laeuftRef.current = false;
      if (aktivRef.current && seq === seqRef.current) setBeschaeftigt(false);
    }
  };
  return <KiGrundlagenAnsicht z={z} m={sitz.mandant || null} steuern={steuern} sperreAufheben={steuern && kiGrundlagenSperreAufheben(sitz, { demo })} demo={demo || sitz.demo === true} status={status} beschaeftigt={beschaeftigt} bestaetigen={bestaetigen}
    protokollOffen={protokollOffen} onProtokoll={() => setProtokollOffen((o) => !o)}
    onFrage={(a) => schritt(a === "nein" ? "frage-nein" : "frage-ja")}
    onHaupt={(an) => schritt(an ? "haupt-an" : "haupt-aus")}
    onPauseSetzen={() => schritt("pause-setzen")}
    onPauseAufheben={() => schritt("pause-aufheben")}
    onSystemSperreAufheben={() => schritt("system-aufheben")}
    onBestaetigen={(was) => schritt(was === "nein" ? "bestaetigt-nein" : was === "system-aufheben" ? "bestaetigt-system-aufheben" : "bestaetigt-aufheben")}
    onAbbrechen={() => schritt("abbrechen")} />;
}
