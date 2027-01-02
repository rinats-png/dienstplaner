/* ==========================================================================
   TELEFON: „MEINE DATEN“ (Auskunft nach Artikel 15 DSGVO am Telefon, 17.12.2026)

   Die Auskunft über die eigene Person gab es nur in den Einstellungen der Rechneransicht („Deine Daten“). Beschäftigte im
   Schichtdienst arbeiten am Telefon; dort fehlte der Weg. Dieses Blatt (Mehr → Meine Daten) ruft dieselbe Aktion auf
   (akt.auskunftErzeugen → GET /api/auskunft ohne Personenangabe, server/lib/auskunft.mjs): Der Server liefert immer die
   Auskunft der eigenen Person der Sitzung und protokolliert sie. Kein neues Recht, keine neue Schnittstelle.
   Gibt der Browser die Datei nicht frei, steht der Text im Blatt zum Kopieren (am Telefon gibt es das Ausgabefenster der
   Rechneransicht nicht); lehnt der Server ab, nennt die Meldung den Grund und es gibt keine Datei.
   Die Ersatzausgabe bleibt auf den aktuellen Betrieb und die anfragende Person beschränkt.
   ========================================================================== */
import { useRef, useState } from "react";
import { C } from "../farben.js";
import { Btn } from "../ui/bausteine.jsx";
import * as SP from "../speicher.js";
import { auskunftVomServer } from "../lib/auskunft-ausgabe.js";

/** Nur Personen mit eigener Person in einem Betrieb (wie „Deine Daten“ in den Einstellungen: sitz.mandant). */
export const meineDatenErlaubt = (sitz) => !!(sitz && sitz.mandant && sitz.person && sitz.person.id !== undefined && sitz.person.id !== null);

/**
 * Der Ablauf hinter dem Knopf, ohne Oberfläche (prüfbar). Angemeldet: Auskunft des Servers (Datei, sonst Ersatztext);
 * ohne Anmeldung (Vorführbestand im Browser, kein Server) die Aktion der Rechneransicht `lokal`.
 * @returns {Promise<string|null>} der Ersatztext, wenn der Browser keine Datei annimmt; sonst null
 */
export async function meineAuskunft({ p, melde, lokal = null, erzeugen = auskunftVomServer, angemeldet = SP.angemeldet }) {
  if (!angemeldet() && lokal) { await lokal(p.id); return null; }
  let ersatz = null;
  await erzeugen(undefined, p.id, { melde, setAusgabe: (a) => { ersatz = a && typeof a.inhalt === "string" ? a.inhalt : null; } });
  return ersatz;
}

/**
 * @param {{ p: any, melde: (t: string) => void, lokal?: (pid: string) => any, erzeugen?: typeof auskunftVomServer, angemeldet?: () => boolean }} props
 */
export function MeineDaten(props) {
  if (props.p?.id === null || props.p?.id === undefined) return null;
  const zugang = SP.zugangsdaten();
  const key = JSON.stringify([zugang?.inhaber, zugang?.betrieb, zugang?.person, zugang?.rolle, props.p.id]);
  return <AuskunftBlatt key={key} {...props} />;
}

function AuskunftBlatt({ p, melde, lokal = null, erzeugen = auskunftVomServer, angemeldet = SP.angemeldet }) {
  const gesperrt = useRef(false);
  const [ausgabe, setAusgabe] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const absatz = { fontSize: 14, color: C.dim, lineHeight: 1.55, margin: "0 0 14px" };
  const los = async () => {
    if (gesperrt.current) return;
    gesperrt.current = true;
    setLaeuft(true); setAusgabe(null);
    try { setAusgabe(await meineAuskunft({ p, melde, lokal, erzeugen, angemeldet })); }
    catch { melde("Die Auskunft konnte nicht ausgegeben werden. Bitte erneut versuchen."); }
    finally { gesperrt.current = false; setLaeuft(false); }
  };
  return (
    <div>
      <p style={absatz}>
        Auskunft nach Artikel 15 DSGVO: alles, was über dich gespeichert ist, als Datei. Sie enthält deine Stammdaten,
        Dienste, Zeiten, Anträge und Nachweise sowie, wer deine Daten eingesehen hat. Jede Auskunft wird protokolliert.</p>
      <Btn kind="primary" style={{ width: "100%", minHeight: 48 }} disabled={laeuft} onClick={los}>
        {laeuft ? "Wird erstellt …" : "Auskunft erzeugen"}</Btn>
      {ausgabe !== null && (<>
        <p style={{ ...absatz, fontSize: 13, marginTop: 14 }}>
          Die Datei ließ sich auf diesem Gerät nicht speichern. Der Text steht hier zum Kopieren.</p>
        <textarea readOnly value={ausgabe} rows={10} aria-label="Auskunft als Text" onFocus={(e) => e.target.select()} className="inp" />
      </>)}
    </div>);
}
