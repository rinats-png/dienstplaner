/* ==========================================================================
   KALENDER ABONNIEREN AM TELEFON (W9-B2, 2026-12-03)

   „Mehr → Kalender abonnieren“ lud bisher nur eine Datei des laufenden Monats
   herunter. Dieses Blatt führt zum echten Abo-Feed des Servers — dieselben
   Aktionen wie die Einstellungen (Karte „Kalender und Weckzeiten“):
   kalenderEinrichten (Einrichten / Neu erzeugen), kalenderLoeschen (Entfernen).
   Der Server bindet den Feed immer an die eigene Person (server/funktionen/
   kalender.mjs). Der einmalige Download bleibt als eigene, benannte Aktion.
   Ohne Haken: die Komponente ist eine reine Funktion ihrer Eigenschaften (der Umstellungshinweis W80 F6 lädt in
   seiner eigenen Komponente, kalender-umstellung.jsx).
   ========================================================================== */
import { C } from "../farben.js";
import { Btn } from "../ui/bausteine.jsx";
import { NUM } from "../ui/thema.js";
import { KalenderUmstellung } from "./kalender-umstellung.jsx";

/** Dieselbe Bedingung wie die Einstellungen (src/ansichten/einstellungen.jsx, „Kalender und Weckzeiten“). */
export const kalenderAboErlaubt = (sitz) => !!(sitz && sitz.mandant && sitz.person && sitz.person.imSchichtdienst !== false);

/** webcal://-Form des Verweises: Apple-Geräte bieten damit direkt das Abonnieren an. */
export const webcal = (verweis) => String(verweis || "").replace(/^https?:\/\//i, "webcal://");

const knopf = { width: "100%", minHeight: 48, marginTop: 10 };

/**
 * @param {{ p: any, akt: any, melde: (t: string) => void }} props
 */
export function KalenderAbo({ p, akt, melde }) {
  if (!p || p.imSchichtdienst === false) return null;
  const v = p.kalenderVerweis;
  /* Farben erst beim Zeichnen lesen: themaSetzen tauscht die Werte in C (Dunkel); auf Modulebene bliebe der helle Wert
     stehen (W9-Sichtprüfung 03.12.2026: Kontrast 1,63 im dunklen Thema). */
  const absatz = { fontSize: 14, color: C.dim, lineHeight: 1.55, margin: "0 0 14px" };
  return (
    <div>
      <p style={absatz}>
        {v ? "Dein Abo ist eingerichtet. Es aktualisiert sich von selbst, wenn sich dein Plan ändert."
          : "Abonniere deinen Plan in Apple, Google oder Outlook. Er aktualisiert sich dann von selbst — du musst nichts abtippen."}
      </p>
      {/* W80 F6: Umstellung alter Kalender-Links (lädt selbst; ohne Meldung des Servers nichts). */}
      <KalenderUmstellung neuErzeugen={akt.kalenderEinrichten} melde={melde} />

      {v ? (<>
        <a href={webcal(v)} className="btn btn-primary" style={{ ...knopf, display: "flex", alignItems: "center", justifyContent: "center", textDecoration: "none", boxSizing: "border-box" }}>Im Kalender öffnen</a>
        <p style={{ ...absatz, fontSize: 13, marginTop: 10 }}>
          Auf dem iPhone öffnet sich damit der Kalender. Für Google oder Outlook den Verweis kopieren und dort unter
          „Kalender per URL hinzufügen“ einfügen.</p>
        <code style={{ display: "block", fontSize: 12, padding: "9px 12px", borderRadius: "var(--v4-r-klein)", background: C.bg,
          border: `1px solid ${C.line}`, overflowWrap: "anywhere", ...NUM }}>{v}</code>
        <p style={{ ...absatz, fontSize: 13, marginTop: 8 }}>
          Wer den Verweis hat, sieht deine Dienste. Nicht öffentlich teilen — bei Verdacht neu erzeugen.</p>
        <Btn style={knopf} onClick={async () => {
          try { await navigator.clipboard.writeText(v); melde("Verweis kopiert."); }
          catch { melde("Kopieren nicht möglich."); }
        }}>Verweis kopieren</Btn>
        <Btn style={knopf} onClick={async () => { if (await akt.kalenderEinrichten() !== false) melde("Neuer Verweis erzeugt."); }}>Neu erzeugen</Btn>
        <Btn kind="quiet" style={knopf} onClick={async () => { if (await akt.kalenderLoeschen() !== false) melde("Kalender abgeschaltet."); }}>Entfernen</Btn>
        <p style={{ ...absatz, fontSize: 13, marginTop: 6 }}>Entfernen macht den Verweis ungültig; abonnierte Kalender leeren sich.</p>
      </>) : (
        <Btn kind="primary" style={knopf} onClick={async () => { if (await akt.kalenderEinrichten() !== false) melde("Kalender eingerichtet."); }}>Einrichten</Btn>
      )}

      <div style={{ borderTop: `1px solid ${C.lineSoft}`, marginTop: 20, paddingTop: 14 }}>
        <p style={{ ...absatz, fontSize: 13 }}>
          Einmalige Datei: nur die Dienste dieses Monats, sie aktualisiert sich nicht.</p>
        <Btn kind="quiet" style={{ ...knopf, marginTop: 0 }} onClick={() => akt.exportICS(p.id)}>Nur diesen Monat als Datei herunterladen</Btn>
      </div>
    </div>);
}
