import { useCallback, useEffect, useId, useState } from "react";
import { C } from "../farben.js";
import { Btn, H1, Card, CardHead, Lab } from "../ui/bausteine.jsx";
import { Hinweisband } from "../gestalt/ansichten.jsx";
import { zugangsdaten, rueckmeldungenHolen, rueckmeldungSenden } from "../speicher.js"; import { KontaktEingang } from "../komponenten/kontakt-eingang.jsx"; import { mitFrischemBetreiberFaktorAntwort } from "../lib/betreiber-faktor-prompt.js";

/* ==========================================================================
   RÜCKMELDUNGEN UND SUPPORTANFRAGEN (Beschlüsse 106/107)

   Nur in Pilotbetrieben sichtbar (der Server entscheidet). Eine Liste für alles: Fehler, Wunsch, Bedienung, Frage,
   Onboarding und die Rückmeldung an Tag 0, 7, 30 und 60. Erinnert wird in der Anwendung, ohne E-Mail.
   Die Diagnoseangaben sind freiwillig und werden vor dem Senden angezeigt.
   ========================================================================== */

export const ART_NAMEN = Object.freeze({ fehler: "Etwas funktioniert nicht", wunsch: "Funktionswunsch", bedienung: "Bedienung ist umständlich",
  frage: "Frage an den Support", onboarding: "Termin zur Einführung" });
export const PHASEN_NAMEN = Object.freeze({ tag0: "Tag 0 · Ausgangssituation", tag7: "Tag 7 · Erste Erfahrungen",
  tag30: "Tag 30 · Zwischenstand", tag60: "Tag 60 · Abschluss" });
const PHASEN_FRAGE = Object.freeze({
  tag0: "Wie gut läuft eure Dienstplanung heute, vor CENTRIC? Was kostet am meisten Zeit?",
  tag7: "Wie gut ist der Einstieg gelungen? Wo habt ihr gehakt?",
  tag30: "Wie zufrieden seid ihr bisher? Was fehlt im Alltag?",
  tag60: "Wie zufrieden seid ihr insgesamt? Was hat sich bei der Planung geändert?" });
export const STATUS_NAMEN = Object.freeze({ offen: "Offen", in_arbeit: "In Arbeit", erledigt: "Erledigt" });

const datum = (t) => (typeof t === "string" && t.length >= 10 ? `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}` : "");
const titel = (e) => (e.art === "phase" ? `${PHASEN_NAMEN[e.phase] || e.phase} · ${e.bewertung} von 10` : ART_NAMEN[e.art] || e.art);
/** Browserfamilie und Fenstergröße, sonst nichts; keine Kennung des Geräts. */
export function diagnoseAngaben(w = typeof window === "undefined" ? null : window) {
  if (!w) return {};
  const ua = (w.navigator && w.navigator.userAgent) || "";
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Andere";
  return { browser, ...(w.innerWidth ? { fenster: `${w.innerWidth}x${w.innerHeight}` } : {}) };
}
const diagnoseText = (d) => [d.browser && `Browser ${d.browser}`, d.fenster && `Fenster ${d.fenster}`].filter(Boolean).join(", ");
const istDemo = () => { try { return !!(zugangsdaten() || {}).demo; } catch { return false; } };

/** Lädt, sobald `aktiv`; `neu` lädt noch einmal. */
function useRueckmeldungen(holen, aktiv) {
  const [daten, setDaten] = useState(null);
  const [fehler, setFehler] = useState(false);
  const neu = useCallback(() => {
    setFehler(false);
    return Promise.resolve().then(holen).then(
      (erg) => { setDaten(erg); setFehler(false); },
      () => { setFehler(true); },
    );
  }, [holen]);
  useEffect(() => { if (aktiv) neu(); }, [aktiv, neu]);
  return [daten, neu, fehler];
}

export function RueckmeldungenLadefehler({ neu }) {
  return (
    <Hinweisband ton="warn" role="alert"
      aktion={<Btn size="sm" type="button" onClick={neu}>Erneut laden</Btn>}>
      Die Rückmeldungen konnten gerade nicht geladen werden.
    </Hinweisband>);
}

