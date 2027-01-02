/* ==========================================================================
   GEFÜHRTE 2FA-EINRICHTUNG — Bausteine (Nr. 47)

   Die Ablaufe selbst (Konto: src/konto.jsx, Betreibercode, Verwalterschlüssel
   und Zugangscode: src/betreiber-2fa.jsx) und die Prüfung im Server bleiben,
   wie sie sind. Hier stehen die Bausteine, die sie zum Assistenten machen:

     FaktorEinfuehrung      warum der zweite Faktor, welche App, woher
     FaktorSchrittleiste    „Schritt 2 von 4“
     FaktorSchluessel       QR-Code (im Browser erzeugt), gleiches Smartphone, Schlüssel
     FaktorCodeHilfe        Hilfen, wenn der Code nicht angenommen wird
     FaktorUhrHilfe         Uhrzeitabweichung prüfen und beheben
     FaktorCodesVerwahren   Wiederherstellungscodes, Sichern, Verwahrung
     FaktorNachEinrichtung  Erfolg, künftige Anmeldung, Gerätewechsel, Verlust

   Geheimnisse (Schlüssel, Adresse, Codes) kommen als Eigenschaften herein, werden
   nur angezeigt und gehen nie in Adressen, Protokolle, Meldungen oder den Speicher
   des Browsers. Der QR-Code entsteht lokal (src/lib/qr.js).
   ========================================================================== */
import { useState } from "react";
import { C } from "../farben.js";
import { qrSvgPfad } from "../lib/qr.js";
import { lade } from "../lib/download.js";
import { HILFE_MAIL } from "../kontakt.js";
import {
  APPS, APPS_GEPRUEFT_AM, APP_ALLGEMEIN, warumTexte, GLEICHES_GERAET, QR_ANLEITUNG, CODE_HILFEN, FEHLER_KOPF, UHR_HILFE, VERWAHRUNG,
  ANMELDUNG, WECHSEL, VERLUST, schrittText, fehlerArt, uhrPruefen, uhrText, codesDatei, codesDateiname, geheimnisGruppen,
  einrichtungsAdresseGueltig,
} from "../lib/faktor-assistent.js";

/* Schmale Fenster (WCAG 1.4.10, 320 CSS-Pixel): Das Raster der Wiederherstellungscodes bricht auf eine Spalte um, statt zwei feste
   Spalten (je etwa 130 px) zu erzwingen; lange Werte brechen notfalls mitten im Wort. */
export const CODES_RASTER = { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 9.5rem), 1fr))", gap: "4px 24px",
  minWidth: 0, overflowWrap: "anywhere" };
