/* ==========================================================================
   KONTO AUF DER ANMELDESEITE — Registrierung, Bestätigungslink, erstes
   Passwort, Anmeldung mit E-Mail und Passwort, Passwort vergessen und
   zurücksetzen, Arbeitsbereich wählen, Abmelden. Nur Oberfläche: Aufrufe in src/lib/konto-api.js, entschieden
   wird im Server.
   ========================================================================== */
import { useState, useEffect } from "react";
import { C } from "./farben.js";
import * as K from "./lib/konto-api.js";
import { CODEFELD, AUSWEISFELD } from "./lib/eingabefelder.js";
import { HILFE_MAIL } from "./kontakt.js";
import { RechtFenster, RECHTSTEXTE, hatPlatzhalter } from "./rechtstexte.jsx";
import { RECHTSTEXT_STAND, RECHTSTEXTE_PFLICHT } from "./lib/rechtstext-stand.js"; import { DemoRegistrieren, BrancheWahl } from "./komponenten/demo-registrierung.jsx";
import { DEMO_STAND, DEMO_KONTAKT } from "./lib/demo-rechtstexte.js";
import { FaktorEinfuehrung, FaktorSchrittleiste, FaktorSchluessel, FaktorCodeHilfe, FaktorCodesVerwahren, FaktorNachEinrichtung }
  from "./komponenten/faktor-assistent.jsx";
import { KontoFaktorStatusKarte } from "./komponenten/konto-faktor-karte.jsx";
import { arbeitsbereichWechselAbholen } from "./app/sitzungsende.js";

const feldStil = (F, fehler) => ({ width: "100%", padding: "11px 13px", fontSize: 14.5, borderRadius: "var(--v4-r-mittel)",
  boxSizing: "border-box", border: `1px solid ${fehler ? F.danger : F.line}`, fontFamily: "inherit", background: F.bg, color: F.text });
const labelStil = (F) => ({ display: "block", fontSize: 12.5, fontWeight: 600, color: F.dim, margin: "12px 0 6px" });
const knopfStil = (F, aktiv) => ({ marginTop: 16, width: "100%", padding: "12px 16px", fontSize: 14.5, fontWeight: 600,
  borderRadius: "var(--v4-r-pille)", border: aktiv ? "1px solid transparent" : `1px solid var(--v4-line, ${F.line})`,
  fontFamily: "inherit", cursor: aktiv ? "pointer" : "not-allowed",
  background: aktiv ? `var(--v4-accent, ${F.accent})` : `var(--v4-flaeche-still, ${F.flaecheStill || F.bg})`,
  color: aktiv ? `var(--v4-auf-akzent, ${F.aufAkzent})` : `var(--v4-dim, ${F.dim})` });
const verweisStil = (F) => ({ border: "none", background: "transparent", color: F.accent, fontFamily: "inherit",
  fontSize: 13.5, fontWeight: 600, cursor: "pointer", padding: "12px 0 0", display: "block", textAlign: "left" });
const verweisZentriertStil = (F) => ({ ...verweisStil(F), margin: "0 auto", textAlign: "center" });
const regHinweisStil = (F) => ({ marginTop: 8, fontSize: 12.5, color: F.dim, textAlign: "center", lineHeight: 1.5 });

function Feld({ id, label, F, fehler, ...rest }) {
  return (<>
    <label htmlFor={id} style={labelStil(F)}>{label}</label>
    <input id={id} {...rest} style={feldStil(F, fehler)} />
  </>);
}
export const Fehler = ({ text, F }) => text
  ? <div role="alert" style={{ marginTop: 10, fontSize: 13, color: F.danger, lineHeight: 1.45 }}>{text}</div> : null;
export const Hinweis = ({ children, F }) =>
  <div role="status" style={{ marginTop: 12, fontSize: 13.5, color: F.text, lineHeight: 1.6 }}>{children}</div>;

/* ------------------------- Zustimmung zu den Rechtstexten ------------------------- */
/* SELBSTSTART-1 (Option B): Wer sich öffentlich anlegt (Konto registrieren, Selbst starten), sieht die Rechtstexte und nimmt
   sie ausdrücklich an. Hier nur Darstellung und eine reine Prüffunktion; entschieden wird im Server
   (server/lib/einwilligung.mjs), der die Zustimmung nur für den freigegebenen Stand annimmt.
   Die Stile stehen als Hilfsfunktionen wie feldStil und knopfStil. */
const einwFeldStil = () => ({ marginTop: 14 });
const einwZeileStil = () => ({ display: "flex", alignItems: "flex-start", gap: 10 });
const einwKaestchenStil = (F) => ({ width: 20, height: 20, marginTop: 1, accentColor: F.accent, cursor: "pointer", flexShrink: 0 });
const einwBeschriftungStil = (F) => ({ fontSize: 13.5, lineHeight: 1.5, color: F.text, cursor: "pointer" });
const einwLesenZeileStil = () => ({ display: "flex", gap: 18, flexWrap: "wrap", marginLeft: 30 });
const einwLesenStil = (F) => ({ border: "none", background: "transparent", color: F.accent, fontFamily: "inherit",
  fontSize: 13.5, fontWeight: 600, cursor: "pointer", padding: "6px 0", minHeight: 24, textDecoration: "underline" });
const einwFehlerStil = (F) => ({ marginTop: 6, marginLeft: 30, fontSize: 13, color: F.danger, lineHeight: 1.45 });

const EINW_NAME = { agb: "Allgemeine Geschäftsbedingungen", datenschutz: "Datenschutzerklärung" };
/* Im Satz „Ich habe die …“ steht der Akkusativ. */
const EINW_IM_SATZ = { agb: "Allgemeinen Geschäftsbedingungen", datenschutz: "Datenschutzerklärung" };

/**
 * Sind alle Pflichttexte vorhanden und ohne Platzhalter oder Entwurfsstatus? Solange nicht, bietet die Oberfläche die
 * Anlage gar nicht erst an (zweite Sicherung neben dem Server).
 * @param {{id: string, text: string}[]} [texte]
 * @param {readonly string[]} [pflicht]
 */
export function rechtstexteFreigegeben(texte = RECHTSTEXTE, pflicht = RECHTSTEXTE_PFLICHT) {
  return pflicht.every((id) => {
    const t = texte.find((x) => x.id === id);
    return !!t && typeof t.text === "string" && t.text.trim() !== "" && !hatPlatzhalter(t.text);
  });
}

/** Hinweis, wenn Absenden ohne Zustimmung versucht wird (sichtbar am Feld, role=alert, verknüpft über aria-describedby). */
export const EINWILLIGUNG_FEHLT = "Bitte bestätige, dass du die Allgemeinen Geschäftsbedingungen und die Datenschutzerklärung gelesen hast und sie annimmst.";

/**
 * Bietet der Server den öffentlichen Selbststart an (Antwort von GET /starten/modus) — und passt der Stand der eingebauten
 * Texte dazu? Sonst gibt es weder Knopf noch Formular. Bei Entwurf oder Platzhaltern in den Pflichttexten ebenso nicht.
 * @param {any} modus  Antwort des Servers oder null
 * @param {{id: string, text: string}[]} [texte]
 */
export function selbststartBereit(modus, texte = RECHTSTEXTE) {
  return !!modus && typeof modus === "object" && modus.rechtstextStand === RECHTSTEXT_STAND && rechtstexteFreigegeben(texte);
}

/** Zustimmung gesendet: die Angabe im Rumpf von POST /starten. */
export const selbststartEinwilligung = () => ({ stand: RECHTSTEXT_STAND, texte: [...RECHTSTEXTE_PFLICHT] });

/**
 * Kästchen mit Beschriftung, je Pflichttext eine Schaltfläche zum Lesen, Fehler als Hinweis mit Verknüpfung.
 * @param {{F?: any, id?: string, angenommen: boolean, onAendern: (b: boolean) => void, fehler?: string|null,
 *   onLesen: (id: string) => void, pflicht?: readonly string[]}} p
 */
