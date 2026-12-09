import { useCallback, useEffect, useRef, useState } from "react";
import { Btn } from "../../ui/bausteine.jsx";
import { heute } from "../../lib/datum.js";
import { addDays } from "../../regelwerk.js";
import { aenderungenStatus, aenderungenLaden, aenderungenGesehen } from "../../speicher.js";
import { Aenderungsuebersicht, MeineAenderungen } from "./Aenderungsuebersicht.jsx";

/* ==========================================================================
   ÄNDERUNGEN SEIT DEM LETZTEN BESUCH (WP-I24) — Einhängepunkt Prioritäten

   Fragt zuerst den Server, ob es das hier gibt (Schalter, Betrieb, Rolle): nein, unklar oder Fehler heißt, es wird NICHTS
   gezeigt, auch kein Platzhalter. Beschäftigte sehen nur die eigenen Änderungen (der Server filtert), Planung und Leitung
   die Liste des Plans. Zeitraum: heute bis in vier Wochen. „Gesehen“ merkt den heutigen Stand auf dem Server.
   Von „KI“ ist hier nie die Rede; die Liste ist gerechnet.
   ========================================================================== */
export const AENDERUNGEN_TAGE = 28;
export const AENDERUNGEN_KNOPF = "Gesehen";

export function AenderungenKarte({ rolle, status = aenderungenStatus, laden = aenderungenLaden, merken = aenderungenGesehen }) {
  const [art, setArt] = useState(null);
  const [u, setU] = useState(null);
  const [busy, setBusy] = useState(false);
  const aktiv = useRef(true);
  const zeitraum = useCallback(() => { const von = heute(); return { von, bis: addDays(von, AENDERUNGEN_TAGE - 1) }; }, []);
  const lesen = useCallback(async () => {
    try {
      const r = await laden(zeitraum());
      if (aktiv.current) setU(r.status === 200 && r.daten ? r.daten : { fehler: true });
    } catch { if (aktiv.current) setU({ fehler: true }); }
  }, [laden, zeitraum]);
  useEffect(() => {
    aktiv.current = true;
    status().then((s) => {
      if (aktiv.current && s && s.verfuegbar === true && (s.art === "planung" || s.art === "eigene")) { setArt(s.art); lesen(); }
    }).catch(() => {});
    return () => { aktiv.current = false; };
  }, [status, lesen]);
  if (!art) return null;
  if (art === "planung" && rolle !== "leitung" && rolle !== "planer") return null;
  if (art === "eigene" && rolle !== "mitarbeiter") return null;
  const gesehen = async () => {
    setBusy(true);
    try { await merken(zeitraum()); } catch { /* der Stand bleibt, wie er war */ }
    if (aktiv.current) setBusy(false);
  };
  return (
    <div className="abschnitt">
      {art === "planung" ? <Aenderungsuebersicht rolle={rolle} uebersicht={u} /> : <MeineAenderungen rolle={rolle} uebersicht={u} />}
      <div style={{ marginTop: 8 }}><Btn onClick={gesehen} disabled={busy}>{AENDERUNGEN_KNOPF}</Btn></div>
    </div>
  );
}
