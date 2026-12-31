/* ==========================================================================
   ÖFFENTLICHES IMPRESSUM — ANONYMER, REIN LESENDER ENDPUNKT (W34)

   GET /api/impressum
   - Funktioniert anonym (vor und nach der Anmeldung, ohne Sitzung/Cookie).
   - Liest ausschließlich `zahlung:zustand.betreiberdaten` und filtert streng
     über die Positivliste `oeffentlichesImpressumAusBetreiberdaten(...)`.
   - Gibt niemals Steuernummer, persönliche Steuer-ID, SEPA-Gläubiger-ID,
     Bankdaten, Herkunftsnachweise, Bestätigungsflags, unbestätigte Kennungen,
     Platzhalter oder „in Beantragung“ zurück.
   ========================================================================== */

import { getStore } from "../lib/ablage.mjs";
import { oeffentlichesImpressumAusBetreiberdaten } from "../lib/steuerkennungen.mjs";
import { betreiberstammdatenNormalisieren } from "../lib/betreiberstammdaten.mjs";
import { ZAHLUNG_SCHLUESSEL } from "./zahlungsstatus.mjs";

const ANTWORT_HEADER = Object.freeze({
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
});

const jsonAntwort = (daten, status = 200, extra = {}) => new Response(JSON.stringify(daten), {
  status,
  headers: { ...ANTWORT_HEADER, ...extra },
});

const storeStandard = () => getStore({ name: "centric", consistency: "strong" });

export function erzeugeImpressumHandler({ store = null } = {}) {
  return async function impressumHandler(req) {
    const methode = String(req?.method || "GET").toUpperCase();
    if (methode !== "GET" && methode !== "HEAD") {
      return jsonAntwort({ ok: false, fehler: "Methode nicht erlaubt." }, 405, { allow: "GET, HEAD" });
    }
    try {
      const s = store || storeStandard();
      const roh = await s.get(ZAHLUNG_SCHLUESSEL, { type: "json" });
      const rohBetreiberdaten = roh && typeof roh === "object" && !Array.isArray(roh) ? roh.betreiberdaten : null;
      const betreiberdaten = betreiberstammdatenNormalisieren(rohBetreiberdaten);
      const impressum = oeffentlichesImpressumAusBetreiberdaten(betreiberdaten);
      return jsonAntwort({ ok: true, impressum }, 200);
    } catch {
      return jsonAntwort({ ok: false, fehler: "Impressumsdaten derzeit nicht abrufbar." }, 503);
    }
  };
}

export default erzeugeImpressumHandler();

export const config = {
  path: "/api/impressum",
};
