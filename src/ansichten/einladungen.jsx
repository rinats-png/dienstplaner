import { useEffect, useRef, useState } from "react";
import * as SP from "../speicher.js";
import { Btn, Card, CardHead, Inp, Lab, Sel } from "../ui/bausteine.jsx";
import { Scrollbereich } from "../ui/scrollbereich.jsx";
import { C } from "../farben.js";
import { ROLLENBEZEICHNUNG, zweifaktorRolle } from "../lib/rollen.js";
import { vergebbareRollen } from "../../server/lib/rollenvergabe.mjs";
import { EinladungenStapel } from "./einladungen-stapel.jsx";

/* ==========================================================================
   EINLADUNGEN (WP-18)

   Einladungen — für die Organisationsleitung, im Bereich Personal: eine
   Person aus der Personalliste wählen, Einladung ausstellen (mit frischer
   Bestätigung der eigenen Anmeldung, B1), weitergeben — als Code zum
   Abtippen oder als Link. Darunter die Liste der Einladungen des Betriebs
   mit Status; offene lassen sich widerrufen (B2). Die Einladung selbst
   erscheint nur direkt nach dem Ausstellen, in der Liste nie wieder.

   Die Einladung ist ein Inhaberschlüssel: Wer sie hat, bekommt den Code.
   Jede Einlösung steht deshalb in der Liste („eingelöst", „neu").

   EinladungAnnehmen — auf der Anmeldeseite (und unter /einladung): Die
   eingeladene Person gibt die Einladung ein — oder öffnet den Link, dann
   steht sie schon im Feld — und bekommt genau einmal ihren Zugangscode.

   Der Link trägt die Einladung im Fragment (nach „#"): Ein Fragment geht
   nie an den Server und nie in einen Referrer. Gelesen wird es einmal,
   beim Laden, und sofort aus der Adresszeile entfernt (history.replaceState).
   Die Seite /einladung liefert der Server mit Referrer-Policy no-referrer
   und derselben CSP wie die Anwendung (nur eigene Ressourcen). Der Link
   ersetzt keine Prüfung: Eingelöst wird wie beim Abtippen, am Server.

   Die Liste hier ist Bedienkomfort. Wer welche Person einladen darf, welche
   Rolle daraus wird und ob schon ein Code existiert, entscheidet der Server
   (server/lib/einladungen.mjs).
   ========================================================================== */

const personName = (p) => [p.vorname, p.nachname].filter(Boolean).join(" ").trim() || String(p.id);
const bisText = (ms) => new Date(ms).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric",
  hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

/* ----------------------------- Link und Fragment ----------------------------- */

const FRAGMENT = "einladung=";
/** Die Seite, auf die der Link zeigt (server.mjs liefert sie mit Referrer-Policy no-referrer). */
export const EINLOESESEITE = "/einladung";

/** Der Link zu einer Einladung: das Token im Fragment, nie im Pfad oder in der Abfrage. */
export function einladungsLink(herkunft, token) {
  return `${String(herkunft || "").replace(/\/+$/, "")}${EINLOESESEITE}#${FRAGMENT}${encodeURIComponent(String(token || ""))}`;
}

