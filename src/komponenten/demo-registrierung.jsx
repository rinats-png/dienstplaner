import { useState, useEffect, useRef } from "react";
import { C } from "../farben.js";
import * as K from "../lib/konto-api.js";
import { markdown } from "../rechtstexte.jsx";
import { branchenListe } from "../../server/lib/branchen.mjs";
import { DEMO_TEXTE, DEMO_STAND, DEMO_PFLICHT, DEMO_HINWEIS, DEMO_KONTAKT } from "../lib/demo-rechtstexte.js";

/* ==========================================================================
   DEMO-REGISTRIERUNG (Betreiberauftrag 18.12.2026, Paket B1)

   Die Oberfläche des Demo-Wegs: ausdrücklich als Demo gekennzeichnet („Demo-Konto, kostenlos, kein Vertrag“), mit den
   zwei vorläufigen Demotexten (src/lib/demo-rechtstexte.js) statt der Rechtstexte. Sie erscheint nur, wenn der Server
   das Angebot als Demo kennzeichnet (GET /api/registrierung/angebot: demo, mailweg, marke). Entschieden wird im Server
   (server/funktionen/registrierung.mjs, server/lib/einwilligung.mjs, server/lib/demo-registrierung.mjs).

   Bausteine: DemoKennzeichen (Hinweiskasten), DemoTextFenster (die Demotexte lesen), DemoRegistrieren (Formular mit
   Zeitmarke und Honigtopf), BrancheWahl (Branchenwahl beim Anlegen des Demo-Betriebs, nur im Demo-Betrieb sichtbar).
   Eingebunden in src/konto.jsx jeweils in einer bestehenden Zeile (V4-Pin der Querschnittszeile).
   ========================================================================== */

const feldStil = (F, fehler) => ({ width: "100%", padding: "11px 13px", fontSize: 14.5, borderRadius: "var(--v4-r-mittel)",
  boxSizing: "border-box", border: `1px solid ${fehler ? F.danger : F.line}`, fontFamily: "inherit", background: F.bg, color: F.text });
const labelStil = (F) => ({ display: "block", fontSize: 12.5, fontWeight: 600, color: F.dim, margin: "12px 0 6px" });
const knopfStil = (F, aktiv) => ({ marginTop: 16, width: "100%", padding: "12px 16px", fontSize: 14.5, fontWeight: 600,
  borderRadius: "var(--v4-r-pille)", border: "none", fontFamily: "inherit", cursor: aktiv ? "pointer" : "default",
  background: aktiv ? F.accent : F.lineStark, color: F.aufAkzent });
const verweisStil = (F) => ({ border: "none", background: "transparent", color: F.accent, fontFamily: "inherit",
  fontSize: 13.5, fontWeight: 600, cursor: "pointer", padding: "12px 0 0", display: "block", textAlign: "left" });
/** So lange nach dem Abholen der Marke wartet das Formular mindestens (der Server verlangt 3 Sekunden). */
const MARKE_WARTE_MS = 3500;

/** Der Hinweiskasten: Das ist eine Demo — kostenlos, ohne Vertrag, nur mit Beispieldaten. */
export function DemoKennzeichen({ F = C }) {
  return (
    <div role="note" data-demo-kennzeichen="" style={{ marginTop: 12, padding: "10px 13px", borderRadius: "var(--v4-r-mittel)",
      border: `1px solid ${F.line}`, background: F.flaeche || F.bg, fontSize: 13.5, lineHeight: 1.55, color: F.text }}>
      <strong>Demo-Konto, kostenlos, kein Vertrag.</strong> Du probierst CENTRIC in einem Demo-Betrieb aus; es wird nichts gebucht
      und nichts berechnet. Bitte nur Beispieldaten eintragen, keine echten Daten von Beschäftigten.
    </div>);
}

