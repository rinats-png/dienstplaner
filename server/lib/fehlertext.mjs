/* ==========================================================================
   FEHLERTEXT — Meldungen für Spur und Konsole ohne Nutzdaten (I13)

   Beim Lesen einer beschädigten Datei nennt die Meldung von JSON.parse einen Ausschnitt des Inhalts
   (`Unexpected token 'Z', ..."nachname":Zzmarke Me"... is not valid JSON`). Der Ausschnitt kann Namen, Zeiten oder
   Bankangaben tragen. bestand.mjs und andere reichen die Meldung weiter (BESTAND_UNLESBAR), die Routen schreiben sie in
   die Spur (protokoll) und in die Konsole, server.mjs gibt bei jedem unerwarteten Fehler den Stack aus. Diese Datei ist
   die eine Stelle, die den Ausschnitt entfernt; Art, Ort und Schlüssel des Fehlers bleiben, damit er auffindbar bleibt.
   Keine Abhängigkeiten, nichts wird gelesen oder geschrieben.
   ========================================================================== */

const MARKE = "JSON ungültig (Inhalt nicht ausgegeben)";

/* Alle Formen, in denen V8 einen Ausschnitt des Inhalts nennt:
   - Unexpected token 'x', "…Ausschnitt…" is not valid JSON   (auch mit ...-Rändern)
   - "Wert" is not valid JSON                                  (z. B. "undefined", "[object Object]", ganzer kurzer Text) */
const MIT_TOKEN = /Unexpected token[\s\S]*? is not valid JSON/g;
const MIT_WERT = /(?:\.\.\.)?"[\s\S]{0,400}?"(?:\.\.\.)? is not valid JSON/g;

/**
 * @param {unknown} x Text, Fehler oder anderer Wert
 * @returns {string}
 */
export function fehlerBereinigen(x) {
  const text = x instanceof Error ? String(x.stack || x.message || x) : String(x);
  return text.replace(MIT_TOKEN, MARKE).replace(MIT_WERT, MARKE);
}

const BEREINIGT = Symbol.for("centric.konsole.bereinigt");

/**
 * console.error und console.warn geben Texte und Fehler nur noch bereinigt aus. Andere Werte bleiben unverändert;
 * zweimaliges Aufrufen wirkt einmal.
 * @param {{error: Function, warn: Function}} [konsole]
 */
export function konsoleBereinigen(konsole = console) {
  for (const art of /** @type {const} */ (["error", "warn"])) {
    const alt = konsole[art];
    if (typeof alt !== "function" || /** @type {any} */ (alt)[BEREINIGT]) continue;
    const neu = (/** @type {any[]} */ ...teile) => alt.apply(konsole,
      teile.map((t) => (typeof t === "string" || t instanceof Error ? fehlerBereinigen(t) : t)));
    /** @type {any} */ (neu)[BEREINIGT] = true;
    konsole[art] = neu;
  }
}
