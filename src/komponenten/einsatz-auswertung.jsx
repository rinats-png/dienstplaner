/* ==========================================================================
   EINSATZAUSWERTUNG (N08C, Oberfläche) — Karte der Leitung in der Personalakte

   Nur lesend: GET /api/einsatzauswertung je Person und Monat, erst auf Knopfdruck (jeder Abruf wird protokolliert).
   Sichtbar nur, wenn der Server `einsatzAuswertung` meldet. Ist-Zeit, Abschluss und Lohnexport bleiben unberührt.
   `start`: ein schon geladener Stand (Prüfung).
   ========================================================================== */
import { useEffect, useRef, useState } from "react";
import * as SP from "../speicher.js";
import { auswertungAn } from "../lib/auswertung-schalter.js";
import { fKurz, zeitpunktText } from "../lib/datum.js";
import { AUTOMATISCH_TEXT, OHNE_ANGABE_TEXT, PRUEFSTAND } from "../../server/lib/pruefstand.mjs";
import { Btn, Card, Field, Inp, Sel } from "../ui/bausteine.jsx";
import { sitzRolle } from "../lib/planer-oberflaeche.js";

const stunden = (min) => `${(Math.round(((min || 0) / 60) * 100) / 100).toLocaleString("de-DE")} h`;
const ARTEN = { nacht: "Nacht", sonntag: "Sonntag", feiertag: "Feiertag", samstag: "Samstag" };
const FEHLER_EINSATZ = "Nicht auswertbar: Die Zeiten dieses Einsatzes bitte prüfen.";
const NACHWEIS_ROLLEN = new Set(["leitung", "planer", "subplaner", "mitarbeiter", "kunde"]);
const sitzGesperrt = (sitz) => !sitz || sitz.demo === true || sitz.nurSicherung === true
  || sitz.intelligence === true || sitz.platzhalter === true || sitz.support === true;
const personVorhanden = (sitz) => !!sitz && !!sitz.person
  && ((typeof sitz.person.id === "string" && sitz.person.id.trim().length > 0)
    || (typeof sitz.person.id === "number" && Number.isFinite(sitz.person.id)));
const fehlerText = (e, ersatz) => (e && typeof e.message === "string" && e.message.trim() ? e.message : ersatz);
const MITBESTIMMUNG_HINWEIS = " (Im öffentlichen Dienst bzw. bei kirchlichen Trägern gilt dies entsprechend für den Personalrat nach PersVG bzw. die Mitarbeitervertretung nach MAV.)";

