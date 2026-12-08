/* Anwenderabnahme ANW-T01-1: Das Stundenkonto sagt, ab wann und bis wann es rechnet (server/lib/stundenkonto-beginn.mjs). */
import { kontoZeitraum } from "./fachlogik.js";
import { fDatum } from "./datum.js";
import { sgn } from "./format.js";

/** Eine Zeile unter dem Kontostand: „Stand 08.12.2026 · gerechnet ab 01.12.2026 (Kontobeginn)“. */
export function kontoStandText(m, p, ym) {
  const z = kontoZeitraum(m, p, ym);
  if (z.abgeschlossen) return "Stand zum Monatsabschluss";
  if (!z.begonnen) return `Das Stundenkonto beginnt am ${fDatum(z.ab)}`;
  const grund = z.eintritt ? "Eintritt"
    : z.kontobeginn && z.ab === z.kontobeginn ? "Kontobeginn"
      : z.kontobeginn ? "Jahresbeginn" : "Jahresbeginn, kein Kontobeginn festgelegt";
  return `Stand ${fDatum(z.bis)}${z.zukunft ? " (der Monat liegt nach heute)" : ""} · gerechnet ab ${fDatum(z.eintritt || z.ab)} (${grund})`
    + (z.uebertrag ? ` · mit Übertrag ${sgn(z.uebertrag)} h` : "");
}

/** Verlauf für Linie und Trend: nur Monate mit Konto und nur das Jahr des letzten (jedes Jahr beginnt beim Übertrag). */
export function kontoVerlaufImJahr(verlauf) {
  const v = Array.isArray(verlauf) ? verlauf.filter((x) => x && Number.isFinite(x.kto)) : [];
  if (!v.length) return v;
  const jahr = String(v[v.length - 1].ym || "").slice(0, 4);
  return jahr ? v.filter((x) => String(x.ym || "").slice(0, 4) === jahr) : v;
}
