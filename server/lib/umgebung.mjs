import { createHash, timingSafeEqual } from "node:crypto";

/* Eine Prüfung für „Auslieferung“: NODE_ENV=production, normalisiert (Leerraum, Groß-/Kleinschreibung).
   Alle Stellen, die sich in der Auslieferung strenger verhalten, fragen hier — nicht mehr je Stelle
   mit einem eigenen strengen Vergleich (WP-32d, Review 5). Wird bei jedem Aufruf gelesen. */
export const istProduktion = (env = process.env) => String(env.NODE_ENV || "").trim().toLowerCase() === "production";

/** Zeitkonstanter Gleichheitsvergleich zweier Zeichenketten über SHA-256 (keine Längen- oder Wert-Lecks). */
function gleichFest(a, b) {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/** Gültigkeitsprüfung eines Pfeffers (identisch für CENTRIC_PFEFFER und CENTRIC_PFEFFER_ALT). */
function pfefferWertGueltig(wert) {
  return typeof wert === "string" && wert.length > 0 && wert.trim() === wert && !/[\r\n\0]/.test(wert);
}

/**
 * Prüft das optionale Übergangs-Geheimnis `CENTRIC_PFEFFER_ALT` (OP-13 PR-3, `dual-uebergang`).
 * - Nicht gesetzt (`undefined` / fehlend): `{ aktiv: false, ok: true, wert: null, fehler: null }` (0 Regression).
 * - Explizit gesetzt: identische Gültigkeitsprüfung wie `CENTRIC_PFEFFER`, zusätzlich muss der aktive
 *   `CENTRIC_PFEFFER` gültig gesetzt sein und beide Werte müssen sich unterscheiden (sonst fail-closed!).
 * Werte erscheinen niemals in Fehlertexten.
 * @param {Record<string, string|undefined>} [env]
 * @returns {{ aktiv: boolean, ok: boolean, wert: string|null, fehler: string|null }}
 */
export function pfefferAltPruefen(env = process.env) {
  if (!env || !Object.hasOwn(env, "CENTRIC_PFEFFER_ALT") || env.CENTRIC_PFEFFER_ALT === undefined) {
    return { aktiv: false, ok: true, wert: null, fehler: null };
  }
  const alt = env.CENTRIC_PFEFFER_ALT;
  if (!pfefferWertGueltig(alt)) {
    return {
      aktiv: true,
      ok: false,
      wert: null,
      fehler: "CENTRIC_PFEFFER_ALT ist leer oder enthält unzulässige Steuer- oder Rand-Leerzeichen.",
    };
  }
  const aktiv = env.CENTRIC_PFEFFER;
  if (!pfefferWertGueltig(aktiv)) {
    return {
      aktiv: true,
      ok: false,
      wert: null,
      fehler: "CENTRIC_PFEFFER_ALT ist gesetzt, aber CENTRIC_PFEFFER fehlt oder ist ungültig.",
    };
  }
  if (gleichFest(aktiv, alt)) {
    return {
      aktiv: true,
      ok: false,
      wert: null,
      fehler: "CENTRIC_PFEFFER_ALT darf nicht mit CENTRIC_PFEFFER übereinstimmen.",
    };
  }
  return { aktiv: true, ok: true, wert: alt, fehler: null };
}

/**
 * Startverweigerung (ABN-C1): In der Auslieferung (NODE_ENV=production) braucht der Server CENTRIC_PFEFFER;
 * alle Codes, Marken und Faktoren hängen daran. Leer oder nur Leerraum gilt als fehlend. Ist zusätzlich
 * `CENTRIC_PFEFFER_ALT` explizit gesetzt (OP-13 PR-3), wird dessen Gültigkeit und Verschiedenheit
 * fail-closed mitgeprüft. Gibt den Fehlertext oder null zurück (die Werte selbst werden nie ausgegeben).
 * @param {Record<string, string|undefined>} [env]
 */
export function pfefferStartFehler(env = process.env) {
  if (istProduktion(env) && String(env.CENTRIC_PFEFFER || "").trim() === "") {
    return "CENTRIC_PFEFFER fehlt oder ist leer (NODE_ENV=production). Start verweigert — ohne Pfeffer sind Codes, Marken und zweite Faktoren nicht verwendbar (BETRIEBSHANDBUCH.md).";
  }
  const alt = pfefferAltPruefen(env);
  if (alt.aktiv && !alt.ok) return alt.fehler;
  return null;
}

/** Die einzigen Umgebungen, in denen der Betreiber-Faktor NICHT von selbst Pflicht ist (WP-32d). */
export const ENTWICKLUNGSUMGEBUNGEN = Object.freeze(["development", "test"]);

/**
 * Ist der zweite Faktor für Betreibercodes Pflicht? (WP-32d, fail-closed)
 *
 * Ausdrücklich ausgenommen sind nur NODE_ENV=development und NODE_ENV=test (Entwicklung, Prüfläufe) — und auch dort
 * schaltet CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT=1 die Pflicht ein. In JEDER anderen Lage gilt sie: production,
 * aber auch eine fehlende, leere oder unbekannte NODE_ENV („prod“, „staging“ …). Ein Server, der ohne Docker-Image
 * und ohne NODE_ENV gestartet wird, läuft damit nicht mehr still ohne zweiten Faktor. Es gibt keinen Abschalter:
 * „0“, „aus“, leer ändern nichts. Liegt hier (nicht in betreiber-zweifaktor.mjs), damit auch sitzungen.mjs fragen
 * kann, ohne Kreisimport. Wird bei jedem Aufruf gelesen.
 * @param {Record<string, string|undefined>} [env]
 */
export function betreiberZweifaktorPflicht(env = process.env) {
  const umgebung = String(env.NODE_ENV || "").trim().toLowerCase();
  if (!ENTWICKLUNGSUMGEBUNGEN.includes(umgebung)) return true;
  return String(env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT || "").trim() === "1";
}