/** Das Token aus einem Fragment („#einladung=…"), sonst null. */
export function tokenAusFragment(hash) {
  const h = String(hash || "").replace(/^#/, "");
  if (!h.startsWith(FRAGMENT)) return null;
  let t;
  try { t = decodeURIComponent(h.slice(FRAGMENT.length)); } catch { return null; }
  return /^[A-Za-z0-9_-]{20,200}$/.test(t) ? t : null;
}

let mitgebracht = null;

/**
 * Liest die Einladung aus der Adresse und entfernt sie sofort daraus (history.replaceState) — auch ohne
 * gültige Form, damit nichts im Verlauf stehen bleibt. Gibt das Token zurück, sonst null.
 * @param {any} win  das Fenster (in Prüfungen ein Ersatz)
 */
export function einladungAusAdresse(win) {
  try {
    const loc = win && win.location;
    if (!loc || !String(loc.hash || "").startsWith(`#${FRAGMENT}`)) return null;
    const t = tokenAusFragment(loc.hash);
    if (win.history && typeof win.history.replaceState === "function")
      win.history.replaceState(null, "", `${loc.pathname || "/"}${loc.search || ""}`);
    if (t) mitgebracht = t;
    return t;
  } catch { return null; }
}

/** Aus der Eingabe das Token: Wer den ganzen Link ins Feld einfügt, meint die Einladung darin. */
export function einladungAusEingabe(eingabe) {
  const t = String(eingabe || "").trim();
  const i = t.indexOf(`#${FRAGMENT}`);
  return (i >= 0 && tokenAusFragment(t.slice(i))) || t;
}

/** Einmal abholen: Danach ist das mitgebrachte Token aus dem Speicher der Seite. */
export function mitgebrachteEinladung() {
  const t = mitgebracht;
  mitgebracht = null;
  return t;
}

/* Beim Laden der Anwendung, vor allem anderen: Das Fragment verschwindet aus der Adresszeile, gleich ob
   jemand angemeldet ist oder nicht. */
if (typeof window !== "undefined") einladungAusAdresse(window);

/* ------------------------------- Leitung ------------------------------------ */

/** Wen kann diese Sitzung grundsätzlich einladen? Nur aktive Personen mit einer Rolle unter der eigenen. */
export function einladbarePersonen(sitz) {
  const m = sitz && sitz.mandant;
  const eigene = sitz && sitz.person && sitz.person.rolle;
  const erlaubt = vergebbareRollen(eigene);
  if (!m || !Array.isArray(m.personen) || !erlaubt.length) return [];
  return m.personen.filter((p) => p && !p.anonym && (p.status === undefined || p.status === "aktiv")
    && erlaubt.includes(p.rolle) && String(p.id) !== String(sitz.person.id));
}

export const STATUS_TEXT = { offen: "offen", eingeloest: "eingelöst", widerrufen: "widerrufen",
  abgelaufen: "abgelaufen", verbraucht: "verbraucht, kein Zugang" };

export const BESTAETIGUNG = {
  zweifaktor: { label: "Code aus der App", typ: "text", hinweis: "Zur Bestätigung den aktuellen Code aus der Authenticator-App eingeben." },
  zugangscode: { label: "Eigener Zugangscode", typ: "password", hinweis: "Zur Bestätigung den eigenen Zugangscode eingeben, mit dem du angemeldet bist." },
  passwort: { label: "Passwort", typ: "password", hinweis: "Zur Bestätigung dein Passwort eingeben." },
};

/** Was nach einem Fehlschlag stehen bleibt: Ein nur einmal gezeigter Code geht nicht verloren, wenn der Server
    abgelehnt hat oder es um eine andere Person ging. Ist der Ausgang für dieselbe Person offen (`fehler.offen`),
    kann er schon ungültig sein und verschwindet. */
export const nachFehlschlag = (gezeigt, wahl, fehler) =>
  (gezeigt && !(fehler && fehler.offen && gezeigt.fuer === wahl) ? gezeigt : null);

/** Die Liste der Einladungen — nur Metadaten. */
export function EinladungsListe({ liste, neu = 0, onWiderrufen, onSperren = null, laeuft }) {
  if (!Array.isArray(liste) || !liste.length) return null;
  return (
    <div style={{ marginTop: 18 }}>
      <Lab>Einladungen dieses Betriebs</Lab>
      {neu > 0 && (
        <div role="status" style={{ marginTop: 6, fontSize: 13, color: C.text }}>
          {neu === 1 ? "Eine Einladung wurde" : `${neu} Einladungen wurden`} seit deinem letzten Blick eingelöst.
          War das nicht die eingeladene Person, bitte den Zugang sperren und neu einladen.</div>)}
      <Scrollbereich label="Einladungen dieses Betriebs, Tabelle">
      <table style={{ width: "100%", marginTop: 8, fontSize: 13, borderCollapse: "collapse" }}>
        <thead><tr style={{ textAlign: "left", color: C.dim }}>
          <th scope="col">Person</th><th scope="col">Rolle</th><th scope="col">Ausgestellt</th><th scope="col">Gültig bis</th><th scope="col">Status</th><th scope="col" aria-label="Aktion" /></tr></thead>
        <tbody>
          {liste.map((e) => (
            <tr key={e.id} data-status={e.status} style={{ borderTop: `1px solid ${C.line}` }}>
              <td>{e.person && e.person.name}</td>
              <td>{ROLLENBEZEICHNUNG[e.rolle] || e.rolle}</td>
              <td>{e.ausgestellt ? bisText(Date.parse(e.ausgestellt)) : ""}</td>
              <td>{bisText(e.bis)}</td>
              <td>{STATUS_TEXT[e.status] || e.status}{e.am && e.status !== "offen" ? ` (${bisText(Date.parse(e.am))})` : ""}
                {e.neu ? " · neu" : ""}{e.ersetzt ? " · durch neuere ersetzt" : ""}
                {e.zweiteLeitung && e.zweiteLeitung.stand === "entfallen" && (
                  <div data-zweite-entfallen="" style={{ fontSize: 12, color: C.dim, maxWidth: "24ch", overflowWrap: "anywhere" }}>
                    Ohne Zustimmung einer weiteren Leitung: {e.zweiteLeitung.grund}</div>)}
                {e.zweiteLeitung && e.zweiteLeitung.stand === "bestaetigt" && (
                  <div data-zweite-bestaetigt="" style={{ fontSize: 12, color: C.dim }}>
                    Mit Zustimmung einer weiteren Leitung</div>)}</td>
              <td>{e.status === "offen" && onWiderrufen && (
                <Btn size="sm" disabled={laeuft} onClick={() => onWiderrufen(e.id)}>Widerrufen</Btn>)}
                {e.status === "eingeloest" && onSperren && (
                  <Btn size="sm" disabled={laeuft} onClick={() => onSperren(e)}>Zugang sperren</Btn>)}</td>
            </tr>))}
        </tbody>
      </table>
      </Scrollbereich>
    </div>);
}

const ZWEIT_LEER = { art: "code", zugangscode: "", email: "", passwort: "", zweifaktor: "" };

/** Vollständig ausgefüllt? Mit Zugangscode oder mit E-Mail-Konto (Adresse und Passwort), immer mit Code aus der App. */
export const zweitVollstaendig = (w) => !!w && !!w.zweifaktor.trim()
  && (w.art === "konto" ? !!(w.email.trim() && w.passwort) : !!w.zugangscode.trim());

/** Was an den Server geht — nur die Angaben der gewählten Art. */
export const zweitRumpf = (w) => (w.art === "konto"
  ? { email: w.email.trim(), passwort: w.passwort, zweifaktor: w.zweifaktor.trim() }
  : { zugangscode: w.zugangscode.trim(), zweifaktor: w.zweifaktor.trim() });

/** Zustimmung einer weiteren Leitung: Sie gibt selbst ihren Zugangscode oder ihre Adresse und ihr Passwort und den
    aktuellen Code aus ihrer App ein. Sichtbar erst, wenn der Server sie verlangt (403 mit `zweiteLeitung`). */
export function ZweiteLeitung({ werte, onAendern, eigenerCodeNoetig = false, fuer = "" }) {
  return (
    <fieldset className="zweite-leitung" data-zweite-leitung="" style={{ display: "grid", gap: 10, minWidth: 0, maxWidth: "100%", boxSizing: "border-box" }}>
      <legend>Zustimmung einer weiteren Leitung</legend>
      <p>{fuer || "Diese Person"} hatte schon einen Zugang mit zweitem Faktor. Mit der Zustimmung entsteht eine neue
        Einladung, die ihn ersetzt. Eine weitere Leitung dieses Betriebs gibt hier selbst ihren Zugangscode oder ihre
        Adresse und ihr Passwort und den aktuellen Code aus ihrer App ein — nur für diese eine Einladung.
        {eigenerCodeNoetig ? " Gib auch deinen eigenen Code neu ein: Jeder Code aus der App gilt nur einmal." : ""}</p>
      <label>Anmeldeweg der weiteren Leitung
        <Sel value={werte.art} data-zweite-art=""
          onChange={(e) => onAendern({ ...werte, art: e.target.value === "konto" ? "konto" : "code" })}>
          <option value="code">Zugangscode</option>
          <option value="konto">E-Mail-Konto</option>
        </Sel></label>
      {werte.art === "konto" ? (<>
        <label>Adresse der weiteren Leitung
          <Inp type="email" value={werte.email} autoComplete="off"
            onChange={(e) => onAendern({ ...werte, email: e.target.value })} /></label>
        <label>Passwort der weiteren Leitung
          <Inp type="password" value={werte.passwort} autoComplete="off"
            onChange={(e) => onAendern({ ...werte, passwort: e.target.value })} /></label>
      </>) : (
        <label>Zugangscode der weiteren Leitung
          <Inp type="password" value={werte.zugangscode} autoComplete="off"
            onChange={(e) => onAendern({ ...werte, zugangscode: e.target.value })} /></label>)}
      <label>Code aus der App der weiteren Leitung
        <Inp type="text" inputMode="numeric" value={werte.zweifaktor} autoComplete="off"
          onChange={(e) => onAendern({ ...werte, zweifaktor: e.target.value })} /></label>
    </fieldset>);
}

/** Zugangsstand einer Person aus der Zugangsliste (Personalakte). null: noch nicht geladen oder nicht lesbar. */
export function ZugangDerPerson({ zugaenge }) {
  if (!Array.isArray(zugaenge)) return null;
  if (!zugaenge.length)
    return <p className="leise" data-zugang-person="keiner" style={{ margin: "0 0 12px" }}>Diese Person hat noch keinen Zugang. Eine Einladung stellt ihn aus.</p>;
  return (
    <ul data-zugang-person="" style={{ margin: "0 0 12px", paddingLeft: 18, fontSize: 13.5, lineHeight: 1.6 }}>
      {zugaenge.map((z, i) => (
        <li key={i} data-stand={z.stand} data-art={z.art}>
          {ZUGANG_ART[z.art] || z.art} · {ZUGANG_STAND[z.stand] || z.stand}
          {z.entzogen ? " · entzogen" : ""}{z.selbstGesperrt ? " · selbst gesperrt" : ""}
          {z.gesperrtAm ? ` (${bisText(Date.parse(z.gesperrtAm))})` : ""}
          {z.art === "einladung" && z.bis ? ` · gültig bis ${bisText(z.bis)}` : ""}
          {z.seit ? ` · seit ${bisText(Date.parse(z.seit))}` : ""}
          {z.ohneWirkung ? " · ohne Wirkung: Person nicht aktiv oder Zugang ruht nach einer Sperre" : ""}</li>))}
    </ul>);
}

/* `personId`: dieselbe Maske für genau eine Person (Personalakte > Zugang): Die Person ist gewählt, die Liste zeigt nur ihre
   Einladungen, dazu steht ihr Zugangsstand aus der Zugangsliste. Wer einladen darf, entscheidet weiter der Server. */
export function Einladungen({ sitz, api = SP, personId = null }) {
  // Andere Person, Rolle oder anderer Betrieb: auch den Stapel und laufende Antworten der alten Maske verwerfen.
  const key = JSON.stringify([sitz?.mandant?.id, sitz?.person?.id, sitz?.person?.rolle, sitz?.rolle, personId]);
  return <Einladungsmaske key={key} sitz={sitz} api={api} personId={personId} />;
}

function Einladungsmaske({ sitz, api, personId }) {
  const einzeln = personId !== null && personId !== undefined && personId !== "";
  const personen = einladbarePersonen(sitz).filter((p) => !einzeln || String(p.id) === String(personId));
  const [wahl, setWahl] = useState(einzeln ? String(personId) : "");
  const [zugaenge, setZugaenge] = useState(null);       // nur einzeln: Zugangsstand dieser Person
  const [laeuft, setLaeuft] = useState(false);
  const laeuftRef = useRef(false);
  const [fehler, setFehler] = useState(null);
  const [ergebnis, setErgebnis] = useState(null);
  const [kopierStand, setKopierStand] = useState("");
  const [frage, setFrage] = useState(null);          // B1: welche Bestätigung der Server verlangt
  const [antwort, setAntwort] = useState("");
  const [liste, setListe] = useState(null);
  const [listeFehler, setListeFehler] = useState(null);
  const [hinweis, setHinweis] = useState(null);
  const [faktorcode, setFaktorcode] = useState(null);   // E-16: einmal gezeigt, nur im Zustand der Maske
  const [zweit, setZweit] = useState(null);             // null: der Server verlangt keine zweite Leitung
  const aktiv = useRef(true);
  const ladeNr = useRef(0);

  const laden = async () => {
    if (!aktiv.current) return;
    const nr = ++ladeNr.current;
    if (api.zugangsliste && einzeln) {
      try {
        const d = await api.zugangsliste();
        if (!aktiv.current || ladeNr.current !== nr) return;
        setZugaenge(d && Array.isArray(d.zugaenge) ? d.zugaenge.filter((z) => z && z.person && String(z.person.id) === String(personId)) : null);
      } catch { if (aktiv.current && ladeNr.current === nr) setZugaenge(null); }
    }
    if (!api.einladungenListe) return;
    try {
      const d = await api.einladungenListe();
      if (!aktiv.current || ladeNr.current !== nr) return;
      setListe(d || null);
      setListeFehler(null);
    } catch (e) {
      if (!aktiv.current || ladeNr.current !== nr) return;
      if (e && (e.status === 401 || e.status === 403 || e.status === 404)) {
        setListe(null); setZugaenge(null); setListeFehler(null); setErgebnis(null); setFaktorcode(null);
      } else setListeFehler(String((e && e.message) || "Die Einladungsliste konnte gerade nicht geladen werden."));
    }
  };
  useEffect(() => {
    aktiv.current = true;
    return () => { aktiv.current = false; };
  }, []);
  const hatPersonen = personen.length > 0;
  useEffect(() => {
    if (hatPersonen) laden();
  }, [hatPersonen]);   // eslint-disable-line react-hooks/exhaustive-deps
  /* Review W14 L-3: Der Faktorcode steht nur, solange die Maske offen ist und dieselbe Person gewählt bleibt. */
  useEffect(() => () => setFaktorcode(null), []);

  if (!personen.length) return null;

  const zweitFehlt = !!zweit && !zweitVollstaendig(zweit);
  const gewaehltePerson = wahl ? personen.find((p) => String(p.id) === String(wahl)) || null : null;
  const faktorcodeErlaubt = !!(gewaehltePerson && zweifaktorRolle(gewaehltePerson.rolle));

  /* Einladung oder (E-16) Code für den zweiten Faktor: derselbe Bestätigungsweg (B1). */
  const ausstellen = async (art = "einladung") => {
    if (!wahl || laeuftRef.current || laeuft) return;
    laeuftRef.current = true;
    setLaeuft(true); setFehler(null);
    try {
      const best = frage && antwort.trim() ? { [frage]: antwort.trim() } : undefined;
      if (art === "faktor") setFaktorcode({ ...await api.faktorcodeAusstellen(wahl, best), fuer: wahl });
      else {
        const zweite = zweit && !zweitFehlt ? zweitRumpf(zweit) : undefined;
        setErgebnis({ ...await api.einladungAusstellen(wahl, best, zweite), fuer: wahl }); setKopierStand(""); setZweit(null); laden();
      }
      setFrage(null); setAntwort("");
    } catch (e) {
      if (e && e.status === 403 && e.bestaetigung && BESTAETIGUNG[e.bestaetigung]) setFrage(e.bestaetigung);
      /* Die Eingaben der zweiten Leitung bleiben nach keinem Versuch stehen. */
      if (art === "einladung" && ((e && e.zweiteLeitung === "erforderlich") || zweit))
        setZweit({ ...ZWEIT_LEER, art: zweit ? zweit.art : "code" });
      setFehler(String((e && e.message) || e));
      (art === "faktor" ? setFaktorcode : setErgebnis)((gezeigt) => nachFehlschlag(gezeigt, wahl, e));
      if (e && e.offen) laden();
    } finally { laeuftRef.current = false; setLaeuft(false); setAntwort(""); }
  };

  const widerrufen = async (id) => {
    if (laeuftRef.current || laeuft) return;
    laeuftRef.current = true;
    setLaeuft(true); setFehler(null);
    try { await api.einladungWiderrufen(id); await laden(); }
    catch (e) { setFehler(String((e && e.message) || e)); await laden(); }
    finally { laeuftRef.current = false; setLaeuft(false); }
  };

  /* Auch für den Fall, dass der Code beim Einlösen nie ankam: sperren, dann neu einladen. */
  const sperren = async (e) => {
    if (laeuftRef.current || laeuft) return;
    if (typeof window !== "undefined" && window.confirm && !window.confirm(`Den Zugang sperren, der mit der Einladung für ${
      (e.person && e.person.name) || "diese Person"} entstanden ist? Der Code gilt danach nie wieder und die Person wird `
      + "abgemeldet. Anschließend kannst du sie neu einladen.")) return;
    laeuftRef.current = true;
    setLaeuft(true); setFehler(null); setHinweis(null);
    try {
      const r = await api.zugangSperren({ einladung: e.id });
      setHinweis(r && r.gesperrt ? "Zugang gesperrt. Du kannst die Person jetzt neu einladen."
        : "Kein Zugang gesperrt — vielleicht war er schon gesperrt.");
      if (einzeln) laden();
    } catch (x) { setFehler(String((x && x.message) || x)); }
    finally { laeuftRef.current = false; setLaeuft(false); }
  };

  const link = ergebnis && typeof window !== "undefined" ? einladungsLink(window.location.origin, ergebnis.einladung) : null;
  const kopiere = async (wert, was) => {
    try { await navigator.clipboard.writeText(wert); setKopierStand(`${was} kopiert.`); }
    catch { setKopierStand(`Kopieren ging nicht. Bitte ${was} markieren oder abschreiben.`); }
  };

  return (<>
    <Card style={{ marginTop: 16 }} data-einladung-person={einzeln ? String(personId) : undefined}>
      <CardHead>{einzeln ? "Zugang dieser Person" : "Zugang einladen"}</CardHead>
      <div style={{ padding: "16px var(--pad-x, 20px) 20px" }}>
      {einzeln && <ZugangDerPerson zugaenge={zugaenge} />}
      <p style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.6, margin: "0 0 12px", maxWidth: "70ch" }}>
        Eine Person aus der Personalliste einladen. Sie löst die Einladung auf der Anmeldeseite ein (oder öffnet den
        Link) und bekommt dabei ihren persönlichen Zugangscode — mit der Rolle, die in der Personalliste steht.
        Die Einladung gilt sieben Tage und genau einmal. Wer sie hat, kann sie einlösen: nur der Person selbst geben.</p>
      <div style={{ display: "flex", gap: 9, flexWrap: "wrap", alignItems: "center" }}>
        {!einzeln && <Sel value={wahl} onChange={(e) => { setWahl(e.target.value); setFaktorcode(null); setZweit(null); }} aria-label="Person für die Einladung" style={{ maxWidth: "100%" }}>
          <option value="">Person wählen …</option>
          {personen.map((p) => (
            <option key={p.id} value={p.id}>{personName(p)} · {ROLLENBEZEICHNUNG[p.rolle] || p.rolle}</option>))}
        </Sel>}
        {frage && (
          <Inp type={BESTAETIGUNG[frage].typ} value={antwort} onChange={(e) => setAntwort(e.target.value)}
            aria-label={BESTAETIGUNG[frage].label} placeholder={BESTAETIGUNG[frage].label} autoComplete="off" />)}
        <Btn kind="primary" size="sm" disabled={!wahl || laeuft || (frage && !antwort.trim()) || zweitFehlt}
          onClick={() => ausstellen()}>
          {laeuft ? "Wird ausgestellt …" : "Einladung ausstellen"}</Btn>
        <Btn size="sm" disabled={!wahl || laeuft || !faktorcodeErlaubt || (frage && !antwort.trim())} onClick={() => ausstellen("faktor")}
          data-faktorcode-ausstellen="">Code für den zweiten Faktor ausstellen</Btn>
      </div>
      <div style={{ marginTop: 8, fontSize: 12.5, color: C.dim, maxWidth: "70ch" }}>
        Der Code für den zweiten Faktor ist für Personen mit erweitertem Zugang (Leitung, Planung, Schichtverantwortung), die
        schon ein Konto in diesem Betrieb haben: Damit richten sie die Authenticator-App am Konto ein. Für Beschäftigte und
        Betriebsrat ist kein zweiter Faktor vorgesehen. Deinen eigenen Code stellt der Betreiber aus.</div>
      {frage && <div style={{ marginTop: 8, fontSize: 12.5, color: C.dim }}>{BESTAETIGUNG[frage].hinweis}</div>}
      {zweit && <ZweiteLeitung werte={zweit} onAendern={setZweit} eigenerCodeNoetig={frage === "zweifaktor"}
        fuer={personen.filter((p) => String(p.id) === String(wahl)).map(personName)[0]} />}
      {fehler && <div role="alert" style={{ marginTop: 10, fontSize: 13, color: C.danger }}>{fehler}</div>}
      {ergebnis && (
        <EinladungsErgebnis ergebnis={ergebnis} link={link} kopierStand={kopierStand} onKopiere={kopiere} />)}
      {faktorcode && <FaktorcodeErgebnis ergebnis={faktorcode} onVerbergen={() => setFaktorcode(null)} />}
      {hinweis && <p role="status" className="leise">{hinweis}</p>}
      {listeFehler && <div role="alert">{listeFehler}</div>}
      {liste && <EinladungsListe liste={einzeln ? (liste.einladungen || []).filter((e) => e && e.person && String(e.person.id) === String(personId)) : liste.einladungen}
        neu={einzeln ? 0 : liste.neuEingeloest} onWiderrufen={widerrufen}
        onSperren={api.zugangSperren ? sperren : null} laeuft={laeuft} />}
      </div>
    </Card>
    {!einzeln && <EinladungenStapel api={api} />}
  </>);
}

