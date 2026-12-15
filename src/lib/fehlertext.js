/* ==========================================================================
   SÄTZE DES SERVERS ZU EINER ABSAGE (Stabilisierung 15.12.2026, Betreiberentscheidung 3)

   Der Server antwortet bei einer Absage meist mit zwei Feldern: `fehler` ist der Grund („Der gespeicherte Stand ist gerade
   nicht vollständig lesbar.“), `text` sagt, was zu tun ist („Es wurde nichts gespeichert. Bitte die Betriebsleitung bzw.
   den Betreiber verständigen.“). Die Oberfläche zeigte oft nur eines davon — bei einer Sperre des Widerrufstands, bei
   einem zu großen Betrieb oder beim Widerruf eines Sicherungsschlüssels („Der Schlüssel gilt weiter“) fehlte damit gerade
   der Satz, der weiterhilft.

   Rein, ohne React und ohne Netz. Es wird nur angezeigt, nie entschieden: Was erlaubt ist, entscheidet der Server.
   ========================================================================== */

/** 503 mit Wartehinweis: Der Server ist ausgelastet, nichts wurde geschrieben; ein neuer Versuch nach kurzer Zeit genügt. */
export const LAST_CODES = Object.freeze(["SPEICHERN_BELEGT", "LESEN_BELEGT"]);
/** Kennung des Servers für einen abgeschlossenen Monat (server/lib/monatsabschluss.mjs). */
export const MONAT_ABGESCHLOSSEN_CODE = "MONAT_ABGESCHLOSSEN";

const zeichen = (x) => (typeof x === "string" ? x.trim() : "");

/**
 * Grund (`fehler`) und Hinweis (`text`) als ein Satz — wenn beide da sind und keiner im anderen steht; sonst der vorhandene.
 * Nur Zeichenketten, höchstens 500 Zeichen (der Server sendet hier nie Namen oder Codes).
 * @param {any} d Antwort des Servers
 * @returns {string | null}
 */
export function grundUndHinweis(d) {
  const f = zeichen(d && d.fehler), t = zeichen(d && d.text);
  const s = f && t && !f.includes(t) && !t.includes(f) ? `${f} ${t}` : (f || t);
  return s ? s.slice(0, 500) : null;
}

/** Bei 503: Grund und Hinweis zusammen, sonst null (dann gilt der bisherige Weg des Aufrufers). @param {number} status @param {any} d */
export const satzBei503 = (status, d) => (status === 503 ? grundUndHinweis(d) : null);

/**
 * Satz einer Absage auf dem Weg ins Konto (Anmeldung, Einladung, Demo): bei 403, 409 und 503 Grund und Hinweis zusammen
 * („Dieser Zugang ruht. Bitte wende dich an die Organisationsleitung.“), sonst der Grund allein wie bisher.
 * @param {number} status @param {any} d @returns {string | null}
 */
export function satzDerZugangsabsage(status, d) {
  if (status === 403 || status === 409 || status === 503) return grundUndHinweis(d);
  const f = zeichen(d && d.fehler);
  return f || null;
}