/** Erinnerung auf der Startseite: nur, wenn eine Rückmeldung fällig ist. */
export function RueckmeldungErinnerung({ sitz, gehZu, holen = rueckmeldungenHolen }) {
  const rolle = sitz && sitz.person && sitz.person.rolle;
  const [d] = useRueckmeldungen(holen, (rolle === "leitung" || rolle === "planer") && !istDemo());
  if (!d || !d.faellig) return null;
  return (
    <Hinweisband ton="accent">
      <span>Pilotphase: Eine kurze Rückmeldung ist fällig ({PHASEN_NAMEN[d.faellig]}). </span>
      <Btn size="sm" onClick={() => gehZu("hilfe")}>Zur Rückmeldung</Btn>
    </Hinweisband>);
}

function Feld({ label, hinweis, children }) {
  const id = useId();
  return (
    <div style={{ marginBottom: 10 }}>
      <label htmlFor={id} style={{ display: "block", fontSize: 12.5, fontWeight: 600, color: C.dim, marginBottom: 5 }}>{label}</label>
      {children(id)}
      {hinweis && <span style={{ display: "block", fontSize: 12, color: C.dim, marginTop: 4, lineHeight: 1.45 }}>{hinweis}</span>}
    </div>);
}

function Eintrag({ e, children }) {
  return (
    <li style={{ borderTop: `1px solid ${C.lineSoft}`, padding: "10px 0" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <strong style={{ fontSize: 14, color: C.text }}>{titel(e)}</strong>
        <Lab>{datum(e.am)} · {STATUS_NAMEN[e.status] || e.status}{e.rolle ? ` · ${e.rolle}` : ""}</Lab>
      </div>
      {e.text && <div style={{ fontSize: 13.5, lineHeight: 1.55, whiteSpace: "pre-wrap", overflowWrap: "anywhere", color: C.text }}>{e.text}</div>}
      {e.diagnose && <Lab>Mitgeschickt: {diagnoseText(e.diagnose)}</Lab>}
      {e.antwort && <div style={{ fontSize: 13.5, lineHeight: 1.55, whiteSpace: "pre-wrap", marginTop: 6, paddingLeft: 10,
        borderLeft: `3px solid ${C.accent}`, color: C.text }}><Lab>Antwort · {datum(e.antwortAm)}</Lab>{e.antwort}</div>}
      {children}
    </li>);
}

/** Die Karte in der Ansicht „Hilfe“. */
export function Rueckmeldungen({ sitz, holen = rueckmeldungenHolen, senden = rueckmeldungSenden }) {
  const [d, neu, fehler] = useRueckmeldungen(holen, !!(sitz && sitz.person) && !istDemo());
  if (fehler && !d) return <RueckmeldungenLadefehler neu={neu} />;
  if (!d) return null;
  return (
    <>
      {fehler && <RueckmeldungenLadefehler neu={neu} />}
      <RueckmeldungenKarte d={d} neu={neu} senden={senden} />
    </>);
}

export function RueckmeldungenKarte({ d, neu, senden }) {
  const [art, setArt] = useState("fehler");
  const [text, setText] = useState("");
  const [bewertung, setBewertung] = useState("");
  const [diagnose, setDiagnose] = useState(false);
  const [meldung, setMeldung] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  if (!d || !d.verfuegbar) return null;
  const phase = d.faellig && art === "phase" ? d.faellig : null;
  const angaben = diagnoseAngaben();

  const absenden = async (rumpf, danach) => {
    setLaeuft(true); setMeldung(null);
    try {
      const r = await senden(rumpf);
      if (r.status === 200 || r.status === 201) { if (danach) danach(); await neu(); }
      else setMeldung({ ok: false, text: (r.daten && (r.daten.text || r.daten.fehler)) || "Das hat nicht geklappt." });
    } catch { setMeldung({ ok: false, text: "Das hat nicht geklappt. Versuch es noch einmal." }); }
    setLaeuft(false);
  };
  const melden = (e) => {
    e.preventDefault();
    if (phase && bewertung === "") { setMeldung({ ok: false, text: "Bitte bewerte von 0 bis 10." }); return; }
    if (!phase && !text.trim()) { setMeldung({ ok: false, text: "Bitte beschreibe kurz, worum es geht." }); return; }
    const rumpf = phase ? { aktion: "melden", art: "phase", phase, bewertung: Number(bewertung), text }
      : { aktion: "melden", art: art === "phase" ? "fehler" : art, text, ...(diagnose ? { diagnose: angaben } : {}) };
    absenden(rumpf, () => { setText(""); setBewertung(""); setArt("fehler"); setDiagnose(false);
      setMeldung({ ok: true, text: "Danke, die Meldung ist angekommen. Die Antwort erscheint hier." }); });
  };

  return (
    <Card>
      <CardHead right={<Lab>Pilotphase</Lab>}>Rückmeldung und Support</CardHead>
      <form onSubmit={melden} noValidate style={{ padding: "0 var(--pad-x) 14px" }}>
        {d.faellig && art !== "phase" && (
          <Hinweisband ton="accent">
            <span>Fällig: {PHASEN_NAMEN[d.faellig]}. </span>
            <Btn size="sm" type="button" onClick={() => { setArt("phase"); setMeldung(null); }}>Jetzt bewerten</Btn>
          </Hinweisband>)}
        <Feld label="Worum geht es?">{(id) => (
          <select id={id} className="inp" value={phase ? "phase" : art === "phase" ? "fehler" : art} onChange={(e) => setArt(e.target.value)} style={{ width: "100%" }}>
            {d.faellig && <option value="phase">{PHASEN_NAMEN[d.faellig]}</option>}
            {Object.entries(ART_NAMEN).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
          </select>)}</Feld>
        {phase && (
          <Feld label="Bewertung von 0 (schlecht) bis 10 (sehr gut)">{(id) => (
            <select id={id} className="inp" value={bewertung} onChange={(e) => setBewertung(e.target.value)} style={{ width: "100%" }}>
              <option value="">Bitte wählen</option>
              {Array.from({ length: 11 }, (_, n) => <option key={n} value={n}>{n}</option>)}
            </select>)}</Feld>)}
        <Feld label={phase ? PHASEN_FRAGE[phase] : "Beschreibung"}
          hinweis="Geht an CENTRIC. Bitte keine Namen, Kontaktdaten oder Gesundheitsangaben eintragen.">{(id) => (
          <textarea id={id} className="inp" rows={4} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)}
            style={{ width: "100%", resize: "vertical" }} />)}</Feld>
        {!phase && (
          <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 12.5, color: C.dim, marginBottom: 10, lineHeight: 1.45 }}>
            <input type="checkbox" checked={diagnose} onChange={(e) => setDiagnose(e.target.checked)} />
            <span>Zur Fehlersuche mitschicken: {diagnoseText(angaben)}. Sonst nichts.</span>
          </label>)}
        <Btn kind="primary" type="submit" disabled={laeuft}>Senden</Btn>
        <div role="status" style={{ fontSize: 13, marginTop: 8, color: meldung && !meldung.ok ? C.danger : C.text }}>
          {meldung ? meldung.text : ""}</div>
      </form>
      {(d.eintraege || []).length > 0 && (
        <div style={{ padding: "0 var(--pad-x) 6px" }}>
          <Lab>Deine Meldungen</Lab>
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {[...d.eintraege].reverse().map((e) => (
              <Eintrag key={e.id} e={e}>
                <Btn size="sm" disabled={laeuft} aria-label={`Meldung vom ${datum(e.am)} löschen`}
                  onClick={() => absenden({ aktion: "loeschen", id: e.id })}>Löschen</Btn>
              </Eintrag>))}
          </ul>
        </div>)}
    </Card>);
}

