/* ==========================================================================
   ZWEI-FAKTOR — Ansicht in der Betreiberkonsole (WP-32, WP-32b)

   Zwei Arten von Betreiberzugang, je ein Abschnitt:

     Betreibercode         der Zugangscode, mit dem man sich an der Konsole
                           anmeldet. Eingerichtet und abgeschaltet über
                           /api/anmelden (server/lib/betreiber-zweifaktor.mjs);
                           danach verlangt die Anmeldemaske den Code aus der
                           App (ZweifaktorFeld, unten, in main.jsx eingehängt).
     Verwalterschlüssel    der Schlüssel für /einrichten (Skripte).

   Die Prüfung steht im Server; hier wird nur gefragt und angezeigt. Code und
   Schlüssel bleiben im Zustand dieser Ansicht, nicht im Speicher des
   Browsers. Geheimnis und Wiederherstellungscodes zeigt der Server genau
   einmal; diese Ansicht zeigt sie, bis sie verlassen wird.

   Eigenes Modul, damit App.jsx und main.jsx nur Einhängepunkte tragen. Die
   Bausteine der Konsole (H1, Card, Btn …) kommen als `ui` herein.
   ========================================================================== */

import { useState, createContext, useContext } from "react";
import { VerlustWeg } from "./verlustweg.jsx";
import { CODEFELD, AUSWEISFELD } from "./lib/eingabefelder.js";
import { C } from "./farben.js";
import { FaktorEinfuehrung, FaktorSchrittleiste, FaktorSchluessel, FaktorCodeHilfe, FaktorCodesVerwahren, FaktorNachEinrichtung }
  from "./komponenten/faktor-assistent.jsx";

async function antwortLesen(r) {
  let d = {};
  try { d = await r.json(); } catch { /* leer */ }
  return { status: r.status, ...d };
}

/** Die Meldung zu einer Absage — bei 429 mit der Wartezeit aus `text` statt nur „zu viele Anfragen“, nie rohe Statuscodes. */
export const absageText = (a) => {
  if (!a || typeof a !== "object") return "Der Vorgang konnte nicht abgeschlossen werden. Bitte versuche es erneut.";
  if (a.status === 429 && a.text) return `Zu viele Versuche. ${a.text}`;
  const kandidat = typeof a.fehler === "string" && a.fehler.trim() && !/^[A-Z0-9_-]{3,}$/.test(a.fehler.trim())
    ? a.fehler.trim()
    : (typeof a.text === "string" && a.text.trim() ? a.text.trim() : "");
  return kandidat || "Der Vorgang konnte nicht abgeschlossen werden. Bitte versuche es erneut.";
};

/** Verwalterschlüssel: /einrichten/zweifaktor. */
async function verwalterRufen(aktion, schluessel, code) {
  const kopf = { authorization: `Bearer ${schluessel}` };
  if (aktion === "stand") {
    if (code) kopf["x-centric-zweifaktor"] = code;
    return antwortLesen(await fetch("/einrichten/zweifaktor", { headers: kopf }));
  }
  kopf["content-type"] = "application/json";
  const methode = aktion === "abschalten" ? "DELETE" : "POST";
  return antwortLesen(await fetch("/einrichten/zweifaktor", { method: methode, headers: kopf,
    body: JSON.stringify({ ...(methode === "POST" ? { aktion } : {}), ...(code ? { zweifaktor: code } : {}) }) }));
}

/** Betreibercode: /api/anmelden mit zweifaktorAktion — es entsteht dabei keine Sitzung. */
async function betreiberRufen(aktion, zugangscode, code) {
  return antwortLesen(await fetch("/api/anmelden", { method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ zugangscode: zugangscode.trim().toUpperCase(), zweifaktorAktion: aktion,
      ...(code ? { zweifaktor: code } : {}) }) }));
}

const FAKTOR_FEHLT_TEXT = "Für diesen Zugang ist ein zweiter Faktor Pflicht und noch nicht eingerichtet. "
  + "Unten einrichten: Code eingeben, „Stand abfragen“, „Einrichten“, das Geheimnis in die Authenticator-App übernehmen und mit dem "
  + "ersten Code bestätigen. Danach hier mit dem nächsten Code aus der App anmelden.";

/** Nach bestätigter Einrichtung stimmt „noch nicht eingerichtet“ nicht mehr — dieser Text verschwindet, jeder andere bleibt. */
export const fehlerNachEinrichtung = (text) => (text === FAKTOR_FEHLT_TEXT ? null : text);

