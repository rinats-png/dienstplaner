/* ==========================================================================
   EINSATZAUSWERTUNG (N08C, Oberfläche) — Karte der Leitung in der Personalakte

   Nur lesend: GET /api/einsatzauswertung je Person und Monat, erst auf Knopfdruck (jeder Abruf wird protokolliert).
   Sichtbar nur, wenn der Server `einsatzAuswertung` meldet. Ist-Zeit, Abschluss und Lohnexport bleiben unberührt.
   `start`: ein schon geladener Stand (Prüfung).
   ========================================================================== */
import { useEffect, useState } from "react";
import * as SP from "../speicher.js";
import { auswertungAn } from "../lib/auswertung-schalter.js";
import { fKurz, zeitpunktText } from "../lib/datum.js";
import { AUTOMATISCH_TEXT, OHNE_ANGABE_TEXT, PRUEFSTAND } from "../../server/lib/pruefstand.mjs";
import { Btn, Card, Field, Inp, Sel } from "../ui/bausteine.jsx";
import { sitzRolle } from "../lib/planer-oberflaeche.js";

const stunden = (min) => `${(Math.round(((min || 0) / 60) * 100) / 100).toLocaleString("de-DE")} h`;
const ARTEN = { nacht: "Nacht", sonntag: "Sonntag", feiertag: "Feiertag", samstag: "Samstag" };
const FEHLER_EINSATZ = "Nicht auswertbar: Die Zeiten dieses Einsatzes bitte prüfen.";

function Zeile({ e, monat }) {
  const a = e.auswertung;
  const anteil = a && a.jeMonat && a.jeMonat[monat];
  const zuschlag = anteil ? Object.keys(ARTEN).filter((k) => anteil.zuschlag.arbeitszeit[k] > 0)
    .map((k) => `${ARTEN[k]} ${stunden(anteil.zuschlag.arbeitszeit[k])}`).join(", ") : "";
  const hinweise = [e.bestaetigt ? (e.pruefstand === PRUEFSTAND.AUTOMATISCH ? AUTOMATISCH_TEXT : e.pruefstand === PRUEFSTAND.PERSON || e.korrigiert ? null : OHNE_ANGABE_TEXT) : "noch nicht bestätigt", e.korrigiert ? "korrigiert" : null, e.abgeschlossen ? "Monat abgeschlossen" : null,
    ...(a ? a.befunde.map((b) => b.text) : [FEHLER_EINSATZ])].filter(Boolean);
  return (
    <tr data-einsatz={e.tag}>
      <td data-label="Tag">{fKurz(e.tag)}</td>
      <td data-label="Zeitraum">{a ? `${zeitpunktText(a.startAm)} bis ${zeitpunktText(a.endeAm)}` : "—"}</td>
      <td data-label="Arbeitszeit im Monat">{anteil ? `${stunden(anteil.arbeitMin)} (Pause ${anteil.pauseMin} min)` : "—"}</td>
      <td data-label="Zuschlagszeiten">{zuschlag || "—"}</td>
      <td data-label="Hinweise">{hinweise.join(" · ") || "—"}</td>
    </tr>);
}

