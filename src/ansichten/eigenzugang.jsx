/* ==========================================================================
   EIGENEN ZUGANG SPERREN (Betreiberentscheidung 12.12.2026)

   Für die Leitung mit eigenem Zugangscode, etwa wenn er in falsche Hände
   geraten ist. Bewusst zweistufig: erst aufklappen, dann das Wort „SPERREN"
   tippen. Ob ein anderer nutzbarer Leitungszugang bleibt, entscheidet allein
   der Server (server/lib/eigensperre.mjs); ohne ihn wird nichts gesperrt.
   Ohne Inline-Stile (W109).
   ========================================================================== */
import { useState } from "react";
import * as SP from "../speicher.js";
import { Btn, Card, CardHead, Inp } from "../ui/bausteine.jsx";

export const SPERRWORT = "SPERREN";
export const UNKLAR = "Die Antwort des Servers ist nicht angekommen. Bitte die Seite neu laden: Bist du abgemeldet, ist der "
  + "Zugang gesperrt. Kommst du noch hinein, wurde nichts gesperrt.";

export function EigenenZugangSperren({ api = SP, onAbmelden, vorgabeOffen = false }) {
  const [offen, setOffen] = useState(vorgabeOffen);
  const [wort, setWort] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(null);
  const [fertig, setFertig] = useState(false);

  const sperren = async () => {
    if (laeuft || wort.trim() !== SPERRWORT) return;
    setLaeuft(true); setFehler(null);
    try { await api.zugangSperren({ eigenenSperren: true }); setFertig(true); }
    catch (e) { setFehler(e instanceof TypeError ? UNKLAR : String((e && e.message) || e)); }
    finally { setLaeuft(false); setWort(""); }
  };

  return (
    <Card data-eigenzugang>
      <CardHead>Eigenen Zugang sperren</CardHead>
      {fertig ? (<>
        <p role="status">Dein Zugangscode ist gesperrt und du bist abgemeldet. Er lässt sich nicht wieder öffnen.</p>
        {onAbmelden && <Btn size="sm" onClick={onAbmelden}>Zur Anmeldung</Btn>}
      </>) : !offen ? (<>
        <p className="leise">Zum Beispiel, wenn dein Zugangscode in falsche Hände geraten ist. Das geht nur, wenn eine andere
          Leitung dieses Betriebs sich schon einmal mit ihrem eigenen Zugang angemeldet hat.</p>
        <Btn size="sm" onClick={() => setOffen(true)}>Eigenen Zugang sperren …</Btn>
      </>) : (<>
        <p role="alert"><strong>Du sperrst den Zugang, mit dem du gerade angemeldet bist.</strong> Du wirst sofort auf allen
          Geräten mit diesem Code abgemeldet. Der Code gilt danach nie wieder; einen neuen kann dir nur eine andere Leitung
          per Einladung geben.</p>
        <label>Zur Bestätigung {SPERRWORT} eingeben{" "}
          <Inp type="text" value={wort} autoComplete="off" onChange={(e) => setWort(e.target.value)} /></label>{" "}
        <Btn size="sm" kind="danger" disabled={laeuft || wort.trim() !== SPERRWORT} onClick={sperren}>
          {laeuft ? "Wird gesperrt …" : "Meinen Zugang endgültig sperren"}</Btn>{" "}
        <Btn size="sm" disabled={laeuft} onClick={() => { setOffen(false); setWort(""); setFehler(null); }}>Abbrechen</Btn>
      </>)}
      {fehler && <p role="alert">{fehler}</p>}
    </Card>);
}
