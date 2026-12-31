/* ==========================================================================
   AUSFALL-VORSCHLAG (WP-I20 Rest, F3) — Karte für Planung und Leitung

   Zeigt die BERECHNETE Liste „Wer kann einspringen?“ (server/lib/intelligence/funktionen/ausfallvorschlag.mjs) für Person und Tag, die
   die Planung selbst nennt. Es steht nichts von „KI“ darauf: die Liste ist gerechnet; der erklärende Text ist (noch) nicht verfügbar
   und sagt das. Es wird nichts eingeteilt: ein Vorschlag ist keine Änderung.

   V1  Nur Leitung und Planung bekommen etwas gerendert; jede andere Rolle null (kein Platzhalter, auch kein Wort dazu).
   V2  Die Karte fragt zuerst den Server (status); ohne `verfuegbar: true` wird nichts gezeigt, auch nicht bei Fehler oder Zwischenzustand.
   V3  Gezeigt wird nur, was der Server liefert: Kennung, Name, Dienst, Hindernis als Text. Nie ein Grund, nie eine Abwesenheitsart.
   V4  Texte nur als Text (React-Escaping), keine Links, kein Roh-HTML; umbrechender Text, nichts Klickbares kleiner als 24 px.
   V5  Kein console.*, kein Netz in dieser Datei: die Abrufe stehen in speicher.js.
   ========================================================================== */
import { useCallback, useEffect, useRef, useState } from "react";
import { Btn, Inp, Sel, Field } from "../../ui/bausteine.jsx";
import { heute } from "../../lib/datum.js";
import { ausfallStatus, ausfallLaden, zugangsdaten } from "../../speicher.js";
import { FEHLER_GRUENDE_TEXTE, istZeitfehler, strukturiertenFehlerText } from "./fehler-meldungen.js";

export const AUSFALL_ROLLEN = Object.freeze(["leitung", "planer"]);
export const AUSFALL_SPRACHVORSCHLAG_CREDITS = 8;
export const istDemoAusfall = () => {
  try { return typeof zugangsdaten === "function" && zugangsdaten()?.demo === true; } catch { return false; }
};
export const WEG_TEXTE = Object.freeze({
  tauschkette: "Tausch",
  bereitschaft: "Bereitschaft",
  standortwechsel: "Anderer Standort",
  teilung: "Teilung",
  verschiebung: "Verschiebung",
  mehrarbeit: "Mehrarbeit",
});
export const AUSFALL_TEXTE = Object.freeze({
  titel: "Wer kann einspringen?",
  einfuehrung: "Wähle die Person und den Tag, an dem sie ausfällt. Du siehst, wer den Dienst übernehmen könnte. Es wird nichts eingeteilt.",
  person: "Person, die ausfällt", personWahl: "Bitte wählen", von: "Erster Ausfalltag", bis: "Letzter Ausfalltag (leer: nur ein Tag)",
  knopf: "Kandidaten anzeigen", wartet: "Wird berechnet …",
  hinweis: "Vorschlag, noch keine Änderung",
  direkt: "Direkt möglich", nahe: "Möglich, aber mit Hindernis", keiner: "Niemand",
  unbekannt: "Diese Person gibt es nicht.", kein_dienst: "Die Person hat an diesem Tag keinen Dienst.",
  nicht_rechenbar: "Für diesen Tag konnte nichts berechnet werden.",
  ruhezeit: "Ruhezeit zu kurz", regel: "Eine Regel ist nicht erfüllt",
  fehlen: "es fehlen", minuten: "Min.",
  wege: "Lösungswege", tausch: "Tausch", uebernimmt: "übernimmt", dann: "danach",
  nichtLoesbar: "Ohne Regelabweichung ist keine Besetzung möglich.", betroffen: "Betroffen",
  eingabe: "Bitte Person und einen gültigen Tag wählen (je Person höchstens 14 Tage, zusammen höchstens 100 Personentage).",
  weitere: "Weitere ausgefallene Personen (gleicher Zeitraum, optional)", weitereWahl: "Person hinzufügen", entfernen: "Entfernen",
  vorgemerkt: "für diesen Ausfall vorgemerkt",
  stapelHinweis: "Bei mehreren Ausfällen gilt der erste Vorschlag für die folgenden Ausfälle als eingeteilt. So wird niemand doppelt vorgeschlagen.",
  sprachKnopf: `Sprachvorschlag erstellen (${AUSFALL_SPRACHVORSCHLAG_CREDITS} Credits)`,
  sprachBestaetigung: `Der Sprachvorschlag verbraucht bis zu ${AUSFALL_SPRACHVORSCHLAG_CREDITS} Credits. Bitte ausdrücklich freigeben, um fortzufahren.`,
  sprachFreigeben: `Mit ${AUSFALL_SPRACHVORSCHLAG_CREDITS} Credits freigeben`,
  sprachAbbrechen: "Abbrechen",
  sprachRueckfall: "Der Sprachvorschlag ist derzeit nicht verfügbar. Die berechneten Kandidaten bleiben gültig.",
  aus: "Diese Funktion ist derzeit nicht freigeschaltet oder pausiert.",
  verboten: "Diese Funktion steht für deine Rolle oder deinen Tarif derzeit nicht zur Verfügung.",
  kontingent: FEHLER_GRUENDE_TEXTE.kontingent,
  voruebergehend: "Die Berechnung ist vorübergehend nicht verfügbar. Bitte in einigen Sekunden noch einmal versuchen.",
  zuViele: "Zu viele Anfragen in kurzer Zeit. Bitte kurz warten.",
  fehler: "Die Kandidaten konnten nicht berechnet werden. Bitte noch einmal versuchen.",
});
const RAHMEN = { border: "1px solid var(--v4-line-soft)", background: "var(--v4-flaeche-still)", borderRadius: "var(--v4-r-klein)", padding: 12, maxWidth: "100%", overflowWrap: "anywhere" };
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const datumDe = (d) => (typeof d === "string" && TAG.test(d) ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : "");
const text = (w) => (typeof w === "string" ? w : "");
const zahl = (w) => (Number.isFinite(w) ? w : null);