function Ergebnis({ d }) {
  const ruhe = (d.ruhe || []).filter((r) => r.unterschritten || r.befund);
  const abweichung = d.schatten ? Object.keys(ARTEN).filter((k) => d.schatten.abweichung[k])
    .map((k) => `${ARTEN[k]} ${d.schatten.abweichung[k].toLocaleString("de-DE")} h`) : [];
  return (
    <div role="status">
      {d.einsaetze.length ? (
        <table className="raster raster-stapel" aria-label="Einsätze im Monat">
          <thead><tr><th scope="col">Tag</th><th scope="col">Zeitraum</th><th scope="col">Arbeitszeit im Monat</th><th scope="col">Zuschlagszeiten</th><th scope="col">Hinweise</th></tr></thead>
          <tbody>{d.einsaetze.map((e) => <Zeile key={e.tag} e={e} monat={d.monat} />)}</tbody>
        </table>) : <p>Keine erfassten Einsätze in diesem Monat.</p>}
      {ruhe.map((r, i) => <p key={r.vor || `offen-${i}`}>{r.befund ? r.befund.text
        : `Ruhezeit unterschritten vor dem Einsatz ab ${zeitpunktText(r.vor)}: ${r.stunden.toLocaleString("de-DE")} h statt ${r.noetigStunden} h.`}</p>)}
      {d.ausgelassen > 0 && <p>{`Geteilte Dienste werden hier nicht ausgewertet: ${d.ausgelassen}.`}</p>}
      {d.vorschlaege.length > 0 && <p>{`Getrennt gestempelt, möglicherweise ein Einsatz: ${d.vorschlaege.map((v) => `${fKurz(v.beginnTag)} und ${fKurz(v.endeTag)}`).join(", ")}.`}</p>}
      {abweichung.length > 0 && <p>{`Vergleichsrechnung der Zuschlagsstunden weicht ab (nur Anzeige): ${abweichung.join(", ")}.`}</p>}
    </div>);
}

export function EinsatzAuswertungKarte({ sitz, personId, ym, api = SP, start = null }) {
  if (!auswertungAn("einsatzAuswertung") || !sitz || !sitz.person || sitzRolle(sitz) !== "leitung") return null;
  return <Karte key={String(personId)} personId={personId} ym={ym} api={api} start={start} />;
}

function Karte({ personId, ym, api, start }) {
  const [wahl, setWahl] = useState(null);
  const [daten, setDaten] = useState(start);
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const monat = wahl ?? ym;

  const laden = async () => {
    setLaeuft(true); setFehler(null); setDaten(null);
    try { setDaten(await api.einsatzAuswertung({ person: personId, monat })); }
    catch (e) { setFehler(String((e && e.message) || e)); }
    finally { setLaeuft(false); }
  };

  return (
    <Card className="kachel-karte auswertung-karte" data-einsatz-auswertung>
      <div className="kachel-karte-kopf"><strong>Einsätze im Monat · Rechenkern-Gegenrechnung</strong></div>
      <div>Zeigt die erfassten Einsätze abschnittsgenau, nur zum Lesen. Jeder Abruf wird protokolliert. Die Auswertung kann zur Leistungs- oder Verhaltenskontrolle geeignet sein und ist nach § 87 Abs. 1 Nr. 6 BetrVG mitbestimmungspflichtig: vor dem Einsatz den Betriebsrat beteiligen.</div>
      <div className="zeilenkachel">
        <Field label="Monat der Auswertung"><Inp type="month" value={monat} disabled={laeuft}
          onChange={(ev) => { setWahl(ev.target.value); setDaten(null); setFehler(null); }} /></Field>
        <Btn disabled={laeuft || !monat} onClick={laden}>{laeuft ? "Lädt …" : "Auswerten"}</Btn>
      </div>
      {daten && daten.monat === monat && String(daten.person) === String(personId) && <Ergebnis d={daten} />}
      {fehler && <p role="alert">{fehler}</p>}
    </Card>);
}

/* Nachweise ungeplant verlängerter Einsätze: erfassen (betroffene Person oder Leitung) und entscheiden (Leitung, vier
   Augen). Geladen erst auf Knopfdruck. Ändert keine Ist-Zeit. `start`: ein schon geladener Stand (Prüfung). */
export function EinsatzNachweisKarte({ sitz, m, personId, api = SP, start = null }) {
  if (!auswertungAn("einsatzNachweis") || !sitz || !sitz.person || sitzRolle(sitz) === "betriebsrat") return null;
  if (sitzRolle(sitz) !== "leitung" && sitz.person.id !== personId) return null;
  return <Nachweise key={String(personId)} m={m} personId={personId} api={api} start={start} leitung={sitzRolle(sitz) === "leitung"} />;
}