/**
 * Was die Anmeldemaske nach einer Absage mit zweitem Faktor zeigt (W3, 2026-12-03). `zweifaktor: "einrichten"` heißt: Pflicht, aber
 * noch nicht eingerichtet — dann gibt es keinen Code aus der App; die Einrichtung wird aufgeklappt und der Text erklärt die Schritte
 * (der Servertext nennt Parameter der Schnittstelle). Jede andere Angabe (erforderlich, falsch, wiederholt …): Codefeld wie bisher.
 * @param {any} fehler  der Fehler aus SP.anmelden (message, zweifaktor)
 * @returns {{ codeFeld: boolean, einrichtungOffen: boolean, text: string }}
 */
export function anmeldeFaktorLage(fehler) {
  const text = fehler && typeof fehler.message === "string" ? fehler.message : "";
  if (!fehler || !fehler.zweifaktor) return { codeFeld: false, einrichtungOffen: false, text };
  if (fehler.zweifaktor === "einrichten")
    return { codeFeld: false, einrichtungOffen: true, text: FAKTOR_FEHLT_TEXT };
  return { codeFeld: true, einrichtungOffen: false, text };
}

/** Stand nach „Mit Code bestätigen“: aktiv, und die eben ausgegebenen Wiederherstellungscodes zählen (vorher stand „0 übrig“). */
export function standNachBestaetigung(stand, antwort) {
  const codes = antwort && Array.isArray(antwort.wiederherstellung) ? antwort.wiederherstellung.length : 0;
  return { ...(stand || {}), aktiv: true, ausstehend: false, wiederherstellungUebrig: codes };
}

/* Geführte Einrichtung (Nr. 47): `art` bestimmt die Sätze zur künftigen Anmeldung, zum Gerätewechsel und zum Verlust
   (betreiber | verwalter | zugang); `F` sind die Farben der Bausteine (Konsole: die Palette der Anwendung). */