const MONO = { fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", wordBreak: "break-all" };
const kastenStil = (F) => ({ marginTop: 10, padding: "10px 12px", border: `1px solid ${F.line}`, borderRadius: "var(--v4-r-mittel)",
  fontSize: 13, lineHeight: 1.55, color: F.text, minWidth: 0, overflowWrap: "anywhere" });
const kopfStil = () => ({ cursor: "pointer", fontWeight: 600, fontSize: 13.5 });
const listeStil = () => ({ margin: "6px 0 0", paddingLeft: 20, display: "grid", gap: 4 });
const absatzStil = (F) => ({ margin: "6px 0 0", color: F.text });
const knopfStil = (F) => ({ marginTop: 8, padding: "8px 14px", minHeight: 36, fontSize: 13.5, fontWeight: 600, fontFamily: "inherit",
  cursor: "pointer", borderRadius: "var(--v4-r-pille)", border: `1px solid ${F.line}`, background: "transparent", color: F.text,
  maxWidth: "100%", textAlign: "left" });
const verweisStil = (F) => ({ color: F.accent, fontWeight: 600 });
const leiseStil = (F) => ({ color: F.dim, fontSize: 12.5 });
/* Feste Farben nur hier: Ein QR-Code braucht hellen Grund (mit Ruhezone) und dunkle Module, unabhängig vom Erscheinungsbild;
   in dunklem Thema würden Farben aus der Palette ihn für Scanner unlesbar machen. Alle übrigen Werte stammen aus Palette und Tokens. */
const QR_HELL = "#fff";
const QR_DUNKEL = "#000";
const QR_FLAECHE = { background: QR_HELL, padding: 6, borderRadius: "var(--v4-r-klein)", display: "inline-block", lineHeight: 0, maxWidth: "100%", boxSizing: "border-box" };

/** „Schritt 2 von 4: In der App einrichten“ — für Bildschirmleser als Statusmeldung. */
export function FaktorSchrittleiste({ F = C, schritt }) {
  const t = schrittText(schritt);
  return t ? <div data-faktor-schritt={schritt} role="status" style={{ ...leiseStil(F), fontWeight: 600, marginTop: 4 }}>{t}</div> : null;
}

/** Die geprüften Apps mit offiziellen Bezugsquellen (Google Play, App Store, Hersteller). */
export function FaktorApps({ F = C }) {
  return (
    <div data-faktor-apps="" style={{ marginTop: 6 }}>
      <p style={absatzStil(F)}>Du brauchst eine Authenticator-App auf deinem Smartphone. Diese drei sind kostenlos und für die Einrichtung geeignet:</p>
      <ul style={{ ...listeStil(), listStyle: "none", paddingLeft: 0, gap: 10 }}>
        {APPS.map((a) => (
          <li key={a.id} data-faktor-app={a.id}>
            <strong>{a.name}</strong> <span style={leiseStil(F)}>({a.anbieter})</span>
            <div>
              <a href={a.android} target="_blank" rel="noopener noreferrer" style={verweisStil(F)}>Google Play (Android)</a>{" · "}
              <a href={a.ios} target="_blank" rel="noopener noreferrer" style={verweisStil(F)}>App Store (iPhone)</a>
              {a.seite && <>{" · "}<a href={a.seite} target="_blank" rel="noopener noreferrer" style={verweisStil(F)}>Hersteller</a></>}
            </div>
            <div style={leiseStil(F)}>{a.hinweis}</div>
          </li>))}
      </ul>
      <p style={{ ...absatzStil(F), ...leiseStil(F) }}>{APP_ALLGEMEIN} Stand der Prüfung: {APPS_GEPRUEFT_AM}; Preise und Funktionen der Apps können
        sich ändern, maßgeblich sind die Angaben im Store.</p>
    </div>);
}

/** Einführung: warum, welche App. Aufklappbar, damit sie geübte Personen nicht aufhält. */
export function FaktorEinfuehrung({ F = C, offen = true, art = undefined }) {
  return (
    <div data-faktor-einfuehrung="" style={kastenStil(F)}>
      <details open={offen}>
        <summary style={kopfStil()}>Warum ein zweiter Faktor?</summary>
        {warumTexte(art).map((t) => <p key={t} style={absatzStil(F)}>{t}</p>)}
      </details>
      <details open={offen} style={{ marginTop: 8 }}>
        <summary style={kopfStil()}>Welche App brauche ich?</summary>
        <FaktorApps F={F} />
      </details>
    </div>);
}

/** Kopieren in die Zwischenablage; meldet nur Erfolg oder Misserfolg, nie den Inhalt. */
function useKopie() {
  const [stand, setStand] = useState("");
  const kopiere = async (text) => {
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") throw new Error("keine Zwischenablage");
      await navigator.clipboard.writeText(text);
      setStand("ok");
    } catch { setStand("fehler"); }
  };
  return [stand, kopiere];
}

/**
 * Der Einrichtungsschlüssel für die App: QR-Code, Einrichtung auf demselben Smartphone und Schlüssel zum Abtippen.
 * @param {{ F?: any, geheimnis: string, otpauth: string, attrGeheimnis?: Record<string,string> }} p  `attrGeheimnis`: Kennzeichen am Schlüssel für die Prüfungen des Aufrufers
 */
