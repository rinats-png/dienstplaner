/* ==========================================================================
   KONTO AUF DER ANMELDESEITE — Registrierung, Bestätigungslink, erstes
   Passwort, Anmeldung mit E-Mail und Passwort, Passwort vergessen und
   zurücksetzen, Arbeitsbereich wählen, Abmelden. Nur Oberfläche: Aufrufe in src/lib/konto-api.js, entschieden
   wird im Server.
   ========================================================================== */
import { useState, useEffect } from "react";
import { C } from "./farben.js";
import * as K from "./lib/konto-api.js";

const feldStil = (F, fehler) => ({ width: "100%", padding: "11px 13px", fontSize: 14.5, borderRadius: "var(--v4-r-mittel)",
  boxSizing: "border-box", border: `1px solid ${fehler ? F.danger : F.line}`, fontFamily: "inherit", background: F.bg, color: F.text });
const labelStil = (F) => ({ display: "block", fontSize: 12.5, fontWeight: 600, color: F.dim, margin: "12px 0 6px" });
const knopfStil = (F, aktiv) => ({ marginTop: 16, width: "100%", padding: "12px 16px", fontSize: 14.5, fontWeight: 600,
  borderRadius: "var(--v4-r-pille)", border: "none", fontFamily: "inherit", cursor: aktiv ? "pointer" : "default",
  background: aktiv ? F.accent : F.lineStark, color: F.aufAkzent });
const verweisStil = (F) => ({ border: "none", background: "transparent", color: F.accent, fontFamily: "inherit",
  fontSize: 13.5, fontWeight: 600, cursor: "pointer", padding: "12px 0 0", display: "block", textAlign: "left" });

function Feld({ id, label, F, fehler, ...rest }) {
  return (<>
    <label htmlFor={id} style={labelStil(F)}>{label}</label>
    <input id={id} {...rest} style={feldStil(F, fehler)} />
  </>);
}
const Fehler = ({ text, F }) => text
  ? <div role="alert" style={{ marginTop: 10, fontSize: 13, color: F.danger, lineHeight: 1.45 }}>{text}</div> : null;
const Hinweis = ({ children, F }) =>
  <div role="status" style={{ marginTop: 12, fontSize: 13.5, color: F.text, lineHeight: 1.6 }}>{children}</div>;

/* ------------------------------ Registrierung ------------------------------ */
export function Registrieren({ F = C, api = K, onAnmelden }) {
  const [w, setW] = useState({ email: "", vorname: "", nachname: "", betriebsname: "" });
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(null);
  const [fertig, setFertig] = useState(null);
  const setze = (k) => (e) => setW((x) => ({ ...x, [k]: e.target.value }));
  const voll = w.email.trim() && w.vorname.trim() && w.nachname.trim() && w.betriebsname.trim();
  const senden = async (e) => {
    if (e) e.preventDefault();
    if (!voll || laeuft) return;
    setLaeuft(true); setFehler(null);
    try { const d = await api.registrieren({ ...w, email: w.email.trim() }); setFertig(d.hinweis || "E-Mail ist unterwegs."); }
    catch (x) { setFehler(x.message); }
    finally { setLaeuft(false); }
  };
  if (fertig) return (<>
    <Hinweis F={F}><span data-konto-hinweis="">{fertig}</span> Der Link in der Mail ist 24 Stunden gültig.
      Kommt nichts an, kannst du dich mit derselben Adresse erneut registrieren — das schickt einen neuen Link.</Hinweis>
    <button type="button" style={verweisStil(F)} onClick={onAnmelden}>Zur Anmeldung</button>
  </>);
  return (
    <form onSubmit={senden} noValidate>
      <Feld id="reg-email" label="E-Mail-Adresse" F={F} type="email" autoComplete="email" value={w.email} onChange={setze("email")} />
      <Feld id="reg-vorname" label="Vorname" F={F} autoComplete="given-name" value={w.vorname} onChange={setze("vorname")} />
      <Feld id="reg-nachname" label="Nachname" F={F} autoComplete="family-name" value={w.nachname} onChange={setze("nachname")} />
      <Feld id="reg-betrieb" label="Name des Betriebs" F={F} autoComplete="organization" value={w.betriebsname} onChange={setze("betriebsname")} />
      <Fehler text={fehler} F={F} />
      <button type="submit" disabled={!voll || laeuft} style={knopfStil(F, voll && !laeuft)}>
        {laeuft ? "Wird gesendet …" : "Registrieren"}</button>
      <div style={{ fontSize: 12, color: F.dim, marginTop: 10, lineHeight: 1.5 }}>
        Du bekommst eine E-Mail mit einem Bestätigungslink. Danach legst du dein Passwort fest.</div>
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
    setLaeuft(true); setFehler(null);
    try { const d = await api.passwortVergessen(email.trim()); setFertig(d.hinweis || "E-Mail ist unterwegs."); }
    catch (x) { setFehler(x.message); }
    finally { setLaeuft(false); }
  };
  if (fertig) return (<div data-passwort-vergessen="gesendet">
    <Hinweis F={F}><span data-konto-hinweis="">{fertig}</span> Der Link ist 30 Minuten gültig und nur einmal.</Hinweis>
    <button type="button" style={verweisStil(F)} onClick={onZurueck}>Zur Anmeldung</button>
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
      <button type="button" style={verweisStil(F)} onClick={onZurueck}>Zurück zur Anmeldung</button>
    </form>);
}

