/* ==========================================================================
   RAUMKENNUNGEN (Betreiberentscheidung 03.12., ENTSCHEIDUNG-SICHERUNG-2026-12-03.md, S-7)

   Neue Räume und Betriebe bekommen eine zufällige technische Kennung ohne Betriebs- oder Klarnamen. Angezeigt wird
   weiter der Name aus dem Bestand (mandant.name); die Kennung erscheint nur in Pfaden, Sicherungen, Protokollen und der
   Betreiberkonsole. Bestehende Kennungen bleiben, wie sie sind (keine Migration; Skizze in docs/acc45/S7-RAUMKENNUNGEN.md).

   Form: Vorsilbe, Bindestrich, 16 Zeichen aus dem verwechslungsarmen Alphabet (25 Zeichen, gut 74 bit). Die Vorsilbe
   trägt Bedeutung, die der Server liest: „t-“ für Selbststart-Räume (testraum.mjs, kundenraumschutz.mjs), „r-“ für vom
   Betreiber angelegte Räume. Die Kennung ist kein Geheimnis; sie öffnet nichts, verhindert aber Kollisionen und
   verrät keinen Namen.
   ========================================================================== */
import { randomBytes } from "node:crypto";
import { ENTWICKLUNGSUMGEBUNGEN } from "./umgebung.mjs";

export const RAUM_ALPHABET = "acdefghjkmnpqrtuvwxy34679";
export const ZUFALL_LAENGE = 16;
export const TECHNISCHE_KENNUNG = new RegExp(`^[rt]-[${RAUM_ALPHABET}]{${ZUFALL_LAENGE}}$`);

/** Zufallszeichen ohne Modulo-Verzerrung (250 = 10 × 25; größere Bytes werden verworfen). */
function zufallsteil(n = ZUFALL_LAENGE) {
  let aus = "";
  while (aus.length < n) {
    for (const b of randomBytes(n * 2)) {
      if (b >= 250) continue;
      aus += RAUM_ALPHABET[b % RAUM_ALPHABET.length];
      if (aus.length === n) break;
    }
  }
  return aus;
}

/* Rechtsformen und Füllwörter sind kein Name im Sinne von S-7; sie stünden sonst in jeder Kennung im Weg. Ebenso die
   Rollenwörter „betreiber“ und „betrieb“: Der eigene Raum des Betreibers heißt so (z. B. „betreiber-v4“ mit dem Namen
   „Betreiber“, za2-betreiberzugang-neustart.test.js unter NODE_ENV=production); sie verraten keinen Kunden. */
const KEIN_NAMENSTEIL = new Set(["gmbh", "mbh", "und", "der", "die", "das", "von", "e-v", "betreiber", "betrieb"]);

/** Die Teile eines Namens, die nicht in einer Kennung stehen dürfen: klein, Umlaute aufgelöst, ab drei Zeichen. */
export function namensteile(name) {
  if (typeof name !== "string") return [];
  return name.toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .split(/[^a-z0-9]+/).filter((t) => t.length >= 3 && !KEIN_NAMENSTEIL.has(t));
}

/** Enthält die Kennung einen Teil eines der Namen? */
export function enthaeltNamensteil(kennung, ...namen) {
  const k = String(kennung || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  return namen.some((n) => namensteile(n).some((t) => k.includes(t)));
}

/**
 * Eine neue technische Kennung. `vermeiden` sind Namen, deren Teile auch zufällig nicht vorkommen dürfen
 * (bei 16 Zeichen aus 25 selten, aber geprüft statt gehofft).
 * @param {"r"|"t"} [vorsilbe]
 * @param {...unknown} vermeiden
 */
export function neueRaumKennung(vorsilbe = "r", ...vermeiden) {
  if (vorsilbe !== "r" && vorsilbe !== "t") throw new Error(`Unbekannte Vorsilbe: ${vorsilbe}`);
  for (;;) {
    const k = `${vorsilbe}-${zufallsteil()}`;
    if (!enthaeltNamensteil(k, ...vermeiden.filter((n) => typeof n === "string"))) return k;
  }
}

/**
 * Prüft eine ausdrücklich übergebene Kennung für einen Raum, den es noch nicht gibt (Review W14 zu S-7, L-1 und I-1).
 * Gibt den Grund der Abweisung zurück oder null.
 *  - „t-“ ist das Selbststart-Kennzeichen (testraum.mjs, kundenraumschutz.mjs) und wird von außen nie angenommen (I-1).
 *  - Außerhalb von NODE_ENV=development und test (fail-closed wie umgebung.mjs, also auch ohne oder mit unbekannter
 *    NODE_ENV): keine Kennung mit einem Teil eines der Namen (L-1). In Prüfläufen bleiben sprechende Kennungen erlaubt.
 * @param {string} kennung @param {unknown[]} namen @param {Record<string, string|undefined>} [env]
 * @returns {string|null}
 */
export function expliziteKennungFehler(kennung, namen, env = process.env) {
  const k = String(kennung || "");
  if (/^t-/i.test(k)) return "Die Vorsilbe „t-“ ist Selbststart-Räumen vorbehalten. Mit der Angabe „neu“ vergibt der Server eine Kennung.";
  if (ENTWICKLUNGSUMGEBUNGEN.includes(String(env.NODE_ENV || "").trim().toLowerCase())) return null;
  if (enthaeltNamensteil(k, ...namen.filter((n) => typeof n === "string")))
    return "Die Kennung enthält einen Teil des Betriebsnamens. Mit der Angabe „neu“ vergibt der Server eine technische Kennung.";
  return null;
}

/**
 * „demo-“ ist Demoräumen vorbehalten (Löschvorschau, Demozugang ohne Code): Ein NEUER Raum mit dieser Vorsilbe
 * entsteht nur mit der Vorlage „demo“. Nur für das Anlegen eines Raums — ein Betreibercode für den künftigen Demoraum
 * (werkzeug/zugaenge-anlegen.sh) legt keinen an und bleibt möglich.
 * @param {unknown} kennung @param {unknown} vorlage
 * @returns {string|null}
 */
export function demoKennungFehler(kennung, vorlage) {
  return /^demo-/i.test(String(kennung || "")) && vorlage !== "demo"
    ? "Die Vorsilbe „demo-“ ist Demoräumen vorbehalten. Mit der Angabe „neu“ vergibt der Server eine Kennung." : null;
}