/* --------------------------------------------------------------------------
   ZUGANGSLISTE (Entscheidung 12.12.2026 19:00 Nr. 6) — eigene Liste für die Leitung: alle Zugänge dieses Betriebs
   (Zugangscode, E-Mail-Konto, offene Einladung) mit Stand, Rolle und Person, dazu der Vermerk „ohne zweite
   Zustimmung" mit Grund. Nur Anzeige; was darin steht und wer sie sieht, entscheidet der Server
   (server/lib/einladungen.mjs, zugangsliste). Codes, Adressen oder Prüfwerte liefert er nie.
   -------------------------------------------------------------------------- */

export const ZUGANG_ART = { code: "Zugangscode", konto: "E-Mail-Konto", einladung: "Einladung" };
export const ZUGANG_STAND = { aktiv: "aktiv", gesperrt: "gesperrt", ausstehend: "ausstehend" };

/** Variante A (Nachtrag 12.12.2026): Stand der Identitätsklärung einer Leitungsperson, wie der Server ihn liefert. */
export function identitaetText(i) {
  if (!i) return "";
  if (i.stand === "geklaert") return `Identität vom Betreiber bestätigt${i.am ? ` (${bisText(Date.parse(i.am))})` : ""}`;
  return `Identität offen: ${i.grund || "noch nicht vom Betreiber bestätigt."}`;
}