/** Die vorläufigen Demotexte zum Lesen (Dialog). */
export function DemoTextFenster({ F = C, start = DEMO_PFLICHT[0], onClose }) {
  const [id, setId] = useState(start);
  const rahmen = useRef(null);
  useEffect(() => {
    const taste = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", taste);
    const vorher = document.activeElement;
    if (rahmen.current) rahmen.current.focus();
    return () => { window.removeEventListener("keydown", taste); if (vorher && vorher.focus) vorher.focus(); };
  }, [onClose]);
  const text = DEMO_TEXTE.find((t) => t.id === id) || DEMO_TEXTE[0];
  return (
    <div role="dialog" aria-modal="true" aria-label="Vorläufige Demotexte" data-demo-texte=""
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 400, background: "var(--c-ueberlagerung, var(--v4-ueberlagerung))",
        display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "4vh 16px", overflowY: "auto" }}>
      <div ref={rahmen} tabIndex={-1} style={{ background: F.flaeche || F.bg, borderRadius: "var(--v4-r-gross)", maxWidth: 760,
        width: "100%", padding: "24px 28px 30px", border: `1px solid ${F.line}`, outline: "none" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, marginBottom: 14 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {DEMO_TEXTE.map((t) => (
              <button key={t.id} type="button" onClick={() => setId(t.id)} aria-pressed={t.id === text.id}
                style={{ ...verweisStil(F), padding: "6px 0", textDecoration: t.id === text.id ? "underline" : "none" }}>{t.titel}</button>))}
          </div>
          <button type="button" onClick={onClose} aria-label="Schließen"
            style={{ border: `1px solid ${F.line}`, background: "transparent", cursor: "pointer", borderRadius: "var(--v4-r-klein)",
              padding: "6px 12px", fontSize: 13.5, color: F.dim, fontFamily: "inherit" }}>Schließen</button>
        </div>
        {markdown(text.text)}
      </div>
    </div>);
}

/**
 * Das Anmeldeformular des Demo-Betriebs: E-Mail, Name, Betriebsname, Zustimmung zu den Demotexten. Mit Zeitmarke und
 * Honigtopf (unsichtbares Feld). Ist kein Mailweg eingerichtet, sagt es das und zeigt kein Formular.
 */