export function FaktorSchluessel({ F = C, geheimnis, otpauth, attrGeheimnis = { "data-konto-geheimnis": "" } }) {
  const [kopie, kopiere] = useKopie();
  const gueltig = einrichtungsAdresseGueltig(otpauth);
  const qr = gueltig ? qrSvgPfad(otpauth) : null;
  return (
    <div data-faktor-schluessel="" style={{ marginTop: 8, fontSize: 13.5, lineHeight: 1.55, color: F.text, minWidth: 0, overflowWrap: "anywhere" }}>
      <div style={{ fontWeight: 600 }}>Weg 1: Mit dem QR-Code (zweites Gerät oder Kamera am Smartphone)</div>
      {qr
        ? (<div style={{ marginTop: 6 }}>
          <span style={QR_FLAECHE}>
            <svg data-faktor-qr="" role="img" width={200} height={200} style={{ maxWidth: "100%", height: "auto" }} viewBox={`0 0 ${qr.groesse} ${qr.groesse}`} shapeRendering="crispEdges"
              aria-label="QR-Code mit dem Einrichtungsschlüssel für die Authenticator-App">
              <path d={qr.pfad} fill={QR_DUNKEL} />
            </svg>
          </span>
          <p style={absatzStil(F)}>{QR_ANLEITUNG}</p>
        </div>)
        : <p data-faktor-qr-fehlt="" style={absatzStil(F)}>Für diese Adresse lässt sich hier kein QR-Code zeigen. Nimm den Weg 2 oder den Schlüssel unten.</p>}

      <div style={{ fontWeight: 600, marginTop: 12 }}>Weg 2: Auf demselben Smartphone (ohne zweites Gerät)</div>
      <ol data-faktor-gleiches-geraet="" style={listeStil()}>
        {GLEICHES_GERAET.map((t) => <li key={t}>{t}</li>)}
      </ol>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        {gueltig && <a href={otpauth} data-faktor-in-app="" style={{ ...knopfStil(F), ...verweisStil(F), textDecoration: "none", display: "inline-flex", alignItems: "center" }}>
          In der App öffnen</a>}
        <button type="button" data-faktor-kopieren="" style={knopfStil(F)} onClick={() => kopiere(String(geheimnis || "").replace(/\s+/g, ""))}>
          Schlüssel kopieren</button>
      </div>
      {kopie === "ok" && <div role="status" data-faktor-kopie-ok="" style={leiseStil(F)}>Kopiert. Füge ihn in der App ein und kopiere danach etwas anderes.</div>}
      {kopie === "fehler" && <div role="status" style={leiseStil(F)}>Kopieren ist hier nicht möglich. Tippe den Schlüssel unten ab.</div>}

      <div style={{ fontWeight: 600, marginTop: 12 }}>Schlüssel zum Abtippen (erscheint nur dieses eine Mal)</div>
      <div data-faktor-geheimnis="" {...attrGeheimnis} style={{ ...MONO, fontSize: 15, fontWeight: 600, marginTop: 4 }}>{geheimnisGruppen(geheimnis)}</div>
      <div style={leiseStil(F)}>Art: zeitbasiert (TOTP), sechs Ziffern, alle 30 Sekunden. Der Name in der App ist frei.</div>
    </div>);
}

/** Uhrzeit prüfen und Hilfe zur Einstellung. `pruefen` ist für Prüfungen austauschbar. */
export function FaktorUhrHilfe({ F = C, pruefen = uhrPruefen, offen = false }) {
  const [lauf, setLauf] = useState(false);
  const [ergebnis, setErgebnis] = useState(null);
  const los = async () => {
    if (lauf) return;
    setLauf(true);
    try { setErgebnis(await pruefen()); } finally { setLauf(false); }
  };
  return (
    <details open={offen} data-faktor-uhr="" style={{ marginTop: 8 }}>
      <summary style={kopfStil()}>Uhrzeit prüfen</summary>
      <p style={absatzStil(F)}>Die Codes hängen an der Uhrzeit. Weicht die Uhr deines Smartphones um mehr als etwa 30 Sekunden von der richtigen
        Zeit ab, werden richtige Codes abgelehnt.</p>
      <button type="button" data-faktor-uhr-pruefen="" style={knopfStil(F)} onClick={los} disabled={lauf}>
        {lauf ? "Wird geprüft …" : "Uhr dieses Geräts prüfen"}</button>
      {ergebnis && <div role="status" data-faktor-uhr-befund={ergebnis.befund} style={{ ...absatzStil(F), fontWeight: 600 }}>
        {uhrText(ergebnis.befund, ergebnis.sekunden)}</div>}
      <ul style={listeStil()}>{UHR_HILFE.map((t) => <li key={t}>{t}</li>)}</ul>
    </details>);
}

/**
 * Hilfen, wenn der sechsstellige Code nicht angenommen wird. Ohne Fehler bleibt der Baustein eingeklappt.
 * @param {{ F?: any, fehler?: any, pruefen?: Function }} p  `fehler`: Fehlerobjekt oder Meldungstext des letzten Versuchs
 */
export function FaktorCodeHilfe({ F = C, fehler, pruefen }) {
  const art = fehlerArt(fehler);
  const auf = art !== "keiner";
  return (
    <div data-faktor-code-hilfe={art} style={kastenStil(F)}>
      <details open={auf} key={art}>
        <summary style={kopfStil()}>Der Code wird nicht angenommen?</summary>
        {auf && <p role="status" style={{ ...absatzStil(F), fontWeight: 600 }}>{FEHLER_KOPF[art]}</p>}
        {(art === "keiner" || art === "falsch" || art === "sonst") && <ol style={listeStil()}>{CODE_HILFEN.map((t) => <li key={t}>{t}</li>)}</ol>}
        <FaktorUhrHilfe F={F} pruefen={pruefen} offen={art === "falsch"} />
      </details>
    </div>);
}

/**
 * Wiederherstellungscodes: anzeigen (einmal), sichern, verwahren. Das Bestätigungsfeld gehört dem Aufrufer (Zustand `abgelegt`).
 * @param {{ F?: any, codes: string[], abgelegt: boolean, setAbgelegt: (b: boolean) => void, schalterText?: string, kopfDaten?: Record<string,string> }} p
 */