/** Offene Klärungen der Leitungspersonen — was fehlt, damit eine zweite Zustimmung zählt. */
export function OffeneKlaerungen({ klaerungen }) {
  const offen = Array.isArray(klaerungen) ? klaerungen.filter((k) => k && k.stand !== "geklaert") : [];
  if (!Array.isArray(klaerungen)) return null;
  if (!offen.length)
    return <p className="leise" data-klaerungen-offen="0">Die Identität aller Leitungspersonen mit Zugang ist vom Betreiber bestätigt.</p>;
  return (
    <div role="note" data-klaerungen-offen={offen.length} style={{ marginTop: 10, fontSize: 13, maxWidth: "70ch" }}>
      <p className="leise">Offene Identitätsklärung: Eine Zustimmung einer weiteren Leitung (neuer Zugang für eine Person
        mit früherem zweitem Faktor) zählt nur zwischen Leitungspersonen, deren Identität der Betreiber bestätigt hat.
        Personalnummern klären das nicht. Bitte den Betreiber um die Klärung — am besten jetzt, nicht erst im Eilfall.</p>
      <ul>
        {offen.map((k, i) => <li key={(k.person && k.person.id) || i}>{k.person ? k.person.name : "Unbekannt"}: {k.grund}</li>)}
      </ul>
    </div>);
}