function Zeile({ e, monat }) {
  const a = e && e.auswertung && typeof e.auswertung === "object" ? e.auswertung : null;
  const anteil = a && a.jeMonat && typeof a.jeMonat === "object" && Object.hasOwn(a.jeMonat, monat) ? a.jeMonat[monat] : null;
  const arbeitszeitZuschlag = anteil && anteil.zuschlag && anteil.zuschlag.arbeitszeit && typeof anteil.zuschlag.arbeitszeit === "object"
    ? anteil.zuschlag.arbeitszeit : null;
  const zuschlag = arbeitszeitZuschlag ? Object.keys(ARTEN).filter((k) => arbeitszeitZuschlag[k] > 0)
    .map((k) => `${ARTEN[k]} ${stunden(arbeitszeitZuschlag[k])}`).join(", ") : "";
  const befunde = a && Array.isArray(a.befunde) ? a.befunde.filter((b) => b && typeof b.text === "string").map((b) => b.text) : [];
  const hinweise = [e.bestaetigt ? (e.pruefstand === PRUEFSTAND.AUTOMATISCH ? AUTOMATISCH_TEXT : e.pruefstand === PRUEFSTAND.PERSON || e.korrigiert ? null : OHNE_ANGABE_TEXT) : "noch nicht bestätigt", e.korrigiert ? "korrigiert" : null, e.abgeschlossen ? "Monat abgeschlossen" : null,
    ...(a ? befunde : [FEHLER_EINSATZ])].filter(Boolean);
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
  if (!d || typeof d !== "object" || Array.isArray(d) || d.ok === false || !Array.isArray(d.einsaetze)) {
    return <p role="alert">Die Auswertung ist gerade nicht verfügbar.</p>;
  }
  const einsaetze = d.einsaetze.filter((e) => e && typeof e === "object");
  const ruhe = (Array.isArray(d.ruhe) ? d.ruhe : []).filter((r) => r && typeof r === "object" && (r.unterschritten || r.befund));
  const vorschlaege = (Array.isArray(d.vorschlaege) ? d.vorschlaege : []).filter((v) => v && typeof v === "object");
  const abweichungObj = d.schatten && d.schatten.abweichung && typeof d.schatten.abweichung === "object" ? d.schatten.abweichung : null;
  const abweichung = abweichungObj ? Object.keys(ARTEN).filter((k) => abweichungObj[k])
    .map((k) => `${ARTEN[k]} ${abweichungObj[k].toLocaleString("de-DE")} h`) : [];
  return (
    <div role="status">
      {einsaetze.length ? (
        <table className="raster raster-stapel" aria-label="Einsätze im Monat">
          <thead><tr><th scope="col">Tag</th><th scope="col">Zeitraum</th><th scope="col">Arbeitszeit im Monat</th><th scope="col">Zuschlagszeiten</th><th scope="col">Hinweise</th></tr></thead>
          <tbody>{einsaetze.map((e) => <Zeile key={e.tag} e={e} monat={d.monat} />)}</tbody>
        </table>) : <p>Keine erfassten Einsätze in diesem Monat.</p>}
      {ruhe.map((r, i) => <p key={r.vor || `offen-${i}`}>{r.befund ? r.befund.text
        : `Ruhezeit unterschritten vor dem Einsatz ab ${zeitpunktText(r.vor)}: ${Number(r.stunden || 0).toLocaleString("de-DE")} h statt ${r.noetigStunden} h.`}</p>)}
      {d.ausgelassen > 0 && <p>{`Geteilte Dienste werden hier nicht ausgewertet: ${d.ausgelassen}.`}</p>}
      {vorschlaege.length > 0 && <p>{`Getrennt gestempelt, möglicherweise ein Einsatz: ${vorschlaege.map((v) => `${fKurz(v.beginnTag)} und ${fKurz(v.endeTag)}`).join(", ")}.`}</p>}
      {abweichung.length > 0 && <p>{`Vergleichsrechnung der Zuschlagsstunden weicht ab (nur Anzeige): ${abweichung.join(", ")}.`}</p>}
    </div>);
}

export function EinsatzAuswertungKarte({ sitz, personId, ym, api = SP, start = null }) {
  if (!auswertungAn("einsatzAuswertung") || sitzGesperrt(sitz) || !personVorhanden(sitz) || sitzRolle(sitz) !== "leitung") return null;
  if (personId === null || personId === undefined || String(personId).trim() === "") return null;
  return <Karte key={String(personId)} sitz={sitz} personId={personId} ym={ym} api={api} start={start} />;
}