export function DemoRegistrieren({ F = C, api = K, onAnmelden, angebot = null }) {
  const [w, setW] = useState({ email: "", vorname: "", nachname: "", betriebsname: "" });
  const [falle, setFalle] = useState("");
  const [angenommen, setAngenommen] = useState(false);
  const [einwFehler, setEinwFehler] = useState(null);
  const [lesen, setLesen] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(null);
  const [fertig, setFertig] = useState(null);
  /* Die Zeitmarke: aus dem Angebot, bei Bedarf frisch geholt (sie gilt höchstens zwei Stunden, genau einmal). */
  const [marke, setMarke] = useState(angebot && typeof angebot.marke === "string" ? { wert: angebot.marke, seit: Date.now() } : null);
  const holeMarke = async () => {
    const a = typeof api.registrierungAngebot === "function" ? await api.registrierungAngebot() : null;
    const m = a && typeof a.marke === "string" ? { wert: a.marke, seit: Date.now() } : null;
    setMarke(m);
    return m;
  };
  useEffect(() => { holeMarke().catch(() => {}); }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const standPasst = !!angebot && angebot.rechtstextStand === DEMO_STAND;
  const mailweg = !!angebot && angebot.mailweg === true;
  const setze = (k) => (e) => setW((x) => ({ ...x, [k]: e.target.value }));
  const voll = w.email.trim() && w.vorname.trim() && w.nachname.trim() && w.betriebsname.trim();

  const senden = async (e) => {
    if (e) e.preventDefault();
    if (!voll || laeuft || !standPasst || !mailweg) return;
    if (!angenommen) { setEinwFehler("Bitte bestätige, dass du die vorläufigen Demo-Nutzungsbedingungen und den Datenschutzhinweis zur Demo gelesen hast und annimmst."); return; }
    setLaeuft(true); setFehler(null);
    try {
      const m = marke || (await holeMarke());
      if (!m) throw new Error("Das Formular konnte nicht vorbereitet werden. Bitte lade die Seite neu.");
      const rest = MARKE_WARTE_MS - (Date.now() - m.seit);
      if (rest > 0) await new Promise((ok) => setTimeout(ok, rest));
      const d = await api.registrieren({ ...w, email: w.email.trim(), marke: m.wert, website: falle,
        einwilligung: { stand: DEMO_STAND, texte: [...DEMO_PFLICHT] } });
      setFertig(d.hinweis || "E-Mail ist unterwegs.");
    } catch (x) {
      setFehler(x.message);
      /* Die Marke ist verbraucht oder abgelaufen: eine frische holen, dann kann es gleich noch einmal gehen. */
      if (x.fehler === "formular") await holeMarke().catch(() => {});
    } finally { setLaeuft(false); }
  };

  const hinweis = (t) => <div role="status" style={{ marginTop: 12, fontSize: 13.5, color: F.text, lineHeight: 1.6 }}><span data-konto-hinweis="">{t}</span></div>;
  if (fertig) return (<div data-demo-registrierung="fertig">
    <DemoKennzeichen F={F} />
    {hinweis(fertig)}
    <div style={{ marginTop: 8, fontSize: 13.5, color: F.text, lineHeight: 1.6 }}>Der Link in der Mail ist 24 Stunden gültig.
      Kommt nichts an, kannst du dich mit derselben Adresse erneut registrieren — das schickt einen neuen Link.</div>
    <button type="button" style={verweisStil(F)} onClick={onAnmelden}>Zur Anmeldung</button>
  </div>);
  if (!standPasst) return (<div data-demo-registrierung="alt">
    {hinweis("Die Registrierung ist derzeit nicht verfügbar. Bitte lade die Seite neu, falls sie gerade aktualisiert wurde.")}</div>);
  if (!mailweg) return (<div data-demo-registrierung="ohne-mail">
    <DemoKennzeichen F={F} />
    {hinweis(`Die Demo-Registrierung ist gerade nicht möglich: Es ist kein E-Mail-Versand eingerichtet, deshalb könnte die Bestätigung nicht zugestellt werden. Schreib an ${DEMO_KONTAKT}.`)}</div>);
  return (
    <form onSubmit={senden} noValidate data-demo-registrierung="formular">
      <DemoKennzeichen F={F} />
      <label htmlFor="demo-email" style={labelStil(F)}>E-Mail-Adresse</label>
      <input id="demo-email" type="email" autoComplete="email" value={w.email} onChange={setze("email")} style={feldStil(F, false)} />
      <label htmlFor="demo-vorname" style={labelStil(F)}>Vorname</label>
      <input id="demo-vorname" autoComplete="given-name" value={w.vorname} onChange={setze("vorname")} style={feldStil(F, false)} />
      <label htmlFor="demo-nachname" style={labelStil(F)}>Nachname</label>
      <input id="demo-nachname" autoComplete="family-name" value={w.nachname} onChange={setze("nachname")} style={feldStil(F, false)} />
      <label htmlFor="demo-betrieb" style={labelStil(F)}>Name des Demo-Betriebs</label>
      <input id="demo-betrieb" autoComplete="organization" value={w.betriebsname} onChange={setze("betriebsname")} style={feldStil(F, false)} />
      {/* Honigtopf: Menschen sehen und füllen es nicht; ein Automat füllt jedes Feld. */}
      <div aria-hidden="true" style={{ position: "absolute", left: "-10000px", width: 1, height: 1, overflow: "hidden" }}>
        <label htmlFor="demo-website">Bitte leer lassen</label>
        <input id="demo-website" name="website" tabIndex={-1} autoComplete="off" value={falle} onChange={(e) => setFalle(e.target.value)} />
      </div>
      <div data-einwilligung="" style={{ marginTop: 14 }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
          <input id="demo-einwilligung" type="checkbox" checked={angenommen} aria-required="true"
            aria-invalid={einwFehler ? "true" : undefined} aria-describedby={einwFehler ? "demo-einwilligung-fehler" : undefined}
            onChange={(e) => { setAngenommen(e.target.checked); if (e.target.checked) setEinwFehler(null); }}
            style={{ width: 20, height: 20, marginTop: 1, accentColor: F.accent, cursor: "pointer", flexShrink: 0 }} />
          <label htmlFor="demo-einwilligung" style={{ fontSize: 13.5, lineHeight: 1.5, color: F.text, cursor: "pointer" }}>
            Ich habe die vorläufigen Demo-Nutzungsbedingungen und den Datenschutzhinweis zur Demo gelesen und nehme sie an.
            ({DEMO_HINWEIS})
          </label>
        </div>
        <div style={{ display: "flex", gap: 18, flexWrap: "wrap", marginLeft: 30 }}>
          {DEMO_TEXTE.map((t) => (
            <button key={t.id} type="button" onClick={() => setLesen(t.id)}
              style={{ ...verweisStil(F), padding: "6px 0", textDecoration: "underline" }}>{t.titel} lesen</button>))}
        </div>
        {einwFehler && <div id="demo-einwilligung-fehler" role="alert" style={{ marginTop: 6, marginLeft: 30, fontSize: 13, color: F.danger, lineHeight: 1.45 }}>{einwFehler}</div>}
      </div>
      {fehler && <div role="alert" style={{ marginTop: 10, fontSize: 13, color: F.danger, lineHeight: 1.45 }}>{fehler}</div>}
      <button type="submit" disabled={!voll || laeuft} style={knopfStil(F, voll && !laeuft)}>
        {laeuft ? "Wird gesendet …" : "Demo-Konto registrieren"}</button>
      <div style={{ fontSize: 12, color: F.dim, marginTop: 10, lineHeight: 1.5 }}>
        Du bekommst eine E-Mail mit einem Bestätigungslink. Danach legst du dein Passwort fest und wählst die Branche deines Demo-Betriebs.</div>
      {lesen && <DemoTextFenster F={F} start={lesen} onClose={() => setLesen(null)} />}
    </form>);
}

/**
 * Branchenwahl beim Anlegen des Demo-Betriebs (neben dem Knopf „Testbetrieb anlegen“). Nur im Demo-Betrieb sichtbar
 * (der Server kennzeichnet ihn im Angebot); sonst nichts. Die Wahl geht über K.brancheMerken in den Rumpf des Aufrufs.
 */
export function BrancheWahl({ F = C, api = K }) {
  const [demo, setDemo] = useState(false);
  const [wahl, setWahl] = useState("");
  useEffect(() => {
    let weg = false;
    const frage = typeof api.registrierungAngebot === "function" ? api.registrierungAngebot() : Promise.resolve(null);
    Promise.resolve(frage).then((a) => { if (!weg) setDemo(!!(a && a.demo === true)); }, () => {});
    return () => { weg = true; K.brancheMerken(null); };
  }, [api]);
  if (!demo) return null;
  return (
    <div data-demo-branche="" style={{ marginTop: 10 }}>
      <label htmlFor="demo-branche" style={labelStil(F)}>Branche des Demo-Betriebs (bestimmt die Vorlage: Einheiten, Dienste, Regeln)</label>
      <select id="demo-branche" value={wahl} style={feldStil(F, false)}
        onChange={(e) => { setWahl(e.target.value); K.brancheMerken(e.target.value); }}>
        <option value="">Sonstiges (Standard)</option>
        {branchenListe().filter(([id]) => id !== "sonstiges").map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
      <div style={{ fontSize: 12.5, color: F.dim, marginTop: 6, lineHeight: 1.5 }}>
        Du kannst später alles in der Verwaltung ändern. Der Demo-Betrieb läuft 30 Tage; bitte nur Beispieldaten eintragen.</div>
    </div>);
}