function Abschnitt({ ui, titel, feld, feldHinweis, rufen, pflichtText, erneuern = false, art = "zugang", F = C, onEingerichtet = null }) {
  const [ausweis, setAusweis] = useState("");
  const [code, setCode] = useState("");
  const [stand, setStand] = useState(null);
  const [einrichtung, setEinrichtung] = useState(null);
  const [wiederherstellung, setWiederherstellung] = useState(null);
  const [meldung, setMeldung] = useState("");
  const [fehler, setFehler] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const [abgelegt, setAbgelegt] = useState(false);
  const [fertig, setFertig] = useState(false);   // Einrichtung abgeschlossen, Wiederherstellungscodes abgelegt
  const [neu, setNeu] = useState(false);          // die Codes stammen aus einer Ersteinrichtung (nicht aus „Neue Wiederherstellungscodes“)

  const schritt = (aktion, nachher) => async () => {
    setLaeuft(true); setMeldung(""); setFehler(false);
    try {
      const a = await rufen(aktion, ausweis, code.trim() || undefined);
      if (a.status === 200) nachher(a); else { setFehler(true); setMeldung(absageText(a)); }
    } catch { setFehler(true); setMeldung("Keine Verbindung zum Server."); }
    finally { setLaeuft(false); setCode(""); }
  };
  const pruefen = schritt("stand", setStand);
  const beginnen = schritt("beginnen", (a) => { setEinrichtung({ geheimnis: a.geheimnis, otpauth: a.otpauth }); setWiederherstellung(null); setFertig(false); });
  const bestaetigen = schritt("bestaetigen", (a) => {
    setEinrichtung(null); setWiederherstellung(a.wiederherstellung || []); setAbgelegt(false); setNeu(true);
    setStand((s) => standNachBestaetigung(s, a));
    if (onEingerichtet) onEingerichtet();
  });
  const neueCodes = schritt("wiederherstellung-neu", (a) => {
    if (!Array.isArray(a.wiederherstellung) || a.wiederherstellung.length === 0) {
      setFehler(true);
      setMeldung("Der Server hat keine neuen Wiederherstellungscodes geliefert. Bitte Stand erneut abfragen.");
      return;
    }
    setWiederherstellung(a.wiederherstellung); setAbgelegt(false); setNeu(false);
    setStand((s) => standNachBestaetigung(s, a));
    setMeldung("Neue Wiederherstellungscodes erzeugt; die alten gelten nicht mehr. Bitte lege sie jetzt sicher ab.");
  });
  const codesWeiter = () => {
    setWiederherstellung(null); setAbgelegt(false);
    if (neu) setFertig(true);
    else { setFehler(false); setMeldung("Neue Wiederherstellungscodes bestätigt; die alten gelten nicht mehr."); }
  };
  /* Welcher Schritt der geführten Einrichtung gerade gilt (keiner, solange nichts begonnen ist oder nur neue Codes erzeugt werden). */
  const mitCodes = !!(wiederherstellung && wiederherstellung.length > 0);
  const schrittNr = einrichtung ? "app" : neu && mitCodes ? "codes" : fertig && !wiederherstellung ? "fertig"
    : stand && !stand.aktiv && !wiederherstellung ? "vorbereiten" : null;
  const abschalten = schritt("abschalten", () => {
    setStand((s) => ({ ...(s || {}), aktiv: false })); setWiederherstellung(null); setMeldung("Zweiter Faktor abgeschaltet.");
  });

  return (
    <ui.Card>
      <ui.CardHead>{titel}</ui.CardHead>
      <div style={{ padding: "20px var(--pad-x, 20px)", display: "grid", gap: 13, maxWidth: 560, minWidth: 0 }}>
        {!(stand && stand.aktiv) && !einrichtung && !wiederherstellung && <FaktorEinfuehrung F={F} offen={!!stand} art={art} />}
        {schrittNr && <FaktorSchrittleiste F={F} schritt={schrittNr} />}
        <ui.Field label={feld} hint={feldHinweis}>
          <ui.Inp {...AUSWEISFELD} value={ausweis} onChange={(e) => setAusweis(e.target.value)} /></ui.Field>
        <ui.Field label="Code aus der App" hint="Sechs Ziffern — oder ein Wiederherstellungscode. Jeder Code gilt einmal.">
          <ui.Inp {...CODEFELD} value={code} onChange={(e) => setCode(e.target.value)} /></ui.Field>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }} aria-busy={laeuft ? "true" : undefined}>
          <ui.Btn onClick={pruefen} disabled={laeuft || !ausweis}>Stand abfragen</ui.Btn>
          {stand && !stand.aktiv && !einrichtung &&
            <ui.Btn kind="primary" onClick={beginnen} disabled={laeuft || !ausweis}>Einrichten</ui.Btn>}
          {einrichtung &&
            <ui.Btn kind="primary" onClick={bestaetigen} disabled={laeuft || !code}>Mit Code bestätigen</ui.Btn>}
          {stand && stand.aktiv && erneuern &&
            <ui.Btn onClick={neueCodes} disabled={laeuft || !ausweis || !code}>Neue Wiederherstellungscodes</ui.Btn>}
          {stand && stand.aktiv &&
            <ui.Btn onClick={abschalten} disabled={laeuft || !code}>Abschalten</ui.Btn>}
        </div>
        {meldung && <div role={fehler ? "alert" : "status"} aria-live={fehler ? undefined : "polite"}
          style={{ fontSize: 13.5, lineHeight: 1.5, fontWeight: 600,
            color: fehler ? `var(--v4-danger, ${F.danger || F.text})` : `var(--v4-ok, ${F.ok || F.text})` }}>
          {fehler ? "Fehler: " : ""}{meldung}
        </div>}
        {stand && <div>
          Stand: {stand.aktiv ? "eingerichtet" : stand.ausstehend ? "begonnen, nicht bestätigt" : "nicht eingerichtet"}
          {stand.aktiv && typeof stand.wiederherstellungUebrig === "number" && ` · ${stand.wiederherstellungUebrig} Wiederherstellungscodes übrig`}
          {stand.pflicht && pflichtText}
        </div>}
        {stand && stand.aktiv && erneuern && <div style={{ fontSize: 13, lineHeight: 1.5 }}>
          {art === "betreiber"
            ? "Gerätewechsel oder Verlust des Authenticators: Fehlt nur das Smartphone, kannst du dich weiterhin mit einem persönlichen Wiederherstellungscode anmelden (einzeln nutzbar, ohne zweite Person). "
              + "Unter Pflicht lässt sich der zweite Faktor nicht über das Netz abschalten. Nur wenn Gerät und alle Wiederherstellungscodes verloren sind, setzt der Serverbetreiber den Faktor offline zurück "
              + "(Werkzeug betreiber-2fa-zuruecksetzen — nur mit vorher aktivierter optionaler WR-4-Zweitfreigabe bei CENTRIC_BETREIBER_WR4_FREIGABE=1 und hinterlegter Vertrauensperson; bei deaktiviertem Schalter gesperrt, kein Solo-Reset); danach richtest du ihn hier oder an der Anmeldemaske neu ein. "
            : art === "verwalter"
              ? "Gerätewechsel oder Verlust des Authenticators: Fehlt nur das Smartphone, arbeite mit einem persönlichen Wiederherstellungscode weiter (einzeln nutzbar, ohne zweite Person). "
                + "Über das Netz lässt sich der zweite Faktor hier nur mit Verwalterschlüssel und frischem Code abschalten. Sind Gerät und alle Wiederherstellungscodes verloren, muss der Verwalterschlüssel offline über den technischen Betrieb erneuert werden "
                + "(kein Netz-Reset, nicht über betreiber-2fa-zuruecksetzen); danach richtest du den Faktor hier neu ein. "
              : "Gerätewechsel oder Verlust des Authenticators: Unter Pflicht lässt sich der zweite Faktor nicht über das Netz abschalten. "
                + "Nutze bei Verlust den Weg „Zugang verloren“ unten oder bitte die Leitung bzw. den Betreiber um einen neuen Zugangscode. "}
          Mit dem aktuellen sechsstelligen Code aus der App (kein Wiederherstellungscode) kannst du hier neue Wiederherstellungscodes erzeugen;
          alle bisherigen Codes gelten danach sofort nicht mehr.
        </div>}
        {einrichtung && <div style={{ display: "grid", gap: 8 }}>
          <div>Füge CENTRIC in deiner Authenticator-App hinzu (erscheint nur dieses eine Mal):</div>
          <FaktorSchluessel F={F} geheimnis={einrichtung.geheimnis} otpauth={einrichtung.otpauth} />
          <FaktorCodeHilfe F={F} fehler={meldung} />
        </div>}
        {mitCodes && <div style={{ display: "grid", gap: 6 }}>
          <div>Wiederherstellungscodes — jetzt sicher ablegen, sie erscheinen nur dieses eine Mal:</div>
          <FaktorCodesVerwahren F={F} codes={wiederherstellung} abgelegt={abgelegt} setAbgelegt={setAbgelegt} />
          <div><ui.Btn kind="primary" onClick={codesWeiter} disabled={!abgelegt}>Weiter</ui.Btn></div>
        </div>}
        {fertig && !einrichtung && !wiederherstellung && <FaktorNachEinrichtung F={F} art={art} />}
      </div>
    </ui.Card>
  );
}