/** Die Zeilen der Zugangsliste — reine Anzeige der Serverantwort. */
export function ZugangslisteTabelle({ zugaenge }) {
  if (!Array.isArray(zugaenge) || !zugaenge.length)
    return <p className="leise" data-zugangsliste-leer="">In diesem Betrieb gibt es noch keine Zugänge.</p>;
  return (
    <table data-zugangsliste="" className="raster-stapel" style={{ width: "100%", marginTop: 8, fontSize: 13, borderCollapse: "collapse" }}>
      <thead><tr style={{ textAlign: "left", color: C.dim }}>
        <th scope="col">Person</th><th scope="col">Rolle</th><th scope="col">Art</th><th scope="col">Stand</th><th scope="col">Seit</th></tr></thead>
      <tbody>
        {zugaenge.map((z, i) => (
          <tr key={i} data-stand={z.stand} data-art={z.art} style={{ borderTop: `1px solid ${C.line}` }}>
            <td data-label="Person">{z.person ? z.person.name : "ohne Person"}</td>
            <td data-label="Rolle">{ROLLENBEZEICHNUNG[z.rolle] || z.rolle}</td>
            <td data-label="Art">{ZUGANG_ART[z.art] || z.art}</td>
            <td data-label="Stand">{ZUGANG_STAND[z.stand] || z.stand}
              {z.entzogen ? " · entzogen" : ""}{z.selbstGesperrt ? " · selbst gesperrt" : ""}
              {z.gesperrtAm ? ` (${bisText(Date.parse(z.gesperrtAm))})` : ""}
              {z.ohneWirkung ? " · ohne Wirkung: Person nicht aktiv oder Zugang ruht nach einer Sperre" : ""}
              {z.art === "einladung" && z.bis ? ` · gültig bis ${bisText(z.bis)}` : ""}
              {z.ohneZweiteZustimmung && (
                <div data-ohne-zweite-zustimmung="" style={{ fontSize: 12, color: C.dim, maxWidth: "28ch", overflowWrap: "anywhere" }}>
                  Ohne zweite Zustimmung: {z.ohneZweiteZustimmung.grund}</div>)}
              {z.identitaet && (
                <div data-identitaet={z.identitaet.stand} style={{ fontSize: 12, color: C.dim, maxWidth: "28ch", overflowWrap: "anywhere" }}>
                  {identitaetText(z.identitaet)}</div>)}</td>
            <td data-label="Seit">{z.seit ? bisText(Date.parse(z.seit)) : ""}</td>
          </tr>))}
      </tbody>
    </table>);
}

