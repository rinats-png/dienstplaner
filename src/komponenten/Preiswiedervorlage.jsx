import { useEffect, useRef, useState } from "react";
import { Card, Btn, Inp, Sel } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { auswertungAn } from "../lib/auswertung-schalter.js";

const geld = cent => (cent / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR" });
const zeit = iso => new Date(iso).toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
const feld = { display: "grid", gap: 5, minWidth: 0 };
const reihe = { display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" };
const hoch = { minHeight: 44, maxWidth: "100%" };
function Feld({ titel, ...props }) {
  return <label style={feld}>{titel}<Inp style={hoch} required maxLength={500} {...props} /></label>;
}
function Angebot({ a }) {
  return <div>
    <strong>{a.status} · ab {a.wirksamAm} vorgesehen</strong>
    <div>Monatlich netto {geld(a.alt)} → {geld(a.neu)} zuzüglich gesetzlicher Umsatzsteuer</div>
    <p>{a.konditionen}</p>
    {a.antwort && <div>Ihre Entscheidung · {a.antwort}</div>}
    <div>Erstellt am {a.erstellt} · Preisversion {a.preisversion} · Vertragsfassung {a.fassung}</div>
    <div>Sonderkündigung bis einschließlich {a.sonderkuendigungBis}</div>
  </div>;
}

export function Preiswiedervorlage({ intern = false }) {
  const aktivSchalter = auswertungAn("preiswiedervorlage");
  const [liste, listeSetzen] = useState([]);
  const [wahl, waehlen] = useState("");
  const [daten, setzen] = useState(null);
  const [aktion, artSetzen] = useState("telefon");
  const [status, melden] = useState("");
  const [laeuft, starten] = useState(false);
  const [inaktiv, aus] = useState(false);
  const [unklar, sperren] = useState(false);
  const lauf = useRef(null);
  const a = intern ? daten?.angebote.at(-1) : daten?.angebot;
  const neu = intern && (!a || a.status === "abgeschlossen");
  const art = neu ? "angebot" : aktion;

  async function laden(ziel, rumpf) {
    lauf.current?.abort();
    const id = new AbortController();
    lauf.current = id;
    starten(true);
    melden("");
    const betrieb = ziel ? JSON.parse(ziel) : {};
    const query = ziel && !rumpf ? "?" + new URLSearchParams(betrieb) : "";
    try {
      const r = await fetch("/api/preiswiedervorlage" + query, {
        credentials: "same-origin", cache: "no-store", signal: id.signal,
        ...(rumpf ? { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...rumpf, ...betrieb, id: a?.id ?? null, revision: daten.revision, stand: daten.stand }) } : {}),
      });
      const d = await r.json();
      if (id.signal.aborted) return;
      if (d.inaktiv) { aus(true); return; }
      if (!r.ok) {
        if (!intern && !rumpf && r.status === 409) { setzen(null); return; }
        if (r.status >= 500 || !rumpf || (r.status === 409 && d.fehler?.includes("neu laden"))) sperren(true);
        melden(d.fehler || "Bitte erneut anmelden.");
        return;
      }
      if (d.liste) {
        listeSetzen(d.liste);
        if (d.unlesbar) melden("Einzelne Verträge sind nicht lesbar.");
      }
      setzen(d.ansicht ?? null);
      sperren(false);
      if (rumpf) {
        artSetzen("telefon");
        melden("Gespeichert. Es wurde keine Abrechnung ausgelöst.");
        if (intern) listeSetzen(alt => alt.map(e => e.raum === betrieb.raum && e.mandantId === betrieb.mandantId
          ? { ...e, faellig: d.ansicht.faellig, status: d.ansicht.angebote.at(-1).status } : e));
      }
    } catch {
      if (!id.signal.aborted) { sperren(true); melden("Stand unklar. Bitte neu laden."); }
    } finally { if (!id.signal.aborted) starten(false); }
  }
  useEffect(() => {
    if (!aktivSchalter) return;
    laden("");
    return () => lauf.current?.abort();
  }, [aktivSchalter]);
  function senden(e) {
    e.preventDefault();
    if (laeuft || unklar) return;
    const b = Object.fromEntries(new FormData(e.currentTarget));
    b.bestaetigt = b.bestaetigt === "ja";
    if (intern) {
      b.art = art;
      if (neu) { b.alt = Number(b.alt); b.neu = Number(b.neu); }
      if (b.kontaktAm) b.kontaktAm = new Date(b.kontaktAm).toISOString();
      e.currentTarget.elements.namedItem("zweifaktor").value = "";
    } else b.art = e.nativeEvent.submitter?.value;
    laden(wahl, b);
  }
  if (!aktivSchalter || inaktiv || (!intern && !a && !status)) return null;
  return <Card style={{ padding: 18, marginBottom: 18, overflowWrap: "anywhere", lineHeight: 1.5 }}>
    <section aria-label="Preisangebot" aria-busy={laeuft} style={{ display: "grid", gap: 12, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <h2 style={{ margin: 0, fontSize: 18 }}>{intern ? "Preisangebote und Wiedervorlagen" : "Ihr Preisangebot"}</h2>
      {intern && <label style={feld}>Betrieb · {liste.filter(x => x.faellig).length} persönlich fällig
        <Sel style={hoch} disabled={laeuft} value={wahl} onChange={e => {
          const wert = e.target.value;
          waehlen(wert); setzen(null); artSetzen("telefon"); laden(wert);
        }}>
          <option value="">Betrieb auswählen</option>
          {liste.map(({ raum, mandantId, faellig, status: stand }) => <option key={raum + ":" + mandantId} value={JSON.stringify({ raum, mandantId })}>
            {faellig ? "Fällig · " : ""}{raum} / {mandantId} {stand || ""}
          </option>)}
        </Sel>
      </label>}
      <div style={reihe}><Btn disabled={laeuft} style={hoch} onClick={() => laden(wahl)}>Neu laden</Btn>
        <span role="status">{laeuft ? "Bitte warten …" : status}</span></div>
      {daten && <>
        {!daten.angenommen && <strong>Bitte zuerst die geltenden Vertragsunterlagen prüfen und annehmen.</strong>}
        {a && <Angebot a={a} />}
        <div style={{ color: C.dim }}>Schweigen ändert weder Preis noch Leistung. Es löst keine Kündigung, Sperre oder Zahlungsverzug aus.</div>
        {intern && daten.angebote.slice().reverse().map(v => <details key={v.id}>
          <summary style={hoch}>Verlauf ab {v.erstellt} · {v.status}</summary>
          <Angebot a={v} />
          <div>Empfängerkennung {v.empfaenger} · Kunde {v.termine.kunde.map(t => t.datum).join(", ")} · Betreiber {v.termine.betreiber.map(t => t.datum).join(", ")}</div>
          <ul>{v.verlauf.map((e, i) => <li key={i}>{zeit(e.am)} · {e.durch} · {e.art} {e.weg}
            {e.kontaktAm && " · Anruf " + zeit(e.kontaktAm)} {e.grundlage} {e.ergebnis} {e.folge}</li>)}</ul>
          {Object.entries(v.versand).map(([k, e]) => <div key={k}>{k} · {zeit(e.am)} · {e.status}</div>)}
        </details>)}
        {intern && !neu && <label style={feld}>Vorgang
          <Sel value={aktion} style={hoch} disabled={laeuft} onChange={e => artSetzen(e.target.value)}>
            <option value="telefon">Telefonischen Kontaktversuch dokumentieren</option>
            <option value="abschluss">Persönliche Entscheidung dokumentieren und abschließen</option>
          </Sel>
        </label>}
        {(intern ? !neu || daten.angenommen : daten.antwortMoeglich) && <form key={wahl + daten.revision + art} onSubmit={senden}>
          <fieldset disabled={laeuft || unklar} style={{ ...feld, border: 0, padding: 0, margin: 0, gap: 12 }}>
            {intern && (neu ? <>
              <div>Preisversion {daten.version} · {daten.fassung} · frühestens {daten.termine.fruehestensAb}. Vorschlag mit drei Kalendermonaten und mindestens 90 Tagen.</div>
              <Feld titel="Personenkennung der benannten Vertragsleitung" name="empfaenger" readOnly={!!daten.empfaenger} defaultValue={daten.empfaenger} />
              <Feld titel="Bisher monatlich netto in Cent" name="alt" type="number" min="0" step="1" />
              <Feld titel="Angebot monatlich netto in Cent" name="neu" type="number" min="0" step="1" />
              <Feld titel="Geplanter Beginn" name="wirksamAm" type="date" min={daten.termine.fruehestensAb} defaultValue={daten.termine.vorschlag} />
              <Feld titel="Konditionen und Leistungsumfang für die Vertragsleitung" name="konditionen" maxLength={1200} />
              <Feld titel="Interner Nachweis der Konditionen und Berechtigung" name="grundlage" />
            </> : <>
              {art === "telefon" ? <Feld titel="Anruf in Ortszeit des Geräts" name="kontaktAm" type="datetime-local" step="1" />
                : <label style={feld}>Entscheidung · getrennt umsetzen, geändertes Angebot neu vorlegen
                  <Sel name="weg" required style={hoch} defaultValue=""><option value="">Bitte auswählen</option>
                    {daten.wege.map(w => <option key={w}>{w}</option>)}</Sel></label>}
              <Feld titel="Ergebnis und Begründung" name="ergebnis" />
              <Feld titel="Folgehandlung und Termin" name="folge" />
            </>)}
            {intern && <Feld titel="Zweiter Faktor" name="zweifaktor" type="password" autoComplete="one-time-code" />}
            <label style={hoch}><input name="bestaetigt" value="ja" required type="checkbox" /> {intern
              ? "Ich bestätige die Angaben und meine Berechtigung persönlich."
              : "Ich bin vertretungsberechtigt und habe Angebot sowie Vertragsunterlagen geprüft."}</label>
            <button hidden disabled type="submit">Bitte eine Aktion auswählen</button>
            <div style={reihe}>{intern ? <Btn type="submit" style={hoch}>{neu ? "Angebot vorlegen und Versand vormerken" : art === "telefon" ? "Kontakt speichern" : "Vorgang abschließen"}</Btn>
              : <><Btn type="submit" value="abgelehnt" style={hoch}>Angebot ablehnen</Btn>
                <Btn type="submit" value="zugestimmt" style={hoch}>Diesem Angebot ausdrücklich zustimmen</Btn></>}</div>
          </fieldset>
        </form>}
        {!intern && a.status === "offen" && !daten.antwortMoeglich && <div>Bitte den aktuellen Stand mit CENTRIC klären.</div>}
      </>}
    </section>
  </Card>;
}