/* ------------------------- Anmeldung und Arbeitsbereich ------------------------- */
export function KontoAnmelden({ F = C, api = K, nachLaden = () => window.location.replace("/") }) {
  const [stand, setStand] = useState({ art: "pruefen" });   // pruefen | maske | vergessen | angemeldet
  const [email, setEmail] = useState("");
  const [passwort, setPasswort] = useState("");
  const [zf, setZf] = useState(null);                      // null | "" | Code
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(null);

  const bereiche = async (adresse) => {
    const liste = await api.mitgliedschaften();
    setStand({ art: "angemeldet", email: adresse, liste });
  };
  useEffect(() => {
    let aus = false;
    api.sitzung().then((s) => { if (aus) return;
      if (s.angemeldet) bereiche(s.email).catch((x) => { setFehler(x.message); setStand({ art: "maske" }); });
      else setStand({ art: "maske" }); }, () => { if (!aus) setStand({ art: "maske" }); });
    return () => { aus = true; };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const anmelden = async (e) => {
    if (e) e.preventDefault();
    if (!email.trim() || !passwort || laeuft) return;
    setLaeuft(true); setFehler(null);
    try {
      await api.anmelden(email.trim(), passwort, zf ? zf.trim() : undefined);
      setPasswort(""); setZf(null);
      await bereiche(email.trim());
    } catch (x) {
      setFehler(x.message);
      if (x.zweifaktor === "erforderlich" || x.zweifaktor === "falsch") setZf((v) => (v === null ? "" : v));
    } finally { setLaeuft(false); }
  };
  const oeffnen = async (raum) => {
    setLaeuft(true); setFehler(null);
    try {
      const d = await api.betriebOeffnen(raum);
      api.arbeitssitzungAblegen(d.token);
      nachLaden();
    } catch (x) { setFehler(x.message); setLaeuft(false); }
  };
  const abmelden = async () => {
    setLaeuft(true); setFehler(null);
    try { await api.abmelden(); setStand({ art: "maske" }); setEmail(""); }
    catch (x) { setFehler(x.message); }
    finally { setLaeuft(false); }
  };

  if (stand.art === "vergessen")
    return <PasswortVergessen F={F} api={api} emailVorgabe={email.trim()} onZurueck={() => setStand({ art: "maske" })} />;
  if (stand.art === "pruefen") return <div aria-busy="true" style={{ marginTop: 12, fontSize: 13, color: F.dim }}>Einen Moment …</div>;
  if (stand.art === "angemeldet") return (
    <div data-konto-angemeldet="">
      <Hinweis F={F}>Angemeldet als <strong>{stand.email}</strong>.</Hinweis>
      {stand.liste.length === 0 ? (
        <div style={{ marginTop: 10, fontSize: 13.5, color: F.dim, lineHeight: 1.6 }} data-konto-leer="">
          Dein Konto ist eingerichtet, gehört aber noch zu keinem Betrieb. Den Zugang zu einem Betrieb bekommst du
          über eine Einladung der Organisationsleitung.
          <TestbetriebAnlegen F={F} api={api} gesperrt={laeuft} onAngelegt={() => bereiche(stand.email)} /></div>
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
      <button type="button" style={verweisStil(F)} onClick={abmelden} disabled={laeuft}>Vom Konto abmelden</button>
    </div>);
  return (
    <form onSubmit={anmelden} noValidate>
      <Feld id="konto-email" label="E-Mail-Adresse" F={F} type="email" autoComplete="username" value={email}
        onChange={(e) => setEmail(e.target.value)} />
      <Feld id="konto-passwort" label="Passwort" F={F} type="password" autoComplete="current-password" value={passwort}
        onChange={(e) => setPasswort(e.target.value)} fehler={!!fehler} />
      {zf !== null && <Feld id="konto-zf" label="Code aus der Authenticator-App" F={F} inputMode="numeric"
        autoComplete="one-time-code" value={zf} onChange={(e) => setZf(e.target.value)} />}
      <Fehler text={fehler} F={F} />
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
export function TestbetriebAnlegen({ F = C, api = K, gesperrt = false, onAngelegt }) {
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(null);
  const anlegen = async () => {
    if (laeuft || gesperrt) return;
    setLaeuft(true); setFehler(null);
    try { await api.testbetriebAnlegen(); await onAngelegt(); }
    catch (x) { setFehler(x.message); }
    finally { setLaeuft(false); }
  };
  const aktiv = !laeuft && !gesperrt;
  return (
    <div data-konto-testbetrieb="" style={{ marginTop: 12 }}>
      Du hast dich selbst registriert? Dann kannst du einen kostenlosen Testbetrieb anlegen — 30 Tage, du bist darin
      Leitung. Es wird nichts gebucht und nichts berechnet.
      <button type="button" disabled={!aktiv} onClick={anlegen} style={knopfStil(F, aktiv)}>
        {laeuft ? "Wird angelegt …" : "Testbetrieb anlegen"}</button>
      <Fehler text={fehler} F={F} />
    </div>);
}

/* ------------------------------- Anmeldeseite ------------------------------- */
/** Aufklappbarer Bereich unter der Code-Anmeldung: Anmelden mit E-Mail oder Registrieren. */
export function KontoEinstieg({ F = C, api = K, start = null }) {
  const [modus, setModus] = useState(start);   // null | "anmelden" | "registrieren"
  return (
    <div style={{ marginTop: 18, maxWidth: 430 }} data-konto-einstieg="">
      {modus === null ? (
        <div style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>
          <button type="button" style={{ ...verweisStil(F), padding: 0 }} onClick={() => setModus("anmelden")}>
            Mit E-Mail und Passwort anmelden</button>
          <button type="button" style={{ ...verweisStil(F), padding: 0 }} onClick={() => setModus("registrieren")}>
            Konto registrieren</button>
        </div>
      ) : (
        <div style={{ border: `1px solid ${F.line}`, borderRadius: "var(--v4-r-gross)", padding: "18px 20px" }}>
          <div style={{ fontSize: 16, fontWeight: 640 }}>{modus === "anmelden" ? "Mit E-Mail anmelden" : "Konto registrieren"}</div>
          {modus === "anmelden" ? <KontoAnmelden F={F} api={api} /> : <Registrieren F={F} api={api} onAnmelden={() => setModus("anmelden")} />}
          <div style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>
            <button type="button" style={verweisStil(F)} onClick={() => setModus(modus === "anmelden" ? "registrieren" : "anmelden")}>
              {modus === "anmelden" ? "Noch kein Konto? Registrieren" : "Schon registriert? Anmelden"}</button>
            <button type="button" style={{ ...verweisStil(F), color: F.dim }} onClick={() => setModus(null)}>Schließen</button>
          </div>
        </div>)}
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
    setLaeuft(true); setFehler(null);
    try {
      const d = await api.verifizieren(token);
      if (d.passwortFehlt && d.fortsetzung) { setFortsetzung(d.fortsetzung); setSchritt("passwort"); }
      else if (d.passwortFehlt) { setFehler("Die Adresse ist bestätigt, das Passwort lässt sich gerade nicht setzen. "
        + "Bitte registriere dich mit derselben Adresse erneut; du bekommst einen neuen Link."); setSchritt("ohne"); }
      else setSchritt("bestaetigt");
    } catch (x) { setFehler(x.message); setSchritt("ohne"); }
    finally { setLaeuft(false); }
  };
  const passwortSetzen = async (e) => {
    if (e) e.preventDefault();
    if (laeuft) return;
    if ([...p1].length < K.PASSWORT_MIN) { setFehler(`Mindestens ${K.PASSWORT_MIN} Zeichen — gern eine Wortfolge mit Leerzeichen.`); return; }
    if (p1 !== p2) { setFehler("Die beiden Eingaben stimmen nicht überein."); return; }
    setLaeuft(true); setFehler(null);
    try { await api.erstesPasswort(fortsetzung, p1); setP1(""); setP2(""); setFortsetzung(null); setSchritt("fertig"); }
    catch (x) { setFehler(x.message); if (x.fehler !== "passwort") setSchritt("ohne"); }
    finally { setLaeuft(false); }
  };

  return (
    <div style={{ background: F.flaeche || F.bg, border: `1px solid ${F.line}`, borderRadius: "var(--v4-r-gross)", padding: 32, maxWidth: 430 }}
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
    catch (x) { setFehler(x.message); if (x.fehler !== "passwort" && x.status !== 429) { setToken(null); setSchritt("ohne"); } }
    finally { setLaeuft(false); }
  };

  return (
    <div style={{ background: F.flaeche || F.bg, border: `1px solid ${F.line}`, borderRadius: "var(--v4-r-gross)", padding: 32, maxWidth: 430 }}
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
