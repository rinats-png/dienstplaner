/* ==========================================================================
   INTELLIGENCE: STEUERUNG UND TRANSPARENZ (WP-I16)

   Abschnitt in den Einstellungen. Sichtbar für Leitung, Planung und Betriebsrat
   (der Plan nennt nichts für Beschäftigte und Schichtverantwortung: sie bekommen
   keinen Abschnitt). Solange der Prozessschalter nicht „an“ ist — und er ist es
   nicht, die Verdrahtung ist Betreiberfreigabe —, steht dort nur „nicht verfügbar“:
   keine Funktionsliste, keine Behauptung, dass etwas laufe.

   Bedienen:  Leitung: Hauptschalter, Funktionen, Frage nach der Vertretung, Pause aufheben.
              Betriebsrat: ausschließlich die Pause SETZEN (Variante A, P2-8; Aufheben nur die Leitung; wirkt nur mit dem
              Betreiberschalter) und die Pausierung bei der Leitung VERLANGEN (A-6, 03.12.2026; die Leitung entscheidet).
              Planung: nur lesen.
   Die Oberfläche richtet sich nur nach der Rolle; entschieden wird allein vom Server
   (server/lib/rechte.mjs, zusammenfuehren).

   Barrierefrei: Zustände stehen als Text, nicht nur als Farbe; Schalter sind echte
   Schalter mit Namen; Bedienziele mindestens 24 px; Details als <details>; Umbruch statt
   Querscrollen (Gerätematrix WP-21).
   ========================================================================== */
import { Card, CardHead, Pill, Btn, Schalter } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { NUM } from "../ui/thema.js";
import { fDatum } from "../lib/datum.js";
import { vertretungText } from "../lib/rollen.js";
import { auswertungAn } from "../lib/auswertung-schalter.js";
import { kiSteuerungLesen, kiSteuerungUnlesbar } from "../../server/lib/ki-steuerung.mjs";
import { transparenz, TRANSPARENZ_ROLLEN } from "../../server/lib/intelligence/transparenz.mjs";

/** Nur Anzeige: Der Server entscheidet (Absicht, Betriebsratsfrage und Pause je Betrieb; ohne Antwort lässt sich nichts einschalten).
 *  Betreiberentscheidung 2026-12-02: Die Steuerung ist sichtbar; die Wirkung bleibt je Betrieb an dessen Absicht gebunden. */
export const KI_STEUERUNG_PROZESS = "an";

