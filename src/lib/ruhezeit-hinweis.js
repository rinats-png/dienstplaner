/* ==========================================================================
   RUHEZEIT-EINSTELLUNG — Texte und Prüfung für die Oberfläche
   (WP-22, Review B zu #631, Betreiberentscheidung 2026-11-29)

   „Keine unbelegte Ruhezeitverkürzung als zulässig behandeln."
   - ruhezeitBestandHinweis: sachliche Kennzeichnung, wenn die GESPEICHERTE
     Einstellung fehlt, ungültig ist oder unter 11 h liegt. Die Einstellung
     wird nicht umgeschrieben (keine Migration); wirksam sind 11 h
     (ruhezeitLage, server/lib/regelwerk.mjs).
   - ruhezeitEingabeFehler: dieselbe Regel wie der Schreibweg des Servers
     (ruhezeitEinstellungFehler): 11 bis 24 h, eine Zahl.
   Weist der Server eine geänderte Einstellung ab (422, Code
   RUHEZEIT_EINSTELLUNG_UNGUELTIG), zeigt die Leiste „Nicht gespeichert“
   seinen Grund als Begründung (src/speicher.js, Lage „ruhezeit“).
   Kein Ausnahme-Schalter: Ausnahmen bekommen ein eigenes Modell
   (docs/acc45/KONZEPT-ARBEITSZEIT-AUSNAHMEN.md).
   ========================================================================== */
import { ruhezeitLage, ruhezeitEinstellungFehler, RUHEZEIT_GESETZ, RUHEZEIT_EINSTELLUNG_MAX, RUHEZEIT_UNGUELTIG_CODE } from "../regelwerk.js";

export { RUHEZEIT_UNGUELTIG_CODE };

const zahlText = (v) => String(Math.round(v * 10) / 10).replace(".", ",");

/** Was gespeichert ist, als kurzer Text: „10 h", „fehlt" oder „ungültiger Wert". @param {unknown} e */
export function ruhezeitGespeichertText(e) {
  const l = ruhezeitLage(e);
  if (l.angehoben === "fehlt") return "fehlt";
  if (l.angehoben === "ungueltig") {
    const v = typeof e === "number" ? e : typeof e === "string" ? Number(e.trim()) : NaN;
    return Number.isFinite(v) ? `${zahlText(v)} h (ungültiger Wert)` : "ungültiger Wert";
  }
  const v = typeof e === "number" ? e : Number(String(e).trim());
  return `${zahlText(v)} h`;
}

/**
 * Kennzeichnung einer gespeicherten Einstellung, die nicht wirkt, wie sie dasteht (fehlt, ungültig, unter 11 h);
 * sonst null. Ohne Personenbezug.
 * @param {unknown} einstellung
 * @returns {{ art: "fehlt" | "ungueltig" | "unter", titel: string, text: string } | null}
 */
export function ruhezeitBestandHinweis(einstellung) {
  const l = ruhezeitLage(einstellung);
  if (!l.angehoben) return null;
  return {
    art: l.angehoben,
    titel: "Gespeicherte Mindestruhezeit wird nicht angewendet",
    text: `Gespeichert: ${ruhezeitGespeichertText(einstellung)}; wirksam: ${RUHEZEIT_GESETZ} h, gesetzliche Mindestruhezeit `
      + `(§ 5 Abs. 1 ArbZG). Eine Verkürzung ist nur mit belegter Ausnahme zulässig. Trage einen Wert von ${RUHEZEIT_GESETZ} bis `
      + `${RUHEZEIT_EINSTELLUNG_MAX} h ein, damit die Einstellung dem entspricht, was geprüft wird.`,
  };
}

/**
 * Fehlertext zur Eingabe im Feld (Zeichenkette aus dem Eingabefeld), sonst null.
 * @param {string} roh
 * @returns {string | null}
 */
export function ruhezeitEingabeFehler(roh) {
  const s = String(roh ?? "").trim().replace(",", ".");
  if (s === "") return `Bitte eine Zahl von ${RUHEZEIT_GESETZ} bis ${RUHEZEIT_EINSTELLUNG_MAX} eintragen.`;
  return ruhezeitEinstellungFehler(Number(s));
}

/** Eingabe als Zahl (Komma wie Punkt). @param {string} roh */
export const ruhezeitEingabeWert = (roh) => Number(String(roh ?? "").trim().replace(",", "."));