export function Zugangsliste({ api = SP }) {
  const [daten, setDaten] = useState(null);
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const aktiv = useRef(true);
  const laeuftRef = useRef(false);
  const laden = async () => {
    if (!api.zugangsliste || laeuftRef.current || laeuft) return;
    laeuftRef.current = true;
    setLaeuft(true);
    setFehler(null);
    try {
      const d = await api.zugangsliste();
      if (aktiv.current) setDaten(d || null);
    } catch (e) {
      if (aktiv.current) setFehler(String((e && e.message) || e));
    } finally {
      laeuftRef.current = false;
      if (aktiv.current) setLaeuft(false);
    }
  };
  useEffect(() => {
    aktiv.current = true;
    laden();
    return () => { aktiv.current = false; };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Card style={{ marginTop: 16 }}>
      <CardHead>Zugänge dieses Betriebs</CardHead>
      <div style={{ padding: "16px var(--pad-x, 20px) 22px" }} aria-busy={laeuft ? "true" : undefined}>
      <p style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.6, margin: "0 0 8px", maxWidth: "70ch" }}>
        Alle Zugänge zu diesem Betrieb: aktive, gesperrte und ausstehende — mit Rolle und Person. Codes, Adressen und
        Anmeldedaten stehen hier nie.</p>
      <Btn size="sm" disabled={laeuft} onClick={laden} data-zugangsliste-laden="">{laeuft ? "Wird geladen …" : "Aktualisieren"}</Btn>
      {laeuft && !daten && <p role="status" className="leise">Zugangsliste wird geladen …</p>}
      {fehler && <div role="alert" style={{ marginTop: 10, fontSize: 13, color: C.danger }}>{fehler}</div>}
      {daten && <OffeneKlaerungen klaerungen={daten.klaerungen} />}
      {daten && <Scrollbereich label="Zugänge dieses Betriebs, Tabelle"><ZugangslisteTabelle zugaenge={daten.zugaenge} /></Scrollbereich>}
      {daten && daten.gekuerzt && <p className="leise">Die Liste ist gekürzt.</p>}
      </div>
    </Card>);
}

/** Einmalig angezeigte Einladung: nur der kurze Kopf liegt in `role="status"`, nie Token oder Link. */
export function EinladungsErgebnis({ ergebnis, link = null, kopierStand = "", onKopiere = () => {} }) {
  return (
    <div style={{ marginTop: 14 }}>
      <div role="status">
        <Lab>Einladung für {ergebnis.person && ergebnis.person.name} · {ROLLENBEZEICHNUNG[ergebnis.rolle] || ergebnis.rolle}</Lab>
      </div>
      <code data-einladung style={{ display: "block", marginTop: 6, padding: "10px 12px", borderRadius: "var(--v4-r-mittel)",
        border: `1px solid ${C.line}`, wordBreak: "break-all", fontSize: 13.5, WebkitUserSelect: "all", userSelect: "all" }}>
        {ergebnis.einladung}</code>
      {link && (<>
        <Lab style={{ marginTop: 10 }}>Oder als Link</Lab>
        <code data-link style={{ display: "block", marginTop: 6, padding: "10px 12px", borderRadius: "var(--v4-r-mittel)",
          border: `1px solid ${C.line}`, wordBreak: "break-all", fontSize: 13, WebkitUserSelect: "all", userSelect: "all" }}>{link}</code>
      </>)}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 8 }}>
        <Btn size="sm" kind="quiet" onClick={() => onKopiere(ergebnis.einladung, "Einladung")}>Einladung kopieren</Btn>
        {link && <Btn size="sm" kind="quiet" onClick={() => onKopiere(link, "Link")}>Link kopieren</Btn>}
        {kopierStand && <span role="status" style={{ fontSize: 12.5, color: C.dim }}>{kopierStand}</span>}
      </div>
      <div style={{ marginTop: 6, fontSize: 12.5, color: C.dim }}>
        Gültig bis {bisText(ergebnis.bis)}. Nur an diese Person weitergeben — sie erscheint hier nur jetzt.
        Eine neue Einladung für dieselbe Person macht diese ungültig.</div>
      {ergebnis.ohneZweiteLeitung && (
        <div data-ohne-zweite-leitung="" style={{ marginTop: 6, fontSize: 12.5, color: C.dim }}>
          Diese Person hatte schon einen Zugang mit zweitem Faktor. Ausgestellt ohne Zustimmung einer weiteren Leitung:
          {" "}{ergebnis.ohneZweiteLeitungGrund || "Keine weitere Leitung, die zustimmen könnte."} Das steht an der
          Einladung in der Liste und im Protokoll.</div>)}
    </div>);
}