/** Wohlgeformte Anfrage aus den Eingaben, sonst null (der Server prüft ohnehin alles noch einmal). `weitere`: weitere ausgefallene Personen
    für denselben Zeitraum (eine Grippewelle in EINER Anfrage, damit niemand doppelt vorgeschlagen wird); doppelte Kennungen fallen weg. */
export function ausfallAnfrage(personId, von, bis, weitere = []) {
  if (typeof personId !== "string" || !personId || !TAG.test(von || "") || (bis && !TAG.test(bis))) return null;
  const ids = [personId, ...(Array.isArray(weitere) ? weitere : [])];
  if (ids.some((id) => typeof id !== "string" || !id)) return null;
  const a = { von };
  if (bis && bis !== von) { if (bis < von) return null; a.bis = bis; }
  return { ausfaelle: [...new Set(ids)].map((id) => ({ personId: id, ...a })) };
}

function Kandidaten({ titel, liste, nahe }) {
  return (
    <div>
      <h5 style={{ margin: "8px 0 4px" }}>{titel}</h5>
      {liste.length === 0 ? <p>{AUSFALL_TEXTE.keiner}</p> : (
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {liste.map((k, i) => (
            <li key={`${text(k.personId)}|${i}`} style={{ marginBottom: 4, overflowWrap: "anywhere" }}>
              <strong>{text(k.name)}</strong>
              {k.vorgemerkt === true ? ` – ${AUSFALL_TEXTE.vorgemerkt}` : ""}
              {nahe ? ` – ${k.hinderung === "ruhezeitGesetz" ? AUSFALL_TEXTE.ruhezeit : AUSFALL_TEXTE.regel}${zahl(k.spielraumMin) !== null ? ` (${AUSFALL_TEXTE.fehlen} ${k.spielraumMin} ${AUSFALL_TEXTE.minuten})` : ""}` : ""}
            </li>))}
        </ul>)}
    </div>);
}

const paar = (z) => (z && text(z.beginn) && text(z.ende) ? `${text(z.beginn)}–${text(z.ende)}` : "");
const zeit = (d) => (paar(d) ? ` ${paar(d)}${paar(d.zweiter) ? ` · ${paar(d.zweiter)}` : ""}` : "");

