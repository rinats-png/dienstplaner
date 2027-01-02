/* ==========================================================================
   INTELLIGENCE-OBERFLÄCHE — HOOK (WP-I17)

   Hält den Zustand eines Vorgangs (leer → laedt → fertig | rueckfall | fehler). Ein später
   gestarteter Vorgang überholt einen früheren (dessen Ergebnis wird verworfen); nach dem
   Aushängen der Komponente setzt nichts mehr Zustand. Keine console-Ausgabe, kein Netz
   (der Client wird übergeben).
   ========================================================================== */
import { useCallback, useEffect, useRef, useState } from "react";

export function useKiVorgang(client) {
  const [stand, setStand] = useState({ zustand: "leer" });
  const lauf = useRef(0);
  const aktiv = useRef(true);
  useEffect(() => {
    aktiv.current = true;
    return () => {
      aktiv.current = false;
      lauf.current += 1;
    };
  }, []);
  const starten = useCallback(async (anfrage) => {
    if (!aktiv.current) return;
    const nr = ++lauf.current;
    setStand({ zustand: "laedt" });
    let r;
    try {
      r = client && typeof client.anfragen === "function"
        ? await client.anfragen(anfrage)
        : { zustand: "fehler", fehlercode: null };
    } catch {
      r = { zustand: "fehler", fehlercode: null };
    }
    if (!r || typeof r !== "object" || typeof r.zustand !== "string") {
      r = { zustand: "fehler", fehlercode: null };
    }
    if (aktiv.current && lauf.current === nr) setStand(r);
  }, [client]);
  const zuruecksetzen = useCallback(() => {
    lauf.current += 1;
    if (aktiv.current) setStand({ zustand: "leer" });
  }, []);
  return { ...stand, starten, zuruecksetzen };
}