function Karte({ sitz, personId, ym, api, start }) {
  const [wahl, setWahl] = useState(null);
  const [daten, setDaten] = useState(start);
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const monat = wahl ?? ym;
  const aktivRef = useRef(true);
  const seqRef = useRef(0);
  const monatRef = useRef(monat);
  const sitzRef = useRef(sitz);
  monatRef.current = monat;
  sitzRef.current = sitz;
  useEffect(() => {
    aktivRef.current = true;
    return () => { aktivRef.current = false; seqRef.current += 1; };
  }, []);

  const laden = async () => {
    if (!monat || sitzGesperrt(sitzRef.current) || !personVorhanden(sitzRef.current) || sitzRolle(sitzRef.current) !== "leitung") return;
    const gefragterMonat = monat;
    const seq = ++seqRef.current;
    setLaeuft(true); setFehler(null); setDaten(null);
    try {
      const erg = await api.einsatzAuswertung({ person: personId, monat: gefragterMonat });
      if (!aktivRef.current || seq !== seqRef.current || monatRef.current !== gefragterMonat) return;
      if (sitzGesperrt(sitzRef.current) || sitzRolle(sitzRef.current) !== "leitung") return;
      if (!erg || typeof erg !== "object" || Array.isArray(erg) || erg.ok === false || !Array.isArray(erg.einsaetze)
        || erg.monat !== gefragterMonat || String(erg.person) !== String(personId)) {
        setDaten(null);
        setFehler("Die Auswertung ist gerade nicht verfügbar.");
        return;
      }
      setDaten(erg);
    } catch (e) {
      if (!aktivRef.current || seq !== seqRef.current || monatRef.current !== gefragterMonat) return;
      setFehler(fehlerText(e, "Die Auswertung ist gerade nicht verfügbar."));
    } finally {
      if (aktivRef.current && seq === seqRef.current) setLaeuft(false);
    }
  };

  return (
    <Card className="kachel-karte auswertung-karte" data-einsatz-auswertung>
      <div className="kachel-karte-kopf"><strong>Einsätze im Monat · Rechenkern-Gegenrechnung</strong></div>
      <div>{`Zeigt die erfassten Einsätze abschnittsgenau, nur zum Lesen. Jeder Abruf wird protokolliert. Die Auswertung kann zur Leistungs- oder Verhaltenskontrolle geeignet sein und ist nach § 87 Abs. 1 Nr. 6 BetrVG mitbestimmungspflichtig: vor dem Einsatz den Betriebsrat beteiligen.${MITBESTIMMUNG_HINWEIS}`}</div>
      <div className="zeilenkachel">
        <Field label="Monat der Auswertung"><Inp type="month" value={monat} disabled={laeuft}
          onChange={(ev) => { seqRef.current += 1; setLaeuft(false); setWahl(ev.target.value); setDaten(null); setFehler(null); }} /></Field>
        <Btn disabled={laeuft || !monat} onClick={laden}>{laeuft ? "Lädt …" : "Auswerten"}</Btn>
      </div>
      {daten && daten.monat === monat && String(daten.person) === String(personId) && <Ergebnis d={daten} />}
      {fehler && <p role="alert">{fehler}</p>}
    </Card>);
}

/* Nachweise ungeplant verlängerter Einsätze: erfassen (betroffene Person oder Leitung) und entscheiden (Leitung, vier
   Augen). Geladen erst auf Knopfdruck. Ändert keine Ist-Zeit. `start`: ein schon geladener Stand (Prüfung). */
export function EinsatzNachweisKarte({ sitz, m, personId, api = SP, start = null }) {
  const rolle = sitzRolle(sitz);
  if (!auswertungAn("einsatzNachweis") || sitzGesperrt(sitz) || !personVorhanden(sitz) || !NACHWEIS_ROLLEN.has(rolle)) return null;
  if (personId === null || personId === undefined || String(personId).trim() === "") return null;
  if (rolle !== "leitung" && String(sitz.person.id) !== String(personId)) return null;
  return <Nachweise key={String(personId)} sitz={sitz} m={m} personId={personId} api={api} start={start} leitung={rolle === "leitung"} />;
}

/* Löschlauf-Vorschau der Leitung: Die Nachweise liegen neben dem Bestand — was davon fällig ist, zählt der Server.
   `stand`: Betrieb der Oberfläche, nach dessen Änderung neu gefragt wird. `start`: ein schon geladener Stand (Prüfung). */
export function LoeschlaufNachweise({ sitz, stand, api = SP, start = null }) {
  const darf = auswertungAn("einsatzNachweis") && !sitzGesperrt(sitz) && personVorhanden(sitz) && sitzRolle(sitz) === "leitung";
  const [f, setF] = useState(start);
  useEffect(() => {
    if (!darf) { setF(null); return undefined; }
    let aktiv = true;
    api.einsatzNachweis().then((d) => {
      if (!aktiv) return;
      const faellig = d && typeof d === "object" && d.ok !== false && d.faellig && typeof d.faellig === "object"
        && Number.isFinite(d.faellig.entfernt) && Number.isFinite(d.faellig.geleert)
        ? d.faellig : null;
      setF(faellig);
    }).catch(() => { if (aktiv) setF(null); });
    return () => { aktiv = false; };
  }, [darf, stand, api]);
  if (!darf || !f || !(f.entfernt > 0 || f.geleert > 0)) return null;
  return (<div data-loeschlauf-nachweise>Nachweise verlängerter Einsätze über der Frist: {f.entfernt} zu entfernen, {f.geleert} Begründungen
    zu löschen. Sie gehen mit einem Löschlauf, der auch Daten des Betriebs löscht, oder mit dem täglichen Datenschutzlauf, wenn
    dieser eingeschaltet ist.</div>);
}