/** Lösungswege (Tauschketten) des Servers; jeder Schritt ist vom Rechenkern als zulässig bestätigt. Nur Text, nichts Klickbares. */
function Wege({ liste }) {
  const wege = liste.filter((w) => w && typeof w === "object" && Array.isArray(w.schritte) && w.schritte.length > 0);
  if (!wege.length) return null;
  return (
    <div>
      <h5>{AUSFALL_TEXTE.wege}</h5>
      <ol>
        {wege.map((w, i) => (
          <li key={i}>{Object.hasOwn(WEG_TEXTE, w.weg) ? WEG_TEXTE[w.weg] : "Möglichkeit"}{w.vorgemerkt === true ? ` (${AUSFALL_TEXTE.vorgemerkt})` : ""}: {w.schritte.map((st) => `${text(st && st.name)} ${AUSFALL_TEXTE.uebernimmt} ${text(st && st.uebernimmt && st.uebernimmt.kurz)}${zeit(st && st.uebernimmt)}`).join(`, ${AUSFALL_TEXTE.dann} `)}{w.offeneLuecke && w.offeneLuecke.art === "rufbereitschaft" ? " (Lücke in der Rufbereitschaft)" : ""}{w.weg === "mehrarbeit" ? " (nur mit Zustimmung und Mitbestimmung)" : ""}</li>))}
      </ol>
    </div>);
}

/** „Nicht lösbar ohne Regelabweichung“: nur die bekannte Ruheregel wird benannt, jede andere Kennung bleibt ungenannt. */
function Abweichung({ a }) {
  if (!a || typeof a !== "object" || a.aussage !== "nicht_loesbar_ohne_regelabweichung") return null;
  const regel = a.regel === "ruhezeitGesetz" || a.regel === "ruhezeitBetrieb" ? AUSFALL_TEXTE.ruhezeit : null;
  return <p role="status">{AUSFALL_TEXTE.nichtLoesbar}{regel ? ` ${AUSFALL_TEXTE.betroffen}: ${regel}${zahl(a.spielraumMin) !== null ? ` (${AUSFALL_TEXTE.fehlen} ${a.spielraumMin} ${AUSFALL_TEXTE.minuten})` : ""}.` : ""}</p>;
}

/** @param {{ rolle: string, ergebnis?: any }} props — `ergebnis` ist die Antwort des Servers */
export function AusfallVorschlag({ rolle, ergebnis }) {
  if (!AUSFALL_ROLLEN.includes(rolle)) return null;
  const e = ergebnis;
  if (!e || typeof e !== "object" || !Array.isArray(e.ergebnisse)) return null;
  /* Mehrere Ausfälle in einer Anfrage: der Server hat vorgemerkt (Kern, Punkt 11). */
  const stapel = e.ergebnisse.some((x) => x && typeof x === "object" && ((Array.isArray(x.direkt) && x.direkt.some((k) => k && k.vorgemerkt === true))
    || (Array.isArray(x.wege) && x.wege.some((w) => w && w.vorgemerkt === true))));
  return (
    <div>
      {e.ergebnisse.map((x, i) => {
        if (!x || typeof x !== "object") return null;
        const kopf = `${datumDe(x.datum)}${text(x.name) ? ` ${text(x.name)}` : ""}`;
        return (
          <section key={`${text(x.personId)}|${text(x.datum)}|${i}`} aria-label={kopf} style={{ marginTop: 10 }}>
            <h4 style={{ margin: "0 0 4px" }}>{kopf}{x.dienst && text(x.dienst.kurz) ? ` – ${text(x.dienst.kurz)}${zeit(x.dienst)}` : ""}</h4>
            {x.status === "ok" ? (
              <>
                <Kandidaten titel={AUSFALL_TEXTE.direkt} liste={Array.isArray(x.direkt) ? x.direkt : []} />
                <Kandidaten titel={AUSFALL_TEXTE.nahe} liste={Array.isArray(x.nahe) ? x.nahe : []} nahe />
                <Wege liste={Array.isArray(x.wege) ? x.wege : []} />
                <Abweichung a={x.abweichung} />
              </>
            ) : <p role="status">{AUSFALL_TEXTE[x.status] || AUSFALL_TEXTE.fehler}</p>}
          </section>);
      })}
      <p>{AUSFALL_TEXTE.hinweis}</p>
      {stapel ? <p>{AUSFALL_TEXTE.stapelHinweis}</p> : null}
      {e.zusammenfassung && e.zusammenfassung.verfuegbar === false && typeof e.zusammenfassung.text === "string" ? <p>{e.zusammenfassung.text}</p> : null}
      {e.zusammenfassung && e.zusammenfassung.verfuegbar === true && typeof e.zusammenfassung.text === "string" && e.zusammenfassung.text.trim()
        && e.zusammenfassung.kennzeichnung && e.zusammenfassung.kennzeichnung.kiGestuetzt === true
        && e.zusammenfassung.kennzeichnung.entwurf === true && e.zusammenfassung.kennzeichnung.veroeffentlicht === false
        ? <section aria-label="Sprachvorschlag (Entwurf, nicht veröffentlicht)"><p><strong>Sprachvorschlag (Entwurf, nicht veröffentlicht):</strong> {e.zusammenfassung.text}</p></section> : null}
    </div>);
}