/** E-16: der ausgestellte Ersteinrichtungscode — genau jetzt, danach nie wieder. Ohne eigene Form (kein Radius). */
export function FaktorcodeErgebnis({ ergebnis, onVerbergen }) {
  return (
    <div data-faktorcode="" style={{ marginTop: 14 }}>
      <div role="status">
        <Lab>Code für den zweiten Faktor · {ergebnis.person && ergebnis.person.name} · {ROLLENBEZEICHNUNG[ergebnis.rolle] || ergebnis.rolle}</Lab>
      </div>
      <div style={{ marginTop: 6, fontSize: 16, fontWeight: 600, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
        WebkitUserSelect: "all", userSelect: "all", wordBreak: "break-all" }}>{ergebnis.code}</div>
      <div style={{ marginTop: 6, fontSize: 12.5, color: C.dim }}>
        Gültig bis {bisText(ergebnis.bis)}, nur zusammen mit Adresse und Passwort des Kontos. Nur an diese Person
        weitergeben — der Code erscheint hier nur jetzt. Ein neuer Code macht diesen ungültig; die Person bekommt eine
        Nachricht an ihre bestätigte Adresse.</div>
      {onVerbergen && <Btn size="sm" onClick={onVerbergen} data-faktorcode-verbergen="" style={{ marginTop: 8 }}>Code verbergen</Btn>}
    </div>);
}

/* ------------------------------ Anmeldeseite --------------------------------- */

/** Auf der Anmeldeseite: ein Verweis, der das Einlösen aufklappt. Eigener Zustand, damit die Anmeldeseite keinen braucht.
    Kam die Seite über einen Einladungslink, ist das Feld schon offen und gefüllt. */
export function EinladungEinstieg({ api = SP, F = C, onAnmelden = null }) {
  const [vorgabe] = useState(() => mitgebrachteEinladung());
  const [offen, setOffen] = useState(!!vorgabe);
  /* Schließen verwirft die Ansicht samt Code: während des Einlösens gar nicht, danach erst nach Rückfrage. */
  const lage = useRef(null);
  const umschalten = () => {
    if (offen && !darfSchliessen(lage.current, typeof window !== "undefined" ? window : null)) return;
    lage.current = null;
    setOffen((o) => !o);
  };
  return (
    <div style={{ marginTop: 18, maxWidth: 430 }}>
      <button type="button" onClick={umschalten} aria-expanded={offen}
        style={{ border: "none", background: "transparent", color: F.accent, fontFamily: "inherit",
          fontSize: 13.5, fontWeight: 600, cursor: "pointer", padding: "2px 0", minHeight: 24,
          display: "inline-flex", alignItems: "center" }}>
        {offen ? "Einladung schließen" : "Ich habe eine Einladung"}</button>
      {offen && <EinladungAnnehmen api={api} F={F} vorgabe={vorgabe || ""} onLage={(l) => { lage.current = l; }}
        onAnmelden={onAnmelden} />}
    </div>);
}

/** Darf der aufgeklappte Bereich zu? `lage`: null | "laeuft" | "code". */
export function darfSchliessen(lage, win) {
  if (lage === "laeuft") return false;
  if (lage !== "code" || !win || typeof win.confirm !== "function") return true;
  return win.confirm("Hast du den Zugangscode notiert? Er wird nicht noch einmal angezeigt.");
}

/* Eine Einladung gilt genau einmal: Ging die Antwort mit dem Code verloren, hilft nur eine neue von der Leitung.
   Der Rat zum Sperren steht nur dort, wo die Einladung verbraucht sein kann (keine Antwort, Serverfehler, 410) —
   nicht bei einer unvollständigen Eingabe oder einer Bremse, bei der nichts eingelöst wurde. */
export const VERLORENE_ANTWORT = " Brach beim Einlösen die Verbindung ab, bitte die Leitung, den Zugang zu sperren und dich neu einzuladen.";

/** Kann die Einladung trotz Fehlermeldung schon verbraucht sein? Ohne bekannten Status: ja (vorsichtig). */
export function vielleichtVerbraucht(fehler) {
  const s = fehler && fehler.status;
  return typeof s !== "number" || s === 0 || s === 410 || s >= 500;
}

/** Einladungslink auf einem schon angemeldeten Gerät: eingelöst wird nur auf der Anmeldeseite — sagen statt schweigen. */
export function EinladungWaehrendAnmeldung({ F = C }) {
  const [offen, setOffen] = useState(true);
  const rahmenRef = useRef(null);
  useEffect(() => {
    if (!offen) return undefined;
    const knopf = rahmenRef.current && rahmenRef.current.querySelector("button");
    if (knopf && typeof knopf.focus === "function") knopf.focus();
    const taste = (e) => { if (e.key === "Escape") setOffen(false); };
    window.addEventListener("keydown", taste);
    return () => window.removeEventListener("keydown", taste);
  }, [offen]);
  if (!offen) return null;
  return (
    <div className="sheet-back" onClick={(ev) => { if (ev.target === ev.currentTarget) setOffen(false); }}
      style={{ position: "fixed", inset: 0, zIndex: 2000, display: "flex", justifyContent: "center", padding: 24, overflowY: "auto" }}>
      <Card style={{ width: "100%", maxWidth: 480, margin: "auto", padding: "18px 20px", borderLeft: `3px solid var(--v4-warn, ${F.warn})` }}>
        <div ref={rahmenRef} role="status" data-einladung-angemeldet="" style={{ color: `var(--v4-text, ${F.text})`, fontSize: 13.5, lineHeight: 1.55 }}>
          <div style={{ marginBottom: 12 }}>Du hast einen Einladungslink geöffnet, auf diesem Gerät ist aber schon jemand
            angemeldet. Zum Einlösen zuerst abmelden und den Link danach noch einmal öffnen.</div>
          <Btn size="sm" onClick={() => setOffen(false)}>Verstanden</Btn>
        </div>
      </Card>
    </div>);
}

