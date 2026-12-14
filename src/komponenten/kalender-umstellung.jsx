/* ==========================================================================
   KALENDER-LINK UMSTELLEN (W80 F6 [S]; Betreiberentscheidung 04.12.2026 15:00, F6)

   Altlinks (Kalender-Feeds ohne Herkunft, eingerichtet vor WP-24) gelten ab dem Stichtag des Betriebs nicht mehr
   (frühestens 01.02.2027). Der Hinweis erscheint nur, wenn der Server ihn liefert (GET /kalender/umstellung, dunkel
   hinter CENTRIC_KALENDER_UMSTELLUNG) — sonst zeichnet die Komponente nichts.
   - eigene Person mit Altlink: Datum, Anleitung, „Neuen Link erzeugen“ (der alte gilt danach sofort nicht mehr)
   - Leitung: nur die Zahl der Altlinks im eigenen Betrieb und das Datum — keine Namen (die Zahl liefert der Server
     nur einer Leitung; die Oberfläche entscheidet das nicht selbst)
   KalenderUmstellungHinweis ist eine reine Funktion ihrer Eigenschaften; KalenderUmstellung lädt den Stand.
   ========================================================================== */
import { useEffect, useState } from "react";
import * as SP from "../speicher.js";
import { C } from "../farben.js";
import { Btn } from "../ui/bausteine.jsx";
import { fLang } from "../lib/datum.js";

export const UMSTELLUNG_SCHRITTE = Object.freeze([
  "„Neuen Link erzeugen“ tippen. Ab dann gilt nur noch der neue Link — der alte zeigt sofort keine Dienste mehr.",
  "Im Kalender (Telefon, Outlook oder Google) das alte Abo „Dienstplan …“ entfernen.",
  "Den neuen Link abonnieren: auf dem iPhone „Im Kalender öffnen“, sonst den Link kopieren und unter „Kalender per URL hinzufügen“ einfügen.",
]);

/** Der Satz zum Datum für die eigene Person. */
export function umstellungDatumText(stand) {
  if (!stand) return "";
  if (stand.gesperrt) return `Dein bisheriger Kalender-Link funktioniert seit ${fLang(stand.stichtag)} nicht mehr.`;
  if (stand.stichtag) return `Ab ${fLang(stand.stichtag)} funktioniert dein bisheriger Kalender-Link nicht mehr.`;
  return `Dein Kalender-Link wird auf ein sichereres Verfahren umgestellt. Der Stichtag steht noch nicht fest (frühestens ${fLang(stand.fruehestens)}).`;
}

/**
 * @param {{ stand: any, onNeu?: () => any }} props
 */
export function KalenderUmstellungHinweis({ stand, onNeu }) {
  if (!stand) return null;
  const eigen = stand.eigeneAltLinks > 0;
  const betrieb = typeof stand.betriebAltLinks === "number" && stand.betriebAltLinks > 0;
  if (!eigen && !betrieb) return null;
  const kasten = { border: `1px solid ${C.line}`, borderRadius: "var(--v4-r-klein)", padding: "12px 14px", margin: "10px 0",
    background: C.bg, fontSize: 13.5, lineHeight: 1.55 };
  return (
    <div role="note" aria-label="Kalender-Link umstellen">
      {eigen && (
        <div style={kasten}>
          <b>Kalender-Link umstellen</b>
          <p style={{ margin: "6px 0" }}>{umstellungDatumText(stand)}</p>
          <ol style={{ margin: "6px 0 10px", paddingLeft: 20 }}>
            {UMSTELLUNG_SCHRITTE.map((t) => <li key={t}>{t}</li>)}
          </ol>
          {onNeu && <Btn size="sm" kind="primary" onClick={onNeu}>Neuen Link erzeugen</Btn>}
        </div>)}
      {betrieb && (
        <div style={kasten}>
          <b>Alte Kalender-Links im Betrieb</b>
          <p style={{ margin: "6px 0 0" }}>
            {stand.betriebAltLinks === 1 ? "Eine Person nutzt" : `${stand.betriebAltLinks} Personen nutzen`} noch einen alten Kalender-Link.{" "}
            {stand.stichtag
              ? `${stand.gesperrt ? "Seit" : "Ab"} ${fLang(stand.stichtag)} funktionieren diese Links nicht mehr.`
              : `Der Stichtag steht noch nicht fest (frühestens ${fLang(stand.fruehestens)}).`}{" "}
            Bitte die Beschäftigten informieren: Einstellungen → Kalender → „Neuen Link erzeugen“.</p>
        </div>)}
    </div>);
}

/**
 * Lädt den Stand vom Server und zeigt den Hinweis; nach „Neuen Link erzeugen“ wird neu geladen.
 * @param {{ neuErzeugen?: () => Promise<any>, melde?: (t: string) => void }} props
 */
export function KalenderUmstellung({ neuErzeugen, melde }) {
  const [stand, setStand] = useState(null);
  const [runde, setRunde] = useState(0);
  useEffect(() => {
    let aktiv = true;
    SP.kalenderUmstellung().then((d) => { if (aktiv) setStand(d); });
    return () => { aktiv = false; };
  }, [runde]);
  return (
    <KalenderUmstellungHinweis stand={stand}
      onNeu={neuErzeugen ? async () => { if (await neuErzeugen() !== false && melde) melde("Neuer Link erzeugt. Bitte im Kalender neu abonnieren."); setRunde((x) => x + 1); } : undefined} />);
}