/* Löschlauf-Vorschau der Leitung: Die Nachweise liegen neben dem Bestand — was davon fällig ist, zählt der Server.
   `stand`: Betrieb der Oberfläche, nach dessen Änderung neu gefragt wird. `start`: ein schon geladener Stand (Prüfung). */
export function LoeschlaufNachweise({ sitz, stand, api = SP, start = null }) {
  const darf = auswertungAn("einsatzNachweis") && !!sitz && !!sitz.person && sitzRolle(sitz) === "leitung";
  const [f, setF] = useState(start);
  useEffect(() => {
    if (!darf) return;
    api.einsatzNachweis().then((d) => setF(d.faellig || null)).catch(() => setF(null));
  }, [darf, stand, api]);
  if (!darf || !f) return null;
  return (<div data-loeschlauf-nachweise>Nachweise verlängerter Einsätze über der Frist: {f.entfernt} zu entfernen, {f.geleert} Begründungen
    zu löschen. Sie gehen mit einem Löschlauf, der auch Daten des Betriebs löscht, oder mit dem täglichen Datenschutzlauf, wenn
    dieser eingeschaltet ist.</div>);
}

const STATUS = { erfasst: "erfasst, noch nicht bestätigt", bestaetigt: "bestätigt", abgelehnt: "abgelehnt" };
const LEER = { beginn: "", ende: "", pauseMin: "", anlass: "sonstiges", begruendung: "" };

function Nachweise({ m, personId, api, start, leitung }) {
  const [liste, setListe] = useState(start);
  const [form, setForm] = useState(LEER);
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const name = (id) => {
    const p = ((m && m.personen) || []).find((x) => String(x.id) === String(id));
    return p ? `${p.vorname || ""} ${p.nachname || ""}`.trim() : "unbekannt";
  };
  const senden = async (rumpf) => {
    setLaeuft(true); setFehler(null);
    try {
      if (rumpf) await api.einsatzNachweis(rumpf);
      const d = await api.einsatzNachweis();
      setListe(d.nachweise || []);
      return true;
    } catch (e) { setFehler(String((e && e.message) || e)); return false; }
    finally { setLaeuft(false); }
  };
  const erfassen = async () => {
    const ok = await senden({ aktion: "erfassen", person: personId, ...form, pauseMin: form.pauseMin === "" ? 0 : Number(form.pauseMin) });
    if (ok) setForm(LEER);
  };
  const feld = (k) => (ev) => setForm({ ...form, [k]: ev.target.value });
  const eigene = (liste || []).filter((e) => String(e.personId) === String(personId));
  /* Offene schwerwiegende Befunde anderer Personen: sonst fände die Leitung sie nur, wenn sie deren Akte öffnet. */
  const anderswo = leitung ? [...new Set((liste || []).filter((e) => String(e.personId) !== String(personId)
    && e.status === "erfasst" && schwer(e)).map((e) => name(e.personId)))] : [];

  return (
    <Card className="kachel-karte auswertung-karte" data-einsatz-nachweis>
      <div className="kachel-karte-kopf"><strong>Verlängerte Einsätze nachweisen</strong></div>
      <div>Hält einen ungeplant verlängerten Einsatz mit Beginn und Ende fest. Der Nachweis ändert keine Ist-Zeit, kein Stundenkonto und keine Lohnausgabe. Die Nachweiserfassung kann zur Leistungs- oder Verhaltenskontrolle geeignet sein und ist nach § 87 Abs. 1 Nr. 6 BetrVG mitbestimmungspflichtig: vor dem Einsatz den Betriebsrat beteiligen.</div>
      {!liste && <Btn kind="primary" disabled={laeuft} onClick={() => senden(null)}>{laeuft ? "Lädt …" : "Nachweise anzeigen"}</Btn>}
      {liste && (<>
        {anderswo.length > 0 && <p role="status">{`Schwerwiegender Befund noch ungeprüft bei: ${anderswo.join(", ")}.`}</p>}
        {eigene.length === 0 && <p>Noch keine Nachweise.</p>}
        {eigene.map((e) => <Eintrag key={e.id} e={e} name={name} leitung={leitung} laeuft={laeuft} senden={senden} />)}
        <div data-entwurf="" className="zeilenkachel">
          <Field label="Beginn"><Inp type="datetime-local" value={form.beginn} onChange={feld("beginn")} /></Field>
          <Field label="Ende"><Inp type="datetime-local" value={form.ende} onChange={feld("ende")} /></Field>
          <Field label="Pause (Minuten)"><Inp type="number" min="0" value={form.pauseMin} onChange={feld("pauseMin")} /></Field>
          <Field label="Anlass"><Sel value={form.anlass} onChange={feld("anlass")}>
            <option value="sonstiges">ungeplante Verlängerung</option>
            <option value="notlage">akute Notlage (nachträglich prüfen)</option></Sel></Field>
          <Field label="Begründung"><Inp value={form.begruendung} maxLength={300} onChange={feld("begruendung")} /></Field>
          <Btn kind="primary" disabled={laeuft || !form.beginn || !form.ende} onClick={erfassen}>Erfassen</Btn>
        </div>
      </>)}
      {fehler && <p role="alert">{fehler}</p>}
    </Card>);
}