/** Nach dem Einlösen: den Code kopieren oder gleich in das Feld der Anmeldung übernehmen. Meldet nie den Inhalt. */
export function CodeAktionen({ code, F = C, onAnmelden = null }) {
  const [stand, setStand] = useState("");
  const kopiere = async () => {
    try { await navigator.clipboard.writeText(code); setStand("Code kopiert."); }
    catch { setStand("Kopieren ging nicht. Bitte den Code markieren oder abschreiben."); }
  };
  return (
    <div style={{ marginTop: 10 }}>
      <div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
        <button type="button" className="v4-knopf v4-knopf-sekundaer" onClick={kopiere}
          style={{ padding: "0 16px", fontSize: 13.5, fontWeight: 600 }}>Code kopieren</button>
        {onAnmelden && <button type="button" className="v4-knopf v4-knopf-primaer" onClick={() => onAnmelden(code)}
          style={{ padding: "0 16px", fontSize: 13.5, fontWeight: 600, borderStyle: "solid", borderWidth: 1 }}>Zur Anmeldung</button>}
      </div>
      <div role="status" style={{ marginTop: stand ? 6 : 0, fontSize: 12.5, color: F.dim }}>{stand}</div>
    </div>);
}

/** Einmalig angezeigter Zugangscode nach dem Einlösen: nur der kurze Kopfsatz liegt in `role="status"`. */
export function ZugangscodeErgebnis({ ergebnis, F = C, onAnmelden = null }) {
  return (
    <div style={{ marginTop: 14, fontSize: 13.5, color: F.text, lineHeight: 1.6 }}>
      <div role="status" style={{ fontWeight: 600 }}>Dein persönlicher Zugangscode
        ({ROLLENBEZEICHNUNG[ergebnis.rolle] || ergebnis.rolle}, {ergebnis.name})</div>
      <code data-zugangscode style={{ display: "block", margin: "8px 0", padding: "12px 14px", borderRadius: "var(--v4-r-mittel)",
        border: `1px solid ${F.line}`, fontSize: 18, letterSpacing: ".08em", WebkitUserSelect: "all", userSelect: "all" }}>
        {ergebnis.zugangscode}</code>
      <div style={{ color: F.dim }}>Er wird nur dieses eine Mal angezeigt. Bitte jetzt notieren und damit
        oben anmelden. Gib ihn an niemanden weiter — er gehört nur dir.</div>
      <CodeAktionen code={ergebnis.zugangscode} F={F} onAnmelden={onAnmelden} />
    </div>);
}

export function EinladungAnnehmen({ api = SP, F = C, vorgabe = "", onLage = (_lage) => {}, onAnmelden = null }) {
  const [einladung, setEinladung] = useState(vorgabe);
  const [laeuft, setLaeuft] = useState(false);
  const laeuftRef = useRef(false);
  const [fehler, setFehler] = useState(null);
  const [ergebnis, setErgebnis] = useState(null);

  const annehmen = async () => {
    const e = einladungAusEingabe(einladung);
    if (!e || laeuftRef.current || laeuft) return;
    laeuftRef.current = true;
    setLaeuft(true); setFehler(null); onLage("laeuft");
    try { setErgebnis(await api.einladungAnnehmen(e)); setEinladung(""); onLage("code"); }
    catch (x) { setFehler(String((x && x.message) || x) + (x && x.erklaert503 !== true && vielleichtVerbraucht(x) ? VERLORENE_ANTWORT : "")); onLage(null); }
    finally { laeuftRef.current = false; setLaeuft(false); }
  };

  if (ergebnis) return <ZugangscodeErgebnis ergebnis={ergebnis} F={F} onAnmelden={onAnmelden} />;

  return (
    <div style={{ marginTop: 14 }}>
      <label htmlFor="einladung" style={{ display: "block", fontSize: 12.5, fontWeight: 600,
        color: F.dim, marginBottom: 7 }}>Einladung</label>
      <input id="einladung" value={einladung} onChange={(e) => { setFehler(null); setEinladung(e.target.value); }}
        onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229 && annehmen()} autoComplete="off" spellCheck={false}
        placeholder="Einladung einfügen" aria-invalid={!!fehler} aria-describedby={fehler ? "einladung-fehler" : undefined}
        style={{ width: "100%", padding: "11px 13px", fontSize: 14, borderRadius: "var(--v4-r-mittel)", boxSizing: "border-box",
          border: `1px solid ${fehler ? F.danger : F.line}`, fontFamily: "inherit", background: F.bg, color: F.text }} />
      {fehler && <div id="einladung-fehler" role="alert" style={{ marginTop: 8, fontSize: 13, color: F.danger, lineHeight: 1.45 }}>{fehler}</div>}
      <button type="button" onClick={annehmen} disabled={!einladung.trim() || laeuft}
        aria-busy={laeuft ? "true" : undefined}
        style={{ marginTop: 10, padding: "10px 16px", fontSize: 14, fontWeight: 600, borderRadius: "var(--v4-r-pille)",
          border: einladung.trim() && !laeuft ? "1px solid transparent" : `1px solid var(--v4-line, ${F.line})`,
          fontFamily: "inherit", cursor: einladung.trim() && !laeuft ? "pointer" : "not-allowed",
          background: einladung.trim() && !laeuft ? `var(--v4-accent, ${F.accent})` : `var(--v4-flaeche-still, ${F.flaecheStill || F.bg})`,
          color: einladung.trim() && !laeuft ? `var(--v4-auf-akzent, ${F.aufAkzent})` : `var(--v4-dim, ${F.dim})` }}>
        {laeuft ? "Wird geprüft …" : "Einladung einlösen"}</button>
    </div>);
}