/** Zentrale Auswertung: je Betrieb die Bewertungen je Zeitpunkt und die Zahl offener Meldungen je Art. */
export function auswertung(betriebe) {
  return (Array.isArray(betriebe) ? betriebe : []).filter((b) => b && typeof b === "object").map((b) => {
    const eintraege = Array.isArray(b.eintraege) ? b.eintraege.filter((e) => e && typeof e === "object") : [];
    const phasen = Object.keys(PHASEN_NAMEN).map((id) => {
      const w = eintraege.filter((e) => e.art === "phase" && e.phase === id).map((e) => e.bewertung);
      return { id, anzahl: w.length, schnitt: w.length ? Math.round((w.reduce((a, x) => a + x, 0) / w.length) * 10) / 10 : null };
    });
    const offen = Object.keys(ART_NAMEN).map((art) => ({ art, anzahl: eintraege.filter((e) => e.art === art && e.status !== "erledigt").length })).filter((x) => x.anzahl);
    return { ...b, eintraege, phasen, offen };
  });
}

function Bearbeiten({ b, e, senden, neu }) {
  const [status, setStatus] = useState(e.status);
  const [antwort, setAntwort] = useState("");
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const speichern = async (ev) => {
    ev.preventDefault();
    if (laeuft) return;
    setLaeuft(true); setFehler(null);
    try {
      const r = await mitFrischemBetreiberFaktorAntwort((zweifaktor) => senden({ aktion: "bearbeiten", raum: b.raum, mandantId: String(b.mandantId), id: e.id, status,
        ...(antwort.trim() ? { antwort } : {}), ...(zweifaktor ? { zweifaktor } : {}) }), { aktion: "Die Bearbeitung der Rückmeldung" });
      if (r.status === 200) { setAntwort(""); await neu(); } else setFehler((r.daten && r.daten.fehler) || "Nicht gespeichert.");
    } catch { setFehler("Nicht gespeichert."); }
    finally { setLaeuft(false); }
  };
  return (
    <form onSubmit={speichern} style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8, alignItems: "flex-start" }}>
      <select className="inp" aria-label="Status" value={status} onChange={(x) => setStatus(x.target.value)}>
        {Object.entries(STATUS_NAMEN).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
      </select>
      <textarea className="inp" aria-label="Antwort" placeholder="Antwort (optional)" rows={2} maxLength={2000} value={antwort}
        onChange={(x) => setAntwort(x.target.value)} style={{ flex: 1, minWidth: 220, resize: "vertical" }} />
      <Btn size="sm" type="submit" disabled={laeuft}>Speichern</Btn>
      {fehler && <span role="alert" style={{ color: C.danger, fontSize: 12.5 }}>{fehler}</span>}
    </form>);
}