export default function BetreiberZweifaktor({ ui }) {
  return (
    <div>
      <ui.H1 rubrik="Betreiber"
        sub="Mit einem zweiten Faktor reicht der Code oder Schlüssel allein nicht mehr: Anmeldung und jeder Verwaltungsaufruf brauchen zusätzlich einen Code aus einer Authenticator-App.">
        Zwei-Faktor</ui.H1>
      <div style={{ display: "grid", gap: 18 }}>
        <Abschnitt ui={ui} titel="Betreibercode (Anmeldung an der Konsole)" feld="Betreibercode"
          feldHinweis="Der Zugangscode, mit dem du dich hier angemeldet hast. Wird nirgends gespeichert."
          rufen={betreiberRufen} pflichtText="" erneuern art="betreiber" />
        <Abschnitt ui={ui} titel="Verwalterschlüssel (/einrichten)" feld="Schlüssel"
          feldHinweis="Bleibt nur in dieser Ansicht und wird nirgends gespeichert."
          rufen={verwalterRufen} pflichtText=" · Pflicht für alle Verwalterschlüssel" erneuern art="verwalter" />
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
   SI-P4: Zweiter Faktor für den eigenen Zugangscode — in der Anmeldemaske
   (main.jsx), für Leitung, Planung und Kunde (der Server entscheidet, welche
   Rolle ihn bekommt; andere Codes erhalten 400). Derselbe Weg wie für den
   Betreibercode: /api/anmelden mit zweifaktorAktion, keine Sitzung.
   Die Bausteine sind auf Modulebene definiert, damit die Eingabefelder beim
   Tippen nicht neu entstehen; die Farben kommen über einen Kontext.
   -------------------------------------------------------------------------- */
const FarbenKontext = createContext(/** @type {any} */ ({}));
function ZCard({ children }) {
  const F = useContext(FarbenKontext);
  return <div style={{ marginTop: 18, border: `1px solid var(--v4-line-soft, ${F.lineSoft})`, borderRadius: "var(--v4-r-mittel)", background: `var(--v4-flaeche-still, ${F.flaecheStill || F.bg})`, color: `var(--v4-text, ${F.text})`, minWidth: 0, boxSizing: "border-box" }}>{children}</div>;
}
function ZCardHead({ children }) {
  return <div style={{ padding: "16px var(--pad-x, 20px) 0", fontSize: 15, fontWeight: 600 }}>{children}</div>;
}
function ZField({ label, hint, children }) {
  const F = useContext(FarbenKontext);
  return (
    <label style={{ display: "grid", gap: 6, fontSize: 12.5, color: F.dim }}>
      <span style={{ fontWeight: 600 }}>{label}</span>{children}{hint && <span style={{ lineHeight: 1.45 }}>{hint}</span>}
    </label>);
}
function ZInp(p) {
  const F = useContext(FarbenKontext);
  return <input {...p} style={{ padding: "11px 13px", fontSize: 15, borderRadius: "var(--v4-r-mittel)", border: `1px solid var(--v4-line, ${F.line})`,
    background: `var(--v4-flaeche, ${F.bg})`, color: `var(--v4-text, ${F.text})`, fontFamily: "inherit", boxSizing: "border-box", width: "100%" }} />;
}
function ZBtn({ kind, children, type = "button", ...p }) {
  const F = useContext(FarbenKontext);
  const primaer = kind === "primary";
  const aus = !!p.disabled;
  return <button type={type} {...p} style={{ padding: "9px 16px", minHeight: 44, fontSize: 14, fontWeight: 600, borderRadius: "var(--v4-r-pille)", fontFamily: "inherit",
    cursor: aus ? "default" : "pointer",
    border: aus ? `1px solid var(--v4-line, ${F.line})` : primaer ? "none" : `1px solid var(--v4-steuer, ${F.line})`,
    background: aus ? `var(--v4-flaeche-still, ${F.flaecheStill || F.bg})` : primaer ? `var(--v4-accent, ${F.accent})` : `var(--v4-flaeche-still, transparent)`,
    color: aus ? `var(--v4-dim, ${F.dim})` : primaer ? `var(--v4-auf-akzent, ${F.aufAkzent})` : `var(--v4-text, ${F.text})`,
    opacity: 1 }}>{children}</button>;
}
const ZUI = { Card: ZCard, CardHead: ZCardHead, Field: ZField, Inp: ZInp, Btn: ZBtn };

/** Zweiter Faktor für den eigenen Zugangscode (Anmeldemaske, SI-P4). `F`: Farben der Maske.
 *  `verlustStart` (WR-6): den Weg „Zugang verloren" gleich aufgeklappt zeigen (Verweis aus dem Feld für den Code aus der App). */
export function ZugangZweifaktor({ F, verlustStart = false, betreiber = false, onEingerichtet = null }) {
  return (
    <FarbenKontext.Provider value={F}>
      <Abschnitt ui={ZUI} titel={betreiber ? "Zweiter Faktor für deinen Betreibercode" : "Zweiter Faktor für deinen Zugangscode"}
        feld={betreiber ? "Betreibercode" : "Zugangscode"}
        feldHinweis={betreiber
          ? "Erstmalige Einrichtung des Authenticators für die Betreiberkonsole: Code eingeben, „Einrichten“, Geheimnis in die App übernehmen, mit dem ersten Code bestätigen. Der Code wird nirgends gespeichert; es entsteht keine Anmeldung."
          : "Für Leitung, Planung und Kunde. Der Code wird nirgends gespeichert; es entsteht keine Anmeldung."}
        rufen={betreiberRufen} pflichtText=" · Pflicht für diesen Zugang" erneuern art={betreiber ? "betreiber" : "zugang"} F={F}
        onEingerichtet={onEingerichtet} />
      {!betreiber && <ZCard>
        <div style={{ padding: "20px var(--pad-x, 20px)", display: "grid", gap: 13, maxWidth: 560, minWidth: 0 }}>
          <VerlustWeg ui={ZUI} start={verlustStart ? "traeger" : null} />
        </div>
      </ZCard>}
    </FarbenKontext.Provider>);
}

/**
 * Das Code-Feld der Anmeldemaske (main.jsx). Erscheint erst, wenn der Server
 * für einen Betreibercode `zweifaktor: "erforderlich"` meldet.
 */
export function ZweifaktorFeld({ wert, setWert, senden, F }) {
  return (
    <div style={{ marginTop: 14 }}>
      <label htmlFor="zweifaktor" style={{ display: "block", fontSize: 12.5, fontWeight: 600,
        color: F.dim, marginBottom: 7 }}>Code aus der Authenticator-App</label>
      <input id="zweifaktor" {...CODEFELD} value={wert} autoFocus
        onChange={(e) => setWert(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229 && senden()}
        placeholder="123456"
        style={{ width: "100%", padding: "13px 15px", fontSize: 17, borderRadius: "var(--v4-r-mittel)",
          border: `1px solid var(--v4-line, ${F.line})`, fontFamily: "inherit", letterSpacing: ".06em",
          fontVariantNumeric: "tabular-nums", boxSizing: "border-box", background: `var(--v4-flaeche, ${F.bg})`, color: `var(--v4-text, ${F.text})` }} />
    </div>
  );
}
