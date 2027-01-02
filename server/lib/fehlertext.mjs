/* ==========================================================================
   FEHLERTEXT — Meldungen für Spur und Konsole ohne Nutzdaten (I13)

   Beim Lesen einer beschädigten Datei nennt die Meldung von JSON.parse einen Ausschnitt des Inhalts
   (`Unexpected token 'Z', ..."nachname":Zzmarke Me"... is not valid JSON`). Der Ausschnitt kann Namen, Zeiten oder
   Bankangaben tragen. bestand.mjs und andere reichen die Meldung weiter (BESTAND_UNLESBAR), die Routen schreiben sie in
   die Spur (protokoll) und in die Konsole, server.mjs gibt bei jedem unerwarteten Fehler den Stack aus, Läufe halten sie
   in ihrem Vermerk fest. Diese Datei ist die eine Stelle, die den Ausschnitt entfernt; Art, Ort, Schlüssel, Fehlercode,
   Pfad und Ursache (cause) bleiben, damit der Fehler auffindbar bleibt.

   Die Aufrufer kürzen die Meldung oft VOR dem Bereinigen (slice 120/160/200/300). Ist die Meldung mitten im Ausschnitt
   abgeschnitten, fehlt " is not valid JSON": Dann gilt der Rest des Textes als Ausschnitt und wird entfernt.
   Keine Abhängigkeiten außer node:util, nichts wird gelesen oder geschrieben.
   ========================================================================== */
import { inspect } from "node:util";

const MARKE = "JSON ungültig (Inhalt nicht ausgegeben)";

/* V8 (Node 22 und 24, gleiche Form): `Unexpected token 'x', "Ausschnitt" is not valid JSON`, bei langem Text mit
   `...`-Rändern. Nur diese Form trägt Inhalt; `Expected ',' or '}' … in JSON at position N`, `Unexpected end of JSON input`,
   `Unterminated string …` tragen nur eine Stelle und bleiben. Ein JavaScript-Syntaxfehler (`Unexpected token '}'`) hat kein
   `, "` dahinter und wird nicht erfasst. Fehlt der Schwanz (Kürzung), reicht der Treffer bis zum Textende. */
const MIT_TOKEN = /Unexpected token '[\s\S]{1,8}?', (?:\.\.\.)?"[\s\S]*?(?:"(?:\.\.\.)? is not valid JSON|$)/g;
/* Ohne Token: `"undefined" is not valid JSON`, `"[object Object]" …`; der Text steht zwischen zwei Anführungszeichen und
   enthält keines (so frisst die Regel nie einen Pfad oder Schlüssel davor). */
const MIT_WERT = /"[^"]{0,400}" is not valid JSON/g;

/**
 * @param {unknown} x Text, Fehler oder anderer Wert
 * @returns {string}
 */
export function fehlerBereinigen(x) {
  const text = typeof x === "string" ? x : (x instanceof Error ? inspect(x) : String(x));
  return text.replace(MIT_TOKEN, MARKE).replace(MIT_WERT, MARKE);
}

/**
 * Die Fehlerliste eines Laufvermerks (`fehler[].grund`, `fehler[].schluessel`) bereinigen, bevor er gespeichert wird.
 * @param {{fehler?: Array<{grund?: unknown}>}} vermerk
 */
export function vermerkBereinigen(vermerk) {
  if (vermerk && Array.isArray(vermerk.fehler))
    for (const f of vermerk.fehler) if (f && typeof f.grund === "string") f.grund = fehlerBereinigen(f.grund);
  return vermerk;
}

const BEREINIGT = Symbol.for("centric.konsole.bereinigt");

/* Texte immer; Fehler und Objekte nur, wenn die Ausgabe sich ändern würde (sonst bleibt das Original und mit ihm cause,
   code, errno, path, errors und eigene Felder in der gewohnten Darstellung). Ändert sie sich, geht die bereinigte
   util.inspect-Darstellung hinaus, ebenfalls mit all diesen Feldern. */
function bereinigtesArgument(t) {
  if (typeof t === "string") return fehlerBereinigen(t);
  if (typeof t === "object" && t !== null) {
    let roh;
    try { roh = inspect(t, { depth: 5 }); } catch { return t; }
    const rein = fehlerBereinigen(roh);
    return rein === roh ? t : rein;
  }
  return t;
}

/**
 * console.error, warn, log, info und debug geben Texte, Fehler und Objekte nur noch bereinigt aus. Andere Werte bleiben
 * unverändert; zweimaliges Aufrufen wirkt einmal.
 * @param {Record<string, any>} [konsole]
 */
export function konsoleBereinigen(konsole = console) {
  for (const art of ["error", "warn", "log", "info", "debug"]) {
    const alt = konsole[art];
    if (typeof alt !== "function" || /** @type {any} */ (alt)[BEREINIGT]) continue;
    const neu = (/** @type {any[]} */ ...teile) => alt.apply(konsole, teile.map(bereinigtesArgument));
    /** @type {any} */ (neu)[BEREINIGT] = true;
    konsole[art] = neu;
  }
}