/** Nur ein ausdrückliches „ja“ des Servers zeigt die Karte; Fehler, Zwischenzustände und alles andere heißen: nichts zeigen. */
export const ausfallFrei = (s) => !!s && typeof s === "object" && s.verfuegbar === true;

/** Fragt die Kandidaten ab. Gibt { ergebnis, meldung } zurück: nach 200 mit Liste das Ergebnis, sonst ein Satz in Worten; nichts wird verschluckt. */
export async function ausfallAusfuehren(anfrage, laden, opt = null) {
  if (!anfrage) return { ergebnis: null, meldung: AUSFALL_TEXTE.eingabe };
  try {
    const freigabe = opt && typeof opt === "object" && Number.isInteger(opt.creditsFreigabe)
      && opt.creditsFreigabe >= 0 && opt.creditsFreigabe <= 40
      ? opt.creditsFreigabe
      : undefined;
    const r = freigabe !== undefined ? await laden(anfrage, { creditsFreigabe: freigabe }) : await laden(anfrage);
    if (r && r.status === 200 && r.daten && Array.isArray(r.daten.ergebnisse)) {
      const z = r.daten.zusammenfassung;
      const hatEntwurf = Boolean(
        z && z.verfuegbar === true && typeof z.text === "string" && z.text.trim()
        && z.kennzeichnung && z.kennzeichnung.kiGestuetzt === true
        && z.kennzeichnung.entwurf === true && z.kennzeichnung.veroeffentlicht === false,
      );
      return {
        ergebnis: r.daten,
        meldung: freigabe !== undefined && freigabe > 0 && !hatEntwurf ? AUSFALL_TEXTE.sprachRueckfall : "",
      };
    }
    const strukt = r ? strukturiertenFehlerText(r, r.status, AUSFALL_TEXTE) : null;
    if (strukt) return { ergebnis: null, meldung: strukt };
    if (r && r.status === 400) return { ergebnis: null, meldung: AUSFALL_TEXTE.eingabe };
    if (r && (r.status === 503 || r.status === 504)) return { ergebnis: null, meldung: AUSFALL_TEXTE.voruebergehend };
    return { ergebnis: null, meldung: AUSFALL_TEXTE.fehler };
  } catch (err) {
    if (istZeitfehler(err)) return { ergebnis: null, meldung: AUSFALL_TEXTE.voruebergehend };
    return { ergebnis: null, meldung: AUSFALL_TEXTE.fehler };
  }
}

