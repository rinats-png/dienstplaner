/* ==========================================================================
   PILOT-RICHTLINIE — Lesehelfer (W35 / Beschlüsse #28–#32)
   Kapselt das Auslesen der optionalen `pilotRichtlinie` eines Mandanten aus
   der getrennten Vertragsablage (`vertragLesen` mit Ankerprüfung), damit
   `server/funktionen/daten.mjs` außerhalb der Vertragsblöcke keinen direkten
   Vertragsmodell-Zugriff hält (W210 U4b) und `betriebs-richtlinien.mjs` rein
   sowie zyklenfrei bleibt.
   ========================================================================== */

import { vertragLesen } from "./vertragsstatus-ablage.mjs";

export async function pilotRichtlinieLesen(store, raum, mandantId, mandant = null) {
  if (raum && mandantId) {
    const ev = await vertragLesen(store, raum, mandantId, { mitAnker: true });
    if (ev.ok === false) return { fehler: true, grund: "grund" in ev ? ev.grund : "" };
    if (ev.ok === true && ev.vertrag && ev.vertrag.pilotRichtlinie) return { profil: ev.vertrag.pilotRichtlinie };
  }
  if (mandant && mandant.pilotRichtlinie && typeof mandant.pilotRichtlinie === "object") {
    return { profil: mandant.pilotRichtlinie };
  }
  return null;
}
