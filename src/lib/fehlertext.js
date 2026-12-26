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

const GRENZE = 500;

/**
 * Auf höchstens `max` Zeichen kürzen, am letzten Satzende, das hineinpasst; gibt es keins, an der letzten Wortgrenze mit „…“.
 * Nie mitten im Wort und, wo möglich, nie mitten im Satz.
 * @param {string} s @param {number} max
 */
export function kuerze(s, max) {
  if (s.length <= max) return s;
  const kopf = s.slice(0, max);
  const enden = [...kopf.matchAll(/[.!?](?=\s|$)/g)];
  if (enden.length) return kopf.slice(0, enden[enden.length - 1].index + 1);
  const leer = kopf.lastIndexOf(" ");
  return `${(leer > 0 ? kopf.slice(0, leer) : kopf.slice(0, max - 1)).trimEnd()}…`;
}

/**
 * Grund (`fehler`) und Hinweis (`text`) als ein Satz — wenn beide da sind und keiner im anderen steht; sonst der vorhandene.
 * Nur Zeichenketten, höchstens 500 Zeichen (der Server sendet hier nie Namen oder Codes). Ist das zu viel, wird der Grund an
 * einem Satzende gekürzt und der Hinweis behalten: Er trägt den Satz, der weiterhilft („Der Schlüssel gilt weiter“,
 * „Bitte den Betreiber verständigen“).
 * @param {any} d Antwort des Servers
 * @returns {string | null}
 */
export function grundUndHinweis(d) {
  const f = zeichen(d && d.fehler), t = zeichen(d && d.text);
  if (f && t && !f.includes(t) && !t.includes(f)) {
    const trenner = /[.!?:;—–]$/.test(f) ? " " : " — ";
    if (f.length + trenner.length + t.length <= GRENZE) return `${f}${trenner}${t}`;
    const hinweis = kuerze(t, 300);
    const platz = GRENZE - hinweis.length - 1;
    return platz >= 40 ? `${kuerze(f, platz)} ${hinweis}` : hinweis;
  }
  const s = f || t;
  return s ? kuerze(s, GRENZE) : null;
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
