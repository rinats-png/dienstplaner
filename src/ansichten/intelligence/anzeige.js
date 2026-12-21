/* ==========================================================================
   INTELLIGENCE-OBERFLÄCHE — ANZEIGEZUSTAND (WP-I17) — UNVERDRAHTETES LEGACY-GERÜST (FB4-15)

   0 Aufrufer im Produktcode; bleibt nur für KiAntwort.jsx und die WP-I17-Tests
   (pruefungen/intelligence-oberflaeche-anzeige.test.js) erhalten. Es gibt keine
   /ki-Serverroute. Aktive Wege: /api/erklaerer, /api/ausfallvorschlag,
   /api/planaenderungen, /api/fragendaten, /api/gutachten, /api/governance,
   /api/nachrichtenwerkstatt, /api/hilfe/status, /api/hilfe/frage.

   Macht aus einer Gateway-Antwort (Attrappe) den Zustand der Oberfläche. Reine
   Funktion: kein Netz, keine Ausgabe, kein Wurf. Nur Antworten, die Schema und
   Kennzeichnung bestehen, sind "fertig"; ein Rückfall bleibt Rückfall; alles
   andere ist "fehler". Rohantworten gelangen nie in das Ergebnis.
   ========================================================================== */
import { antwortLesen } from "./ki-client.js";

/** @returns {{ zustand: "fertig"|"rueckfall"|"laedt"|"fehler", antwort?: any, fehlercode?: string|null }} */
export function anzeigeAus(gatewayAntwort) {
  const l = antwortLesen(gatewayAntwort);
  if (l.zustand === "fertig" || l.zustand === "rueckfall" || l.zustand === "laedt") return { zustand: l.zustand, antwort: l.antwort };
  return { zustand: "fehler", fehlercode: l.fehlercode ?? null };
}