export const KI_STEUERUNG_TEXTE = Object.freeze({
  titel: "Intelligence: Steuerung und Transparenz",
  nichtVerfuegbar: "nicht verfügbar",
  nichtVerfuegbarText: "Dieser Bereich ist für diesen Betrieb derzeit nicht verfügbar.",
  haupt: "Intelligence für diesen Betrieb",
  an: "an", aus: "aus", systemSperre: "Sperre durch das System (Stand nicht lesbar). Aufheben kann sie nur die Leitung mit ausdrücklicher Bestätigung.",
  frage: "Gibt es einen Betriebsrat, Personalrat oder eine Mitarbeitervertretung?",
  frageHinweis: "Bei „ja“ bleibt alles pausiert, bis die Leitung die Pause aufhebt. Ohne Antwort lässt sich nichts einschalten.",
  ja: "Ja", nein: "Nein", unbeantwortet: "noch nicht beantwortet",
  pause: "Pause der Intelligence-Funktionen",
  pauseAktiv: "pausiert",
  pauseAus: "keine Pause",
  notschalter: "Notschalter (Betreiber)",
  notschalterAus: "aus",
  notschalterAktiv: "aktiv",
  notschalterAktivPill: "Notschalter aktiv",
  notschalterAusHinweis: "Der Betreiber-Notschalter ist nicht ausgelöst. Die Freigabe richtet sich nach den Einstellungen unten.",
  notschalterAktivHinweis: "Der Betreiber-Notschalter ist aktiv. Alle Intelligence-Funktionen dieses Betriebs sind vorübergehend gesperrt; die normale Dienstplanung läuft weiter.",
  pauseSetzen: "Pause setzen",
  pauseAufheben: "Pause aufheben",
  pauseHinweisBetriebsrat: "Der Betriebsrat kann alle Intelligence-Funktionen dieses Betriebs sofort pausieren. Die normale Dienstplanung läuft weiter. Wieder freigeben kann nur die Leitung.",
  pauseHinweisLeitung: "Pausiert der Betriebsrat, bleiben die Intelligence-Funktionen aus, bis die Leitung die Pause aufhebt. Die normale Dienstplanung läuft weiter.",
  pauseHinweisAndere: "Die Pause setzt der Betriebsrat, aufheben kann sie die Leitung. Die normale Dienstplanung läuft weiter.",
  pauseBeideAktiv: "Aktiv sind sowohl die Pause der Leitung als auch die Pause des Betriebsrats. Sie werden jeweils einzeln aufgehoben — zuerst die Pause der Leitung; die Pause des Betriebsrats bleibt danach aktiv.",
  pauseBetriebsratAktivHinweis: "Die Pause des Betriebsrats ist aktiv. Sie kann nach den aktuellen Server-Regeln nur von der Leitung einzeln aufgehoben werden; produktive Rechte und endgültige Regeln für die Wiederaufnahme stehen noch unter rechtlicher Prüfung.",
  pauseBetriebsratUnlesbarHinweis: "Die Pause des Betriebsrats ist nicht lesbar und gilt als aktiv. Sie kann nach den aktuellen Server-Regeln nur von der Leitung einzeln aufgehoben werden; produktive Rechte und endgültige Regeln für die Wiederaufnahme stehen noch unter rechtlicher Prüfung.",
  pauseLeitungAktivHinweis: "Die Pause der Leitung ist aktiv.",
  pauseLeitungUnlesbarHinweis: "Die Pause der Leitung ist nicht lesbar und gilt als aktiv.",
  funktionen: "Funktionen",
  daten: "Daten, die diese Funktion nutzen darf",
  keinePersonen: "ohne Personenbezug",
  personen: "mit Personenbezug (Klarnamen bei erfüllten Schutzbedingungen; Gesundheitsdaten ausnahmslos ausgeschlossen)", datenschutzHinweis: "Übermittlung mit Klarnamen nur bei erfüllten Schutzbedingungen: kein Modelltraining, 7-Tage-Löschfrist (Erinnerung Tag 6, Pause ohne Löschbeleg), Interactions-API-Speicherung aus (nur generateContent, kein store), Missbrauchskontrolle ≤ 55 Tage nur bei Google. Gesundheitsdaten sind ausnahmslos ausgeschlossen.",
  gesperrt: "noch nicht freischaltbar",
  geaendert: "zuletzt geändert",
  nie: "noch nie geändert",
  nurLesen: "Nur lesen: Schalten kann die Leitung.",
  /* A-6 (Betreiberentscheidung 03.12.2026): Pausierung bei der Leitung verlangen. */
  verlangen: "Pausierung bei der Leitung verlangen",
  verlangenHinweis: "Die Vertretung kann verlangen, dass die Leitung die Intelligence-Funktionen pausiert. Die Leitung bekommt eine Mitteilung und entscheidet; bis dahin läuft alles unverändert.",
  verlangenGesperrtHinweis: "Intelligence ist wegen der Sperre durch das System bereits pausiert; ein Pausierungsverlangen ist derzeit nicht nötig.",
  verlangenOffen: "Verlangen der Vertretung: liegt der Leitung vor",
  verlangenPausiert: "Verlangen der Vertretung: Die Leitung hat pausiert",
  verlangenAbgelehnt: "Verlangen der Vertretung: Die Leitung hat abgelehnt",
  verlangenLeitung: "Die Arbeitnehmervertretung verlangt, die Intelligence-Funktionen zu pausieren. Du entscheidest; ohne deine Entscheidung pausiert nichts.",
  verlangenNurLeitung: "Über die Pausierung entscheidet die Leitung.",
  brUnkonfiguriertHinweis: "Intelligence ist in diesem Betrieb noch nicht eingerichtet und ausgeschaltet. Bis die Leitung die Steuerung speichert, kannst du eine Pausierung bei der Leitung verlangen.",
  verlangenPausieren: "Pausieren",
  verlangenAblehnen: "Ablehnen",
});
const VERLANGEN_STATUS_TEXT = Object.freeze({ offen: "verlangenOffen", pausiert: "verlangenPausiert", abgelehnt: "verlangenAbgelehnt" });