export function BetreiberRueckmeldungen({ holen = rueckmeldungenHolen, senden = rueckmeldungSenden }) {
  const [d, neu, fehler] = useRueckmeldungen(holen, true);
  return (
    <div>
      <H1 rubrik="Betreiber" sub="Rückmeldungen und Supportanfragen der Pilotbetriebe.">Rückmeldungen</H1>
      {fehler && !d && <RueckmeldungenLadefehler neu={neu} />}
      {d && <div className="c15-stack-18">{fehler && <RueckmeldungenLadefehler neu={neu} />}<BetreiberListe d={d} senden={senden} neu={neu} /><KontaktEingang kontakt={d.kontakt} senden={senden} neu={neu} /></div>}
    </div>);
}

export function BetreiberListe({ d, senden, neu }) {
  if (!d || !d.verfuegbar) return <Card style={{ padding: 18 }}>Die Meldungen sind gerade nicht abrufbar.</Card>;
  const betriebe = Array.isArray(d.betriebe) ? d.betriebe.filter((b) => b && typeof b === "object") : [];
  if (!betriebe.length) return <Card style={{ padding: 18 }}>Noch keine Meldungen. Der Weg erscheint in Betrieben, die als Pilot gesetzt sind.</Card>; return auswertung(betriebe).map((b) => (
    <Card key={`${b.raum}|${b.mandantId}`}>
      <CardHead right={<Lab>{b.offen.map((o) => `${ART_NAMEN[o.art]}: ${o.anzahl}`).join(" · ") || "Nichts offen"}</Lab>}>{b.betrieb}</CardHead>
      <div style={{ padding: "0 var(--pad-x) 12px" }}>
        <Lab>{b.phasen.map((p) => `${p.id.replace("tag", "Tag ")}: ${p.schnitt === null ? "–" : `${String(p.schnitt).replace(".", ",")} (${p.anzahl})`}`).join(" · ")}</Lab>
        <ul style={{ listStyle: "none", margin: "8px 0 0", padding: 0 }}>
          {[...(Array.isArray(b.eintraege) ? b.eintraege : [])].reverse().map((e) => (
            <Eintrag key={e.id} e={e}><Bearbeiten b={b} e={e} senden={senden} neu={neu} /></Eintrag>))}
        </ul>
      </div>
    </Card>));
}
