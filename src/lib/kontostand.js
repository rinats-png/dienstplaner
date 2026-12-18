/* Anwenderabnahme ANW-T01-1: Das Stundenkonto sagt, ab wann und bis wann es rechnet (server/lib/stundenkonto-beginn.mjs). */
import { kontoZeitraum } from "./fachlogik.js";
import { fDatum } from "./datum.js";
import { sgn } from "./format.js";
import { regelText } from "../../server/lib/stundenkonto-uebertrag.mjs";

/** Eine Zeile unter dem Kontostand: „Stand 08.12.2026 · gerechnet ab 01.12.2026 (Kontobeginn)“. */
export function kontoStandText(m, p, ym) {
  const z = kontoZeitraum(m, p, ym);
  if (z.abgeschlossen) return "Stand zum Monatsabschluss";
  if (!z.begonnen) return `Das Stundenkonto beginnt am ${fDatum(z.ab)}`;
  const grund = z.eintritt ? "Eintritt"
    : z.kontobeginn && z.ab === z.kontobeginn ? "Kontobeginn"
      : z.kontobeginn ? "Jahresbeginn" : "Jahresbeginn, kein Kontobeginn festgelegt";
  return `Stand ${fDatum(z.bis)}${z.zukunft ? " (der Monat liegt nach heute)" : ""} · gerechnet ab ${fDatum(z.eintritt || z.ab)} (${grund})`
    + uebertragText(z)
    + (z.buchungen ? ` · mit Buchungen ${sgn(z.buchungen)} h (Korrektur, Auszahlung)` : "");
}
/* E-KONTO-3 A: Übertrag aus dem Vorjahr mit dem, was nicht übertragen wurde (nie still weg); sonst der Startsaldo. */
function uebertragText(z) {
  const ja = z.jahresanfang;
  if (ja && ja.art === "uebertrag") {
    const vj = Number(z.ab.slice(0, 4)) - 1;
    if (ja.vorjahr === null) return ` · Neustart ${vj + 1}: ${sgn(0)} h (Saldo 31.12.${vj} nicht rechenbar, nicht übertragen: unbekannt)`;
    return ` · Übertrag aus ${vj}: ${sgn(ja.anfang)} h`
      + (ja.nichtUebertragen ? ` (Saldo 31.12.${vj}: ${sgn(ja.vorjahr)} h, nicht übertragen: ${sgn(ja.nichtUebertragen)} h — ${regelText(ja.regel)})` : "");
  }
  /* E-KONTO-2 B: Der Startsaldo aus der Zeit vor CENTRIC (nur im Jahr des Kontobeginns); er ersetzt dort den Stundenübertrag. */
  if (ja && ja.startsaldo) return ` · mit Startsaldo ${sgn(ja.startsaldo.stunden)} h (Stand vor CENTRIC, zum ${fDatum(ja.startsaldo.ab)})`;
  if (ja && ja.startsaldoAngerechnet) return ` · Startsaldo ${sgn(ja.startsaldoAngerechnet)} h schon früher angerechnet (Wiedereintritt), nicht erneut`;
  return z.uebertrag ? ` · mit Übertrag ${sgn(z.uebertrag)} h` : "";
}

/** Verlauf für Linie und Trend: nur Monate mit Konto und nur das Jahr des letzten (ein Jahr kann mit Grenze oder Neustart beginnen). */
export function kontoVerlaufImJahr(verlauf) {
  const v = Array.isArray(verlauf) ? verlauf.filter((x) => x && Number.isFinite(x.kto)) : [];
  if (!v.length) return v;
  const jahr = String(v[v.length - 1].ym || "").slice(0, 4);
  return jahr ? v.filter((x) => String(x.ym || "").slice(0, 4) === jahr) : v;
}