export function EinwilligungFeld({ F = C, id = "einwilligung", angenommen, onAendern, fehler = null, onLesen,
  pflicht = RECHTSTEXTE_PFLICHT }) {
  return (
    <div data-einwilligung="" style={einwFeldStil()}>
      <div style={einwZeileStil()}>
        <input id={id} type="checkbox" checked={angenommen} onChange={(e) => onAendern(e.target.checked)}
          aria-required="true" aria-invalid={fehler ? "true" : undefined}
          aria-describedby={fehler ? `${id}-fehler` : undefined} style={einwKaestchenStil(F)} />
        <label htmlFor={id} style={einwBeschriftungStil(F)}>
          {pflicht.includes("agb") && pflicht.includes("datenschutz")
            ? "Ich akzeptiere die Allgemeinen Geschäftsbedingungen und habe die Datenschutzerklärung zur Kenntnis genommen."
            : <>Ich habe die {pflicht.map((t) => EINW_IM_SATZ[t] || t).join(" und die ")} gelesen und nehme sie an.</>}
        </label>
      </div>
      <div style={einwLesenZeileStil()}>
        {pflicht.map((t) => (
          <button key={t} type="button" onClick={() => onLesen(t)} style={einwLesenStil(F)}>
            {EINW_NAME[t] || t} lesen</button>))}
      </div>
      {fehler && <div id={`${id}-fehler`} role="alert" style={einwFehlerStil(F)}>{fehler}</div>}
    </div>);
}

/* ------------------------------ Registrierung ------------------------------ */
export function Registrieren({ F = C, api = K, onAnmelden, angebot = null, texte }) {
  const [w, setW] = useState({ email: "", vorname: "", nachname: "", betriebsname: "" });
  /* SELBSTSTART-1: Zustimmung zu den Rechtstexten. Gesendet wird der Stand der eingebauten Texte; der Server nimmt
     ihn nur an, wenn er dem freigegebenen entspricht. */
  const [angenommen, setAngenommen] = useState(false);
  const [einwFehler, setEinwFehler] = useState(null);
  const [recht, setRecht] = useState(null);
  const freigegeben = rechtstexteFreigegeben(texte);
  const standPasst = !!angebot && angebot.rechtstextStand === RECHTSTEXT_STAND;
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(null);
  const [fertig, setFertig] = useState(null);
  const setze = (k) => (e) => setW((x) => ({ ...x, [k]: e.target.value }));
  const voll = w.email.trim() && w.vorname.trim() && w.nachname.trim() && w.betriebsname.trim();
  const senden = async (e) => {
    if (e) e.preventDefault();
    if (!voll || laeuft || !freigegeben || !standPasst) return;
    if (!/^[^\s@]+@[^\s@]+$/.test(w.email.trim())) { setFehler("Bitte gib eine vollständige E-Mail-Adresse an."); return; }
    /* Ohne Zustimmung geht nichts hinaus; der Hinweis steht sichtbar am Feld statt eines stumm gesperrten Knopfs. */
    if (!angenommen) { setFehler(null); setEinwFehler(EINWILLIGUNG_FEHLT); return; }
    setLaeuft(true); setFehler(null);
    try {
      const d = await api.registrieren({ ...w, email: w.email.trim(),
        einwilligung: { stand: RECHTSTEXT_STAND, texte: [...RECHTSTEXTE_PFLICHT] } });
      setFertig(d.hinweis || "E-Mail ist unterwegs."); }
    catch (x) { setFehler(x.message); }
    finally { setLaeuft(false); }
  };
  if (fertig) return (<>
    <Hinweis F={F}><span data-konto-hinweis="">{fertig}</span> Der Link in der Mail ist 24 Stunden gültig.
      Kommt nichts an, kannst du dich mit derselben Adresse erneut registrieren — das schickt einen neuen Link.</Hinweis>
    <button type="button" style={verweisStil(F)} onClick={onAnmelden}>Zur Anmeldung</button>
  </>);
  if (!freigegeben) return (
    <Hinweis F={F}><span data-konto-hinweis="">Die Registrierung ist erst möglich, wenn die Rechtstexte freigegeben sind.</span></Hinweis>);
  if (!standPasst) return (
    <Hinweis F={F}><span data-konto-hinweis="">Die Registrierung ist derzeit nicht verfügbar. Bitte lade die Seite neu, falls sie gerade aktualisiert wurde.</span></Hinweis>);
  return (
    <form onSubmit={senden} noValidate>
      <Feld id="reg-email" label="E-Mail-Adresse" F={F} type="email" autoComplete="email" value={w.email} onChange={setze("email")} />
      <Feld id="reg-vorname" label="Vorname" F={F} autoComplete="given-name" value={w.vorname} onChange={setze("vorname")} />
      <Feld id="reg-nachname" label="Nachname" F={F} autoComplete="family-name" value={w.nachname} onChange={setze("nachname")} />
      <Feld id="reg-betrieb" label="Name des Betriebs" F={F} autoComplete="organization" value={w.betriebsname} onChange={setze("betriebsname")} />
      <EinwilligungFeld F={F} id="reg-einwilligung" angenommen={angenommen}
        onAendern={(b) => { setAngenommen(b); if (b) setEinwFehler(null); }} fehler={einwFehler} onLesen={setRecht} />
      <Fehler text={fehler} F={F} />
      <button type="submit" disabled={!voll || laeuft} style={knopfStil(F, voll && !laeuft)}>
        {laeuft ? "Wird gesendet …" : "Registrieren"}</button>
      <div style={{ fontSize: 12, color: F.dim, marginTop: 10, lineHeight: 1.5 }}>
        Du bekommst eine E-Mail mit einem Bestätigungslink. Danach legst du dein Passwort fest.</div>
      {recht && <RechtFenster start={recht} onClose={() => setRecht(null)} />}
    </form>);
}

/* ------------------------------ Passwort vergessen ------------------------------ */
/** Adresse angeben → Link per Mail. Die Antwort ist immer dieselbe — sie sagt nicht, ob es das Konto gibt. */
export function PasswortVergessen({ F = C, api = K, emailVorgabe = "", onZurueck }) {
  const [email, setEmail] = useState(emailVorgabe);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(null);
  const [fertig, setFertig] = useState(null);
  const senden = async (e) => {
    if (e) e.preventDefault();
    if (!email.trim() || laeuft) return;
    /* Ein Tippfehler in der Form bekäme dieselbe „unterwegs“-Antwort wie jede Adresse — dann käme nie eine Mail. */
    if (!/^[^\s@]+@[^\s@]+$/.test(email.trim())) { setFehler("Bitte gib eine vollständige E-Mail-Adresse an."); return; }
    setLaeuft(true); setFehler(null);
    try { const d = await api.passwortVergessen(email.trim()); setFertig(d.hinweis || "E-Mail ist unterwegs."); }
    catch (x) { setFehler(x.message); }
    finally { setLaeuft(false); }
  };
  if (fertig) return (<div data-passwort-vergessen="gesendet">
    <Hinweis F={F}><span data-konto-hinweis="">{fertig}</span> Der Link ist 30 Minuten gültig und nur einmal.</Hinweis>
    {onZurueck && <button type="button" style={verweisStil(F)} onClick={onZurueck}>Zur Anmeldung</button>}
  </div>);
  return (
    <form onSubmit={senden} noValidate data-passwort-vergessen="">
      <p style={{ fontSize: 13.5, color: F.dim, lineHeight: 1.6, margin: "10px 0 0" }}>
        Gib die Adresse deines Kontos an. Du bekommst eine E-Mail mit einem Link, über den du ein neues Passwort festlegst.</p>
      <Feld id="vergessen-email" label="E-Mail-Adresse" F={F} type="email" autoComplete="email" value={email}
        onChange={(e) => setEmail(e.target.value)} />
      <Fehler text={fehler} F={F} />
      <button type="submit" disabled={!email.trim() || laeuft} style={knopfStil(F, email.trim() && !laeuft)}>
        {laeuft ? "Wird gesendet …" : "Link anfordern"}</button>
      {onZurueck && <button type="button" style={verweisStil(F)} onClick={onZurueck}>Zurück zur Anmeldung</button>}
    </form>);
}