const STATUS = { erfasst: "erfasst, noch nicht bestätigt", bestaetigt: "bestätigt", abgelehnt: "abgelehnt" };
const LEER = { beginn: "", ende: "", pauseMin: "", anlass: "sonstiges", begruendung: "" };

function Nachweise({ sitz, m, personId, api, start, leitung }) {
  const [liste, setListe] = useState(start);
  const [form, setForm] = useState(LEER);
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const aktivRef = useRef(true);
  const seqRef = useRef(0);
  const sitzRef = useRef(sitz);
  const leitungRef = useRef(leitung);
  sitzRef.current = sitz;
  leitungRef.current = leitung;
  useEffect(() => {
    aktivRef.current = true;
    return () => { aktivRef.current = false; seqRef.current += 1; };
  }, []);
  const name = (id) => {
    const personen = m && Array.isArray(m.personen) ? m.personen : [];
    const p = personen.find((x) => x && String(x.id) === String(id));
    return p ? `${p.vorname || ""} ${p.nachname || ""}`.trim() : "unbekannt";
  };
  const senden = async (rumpf) => {
    if (sitzGesperrt(sitzRef.current) || !personVorhanden(sitzRef.current) || !NACHWEIS_ROLLEN.has(sitzRolle(sitzRef.current))) return false;
    if (rumpf && rumpf.aktion === "entscheiden" && !leitungRef.current) return false;
    const seq = ++seqRef.current;
    setLaeuft(true); setFehler(null);
    try {
      if (rumpf) {
        await api.einsatzNachweis(rumpf);
        if (!aktivRef.current || seq !== seqRef.current) return false;
      }
      const d = await api.einsatzNachweis();
      if (!aktivRef.current || seq !== seqRef.current) return false;
      if (!d || typeof d !== "object" || Array.isArray(d) || d.ok === false || !Array.isArray(d.nachweise)) {
        setFehler("Die Nachweise sind gerade nicht verfügbar.");
        return false;
      }
      setListe(d.nachweise.filter((e) => e && typeof e === "object"));
      return true;
    } catch (e) {
      if (!aktivRef.current || seq !== seqRef.current) return false;
      setFehler(fehlerText(e, "Die Nachweise sind gerade nicht verfügbar."));
      return false;
    } finally {
      if (aktivRef.current && seq === seqRef.current) setLaeuft(false);
    }
  };
  const erfassen = async () => {
    const ok = await senden({ aktion: "erfassen", person: personId, ...form, pauseMin: form.pauseMin === "" ? 0 : Number(form.pauseMin) });
    if (ok && aktivRef.current) setForm(LEER);
  };
  const feld = (k) => (ev) => setForm({ ...form, [k]: ev.target.value });
  const gueltigeListe = Array.isArray(liste) ? liste.filter((e) => e && typeof e === "object") : [];
  const eigene = gueltigeListe.filter((e) => String(e.personId) === String(personId));
  /* Offene schwerwiegende Befunde anderer Personen: sonst fände die Leitung sie nur, wenn sie deren Akte öffnet. */
  const anderswo = leitung ? [...new Set(gueltigeListe.filter((e) => String(e.personId) !== String(personId)
    && e.status === "erfasst" && schwer(e)).map((e) => name(e.personId)))] : [];

  return (
    <Card className="kachel-karte auswertung-karte" data-einsatz-nachweis>
      <div className="kachel-karte-kopf"><strong>Verlängerte Einsätze nachweisen</strong></div>
      <div>{`Hält einen ungeplant verlängerten Einsatz mit Beginn und Ende fest. Der Nachweis ändert keine Ist-Zeit, kein Stundenkonto und keine Lohnausgabe. Die Nachweiserfassung kann zur Leistungs- oder Verhaltenskontrolle geeignet sein und ist nach § 87 Abs. 1 Nr. 6 BetrVG mitbestimmungspflichtig: vor dem Einsatz den Betriebsrat beteiligen.${MITBESTIMMUNG_HINWEIS}`}</div>
      {!Array.isArray(liste) && <Btn kind="primary" disabled={laeuft} onClick={() => senden(null)}>{laeuft ? "Lädt …" : "Nachweise anzeigen"}</Btn>}
      {Array.isArray(liste) && (<>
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

const schwer = (e) => !!e && Array.isArray(e.befunde) && e.befunde.some((b) => b && b.art === "schwerwiegend");

function Eintrag({ e, name, leitung, laeuft, senden }) {
  const [grund, setGrund] = useState("");
  const [selbst, setSelbst] = useState(false);
  const darfEntscheiden = e.status === "erfasst" && leitung && (e.weg === "unabhaengig" || e.weg === "selbst");
  const befunde = Array.isArray(e.befunde) ? e.befunde.filter((b) => b && typeof b.text === "string") : [];
  const entscheiden = (entscheidung) => {
    if (!darfEntscheiden) return;
    senden({ aktion: "entscheiden", id: e.id, entscheidung, begruendung: grund,
      ...(e.weg === "selbst" && selbst ? { selbstbestaetigung: true } : {}) });
  };
  return (
    <div data-nachweis={e.id}>
      <p>{`${zeitpunktText(e.startAm)} bis ${zeitpunktText(e.endeAm)}, Pause ${e.pauseMin} min: ${STATUS[e.status] || e.status}`}
        {e.selbstbestaetigt ? " (Selbstbestätigung)" : ""}{e.anlass === "notlage" ? " · akute Notlage" : ""}</p>
      <p>{e.grundGeloescht ? `Erfasst von ${name(e.erfasstVon)} · Begründung gelöscht` : `Erfasst von ${name(e.erfasstVon)}: ${e.begruendung}`}
        {e.entschiedenVon ? ` · Entschieden von ${name(e.entschiedenVon)}${e.entschiedenAm ? ` am ${zeitpunktText(e.entschiedenAm)}` : ""}${e.entscheidungsgrund ? `: ${e.entscheidungsgrund}` : ""}` : ""}</p>
      {befunde.map((b) => <p key={b.code} data-befund={b.art}>{b.art === "schwerwiegend" ? <strong>{b.text}</strong> : b.text}</p>)}
      {schwer(e) && <p>Eine Bestätigung hält nur fest, was geleistet wurde. Sie genehmigt keine Planung und bewertet nicht die Rechtmäßigkeit.</p>}
      {darfEntscheiden && (
        <div data-entwurf="" className="zeilenkachel">
          <Field label={schwer(e) ? "Ergebnis der Prüfung (Pflicht)" : e.weg === "selbst" ? "Begründung der Selbstbestätigung (Pflicht)" : "Begründung der Entscheidung"}><Inp value={grund} maxLength={300} onChange={(ev) => setGrund(ev.target.value)} /></Field>
          {e.weg === "selbst" && <label><input type="checkbox" checked={selbst} onChange={(ev) => setSelbst(ev.target.checked)} />
            {" "}Selbstbestätigung: Es gibt keine zweite berechtigte Leitungsperson.</label>}
          <Btn kind="primary" disabled={laeuft || (e.weg === "selbst" && (!selbst || grund.trim().length < 10)) || (schwer(e) && grund.trim().length < 10)} onClick={() => entscheiden("bestaetigen")}>Bestätigen</Btn>
          <Btn kind="danger" disabled={laeuft || grund.trim().length < 10} onClick={() => entscheiden("ablehnen")}>Ablehnen</Btn>
        </div>)}
      {e.status === "erfasst" && !darfEntscheiden && leitung && <p>Darüber muss eine andere Leitungsperson entscheiden.</p>}
    </div>);
}
