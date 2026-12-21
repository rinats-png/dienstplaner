/* ==========================================================================
   INTELLIGENCE-OBERFLÄCHE — „KiAntwort“ (WP-I17) — UNVERDRAHTETES LEGACY-GERÜST (FB4-15)

   Zeigt eine Gateway-Antwort direkt an: der Zustand wird aus der Antwort
   abgeleitet (anzeige.js), nicht vom Aufrufer gewählt. Rollensicht, Kennzeichnung,
   Rückfall-Hinweis und Textmaskierung kommen aus KiEntwurf. 0 Aufrufer im Produktcode;
   inaktiv (nur WP-I17-/Browser-Tests, v4-inventar.mjs); keine Konsolenausgabe, kein Netz.
   Aktive Wege: /api/erklaerer, /api/ausfallvorschlag, /api/planaenderungen, /api/fragendaten, /api/gutachten, /api/governance, /api/nachrichtenwerkstatt, /api/hilfe/frage.
   ========================================================================== */
import { KiEntwurf } from "./KiEntwurf.jsx";
import { anzeigeAus } from "./anzeige.js";

/** @param {{ rolle: string, funktion?: string, antwort?: any, laedt?: boolean, aufloesen?: Function, bausteinText?: Function, titel?: string }} props */
export function KiAntwort({ antwort, laedt = false, ...rest }) {
  if (laedt) return <KiEntwurf {...rest} zustand="laedt" />;
  if (antwort === undefined || antwort === null) return <KiEntwurf {...rest} zustand="leer" />;
  const a = anzeigeAus(antwort);
  return <KiEntwurf {...rest} zustand={a.zustand} antwort={a.antwort} fehlercode={a.fehlercode} />;
}