/* ------------------------- Anmeldung und Arbeitsbereich ------------------------- */
export function KontoAnmelden({ F = C, api = K, nachLaden = () => window.location.replace("/"), onTitel = null }) {
  const [stand, setStand] = useState({ art: "pruefen" });   // pruefen | maske | vergessen | angemeldet
  const [email, setEmail] = useState("");
  const [passwort, setPasswort] = useState("");
  const [zf, setZf] = useState(null);                      // null | "" | Code
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(null);
  const [faktorFehler, setFaktorFehler] = useState(null);   // Nr. 47: Fehler am Codefeld, für die Hilfen
  /* W5 zweiter Faktor: null | {code?, bis?} (Einrichtung offen) — und ob die Betriebsauswahl ihn verlangt hat. */
  const [faktor, setFaktor] = useState(null);
  const [faktorFehlt, setFaktorFehlt] = useState(false);
  const [meldung, setMeldung] = useState(null);
  /* Entscheidung (4): Der Betreiber hat den Faktor übergeben — vor jeder Sitzung das Gerät wechseln. */
  const [wechselPflicht, setWechselPflicht] = useState(false);

  /* `zweifaktor`: die Kontositzung entstand mit bestandenem Faktor (W5: dann gibt es „Neue Wiederherstellungscodes“). */
  const bereiche = async (adresse, zweifaktor = false) => {
    const liste = await api.mitgliedschaften();
    setStand({ art: "angemeldet", email: adresse, liste, zweifaktor: zweifaktor === true });
  };
  useEffect(() => {
    let aus = false;
    api.sitzung().then((s) => { if (aus) return;
      if (s.angemeldet) bereiche(s.email, s.zweifaktor).catch((x) => { setFehler(x.message); setStand({ art: "maske" }); });
      else setStand({ art: "maske" }); }, () => { if (!aus) setStand({ art: "maske" }); });
    return () => { aus = true; };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const anmelden = async (e) => {
    if (e) e.preventDefault();
    if (!email.trim() || !passwort || laeuft) return;
    setLaeuft(true); setFehler(null); setFaktorFehler(null);
    try {
      const mitCode = !!(zf && zf.trim());
      await api.anmelden(email.trim(), passwort, mitCode ? zf.trim() : undefined);
      const sitzStand = typeof api.sitzung === "function" ? await api.sitzung().catch(() => null) : null;
      const faktorAktiv = sitzStand && sitzStand.angemeldet === true ? sitzStand.zweifaktor === true : mitCode;
      await bereiche(email.trim(), faktorAktiv);
      /* Erst leeren, wenn die Arbeitsbereiche da sind — sonst wären die Eingaben bei einem Fehler weg. */
      setPasswort(""); setZf(null); setMeldung(null);
    } catch (x) {
      setFehler(x.message);
      if (x.zweifaktor === "erforderlich" || x.zweifaktor === "falsch") { setZf((v) => (v === null ? "" : v)); setFaktorFehler(x); }
      if (x.zweifaktor === "wechseln") setWechselPflicht(true);
    } finally { setLaeuft(false); }
  };
  const oeffnen = async (raum) => {
    setLaeuft(true); setFehler(null);
    try {
      const d = await api.betriebOeffnen(raum);
      api.arbeitssitzungAblegen(d.token);
      nachLaden();
    } catch (x) {
      setFehler(x.message); setFaktorFehlt(x.zweifaktor === "einrichten" || x.fehler === "zweifaktor-pflicht"); setLaeuft(false);
      /* Kontositzung inzwischen beendet: zurück zur Maske statt einer Liste, die nichts mehr öffnet. */
      if (x.status === 401) { setEmail(stand.email || ""); setStand({ art: "maske" }); }
    }
  };
  /* E-16: „Schon eingerichtet“ — zurück zur Maske, Adresse bleibt, Codefeld offen. */
  const neuMitCode = () => {
    setFaktorFehlt(false); setFehler(null); setEmail(stand.email || ""); setPasswort(""); setZf("");
    setStand({ art: "maske" });
  };
  /* Nach der Bestätigung sind alle Sitzungen des Kontos beendet: zurück zur Maske, Adresse bleibt, Codefeld offen. */
  const faktorFertig = (text = "Der zweite Faktor ist eingerichtet. Bitte melde dich jetzt mit Passwort und dem Code aus der App an.") => {
    const adresse = stand.email || "";
    setFaktor(null); setFaktorFehlt(false); setFehler(null);
    setEmail(adresse); setPasswort(""); setZf("");
    setMeldung(text);
    setStand({ art: "maske" });
  };
  const abmelden = async () => {
    setLaeuft(true); setFehler(null);
    try { await api.abmelden(); setStand({ art: "maske" }); setEmail(""); }
    catch (x) { setFehler(x.message); }
    finally { setLaeuft(false); }
  };

  const anmeldeTitel = stand.art === "vergessen" ? "Passwort vergessen"
    : stand.art === "angemeldet" && faktor ? "Zweiten Faktor einrichten"
      : stand.art === "angemeldet" && stand.liste.length === 0 ? "Konto"
        : stand.art === "angemeldet" ? "Arbeitsbereich wählen"
          : "Mit E-Mail anmelden";
  useEffect(() => {
    if (onTitel) onTitel(anmeldeTitel);
  }, [onTitel, anmeldeTitel]);

  if (stand.art === "vergessen")
    return <PasswortVergessen F={F} api={api} emailVorgabe={email.trim()} onZurueck={() => setStand({ art: "maske" })} />;
  if (stand.art === "pruefen") return <div aria-busy="true" style={{ marginTop: 12, fontSize: 13, color: F.dim }}>Einen Moment …</div>;
  if (stand.art === "angemeldet" && faktor) return (
    <div data-konto-angemeldet="">
      <Hinweis F={F}>Angemeldet als <strong>{stand.email}</strong>.</Hinweis>
      <FaktorEinrichten F={F} api={api} email={stand.email} code={faktor.code} bis={faktor.bis}
        titelZeigen={!onTitel} onFertig={() => faktorFertig()} onAbbrechen={faktor.code ? undefined : () => setFaktor(null)} />
    </div>);
  if (stand.art === "angemeldet") return (
    <div data-konto-angemeldet="">
      <Hinweis F={F}>Angemeldet als <strong>{stand.email}</strong>.</Hinweis>
      {stand.liste.length === 0 ? (
        <div style={{ marginTop: 10, fontSize: 13.5, color: F.dim, lineHeight: 1.6 }} data-konto-leer="">
          Dein Konto ist eingerichtet, gehört aber noch zu keinem Betrieb. Den Zugang zu einem Betrieb bekommst du
          über eine Einladung der Organisationsleitung.
          <TestbetriebAnlegen F={F} api={api} gesperrt={laeuft}
            onAngelegt={(d) => (d && d.ersteinrichtung ? setFaktor(d.ersteinrichtung) : bereiche(stand.email))}
            onSitzungBeendet={(x) => { setFehler(x.message); setEmail(stand.email || ""); setStand({ art: "maske" }); }} /></div>
      ) : (<>
        <div style={labelStil(F)}>Arbeitsbereich wählen</div>
        <div style={{ display: "grid", gap: 8 }}>
          {stand.liste.map((m) => (
            <button key={m.raum} type="button" disabled={laeuft} onClick={() => oeffnen(m.raum)} data-raum={m.raum}
              style={{ textAlign: "left", padding: "12px 14px", fontSize: 14.5, fontWeight: 600, fontFamily: "inherit",
                border: `1px solid ${F.line}`, borderRadius: "var(--v4-r-mittel)", background: F.flaeche || F.bg, color: F.text,
                cursor: laeuft ? "default" : "pointer" }}>{m.name}</button>))}
        </div>
      </>)}
      <Fehler text={fehler} F={F} />
      {faktorFehlt && <EinrichtungsWeg F={F} onEinrichten={() => setFaktor({})} onAnmelden={neuMitCode} />}
      <KontoFaktorStatusKarte api={api} email={stand.email} zweifaktorSitzung={stand.zweifaktor} onEinrichten={() => setFaktor({})} />
      {stand.zweifaktor && <WiederherstellungNeu F={F} api={api} email={stand.email} />}
      {stand.zweifaktor && <GeraetWechseln F={F} api={api} email={stand.email}
        onFertig={(t) => faktorFertig(t || "Das Gerät ist gewechselt. Bitte melde dich jetzt mit Passwort und dem Code aus der neuen App an.")} />}
      <button type="button" style={verweisStil(F)} onClick={abmelden} disabled={laeuft}>Vom Konto abmelden</button>
    </div>);
  return (
    <form onSubmit={anmelden} noValidate>
      {meldung && <Hinweis F={F}><span data-konto-faktor-fertig="">{meldung}</span></Hinweis>}
      {wechselPflicht && <GeraetWechseln F={F} api={api} email={email.trim()} offenVorgabe
        onFertig={(t) => { setWechselPflicht(false); setFehler(null); setPasswort(""); setZf("");
          setMeldung(t || "Das Gerät ist gewechselt. Bitte melde dich jetzt mit Passwort und dem Code aus der neuen App an."); }} />}
      <Feld id="konto-email" label="E-Mail-Adresse" F={F} type="email" autoComplete="username" value={email}
        onChange={(e) => setEmail(e.target.value)} />
      <Feld id="konto-passwort" label="Passwort" F={F} type="password" autoComplete="current-password" value={passwort}
        onChange={(e) => setPasswort(e.target.value)} fehler={!!fehler} />
      {zf !== null && <Feld id="konto-zf" label="Code aus der App oder Wiederherstellungscode" F={F} {...CODEFELD}
        value={zf} onChange={(e) => setZf(e.target.value)} />}
      <Fehler text={fehler} F={F} />
      {zf !== null && <FaktorCodeHilfe F={F} fehler={faktorFehler && faktorFehler.zweifaktor === "falsch" ? faktorFehler : null} />}
      <button type="submit" disabled={!email.trim() || !passwort || laeuft} style={knopfStil(F, email.trim() && passwort && !laeuft)}>
        {laeuft ? "Wird geprüft …" : "Anmelden"}</button>
      <button type="button" style={verweisStil(F)} data-passwort-vergessen-verweis=""
        onClick={() => { setFehler(null); setPasswort(""); setZf(null); setStand({ art: "vergessen" }); }}>
        Passwort vergessen?</button>
    </form>);
}

/* ------------------------- Testbetrieb anlegen (W5) -------------------------
   Für ein Konto ohne Betrieb: den einen kostenlosen Testbetrieb anlegen
   (POST /api/account/testbetrieb). Ob das Konto darf, entscheidet der Server
   und sagt es verständlich; danach lädt die Liste neu und der Betrieb wird
   wie jeder andere unter „Arbeitsbereich wählen“ geöffnet. */
export function TestbetriebAnlegen({ F = C, api = K, gesperrt = false, onAngelegt, onSitzungBeendet }) {
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(null);
  const anlegen = async () => {
    if (laeuft || gesperrt) return;
    setLaeuft(true); setFehler(null);
    try { const d = await api.testbetriebAnlegen(); await onAngelegt(d); }
    catch (x) {
      setFehler(x.message);
      if (x && x.status === 401 && onSitzungBeendet) onSitzungBeendet(x);
    }
    finally { setLaeuft(false); }
  };
  const aktiv = !laeuft && !gesperrt;
  return (
    <div data-konto-testbetrieb="" style={{ marginTop: 12 }}>
      Du hast dich selbst registriert? Dann kannst du einen kostenlosen Testbetrieb anlegen — 30 Tage, du bist darin
      Leitung. Es wird nichts gebucht und nichts berechnet.
      <BrancheWahl F={F} api={api} /><button type="button" disabled={!aktiv} onClick={anlegen} style={knopfStil(F, aktiv)}>
        {laeuft ? "Wird angelegt …" : "Testbetrieb anlegen"}</button>
      <Fehler text={fehler} F={F} />
    </div>);
}

/* ---------------------- Zweiter Faktor am Konto (W5) ----------------------
   Einrichtung über den vorhandenen Serverweg (POST /api/account/anmelden mit
   zweifaktorAktion beginnen/bestaetigen): Ausweis sind Adresse, Passwort und
   der Ersteinrichtungscode des Kontos — nie das Cookie. Wie bei der
   Betreiber-Ersteinrichtung: Geheimnis und otpauth-Adresse einmal, erster
   Code aus der App, dann die Wiederherstellungscodes genau einmal. Danach
   sind alle Sitzungen des Kontos beendet (onFertig: neu anmelden). Kein Wert
   geht in die Adresse, in den Speicher des Browsers oder in ein Protokoll. */
const MONO = { fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", wordBreak: "break-all" };

/** Bestätigen ohne Antwort: Der Faktor kann schon gelten — den Eintrag in der App dann nicht löschen. */
export const ANTWORT_OFFEN = "Ob die Bestätigung angekommen ist, ist offen: Behalte den neuen Eintrag in der App und versuche "
  + "zuerst, dich mit Passwort und dem Code daraus anzumelden.";
function antwortOffen(x) {
  if (x && x.status === 0) x.message = `${x.message} ${ANTWORT_OFFEN}`;
  throw x;
}
export function FaktorEinrichten({ F = C, api = K, email, code = "", bis = null, onFertig, onAbbrechen, titelZeigen = true }) {
  const [schritt, setSchritt] = useState("ausweis");   // ausweis | app | codes | fertig
  const [ecode, setEcode] = useState(code || "");
  const [passwort, setPasswort] = useState("");
  const [einrichtung, setEinrichtung] = useState(null);
  const [appCode, setAppCode] = useState("");
  const [codes, setCodes] = useState([]);
  const [abgelegt, setAbgelegt] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(null);
  const lauf = async (arbeit) => {
    if (laeuft) return;
    setLaeuft(true); setFehler(null);
    try { await arbeit(); } catch (x) { setFehler(x.message); } finally { setLaeuft(false); }
  };
  const beginnen = (e) => { if (e) e.preventDefault(); return lauf(async () => {
    const d = await api.faktorBeginnen(email, passwort, ecode.trim());
    setEinrichtung({ geheimnis: d.geheimnis, otpauth: d.otpauth }); setSchritt("app");
  }); };
  const bestaetigen = (e) => { if (e) e.preventDefault(); return lauf(async () => {
    const d = await api.faktorBestaetigen(email, passwort, ecode.trim(), appCode.trim()).catch(antwortOffen);
    setCodes(Array.isArray(d.wiederherstellung) ? d.wiederherstellung : []);
    setEinrichtung(null); setPasswort(""); setAppCode(""); setSchritt("codes");
  }); };
  const bisText = bis ? new Date(bis).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" }) : null;

  return (
    <div data-konto-faktor="" style={{ marginTop: 12, fontSize: 13.5, color: F.text, lineHeight: 1.6 }}>
      {titelZeigen && <div style={{ fontWeight: 600, fontSize: 14.5 }}>Zweiten Faktor einrichten</div>}
      <FaktorSchrittleiste F={F} schritt={schritt === "ausweis" ? "vorbereiten" : schritt} />
      {schritt === "ausweis" && (<form onSubmit={beginnen} noValidate>
        <FaktorEinfuehrung F={F} />
        {code ? (<div data-konto-ersteinrichtungscode="" style={{ marginTop: 10 }}>
          Dein Ersteinrichtungscode — er erscheint nur jetzt{bisText ? ` und gilt bis ${bisText}` : ""}. Notiere ihn, falls du die
          Einrichtung unterbrichst:
          <div style={{ ...MONO, fontSize: 16, fontWeight: 600, marginTop: 4 }}>{code}</div></div>)
          : (<>
            <Feld id="konto-ecode" label="Ersteinrichtungscode" F={F} {...CODEFELD} value={ecode}
              onChange={(e) => setEcode(e.target.value)} />
            <OhneErsteinrichtungscode F={F} />
          </>)}
        <Feld id="konto-faktor-passwort" label="Dein Passwort (zur Bestätigung)" F={F} {...AUSWEISFELD}
          value={passwort} onChange={(e) => setPasswort(e.target.value)} />
        <Fehler text={fehler} F={F} />
        <button type="submit" disabled={laeuft || !passwort || !ecode.trim()} style={knopfStil(F, !laeuft && passwort && ecode.trim())}>
          {laeuft ? "Einen Moment …" : "Einrichtung beginnen"}</button>
        {onAbbrechen && <button type="button" style={verweisStil(F)} onClick={onAbbrechen}>Abbrechen</button>}
      </form>)}
      {schritt === "app" && einrichtung && (<form onSubmit={bestaetigen} noValidate>
        <div style={{ marginTop: 6 }}>Füge CENTRIC in deiner Authenticator-App hinzu (der Schlüssel erscheint nur dieses eine Mal):</div>
        <FaktorSchluessel F={F} geheimnis={einrichtung.geheimnis} otpauth={einrichtung.otpauth} />
        <Feld id="konto-faktor-code" label="Erster Code aus der App (sechs Ziffern)" F={F} {...CODEFELD}
          value={appCode} onChange={(e) => setAppCode(e.target.value)} />
        <Fehler text={fehler} F={F} />
        <button type="submit" disabled={laeuft || !appCode.trim()} style={knopfStil(F, !laeuft && appCode.trim())}>
          {laeuft ? "Wird geprüft …" : "Mit Code bestätigen"}</button>
        <FaktorCodeHilfe F={F} fehler={fehler} />
      </form>)}
      {schritt === "codes" && (<div>
        <Hinweis F={F}>Der Code stimmt. Das sind deine Wiederherstellungscodes — jetzt sicher ablegen. Sie erscheinen nur dieses eine Mal.</Hinweis>
        <FaktorCodesVerwahren F={F} codes={codes} abgelegt={abgelegt} setAbgelegt={setAbgelegt} attrCodes={{ "data-konto-wiederherstellung": "" }} />
        <button type="button" disabled={!abgelegt} onClick={() => { setCodes([]); setSchritt("fertig"); }} style={knopfStil(F, abgelegt)}>Weiter</button>
      </div>)}
      {schritt === "fertig" && (<div>
        <FaktorNachEinrichtung F={F} art="konto" />
        <button type="button" onClick={onFertig} style={knopfStil(F, true)}>Weiter zur Anmeldung</button>
      </div>)}
    </div>);
}

/* ------------- Kein Ersteinrichtungscode: Hinweis auf den Betreiber (W5) -------------
   Absichtlich KEIN Weg in der Anwendung zu einem neuen Code: Vor der
   Einrichtung weist sich das Konto nur mit dem Passwort aus (auch eine frische
   Kontositzung entsteht allein daraus). Ein neuer Code über das Netz ließe also
   jeden, der das Passwort kennt, den Faktor vor dem Inhaber einrichten
   (OPT-1-F, Option A, Befund 1). Der Betreiber prüft die Person außerhalb der
   Anwendung und stellt den Code aus (werkzeug/ersteinrichtungscode-neu.mjs). */
function OhneErsteinrichtungscode({ F = C }) {
  return (
    <div data-konto-faktor-betreiber="" style={{ fontSize: 12.5, color: F.dim, marginTop: 8, lineHeight: 1.5 }}>
      Kein Code (mehr)? Er erscheint aus Sicherheitsgründen nur einmal und lässt sich hier nicht neu anfordern. Schreib
      an <a href={`mailto:${HILFE_MAIL}`} style={{ color: F.accent }}>{HILFE_MAIL}</a> — der Betreiber prüft, dass du es bist,
      und stellt dir einen neuen aus; ein alter gilt dann nicht mehr.</div>);
}

/* ---------------- Einrichtungsweg bei zweifaktor: "einrichten" (E-16) ----------------
   Der Server verlangt den zweiten Faktor. Zwei Wege, klar benannt: einrichten
   (mit dem Ersteinrichtungscode von der Organisationsleitung bzw. dem Betreiber)
   oder — schon eingerichtet — mit Passwort und Code aus der App neu anmelden. */
export function EinrichtungsWeg({ F = C, onEinrichten, onAnmelden }) {
  return (
    <div data-konto-einrichtungsweg="" style={{ marginTop: 12, fontSize: 13.5, color: F.text, lineHeight: 1.6 }}>
      <div style={{ fontWeight: 600 }}>Für diesen Arbeitsbereich brauchst du einen zweiten Faktor</div>
      <div style={{ color: F.dim, marginTop: 4 }}>Noch nicht eingerichtet? Du brauchst dafür einen Ersteinrichtungscode: Ihn
        stellt dir deine Organisationsleitung aus (für die Leitung selbst der Betreiber).</div>
      <button type="button" style={verweisStil(F)} onClick={onEinrichten} data-konto-faktor-start="">
        Zweiten Faktor einrichten</button>
      <button type="button" style={verweisStil(F)} onClick={onAnmelden} data-konto-faktor-neu-anmelden="">
        Schon eingerichtet? Mit Passwort und Code aus der App neu anmelden</button>
    </div>);
}

/* ---------------------- Gerätewechsel am Konto (E-16) ----------------------
   Für eine Kontositzung mit bestandenem Faktor (zweifaktorAktion
   wechsel-beginnen / wechsel-bestaetigen): Passwort und aktueller Code aus der
   bisherigen App, dann das neue Geheimnis einmal, dann der erste Code aus der
   neuen App (höchstens 15 Minuten). Danach gelten nur das neue Gerät und die
   neuen Wiederherstellungscodes (einmal gezeigt); alle Sitzungen sind beendet. */
/** Review W14 L-4: Der Wechsel gilt, aber Sitzungen/Epoche danach scheiterten — keine Codes angezeigt. */
const WECHSEL_OHNE_CODES = "Gerät gewechselt; bitte neu anmelden und danach neue Wiederherstellungscodes erzeugen.";
export function GeraetWechseln({ F = C, api = K, email, offenVorgabe = false, onFertig }) {
  const [offen, setOffen] = useState(offenVorgabe);
  const [schritt, setSchritt] = useState("ausweis");   // ausweis | app | codes | fertig
  const [passwort, setPasswort] = useState("");
  const [appCode, setAppCode] = useState("");
  const [neu, setNeu] = useState(null);
  const [neuCode, setNeuCode] = useState("");
  const [codes, setCodes] = useState([]);
  const [abgelegt, setAbgelegt] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(null);
  const lauf = async (arbeit) => {
    if (laeuft) return;
    setLaeuft(true); setFehler(null);
    try { await arbeit(); } catch (x) { setFehler(x.message); } finally { setLaeuft(false); }
  };
  const zu = () => { setOffen(false); setSchritt("ausweis"); setPasswort(""); setAppCode(""); setNeu(null); setNeuCode(""); setFehler(null); };
  const beginnen = (e) => { if (e) e.preventDefault(); return lauf(async () => {
    const d = await api.faktorWechselBeginnen(email, passwort, appCode.trim());
    setNeu({ geheimnis: d.geheimnis, otpauth: d.otpauth }); setAppCode(""); setSchritt("app");
  }); };
  const bestaetigen = (e) => { if (e) e.preventDefault(); return lauf(async () => {
    let d;
    try { d = await api.faktorWechselBestaetigen(email, passwort, neuCode.trim()).catch(antwortOffen); }
    catch (x) {
      if (x && x.gewechselt === true) { onFertig(WECHSEL_OHNE_CODES); return; }
      throw x;
    }
    setCodes(Array.isArray(d.wiederherstellung) ? d.wiederherstellung : []);
    setNeu(null); setPasswort(""); setNeuCode(""); setSchritt("codes");
  }); };
  if (!offen) return (
    <button type="button" style={verweisStil(F)} onClick={() => setOffen(true)} data-konto-wechsel-start="">
      Gerät für den zweiten Faktor wechseln</button>);
  return (
    <div data-konto-wechsel="" style={{ marginTop: 12, fontSize: 13.5, color: F.text, lineHeight: 1.6 }}>
      <div style={{ fontWeight: 600, fontSize: 14.5 }}>Gerät für den zweiten Faktor wechseln</div>
      <FaktorSchrittleiste F={F} schritt={schritt === "ausweis" ? "vorbereiten" : schritt} />
      {schritt === "ausweis" && (<form onSubmit={beginnen} noValidate>
        <div style={{ color: F.dim, marginTop: 6 }}>Du brauchst dein bisheriges Gerät noch einmal: Bestätige mit Passwort und
          dem aktuellen Code aus der bisherigen App (eben schon benutzt? dann den nächsten Code abwarten). Bis der Wechsel
          bestätigt ist, gilt das bisherige Gerät weiter.</div>
        <Feld id="konto-wechsel-passwort" label="Dein Passwort" F={F} {...AUSWEISFELD}
          value={passwort} onChange={(e) => setPasswort(e.target.value)} />
        <Feld id="konto-wechsel-code" label="Aktueller Code aus der bisherigen App (sechs Ziffern)" F={F} {...CODEFELD}
          value={appCode} onChange={(e) => setAppCode(e.target.value)} />
        <Fehler text={fehler} F={F} />
        <button type="submit" disabled={laeuft || !passwort || !appCode.trim()} style={knopfStil(F, !laeuft && passwort && appCode.trim())}>
          {laeuft ? "Wird geprüft …" : "Wechsel beginnen"}</button>
        <button type="button" style={verweisStil(F)} onClick={zu}>Abbrechen</button>
      </form>)}
      {schritt === "app" && neu && (<form onSubmit={bestaetigen} noValidate>
        <div style={{ marginTop: 6 }}>Füge CENTRIC in der neuen App hinzu (der Schlüssel erscheint nur dieses eine Mal; innerhalb von 15
          Minuten bestätigen):</div>
        <FaktorSchluessel F={F} geheimnis={neu.geheimnis} otpauth={neu.otpauth} attrGeheimnis={{ "data-konto-wechsel-geheimnis": "" }} />
        <Feld id="konto-wechsel-neu" label="Erster Code aus der neuen App (sechs Ziffern)" F={F} {...CODEFELD}
          value={neuCode} onChange={(e) => setNeuCode(e.target.value)} />
        <Fehler text={fehler} F={F} />
        <button type="submit" disabled={laeuft || !neuCode.trim()} style={knopfStil(F, !laeuft && neuCode.trim())}>
          {laeuft ? "Wird geprüft …" : "Wechsel bestätigen"}</button>
        <FaktorCodeHilfe F={F} fehler={fehler} />
      </form>)}
      {schritt === "codes" && (<div>
        <Hinweis F={F}>Gewechselt. Das bisherige Gerät und die bisherigen Wiederherstellungscodes gelten nicht mehr. Deine neuen
          Wiederherstellungscodes — jetzt sicher ablegen, sie erscheinen nur dieses eine Mal:</Hinweis>
        <FaktorCodesVerwahren F={F} codes={codes} abgelegt={abgelegt} setAbgelegt={setAbgelegt}
          schalterText="Ich habe die neuen Wiederherstellungscodes sicher abgelegt." attrCodes={{ "data-konto-wechsel-codes": "" }} />
        <button type="button" disabled={!abgelegt} onClick={() => { setCodes([]); setSchritt("fertig"); }} style={knopfStil(F, abgelegt)}>Weiter</button>
      </div>)}
      {schritt === "fertig" && (<div>
        <FaktorNachEinrichtung F={F} art="konto" erfolg="Geschafft: Das neue Gerät gilt. Das bisherige Gerät und die bisherigen Wiederherstellungscodes sind ungültig." />
        <button type="button" onClick={() => onFertig()} style={knopfStil(F, true)}>Weiter zur Anmeldung</button>
      </div>)}
    </div>);
}

/* ------------------ Neue Wiederherstellungscodes (W5, WR-2) ------------------
   Für eine Kontositzung mit bestandenem Faktor. Vorhandener Serverweg
   (POST /api/account/anmelden, zweifaktorAktion „wiederherstellung-neu“):
   Adresse, Passwort UND aktueller Code aus der App — ein
   Wiederherstellungscode genügt nicht. Die neuen Codes erscheinen genau
   einmal; die bisherigen gelten danach nicht mehr. Die Sitzung bleibt. */
export function WiederherstellungNeu({ F = C, api = K, email }) {
  const [offen, setOffen] = useState(false);
  const [passwort, setPasswort] = useState("");
  const [appCode, setAppCode] = useState("");
  const [codes, setCodes] = useState(null);
  const [abgelegt, setAbgelegt] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(null);
  const zu = () => { setOffen(false); setPasswort(""); setAppCode(""); setCodes(null); setAbgelegt(false); setFehler(null); };
  const erzeugen = async (e) => {
    if (e) e.preventDefault();
    if (laeuft || !passwort || !appCode.trim()) return;
    setLaeuft(true); setFehler(null);
    try {
      const d = await api.wiederherstellungNeu(email, passwort, appCode.trim());
      setCodes(Array.isArray(d.wiederherstellung) ? d.wiederherstellung : []); setPasswort(""); setAppCode("");
    } catch (x) { setFehler(x.message); setAppCode(""); }
    finally { setLaeuft(false); }
  };
  if (!offen) return (
    <button type="button" style={verweisStil(F)} onClick={() => setOffen(true)} data-konto-wh-neu-start="">
      Neue Wiederherstellungscodes</button>);
  return (
    <div data-konto-wh-neu="" style={{ marginTop: 12, fontSize: 13.5, color: F.text, lineHeight: 1.6 }}>
      <div style={{ fontWeight: 600, fontSize: 14.5 }}>Neue Wiederherstellungscodes</div>
      {codes === null ? (<form onSubmit={erzeugen} noValidate>
        <div style={{ color: F.dim, marginTop: 6 }}>Alle bisherigen Wiederherstellungscodes gelten danach nicht mehr. Bestätige
          mit deinem Passwort und dem aktuellen Code aus der App (ein Wiederherstellungscode reicht dafür nicht).</div>
        <Feld id="konto-wh-passwort" label="Dein Passwort" F={F} {...AUSWEISFELD}
          value={passwort} onChange={(e) => setPasswort(e.target.value)} />
        <Feld id="konto-wh-code" label="Aktueller Code aus der App (sechs Ziffern)" F={F} {...CODEFELD}
          value={appCode} onChange={(e) => setAppCode(e.target.value)} />
        <Fehler text={fehler} F={F} />
        <button type="submit" disabled={laeuft || !passwort || !appCode.trim()} style={knopfStil(F, !laeuft && passwort && appCode.trim())}>
          {laeuft ? "Wird geprüft …" : "Neue Codes erzeugen"}</button>
        <button type="button" style={verweisStil(F)} onClick={zu}>Abbrechen</button>
      </form>) : (<div>
        <Hinweis F={F}>Deine neuen Wiederherstellungscodes — jetzt sicher ablegen. Sie erscheinen nur dieses eine Mal; die
          bisherigen gelten nicht mehr.</Hinweis>
        <FaktorCodesVerwahren F={F} codes={codes} abgelegt={abgelegt} setAbgelegt={setAbgelegt}
          schalterText="Ich habe die neuen Wiederherstellungscodes sicher abgelegt." attrCodes={{ "data-konto-wh-neu-codes": "" }} />
        <button type="button" disabled={!abgelegt} onClick={zu} style={knopfStil(F, abgelegt)}>Fertig</button>
      </div>)}
    </div>);
}

/* ------------------------------- Anmeldeseite ------------------------------- */
/** Aufklappbarer Bereich unter der Code-Anmeldung: Anmelden mit E-Mail oder Registrieren. */
export function KontoEinstieg({ F = C, api = K, start = null, hinweis = null, onCode = null }) {
  const [modus, setModus] = useState(() => (start === "registrieren" ? null : (start || (arbeitsbereichWechselAbholen() ? "anmelden" : null))));   // null | "anmelden" | "registrieren"
  const [anmeldeTitel, setAnmeldeTitel] = useState("Mit E-Mail anmelden");
  useEffect(() => {
    if (modus !== "anmelden") setAnmeldeTitel("Mit E-Mail anmelden");
  }, [modus]);
  /* SELBSTSTART-1: Die Registrierung wird nur angeboten, wenn der Server sie anbietet (Schalter an UND Rechtstextstand
     freigegeben). Bis zur Antwort und bei jeder anderen Antwort gibt es weder Verweis noch Formular. */
  const [angebot, setAngebot] = useState(null);
  useEffect(() => {
    let weg = false;
    const frage = typeof api.registrierungAngebot === "function" ? api.registrierungAngebot() : Promise.resolve(null);
    Promise.resolve(frage).then((a) => { if (!weg) setAngebot(a || null); }, () => {});
    return () => { weg = true; };
  }, [api]);
  const mitRegistrierung = !!angebot;
  const demoAngebot = !!angebot && angebot.demo === true;
  const registrierungGesperrtGrund = !mitRegistrierung ? null
    : demoAngebot && angebot.rechtstextStand !== DEMO_STAND
      ? "Demo-Registrierung derzeit nicht verfügbar. Bitte lade die Seite neu."
      : demoAngebot && angebot.mailweg !== true
        ? `Demo-Registrierung derzeit nicht verfügbar: Es ist kein E-Mail-Versand eingerichtet (Kontakt: ${DEMO_KONTAKT}).`
        : !demoAngebot && !rechtstexteFreigegeben()
          ? "Registrierung derzeit nicht verfügbar: Die Rechtstexte sind noch nicht freigegeben."
          : !demoAngebot && angebot.rechtstextStand !== RECHTSTEXT_STAND
            ? "Registrierung derzeit nicht verfügbar. Bitte lade die Seite neu."
            : null;
  const registrierungLabel = demoAngebot
    ? (registrierungGesperrtGrund ? "Demo-Registrierung (derzeit nicht verfügbar)" : "Demo-Konto registrieren")
    : (registrierungGesperrtGrund ? "Registrierung (derzeit nicht verfügbar)" : "Konto registrieren");
  return (
    <div style={{ marginTop: 18, maxWidth: 430, marginLeft: "auto", marginRight: "auto" }} data-konto-einstieg="">
      {modus === null ? (<>
        <div style={{ display: "flex", gap: 18, flexWrap: "wrap", justifyContent: "center" }}>
          <button type="button" style={{ ...verweisStil(F), padding: 0 }} onClick={() => setModus("anmelden")}>
            Mit E-Mail und Passwort anmelden</button>
          {mitRegistrierung && (
            <button type="button" style={{ ...verweisStil(F), padding: 0 }} onClick={() => setModus("registrieren")}>
              {registrierungLabel}</button>)}
        </div>
        {registrierungGesperrtGrund && (
          <div id="konto-reg-hinweis" role="note" style={regHinweisStil(F)}>{registrierungGesperrtGrund}</div>)}
      </>) : (
        <div style={{ border: `1px solid ${F.line}`, borderRadius: "var(--v4-r-gross)", padding: "18px 20px" }}>
          <div style={{ fontSize: 16, fontWeight: 640 }}>{modus === "anmelden" ? anmeldeTitel : angebot && angebot.demo === true ? "Demo-Konto registrieren" : "Konto registrieren"}</div>
          {hinweis && <Hinweis F={F}><span role="status" data-sitzungsende="">{hinweis}</span></Hinweis>}
          {modus === "anmelden" ? <KontoAnmelden F={F} api={api} onTitel={setAnmeldeTitel} />
            : angebot && angebot.demo === true ? <DemoRegistrieren F={F} api={api} angebot={angebot} onAnmelden={() => setModus("anmelden")} /> : <Registrieren F={F} api={api} angebot={angebot} onAnmelden={() => setModus("anmelden")} />}
          <div style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>
            {(modus === "registrieren" || (mitRegistrierung && !registrierungGesperrtGrund)) && (
              <button type="button" style={verweisStil(F)} onClick={() => setModus(modus === "anmelden" ? "registrieren" : "anmelden")}>
                {modus === "anmelden" ? "Noch kein Konto? Registrieren" : "Schon registriert? Anmelden"}</button>)}
            {anmeldeTitel !== "Passwort vergessen" && <button type="button" style={{ ...verweisStil(F), color: F.dim }} onClick={() => setModus(null)}>Schließen</button>}
          </div>
        </div>)}
      {onCode && <button type="button" style={verweisZentriertStil(F)} onClick={onCode}>Stattdessen mit Zugangscode anmelden</button>}
    </div>);
}

/* ------------------------ Landeseite des Bestätigungslinks ------------------------ */
/**
 * /verifizieren#token=… — das Token steht im Fragment (erreicht den Server nicht und landet in keinem Protokoll).
 * Es wird beim Öffnen aus der Adresszeile genommen und erst auf Knopfdruck eingelöst: Ein Mailprogramm, das Links
 * vorab öffnet, soll den einmaligen Link nicht verbrauchen.
 */
export function VerifizierenSeite({ F = C, api = K, onFertig }) {
  const [token] = useState(() => K.tokenAusFragment(typeof window !== "undefined" ? window.location.hash : ""));
  useEffect(() => {
    try { if (window.location.hash) window.history.replaceState(null, "", K.VERIFIZIERUNGSPFAD); } catch { /* egal */ }
  }, []);
  const [schritt, setSchritt] = useState(token ? "bereit" : "ohne");   // bereit | passwort | fertig | bestaetigt | ohne
  const [fortsetzung, setFortsetzung] = useState(null);
  const [p1, setP1] = useState("");
  const [p2, setP2] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(null);

  const bestaetigen = async () => {
    if (laeuft) return;
    setLaeuft(true); setFehler(null);
    try {
      const d = await api.verifizieren(token);
      if (d.passwortFehlt && d.fortsetzung) { setFortsetzung(d.fortsetzung); setSchritt("passwort"); }
      else if (d.passwortFehlt) { setFehler("Die Adresse ist bestätigt, das Passwort lässt sich gerade nicht setzen. "
        + "Bitte registriere dich mit derselben Adresse erneut; du bekommst einen neuen Link."); setSchritt("ohne"); }
      else setSchritt("bestaetigt");
    } catch (x) { setFehler(x.message); if (!K.voruebergehend(x)) setSchritt("ohne"); }
    finally { setLaeuft(false); }
  };
  const passwortSetzen = async (e) => {
    if (e) e.preventDefault();
    if (laeuft) return;
    if ([...p1].length < K.PASSWORT_MIN) { setFehler(`Mindestens ${K.PASSWORT_MIN} Zeichen — gern eine Wortfolge mit Leerzeichen.`); return; }
    if (p1 !== p2) { setFehler("Die beiden Eingaben stimmen nicht überein."); return; }
    setLaeuft(true); setFehler(null);
    try { await api.erstesPasswort(fortsetzung, p1); setP1(""); setP2(""); setFortsetzung(null); setSchritt("fertig"); }
    catch (x) { setFehler(x.message); if (x.fehler !== "passwort" && !K.voruebergehend(x)) setSchritt("ohne"); }
    finally { setLaeuft(false); }
  };

  return (
    <div style={{ background: F.flaeche || F.bg, border: `1px solid ${F.line}`, borderRadius: "var(--v4-r-gross)", padding: 32, maxWidth: 430, margin: "0 auto", boxSizing: "border-box" }}
      data-verifizieren={schritt}>
      <h1 style={{ fontSize: 26, fontWeight: 300, letterSpacing: "-.04em", margin: "0 0 10px" }}>
        {schritt === "passwort" ? "Passwort festlegen" : schritt === "fertig" || schritt === "bestaetigt" ? "Fertig" : "E-Mail-Adresse bestätigen"}</h1>
      {schritt === "bereit" && (<>
        <p style={{ fontSize: 14, color: F.dim, lineHeight: 1.6, margin: 0 }}>
          Bestätige deine Adresse, um die Registrierung abzuschließen. Danach legst du dein Passwort fest.</p>
        <Fehler text={fehler} F={F} />
        <button type="button" onClick={bestaetigen} disabled={laeuft} style={knopfStil(F, !laeuft)}>
          {laeuft ? "Wird geprüft …" : "Adresse bestätigen"}</button>
      </>)}
      {schritt === "passwort" && (
        <form onSubmit={passwortSetzen} noValidate>
          <p style={{ fontSize: 14, color: F.dim, lineHeight: 1.6, margin: 0 }}>
            Deine Adresse ist bestätigt. Lege jetzt dein Passwort fest (mindestens {K.PASSWORT_MIN} Zeichen). Dafür hast du
            15 Minuten.</p>
          <Feld id="pw-neu" label="Neues Passwort" F={F} type="password" autoComplete="new-password" value={p1}
            onChange={(e) => setP1(e.target.value)} fehler={!!fehler} />
          <Feld id="pw-wdh" label="Passwort wiederholen" F={F} type="password" autoComplete="new-password" value={p2}
            onChange={(e) => setP2(e.target.value)} />
          <Fehler text={fehler} F={F} />
          <button type="submit" disabled={!p1 || !p2 || laeuft} style={knopfStil(F, p1 && p2 && !laeuft)}>
            {laeuft ? "Wird gespeichert …" : "Passwort speichern"}</button>
        </form>)}
      {(schritt === "fertig" || schritt === "bestaetigt") && (<>
        <Hinweis F={F}>{schritt === "fertig" ? "Dein Passwort ist gespeichert. Du kannst dich jetzt mit E-Mail und Passwort anmelden."
          : "Deine Adresse ist bestätigt. Du kannst dich mit E-Mail und Passwort anmelden."}</Hinweis>
        <button type="button" onClick={onFertig} style={knopfStil(F, true)}>Zur Anmeldung</button>
      </>)}
      {schritt === "ohne" && (<>
        {!fehler && <p style={{ fontSize: 14, color: F.dim, lineHeight: 1.6, margin: 0 }}>
          Dieser Link ist unvollständig. Bitte öffne den Link aus der E-Mail vollständig oder fordere einen neuen an.</p>}
        <Fehler text={fehler} F={F} />
        <button type="button" onClick={onFertig} style={knopfStil(F, true)}>Zur Anmeldeseite</button>
      </>)}
    </div>);
}

/* ------------------------ Landeseite des Rücksetzlinks ------------------------ */
/**
 * /zuruecksetzen#token=… — wie /verifizieren: Das Token steht im Fragment, wird beim Öffnen aus der Adresszeile
 * genommen und erst mit dem Speichern des neuen Passworts eingelöst (Knopfdruck). Ein Mailprogramm, das Links vorab
 * öffnet, verbraucht den Link nicht. Danach sind alle Geräte abgemeldet; ein zweiter Faktor bleibt bestehen.
 */
export function ZuruecksetzenSeite({ F = C, api = K, onFertig }) {
  const [token, setToken] = useState(() => K.tokenAusFragment(typeof window !== "undefined" ? window.location.hash : ""));
  useEffect(() => {
    try { if (window.location.hash) window.history.replaceState(null, "", K.ZURUECKSETZPFAD); } catch { /* egal */ }
  }, []);
  const [schritt, setSchritt] = useState(token ? "passwort" : "ohne");   // passwort | fertig | ohne
  const [p1, setP1] = useState("");
  const [p2, setP2] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(null);

  const speichern = async (e) => {
    if (e) e.preventDefault();
    if (laeuft || !token) return;
    if ([...p1].length < K.PASSWORT_MIN) { setFehler(`Mindestens ${K.PASSWORT_MIN} Zeichen — gern eine Wortfolge mit Leerzeichen.`); return; }
    if (p1 !== p2) { setFehler("Die beiden Eingaben stimmen nicht überein."); return; }
    setLaeuft(true); setFehler(null);
    try { await api.passwortZuruecksetzen(token, p1); setP1(""); setP2(""); setToken(null); setSchritt("fertig"); }
    catch (x) { setFehler(x.message); if (x.fehler !== "passwort" && !K.voruebergehend(x)) { setToken(null); setSchritt("ohne"); } }
    finally { setLaeuft(false); }
  };

  return (
    <div style={{ background: F.flaeche || F.bg, border: `1px solid ${F.line}`, borderRadius: "var(--v4-r-gross)", padding: 32, maxWidth: 430, margin: "0 auto", boxSizing: "border-box" }}
      data-zuruecksetzen={schritt}>
      <h1 style={{ fontSize: 26, fontWeight: 300, letterSpacing: "-.04em", margin: "0 0 10px" }}>
        {schritt === "fertig" ? "Fertig" : "Neues Passwort festlegen"}</h1>
      {schritt === "passwort" && (
        <form onSubmit={speichern} noValidate>
          <p style={{ fontSize: 14, color: F.dim, lineHeight: 1.6, margin: 0 }}>
            Lege ein neues Passwort fest (mindestens {K.PASSWORT_MIN} Zeichen). Danach sind alle Geräte von diesem Konto
            abgemeldet; ein eingerichteter zweiter Faktor bleibt bestehen.</p>
          <Feld id="zr-neu" label="Neues Passwort" F={F} type="password" autoComplete="new-password" value={p1}
            onChange={(e) => setP1(e.target.value)} fehler={!!fehler} />
          <Feld id="zr-wdh" label="Passwort wiederholen" F={F} type="password" autoComplete="new-password" value={p2}
            onChange={(e) => setP2(e.target.value)} />
          <Fehler text={fehler} F={F} />
          <button type="submit" disabled={!p1 || !p2 || laeuft} style={knopfStil(F, p1 && p2 && !laeuft)}>
            {laeuft ? "Wird gespeichert …" : "Passwort speichern"}</button>
        </form>)}
      {schritt === "fertig" && (<>
        <Hinweis F={F}>Dein neues Passwort ist gespeichert, alle Geräte sind abgemeldet. Du kannst dich jetzt mit E-Mail und
          neuem Passwort anmelden.</Hinweis>
        <button type="button" onClick={onFertig} style={knopfStil(F, true)}>Zur Anmeldung</button>
      </>)}
      {schritt === "ohne" && (<>
        {!fehler && <p style={{ fontSize: 14, color: F.dim, lineHeight: 1.6, margin: 0 }}>
          Dieser Link ist unvollständig. Bitte öffne den Link aus der E-Mail vollständig oder fordere einen neuen an.</p>}
        <Fehler text={fehler} F={F} />
        <button type="button" onClick={onFertig} style={knopfStil(F, true)}>Zur Anmeldeseite</button>
      </>)}
    </div>);
}
