import { useState, useRef, useEffect } from "react";
import { Btn, Card, CardHead, Field, Inp, Sel, Laden, Leer } from "../ui/bausteine.jsx";
import { slaRuf, zugangsdaten } from "../speicher.js";
import { auswertungAn } from "../lib/auswertung-schalter.js";
import { mitFrischemBetreiberFaktorAntwort } from "../lib/betreiber-faktor-prompt.js";

const namen = { wartung: "Wartung", sicherheit: "Dringende Sicherheitswartung", ohne: "Unterbrechungsfreie Aktualisierung",
  stoerung: "Störung", kunde: "Nachgewiesene kundenseitige Ursache", messung: "Nachgewiesene Verfügbarkeit aller Kernfunktionen" };
const zeit = (t) => t ? new Date(t).toLocaleString("de-DE", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin", }) : "offen";
const minuten = (ms) => (ms / 60000).toLocaleString("de-DE", { maximumFractionDigits: 2 }) + " min";
const datum = (t) => t ? new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "";
const aktuell = () => Number(new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", year: "numeric" }).format(new Date()));

function zeitraum(e) {
  return namen[e.art] + " · " + zeit(e.von) + " bis " + zeit(e.bis) + " (Berlin)" +
    (e.bis ? " · " + minuten(e.bis - e.von) : "") + " · " + e.funktionen.join(", ");
}

export function Wartungshinweis() {
  const aktivSchalter = auswertungAn("slaWartung");
  const [liste, setzen] = useState([]);
  useEffect(() => {
    if (!aktivSchalter) { setzen([]); return; }
    let aktiv = true, lauf = false;
    const sitzung = zugangsdaten();
    async function laden() {
      if (!aktiv || lauf || document.hidden || !sitzung || sitzung.demo) return;
      lauf = true;
      try {
        const r = await slaRuf({ banner: "1" });
        if (aktiv) setzen(sitzung === zugangsdaten() && !r.ausSpeicher && r.status === 200 ? r.daten.hinweise : []);
      } catch { if (aktiv) setzen([]); }
      finally { lauf = false; }
    }
    void laden();
    const takt = setInterval(laden, 60000);
    document.addEventListener("visibilitychange", laden);
    return () => { aktiv = false; clearInterval(takt); document.removeEventListener("visibilitychange", laden); };
  }, [aktivSchalter]);
  return aktivSchalter && liste.length ? <aside aria-label="Betriebshinweise" aria-live="polite">
    {liste.map((e) => <p key={e.id}>{zeitraum(e)}{e.beginn ? " · läuft" : ""}</p>)}
  </aside> : null;
}

function Jahresbericht({ daten }) {
  const s = daten.statistik;
  return <>
    {s ? <>
      <p>{zeit(s.von)} bis {zeit(s.bis)} (Berlin) · Jahresziel 99,5 %
        {s.internesZiel && " · internes Ziel mindestens 99,9 %"}</p>
      <p>{s.quote === null ? "Quote offen" : "Verfügbarkeit " + s.quote.toLocaleString("de-DE", { maximumFractionDigits: 5 }) + " %"}
        {" · Bezugszeit " + minuten(s.bezug) + " · Ausfall " + minuten(s.ausfall) + " · unbekannt " + minuten(s.unbekannt)}</p>
      <details><summary>Monatliche Wartungszeiten und Ausfälle</summary>
        {s.monate.map((m) => <p key={m.monat}>{m.monat}/{s.jahr} · geplant ausgefallen {minuten(m.geplant)}
          {" · ausgenommen " + minuten(m.ausgenommen) + " von 240 min · angerechneter Ausfall " + minuten(m.ausfall)}
          {" · kundenseitig " + minuten(m.kundenursache) + " · unbekannt " + minuten(m.unbekannt)}</p>)}
      </details>
    </> : <Leer titel="Kein auswertbarer Vertragszeitraum" text="Für dieses Kalenderjahr liegt kein Vertragszeitraum zur Auswertung vor." />}
    <details><summary>Verlauf im Betrieb</summary>
      {!daten.verlauf?.length && <p>Noch keine Einträge.</p>}
      {daten.verlauf?.map((e) => <details key={e.id}>
        <summary>{zeitraum(e)} · {e.absage ? "abgesagt" : e.abschluss ? "abgeschlossen" : "erfasst"}</summary>
        {e.angekuendigt && <p>An beide Kontakte gesendet am {zeit(e.angekuendigt)}</p>}
        {e.historie.map((h, i) => <p key={i}>{zeit(h.am)} · {h.aktion} · {zeit(h.von)} bis {zeit(h.bis)}</p>)}
        {e.ausfaelle.map((x, i) => <p key={i}>Ausfall {zeit(x.von)} bis {zeit(x.bis)}</p>)}
      </details>)}
    </details>
  </>;
}

function Eingabe({ daten, alarme, speichern, laeuft }) {
  const [id, waehle] = useState("");
  const [art, setArt] = useState("wartung");
  const e = daten.liste.find((x) => x.id === id);
  const typ = e?.art ?? art;
  const messung = ["messung", "kunde"].includes(typ);
  const ausfall = e?.ausfaelle.at(-1);
  function senden(event) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const aktion = event.nativeEvent.submitter?.value;
    if (!aktion) return;
    speichern({ aktion, id, art: typ, von: Date.parse(String(f.get("von"))), bis: Date.parse(String(f.get("bis"))),
      bereiche: f.getAll("bereich"), alarm: f.get("alarm"), beleg: f.get("beleg"), geprueft: f.has("geprueft"),
      kontakte: [f.get("haupt"), f.get("vertretung")] });
  }
  const knopf = (wert, text) => <Btn value={wert} type="submit">{text}</Btn>;
  return <form onSubmit={senden}>
    <fieldset disabled={laeuft}>
      <legend>Mitteilungen und Ausfallzeiten</legend>
      <p>{daten.versand ? "E-Mail-Versand freigegeben" : "E-Mail-Versand aus. Aufträge bleiben vorgemerkt."}</p>
      {daten.pilot ? <p>Kontakte laut Pilotvertrag</p> : <details>
        <summary>Hauptkontakt und Vertretung für Wartung und Vertragsereignisse benennen · {daten.benanntAm ? zeit(daten.benanntAm) : "noch offen"}</summary>
        <Field label="Personenkennung Hauptkontakt"><Inp name="haupt" /></Field>
        <Field label="Personenkennung Vertretung"><Inp name="vertretung" /></Field>
        {knopf("kontakte", "Geprüfte Zuordnung speichern")}
      </details>}
      <Field label="Vorgang"><Sel value={id} onChange={(ev) => waehle(ev.target.value)}>
        <option value="">Neu anlegen</option>
        {daten.verlauf.filter((x) => !x.absage && !x.abschluss && !["messung", "kunde"].includes(x.art))
          .map((x) => <option key={x.id} value={x.id}>{namen[x.art]} · {zeit(x.von)}</option>)}
      </Sel></Field>
      {!e && <Field label="Art"><Sel value={art} onChange={(ev) => setArt(ev.target.value)}>
        {Object.entries(namen).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
      </Sel></Field>}
      <div key={id + typ}>
        {typ === "stoerung" && !e && <Field label="Alarm aus der Überwachung"><Sel name="alarm">
          <option value="">Alarm auswählen</option>
          {alarme.map((x) => <option key={x.id} value={x.id}>{x.kennung} · {zeit(Date.parse(x.beginn))}</option>)}
        </Sel></Field>}
        {messung && <Field label="Nachweisreferenz ohne Personendaten"><Inp name="beleg" maxLength={80} /></Field>}
        {!messung && !e?.beginn && <fieldset><legend>Betroffene Funktionen</legend>
          {Object.entries(daten.bereiche).map(([k, n]) =>
            <p key={k}><label><input type="checkbox" name="bereich" value={k} defaultChecked={e?.bereiche.includes(k)} /> {n}</label></p>)}
        </fieldset>}
        <p>Eingabe in Gerätezeit ({Intl.DateTimeFormat().resolvedOptions().timeZone}). Anzeige in Berliner Zeit.</p>
        <Field label={e?.beginn ? "Tatsächlicher Ausfall ab" : "Beginn"}><Inp type="datetime-local" name="von" defaultValue={datum(e?.beginn ? null : e?.von)} /></Field>
        <Field label={e?.beginn ? "Ausfallende oder neues Wartungsende" : "Ende"}><Inp type="datetime-local" name="bis" defaultValue={datum(e?.beginn ? null : e?.bis)} /></Field>
        <p><label><input type="checkbox" name="geprueft" /> Zuordnung, Nachweis oder Behebung für diese Aktion geprüft</label></p>
        {!e ? knopf("anlegen", "Vorgang anlegen") : <>
          {!e.beginn && <>{knopf("aendern", "Plan ändern")}{knopf("absagen", "Absagen")}{knopf("beginn", "Jetzt beginnen")}</>}
          {knopf("verzoegert", "Verzögerung mitteilen")}
          {e.beginn && (ausfall && !ausfall.bis ? knopf("wiederhergestellt", "Ausfallende bestätigen") :
            <>{typ !== "ohne" && knopf("ausfall", "Ausfall erfassen")}{knopf("abschluss", "Geprüft abschließen")}</>)}
        </>}
      </div>
    </fieldset>
    <details><summary>Versandverlauf</summary>
      {daten.liste.flatMap((x) => x.post.map((p, i) => <p key={x.id + i}>{zeit(p.am)} · {p.grund} · {p.erledigt ? "beide gesendet" :
        p.ersetzt ? "ersetzt" : p.laeuft ? "Versandstatus prüfen" : p.kontaktfehler ? "Kontakte prüfen" :
          p.gesendet.filter(Boolean).length + " von 2 gesendet"}</p>))}
    </details>
  </form>;
}

export function SlaWartung({ betreiber = false, alarme = [] }) {
  const aktivSchalter = auswertungAn("slaWartung");
  const [jahr, setJahr] = useState(aktuell);
  const [ziele, setZiele] = useState(null);
  const [wahl, setWahl] = useState("");
  const [daten, setDaten] = useState(null);
  const [fehler, setFehler] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  const nummer = useRef(0);

  async function laden(a, ziel = wahl, j = jahr) {
    const n = ++nummer.current;
    const sitzung = zugangsdaten();
    setLaeuft(true);
    setFehler("");
    if (!a) setDaten(null);
    const [raum, mandantId] = ziel.split("/");
    const query = ziel ? { raum, mandantId, jahr: String(j) } : { jahr: String(j) };
    try {
      const r = a ? await mitFrischemBetreiberFaktorAntwort((code) => {
        if (n !== nummer.current || sitzung !== zugangsdaten()) throw new Error();
        return slaRuf(query, { ...a, anker: daten.anker, version: daten.version, code });
      }, { aktion: "Änderung für " + ziel }) : await slaRuf(query);
      if (n !== nummer.current || sitzung !== zugangsdaten()) return;
      if (r.status !== 200 || !r.daten || r.ausSpeicher) {
        setFehler(r.daten?.fehler || "Stand nicht verfügbar.");
      } else if (betreiber && !ziel) setZiele(r.daten);
      else setDaten(r.daten);
    } catch { if (n === nummer.current) setFehler("Verbindung unterbrochen. Bitte vor weiteren Änderungen neu laden."); }
    finally { if (n === nummer.current) setLaeuft(false); }
  }
  useEffect(() => {
    if (!aktivSchalter) return;
    void laden(null, "", aktuell());
    return () => { nummer.current++; };
  }, [aktivSchalter]);
  if (!aktivSchalter) return null;
  return <Card still>
    <CardHead right={<Btn disabled={laeuft} onClick={() => laden(null)}>Neu laden</Btn>}>Verfügbarkeit und Wartung</CardHead>
    {betreiber && ziele && <>
      {ziele.unlesbar > 0 && <p role="alert">Einige Verträge sind nicht lesbar.</p>}
      <Field label="Betroffener Betrieb"><Sel disabled={laeuft} value={wahl}
        onChange={(ev) => { setWahl(ev.target.value); void laden(null, ev.target.value); }}>
        <option value="">Betrieb auswählen</option>
        {ziele.vertraege.map((v) => {
          const wert = v.raum + "/" + v.mandantId;
          return <option key={wert} value={wert}>{wert} · {v.status}</option>;
        })}
      </Sel></Field>
    </>}
    {(!betreiber || wahl) && <Field label="Kalenderjahr"><Sel disabled={laeuft} value={jahr}
      onChange={(ev) => { setJahr(Number(ev.target.value)); void laden(null, wahl, Number(ev.target.value)); }}>
      {Array.from({ length: aktuell() - 1999 }, (_, i) => <option key={i}>{aktuell() - i}</option>)}
    </Sel></Field>}
    {laeuft && <div aria-busy="true"><Laden text="Verfügbarkeit wird geladen" /></div>}
    {fehler && <p role="alert">{fehler}</p>}
    {daten && <Jahresbericht daten={daten} />}
    {betreiber && daten?.liste && <Eingabe key={wahl + ":" + daten.version} daten={daten}
      alarme={alarme} speichern={(a) => laden(a)} laeuft={laeuft} />}
  </Card>;
}