/** Die Eingaben und das Ergebnis; ohne eigenen Zustand (der Behälter AusfallKarte hält ihn). */
export function AusfallFormular({ rolle, personen, personId, von, bis, busy, meldung, ergebnis, onPerson, onVon, onBis, onLos, weitere = [], onWeitere = null, sprachBestaetigungOffen = false, onSprachBestaetigung = null, onSprachFreigeben = null }) {
  if (!AUSFALL_ROLLEN.includes(rolle)) return null;
  const wahl = (Array.isArray(personen) ? personen : []).filter((p) => p && (typeof p.id === "string" || typeof p.id === "number"))
    .map((p) => ({ id: String(p.id), name: `${text(p.vorname)} ${text(p.nachname)}`.trim() || String(p.id) }))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
  const kannSprachvorschlag = Boolean(
    typeof onSprachBestaetigung === "function"
    && typeof onSprachFreigeben === "function"
    && ergebnis && typeof ergebnis === "object" && Array.isArray(ergebnis.ergebnisse)
    && ergebnis.ergebnisse.some((x) => x && x.status === "ok")
    && !(ergebnis.zusammenfassung && ergebnis.zusammenfassung.verfuegbar === true),
  );
  return (
    <section aria-label={AUSFALL_TEXTE.titel} style={RAHMEN}>
      <h3 style={{ marginTop: 0 }}>{AUSFALL_TEXTE.titel}</h3>
      <p>{AUSFALL_TEXTE.einfuehrung}</p>
      <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(min(180px, 100%), 1fr))", marginBottom: 10 }}>
        <Field label={AUSFALL_TEXTE.person}>
          <Sel value={personId} onChange={(ev) => {
            const id = ev.target.value;
            onPerson(id);
            if (id && typeof onWeitere === "function" && weitere.includes(id)) onWeitere(weitere.filter((x) => x !== id));
          }}>
            <option value="">{AUSFALL_TEXTE.personWahl}</option>
            {wahl.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Sel>
        </Field>
        <Field label={AUSFALL_TEXTE.von}><Inp type="date" value={von} onChange={(ev) => onVon(ev.target.value)} /></Field>
        <Field label={AUSFALL_TEXTE.bis}><Inp type="date" value={bis} onChange={(ev) => onBis(ev.target.value)} /></Field>
      </div>
      {typeof onWeitere === "function" ? (
        <div style={{ marginBottom: 10 }}>
          <Field label={AUSFALL_TEXTE.weitere}>
            <Sel value="" onChange={(ev) => { const id = ev.target.value; if (id && id !== personId && !weitere.includes(id)) onWeitere([...weitere, id]); }}>
              <option value="">{AUSFALL_TEXTE.weitereWahl}</option>
              {wahl.filter((p) => p.id !== personId && !weitere.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Sel>
          </Field>
          {weitere.filter((id) => id !== personId).length ? (
            <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
              {weitere.filter((id) => id !== personId).map((id) => (
                <li key={id} style={{ marginBottom: 4, overflowWrap: "anywhere" }}>{(wahl.find((p) => p.id === id) || { name: id }).name}{" "}
                  <Btn onClick={() => onWeitere(weitere.filter((x) => x !== id))}>{AUSFALL_TEXTE.entfernen}</Btn></li>))}
            </ul>) : null}
        </div>) : null}
      <Btn onClick={() => onLos()} disabled={busy}>{AUSFALL_TEXTE.knopf}</Btn>
      {kannSprachvorschlag && !sprachBestaetigungOffen && (
        <>{" "}<Btn size="sm" kind="quiet" disabled={busy} data-testid="ausfall-sprach-anfordern" onClick={() => onSprachBestaetigung(true)}>
          {AUSFALL_TEXTE.sprachKnopf}
        </Btn></>
      )}
      {kannSprachvorschlag && sprachBestaetigungOffen && (
        <div role="group" aria-label={AUSFALL_TEXTE.sprachKnopf} data-testid="ausfall-sprach-bestaetigung" style={{ marginTop: 8 }}>
          <p>{AUSFALL_TEXTE.sprachBestaetigung}</p>
          <Btn size="sm" disabled={busy} data-testid="ausfall-sprach-freigeben" onClick={onSprachFreigeben}>
            {AUSFALL_TEXTE.sprachFreigeben}
          </Btn>{" "}
          <Btn size="sm" kind="quiet" disabled={busy} onClick={() => onSprachBestaetigung(false)}>
            {AUSFALL_TEXTE.sprachAbbrechen}
          </Btn>
        </div>
      )}
      <p role="status" aria-live="polite">{busy ? AUSFALL_TEXTE.wartet : meldung}</p>
      <AusfallVorschlag rolle={rolle} ergebnis={ergebnis} />
    </section>);
}

/* --------------------------------------------------------------------------
   Karte (Einhängepunkt Prioritäten). Nein, unklar oder Fehler des Status heißt: nichts zeigen, auch keinen Platzhalter.
   `personen`: die Personen der Sicht der Rolle (sitz.mandant.personen); mehr kennt die Oberfläche nicht.
   -------------------------------------------------------------------------- */
export function AusfallKarte({ rolle, personen, status = ausfallStatus, laden = ausfallLaden }) {
  const [frei, setFrei] = useState(false);
  const [personId, setPersonId] = useState("");
  const [von, setVon] = useState(() => heute());
  const [bis, setBis] = useState("");
  const [weitere, setWeitere] = useState([]);
  const [busy, setBusy] = useState(false);
  const [antwort, setAntwort] = useState(null);
  const [meldung, setMeldung] = useState("");
  const [sprachBestaetigungOffen, setSprachBestaetigungOffen] = useState(false);
  const aktiv = useRef(true);
  const laufNr = useRef(0);
  useEffect(() => {
    aktiv.current = true;
    /* Demo-Sitzungen weist der Server auf /api/ausfallvorschlag/status bewusst mit 403 ab (FREMD(s)); andere Rollen fragen ebenfalls nicht. */
    if (istDemoAusfall()) return () => { aktiv.current = false; };
    if (AUSFALL_ROLLEN.includes(rolle)) status().then((s) => { if (aktiv.current && ausfallFrei(s)) setFrei(true); }).catch(() => {});
    return () => { aktiv.current = false; };
  }, [status, rolle]);
  const waehlePerson = useCallback((id) => {
    laufNr.current += 1;
    setBusy(false);
    setPersonId(id);
    setWeitere((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev));
    setSprachBestaetigungOffen(false);
  }, []);
  const waehleVon = useCallback((v) => { laufNr.current += 1; setBusy(false); setVon(v); setSprachBestaetigungOffen(false); }, []);
  const waehleBis = useCallback((b) => { laufNr.current += 1; setBusy(false); setBis(b); setSprachBestaetigungOffen(false); }, []);
  const waehleWeitere = useCallback((w) => { laufNr.current += 1; setBusy(false); setWeitere(w); setSprachBestaetigungOffen(false); }, []);
  const los = useCallback(async (opt = null) => {
    const meins = ++laufNr.current;
    const istCreditFreigabe = Boolean(opt && typeof opt === "object" && Number.isInteger(opt.creditsFreigabe) && opt.creditsFreigabe > 0);
    const a = ausfallAnfrage(personId, von, bis, weitere);
    setSprachBestaetigungOffen(false);
    setBusy(true); setMeldung("");
    if (!istCreditFreigabe) setAntwort(null);
    const r = opt ? await ausfallAusfuehren(a, laden, opt) : await ausfallAusfuehren(a, laden);
    if (aktiv.current && laufNr.current === meins) {
      if (r.ergebnis !== null || !istCreditFreigabe) setAntwort(r.ergebnis);
      setMeldung(r.meldung);
      setBusy(false);
    }
  }, [personId, von, bis, weitere, laden]);
  const sprachFreigeben = useCallback(() => los({ creditsFreigabe: AUSFALL_SPRACHVORSCHLAG_CREDITS }), [los]);
  if (!frei || !AUSFALL_ROLLEN.includes(rolle)) return null;
  return (
    <div className="abschnitt">
      <AusfallFormular rolle={rolle} personen={personen} personId={personId} von={von} bis={bis} busy={busy} meldung={meldung} ergebnis={antwort}
        onPerson={waehlePerson} onVon={waehleVon} onBis={waehleBis} onLos={los} weitere={weitere} onWeitere={waehleWeitere}
        sprachBestaetigungOffen={sprachBestaetigungOffen} onSprachBestaetigung={setSprachBestaetigungOffen} onSprachFreigeben={sprachFreigeben} />
    </div>);
}