const schwer = (e) => (e.befunde || []).some((b) => b.art === "schwerwiegend");

function Eintrag({ e, name, leitung, laeuft, senden }) {
  const [grund, setGrund] = useState("");
  const [selbst, setSelbst] = useState(false);
  const entscheiden = (entscheidung) => senden({ aktion: "entscheiden", id: e.id, entscheidung, begruendung: grund,
    ...(e.weg === "selbst" && selbst ? { selbstbestaetigung: true } : {}) });
  return (
    <div data-nachweis={e.id}>
      <p>{`${zeitpunktText(e.startAm)} bis ${zeitpunktText(e.endeAm)}, Pause ${e.pauseMin} min: ${STATUS[e.status] || e.status}`}
        {e.selbstbestaetigt ? " (Selbstbestätigung)" : ""}{e.anlass === "notlage" ? " · akute Notlage" : ""}</p>
      <p>{e.grundGeloescht ? `Erfasst von ${name(e.erfasstVon)} · Begründung gelöscht` : `Erfasst von ${name(e.erfasstVon)}: ${e.begruendung}`}
        {e.entschiedenVon ? ` · Entschieden von ${name(e.entschiedenVon)}${e.entschiedenAm ? ` am ${zeitpunktText(e.entschiedenAm)}` : ""}${e.entscheidungsgrund ? `: ${e.entscheidungsgrund}` : ""}` : ""}</p>
      {(e.befunde || []).map((b) => <p key={b.code} data-befund={b.art}>{b.art === "schwerwiegend" ? <strong>{b.text}</strong> : b.text}</p>)}
      {schwer(e) && <p>Eine Bestätigung hält nur fest, was geleistet wurde. Sie genehmigt keine Planung und bewertet nicht die Rechtmäßigkeit.</p>}
      {e.status === "erfasst" && e.weg && (
        <div data-entwurf="" className="zeilenkachel">
          <Field label={schwer(e) ? "Ergebnis der Prüfung (Pflicht)" : "Begründung der Entscheidung"}><Inp value={grund} maxLength={300} onChange={(ev) => setGrund(ev.target.value)} /></Field>
          {e.weg === "selbst" && <label><input type="checkbox" checked={selbst} onChange={(ev) => setSelbst(ev.target.checked)} />
            {" "}Selbstbestätigung: Es gibt keine zweite berechtigte Leitungsperson.</label>}
          <Btn kind="primary" disabled={laeuft || (e.weg === "selbst" && !selbst) || (schwer(e) && grund.trim().length < 10)} onClick={() => entscheiden("bestaetigen")}>Bestätigen</Btn>
          <Btn kind="danger" disabled={laeuft} onClick={() => entscheiden("ablehnen")}>Ablehnen</Btn>
        </div>)}
      {e.status === "erfasst" && !e.weg && leitung && <p>Darüber muss eine andere Leitungsperson entscheiden.</p>}
    </div>);
}