const ROLLENNAME = Object.freeze({ leitung: "Leitung", betriebsrat: "Betriebsrat", planer: "Planung", system: "System" });
const wann = (am) => (typeof am === "string" && am.length >= 10 ? fDatum(am.slice(0, 10)) : null);
const wer = (s, m = null) => {
  const d = wann(s && s.am);
  if (!d) return KI_STEUERUNG_TEXTE.nie;
  const r = s.vonRolle && Object.hasOwn(ROLLENNAME, s.vonRolle) ? ` (${ROLLENNAME[s.vonRolle]})` : "";
  return vertretungText(`${KI_STEUERUNG_TEXTE.geaendert} ${d}${r}`, m);   // W203 (A-6): Rollenname der Vertretung
};
const ZIEL = { minWidth: 24, minHeight: 24, maxWidth: "100%", whiteSpace: "normal", textAlign: "center", paddingTop: 8, paddingBottom: 8 };

/**
 * @param {{ sitz: any, akt: any, prozess?: string, notschalterAktiv?: boolean }} p
 * `akt.setzeKiSteuerung(absicht)` und `akt.setzeKiPause(aktiv)` kommen aus src/lib/ki-steuerung-aktionen.js.
 */
export function KiSteuerung({ sitz, akt, prozess = KI_STEUERUNG_PROZESS, notschalterAktiv = auswertungAn("kiNotschalterAktiv") }) {
  const rolle = sitz && sitz.person && sitz.person.rolle ? sitz.person.rolle : sitz && sitz.rolle;
  if (!TRANSPARENZ_ROLLEN.includes(rolle)) return null;
  const T = KI_STEUERUNG_TEXTE;
  const m = sitz.mandant || {};
  const t = transparenz(kiSteuerungLesen(m.einstellungen), rolle, { prozess });
  if (!t || t.verfuegbar !== true) {
    return (
      <Card style={{ marginBottom: 20 }}>
        <CardHead right={<Pill tone="warn">{T.nichtVerfuegbar}</Pill>}>{T.titel}</CardHead>
        <div role="status" aria-live="polite" style={{ padding: "20px var(--pad-x, 20px)", fontSize: 13.5, color: C.dim, lineHeight: 1.55, maxWidth: 760 }}>{T.nichtVerfuegbarText}</div>
      </Card>);
  }
  const leitung = rolle === "leitung";
  const br = rolle === "betriebsrat";
  const istDemo = !!(sitz && sitz.demo === true);
  const frage = t.betriebsratFrage ? t.betriebsratFrage.antwort : null;
  const lp = t.leitungPause && t.leitungPause.aktiv ? t.leitungPause : null, eigen = t.pause.aktiv || !!lp; // Leitung-Pause, auch „ja“
  const gelesen = kiSteuerungLesen(m.einstellungen), unlesbar = kiSteuerungUnlesbar(m.einstellungen), gesperrt = unlesbar || (!!gelesen && (gelesen.systemSperreUngueltig === true || gelesen.systemSperre?.aktiv === true)), pausiert = eigen || gesperrt; // #716-C4
  const brUnlesbar = !!gelesen && gelesen.pauseUngueltig === true, lpUnlesbar = !!gelesen && gelesen.leitungPauseUngueltig === true;
  const pv = gelesen && gelesen.pauseVerlangen ? gelesen.pauseVerlangen : null;   // A-6: Verlangen der Vertretung
  const pvOffen = !!pv && pv.status === "offen";
  /* Koordinator 03.12.: Nur wenn der Server sagt, dass die eigene Pause des Betriebsrats wirkt (genau true), gibt es ihren Knopf;
     sonst endete er immer mit 403. Entschieden wird weiter am Server. */
  const kiRoh = m.einstellungen && typeof m.einstellungen === "object" ? m.einstellungen.kiSteuerung : null;
  const brPauseWirkt = !!kiRoh && typeof kiRoh === "object" && !Array.isArray(kiRoh) && kiRoh.brPauseWirkt === true;
  const notschalter = notschalterAktiv === true;
  const gestoppt = pausiert || notschalter;
  const setzeSteuerung = (absicht) => { if (!unlesbar && akt && typeof akt.setzeKiSteuerung === "function") akt.setzeKiSteuerung(absicht); };
  const setzePause = (aktiv) => { if (!unlesbar && akt && typeof akt.setzeKiPause === "function") akt.setzeKiPause(aktiv); };
  const verlangePause = (nr) => { if (!gesperrt && akt && typeof akt.verlangeKiPause === "function") akt.verlangeKiPause(nr); };
  const pauseZeitQuelle = lp || (t.pause.aktiv ? t.pause : gesperrt && gelesen && gelesen.systemSperre ? gelesen.systemSperre : t.pause);
  const pvText = pv && Object.hasOwn(VERLANGEN_STATUS_TEXT, pv.status) ? T[VERLANGEN_STATUS_TEXT[pv.status]] : null;
  return (<Card style={{ marginBottom: 20 }}>
      <CardHead right={<Pill tone={t.betrieb.an && !gestoppt ? "ok" : "warn"}>
        {notschalter ? T.notschalterAktivPill : pausiert ? T.pauseAktiv : t.betrieb.an ? T.an : T.aus}</Pill>}>{T.titel}</CardHead>
      <div style={{ padding: "20px var(--pad-x, 20px)", fontSize: 13.5, color: C.dim, lineHeight: 1.55, maxWidth: 760, overflowWrap: "anywhere" }}>
        <section aria-label={T.notschalter} className="ki-notschalter-section">
          <div className="ki-notschalter-row">
            <strong className="ki-notschalter-label">{T.notschalter}: {notschalter ? T.notschalterAktiv : T.notschalterAus}</strong>
            <Pill size="sm" tone={notschalter ? "warn" : "neutral"}>{notschalter ? T.notschalterAktiv : T.notschalterAus}</Pill>
          </div>
          <div role="status" aria-live="polite">{notschalter ? T.notschalterAktivHinweis : T.notschalterAusHinweis}</div>
        </section>

        <section aria-label={T.haupt} style={{ marginBottom: 18 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <strong style={{ color: C.text }}>{T.haupt}: {t.betrieb.an ? T.an : T.aus}</strong>
            {leitung && <Schalter an={t.betrieb.an} label={T.haupt} disabled={unlesbar} onChange={(v) => setzeSteuerung({ betrieb: { an: v } })} />}
          </div>
          <div style={NUM}>{wer(t.betrieb, m)}</div>
          {!leitung && <div>{T.nurLesen}</div>}
        </section>

        <section aria-label={T.frage} style={{ marginBottom: 18 }}>
          <div><strong style={{ color: C.text }}>{T.frage}</strong></div>
          <div>{T.frageHinweis}</div>
          <div role="status" aria-live="polite" style={{ marginTop: 6 }}>{frage === "ja" ? T.ja : frage === "nein" ? T.nein : T.unbeantwortet}
            {t.betriebsratFrage ? <span style={NUM}>{" · "}{wer(t.betriebsratFrage, m)}</span> : null}</div>
          {leitung && (
            <div style={{ marginTop: 8, display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Btn style={ZIEL} kind={frage === "ja" ? "primary" : undefined} aria-pressed={frage === "ja"} disabled={unlesbar}
                onClick={() => setzeSteuerung({ betriebsratFrage: { antwort: "ja" } })}>{T.ja}</Btn>
              <Btn style={ZIEL} kind={frage === "nein" ? "primary" : undefined} aria-pressed={frage === "nein"} disabled={unlesbar}
                onClick={() => setzeSteuerung({ betriebsratFrage: { antwort: "nein" } })}>{T.nein}</Btn>
            </div>)}
        </section>

        <section aria-label={T.pause} style={{ marginBottom: 18 }}>
          <div><strong style={{ color: C.text }}>{T.pause}: {pausiert ? T.pauseAktiv : T.pauseAus}</strong></div>
          <div style={NUM}>{wer(pauseZeitQuelle, m)}</div>{gesperrt && <div role="status" aria-live="polite">{T.systemSperre}</div>}
          {lp && t.pause.aktiv && <div>{vertretungText(T.pauseBeideAktiv, m)}</div>}
          {t.pause.aktiv && <div>{vertretungText(brUnlesbar ? T.pauseBetriebsratUnlesbarHinweis : T.pauseBetriebsratAktivHinweis, m)}</div>}
          {lp && !t.pause.aktiv && <div>{lpUnlesbar ? T.pauseLeitungUnlesbarHinweis : T.pauseLeitungAktivHinweis}</div>}
          <div>{vertretungText(br ? (brPauseWirkt ? T.pauseHinweisBetriebsrat : (!gesperrt && !kiRoh ? T.brUnkonfiguriertHinweis : T.verlangenNurLeitung)) : leitung ? T.pauseHinweisLeitung : T.pauseHinweisAndere, m)}</div>
          {br && !istDemo && brPauseWirkt && !t.pause.aktiv && (
            <div style={{ marginTop: 8 }}>
              <Btn style={ZIEL} disabled={unlesbar} onClick={() => setzePause(true)}>{T.pauseSetzen}</Btn>
            </div>)}
          {leitung && eigen && (/* zuerst genau die Leitung-Pause (Stempel), sonst die Pause des Betriebsrats; nie beide mit einem Klick */
            <div style={{ marginTop: 8 }}>
              <Btn style={ZIEL} kind="primary" disabled={unlesbar} onClick={() => setzeSteuerung(lp
                ? { leitungPause: typeof lp.am === "string" ? { aktiv: false, am: lp.am, nr: lp.nr ?? 0 } : { aktiv: false } }
                : { pause: typeof t.pause.am === "string" ? { aktiv: false, am: t.pause.am, nr: t.pause.nr ?? 0 } : { aktiv: false } })}>{T.pauseAufheben}</Btn>
            </div>)}
          {/* A-6: Verlangen der Vertretung — Status als Text; die Leitung entscheidet selbst, nichts pausiert von allein. */}
          {pvText && <div role="status" aria-live="polite" style={{ marginTop: 8 }}>{pvText}<span style={NUM}>{" · "}{wer(pv, m)}</span></div>}
          {br && <div style={{ marginTop: 8 }}>{T.verlangenHinweis}</div>}
          {br && !istDemo && !pvOffen && !eigen && (
            <div style={{ marginTop: 8 }}>
              <Btn style={ZIEL} disabled={gesperrt} aria-describedby={gesperrt ? "ki-verlangen-sperre" : undefined}
                onClick={() => verlangePause(pv ? pv.nr ?? 0 : 0)}>{T.verlangen}</Btn>
              {gesperrt && <div id="ki-verlangen-sperre">{T.verlangenGesperrtHinweis}</div>}
            </div>)}
          {leitung && pvOffen && (
            <div style={{ marginTop: 8 }}>
              <div><strong style={{ color: C.text }}>{T.verlangenLeitung}</strong></div>
              <div style={{ marginTop: 8, display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Btn style={ZIEL} kind="primary" disabled={unlesbar} onClick={() => setzeSteuerung({ ...(eigen ? {} : { leitungPause: { aktiv: true } }),
                  pauseVerlangen: { status: "pausiert", nr: pv.nr ?? 0 } })}>{T.verlangenPausieren}</Btn>
                <Btn style={ZIEL} disabled={unlesbar} onClick={() => setzeSteuerung({ pauseVerlangen: { status: "abgelehnt", nr: pv.nr ?? 0 } })}>{T.verlangenAblehnen}</Btn>
              </div>
            </div>)}
        </section>

        <section aria-label={T.funktionen}>
          <div style={{ marginBottom: 8 }}><strong style={{ color: C.text }}>{T.funktionen}</strong><div>{T.datenschutzHinweis}</div></div>
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {t.funktionen.map((f) => (
              <li key={f.id} style={{ borderTop: `1px solid ${C.lineSoft}`, padding: "10px 0" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                  <strong style={{ color: C.text }}>{f.id} {f.name}: {f.an ? T.an : T.aus}</strong>
                  {leitung && !f.gesperrt && <Schalter an={f.an} label={`${f.id} ${f.name}`} disabled={unlesbar}
                    onChange={(v) => setzeSteuerung({ funktionen: { [f.id]: { an: v } } })} />}
                  {f.gesperrt && <Pill tone="warn">{T.gesperrt}</Pill>}
                </div>
                <div>{f.zweck}</div>
                <div style={NUM}>{wer(f, m)}</div>
                <details style={{ marginTop: 4 }}>
                  <summary style={{ cursor: "pointer", minHeight: 24, padding: "4px 0" }}>{T.daten} ({f.personenbezug ? T.personen : T.keinePersonen})</summary>
                  <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                    {f.datenkategorien.length === 0 ? <li>{T.keinePersonen}</li>
                      : f.datenkategorien.map((k) => <li key={k.kategorie}>{k.text}</li>)}
                  </ul>
                </details>
              </li>))}
          </ul>
        </section>
      </div>
    </Card>);
}
