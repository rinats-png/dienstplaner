import { rechtstextStand } from "./einwilligung.mjs";

/* ==========================================================================
   SCHALTER: ÖFFENTLICHE SELBSTREGISTRIERUNG — Vorgabe AUS

   Aus server/funktionen/registrierung.mjs herausgelöst, damit server.mjs
   keine Datei aus server/funktionen/ direkt importiert (Kopien von server.mjs
   mit verknüpftem server/lib starten sonst nicht — server-fehlerantwort.test.js).

   An ist der Schalter nur bei genau `CENTRIC_PUBLIC_REGISTRATION=true`.
   Gelesen wird bei jeder Anfrage, nicht beim Laden.
   ========================================================================== */
export const oeffentlicheRegistrierungAn = () =>
  process.env.CENTRIC_PUBLIC_REGISTRATION === "true";

/* SELBSTSTART-1 (Option B): Offen ist die öffentliche Registrierung nur, wenn der Schalter an ist UND ein Rechtstextstand
   freigegeben ist (FREIGEGEBENER_STAND in lib/einwilligung.mjs). */
export const oeffentlicheRegistrierungOffen = () => oeffentlicheRegistrierungAn() && rechtstextStand() !== null;