export function FaktorCodesVerwahren({ F = C, codes, abgelegt, setAbgelegt, schalterText = "Ich habe die Wiederherstellungscodes sicher abgelegt.", attrCodes = {} }) {
  const [kopie, kopiere] = useKopie();
  const [gespeichert, setGespeichert] = useState("");
  const liste = Array.isArray(codes) ? codes : [];
  return (
    <div data-faktor-verwahren="" style={{ fontSize: 13.5, lineHeight: 1.55, color: F.text, minWidth: 0 }}>
      <p style={absatzStil(F)}>{VERWAHRUNG.wofuer}</p>
      <div {...attrCodes} style={{ ...MONO, ...CODES_RASTER, marginTop: 8 }}>
        {liste.map((w) => <span key={w}>{w}</span>)}
      </div>
      {liste.length > 0 && <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <button type="button" data-faktor-codes-datei="" style={knopfStil(F)}
          onClick={() => setGespeichert(lade(codesDateiname(), codesDatei(liste), "text/plain;charset=utf-8") ? "ok" : "fehler")}>
          Als Textdatei speichern</button>
        <button type="button" data-faktor-codes-kopieren="" style={knopfStil(F)} onClick={() => kopiere(liste.join("\n"))}>
          Alle kopieren (für den Passwortverwalter)</button>
      </div>}
      {gespeichert === "ok" && <div role="status" style={leiseStil(F)}>Datei gespeichert. Drucke sie aus oder lege sie im Passwortverwalter ab und lösche sie dann.</div>}
      {gespeichert === "fehler" && <div role="status" style={leiseStil(F)}>Speichern ist hier nicht möglich. Schreibe die Codes ab oder kopiere sie.</div>}
      {kopie === "ok" && <div role="status" style={leiseStil(F)}>Kopiert. Füge sie im Passwortverwalter ein und kopiere danach etwas anderes.</div>}
      {kopie === "fehler" && <div role="status" style={leiseStil(F)}>Kopieren ist hier nicht möglich. Schreibe die Codes ab.</div>}
      <div style={{ fontWeight: 600, marginTop: 10 }}>So bewahrst du sie sicher auf</div>
      <ul data-faktor-verwahrung="" style={listeStil()}>{VERWAHRUNG.ablegen.map((t) => <li key={t}>{t}</li>)}</ul>
      <label style={{ display: "flex", gap: 8, alignItems: "flex-start", marginTop: 12 }}>
        <input type="checkbox" checked={abgelegt} onChange={(e) => setAbgelegt(e.target.checked)} />
        {schalterText}</label>
    </div>);
}

/**
 * Erfolgsmeldung mit den Folgen: künftige Anmeldung, Smartphonewechsel, Geräteverlust.
 * @param {{ F?: any, art: "konto"|"zugang"|"betreiber"|"verwalter", hilfeMail?: string, ohneErfolg?: boolean, erfolg?: string }} p
 */
export function FaktorNachEinrichtung({ F = C, art = "konto", hilfeMail = HILFE_MAIL, ohneErfolg = false,
  erfolg = "Geschafft: Der zweite Faktor ist eingerichtet. Von jetzt an gilt er bei jeder Anmeldung." }) {
  const a = ANMELDUNG[art] ? art : "konto";
  return (
    <div data-faktor-nachher={a} style={{ fontSize: 13.5, lineHeight: 1.55, color: F.text, minWidth: 0, overflowWrap: "anywhere" }}>
      {!ohneErfolg && <p role="status" data-faktor-erfolg="" style={{ ...absatzStil(F), fontWeight: 600 }}>{erfolg}</p>}
      <div style={kastenStil(F)}>
        <details open>
          <summary style={kopfStil()}>So meldest du dich künftig an</summary>
          <ol data-faktor-anmeldung="" style={listeStil()}>{ANMELDUNG[a].map((t) => <li key={t}>{t}</li>)}</ol>
        </details>
        <details style={{ marginTop: 8 }}>
          <summary style={kopfStil()}>Neues Smartphone</summary>
          <p style={absatzStil(F)}>{WECHSEL.allgemein}</p>
          <p data-faktor-wechsel="" style={absatzStil(F)}>{WECHSEL[a]}</p>
        </details>
        <details style={{ marginTop: 8 }}>
          <summary style={kopfStil()}>Smartphone verloren oder kaputt</summary>
          <p style={absatzStil(F)}>{VERLUST.kopf}</p>
          <ol data-faktor-verlust="" style={listeStil()}>{VERLUST[a].map((t) => <li key={t}>{t}</li>)}</ol>
          <p style={absatzStil(F)}>Hilfe: <a href={`mailto:${hilfeMail}`} style={verweisStil(F)}>{hilfeMail}</a>. {VERLUST.schluss}</p>
        </details>
      </div>
    </div>);
}
